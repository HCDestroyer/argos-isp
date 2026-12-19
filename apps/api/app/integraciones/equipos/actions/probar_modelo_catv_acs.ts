import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, Problema, ValidacionFallida } from '#shared/errores'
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

/** La ruta a probar sin guardarla (◆7 del diseño «Configuración de TV»). */
export interface RutaCatvSinGuardar {
    modelo: string
    ruta: string
    valor_encendido: string
    valor_apagado: string
    tipo_valor: genieacs.TipoValorTr069
}

export interface EntradaProbarModeloCatvAcs {
    /** el modelo guardado; sin él va `sin_guardar` */
    id?: number
    /** la ruta todavía sin guardar: se prueba igual y no se guarda nada */
    sin_guardar?: RutaCatvSinGuardar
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
    /** clase de producto del equipo leído (para ver si coincide con el modelo); null sin lectura */
    clase_producto: string | null
    /** el modelo guardado con su última prueba; null al probar sin guardar */
    modelo: VistaModeloCatv | null
}

/**
 * `acs.probar_modelo_catv` (lote T3c): comprueba la ruta TR-069 del CATV de un modelo en un equipo real,
 * **sin cambiar nada**. Con `servicio_id`, pide el valor al equipo (`getParameterValues` con connection
 * request) y lo lee; sin él, lee lo que el ACS guarda de un equipo de esa clase de producto. Guarda el
 * resultado en la fila (`probado_en`, `prueba_ok`, `prueba_error`, `prueba_valor`). No falla si el ACS
 * no responde: devuelve su error. Cada llamada queda en `audit.red`.
 *
 * Con `sin_guardar` (◆7, «Probar» al agregar un modelo) prueba la ruta del cuerpo con las mismas reglas
 * que al guardarla (422 en `ruta` o `valor_apagado`) y **no guarda nada** ni emite eventos: solo la
 * auditoría y `audit.red`. En ningún caso escribe en el equipo (solo `getParameterValues`).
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
        let guardada: FilaModeloCatv | null = null
        let fila: RutaCatvSinGuardar
        if (input.id !== undefined) {
            guardada = (await t.trx
                .from(TABLA_MODELOS_CATV)
                .where('id', input.id)
                .where('empresa_id', empresaId)
                .forUpdate()
                .first()) as FilaModeloCatv | null
            if (!guardada) throw new NoEncontrado('Modelo de CATV no encontrado')
            t.fijarEntidad('modelo_catv', Number(guardada.id))
            fila = guardada
        } else if (input.sin_guardar) {
            fila = validarRutaCatv(input.sin_guardar)
        } else {
            throw new ValidacionFallida([
                { field: 'ruta', rule: 'required', message: 'Falta la ruta a probar' },
            ])
        }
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
        const base: Omit<SalidaProbarModeloCatvAcs, 'modelo'> = {
            ok,
            dispositivo: lectura?.dispositivo ?? dispositivo,
            valor,
            estado,
            escribible: lectura?.escribible ?? null,
            en_vivo: enVivo,
            error,
            clase_producto: lectura?.clase_producto ?? null,
        }
        if (!guardada) return { ...base, modelo: null }
        const [actualizada] = (await t.trx
            .from(TABLA_MODELOS_CATV)
            .where('id', guardada.id)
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
        if (guardada.prueba_ok !== ok) {
            await t.emit('equipos.config_cambiada', {
                sistema: 'acs',
                empresa_id: empresaId,
                instancia_id: null,
                accion: 'modelo_catv',
                campos: ['prueba_ok'],
                operativa: true,
                modelo_catv_id: Number(guardada.id),
                cambio: 'probado',
            })
        }
        return { ...base, modelo: vistaModeloCatv(actualizada!) }
    }
}

/**
 * Las reglas de `acs.guardar_modelo_catv` para una ruta sin guardar: parámetro TR-098 o TR-181 sin
 * comodines (422 en `ruta`) y valores distintos (422 en `valor_apagado`). Devuelve los campos recortados.
 */
export function validarRutaCatv(r: RutaCatvSinGuardar): RutaCatvSinGuardar {
    const ruta = r.ruta.trim()
    const errores = []
    if (!genieacs.RUTA_TR069.test(ruta)) {
        errores.push({
            field: 'ruta',
            rule: 'ruta_tr069',
            message: 'Debe ser un parámetro que empiece con InternetGatewayDevice. o Device., sin comodines',
        })
    }
    if (r.valor_encendido.trim() === r.valor_apagado.trim()) {
        errores.push({
            field: 'valor_apagado',
            rule: 'distinto',
            message: 'El valor de apagado debe ser distinto del de encendido',
        })
    }
    if (errores.length > 0) throw new ValidacionFallida(errores)
    return {
        modelo: r.modelo.trim(),
        ruta,
        valor_encendido: r.valor_encendido.trim(),
        valor_apagado: r.valor_apagado.trim(),
        tipo_valor: r.tipo_valor,
    }
}
