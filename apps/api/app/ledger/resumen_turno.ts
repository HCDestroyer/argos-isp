import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { Problema, ValidacionFallida } from '#shared/errores'
import { CERO, aTexto, dec, tieneCentavosExactos, type Dec } from '#ledger/dinero'
import { sqlNoFiscalVigente } from '#billing/recibos'

/**
 * Resumen de un turno de caja (rediseño del panel, `a4.md` fila del 21 nov: menú de la caja en la
 * barra superior y cierre). Una sola regla para lo que «debe haber» en efectivo, la misma que usa
 * `cajas.cerrar` para su `esperado`:
 *
 * `esperado = fondo_inicial + Σ ingresos en efectivo − Σ retiros de efectivo`, donde
 *
 * - **ingresos**: los cobros vigentes del turno en efectivo (método `caja`, `monto − retenido`; las
 *   constancias de retención no son efectivo, fase 5);
 * - **retiros**: egresos en efectivo vigentes del turno (`egresos.registrar`), depósitos al banco del
 *   turno (`cajas.depositar`) y pagos a proveedores en efectivo vigentes del turno (`compras.pagar`).
 *
 * Los cobros por otros medios (transferencia, depósito, pasarela…) no son efectivo de la caja: salen en
 * `otros_medios` para el menú, y son los que registró quien abrió el turno, en la misma empresa, entre
 * la apertura y el cierre (o ahora, si sigue abierto).
 */

export interface Conteo {
    cantidad: number
    monto: string
}

export interface CobroPorMetodo extends Conteo {
    metodo: string
}

export interface ResumenTurno {
    caja_id: number
    caja_nombre: string
    empresa_id: number
    turno_id: number
    abierto_en: Date
    abierto_por: number | null
    abierto_por_nombre: string | null
    /** null mientras está abierto */
    cerrado_en: Date | null
    /** lo contado al abrir */
    fondo_inicial: string
    /** lo que debía haber al abrir (null en turnos de antes de B1) */
    fondo_esperado: string | null
    /** apertura (16 dic): contado − esperado al abrir; no se carga a nadie */
    diferencia_apertura: string | null
    motivo_apertura: string | null
    nota_apertura: string | null
    denominaciones_apertura: Array<{ valor: string; cantidad: number }> | null
    /**
     * De dónde salió `fondo_esperado` (pedido de A4, 17 dic): lo que dejó el turno anterior de la caja o,
     * en su primer turno, el fondo fijo (la regla de `fondoParaAbrir`). null sin `fondo_esperado`.
     */
    origen_apertura: 'turno_anterior' | 'fondo_fijo' | null
    /** el turno cerrado que dejó ese fondo (null con `fondo_fijo` o sin `fondo_esperado`) */
    turno_anterior_id: number | null
    /** todos los cobros vigentes del turno (efectivo y otros medios), por método */
    cobros: Conteo & { por_metodo: CobroPorMetodo[] }
    /** cobros en efectivo: `monto − retenido` */
    efectivo_cobrado: Conteo
    /** cobros por otros medios del cajero en el turno (no entran a la caja) */
    otros_medios: Conteo
    /** efectivo que entró a la caja (sin el fondo): hoy, los cobros en efectivo */
    ingresos: Conteo & { cobros_efectivo: Conteo }
    /** efectivo que salió de la caja */
    retiros: Conteo & { egresos: Conteo; depositos: Conteo; pagos_proveedores: Conteo }
    /** lo que debe haber en efectivo: fondo + ingresos − retiros */
    esperado: string
    /**
     * Certificación al cobrar (`contratos/certificacion-en-caja.md` C3): facturas que cubrieron los
     * cobros del turno (efectivo y otros medios), certificadas (con DTE certificado) y sin certificar,
     * con el total de esas facturas. No detienen el cierre: lo que falta queda en Fiscal › Por
     * certificar. null en una caja sin factura o con la FEL de la empresa desactivada.
     */
    facturas: { certificadas: Conteo; sin_certificar: Conteo } | null
}

interface FilaConteo {
    cantidad: string | number
    monto: string | null
}

function conteo(fila: FilaConteo | undefined | null): Conteo {
    return { cantidad: Number(fila?.cantidad ?? 0), monto: aTexto(dec(fila?.monto ?? '0')) }
}

function sumarConteos(...partes: Conteo[]): Conteo {
    let monto: Dec = CERO
    let cantidad = 0
    for (const p of partes) {
        monto = monto.plus(dec(p.monto))
        cantidad += p.cantidad
    }
    return { cantidad, monto: aTexto(monto) }
}

export class SinTurnoAbierto extends Problema {
    constructor(cajaId: number | null) {
        super(
            404,
            'sin_turno_abierto',
            'Sin turno abierto',
            cajaId === null
                ? 'No tienes una caja con turno abierto'
                : `La caja ${cajaId} no tiene turno abierto`,
        )
    }
}

