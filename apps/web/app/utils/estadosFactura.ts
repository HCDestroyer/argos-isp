import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import Decimal from 'decimal.js'

/**
 * Los dos estados de una factura (tablero PlanFacturaEstados, aprobado por el PM el 30 nov 2026):
 * **Cobro** (si ya se cobró) y **SAT** (qué pasó con la factura electrónica). Todo sale de campos de
 * la API (`estado`, `fel_estado`, `fel_accion`, `no_fiscal`, `fel_modo`, `recibo_numero`); el
 * panel solo los traduce. La etiqueta de la SAT es gris cuando todo está bien y solo se pinta
 * cuando hay que hacer algo (`actuar`).
 */
export interface EstadoVisible {
    /** Clave estable (para pruebas y `data-*`). */
    clave: string
    etiqueta: string
    color: NonNullable<BadgeProps['color']>
    icono: string
}

export interface EstadoSatVisible extends EstadoVisible {
    /** Hay que hacer algo (rechazada) o esperar (en proceso): se pinta; si no, gris. */
    actuar: boolean
    /** Qué significa, en una línea (tabla «Estados de una factura» y título del badge). */
    ayuda: string
}

type FacturaCobro = Pick<Schema<'Factura'>, 'estado' | 'total' | 'pagado' | 'vence_en' | 'recibo_numero' | 'recibo_anulado_numero'>
type FacturaSat = Pick<Schema<'Factura'>, 'estado' | 'fel_estado' | 'fel_accion' | 'fel_modo' | 'no_fiscal'>

