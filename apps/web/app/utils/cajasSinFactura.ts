import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import Decimal from 'decimal.js'
import { z } from 'zod'

/**
 * Caja sin factura y recibo de pago (tableros B11*, aprobados por el PM el 30 nov 2026; plan de
 * contabilidad §5.7). Reglas de la API (`billing/recibos.ts`, A3):
 * - una factura se cobra completa en cajas con factura o completa en cajas sin factura, nunca
 *   repartida (422 `pago_mixto_fiscal`);
 * - un cargo que no se factura (`no_fiscal = cargo_no_facturable`) se cobra en cualquier caja;
 * - el recibo tiene número por empresa, sin saltos, y un pago anulado deja su recibo «Anulado».
 */

type FacturaB11 = Pick<Schema<'Factura'>, 'estado' | 'total' | 'pagado' | 'no_fiscal' | 'recibo_numero' | 'fel_uuid' | 'fel_estado' | 'fel_numero'> & Partial<Pick<Schema<'Factura'>, 'acreditado'>>

/** `fiscal = false` es una caja sin factura; sin el campo (API vieja), con factura. */
export function esCajaSinFactura(caja: Pick<Schema<'Caja'>, 'fiscal'> | null | undefined): boolean {
    return caja?.fiscal === false
}

/** Chip «Con factura» / «Sin factura» de una caja (lista de cajas, cobro). */
export function chipFacturaCaja(caja: Pick<Schema<'Caja'>, 'fiscal'>): { etiqueta: string, icono: string, color: NonNullable<BadgeProps['color']> } {
    return esCajaSinFactura(caja)
        ? { etiqueta: 'Sin factura', icono: 'i-lucide-receipt-text', color: 'info' }
        : { etiqueta: 'Con factura', icono: 'i-lucide-shield-check', color: 'neutral' }
}

/** Ya tiene DTE en la SAT (o va en camino): no se puede cobrar en una caja sin factura. */
export function facturaCertificada(factura: FacturaB11): boolean {
    return Boolean(factura.fel_uuid || factura.fel_numero) || factura.fel_estado === 'certificado'
}

/** Por qué una factura no se puede cobrar en la caja elegida: chip y explicación de B11CajaSinFactura. */
export interface NoCobrable {
    codigo: 'abono_con_factura' | 'certificada' | 'notas_credito' | 'abono_sin_factura'
    texto: string
}

/**
 * La misma regla que `exigirSinPagoMixto` (A3), con lo que trae la factura: en una caja sin factura
 * no entra una ya certificada, con notas de crédito o con un abono hecho en una caja con factura
 * (pagado sin recibo vigente); en una caja con factura no entra una que ya tiene un abono con recibo.
 * Los cargos que no se facturan se cobran en cualquier caja. Si la pantalla no lo ve, la API igual
 * responde 422 `pago_mixto_fiscal`.
 */
export function porQueNoSeCobraEn(factura: FacturaB11, cajaSinFactura: boolean): NoCobrable | null {
    if (factura.no_fiscal === 'cargo_no_facturable') {
        return null
    }
    const pagado = new Decimal(factura.pagado || '0')
    if (cajaSinFactura) {
        if (facturaCertificada(factura)) {
            return { codigo: 'certificada', texto: 'Ya está certificada en la SAT. Cóbrala en una caja con factura.' }
        }
        if (pagado.gt(0) && (factura.recibo_numero ?? null) === null) {
            return { codigo: 'abono_con_factura', texto: 'Ya se cobró una parte en una caja con factura. Termínala en una caja con factura.' }
        }
        if (new Decimal(factura.acreditado ?? '0').gt(0)) {
            return { codigo: 'notas_credito', texto: 'Tiene notas de crédito. Cóbrala en una caja con factura.' }
        }
        return null
    }
    if (pagado.gt(0) && (factura.recibo_numero ?? null) !== null) {
        return { codigo: 'abono_sin_factura', texto: 'Ya se cobró una parte en una caja sin factura. Termínala en una caja sin factura.' }
    }
    return null
}

/** Columna «Número» de una factura fuera de la SAT: nunca «por certificar». */
export function numeroSinSat(factura: Pick<Schema<'Factura'>, 'no_fiscal'>): string | null {
    if (factura.no_fiscal === 'caja_sin_factura') {
        return 'Sin factura SAT'
    }
    if (factura.no_fiscal === 'cargo_no_facturable') {
        return 'No se factura'
    }
    return null
}

