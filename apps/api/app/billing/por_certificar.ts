import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { CERO, aTexto, dec, type Dec } from '#ledger/dinero'
import { hoyGuatemala } from '#ledger/fechas'
import { sqlNoFiscalVigente } from '#billing/recibos'
import { IVA_POR_CERTIFICAR } from '#billing/fel_facturas'
import { valorParametro } from '#fiscal/parametros'
import type { CertificacionPago, MotivoNoCertificar } from '#billing/certificacion_caja'

/**
 * Fase C3 de la certificación opcional al cobrar (`contratos/certificacion-en-caja.md` §3): lo cobrado
 * sin certificar (Fiscal › «Por certificar», `GET /fel/pendientes`).
 *
 * Una factura está **por certificar** si es un aviso de cobro pagado de una empresa con FEL no
 * desactivada, sin DTE certificado (ni anulado ni en anulación), en monto mayor que cero, que no se
 * cubrió con recibo (caja sin factura o cargo no facturable) ni se castigó. Su cobro es el último pago
 * vigente que le aplicó: de él salen la fecha, la caja (la de la decisión o la del efectivo), el cajero
 * (`registrado_por`), la decisión (`automatica` si no tiene fila) y el motivo.
 *
 * - Antigüedad en días desde el cobro (fecha de Guatemala) en tramos `0_7`, `8_15`, `16_30`, `mas_30`.
 *   `en_alerta` desde `fel_certificar_alerta_dias` (parámetro fiscal, 7 si la empresa aún no lo tiene);
 *   `mes_cerrado` = se cobró en un mes que ya terminó (el IVA de ese mes ya debió declararse).
 *   `plazo_dias` = `fel_certificar_plazo_dias` (sin valor hasta que el contador dé la regla). Argos no
 *   certifica nada solo: el reporte solo avisa.
 * - `cuadre` con `2.1.11 IVA por certificar` (misma regla que la revisión de cierre
 *   `iva_por_certificar`): IVA de lo cobrado sin certificar + IVA de los avisos aún sin pagar = saldo
 *   acreedor de 2.1.11. `diferencia` ≠ 0 detiene el cierre del mes en esa revisión.
 */

export const AGRUPACIONES_POR_CERTIFICAR = ['caja', 'cajero', 'factura'] as const
export type AgrupacionPorCertificar = (typeof AGRUPACIONES_POR_CERTIFICAR)[number]

export const TRAMOS_ANTIGUEDAD = ['0_7', '8_15', '16_30', 'mas_30'] as const
export type TramoAntiguedad = (typeof TRAMOS_ANTIGUEDAD)[number]

/** Umbral ámbar mientras el contador no da la regla (decisión 5 del PM). */
export const ALERTA_DIAS_FABRICA = 7

export interface FacturaPorCertificar {
    factura_id: number
    tipo: 'servicio' | 'mora'
    periodo: string
    cliente_id: number
    cliente_nombre: string
    total: string
    /** lo que la factura aún tiene en 2.1.11 */
    iva: string
    pago_id: number
    cobrada_en: Date
    dias: number
    tramo: TramoAntiguedad
    en_alerta: boolean
    mes_cerrado: boolean
    caja_id: number | null
    caja_nombre: string | null
    cajero_id: number | null
    cajero_nombre: string | null
    certificacion: CertificacionPago
    motivo: MotivoNoCertificar | null
    /** estado del último DTE (rechazado, pendiente, error_temporal…) o null si nunca se pidió */
    dte_estado: string | null
    dte_error: string | null
}

export interface Totales {
    cantidad: number
    total: string
    iva: string
}

export interface ResumenPorCertificar extends Totales {
    tramos: Array<Totales & { tramo: TramoAntiguedad }>
    en_alerta: Totales
    mes_cerrado: Totales
    /** fecha (UTC) del cobro más viejo sin certificar, o null */
    mas_antigua: Date | null
}

