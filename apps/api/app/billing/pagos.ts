import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { filtrarPorAlcance, type Alcance, type FiltrosDimension } from '#core/acl'
import { NoEncontrado } from '#shared/errores'
import { paginar, type OpcionesPaginacion } from '#shared/paginacion'
import type { MetodoPago } from '#shared/eventos'
import { CUENTAS } from '#ledger/plan_cuentas'
import { aTexto } from '#ledger/dinero'
import { EMPRESA_PRINCIPAL } from '#core/empresas'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import {
    comprobantesDePagos,
    type ComprobanteAnterior,
    type ComprobantePago,
} from '#billing/pagos_comprobantes'

/**
 * Pagos: lectura (lista, detalle para el recibo) y la caja principal.
 */

export type EstadoPago = 'registrado' | 'pendiente_verificacion' | 'anulado'

export interface PagoVista {
    id: number
    /** empresa (NIT) del pago: todas sus facturas son de ella */
    empresa_id: number
    /** cobro de caja repartido por empresa (`GET /cobros/:id`); null si no vino de un cobro */
    cobro_id: number | null
    cliente_id: number
    /** nombre del pagador */
    cliente_nombre: string
    metodo: MetodoPago
    monto: string
    comision: string
    /** parte de `monto` cubierta con constancias de retención del cliente (fase 5); entró `monto − comision − retenido` */
    retenido: string
    /** constancias de retención recibidas con el pago (1.1.05 IVA, 1.1.06 ISR) */
    constancias: Array<{
        impuesto: 'iva' | 'isr'
        impuesto_codigo: string
        numero: string
        fecha: string
        monto: string
    }>
    /**
     * B10 (N6): retenciones del pago cuya constancia aún no llega (fuera de la declaración). Al llegar
     * pasan a `constancias`.
     */
    por_recibir: Array<{
        id: number
        impuesto: 'iva' | 'isr'
        impuesto_codigo: string
        monto: string
    }>
    referencia: string | null
    caja_id: number | null
    pasarela: string | null
    estado: EstadoPago
    nota: string | null
    registrado_por: number | null
    anulado_en: Date | null
    motivo_anulacion: string | null
    banco_origen_id: number | null
    banco_origen_nombre: string | null
    cuenta_bancaria_id: number | null
    cuenta_bancaria_nombre: string | null
    /** proveedor de cobro cuya cuenta puente 1.1.10.NN recibió el pago (fase 4); null = al banco */
    proveedor_cobro_id: number | null
    /** nombre del proveedor de cobro (para la pantalla); null sin proveedor */
    proveedor_cobro_nombre: string | null
    /** liquidación del proveedor que incluyó el pago (null = sin liquidar o sin proveedor) */
    liquidacion_id: number | null
    /** pago importado de otro sistema (`RegistrarPagoHistorico`): no pasó por caja ni bancos */
    historico: boolean
    /** sistema de origen del pago histórico (`mikrowisp`, `smartisp`…); null si es de ArgosIsp */
    origen: string | null
    /** id del pago en ese origen */
    id_externo: string | null
    /** cliente_id/cliente_nombre: dueño de la factura (en un pago de terceros, no es el pagador) */
    aplicaciones: Array<{ factura_id: number; monto: string; cliente_id: number; cliente_nombre: string }>
    /**
     * Comprobante (foto o PDF) adjunto por el cajero al cobrar o después (diseño del 16 dic 2026); null
     * si no tiene. Solo los datos del archivo: el contenido sale por `GET /pagos/:id/comprobante`
     * (`pagos.ver_comprobante`). No es la boleta del portal (`billing.comprobantes`).
     */
    comprobante: ComprobantePago | null
    /** los reemplazados, el más reciente primero (nunca se borran) */
    comprobantes_anteriores: ComprobanteAnterior[]
    version: number
    created_at: Date
    updated_at: Date
}

