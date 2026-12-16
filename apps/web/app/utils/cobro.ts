import type { Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import * as z from 'zod'

type Factura = Schema<'Factura'>
type Metodo = Schema<'Pago'>['metodo']

/** Fecha de hoy en Guatemala (`2026-10-15`), para decidir qué facturas están vencidas. */
export function hoyGuatemala(ahora: Date = new Date()): string {
    // en-CA da `AAAA-MM-DD`.
    return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)
}

/**
 * Lo que falta pagar de una factura (`total - pagado`). Una factura `pagada` o `acreditada` no debe
 * nada aunque `pagado < total`: con una diferencia de cobro cerrada como gasto (decisión B, A3)
 * `pagado` es solo el dinero cobrado y la diferencia no entra ahí. Manda el estado.
 */
export function saldoFactura(factura: { total: string, pagado: string, estado?: Factura['estado'] }): Decimal {
    if (factura.estado === 'pagada' || factura.estado === 'acreditada') {
        return new Decimal(0)
    }
    return Decimal.max(0, new Decimal(factura.total).minus(factura.pagado))
}

/** Vencida: la API ya la marcó, o su `vence_en` es anterior a hoy en Guatemala. */
export function facturaVencida(factura: Factura, hoy: string): boolean {
    return factura.estado === 'vencida' || factura.vence_en < hoy
}

export interface ResumenPendiente {
    /** Suma de lo que falta pagar de las facturas pendientes. */
    pendiente: Decimal
    /** Solo de las vencidas. */
    vencido: Decimal
    vencidas: number
    facturas: Factura[]
}

/** Totales del cobro sobre `facturas_pendientes` del estado de cuenta, con `decimal.js`. */
export function resumenPendiente(facturas: Factura[], hoy: string): ResumenPendiente {
    const conSaldo = facturas
        .filter(f => f.estado !== 'pagada' && f.estado !== 'anulada' && saldoFactura(f).gt(0))
        .sort((a, b) => a.periodo.localeCompare(b.periodo) || a.id - b.id)
    let pendiente = new Decimal(0)
    let vencido = new Decimal(0)
    let vencidas = 0
    for (const factura of conSaldo) {
        const saldo = saldoFactura(factura)
        pendiente = pendiente.plus(saldo)
        if (facturaVencida(factura, hoy)) {
            vencido = vencido.plus(saldo)
            vencidas++
        }
    }
    return { pendiente, vencido, vencidas, facturas: conSaldo }
}

/** Facturas marcadas por defecto al elegir cliente: las vencidas, en el orden de la pantalla. */
export function marcadasPorDefecto(resumen: ResumenPendiente, hoy: string): number[] {
    return resumen.facturas.filter(f => facturaVencida(f, hoy)).map(f => f.id)
}

/** Suma de lo que falta pagar de las facturas marcadas. */
export function sumaMarcadas(facturas: readonly Factura[], marcadas: readonly number[]): Decimal {
    return facturas.filter(f => marcadas.includes(f.id)).reduce((suma, f) => suma.plus(saldoFactura(f)), new Decimal(0))
}

export interface LineaDistribucion {
    factura: Factura
    aplicado: Decimal
    /** Recibe algo pero no queda pagada. */
    parcial: boolean
}

export interface DistribucionPago {
    /** Las marcadas, en el orden en que se mandan (`facturas[]`). */
    marcadas: LineaDistribucion[]
    /** La marcada que quedará con saldo, si el monto no alcanza. */
    parcial: LineaDistribucion | null
    /** Marcadas que no reciben nada. */
    sinCubrir: Factura[]
    /** Lo que sobra después de las marcadas. */
    excedente: Decimal
    /** Cómo se reparte el excedente en las demás facturas (la más antigua primero, como la API). */
    otras: LineaDistribucion[]
    /** Lo que queda como saldo a favor (anticipo). */
    aFavor: Decimal
}

/** Orden de `facturasPendientes` en la API: vencimiento, periodo, id. */
function ordenApi(a: Factura, b: Factura): number {
    return a.vence_en.localeCompare(b.vence_en) || a.periodo.localeCompare(b.periodo) || a.id - b.id
}