export interface GrupoCaja extends Totales {
    caja_id: number | null
    caja_nombre: string | null
    mas_antigua: Date
    tramos: Array<Totales & { tramo: TramoAntiguedad }>
}

export interface GrupoCajero extends Totales {
    cajero_id: number | null
    cajero_nombre: string | null
    mas_antigua: Date
    /** cuántas de sus facturas por certificar omitió él al cobrar (o la caja «Después») */
    omitidas: number
    motivos: Array<{ motivo: MotivoNoCertificar | null; cantidad: number }>
}

export interface CuadrePorCertificar {
    iva_cobrado_sin_certificar: string
    iva_avisos_sin_pagar: string
    /** saldo acreedor de 2.1.11 en el libro de la empresa */
    saldo_2111: string
    /** saldo_2111 − (cobrado sin certificar + avisos sin pagar); 0.00 = cuadra */
    diferencia: string
}

export interface ReportePorCertificar {
    empresa_id: number
    agrupar: AgrupacionPorCertificar
    hasta: string | null
    alerta_dias: number
    plazo_dias: number | null
    resumen: ResumenPorCertificar
    /** con `agrupar = caja` */
    cajas: GrupoCaja[] | null
    /** con `agrupar = cajero` */
    cajeros: GrupoCajero[] | null
    /** con `agrupar = factura`: la más vieja primero, hasta `limit` */
    facturas: FacturaPorCertificar[] | null
    /** con `agrupar = factura`: hay más (cursor = factura_id de la última) */
    nextCursor: string | null
    cuadre: CuadrePorCertificar
}

/** Saldo acreedor de 2.1.11 por factura (aviso o mora): la regla de `ivaPorCertificarDe`, en conjunto. */
const SQL_IVA_2111 = (alias: string) => `(SELECT coalesce(sum(m.haber - m.debe), 0)
      FROM ledger.movimientos m
      JOIN ledger.cuentas cu ON cu.id = m.cuenta_id AND cu.codigo = '${IVA_POR_CERTIFICAR}'
      JOIN ledger.asientos a ON a.id = m.asiento_id
     WHERE (a.origen_tipo IN ('factura', 'mora') AND a.origen_id = ${alias}.id)
        OR (a.origen_tipo = 'nota_credito'
            AND a.origen_id IN (SELECT n.id FROM billing.notas_credito n WHERE n.factura_id = ${alias}.id))
        OR (a.origen_tipo = 'reclasificacion'
            AND a.origen_id IN (SELECT d.id FROM fiscal.dte d
                                 WHERE d.documento_tipo IN ('factura', 'nota_debito') AND d.documento_id = ${alias}.id)))`

const SQL_DOC_TIPO = (alias: string) =>
    `CASE WHEN ${alias}.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END`

interface FilaPendiente {
    factura_id: string | number
    tipo: 'servicio' | 'mora'
    periodo: string
    cliente_id: string | number
    cliente_nombre: string
    total: string
    iva: string
    pago_id: string | number
    cobrada_en: Date
    cobrada_dia: string
    caja_id: string | number | null
    caja_nombre: string | null
    cajero_id: string | number | null
    cajero_nombre: string | null
    certificacion: CertificacionPago
    motivo: MotivoNoCertificar | null
    dte_estado: string | null
    dte_error: string | null
}

