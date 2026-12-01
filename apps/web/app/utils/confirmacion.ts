/**
 * Regla única de confirmación (auditoría visual del 30 nov 2026, aprobada por el PM):
 *
 * - 0 · sin confirmar: se deshace igual de fácil (el aviso trae «Deshacer»).
 * - 1 · confirmar: mueve dinero o el estado de muchos, sale del sistema (SAT, router, Iris) o no se
 *   deshace con un clic. `ConfirmacionModal` con `resumen`.
 * - 2 · confirmar con motivo: anular, retirar, suspender… `AccionMotivoModal` con `resumen`.
 * - 3 · escribir para confirmar: un periodo o la empresa entera, sin reverso simple. Nivel 1 o 2 con
 *   `escribir` (el nombre o el año que hay que teclear).
 */
export interface ResumenConfirmacion {
    etiqueta: string
    valor: string
}

/** ¿Lo escrito coincide con lo pedido? Sin distinguir mayúsculas ni espacios de los extremos. */
export function coincideEscrito(escrito: string, pedido: string): boolean {
    return escrito.trim().toLocaleLowerCase('es-GT') === pedido.trim().toLocaleLowerCase('es-GT')
}
