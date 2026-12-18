import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { CERO, aTexto, dec } from '#ledger/dinero'
import { hoyGuatemala } from '#ledger/fechas'
import { valorParametro } from '#fiscal/parametros'
import { columnasAccionFel, type AccionFel } from '#fiscal/fel/accion'
import { sqlNoFiscalVigente } from '#billing/recibos'
import type { PagoVista } from '#billing/pagos'
import type { Permiso } from '#core/permisos'

/**
 * Qué se puede hacer con un pago y por qué (diseño Facturación › Pagos, aprobado por el PM el 16 dic
 * 2026, recomendación 4): el panel arma el menú «⋯», la vista rápida y la ficha con esto y no copia las
 * reglas del backend. Mismo patrón que `accionesDeFactura`.
 *
 * - Lo que el rol no permite **no aparece** (se esconde): una acción sale solo si el usuario tiene su
 *   `permiso` (nombres de `app/core/permisos.ts`).
 * - Lo que el estado del pago no permite sale con `permitida: false` y `motivo` (`codigo` estable, el
 *   mismo `type` que respondería la acción, + `texto` para la persona): se apaga con el motivo.
 * - Las reglas son las de las acciones (`pagos.anular`, `pagos.desaplicar`, `pagos.reasignar`,
 *   `pagos.cerrar_diferencia`, `fel.certificar`). Las que dependen de lo que se escriba en la ventana
 *   (monto, factura destino, `saldo_a_favor_con_deuda`) siguen respondiendo su 409/422 con su `type`.
 * - El comprobante adjunto (diseño `AdjPago`, 16 dic) no va en este menú: es la sección Comprobante de
 *   la vista rápida y la ficha, que el panel arma con `Pago.comprobante`, el estado del pago y los
 *   permisos `pagos.ver_comprobante`, `pagos.adjuntar_comprobante` y `pagos.reemplazar_comprobante`.
 */

export const ACCIONES_PAGO = [
    'reimprimir',
    'historial',
    'certificar',
    'reintentar_sat',
    'cobrar_otra_vez',
    'contabilidad',
    'cerrar_diferencia',
    'mover_a_favor',
    'mover_a_factura',
    'anular',
] as const
export type AccionPago = (typeof ACCIONES_PAGO)[number]

/** `principal`: arriba del menú; `cuenta`: ir al cliente y cobrar; `cuidado`: separadas al final. */
export const GRUPOS_ACCION_PAGO = ['principal', 'cuenta', 'cuidado'] as const

export interface AccionPagoPermitida {
    accion: AccionPago
    grupo: (typeof GRUPOS_ACCION_PAGO)[number]
    permiso: Permiso
    permitida: boolean
    motivo: { codigo: string; texto: string } | null
    detalle: string | null
}

const GRUPO: Record<AccionPago, AccionPagoPermitida['grupo']> = {
    reimprimir: 'principal',
    historial: 'principal',
    certificar: 'principal',
    reintentar_sat: 'principal',
    cobrar_otra_vez: 'cuenta',
    contabilidad: 'cuenta',
    // decisión 7 del diseño: en la zona de las peligrosas, pero sin rojo (no destruye nada)
    cerrar_diferencia: 'cuidado',
    mover_a_favor: 'cuidado',
    mover_a_factura: 'cuidado',
    anular: 'cuidado',
}

const PERMISO: Record<AccionPago, Permiso> = {
    reimprimir: 'pagos.ver',
    historial: 'pagos.ver',
    certificar: 'fel.certificar',
    reintentar_sat: 'fel.certificar',
    cobrar_otra_vez: 'pagos.registrar',
    contabilidad: 'libro.ver',
    cerrar_diferencia: 'pagos.cerrar_diferencia',
    mover_a_favor: 'pagos.desaplicar',
    mover_a_factura: 'pagos.reasignar',
    anular: 'pagos.anular',
}

