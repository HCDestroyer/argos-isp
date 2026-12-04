import { DomainAction, type Transaccion } from '#shared/domain_action'
import { descifrar } from '#shared/cifrado'
import { NoEncontrado, Problema } from '#shared/errores'
import { equipoDelServicio } from '#integraciones/equipos/equipos_cliente'

export interface SalidaVerClave {
    equipo_id: number
    rol: string
    usuario: string | null
    clave: string
}

/**
 * `equipos_cliente.ver_clave` (`POST /servicios/:id/equipos-cliente/:equipoId/ver-clave`; §10.15): devuelve
 * la clave en claro a quien tiene el permiso (de fábrica admin y técnico; se puede dar a cualquier rol).
 * **Siempre** queda en `audit.acciones` quién, cuándo y de qué equipo; la auditoría guarda solo el
 * resultado (`ok`), nunca la clave. Sin idempotencia (la respuesta no se guarda) y nunca con el token de
 * Iris (403 en la ruta). Sin evento: ver no cambia nada.
 */
export default class VerClaveEquipoCliente extends DomainAction<
    { servicio_id: number; equipo_id: number },
    SalidaVerClave
> {
    readonly nombre = 'equipos_cliente.ver_clave'

    protected async handle(
        input: { servicio_id: number; equipo_id: number },
        t: Transaccion,
    ): Promise<SalidaVerClave> {
        const fila = await equipoDelServicio(t, input.servicio_id, input.equipo_id)
        if (!fila.clave_cifrada) throw new NoEncontrado('Este equipo no tiene clave guardada')
        let clave: string
        try {
            clave = descifrar(fila.clave_cifrada)
        } catch {
            throw new Problema(
                409,
                'clave_ilegible',
                'No se pudo leer la clave',
                'La clave guardada no se pudo descifrar (¿cambió la llave del servidor?): vuelve a anotarla',
            )
        }
        t.anotarAuditoria({ rol: fila.rol })
        return { equipo_id: Number(fila.id), rol: fila.rol, usuario: fila.usuario, clave }
    }
}
