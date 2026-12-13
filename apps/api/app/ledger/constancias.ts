import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado } from '#shared/errores'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import { paginar, type OpcionesPaginacion } from '#shared/paginacion'
import { dec } from '#ledger/dinero'

/**
 * Constancias de retención (contrato de localización fiscal §3.4): las **recibidas** de clientes
 * (con su pago, `POST /pagos` con `retenciones[]`) y las **emitidas** a proveedores (con su compra,
 * `POST /compras/:id/constancias`). Solo inserción. Lectura.
 *
 * Una recibida de un pago anulado sigue en la tabla (inmutable) con `vigente = false`: su número
 * queda libre para otro pago.
 */

export interface ConstanciaVista {
    id: number
    empresa_id: number
    direccion: 'recibida' | 'emitida'
    impuesto: 'iva' | 'isr'
    impuesto_codigo: string
    numero: string
    fecha: string
    monto: string
    pago_id: number | null
    cliente_id: number | null
    cliente_nombre: string | null
    compra_id: number | null
    proveedor_id: number | null
    proveedor_nombre: string | null
    /** el pago o la compra sigue vigente */
    vigente: boolean
    registrado_por: number | null
    created_at: Date
}

function consulta(cliente: QueryClientContract) {
    return cliente
        .from('ledger.constancias_retencion as k')
        .leftJoin('core.clientes as cl', 'cl.id', 'k.cliente_id')
        .leftJoin('ledger.proveedores as pv', 'pv.id', 'k.proveedor_id')
        .leftJoin('billing.pagos as p', 'p.id', 'k.pago_id')
        .select(
            'k.id',
            'k.empresa_id',
            'k.direccion',
            'k.impuesto',
            'k.impuesto_codigo',
            'k.numero',
            cliente.raw(`to_char(k.fecha, 'YYYY-MM-DD') as fecha`),
            'k.monto',
            'k.pago_id',
            'k.cliente_id',
            'cl.nombre as cliente_nombre',
            'k.compra_id',
            'k.proveedor_id',
            'pv.nombre as proveedor_nombre',
            cliente.raw(
                `CASE WHEN k.direccion = 'recibida' THEN p.estado = 'registrado'
                      ELSE NOT EXISTS (SELECT 1 FROM ledger.compras_anulaciones x WHERE x.compra_id = k.compra_id) END as vigente`,
            ),
            'k.registrado_por',
            'k.created_at',
        )
}

function normalizar(fila: ConstanciaVista): ConstanciaVista {
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
    return {
        ...fila,
        id: Number(fila.id),
        empresa_id: Number(fila.empresa_id),
        pago_id: n(fila.pago_id),
        cliente_id: n(fila.cliente_id),
        compra_id: n(fila.compra_id),
        proveedor_id: n(fila.proveedor_id),
    }
}

export async function verConstancia(id: number, cliente: QueryClientContract = db.connection()) {
    const fila = (await consulta(cliente).where('k.id', id).first()) as ConstanciaVista | null
    if (!fila) throw new NoEncontrado(`La constancia ${id} no existe`)
    return normalizar(fila)
}

export interface FiltrosConstancias extends OpcionesPaginacion {
    direccion?: 'recibida' | 'emitida'
    impuesto?: 'iva' | 'isr'
    desde?: string
    hasta?: string
    vigente?: boolean
}

export async function listarConstancias(filtros: FiltrosConstancias, empresas: number[] | null) {
    const q = consulta(db.connection())
        .if(filtros.direccion, (x) => x.where('k.direccion', filtros.direccion!))
        .if(filtros.impuesto, (x) => x.where('k.impuesto', filtros.impuesto!))
        .if(filtros.desde, (x) => x.where('k.fecha', '>=', filtros.desde!))
        .if(filtros.hasta, (x) => x.where('k.fecha', '<=', filtros.hasta!))
        .if(filtros.vigente !== undefined, (x) =>
            x.whereRaw(
                `(CASE WHEN k.direccion = 'recibida' THEN p.estado = 'registrado'
                       ELSE NOT EXISTS (SELECT 1 FROM ledger.compras_anulaciones x WHERE x.compra_id = k.compra_id) END) = ?`,
                [filtros.vigente!],
            ),
        )
    filtrarPorEmpresa(q, empresas, (x, ids) => x.whereIn('k.empresa_id', ids))
    const pagina = await paginar<ConstanciaVista>(q, filtros, { columna: 'k.id' })
    return { ...pagina, data: pagina.data.map(normalizar) }
}

/*
|--------------------------------------------------------------------------
| Constancias por recibir (B10, decisión N6 del PM)
|--------------------------------------------------------------------------
*/

/**
 * Retención de un cliente cubierta en un pago sin su constancia. Mientras está `por_recibir` su
 * monto está en 1.1.05 o 1.1.06 sin etiqueta y no entra a la declaración; al marcarla recibida
 * (`constancias.marcar_recibida`) pasa a `ledger.constancias_retencion` con su número.
 */
export interface ConstanciaPorRecibirVista {
    id: number
    empresa_id: number
    pago_id: number
    cliente_id: number
    cliente_nombre: string | null
    factura_id: number | null
    impuesto: 'iva' | 'isr'
    impuesto_codigo: string
    monto: string
    /** fecha del pago (Guatemala) */
    fecha_pago: string
    /** días desde el pago */
    dias: number
    estado: 'por_recibir' | 'recibida' | 'anulada'
    /** la constancia que llegó (con estado `recibida`) */
    constancia_id: number | null
    numero: string | null
    recibida_en: string | null
    registrado_por: number | null
    created_at: Date
}

