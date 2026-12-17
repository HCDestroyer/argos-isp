import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { filtrarPorAlcance, type Alcance, type FiltrosDimension } from '#core/acl'
import { NoEncontrado, Problema } from '#shared/errores'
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
import { sqlNoFiscalVigente } from '#billing/recibos'

/**
 * Pagos: lectura (lista, detalle para el recibo) y la caja principal.
 */

export type EstadoPago = 'registrado' | 'pendiente_verificacion' | 'anulado'

/**
 * Resumen SAT de un pago (columna «SAT» del diseño Pagos 16 dic). Cuenta las facturas con saldo neto
 * aplicado por el pago que van a la SAT (no las «fuera de la SAT» de una caja sin factura):
 * - `certificada`: todas tienen su DTE certificado (o anulado después).
 * - `sin_certificar`: alguna aún no tiene DTE certificado y ninguna fue rechazada.
 * - `rechazada`: la SAT rechazó el último DTE de alguna (se reintenta).
 * - `solo_recibo`: ninguna va a la SAT (caja sin factura o cargo no facturable: «Recibo #N»).
 * - `sin_facturas`: el pago no cubre facturas (todo quedó como saldo a favor).
 * - `no_aplica`: la empresa no usa factura electrónica.
 */
export const ESTADOS_SAT_PAGO = [
    'certificada',
    'sin_certificar',
    'rechazada',
    'solo_recibo',
    'sin_facturas',
    'no_aplica',
] as const
export type EstadoSatPago = (typeof ESTADOS_SAT_PAGO)[number]

/** De dónde vino el pago cuando no lo dice la caja (`procedencia.tipo`). */
export const TIPOS_PROCEDENCIA = [
    'caja',
    'en_linea',
    'comprobante',
    'conciliacion',
    'banco',
    'debito',
    'agente',
    'importado',
    'manual',
] as const
export type TipoProcedencia = (typeof TIPOS_PROCEDENCIA)[number]

const CANAL_EN_LINEA: Record<string, string> = {
    portal: 'Portal',
    panel: 'Enlace de pago',
    api: 'Enlace de pago',
    ia: 'Asistente',
    iris: 'Iris',
}

const CANAL_COMPROBANTE: Record<string, string> = {
    portal: 'Portal',
    panel: 'Panel',
    iris: 'Iris',
}

const METODO_TEXTO: Record<string, string> = {
    deposito: 'Depósito',
    transferencia: 'Transferencia',
    ach: 'ACH',
    remesa: 'Remesa',
}

interface DatosProcedencia {
    caja_nombre: string | null
    metodo: string
    historico: boolean
    origen: string | null
    comprobante_canal: string | null
    pasarela_canal: string | null
    conciliado: boolean
    cuenta_bancaria_nombre: string | null
    proveedor_cobro_nombre: string | null
}

/** Texto de la columna «Caja o cajero» cuando no hubo caja (recomendación 6 del diseño, aprobada). */
export function procedenciaDe(p: DatosProcedencia): PagoVista['procedencia'] {
    if (p.caja_nombre) return { tipo: 'caja', texto: p.caja_nombre }
    if (p.historico) return { tipo: 'importado', texto: p.origen ? `Importado · ${p.origen}` : 'Importado' }
    if (p.comprobante_canal) {
        const canal = CANAL_COMPROBANTE[p.comprobante_canal]
        return {
            tipo: 'comprobante',
            texto: canal ? `Comprobante aprobado · ${canal}` : 'Comprobante aprobado',
        }
    }
    if (p.metodo === 'pasarela') {
        return {
            tipo: 'en_linea',
            texto: `En línea · ${CANAL_EN_LINEA[p.pasarela_canal ?? ''] ?? 'Pasarela'}`,
        }
    }
    if (p.metodo === 'debito') return { tipo: 'debito', texto: 'Débito automático' }
    if (p.metodo === 'agente') {
        return {
            tipo: 'agente',
            texto: p.proveedor_cobro_nombre ? `Agente · ${p.proveedor_cobro_nombre}` : 'Agente',
        }
    }
    if (p.conciliado) return { tipo: 'conciliacion', texto: 'Banco · conciliación' }
    if (METODO_TEXTO[p.metodo]) {
        return {
            tipo: 'banco',
            texto: p.cuenta_bancaria_nombre
                ? `Banco · ${p.cuenta_bancaria_nombre}`
                : `Banco · ${METODO_TEXTO[p.metodo]}`,
        }
    }
    return { tipo: 'manual', texto: 'Registrado a mano' }
}