function repartir(monto: Decimal, facturas: readonly Factura[]): { lineas: LineaDistribucion[], resto: Decimal } {
    let resto = monto
    const lineas = facturas.map((factura) => {
        const saldo = saldoFactura(factura)
        const aplicado = Decimal.min(Decimal.max(resto, 0), saldo)
        resto = resto.minus(aplicado)
        return { factura, aplicado, parcial: aplicado.gt(0) && aplicado.lt(saldo) }
    })
    return { lineas, resto }
}

/**
 * Vista previa de `POST /pagos` con `facturas[]`: la API paga primero las pedidas (en ese orden,
 * de cualquier cliente: pago de terceros), luego las demás **del pagador** de la más antigua a la
 * más nueva, y el excedente queda como anticipo del pagador (`registrarPago` de A3). `propias`
 * son las facturas del pagador; sin ella, se usan todas. Todo con `decimal.js`.
 */
export function distribuirPago(monto: Decimal, facturas: readonly Factura[], marcadas: readonly number[], propias: readonly Factura[] = facturas): DistribucionPago {
    const elegidas = marcadas
        .map(id => facturas.find(f => f.id === id))
        .filter((f): f is Factura => f !== undefined)
    const primera = repartir(monto, elegidas)
    const demas = propias.filter(f => !marcadas.includes(f.id)).sort(ordenApi)
    const segunda = repartir(primera.resto, demas)
    return {
        marcadas: primera.lineas,
        parcial: primera.lineas.find(l => l.parcial) ?? null,
        sinCubrir: primera.lineas.filter(l => l.aplicado.isZero()).map(l => l.factura),
        excedente: Decimal.max(primera.resto, 0),
        otras: segunda.lineas.filter(l => l.aplicado.gt(0)),
        aFavor: Decimal.max(segunda.resto, 0),
    }
}

/** Monto sugerido: el total vencido; si no hay vencido, el pendiente; si no debe nada, vacío. */
export function montoSugerido(resumen: ResumenPendiente): string {
    if (resumen.vencido.gt(0)) {
        return resumen.vencido.toFixed(2)
    }
    return resumen.pendiente.gt(0) ? resumen.pendiente.toFixed(2) : ''
}

/** Métodos que registra el cajero (todos los del enum salvo `pasarela`, que llega por la pasarela). */
export type MetodoCobro = Exclude<Metodo, 'pasarela'>

export interface OpcionMetodo {
    metodo: MetodoCobro
    etiqueta: string
    icono: string
}

/** Métodos del cobro, con los valores del enum del contrato (`Pago.metodo`). */
export const METODOS_COBRO: OpcionMetodo[] = [
    { metodo: 'caja', etiqueta: 'Efectivo en caja', icono: 'i-lucide-banknote' },
    { metodo: 'deposito', etiqueta: 'Depósito bancario', icono: 'i-lucide-landmark' },
    { metodo: 'transferencia', etiqueta: 'Transferencia', icono: 'i-lucide-arrow-right-left' },
    { metodo: 'ach', etiqueta: 'ACH', icono: 'i-lucide-building-2' },
    { metodo: 'remesa', etiqueta: 'Remesa', icono: 'i-lucide-send' },
    { metodo: 'agente', etiqueta: 'Agente bancario', icono: 'i-lucide-store' },
    { metodo: 'debito', etiqueta: 'Débito / tarjeta', icono: 'i-lucide-credit-card' },
]

export const ETIQUETAS_METODO: Record<Metodo, string> = {
    caja: 'Efectivo en caja',
    deposito: 'Depósito bancario',
    transferencia: 'Transferencia',
    ach: 'ACH',
    remesa: 'Remesa',
    agente: 'Agente bancario',
    debito: 'Débito / tarjeta',
    pasarela: 'Pago en línea',
}

type DatoBancario = 'referencia' | 'cuenta_bancaria_id' | 'banco_origen_id'

/**
 * Datos obligatorios por método, igual que `DATOS_POR_METODO` de `registrarPago` (A3). Con otro
 * método, `cuenta_bancaria_id` y `banco_origen_id` no se mandan (la API responde `no_aplica`).
 */
