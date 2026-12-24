import type { Almacen, SesionActiva } from './almacen.ts'
import { descifrar } from './cifrado.ts'
import type { ModoSuspension, ModoSuspensionIpv6, PerfilSuspendido } from './config.ts'
import {
    decidir,
    decidirVelocidad,
    EVENTOS_COA,
    leerDesconexion,
    leerEvento,
    leerVelocidad,
    type Decision,
} from './decision.ts'
import type { ClienteNas, Respuesta, TipoPaquete } from './nas.ts'
import type { MetricasCoa } from './metricas.ts'
import { cambiaModo, type ResultadoModo } from './modo_suspension.ts'

/**
 * coa-dispatcher: por cada `servicio.estado_cambiado` / `servicio.config_cambiada` decide CoA o
 * Disconnect (`decision.ts`), lo manda a cada sesión abierta del servicio (`nas_ip` y secret
 * actuales del router de la sesión; `almacen.ts`) y registra cada intento en `audit.red`.
 *
 * - Reintentos: hasta `reintentos` más tras el primer envío, con backoff exponencial, solo ante
 *   timeout o error de red. Un NAK es respuesta definitiva del NAS (p. ej. sesión inexistente).
 * - Si no hay ACK (NAK, reintentos agotados, NAS sin secret), `coa.fallido` por outbox.
 * - Idempotente por `id` del evento: una sesión que ya terminó para ese evento no se vuelve a tocar
 *   (un evento duplicado no desconecta dos veces).
 * - Si falla Postgres, `procesar` lanza: el consumidor no hace XACK y el evento se reintenta.
 * - `portal.config_cambiada` con `modo_suspension` (o sin `campos`): relee el modo de suspensión del
 *   panel (`modo_suspension.ts`); aplica desde la siguiente suspensión.
 */

/** Modo de suspensión que cambia en caliente (`ModoSuspensionVigente`). */
export interface FuenteModoSuspension {
    readonly valor: ModoSuspension
    releer(): Promise<ResultadoModo>
}

/** Evento de configuración del portal de corte (A5, `ConfigurarPortalCorte`). */
export const EVENTO_PORTAL = 'portal.config_cambiada'

export interface EventoEntrante {
    id: number | string
    evento: string
    payload: Record<string, unknown>
    requestId?: string | null
}

export interface Log {
    info(obj: object, msg: string): void
    warn(obj: object, msg: string): void
    error(obj: object, msg: string): void
}

export interface OpcionesDispatcher {
    almacen: Almacen
    nas: ClienteNas
    claveSecretos: Buffer
    suspendido: PerfilSuspendido
    /** `COA_SUSPENDER_CON_IPV6` (ver `config.ts`; el entorno da `disconnect` por defecto); sin valor, `coa` */
    suspenderConIpv6?: ModoSuspensionIpv6
    /**
     * Modo de suspensión: fijo (`COA_SUSPENDER`, pruebas) o el configurado en el panel
     * (`ModoSuspensionVigente`, que relee con `portal.config_cambiada`); sin valor, `coa`.
     */
    suspender?: ModoSuspension | FuenteModoSuspension
    puertoNas: number
    timeoutMs: number
    reintentos: number
    /** espera base del backoff (ms): esperaMs, 2·esperaMs, 4·esperaMs… */
    esperaMs: number
    /** tope de cada espera del backoff (ms); sin valor, sin tope */
    esperaMaxMs?: number
    /**
     * Router caído: tras agotar los reintentos con `timeout` o `error`, durante esta ventana (ms) no se
     * le vuelve a enviar nada (`nas_caido` en `audit.red`, sin otro `coa.fallido`) salvo que el router
     * dé señales (accounting o sondeo). 0 o sin valor: siempre se intenta.
     */
    nasCaidoMs?: number
    log: Log
    metricas?: MetricasCoa
}

export interface ResultadoSesion {
    sesion_id: number
    tipo: TipoPaquete
    resultado:
        | Respuesta['resultado']
        | 'sin_secret'
        | 'sin_rate_limit'
        | 'ya_procesado'
        | 'nas_caido'
        | 'omitido'
    intentos: number
}

export interface ResultadoProcesar {
    decision: Decision | null
    sesiones: ResultadoSesion[]
}

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms))

export class Dispatcher {
    readonly nombre = 'coa'
    readonly #op: OpcionesDispatcher

    constructor(opciones: OpcionesDispatcher) {
        this.#op = opciones
    }

    acepta(evento: string): boolean {
        return evento === EVENTO_PORTAL || (EVENTOS_COA as readonly string[]).includes(evento)
    }

    /** Modo de suspensión vigente en este momento (se lee en cada decisión). */
    get modoSuspension(): ModoSuspension {
        const s = this.#op.suspender
        if (s === undefined) return 'coa'
        return typeof s === 'string' ? s : s.valor
    }

