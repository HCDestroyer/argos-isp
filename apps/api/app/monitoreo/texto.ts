import { limpiarTextoError } from '#shared/error_seguro'

/**
 * Enmascarado de texto libre del registro del sistema y de las corridas de crons: delega en
 * `limpiarTextoError` (sin SQL, sin stack, `clave=valor` sensibles y tokens como `***`).
 */
export function enmascararTexto(texto: string | null | undefined): string | null {
    return limpiarTextoError(texto, 500)
}
