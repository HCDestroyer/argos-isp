import { DomainAction, type Transaccion } from '#shared/domain_action'
import { anotarAccounting } from '#network/sesiones/contacto'
import { nasAjeno, registrarNasAjeno } from '#network/sesiones/nas'
import type { RegistroAccounting } from '#network/sesiones/registro'
import { cerrarSesiones, emitirTerminada } from '#network/sesiones/sesiones'

export interface ResultadoCerrarNas {
    cerradas: number[]
    /** RADIUS-9: la `nas_ip` del paquete es de otro router; no se cerró nada */
    ignorado?: 'nas_ip_ajena'
}

/** Causa con la que se cierran las sesiones de un NAS que avisó Accounting-On/Off. */
export const CAUSA_NAS = 'NAS-Reboot'

/**
 * Accounting `Accounting-On` / `Accounting-Off`: el NAS arrancó o se apaga, así que ninguna de sus
 * sesiones abiertas sigue viva. Las cierra (solo las iniciadas antes del aviso) y emite
 * `sesion.terminada` por cada una.
 */
export default class CerrarSesionesNas extends DomainAction<RegistroAccounting, ResultadoCerrarNas> {
    readonly nombre = 'sesiones.cerrar_nas'

    protected async handle(r: RegistroAccounting, t: Transaccion): Promise<ResultadoCerrarNas> {
        // RADIUS-9: un NAS registrado que mande Accounting-On con la nas_ip de otro cerraría sus sesiones. Se
        // ignora en los dos modos de `RADIUS_NAS_MODO` (`nasAjeno` aquí solo puede dar `nas_ip_ajena`).
        const ajeno = await nasAjeno(t.trx, r)
        if (ajeno) {
            await registrarNasAjeno(t.trx, ajeno, {
                operacion: 'accounting',
                tipo: r.tipo,
                user_ppp: r.user_ppp,
                nas_ip: r.nas_ip,
                request_id: t.ctx.requestId,
            })
            return { cerradas: [], ignorado: 'nas_ip_ajena' }
        }
        // El NAS mandó accounting: contacto del router (Router.en_linea), a lo sumo cada 60 s.
        await anotarAccounting(t.trx, r)
        const cerradas = await cerrarSesiones(
            t,
            {
                // Las de sondeo (router sin RADIUS) no las cierra un Accounting-On/Off.
                sql: "nas_ip = ?::inet AND inicio <= ?::timestamptz AND origen = 'accounting'",
                valores: [r.nas_ip, r.evento_en],
            },
            r.evento_en,
            CAUSA_NAS,
        )
        for (const sesion of cerradas) await emitirTerminada(t, sesion)
        return { cerradas: cerradas.map((s) => s.id) }
    }
}