/** Resumen de un turno (abierto o cerrado). */
export async function resumenDeTurno(
    turnoId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ResumenTurno> {
    const turno = (await cliente
        .from('ledger.cajas_turnos as t')
        .join('ledger.cajas as c', 'c.id', 't.caja_id')
        .where('t.id', turnoId)
        .select(
            't.id',
            't.caja_id',
            'c.nombre as caja_nombre',
            'c.empresa_id',
            't.abierto_en',
            't.abierto_por',
            cliente.raw(
                '(select u.nombre from core.usuarios u where u.id = t.abierto_por) as abierto_por_nombre',
            ),
            't.cerrado_en',
            't.fondo_inicial',
            't.fondo_esperado',
            't.motivo_apertura',
            't.nota_apertura',
            't.denominaciones_apertura',
            // el turno que dejó el fondo: el último cerrado de la caja antes de este (uno abierto a la vez)
            cliente.raw(
                `(SELECT a.id FROM ledger.cajas_turnos a WHERE a.caja_id = t.caja_id AND a.id < t.id
                    AND a.cerrado_en IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS turno_anterior_id`,
            ),
        )
        .first()) as {
        id: number
        caja_id: number
        caja_nombre: string
        empresa_id: number
        abierto_en: Date
        abierto_por: number | null
        abierto_por_nombre: string | null
        cerrado_en: Date | null
        fondo_inicial: string
        fondo_esperado: string | null
        motivo_apertura: string | null
        nota_apertura: string | null
        denominaciones_apertura: Array<{ valor: string; cantidad: number }> | null
        turno_anterior_id: number | string | null
    } | null
    if (!turno) throw new Problema(404, 'no_encontrado', 'No encontrado', `El turno ${turnoId} no existe`)

    const efectivo = (await cliente
        .from('billing.pagos')
        .where('turno_id', turno.id)
        .whereNot('estado', 'anulado')
        .select(cliente.raw('count(*) as cantidad'), cliente.raw('sum(monto - retenido)::text as monto'))
        .first()) as FilaConteo
    // otros medios: lo que registró el cajero del turno mientras estuvo abierto, en la empresa de la caja
    const otros = turno.abierto_por
        ? ((await cliente
              .from('billing.pagos')
              .whereNull('turno_id')
              .whereNot('metodo', 'caja')
              .where('estado', 'registrado')
              .where('historico', false)
              .where('empresa_id', turno.empresa_id)
              .where('registrado_por', turno.abierto_por)
              .where('created_at', '>=', turno.abierto_en)
              .if(turno.cerrado_en !== null, (q) => q.where('created_at', '<=', turno.cerrado_en!))
              .groupBy('metodo')
              .orderBy('metodo')
              .select(
                  'metodo',
                  cliente.raw('count(*) as cantidad'),
                  cliente.raw('sum(monto)::text as monto'),
              )) as Array<FilaConteo & { metodo: string }>)
        : []
    const egresos = (await cliente
        .from('ledger.egresos as e')
        .where('e.turno_id', turno.id)
        .whereNotExists((q) => q.from('ledger.egresos_anulaciones as an').whereRaw('an.egreso_id = e.id'))
        .select(cliente.raw('count(*) as cantidad'), cliente.raw('sum(e.monto)::text as monto'))
        .first()) as FilaConteo
    // B5: un depósito anulado devuelve su efectivo al turno
    const depositos = (await cliente
        .from('ledger.depositos as d')
        .where('d.turno_id', turno.id)
        .whereNotExists((q) => q.from('ledger.depositos_anulaciones as xa').whereRaw('xa.deposito_id = d.id'))
        .select(cliente.raw('count(*) as cantidad'), cliente.raw('sum(d.monto)::text as monto'))
        .first()) as FilaConteo
    // pagos y anticipos (B8) a proveedores vigentes que salieron del turno
    const proveedores = (
        (await cliente.rawQuery(
            `SELECT count(*) AS cantidad, sum(monto)::text AS monto FROM (
                 SELECT pp.monto FROM ledger.pagos_proveedores pp
                  WHERE pp.turno_id = ?
                    AND NOT EXISTS (SELECT 1 FROM ledger.pagos_proveedores_anulaciones x WHERE x.pago_id = pp.id)
                 UNION ALL
                 SELECT ap.monto FROM ledger.anticipos_proveedores ap
                  WHERE ap.turno_id = ?
                    AND NOT EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_anulaciones x WHERE x.anticipo_id = ap.id)
             ) s`,
            [turno.id, turno.id],
        )) as { rows: FilaConteo[] }
    ).rows[0]!

    const facturas = await facturasDelTurno(cliente, turno)

    const efectivoCobrado = conteo(efectivo)
    const porMetodo: CobroPorMetodo[] = []
    if (efectivoCobrado.cantidad > 0) porMetodo.push({ metodo: 'caja', ...efectivoCobrado })
    for (const fila of otros) porMetodo.push({ metodo: fila.metodo, ...conteo(fila) })
    const otrosMedios = sumarConteos(...otros.map(conteo))
    const retirosEgresos = conteo(egresos)
    const retirosDepositos = conteo(depositos)
    const retirosProveedores = conteo(proveedores)
    const retiros = sumarConteos(retirosEgresos, retirosDepositos, retirosProveedores)
    const ingresos = sumarConteos(efectivoCobrado)
    const esperado = dec(turno.fondo_inicial).plus(ingresos.monto).minus(retiros.monto)

    return {
        caja_id: Number(turno.caja_id),
        caja_nombre: turno.caja_nombre,
        empresa_id: Number(turno.empresa_id),
        turno_id: Number(turno.id),
        abierto_en: turno.abierto_en,
        abierto_por: turno.abierto_por === null ? null : Number(turno.abierto_por),
        abierto_por_nombre: turno.abierto_por_nombre,
        cerrado_en: turno.cerrado_en,
        fondo_inicial: aTexto(turno.fondo_inicial),
        fondo_esperado: turno.fondo_esperado === null ? null : aTexto(turno.fondo_esperado),
        diferencia_apertura:
            turno.fondo_esperado === null
                ? null
                : aTexto(dec(turno.fondo_inicial).minus(turno.fondo_esperado)),
        motivo_apertura: turno.motivo_apertura,
        nota_apertura: turno.nota_apertura,
        denominaciones_apertura: turno.denominaciones_apertura,
        origen_apertura:
            turno.fondo_esperado === null
                ? null
                : turno.turno_anterior_id === null
                  ? 'fondo_fijo'
                  : 'turno_anterior',
        turno_anterior_id:
            turno.fondo_esperado === null || turno.turno_anterior_id === null
                ? null
                : Number(turno.turno_anterior_id),
        cobros: { ...sumarConteos(efectivoCobrado, otrosMedios), por_metodo: porMetodo },
        efectivo_cobrado: efectivoCobrado,
        otros_medios: otrosMedios,
        ingresos: { ...ingresos, cobros_efectivo: efectivoCobrado },
        retiros: {
            ...retiros,
            egresos: retirosEgresos,
            depositos: retirosDepositos,
            pagos_proveedores: retirosProveedores,
        },
        esperado: aTexto(esperado),
        facturas,
    }
}

/** Facturas certificadas y sin certificar de los cobros del turno (null sin FEL o caja sin factura). */
async function facturasDelTurno(
    cliente: QueryClientContract,
    turno: {
        id: number
        caja_id: number
        empresa_id: number
        abierto_por: number | null
        abierto_en: Date
        cerrado_en: Date | null
    },
): Promise<{ certificadas: Conteo; sin_certificar: Conteo } | null> {
    const { rows: config } = (await cliente.rawQuery(
        `SELECT k.fiscal, coalesce(fc.modo, 'desactivada') AS modo
           FROM ledger.cajas k LEFT JOIN fiscal.fel_configuracion fc ON fc.empresa_id = k.empresa_id
          WHERE k.id = ?`,
        [turno.caja_id],
    )) as { rows: Array<{ fiscal: boolean; modo: string }> }
    if (!config[0]?.fiscal || config[0].modo === 'desactivada') return null
    const { rows } = (await cliente.rawQuery(
        `WITH pagos AS (
             SELECT p.id FROM billing.pagos p WHERE p.turno_id = ? AND p.estado <> 'anulado'
             ${
                 turno.abierto_por === null
                     ? ''
                     : `UNION
             SELECT p.id FROM billing.pagos p
              WHERE p.turno_id IS NULL AND p.metodo <> 'caja'
                AND p.estado = 'registrado' AND p.historico = false AND p.empresa_id = ?
                AND p.registrado_por = ? AND p.created_at >= ?
                ${turno.cerrado_en === null ? '' : 'AND p.created_at <= ?'}`
             }
         ), facturas AS (
             SELECT DISTINCT f.id, f.total,
                    EXISTS (SELECT 1 FROM fiscal.dte d
                             WHERE d.documento_id = f.id
                               AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                               AND d.estado IN ('certificado', 'anulacion_pendiente', 'anulado')) AS certificada
               FROM billing.pagos_aplicaciones pa
               JOIN pagos ON pagos.id = pa.pago_id
               JOIN billing.facturas f ON f.id = pa.factura_id
              WHERE pa.monto > 0 AND f.total > 0 AND f.estado <> 'anulada'
                AND NOT ${sqlNoFiscalVigente('f')}
         )
         SELECT certificada, count(*) AS cantidad, sum(total)::text AS monto FROM facturas GROUP BY certificada`,
        [
            turno.id,
            ...(turno.abierto_por === null
                ? []
                : [
                      turno.empresa_id,
                      turno.abierto_por,
                      turno.abierto_en,
                      ...(turno.cerrado_en === null ? [] : [turno.cerrado_en]),
                  ]),
        ],
    )) as { rows: Array<FilaConteo & { certificada: boolean }> }
    return {
        certificadas: conteo(rows.find((r) => r.certificada)),
        sin_certificar: conteo(rows.find((r) => !r.certificada)),
    }
}

/** Resumen del turno abierto de una caja; 404 `sin_turno_abierto` si no tiene. */
export async function resumenTurnoAbierto(
    cajaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ResumenTurno> {
    const turno = await cliente
        .from('ledger.cajas_turnos')
        .where('caja_id', cajaId)
        .whereNull('cerrado_en')
        .select('id')
        .first()
    if (!turno) throw new SinTurnoAbierto(cajaId)
    return resumenDeTurno(Number(turno.id), cliente)
}

/**
 * Lo que debe haber en efectivo en el turno (la regla de arriba), dentro de la transacción del cierre.
 */
export async function esperadoDelTurno(cliente: QueryClientContract, turnoId: number): Promise<Dec> {
    const resumen = await resumenDeTurno(turnoId, cliente)
    return dec(resumen.esperado)
}

/*
|--------------------------------------------------------------------------
| Denominaciones (cierre)
|--------------------------------------------------------------------------
*/

/** Billetes y monedas de quetzal, de mayor a menor (los mismos del panel, `apps/web/app/utils/caja.ts`). */
export const DENOMINACIONES = [
    '200',
    '100',
    '50',
    '20',
    '10',
    '5',
    '1',
    '0.50',
    '0.25',
    '0.10',
    '0.05',
    '0.01',
] as const

export type Denominacion = (typeof DENOMINACIONES)[number]

export interface LineaDenominacion {
    valor: Denominacion
    cantidad: number
}

/** Total de un conteo por denominaciones. */
export function totalDenominaciones(lineas: readonly LineaDenominacion[]): Dec {
    let total: Dec = CERO
    for (const l of lineas) total = total.plus(dec(l.valor).times(l.cantidad))
    return total
}

/**
 * Contado de un conteo de caja (cierre y, desde el 16 dic, apertura): el total escrito, la suma de las
 * denominaciones, o los dos si coinciden (422 rule `denominaciones`). Denominación inválida o repetida:
 * 422 en `denominaciones.N.valor`. Sin ninguno de los dos devuelve null (cada acción decide).
 */
export function contadoDelConteo(
    total: string | null | undefined,
    lineas: readonly LineaDenominacion[] | null | undefined,
    campoTotal: string,
): Dec | null {
    const filas = lineas ?? []
    const vistas = new Set<string>()
    for (const [i, l] of filas.entries()) {
        if (!(DENOMINACIONES as readonly string[]).includes(l.valor)) {
            throw new ValidacionFallida([
                {
                    field: `denominaciones.${i}.valor`,
                    message: `Denominación inválida (${DENOMINACIONES.join(', ')})`,
                    rule: 'enum',
                },
            ])
        }
        if (vistas.has(l.valor)) {
            throw new ValidacionFallida([
                { field: `denominaciones.${i}.valor`, message: 'Denominación repetida', rule: 'distinct' },
            ])
        }
        vistas.add(l.valor)
    }
    const suma = filas.length > 0 ? totalDenominaciones(filas) : null
    if (total === undefined || total === null || total === '') return suma
    const contado = dec(total)
    if (contado.isNegative() || !tieneCentavosExactos(contado)) {
        throw new ValidacionFallida([
            { field: campoTotal, message: 'Monto inválido (≥ 0, 2 decimales)', rule: 'monto' },
        ])
    }
    if (suma && !suma.eq(contado)) {
        throw new ValidacionFallida([
            {
                field: campoTotal,
                message: `El contado (Q${aTexto(contado)}) no es la suma de las denominaciones (Q${aTexto(suma)})`,
                rule: 'denominaciones',
            },
        ])
    }
    return contado
}

/** Conteo para guardar: sin líneas en cero, de mayor a menor. */
export function ordenarDenominaciones(lineas: readonly LineaDenominacion[]): LineaDenominacion[] {
    return [...lineas]
        .filter((l) => l.cantidad > 0)
        .sort((a, b) => DENOMINACIONES.indexOf(a.valor) - DENOMINACIONES.indexOf(b.valor))
        .map((l) => ({ valor: l.valor, cantidad: l.cantidad }))
}