/** FEL de cada factura que cubre el pago (para «Certificar ahora» o «Reintentar» por factura). */
export interface FelFacturaPago {
    factura_id: number
    /** estado del último DTE (el vigente antes que uno rechazado); null si nunca se pidió */
    fel_estado: string | null
    fel_accion: AccionFel
    /** fuera de la SAT (caja sin factura o cargo no facturable) */
    no_fiscal: boolean
}

export interface AccionesDePago {
    acciones: AccionPagoPermitida[]
    fel_facturas: FelFacturaPago[]
    /** documento que sale al reimprimir: recibo de pago, comprobante de cobro o el pago */
    documento: DocumentoPago
    /** saldo que el pago dejó en sus facturas (null si no dejó; pedido de A4, 17 dic) */
    diferencia: DiferenciaPago | null
}

/** Lo que cerraría `pagos.cerrar_diferencia` como gasto 5.3.05. */
export interface DiferenciaPago {
    /** Σ de lo que quedó pendiente */
    pendiente: string
    /** `diferencia_cobro_tope` de la empresa hoy */
    tope: string
    /** pendiente ≤ tope: se puede cerrar (si no, 422 `diferencia_sobre_tope`) */
    cabe: boolean
    facturas: Array<{ factura_id: number; pendiente: string }>
}

export type DocumentoPago = 'recibo' | 'comprobante_cobro' | 'pago'

export function documentoDePago(p: Pick<PagoVista, 'recibo_numero' | 'cobro_id'>): DocumentoPago {
    if (p.recibo_numero !== null) return 'recibo'
    if (p.cobro_id !== null) return 'comprobante_cobro'
    return 'pago'
}

interface FacturaDelPago {
    id: number
    cliente_id: number
    empresa_id: number
    estado: string
    total: string
    pagado: string
    castigada: boolean
    no_fiscal: boolean
    fel_estado: string | null
    fel_accion: AccionFel
    aplicado: string
    con_diferencia: boolean
}