    async procesar(entrada: EventoEntrante): Promise<ResultadoProcesar> {
        if (entrada.evento === EVENTO_PORTAL) return this.#portal(entrada)
        if (entrada.evento === 'sesion.desconexion_solicitada') return this.#desconectar(entrada)
        if (entrada.evento === 'sesion.velocidad_solicitada') return this.#velocidad(entrada)
        const evento = leerEvento(entrada.evento, entrada.payload)
        if (!evento) return { decision: null, sesiones: [] }
        const eventoId = String(entrada.id)
        const { almacen, log } = this.#op

        const servicio = await almacen.servicio(evento.servicio_id)
        const decision = decidir(evento, servicio, this.#op.suspendido)
        if (decision.accion === 'nada') {
            log.info(
                {
                    evento_id: eventoId,
                    request_id: entrada.requestId ?? null,
                    servicio_id: evento.servicio_id,
                    razon: decision.razon,
                },
                'coa: nada que enviar',
            )
            return { decision, sesiones: [] }
        }

        // Credenciales: solo las sesiones abiertas antes del cambio (las nuevas ya entraron con ellas).
        const credenciales =
            evento.evento === 'servicio.config_cambiada' && evento.campos.includes('credenciales')
        const sesiones = await almacen.sesionesActivas(
            evento.servicio_id,
            credenciales ? { antesDelEvento: eventoId } : undefined,
        )
        if (sesiones.length === 0) {
            log.info(
                {
                    evento_id: eventoId,
                    request_id: entrada.requestId ?? null,
                    servicio_id: evento.servicio_id,
                },
                'coa: sin sesión activa',
            )
        }
        const resultados: ResultadoSesion[] = []
        for (const sesion of sesiones) {
            resultados.push(
                await this.#enviarASesion(
                    entrada,
                    eventoId,
                    evento.servicio_id,
                    sesion,
                    this.#paraSesion(decision, sesion),
                ),
            )
        }
        return { decision, sesiones: resultados }
    }

