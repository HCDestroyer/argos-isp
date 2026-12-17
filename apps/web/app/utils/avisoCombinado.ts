import type { ButtonProps } from '@nuxt/ui'

/** Opciones de `useToast().add()`. */
type Toast = Parameters<ReturnType<typeof useToast>['add']>[0]

/**
 * Avisos de la esquina con el estilo «Combinado» que eligió el PM el 16 dic 2026 (tableros
 * `Aud1216Avisos` y `Aud1216AvisosMovil`, sección «Auditoría de pantallas (aprobado 16 dic)» de
 * `decisiones-pm.md`):
 *
 * - **Rutina = vidrio** (translúcido, ícono en círculo, barra de tiempo del color del estado): éxito
 *   e información se van a los 5 s; «salió a medias» (advertencia) a los 8 s, con borde ámbar.
 * - **Importante = sólido** del color de su gravedad y no se cierra solo. El error que bloquea
 *   siempre es sólido rojo y va además la alerta dentro de la tarjeta.
 * - El botón principal va del color de su gravedad: relleno en el vidrio; blanco con el texto del
 *   color en el sólido.
 *
 * Es un ayudante que arma las opciones de `useToast().add()`; no cambia el `UToast` del panel
 * (el cambio general de los avisos llega en otra tarea). Lo usa Cobrar.
 */
export type GravedadAviso = 'exito' | 'info' | 'advertencia' | 'error'

export interface AvisoCombinado {
    gravedad: GravedadAviso
    titulo: string
    descripcion?: string
    /** Sólido y sin cerrarse solo. El error siempre lo es. */
    importante?: boolean
    icono?: string
    /** Botón principal del color de su gravedad. */
    accion?: { etiqueta: string, icono?: string, alElegir: () => void }
}

const COLOR: Record<GravedadAviso, NonNullable<ButtonProps['color']>> = {
    exito: 'success',
    info: 'info',
    advertencia: 'warning',
    error: 'error',
}

const ICONO: Record<GravedadAviso, string> = {
    exito: 'i-lucide-circle-check',
    info: 'i-lucide-info',
    advertencia: 'i-lucide-triangle-alert',
    error: 'i-lucide-circle-alert',
}

/** Vidrio: borde y círculo del ícono del color de la gravedad (clases fijas para Tailwind). */
const VIDRIO: Record<GravedadAviso, { root: string, icon: string, progress: string }> = {
    exito: { root: 'ring-success/35', icon: 'bg-success/15 text-success', progress: 'bg-success' },
    info: { root: 'ring-info/35', icon: 'bg-info/15 text-info', progress: 'bg-info' },
    advertencia: { root: 'ring-2 ring-warning/70', icon: 'bg-warning/15 text-warning', progress: 'bg-warning' },
    error: { root: 'ring-error/35', icon: 'bg-error/15 text-error', progress: 'bg-error' },
}

/** Sólido: fondo del color de la gravedad y texto blanco. */
const SOLIDO: Record<GravedadAviso, string> = {
    exito: 'bg-success',
    info: 'bg-info',
    advertencia: 'bg-warning',
    error: 'bg-error',
}

/** Botón principal en el sólido: blanco con el texto del color de la gravedad. */
const BOTON_SOLIDO: Record<GravedadAviso, string> = {
    exito: 'bg-white text-success hover:bg-white/90',
    info: 'bg-white text-info hover:bg-white/90',
    advertencia: 'bg-white text-warning hover:bg-white/90',
    error: 'bg-white text-error hover:bg-white/90',
}

/** Tiempo en la esquina: el sólido se queda hasta que lo cierran. */
export function duracionAviso(aviso: Pick<AvisoCombinado, 'gravedad' | 'importante'>): number {
    if (aviso.importante || aviso.gravedad === 'error') {
        return Number.POSITIVE_INFINITY
    }
    return aviso.gravedad === 'advertencia' ? 8_000 : 5_000
}

export function esSolido(aviso: Pick<AvisoCombinado, 'gravedad' | 'importante'>): boolean {
    return Boolean(aviso.importante) || aviso.gravedad === 'error'
}

/** Opciones de `toast.add()` para un aviso con el estilo «Combinado». */
export function avisoCombinado(aviso: AvisoCombinado): Toast {
    const solido = esSolido(aviso)
    const color = COLOR[aviso.gravedad]
    const vidrio = VIDRIO[aviso.gravedad]
    const accion: ButtonProps | null = aviso.accion
        ? {
                label: aviso.accion.etiqueta,
                icon: aviso.accion.icono,
                size: 'sm',
                // Sólido: botón blanco con el texto del color; vidrio: relleno del color.
                color: solido ? 'neutral' : color,
                variant: 'solid',
                class: solido ? BOTON_SOLIDO[aviso.gravedad] : undefined,
                onClick: aviso.accion.alElegir,
            }
        : null
    return {
        title: aviso.titulo,
        description: aviso.descripcion,
        icon: aviso.icono ?? ICONO[aviso.gravedad],
        color,
        duration: duracionAviso(aviso),
        progress: solido ? false : { color },
        orientation: 'vertical',
        actions: accion ? [accion] : undefined,
        close: { color: 'neutral', variant: 'link', class: solido ? 'text-white/80 hover:text-white' : undefined },
        ui: solido
            ? {
                    root: `aviso-solido ${SOLIDO[aviso.gravedad]} text-white ring-0 rounded-2xl shadow-lg`,
                    title: 'text-white break-words',
                    description: 'text-white/90 break-words',
                    icon: 'size-5 text-white',
                }
            : {
                    root: `aviso-vidrio bg-default/80 backdrop-blur-xl backdrop-saturate-150 ring ${vidrio.root} rounded-2xl shadow-lg`,
                    title: 'text-highlighted break-words',
                    description: 'text-default break-words',
                    icon: `box-content size-5 rounded-full p-2 ${vidrio.icon}`,
                },
    }
}