export const DATOS_POR_METODO: Record<MetodoCobro, readonly DatoBancario[]> = {
    caja: [],
    deposito: ['cuenta_bancaria_id', 'referencia'],
    transferencia: ['banco_origen_id', 'cuenta_bancaria_id', 'referencia'],
    ach: ['banco_origen_id', 'cuenta_bancaria_id', 'referencia'],
    remesa: ['cuenta_bancaria_id', 'referencia'],
    agente: [],
    debito: [],
}

export function pideDato(metodo: MetodoCobro, dato: DatoBancario): boolean {
    return DATOS_POR_METODO[metodo].includes(dato)
}

/** Cómo se llama la referencia en cada método (boleta, código de remesa, autorización…). */
export function etiquetaReferencia(metodo: Metodo): string {
    switch (metodo) {
        case 'deposito':
            return 'Número de boleta'
        case 'transferencia':
            return 'Referencia de la transferencia'
        case 'ach':
            return 'Referencia ACH'
        case 'remesa':
            return 'Código de la remesa'
        case 'debito':
            return 'Autorización'
        default:
            return 'Referencia'
    }
}

/** El código de un problema (`urn:argosisp:problema:<codigo>`) o `null`. */
export function codigoProblema(problema: { type: string }): string | null {
    const prefijo = 'urn:argosisp:problema:'
    return problema.type.startsWith(prefijo) ? problema.type.slice(prefijo.length) : null
}

/**
 * La empresa sin caja abierta de un 422 `caja_no_abierta` (A3: `errors[0].field = 'empresa_id'`,
 * `rule` = su id). `null` si el problema es otro.
 */
export function empresaSinCaja(problema: { status: number, type: string, errors?: { field: string, rule?: string }[] }): number | null {
    if (problema.status !== 422 || codigoProblema(problema) !== 'caja_no_abierta') {
        return null
    }
    const id = Number(problema.errors?.find(e => e.field === 'empresa_id')?.rule)
    return Number.isInteger(id) && id > 0 ? id : null
}

/** Una referencia ya registrada (409 `referencia_duplicada`, única por método y cuenta). */
export function esReferenciaDuplicada(problema: { status: number, type: string }): boolean {
    return problema.status === 409 && problema.type.endsWith(':referencia_duplicada')
}

const MONTO = /^\d{1,12}(\.\d{1,2})?$/

/**
 * Espejo del validador de `POST /pagos` y de `registrarPago`: monto string con hasta 2 decimales
 * y mayor que cero; `caja_id` opcional (sin caja, la del turno abierto o la principal);
 * referencia hasta 100; nota hasta 500; y por método los datos de `DATOS_POR_METODO`
 * (transferencia y ACH: banco de origen, cuenta de destino y referencia; remesa: cuenta y
 * código; depósito: cuenta y boleta). La cuenta debe ser activa y en GTQ (el selector solo
 * ofrece esas).
 */
export const esquemaCobro = z.object({
    monto: z.string()
        .trim()
        .regex(MONTO, 'Escribe un monto con hasta 2 decimales, sin comas (ej. 175.00)')
        .refine(valor => !MONTO.test(valor) || new Decimal(valor).gt(0), 'El monto debe ser mayor que cero'),
    metodo: z.enum(['caja', 'deposito', 'transferencia', 'ach', 'remesa', 'agente', 'debito']),
    caja_id: z.number().int().positive().nullable(),
    cuenta_bancaria_id: z.number().int().positive().nullable(),
    banco_origen_id: z.number().int().positive().nullable(),
    referencia: z.string().trim().max(100, 'Máximo 100 caracteres'),
    nota: z.string().trim().max(500, 'Máximo 500 caracteres'),
}).superRefine((datos, ctx) => {
    if (pideDato(datos.metodo, 'banco_origen_id') && datos.banco_origen_id === null) {
        ctx.addIssue({ code: 'custom', path: ['banco_origen_id'], message: 'Elige el banco de origen' })
    }
    if (pideDato(datos.metodo, 'cuenta_bancaria_id') && datos.cuenta_bancaria_id === null) {
        ctx.addIssue({ code: 'custom', path: ['cuenta_bancaria_id'], message: 'Elige la cuenta de destino' })
    }
    if (pideDato(datos.metodo, 'referencia') && !datos.referencia) {
        ctx.addIssue({ code: 'custom', path: ['referencia'], message: `${etiquetaReferencia(datos.metodo)}: obligatorio con este método` })
    }
})

