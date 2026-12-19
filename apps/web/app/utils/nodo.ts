import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import { z } from 'zod'

/**
 * Nodo (IPTV) en Ajustes › Integraciones (tablero `TvNodo`, aprobado el 18 dic 2026): el estado del
 * conector, los textos de la cola de envíos y de la conciliación, el plan con IPTV («En Nodo») y la
 * entrega de la clave de TV. Todo sale de lo que devuelve la API; nada se calcula sobre datos no leídos.
 */
type Conector = Schema<'ConectorNodo'>
type Envio = Schema<'EnvioNodo'>
type Conciliacion = Schema<'ConciliacionNodo'>
type Ejemplo = Conciliacion['ejemplos'][number]
type PlanNodo = NonNullable<Schema<'Plan'>['nodo']>
type Entrega = Schema<'AjustesIptvEmpresa'>['entrega_credenciales']
type Color = NonNullable<BadgeProps['color']>

export interface Chip {
    etiqueta: string
    color: Color
    icono: string
}

export type ClaseConectorNodo = 'operativo' | 'sinprobar' | 'falla' | 'apagado' | 'sinconf'

/** La franja: Conectado, Encendido sin probar, La prueba falló, Apagado o Sin configurar. */
export function claseConectorNodo(c: Pick<Conector, 'version' | 'url_base' | 'activo' | 'prueba_ok'>): ClaseConectorNodo {
    if (c.version === 0 || !c.url_base) {
        return 'sinconf'
    }
    if (!c.activo) {
        return 'apagado'
    }
    if (c.prueba_ok === true) {
        return 'operativo'
    }
    return c.prueba_ok === false ? 'falla' : 'sinprobar'
}

export const ESTADOS_CONECTOR_NODO: Record<ClaseConectorNodo, Chip> = {
    operativo: { etiqueta: 'Conectado', color: 'success', icono: 'i-lucide-check' },
    sinprobar: { etiqueta: 'Encendido sin probar', color: 'warning', icono: 'i-lucide-clock' },
    falla: { etiqueta: 'La prueba falló', color: 'error', icono: 'i-lucide-triangle-alert' },
    apagado: { etiqueta: 'Apagado', color: 'neutral', icono: 'i-lucide-power-off' },
    sinconf: { etiqueta: 'Sin configurar', color: 'neutral', icono: 'i-lucide-clock' },
}

/** «Respondió en 180 ms · hoy 09:41 · 14 grupos de canales» (la última prueba), o por qué no hay. */
export function lineaPruebaNodo(c: Pick<Conector, 'probado_en' | 'prueba_ok' | 'prueba_latencia_ms' | 'prueba_error'>, grupos: number | null = null): string {
    if (!c.probado_en) {
        return 'Todavía no se ha probado la conexión'
    }
    const cuando = formatearFechaHora(c.probado_en)
    if (c.prueba_ok === false) {
        return `No respondió · ${cuando}${c.prueba_error ? ` · ${c.prueba_error}` : ''}`
    }
    return [
        c.prueba_latencia_ms === null ? null : `Respondió en ${formatearEntero(c.prueba_latencia_ms)} ms`,
        cuando,
        grupos === null ? null : `${formatearEntero(grupos)} ${grupos === 1 ? 'grupo' : 'grupos'} de canales`,
    ].filter(Boolean).join(' · ')
}

/** Cuántos envíos piden atención (rechazados y los que Nodo no respondió): el número de la pestaña. */
export function porRevisarNodo(c: Pick<Conector, 'envios'>): number {
    return c.envios.rechazados + c.envios.fallidos
}

export const ESTADOS_ENVIO_NODO: Record<Envio['estado'], Chip> = {
    pendiente: { etiqueta: 'En cola', color: 'warning', icono: 'i-lucide-clock' },
    enviado: { etiqueta: 'Enviado', color: 'success', icono: 'i-lucide-check' },
    rechazado: { etiqueta: 'Rechazado', color: 'error', icono: 'i-lucide-circle-x' },
    fallido: { etiqueta: 'No respondió', color: 'error', icono: 'i-lucide-triangle-alert' },
    descartado: { etiqueta: 'Descartado', color: 'neutral', icono: 'i-lucide-ban' },
}

const OPERACIONES_NODO: Record<Envio['operacion'], string> = {
    abonado_guardar: 'Alta o datos del abonado',
    abonado_estado: 'Cambio de estado',
    abonado_credenciales: 'Usuario y contraseña de TV',
    abonado_eliminar: 'Baja del abonado',
    paquete_guardar: 'Plan (paquete)',
}

