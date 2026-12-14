import type { Schema } from '@argosisp/contracts'

type ExportacionApi = Schema<'Exportacion'>
type EntidadExportada = keyof NonNullable<ExportacionApi['filas']>

/**
 * Textos de la pestaña Exportar (Ajustes › Respaldos e importación; API de A6, fase X de
 * `contratos/respaldos-y-migracion.md` §5.2). Mismo patrón que `utils/respaldos.ts`.
 */

/** Los nueve CSV del archivo, en el orden del importador, con su nombre para la gente. */
export const ARCHIVOS_EXPORTACION: readonly { entidad: EntidadExportada, etiqueta: string }[] = [
    { entidad: 'routers', etiqueta: 'Routers' },
    { entidad: 'redes', etiqueta: 'Redes IPv4' },
    { entidad: 'planes', etiqueta: 'Planes' },
    { entidad: 'clientes', etiqueta: 'Clientes' },
    { entidad: 'servicios', etiqueta: 'Servicios' },
    { entidad: 'facturas', etiqueta: 'Facturas' },
    { entidad: 'saldos', etiqueta: 'Saldos' },
    { entidad: 'pagos', etiqueta: 'Pagos' },
    { entidad: 'promesas', etiqueta: 'Promesas' },
]

/** Qué lleva y qué no (§5.2): la nota de la pestaña y del manual. */
export const EXPORTACION_INCLUYE: readonly string[] = [
    'Clientes, servicios, routers, redes y planes',
    'Facturas, pagos, promesas y el saldo de cada cliente',
    'Un archivo CSV por cosa, con un LEEME que explica cada columna',
    'El mismo formato que «Importar»: se puede volver a importar',
]
export const EXPORTACION_NO_INCLUYE: readonly string[] = [
    'Contraseñas PPPoE, secretos RADIUS ni credenciales (salen vacías)',
    'El libro contable, cajas, bancos ni la facturación electrónica (FEL)',
    'Adjuntos: comprobantes de depósito, fotos ni documentos',
]

/**
 * Tamaño del .zip: como en Respaldos (base 1000), con un decimal bajo 10 KB/MB para que un archivo
 * de pocos MB no se lea redondo (`2.4 MB`, `312 MB`, `1.84 GB`).
 */
export function formatearTamanoExportacion(bytes: number | null | undefined): string {
    if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
        return '—'
    }
    if (bytes >= 1_000_000_000 || bytes < 1000) {
        return formatearTamanoRespaldo(bytes)
    }
    const [valor, unidad] = bytes >= 1_000_000 ? [bytes / 1_000_000, 'MB'] : [bytes / 1000, 'KB']
    return `${valor.toFixed(valor < 10 ? 1 : 0)} ${unidad}`
}

/** Fecha y hora de Guatemala en que se pidió. */
export function fechaExportacion(e: Pick<ExportacionApi, 'solicitada_en'>): { dia: string, hora: string } {
    return { dia: formatearDiaMesAnio(e.solicitada_en), hora: formatearHora(e.solicitada_en) }
}

/** Total de filas de los nueve archivos; `null` si todavía no hay archivo. */
export function filasExportacion(e: Pick<ExportacionApi, 'filas'>): number | null {
    if (!e.filas) {
        return null
    }
    return ARCHIVOS_EXPORTACION.reduce((suma, a) => suma + (e.filas?.[a.entidad] ?? 0), 0)
}

/** «312 clientes · 340 servicios»: lo primero que alguien busca en el archivo. */
export function resumenFilasExportacion(e: Pick<ExportacionApi, 'filas'>): string | null {
    if (!e.filas) {
        return null
    }
    return `${formatearEntero(e.filas.clientes)} clientes · ${formatearEntero(e.filas.servicios)} servicios`
}

/** Una exportación que todavía avanza: la lista se vuelve a leer sola. */
export function exportacionAvanza(e: Pick<ExportacionApi, 'estado'>): boolean {
    return e.estado === 'en_cola' || e.estado === 'generando'
}

/** El estado con su nota debajo, como en Respaldos: ícono + texto + color. */
export function estadoExportacion(e: ExportacionApi): ChipRespaldo & { nota: string } {
    switch (e.estado) {
        case 'lista':
            return { etiqueta: 'Lista', color: 'success', icono: 'i-lucide-check', nota: resumenFilasExportacion(e) ?? 'Lista para descargar' }
        case 'generando':
            return { etiqueta: 'Generando', color: 'info', icono: 'i-lucide-refresh-cw', nota: `Empezó ${formatearHora(e.iniciada_en ?? e.solicitada_en)} · la lista se actualiza sola` }
        case 'en_cola':
            return { etiqueta: 'En cola', color: 'info', icono: 'i-lucide-clock', nota: 'Empieza en unos segundos' }
        case 'fallida':
            return { etiqueta: 'Falló', color: 'error', icono: 'i-lucide-circle-x', nota: e.error ?? causaFalloExportacion(e.error_codigo) }
        case 'expirada':
            return { etiqueta: 'Expirada', color: 'neutral', icono: 'i-lucide-hourglass', nota: 'Su archivo se borró: se guardan las 5 más nuevas' }
    }
}

/** Por qué falló cuando la API no mandó el texto (`error_codigo`). */
export function causaFalloExportacion(codigo: string | null): string {
    switch (codigo) {
        case 'interrumpida':
            return 'Se interrumpió: el servidor se reinició mientras se generaba'
        case 'sin_espacio':
            return 'Sin espacio libre en el servidor'
        case 'exportacion_muy_grande':
            return 'El archivo pasaría de 4 GB'
        default:
            return 'El servidor no dijo por qué'
    }
}

/** «09:15 a 09:16 (1 min)»; `null` si no empezó o no terminó. */
export function duracionExportacion(e: Pick<ExportacionApi, 'iniciada_en' | 'terminada_en'>): string | null {
    return duracionRespaldo({ iniciado_en: e.iniciada_en, terminado_en: e.terminada_en })
}

/**
 * Por qué no se puede pedir una exportación ahora (el botón queda apagado con el motivo al lado), o
 * `null`: sin empresa activa, o ya hay una en cola o generándose (la API daría 409).
 */
export function motivoSinExportarDe(empresaId: number | null, filas: readonly Pick<ExportacionApi, 'estado'>[]): string | null {
    if (empresaId === null) {
        return 'Elige una empresa'
    }
    if (filas.some(exportacionAvanza)) {
        return 'Ya hay una exportación en curso'
    }
    return null
}
