import db from '@adonisjs/lucid/services/db'
import { CERO, aTexto, dec, type Dec } from '#ledger/dinero'
import { hoyGuatemala } from '#ledger/fechas'
import { saldoSegunNaturaleza } from '#ledger/consultas'
import { resumenEmpresas } from '#billing/empresa'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'

/**
 * Balance de saldos y estado de resultados **por empresa** (multiempresa: cada NIT tiene su
 * libro). El catálogo de cuentas es común; los saldos salen de los asientos de cada empresa.
 *
 * Con varias empresas (consolidado, `?empresas=todas` con alcance global) la respuesta trae una
 * sección por empresa y `total`, la suma del grupo. Con una, una sola sección igual a `total`.
 */

interface FilaSaldo {
    empresa_id: number
    cuenta_id: number
    codigo: string
    nombre: string
    tipo: 'activo' | 'pasivo' | 'patrimonio' | 'ingreso' | 'gasto'
    naturaleza: 'deudora' | 'acreedora'
    interna: boolean
    debe: string
    haber: string
}

/** B11: nombre de la línea que agrupa las cuentas internas para quien no puede verlas. */
export const LINEA_INTERNA = 'Interno (restringido)'

/**
 * B11 (visibilidad): sin `contabilidad.ver_cuentas_internas`, las cuentas internas se juntan en una
 * línea por tipo («Interno (restringido)», `cuenta_id` 0, código del grupo): los totales no cambian.
 */
function agruparInternas(filas: FilaSaldo[], verInternas: boolean): FilaSaldo[] {
    if (verInternas) return filas
    return filas.map((f) =>
        f.interna
            ? {
                  ...f,
                  cuenta_id: f.tipo === 'ingreso' ? -1 : f.tipo === 'gasto' ? -2 : -3,
                  codigo: f.tipo === 'ingreso' ? '4.3' : f.tipo === 'gasto' ? '5.7' : '9',
                  nombre: LINEA_INTERNA,
              }
            : f,
    )
}

export interface LineaEstado {
    cuenta_id: number
    codigo: string
    nombre: string
    tipo: FilaSaldo['tipo']
    naturaleza: FilaSaldo['naturaleza']
    debe: string
    haber: string
    /** según la naturaleza: deudora (activo, gasto) o acreedora (pasivo, patrimonio, ingreso; al revés en las contracuentas) */
    saldo: string
}

export interface TotalesBalance {
    debe: string
    haber: string
    activo: string
    pasivo: string
    /** patrimonio (capital, reservas, resultados acumulados) */
    patrimonio: string
    ingresos: string
    gastos: string
    /** ingresos − gastos */
    resultado: string
    /** debe = haber y activo = pasivo + patrimonio + resultado */
    cuadra: boolean
    /**
     * Parte de `resultado` de años anteriores al de `hasta` sin cierre anual («Resultado de
     * ejercicios sin cerrar», §10.8); desaparece al cerrar el ejercicio
     */
    resultado_ejercicios_sin_cerrar?: string
    /** `resultado` del año de `hasta` (resultado − resultado_ejercicios_sin_cerrar) */
    resultado_ejercicio?: string
}

export interface TotalesResultados {
    ingresos: string
    gastos: string
    resultado: string
}

export interface SeccionEmpresa<T> {
    empresa_id: number | null
    nombre_comercial: string | null
    nit: string | null
    cuentas: LineaEstado[]
    totales: T
}

