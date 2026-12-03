import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { ErrorEquipos } from '#integraciones/equipos/http'
import * as smartolt from '#integraciones/equipos/smartolt'
import { EquipoSinGestion } from '#integraciones/equipos/equipos'
import { capacidadesDelServicio, exigirCapacidadOnu } from '#integraciones/equipos/tipos_onu'
import {
    EquipoFueraDeLinea,
    problemaDeSmartOlt,
    resolverFuente,
    servicioDelEquipo,
} from '#integraciones/equipos/tr069'

export interface EntradaClaveWeb {
    servicio_id: number
    usuario?: string | null
    clave?: string | null
}

/**
 * `servicios.cambiar_clave_web_equipo` (`POST /servicios/:id/equipo/clave-web`, panel; contrato §10.5,
 * PM 3 dic 2026): cambia el usuario, la clave o los dos de la página web de la ONU
 * (`change_web_user_pass` de SmartOLT). **Solo personal**: admin y técnico; nunca el portal del cliente
 * ni Iris (la ruta responde `403 solo_panel` al token de Iris y el permiso no está en sus alcances).
 *
 * - Pide la ONU con el TR-069 de SmartOLT activo (`409 equipo_sin_gestion` / `equipo_fuera_de_linea`).
 * - Reglas de SmartOLT: usuario de 5 a 16 y clave de 8 a 16, solo letras y dígitos (`422`).
 * - La clave nunca se guarda ni se registra: `***` en `audit.acciones` y en `audit.red`, y no sale en
 *   la respuesta ni en el evento. Emite `equipo.accion_realizada` (`cambiar_clave_web`).
 */
export default class CambiarClaveWebEquipo extends DomainAction<EntradaClaveWeb, { cambiado: true }> {
    readonly nombre = 'servicios.cambiar_clave_web_equipo'
    protected override readonly camposEntradaOcultos = ['clave']

    protected async handle(input: EntradaClaveWeb, t: Transaccion): Promise<{ cambiado: true }> {
        const servicio = await servicioDelEquipo(t, input.servicio_id)
        const errores: ErrorCampo[] = []
        if (!input.usuario && !input.clave) {
            errores.push({
                field: 'clave',
                rule: 'requerido',
                message: 'Manda el usuario, la clave o los dos',
            })
        }
        const v = smartolt.claveWebValida(input.usuario, input.clave)
        if (!v.usuario) {
            errores.push({ field: 'usuario', rule: 'formato', message: 'Usuario de 5 a 16 letras o dígitos' })
        }
        if (!v.clave) {
            errores.push({ field: 'clave', rule: 'formato', message: 'Clave de 8 a 16 letras o dígitos' })
        }
        if (errores.length > 0) throw new ValidacionFallida(errores)
        try {
            const r = await resolverFuente(input.servicio_id, servicio.empresa_id, {
                leer: true,
                descubrir: true,
                cliente: t.trx,
            })
            if (r.fuente !== 'smartolt_tr069' || !r.instancia?.config || !r.equipo?.smartolt_external_id) {
                throw new EquipoSinGestion(
                    null,
                    'La clave web de la ONU solo se cambia por el TR-069 de SmartOLT y esta ONU no lo tiene activo',
                )
            }
            exigirCapacidadOnu(await capacidadesDelServicio(input.servicio_id, t.trx), 'tr069')
            if (r.estado_tr069 !== 'activo') {
                throw new EquipoFueraDeLinea('La ONU todavía no se conectó al TR-069 de SmartOLT')
            }
            await smartolt.cambiarClaveWeb(
                r.instancia.config,
                r.equipo.smartolt_external_id,
                { usuario: input.usuario, clave: input.clave },
                input.servicio_id,
            )
        } catch (error) {
            if (error instanceof smartolt.ErrorSmartOlt || error instanceof ErrorEquipos) {
                throw problemaDeSmartOlt(error)
            }
            throw error
        }
        t.anotarAuditoria({
            fuente: 'smartolt_tr069',
            cambia_usuario: Boolean(input.usuario),
            cambia_clave: Boolean(input.clave),
        })
        await t.emit('equipo.accion_realizada', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            accion: 'cambiar_clave_web',
            fuente: 'smartolt_tr069',
            encolada: false,
        })
        return { cambiado: true }
    }
}