    /**
     * Ajuste por sesión: con `suspenderConIpv6 = disconnect`, una sesión con prefijo IPv6 se suspende
     * con Disconnect (al reconectar entra con el perfil `suspendido`, que sí mete el /64 y el /56 en la
     * address-list IPv6 y permite el redirect a `/corte`). Sin IPv6 sigue por CoA.
     */
    #paraSesion(
        decision: Exclude<Decision, { accion: 'nada' }>,
        sesion: SesionActiva,
    ): Exclude<Decision, { accion: 'nada' }> {
        if (decision.accion === 'coa' && decision.suspender && this.modoSuspension === 'disconnect') {
            return {
                accion: 'disconnect',
                razon: `${decision.razon} (reconecta con el perfil suspendido y sin sus conexiones abiertas)`,
            }
        }
        if (
            decision.accion === 'coa' &&
            decision.suspender &&
            this.#op.suspenderConIpv6 === 'disconnect' &&
            (sesion.prefijo_enlace_v6 !== null || sesion.prefijo_delegado_v6 !== null)
        ) {
            return {
                accion: 'disconnect',
                razon: `${decision.razon} (sesión con IPv6: reconecta con el perfil suspendido)`,
            }
        }
        return decision
    }

    /**
     * `portal.config_cambiada`: el payload nunca trae el valor, así que se relee la API. Idempotente
     * (releer da siempre el valor vigente). Si la API falla se conserva el último valor (lo registra
     * `ModoSuspensionVigente`) y el evento se confirma igual: no hay sesiones que tocar.
     */
    async #portal(entrada: EventoEntrante): Promise<ResultadoProcesar> {
        const s = this.#op.suspender
        const releer = typeof s === 'object' && cambiaModo(entrada.payload)
        if (releer) await s.releer()
        const decision: Decision = {
            accion: 'nada',
            razon: releer ? `modo de suspensión: ${this.modoSuspension}` : 'no cambia el modo de suspensión',
        }
        this.#op.log.info(
            { evento_id: String(entrada.id), request_id: entrada.requestId ?? null, razon: decision.razon },
            'coa: configuración del portal de corte',
        )
        return { decision, sesiones: [] }
    }

    /**
     * Desconexión manual: un Disconnect-Request a la sesión del evento si sigue abierta. Si ya
     * terminó (el cliente se fue o la cortó otro evento) no hay nada que mandar.
     */
    async #desconectar(entrada: EventoEntrante): Promise<ResultadoProcesar> {
        const evento = leerDesconexion(entrada.payload)
        const eventoId = String(entrada.id)
        const sesion = await this.#op.almacen.sesionAbierta(evento.sesion_id)
        if (!sesion) {
            const decision: Decision = { accion: 'nada', razon: 'la sesión ya terminó' }
            this.#op.log.info(
                {
                    evento_id: eventoId,
                    request_id: entrada.requestId ?? null,
                    sesion_id: evento.sesion_id,
                    razon: decision.razon,
                },
                'coa: nada que enviar',
            )
            return { decision, sesiones: [] }
        }
        const decision: Decision = {
            accion: 'disconnect',
            razon: evento.motivo ? `manual: ${evento.motivo}` : 'manual',
        }
        const resultado = await this.#enviarASesion(entrada, eventoId, sesion.servicio_id, sesion, decision)
        return { decision, sesiones: [resultado] }
    }

    /**
     * Sincronizar plan: CoA con el rate-limit nuevo a esa sesión si sigue abierta y el servicio sigue
     * en el estado del evento. Nunca Disconnect.
     */
    async #velocidad(entrada: EventoEntrante): Promise<ResultadoProcesar> {
        const evento = leerVelocidad(entrada.payload)
        const eventoId = String(entrada.id)
        const sesion = await this.#op.almacen.sesionAbierta(evento.sesion_id)
        const decision: Decision = sesion
            ? decidirVelocidad(evento, await this.#op.almacen.servicio(evento.servicio_id))
            : { accion: 'nada', razon: 'la sesión ya terminó' }
        if (decision.accion === 'nada' || !sesion) {
            this.#op.log.info(
                {
                    evento_id: eventoId,
                    request_id: entrada.requestId ?? null,
                    sesion_id: evento.sesion_id,
                    razon: decision.razon,
                },
                'coa: nada que enviar',
            )
            return { decision, sesiones: [] }
        }
        const resultado = await this.#enviarASesion(entrada, eventoId, evento.servicio_id, sesion, decision)
        return { decision, sesiones: [resultado] }
    }

    async #enviarASesion(
        entrada: EventoEntrante,
        eventoId: string,
        servicioId: number | null,
        sesion: SesionActiva,
        decision: Exclude<Decision, { accion: 'nada' }>,
    ): Promise<ResultadoSesion> {
        const { almacen, log } = this.#op
        const tipo: TipoPaquete = decision.accion
        if (await almacen.yaProcesado(eventoId, servicioId, sesion.id)) {
            return { sesion_id: sesion.id, tipo, resultado: 'ya_procesado', intentos: 0 }
        }

        const atributos: Record<string, string> = {
            'User-Name': sesion.user_ppp,
            'Acct-Session-Id': sesion.acct_session_id,
            ...(decision.accion === 'coa' ? decision.atributos : {}),
        }
        const comando = {
            evento_id: eventoId,
            evento: entrada.evento,
            razon: decision.razon,
            sesion_id: sesion.id,
            nas_ip: sesion.nas_ip,
            // El router cambió de IP desde el Start (túnel WireGuard): queda la IP vieja para auditar.
            ...(sesion.nas_ip_sesion && sesion.nas_ip_sesion !== sesion.nas_ip
                ? { nas_ip_sesion: sesion.nas_ip_sesion }
                : {}),
            puerto: this.#op.puertoNas,
            atributos,
        }
        const fallar = (error: string) => ({
            payload: { servicio_id: servicioId, nas_ip: sesion.nas_ip, tipo, error },
            requestId: entrada.requestId ?? null,
        })

        const sinEnviar = async (resultado: 'sin_secret' | 'sin_rate_limit', error: string) => {
            await almacen.registrar(
                {
                    tipo,
                    router_id: sesion.router_id,
                    servicio_id: servicioId,
                    comando: { ...comando, intento: 0 },
                    respuesta: { resultado, error, final: true },
                    ok: false,
                },
                fallar(error),
            )
            log.error(
                {
                    evento_id: eventoId,
                    request_id: entrada.requestId ?? null,
                    servicio_id: servicioId,
                    nas: sesion.nas_ip,
                    error,
                },
                'coa.fallido',
            )
            this.#op.metricas?.envio(tipo, resultado)
            return { sesion_id: sesion.id, tipo, resultado, intentos: 0 }
        }

        // Empresa de demostración: a su NAS no se le manda nada nunca (ni CoA ni Disconnect). Queda la
        // fila `omitido` (final: un evento repetido no vuelve a evaluarse) y no hay `coa.fallido`.
        if (await almacen.empresaDemo?.(servicioId, sesion.router_id)) {
            await almacen.registrar({
                tipo,
                router_id: sesion.router_id,
                servicio_id: servicioId,
                comando: { ...comando, intento: 0 },
                respuesta: {
                    resultado: 'omitido',
                    motivo: 'empresa_demo',
                    error: 'empresa de demostración: su NAS nunca se contacta',
                    final: true,
                },
                ok: false,
            })
            log.info(
                {
                    evento_id: eventoId,
                    request_id: entrada.requestId ?? null,
                    servicio_id: servicioId,
                    nas: sesion.nas_ip,
                    tipo,
                },
                'coa: empresa demo, no se envía',
            )
            this.#op.metricas?.envio(tipo, 'omitido')
            return { sesion_id: sesion.id, tipo, resultado: 'omitido', intentos: 0 }
        }

        // Sin la cadena de A1 no se manda un rate-limit inventado (`registro.ts`).
        if (decision.accion === 'coa' && decision.error) return sinEnviar('sin_rate_limit', decision.error)

        let secret: string | null
        try {
            secret = sesion.radius_secret ? descifrar(sesion.radius_secret, this.#op.claveSecretos) : null
        } catch {
            secret = null
        }
        if (!secret) {
            return sinEnviar(
                'sin_secret',
                sesion.router_id === null
                    ? 'NAS no registrado en network.routers'
                    : 'router sin radius_secret válido',
            )
        }

        // Router caído: ya se agotaron los reintentos contra él hace poco y no ha vuelto. No se insiste
        // (cada envío costaría los reintentos completos) ni se repite `coa.fallido`; queda la fila
        // `nas_caido` y, cuando el router vuelva, `sesiones.reintentar_coa` (API) pide el Disconnect.
        const ventana = this.#op.nasCaidoMs ?? 0
        const caidoDesde =
            ventana > 0 ? await almacen.nasCaido(sesion.router_id, sesion.nas_ip, ventana) : null
        if (caidoDesde) {
            await almacen.registrar({
                tipo,
                router_id: sesion.router_id,
                servicio_id: servicioId,
                comando: { ...comando, intento: 0 },
                respuesta: {
                    resultado: 'nas_caido',
                    error: `el NAS no responde desde ${caidoDesde}; se reintenta cuando vuelva`,
                    desde: caidoDesde,
                    final: true,
                },
                ok: false,
            })
            log.warn(
                {
                    evento_id: eventoId,
                    request_id: entrada.requestId ?? null,
                    servicio_id: servicioId,
                    nas: sesion.nas_ip,
                    tipo,
                    desde: caidoDesde,
                },
                'coa: NAS caído, no se envía',
            )
            this.#op.metricas?.envio(tipo, 'nas_caido')
            return { sesion_id: sesion.id, tipo, resultado: 'nas_caido', intentos: 0 }
        }

        const maximo = 1 + Math.max(0, this.#op.reintentos)
        for (let intento = 1; ; intento++) {
            const r = await this.#op.nas.enviar({
                tipo,
                nasIp: sesion.nas_ip,
                puerto: this.#op.puertoNas,
                secret,
                atributos,
                timeoutMs: this.#op.timeoutMs,
            })
            const reintentable = r.resultado === 'timeout' || r.resultado === 'error'
            const final = !reintentable || intento >= maximo
            const respuesta = {
                resultado: r.resultado,
                codigo: r.codigo ?? null,
                atributos: r.atributos ?? null,
                error: r.error ?? null,
                rtt_ms: r.rttMs,
                final,
            }
            const fila = {
                tipo,
                router_id: sesion.router_id,
                servicio_id: servicioId,
                comando: { ...comando, intento },
                respuesta,
                ok: r.resultado === 'ack',
            }
            const descripcion = r.resultado === 'nak' ? describirNak(r) : r.resultado
            await almacen.registrar(fila, final && r.resultado !== 'ack' ? fallar(descripcion) : undefined)

            this.#op.metricas?.envio(tipo, r.resultado, r.rttMs)
            const contexto = {
                evento_id: eventoId,
                request_id: entrada.requestId ?? null,
                servicio_id: servicioId,
                nas: sesion.nas_ip,
                tipo,
                intento,
                rtt_ms: r.rttMs,
            }
            if (r.resultado === 'ack') {
                log.info(contexto, `coa: ${r.codigo}`)
                return { sesion_id: sesion.id, tipo, resultado: 'ack', intentos: intento }
            }
            if (final) {
                log.error({ ...contexto, resultado: descripcion }, 'coa.fallido')
                return { sesion_id: sesion.id, tipo, resultado: r.resultado, intentos: intento }
            }
            log.warn({ ...contexto, resultado: r.resultado }, 'coa: reintento')
            const espera = this.#op.esperaMs * 2 ** (intento - 1)
            await dormir(this.#op.esperaMaxMs ? Math.min(espera, this.#op.esperaMaxMs) : espera)
        }
    }
}

function describirNak(r: Respuesta): string {
    const causa = r.atributos?.['Error-Cause']
    return causa ? `${r.codigo}: ${String(causa)}` : (r.codigo ?? 'nak')
}
