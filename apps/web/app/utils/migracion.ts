import type { Problem, Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import * as z from 'zod'

type EventoRedApi = Schema<'EventoRed'>

/**
 * Pantalla "Migración de router" (piloto): lo que el operador vigila mientras un router pasa al
 * nuevo `aaa`. Los números salen de `GET /routers/:id/resumen-sesiones` y los fallos de
 * `GET /red/eventos` (A2); la fecha del cambio se guarda en la API (`marcar-migrado`).
 */

/** Estado de un dato de la pantalla: nunca se muestra el valor salvo en `ok`. */
export type LecturaMigracion<T>
    = | { estado: 'sin_permiso', permiso: string }
        | { estado: 'cargando' }
        | { estado: 'error', problema: Problem }
        | { estado: 'incompleta' }
        | { estado: 'ok', valor: T }

/** Páginas como máximo por lista (200 filas cada una). */
export const MAXIMO_PAGINAS = 25

/** Lee todas las páginas de una lista con cursor, hasta `maximo`. `completa: false` si quedaron más. */
export async function leerTodas<T>(
    pedir: (cursor?: string) => Promise<Resultado<Pagina<T>>>,
    maximo = MAXIMO_PAGINAS,
): Promise<Resultado<{ filas: T[], completa: boolean }>> {
    const filas: T[] = []
    let cursor: string | undefined
    for (let pagina = 0; pagina < maximo; pagina++) {
        const resultado = await pedir(cursor)
        if (!resultado.ok) {
            return resultado
        }
        filas.push(...resultado.data.data)
        if (!resultado.data.nextCursor) {
            return { ok: true, data: { filas, completa: true } }
        }
        cursor = resultado.data.nextCursor
    }
    return { ok: true, data: { filas, completa: false } }
}

/** `2026-10-16T08:30` en hora de Guatemala (UTC−6, sin horario de verano) → instante UTC, o `null`. */
export function instanteGuatemala(local: string): string | null {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) {
        return null
    }
    const fecha = new Date(`${local}:00-06:00`)
    return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString()
}

/** Instante UTC → `2026-10-16T08:30` en hora de Guatemala (para un `datetime-local`). */
export function localGuatemala(instante: string): string {
    return new Date(new Date(instante).getTime() - 6 * 3_600_000).toISOString().slice(0, 16)
}

/** Espejo de `marcarMigradoValidator` (A2): motivo de 3 a 500; fecha opcional (vacía = ahora), no futura. */
export function esquemaMarcarMigrado(ahora: Date = new Date()) {
    return z.object({
        desde: z.string().refine(valor => valor === '' || instanteGuatemala(valor) !== null, 'Elige una fecha y una hora válidas')
            .refine(valor => valor === '' || new Date(instanteGuatemala(valor) ?? 0).getTime() <= ahora.getTime(), 'No puede ser futura'),
        motivo: z.string().trim().min(3, 'Al menos 3 caracteres').max(500, 'Máximo 500 caracteres'),
    })
}

export type EntradaMarcarMigrado = z.input<ReturnType<typeof esquemaMarcarMigrado>>

export const TIPOS_EVENTO_RED: Record<EventoRedApi['tipo'], { etiqueta: string, icono: string }> = {
    coa: { etiqueta: 'CoA', icono: 'i-lucide-gauge' },
    disconnect: { etiqueta: 'Disconnect', icono: 'i-lucide-unplug' },
    routeros: { etiqueta: 'RouterOS', icono: 'i-lucide-router' },
    // RADIUS-9 (A2, auditoría dic-2026): Access-Reject o accounting ignorado por `nas_distinto` / `nas_ip_ajena`
    radius: { etiqueta: 'RADIUS', icono: 'i-lucide-shield-x' },
}

type ResultadoEventoRed = { etiqueta: string, icono: string, color: NonNullable<BadgeProps['color']> }

/**
 * RADIUS-9 (A2): una fila `radius` es un paquete de un NAS que no es el router del servicio.
 * `respuesta.motivo` `nas_ip_ajena` se ignora siempre; `nas_distinto` se rechaza (modo `rechazar`)
 * o solo queda registrado (modo `registrar`: el cliente entró igual).
 */