async function saldosPorCuenta(
    empresas: number[] | null,
    rango: { desde?: string; hasta: string },
    tipos?: Array<FilaSaldo['tipo']>,
    sinCierreAnual = false,
): Promise<FilaSaldo[]> {
    return (
        (await db
            .from('ledger.movimientos as m')
            .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
            .join('ledger.cuentas as c', 'c.id', 'm.cuenta_id')
            .where('a.fecha', '<=', rango.hasta)
            .if(rango.desde, (q) => q.where('a.fecha', '>=', rango.desde!))
            // la partida de cierre (y su reverso): los asientos `cierre_anual` que tocan 3.3.03; la
            // provisión del ISR, que también es del cierre, sí es gasto del año
            .if(sinCierreAnual, (q) =>
                q.whereNot((w) =>
                    w
                        .where('a.origen_tipo', 'cierre_anual')
                        .whereExists((x) =>
                            x
                                .from('ledger.movimientos as mx')
                                .join('ledger.cuentas as cx', 'cx.id', 'mx.cuenta_id')
                                .whereRaw('mx.asiento_id = a.id')
                                .where('cx.codigo', CUENTAS_GT.PERDIDAS_GANANCIAS),
                        ),
                ),
            )
            .if(empresas !== null, (q) => q.whereIn('a.empresa_id', empresas!))
            .if(tipos, (q) => q.whereIn('c.tipo', tipos!))
            .groupBy('a.empresa_id', 'c.id', 'c.codigo', 'c.nombre', 'c.tipo', 'c.naturaleza', 'c.interna')
            .orderBy([
                { column: 'a.empresa_id', order: 'asc' },
                { column: 'c.codigo', order: 'asc' },
            ])
            .select(
                'a.empresa_id',
                'c.id as cuenta_id',
                'c.codigo',
                'c.nombre',
                'c.tipo',
                'c.naturaleza',
                'c.interna',
                db.raw('sum(m.debe)::text as debe'),
                db.raw('sum(m.haber)::text as haber'),
            )) as FilaSaldo[]
    )
}

function lineas(filas: FilaSaldo[]): LineaEstado[] {
    const porCuenta = new Map<number, { fila: FilaSaldo; debe: Dec; haber: Dec }>()
    for (const fila of filas) {
        const actual = porCuenta.get(fila.cuenta_id) ?? { fila, debe: CERO, haber: CERO }
        actual.debe = actual.debe.plus(dec(fila.debe))
        actual.haber = actual.haber.plus(dec(fila.haber))
        porCuenta.set(fila.cuenta_id, actual)
    }
    return [...porCuenta.values()]
        .sort((a, b) => a.fila.codigo.localeCompare(b.fila.codigo))
        .map(({ fila, debe, haber }) => ({
            cuenta_id: Number(fila.cuenta_id),
            codigo: fila.codigo,
            nombre: fila.nombre,
            tipo: fila.tipo,
            naturaleza: fila.naturaleza,
            debe: aTexto(debe),
            haber: aTexto(haber),
            saldo: aTexto(saldoSegunNaturaleza(fila.naturaleza, debe, haber)),
        }))
}

/**
 * Total de un tipo en su lado normal (deudor en activo y gasto, acreedor en los demás). Las
 * contracuentas restan: la depreciación acumulada baja el activo, los ingresos diferidos bajan los
 * ingresos.
 */
function sumaPorTipo(cuentas: LineaEstado[], tipo: FilaSaldo['tipo']): Dec {
    const deudor = tipo === 'activo' || tipo === 'gasto'
    return cuentas
        .filter((c) => c.tipo === tipo)
        .reduce((suma, c) => {
            const neto = dec(c.debe).minus(dec(c.haber))
            return suma.plus(deudor ? neto : neto.negated())
        }, CERO)
}

function totalesBalance(cuentas: LineaEstado[]): TotalesBalance {
    const debe = cuentas.reduce((s, c) => s.plus(dec(c.debe)), CERO)
    const haber = cuentas.reduce((s, c) => s.plus(dec(c.haber)), CERO)
    const activo = sumaPorTipo(cuentas, 'activo')
    const pasivo = sumaPorTipo(cuentas, 'pasivo')
    const patrimonio = sumaPorTipo(cuentas, 'patrimonio')
    const ingresos = sumaPorTipo(cuentas, 'ingreso')
    const gastos = sumaPorTipo(cuentas, 'gasto')
    const resultado = ingresos.minus(gastos)
    return {
        debe: aTexto(debe),
        haber: aTexto(haber),
        activo: aTexto(activo),
        pasivo: aTexto(pasivo),
        patrimonio: aTexto(patrimonio),
        ingresos: aTexto(ingresos),
        gastos: aTexto(gastos),
        resultado: aTexto(resultado),
        cuadra: debe.equals(haber) && activo.equals(pasivo.plus(patrimonio).plus(resultado)),
    }
}

