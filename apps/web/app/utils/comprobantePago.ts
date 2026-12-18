import type { Problem, Schema } from '@argosisp/contracts'

/**
 * Comprobante (foto o PDF) adjunto a un pago (diseño «Adjunto al cobrar», aprobado por el PM el 16
 * dic 2026; API #460). Siempre opcional y solo con transferencia, ACH, depósito, agente y remesa:
 * con efectivo, tarjeta o pago en línea el campo no aparece.
 */
export type AdjuntoPago = Schema<'AdjuntoPago'>
export type ComprobantePago = Schema<'ComprobantePago'>
export type ComprobantePagoAnterior = Schema<'ComprobantePagoAnterior'>
type MetodoPagoComprobante = Schema<'Pago'>['metodo']

/** Métodos que aceptan comprobante (los mismos de la API: 422 `comprobante_no_permitido_metodo`). */
export const METODOS_CON_COMPROBANTE: readonly MetodoPagoComprobante[] = ['transferencia', 'ach', 'deposito', 'agente', 'remesa']

export function aceptaComprobante(metodo: MetodoPagoComprobante | string | null | undefined): boolean {
    return (METODOS_CON_COMPROBANTE as readonly string[]).includes(metodo ?? '')
}

/** Tipos que acepta la API (revisa la firma del archivo, no la extensión). */
export const TIPOS_COMPROBANTE = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const
export const ACEPTA_COMPROBANTE = TIPOS_COMPROBANTE.join(',')
/** Tope de la API: más de 5 MB responde 422 `archivo_muy_grande`. */
export const TOPE_COMPROBANTE = 5 * 1024 * 1024

export const AYUDA_TIPOS_COMPROBANTE = 'JPG, PNG, WebP o PDF · hasta 5 MB'

/** Ayuda bajo el campo vacío según el método (tablero `AdjCobro`). */
export function ayudaComprobante(metodo: MetodoPagoComprobante | string): string {
    switch (metodo) {
        case 'deposito':
            return 'La foto de la boleta sellada por el banco.'
        case 'agente':
            return 'La foto del comprobante del agente.'
        case 'remesa':
            return 'El recibo o la captura de la remesadora.'
        default:
            return 'La captura de la transferencia o el PDF que mandó el cliente.'
    }
}

/** Etiqueta corta del tipo: «JPG», «PNG», «WebP» o «PDF». */
export function etiquetaTipoComprobante(tipo: string): string {
    switch (tipo) {
        case 'image/jpeg':
            return 'JPG'
        case 'image/png':
            return 'PNG'
        case 'image/webp':
            return 'WebP'
        case 'application/pdf':
            return 'PDF'
        default:
            return 'Archivo'
    }
}

export function esPdfComprobante(tipo: string | null | undefined): boolean {
    return tipo === 'application/pdf'
}

/** Por qué no se puede subir un archivo antes de pedirlo a la API (`null` si se puede). */
export type FalloComprobante = 'tipo' | 'tamano'

export function revisarArchivoComprobante(archivo: Pick<File, 'type' | 'size'>): FalloComprobante | null {
    if (!(TIPOS_COMPROBANTE as readonly string[]).includes(archivo.type)) {
        return 'tipo'
    }
    return archivo.size > TOPE_COMPROBANTE ? 'tamano' : null
}

/** El 422 de la API que corresponde a un fallo de tipo o de tamaño. */
export function falloDeProblema(problema: Problem): FalloComprobante | null {
    const reglas = [problema.type, ...(problema.errors ?? []).map(e => e.rule ?? '')].join(' ')
    if (reglas.includes('archivo_tipo_no_permitido')) {
        return 'tipo'
    }
    return reglas.includes('archivo_muy_grande') ? 'tamano' : null
}

/** Lado mayor de una foto al achicarla en el navegador (decisión del PM: reducir fotos grandes). */
const LADO_MAXIMO = 2000

/**
 * Achica una foto grande antes de subirla (JPEG de 2000 px de lado mayor como máximo). Un PDF, una
 * foto pequeña o un navegador sin `canvas` devuelven el archivo tal cual: la API decide.
 */
export async function achicarFoto(archivo: File): Promise<File> {
    if (!archivo.type.startsWith('image/') || archivo.size <= 1024 * 1024 || typeof createImageBitmap !== 'function') {
        return archivo
    }
    try {
        const imagen = await createImageBitmap(archivo)
        const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height))
        const lienzo = document.createElement('canvas')
        lienzo.width = Math.round(imagen.width * escala)
        lienzo.height = Math.round(imagen.height * escala)
        lienzo.getContext('2d')?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
        imagen.close()
        const blob = await new Promise<Blob | null>(resolve => lienzo.toBlob(resolve, 'image/jpeg', 0.85))
        if (!blob || blob.size >= archivo.size) {
            return archivo
        }
        const nombre = archivo.name.replace(/\.[^.]+$/, '') || 'comprobante'
        return new File([blob], `${nombre}.jpg`, { type: 'image/jpeg' })
    }
    catch {
        return archivo
    }
}

/** Quién y cuándo lo adjuntó: «lo subió Karla Ruiz al cobrar». */
export function textoOrigenComprobante(comprobante: Pick<ComprobantePago, 'origen' | 'subido_por_nombre'>): string {
    const quien = comprobante.subido_por_nombre ?? 'alguien'
    switch (comprobante.origen) {
        case 'cobro':
            return `lo subió ${quien} al cobrar`
        case 'despues':
            return `lo agregó ${quien} después`
        default:
            return `lo reemplazó ${quien}`
    }
}

/** Errores de las acciones del comprobante en palabras simples (`type` de la API, #460). */
export const PROBLEMAS_COMPROBANTE: Record<string, string> = {
    pago_con_comprobante: 'Este pago ya tiene un comprobante: se reemplaza con motivo.',
    pago_sin_comprobante: 'Este pago ya no tiene comprobante: agrégalo de nuevo.',
    pago_anulado: 'El pago está anulado: su comprobante se puede ver, pero no cambiar.',
    comprobante_cambio: 'Otra persona cambió el comprobante mientras lo veías. Vuelve a cargar el pago.',
    adjunto_usado: 'Ese archivo ya se usó en otro pago. Sube uno nuevo.',
    adjunto_no_encontrado: 'El archivo subido ya no existe (se borra a las 24 h si no se usa). Súbelo otra vez.',
    comprobante_no_permitido_metodo: 'Solo los pagos por transferencia, depósito, agente o remesa llevan comprobante.',
}

export function textoProblemaComprobante(problema: Problem): string {
    const clave = Object.keys(PROBLEMAS_COMPROBANTE).find(tipo => problema.type.endsWith(tipo) || (problema.errors ?? []).some(e => e.rule === tipo))
    return clave ? (PROBLEMAS_COMPROBANTE[clave] ?? problema.title) : (problema.detail ?? problema.title)
}