async function pendientes(
    cliente: QueryClientContract,
    empresaId: number,
    hasta: string | null,
): Promise<FilaPendiente[]> {
    const { rows } = (await cliente.rawQuery(
        `SELECT f.id AS factura_id, f.tipo, to_char(f.periodo, 'YYYY-MM-DD') AS periodo, f.cliente_id,
                cl.nombre AS cliente_nombre, f.total::text AS total, ${SQL_IVA_2111('f')}::text AS iva,
                u.pago_id, u.cobrada_en,
                to_char((u.cobrada_en AT TIME ZONE 'America/Guatemala')::date, 'YYYY-MM-DD') AS cobrada_dia,
                u.caja_id, k.nombre AS caja_nombre, u.cajero_id, us.nombre AS cajero_nombre,
                u.certificacion, u.motivo, d.estado AS dte_estado, d.ultimo_error AS dte_error
           FROM billing.facturas f
           JOIN fiscal.fel_configuracion fc ON fc.empresa_id = f.empresa_id AND fc.modo <> 'desactivada'
           JOIN core.clientes cl ON cl.id = f.cliente_id
           JOIN LATERAL (
                SELECT p.id AS pago_id, p.created_at AS cobrada_en,
                       coalesce(pc.caja_id, p.caja_id) AS caja_id, p.registrado_por AS cajero_id,
                       coalesce(pc.certificacion, 'automatica') AS certificacion, pc.motivo
                  FROM billing.pagos_aplicaciones pa
                  JOIN billing.pagos p ON p.id = pa.pago_id
                  LEFT JOIN billing.pagos_certificacion pc ON pc.pago_id = p.id
                 WHERE pa.factura_id = f.id AND pa.monto > 0 AND p.estado = 'registrado'
                 ORDER BY p.id DESC LIMIT 1) u ON true
           LEFT JOIN ledger.cajas k ON k.id = u.caja_id
           LEFT JOIN core.usuarios us ON us.id = u.cajero_id
           LEFT JOIN LATERAL (
                SELECT x.estado, x.ultimo_error FROM fiscal.dte x
                 WHERE x.documento_id = f.id AND x.documento_tipo = ${SQL_DOC_TIPO('f')}
                 ORDER BY x.id DESC LIMIT 1) d ON true
          WHERE f.empresa_id = ?
            AND f.aviso_cobro AND f.estado = 'pagada' AND f.total > 0
            AND NOT EXISTS (SELECT 1 FROM fiscal.dte x
                             WHERE x.documento_id = f.id AND x.documento_tipo = ${SQL_DOC_TIPO('f')}
                               AND x.estado IN ('certificado', 'anulacion_pendiente', 'anulado'))
            AND NOT ${sqlNoFiscalVigente('f')}
            AND NOT EXISTS (SELECT 1 FROM ledger.castigos_facturas cf WHERE cf.factura_id = f.id)
            ${hasta ? `AND (u.cobrada_en AT TIME ZONE 'America/Guatemala')::date <= ?::date` : ''}
          ORDER BY u.cobrada_en, f.id`,
        hasta ? [empresaId, hasta] : [empresaId],
    )) as { rows: FilaPendiente[] }
    return rows
}

function diasEntre(desde: string, hasta: string): number {
    const a = Date.parse(`${desde}T00:00:00Z`)
    const b = Date.parse(`${hasta}T00:00:00Z`)
    return Math.max(0, Math.round((b - a) / 86_400_000))
}

export function tramoDe(dias: number): TramoAntiguedad {
    if (dias <= 7) return '0_7'
    if (dias <= 15) return '8_15'
    if (dias <= 30) return '16_30'
    return 'mas_30'
}

class Acumulador {
    cantidad = 0
    total: Dec = CERO
    iva: Dec = CERO
    sumar(f: FacturaPorCertificar) {
        this.cantidad += 1
        this.total = this.total.plus(f.total)
        this.iva = this.iva.plus(f.iva)
    }
    json(): Totales {
        return { cantidad: this.cantidad, total: aTexto(this.total), iva: aTexto(this.iva) }
    }
}

function porTramos(facturas: FacturaPorCertificar[]) {
    return TRAMOS_ANTIGUEDAD.map((tramo) => {
        const a = new Acumulador()
        for (const f of facturas) if (f.tramo === tramo) a.sumar(f)
        return { tramo, ...a.json() }
    })
}

/** Lee un parámetro entero de la empresa; si su paquete aún no lo trae o no tiene valor, null. */
async function parametroEntero(empresaId: number, clave: string, fecha: string): Promise<number | null> {
    try {
        const valor = await valorParametro<unknown>(empresaId, clave, fecha)
        const n = Number(valor)
        return valor === null || valor === undefined || !Number.isFinite(n) ? null : n
    } catch {
        return null
    }
}

