import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * Credencial compartida entre FreeRADIUS y `aaa` (`AAA_REST_TOKEN`).
 *
 * `/aaa/authorize` devuelve la contraseña PPPoE en claro (`control:Cleartext-Password`, la necesita
 * CHAP) y `/aaa/accounting` abre y cierra sesiones: sin credencial, cualquiera que alcance el puerto
 * de `aaa` (otro contenedor de la red de compose, una SSRF, o la red entre servidores cuando `aaa` va
 * en su propio servidor, CLAUDE.md §14) podía leer contraseñas o inventar sesiones. FreeRADIUS manda
 * `Authorization: Bearer <AAA_REST_TOKEN>` en cada llamada (`freeradius/sites-enabled/default`).
 *
 * El token va dentro de una cadena de unlang con comillas dobles: `%` o `{` se interpretarían como
 * xlat. Por eso solo se aceptan caracteres seguros (base64url o hex) y al menos 32.
 */

export const PATRON_TOKEN = /^[A-Za-z0-9_-]{32,256}$/

/** Valida `AAA_REST_TOKEN` al arrancar. Vacío = sin credencial (se avisa en el log). */
export function leerTokenRest(valor: string | undefined): string | undefined {
    const token = valor?.trim()
    if (!token) return undefined
    if (!PATRON_TOKEN.test(token)) {
        throw new Error(
            'AAA_REST_TOKEN debe tener entre 32 y 256 caracteres de [A-Za-z0-9_-] ' +
                '(p. ej. `openssl rand -hex 32`)',
        )
    }
    return token
}

function resumen(valor: string): Buffer {
    return createHash('sha256').update(valor).digest()
}

/**
 * ¿`cabecera` es `Bearer <token>`? Compara los SHA-256 en tiempo constante: ni el contenido ni el
 * largo del token se filtran por el tiempo de respuesta. Sin token configurado, todo vale.
 */
export function credencialValida(token: string | undefined, cabecera: string | undefined): boolean {
    if (!token) return true
    return timingSafeEqual(resumen(`Bearer ${token}`), resumen(cabecera ?? ''))
}

/** Largo máximo de un atributo RADIUS (RFC 2865 §5): nada legítimo de FreeRADIUS lo supera. */
export const MAXIMO_ATRIBUTO = 253

/**
 * ¿Sirve como `User-Name` o `Acct-Session-Id`? Hasta 253 bytes y sin caracteres de control. Un
 * valor así no puede venir de un NAS a través de FreeRADIUS: es una petición fabricada.
 */
export function identificadorValido(valor: string): boolean {
    // eslint-disable-next-line no-control-regex
    return Buffer.byteLength(valor, 'utf8') <= MAXIMO_ATRIBUTO && !/[\x00-\x1f\x7f]/.test(valor)
}