function totalesResultados(cuentas: LineaEstado[]): TotalesResultados {
    const ingresos = sumaPorTipo(cuentas, 'ingreso')
    const gastos = sumaPorTipo(cuentas, 'gasto')
    return { ingresos: aTexto(ingresos), gastos: aTexto(gastos), resultado: aTexto(ingresos.minus(gastos)) }
}

async function secciones<T>(
    empresas: number[] | null,
    filas: FilaSaldo[],
    totales: (cuentas: LineaEstado[]) => T,
): Promise<{ empresas: Array<SeccionEmpresa<T>>; total: { cuentas: LineaEstado[]; totales: T } }> {
    const ids = [...new Set([...(empresas ?? []), ...filas.map((f) => Number(f.empresa_id))])].sort(
        (a, b) => a - b,
    )
    const datos = await resumenEmpresas(ids)
    const porEmpresa = ids.map((id) => {
        const cuentas = lineas(filas.filter((f) => Number(f.empresa_id) === id))
        const empresa = datos.get(id)
        return {
            empresa_id: id,
            nombre_comercial: empresa?.nombre_comercial ?? null,
            nit: empresa?.nit ?? null,
            cuentas,
            totales: totales(cuentas),
        }
    })
    const cuentas = lineas(filas)
    return { empresas: porEmpresa, total: { cuentas, totales: totales(cuentas) } }
}

/**
 * Balance de saldos al `hasta` (por defecto hoy): saldo de cada cuenta con movimiento. Los totales
 * separan el resultado de años anteriores sin cierre anual (§10.8) del resultado del año.
 */
export async function balanceSaldos(
    filtros: { hasta?: string },
    empresas: number[] | null,
    verInternas = true,
) {
    const hasta = filtros.hasta ?? hoyGuatemala()
    const filas = agruparInternas(await saldosPorCuenta(empresas, { hasta }), verInternas)
    const inicioAnio = `${hasta.slice(0, 4)}-01-01`
    const previas =
        filas.length > 0
            ? await saldosPorCuenta(empresas, { hasta: diaAnterior(inicioAnio) }, ['ingreso', 'gasto'])
            : []
    const conSinCerrar = (cuentasPrevias: FilaSaldo[]) => (cuentas: LineaEstado[]) => {
        const totales = totalesBalance(cuentas)
        const anteriores = totalesResultados(lineas(cuentasPrevias)).resultado
        return {
            ...totales,
            resultado_ejercicios_sin_cerrar: anteriores,
            resultado_ejercicio: aTexto(dec(totales.resultado).minus(dec(anteriores))),
        }
    }
    const armado = await secciones(empresas, filas, totalesBalance)
    return {
        hasta,
        consolidado: empresas === null,
        empresas: armado.empresas.map((e) => ({
            ...e,
            totales: conSinCerrar(previas.filter((f) => Number(f.empresa_id) === e.empresa_id))(e.cuentas),
        })),
        total: { ...armado.total, totales: conSinCerrar(previas)(armado.total.cuentas) },
    }
}