/** «Cambio de estado · corte»: la operación y, si el cuerpo lo dice, el estado que se mandó. */
export function queSeMandoNodo(e: Pick<Envio, 'operacion' | 'cuerpo'>): string {
    const base = OPERACIONES_NODO[e.operacion]
    const estado = e.operacion === 'abonado_estado' && typeof e.cuerpo?.estado === 'string' ? e.cuerpo.estado : null
    return estado ? `${base} · ${estado}` : base
}

/** «S-000977 · Sala» o «Plan TV Plus»; sin nombres (servicio borrado), el id. */
export function aQuienNodo(e: Pick<Envio, 'servicio_id' | 'plan_id' | 'servicio_codigo' | 'servicio_nombre' | 'cliente_nombre' | 'plan_nombre'>): { titulo: string, detalle: string | null } {
    if (e.servicio_id !== null) {
        const titulo = [e.servicio_codigo ?? `Servicio #${e.servicio_id}`, e.servicio_nombre].filter(Boolean).join(' · ')
        return { titulo, detalle: e.cliente_nombre ?? null }
    }
    return { titulo: e.plan_nombre ? `Plan ${e.plan_nombre}` : `Plan #${e.plan_id ?? '—'}`, detalle: 'Todos los servicios con este plan' }
}

/** «Qué pasó»: el error de Nodo o el plan de reintentos; los descartados los corrige la conciliación. */
export function quePasoNodo(e: Pick<Envio, 'estado' | 'intentos' | 'ultimo_codigo' | 'ultimo_status' | 'ultimo_error' | 'proximo_intento_en' | 'enviado_en'>): string {
    switch (e.estado) {
        case 'rechazado':
            return `Nodo: «${e.ultimo_codigo ?? e.ultimo_error ?? 'rechazado'}»${e.ultimo_status ? ` (${e.ultimo_status})` : ''}. No se reintenta solo.`
        case 'fallido':
            return `${formatearEntero(e.intentos)} ${e.intentos === 1 ? 'intento' : 'intentos'} sin respuesta. La TV sigue con su último estado.`
        case 'pendiente':
            return e.proximo_intento_en ? `Próximo intento ${formatearFechaHora(e.proximo_intento_en)}.` : 'Sale en cuanto le toque.'
        case 'descartado':
            return 'Nodo estaba apagado al mandarlo: lo corrige la conciliación.'
        default:
            return e.enviado_en ? `Llegó a Nodo ${formatearFechaHora(e.enviado_en)}.` : 'Llegó a Nodo.'
    }
}

export const FILTROS_ENVIOS_NODO = {
    revisar: { etiqueta: 'Por revisar', estados: ['rechazado', 'fallido'] as Envio['estado'][] },
    cola: { etiqueta: 'En cola', estados: ['pendiente'] as Envio['estado'][] },
    todos: { etiqueta: 'Todos', estados: [] as Envio['estado'][] },
} as const
export type FiltroEnviosNodo = keyof typeof FILTROS_ENVIOS_NODO

export const ESTADOS_CONCILIACION_NODO: Record<Conciliacion['estado'], Chip> = {
    en_curso: { etiqueta: 'En curso', color: 'info', icono: 'i-lucide-loader' },
    completa: { etiqueta: 'Completa', color: 'success', icono: 'i-lucide-check' },
    con_fallos: { etiqueta: 'Con fallos', color: 'warning', icono: 'i-lucide-triangle-alert' },
    interrumpida: { etiqueta: 'Interrumpida', color: 'error', icono: 'i-lucide-circle-x' },
}

export const RESULTADOS_EJEMPLO_NODO: Record<Ejemplo['resultado'], Chip> = {
    reenviado: { etiqueta: 'Reenviado', color: 'info', icono: 'i-lucide-send' },
    creado: { etiqueta: 'Creado', color: 'success', icono: 'i-lucide-plus' },
    en_cola: { etiqueta: 'En cola', color: 'warning', icono: 'i-lucide-clock' },
    contrasena_en_nodo: { etiqueta: 'Clave puesta en Nodo', color: 'warning', icono: 'i-lucide-key-round' },
    fallido: { etiqueta: 'Sin leer', color: 'error', icono: 'i-lucide-triangle-alert' },
    solo_en_nodo: { etiqueta: 'Solo en Nodo', color: 'neutral', icono: 'i-lucide-cloud' },
}

