import type { LocationQuery, LocationQueryRaw, RouteLocationRaw } from 'vue-router'

/**
 * Rutas viejas de los avisos (decisión del PM del 13 dic 2026, «Avisos: canales, textos y WhatsApp
 * de Iris»): «Canales de aviso» y «Plantillas de avisos» pasaron a ser una sola entrada, Ajustes ›
 * Avisos (`/configuracion/avisos`). Las rutas viejas siguen funcionando y llevan a su pestaña:
 *
 * | Vieja | Nueva |
 * | --- | --- |
 * | `/configuracion/notificaciones` (con `?canal=`, `?empresa=`) | `?tab=canales` (con el canal y la empresa) |
 * | `/notificaciones` y `?tab=plantillas` | `?tab=textos` |
 * | `/notificaciones?tab=recordatorios` | `?tab=recordatorios` |
 * | `/notificaciones?tab=envios` (con sus filtros) | `?tab=envios` (conserva los filtros) |
 * | `/configuracion/plantillas-whatsapp` (propuesta del 12 dic) | `?tab=canales&canal=whatsapp` |
 */
export const RUTA_AVISOS = '/configuracion/avisos'

const CANALES = ['whatsapp', 'correo', 'telegram', 'equipo']

function texto(valor: LocationQuery[string] | undefined): string | undefined {
    return typeof valor === 'string' && valor ? valor : undefined
}

export function destinoAvisos(ruta: string, query: LocationQuery): RouteLocationRaw {
    const camino = ruta.replace(/\/$/, '')
    if (camino === '/configuracion/plantillas-whatsapp') {
        return { path: RUTA_AVISOS, query: { tab: 'canales', canal: 'whatsapp' }, replace: true }
    }
    if (camino === '/configuracion/notificaciones') {
        const canal = texto(query.canal)
        const nueva: LocationQueryRaw = { tab: 'canales' }
        if (canal && CANALES.includes(canal)) {
            nueva.canal = canal
        }
        const empresa = texto(query.empresa)
        if (empresa) {
            nueva.empresa = empresa
        }
        return { path: RUTA_AVISOS, query: nueva, replace: true }
    }
    const { tab, ...resto } = query
    const pestana = texto(tab)
    if (pestana === 'recordatorios') {
        return { path: RUTA_AVISOS, query: { tab: 'recordatorios' }, replace: true }
    }
    if (pestana === 'envios') {
        return { path: RUTA_AVISOS, query: { ...resto, tab: 'envios' }, replace: true }
    }
    return { path: RUTA_AVISOS, query: { tab: 'textos' }, replace: true }
}
