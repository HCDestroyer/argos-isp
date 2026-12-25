/**
 * RADIUS-9 (A2, auditoría de seguridad dic-2026): un NAS solo autoriza y reporta a los clientes de su
 * router, salvo que el router tenga `permitir_otros_nas`. El modo global `RADIUS_NAS_MODO` decide si
 * se rechaza (`rechazar`) o solo se deja constancia (`registrar`).
 */

/** Ayuda de la casilla en la edición del router (texto que propone A2 en `a2.md`). */
export const AYUDA_PERMITIR_OTROS_NAS = 'Solo si este router comparte clientes con otro concentrador. Apagado, otro router no puede autorizar ni reportar a sus clientes.'

/** Comando y cambio para pasar a `rechazar` cuando ya nadie entra por otro router. */
export const PASO_A_RECHAZAR = { variable: 'RADIUS_NAS_MODO=rechazar', comando: 'argosisp levantar' }

export const MODOS_NAS: Record<NasDistintos['modo'], { etiqueta: string, descripcion: string, icono: string, color: 'success' | 'warning' }> = {
    rechazar: {
        etiqueta: 'Solo desde su router',
        descripcion: 'Un router que no es el del cliente recibe rechazo.',
        icono: 'i-lucide-shield-check',
        color: 'success',
    },
    registrar: {
        etiqueta: 'Solo se registra',
        descripcion: 'Por ahora no se rechaza a nadie: solo se anota quién entra por otro router.',
        icono: 'i-lucide-eye',
        color: 'warning',
    },
}

/** «3 clientes entran por otro router» / «Nadie entró por otro router». */
export function tituloNasDistintos(servicios: number, dias: number): string {
    if (servicios === 0) {
        return `Nadie entró por otro router en ${dias === 1 ? 'el último día' : `los últimos ${dias} días`}`
    }
    return `${servicios === 1 ? '1 cliente entra' : `${servicios} clientes entran`} por otro router`
}