/** «Pagada · Recibo #N» cuando la pagó un recibo de pago vigente; si no, `null` (manda su estado). */
export function etiquetaPagadaConRecibo(factura: Pick<Schema<'Factura'>, 'estado' | 'recibo_numero'>): string | null {
    return factura.estado === 'pagada' && typeof factura.recibo_numero === 'number' ? `Pagada · Recibo #${factura.recibo_numero}` : null
}

/**
 * «Pendiente · Recibo #122 anulado» (tablero B11FacturaRecibo): la factura volvió a deberse porque se
 * anuló el pago de su recibo y no tiene recibo vigente. `null` en las demás (manda su estado).
 */
export function etiquetaReciboAnulado(factura: Pick<Schema<'Factura'>, 'recibo_numero' | 'recibo_anulado_numero'>, estado: EstadoFactura): string | null {
    if ((factura.recibo_numero ?? null) !== null || typeof factura.recibo_anulado_numero !== 'number') {
        return null
    }
    if (estado !== 'emitida' && estado !== 'parcial' && estado !== 'vencida') {
        return null
    }
    return `${estado === 'vencida' ? 'Vencida' : 'Pendiente'} · Recibo #${factura.recibo_anulado_numero} anulado`
}

/**
 * Lo que ya se abonó a una factura, como lo dice el tablero B11CajaSinFactura: «abonó Q 100.00 el
 * 12 oct en Caja Central» (fecha en hora de Guatemala). Con varios abonos, el total y el último.
 * Sin `abonos`, solo lo pagado («abonó Q 100.00»).
 */
export function textoAbono(factura: Pick<Schema<'Factura'>, 'pagado' | 'abonos'>, ahora: Date = new Date()): string {
    const abonos = factura.abonos ?? []
    const ultimo = abonos.at(-1)
    if (!ultimo) {
        return `abonó ${formatearQuetzales(factura.pagado)}`
    }
    const donde = `el ${formatearFechaCorta(ultimo.fecha, ahora)}${ultimo.caja_nombre ? ` en ${ultimo.caja_nombre}` : ''}`
    if (abonos.length === 1) {
        return `abonó ${formatearQuetzales(ultimo.monto)} ${donde}`
    }
    return `abonó ${formatearQuetzales(sumaMontos(abonos.map(a => a.monto)))} en ${abonos.length} pagos, el último ${donde}`
}

/**
 * Lo que agrega el aviso de una caja sin factura en una empresa que certifica al emitir (decisión 3
 * del PM del 30 nov 2026; mismo texto que `AVISO_SIN_FACTURA_AL_EMITIR` de la API).
 */
export const AVISO_CERTIFICA_AL_EMITIR = 'Esta empresa certifica sus facturas al emitirlas, así que esta caja solo cobra cargos que no se facturan.'

/** «Cerrada · ayer 18:10» (tableros B11CajaSinFactura y B11NuevaCaja); «Cerrada» si nunca se cerró. */
export function textoCajaCerrada(caja: Pick<Schema<'Caja'>, 'ultimo_cierre'>, ahora: Date = new Date()): string {
    return caja.ultimo_cierre ? `Cerrada · ${cuandoEfectivo(caja.ultimo_cierre, ahora)}` : 'Cerrada'
}

/** «Recibo #128»: como lo llama el panel. El papel dice «Recibo de pago N.º 128 · No es factura». */
export function nombreRecibo(numero: number): string {
    return `Recibo #${numero}`
}

export type Recibo = Schema<'Recibo'>

/** Por qué se dio un recibo: el chip «Caja sin factura» / «No se factura» del reporte. */
export const MOTIVOS_RECIBO: Record<Recibo['motivo'], { etiqueta: string, corta: string, icono: string, color: NonNullable<BadgeProps['color']> }> = {
    caja_sin_factura: { etiqueta: 'Caja sin factura', corta: 'Caja sin factura', icono: 'i-lucide-receipt-text', color: 'info' },
    cargo_no_facturable: { etiqueta: 'Cargos que no se facturan', corta: 'No se factura', icono: 'i-lucide-tag', color: 'neutral' },
}

/** «del #122 al #128, sin saltos» o «con saltos» (un número que falta en lo mostrado). */
export function rangoRecibos(recibos: readonly Pick<Recibo, 'numero'>[]): { desde: number, hasta: number, sinSaltos: boolean } | null {
    if (!recibos.length) {
        return null
    }
    const numeros = [...new Set(recibos.map(r => r.numero))].sort((a, b) => a - b)
    const desde = numeros[0]!
    const hasta = numeros.at(-1)!
    return { desde, hasta, sinSaltos: hasta - desde + 1 === numeros.length }
}

const MONTO = /^\d{1,12}(\.\d{1,2})?$/

