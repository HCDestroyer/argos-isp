import { randomBytes } from 'node:crypto'
import type { Almacen, CoaFallido, FilaRed, SesionActiva, SesionPorId } from '../src/almacen.ts'
import { cifrar } from '../src/cifrado.ts'
import type { ServicioActual } from '../src/decision.ts'
import type { Log } from '../src/dispatcher.ts'

export const CLAVE = randomBytes(32)
export const SECRET = 'secreto-del-router'

export const RATE_ACTIVO = '5120k/20480k 0/0 0/0 0/0 8 5120k/20480k'
export const RATE_LIMITADO = '1024k/2048k 0/0 0/0 0/0 8 1024k/2048k'

/**
 * Timeout del NAS simulado en las pruebas que esperan ACK: holgado para una máquina cargada (CI con
 * varias suites a la vez). Solo las pruebas de timeout y reintentos usan uno corto, y solo ellas
 * afirman el número exacto de intentos.
 */
export const TIMEOUT_ACK_MS = 2000
export const TIMEOUT_CORTO_MS = 150

export const SUSPENDIDO = { rateLimit: '256k/256k', addressList: 'suspendidos', filterId: 'argos-corte.in' }

export const silencio: Log = { info: () => {}, warn: () => {}, error: () => {} }

export function servicio(parcial: Partial<ServicioActual> = {}): ServicioActual {
    return {
        servicio_id: 101,
        estado: 'activo',
        // Cadenas de `velocidad.ts` (A1) para un plan 5M/20M con limitado 1M/2M, reuso 1 y prioridad 8
        rate_limit: RATE_ACTIVO,
        rate_limit_limitado: RATE_LIMITADO,
        ...parcial,
    }
}

export function sesion(parcial: Partial<SesionActiva> = {}): SesionActiva {
    return {
        id: 1,
        nas_ip: '127.0.0.1',
        acct_session_id: '81a00003',
        user_ppp: 'cliente-101',
        router_id: 1,
        radius_secret: cifrar(SECRET, CLAVE),
        prefijo_enlace_v6: null,
        prefijo_delegado_v6: null,
        ...parcial,
    }
}

/** `audit.red` y `audit.outbox` en memoria. */
export class AlmacenMemoria implements Almacen {
    servicios = new Map<number, ServicioActual>()
    sesiones = new Map<number, SesionActiva[]>()
    /** sesiones abiertas por id (desconexión manual) */
    abiertas = new Map<number, SesionPorId>()
    readonly red: FilaRed[] = []
    readonly outbox: Array<{ payload: CoaFallido; requestId: string | null }> = []

    async servicio(id: number) {
        return this.servicios.get(id) ?? null
    }

    /** Opciones con las que se pidió cada lista de sesiones (filtro de credenciales). */
    readonly pedidas: Array<{ servicio_id: number; antesDelEvento?: string }> = []

    async sesionesActivas(id: number, opciones: { antesDelEvento?: string } = {}) {
        this.pedidas.push({ servicio_id: id, ...opciones })
        return this.sesiones.get(id) ?? []
    }

    async sesionAbierta(id: number) {
        return this.abiertas.get(id) ?? null
    }

    /** servicios y routers de una empresa demo (`empresaDemo`) */
    readonly demo = { servicios: new Set<number>(), routers: new Set<number>() }

    async empresaDemo(servicioId: number | null, routerId: number | null) {
        return (
            (servicioId !== null && this.demo.servicios.has(servicioId)) ||
            (routerId !== null && this.demo.routers.has(routerId))
        )
    }

    async yaProcesado(eventoId: string, servicioId: number | null, sesionId: number) {
        return this.red.some(
            (f) =>
                f.servicio_id === servicioId &&
                f.comando.evento_id === eventoId &&
                f.comando.sesion_id === sesionId &&
                (f.ok || f.respuesta.final === true),
        )
    }

    /** `network.routers_contacto` simulado: último contacto por router */
    readonly contactos = new Map<number, Date>()
    /** hora de cada fila de `red` (para la ventana de `nasCaido`) */
    readonly horas: Date[] = []

    async nasCaido(routerId: number | null, nasIp: string, ventanaMs: number) {
        for (let i = this.red.length - 1; i >= 0; i--) {
            const f = this.red[i]!
            const hora = this.horas[i]!
            if (Date.now() - hora.getTime() >= ventanaMs) return null
            const destino =
                routerId === null
                    ? f.router_id === null && f.comando.nas_ip === nasIp
                    : f.router_id === routerId
            const resultado = String(f.respuesta.resultado)
            if (
                !destino ||
                f.respuesta.final !== true ||
                !['ack', 'nak', 'timeout', 'error'].includes(resultado)
            )
                continue
            if (resultado !== 'timeout' && resultado !== 'error') return null
            const contacto = routerId === null ? undefined : this.contactos.get(routerId)
            return contacto && contacto > hora ? null : hora.toISOString()
        }
        return null
    }

    async registrar(fila: FilaRed, fallido?: { payload: CoaFallido; requestId: string | null }) {
        this.red.push(fila)
        this.horas.push(new Date())
        if (fallido) this.outbox.push(fallido)
    }
}
