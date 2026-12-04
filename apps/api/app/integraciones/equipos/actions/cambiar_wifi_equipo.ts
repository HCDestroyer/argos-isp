import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ErrorEquipos } from '#integraciones/equipos/http'
import * as smartolt from '#integraciones/equipos/smartolt'
import * as genieacs from '#integraciones/equipos/genieacs'
import {
    EquipoSinGestion,
    EquipoSinRespuesta,
    WifiInvalido,
    validarWifi,
} from '#integraciones/equipos/equipos'
import {
    EquipoFueraDeLinea,
    problemaDeSmartOlt,
    resolverFuente,
    servicioDelEquipo,
    type FuenteEquipo,
} from '#integraciones/equipos/tr069'
import { ReglaNegocio } from '#shared/errores'
import { capacidadesDelServicio, exigirCapacidadOnu } from '#integraciones/equipos/tipos_onu'

export interface EntradaCambiarWifiEquipo {
    servicio_id: number
    /** banda cuyo SSID principal cambia (SmartOLT); `ambas` = 2.4 y 5 GHz (si la ONU tiene 5 GHz) */
    banda: '2.4' | '5' | 'ambas'
    ssid?: string | null
    clave?: string | null
}

export interface SalidaCambiarWifiEquipo {
    fuente: FuenteEquipo
    /** puertos Wi-Fi que cambiaron (SmartOLT); vacío por el ACS o si ya tenían esos valores */
    puertos: string[]
    sin_cambios: boolean
    /** aviso de SmartOLT (p. ej. quitó espacios al inicio o al final de la clave) */
    aviso: string | null
}

/**
 * `servicios.cambiar_wifi_equipo` (`POST /servicios/:id/equipo/wifi`, panel; contrato §10.5).
 *
 * Cambia el SSID, la clave o los dos **en el acto** por la fuente del equipo (§10.2):
 * - `smartolt_tr069`: `set_wifi_settings` del SSID principal de la banda (o de las dos). SmartOLT pide la
 *   ONU en línea y ligada a su ACS (`409 equipo_fuera_de_linea`), acepta 5 cambios por ONU y hora
 *   (`429 demasiados_cambios_wifi`) y valida SSID y clave con sus reglas (`422 wifi_invalido`).
 * - `acs`: `setParameterValues` del SSID 1 en GenieACS (la banda no aplica).
 * - `smartolt_omci` o sin equipo: `409 equipo_sin_gestion`.
 *
 * Un 200 de SmartOLT dice que guardó el cambio y lo mandó a la ONU, no que la ONU ya lo aplicó (la
 * lectura con `vivo` lo confirma). La clave nunca se audita (`***`) ni sale en el evento. Emite
 * `equipo.accion_realizada`. Cada llamada queda en `audit.red`.
 */
export default class CambiarWifiEquipo extends DomainAction<
    EntradaCambiarWifiEquipo,
    SalidaCambiarWifiEquipo
> {
    readonly nombre = 'servicios.cambiar_wifi_equipo'
    protected override readonly camposEntradaOcultos = ['clave']

    protected async handle(
        input: EntradaCambiarWifiEquipo,
        t: Transaccion,
    ): Promise<SalidaCambiarWifiEquipo> {
        const servicio = await servicioDelEquipo(t, input.servicio_id)
        validarWifi({ ssid: input.ssid, clave: input.clave })
        let salida: SalidaCambiarWifiEquipo
        try {
            const r = await resolverFuente(input.servicio_id, servicio.empresa_id, {
                leer: true,
                descubrir: true,
                cliente: t.trx,
            })
            if (r.fuente === 'smartolt_tr069' && r.instancia?.config && r.equipo?.smartolt_external_id) {
                if (r.estado_tr069 !== 'activo') {
                    throw new EquipoFueraDeLinea('La ONU todavía no se conectó al TR-069 de SmartOLT')
                }
                // §10.10: el modelo de la ONU dice si tiene Wi-Fi (genérica o sin SSID: 422, sin llamar)
                exigirCapacidadOnu(await capacidadesDelServicio(input.servicio_id, t.trx), 'wifi')
                const v = smartolt.wifiValidoSmartOlt({ ssid: input.ssid, clave: input.clave })
                if (!v.ssid || !v.clave) {
                    throw new WifiInvalido([
                        ...(v.ssid
                            ? []
                            : [
                                  {
                                      field: 'ssid',
                                      rule: 'formato',
                                      message: 'SSID de 1 a 32, sin tildes ni «&»',
                                  },
                              ]),
                        ...(v.clave
                            ? []
                            : [
                                  {
                                      field: 'clave',
                                      rule: 'formato',
                                      message: 'Clave de 8 a 32 caracteres ASCII',
                                  },
                              ]),
                    ])
                }
                const bandas: Array<'2.4' | '5'> = input.banda === 'ambas' ? ['2.4', '5'] : [input.banda]
                salida = { fuente: 'smartolt_tr069', puertos: [], sin_cambios: true, aviso: null }
                for (const banda of bandas) {
                    try {
                        const c = await smartolt.cambiarWifi(
                            r.instancia.config,
                            r.equipo.smartolt_external_id,
                            { banda, ssid: input.ssid, clave: input.clave },
                            input.servicio_id,
                        )
                        salida.puertos.push(...c.puertos)
                        salida.sin_cambios = salida.sin_cambios && c.sin_cambios
                        salida.aviso = salida.aviso ?? c.aviso
                    } catch (error) {
                        const sinBanda =
                            error instanceof smartolt.ErrorSmartOlt && error.codigo === 'wifi_band_not_found'
                        if (!(sinBanda && input.banda === 'ambas' && banda === '5')) throw error
                    }
                }
            } else if (r.fuente === 'acs' && r.acs.genieacs && r.equipo?.acs_device_id) {
                const acs = r.acs.genieacs
                const disp = await genieacs.porId(acs, r.equipo.acs_device_id, input.servicio_id)
                if (!disp) throw new EquipoSinGestion(null, 'El equipo ya no está registrado en el ACS')
                const p = genieacs.PARAMETROS[disp.modelo_datos ?? 'tr098']
                const valores: Array<[string, string]> = []
                if (input.ssid) valores.push([p.ssid, input.ssid])
                if (input.clave) valores.push([p.clave, input.clave])
                const tarea = await genieacs.tarea(
                    acs,
                    disp.id,
                    genieacs.setParametros(valores),
                    input.servicio_id,
                )
                if (tarea === 'sin_respuesta') {
                    throw new EquipoSinRespuesta('El equipo no respondió al ACS a tiempo')
                }
                if (tarea === 'rechazada') {
                    throw new ReglaNegocio(
                        'El equipo rechazó la configuración por TR-069',
                        'rechazado_por_equipo',
                    )
                }
                salida = { fuente: 'acs', puertos: [], sin_cambios: false, aviso: null }
            } else {
                throw new EquipoSinGestion(
                    null,
                    'El Wi-Fi de este equipo no se gestiona: ni TR-069 de SmartOLT activo ni registrado en el ACS',
                )
            }
        } catch (error) {
            if (error instanceof smartolt.ErrorSmartOlt || error instanceof ErrorEquipos) {
                throw problemaDeSmartOlt(error)
            }
            throw error
        }
        await t.trx.from('integraciones.equipos_lecturas').where('servicio_id', input.servicio_id).delete()
        t.anotarAuditoria({ fuente: salida.fuente, banda: input.banda, puertos: salida.puertos })
        await t.emit('equipo.accion_realizada', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            accion: 'cambiar_wifi',
            fuente: salida.fuente,
            encolada: false,
        })
        return salida
    }
}