export async function accionesDePago(
    cliente: QueryClientContract,
    pago: PagoVista,
    permisos: ReadonlySet<string>,
): Promise<AccionesDePago> {
    const facturas = (await cliente
        .from('billing.facturas as f')
        .joinRaw(
            `JOIN (SELECT factura_id, sum(monto)::text AS aplicado FROM billing.pagos_aplicaciones
                    WHERE pago_id = ? GROUP BY factura_id HAVING sum(monto) > 0) a ON a.factura_id = f.id`,
            [pago.id],
        )
        .orderBy('f.id', 'asc')
        .select(
            'f.id',
            'f.cliente_id',
            'f.empresa_id',
            'f.estado',
            'f.total',
            'f.pagado',
            'a.aplicado',
            cliente.raw(
                'exists (select 1 from ledger.castigos_facturas cf where cf.factura_id = f.id) as castigada',
            ),
            cliente.raw(`${sqlNoFiscalVigente('f')} as no_fiscal`),
            cliente.raw(`(select d.estado from fiscal.dte d where d.documento_id = f.id
                and d.documento_tipo = case when f.tipo = 'mora' then 'nota_debito' else 'factura' end
                order by (d.estado = 'rechazado'), d.id desc limit 1) as fel_estado`),
            cliente.raw(
                'exists (select 1 from billing.diferencias_cobro dc where dc.pago_id = ? and dc.factura_id = f.id) as con_diferencia',
                [pago.id],
            ),
            ...columnasAccionFel(cliente),
        )) as FacturaDelPago[]

    const anulado = pago.estado === 'anulado'
    const pendiente = pago.estado === 'pendiente_verificacion'
    const devolucion = (await cliente
        .from('billing.devoluciones_saldo_fuentes as df')
        .where('df.pago_id', pago.id)
        .whereNotExists((q) =>
            q
                .from('billing.devoluciones_saldo_anulaciones as da')
                .whereRaw('da.devolucion_id = df.devolucion_id'),
        )
        .select('df.devolucion_id')
        .first()) as { devolucion_id: number } | null

    const no = (codigo: string, texto: string) => ({
        permitida: false,
        motivo: { codigo, texto },
        detalle: null,
    })
    const si = (detalle: string | null = null) => ({ permitida: true, motivo: null, detalle })
    const vigente = () => {
        if (anulado) return no('pago_anulado', 'El pago ya está anulado')
        if (pendiente) return no('pago_no_registrado', 'El comprobante aún no se verifica')
        return null
    }
    const propias = facturas.filter((f) => Number(f.cliente_id) === Number(pago.cliente_id))
    const movibles = propias.filter((f) => !f.castigada && f.estado !== 'castigada')
    const fiscales = facturas.filter((f) => !f.no_fiscal)
    const porCertificar = fiscales.filter((f) => f.fel_accion === 'certificar_opcional')
    const rechazadas = fiscales.filter((f) => f.fel_estado === 'rechazado' && f.estado !== 'anulada')

    const mover = () => {
        const v = vigente()
        if (v) return v
        if (dec(pago.retenido).gt(0)) {
            return no('pago_con_retencion', 'Lleva constancias de retención: se corrige anulando el pago')
        }
        if (facturas.length === 0) {
            return no('sin_facturas', 'No cubre facturas: todo quedó como saldo a favor')
        }
        if (propias.length === 0) {
            return no('pago_de_tercero', 'Lo pagó otra persona: se corrige anulando el pago')
        }
        if (movibles.length === 0) return no('factura_castigada', 'Sus facturas pasaron a incobrables')
        return null
    }

    const destinos = async () => {
        const fila = await cliente
            .from('billing.facturas')
            .where('cliente_id', pago.cliente_id)
            .where('empresa_id', pago.empresa_id)
            .whereIn('estado', ['emitida', 'parcial', 'vencida'])
            .whereRaw('total > pagado')
            .whereNotIn(
                'id',
                movibles.map((f) => f.id),
            )
            .count('* as n')
            .first()
        return Number(fila?.n ?? 0)
    }

    // saldo pequeño que el pago dejó (la consulta de `pagos.cerrar_diferencia`): facturas del pago aún
    // pendientes y sin diferencia de este pago, contra el tope de la empresa
    const conSaldo = facturas.filter(
        (f) =>
            ['emitida', 'parcial', 'vencida'].includes(f.estado) &&
            dec(f.total).gt(dec(f.pagado)) &&
            !f.con_diferencia,
    )
    let saldoPequeno: DiferenciaPago | null = null
    if (conSaldo.length > 0 && pago.estado === 'registrado') {
        const quedan = conSaldo.reduce((s, f) => s.plus(dec(f.total).minus(dec(f.pagado))), CERO)
        const tope = dec(
            String(
                await valorParametro<string>(
                    pago.empresa_id,
                    'diferencia_cobro_tope',
                    hoyGuatemala(),
                    cliente,
                ),
            ),
        )
        saldoPequeno = {
            pendiente: aTexto(quedan),
            tope: aTexto(tope),
            cabe: !quedan.gt(tope),
            facturas: conSaldo.map((f) => ({
                factura_id: Number(f.id),
                pendiente: aTexto(dec(f.total).minus(dec(f.pagado))),
            })),
        }
    }

    // la misma regla y los mismos `type` que `pagos.cerrar_diferencia`
    const diferencia = async () => {
        if (pago.estado !== 'registrado') {
            return no(
                'pago_anulado',
                anulado ? 'El pago ya está anulado' : 'El comprobante aún no se verifica',
            )
        }
        if (saldoPequeno === null) return no('sin_diferencia', 'No dejó saldo pendiente en sus facturas')
        const enAnulacion = await cliente
            .from('fiscal.dte')
            .whereIn('documento_tipo', ['factura', 'nota_debito'])
            .whereIn(
                'documento_id',
                saldoPequeno.facturas.map((f) => f.factura_id),
            )
            .where('estado', 'anulacion_pendiente')
            .select('documento_id')
            .first()
        if (enAnulacion) {
            return no('anulacion_en_proceso', 'La anulación de una de sus facturas sigue con el certificador')
        }
        if (!saldoPequeno.cabe) {
            return no(
                'diferencia_sobre_tope',
                `Quedan Q ${saldoPequeno.pendiente}, más que el tope de Q ${saldoPequeno.tope}: cobra el resto`,
            )
        }
        return si(`Quedan Q ${saldoPequeno.pendiente} (tope Q ${saldoPequeno.tope})`)
    }

    const documento = documentoDePago(pago)
    const reglas: Record<
        AccionPago,
        () =>
            | ReturnType<typeof si>
            | ReturnType<typeof no>
            | Promise<ReturnType<typeof si> | ReturnType<typeof no>>
    > = {
        reimprimir: () =>
            si(
                documento === 'recibo'
                    ? `Recibo de pago #${pago.recibo_numero}, marcado «REIMPRESIÓN»`
                    : documento === 'comprobante_cobro'
                      ? 'Comprobante de cobro, marcado «REIMPRESIÓN»'
                      : 'Constancia del pago, marcada «REIMPRESIÓN»',
            ),
        historial: () => si(null),
        certificar: () => {
            if (anulado) return no('pago_anulado', 'El pago ya está anulado')
            if (pago.sat.estado === 'no_aplica') {
                return no('fel_desactivada', 'La empresa no usa factura electrónica')
            }
            if (facturas.length === 0) return no('sin_facturas', 'No cubre facturas')
            if (fiscales.length === 0) return no('no_fiscal', 'Solo recibo: no va a la SAT')
            if (porCertificar.length > 0) {
                return si(`${porCertificar.length} de ${fiscales.length} sin certificar`)
            }
            if (pago.sat.estado === 'certificada') return no('ya_certificada', 'Ya está certificada')
            if (rechazadas.length > 0) return no('rechazada_sat', 'La SAT la rechazó: usa «Reintentar»')
            if (fiscales.some((f) => f.fel_accion === 'automatica')) {
                return no('certificando', 'Se está certificando')
            }
            return no('al_cobrar', 'Se certifica al cubrir la factura')
        },
        reintentar_sat: () => {
            if (anulado) return no('pago_anulado', 'El pago ya está anulado')
            if (rechazadas.length > 0) return si(`${rechazadas.length} rechazada(s) por la SAT`)
            return no('no_rechazada', 'La SAT no ha rechazado sus facturas')
        },
        cobrar_otra_vez: () => si(null),
        contabilidad: () => si(null),
        cerrar_diferencia: diferencia,
        mover_a_favor: () => {
            const m = mover()
            if (m) return m
            if (devolucion) return no('con_devolucion', 'El saldo a favor ya se devolvió al cliente')
            return si(null)
        },
        mover_a_factura: async () => {
            const m = mover()
            if (m) return m
            if (movibles.every((f) => f.no_fiscal)) {
                return no(
                    'pago_caja_sin_factura',
                    'Se cobró en una caja sin factura: déjalo como saldo a favor',
                )
            }
            if ((await destinos()) === 0) {
                return no('sin_factura_destino', 'El cliente no tiene otra factura con saldo en esta empresa')
            }
            return si(null)
        },
        anular: () => {
            if (anulado) return no('pago_anulado', 'El pago ya está anulado')
            if (devolucion) return no('con_devolucion', 'El saldo a favor ya se devolvió al cliente')
            if (facturas.some((f) => f.castigada)) {
                return no('factura_castigada', 'Cubre facturas que pasaron a incobrables')
            }
            return si(`Se revierte el asiento de Q ${aTexto(pago.monto)}`)
        },
    }

    const acciones: AccionPagoPermitida[] = []
    for (const accion of ACCIONES_PAGO) {
        const permiso = PERMISO[accion]
        if (!permisos.has(permiso)) continue
        acciones.push({ accion, grupo: GRUPO[accion], permiso, ...(await reglas[accion]()) })
    }
    return {
        acciones,
        fel_facturas: facturas.map((f) => ({
            factura_id: Number(f.id),
            fel_estado: f.fel_estado,
            fel_accion: f.fel_accion,
            no_fiscal: Boolean(f.no_fiscal),
        })),
        documento,
        diferencia: saldoPequeno,
    }
}
