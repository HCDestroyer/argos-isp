import logger from '@adonisjs/core/services/logger'

/**
 * `INTERNAL_TOKEN` (Bearer de `/api/v1/internal/*` para aaa, coa y el agente WireGuard) débil o de
 * ejemplo (auditoría de seguridad 2026-12, NUC-5 de A1). `instalar.sh` genera uno de 48 caracteres y
 * `argosisp actualizar` reemplaza uno vacío, de ejemplo o corto; aquí la API solo avisa al arrancar (no
 * se niega a arrancar: un laboratorio puede usar uno corto a propósito).
 */

const EJEMPLOS = [
    'marcador',
    'cambia',
    'changeme',
    'token-interno-de-desarrollo',
    'token-interno-de-pruebas',
    'secret',
    'secreto',
    'token',
]

export const LARGO_MINIMO_TOKEN = 32

/** Motivo para la persona si el token es débil; null si sirve. Nunca incluye el valor. */
export function debilidadTokenInterno(valor: string | undefined | null): string | null {
    const token = (valor ?? '').trim()
    if (!token) return 'está vacío'
    const minusculas = token.toLowerCase()
    if (EJEMPLOS.includes(minusculas) || /ejemplo|cambia-?est|changeme|marcador/.test(minusculas)) {
        return 'es el valor de ejemplo'
    }
    if (token.length < LARGO_MINIMO_TOKEN) return `tiene menos de ${LARGO_MINIMO_TOKEN} caracteres`
    if (new Set(token).size < 8) return 'repite muy pocos caracteres distintos'
    return null
}

/** Aviso en el log al arrancar el servidor HTTP (`start/integraciones.ts`); devuelve el motivo. */
export function avisarTokenInternoDebil(
    valor: string | undefined = process.env.INTERNAL_TOKEN,
): string | null {
    const motivo = debilidadTokenInterno(valor)
    if (motivo) {
        logger.warn(
            { motivo },
            `INTERNAL_TOKEN ${motivo}: protege /api/v1/internal/* (aaa, coa, WireGuard). Genera uno de 48 ` +
                'caracteres (argosisp actualizar lo reemplaza si falta o es el de ejemplo)',
        )
    }
    return motivo
}