/**
 * Espejo de `crearCajaValidator` (A3, B1/B9/B11): nombre de 2 a 80 (único por empresa: 409
 * `caja_duplicada`), para qué es (cobros o caja chica), con o sin factura, fondo propio opcional y
 * quiénes la usan. La caja chica siempre tiene encargado (decisión 6 del PM, 30 nov 2026).
 */
export const esquemaNuevaCaja = z.object({
    nombre: z.string().trim().min(2, 'Escribe al menos 2 caracteres').max(80, 'Máximo 80 caracteres'),
    empresa_id: z.number().int().positive().nullable(),
    tipo: z.enum(['cobros', 'gastos']),
    fiscal: z.boolean(),
    fondo_propio: z.boolean(),
    fondo_fijo: z.string().trim(),
    cajero_id: z.number().int().positive().nullable(),
    solo_algunos: z.boolean(),
    usuarios: z.array(z.number().int().positive()),
}).superRefine((datos, ctx) => {
    if (datos.fondo_propio && !MONTO.test(datos.fondo_fijo)) {
        ctx.addIssue({ code: 'custom', path: ['fondo_fijo'], message: 'Escribe un monto con hasta 2 decimales, sin comas (ej. 500.00)' })
    }
    if (datos.tipo === 'gastos' && datos.cajero_id === null) {
        ctx.addIssue({ code: 'custom', path: ['cajero_id'], message: 'La caja chica siempre tiene encargado' })
    }
    if (datos.solo_algunos && !datos.usuarios.length) {
        ctx.addIssue({ code: 'custom', path: ['usuarios'], message: 'Elige al menos una persona' })
    }
})

export type EntradaNuevaCaja = z.input<typeof esquemaNuevaCaja>
export type SalidaNuevaCaja = z.output<typeof esquemaNuevaCaja>

/** Lo que va a `POST /cajas`: el fondo solo si es propio y la lista solo con «Solo estas personas». */
export function cuerpoNuevaCaja(datos: SalidaNuevaCaja): DatosNuevaCaja {
    return {
        nombre: datos.nombre,
        empresa_id: datos.empresa_id,
        tipo: datos.tipo,
        fiscal: datos.fiscal,
        cajero_id: datos.cajero_id,
        fondo_fijo: datos.fondo_propio ? datos.fondo_fijo : null,
        usuarios: datos.solo_algunos ? datos.usuarios : [],
    }
}

/**
 * Configurar una caja (`PUT /cajas/:id`, `cajas.editar`): con o sin factura, quiénes la usan y su
 * cajero (en la caja chica, su encargado). Con «Solo estas personas» la lista no puede quedar vacía.
 */
export const esquemaConfigCaja = z.object({
    fiscal: z.boolean(),
    solo_algunos: z.boolean(),
    usuarios: z.array(z.number().int().positive()),
    cajero_id: z.number().int().positive().nullable(),
    /** Certificación al cobrar (C1, `certificacion-en-caja.md`): solo en caja de cobros con factura. */
    certificacion: z.enum(['automatica', 'elige_operador', 'manual']).optional(),
    certificar_por_defecto: z.boolean().optional(),
}).superRefine((datos, ctx) => {
    if (datos.solo_algunos && !datos.usuarios.length) {
        ctx.addIssue({ code: 'custom', path: ['usuarios'], message: 'Elige al menos una persona' })
    }
})

export type EntradaConfigCaja = z.input<typeof esquemaConfigCaja>

/**
 * Al marcar «Sin factura» se sugiere «Solo estas personas» con la cajera ya puesta (decisión 10 del
 * PM). No toca una lista que el usuario ya armó.
 */
export function sugerenciaSinFactura(estado: EntradaConfigCaja): EntradaConfigCaja {
    if (estado.fiscal || estado.solo_algunos) {
        return estado
    }
    return { ...estado, solo_algunos: true, usuarios: estado.cajero_id ? [estado.cajero_id] : [] }
}

/** Solo lo que cambió, como pide `PUT /cajas/:id` (la `version` siempre). */
export function cambiosCaja(caja: Schema<'Caja'>, estado: EntradaConfigCaja): DatosEditarCaja {
    const cambios: DatosEditarCaja = { version: caja.version }
    if ((caja.fiscal ?? true) !== estado.fiscal) {
        cambios.fiscal = estado.fiscal
    }
    const usuarios = estado.solo_algunos ? [...estado.usuarios].sort((a, b) => a - b) : []
    const antes = [...(caja.usuarios ?? [])].sort((a, b) => a - b)
    if (usuarios.join(',') !== antes.join(',')) {
        cambios.usuarios = usuarios
    }
    if ((caja.cajero_id ?? null) !== estado.cajero_id) {
        cambios.cajero_id = estado.cajero_id
    }
    // Una caja que pasa a sin factura vuelve sola a `automatica` (la API); no se manda.
    if (estado.fiscal && estado.certificacion && estado.certificacion !== (caja.certificacion ?? 'automatica')) {
        cambios.certificacion = estado.certificacion
    }
    if (estado.fiscal && estado.certificacion === 'elige_operador' && estado.certificar_por_defecto !== undefined
        && (estado.certificar_por_defecto !== (caja.certificar_por_defecto ?? true) || cambios.certificacion)) {
        cambios.certificar_por_defecto = estado.certificar_por_defecto
    }
    return cambios
}