function diasVencida(factura: Pick<Schema<'Factura'>, 'estado' | 'vence_en'>, hoy: string): number {
    if (!['emitida', 'parcial', 'vencida'].includes(factura.estado)) {
        return 0
    }
    const dias = Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${factura.vence_en.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
    return dias > 0 ? dias : 0
}

/**
 * Cobro: Pendiente, Vencida · N días, Abonada · falta Q…, Pagada, Pagada · Recibo #N, Acreditada
 * (· NC #N con `notaCredito`), Anulada y Castigada. `hoy` en hora de Guatemala (`YYYY-MM-DD`).
 */
export function estadoCobroFactura(factura: FacturaCobro, hoy: string, notaCredito: number | null = null): EstadoVisible {
    const saldo = new Decimal(factura.total).minus(factura.pagado)
    switch (factura.estado) {
        case 'anulada':
            return { clave: 'anulada', etiqueta: 'Anulada', color: 'neutral', icono: 'i-lucide-circle-x' }
        case 'castigada':
            return { clave: 'castigada', etiqueta: 'Castigada', color: 'neutral', icono: 'i-lucide-file-x' }
        case 'acreditada':
            return { clave: 'acreditada', etiqueta: notaCredito ? `Acreditada · NC #${notaCredito}` : 'Acreditada', color: 'neutral', icono: 'i-lucide-file-minus' }
        case 'pagada':
            return typeof factura.recibo_numero === 'number'
                ? { clave: 'pagada_recibo', etiqueta: `Pagada · Recibo #${factura.recibo_numero}`, color: 'success', icono: 'i-lucide-receipt-text' }
                : { clave: 'pagada', etiqueta: 'Pagada', color: 'success', icono: 'i-lucide-check' }
        case 'por_certificar':
            return { clave: 'por_certificar', etiqueta: 'Aún no es deuda', color: 'neutral', icono: 'i-lucide-file-clock' }
        default:
            break
    }
    const dias = diasVencida(factura, hoy)
    const reciboAnulado = (factura.recibo_numero ?? null) === null && typeof factura.recibo_anulado_numero === 'number'
        ? ` · Recibo #${factura.recibo_anulado_numero} anulado`
        : ''
    if (dias > 0 || factura.estado === 'vencida') {
        return { clave: 'vencida', etiqueta: dias > 0 ? `Vencida · ${dias} ${dias === 1 ? 'día' : 'días'}${reciboAnulado}` : `Vencida${reciboAnulado}`, color: 'error', icono: 'i-lucide-triangle-alert' }
    }
    if (factura.estado === 'parcial') {
        return { clave: 'abonada', etiqueta: `Abonada · falta ${formatearQuetzales(saldo)}`, color: 'warning', icono: 'i-lucide-banknote' }
    }
    return { clave: 'pendiente', etiqueta: `Pendiente${reciboAnulado}`, color: 'warning', icono: 'i-lucide-clock' }
}

/**
 * SAT: Certificada, Se certifica al cobrar, Certificando…, Reintentando sola, Rechazada por la
 * SAT, En contingencia, Anulación en proceso, Anulada en la SAT, No va a la SAT y Sin factura
 * electrónica.
 */
export function estadoSatFactura(factura: FacturaSat): EstadoSatVisible {
    if (factura.no_fiscal) {
        return { clave: 'no_fiscal', etiqueta: 'No va a la SAT', color: 'info', icono: 'i-lucide-receipt-text', actuar: false, ayuda: 'Caja sin factura o cargo que no se factura' }
    }
    switch (factura.fel_estado) {
        case 'certificado':
            return { clave: 'certificada', etiqueta: 'Certificada', color: 'neutral', icono: 'i-lucide-shield-check', actuar: false, ayuda: 'La SAT la aceptó; tiene serie y número' }
        case 'pendiente':
        case 'enviando':
            return { clave: 'certificando', etiqueta: 'Certificando…', color: 'info', icono: 'i-lucide-refresh-cw', actuar: false, ayuda: 'En la cola, unos segundos' }
        case 'error_temporal':
            return { clave: 'reintentando', etiqueta: 'Reintentando sola', color: 'warning', icono: 'i-lucide-refresh-cw', actuar: false, ayuda: 'La SAT no respondió; Argos reintenta solo' }
        case 'rechazado':
            return factura.estado === 'anulada'
                ? { clave: 'sin_dte', etiqueta: 'No se certificó', color: 'neutral', icono: 'i-lucide-shield-off', actuar: false, ayuda: 'Se anuló antes de que la SAT la aceptara' }
                : { clave: 'rechazada', etiqueta: 'Rechazada por la SAT', color: 'error', icono: 'i-lucide-triangle-alert', actuar: true, ayuda: 'Hay que actuar: dice el motivo y el botón para arreglarlo' }
        case 'contingencia':
            return { clave: 'contingencia', etiqueta: 'En contingencia', color: 'warning', icono: 'i-lucide-cloud-off', actuar: false, ayuda: 'Sin conexión con la SAT; se envía después' }
        case 'anulacion_pendiente':
            return { clave: 'anulacion_en_proceso', etiqueta: 'Anulación en proceso', color: 'warning', icono: 'i-lucide-clock', actuar: false, ayuda: 'Se pidió anular; la SAT confirma en minutos' }
        case 'anulado':
            return { clave: 'anulada_sat', etiqueta: 'Anulada en la SAT', color: 'neutral', icono: 'i-lucide-circle-x', actuar: false, ayuda: 'La SAT confirmó la anulación' }
        default:
            break
    }
    if (factura.fel_modo === 'desactivada') {
        return { clave: 'sin_fel', etiqueta: 'Sin factura electrónica', color: 'neutral', icono: 'i-lucide-shield-off', actuar: false, ayuda: 'La empresa no usa factura electrónica' }
    }
    if (factura.fel_accion === 'al_cobrar') {
        return { clave: 'al_cobrar', etiqueta: 'Se certifica al cobrar', color: 'neutral', icono: 'i-lucide-clock', actuar: false, ayuda: 'Aviso de cobro: se certifica al pagarla' }
    }
    if (factura.fel_accion === 'automatica') {
        return { clave: 'certificando', etiqueta: 'Certificando…', color: 'info', icono: 'i-lucide-refresh-cw', actuar: false, ayuda: 'En la cola, unos segundos' }
    }
    if (factura.fel_accion === 'certificar_opcional') {
        return { clave: 'opcional', etiqueta: 'Sin certificar (opcional)', color: 'neutral', icono: 'i-lucide-shield-half', actuar: false, ayuda: 'FEL opcional: se certifica si lo pides' }
    }
    return { clave: 'sin_dte', etiqueta: 'Sin DTE', color: 'neutral', icono: 'i-lucide-shield-off', actuar: false, ayuda: 'No tiene documento de la SAT' }
}

/** Pestañas de la lista (`GET /facturas?pestana=`) con su nombre y si su contador pide acción. */
export const PESTANAS_FACTURAS: { valor: PestanaFacturas, etiqueta: string, icono?: string, alerta?: boolean }[] = [
    { valor: 'todas', etiqueta: 'Todas' },
    { valor: 'pendientes', etiqueta: 'Pendientes' },
    { valor: 'vencidas', etiqueta: 'Vencidas', icono: 'i-lucide-triangle-alert', alerta: true },
    { valor: 'pagadas', etiqueta: 'Pagadas' },
    { valor: 'sat_por_resolver', etiqueta: 'SAT por resolver', icono: 'i-lucide-shield-alert', alerta: true },
    { valor: 'anuladas', etiqueta: 'Anuladas' },
]

/** Filtro «SAT» de la lista (`GET /facturas?sat=`). */
export const FILTROS_SAT: { valor: FiltroSatFacturas, etiqueta: string }[] = [
    { valor: 'por_resolver', etiqueta: 'Por resolver' },
    { valor: 'certificada', etiqueta: 'Certificadas' },
    { valor: 'en_proceso', etiqueta: 'Certificando' },
    { valor: 'al_cobrar', etiqueta: 'Se certifican al cobrar' },
    { valor: 'anulacion_en_proceso', etiqueta: 'Anulación en proceso' },
    { valor: 'anulada_sat', etiqueta: 'Anuladas en la SAT' },
    { valor: 'no_fiscal', etiqueta: 'No van a la SAT' },
    { valor: 'sin_fel', etiqueta: 'Sin factura electrónica' },
]

/** Documento que sale al imprimir o enviar (`FacturaDetalle.documento`). */
export const DOCUMENTOS_FACTURA: Record<DocumentoFactura, string> = {
    factura_sat: 'La factura certificada (PDF de la SAT)',
    aviso_cobro: 'El aviso de cobro',
    recibo: 'El recibo de pago',
    factura: 'La factura',
}

/** Nombre corto e ícono de cada acción de la factura (`AccionFactura.accion`). */
export const ACCIONES_FACTURA_VISTA: Record<AccionFactura['accion'], { etiqueta: string, icono: string }> = {
    cobrar: { etiqueta: 'Cobrar', icono: 'i-lucide-banknote' },
    imprimir: { etiqueta: 'Imprimir', icono: 'i-lucide-printer' },
    enviar: { etiqueta: 'Enviar', icono: 'i-lucide-send' },
    reintentar_sat: { etiqueta: 'Reintentar en la SAT', icono: 'i-lucide-refresh-cw' },
    certificar: { etiqueta: 'Certificar', icono: 'i-lucide-shield-check' },
    nota_credito: { etiqueta: 'Nota de crédito', icono: 'i-lucide-file-minus' },
    sustituir: { etiqueta: 'Sustituir', icono: 'i-lucide-replace' },
    anular: { etiqueta: 'Anular factura', icono: 'i-lucide-circle-x' },
    descargar_xml: { etiqueta: 'Descargar XML de la SAT', icono: 'i-lucide-file-code' },
    historial: { etiqueta: 'Historial', icono: 'i-lucide-history' },
}

/** Etiqueta de la acción según el documento (Imprimir aviso / Imprimir recibo). */
export function etiquetaAccionFactura(accion: AccionFactura['accion'], documento: DocumentoFactura | undefined): string {
    if (accion === 'imprimir') {
        return documento === 'aviso_cobro' ? 'Imprimir aviso' : documento === 'recibo' ? 'Imprimir recibo' : 'Imprimir'
    }
    if (accion === 'enviar') {
        return documento === 'recibo' ? 'Enviar recibo' : 'Enviar'
    }
    return ACCIONES_FACTURA_VISTA[accion].etiqueta
}

/** Las tres salidas del pago al anular (paso «El pago» del tablero PlanFacturaAnular). */
export const MODOS_PAGO_ANULACION: Record<ModoPagosAnulacion, { etiqueta: string, corta: string, descripcion: string, icono: string }> = {
    saldo_a_favor: {
        etiqueta: 'Dejarlo como saldo a favor del cliente',
        corta: 'Saldo a favor',
        descripcion: 'Recomendado. Se aplica solo a su próxima factura. La caja no cambia.',
        icono: 'i-lucide-circle-dollar-sign',
    },
    otra_factura: {
        etiqueta: 'Pasarlo a otra factura',
        corta: 'Otra factura',
        descripcion: 'Por ejemplo, a la del mes que ya se emitió con el plan correcto.',
        icono: 'i-lucide-arrow-right-left',
    },
    anular_pago: {
        etiqueta: 'Devolver el dinero: anular el pago',
        corta: 'Anular el pago',
        descripcion: 'Si se le devolvió el efectivo o el pago fue un error. Pide el permiso de anular pagos.',
        icono: 'i-lucide-undo-2',
    },
}

/** Motivos de anulación (paso 1); el texto que se manda es «motivo: explicación». */
export const MOTIVOS_ANULACION = [
    'El precio o el plan estaban mal',
    'Se emitió dos veces',
    'El servicio no se dio en ese periodo',
    'El cliente canceló antes del periodo',
    'Otro motivo',
] as const

export function motivoAnulacion(motivo: string, explicacion: string): string {
    const texto = explicacion.trim()
    return texto ? `${motivo}: ${texto}` : motivo
}

/** Qué dice el paso «Revisar» del camino en la SAT (`anulacion.sat.camino`). */
export function textoCaminoSat(sat: ResumenAnulacion['sat'], numero: string): { titulo: string, texto: string, color: 'success' | 'warning' | 'neutral' } {
    switch (sat.camino) {
        case 'anulacion_sat':
            return {
                titulo: `Factura ${numero} en la SAT`,
                texto: `Se pide la anulación${sat.anulable_hasta ? ` (estás en plazo hasta el ${formatearFechaCorta(sat.anulable_hasta)})` : ''}. Queda «Anulación en proceso» y se anula sola cuando la SAT confirma, en minutos.`,
                color: 'warning',
            }
        case 'nota_credito':
            return {
                titulo: `Nota de crédito${sat.nota_credito ? ` por ${formatearQuetzales(sat.nota_credito.monto)}` : ' por todo el total'}`,
                texto: `Ya pasó el plazo para anularla en la SAT${sat.anulable_hasta ? ` (venció el ${formatearFechaCorta(sat.anulable_hasta)})` : ''}. Sale una nota de crédito por todo el total y la factura queda «Acreditada».`,
                color: 'warning',
            }
        case 'descartar_dte':
            return { titulo: 'SAT', texto: 'Su documento aún no salía a la SAT: se descarta y no se certifica.', color: 'neutral' }
        default:
            return { titulo: 'SAT', texto: 'No está en la SAT: se anula aquí, sin trámite.', color: 'neutral' }
    }
}

/** Nombre del método de un pago que la API manda como texto (`metodo` de la simulación). */
export function etiquetaMetodoPago(metodo: string): string {
    return Object.hasOwn(ETIQUETAS_METODO, metodo) ? ETIQUETAS_METODO[metodo as keyof typeof ETIQUETAS_METODO] : metodo
}

/** Estado de una factura que la API manda como texto (`estado_antes`, `estado_despues`), en minúsculas. */
export function etiquetaEstadoFactura(estado: string): string {
    return estadoFacturaVisual(estado).etiqueta.toLocaleLowerCase('es-GT')
}
