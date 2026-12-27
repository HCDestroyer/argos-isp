import type { LocationQuery, LocationQueryRaw } from 'vue-router'

/**
 * Rutas de Ajustes que se unieron en una entrada con pestañas (Ajustes agrupados, PM 13 dic 2026;
 * `.claude/diseno/decisiones-pm.md`, «Redirecciones y buscador»). La ruta vieja lleva a la pestaña
 * de la nueva conservando su consulta (`empresa`, `corrida`…); los permisos son los de la pestaña
 * de destino.
 */
const DESTINOS: Record<string, { ruta: string, pestana: string }> = {
    '/configuracion/cuentas-bancarias': { ruta: RUTA_BANCOS, pestana: 'cuentas' },
    '/configuracion/bancos-origen': { ruta: RUTA_BANCOS, pestana: 'origen' },
    '/configuracion/portal-contrasena': { ruta: RUTA_PORTAL_CLIENTE, pestana: 'contrasena' },
    '/configuracion/nodos-portal': { ruta: RUTA_PORTAL_CLIENTE, pestana: 'nodos' },
    '/configuracion/importar': { ruta: RUTA_RESPALDOS, pestana: 'importar' },
    // Directorio de clientes (PM, 26 dic 2026): las rutas de la tabla del diseño llevan a su pestaña
    // (`/configuracion/directorio/servidores` es el enlace del aviso de la campana).
    '/configuracion/directorio/servidores': { ruta: RUTA_DIRECTORIO_AJUSTES, pestana: 'servidores' },
    '/configuracion/directorio/alcances': { ruta: RUTA_DIRECTORIO_AJUSTES, pestana: 'alcances' },
    '/configuracion/directorio/compartir': { ruta: RUTA_DIRECTORIO_AJUSTES, pestana: 'compartir' },
}

/**
 * A dónde va una ruta vieja (`null` si no es una de ellas). `/configuracion/importar?corrida=7`
 * (una corrida, o la que sigue en curso desde la isla) va directo al asistente con la misma consulta.
 */
export function destinoRutaVieja(ruta: string, query: LocationQuery): { path: string, query: LocationQueryRaw } | null {
    const destino = DESTINOS[ruta.replace(/\/+$/, '')]
    if (!destino) {
        return null
    }
    if (destino.pestana === 'importar' && query.corrida !== undefined) {
        return { path: RUTA_ASISTENTE_IMPORTAR, query: { ...query } }
    }
    return { path: destino.ruta, query: { ...query, pestana: destino.pestana } }
}
