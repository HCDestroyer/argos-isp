import type { Schema } from '@argosisp/contracts'

/**
 * Lo poco del directorio de clientes que usan el layout (Ctrl K) y la campana, que van en el paquete
 * inicial del panel. Lo demás (`directorio.ts`) solo lo cargan sus pantallas, en su propio chunk.
 */
export type AvisoDirectorio = Schema<'AvisoDirectorio'>

/** El texto buscado vale para la API: de 3 a 100 caracteres sin los espacios de los lados. */
export function textoBuscable(q: string): boolean {
    const limpio = q.trim()
    return limpio.length >= 3 && limpio.length <= 100
}

/** Texto de un aviso de la campana: «Sin acceso a Costa», «Occidente cambió de identificador». */
export function textoAvisoDirectorio(aviso: AvisoDirectorio): { titulo: string, detalle: string } {
    if (aviso.estado === 'incompatible') {
        return { titulo: `${aviso.servidor_nombre}: versión incompatible`, detalle: `Habla el directorio ${aviso.contrato_directorio ?? 'de otra versión'}. Actualiza el que esté atrás.` }
    }
    if (aviso.motivo === 'uid_cambiado') {
        return { titulo: `${aviso.servidor_nombre} cambió de identificador`, detalle: 'Hace falta conectarlo con un enlace nuevo.' }
    }
    if (aviso.motivo === 'no_expuesto') {
        return { titulo: `Sin acceso a ${aviso.servidor_nombre}`, detalle: 'Dejó de compartir sus clientes.' }
    }
    return { titulo: `Sin acceso a ${aviso.servidor_nombre}`, detalle: 'Revocó la conexión. Pide allá un enlace nuevo.' }
}