export type EntradaCobro = z.input<typeof esquemaCobro>
export type SalidaCobro = z.output<typeof esquemaCobro>

/** Datos bancarios del cuerpo de `POST /pagos`: solo los que pide el método. */
export function datosBancarios(datos: SalidaCobro): { cuenta_bancaria_id?: number | null, banco_origen_id?: number | null, caja_id?: number | null } {
    return {
        ...(datos.metodo === 'caja' ? { caja_id: datos.caja_id } : {}),
        ...(pideDato(datos.metodo, 'cuenta_bancaria_id') ? { cuenta_bancaria_id: datos.cuenta_bancaria_id } : {}),
        ...(pideDato(datos.metodo, 'banco_origen_id') ? { banco_origen_id: datos.banco_origen_id } : {}),
    }
}

const RECIBIDO_VALIDO = /^\d{1,12}(\.\d{0,2})?$/

/** Lo que el cliente entregó en efectivo frente al total: el vuelto, o por qué no alcanza. */
export type RevisionRecibido
    = | { ok: true, recibido: Decimal, vuelto: Decimal }
        | { ok: false, error: string, falta: Decimal | null }

/**
 * Regla de «Recibido» en efectivo (tablero NuevoCobro: el botón se apaga si falta dinero):
 * obligatorio, con hasta 2 decimales y mayor o igual al total. El error va en el campo y dice
 * cuánto falta («Falta Q 25.00»). Nunca se cobra «exacto» por omisión: vacío o 0 no alcanza.
 */
export function revisarRecibido(texto: string, total: Decimal): RevisionRecibido {
    const limpio = texto.trim().replace(/\.$/, '')
    if (!limpio) {
        return { ok: false, error: `Escribe cuánto te dio el cliente (mínimo ${formatearQuetzales(total)})`, falta: total }
    }
    if (!RECIBIDO_VALIDO.test(limpio)) {
        return { ok: false, error: 'Escribe un monto con hasta 2 decimales, sin comas (ej. 500.00)', falta: null }
    }
    const recibido = new Decimal(limpio)
    if (recibido.lt(total)) {
        const falta = total.minus(recibido)
        return { ok: false, error: `Falta ${formatearQuetzales(falta)}`, falta }
    }
    return { ok: true, recibido, vuelto: recibido.minus(total) }
}

/** Qué puede hacer el cajero ante un error que bloquea el cobro. */
export type AccionErrorCobro = 'reintentar' | 'recargar' | 'abrir_caja' | 'ver_pagos' | 'corregir'

/** Un error que bloquea el cobro, en palabras simples y con su salida. */
export interface ErrorCobro {
    titulo: string
    detalle: string
    accion: AccionErrorCobro
    /** Reintentar con la misma `Idempotency-Key` (nunca cobra dos veces). */
    mismaClave: boolean
}

/** Sin respuesta de `POST /pagos` en el tiempo de espera (la petición se cortó en el navegador). */
export const PROBLEMA_COBRO_SIN_RESPUESTA = {
    type: 'urn:argosisp:panel:cobro_sin_respuesta',
    title: 'El servidor no respondió',
    status: 0,
    detail: 'El cobro pudo haberse registrado o no.',
}

/** El `detail` de la API como frase para anteponer: termina en punto y espacio, o vacío. */
function frase(detalle: string | undefined): string {
    const limpio = detalle?.trim().replace(/\.$/, '')
    return limpio ? `${limpio}. ` : ''
}

/**
 * Explica un error de `POST /pagos` (409, 422 sin campo, 5xx o sin conexión) para la alerta de la
 * tarjeta de cobro. Nunca deja solo «Conflicto»: cada caso dice qué pasó y qué hacer. Un caso sin
 * código conocido usa el `detail` de la API y ofrece recargar las facturas.
 */