/**
 * Espejo de `configurarCajasValidator` (A3): fondo de cambio, fondo de la caja chica y tope en
 * quetzales con 2 decimales; plazo de custodia en días hábiles (0 a 30).
 */
export const esquemaAjustesCajas = z.object({
    fondo_cobros: z.string().trim().regex(MONTO, 'Escribe un monto con hasta 2 decimales, sin comas (ej. 200.00)'),
    fondo_caja_chica: z.string().trim().regex(MONTO, 'Escribe un monto con hasta 2 decimales, sin comas (ej. 2000.00)'),
    custodia_plazo_dias: z.number().int().min(0, 'No puede ser negativo').max(30, 'Máximo 30 días hábiles'),
    custodia_tope: z.string().trim().regex(MONTO, 'Escribe un monto con hasta 2 decimales, sin comas (ej. 5000.00)'),
    autoentrega: z.boolean(),
})

export type EntradaAjustesCajas = z.input<typeof esquemaAjustesCajas>

/**
 * Una línea del recibo: la factura que pagó, con su descripción, lo que va debajo («S-000412 ·
 * Fibra 50», o el número de la factura si no tiene servicio) y lo que este pago le aplicó.
 */
export interface LineaRecibo {
    facturaId: number
    descripcion: string
    numero: string
    detalle: string
    monto: string
}

/** Las facturas del recibo con su descripción, número a la vista y lo que este pago les aplicó (A3). */
export function lineasRecibo(recibo: Pick<Recibo, 'facturas'>): LineaRecibo[] {
    return recibo.facturas.map(f => ({
        facturaId: f.factura_id,
        descripcion: f.descripcion,
        numero: f.numero,
        detalle: [f.servicio_codigo, f.servicio_descripcion].filter(Boolean).join(' · ') || f.numero,
        monto: f.monto,
    }))
}

/** Cómo pagó, en palabras («efectivo», «tarjeta»…). */
export function metodoRecibo(metodo: string): string {
    const etiquetas: Record<string, string> = { caja: 'Efectivo', deposito: 'Depósito', transferencia: 'Transferencia', ach: 'ACH', remesa: 'Remesa', agente: 'Agente bancario', debito: 'Tarjeta', pasarela: 'Pago en línea' }
    return etiquetas[metodo] ?? metodo
}

/** Monto del ticket, sin la «Q» (la columna ya dice «Q»): `1,625.00`. */
export function montoSinMoneda(monto: string): string {
    return formatearQuetzales(monto).replace(/^Q\s?/, '')
}

/** Datos de la empresa en el papel del recibo (los del selector o, con `empresas.ver`, los completos). */
export interface EmpresaDelRecibo {
    nombre_comercial: string
    nit: string | null
    razon_social?: string | null
    direccion_fiscal?: string | null
    telefono?: string | null
    correo?: string | null
}

/**
 * CSV de lo mostrado en el reporte «Cobros en cajas sin factura» (`GET /recibos` no tiene
 * exportación propia): una fila por recibo, con los mismos datos de la pantalla; los anulados
 * marcados como tales.
 */
export function csvRecibos(recibos: readonly Recibo[]): string {
    const celda = (valor: string) => (/[",\n;]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor)
    const filas = [
        ['Recibo', 'Fecha', 'Caja', 'Cliente', 'Qué pagó', 'Por qué', 'Método', 'Cobró', 'Monto', 'Estado'],
        ...recibos.map(r => [
            String(r.numero),
            formatearFechaHora(r.created_at),
            r.caja_nombre ?? '',
            r.cliente_nombre ?? '',
            lineasRecibo(r).map(l => l.descripcion).join(' · '),
            MOTIVOS_RECIBO[r.motivo].corta,
            metodoRecibo(r.metodo),
            r.emitido_por_nombre ?? '',
            new Decimal(r.monto).toFixed(2),
            r.anulado ? 'Anulado' : 'Vigente',
        ]),
    ]
    return filas.map(f => f.map(celda).join(',')).join('\n')
}
