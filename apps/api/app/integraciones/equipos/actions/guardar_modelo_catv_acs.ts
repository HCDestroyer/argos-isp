import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, Problema, ValidacionFallida } from '#shared/errores'
import { actualizarConVersion } from '#shared/version'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { RUTA_TR069, type TipoValorTr069 } from '#integraciones/equipos/genieacs'
import {
    TABLA_MODELOS_CATV,
    vistaModeloCatv,
    type FilaModeloCatv,
    type VistaModeloCatv,
} from '#integraciones/equipos/catv'

export interface EntradaGuardarModeloCatvAcs {
    /** omitido = crea; con id = edita (con `version`) */
    id?: number
    version?: number
    modelo: string
    ruta: string
    valor_encendido: string
    valor_apagado: string
    tipo_valor: TipoValorTr069
    nota?: string | null
}

/**
 * `acs.guardar_modelo_catv` (lote T3c, `contratos/tipos-servicio.md` §5 bis): la ruta TR-069 que apaga el
 * RF de CATV de un modelo de ONU en el ACS de la empresa activa, con sus valores de encendido y apagado.
 * Depende del fabricante: Argos nunca trae una ruta de fábrica.
 *
 * - Un modelo por empresa (sin mayúsculas): `409 modelo_catv_repetido`.
 * - Editar con `version` (409 si cambió). Cambiar ruta, valores o tipo borra la última prueba.
 * - La ruta es un parámetro TR-098 o TR-181 (`InternetGatewayDevice.…` o `Device.…`), sin comodines.
 * - Diff en `audit.cambios` (`modelo_catv`) y `equipos.config_cambiada` (`sistema: acs`, `accion:
 *   modelo_catv`). Las órdenes pendientes del modelo usan la ruta nueva al salir.
 */
export default class GuardarModeloCatvAcs extends DomainAction<EntradaGuardarModeloCatvAcs, VistaModeloCatv> {
    readonly nombre = 'acs.guardar_modelo_catv'

    protected async handle(input: EntradaGuardarModeloCatvAcs, t: Transaccion): Promise<VistaModeloCatv> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        t.fijarEmpresa(empresaId)
        const modelo = input.modelo.trim()
        const ruta = input.ruta.trim()
        if (!RUTA_TR069.test(ruta)) {
            throw new ValidacionFallida([
                {
                    field: 'ruta',
                    rule: 'ruta_tr069',
                    message:
                        'Debe ser un parámetro que empiece con InternetGatewayDevice. o Device., sin comodines',
                },
            ])
        }
        if (input.valor_encendido.trim() === input.valor_apagado.trim()) {
            throw new ValidacionFallida([
                {
                    field: 'valor_apagado',
                    rule: 'distinto',
                    message: 'El valor de apagado debe ser distinto del de encendido',
                },
            ])
        }
        const repetido = (await t.trx
            .from(TABLA_MODELOS_CATV)
            .where('empresa_id', empresaId)
            .whereRaw('lower(modelo) = lower(?)', [modelo])
            .if(input.id !== undefined, (q) => q.whereNot('id', input.id!))
            .first()) as FilaModeloCatv | null
        if (repetido) {
            throw new Problema(
                409,
                'modelo_catv_repetido',
                'Modelo repetido',
                `El modelo ${modelo} ya tiene su ruta de CATV en esta empresa`,
            )
        }
        const datos = {
            modelo,
            ruta,
            valor_encendido: input.valor_encendido.trim(),
            valor_apagado: input.valor_apagado.trim(),
            tipo_valor: input.tipo_valor,
            nota: input.nota?.trim() || null,
        }
        let fila: FilaModeloCatv | undefined
        let antes: FilaModeloCatv | null = null
        if (input.id === undefined) {
            ;[fila] = (await t.trx
                .table(TABLA_MODELOS_CATV)
                .insert({ empresa_id: empresaId, ...datos })
                .returning('*')) as FilaModeloCatv[]
        } else {
            antes = (await t.trx
                .from(TABLA_MODELOS_CATV)
                .where('id', input.id)
                .where('empresa_id', empresaId)
                .forUpdate()
                .first()) as FilaModeloCatv | null
            if (!antes) throw new NoEncontrado('Modelo de CATV no encontrado')
            const cambiaPrueba =
                antes.ruta !== datos.ruta ||
                antes.valor_encendido !== datos.valor_encendido ||
                antes.valor_apagado !== datos.valor_apagado ||
                antes.tipo_valor !== datos.tipo_valor
            fila = await actualizarConVersion<FilaModeloCatv & Record<string, unknown>>(
                t.trx,
                TABLA_MODELOS_CATV,
                input.id,
                input.version ?? -1,
                {
                    ...datos,
                    ...(cambiaPrueba
                        ? {
                              probado_en: null,
                              prueba_ok: null,
                              prueba_error: null,
                              prueba_valor: null,
                              prueba_dispositivo: null,
                          }
                        : {}),
                },
            )
        }
        t.fijarEntidad('modelo_catv', Number(fila!.id))
        const campos = await t.registrarCambios(
            { tipo: 'modelo_catv', id: Number(fila!.id) },
            antes ? { ...datosDe(antes) } : null,
            datos,
        )
        if (campos.length > 0) {
            await t.emit('equipos.config_cambiada', {
                sistema: 'acs',
                empresa_id: empresaId,
                instancia_id: null,
                accion: 'modelo_catv',
                campos,
                operativa: true,
                modelo_catv_id: Number(fila!.id),
                cambio: antes ? 'editado' : 'creado',
            })
        }
        return vistaModeloCatv(fila!)
    }
}

function datosDe(f: FilaModeloCatv) {
    return {
        modelo: f.modelo,
        ruta: f.ruta,
        valor_encendido: f.valor_encendido,
        valor_apagado: f.valor_apagado,
        tipo_valor: f.tipo_valor,
        nota: f.nota,
    }
}