export function explicarErrorCobro(problema: { status: number, type: string, title: string, detail?: string }): ErrorCobro {
    const codigo = codigoProblema(problema)
    if (problema.type === PROBLEMA_COBRO_SIN_RESPUESTA.type) {
        return {
            titulo: 'El servidor no respondió a tiempo',
            detalle: 'No sabemos si el cobro quedó registrado. «Reintentar» lo consulta con la misma operación: si ya se registró, lo muestra; si no, lo registra una sola vez.',
            accion: 'reintentar',
            mismaClave: true,
        }
    }
    if (problema.status === 0) {
        return {
            titulo: 'Sin conexión con el servidor',
            detalle: 'No se pudo enviar el cobro. Revisa la conexión y pulsa «Reintentar»: no se cobra dos veces.',
            accion: 'reintentar',
            mismaClave: true,
        }
    }
    if (problema.status >= 500) {
        return {
            titulo: 'El servidor tuvo un error',
            detalle: `${frase(problema.detail)}No se cobró nada. Pulsa «Reintentar»: no se cobra dos veces.`,
            accion: 'reintentar',
            mismaClave: true,
        }
    }
    switch (codigo) {
        case 'idempotencia_en_curso':
            return {
                titulo: 'Este cobro todavía se está registrando',
                detalle: 'El servidor sigue procesando el mismo cobro que enviaste antes. Espera unos segundos y pulsa «Reintentar»: si ya quedó, se muestra; no se cobra dos veces.',
                accion: 'reintentar',
                mismaClave: true,
            }
        case 'idempotency_key_reutilizada':
            return {
                titulo: 'Cambiaste el cobro mientras se enviaba',
                detalle: 'El cobro anterior se envió con otros datos. Revisa «Recientes» por si ya quedó registrado antes de cobrar otra vez.',
                accion: 'ver_pagos',
                mismaClave: false,
            }
        case 'referencia_duplicada':
            return {
                titulo: 'Esa referencia ya se registró',
                detalle: `${frase(problema.detail)}No se cobró de nuevo: revisa el comprobante o busca el pago anterior en Pagos.`,
                accion: 'ver_pagos',
                mismaClave: false,
            }
        case 'anulacion_en_proceso':
            return {
                titulo: 'Una factura se está anulando en la SAT',
                detalle: `${frase(problema.detail)}No se cobró nada. Recarga las facturas y cobra las demás.`,
                accion: 'recargar',
                mismaClave: false,
            }
        case 'constancia_duplicada':
            return {
                titulo: 'Esa constancia ya está en otro pago',
                detalle: `${frase(problema.detail)}No se cobró nada. Revisa el número de la constancia.`,
                accion: 'corregir',
                mismaClave: false,
            }
        case 'conflicto_version':
            return {
                titulo: 'Las facturas cambiaron mientras cobrabas',
                detalle: 'Otra persona las cambió o las cobró. No se cobró nada: recarga las facturas y revisa lo que debe.',
                accion: 'recargar',
                mismaClave: false,
            }
        case 'caja_no_abierta':
            return {
                titulo: 'No tienes la caja abierta',
                detalle: `${frase(problema.detail)}No se cobró nada: abre la caja y vuelve a cobrar.`,
                accion: 'abrir_caja',
                mismaClave: false,
            }
        case 'bloqueo_duro':
            return {
                titulo: 'La contabilidad de esta fecha está cerrada',
                detalle: `${frase(problema.detail)}No se cobró nada. Pide a contabilidad que revise el bloqueo del libro.`,
                accion: 'corregir',
                mismaClave: false,
            }
        case 'pago_mixto_fiscal':
            return {
                titulo: 'No se cobró nada: una factura quedaría a medias',
                detalle: problema.detail ?? 'Una misma factura no se cobra una parte en una caja con factura y otra en una caja sin factura.',
                accion: 'recargar',
                mismaClave: false,
            }
        default:
            break
    }
    if (problema.status === 409) {
        return {
            titulo: problema.title && problema.title !== 'Conflicto' ? problema.title : 'No se pudo registrar el cobro',
            detalle: `${frase(problema.detail)}No se cobró nada. Recarga las facturas y vuelve a intentarlo.`,
            accion: 'recargar',
            mismaClave: false,
        }
    }
    return {
        titulo: problema.title || 'No se pudo registrar el cobro',
        detalle: problema.detail ?? 'No se cobró nada. Corrige lo marcado y vuelve a intentarlo.',
        accion: 'corregir',
        mismaClave: false,
    }
}