/** Los ocho contadores de la corrida elegida, en el orden del tablero. */
export function contadoresConciliacionNodo(c: Conciliacion): { clave: string, etiqueta: string, valor: number, ayuda: string }[] {
    return [
        { clave: 'revisados', etiqueta: 'Revisados', valor: c.revisados, ayuda: 'servicios con TV' },
        { clave: 'iguales', etiqueta: 'Iguales', valor: c.iguales, ayuda: 'Nodo tenía lo mismo' },
        { clave: 'reenviados', etiqueta: 'Reenviados', valor: c.reenviados, ayuda: 'se mandó otra vez' },
        { clave: 'creados', etiqueta: 'Creados', valor: c.creados, ayuda: 'sin clave de TV: alta' },
        { clave: 'en_cola', etiqueta: 'En cola', valor: c.en_cola, ayuda: 'ya iban a salir' },
        { clave: 'contrasena_en_nodo', etiqueta: 'Clave puesta en Nodo', valor: c.contrasena_en_nodo, ayuda: 'hace falta «Restablecer»' },
        { clave: 'fallidos', etiqueta: 'Sin leer', valor: c.fallidos, ayuda: 'Nodo no respondió' },
        { clave: 'solo_en_nodo', etiqueta: 'Solo en Nodo', valor: c.solo_en_nodo, ayuda: 'borrados en Argos' },
    ]
}

/** «Hoy 02:50 · Cada noche» / «Ayer 15:12 · Ana Cruz · Conciliar ahora». */
export function origenConciliacionNodo(c: Pick<Conciliacion, 'origen'>): string {
    return c.origen === 'programado' ? 'Cada noche' : '«Conciliar ahora»'
}

/** Resumen corto de la corrida en la lista: «412 revisados · 5 reenviados» o el avance de una interrumpida. */
export function resumenConciliacionNodo(c: Conciliacion): string {
    if (c.estado === 'interrumpida') {
        const lotes = c.lotes_total ? `${formatearEntero(c.lotes)} de ${formatearEntero(c.lotes_total)} lotes` : `${formatearEntero(c.lotes)} lotes`
        return `${lotes} · se cortó${c.error ? `: ${c.error}` : ''}`
    }
    return `${formatearEntero(c.revisados)} revisados · ${formatearEntero(c.reenviados + c.creados)} mandados`
}

/** Avance de una corrida en curso (◆5): null si la API aún no fijó el total (corridas viejas). */
export function avanceConciliacionNodo(c: Pick<Conciliacion, 'revisados' | 'total' | 'lotes' | 'lotes_total'>): { porcentaje: number, texto: string } | null {
    if (c.total) {
        return { porcentaje: Math.min(100, Math.round(c.revisados * 100 / c.total)), texto: `${formatearEntero(c.revisados)} de ${formatearEntero(c.total)} servicios` }
    }
    if (c.lotes_total) {
        return { porcentaje: Math.min(100, Math.round(c.lotes * 100 / c.lotes_total)), texto: `${formatearEntero(c.lotes)} de ${formatearEntero(c.lotes_total)} lotes` }
    }
    return null
}

/** El plan en Nodo (`Plan.nodo`): «En Nodo · al día», enviando, rechazado, no respondió o nunca enviado. */
export function estadoPlanNodo(nodo: PlanNodo | null | undefined, conIptv: boolean): (Chip & { reintentar: boolean, texto: string }) | null {
    if (!conIptv) {
        return null
    }
    if (!nodo) {
        return { etiqueta: 'Aún no está en Nodo', color: 'warning', icono: 'i-lucide-cloud-off', reintentar: true, texto: 'Nunca se mandó. No se puede asignar a ningún cliente hasta que llegue.' }
    }
    switch (nodo.estado) {
        case 'enviado':
            return { etiqueta: 'En Nodo · al día', color: 'success', icono: 'i-lucide-check', reintentar: false, texto: `Último envío ${formatearFechaHora(nodo.actualizado_en)}. Nodo tiene las pantallas y los grupos.` }
        case 'pendiente':
            return { etiqueta: 'Enviando a Nodo', color: 'info', icono: 'i-lucide-loader', reintentar: false, texto: 'Está en la cola; sale en cuanto le toque.' }
        case 'rechazado':
            return { etiqueta: 'Nodo lo rechazó', color: 'error', icono: 'i-lucide-circle-x', reintentar: true, texto: `Nodo respondió «${nodo.code ?? 'rechazado'}». Corrige el plan y vuelve a enviarlo.` }
        case 'fallido':
            return { etiqueta: 'Nodo no respondió', color: 'error', icono: 'i-lucide-triangle-alert', reintentar: true, texto: 'Se reintentó varias veces sin respuesta.' }
        default:
            return { etiqueta: 'Nodo estaba apagado', color: 'neutral', icono: 'i-lucide-power-off', reintentar: true, texto: 'No se mandó porque el conector estaba apagado.' }
    }
}

