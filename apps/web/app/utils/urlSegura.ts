/**
 * Direcciones que el panel abre con datos que llegan de fuera (la query `?redirect=` del login,
 * la URL de autologin de Horus o Iris, el enlace de SmartOLT). La API ya las valida; esto es la
 * segunda barrera del navegador (PANEL-3 y PANEL-4 de `docs/seguridad/auditoria-2026-12/panel.md`):
 * un `javascript:` en un `href` o en `window.open` corre con el origen del panel, y una ruta como
 * `/\evil.example` o `/<TAB>/evil.example` el navegador la lee como `//evil.example` (otro sitio).
 */

/** Base ficticia para resolver rutas relativas sin depender de `window.location`. */
const BASE_INTERNA = 'https://panel.argosisp.invalid'

/**
 * Ruta del propio panel (`/clientes?estado=activo`) o `/` si no lo es: tiene que empezar con una
 * sola `/`, sin barras invertidas ni caracteres de control, y seguir en el mismo origen al resolverla.
 */
export function rutaInternaSegura(ruta: unknown): string {
    if (typeof ruta !== 'string' || !ruta.startsWith('/') || ruta.startsWith('//')) {
        return '/'
    }
    // eslint-disable-next-line no-control-regex
    if (/[\\\u0000-\u001F\u007F]/.test(ruta)) {
        return '/'
    }
    try {
        const resuelta = new URL(ruta, BASE_INTERNA)
        return resuelta.origin === BASE_INTERNA ? ruta : '/'
    }
    catch {
        return '/'
    }
}

/**
 * URL externa que se puede abrir (`https://` o `http://`, sin usuario ni contraseña), ya
 * normalizada; `null` para todo lo demás (`javascript:`, `data:`, `vbscript:`, rutas relativas).
 */
export function urlExternaSegura(url: unknown): string | null {
    if (typeof url !== 'string' || url.trim() === '') {
        return null
    }
    try {
        const destino = new URL(url.trim())
        if ((destino.protocol !== 'https:' && destino.protocol !== 'http:') || destino.username || destino.password) {
            return null
        }
        return destino.href
    }
    catch {
        return null
    }
}