const COLUMNAS = [
    'p.id',
    'p.empresa_id',
    'p.cobro_id',
    'p.cliente_id',
    db.raw('(select cl.nombre from core.clientes cl where cl.id = p.cliente_id) as cliente_nombre'),
    'p.metodo',
    'p.monto',
    'p.comision',
    'p.retenido',
    'p.referencia',
    'p.caja_id',
    'p.pasarela',
    'p.estado',
    'p.nota',
    'p.registrado_por',
    'p.anulado_en',
    'p.motivo_anulacion',
    'p.banco_origen_id',
    'bo.nombre as banco_origen_nombre',
    'p.cuenta_bancaria_id',
    db.raw(
        "case when cb.id is null then null else bd.nombre || ' · ' || cb.alias end as cuenta_bancaria_nombre",
    ),
    'p.proveedor_cobro_id',
    db.raw(
        '(select pc.nombre from ledger.proveedores_cobro pc where pc.id = p.proveedor_cobro_id) as proveedor_cobro_nombre',
    ),
    db.raw(
        "(select lp.liquidacion_id from ledger.liquidaciones_pagos lp where lp.pago_id = p.id and lp.tipo = 'cobro') as liquidacion_id",
    ),
    'p.historico',
    'p.origen',
    'p.clave_externa as id_externo',
    'p.version',
    'p.created_at',
    'p.updated_at',
]

async function conAplicaciones(
    cliente: QueryClientContract,
    pagos: Array<
        Omit<
            PagoVista,
            'aplicaciones' | 'constancias' | 'por_recibir' | 'comprobante' | 'comprobantes_anteriores'
        >
    >,
): Promise<PagoVista[]> {
    if (pagos.length === 0) return []
    const filas = (await cliente
        .from('billing.pagos_aplicaciones as a')
        .join('billing.facturas as f', 'f.id', 'a.factura_id')
        .join('core.clientes as c', 'c.id', 'f.cliente_id')
        .whereIn(
            'a.pago_id',
            pagos.map((p) => p.id),
        )
        // neto por factura: una reasignación deja una fila negativa en la factura de la que salió el pago
        .groupBy('a.pago_id', 'a.factura_id', 'f.cliente_id', 'c.nombre')
        .havingRaw('sum(a.monto) <> 0')
        .orderByRaw('min(a.id) asc')
        .select(
            'a.pago_id',
            'a.factura_id',
            cliente.raw('sum(a.monto)::text as monto'),
            'f.cliente_id',
            'c.nombre as cliente_nombre',
        )) as Array<{
        pago_id: number
        factura_id: number
        monto: string
        cliente_id: number
        cliente_nombre: string
    }>
    const constancias = (await cliente
        .from('ledger.constancias_retencion')
        .whereIn(
            'pago_id',
            pagos.map((p) => p.id),
        )
        .where('direccion', 'recibida')
        .orderBy('id', 'asc')
        .select(
            'pago_id',
            'impuesto',
            'impuesto_codigo',
            'numero',
            cliente.raw(`to_char(fecha, 'YYYY-MM-DD') as fecha`),
            'monto',
        )) as Array<PagoVista['constancias'][number] & { pago_id: number }>
    const porRecibir = (await cliente
        .from('ledger.constancias_por_recibir as k')
        .whereIn(
            'k.pago_id',
            pagos.map((p) => p.id),
        )
        .whereNotExists((q) =>
            q.from('ledger.constancias_por_recibir_recepciones as r').whereRaw('r.por_recibir_id = k.id'),
        )
        .orderBy('k.id', 'asc')
        .select('k.id', 'k.pago_id', 'k.impuesto', 'k.impuesto_codigo', 'k.monto')) as Array<
        PagoVista['por_recibir'][number] & { pago_id: number }
    >
    const comprobantes = await comprobantesDePagos(
        cliente,
        pagos.map((p) => Number(p.id)),
    )
    return pagos.map((pago) => ({
        ...pago,
        ...(comprobantes.get(Number(pago.id)) ?? { comprobante: null, comprobantes_anteriores: [] }),
        por_recibir: porRecibir
            .filter((c) => Number(c.pago_id) === Number(pago.id))
            .map(({ pago_id: _p, ...c }) => ({ ...c, id: Number(c.id) })),
        constancias: constancias
            .filter((c) => Number(c.pago_id) === Number(pago.id))
            .map(({ pago_id: _p, ...c }) => c),
        aplicaciones: filas
            .filter((f) => Number(f.pago_id) === Number(pago.id))
            .map((f) => ({
                factura_id: f.factura_id,
                monto: aTexto(f.monto),
                cliente_id: f.cliente_id,
                cliente_nombre: f.cliente_nombre,
            })),
    }))
}

