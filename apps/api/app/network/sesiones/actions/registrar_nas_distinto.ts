import { DomainAction, type Transaccion } from '#shared/domain_action'
import type { RechazoNas } from '#network/sesiones/registro'
import { nasAjeno, registrarNasAjeno } from '#network/sesiones/nas'

export interface ResultadoNasDistinto {
    registrado: boolean
}

/**
 * RADIUS-9 (auditoría de seguridad dic-2026): el NAS no es el router del servicio (`nas_distinto`) y
 * `aaa` respondió Access-Reject (modo `rechazar`) o siguió como siempre y solo avisa (modo `registrar`). Lo vuelve a comprobar contra Postgres (el registro de Redis pudo quedar
 * atrás) y deja la fila en `audit.red` (tipo `radius`), que se ve en `GET /red/eventos`.
 *
 * Sin fila en `audit.acciones` en el éxito (`auditarExito`): la fila de `audit.red` es el registro, y un
 * PPPoE rechazado reintenta cada pocos segundos (`aaa` deduplica por ventana de 10 min). Los errores se
 * auditan siempre.
 */
export default class RegistrarNasDistinto extends DomainAction<RechazoNas, ResultadoNasDistinto> {
    readonly nombre = 'sesiones.registrar_nas_distinto'

    protected override auditarExito(): boolean {
        return false
    }

    protected async handle(r: RechazoNas, t: Transaccion): Promise<ResultadoNasDistinto> {
        const ajeno = await nasAjeno(t.trx, {
            tipo: 'Start',
            nas_ip: r.nas_ip ?? '',
            user_ppp: r.user_ppp,
            nas_router_id: r.nas_router_id,
        })
        if (!ajeno) return { registrado: false }
        await registrarNasAjeno(t.trx, ajeno, {
            operacion: 'access-request',
            user_ppp: r.user_ppp,
            nas_ip: r.nas_ip,
            request_id: t.ctx.requestId,
            modo: r.modo,
        })
        return { registrado: true }
    }
}