/** Cuadre con 2.1.11 de la empresa (la regla de la revisión de cierre `iva_por_certificar`). */
export async function cuadrePorCertificar(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<CuadrePorCertificar> {
    const { rows } = (await cliente.rawQuery(
        `SELECT coalesce(sum(s.iva) FILTER (WHERE s.estado = 'pagada'), 0)::text AS cobrado,
                coalesce(sum(s.iva) FILTER (WHERE s.estado <> 'pagada'), 0)::text AS sin_pagar
           FROM (SELECT f.estado, ${SQL_IVA_2111('f')} AS iva
                   FROM billing.facturas f
                  WHERE f.empresa_id = ? AND f.aviso_cobro
                    AND NOT EXISTS (SELECT 1 FROM fiscal.dte d
                                     WHERE d.documento_tipo IN ('factura', 'nota_debito')
                                       AND d.documento_id = f.id AND d.estado = 'certificado')) s`,
        [empresaId],
    )) as { rows: Array<{ cobrado: string; sin_pagar: string }> }
    const saldo = (await cliente
        .from('ledger.movimientos as m')
        .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
        .join('ledger.cuentas as cu', 'cu.id', 'm.cuenta_id')
        .where('a.empresa_id', empresaId)
        .where('cu.codigo', IVA_POR_CERTIFICAR)
        .select(cliente.raw('coalesce(sum(m.haber - m.debe), 0)::text as saldo'))
        .first()) as { saldo: string }
    const cobrado = dec(rows[0]?.cobrado ?? '0')
    const sinPagar = dec(rows[0]?.sin_pagar ?? '0')
    const saldo2111 = dec(saldo.saldo)
    return {
        iva_cobrado_sin_certificar: aTexto(cobrado),
        iva_avisos_sin_pagar: aTexto(sinPagar),
        saldo_2111: aTexto(saldo2111),
        diferencia: aTexto(saldo2111.minus(cobrado).minus(sinPagar)),
    }
}

/** `GET /fel/pendientes`: lo cobrado sin certificar de una empresa, agrupado. */
export async function reportePorCertificar(
    empresaId: number,
    opciones: {
        agrupar?: AgrupacionPorCertificar
        hasta?: string | null
        cursor?: string | null
        limit?: number
        hoy?: string
    } = {},
): Promise<ReportePorCertificar> {
    const agrupar = opciones.agrupar ?? 'caja'
    const hoy = opciones.hoy ?? hoyGuatemala()
    const hasta = opciones.hasta ?? null
    const alerta =
        (await parametroEntero(empresaId, 'fel_certificar_alerta_dias', hoy)) ?? ALERTA_DIAS_FABRICA
    const plazo = await parametroEntero(empresaId, 'fel_certificar_plazo_dias', hoy)
    const mesActual = hoy.slice(0, 7)

    const filas = await pendientes(db.connection(), empresaId, hasta)
    const facturas: FacturaPorCertificar[] = filas.map((r) => {
        const dias = diasEntre(r.cobrada_dia, hoy)
        return {
            factura_id: Number(r.factura_id),
            tipo: r.tipo,
            periodo: r.periodo,
            cliente_id: Number(r.cliente_id),
            cliente_nombre: r.cliente_nombre,
            total: aTexto(r.total),
            iva: aTexto(r.iva),
            pago_id: Number(r.pago_id),
            cobrada_en: r.cobrada_en,
            dias,
            tramo: tramoDe(dias),
            en_alerta: dias >= alerta,
            mes_cerrado: r.cobrada_dia.slice(0, 7) < mesActual,
            caja_id: r.caja_id === null ? null : Number(r.caja_id),
            caja_nombre: r.caja_nombre,
            cajero_id: r.cajero_id === null ? null : Number(r.cajero_id),
            cajero_nombre: r.cajero_nombre,
            certificacion: r.certificacion,
            motivo: r.motivo,
            dte_estado: r.dte_estado,
            dte_error: r.dte_error,
        }
    })

    const total = new Acumulador()
    const enAlerta = new Acumulador()
    const mesCerrado = new Acumulador()
    for (const f of facturas) {
        total.sumar(f)
        if (f.en_alerta) enAlerta.sumar(f)
        if (f.mes_cerrado) mesCerrado.sumar(f)
    }
    const resumen: ResumenPorCertificar = {
        ...total.json(),
        tramos: porTramos(facturas),
        en_alerta: enAlerta.json(),
        mes_cerrado: mesCerrado.json(),
        mas_antigua: facturas[0]?.cobrada_en ?? null,
    }

    let cajas: GrupoCaja[] | null = null
    let cajeros: GrupoCajero[] | null = null
    let lista: FacturaPorCertificar[] | null = null
    let nextCursor: string | null = null
    if (agrupar === 'caja') {
        const grupos = new Map<string, FacturaPorCertificar[]>()
        for (const f of facturas) {
            const clave = String(f.caja_id)
            grupos.set(clave, [...(grupos.get(clave) ?? []), f])
        }
        cajas = [...grupos.values()]
            .map((fs) => {
                const a = new Acumulador()
                for (const f of fs) a.sumar(f)
                return {
                    caja_id: fs[0]!.caja_id,
                    caja_nombre: fs[0]!.caja_nombre,
                    ...a.json(),
                    mas_antigua: fs[0]!.cobrada_en,
                    tramos: porTramos(fs),
                }
            })
            .sort(
                (x, y) =>
                    dec(y.total).comparedTo(x.total) || x.mas_antigua.getTime() - y.mas_antigua.getTime(),
            )
    } else if (agrupar === 'cajero') {
        const grupos = new Map<string, FacturaPorCertificar[]>()
        for (const f of facturas) {
            const clave = String(f.cajero_id)
            grupos.set(clave, [...(grupos.get(clave) ?? []), f])
        }
        cajeros = [...grupos.values()]
            .map((fs) => {
                const a = new Acumulador()
                for (const f of fs) a.sumar(f)
                const omitidas = fs.filter((f) => f.certificacion === 'omitida')
                const motivos = new Map<string, number>()
                for (const f of omitidas) {
                    motivos.set(String(f.motivo), (motivos.get(String(f.motivo)) ?? 0) + 1)
                }
                return {
                    cajero_id: fs[0]!.cajero_id,
                    cajero_nombre: fs[0]!.cajero_nombre,
                    ...a.json(),
                    mas_antigua: fs[0]!.cobrada_en,
                    omitidas: omitidas.length,
                    motivos: [...motivos]
                        .map(([motivo, cantidad]) => ({
                            motivo: motivo === 'null' ? null : (motivo as MotivoNoCertificar),
                            cantidad,
                        }))
                        .sort(
                            (x, y) =>
                                y.cantidad - x.cantidad || String(x.motivo).localeCompare(String(y.motivo)),
                        ),
                }
            })
            .sort((x, y) => y.cantidad - x.cantidad || dec(y.total).comparedTo(x.total))
    } else {
        const limite = opciones.limit ?? 200
        const desde = opciones.cursor
            ? facturas.findIndex((f) => String(f.factura_id) === opciones.cursor) + 1
            : 0
        lista = facturas.slice(desde, desde + limite)
        nextCursor =
            desde + limite < facturas.length && lista.length > 0 ? String(lista.at(-1)!.factura_id) : null
    }

    return {
        empresa_id: empresaId,
        agrupar,
        hasta,
        alerta_dias: alerta,
        plazo_dias: plazo,
        resumen,
        cajas,
        cajeros,
        facturas: lista,
        nextCursor,
        cuadre: await cuadrePorCertificar(empresaId),
    }
}