export interface PagoVista {
    id: number
    /** empresa (NIT) del pago: todas sus facturas son de ella */
    empresa_id: number
    /** cobro de caja repartido por empresa (`GET /cobros/:id`); null si no vino de un cobro */
    cobro_id: number | null
    cliente_id: number
    /** nombre del pagador */
    cliente_nombre: string
    /** código estable del pagador (`C-000233`) */
    cliente_codigo: string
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
    /** nombre de la caja (null sin caja) */
    caja_nombre: string | null
    /** turno de la caja abierto al cobrar (efectivo); null sin turno */
    turno_id: number | null
    /** quién registró el cobro (= `registrado_por`); null si lo registró el sistema o el cliente */
    cajero_id: number | null
    cajero_nombre: string | null
    /**
     * De dónde vino el pago, para la columna «Caja o cajero» (diseño Pagos 16 dic, recomendación 6):
     * la caja si la hubo; si no, «En línea · Portal», «Banco · conciliación», «Comprobante aprobado»…
     */
    procedencia: { tipo: TipoProcedencia; texto: string }
    /** número del «Recibo de pago» (caja sin factura o cargo no facturable); null si no tiene */
    recibo_numero: number | null
    /** comprobante (boleta) aprobado que generó el pago (portal, panel o Iris); null si no hay */
    comprobante_id: number | null
    /**
     * el pago tiene comprobante: la boleta aprobada (`comprobante_id`) o el adjunto del cajero
     * (`comprobante`). Es el clip de la fila de Pagos (diseño `AdjPago`, 16 dic)
     */
    tiene_comprobante: boolean
    /** resumen de la SAT de las facturas que cubre el pago (ver `EstadoSatPago`) */
    sat: { estado: EstadoSatPago; certificadas: number; facturas: number; rechazadas: number }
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
    /**
     * efectivo que entregó el cliente en el cobro (pedido de A4); null si no se indicó o no es
     * efectivo. Es del cobro: en un cobro repartido entre empresas, todos sus pagos lo repiten
     */
    recibido: string | null
    /** recibido − efectivo del cobro; no es dinero de la caja (sin asiento). null sin recibido */
    vuelto: string | null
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

/**
 * Facturas que cubre cada pago (saldo neto aplicado > 0) con su último DTE (el vigente antes que uno
 * rechazado, como `columnasAccionFel`): `sat.facturas` las que van a la SAT, `sat.certificadas`,
 * `sat.rechazadas` y `sat.no_fiscales` (fuera de la SAT por caja sin factura o cargo no facturable).
 */
const SQL_SAT = `LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE NOT x.no_fiscal)::int AS facturas,
           count(*) FILTER (WHERE NOT x.no_fiscal AND x.dte IN ('certificado', 'anulacion_pendiente', 'anulado'))::int AS certificadas,
           count(*) FILTER (WHERE NOT x.no_fiscal AND x.dte = 'rechazado')::int AS rechazadas,
           count(*) FILTER (WHERE x.no_fiscal)::int AS no_fiscales
      FROM (SELECT f.id,
                   ${sqlNoFiscalVigente('f')} AS no_fiscal,
                   (SELECT d.estado FROM fiscal.dte d
                     WHERE d.documento_id = f.id
                       AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                     ORDER BY (d.estado = 'rechazado'), d.id DESC LIMIT 1) AS dte
              FROM billing.pagos_aplicaciones sa
              JOIN billing.facturas f ON f.id = sa.factura_id
             WHERE sa.pago_id = p.id AND f.total > 0
             GROUP BY f.id
            HAVING sum(sa.monto) > 0) x
) sat ON true`

/** Estado SAT del pago (`EstadoSatPago`) en SQL, para la columna y el filtro `sat`. */
const SQL_ESTADO_SAT = `CASE
    WHEN coalesce((SELECT fc.modo FROM fiscal.fel_configuracion fc WHERE fc.empresa_id = p.empresa_id), 'desactivada') = 'desactivada' THEN 'no_aplica'
    WHEN sat.facturas = 0 AND (sat.no_fiscales > 0 OR rec.numero IS NOT NULL) THEN 'solo_recibo'
    WHEN sat.facturas = 0 THEN 'sin_facturas'
    WHEN sat.certificadas = sat.facturas THEN 'certificada'
    WHEN sat.rechazadas > 0 THEN 'rechazada'
    ELSE 'sin_certificar'
END`

/** Último comprobante aprobado que generó el pago (boleta del portal, del panel o de Iris). */
const SQL_COMPROBANTE = `LEFT JOIN LATERAL (
    SELECT co.id, co.canal, co.referencia FROM billing.comprobantes co
     WHERE co.pago_id = p.id ORDER BY co.id DESC LIMIT 1
) comp ON true`

/**
 * Hay comprobante adjunto por el cajero (`billing.pagos_comprobantes`, solo inserciones: si hay fila,
 * hay uno vigente). Cuenta para `tiene_comprobante` y el filtro `comprobante=con|sin`.
 */
const SQL_CON_ADJUNTO = 'exists (select 1 from billing.pagos_comprobantes pcx where pcx.pago_id = p.id)'

const COLUMNAS = [
    'p.id',
    'p.empresa_id',
    'p.cobro_id',
    'p.cliente_id',
    'cl.nombre as cliente_nombre',
    'cl.codigo as cliente_codigo',
    'p.metodo',
    'p.monto',
    'p.comision',
    'p.retenido',
    'p.referencia',
    'p.caja_id',
    'cj.nombre as caja_nombre',
    'p.turno_id',
    'p.registrado_por as cajero_id',
    'us.nombre as cajero_nombre',
    'rec.numero as recibo_numero',
    'comp.id as comprobante_id',
    'comp.canal as comprobante_canal',
    db.raw(`${SQL_CON_ADJUNTO} as con_adjunto`),
    db.raw('(select pc.canal from billing.pasarela_cobros pc where pc.pago_id = p.id) as pasarela_canal'),
    db.raw(`exists (select 1 from ledger.asientos ax
        join ledger.movimientos mx on mx.asiento_id = ax.id
        join ledger.conciliaciones co on co.movimiento_id = mx.id
        where ax.origen_tipo = 'pago' and ax.origen_id = p.id
          and not exists (select 1 from ledger.conciliaciones_anulaciones cx where cx.conciliacion_id = co.id)) as conciliado`),
    'sat.facturas as sat_facturas',
    'sat.certificadas as sat_certificadas',
    'sat.rechazadas as sat_rechazadas',
    db.raw(`${SQL_ESTADO_SAT} as sat_estado`),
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
    db.raw('(select k.recibido from billing.cobros k where k.id = p.cobro_id) as recibido'),
    db.raw('(select k.vuelto from billing.cobros k where k.id = p.cobro_id) as vuelto'),
    'p.historico',
    'p.origen',
    'p.clave_externa as id_externo',
    'p.version',
    'p.created_at',
    'p.updated_at',
]

/** Fila cruda de `COLUMNAS` (antes de armar `procedencia` y `sat`). */
type FilaPago = Omit<
    PagoVista,
    | 'aplicaciones'
    | 'constancias'
    | 'por_recibir'
    | 'procedencia'
    | 'sat'
    | 'tiene_comprobante'
    | 'comprobante'
    | 'comprobantes_anteriores'
> & {
    comprobante_canal: string | null
    /** hay comprobante adjunto por el cajero (`billing.pagos_comprobantes`) */
    con_adjunto: boolean
    pasarela_canal: string | null
    conciliado: boolean
    sat_facturas: number | null
    sat_certificadas: number | null
    sat_rechazadas: number | null
    sat_estado: EstadoSatPago
}

function aVista(
    fila: FilaPago,
): Omit<
    PagoVista,
    'aplicaciones' | 'constancias' | 'por_recibir' | 'comprobante' | 'comprobantes_anteriores'
> {
    const {
        comprobante_canal: comprobanteCanal,
        con_adjunto: conAdjunto,
        pasarela_canal: pasarelaCanal,
        conciliado,
        sat_facturas: satFacturas,
        sat_certificadas: satCertificadas,
        sat_rechazadas: satRechazadas,
        sat_estado: satEstado,
        ...pago
    } = fila
    return {
        ...pago,
        turno_id: pago.turno_id === null ? null : Number(pago.turno_id),
        cajero_id: pago.cajero_id === null ? null : Number(pago.cajero_id),
        recibo_numero: pago.recibo_numero === null ? null : Number(pago.recibo_numero),
        comprobante_id: pago.comprobante_id === null ? null : Number(pago.comprobante_id),
        // la boleta aprobada (portal, panel o Iris) o el adjunto del cajero (diseño AdjPago: el clip)
        tiene_comprobante: pago.comprobante_id !== null || Boolean(conAdjunto),
        procedencia: procedenciaDe({
            caja_nombre: pago.caja_nombre,
            metodo: pago.metodo,
            historico: pago.historico,
            origen: pago.origen,
            comprobante_canal: comprobanteCanal,
            pasarela_canal: pasarelaCanal,
            conciliado: Boolean(conciliado),
            cuenta_bancaria_nombre: pago.cuenta_bancaria_nombre,
            proveedor_cobro_nombre: pago.proveedor_cobro_nombre,
        }),
        sat: {
            estado: satEstado,
            facturas: Number(satFacturas ?? 0),
            certificadas: Number(satCertificadas ?? 0),
            rechazadas: Number(satRechazadas ?? 0),
        },
    }
}

/** Consulta base de pagos con todo lo que piden la lista y la ficha (sin filtros). */
function consultaPagos(cliente: QueryClientContract) {
    return cliente
        .from('billing.pagos as p')
        .join('core.clientes as cl', 'cl.id', 'p.cliente_id')
        .leftJoin('billing.bancos as bo', 'bo.id', 'p.banco_origen_id')
        .leftJoin('billing.cuentas_bancarias as cb', 'cb.id', 'p.cuenta_bancaria_id')
        .leftJoin('billing.bancos as bd', 'bd.id', 'cb.banco_id')
        .leftJoin('ledger.cajas as cj', 'cj.id', 'p.caja_id')
        .leftJoin('core.usuarios as us', 'us.id', 'p.registrado_por')
        .leftJoin('billing.recibos as rec', 'rec.pago_id', 'p.id')
        .joinRaw(SQL_COMPROBANTE)
        .joinRaw(SQL_SAT)
}

async function conAplicaciones(cliente: QueryClientContract, filasPago: FilaPago[]): Promise<PagoVista[]> {
    if (filasPago.length === 0) return []
    const pagos = filasPago.map(aVista)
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
    const fila = (await consultaPagos(cliente)
        .where('p.id', id)
        .select(...COLUMNAS)
        .first()) as FilaPago | null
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
    /** búsqueda libre: número de pago o de recibo, boleta o referencia, nombre o código del cliente */
    q?: string
    /** con o sin comprobante: la boleta aprobada o el adjunto del cajero (igual que `tiene_comprobante`) */
    comprobante?: 'con' | 'sin'
    /** SAT: `sin_certificar` (incluye las rechazadas) o `rechazada`; nunca trae pagos anulados */
    sat?: 'sin_certificar' | 'rechazada'
    /** quién registró el cobro */
    cajero_id?: number
    /** `1`: la respuesta trae `cantidad` (cuántos pagos cumplen el filtro, no solo la página) */
    con_cantidad?: boolean
}

/** Escapa `%`, `_` y `\` para un patrón ILIKE. */
function patronILike(texto: string): string {
    return `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/** Un cajero con alcance por caja solo ve los pagos de su caja. */
const dimensionesPago: FiltrosDimension = {
    caja: (q, ids) => q.whereIn('p.caja_id', ids),
}

export async function listarPagos(
    filtros: FiltrosPagos,
    alcance?: Alcance,
    empresas: number[] | null = null,
): Promise<{ data: PagoVista[]; nextCursor: string | null; cantidad?: number }> {
    const q = filtros.q?.trim()
    const consulta = consultaPagos(db.connection())
        .if(filtros.cliente_id, (c) => c.where('p.cliente_id', filtros.cliente_id!))
        .if(filtros.cobro_id, (c) => c.where('p.cobro_id', filtros.cobro_id!))
        .if(filtros.caja_id, (c) => c.where('p.caja_id', filtros.caja_id!))
        .if(filtros.cuenta_bancaria_id, (c) => c.where('p.cuenta_bancaria_id', filtros.cuenta_bancaria_id!))
        .if(filtros.metodo, (c) => c.where('p.metodo', filtros.metodo!))
        .if(filtros.estado, (c) => c.where('p.estado', filtros.estado!))
        .if(filtros.desde, (c) => c.where('p.created_at', '>=', filtros.desde!))
        .if(filtros.hasta, (c) => c.where('p.created_at', '<=', filtros.hasta!))
        .if(filtros.cajero_id, (c) => c.where('p.registrado_por', filtros.cajero_id!))
        .if(filtros.comprobante === 'con', (c) => c.whereRaw(`(comp.id IS NOT NULL OR ${SQL_CON_ADJUNTO})`))
        .if(filtros.comprobante === 'sin', (c) => c.whereRaw(`(comp.id IS NULL AND NOT ${SQL_CON_ADJUNTO})`))
        .if(filtros.sat, (c) =>
            c
                .whereNot('p.estado', 'anulado')
                .whereRaw(
                    `(${SQL_ESTADO_SAT}) IN (${filtros.sat === 'rechazada' ? "'rechazada'" : "'sin_certificar', 'rechazada'"})`,
                ),
        )
        .if(q, (c) =>
            c.where((w) => {
                const patron = patronILike(q!)
                w.whereILike('p.referencia', patron)
                    .orWhereILike('comp.referencia', patron)
                    .orWhereILike('cl.nombre', patron)
                    .orWhereILike('cl.codigo', patron)
                // «Recibo #12», «#12» o «12»: número de pago o de recibo de pago
                const numero = /^(?:recibo\s*)?#?\s*(\d{1,15})$/i.exec(q!)?.[1]
                if (numero) w.orWhere('p.id', Number(numero)).orWhere('rec.numero', Number(numero))
            }),
        )
        .if(filtros.factura_id, (c) =>
            c.whereExists((s) =>
                s
                    .from('billing.pagos_aplicaciones as pa')
                    .whereRaw('pa.pago_id = p.id')
                    .where('pa.factura_id', filtros.factura_id!),
            ),
        )
    filtrarPorAlcance(consulta, alcance, dimensionesPago)
    filtrarPorEmpresa(consulta, empresas, (c, ids) => c.whereIn('p.empresa_id', ids))
    let cantidad: number | undefined
    if (filtros.con_cantidad) {
        const fila = (await consulta.clone().clearSelect().clearOrder().count('* as cantidad').first()) as {
            cantidad: string | number
        } | null
        cantidad = Number(fila?.cantidad ?? 0)
    }
    const pagina = await paginar<FilaPago>(consulta.select(...COLUMNAS), filtros, { columna: 'p.id' })
    return {
        data: await conAplicaciones(db.connection(), pagina.data),
        nextCursor: pagina.nextCursor,
        ...(cantidad === undefined ? {} : { cantidad }),
    }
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

/**
 * 409 `pago_cambiado`: otra persona movió o anuló el pago mientras se veía (diseño Pagos 16 dic,
 * «Anular con los datos nuevos»). El panel manda la `version` que leyó (cuerpo `version` o cabecera
 * `If-Match`); `errors[0]` dice la versión actual.
 */
export class PagoCambiado extends Problema {
    constructor(pagoId: number, esperada: number, actual: number | null) {
        super(
            409,
            'pago_cambiado',
            'El pago cambió',
            `Otra persona cambió el pago ${pagoId} mientras lo veías: revisa los datos nuevos y vuelve a intentar`,
            [
                {
                    field: 'version',
                    message: `Leíste la versión ${esperada}; la actual es ${actual ?? 'desconocida'}`,
                    rule: 'pago_cambiado',
                },
            ],
        )
    }
}

/** Revisa la `version` leída por el panel antes de empezar (sin ella no revisa nada). */
export async function exigirVersionPago(
    cliente: QueryClientContract,
    pagoId: number,
    esperada: number | null | undefined,
): Promise<void> {
    if (esperada === null || esperada === undefined) return
    const fila = (await cliente.from('billing.pagos').where('id', pagoId).select('version').first()) as {
        version: number
    } | null
    if (!fila) throw new NoEncontrado(`El pago ${pagoId} no existe`)
    if (Number(fila.version) !== esperada) throw new PagoCambiado(pagoId, esperada, Number(fila.version))
}

/**
 * Sube la `version` del pago tras moverlo (desaplicar, reasignar, cerrar diferencia). Con `esperada`,
 * solo si nadie lo cambió en medio; si no, 409 `pago_cambiado` y la transacción se revierte.
 */
export async function subirVersionPago(
    trx: TransactionClientContract,
    pagoId: number,
    esperada?: number | null,
): Promise<void> {
    const consulta = trx.from('billing.pagos').where('id', pagoId)
    if (esperada !== null && esperada !== undefined) consulta.where('version', esperada)
    const filas = (await consulta.update(
        { version: trx.knexRawQuery('version + 1'), updated_at: trx.knexRawQuery('now()') },
        ['version'],
    )) as Array<{ version: number }>
    if (filas.length === 0) {
        const actual = (await trx.from('billing.pagos').where('id', pagoId).select('version').first()) as {
            version: number
        } | null
        if (!actual) throw new NoEncontrado(`El pago ${pagoId} no existe`)
        throw new PagoCambiado(pagoId, esperada!, Number(actual.version))
    }
}

/** Versión que manda el panel: el cuerpo `version` o la cabecera `If-Match` (`3` o `"3"`). */
export function versionEsperada(
    cuerpo: number | null | undefined,
    ifMatch: string | undefined,
): number | null {
    if (cuerpo !== null && cuerpo !== undefined) return cuerpo
    const limpio = ifMatch
        ?.trim()
        .replace(/^W\//, '')
        .replace(/^"(.*)"$/, '$1')
    if (!limpio || !/^\d{1,9}$/.test(limpio)) return null
    return Number(limpio)
}