/** Aviso de la lista de planes: un plan con IPTV que todavía no llegó a Nodo no se puede asignar. */
export function planSinNodo(plan: Pick<Schema<'Plan'>, 'componentes' | 'nodo'>): boolean {
    return (plan.componentes ?? []).includes('iptv') && !plan.nodo?.sincronizado
}

/** La sección «Televisión» del formulario del plan (pantallas, equipos máximos y grupos). */
export interface DatosTelevisionPlan {
    pantallas: number
    equipos_max: number | null
    grupos: (string | number)[]
}

/** Lo del plan guardado, o lo de fábrica: 1 pantalla, «Lo de Nodo» y sin grupos. */
export function televisionDesdePlan(plan: Pick<Schema<'Plan'>, 'pantallas' | 'equipos_max' | 'grupos'> | null): DatosTelevisionPlan {
    return { pantallas: plan?.pantallas ?? 1, equipos_max: plan?.equipos_max ?? null, grupos: [...(plan?.grupos ?? [])] }
}

/** Revisión local antes de enviar (la API responde lo mismo con 422): grupos y equipos ≥ pantallas. */
export function erroresTelevisionPlan(tv: DatosTelevisionPlan): Partial<Record<keyof DatosTelevisionPlan, string>> {
    const errores: Partial<Record<keyof DatosTelevisionPlan, string>> = {}
    if (!tv.grupos.length) {
        errores.grupos = 'Elige al menos un grupo de canales'
    }
    if (tv.equipos_max !== null && tv.equipos_max < tv.pantallas) {
        errores.equipos_max = 'No puede ser menor que las pantallas'
    }
    return errores
}

/** «4 (Nodo)» con «Lo de Nodo» (pantallas + 2) o el número escrito. */
export function equiposPlanNodo(pantallas: number | null, equiposMax: number | null): string {
    if (equiposMax !== null) {
        return formatearEntero(equiposMax)
    }
    return pantallas === null ? '—' : `${formatearEntero(pantallas + 2)} (Nodo)`
}

export const ENTREGAS_CLAVE_TV: Record<Entrega, { etiqueta: string, texto: string, icono: string }> = {
    ninguno: { etiqueta: 'En persona', texto: 'El técnico se la entrega al cliente al instalar. Argos no manda nada.', icono: 'i-lucide-hand' },
    iris: { etiqueta: 'Por Iris', texto: 'Iris la manda por su WhatsApp. Solo cuando el técnico la escribió en Iris; si la generó Argos, se entrega en persona.', icono: 'i-lucide-message-square' },
    argos: { etiqueta: 'Por Argos', texto: 'Argos la manda por WhatsApp o correo, con los canales de Avisos de la empresa.', icono: 'i-lucide-send' },
}

/**
 * Espejo del validador de `PUT /integraciones/nodo` (A6) para «Cambiar» un campo: la URL con `https://`
 * y el token o el secreto de salida, hasta 500 caracteres (vacío no: para borrar no hay botón).
 */
export function esquemaCampoNodo(campo: 'url_base' | 'token' | 'secreto_salida') {
    const texto = z.string().trim().min(1, campo === 'url_base' ? 'Escribe la dirección de Nodo' : 'Escribe el valor').max(500, 'Máximo 500 caracteres')
    return z.object({ valor: campo === 'url_base' ? texto.refine(v => /^https?:\/\/[^\s/]+/.test(v), 'Debe empezar con https://') : texto })
}

/** Espejo de `POST …/tokens/:id/revocar` (A1): motivo de 5 a 500 caracteres. */
export const esquemaRevocarTokenNodo = z.object({
    motivo: z.string().trim().min(5, 'Escribe el motivo (5 caracteres o más)').max(500, 'Máximo 500 caracteres'),
})
