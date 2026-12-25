import { createHash } from 'node:crypto'

/**
 * Cabeceras de seguridad del panel (auditoría de diciembre 2026, `docs/seguridad/auditoria-2026-12/panel.md`,
 * PANEL-1). Funciones puras para probarlas sin servidor; las aplican `server/middleware/0-seguridad.ts`
 * (toda respuesta) y `server/plugins/seguridad.ts` (la CSP de cada página HTML).
 *
 * El panel es una SPA que habla con la API en otro origen (`NUXT_PUBLIC_API_BASE`) y muestra PDF e
 * imágenes con URL de objeto (`blob:`), así que la CSP no fija `default-src`: restringe lo que
 * protege de verdad (qué scripts corren, quién puede meter el panel en un iframe, a dónde apunta
 * `<base>` y a dónde envían los formularios) sin romper conexiones, imágenes ni vistas previas.
 */

/** Para toda respuesta: el HTML, los recursos de `/_nuxt/` y los errores. */
export const CABECERAS_BASE: Readonly<Record<string, string>> = {
    // Nadie puede meter el panel en un iframe (clickjacking sobre «Suspender», «Anular» o «Aprobar» de Iris).
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    // El valor por defecto de los navegadores, explícito: a otros sitios solo sale el origen, nunca la ruta ni la query.
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // El panel no usa cámara, micrófono, ubicación, pagos ni USB (solo el portapapeles, que no se toca).
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    // Sin `Cross-Origin-Opener-Policy` a propósito: Iris abre `/integraciones/iris/autorizar` y el
    // panel abre Horus, Iris y SmartOLT en otra pestaña; cortar `window.opener` es una decisión
    // aparte (recomendación PANEL-R3 del informe).
}

/** Contenido de cada `<script>` en línea que el navegador ejecuta (sin `src`; no JSON). */
export function scriptsEnLinea(html: string): string[] {
    const scripts: string[] = []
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
        scripts.push(coincidencia[2] ?? '')
    }
    return scripts
}

export function hashScript(contenido: string): string {
    return `'sha256-${createHash('sha256').update(contenido, 'utf8').digest('base64')}'`
}

/**
 * CSP de una página: scripts solo del mismo origen o en línea por su hash (la configuración de
 * Nuxt y el modo de color), nunca `unsafe-inline` ni `unsafe-eval`; sin plugins, sin `<base>`
 * ajeno, sin formularios hacia otro sitio y sin iframes de otro origen alrededor del panel.
 */
export function politicaCsp(hashes: readonly string[]): string {
    const scripts = ['\'self\'', ...new Set(hashes)].join(' ')
    return [
        `script-src ${scripts}`,
        'object-src \'none\'',
        'base-uri \'self\'',
        'form-action \'self\'',
        'frame-ancestors \'none\'',
    ].join('; ')
}

/** CSP para el HTML ya renderizado. */
export function cspDeHtml(html: string): string {
    return politicaCsp(scriptsEnLinea(html).map(hashScript))
}
