import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, Problema } from '#shared/errores'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { acsDeEmpresa } from '#integraciones/equipos/acs'
import * as genieacs from '#integraciones/equipos/genieacs'
import { ErrorEquipos } from '#integraciones/equipos/http'
import {
    TABLA_MODELOS_CATV,
    vistaModeloCatv,
    type FilaModeloCatv,
    type VistaModeloCatv,
} from '#integraciones/equipos/catv'

export interface EntradaProbarModeloCatvAcs {
    id: number
    /** un servicio con un equipo de ese modelo en el ACS: se le pide el valor en vivo */
    servicio_id?: number | null
}

export interface SalidaProbarModeloCatvAcs {
    ok: boolean
    /** id del dispositivo en el ACS que se leyó, o null */
    dispositivo: string | null
    valor: string | null
    /** `encendido` o `apagado` si el valor leído es uno de los dos; `otro` si no; null sin lectura */
    estado: 'encendido' | 'apagado' | 'otro' | null
    escribible: boolean | null
    en_vivo: boolean
    error: string | null
    modelo: VistaModeloCatv
}

/**
 * `acs.probar_modelo_catv` (lote T3c): comprueba la ruta TR-069 del CATV de un modelo en un equipo real,
 * **sin cambiar nada**. Con `servicio_id`, pide el valor al equipo (`getParameterValues` con connection
 * request) y lo lee; sin él, lee lo que el ACS guarda de un equipo de esa clase de producto. Guarda el
 * resultado en la fila (`probado_en`, `prueba_ok`, `prueba_error`, `prueba_valor`). No falla si el ACS
 * no responde: devuelve su error. Cada llamada queda en `audit.red`.
 */
export default class ProbarModeloCatvAcs extends DomainAction<
    EntradaProbarModeloCatvAcs,
    SalidaProbarModeloCatvAcs
> {
    readonly nombre = 'acs.probar_modelo_catv'

    protected async handle(
        input: EntradaProbarModeloCatvAcs,
        t: Transaccion,
    ): Promise<SalidaProbarModeloCatvAcs> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        t.fijarEmpresa(empresaId)
        const fila = (await t.trx
            .from(TABLA_MODELOS_CATV)
            .where('id', input.id)
            .where('empresa_id', empresaId)
            .forUpdate()
            .first()) as FilaModeloCatv | null
        if (!fila) throw new NoEncontrado('Modelo de CATV no encontrado')
        t.fijarEntidad('modelo_catv', Number(fila.id))
        const acs = await acsDeEmpresa(empresaId, t.trx)
        if (!acs.operativo || !acs.genieacs) {
            throw new Problema(
                409,
                'acs_no_operativo',
                'ACS no operativo',
                'El ACS de la empresa está apagado o sin probar',
            )
        }
        let dispositivo: string | null = null
        if (input.servicio_id) {
            const equipo = (await t.trx
                .from('integraciones.equipos_servicio as e')
                .join('core.servicios as s', 's.id', 'e.servicio_id')
                .where('e.servicio_id', input.servicio_id)
                .where('s.empresa_id', empresaId)
                .select('e.acs_device_id')
                .first()) as { acs_device_id: string | null } | null
            if (!equipo?.acs_device_id) {
                throw new Problema(
                    422,
                    'equipo_sin_acs',
                    'Sin equipo en el ACS',
                    'El servicio no tiene un equipo registrado en el ACS',
                )
            }
            dispositivo = equipo.acs_device_id
        }
        let lectura: genieacs.LecturaParametro | null = null
        let error: string | null = null
        const enVivo = dispositivo !== null
        try {
            if (dispositivo) {
                const r = await genieacs.tarea(
                    acs.genieacs,
                    dispositivo,
                    genieacs.getParametros([fila.ruta]),
                    input.servicio_id ?? null,
                )
                if (r === 'rechazada') {
                    error = `El equipo no tiene el parámetro ${fila.ruta} (falla de TR-069)`
                } else if (r === 'sin_respuesta') error = 'El equipo no abrió sesión con el ACS a tiempo'
                if (!error) {
                    lectura = await genieacs.leerParametro(
                        acs.genieacs,
                        dispositivo,
                        fila.ruta,
                        input.servicio_id ?? null,
                    )
                }
            } else {
                lectura = await genieacs.parametroDeModelo(acs.genieacs, fila.modelo, fila.ruta)
                if (!lectura) error = `El ACS no tiene ningún equipo de la clase ${fila.modelo}`
            }
        } catch (e) {
            if (!(e instanceof ErrorEquipos)) throw e
            error = mensajeErrorSeguro(e)
        }
        if (!error && lectura && !lectura.existe) error = `El equipo no informó el parámetro ${fila.ruta}`
        if (!error && lectura?.escribible === false) error = `El parámetro ${fila.ruta} no se puede escribir`
        const valor = lectura?.existe ? lectura.valor : null
        const estado =
            valor === null
                ? null
                : genieacs.mismoValorTr069(valor, fila.valor_encendido)
                  ? 'encendido'
                  : genieacs.mismoValorTr069(valor, fila.valor_apagado)
                    ? 'apagado'
                    : 'otro'
        if (!error && estado === 'otro') {
            error = `El valor leído (${valor}) no es ni el de encendido ni el de apagado`
        }
        const ok = error === null
        const [actualizada] = (await t.trx
            .from(TABLA_MODELOS_CATV)
            .where('id', fila.id)
            .update(
                {
                    probado_en: new Date(),
                    prueba_ok: ok,
                    prueba_error: error,
                    prueba_valor: valor,
                    prueba_dispositivo: lectura?.dispositivo ?? dispositivo,
                    updated_at: new Date(),
                },
                ['*'],
            )) as FilaModeloCatv[]
        if (fila.prueba_ok !== ok) {
            await t.emit('equipos.config_cambiada', {
                sistema: 'acs',
                empresa_id: empresaId,
                instancia_id: null,
                accion: 'modelo_catv',
                campos: ['prueba_ok'],
                operativa: true,
                modelo_catv_id: Number(fila.id),
                cambio: 'probado',
            })
        }
        return {
            ok,
            dispositivo: lectura?.dispositivo ?? dispositivo,
            valor,
            estado,
            escribible: lectura?.escribible ?? null,
            en_vivo: enVivo,
            error,
            modelo: vistaModeloCatv(actualizada!),
        }
    }
}
