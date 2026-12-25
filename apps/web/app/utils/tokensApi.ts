import type { BadgeProps } from '@nuxt/ui'

/**
 * Estado y uso de un token de API (NUC-3, auditoría de seguridad dic-2026): `vence_en` opcional
 * fijado al crearlo y `ultimo_uso` (la API lo actualiza como mucho una vez por minuto).
 */

/** Días sin usarse a partir de los cuales la lista avisa (pedido de A1 en NUC-3). */
export const DIAS_TOKEN_SIN_USO = 90

export type EstadoTokenApi = 'activo' | 'vencido' | 'revocado'

/** Cada estado con ícono, texto y color (regla del sistema visual). */
export const ESTADOS_TOKEN_API: Record<EstadoTokenApi, { etiqueta: string, icono: string, color: NonNullable<BadgeProps['color']> }> = {
    activo: { etiqueta: 'Activo', icono: 'i-lucide-circle-check', color: 'success' },
    vencido: { etiqueta: 'Vencido', icono: 'i-lucide-calendar-x', color: 'warning' },
    revocado: { etiqueta: 'Revocado', icono: 'i-lucide-ban', color: 'neutral' },
}

/** Revocado gana sobre vencido; vencido cuando `vence_en` ya pasó (el guard responde 401 `token_vencido`). */
export function estadoTokenApi(token: Pick<TokenApi, 'revocado_en' | 'vence_en'>, ahora: number = Date.now()): EstadoTokenApi {
    if (token.revocado_en) {
        return 'revocado'
    }
    if (token.vence_en && new Date(token.vence_en).getTime() <= ahora) {
        return 'vencido'
    }
    return 'activo'
}

/**
 * Un token activo que lleva más de `DIAS_TOKEN_SIN_USO` días sin usarse: desde su último uso o, si
 * nunca se usó, desde que se creó.
 */
export function tokenSinUsoLargo(token: Pick<TokenApi, 'revocado_en' | 'vence_en' | 'ultimo_uso' | 'created_at'>, ahora: number = Date.now()): boolean {
    if (estadoTokenApi(token, ahora) !== 'activo') {
        return false
    }
    const desde = new Date(token.ultimo_uso ?? token.created_at).getTime()
    return ahora - desde > DIAS_TOKEN_SIN_USO * 86_400_000
}

/** «No vence» o la fecha en Guatemala. */
export function textoVenceToken(token: Pick<TokenApi, 'vence_en'>): string {
    return token.vence_en ? formatearFecha(token.vence_en) : 'No vence'
}