export async function verPago(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<PagoVista> {
    const fila = await cliente
        .from('billing.pagos as p')
        .leftJoin('billing.bancos as bo', 'bo.id', 'p.banco_origen_id')
        .leftJoin('billing.cuentas_bancarias as cb', 'cb.id', 'p.cuenta_bancaria_id')
        .leftJoin('billing.bancos as bd', 'bd.id', 'cb.banco_id')
        .where('p.id', id)
        .select(...COLUMNAS)
        .first()
    if (!fila) throw new NoEncontrado(`El pago ${id} no existe`)
    const [pago] = await conAplicaciones(cliente, [fila])
    return pago!
}

export interface FiltrosPagos extends OpcionesPaginacion {
    cliente_id?: number
    /** pagos de un cobro repartido */
    cobro_id?: number
    caja_id?: number
    cuenta_bancaria_id?: number
    metodo?: MetodoPago
    estado?: EstadoPago
    /** pagos aplicados a esta factura */
    factura_id?: number
    desde?: Date
    hasta?: Date
}

/** Un cajero con alcance por caja solo ve los pagos de su caja. */
const dimensionesPago: FiltrosDimension = {
    caja: (q, ids) => q.whereIn('p.caja_id', ids),
}

export async function listarPagos(
    filtros: FiltrosPagos,
    alcance?: Alcance,
    empresas: number[] | null = null,
) {
    const consulta = db
        .from('billing.pagos as p')
        .leftJoin('billing.bancos as bo', 'bo.id', 'p.banco_origen_id')
        .leftJoin('billing.cuentas_bancarias as cb', 'cb.id', 'p.cuenta_bancaria_id')
        .leftJoin('billing.bancos as bd', 'bd.id', 'cb.banco_id')
        .select(...COLUMNAS)
        .if(filtros.cliente_id, (q) => q.where('p.cliente_id', filtros.cliente_id!))
        .if(filtros.cobro_id, (q) => q.where('p.cobro_id', filtros.cobro_id!))
        .if(filtros.caja_id, (q) => q.where('p.caja_id', filtros.caja_id!))
        .if(filtros.cuenta_bancaria_id, (q) => q.where('p.cuenta_bancaria_id', filtros.cuenta_bancaria_id!))
        .if(filtros.metodo, (q) => q.where('p.metodo', filtros.metodo!))
        .if(filtros.estado, (q) => q.where('p.estado', filtros.estado!))
        .if(filtros.desde, (q) => q.where('p.created_at', '>=', filtros.desde!))
        .if(filtros.hasta, (q) => q.where('p.created_at', '<=', filtros.hasta!))
        .if(filtros.factura_id, (q) =>
            q.whereExists((s) =>
                s
                    .from('billing.pagos_aplicaciones as pa')
                    .whereRaw('pa.pago_id = p.id')
                    .where('pa.factura_id', filtros.factura_id!),
            ),
        )
    filtrarPorAlcance(consulta, alcance, dimensionesPago)
    filtrarPorEmpresa(consulta, empresas, (q, ids) => q.whereIn('p.empresa_id', ids))
    const pagina = await paginar<Omit<PagoVista, 'aplicaciones'>>(consulta, filtros, { columna: 'p.id' })
    return { data: await conAplicaciones(db.connection(), pagina.data), nextCursor: pagina.nextCursor }
}

/** Dimensiones de alcance de un pago (su caja, si tiene). */
export async function dimensionesDePago(id: number) {
    const fila = await db.from('billing.pagos').where('id', id).select('caja_id', 'empresa_id').first()
    if (!fila) throw new NoEncontrado(`El pago ${id} no existe`)
    return { caja: [fila.caja_id as number | null], empresa_id: Number(fila.empresa_id) }
}

/**
 * Caja a la que va un pago en efectivo sin `caja_id` ni turno abierto del cajero: la caja
 * principal (cuenta `1.1.01.01`), que es de la empresa 1. Las demás empresas no tienen caja por
 * defecto: sin caja abierta, su cobro responde 422 `caja_no_abierta`.
 */
export async function cajaPrincipalId(
    cliente: QueryClientContract = db.connection(),
    empresaId: number = EMPRESA_PRINCIPAL,
): Promise<number | null> {
    const fila = await cliente
        .from('ledger.cajas as c')
        .join('ledger.cuentas as cu', 'cu.id', 'c.cuenta_id')
        .where('cu.codigo', CUENTAS.CAJA_PRINCIPAL)
        .where('c.empresa_id', empresaId)
        .where('c.activa', true)
        .select('c.id')
        .first()
    return fila?.id ?? null
}
