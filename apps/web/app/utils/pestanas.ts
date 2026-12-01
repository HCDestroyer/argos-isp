import type { TabsItem } from '@nuxt/ui'

/**
 * Pestaña de `Pestanas` (el único envoltorio de pestañas del panel). Además de lo de Nuxt UI:
 * `to` para que elegirla navegue a su página, `contador` (gris; nunca inventado: sin dato, sin
 * contador) y `tono: 'error'` para el contador que pide atención (rechazados, borradores).
 */
export interface PestanaItem extends TabsItem {
    to?: string
    contador?: number | null
    tono?: 'neutral' | 'error'
}
