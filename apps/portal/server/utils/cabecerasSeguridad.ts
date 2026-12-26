import { randomBytes } from 'node:crypto'

/**
 * Cabeceras de seguridad del portal (revisión de la semana 3, `docs/seguridad/portal.md`).
 * Funciones puras para probarlas sin servidor; las aplican `server/middleware/0-seguridad.ts`
 * (todas las respuestas) y `server/plugins/seguridad.ts` (nonce y CSP de cada página HTML).
 */

/** Para toda respuesta: páginas, redirecciones del portal cautivo y el proxy a la API. */
export const CABECERAS_BASE: Readonly<Record<string, string>> = {
    // Nadie puede meter el portal en un iframe (clickjacking sobre "Pagar" o el código).
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    // La URL (`/corte?pago=<id>`) no sale hacia otros sitios.
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
}

export interface ScriptEnLinea {
    /** Valor del atributo `nonce`, o `null` si no lo trae. */
    nonce: string | null
    contenido: string
}

/** Cada `<script>` en línea que el navegador ejecuta (sin `src`; no JSON), con su nonce. */
export function scriptsEnLinea(html: string): ScriptEnLinea[] {
    const scripts: ScriptEnLinea[] = []
    for (const coincidencia of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const atributos = coincidencia[1] ?? ''
        if (/\bsrc\s*=/i.test(atributos)) {
            continue
        }
        const tipo = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(atributos)?.[1]?.toLowerCase()
        // Bloques de datos (`__NUXT_DATA__`): el navegador no los ejecuta y la CSP no los mira.
        if (tipo && tipo !== 'module' && tipo !== 'importmap' && !tipo.includes('javascript')) {
            continue
        }
        const nonce = /\snonce\s*=\s*"([^"]*)"/i.exec(atributos)?.[1] ?? null
        scripts.push({ nonce, contenido: coincidencia[2] ?? '' })
    }
    return scripts
}

/**
 * CSP de una página: todo del mismo origen (walled garden: nada externo), scripts en línea solo
 * con el `nonce` de la petición (el estado de Nuxt, el modo de color y el importmap), nunca
 * `unsafe-inline` ni `unsafe-eval` en scripts. Los estilos en línea sí (Nuxt UI pone variables de
 * color en `<style>` y Vue en `style=""`). `blob:` en imágenes es la vista previa del comprobante
 * antes de subirlo. `fuentes`: el `'nonce-…'` de la petición.
 */
export function politicaCsp(fuentes: readonly string[]): string {
    const scripts = ['\'self\'', ...new Set(fuentes)].join(' ')
    return [
        'default-src \'self\'',
        `script-src ${scripts}`,
        'style-src \'self\' \'unsafe-inline\'',
        'img-src \'self\' data: blob:',
        'font-src \'self\' data:',
        'connect-src \'self\'',
        // Manifiesto PWA del mismo origen (`/manifest.webmanifest`).
        'manifest-src \'self\'',
        'object-src \'none\'',
        'base-uri \'self\'',
        'form-action \'self\'',
        'frame-ancestors \'none\'',
    ].join('; ')
}

/** Nonce de una petición: 128 bits de `randomBytes` en base64 (el formato que reconoce Nuxt). */
export function crearNonce(): string {
    return randomBytes(16).toString('base64')
}

/** CSP de una página con el nonce de su petición. */
export function cspConNonce(nonce: string): string {
    return politicaCsp([`'nonce-${nonce}'`])
}

/** Partes del HTML de Nuxt en el hook `render:html` (las que importan aquí). */
export interface PartesHtml {
    head: string[]
    bodyPrepend: string[]
    body: string[]
    bodyAppend: string[]
}

const ETIQUETA_SCRIPT = /<script(?=[\s>])(?![^>]*\snonce=)/gi

/**
 * PORTAL-5 (auditoría de dic. 2026): solo los scripts que emite Nuxt reciben el nonce. Son los
 * que salen de `unhead` y de los módulos (`head`: modo de color, importmap; `bodyAppend`:
 * `window.__NUXT__.config` y el payload). Lo que renderizan los componentes (`body`) y los
 * teleports (`bodyPrepend`, `#teleports` dentro de `body`) nunca lo reciben: un `<script>` que
 * llegara a inyectarse ahí no se ejecuta, porque la CSP no tiene `unsafe-inline` ni su hash.
 */
export function marcarScriptsDeNuxt(partes: PartesHtml, nonce: string): void {
    const marcar = (fragmento: string) => fragmento.replace(ETIQUETA_SCRIPT, `<script nonce="${nonce}"`)
    partes.head = partes.head.map(marcar)
    partes.bodyAppend = partes.bodyAppend.map(marcar)
}