function consultaPorRecibir(cliente: QueryClientContract) {
    return cliente
        .from('ledger.constancias_por_recibir as k')
        .join('billing.pagos as p', 'p.id', 'k.pago_id')
        .leftJoin('core.clientes as cl', 'cl.id', 'k.cliente_id')
        .leftJoin('ledger.constancias_por_recibir_recepciones as r', 'r.por_recibir_id', 'k.id')
        .leftJoin('ledger.constancias_retencion as cr', 'cr.id', 'r.constancia_id')
        .select(
            'k.id',
            'k.empresa_id',
            'k.pago_id',
            'k.cliente_id',
            'cl.nombre as cliente_nombre',
            'k.factura_id',
            'k.impuesto',
            'k.impuesto_codigo',
            'k.monto',
            cliente.raw(
                `to_char((p.created_at AT TIME ZONE 'America/Guatemala')::date, 'YYYY-MM-DD') as fecha_pago`,
            ),
            cliente.raw(
                `((now() AT TIME ZONE 'America/Guatemala')::date - (p.created_at AT TIME ZONE 'America/Guatemala')::date)::int as dias`,
            ),
            cliente.raw(
                `CASE WHEN r.id IS NOT NULL THEN 'recibida' WHEN p.estado = 'anulado' THEN 'anulada' ELSE 'por_recibir' END as estado`,
            ),
            'r.constancia_id',
            'cr.numero',
            cliente.raw(`to_char(r.fecha, 'YYYY-MM-DD') as recibida_en`),
            'k.registrado_por',
            'k.created_at',
        )
}

function normalizarPorRecibir(f: ConstanciaPorRecibirVista): ConstanciaPorRecibirVista {
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
    return {
        ...f,
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        pago_id: Number(f.pago_id),
        cliente_id: Number(f.cliente_id),
        factura_id: n(f.factura_id),
        constancia_id: n(f.constancia_id),
        registrado_por: n(f.registrado_por),
        dias: Number(f.dias),
    }
}

export async function verPorRecibir(id: number, cliente: QueryClientContract = db.connection()) {
    const fila = (await consultaPorRecibir(cliente)
        .where('k.id', id)
        .first()) as ConstanciaPorRecibirVista | null
    if (!fila) throw new NoEncontrado(`La constancia por recibir ${id} no existe`)
    return normalizarPorRecibir(fila)
}

export interface FiltrosPorRecibir extends OpcionesPaginacion {
    /** por defecto `por_recibir` */
    estado?: 'por_recibir' | 'recibida' | 'anulada' | 'todas'
    cliente_id?: number
    impuesto?: 'iva' | 'isr'
}

/** Lista «Constancias por recibir» (por defecto solo las pendientes de pagos vigentes). */
export async function listarPorRecibir(filtros: FiltrosPorRecibir, empresas: number[] | null) {
    const estado = filtros.estado ?? 'por_recibir'
    const q = consultaPorRecibir(db.connection())
        .if(filtros.cliente_id, (x) => x.where('k.cliente_id', filtros.cliente_id!))
        .if(filtros.impuesto, (x) => x.where('k.impuesto', filtros.impuesto!))
        .if(estado === 'por_recibir', (x) => x.whereNull('r.id').whereNot('p.estado', 'anulado'))
        .if(estado === 'recibida', (x) => x.whereNotNull('r.id'))
        .if(estado === 'anulada', (x) => x.whereNull('r.id').where('p.estado', 'anulado'))
    filtrarPorEmpresa(q, empresas, (x, ids) => x.whereIn('k.empresa_id', ids))
    const pagina = await paginar<ConstanciaPorRecibirVista>(q, filtros, { columna: 'k.id' })
    return { ...pagina, data: pagina.data.map(normalizarPorRecibir) }
}

export async function empresaDePorRecibir(id: number): Promise<{ empresa_id: number }> {
    const fila = await db.from('ledger.constancias_por_recibir').where('id', id).select('empresa_id').first()
    if (!fila) throw new NoEncontrado(`La constancia por recibir ${id} no existe`)
    return { empresa_id: Number(fila.empresa_id) }
}

/**
 * Constancias por recibir de la empresa al cierre de `hasta` (pagos vigentes con asiento hasta esa
 * fecha contable y sin recibir a hoy): cantidad, monto por impuesto. Lo usa la revisión del cierre de mes
 * «constancias pendientes» (aviso: nunca bloquea).
 */
export async function resumenPorRecibir(
    cliente: QueryClientContract,
    empresaId: number,
    hasta: string,
): Promise<{ cantidad: number; iva: string; isr: string; ids: number[] }> {
    const filas = (await cliente
        .from('ledger.constancias_por_recibir as k')
        .join('billing.pagos as p', 'p.id', 'k.pago_id')
        .where('k.empresa_id', empresaId)
        .whereNot('p.estado', 'anulado')
        // fecha contable del pago: la de su asiento (no la de creación de la fila)
        .whereExists((q) =>
            q
                .from('ledger.asientos as a')
                .whereRaw(`a.origen_tipo = 'pago' AND a.origen_id = k.pago_id AND a.reversa_de IS NULL`)
                .where('a.fecha', '<=', hasta),
        )
        .whereNotExists((q) =>
            q.from('ledger.constancias_por_recibir_recepciones as r').whereRaw('r.por_recibir_id = k.id'),
        )
        .orderBy('k.id')
        .select('k.id', 'k.impuesto', 'k.monto')) as Array<{
        id: number
        impuesto: 'iva' | 'isr'
        monto: string
    }>
    const suma = (impuesto: 'iva' | 'isr') =>
        filas
            .filter((f) => f.impuesto === impuesto)
            .reduce((s, f) => s.plus(f.monto), dec('0'))
            .toFixed(2)
    return { cantidad: filas.length, iva: suma('iva'), isr: suma('isr'), ids: filas.map((f) => Number(f.id)) }
}
