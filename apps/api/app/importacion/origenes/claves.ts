/**
 * Estado de una clave PPPoE que viene del origen (`contratos/importar-otros.md` §5).
 *
 * - `ok`: texto sin espacios de hasta 64 caracteres.
 * - `vacia`: no vino.
 * - `enmascarada`: solo asteriscos (`***`).
 * - `cifrada`: base64 de 44 caracteres o más que termina en `=`, como `routers.password` de SmartISP
 *   (88 caracteres) y el ejemplo de `pass_hot` de su API pública. Una clave real de PPPoE casi nunca
 *   tiene esa forma; si una lo tuviera, se completa igual desde el router.
 */
export type EstadoClave = 'ok' | 'vacia' | 'enmascarada' | 'cifrada'

export function estadoClave(valor: string | null | undefined): EstadoClave {
    const t = (valor ?? '').trim()
    if (!t) return 'vacia'
    if (/^\*+$/.test(t)) return 'enmascarada'
    if (t.length >= 44 && t.length % 4 === 0 && /^[A-Za-z0-9+/]+={1,2}$/.test(t)) return 'cifrada'
    if (t.length > 64 || /\s/.test(t)) return 'enmascarada'
    return 'ok'
}

export const MOTIVO_CLAVE: Record<Exclude<EstadoClave, 'ok'>, string> = {
    vacia: 'vacía',
    enmascarada: 'enmascarada',
    cifrada: 'cifrada por el sistema de origen',
}

/** Aviso del adaptador para un servicio PPPoE con la clave pendiente (nunca lleva la clave). */
export function avisoClavePendiente(estado: Exclude<EstadoClave, 'ok'>): string {
    return (
        `clave PPPoE pendiente (${MOTIVO_CLAVE[estado]} en el origen): se toma del /ppp secret del router ` +
        'agregado a ArgosIsp; si el router no la tiene, ArgosIsp genera una nueva y se lleva al equipo por el ACS o en visita'
    )
}