function resultadoRadius(respuesta: EventoRedApi['respuesta']): ResultadoEventoRed & { texto: string } {
    if (respuesta?.motivo === 'nas_ip_ajena') {
        return { etiqueta: 'Ignorado', icono: 'i-lucide-shield-off', color: 'error', texto: 'Ignorado: el paquete decía ser de otro router' }
    }
    if (respuesta?.modo === 'registrar') {
        return { etiqueta: 'Registrado', icono: 'i-lucide-eye', color: 'warning', texto: 'Registrado: el cliente entró por otro router' }
    }
    return { etiqueta: 'Rechazado', icono: 'i-lucide-shield-x', color: 'error', texto: 'Rechazado: el cliente no es de este router' }
}

/** Resultado de una fila de `audit.red` con ícono, texto y color. */
export function resultadoEventoRed(evento: Pick<EventoRedApi, 'tipo' | 'ok' | 'respuesta'>): ResultadoEventoRed {
    if (evento.tipo === 'radius') {
        const { etiqueta, icono, color } = resultadoRadius(evento.respuesta)
        return { etiqueta, icono, color }
    }
    return evento.ok
        ? { etiqueta: 'Correcto', icono: 'i-lucide-circle-check', color: 'success' }
        : { etiqueta: 'Falló', icono: 'i-lucide-circle-x', color: 'error' }
}

export function colorEventoRed(evento: Pick<EventoRedApi, 'tipo' | 'ok' | 'respuesta'>): NonNullable<BadgeProps['color']> {
    return resultadoEventoRed(evento).color
}

function texto(valor: unknown): string | null {
    if (typeof valor === 'string' && valor.trim()) {
        return valor.trim()
    }
    return typeof valor === 'number' ? String(valor) : null
}

/** Qué se mandó, en una línea: `PUT /ppp/secret · id *1A` o `disconnect · sesión 81A00001`. */
export function resumenComando(evento: Pick<EventoRedApi, 'tipo' | 'comando'>): string {
    const c = evento.comando
    if (evento.tipo === 'radius') {
        const paquete = texto(c.operacion) === 'accounting' ? ['Accounting', texto(c.tipo)].filter(Boolean).join(' ') : 'Access-Request'
        return [paquete, texto(c.user_ppp), texto(c.nas_ip) ? `NAS ${texto(c.nas_ip)}` : null].filter(Boolean).join(' · ')
    }
    if (evento.tipo === 'routeros') {
        const partes = [[texto(c.metodo), texto(c.ruta)].filter(Boolean).join(' '), texto(c.operacion), texto(c.id) ? `id ${texto(c.id)}` : null]
        return partes.filter(Boolean).join(' · ') || 'Comando a RouterOS'
    }
    const partes = [texto(c.evento) ?? texto(c.razon), texto(c.sesion_id) ? `sesión ${texto(c.sesion_id)}` : null, texto(c.intento) ? `intento ${texto(c.intento)}` : null]
    return partes.filter(Boolean).join(' · ') || TIPOS_EVENTO_RED[evento.tipo].etiqueta
}

/** Qué respondió el equipo: el error si falló; si no, el resultado o el status. */
export function resumenRespuesta(evento: Pick<EventoRedApi, 'tipo' | 'respuesta' | 'ok'>): string {
    if (evento.tipo === 'radius') {
        return resultadoRadius(evento.respuesta).texto
    }
    const r = evento.respuesta
    if (!r) {
        return evento.ok ? 'Sin respuesta registrada' : 'Sin respuesta del equipo'
    }
    const error = texto(r.error) ?? texto(r.tipo_error)
    const resultado = texto(r.resultado) ?? (texto(r.status) ? `HTTP ${texto(r.status)}` : null)
    const rtt = texto(r.rtt_ms) ? `${texto(r.rtt_ms)} ms` : null
    return [resultado, error, rtt].filter(Boolean).join(' · ') || (evento.ok ? 'Aceptado' : 'Falló')
}