function diaAnterior(fecha: string): string {
    const d = new Date(`${fecha}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 1)
    return d.toISOString().slice(0, 10)
}

/**
 * Estado de resultados del rango: ingresos y gastos por cuenta y el resultado. Sin la partida de
 * cierre anual (cancelación contra 3.3.03) ni su reverso (§10.8): el año cerrado muestra su
 * resultado, no ceros. La provisión del ISR del cierre sí aparece (es gasto del año).
 */
export async function estadoResultados(
    filtros: { desde?: string; hasta?: string; agrupar?: 'mes' },
    empresas: number[] | null,
    verInternas = true,
) {
    const hasta = filtros.hasta ?? hoyGuatemala()
    const porMes = filtros.agrupar === 'mes'
    const desde = filtros.desde ?? (porMes ? primerDiaHace(hasta, 11) : `${hasta.slice(0, 7)}-01`)
    const filas = agruparInternas(
        await saldosPorCuenta(empresas, { desde, hasta }, ['ingreso', 'gasto'], true),
        verInternas,
    )
    const armado = await secciones(empresas, filas, totalesResultados)
    if (!porMes) return { desde, hasta, consolidado: empresas === null, ...armado }
    const mensual = await resultadosPorMes(empresas, desde, hasta)
    const meses = mesesDelRango(desde, hasta)
    const serie = (empresaId: number | null): MesResultados[] =>
        meses.map((periodo) => {
            let ingresos = CERO
            let gastos = CERO
            for (const f of mensual) {
                if (f.periodo !== periodo) continue
                if (empresaId !== null && Number(f.empresa_id) !== empresaId) continue
                ingresos = ingresos.plus(dec(f.ingresos))
                gastos = gastos.plus(dec(f.gastos))
            }
            return {
                periodo,
                ingresos: aTexto(ingresos),
                gastos: aTexto(gastos),
                resultado: aTexto(ingresos.minus(gastos)),
            }
        })
    return {
        desde,
        hasta,
        consolidado: empresas === null,
        agrupar: 'mes' as const,
        empresas: armado.empresas.map((e) => ({ ...e, meses: serie(e.empresa_id) })),
        total: { ...armado.total, meses: serie(null) },
    }
}

export interface MesResultados {
    /** YYYY-MM */
    periodo: string
    ingresos: string
    gastos: string
    resultado: string
}

/** Día 1 del mes que está `meses` antes del de `fecha` (YYYY-MM-DD). */
function primerDiaHace(fecha: string, meses: number): string {
    const anio = Number.parseInt(fecha.slice(0, 4), 10)
    const mes = Number.parseInt(fecha.slice(5, 7), 10)
    const d = new Date(Date.UTC(anio, mes - 1 - meses, 1))
    return d.toISOString().slice(0, 10)
}

/** Meses (YYYY-MM) de `desde` a `hasta`, ambos incluidos. */
function mesesDelRango(desde: string, hasta: string): string[] {
    const salida: string[] = []
    const fin = hasta.slice(0, 7)
    const anio = Number.parseInt(desde.slice(0, 4), 10)
    const mes = Number.parseInt(desde.slice(5, 7), 10)
    for (let i = 0; ; i++) {
        const periodo = new Date(Date.UTC(anio, mes - 1 + i, 1)).toISOString().slice(0, 7)
        if (periodo > fin) break
        salida.push(periodo)
    }
    return salida
}

/**
 * Ingresos y gastos por empresa y mes del rango, con el mismo criterio que `estadoResultados`
 * (`sumaPorTipo`: ingreso = haber − debe, gasto = debe − haber; sin la partida de cierre anual).
 * Las cuentas internas no cambian los totales, así que aquí no se agrupan.
 */
async function resultadosPorMes(
    empresas: number[] | null,
    desde: string,
    hasta: string,
): Promise<Array<{ empresa_id: number; periodo: string; ingresos: string; gastos: string }>> {
    const { rows } = (await db.rawQuery(
        `SELECT a.empresa_id, to_char(a.fecha, 'YYYY-MM') AS periodo,
                coalesce(sum(m.haber - m.debe) FILTER (WHERE c.tipo = 'ingreso'), 0)::text AS ingresos,
                coalesce(sum(m.debe - m.haber) FILTER (WHERE c.tipo = 'gasto'), 0)::text AS gastos
           FROM ledger.movimientos m
           JOIN ledger.asientos a ON a.id = m.asiento_id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE a.fecha BETWEEN ?::date AND ?::date
            AND c.tipo IN ('ingreso', 'gasto')
            AND (?::bigint[] IS NULL OR a.empresa_id = ANY(?::bigint[]))
            AND NOT (a.origen_tipo = 'cierre_anual' AND EXISTS (
                SELECT 1 FROM ledger.movimientos mx JOIN ledger.cuentas cx ON cx.id = mx.cuenta_id
                 WHERE mx.asiento_id = a.id AND cx.codigo = ?))
          GROUP BY a.empresa_id, 2`,
        [desde, hasta, empresas, empresas, CUENTAS_GT.PERDIDAS_GANANCIAS],
    )) as { rows: Array<{ empresa_id: number; periodo: string; ingresos: string; gastos: string }> }
    return rows
}
