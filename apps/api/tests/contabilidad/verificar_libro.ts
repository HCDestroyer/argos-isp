import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { CUENTAS } from '#ledger/plan_cuentas'
import { CERO, dec, type Dec } from '#ledger/dinero'
import { saldoClientePorEmpresa } from '#ledger/consultas'
import { saldoAnticipos } from '#billing/cobros'
import { balanceSaldos, estadoResultados } from '#ledger/estados_financieros'
import { resumenDelMes } from '#ledger/cierres'
import { carteraVencida } from '#billing/reportes/reportes'
import { verificarCadena } from '#ledger/sellos'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { construirLibro, esLibroEmitible } from '#fiscal/libros_legales'
import { sinIvaPorRegimen } from '#billing/regimen'
import { resultadosDelRango } from '#fiscal/declaraciones_renta'
import { existenciasDelKardex, valorKardex } from '#inventario/kardex'

/**
 * Auditor contable · `verificarLibro(empresaId?)`.
 *
 * Revisa los invariantes contables de todo el sistema sobre lo que hay en la base (no sobre lo que
 * una prueba cree que hizo). La puede llamar cualquier prueba después de armar su escenario con las
 * acciones de dominio:
 *
 * ```ts
 * await afirmarLibro(assert, empresaId)          // falla con la lista de violaciones
 * const violaciones = await verificarLibro(id)   // o revisarlas a mano
 * ```
 *
 * Alcance:
 *  - Los invariantes estructurales del libro (cuadre por asiento, por empresa y por mes; nada de
 *    mezclar empresas; reversos espejo) corren siempre sobre las empresas pedidas.
 *  - Los invariantes que comparan el libro contra los documentos (CxC = facturas pendientes,
 *    anticipos = excedentes, cajas y bancos = pagos) suponen que los documentos se crearon con las
 *    acciones. Algunas pruebas de otros módulos insertan facturas directo (fixtures sin asiento):
 *    por eso conviene acotar con `empresaId` (una empresa creada por la prueba) o con
 *    `opciones.clientes`. Sin argumentos revisa todas las empresas: es lo correcto en una base
 *    armada solo con acciones (`pnpm demo:datos`, laboratorio).
 *
 * Cada violación lleva el nombre del invariante (el número es el del encargo del auditor) y las
 * filas que no cuadran, para que el mensaje de la prueba diga exactamente qué cifra está mal.
 */

export interface Violacion {
    invariante: string
    detalle: unknown
}

export interface OpcionesVerificacion {
    /** solo estos clientes en los invariantes por cliente (CxC, anticipos, facturas) */
    clientes?: number[]
    /** omite las comparaciones con funciones del producto (más lentas): balance y saldos */
    sinFuncionesProducto?: boolean
    /** también los invariantes de `HALLAZGOS_ABIERTOS` (los usa la prueba `.fails` de cada hallazgo) */
    incluirHallazgosAbiertos?: boolean
    /** leer con esta conexión (una transacción de la prueba que aún no se confirma) */
    cliente?: QueryClientContract
    /**
     * B1 (§5.7): exige que todo turno haya abierto con su fondo esperado (lo que quedó del turno
     * anterior o el fondo fijo). El producto todavía acepta un `fondo_inicial` distinto (clientes de
     * antes de B1) y las ayudas de las suites viejas abren con un fondo libre; las pruebas del camino
     * de B1 lo activan.
     */
    exigirFondoEsperado?: boolean
}

/**
 * Invariantes cuyo hallazgo está abierto: el producto los rompe en escenarios normales (también en
 * las pruebas de A3), así que por defecto no se revisan y su prueba `.fails` en
 * `hallazgos_fase3.spec.ts` los mantiene a la vista. Cuando A3 arregle el hallazgo, se quita de
 * aquí (y la prueba deja de ser `.fails`): desde ese día los revisa toda prueba que llame
 * `verificarLibro`.
 */
export const HALLAZGOS_ABIERTOS: Record<string, string> = {}

type Fila = Record<string, unknown>

/** Fragmento SQL `col IN (…)` con ids numéricos validados (null = sin filtro). */
function en(columna: string, ids: number[] | null | undefined): string {
    if (ids === null || ids === undefined) return 'true'
    if (ids.length === 0) return 'false'
    for (const id of ids) {
        if (!Number.isSafeInteger(id)) throw new Error(`id inválido en el filtro: ${id}`)
    }
    return `${columna} IN (${ids.join(',')})`
}

/** Conexión de lectura de `verificarLibro` (la de una transacción de prueba, o la global). */
let clienteLectura: QueryClientContract | null = null

async function filas(sql: string): Promise<Fila[]> {
    const resultado = await (clienteLectura ?? db).rawQuery(sql)
    return resultado.rows as Fila[]
}

/**
 * Fragmento SQL "la nota `alias` está anulada" (`billing.notas_credito_anulaciones`, desvío (a) de
 * §17 aprobado por el líder: nota cuya NCRE la SAT rechazó en definitivo). `false` mientras la tabla
 * no exista en la base.
 */
async function notaAnuladaSql(): Promise<(alias: string) => string> {
    const [fila] = await filas(
        `SELECT to_regclass('billing.notas_credito_anulaciones') IS NOT NULL AS existe`,
    )
    if (!fila?.existe) return () => 'false'
    return (alias) =>
        `EXISTS (SELECT 1 FROM billing.notas_credito_anulaciones xa WHERE xa.nota_id = ${alias}.id)`
}

const CXC = CUENTAS.CXC_CLIENTES
const ANTICIPOS = CUENTAS.ANTICIPOS_CLIENTES
const IVA = CUENTAS.IVA_DEBITO
/** `2.1.11 IVA por certificar` (localización fiscal §10.1): el IVA de los avisos de cobro sin DTE */
const IVA_TRANSICION = '2.1.11'
const APERTURA = CUENTAS.SALDOS_APERTURA
/** fase 4 (§10.3, §10.9) */
const PUENTE = CUENTAS_GT.COBROS_POR_LIQUIDAR
const TRANSITO = CUENTAS_GT.FONDOS_EN_TRANSITO
const ESTIMACION = CUENTAS_GT.ESTIMACION_INCOBRABLES
const INCOBRABLES = CUENTAS_GT.CUENTAS_INCOBRABLES
const DIFERENCIAS = CUENTAS_GT.DIFERENCIAS_COBRO
const COMISIONES = CUENTAS.COMISIONES_PASARELAS
/**
 * El documento (depósito o traslado) tiene su llegada al banco viva: un asiento de su origen que
 * acredita 1.1.11, sin reverso (una llegada reatribuida, decisión (c), queda revertida y el documento
 * vuelve a tránsito).
 */
const llegadaViva = (tipo: string, id: string) => `EXISTS (
    SELECT 1 FROM ledger.asientos lv JOIN ledger.movimientos lm ON lm.asiento_id = lv.id
      JOIN ledger.cuentas lc ON lc.id = lm.cuenta_id
     WHERE lv.origen_tipo = ${tipo} AND lv.origen_id = ${id} AND lv.reversa_de IS NULL
       AND lc.codigo = '${CUENTAS_GT.FONDOS_EN_TRANSITO}' AND lm.haber > 0
       AND NOT EXISTS (SELECT 1 FROM ledger.asientos lr WHERE lr.reversa_de = lv.id))`
/** B5: el depósito `id` se anuló antes de llegar al banco (su asiento tiene reverso). */
const depositoAnulado = (id: string) =>
    `EXISTS (SELECT 1 FROM ledger.depositos_anulaciones dxa WHERE dxa.deposito_id = ${id})`
/** B5: la devolución de saldo a favor `id` se anuló (su asiento tiene reverso). */
const devolucionAnulada = (id: string) =>
    `EXISTS (SELECT 1 FROM billing.devoluciones_saldo_anulaciones dva WHERE dva.devolucion_id = ${id})`
/** B8: el anticipo a proveedor `id` se anuló (su asiento tiene reverso). */
const anticipoProveedorAnulado = (id: string) =>
    `EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_anulaciones apx WHERE apx.anticipo_id = ${id})`
/** B8: la aplicación de anticipo `id` se deshizo (su asiento tiene reverso). */
const aplicacionAnticipoAnulada = (id: string) =>
    `EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_aplicaciones_anulaciones aax WHERE aax.aplicacion_id = ${id})`
/** B10: la constancia por recibir `id` ya llegó (tiene su recepción con número y asiento). */
const constanciaRecibida = (id: string) =>
    `EXISTS (SELECT 1 FROM ledger.constancias_por_recibir_recepciones kpr WHERE kpr.por_recibir_id = ${id})`
const CAJA_O_BANCO = (col: string) =>
    `(${col} LIKE '${CUENTAS.CAJAS}.%' OR ${col} LIKE '${CUENTAS.BANCOS}.%')`
/** programa de lealtad (`contratos/lealtad.md` §6): pasivo y las dos cuentas de ingreso */
const PASIVO_LEALTAD = '2.1.10'
const DIFERIDOS_LEALTAD = '4.1.05'
const INGRESOS_PUNTOS = '4.1.06'
const ESTADOS_PENDIENTES = `('emitida', 'parcial', 'vencida')`
/** inventario (`contratos/inventario.md` §3): la única cuenta del kardex */
const INVENTARIOS = CUENTAS_GT.INVENTARIOS

/** Empresas sobre las que se verifica: la pedida (o las pedidas) o todas. */
async function empresasDelAlcance(empresaId?: number | number[] | null): Promise<number[]> {
    if (Array.isArray(empresaId)) return empresaId
    if (empresaId) return [empresaId]
    const ids = await filas(`SELECT id FROM core.empresas ORDER BY id`)
    return ids.map((f) => Number(f.id))
}

/**
 * `empresaId`: una empresa, varias (el consolidado se revisa sobre ellas) o ninguna (todas).
 */
export async function verificarLibro(
    empresaId?: number | number[] | null,
    opciones: OpcionesVerificacion = {},
): Promise<Violacion[]> {
    const anterior = clienteLectura
    clienteLectura = opciones.cliente ?? null
    try {
        return await verificarLibroCon(empresaId, opciones)
    } finally {
        clienteLectura = anterior
    }
}

async function verificarLibroCon(
    empresaId: number | number[] | null | undefined,
    opciones: OpcionesVerificacion,
): Promise<Violacion[]> {
    const empresas = await empresasDelAlcance(empresaId)
    const anulada = await notaAnuladaSql()
    const E = (col: string) => en(col, empresas)
    const C = (col: string) => en(col, opciones.clientes)
    const violaciones: Violacion[] = []
    const revisar = async (invariante: string, sql: string) => {
        const abierto = Object.keys(HALLAZGOS_ABIERTOS).some((id) => invariante.startsWith(id))
        if (abierto && !opciones.incluirHallazgosAbiertos) return
        const encontradas = await filas(sql)
        if (encontradas.length > 0) violaciones.push({ invariante, detalle: encontradas.slice(0, 20) })
    }

    /*
    | 1 · Cuadre
    */
    await revisar(
        '1.asiento_descuadrado',
        `SELECT a.id, a.empresa_id, coalesce(sum(m.debe), 0)::text AS debe, coalesce(sum(m.haber), 0)::text AS haber,
                count(m.id)::int AS movimientos
           FROM ledger.asientos a LEFT JOIN ledger.movimientos m ON m.asiento_id = a.id
          WHERE ${E('a.empresa_id')}
          GROUP BY a.id
         HAVING coalesce(sum(m.debe), 0) <> coalesce(sum(m.haber), 0) OR count(m.id) < 2`,
    )
    await revisar(
        '1.movimiento_invalido (negativo, ambos lados, ninguno o más de 2 decimales)',
        `SELECT m.id, m.asiento_id, m.debe::text, m.haber::text
           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
          WHERE ${E('a.empresa_id')}
            AND (m.debe < 0 OR m.haber < 0 OR (m.debe > 0) = (m.haber > 0)
                 OR m.debe <> round(m.debe, 2) OR m.haber <> round(m.haber, 2))`,
    )
    await revisar(
        '1.asiento_mezcla_empresas (movimiento en subcuenta de otra empresa)',
        `SELECT a.id AS asiento_id, a.empresa_id, c.codigo, c.empresa_id AS empresa_cuenta
           FROM ledger.movimientos m
           JOIN ledger.asientos a ON a.id = m.asiento_id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE ${E('a.empresa_id')} AND c.empresa_id IS NOT NULL AND c.empresa_id <> a.empresa_id`,
    )
    await revisar(
        '1.descuadre_por_empresa_y_periodo',
        `SELECT a.empresa_id, to_char(date_trunc('month', a.fecha), 'YYYY-MM') AS periodo,
                sum(m.debe)::text AS debe, sum(m.haber)::text AS haber
           FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
          WHERE ${E('a.empresa_id')}
          GROUP BY 1, 2
         HAVING sum(m.debe) <> sum(m.haber)`,
    )
    await revisar(
        '1.cuenta_no_imputable_con_movimientos',
        `SELECT c.codigo, count(*)::int AS movimientos
           FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
           JOIN ledger.asientos a ON a.id = m.asiento_id
          WHERE ${E('a.empresa_id')} AND NOT c.imputable
          GROUP BY c.codigo`,
    )

    /*
    | 2 · Reversos: asiento nuevo, espejo exacto del original, mismo libro, fecha no anterior
    */
    await revisar(
        '2.reverso_no_es_espejo',
        `WITH r AS (
             SELECT r.id AS rev, r.reversa_de AS orig FROM ledger.asientos r
              WHERE r.reversa_de IS NOT NULL AND ${E('r.empresa_id')}
         ), lo AS (
             SELECT r.rev, m.cuenta_id, m.cliente_id, sum(m.debe) AS d, sum(m.haber) AS h
               FROM r JOIN ledger.movimientos m ON m.asiento_id = r.orig GROUP BY 1, 2, 3
         ), lr AS (
             SELECT r.rev, m.cuenta_id, m.cliente_id, sum(m.debe) AS d, sum(m.haber) AS h
               FROM r JOIN ledger.movimientos m ON m.asiento_id = r.rev GROUP BY 1, 2, 3
         )
         SELECT coalesce(lo.rev, lr.rev) AS reverso, coalesce(lo.cuenta_id, lr.cuenta_id) AS cuenta_id,
                lo.d::text AS orig_debe, lo.h::text AS orig_haber, lr.d::text AS rev_debe, lr.h::text AS rev_haber
           FROM lo FULL JOIN lr ON lr.rev = lo.rev AND lr.cuenta_id = lo.cuenta_id
                                AND lr.cliente_id IS NOT DISTINCT FROM lo.cliente_id
          WHERE coalesce(lo.d, 0) <> coalesce(lr.h, 0) OR coalesce(lo.h, 0) <> coalesce(lr.d, 0)`,
    )
    await revisar(
        '2.reverso_de_otro_libro_o_anterior',
        `SELECT r.id AS reverso, o.id AS original, r.empresa_id, o.empresa_id AS empresa_original,
                to_char(r.fecha, 'YYYY-MM-DD') AS fecha, to_char(o.fecha, 'YYYY-MM-DD') AS fecha_original
           FROM ledger.asientos r JOIN ledger.asientos o ON o.id = r.reversa_de
          WHERE ${E('r.empresa_id')}
            AND (r.empresa_id <> o.empresa_id OR r.fecha < o.fecha OR o.reversa_de IS NOT NULL
                 OR r.origen_tipo <> o.origen_tipo OR r.origen_id IS DISTINCT FROM o.origen_id)`,
    )

    /*
    | 3 · CxC
    */
    await revisar(
        '3.auxiliar_sin_cliente',
        `SELECT m.id, m.asiento_id, c.codigo
           FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
           JOIN ledger.asientos a ON a.id = m.asiento_id
          WHERE ${E('a.empresa_id')} AND c.auxiliar_cliente AND m.cliente_id IS NULL`,
    )
    await revisar(
        '3.cxc_distinta_de_facturas_pendientes (por empresa y cliente)',
        `WITH cxc AS (
             SELECT a.empresa_id, m.cliente_id, sum(m.debe - m.haber) AS saldo
               FROM ledger.movimientos m
               JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${CXC}' AND ${E('a.empresa_id')} AND ${C('m.cliente_id')}
              GROUP BY 1, 2
         ), fac AS (
             SELECT f.empresa_id, f.cliente_id, sum(f.total - f.pagado) AS pendiente
               FROM billing.facturas f
              WHERE f.estado IN ${ESTADOS_PENDIENTES} AND ${E('f.empresa_id')} AND ${C('f.cliente_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(cxc.empresa_id, fac.empresa_id) AS empresa_id,
                coalesce(cxc.cliente_id, fac.cliente_id) AS cliente_id,
                coalesce(cxc.saldo, 0)::text AS auxiliar_cxc, coalesce(fac.pendiente, 0)::text AS facturas_pendientes
           FROM cxc FULL JOIN fac ON fac.empresa_id = cxc.empresa_id AND fac.cliente_id = cxc.cliente_id
          WHERE coalesce(cxc.saldo, 0) <> coalesce(fac.pendiente, 0)`,
    )
    await revisar(
        '3.anticipos_distintos_de_excedentes (Σ pago − aplicado − recuperado de castigos + saldos a favor sin aplicar + saldo a favor de notas de crédito sin aplicar; cada fuente sin lo devuelto por devoluciones vigentes, B5)',
        `WITH ant AS (
             SELECT a.empresa_id, m.cliente_id, sum(m.haber - m.debe) AS saldo
               FROM ledger.movimientos m
               JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${ANTICIPOS}' AND ${E('a.empresa_id')} AND ${C('m.cliente_id')}
              GROUP BY 1, 2
         ), apl AS (
             SELECT pago_id, sum(monto) AS monto FROM billing.pagos_aplicaciones GROUP BY 1
         ), rec AS (
             -- decisión (g) y H17: con castigos por recuperar, lo que sobra del pago es recuperación (base a
             -- 4.2.03 e IVA a 2.1.11); se lee del documento (recuperaciones_castigo) y su asiento lo revisa
             -- 13.recuperacion_mal_contabilizada
             SELECT pago_id, sum(monto) AS monto FROM ledger.recuperaciones_castigo GROUP BY 1
         ), dev AS (
             -- B5: lo devuelto al cliente (transferencia o cheque) sale del remanente de cada fuente mientras
             -- la devolución esté vigente; anularla lo devuelve a Anticipos
             SELECT f.pago_id, f.saldo_inicial_id, f.nota_credito_id, f.monto
               FROM billing.devoluciones_saldo_fuentes f JOIN billing.devoluciones_saldo d ON d.id = f.devolucion_id
              WHERE NOT EXISTS (SELECT 1 FROM billing.devoluciones_saldo_anulaciones x WHERE x.devolucion_id = d.id)
         ), devp AS (
             SELECT pago_id, sum(monto) AS monto FROM dev WHERE pago_id IS NOT NULL GROUP BY 1
         ), devs AS (
             SELECT saldo_inicial_id, sum(monto) AS monto FROM dev WHERE saldo_inicial_id IS NOT NULL GROUP BY 1
         ), devn AS (
             SELECT nota_credito_id, sum(monto) AS monto FROM dev WHERE nota_credito_id IS NOT NULL GROUP BY 1
         ), pag AS (
             SELECT p.empresa_id, p.cliente_id,
                    sum(p.monto - coalesce(apl.monto, 0) - coalesce(rec.monto, 0) - coalesce(devp.monto, 0)) AS restante
               FROM billing.pagos p LEFT JOIN apl ON apl.pago_id = p.id LEFT JOIN rec ON rec.pago_id = p.id
               LEFT JOIN devp ON devp.pago_id = p.id
              WHERE p.estado = 'registrado' AND ${E('p.empresa_id')} AND ${C('p.cliente_id')}
              GROUP BY 1, 2
         ), apls AS (
             SELECT saldo_inicial_id, sum(monto) AS monto FROM billing.saldos_iniciales_aplicaciones GROUP BY 1
         ), sal AS (
             SELECT s.empresa_id, s.cliente_id, sum(-s.monto - coalesce(apls.monto, 0) - coalesce(devs.monto, 0)) AS restante
               FROM billing.saldos_iniciales s LEFT JOIN apls ON apls.saldo_inicial_id = s.id
               LEFT JOIN devs ON devs.saldo_inicial_id = s.id
              WHERE s.monto < 0 AND s.anulado_en IS NULL AND ${E('s.empresa_id')} AND ${C('s.cliente_id')}
              GROUP BY 1, 2
         ), apln AS (
             SELECT nota_credito_id, sum(monto) AS monto FROM billing.notas_credito_aplicaciones GROUP BY 1
         ), nfav AS (
             -- decisión del líder (lealtad §15.2): la nota que pasa el saldo de la factura deja el excedente
             -- (a_favor) en Anticipos; lo aplicado a otras facturas sale de ahí
             SELECT n.empresa_id, n.cliente_id, sum(n.a_favor - coalesce(apln.monto, 0) - coalesce(devn.monto, 0)) AS restante
               FROM billing.notas_credito n LEFT JOIN apln ON apln.nota_credito_id = n.id
               LEFT JOIN devn ON devn.nota_credito_id = n.id
              WHERE n.a_favor > 0 AND NOT ${anulada('n')} AND ${E('n.empresa_id')} AND ${C('n.cliente_id')}
              GROUP BY 1, 2
         ), docs AS (
             SELECT empresa_id, cliente_id, sum(restante) AS restante
               FROM (SELECT * FROM pag UNION ALL SELECT * FROM sal UNION ALL SELECT * FROM nfav) x GROUP BY 1, 2
         )
         SELECT coalesce(ant.empresa_id, docs.empresa_id) AS empresa_id,
                coalesce(ant.cliente_id, docs.cliente_id) AS cliente_id,
                coalesce(ant.saldo, 0)::text AS auxiliar_anticipos, coalesce(docs.restante, 0)::text AS excedentes
           FROM ant FULL JOIN docs ON docs.empresa_id = ant.empresa_id AND docs.cliente_id = ant.cliente_id
          WHERE coalesce(ant.saldo, 0) <> coalesce(docs.restante, 0)`,
    )
    await revisar(
        '3.saldo_de_auxiliar_negativo (CxC < 0 o anticipos < 0)',
        `SELECT a.empresa_id, m.cliente_id, c.codigo,
                sum(CASE WHEN c.codigo = '${CXC}' THEN m.debe - m.haber ELSE m.haber - m.debe END)::text AS saldo
           FROM ledger.movimientos m
           JOIN ledger.asientos a ON a.id = m.asiento_id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE c.codigo IN ('${CXC}', '${ANTICIPOS}') AND ${E('a.empresa_id')} AND ${C('m.cliente_id')}
          GROUP BY 1, 2, 3
         HAVING sum(CASE WHEN c.codigo = '${CXC}' THEN m.debe - m.haber ELSE m.haber - m.debe END) < 0`,
    )
    await revisar(
        '3.anticipo_sin_aplicar_con_deuda (saldo a favor y facturas pendientes en la misma empresa)',
        `WITH ant AS (
             SELECT a.empresa_id, m.cliente_id, sum(m.haber - m.debe) AS saldo
               FROM ledger.movimientos m
               JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${ANTICIPOS}' AND ${E('a.empresa_id')} AND ${C('m.cliente_id')}
              GROUP BY 1, 2 HAVING sum(m.haber - m.debe) > 0
         )
         SELECT ant.empresa_id, ant.cliente_id, ant.saldo::text AS anticipo,
                sum(f.total - f.pagado)::text AS pendiente, array_agg(f.id ORDER BY f.id) AS facturas
           FROM ant JOIN billing.facturas f ON f.empresa_id = ant.empresa_id AND f.cliente_id = ant.cliente_id
          WHERE f.estado IN ${ESTADOS_PENDIENTES} AND f.total > f.pagado
            -- decisión del líder (H6): mientras su DTE vigente está en anulacion_pendiente, la factura no
            -- recibe pagos ni aplicaciones; solo esa deuda queda fuera (la demás sigue contando)
            AND NOT EXISTS (SELECT 1 FROM fiscal.dte d
                             WHERE d.documento_id = f.id AND d.estado = 'anulacion_pendiente'
                               AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END)
          GROUP BY 1, 2, 3`,
    )

    /*
    | 5 · Pagos y facturas
    */
    await revisar(
        '5.factura_pagado_inconsistente (pagado ≠ Σ aplicaciones vigentes + notas (sin su saldo a favor) + saldos a favor + saldo a favor de notas aplicado, o fuera de [0, total]; el castigo no es pago, decisión (g))',
        `WITH apl AS (
             SELECT a.factura_id, sum(a.monto) AS monto
               FROM billing.pagos_aplicaciones a JOIN billing.pagos p ON p.id = a.pago_id
              WHERE p.estado = 'registrado' GROUP BY 1
         ), nc AS (
             SELECT n.factura_id, sum(n.monto - n.a_favor) AS monto FROM billing.notas_credito n WHERE NOT ${anulada('n')} GROUP BY 1
         ), ncap AS (
             SELECT a.factura_id, sum(a.monto) AS monto
               FROM billing.notas_credito_aplicaciones a JOIN billing.notas_credito n ON n.id = a.nota_credito_id
              WHERE NOT ${anulada('n')} GROUP BY 1
         ), si AS (
             SELECT a.factura_id, sum(a.monto) AS monto
               FROM billing.saldos_iniciales_aplicaciones a
               JOIN billing.saldos_iniciales s ON s.id = a.saldo_inicial_id
              WHERE s.anulado_en IS NULL GROUP BY 1
         ), con_asiento AS (
             SELECT DISTINCT origen_id FROM ledger.asientos
              WHERE origen_tipo IN ('factura', 'mora') AND reversa_de IS NULL
         ), x AS (
             SELECT f.id, f.estado, f.total, f.pagado,
                    coalesce(apl.monto, 0) + coalesce(nc.monto, 0) + coalesce(si.monto, 0) + coalesce(ncap.monto, 0) AS cubierto,
                    f.id IN (SELECT origen_id FROM con_asiento) AS tiene_asiento
               FROM billing.facturas f
               LEFT JOIN apl ON apl.factura_id = f.id
               LEFT JOIN nc ON nc.factura_id = f.id
               LEFT JOIN ncap ON ncap.factura_id = f.id
               LEFT JOIN si ON si.factura_id = f.id
              WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND f.estado <> 'anulada'
         )
         SELECT id, estado, total::text, pagado::text, cubierto::text, tiene_asiento FROM x
          WHERE pagado < 0 OR pagado > total
             OR (cubierto <> pagado
                 -- saldada en el origen o total 0: pagada sin asiento ni pago (no inventa dinero)
                 AND NOT (cubierto = 0 AND pagado = total AND NOT tiene_asiento))`,
    )
    await revisar(
        '5.factura_estado_inconsistente (estadoSegunPago con la cobertura pagado + diferencias vigentes, decisión B; H16: acreditada = aviso sin DTE vivo cubierto entero por notas internas, sin cobro)',
        `WITH x AS (
             SELECT f.*,
                    f.pagado + (SELECT coalesce(sum(dc.monto), 0) FROM billing.diferencias_cobro dc
                               WHERE dc.factura_id = f.id
                                 AND NOT EXISTS (SELECT 1 FROM ledger.asientos dr WHERE dr.reversa_de = dc.asiento_id)) AS cubierto,
                    coalesce((SELECT sum(a.monto) FROM billing.pagos_aplicaciones a JOIN billing.pagos p ON p.id = a.pago_id
                               WHERE a.factura_id = f.id AND p.estado = 'registrado'), 0)
                  + coalesce((SELECT sum(a.monto) FROM billing.saldos_iniciales_aplicaciones a
                               JOIN billing.saldos_iniciales s ON s.id = a.saldo_inicial_id
                              WHERE a.factura_id = f.id AND s.anulado_en IS NULL), 0) AS cobrado,
                    coalesce((SELECT sum(n.monto) FROM billing.notas_credito n
                               WHERE n.factura_id = f.id AND NOT ${anulada('n')}
                                 AND NOT EXISTS (SELECT 1 FROM fiscal.dte o
                                                  WHERE o.documento_tipo = 'nota_credito' AND o.documento_id = n.id)), 0) AS internas,
                    EXISTS (SELECT 1 FROM fiscal.dte d
                             WHERE d.documento_id = f.id
                               AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                               AND d.estado IN ('pendiente', 'error_temporal', 'contingencia', 'certificado', 'anulacion_pendiente')) AS dte_vivo
               FROM billing.facturas f
              WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND f.estado NOT IN ('anulada', 'por_certificar', 'castigada')
         )
         SELECT id, estado, total::text, pagado::text, vencida_en IS NOT NULL AS vencida, aviso_cobro, dte_vivo,
                cobrado::text, internas::text
           FROM x
          WHERE estado <> CASE
                    WHEN pagado = total AND aviso_cobro AND NOT dte_vivo AND cobrado = 0 AND internas = total AND total > 0
                        THEN 'acreditada'
                    WHEN cubierto = total THEN 'pagada'
                    WHEN vencida_en IS NOT NULL THEN 'vencida'
                    WHEN pagado > 0 THEN 'parcial'
                    ELSE 'emitida' END`,
    )
    await revisar(
        '5.factura_acreditada_con_dte_o_cobro (H16: no es venta; nunca DTE, pago ni saldo a favor)',
        `SELECT f.id, f.estado, f.total::text,
                (SELECT count(*) FROM fiscal.dte d WHERE d.documento_id = f.id
                   AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                   AND d.estado <> 'rechazado')::int AS dtes,
                (SELECT count(*) FROM billing.pagos_aplicaciones a JOIN billing.pagos p ON p.id = a.pago_id
                  WHERE a.factura_id = f.id AND p.estado = 'registrado')::int AS aplicaciones
           FROM billing.facturas f
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND f.estado = 'acreditada'
            AND (NOT f.aviso_cobro
                 OR EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_id = f.id
                             AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                             AND d.estado <> 'rechazado')
                 OR EXISTS (SELECT 1 FROM billing.pagos_aplicaciones a JOIN billing.pagos p ON p.id = a.pago_id
                             WHERE a.factura_id = f.id AND p.estado = 'registrado')
                 OR EXISTS (SELECT 1 FROM billing.saldos_iniciales_aplicaciones a
                              JOIN billing.saldos_iniciales s ON s.id = a.saldo_inicial_id
                             WHERE a.factura_id = f.id AND s.anulado_en IS NULL))`,
    )
    await revisar(
        '5.por_certificar_con_dinero_o_sin_dte (no está emitida: sin pagos, notas ni vencimiento, y con su DTE)',
        `SELECT f.id, f.pagado::text, f.vencida_en IS NOT NULL AS vencida,
                (SELECT count(*) FROM fiscal.dte d WHERE d.documento_tipo = 'factura' AND d.documento_id = f.id)::int AS dtes
           FROM billing.facturas f
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND f.estado = 'por_certificar'
            AND (f.pagado <> 0 OR f.vencida_en IS NOT NULL OR f.aviso_cobro
                 OR EXISTS (SELECT 1 FROM billing.pagos_aplicaciones a WHERE a.factura_id = f.id)
                 OR EXISTS (SELECT 1 FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')})
                 OR NOT EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_tipo = 'factura' AND d.documento_id = f.id))`,
    )
    await revisar(
        '5.factura_anulada_con_saldo_vivo (aplicaciones vigentes de pagos o del saldo a favor de notas, notas o asiento sin reverso)',
        `SELECT f.id,
                (SELECT coalesce(sum(a.monto), 0) FROM billing.pagos_aplicaciones a JOIN billing.pagos p ON p.id = a.pago_id
                  WHERE a.factura_id = f.id AND p.estado = 'registrado')::text AS aplicado_vigente,
                (SELECT count(*) FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')})::int AS notas,
                (SELECT count(*) FROM ledger.asientos a
                  WHERE a.origen_tipo IN ('factura', 'mora') AND a.origen_id = f.id AND a.reversa_de IS NULL
                    AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id))::int AS asientos_vivos
           FROM billing.facturas f
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND f.estado = 'anulada'
            AND ((SELECT coalesce(sum(a.monto), 0) FROM billing.pagos_aplicaciones a JOIN billing.pagos p ON p.id = a.pago_id
                   WHERE a.factura_id = f.id AND p.estado = 'registrado') <> 0
                 -- lo neto: la reasignación o desaplicación deja una fila negativa (neto 0), como las notas
                 -- el saldo a favor de notas que recibió: lo neto de sus filas (la anulación las revierte en espejo)
                 OR (SELECT coalesce(sum(a.monto), 0) FROM billing.notas_credito_aplicaciones a
                       JOIN billing.notas_credito n ON n.id = a.nota_credito_id
                      WHERE a.factura_id = f.id AND NOT ${anulada('n')}) <> 0
                 OR EXISTS (SELECT 1 FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')})
                 OR EXISTS (SELECT 1 FROM ledger.asientos a
                             WHERE a.origen_tipo IN ('factura', 'mora') AND a.origen_id = f.id AND a.reversa_de IS NULL
                               AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)))`,
    )
    await revisar(
        '5.reasignacion_filas_no_cuadran (Σ filas de cada reasignación = 0 si va a otra factura, −monto si va al saldo a favor)',
        `SELECT r.id, r.pago_id, r.destino, r.monto::text,
                (SELECT coalesce(sum(a.monto), 0) FROM billing.pagos_aplicaciones a WHERE a.reasignacion_id = r.id)::text AS filas
           FROM billing.pagos_reasignaciones r
          WHERE ${E('r.empresa_id')} AND ${C('r.cliente_id')}
            AND (SELECT coalesce(sum(a.monto), 0) FROM billing.pagos_aplicaciones a WHERE a.reasignacion_id = r.id)
                <> CASE WHEN r.destino = 'factura' THEN 0 ELSE -r.monto END`,
    )
    // los asientos de una reasignación llevan origen `pago` (id del pago) y descripción «sale» / «entra»:
    // por pago vigente, Σ salidas (CxC al debe) = Σ monto de sus reasignaciones y Σ entradas (Anticipos al debe)
    // = Σ monto de las que van a otra factura. Los asientos ya revertidos (pago anulado) no cuentan.
    await revisar(
        '5.reasignacion_sin_asientos (cada reasignación de un pago vigente con sus asientos pago: CxC/Anticipos y, a factura, Anticipos/CxC)',
        `WITH r AS (
             SELECT pago_id, empresa_id, cliente_id, sum(monto) AS total, sum(monto) FILTER (WHERE destino = 'factura') AS a_factura
               FROM billing.pagos_reasignaciones GROUP BY 1, 2, 3
         )
         , s AS (
             SELECT a.origen_id AS pago_id,
                    sum(m.debe) FILTER (WHERE c.codigo = '${CXC}' AND a.descripcion LIKE '%: sale Q%') AS salidas,
                    sum(m.debe) FILTER (WHERE c.codigo = '${ANTICIPOS}' AND a.descripcion LIKE '%: entra Q%') AS entradas
               FROM ledger.asientos a
               JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'pago' AND a.reversa_de IS NULL
                AND NOT EXISTS (SELECT 1 FROM ledger.asientos x WHERE x.reversa_de = a.id)
              GROUP BY 1
         )
         SELECT r.pago_id, r.total::text, coalesce(r.a_factura, 0)::text AS a_factura,
                coalesce(s.salidas, 0)::text AS salidas, coalesce(s.entradas, 0)::text AS entradas
           FROM r JOIN billing.pagos p ON p.id = r.pago_id AND p.estado = 'registrado'
           LEFT JOIN s ON s.pago_id = r.pago_id
          WHERE ${E('r.empresa_id')} AND ${C('r.cliente_id')}
            AND (coalesce(s.salidas, 0) <> r.total OR coalesce(s.entradas, 0) <> coalesce(r.a_factura, 0))`,
    )
    await revisar(
        '5.pago_aplicado_de_mas (Σ aplicaciones > monto del pago)',
        `SELECT p.id, p.monto::text, sum(a.monto)::text AS aplicado
           FROM billing.pagos p JOIN billing.pagos_aplicaciones a ON a.pago_id = p.id
          WHERE ${E('p.empresa_id')} AND ${C('p.cliente_id')}
          GROUP BY p.id HAVING sum(a.monto) > p.monto`,
    )
    await revisar(
        '5.pago_vigente_mal_contabilizado (caja/banco = monto − comisión − retenido; 1.1.05 / 1.1.06 = sus constancias por impuesto (con número o por recibir, B10); con proveedor de cobro, su 1.1.10.NN por monto − retenido (H61: la retención de la emisora va a 1.1.05 en el pago) y nada más)',
        `WITH mov AS (
             SELECT a.origen_id AS pago_id,
                    sum(CASE WHEN ${CAJA_O_BANCO('c.codigo')} THEN m.debe - m.haber ELSE 0 END) AS dinero,
                    -- fase 5 (§3.5, desvío d): la parte cubierta con constancias de retención del cliente
                    sum(CASE WHEN c.codigo = '${CUENTAS_GT.IVA_RETENIDO_CLIENTES}' THEN m.debe - m.haber ELSE 0 END) AS ret_iva,
                    sum(CASE WHEN c.codigo = '${CUENTAS_GT.ISR_RETENIDO_CLIENTES}' THEN m.debe - m.haber ELSE 0 END) AS ret_isr,
                    sum(CASE WHEN c.codigo LIKE '${PUENTE}.%' THEN m.debe - m.haber ELSE 0 END) AS puente,
                    sum(CASE WHEN c.codigo = '${COMISIONES}' THEN m.debe - m.haber ELSE 0 END) AS comision,
                    sum(CASE WHEN c.codigo = '${APERTURA}' THEN m.debe - m.haber ELSE 0 END) AS apertura,
                    bool_or(EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)) AS revertido,
                    count(DISTINCT CASE WHEN c.codigo LIKE '${PUENTE}.%' THEN m.cuenta_id END) AS puentes,
                    max(CASE WHEN c.codigo LIKE '${PUENTE}.%' THEN m.cuenta_id END) AS cuenta_puente
               FROM ledger.asientos a
               JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'pago' AND a.reversa_de IS NULL
              GROUP BY 1
         )
         , k AS (
             -- B10 (§5.8): las constancias con número más las retenciones «por recibir» (sin número) del
             -- pago; una por recibir que ya llegó está una sola vez: como constancia con número
             SELECT pago_id, sum(monto) FILTER (WHERE impuesto = 'iva') AS iva, sum(monto) FILTER (WHERE impuesto = 'isr') AS isr
               FROM (SELECT pago_id, impuesto, monto FROM ledger.constancias_retencion WHERE direccion = 'recibida'
                     UNION ALL
                     SELECT kp.pago_id, kp.impuesto, kp.monto FROM ledger.constancias_por_recibir kp
                      WHERE NOT ${constanciaRecibida('kp.id')}) kk
              GROUP BY 1
         )
         SELECT p.id, p.metodo, p.historico, p.monto::text, p.comision::text, p.retenido::text, p.proveedor_cobro_id,
                mov.dinero::text, mov.puente::text, mov.comision::text AS comision_libro, mov.apertura::text, mov.revertido,
                mov.ret_iva::text, mov.ret_isr::text, k.iva::text AS constancias_iva, k.isr::text AS constancias_isr
           FROM billing.pagos p LEFT JOIN mov ON mov.pago_id = p.id
           LEFT JOIN ledger.proveedores_cobro pc ON pc.id = p.proveedor_cobro_id
           LEFT JOIN k ON k.pago_id = p.id
          WHERE ${E('p.empresa_id')} AND ${C('p.cliente_id')} AND p.estado = 'registrado'
            AND (mov.pago_id IS NULL OR mov.revertido
                 OR p.retenido <> coalesce(k.iva, 0) + coalesce(k.isr, 0)
                 OR mov.ret_iva <> coalesce(k.iva, 0) OR mov.ret_isr <> coalesce(k.isr, 0)
                 OR (p.historico AND (mov.apertura <> p.monto OR mov.dinero <> 0 OR mov.puente <> 0 OR p.retenido <> 0))
                 OR (NOT p.historico AND p.proveedor_cobro_id IS NULL
                     AND (mov.dinero <> p.monto - p.comision - p.retenido OR mov.comision <> p.comision OR mov.puente <> 0))
                 -- fase 4 (§10.3): a la cuenta puente del proveedor del pago lo que liquidará (monto − retenido,
                 -- H61: sus constancias ya están en 1.1.05/1.1.06 arriba); sin comisión ni banco
                 OR (NOT p.historico AND p.proveedor_cobro_id IS NOT NULL
                     AND (mov.puente <> p.monto - p.retenido OR mov.dinero <> 0 OR mov.comision <> 0 OR p.comision <> 0
                          OR mov.puentes <> 1 OR mov.cuenta_puente <> pc.cuenta_id OR pc.empresa_id <> p.empresa_id
                          OR pc.metodo <> p.metodo
                          OR (p.created_at AT TIME ZONE 'America/Guatemala')::date < pc.desde)))`,
    )
    await revisar(
        '5.pago_anulado_sin_reverso (anular deja todo como estaba: cada asiento del pago revertido)',
        `SELECT p.id AS pago_id, a.id AS asiento_sin_reverso
           FROM billing.pagos p
           JOIN ledger.asientos a ON a.origen_tipo = 'pago' AND a.origen_id = p.id AND a.reversa_de IS NULL
          WHERE ${E('p.empresa_id')} AND ${C('p.cliente_id')} AND p.estado = 'anulado'
            AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)`,
    )
    await revisar(
        '5.pago_sin_registrar_con_asiento (pendiente_verificacion no mueve dinero)',
        `SELECT p.id, p.estado FROM billing.pagos p
          WHERE ${E('p.empresa_id')} AND p.estado NOT IN ('registrado', 'anulado')
            AND EXISTS (SELECT 1 FROM ledger.asientos a WHERE a.origen_tipo = 'pago' AND a.origen_id = p.id)`,
    )

    /*
    | 6 · Multiempresa: documentos, aplicaciones y asientos de una sola empresa
    */
    await revisar(
        '6.aplicacion_entre_empresas (pago de una empresa aplicado a factura de otra)',
        `SELECT a.pago_id, p.empresa_id AS empresa_pago, a.factura_id, f.empresa_id AS empresa_factura
           FROM billing.pagos_aplicaciones a
           JOIN billing.pagos p ON p.id = a.pago_id
           JOIN billing.facturas f ON f.id = a.factura_id
          WHERE (${E('p.empresa_id')} OR ${E('f.empresa_id')}) AND p.empresa_id <> f.empresa_id
         UNION ALL
         SELECT a.saldo_inicial_id, s.empresa_id, a.factura_id, f.empresa_id
           FROM billing.saldos_iniciales_aplicaciones a
           JOIN billing.saldos_iniciales s ON s.id = a.saldo_inicial_id
           JOIN billing.facturas f ON f.id = a.factura_id
          WHERE (${E('s.empresa_id')} OR ${E('f.empresa_id')}) AND s.empresa_id <> f.empresa_id`,
    )
    await revisar(
        '6.documento_y_asiento_de_empresas_distintas',
        `SELECT a.id AS asiento_id, a.origen_tipo, a.origen_id, a.empresa_id,
                coalesce(p.empresa_id, f.empresa_id, n.empresa_id, e.empresa_id, cj.empresa_id, s.empresa_id, im.empresa_id) AS empresa_documento
           FROM ledger.asientos a
           LEFT JOIN billing.pagos p ON a.origen_tipo = 'pago' AND p.id = a.origen_id
           LEFT JOIN billing.facturas f ON a.origen_tipo IN ('factura', 'mora') AND f.id = a.origen_id
           LEFT JOIN billing.notas_credito n ON a.origen_tipo = 'nota_credito' AND n.id = a.origen_id
           LEFT JOIN ledger.egresos e ON a.origen_tipo = 'egreso' AND e.id = a.origen_id
           -- la apertura con diferencia (16 dic) también es del turno: su empresa es la de su caja
           LEFT JOIN ledger.cajas_turnos t ON a.origen_tipo IN ('cierre_caja', 'apertura_caja') AND t.id = a.origen_id
           LEFT JOIN ledger.cajas cj ON cj.id = t.caja_id
           LEFT JOIN billing.saldos_iniciales s ON a.origen_tipo = 'ajuste' AND s.id = a.origen_id
           -- inventario fase A: el asiento propio del kardex es de la empresa de su movimiento
           LEFT JOIN inventario.movimientos im ON a.origen_tipo = 'inventario' AND im.id = a.origen_id
          WHERE ${E('a.empresa_id')}
            AND (a.empresa_id <> coalesce(p.empresa_id, f.empresa_id, n.empresa_id, e.empresa_id, cj.empresa_id,
                                          s.empresa_id, im.empresa_id, a.empresa_id)
                 OR (a.origen_tipo IN ('pago', 'factura', 'mora', 'nota_credito', 'egreso', 'cierre_caja', 'apertura_caja',
                                       'inventario')
                     AND coalesce(p.id, f.id, n.id, e.id, t.id, im.id) IS NULL))`,
    )
    await revisar(
        '6.pago_con_caja_turno_o_cuenta_de_otra_empresa',
        `SELECT p.id, p.empresa_id, cj.empresa_id AS empresa_caja, cb.empresa_id AS empresa_cuenta
           FROM billing.pagos p
           LEFT JOIN ledger.cajas cj ON cj.id = p.caja_id
           LEFT JOIN ledger.cajas_turnos t ON t.id = p.turno_id
           LEFT JOIN billing.cuentas_bancarias cb ON cb.id = p.cuenta_bancaria_id
          WHERE ${E('p.empresa_id')}
            AND (cj.empresa_id <> p.empresa_id OR cb.empresa_id <> p.empresa_id OR t.caja_id <> p.caja_id)`,
    )
    await revisar(
        '6.nota_credito_de_otra_empresa_o_cliente',
        `SELECT n.id, n.empresa_id, f.empresa_id AS empresa_factura, n.cliente_id, f.cliente_id AS cliente_factura
           FROM billing.notas_credito n JOIN billing.facturas f ON f.id = n.factura_id
          WHERE ${E('n.empresa_id')} AND (n.empresa_id <> f.empresa_id OR n.cliente_id <> f.cliente_id)`,
    )
    await revisar(
        '6.cobro_repartido_no_cuadra (Σ pagos del cobro ≠ monto, o dos pagos de la misma empresa)',
        `SELECT c.id AS cobro_id, c.monto::text, sum(p.monto)::text AS pagos,
                count(*)::int AS n, count(DISTINCT p.empresa_id)::int AS empresas
           FROM billing.cobros c JOIN billing.pagos p ON p.cobro_id = c.id
          -- el cobro entra si toca alguna empresa del alcance, pero se suman todos sus pagos: un
          -- cobro repartido entre empresas no cuadra mirando solo la parte de una
          WHERE EXISTS (SELECT 1 FROM billing.pagos x WHERE x.cobro_id = c.id AND ${E('x.empresa_id')})
          GROUP BY c.id
         HAVING sum(p.monto) <> c.monto OR count(*) <> count(DISTINCT p.empresa_id)`,
    )

    /*
    | 9 · Facturas, mora y notas de crédito: cada documento con el asiento que le toca
    */
    await revisar(
        '9.asiento_de_factura_no_cuadra_con_la_factura (CxC = total; IVA = iva en 2.1.11 si es aviso de cobro, si no en 2.1.02; líneas)',
        `WITH mov AS (
             SELECT a.origen_id AS factura_id,
                    sum(CASE WHEN c.codigo = '${CXC}' THEN m.debe - m.haber ELSE 0 END) AS cxc,
                    sum(CASE WHEN c.codigo = '${IVA}' THEN m.haber - m.debe ELSE 0 END) AS iva,
                    sum(CASE WHEN c.codigo = '${IVA_TRANSICION}' THEN m.haber - m.debe ELSE 0 END) AS iva_transicion,
                    bool_or(c.codigo = '${APERTURA}') AS importada
               FROM ledger.asientos a
               JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo IN ('factura', 'mora') AND a.reversa_de IS NULL
              GROUP BY 1
         ), lin AS (
             SELECT factura_id, sum(total) AS total, sum(iva) AS iva FROM billing.facturas_lineas GROUP BY 1
         )
         SELECT f.id, f.tipo, f.aviso_cobro, f.total::text, f.subtotal::text, f.iva::text, mov.cxc::text,
                mov.iva::text AS iva_debito_libro, mov.iva_transicion::text AS iva_por_certificar_libro,
                mov.importada, lin.total::text AS total_lineas, lin.iva::text AS iva_lineas
           FROM billing.facturas f
           JOIN mov ON mov.factura_id = f.id
           LEFT JOIN lin ON lin.factura_id = f.id
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')}
            AND (mov.cxc <> f.total
                 OR f.subtotal + f.iva <> f.total
                 -- estricto (auditor, fase 3): todo el IVA en UNA cuenta, la que corresponde al documento
                 OR (NOT mov.importada AND f.aviso_cobro AND (mov.iva_transicion <> f.iva OR mov.iva <> 0))
                 OR (NOT mov.importada AND NOT f.aviso_cobro AND (mov.iva <> f.iva OR mov.iva_transicion <> 0))
                 OR (lin.factura_id IS NOT NULL AND NOT mov.importada AND (lin.total <> f.total OR lin.iva <> f.iva)))`,
    )
    await revisar(
        '9.factura_sin_asiento (toda factura no anulada con total > 0 tiene exactamente un asiento original de su origen, factura o mora, de su empresa y sin reverso; salvo las importadas (contrato de importación: saldada en origen o saldo inicial, sin asiento) y las por_certificar (localización fiscal §1 y §8.4: nace sin asiento, que se escribe al certificarse); y todo asiento original factura o mora es de una factura de su empresa y tipo)',
        `WITH f AS (
             SELECT f.id, f.empresa_id, f.tipo, f.estado, f.total,
                    CASE WHEN f.tipo = 'mora' THEN 'mora' ELSE 'factura' END AS origen
               FROM billing.facturas f
              WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')}
                AND f.estado NOT IN ('anulada', 'por_certificar') AND f.total > 0
                AND coalesce(f.reglas_snapshot ->> 'importada', '') <> 'true'
         )
         SELECT f.id, f.tipo, f.estado, f.total::text, 'factura' AS que,
                (SELECT count(*) FROM ledger.asientos a
                  WHERE a.origen_tipo = f.origen AND a.origen_id = f.id AND a.reversa_de IS NULL)::int AS originales,
                (SELECT count(*) FROM ledger.asientos a
                  WHERE a.origen_tipo = f.origen AND a.origen_id = f.id AND a.reversa_de IS NULL
                    AND a.empresa_id = f.empresa_id
                    AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id))::int AS vigentes
           FROM f
          WHERE (SELECT count(*) FROM ledger.asientos a
                  WHERE a.origen_tipo IN ('factura', 'mora') AND a.origen_id = f.id AND a.reversa_de IS NULL) <> 1
             OR NOT EXISTS (SELECT 1 FROM ledger.asientos a
                             WHERE a.origen_tipo = f.origen AND a.origen_id = f.id AND a.reversa_de IS NULL
                               AND a.empresa_id = f.empresa_id
                               AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id))
         UNION ALL
         SELECT a.id, a.origen_tipo, NULL, NULL, 'asiento_sin_factura', NULL, NULL
           FROM ledger.asientos a
          WHERE ${E('a.empresa_id')} AND a.origen_tipo IN ('factura', 'mora') AND a.reversa_de IS NULL
            AND NOT EXISTS (SELECT 1 FROM billing.facturas x
                             WHERE x.id = a.origen_id AND x.empresa_id = a.empresa_id
                               AND (x.tipo = 'mora') = (a.origen_tipo = 'mora'))`,
    )
    await revisar(
        '9.mora_con_iva (decisión del PM: la mora no lleva IVA salvo mora_con_iva de la empresa)',
        `SELECT f.id, f.iva::text, f.subtotal::text, f.total::text,
                (SELECT coalesce(sum(m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                   JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE a.origen_tipo = 'mora' AND a.origen_id = f.id AND c.codigo = '${IVA}')::text AS iva_libro
           FROM billing.facturas f
          WHERE ${E('f.empresa_id')} AND f.tipo = 'mora'
            AND coalesce((f.reglas_snapshot->>'mora_con_iva')::boolean, false) = false
            AND (f.iva <> 0 OR f.subtotal <> f.total
                 OR EXISTS (SELECT 1 FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                              JOIN ledger.cuentas c ON c.id = m.cuenta_id
                             WHERE a.origen_tipo = 'mora' AND a.origen_id = f.id AND c.codigo = '${IVA}'))`,
    )
    await revisar(
        '9.mora_con_iva_mal_calculada (con mora_con_iva: IVA incluido al 12 % y desglosado)',
        `SELECT f.id, f.total::text, f.subtotal::text, f.iva::text, f.aviso_cobro
           FROM billing.facturas f
          WHERE ${E('f.empresa_id')} AND f.tipo = 'mora'
            AND coalesce((f.reglas_snapshot->>'mora_con_iva')::boolean, false)
            AND (f.iva <> round(f.total * 12 / 112, 2) OR f.subtotal + f.iva <> f.total)`,
    )
    await revisar(
        '9.asiento_de_nota_credito_no_cuadra (CxC haber = monto − a_favor, Anticipos haber = a_favor, IVA debe = iva, subtotal + iva = monto)',
        `WITH mov AS (
             SELECT a.origen_id AS nota_id, min(a.id) AS asiento_id,
                    sum(CASE WHEN c.codigo = '${CXC}' THEN m.haber - m.debe ELSE 0 END) AS cxc,
                    sum(CASE WHEN c.codigo = '${ANTICIPOS}' THEN m.haber - m.debe ELSE 0 END) AS anticipos,
                    sum(CASE WHEN c.codigo = '${IVA}' THEN m.debe - m.haber ELSE 0 END) AS iva,
                    sum(CASE WHEN c.codigo = '${IVA_TRANSICION}' THEN m.debe - m.haber ELSE 0 END) AS iva_transicion,
                    count(*) FILTER (WHERE a.reversa_de IS NULL) AS n
               FROM ledger.asientos a
               JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'nota_credito'
                -- solo el asiento de la nota (y su reverso): las aplicaciones de su saldo a favor tienen su invariante
                AND coalesce(a.reversa_de, a.id) = (SELECT min(b.id) FROM ledger.asientos b
                                                     WHERE b.origen_tipo = 'nota_credito' AND b.origen_id = a.origen_id
                                                       AND b.reversa_de IS NULL)
              GROUP BY 1
         ), x AS (
             -- estricto (auditor, fase 3; §10.1): la nota de un aviso cuyo IVA aún no se reclasificó (sin DTE
             -- certificado al emitirla) debita 2.1.11; cualquier otra, 2.1.02. Nunca las dos.
             SELECT n.*, mov.nota_id AS con_asiento, mov.cxc, mov.anticipos, mov.iva AS iva_debito_libro,
                    mov.iva_transicion AS iva_por_certificar_libro,
                    f.aviso_cobro AND NOT EXISTS (
                        SELECT 1 FROM ledger.asientos r JOIN fiscal.dte d ON d.id = r.origen_id
                         WHERE r.origen_tipo = 'reclasificacion' AND r.reversa_de IS NULL AND r.id < mov.asiento_id
                           AND d.documento_id = f.id
                           AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                    ) AS en_transicion
               FROM billing.notas_credito n
               JOIN billing.facturas f ON f.id = n.factura_id
               LEFT JOIN mov ON mov.nota_id = n.id
              WHERE ${E('n.empresa_id')} AND ${C('n.cliente_id')} AND NOT ${anulada('n')}
         )
         SELECT id, factura_id, monto::text, subtotal::text, iva::text, cxc::text, en_transicion,
                iva_debito_libro::text, iva_por_certificar_libro::text
           FROM x
          WHERE con_asiento IS NULL OR cxc <> monto - a_favor OR anticipos <> a_favor OR subtotal + iva <> monto OR monto <= 0
             OR (en_transicion AND (iva_por_certificar_libro <> iva OR iva_debito_libro <> 0))
             OR (NOT en_transicion AND (iva_debito_libro <> iva OR iva_por_certificar_libro <> 0))`,
    )
    await revisar(
        '9.saldo_a_favor_de_nota_mal_aplicado (Σ aplicaciones ≤ a_favor; asientos de aplicación Anticipos debe = CxC haber = Σ aplicaciones, del cliente y empresa de la nota, y nada más)',
        `WITH apl AS (
             SELECT a.nota_credito_id, sum(a.monto) AS monto, bool_and(f.cliente_id = n.cliente_id AND f.empresa_id = n.empresa_id) AS propias
               FROM billing.notas_credito_aplicaciones a JOIN billing.facturas f ON f.id = a.factura_id
               JOIN billing.notas_credito n ON n.id = a.nota_credito_id
              GROUP BY 1
         ), mov AS (
             SELECT a.origen_id AS nota_id,
                    sum(CASE WHEN c.codigo = '${ANTICIPOS}' THEN m.debe - m.haber ELSE 0 END) AS anticipos,
                    sum(CASE WHEN c.codigo = '${CXC}' THEN m.haber - m.debe ELSE 0 END) AS cxc,
                    count(*) FILTER (WHERE c.codigo NOT IN ('${ANTICIPOS}', '${CXC}')) AS ajenos,
                    bool_and(m.cliente_id = n.cliente_id) AS cliente_ok
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
               JOIN billing.notas_credito n ON n.id = a.origen_id
              WHERE a.origen_tipo = 'nota_credito' AND a.reversa_de IS NULL
                AND a.id > (SELECT min(b.id) FROM ledger.asientos b
                             WHERE b.origen_tipo = 'nota_credito' AND b.origen_id = a.origen_id AND b.reversa_de IS NULL)
              GROUP BY 1
         )
         SELECT n.id, n.monto::text, n.a_favor::text, apl.monto::text AS aplicado, mov.anticipos::text, mov.cxc::text,
                mov.ajenos::int, apl.propias, mov.cliente_ok
           FROM billing.notas_credito n LEFT JOIN apl ON apl.nota_credito_id = n.id LEFT JOIN mov ON mov.nota_id = n.id
          WHERE ${E('n.empresa_id')} AND ${C('n.cliente_id')} AND (apl.nota_credito_id IS NOT NULL OR mov.nota_id IS NOT NULL)
            AND (coalesce(apl.monto, 0) > n.a_favor OR NOT coalesce(apl.propias, true)
                 OR coalesce(mov.anticipos, 0) <> coalesce(apl.monto, 0) OR coalesce(mov.cxc, 0) <> coalesce(apl.monto, 0)
                 OR coalesce(mov.ajenos, 0) <> 0 OR NOT coalesce(mov.cliente_ok, true))`,
    )
    await revisar(
        '9.reverso_de_aplicacion_de_nota_mal_formado (fila espejo: misma nota y factura, monto = −original, una por aplicación, solo de una factura anulada; nunca un reverso de un reverso)',
        `SELECT r.id, r.reversa_de, r.monto::text, o.monto::text AS original, f.estado
           FROM billing.notas_credito_aplicaciones r
           LEFT JOIN billing.notas_credito_aplicaciones o ON o.id = r.reversa_de
           LEFT JOIN billing.facturas f ON f.id = r.factura_id
           JOIN billing.notas_credito n ON n.id = r.nota_credito_id
          WHERE ${E('n.empresa_id')} AND r.reversa_de IS NOT NULL
            AND (o.id IS NULL OR o.reversa_de IS NOT NULL OR r.monto <> -o.monto OR r.nota_credito_id <> o.nota_credito_id
                 OR r.factura_id <> o.factura_id OR f.estado <> 'anulada'
                 OR (SELECT count(*) FROM billing.notas_credito_aplicaciones x WHERE x.reversa_de = o.id) <> 1)
         UNION ALL
         SELECT a.id, NULL, a.monto::text, NULL, NULL
           FROM billing.notas_credito_aplicaciones a JOIN billing.notas_credito n ON n.id = a.nota_credito_id
          WHERE ${E('n.empresa_id')} AND a.reversa_de IS NULL AND a.monto <= 0`,
    )
    await revisar(
        '9.notas_credito_exceden_la_factura (Σ notas > total o Σ IVA de notas > IVA de la factura)',
        `SELECT f.id, f.total::text, f.iva::text, sum(n.monto)::text AS notas, sum(n.iva)::text AS iva_notas
           FROM billing.facturas f JOIN billing.notas_credito n ON n.factura_id = f.id AND NOT ${anulada('n')}
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')}
          GROUP BY f.id HAVING sum(n.monto) > f.total OR sum(n.iva) > f.iva`,
    )
    await revisar(
        '9.factura_acreditada_completa_con_iva_residual (Σ notas = total pero Σ IVA de notas ≠ IVA de la factura)',
        `SELECT f.id, f.total::text, f.iva::text, sum(n.monto)::text AS notas, sum(n.iva)::text AS iva_notas,
                count(n.id)::int AS cantidad_notas
           FROM billing.facturas f JOIN billing.notas_credito n ON n.factura_id = f.id AND NOT ${anulada('n')}
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')}
            AND coalesce(f.reglas_snapshot ->> 'importada', '') <> 'true'
          GROUP BY f.id HAVING sum(n.monto) = f.total AND sum(n.iva) <> f.iva`,
    )
    await revisar(
        '9.nota_sobre_importada_con_iva_residual (H27, arreglado: el mismo criterio sobre una factura importada; sus notas llevan el IVA proporcional de la factura contra 2.1.02; salvo si tiene una nota vieja, anterior a H50 (su asiento no toca 2.1.02 ni ingresos: base a 2.9.01 con IVA 0), cuyo IVA nunca se rebajó)',
        `SELECT f.id, f.total::text, f.iva::text, sum(n.monto)::text AS notas, sum(n.iva)::text AS iva_notas,
                count(n.id)::int AS cantidad_notas
           FROM billing.facturas f JOIN billing.notas_credito n ON n.factura_id = f.id AND NOT ${anulada('n')}
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')}
            AND coalesce(f.reglas_snapshot ->> 'importada', '') = 'true'
            AND NOT EXISTS (SELECT 1 FROM billing.notas_credito v
                             JOIN ledger.asientos va ON va.origen_tipo = 'nota_credito' AND va.origen_id = v.id AND va.reversa_de IS NULL
                            WHERE v.factura_id = f.id
                              AND NOT EXISTS (SELECT 1 FROM ledger.movimientos vm JOIN ledger.cuentas vc ON vc.id = vm.cuenta_id
                                               WHERE vm.asiento_id = va.id AND (vc.codigo = '${IVA}' OR vc.tipo = 'ingreso')))
          GROUP BY f.id HAVING sum(n.monto) = f.total AND sum(n.iva) <> f.iva`,
    )
    /*
    | 9 · Línea `descuento` (localización §3.5, lealtad §5; rama a3/descuento-linea)
    */
    await revisar(
        '9.linea_descuento_mal_formada (negativa, de una línea de su factura que no es descuento y con su gravable; la línea guarda Σ de sus descuentos, nunca queda bajo cero y su IVA con el de sus descuentos es el IVA del neto)',
        `WITH d AS (
             SELECT d.linea_id, sum(-d.total) AS total, sum(-d.iva) AS iva, count(*) AS n,
                    bool_and(d.total < 0 AND d.iva <= 0) AS negativas,
                    bool_and(o.id IS NOT NULL AND o.factura_id = d.factura_id AND o.tipo <> 'descuento' AND o.gravable = d.gravable) AS ligadas
               FROM billing.facturas_lineas d LEFT JOIN billing.facturas_lineas o ON o.id = d.linea_id
              WHERE d.tipo = 'descuento' GROUP BY 1
         )
         SELECT l.id, l.factura_id, l.total::text, l.iva::text, l.descuento::text, coalesce(d.total, 0)::text AS descuentos,
                coalesce(d.iva, 0)::text AS iva_descuentos, d.negativas, d.ligadas
           FROM billing.facturas_lineas l JOIN billing.facturas f ON f.id = l.factura_id
           LEFT JOIN d ON d.linea_id = l.id
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND l.tipo <> 'descuento'
            AND (l.descuento <> coalesce(d.total, 0) OR l.total - l.descuento < 0
                 OR (d.linea_id IS NOT NULL AND (NOT d.negativas OR NOT d.ligadas
                     OR l.iva - d.iva <> CASE WHEN l.gravable THEN round((l.total - d.total) - (l.total - d.total) / 1.12, 2) ELSE 0 END)))
         UNION ALL
         SELECT d.id, d.factura_id, d.total::text, d.iva::text, NULL, NULL, NULL, NULL, NULL
           FROM billing.facturas_lineas d JOIN billing.facturas f ON f.id = d.factura_id
           LEFT JOIN billing.facturas_lineas o ON o.id = d.linea_id
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND d.tipo = 'descuento'
            AND (o.id IS NULL OR o.factura_id <> d.factura_id OR o.tipo = 'descuento')`,
    )
    await revisar(
        '9.descuento_del_asiento_distinto (5.1.01 al debe del asiento de la factura = Σ subtotal de sus líneas descuento; 5.1.01 no se mueve desde otro origen que factura, mora o bonificación)',
        `WITH lin AS (
             SELECT factura_id, sum(-(total - iva)) AS descuento FROM billing.facturas_lineas WHERE tipo = 'descuento' GROUP BY 1
         ), mov AS (
             SELECT a.origen_id AS factura_id, sum(m.debe - m.haber) AS descuento
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo IN ('factura', 'mora') AND a.reversa_de IS NULL AND c.codigo = '${CUENTAS.DESCUENTOS}'
              GROUP BY 1
         )
         SELECT f.id, coalesce(lin.descuento, 0)::text AS lineas, coalesce(mov.descuento, 0)::text AS libro, NULL AS origen
           FROM billing.facturas f LEFT JOIN lin ON lin.factura_id = f.id LEFT JOIN mov ON mov.factura_id = f.id
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')}
            AND EXISTS (SELECT 1 FROM ledger.asientos a WHERE a.origen_tipo IN ('factura', 'mora') AND a.origen_id = f.id)
            AND coalesce(lin.descuento, 0) <> coalesce(mov.descuento, 0)
         UNION ALL
         SELECT a.id, NULL, (m.debe - m.haber)::text, a.origen_tipo
           FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE ${E('a.empresa_id')} AND c.codigo = '${CUENTAS.DESCUENTOS}'
            AND a.origen_tipo NOT IN ('factura', 'mora', 'bonificacion')
            AND NOT (a.reversa_de IS NOT NULL AND EXISTS (SELECT 1 FROM ledger.asientos o WHERE o.id = a.reversa_de AND o.origen_tipo IN ('factura', 'mora')))`,
    )
    await revisar(
        '9.nota_por_linea_sobre_el_neto (Σ notas vigentes de una línea ≤ total − sus descuentos; IVA ≤ el de la línea con sus descuentos; nunca a una línea descuento)',
        `SELECT l.id AS linea_id, l.factura_id, l.tipo, l.total::text, l.descuento::text, sum(nl.monto)::text AS acreditado,
                sum(nl.iva)::text AS iva_acreditado
           FROM billing.notas_credito_lineas nl JOIN billing.notas_credito n ON n.id = nl.nota_id
           JOIN billing.facturas_lineas l ON l.id = nl.linea_id JOIN billing.facturas f ON f.id = l.factura_id
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND NOT ${anulada('n')}
          GROUP BY l.id
         HAVING l.tipo = 'descuento' OR sum(nl.monto) > l.total - l.descuento
             OR sum(nl.iva) > l.iva + coalesce((SELECT sum(d.iva) FROM billing.facturas_lineas d WHERE d.linea_id = l.id), 0)`,
    )
    /** cuenta de ingreso de una línea (cargo único): la de su concepto o la de su tipo; un descuento, la de su línea */
    const cuentaLinea = (l: string) =>
        `coalesce(${l}.cuenta_codigo, CASE ${l}.tipo WHEN 'servicio' THEN '${CUENTAS.INGRESOS_INTERNET}'
                  WHEN 'mora' THEN '${CUENTAS.RECARGOS_MORA}' ELSE '${CUENTAS.OTROS_INGRESOS}' END)`
    await revisar(
        '9.ingreso_por_cuenta_de_linea (cargo único: el asiento de la factura acredita a la cuenta de cada línea su subtotal bruto, y nada más a ingresos)',
        `WITH lin AS (
             SELECT l.factura_id, ${cuentaLinea('l')} AS cuenta, sum(l.total - l.iva) AS monto
               FROM billing.facturas_lineas l WHERE l.tipo <> 'descuento' GROUP BY 1, 2
         ), mov AS (
             SELECT a.origen_id AS factura_id, c.codigo AS cuenta, sum(m.haber - m.debe) AS monto
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo IN ('factura', 'mora') AND a.reversa_de IS NULL
                AND c.codigo NOT IN ('${CXC}', '${IVA}', '${IVA_TRANSICION}', '${CUENTAS.DESCUENTOS}')
              GROUP BY 1, 2
         ), f AS (
             SELECT f.id FROM billing.facturas f
              WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND f.tipo <> 'cargo'
                AND EXISTS (SELECT 1 FROM billing.facturas_lineas l WHERE l.factura_id = f.id)
                AND EXISTS (SELECT 1 FROM ledger.asientos a WHERE a.origen_tipo IN ('factura', 'mora') AND a.origen_id = f.id)
                -- importadas (saldos de apertura): sin líneas de ingreso propias
                AND NOT EXISTS (SELECT 1 FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                                  JOIN ledger.cuentas c ON c.id = m.cuenta_id
                                 WHERE a.origen_tipo IN ('factura', 'mora') AND a.origen_id = f.id AND c.codigo = '${APERTURA}')
         )
         SELECT f.id, coalesce(lin.cuenta, mov.cuenta) AS cuenta, coalesce(lin.monto, 0)::text AS lineas, coalesce(mov.monto, 0)::text AS libro
           FROM f JOIN lin ON lin.factura_id = f.id FULL JOIN mov ON mov.factura_id = lin.factura_id AND mov.cuenta = lin.cuenta
          WHERE (lin.factura_id IS NOT NULL OR mov.factura_id IN (SELECT id FROM f))
            AND coalesce(lin.monto, 0) <> coalesce(mov.monto, 0)`,
    )
    await revisar(
        '9.factura_en_cero (decisión del PM, 19 oct: no existe una factura de Q0 salvo la importación histórica «sin cargo»; esa, pagada, sin CxC ni DTE)',
        `SELECT f.id, f.estado, f.total::text, f.tipo, f.reglas_snapshot ->> 'importada' AS importada,
                (SELECT count(*) FROM fiscal.dte d WHERE d.documento_id = f.id AND d.estado <> 'rechazado'
                   AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END)::int AS dtes
           FROM billing.facturas f
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND f.total <= 0
            AND (coalesce(f.reglas_snapshot ->> 'importada', '') <> 'true'
                 OR (f.estado NOT IN ('pagada', 'anulada'))
                 OR EXISTS (SELECT 1 FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                              JOIN ledger.cuentas c ON c.id = m.cuenta_id
                             WHERE a.origen_tipo IN ('factura', 'mora') AND a.origen_id = f.id AND c.codigo = '${CXC}')
                 OR EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_id = f.id AND d.estado <> 'rechazado'
                              AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END))`,
    )
    /** líneas (copia jsonb) de una bonificación */
    const lineasBonificacion = `jsonb_to_recordset(b.lineas) AS l(tipo text, total numeric, iva numeric, cuenta_codigo text)`
    await revisar(
        '9.bonificacion_mal_contabilizada (decisión del PM: líneas que suman 0 con IVA 0, bruto y base de las que no son descuento; un asiento bonificacion de su empresa con 5.1.01 al debe = base y a cada cuenta de ingreso su subtotal, sin CxC, IVA ni nada más; motivo de su empresa; servicio del cliente; el periodo sin factura; canje ligado)',
        `WITH b AS (
             SELECT b.* FROM billing.bonificaciones b WHERE ${E('b.empresa_id')} AND ${C('b.cliente_id')}
         ), lin AS (
             SELECT b.id, sum(l.total) AS total, sum(l.iva) AS iva,
                    sum(l.total) FILTER (WHERE l.tipo <> 'descuento') AS bruto,
                    sum(l.total - l.iva) FILTER (WHERE l.tipo <> 'descuento') AS base,
                    sum(-(l.total - l.iva)) FILTER (WHERE l.tipo = 'descuento') AS descuento
               FROM b, ${lineasBonificacion} GROUP BY b.id
         ), ing AS (
             SELECT b.id, ${cuentaLinea('l')} AS cuenta, sum(l.total - l.iva) AS monto
               FROM b, ${lineasBonificacion} WHERE l.tipo <> 'descuento' GROUP BY 1, 2
         ), mov AS (
             SELECT b.id, c.codigo AS cuenta, sum(m.haber - m.debe) AS monto
               FROM b JOIN ledger.movimientos m ON m.asiento_id = b.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo <> '${CUENTAS.DESCUENTOS}' GROUP BY 1, 2
         )
         SELECT b.id, 'bonificacion' AS que, b.bruto::text, b.base::text, lin.total::text AS total_lineas, lin.iva::text AS iva_lineas,
                a.origen_tipo, a.origen_id, a.empresa_id AS empresa_asiento,
                (SELECT sum(m.debe - m.haber) FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE m.asiento_id = b.asiento_id AND c.codigo = '${CUENTAS.DESCUENTOS}')::text AS descuento_libro,
                NULL AS cuenta
           FROM b JOIN lin ON lin.id = b.id LEFT JOIN ledger.asientos a ON a.id = b.asiento_id
          WHERE lin.total <> 0 OR lin.iva <> 0 OR lin.bruto IS DISTINCT FROM b.bruto OR lin.base IS DISTINCT FROM b.base
             OR lin.descuento IS DISTINCT FROM b.base
             OR a.id IS NULL OR a.origen_tipo <> 'bonificacion' OR a.origen_id <> b.id OR a.empresa_id <> b.empresa_id
             OR a.reversa_de IS NOT NULL OR EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)
             OR (SELECT sum(m.debe - m.haber) FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE m.asiento_id = b.asiento_id AND c.codigo = '${CUENTAS.DESCUENTOS}') IS DISTINCT FROM b.base
             OR EXISTS (SELECT 1 FROM ledger.movimientos m WHERE m.asiento_id = b.asiento_id AND m.cliente_id IS NOT NULL)
             OR NOT EXISTS (SELECT 1 FROM billing.motivos_sin_costo ms WHERE ms.id = b.motivo_id AND ms.empresa_id = b.empresa_id)
             OR EXISTS (SELECT 1 FROM core.servicios sv WHERE sv.id = b.servicio_id
                         AND (sv.cliente_id <> b.cliente_id OR sv.empresa_id <> b.empresa_id))
             OR EXISTS (SELECT 1 FROM billing.facturas f WHERE f.clave_unica = b.clave_unica)
             OR (b.canje_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM lealtad.canjes k WHERE k.id = b.canje_id
                     AND k.bonificacion_id = b.id AND k.cliente_id = b.cliente_id AND k.empresa_id = b.empresa_id))
             OR EXISTS (SELECT 1 FROM lealtad.canjes k WHERE k.bonificacion_id = b.id
                         AND (k.cliente_id <> b.cliente_id OR k.empresa_id <> b.empresa_id OR k.factura_id IS NOT NULL))
         UNION ALL
         SELECT coalesce(ing.id, mov.id), 'cuenta', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                coalesce(mov.monto, 0)::text, coalesce(ing.cuenta, mov.cuenta)
           FROM ing FULL JOIN mov ON mov.id = ing.id AND mov.cuenta = ing.cuenta
          WHERE coalesce(ing.monto, 0) <> coalesce(mov.monto, 0)
         UNION ALL
         SELECT a.id, 'asiento_sin_bonificacion', NULL, NULL, NULL, NULL, a.origen_tipo, a.origen_id, a.empresa_id, NULL, NULL
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'bonificacion' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM billing.bonificaciones b2 WHERE b2.asiento_id = a.id AND b2.id = a.origen_id)`,
    )
    await revisar(
        '9.notas_acreditan_mas_que_el_neto (por factura y cuenta de ingreso: Σ lo que las notas vigentes debitan ≤ lo que la factura acreditó − sus descuentos en esa cuenta)',
        `WITH lin AS (
             SELECT l.factura_id, CASE WHEN l.tipo = 'descuento' THEN ${cuentaLinea('o')} ELSE ${cuentaLinea('l')} END AS cuenta,
                    sum(CASE WHEN l.tipo = 'descuento' THEN 0 ELSE l.total - l.iva END) AS bruto,
                    sum(CASE WHEN l.tipo = 'descuento' THEN -(l.total - l.iva) ELSE 0 END) AS descuento
               FROM billing.facturas_lineas l LEFT JOIN billing.facturas_lineas o ON o.id = l.linea_id
              GROUP BY 1, 2
         ), nc AS (
             SELECT n.factura_id, c.codigo AS cuenta, sum(m.debe - m.haber) AS acreditado
               FROM billing.notas_credito n JOIN ledger.asientos a ON a.origen_tipo = 'nota_credito' AND a.origen_id = n.id
               JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo LIKE '4.%' AND NOT ${anulada('n')}
              GROUP BY 1, 2
         )
         SELECT f.id, nc.cuenta, coalesce(lin.bruto, 0)::text AS bruto, coalesce(lin.descuento, 0)::text AS descuento,
                nc.acreditado::text
           FROM billing.facturas f JOIN nc ON nc.factura_id = f.id
           LEFT JOIN lin ON lin.factura_id = f.id AND lin.cuenta = nc.cuenta
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')}
            AND EXISTS (SELECT 1 FROM billing.facturas_lineas l WHERE l.factura_id = f.id)
            AND nc.acreditado > coalesce(lin.bruto, 0) - coalesce(lin.descuento, 0)`,
    )
    await revisar(
        '12.dte_de_documento_en_cero (H16 y H21: un documento sin venta, total 0, no se certifica; nunca un DTE de Q0.00)',
        `SELECT d.id, d.documento_tipo, d.documento_id, d.estado, d.total::text
           FROM fiscal.dte d
          WHERE ${E('d.empresa_id')} AND d.estado <> 'rechazado' AND d.documento_tipo IN ('factura', 'nota_debito')
            AND (d.total <= 0 OR EXISTS (SELECT 1 FROM billing.facturas f WHERE f.id = d.documento_id AND f.total <= 0))`,
    )
    await revisar(
        '9.linea_de_adicional_ajena (la línea de un adicional cobrado es de una asignación del servicio de su factura, tipo otro con IVA, por un periodo (adicional_periodo) que no es posterior al de la factura, sin baja antes de ese periodo; la del periodo completo, cobrado desde antes y sin la asignación bloqueada al empezar el periodo)',
        `WITH x AS (
             SELECT l.id, l.factura_id, l.servicio_adicional_id, f.servicio_id, sa.servicio_id AS servicio_asignacion,
                    l.tipo, l.gravable, f.periodo AS periodo_factura, l.adicional_periodo, sa.baja_en, sa.id AS asignacion,
                    (sa.cobrado_desde AT TIME ZONE 'America/Guatemala')::date AS desde,
                    coalesce(
                        (SELECT b.accion = 'bloqueado' FROM core.servicios_adicionales_bloqueos b
                          WHERE b.asignacion_id = sa.id
                            AND b.created_at <= (l.adicional_periodo::timestamp AT TIME ZONE 'America/Guatemala')
                          ORDER BY b.id DESC LIMIT 1),
                        sa.bloqueo = 'bloqueado'
                            AND sa.bloqueado_en <= (l.adicional_periodo::timestamp AT TIME ZONE 'America/Guatemala')) AS bloqueada
               FROM billing.facturas_lineas l JOIN billing.facturas f ON f.id = l.factura_id
               LEFT JOIN core.servicios_adicionales sa ON sa.id = l.servicio_adicional_id
              WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND l.servicio_adicional_id IS NOT NULL
         )
         SELECT id, factura_id, servicio_adicional_id, servicio_id, servicio_asignacion, tipo, gravable,
                to_char(periodo_factura, 'YYYY-MM-DD') AS periodo, to_char(adicional_periodo, 'YYYY-MM-DD') AS adicional_periodo,
                to_char(desde, 'YYYY-MM-DD') AS desde, bloqueada
           FROM x
          WHERE asignacion IS NULL OR servicio_asignacion IS DISTINCT FROM servicio_id OR tipo <> 'otro' OR NOT gravable
             OR adicional_periodo IS NULL OR adicional_periodo > periodo_factura OR desde IS NULL
             OR (baja_en IS NOT NULL AND (baja_en AT TIME ZONE 'America/Guatemala')::date <= adicional_periodo)
             OR (adicional_periodo = periodo_factura AND desde <= adicional_periodo AND coalesce(bloqueada, false))`,
    )
    await revisar(
        '9.adicional_cobrado_dos_veces (una asignación se cobra a lo sumo una vez por periodo entre las facturas vivas)',
        `SELECT l.servicio_adicional_id, to_char(l.adicional_periodo, 'YYYY-MM-DD') AS periodo,
                array_agg(l.factura_id ORDER BY l.factura_id) AS facturas
           FROM billing.facturas_lineas l JOIN billing.facturas f ON f.id = l.factura_id
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND l.servicio_adicional_id IS NOT NULL
            AND f.estado <> 'anulada'
          GROUP BY l.servicio_adicional_id, l.adicional_periodo HAVING count(*) > 1`,
    )
    await revisar(
        '9.origen_de_asiento_desconocido (promesas y demás no mueven dinero)',
        `SELECT a.id, a.origen_tipo FROM ledger.asientos a
          WHERE ${E('a.empresa_id')}
            AND a.origen_tipo NOT IN ('factura', 'mora', 'pago', 'nota_credito', 'egreso', 'cierre_caja', 'ajuste',
                                      'reclasificacion', 'liquidacion_cobro', 'deposito', 'traslado', 'banco',
                                      'provision', 'castigo', 'compra', 'pago_proveedor', 'depreciacion',
                                      'baja_activo', 'diferido', 'alta_activo', 'lealtad', 'diferencia_cobro',
                                      'sorteo', 'bonificacion', 'cierre_anual',
                                      -- fase 7 PR B (§10.6): liquidación de una declaración y su pago
                                      'liquidacion_impuesto', 'pago_impuesto',
                                      -- inventario fase A (§5): consumo, ajuste, baja y saldo inicial (inv. 24)
                                      'inventario',
                                      -- B1 (§5.7): «Recibí» de una entrega de caja
                                      'entrega_caja',
                                      -- B9 (§5.7): reposición de la caja chica y su conteo con diferencia (inv. 27)
                                      'reposicion_caja', 'conteo_caja',
                                      -- B11: la factura cobrada solo en cajas sin factura pasa a 4.3.01 (inv. 28)
                                      'recibo_interno',
                                      -- B3 (§5.8): la diferencia aceptada al conciliar (Banco contra la cuenta del motivo)
                                      'diferencia_conciliacion',
                                      -- B5: devolución del saldo a favor (Anticipos / Banco) y su reverso
                                      'devolucion_saldo',
                                      -- B8: anticipo a proveedor (1.1.16 / Caja | Banco) y su aplicación a una
                                      -- compra (2.1.03 / 1.1.16), inv. 15.anticipo_*
                                      'anticipo_proveedor', 'aplicacion_anticipo',
                                      -- B10 (§5.8): llegó la constancia de una retención por recibir: pasa la
                                      -- etiqueta en 1.1.05 / 1.1.06 (inv. 15.constancia_*)
                                      'constancia_recibida',
                                      -- abrir caja (16 dic): diferencia de apertura con motivo, sin cargo a
                                      -- nadie (5.2.06 / Caja o Caja / 4.1.04), inv. 4.apertura_*
                                      'apertura_caja')`,
    )
    await revisar(
        '9.devolucion_saldo_mal_contabilizada (B5: cada devolución de saldo a favor tiene exactamente un asiento devolucion_saldo de su empresa y fecha: Anticipos debe = monto con su cliente y la cuenta de su banco haber = monto, nada más; anulada ⇔ ese asiento tiene reverso y la anulación apunta a él; ningún asiento devolucion_saldo sin su devolución)',
        `WITH d AS (
             SELECT d.*, ${devolucionAnulada('d.id')} AS anulada,
                    (SELECT x.asiento_id FROM billing.devoluciones_saldo_anulaciones x WHERE x.devolucion_id = d.id) AS asiento_anulacion
               FROM billing.devoluciones_saldo d WHERE ${E('d.empresa_id')} AND ${C('d.cliente_id')}
         ), asi AS (
             SELECT d.id, count(a.id) AS asientos, min(a.id) AS asiento_id,
                    bool_and(a.empresa_id = d.empresa_id AND a.fecha = d.fecha) AS empresa_y_fecha
               FROM d JOIN ledger.asientos a ON a.origen_tipo = 'devolucion_saldo' AND a.origen_id = d.id
                     AND a.reversa_de IS NULL
              GROUP BY d.id
         ), mov AS (
             SELECT asi.id,
                    count(*) AS lineas,
                    sum(CASE WHEN c.codigo = '${ANTICIPOS}' AND m.cliente_id = d.cliente_id THEN m.debe - m.haber ELSE 0 END) AS anticipos,
                    sum(CASE WHEN m.cuenta_id = d.cuenta_id THEN m.haber - m.debe ELSE 0 END) AS banco
               FROM asi JOIN d ON d.id = asi.id
               JOIN ledger.movimientos m ON m.asiento_id = asi.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              GROUP BY asi.id
         )
         SELECT d.id AS devolucion_id, d.empresa_id, d.monto::text, coalesce(asi.asientos, 0)::int AS asientos,
                asi.empresa_y_fecha, mov.lineas::int, mov.anticipos::text, mov.banco::text, d.anulada,
                (SELECT r.id FROM ledger.asientos r WHERE r.reversa_de = asi.asiento_id) AS reverso,
                d.asiento_anulacion
           FROM d LEFT JOIN asi ON asi.id = d.id LEFT JOIN mov ON mov.id = d.id
          WHERE coalesce(asi.asientos, 0) <> 1 OR NOT asi.empresa_y_fecha
             OR mov.lineas <> 2 OR mov.anticipos <> d.monto OR mov.banco <> d.monto
             OR d.anulada <> EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = asi.asiento_id)
             OR (d.anulada AND d.asiento_anulacion IS DISTINCT FROM
                 (SELECT r.id FROM ledger.asientos r WHERE r.reversa_de = asi.asiento_id))
         UNION ALL
         SELECT NULL, a.empresa_id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, a.id, NULL
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'devolucion_saldo' AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM billing.devoluciones_saldo d WHERE d.id = a.origen_id AND d.empresa_id = a.empresa_id)`,
    )
    await revisar(
        '5.devolucion_saldo_fuentes_inconsistentes (B5: Σ fuentes = monto de la devolución; cada fuente es un pago registrado, un saldo inicial a favor vigente o una nota de crédito vigente con saldo a favor, del mismo cliente y empresa; con las devoluciones vigentes ninguna fuente queda con remanente negativo)',
        `WITH dev AS (
             SELECT f.*, d.empresa_id, d.cliente_id, ${devolucionAnulada('d.id')} AS anulada
               FROM billing.devoluciones_saldo_fuentes f JOIN billing.devoluciones_saldo d ON d.id = f.devolucion_id
              WHERE ${E('d.empresa_id')} AND ${C('d.cliente_id')}
         )
         SELECT 'suma' AS problema, d.id AS devolucion_id, d.monto::text AS esperado,
                coalesce((SELECT sum(f.monto) FROM billing.devoluciones_saldo_fuentes f WHERE f.devolucion_id = d.id), 0)::text AS obtenido
           FROM billing.devoluciones_saldo d
          WHERE ${E('d.empresa_id')} AND ${C('d.cliente_id')}
            AND d.monto <> coalesce((SELECT sum(f.monto) FROM billing.devoluciones_saldo_fuentes f WHERE f.devolucion_id = d.id), 0)
         UNION ALL
         SELECT 'fuente_ajena_o_anulada', dev.devolucion_id, dev.id::text, NULL
           FROM dev
          WHERE NOT dev.anulada AND NOT (
                EXISTS (SELECT 1 FROM billing.pagos p WHERE p.id = dev.pago_id AND p.estado = 'registrado'
                         AND p.cliente_id = dev.cliente_id AND p.empresa_id = dev.empresa_id)
             OR EXISTS (SELECT 1 FROM billing.saldos_iniciales s WHERE s.id = dev.saldo_inicial_id AND s.monto < 0
                         AND s.anulado_en IS NULL AND s.cliente_id = dev.cliente_id AND s.empresa_id = dev.empresa_id)
             OR EXISTS (SELECT 1 FROM billing.notas_credito n WHERE n.id = dev.nota_credito_id AND n.a_favor > 0
                         AND NOT ${anulada('n')} AND n.cliente_id = dev.cliente_id AND n.empresa_id = dev.empresa_id))
         UNION ALL
         SELECT 'pago_sobregirado', NULL, p.id::text,
                (p.monto - coalesce((SELECT sum(a.monto) FROM billing.pagos_aplicaciones a WHERE a.pago_id = p.id), 0)
                   - coalesce((SELECT sum(r.monto) FROM ledger.recuperaciones_castigo r WHERE r.pago_id = p.id), 0)
                   - (SELECT sum(dev.monto) FROM dev WHERE dev.pago_id = p.id AND NOT dev.anulada))::text
           FROM billing.pagos p
          WHERE EXISTS (SELECT 1 FROM dev WHERE dev.pago_id = p.id AND NOT dev.anulada)
            AND p.monto - coalesce((SELECT sum(a.monto) FROM billing.pagos_aplicaciones a WHERE a.pago_id = p.id), 0)
                - coalesce((SELECT sum(r.monto) FROM ledger.recuperaciones_castigo r WHERE r.pago_id = p.id), 0)
                - (SELECT sum(dev.monto) FROM dev WHERE dev.pago_id = p.id AND NOT dev.anulada) < 0
         UNION ALL
         SELECT 'saldo_inicial_sobregirado', NULL, s.id::text, NULL
           FROM billing.saldos_iniciales s
          WHERE EXISTS (SELECT 1 FROM dev WHERE dev.saldo_inicial_id = s.id AND NOT dev.anulada)
            AND -s.monto - coalesce((SELECT sum(a.monto) FROM billing.saldos_iniciales_aplicaciones a WHERE a.saldo_inicial_id = s.id), 0)
                - (SELECT sum(dev.monto) FROM dev WHERE dev.saldo_inicial_id = s.id AND NOT dev.anulada) < 0
         UNION ALL
         SELECT 'nota_sobregirada', NULL, n.id::text, NULL
           FROM billing.notas_credito n
          WHERE EXISTS (SELECT 1 FROM dev WHERE dev.nota_credito_id = n.id AND NOT dev.anulada)
            AND n.a_favor - coalesce((SELECT sum(a.monto) FROM billing.notas_credito_aplicaciones a WHERE a.nota_credito_id = n.id), 0)
                - (SELECT sum(dev.monto) FROM dev WHERE dev.nota_credito_id = n.id AND NOT dev.anulada) < 0`,
    )
    await revisar(
        '9.entrega_de_caja_mal_contabilizada (B1, §5.7: cada «Recibí» tiene exactamente un asiento entrega_caja de su empresa, con la fecha de la recepción: 1.1.15 Efectivo en custodia por lo contado y la caja de la entrega por lo entregado, la diferencia (contado − entregado) a cargo de quien entregó en Faltantes o Sobrantes de caja y nada más; una entrega por recibir o rechazada no tiene asiento; la recepción es de su empresa, con diferencia = contado − monto y lo entregado no pasa de lo contado del turno; una entrega vigente por turno)',
        `WITH ent AS (
             SELECT e.id, e.empresa_id, e.caja_id, e.turno_id, e.monto, cj.cuenta_id AS cuenta_caja, cj.empresa_id AS empresa_caja,
                    cj.tipo AS tipo_caja, tu.contado AS contado_turno, tu.cerrado_en,
                    r.id AS recepcion_id, r.resultado, r.contado, r.diferencia, r.empresa_id AS empresa_recepcion,
                    to_char(r.fecha, 'YYYY-MM-DD') AS fecha_recepcion
               FROM ledger.entregas e
               JOIN ledger.cajas cj ON cj.id = e.caja_id
               LEFT JOIN ledger.cajas_turnos tu ON tu.id = e.turno_id AND tu.caja_id = e.caja_id
               LEFT JOIN ledger.entregas_recepciones r ON r.entrega_id = e.id
              WHERE ${E('e.empresa_id')}
         ), asi AS (
             SELECT a.origen_id AS entrega_id, count(DISTINCT a.id) AS asientos, count(*) FILTER (WHERE a.reversa_de IS NOT NULL) AS reversos,
                    min(to_char(a.fecha, 'YYYY-MM-DD')) AS fecha, min(a.empresa_id) AS empresa_asiento
               FROM ledger.asientos a
              WHERE a.origen_tipo = 'entrega_caja' AND ${E('a.empresa_id')}
              GROUP BY 1
         ), mov AS (
             SELECT a.origen_id AS entrega_id,
                    coalesce(sum(m.debe) FILTER (WHERE c.codigo = '${CUENTAS_GT.EFECTIVO_EN_CUSTODIA}'), 0) AS custodia_debe,
                    coalesce(sum(m.haber) FILTER (WHERE c.codigo = '${CUENTAS_GT.EFECTIVO_EN_CUSTODIA}'), 0) AS custodia_haber,
                    coalesce(sum(m.haber) FILTER (WHERE m.cuenta_id = ent.cuenta_caja), 0) AS caja_haber,
                    coalesce(sum(m.debe) FILTER (WHERE m.cuenta_id = ent.cuenta_caja), 0) AS caja_debe,
                    coalesce(sum(m.debe) FILTER (WHERE c.codigo = '${CUENTAS.FALTANTES_CAJA}'), 0) AS faltante,
                    coalesce(sum(m.haber) FILTER (WHERE c.codigo = '${CUENTAS.SOBRANTES_CAJA}'), 0) AS sobrante,
                    coalesce(sum(m.debe + m.haber) FILTER (WHERE c.codigo NOT IN ('${CUENTAS_GT.EFECTIVO_EN_CUSTODIA}',
                             '${CUENTAS.FALTANTES_CAJA}', '${CUENTAS.SOBRANTES_CAJA}') AND m.cuenta_id <> ent.cuenta_caja), 0) AS ajeno
               FROM ledger.asientos a
               JOIN ent ON ent.id = a.origen_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'entrega_caja'
              GROUP BY 1
         )
         SELECT ent.id AS entrega_id, ent.empresa_id, ent.monto::text, ent.resultado, ent.contado::text, ent.diferencia::text,
                coalesce(asi.asientos, 0)::int AS asientos, mov.custodia_debe::text, mov.caja_haber::text,
                mov.faltante::text, mov.sobrante::text, mov.ajeno::text
           FROM ent LEFT JOIN asi ON asi.entrega_id = ent.id LEFT JOIN mov ON mov.entrega_id = ent.id
          WHERE ent.tipo_caja <> 'cobros' OR ent.empresa_caja <> ent.empresa_id OR ent.cerrado_en IS NULL
             OR ent.monto > ent.contado_turno
             OR (ent.recepcion_id IS NOT NULL AND (ent.empresa_recepcion <> ent.empresa_id
                 OR (ent.resultado = 'recibida' AND ent.diferencia <> ent.contado - ent.monto)))
             -- sin «Recibí» no hay asiento; con «Recibí» hay uno solo
             OR (coalesce(ent.resultado, 'por_recibir') <> 'recibida' AND coalesce(asi.asientos, 0) <> 0)
             OR (ent.resultado = 'recibida' AND (coalesce(asi.asientos, 0) <> 1 OR asi.reversos <> 0
                 OR asi.empresa_asiento <> ent.empresa_id OR asi.fecha <> ent.fecha_recepcion
                 OR mov.custodia_debe <> ent.contado OR mov.custodia_haber <> 0
                 OR mov.caja_haber <> ent.monto OR mov.caja_debe <> 0
                 OR mov.faltante <> greatest(ent.monto - ent.contado, 0)
                 OR mov.sobrante <> greatest(ent.contado - ent.monto, 0)
                 OR mov.ajeno <> 0))
             -- una sola entrega vigente (no rechazada) por turno
             OR (coalesce(ent.resultado, 'por_recibir') <> 'rechazada' AND EXISTS (
                     SELECT 1 FROM ledger.entregas o LEFT JOIN ledger.entregas_recepciones ro ON ro.entrega_id = o.id
                      WHERE o.turno_id = ent.turno_id AND o.id <> ent.id AND coalesce(ro.resultado, 'por_recibir') <> 'rechazada'))`,
    )

    await revisar(
        '9.asiento_de_entrega_sin_entrega (un asiento entrega_caja cuyo origen no es una entrega de su empresa)',
        `SELECT a.id AS asiento_id, a.empresa_id, a.origen_id
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'entrega_caja' AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.entregas e WHERE e.id = a.origen_id AND e.empresa_id = a.empresa_id)`,
    )
    await revisar(
        '9.diferencia_conciliacion_mal_contabilizada (B3, §5.8: un asiento original por diferencia de su empresa, solo si se aplicó o se aprobó; de menos: cuentas del motivo al debe y el banco de la línea al haber; de más: al revés; nunca caja, otro banco, puente ni tránsito; Σ partes = monto)',
        `WITH a AS (
             SELECT a.id, a.empresa_id, a.origen_id FROM ledger.asientos a
              WHERE a.origen_tipo = 'diferencia_conciliacion' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
         )
         SELECT 'sin_diferencia' AS que, a.id AS asiento_id, a.origen_id, NULL::text AS detalle
           FROM a LEFT JOIN billing.diferencias_conciliacion d ON d.id = a.origen_id AND d.empresa_id = a.empresa_id
          WHERE d.id IS NULL
         UNION ALL
         SELECT 'asiento_duplicado', min(a.id), a.origen_id, count(*)::text FROM a GROUP BY a.origen_id HAVING count(*) > 1
         UNION ALL
         SELECT 'sin_aprobar', a.id, d.id, d.requiere_aprobacion::text
           FROM a JOIN billing.diferencias_conciliacion d ON d.id = a.origen_id AND d.empresa_id = a.empresa_id
          WHERE d.requiere_aprobacion
            AND NOT EXISTS (SELECT 1 FROM billing.diferencias_conciliacion_decisiones dd
                             WHERE dd.diferencia_id = d.id AND dd.decision = 'aprobada')
         UNION ALL
         SELECT 'movimientos', a.id, d.id,
                concat_ws('|', 'banco debe/haber=' || coalesce(b.debe, 0) || '/' || coalesce(b.haber, 0),
                          'motivo debe/haber=' || coalesce(o.debe, 0) || '/' || coalesce(o.haber, 0))
           FROM a JOIN billing.diferencias_conciliacion d ON d.id = a.origen_id AND d.empresa_id = a.empresa_id
           LEFT JOIN LATERAL (SELECT sum(m.debe) AS debe, sum(m.haber) AS haber FROM ledger.movimientos m
                               WHERE m.asiento_id = a.id AND m.cuenta_id = d.cuenta_id) b ON true
           LEFT JOIN LATERAL (SELECT sum(m.debe) AS debe, sum(m.haber) AS haber
                                FROM ledger.movimientos m
                               WHERE m.asiento_id = a.id AND m.cuenta_id <> d.cuenta_id) o ON true
          WHERE NOT (
                (SELECT count(*) FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE m.asiento_id = a.id AND m.cuenta_id <> d.cuenta_id
                    AND (${CAJA_O_BANCO('c.codigo')} OR c.codigo IN ('${PUENTE}', '${TRANSITO}'))) = 0
            AND (SELECT count(*) FROM ledger.movimientos m WHERE m.asiento_id = a.id AND m.cuenta_id = d.cuenta_id) = 1
            AND CASE d.sentido
                    WHEN 'menos' THEN coalesce(b.haber, 0) = d.monto AND coalesce(b.debe, 0) = 0
                                  AND coalesce(o.debe, 0) = d.monto AND coalesce(o.haber, 0) = 0
                    ELSE coalesce(b.debe, 0) = d.monto AND coalesce(b.haber, 0) = 0
                                  AND coalesce(o.haber, 0) = d.monto AND coalesce(o.debe, 0) = 0
                END)`,
    )

    /*
    | 4 · Cajas y bancos
    */
    await revisar(
        '4.caja_cerrada_no_cuadra (esperado = fondo + cobros (sin lo retenido) − egresos y compras al contado − pagos y anticipos (B8) a proveedores − depósitos del turno; diferencia = contado − esperado)',
        `WITH t AS (
             SELECT t.*, cj.cuenta_id, cj.empresa_id FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
              WHERE t.cerrado_en IS NOT NULL AND ${E('cj.empresa_id')}
         ), libro AS (
             -- lo que entró y salió de la cuenta de la caja por los pagos y egresos del turno antes del cierre
             SELECT t.id AS turno_id, coalesce(sum(m.debe - m.haber), 0) AS neto
               FROM t
               JOIN ledger.asientos a ON a.created_at <= t.cerrado_en
                    AND ((a.origen_tipo = 'pago' AND a.origen_id IN (SELECT id FROM billing.pagos WHERE turno_id = t.id))
                      OR (a.origen_tipo = 'egreso' AND a.origen_id IN (SELECT id FROM ledger.egresos WHERE turno_id = t.id))
                      -- fase 4 (§10.3): el depósito al banco baja el efectivo esperado del turno
                      OR (a.origen_tipo = 'deposito' AND a.origen_id IN (SELECT id FROM ledger.depositos WHERE turno_id = t.id))
                      -- fase 5 (§3.4): la compra al contado sale de la caja con el asiento de la compra (su
                      -- egreso no tiene asiento propio) y el pago a un proveedor en efectivo, con el suyo
                      OR (a.origen_tipo = 'compra'
                          AND a.origen_id IN (SELECT compra_id FROM ledger.egresos WHERE turno_id = t.id AND compra_id IS NOT NULL))
                      OR (a.origen_tipo = 'pago_proveedor'
                          AND a.origen_id IN (SELECT id FROM ledger.pagos_proveedores WHERE turno_id = t.id))
                      -- B8: el anticipo a un proveedor en efectivo sale del turno (su anulación antes del
                      -- cierre lo devuelve: el reverso lleva el mismo origen)
                      OR (a.origen_tipo = 'anticipo_proveedor'
                          AND a.origen_id IN (SELECT id FROM ledger.anticipos_proveedores WHERE turno_id = t.id)))
               JOIN ledger.movimientos m ON m.asiento_id = a.id AND m.cuenta_id = t.cuenta_id
              GROUP BY t.id
         ), dif AS (
             SELECT a.origen_id AS turno_id, sum(m.debe - m.haber) AS neto
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN t ON t.id = a.origen_id AND m.cuenta_id = t.cuenta_id
              WHERE a.origen_tipo = 'cierre_caja' AND a.reversa_de IS NULL
              GROUP BY 1
         )
         SELECT t.id AS turno_id, t.caja_id, t.fondo_inicial::text, t.esperado::text, t.contado::text,
                t.diferencia::text, coalesce(libro.neto, 0)::text AS libro_turno, coalesce(dif.neto, 0)::text AS asiento_diferencia
           FROM t LEFT JOIN libro ON libro.turno_id = t.id LEFT JOIN dif ON dif.turno_id = t.id
          WHERE t.esperado <> t.fondo_inicial + coalesce(libro.neto, 0)
             OR t.diferencia <> t.contado - t.esperado
             OR coalesce(dif.neto, 0) <> t.diferencia`,
    )
    await revisar(
        '4.fondo_esperado_mal_calculado (B1, §5.7: el fondo esperado de un turno = lo que quedó al cerrar el anterior de su caja (fondo_siguiente, o todo lo contado) o, en el primero, el fondo fijo de la caja o el de cobros de la empresa; los turnos de antes de B1 no lo tienen)',
        `WITH t AS (
             SELECT t.id, t.caja_id, t.fondo_inicial, t.fondo_esperado, cj.empresa_id, cj.fondo_fijo,
                    (SELECT p.id FROM ledger.cajas_turnos p WHERE p.caja_id = t.caja_id AND p.id < t.id AND p.cerrado_en IS NOT NULL
                      ORDER BY p.id DESC LIMIT 1) AS previo
               FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
              WHERE ${E('cj.empresa_id')} AND t.fondo_esperado IS NOT NULL
         )
         SELECT t.id AS turno_id, t.caja_id, t.fondo_esperado::text,
                coalesce(p.fondo_siguiente, p.contado, t.fondo_fijo,
                         (SELECT a.fondo_cobros FROM ledger.cajas_ajustes a WHERE a.empresa_id = t.empresa_id), 200.00)::text AS debia
           FROM t LEFT JOIN ledger.cajas_turnos p ON p.id = t.previo
          WHERE t.fondo_esperado <> CASE WHEN t.previo IS NOT NULL THEN coalesce(p.fondo_siguiente, p.contado)
                  ELSE coalesce(t.fondo_fijo, (SELECT a.fondo_cobros FROM ledger.cajas_ajustes a WHERE a.empresa_id = t.empresa_id), 200.00) END`,
    )
    if (opciones.exigirFondoEsperado) {
        await revisar(
            '4.apertura_con_fondo_distinto_del_esperado (B1: el turno abrió con un fondo distinto del que quedó al cerrar el anterior)',
            `SELECT t.id AS turno_id, t.caja_id, t.fondo_inicial::text, t.fondo_esperado::text
               FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
              WHERE ${E('cj.empresa_id')} AND t.fondo_esperado IS NOT NULL AND t.fondo_inicial <> t.fondo_esperado
                -- abrir caja (16 dic): la diferencia contada con motivo y su asiento apertura_caja por
                -- fondo_inicial − fondo_esperado en la cuenta de la caja es legítima (inv. 4.apertura_*)
                AND NOT (t.motivo_apertura IS NOT NULL AND EXISTS (
                        SELECT 1 FROM ledger.asientos a
                          JOIN ledger.movimientos m ON m.asiento_id = a.id AND m.cuenta_id = cj.cuenta_id
                         WHERE a.origen_tipo = 'apertura_caja' AND a.origen_id = t.id AND a.reversa_de IS NULL
                           AND a.empresa_id = cj.empresa_id
                         GROUP BY a.id HAVING sum(m.debe - m.haber) = t.fondo_inicial - t.fondo_esperado))`,
        )
    }
    await revisar(
        '4.apertura_mal_contabilizada (abrir caja, 16 dic: un turno con motivo_apertura tiene diferencia ≠ 0 y exactamente un asiento apertura_caja de su empresa, con la fecha de la apertura en Guatemala, sin reverso y con dos líneas: faltante 5.2.06 debe / caja haber, sobrante caja debe / 4.1.04 haber, por |fondo_inicial − fondo_esperado|, sin cliente; un turno sin motivo no tiene asiento de apertura; ningún asiento apertura_caja sin su turno)',
        `WITH t AS (
             SELECT t.id, t.fondo_inicial, t.fondo_esperado, t.motivo_apertura, t.abierto_en,
                    cj.empresa_id, cj.cuenta_id AS cuenta_caja
               FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
              WHERE ${E('cj.empresa_id')}
         ), asi AS (
             SELECT a.origen_id AS turno_id, count(*) AS asientos, min(a.id) AS asiento_id,
                    bool_and(a.empresa_id = t.empresa_id) AS misma_empresa,
                    bool_and(a.fecha = (t.abierto_en AT TIME ZONE 'America/Guatemala')::date) AS misma_fecha,
                    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)) AS reversos
               FROM ledger.asientos a JOIN t ON t.id = a.origen_id
              WHERE a.origen_tipo = 'apertura_caja' AND a.reversa_de IS NULL
              GROUP BY a.origen_id
         ), mov AS (
             SELECT asi.turno_id, count(*) AS lineas,
                    coalesce(sum(m.debe) FILTER (WHERE m.cuenta_id = t.cuenta_caja), 0) AS caja_debe,
                    coalesce(sum(m.haber) FILTER (WHERE m.cuenta_id = t.cuenta_caja), 0) AS caja_haber,
                    coalesce(sum(m.debe) FILTER (WHERE c.codigo = '${CUENTAS.FALTANTES_CAJA}'), 0) AS faltante,
                    coalesce(sum(m.haber) FILTER (WHERE c.codigo = '${CUENTAS.SOBRANTES_CAJA}'), 0) AS sobrante,
                    count(*) FILTER (WHERE m.cliente_id IS NOT NULL) AS con_cliente
               FROM asi JOIN t ON t.id = asi.turno_id
               JOIN ledger.movimientos m ON m.asiento_id = asi.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              GROUP BY asi.turno_id
         )
         SELECT t.id AS turno_id, t.fondo_inicial::text, t.fondo_esperado::text, t.motivo_apertura,
                coalesce(asi.asientos, 0)::int AS asientos, mov.lineas::int, mov.caja_debe::text, mov.caja_haber::text,
                mov.faltante::text, mov.sobrante::text
           FROM t LEFT JOIN asi ON asi.turno_id = t.id LEFT JOIN mov ON mov.turno_id = t.id
          WHERE (t.motivo_apertura IS NULL AND coalesce(asi.asientos, 0) <> 0)
             OR (t.motivo_apertura IS NOT NULL AND (
                    t.fondo_esperado IS NULL OR t.fondo_inicial = t.fondo_esperado
                 OR coalesce(asi.asientos, 0) <> 1 OR asi.reversos <> 0 OR NOT asi.misma_empresa OR NOT asi.misma_fecha
                 OR mov.lineas <> 2 OR mov.con_cliente <> 0
                 OR mov.caja_debe <> greatest(t.fondo_inicial - t.fondo_esperado, 0)
                 OR mov.sobrante <> greatest(t.fondo_inicial - t.fondo_esperado, 0)
                 OR mov.caja_haber <> greatest(t.fondo_esperado - t.fondo_inicial, 0)
                 OR mov.faltante <> greatest(t.fondo_esperado - t.fondo_inicial, 0)))
         UNION ALL
         SELECT a.origen_id, NULL, NULL, 'sin_turno', 1, NULL, NULL, NULL, NULL, NULL
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'apertura_caja' AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
                             WHERE t.id = a.origen_id AND cj.empresa_id = a.empresa_id)`,
    )
    await revisar(
        '4.entrega_de_turno_mal_calculada (B1: un turno cerrado con entregado_a deja fondo_siguiente + entregado_monto = contado y una entrega de ese monto (o más de una solo si las anteriores fueron rechazadas); un turno sin entregado_a no tiene entregas)',
        `WITH t AS (
             SELECT t.*, cj.empresa_id FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
              WHERE t.cerrado_en IS NOT NULL AND ${E('cj.empresa_id')}
         ), e AS (
             SELECT e.turno_id, count(*) AS entregas, count(*) FILTER (WHERE e.monto <> t.entregado_monto) AS monto_distinto,
                    count(*) FILTER (WHERE coalesce(r.resultado, 'por_recibir') <> 'rechazada') AS vigentes
               FROM ledger.entregas e JOIN t ON t.id = e.turno_id
               LEFT JOIN ledger.entregas_recepciones r ON r.entrega_id = e.id
              GROUP BY 1
         )
         SELECT t.id AS turno_id, t.contado::text, t.fondo_siguiente::text, t.entregado_monto::text, t.entregado_a,
                coalesce(e.entregas, 0)::int AS entregas, coalesce(e.vigentes, 0)::int AS vigentes
           FROM t LEFT JOIN e ON e.turno_id = t.id
          WHERE (t.entregado_a IS NOT NULL AND t.entregado_monto > 0
                 AND (t.fondo_siguiente + t.entregado_monto <> t.contado OR coalesce(e.entregas, 0) = 0
                      OR e.monto_distinto <> 0 OR e.vigentes > 1))
             OR ((t.entregado_a IS NULL OR coalesce(t.entregado_monto, 0) = 0) AND coalesce(e.entregas, 0) > 0)`,
    )
    await revisar(
        '4.caja_con_dos_turnos_abiertos',
        `SELECT caja_id, count(*)::int AS abiertos FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
          WHERE t.cerrado_en IS NULL AND ${E('cj.empresa_id')} GROUP BY caja_id HAVING count(*) > 1`,
    )
    await revisar(
        '4.saldo_de_caja_o_banco_distinto_de_sus_documentos (mayor = pagos (sin lo retenido) − egresos ± diferencias de cierre y de apertura con motivo ± reposiciones y conteos de caja chica (B9) + liquidaciones − entregas recibidas (B1) ± depósitos (sin los anulados, B5), traslados, devoluciones de saldo a favor vigentes (B5), partidas del extracto y diferencias al conciliar (B3) − pagos y anticipos vigentes (B8) a proveedores + ventas de activos − pagos de declaraciones)',
        `WITH docs AS (
             SELECT empresa_id, cuenta_id, sum(monto) AS saldo FROM (
                 SELECT p.empresa_id, p.monto - p.comision - p.retenido AS monto,
                        coalesce(cj.cuenta_id, cb.cuenta_id,
                                 CASE WHEN p.metodo IN ('pasarela', 'agente', 'debito')
                                      THEN (SELECT id FROM ledger.cuentas WHERE codigo = '${CUENTAS.BANCO_PRINCIPAL}') END) AS cuenta_id
                   FROM billing.pagos p
                   LEFT JOIN ledger.cajas cj ON cj.id = p.caja_id
                   LEFT JOIN billing.cuentas_bancarias cb ON cb.id = p.cuenta_bancaria_id
                  WHERE p.estado = 'registrado' AND NOT p.historico AND p.proveedor_cobro_id IS NULL AND ${E('p.empresa_id')}
                 UNION ALL
                 SELECT e.empresa_id, -e.monto, coalesce(cj.cuenta_id, b.cuenta_id, cb.cuenta_id)
                   FROM ledger.egresos e
                   LEFT JOIN ledger.cajas cj ON cj.id = e.caja_id
                   LEFT JOIN ledger.bancos b ON b.id = e.banco_id
                   LEFT JOIN billing.cuentas_bancarias cb ON cb.id = e.cuenta_bancaria_id
                  WHERE ${E('e.empresa_id')} AND NOT EXISTS (SELECT 1 FROM ledger.egresos_anulaciones x WHERE x.egreso_id = e.id)
                 UNION ALL
                 SELECT cj.empresa_id, t.diferencia, cj.cuenta_id
                   FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
                  WHERE t.cerrado_en IS NOT NULL AND ${E('cj.empresa_id')}
                 UNION ALL
                 -- abrir caja (16 dic): la diferencia de apertura con motivo ajusta el efectivo de la caja
                 -- (sin motivo, cliente de antes, no tiene asiento ni cuenta aquí)
                 SELECT cj.empresa_id, t.fondo_inicial - t.fondo_esperado, cj.cuenta_id
                   FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
                  WHERE t.motivo_apertura IS NOT NULL AND ${E('cj.empresa_id')}
                 UNION ALL
                 -- asientos manuales (ajuste) contra caja o bancos y sus reversos: son su propio documento
                 SELECT a.empresa_id, m.debe - m.haber, m.cuenta_id
                   FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                   JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE a.origen_tipo = 'ajuste' AND ${E('a.empresa_id')} AND ${CAJA_O_BANCO('c.codigo')}
                 UNION ALL
                 -- fase 4: la liquidación del proveedor entra al banco por el neto
                 SELECT l.empresa_id, l.neto, l.cuenta_id FROM ledger.liquidaciones_cobro l WHERE ${E('l.empresa_id')}
                 UNION ALL
                 -- B1 (§5.7): la entrega recibida («Recibí») sale de la caja de cobros hacia la custodia
                 SELECT e.empresa_id, -e.monto, cj.cuenta_id FROM ledger.entregas e
                   JOIN ledger.cajas cj ON cj.id = e.caja_id
                   JOIN ledger.entregas_recepciones r ON r.entrega_id = e.id AND r.resultado = 'recibida'
                  WHERE ${E('e.empresa_id')}
                 UNION ALL
                 -- depósito: sale de la caja al depositar (el de la custodia, B1, sale de 1.1.15, no de una caja);
                 -- entra al banco del documento cuando llega (al conciliar)
                 -- (B5: el depósito anulado devuelve el efectivo a su caja: no cuenta)
                 SELECT d.empresa_id, -d.monto, cj.cuenta_id FROM ledger.depositos d JOIN ledger.cajas cj ON cj.id = d.caja_id
                  WHERE ${E('d.empresa_id')} AND NOT ${depositoAnulado('d.id')}
                 UNION ALL
                 SELECT d.empresa_id, d.monto, d.cuenta_id FROM ledger.depositos d
                  WHERE ${E('d.empresa_id')}
                    AND ${llegadaViva("'deposito'", 'd.id')}
                 UNION ALL
                 SELECT t.empresa_id, -t.monto, t.cuenta_origen_id FROM ledger.traslados t WHERE ${E('t.empresa_id')}
                 UNION ALL
                 SELECT t.empresa_id, t.monto, t.cuenta_destino_id FROM ledger.traslados t
                  WHERE ${E('t.empresa_id')}
                    AND ${llegadaViva("'traslado'", 't.id')}
                 UNION ALL
                 -- partida del extracto sin documento (comisión, interés): el monto de su línea en su cuenta
                 SELECT el.empresa_id, el.monto, el.cuenta_id FROM ledger.extractos_lineas el
                  WHERE ${E('el.empresa_id')}
                    AND EXISTS (SELECT 1 FROM ledger.asientos a WHERE a.origen_tipo = 'banco' AND a.origen_id = el.id
                                 AND a.reversa_de IS NULL
                                 AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id))
                 UNION ALL
                 -- B9 (§5.7): la reposición entra a la caja chica y sale del banco (la custodia 1.1.15 no es caja ni banco)
                 SELECT r.empresa_id, r.monto, cj.cuenta_id FROM ledger.reposiciones r
                   JOIN ledger.cajas cj ON cj.id = r.caja_id WHERE ${E('r.empresa_id')}
                 UNION ALL
                 SELECT r.empresa_id, -r.monto, r.cuenta_id FROM ledger.reposiciones r
                   JOIN ledger.cuentas rc ON rc.id = r.cuenta_id
                  WHERE ${E('r.empresa_id')} AND ${CAJA_O_BANCO('rc.codigo')}
                 UNION ALL
                 -- B9: la diferencia de un conteo de caja chica (faltante o sobrante) ajusta su efectivo
                 SELECT k.empresa_id, k.diferencia, cj.cuenta_id FROM ledger.conteos_caja k
                   JOIN ledger.cajas cj ON cj.id = k.caja_id WHERE ${E('k.empresa_id')}
                 UNION ALL
                 -- B3 (§5.8): la diferencia aceptada al conciliar mueve el banco de su línea (de menos sale,
                 -- de más entra) mientras su asiento esté vigente; lo pendiente o rechazado no tiene asiento
                 SELECT d.empresa_id, CASE d.sentido WHEN 'menos' THEN -d.monto ELSE d.monto END, d.cuenta_id
                   FROM billing.diferencias_conciliacion d
                  WHERE ${E('d.empresa_id')}
                    AND EXISTS (SELECT 1 FROM ledger.asientos a
                                 WHERE a.origen_tipo = 'diferencia_conciliacion' AND a.origen_id = d.id
                                   AND a.reversa_de IS NULL
                                   AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id))
                 UNION ALL
                 -- fase 5: pago a un proveedor (vigente) desde su caja, banco o cuenta bancaria; el egreso de
                 -- una compra al contado ya está arriba (su dinero sale con el asiento de la compra)
                 SELECT pp.empresa_id, -pp.monto, pp.cuenta_id FROM ledger.pagos_proveedores pp
                  WHERE ${E('pp.empresa_id')}
                    AND NOT EXISTS (SELECT 1 FROM ledger.pagos_proveedores_anulaciones x WHERE x.pago_id = pp.id)
                 UNION ALL
                 -- B8: el anticipo a un proveedor (vigente) sale de su caja, banco o cuenta bancaria; anulado, vuelve
                 SELECT ap.empresa_id, -ap.monto, ap.cuenta_id FROM ledger.anticipos_proveedores ap
                  WHERE ${E('ap.empresa_id')} AND NOT ${anticipoProveedorAnulado('ap.id')}
                 UNION ALL
                 -- fase 7 PR B: el pago de una declaración sale de su caja o banco por el total (impuesto, mora y multa)
                 SELECT a.empresa_id, m.debe - m.haber, m.cuenta_id
                   FROM fiscal.declaraciones_pagos dp JOIN ledger.asientos a ON a.id = dp.asiento_id
                   JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE ${E('a.empresa_id')} AND ${CAJA_O_BANCO('c.codigo')}
                 UNION ALL
                 -- fase 7 PR C: el reverso de un pago anulado devuelve el total a su caja o banco
                 SELECT a.empresa_id, m.debe - m.haber, m.cuenta_id
                   FROM fiscal.declaraciones_pagos_anulaciones x JOIN ledger.asientos a ON a.id = x.asiento_id
                   JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE ${E('a.empresa_id')} AND ${CAJA_O_BANCO('c.codigo')}
                 UNION ALL
                 -- B5: la devolución de saldo a favor vigente sale del banco de su cuenta bancaria
                 SELECT d.empresa_id, -d.monto, d.cuenta_id FROM billing.devoluciones_saldo d
                  WHERE ${E('d.empresa_id')} AND NOT ${devolucionAnulada('d.id')}
                 UNION ALL
                 -- venta de un activo: su precio (sin IVA) a la cuenta bancaria de la baja
                 SELECT ac.empresa_id, b.precio_venta, b.cuenta_cobro_id
                   FROM ledger.activos_bajas b JOIN ledger.activos ac ON ac.id = b.activo_id
                  WHERE ${E('ac.empresa_id')} AND b.tipo = 'venta'
             ) x (empresa_id, monto, cuenta_id) GROUP BY 1, 2
         ), libro AS (
             SELECT a.empresa_id, m.cuenta_id, sum(m.debe - m.haber) AS saldo
               FROM ledger.movimientos m
               JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE ${CAJA_O_BANCO('c.codigo')} AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(libro.empresa_id, docs.empresa_id) AS empresa_id,
                (SELECT codigo FROM ledger.cuentas WHERE id = coalesce(libro.cuenta_id, docs.cuenta_id)) AS cuenta,
                coalesce(libro.saldo, 0)::text AS mayor, coalesce(docs.saldo, 0)::text AS documentos
           FROM libro FULL JOIN docs ON docs.empresa_id = libro.empresa_id AND docs.cuenta_id = libro.cuenta_id
          WHERE coalesce(libro.saldo, 0) <> coalesce(docs.saldo, 0)`,
    )

    /*
    | 7 · Cierres: un mes cerrado no cambia (su foto guardada = lo que hay hoy en el libro)
    */
    await revisar(
        '7.asiento_en_mes_cerrado (creado después del cierre vigente)',
        `SELECT a.id, a.empresa_id, to_char(a.fecha, 'YYYY-MM-DD') AS fecha, c.id AS cierre_id
           FROM ledger.asientos a
           JOIN ledger.cierres_mensuales c ON c.empresa_id = a.empresa_id
                AND date_trunc('month', a.fecha) = c.periodo AND a.created_at > c.cerrado_en
          WHERE ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_mensuales r WHERE r.cierre_id = c.id)`,
    )
    // Un cierre sin `resumen` no tiene foto con qué comparar: la columna es nullable desde que se
    // agregó (1792164046875, sin relleno para los cierres anteriores) y el ayudante `cerrarMes` de las
    // pruebas de semana 1 inserta el cierre a mano sin ella. `CerrarPeriodo` siempre la escribe. Ese
    // mes lo sigue cubriendo `7.asiento_en_mes_cerrado`.
    const vigentes = await filas(
        `SELECT c.id, c.empresa_id, to_char(c.periodo, 'YYYY-MM-DD') AS periodo, c.resumen
           FROM ledger.cierres_mensuales c
          WHERE ${E('c.empresa_id')} AND c.resumen IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_mensuales r WHERE r.cierre_id = c.id)`,
    )
    for (const cierre of vigentes) {
        const ahora = await resumenDelMes(
            clienteLectura ?? db.connection(),
            String(cierre.periodo),
            Number(cierre.empresa_id),
        )
        const guardado = normalizarResumen(cierre.resumen)
        const actual = normalizarResumen(ahora)
        if (JSON.stringify(guardado) !== JSON.stringify(actual)) {
            violaciones.push({
                invariante: '7.mes_cerrado_cambio (resumen guardado ≠ libro actual)',
                detalle: { cierre_id: cierre.id, guardado, actual },
            })
        }
    }

    /*
    | 12 · FEL (localización fiscal §8.3 y §10.1)
    */
    await revisar(
        '12.iva_por_certificar_distinto (2.1.11 = Σ IVA de avisos sin DTE certificado − notas internas − IVA castigado − IVA pasado a 4.3.01 por cajas sin factura (B11) + IVA recuperado por pagos vigentes)',
        `WITH esperado AS (
             SELECT empresa_id, sum(monto) AS monto FROM (
             -- H17: el IVA de lo recuperado de un castigo vuelve a 2.1.11 (anular el pago lo saca)
             SELECT rc.empresa_id, sum(rc.iva) AS monto
               FROM ledger.recuperaciones_castigo rc JOIN billing.pagos p ON p.id = rc.pago_id
              WHERE p.estado = 'registrado' AND ${E('rc.empresa_id')}
              GROUP BY 1
             UNION ALL
             SELECT f.empresa_id,
                    sum(f.iva - coalesce((SELECT sum(n.iva) FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')}), 0)
                        -- fase 4 (§10.1, §10.9): lo castigado de un aviso sin DTE sale de 2.1.11
                        - coalesce((SELECT sum(cf.iva) FROM ledger.castigos_facturas cf WHERE cf.factura_id = f.id), 0)
                        -- B11: el IVA que pasó a 4.3.01 con la factura cobrada solo en cajas sin factura
                        - coalesce((SELECT sum(nf.iva) FROM billing.facturas_no_fiscales nf WHERE nf.factura_id = f.id
                                      AND NOT EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones nx WHERE nx.no_fiscal_id = nf.id)), 0)) AS monto
               FROM billing.facturas f
              WHERE f.aviso_cobro AND f.estado <> 'anulada' AND ${E('f.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM fiscal.dte d
                                 WHERE d.documento_id = f.id
                                   AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                                   AND d.estado IN ('certificado', 'anulacion_pendiente'))
              GROUP BY 1
             ) e GROUP BY 1
         ), libro AS (
             SELECT a.empresa_id, sum(m.haber - m.debe) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${IVA_TRANSICION}' AND ${E('a.empresa_id')}
              GROUP BY 1
         )
         SELECT coalesce(e.empresa_id, l.empresa_id) AS empresa_id, coalesce(e.monto, 0)::text AS esperado,
                coalesce(l.monto, 0)::text AS libro
           FROM esperado e FULL JOIN libro l ON l.empresa_id = e.empresa_id
          WHERE coalesce(e.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '12.por_certificar_con_asiento_o_evento (no se considera emitida sin certificar)',
        `SELECT f.id, f.empresa_id FROM billing.facturas f
          WHERE f.estado = 'por_certificar' AND ${E('f.empresa_id')}
            AND (EXISTS (SELECT 1 FROM ledger.asientos a WHERE a.origen_tipo = 'factura' AND a.origen_id = f.id)
                 OR EXISTS (SELECT 1 FROM audit.outbox o WHERE o.evento = 'factura.emitida'
                             AND (o.payload->>'factura_id')::bigint = f.id))`,
    )
    await revisar(
        '12.reclasificacion_sin_dte_certificado (2.1.11 / 2.1.02 solo al certificar)',
        `SELECT a.id, a.origen_id AS dte_id, d.estado
           FROM ledger.asientos a LEFT JOIN fiscal.dte d ON d.id = a.origen_id
          WHERE a.origen_tipo = 'reclasificacion' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)
            AND (d.id IS NULL OR d.estado NOT IN ('certificado', 'anulacion_pendiente') OR d.empresa_id <> a.empresa_id)`,
    )
    await revisar(
        '12.dte_certificado_sin_autorizacion o duplicado por documento',
        `SELECT d.documento_tipo, d.documento_id, count(*)::int AS vigentes,
                bool_or(d.estado = 'certificado' AND d.autorizacion IS NULL) AS sin_autorizacion
           FROM fiscal.dte d
          WHERE d.estado <> 'rechazado' AND ${E('d.empresa_id')}
          GROUP BY 1, 2
         HAVING count(*) > 1 OR bool_or(d.estado = 'certificado' AND d.autorizacion IS NULL)`,
    )

    /*
    | 12 · FEL, estrictos por documento (auditor de la fase 3). El check de arriba compara 2.1.11 por
    | empresa; estos lo bajan a cada documento para que dos errores de signo contrario no se cancelen.
    */
    const DOC_DTE = `CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END`
    await revisar(
        '12.iva_por_certificar_del_documento (por aviso: 2.1.11 propio = iva − notas internas − IVA castigado − IVA pasado a 4.3.01 (B11) sin DTE certificado; 0 si certificado o anulado)',
        `WITH x AS (
             SELECT f.id, f.estado, f.iva,
                    coalesce((SELECT sum(n.iva) FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')}), 0) AS iva_notas,
                    coalesce((SELECT sum(cf.iva) FROM ledger.castigos_facturas cf WHERE cf.factura_id = f.id), 0) AS iva_castigado,
                    -- B11: el IVA que la marca vigente de «fuera de la SAT» pasó a 4.3.01 (asiento recibo_interno)
                    coalesce((SELECT sum(nf.iva) FROM billing.facturas_no_fiscales nf WHERE nf.factura_id = f.id
                                AND NOT EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones nx WHERE nx.no_fiscal_id = nf.id)), 0) AS iva_fuera_sat,
                    EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_id = f.id AND d.documento_tipo = ${DOC_DTE}
                              AND d.estado IN ('certificado', 'anulacion_pendiente')) AS certificado,
                    (SELECT coalesce(sum(m.haber - m.debe), 0)
                       FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                       JOIN ledger.cuentas c ON c.id = m.cuenta_id
                      WHERE c.codigo = '${IVA_TRANSICION}'
                        AND ((a.origen_tipo IN ('factura', 'mora') AND a.origen_id = f.id)
                          OR (a.origen_tipo = 'nota_credito'
                              AND a.origen_id IN (SELECT n.id FROM billing.notas_credito n WHERE n.factura_id = f.id))
                          OR (a.origen_tipo = 'recibo_interno'
                              AND a.origen_id IN (SELECT nf.id FROM billing.facturas_no_fiscales nf WHERE nf.factura_id = f.id))
                          OR (a.origen_tipo = 'reclasificacion'
                              AND a.origen_id IN (SELECT d.id FROM fiscal.dte d
                                                   WHERE d.documento_id = f.id AND d.documento_tipo = ${DOC_DTE})))) AS libro
               FROM billing.facturas f
              WHERE f.aviso_cobro AND ${E('f.empresa_id')} AND ${C('f.cliente_id')}
         )
         -- el asiento del castigo es de varias facturas: a cada una le toca su castigos_facturas.iva (su
         -- total lo revisa 13.castigo_mal_contabilizado)
         SELECT id, estado, certificado, iva::text, iva_notas::text, iva_castigado::text, iva_fuera_sat::text,
                (libro - iva_castigado)::text AS iva_por_certificar_libro
           FROM x
          WHERE libro - iva_castigado <> CASE WHEN estado = 'anulada' OR certificado THEN 0 ELSE iva - iva_notas - iva_castigado - iva_fuera_sat END`,
    )
    await revisar(
        '12.movimiento_en_2.1.11_de_origen_inesperado (solo avisos, sus notas, su reclasificación, su castigo y el IVA recuperado de un castigo)',
        `SELECT a.id, a.origen_tipo, a.origen_id, m.debe::text, m.haber::text
           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
           LEFT JOIN billing.facturas f ON a.origen_tipo IN ('factura', 'mora') AND f.id = a.origen_id
           LEFT JOIN billing.notas_credito n ON a.origen_tipo = 'nota_credito' AND n.id = a.origen_id
           LEFT JOIN billing.facturas fn ON fn.id = n.factura_id
          WHERE c.codigo = '${IVA_TRANSICION}' AND ${E('a.empresa_id')}
            AND NOT (a.origen_tipo = 'reclasificacion'
                     -- fase 4: el castigo de un aviso sin DTE debita 2.1.11 por su IVA
                     OR (a.origen_tipo = 'castigo' AND m.debe > 0
                         AND EXISTS (SELECT 1 FROM ledger.castigos_facturas cf JOIN billing.facturas fc ON fc.id = cf.factura_id
                                      WHERE cf.castigo_id = a.origen_id AND cf.iva > 0 AND fc.aviso_cobro))
                     -- H17: el pago que recupera un castigo con IVA lo devuelve a 2.1.11 (Haber; su reverso, Debe).
                     -- El monto exacto lo revisa 13.recuperacion_mal_contabilizada
                     OR (a.origen_tipo = 'pago' AND (m.haber > 0) = (a.reversa_de IS NULL)
                         AND EXISTS (SELECT 1 FROM ledger.recuperaciones_castigo rc
                                      WHERE rc.pago_id = a.origen_id AND rc.iva > 0))
                     OR (a.origen_tipo IN ('factura', 'mora') AND f.aviso_cobro)
                     -- B11: la reclasificación de una factura cobrada solo en cajas sin factura (la revisa 28.recibo_interno_mal_contabilizado)
                     OR a.origen_tipo = 'recibo_interno'
                     OR (a.origen_tipo = 'nota_credito' AND fn.aviso_cobro))`,
    )
    await revisar(
        '12.reclasificacion_mal_formada (2 movimientos: Debe 2.1.11 = Haber 2.1.02, de un DTE de aviso de la misma empresa)',
        `WITH r AS (
             SELECT a.id, a.empresa_id, a.origen_id,
                    count(*) AS n,
                    sum(CASE WHEN c.codigo = '${IVA_TRANSICION}' THEN m.debe ELSE 0 END) AS debe_transicion,
                    sum(CASE WHEN c.codigo = '${IVA}' THEN m.haber ELSE 0 END) AS haber_debito,
                    sum(m.debe) AS debe
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'reclasificacion' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
              GROUP BY a.id
         )
         SELECT r.id, r.origen_id AS dte_id, r.n::int, r.debe_transicion::text, r.haber_debito::text,
                d.documento_tipo, f.aviso_cobro
           FROM r LEFT JOIN fiscal.dte d ON d.id = r.origen_id
           LEFT JOIN billing.facturas f ON f.id = d.documento_id AND d.documento_tipo IN ('factura', 'nota_debito')
          WHERE r.n <> 2 OR r.debe_transicion <> r.debe OR r.haber_debito <> r.debe OR r.debe <= 0
             OR f.id IS NULL OR NOT f.aviso_cobro OR f.empresa_id <> r.empresa_id
             OR (SELECT count(*) FROM ledger.asientos o
                  WHERE o.origen_tipo = 'reclasificacion' AND o.origen_id = r.origen_id AND o.reversa_de IS NULL) > 1`,
    )
    await revisar(
        '12.reclasificacion_distinta_del_iva_del_dte (H5: libro de ventas = 2.1.02; el DTE certifica d.iva)',
        `SELECT a.id, d.id AS dte_id, d.iva::text AS iva_dte,
                (SELECT sum(m.debe) FROM ledger.movimientos m WHERE m.asiento_id = a.id)::text AS reclasificado
           FROM ledger.asientos a JOIN fiscal.dte d ON d.id = a.origen_id
          WHERE a.origen_tipo = 'reclasificacion' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
            AND (SELECT sum(m.debe) FROM ledger.movimientos m WHERE m.asiento_id = a.id) <> d.iva`,
    )
    await revisar(
        '12.aviso_certificado_sin_reclasificacion (DTE certificado de un aviso con IVA pendiente sin su 2.1.11 / 2.1.02)',
        `SELECT d.id AS dte_id, f.id AS factura_id, f.iva::text
           FROM fiscal.dte d JOIN billing.facturas f ON f.id = d.documento_id
          WHERE d.documento_tipo IN ('factura', 'nota_debito') AND d.estado IN ('certificado', 'anulacion_pendiente')
            AND f.aviso_cobro AND ${E('f.empresa_id')}
            AND f.iva - coalesce((SELECT sum(n.iva) FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')}), 0) > 0
            AND NOT EXISTS (SELECT 1 FROM ledger.asientos a
                             WHERE a.origen_tipo = 'reclasificacion' AND a.origen_id = d.id AND a.reversa_de IS NULL
                               AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id))`,
    )
    await revisar(
        '12.dte_anulado_con_documento_vivo (el DTE solo se anula junto con su factura o mora)',
        `SELECT d.id AS dte_id, d.documento_tipo, d.documento_id, f.estado
           FROM fiscal.dte d JOIN billing.facturas f ON f.id = d.documento_id
          WHERE d.documento_tipo IN ('factura', 'nota_debito') AND d.estado = 'anulado'
            AND f.estado <> 'anulada' AND ${E('d.empresa_id')}`,
    )
    await revisar(
        '12.dte_distinto_del_documento (empresa y tipo del DTE = los de su documento; total e IVA de la NCRE = los de su nota, referida a un DTE certificado)',
        `SELECT d.id AS dte_id, d.documento_tipo, d.documento_id, d.total::text, d.iva::text,
                coalesce(f.total, n.monto)::text AS total_documento, coalesce(f.iva, n.iva)::text AS iva_documento
           FROM fiscal.dte d
           LEFT JOIN billing.facturas f ON d.documento_tipo IN ('factura', 'nota_debito') AND f.id = d.documento_id
           LEFT JOIN billing.notas_credito n ON d.documento_tipo = 'nota_credito' AND n.id = d.documento_id
          WHERE ${E('d.empresa_id')}
            AND (coalesce(f.id, n.id) IS NULL
                 OR d.empresa_id <> coalesce(f.empresa_id, n.empresa_id)
                 -- el DTE de una factura o mora se certifica por el neto: lo revisa 12.dte_distinto_del_neto
                 OR (d.documento_tipo = 'nota_credito' AND (d.total <> n.monto OR d.iva <> n.iva))
                 OR (d.documento_tipo = 'factura' AND f.tipo <> 'servicio')
                 OR (d.documento_tipo = 'nota_debito' AND (f.tipo <> 'mora' OR d.tipo_dte <> 'NDEB'))
                 OR (d.documento_tipo = 'nota_credito' AND (d.tipo_dte <> 'NCRE' OR NOT EXISTS (
                        SELECT 1 FROM fiscal.dte o WHERE o.documento_tipo IN ('factura', 'nota_debito') AND o.documento_id = n.factura_id
                           AND o.autorizacion IS NOT NULL AND o.autorizacion = d.referencia->>'autorizacion'))))`,
    )

    await revisar(
        '12.dte_distinto_del_neto (decisión del líder, H5 y H11: DTE de factura o mora = bruto − notas emitidas antes del DTE y sin NCRE propia, total e IVA exactos)',
        `WITH x AS (
             SELECT d.id AS dte_id, d.estado, f.id AS factura_id, d.total, d.iva, f.total AS bruto, f.iva AS iva_bruto,
                    coalesce((SELECT sum(n.monto) FROM billing.notas_credito n
                               WHERE n.factura_id = f.id AND n.created_at < d.created_at
                                 AND NOT EXISTS (SELECT 1 FROM billing.notas_credito_anulaciones xa
                                                  WHERE xa.nota_id = n.id AND xa.anulado_en < d.created_at)
                                 AND NOT EXISTS (SELECT 1 FROM fiscal.dte o
                                                  WHERE o.documento_tipo = 'nota_credito' AND o.documento_id = n.id)), 0) AS notas,
                    coalesce((SELECT sum(n.iva) FROM billing.notas_credito n
                               WHERE n.factura_id = f.id AND n.created_at < d.created_at
                                 AND NOT EXISTS (SELECT 1 FROM billing.notas_credito_anulaciones xa
                                                  WHERE xa.nota_id = n.id AND xa.anulado_en < d.created_at)
                                 AND NOT EXISTS (SELECT 1 FROM fiscal.dte o
                                                  WHERE o.documento_tipo = 'nota_credito' AND o.documento_id = n.id)), 0) AS iva_notas
               FROM fiscal.dte d JOIN billing.facturas f ON f.id = d.documento_id
              WHERE d.documento_tipo IN ('factura', 'nota_debito') AND ${E('d.empresa_id')}
         )
         SELECT dte_id, estado, factura_id, total::text, iva::text, (bruto - notas)::text AS total_neto,
                (iva_bruto - iva_notas)::text AS iva_neto
           FROM x
          WHERE total <> bruto - notas OR iva <> iva_bruto - iva_notas`,
    )
    await revisar(
        '12.nota_interna_sobre_documento_certificado (después del DTE, la nota de un documento certificado es NCRE)',
        `SELECT n.id AS nota_id, n.factura_id, d.id AS dte_id, d.estado
           FROM billing.notas_credito n
           JOIN billing.facturas f ON f.id = n.factura_id
           JOIN fiscal.dte d ON d.documento_id = f.id
                AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
          WHERE ${E('n.empresa_id')} AND ${C('n.cliente_id')}
            AND d.estado IN ('certificado', 'anulacion_pendiente', 'anulado')
            AND n.created_at > d.created_at
            AND NOT EXISTS (SELECT 1 FROM fiscal.dte o WHERE o.documento_tipo = 'nota_credito' AND o.documento_id = n.id)`,
    )

    if ((await notaAnuladaSql())('n') !== 'false') {
        await revisar(
            '9.nota_anulada_mal (reverso espejo exacto de su asiento, NCRE rechazada en definitivo, una sola anulación)',
            `WITH x AS (
                 SELECT n.id AS nota_id, n.empresa_id, n.cliente_id,
                        (SELECT count(*) FROM billing.notas_credito_anulaciones a WHERE a.nota_id = n.id) AS anulaciones,
                        (SELECT min(a.asiento_id) FROM billing.notas_credito_anulaciones a WHERE a.nota_id = n.id) AS reverso_id,
                        (SELECT min(o.id) FROM ledger.asientos o
                          WHERE o.origen_tipo = 'nota_credito' AND o.origen_id = n.id AND o.reversa_de IS NULL) AS original_id,
                        (SELECT count(*) FROM ledger.asientos o
                          WHERE o.origen_tipo = 'nota_credito' AND o.origen_id = n.id AND o.reversa_de IS NULL) AS originales
                   FROM billing.notas_credito n
                  WHERE ${E('n.empresa_id')} AND ${anulada('n')}
             ), lado AS (
                 -- original + reverso, por cuenta y cliente: todo en cero si el reverso es su espejo exacto
                 SELECT x.nota_id, m.cuenta_id, m.cliente_id, sum(m.debe - m.haber) AS dif
                   FROM x JOIN ledger.movimientos m ON m.asiento_id IN (x.original_id, x.reverso_id)
                  GROUP BY 1, 2, 3
             )
             SELECT x.nota_id, x.anulaciones::int, x.originales::int, x.original_id, x.reverso_id,
                    r.reversa_de, r.origen_tipo AS origen_reverso, r.origen_id AS origen_id_reverso,
                    r.empresa_id AS empresa_reverso, x.empresa_id,
                    (SELECT count(*) FROM lado WHERE lado.nota_id = x.nota_id AND lado.dif <> 0)::int AS cuentas_distintas,
                    (SELECT string_agg(d.estado || CASE WHEN d.definitivo THEN '/def' ELSE '' END, ',')
                       FROM fiscal.dte d WHERE d.documento_tipo = 'nota_credito' AND d.documento_id = x.nota_id) AS dte,
                    c.modo AS fel_modo
               FROM x
               LEFT JOIN ledger.asientos r ON r.id = x.reverso_id
               LEFT JOIN fiscal.fel_configuracion c ON c.empresa_id = x.empresa_id
              WHERE x.anulaciones <> 1 OR x.originales <> 1 OR r.id IS NULL
                 OR r.reversa_de IS DISTINCT FROM x.original_id
                 OR r.origen_tipo <> 'nota_credito' OR r.origen_id IS DISTINCT FROM x.nota_id
                 OR r.empresa_id <> x.empresa_id
                 OR (SELECT count(*) FROM ledger.asientos o WHERE o.reversa_de = x.original_id) <> 1
                 OR EXISTS (SELECT 1 FROM lado WHERE lado.nota_id = x.nota_id AND lado.dif <> 0)
                 -- el reverso mueve a los mismos clientes que el original y a ninguno más
                 OR EXISTS (SELECT 1 FROM ledger.movimientos m WHERE m.asiento_id = x.reverso_id
                              AND m.cliente_id IS DISTINCT FROM x.cliente_id AND m.cliente_id IS NOT NULL)
                 -- su NCRE: rechazada en definitivo, nunca certificada (ni en curso)
                 OR EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_tipo = 'nota_credito' AND d.documento_id = x.nota_id
                              AND NOT (d.estado = 'rechazado' AND d.definitivo))
                 -- sin DTE: en obligatoria ninguna (decisión B: la diferencia de cobro ya no es una nota que el pago
                 -- anulado anule); fuera de obligatoria, una nota interna
                 OR (NOT EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_tipo = 'nota_credito' AND d.documento_id = x.nota_id)
                     AND coalesce(c.modo, 'desactivada') = 'obligatoria')
                 -- ninguna nota se anula por un pago (era H13)
                 OR EXISTS (SELECT 1 FROM billing.notas_credito_anulaciones xa WHERE xa.nota_id = x.nota_id AND xa.pago_id IS NOT NULL)`,
        )
    }

    await revisar(
        '12.aplicacion_durante_anulacion_pendiente (H6: entre el inicio de la anulación del DTE y la respuesta del certificador la factura no recibe pagos ni aplicaciones)',
        `WITH ventana AS (
             SELECT d.id AS dte_id, d.documento_id AS factura_id, ini.created_at AS desde,
                    (SELECT min(i.enviado_en) FROM fiscal.dte_intentos i
                      WHERE i.dte_id = d.id AND i.operacion = 'anular' AND i.resultado IN ('anulado', 'rechazado')
                        AND i.enviado_en >= ini.created_at) AS hasta
               FROM fiscal.dte d
               JOIN audit.cambios ini ON ini.entidad_tipo = 'dte' AND ini.entidad_id = d.id AND ini.campo = 'estado'
                    AND ini.despues = '"anulacion_pendiente"'::jsonb
              WHERE d.documento_tipo IN ('factura', 'nota_debito') AND ${E('d.empresa_id')}
         )
         SELECT v.dte_id, v.factura_id, a.id AS aplicacion_id, a.pago_id, a.monto::text,
                to_char(v.desde, 'YYYY-MM-DD HH24:MI:SS.US') AS desde, to_char(a.created_at, 'YYYY-MM-DD HH24:MI:SS.US') AS aplicada
           FROM ventana v JOIN billing.pagos_aplicaciones a ON a.factura_id = v.factura_id
          -- la respuesta del certificador cierra la ventana: lo que se aplica en esa misma transacción (al
          -- rechazarse la anulación) ya no está en la pendiente
          WHERE a.created_at >= v.desde AND (v.hasta IS NULL OR a.created_at < v.hasta)`,
    )
    await revisar(
        '12.anulacion_rechazada_con_anticipo_sin_aplicar (el DTE volvió de anulacion_pendiente a certificado y el anticipo del cliente no se aplicó a esa deuda)',
        `WITH ant AS (
             SELECT a.empresa_id, m.cliente_id, sum(m.haber - m.debe) AS saldo
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${ANTICIPOS}' AND ${E('a.empresa_id')}
              GROUP BY 1, 2 HAVING sum(m.haber - m.debe) > 0
         )
         SELECT d.id AS dte_id, f.id AS factura_id, f.cliente_id, (f.total - f.pagado)::text AS pendiente,
                ant.saldo::text AS anticipo
           FROM fiscal.dte d
           JOIN billing.facturas f ON f.id = d.documento_id
                AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
           JOIN ant ON ant.empresa_id = f.empresa_id AND ant.cliente_id = f.cliente_id
          WHERE d.estado = 'certificado' AND ${E('d.empresa_id')}
            AND f.estado IN ${ESTADOS_PENDIENTES} AND f.total > f.pagado
            AND EXISTS (SELECT 1 FROM fiscal.dte_intentos i
                         WHERE i.dte_id = d.id AND i.operacion = 'anular' AND i.resultado = 'rechazado')`,
    )

    /*
    | 13 · Fase 4: cobros por liquidar, depósitos y traslados, extractos y conciliación, cartera
    |      (localización fiscal §10.3 y §10.9)
    */
    await revisar(
        '13.cobros_por_liquidar_distinto (por proveedor: 1.1.10.NN = Σ (monto − retenido) de los pagos vigentes sin liquidar − contracargos pendientes; H61)',
        `WITH esperado AS (
             SELECT pc.id, pc.empresa_id, pc.cuenta_id,
                    coalesce(sum(CASE
                        WHEN p.estado = 'registrado'
                             AND NOT EXISTS (SELECT 1 FROM ledger.liquidaciones_pagos l WHERE l.pago_id = p.id AND l.tipo = 'cobro')
                             THEN p.monto - p.retenido
                        WHEN p.estado = 'anulado'
                             AND EXISTS (SELECT 1 FROM ledger.liquidaciones_pagos l WHERE l.pago_id = p.id AND l.tipo = 'cobro')
                             AND NOT EXISTS (SELECT 1 FROM ledger.liquidaciones_pagos l WHERE l.pago_id = p.id AND l.tipo = 'contracargo')
                             THEN -(p.monto - p.retenido)
                        ELSE 0 END), 0) AS monto
               FROM ledger.proveedores_cobro pc LEFT JOIN billing.pagos p ON p.proveedor_cobro_id = pc.id
              WHERE ${E('pc.empresa_id')}
              GROUP BY 1, 2, 3
         ), libro AS (
             SELECT a.empresa_id, m.cuenta_id, sum(m.debe - m.haber) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo LIKE '${PUENTE}.%' AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(e.empresa_id, l.empresa_id) AS empresa_id,
                (SELECT codigo FROM ledger.cuentas WHERE id = coalesce(e.cuenta_id, l.cuenta_id)) AS cuenta,
                coalesce(e.monto, 0)::text AS esperado, coalesce(l.monto, 0)::text AS libro
           FROM esperado e FULL JOIN libro l ON l.cuenta_id = e.cuenta_id AND l.empresa_id = e.empresa_id
          WHERE coalesce(e.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '13.liquidacion_de_pago_inconsistente (cada cobro y contracargo por monto − retenido del pago (H61: la retención de la emisora ya está en 1.1.05), del mismo proveedor y empresa; contracargo solo de un pago liquidado y anulado)',
        `SELECT lp.id, lp.liquidacion_id, lp.pago_id, lp.tipo, lp.monto::text, p.monto::text AS monto_pago, p.estado,
                p.proveedor_cobro_id, l.proveedor_cobro_id AS proveedor_liquidacion
           FROM ledger.liquidaciones_pagos lp
           JOIN ledger.liquidaciones_cobro l ON l.id = lp.liquidacion_id
           JOIN billing.pagos p ON p.id = lp.pago_id
          WHERE ${E('l.empresa_id')}
            AND (lp.monto <> p.monto - p.retenido OR p.proveedor_cobro_id IS DISTINCT FROM l.proveedor_cobro_id
                 OR p.empresa_id <> l.empresa_id
                 OR (lp.tipo = 'contracargo' AND (p.estado <> 'anulado' OR NOT EXISTS (
                        SELECT 1 FROM ledger.liquidaciones_pagos c WHERE c.pago_id = p.id AND c.tipo = 'cobro'
                           AND c.liquidacion_id <> lp.liquidacion_id))))`,
    )
    await revisar(
        '13.liquidacion_mal_contabilizada (Banco neto + 5.1.02 comisión / 1.1.10.NN bruto y nada más; bruto = Σ cobros − Σ contracargos; fecha de la liquidación)',
        `WITH mov AS (
             SELECT a.origen_id AS id, min(a.fecha) AS fecha, count(DISTINCT a.id) AS asientos,
                    sum(CASE WHEN m.cuenta_id = l.cuenta_id THEN m.debe - m.haber ELSE 0 END) AS banco,
                    sum(CASE WHEN c.codigo = '${COMISIONES}' THEN m.debe - m.haber ELSE 0 END) AS comision,
                    sum(CASE WHEN m.cuenta_id = pc.cuenta_id THEN m.haber - m.debe ELSE 0 END) AS puente,
                    count(*) FILTER (WHERE m.cuenta_id NOT IN (l.cuenta_id, pc.cuenta_id) AND c.codigo <> '${COMISIONES}') AS ajenos
               FROM ledger.asientos a
               JOIN ledger.liquidaciones_cobro l ON l.id = a.origen_id
               JOIN ledger.proveedores_cobro pc ON pc.id = l.proveedor_cobro_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'liquidacion_cobro' AND a.reversa_de IS NULL AND a.empresa_id = l.empresa_id
              GROUP BY 1
         ), pagos AS (
             SELECT liquidacion_id, sum(CASE WHEN tipo = 'cobro' THEN monto ELSE -monto END) AS bruto
               FROM ledger.liquidaciones_pagos GROUP BY 1
         )
         SELECT l.id, l.bruto::text, l.comision::text, l.neto::text, mov.banco::text, mov.comision::text AS comision_libro,
                mov.puente::text, mov.ajenos::int, pagos.bruto::text AS bruto_pagos
           FROM ledger.liquidaciones_cobro l
           JOIN ledger.proveedores_cobro pc ON pc.id = l.proveedor_cobro_id
           LEFT JOIN mov ON mov.id = l.id LEFT JOIN pagos ON pagos.liquidacion_id = l.id
          WHERE ${E('l.empresa_id')}
            AND (mov.id IS NULL OR mov.asientos <> 1 OR mov.banco <> l.neto OR mov.comision <> l.comision
                 OR mov.puente <> l.bruto OR mov.ajenos <> 0 OR mov.fecha <> l.fecha
                 OR pagos.bruto IS DISTINCT FROM l.bruto OR l.neto <> l.bruto - l.comision
                 OR pc.empresa_id <> l.empresa_id)`,
    )
    await revisar(
        '13.fondos_en_transito_distinto (1.1.11 = Σ depósitos (sin los anulados, B5) y traslados sin acreditar)',
        `WITH esperado AS (
             SELECT empresa_id, sum(monto) AS monto FROM (
                 SELECT d.empresa_id, d.monto FROM ledger.depositos d
                  WHERE ${E('d.empresa_id')}
                    AND NOT ${llegadaViva("'deposito'", 'd.id')} AND NOT ${depositoAnulado('d.id')}
                 UNION ALL
                 SELECT t.empresa_id, t.monto FROM ledger.traslados t
                  WHERE ${E('t.empresa_id')}
                    AND NOT ${llegadaViva("'traslado'", 't.id')}
             ) x GROUP BY 1
         ), libro AS (
             SELECT a.empresa_id, sum(m.debe - m.haber) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${TRANSITO}' AND ${E('a.empresa_id')}
              GROUP BY 1
         )
         SELECT coalesce(e.empresa_id, l.empresa_id) AS empresa_id, coalesce(e.monto, 0)::text AS esperado,
                coalesce(l.monto, 0)::text AS libro
           FROM esperado e FULL JOIN libro l ON l.empresa_id = e.empresa_id
          WHERE coalesce(e.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '13.custodia_distinta (B1, §5.7: 1.1.15 Efectivo en custodia = Σ contado de lo recibido − Σ depósitos vigentes desde la custodia (B5) − Σ reposiciones de caja chica desde la custodia (B9), por empresa y por persona; ninguna persona en negativo; el asiento de 1.1.15 es de una recepción, de un depósito o de una reposición de su custodia)',
        `WITH esperado AS (
             SELECT empresa_id, persona, sum(monto) AS monto FROM (
                 SELECT r.empresa_id, r.recibido_por AS persona, r.contado AS monto
                   FROM ledger.entregas_recepciones r WHERE r.resultado = 'recibida' AND ${E('r.empresa_id')}
                 UNION ALL
                 -- B5: el depósito anulado devuelve el efectivo a la custodia de quien lo hizo (su reverso
                 -- lleva el mismo origen, así que en el libro también suma cero)
                 SELECT d.empresa_id, d.custodio_id, -d.monto
                   FROM ledger.depositos d
                  WHERE d.origen = 'custodia' AND ${E('d.empresa_id')} AND NOT ${depositoAnulado('d.id')}
                 UNION ALL
                 -- B9 (§5.7): la reposición de una caja chica desde la custodia baja la de quien repone
                 SELECT r.empresa_id, r.custodio_id, -r.monto
                   FROM ledger.reposiciones r WHERE r.origen = 'custodia' AND ${E('r.empresa_id')}
             ) x GROUP BY 1, 2
         ), libro AS (
             SELECT a.empresa_id,
                    coalesce(CASE WHEN a.origen_tipo = 'entrega_caja'
                                  THEN (SELECT r.recibido_por FROM ledger.entregas_recepciones r WHERE r.entrega_id = a.origen_id)
                                  WHEN a.origen_tipo = 'deposito'
                                  THEN (SELECT d.custodio_id FROM ledger.depositos d WHERE d.id = a.origen_id AND d.origen = 'custodia')
                                  WHEN a.origen_tipo = 'reposicion_caja'
                                  THEN (SELECT r.custodio_id FROM ledger.reposiciones r WHERE r.id = a.origen_id AND r.origen = 'custodia')
                             END, 0) AS persona,
                    sum(m.debe - m.haber) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${CUENTAS_GT.EFECTIVO_EN_CUSTODIA}' AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(e.empresa_id, l.empresa_id) AS empresa_id, coalesce(e.persona, l.persona) AS persona,
                coalesce(e.monto, 0)::text AS esperado, coalesce(l.monto, 0)::text AS libro
           FROM esperado e FULL JOIN libro l ON l.empresa_id = e.empresa_id AND l.persona = e.persona
          WHERE coalesce(e.monto, 0) <> coalesce(l.monto, 0) OR coalesce(e.monto, 0) < 0`,
    )
    await revisar(
        '13.transito_mal_contabilizado (depósito 1.1.11 / Caja del turno, o / 1.1.15 Efectivo en custodia de quien lo hace si sale de la custodia (B1); anulado (B5): su salida revertida, sin asientos vivos y la anulación apunta a ese reverso, con el turno abierto; traslado 1.1.11 / Banco origen; llegada Banco destino / 1.1.11 en la cuenta de su línea, con su fecha o la del documento si es posterior)',
        `WITH doc AS (
             -- B1 (§5.7): un depósito desde la custodia no tiene caja ni turno; sale de 1.1.15 de quien lo hace
             SELECT 'deposito' AS tipo, d.id, d.empresa_id, d.monto,
                    CASE WHEN d.origen = 'custodia'
                         THEN (SELECT cu.id FROM ledger.cuentas cu WHERE cu.codigo = '${CUENTAS_GT.EFECTIVO_EN_CUSTODIA}'
                                  AND (cu.empresa_id IS NULL OR cu.empresa_id = d.empresa_id)
                                ORDER BY cu.empresa_id NULLS LAST LIMIT 1)
                         ELSE cj.cuenta_id END AS sale,
                    d.cuenta_id AS llega, d.fecha,
                    CASE WHEN d.origen = 'custodia'
                         THEN d.caja_id IS NULL AND d.turno_id IS NULL AND d.custodio_id IS NOT NULL
                              AND EXISTS (SELECT 1 FROM core.usuarios u WHERE u.id = d.custodio_id)
                         ELSE tu.id IS NOT NULL END AS turno_ok,
                    ${depositoAnulado('d.id')} AS anulado,
                    -- B5: la anulación es de la empresa del depósito y apunta al reverso de su asiento de salida
                    -- (no de una llegada), hecho mientras su turno seguía abierto
                    (NOT ${depositoAnulado('d.id')} OR EXISTS (
                        SELECT 1 FROM ledger.depositos_anulaciones xa
                          JOIN ledger.asientos r ON r.id = xa.asiento_id
                          JOIN ledger.asientos o ON o.id = r.reversa_de
                         WHERE xa.deposito_id = d.id AND xa.empresa_id = d.empresa_id AND r.empresa_id = d.empresa_id
                           AND r.origen_tipo = 'deposito' AND r.origen_id = d.id
                           AND o.origen_tipo = 'deposito' AND o.origen_id = d.id
                           AND NOT EXISTS (SELECT 1 FROM ledger.movimientos om JOIN ledger.cuentas oc ON oc.id = om.cuenta_id
                                            WHERE om.asiento_id = o.id AND oc.codigo = '${TRANSITO}' AND om.haber > 0)
                           AND (d.turno_id IS NULL OR NOT EXISTS (SELECT 1 FROM ledger.cajas_turnos t2
                                                                   WHERE t2.id = d.turno_id AND t2.cerrado_en < r.created_at))
                    )) AS anulacion_ok
               FROM ledger.depositos d LEFT JOIN ledger.cajas cj ON cj.id = d.caja_id
               LEFT JOIN ledger.cajas_turnos tu ON tu.id = d.turno_id AND tu.caja_id = d.caja_id
              WHERE ${E('d.empresa_id')}
             UNION ALL
             SELECT 'traslado', t.id, t.empresa_id, t.monto, t.cuenta_origen_id, t.cuenta_destino_id, t.fecha, true, false, true
               FROM ledger.traslados t WHERE ${E('t.empresa_id')}
         ), mov AS (
             -- por documento: lo que su(s) asiento(s) movieron en cada cuenta
             SELECT a.origen_tipo AS tipo, a.origen_id AS id, m.cuenta_id, c.codigo, sum(m.debe - m.haber) AS neto,
                    count(DISTINCT a.id) AS asientos
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo IN ('deposito', 'traslado') AND ${E('a.empresa_id')}
              GROUP BY 1, 2, 3, 4
         ), x AS (
             SELECT doc.*, x.cuenta_id AS acreditada_en, x.linea_id, to_char(x.fecha, 'YYYY-MM-DD') AS fecha_llegada,
                    el.cuenta_id AS cuenta_linea, to_char(el.fecha, 'YYYY-MM-DD') AS fecha_linea, el.monto AS monto_linea,
                    -- asientos vivos del documento: ni reversos ni revertidos (una llegada reatribuida no cuenta)
                    (SELECT count(DISTINCT a.id) FROM ledger.asientos a
                      WHERE a.origen_tipo = doc.tipo AND a.origen_id = doc.id AND a.reversa_de IS NULL
                        AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)) AS asientos,
                    ${llegadaViva('doc.tipo', 'doc.id')} AS llegada_viva,
                    coalesce((SELECT sum(neto) FROM mov WHERE mov.tipo = doc.tipo AND mov.id = doc.id AND mov.codigo = '${TRANSITO}'), 0) AS transito,
                    coalesce((SELECT sum(neto) FROM mov WHERE mov.tipo = doc.tipo AND mov.id = doc.id AND mov.cuenta_id = doc.sale), 0) AS salida,
                    coalesce((SELECT sum(neto) FROM mov WHERE mov.tipo = doc.tipo AND mov.id = doc.id AND mov.cuenta_id = doc.llega), 0) AS llegada,
                    coalesce((SELECT sum(abs(neto)) FROM mov WHERE mov.tipo = doc.tipo AND mov.id = doc.id
                               AND mov.codigo <> '${TRANSITO}' AND mov.cuenta_id NOT IN (doc.sale, doc.llega)), 0) AS ajeno,
                    (SELECT to_char(max(a.fecha), 'YYYY-MM-DD') FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                      WHERE a.origen_tipo = doc.tipo AND a.origen_id = doc.id AND a.reversa_de IS NULL
                        AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)
                        AND m.cuenta_id = doc.llega) AS fecha_asiento_llegada
               FROM doc
               LEFT JOIN ledger.transitos_acreditados x ON x.tipo = doc.tipo AND x.documento_id = doc.id
               LEFT JOIN ledger.extractos_lineas el ON el.id = x.linea_id
         )
         SELECT tipo, id, monto::text, asientos::int, transito::text, salida::text, llegada::text, ajeno::text,
                acreditada_en, cuenta_linea, fecha_llegada, fecha_linea, anulado, anulacion_ok
           FROM x
          WHERE ajeno <> 0 OR NOT turno_ok
             OR (NOT anulado AND salida <> -monto)
             -- B5: anulado = su salida revertida (y su llegada, si la tuvo y se anuló la conciliación): ningún
             -- asiento vivo y todo en cero
             OR (anulado AND (NOT anulacion_ok OR asientos <> 0 OR transito <> 0 OR salida <> 0 OR llegada <> 0
                              OR llegada_viva))
             OR (NOT anulado AND NOT llegada_viva AND (asientos <> 1 OR transito <> monto OR llegada <> 0))
             OR (llegada_viva AND acreditada_en IS NULL)
             OR (llegada_viva AND (asientos <> 2 OR transito <> 0 OR llegada <> monto
                 OR acreditada_en <> llega OR linea_id IS NULL OR cuenta_linea <> llega
                 -- la llegada lleva la fecha de la línea (o la del documento, si es posterior)
                 OR fecha_llegada <> greatest(to_char(fecha, 'YYYY-MM-DD'), fecha_linea)
                 OR fecha_asiento_llegada <> fecha_llegada))`,
    )
    await revisar(
        '13.extracto_descuadrado (Σ líneas = saldo final − saldo inicial; líneas de la cuenta y empresa del extracto)',
        `SELECT e.id, e.saldo_inicial::text, e.saldo_final::text, coalesce(sum(l.monto), 0)::text AS lineas,
                bool_and(l.cuenta_id = e.cuenta_id AND l.empresa_id = e.empresa_id) AS misma_cuenta
           FROM ledger.extractos e LEFT JOIN ledger.extractos_lineas l ON l.extracto_id = e.id
          WHERE ${E('e.empresa_id')}
          GROUP BY e.id
         HAVING coalesce(sum(l.monto), 0) <> e.saldo_final - e.saldo_inicial
             OR NOT coalesce(bool_and(l.cuenta_id = e.cuenta_id AND l.empresa_id = e.empresa_id), true)`,
    )
    await revisar(
        '13.partida_de_extracto_mal_contabilizada (registrar desde el extracto: un asiento nuevo con el monto de la línea en su cuenta, su fecha y una contrapartida)',
        `WITH a AS (
             SELECT a.id, a.origen_id AS linea_id, a.fecha,
                    sum(CASE WHEN m.cuenta_id = el.cuenta_id THEN m.debe - m.haber ELSE 0 END) AS banco,
                    count(*) AS movimientos
               FROM ledger.asientos a JOIN ledger.extractos_lineas el ON el.id = a.origen_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id
              WHERE a.origen_tipo = 'banco' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
              GROUP BY a.id, a.origen_id, a.fecha
         )
         SELECT a.id, a.linea_id, a.banco::text, el.monto::text, a.movimientos::int,
                to_char(a.fecha, 'YYYY-MM-DD') AS fecha, to_char(el.fecha, 'YYYY-MM-DD') AS fecha_linea
           FROM a JOIN ledger.extractos_lineas el ON el.id = a.linea_id
          WHERE a.banco <> el.monto OR a.movimientos <> 2 OR a.fecha <> el.fecha
             OR (SELECT count(*) FROM ledger.asientos o WHERE o.origen_tipo = 'banco' AND o.origen_id = a.linea_id
                  AND o.reversa_de IS NULL) <> 1`,
    )
    await revisar(
        '13.conciliacion_descuadrada (un grupo = una línea; Σ movimientos vigentes = línea; cada fila = neto del movimiento en la cuenta de la línea)',
        `WITH vig AS (
             SELECT c.* FROM ledger.conciliaciones c
              WHERE ${E('c.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM ledger.conciliaciones_anulaciones x WHERE x.conciliacion_id = c.id)
         )
         SELECT v.grupo, min(v.linea_id) AS linea_id, count(DISTINCT v.linea_id)::int AS lineas,
                sum(v.monto)::text AS conciliado, max(el.monto)::text AS linea
           FROM vig v JOIN ledger.extractos_lineas el ON el.id = v.linea_id
           JOIN ledger.movimientos m ON m.id = v.movimiento_id JOIN ledger.asientos a ON a.id = m.asiento_id
          GROUP BY v.grupo
         HAVING count(DISTINCT v.linea_id) <> 1 OR sum(v.monto) <> max(el.monto)
             OR NOT bool_and(v.monto = m.debe - m.haber AND m.cuenta_id = el.cuenta_id AND v.cuenta_id = el.cuenta_id
                             AND a.empresa_id = el.empresa_id AND v.empresa_id = el.empresa_id)`,
    )
    await revisar(
        '13.conciliacion_duplicada (un movimiento o una línea en dos conciliaciones vigentes; un grupo anulado a medias)',
        `WITH vig AS (
             SELECT c.* FROM ledger.conciliaciones c
              WHERE ${E('c.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM ledger.conciliaciones_anulaciones x WHERE x.conciliacion_id = c.id)
         )
         SELECT 'movimiento' AS que, movimiento_id::text AS id, count(DISTINCT grupo)::int AS grupos FROM vig
          GROUP BY movimiento_id HAVING count(DISTINCT grupo) > 1
         UNION ALL
         SELECT 'linea', linea_id::text, count(DISTINCT grupo)::int FROM vig GROUP BY linea_id HAVING count(DISTINCT grupo) > 1
         UNION ALL
         SELECT 'grupo_a_medias', c.grupo::text, count(*)::int FROM ledger.conciliaciones c
          WHERE ${E('c.empresa_id')}
          GROUP BY c.grupo
         HAVING count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ledger.conciliaciones_anulaciones x WHERE x.conciliacion_id = c.id))
                NOT IN (0, count(*))`,
    )
    await revisar(
        '13.castigo_mal_contabilizado (2.1.11 debe = Σ IVA castigado; 1.1.12 = estimación; 5.3.02 = gasto; CxC haber = Σ facturas; IVA de cada factura según su aviso)',
        `WITH mov AS (
             SELECT a.origen_id AS id, count(DISTINCT a.id) AS asientos,
                    sum(CASE WHEN c.codigo = '${CXC}' THEN m.haber - m.debe ELSE 0 END) AS cxc,
                    sum(CASE WHEN c.codigo = '${IVA_TRANSICION}' THEN m.debe - m.haber ELSE 0 END) AS iva,
                    sum(CASE WHEN c.codigo = '${ESTIMACION}' THEN m.debe - m.haber ELSE 0 END) AS estimacion,
                    sum(CASE WHEN c.codigo = '${INCOBRABLES}' THEN m.debe - m.haber ELSE 0 END) AS gasto,
                    count(*) FILTER (WHERE c.codigo NOT IN ('${CXC}', '${IVA_TRANSICION}', '${ESTIMACION}', '${INCOBRABLES}')) AS ajenos,
                    bool_and(c.codigo <> '${CXC}' OR m.cliente_id IS NOT NULL) AS con_cliente
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'castigo' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
              GROUP BY 1
         ), doc AS (
             SELECT castigo_id, sum(monto) AS monto, sum(iva) AS iva FROM ledger.castigos_facturas GROUP BY 1
         )
         SELECT k.id, k.monto::text, k.iva::text, k.estimacion::text, k.gasto::text, doc.monto::text AS facturas,
                doc.iva::text AS iva_facturas, mov.cxc::text, mov.iva::text AS iva_libro, mov.estimacion::text AS estimacion_libro,
                mov.gasto::text AS gasto_libro, mov.ajenos::int
           FROM ledger.castigos k JOIN doc ON doc.castigo_id = k.id LEFT JOIN mov ON mov.id = k.id
          WHERE ${E('k.empresa_id')}
            AND (mov.id IS NULL OR mov.asientos <> 1 OR mov.cxc <> doc.monto OR mov.iva <> doc.iva OR mov.iva <> k.iva
                 OR mov.estimacion <> k.estimacion OR mov.gasto <> k.gasto OR mov.ajenos <> 0 OR NOT mov.con_cliente
                 OR k.monto <> doc.monto OR k.iva <> doc.iva
                 OR (SELECT count(DISTINCT m.cliente_id) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                      WHERE a.origen_tipo = 'castigo' AND a.origen_id = k.id AND m.cliente_id IS NOT NULL) <> 1
                 OR EXISTS (SELECT 1 FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                             WHERE a.origen_tipo = 'castigo' AND a.origen_id = k.id AND m.cliente_id <> k.cliente_id))`,
    )
    await revisar(
        '13.castigo_de_factura_mal_calculado (saldo pendiente; IVA = proporcional al aviso sin DTE, 0 con DTE o sin aviso; factura cubierta y sin DTE posterior)',
        `WITH x AS (
             SELECT cf.*, f.total, f.pagado, f.iva AS iva_factura, f.aviso_cobro, f.estado, k.created_at AS castigado_en,
                    coalesce((SELECT sum(n.monto) FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')}), 0) AS notas,
                    coalesce((SELECT sum(n.iva) FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')}), 0) AS iva_notas,
                    EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_id = f.id
                              AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                              AND d.estado <> 'rechazado' AND d.created_at <= k.created_at) AS con_dte,
                    EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_id = f.id
                              AND d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
                              AND d.estado <> 'rechazado' AND d.created_at > k.created_at) AS dte_posterior
               FROM ledger.castigos_facturas cf JOIN ledger.castigos k ON k.id = cf.castigo_id
               JOIN billing.facturas f ON f.id = cf.factura_id
              WHERE ${E('k.empresa_id')}
         ), y AS (
             SELECT x.*, CASE WHEN NOT aviso_cobro OR con_dte THEN 0
                              WHEN monto = total - notas THEN iva_factura - iva_notas
                              ELSE least(iva_factura - iva_notas, round(monto * (iva_factura - iva_notas) / (total - notas), 2)) END AS iva_esperado
               FROM x
         )
         SELECT factura_id, castigo_id, monto::text, iva::text, iva_esperado::text, total::text, pagado::text, estado,
                dte_posterior
           FROM y
          -- hoy (desvío g de A3) la castigada queda pagada con pagado = total; con la decisión (g), estado castigada
          -- y pagado = solo lo cobrado (pagado + castigado = total)
          WHERE iva <> iva_esperado OR dte_posterior
             OR NOT ((estado = 'pagada' AND pagado = total) OR (estado = 'castigada' AND pagado + monto = total))`,
    )
    await revisar(
        '13.estimacion_incobrables (1.1.12 = Σ provisiones − Σ estimación usada en castigos, nunca deudora; cada provisión = falta hasta el tope)',
        `WITH libro AS (
             SELECT a.empresa_id, sum(m.haber - m.debe) AS saldo
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${ESTIMACION}' AND ${E('a.empresa_id')}
              GROUP BY 1
         ), doc AS (
             SELECT empresa_id, sum(monto) AS saldo FROM (
                 SELECT empresa_id, monto FROM ledger.provisiones_cartera WHERE ${E('empresa_id')}
                 UNION ALL
                 SELECT empresa_id, -estimacion FROM ledger.castigos WHERE ${E('empresa_id')}
             ) x GROUP BY 1
         )
         SELECT coalesce(l.empresa_id, d.empresa_id) AS empresa_id, coalesce(l.saldo, 0)::text AS libro,
                coalesce(d.saldo, 0)::text AS documentos
           FROM libro l FULL JOIN doc d ON d.empresa_id = l.empresa_id
          WHERE coalesce(l.saldo, 0) <> coalesce(d.saldo, 0) OR coalesce(l.saldo, 0) < 0`,
    )
    await revisar(
        '13.provision_mal_contabilizada (5.3.02 / 1.1.12 por el monto, fecha del corte; monto = máx(0, tope − saldo anterior); tope = base × %)',
        `WITH mov AS (
             SELECT a.origen_id AS id, min(a.fecha) AS fecha, count(DISTINCT a.id) AS asientos,
                    sum(CASE WHEN c.codigo = '${INCOBRABLES}' THEN m.debe - m.haber ELSE 0 END) AS gasto,
                    sum(CASE WHEN c.codigo = '${ESTIMACION}' THEN m.haber - m.debe ELSE 0 END) AS estimacion,
                    count(*) FILTER (WHERE c.codigo NOT IN ('${INCOBRABLES}', '${ESTIMACION}')) AS ajenos
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'provision' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
              GROUP BY 1
         )
         SELECT p.id, p.base::text, p.porcentaje, p.tope::text, p.saldo_anterior::text, p.monto::text,
                mov.gasto::text, mov.estimacion::text, mov.ajenos::int
           FROM ledger.provisiones_cartera p LEFT JOIN mov ON mov.id = p.id
          WHERE ${E('p.empresa_id')}
            AND (p.tope <> round(p.base * p.porcentaje::numeric / 100, 2)
                 OR p.monto <> greatest(0, p.tope - p.saldo_anterior)
                 OR (p.monto = 0 AND mov.id IS NOT NULL)
                 OR (p.monto > 0 AND (mov.id IS NULL OR mov.asientos <> 1 OR mov.gasto <> p.monto
                                      OR mov.estimacion <> p.monto OR mov.ajenos <> 0 OR mov.fecha <> p.fecha)))`,
    )
    await revisar(
        '13.provision_sobre_el_tope (H12: la reserva en 1.1.12 al corte no supera el tope de su provisión)',
        // El corte es la fecha de la provisión. Si ese mismo día hay otra provisión posterior (más facturas ese día,
        // más base, más tope), la primera se mide solo hasta su propio asiento (por id): la segunda sube la reserva
        // hasta SU tope, no hasta el de la primera. La última provisión del día se mide con el día completo, así que
        // cualquier otro asiento que suba 1.1.12 ese día o antes (aunque se registre después) sigue saltando.
        `WITH p AS (
             SELECT p.id, p.empresa_id, p.fecha, p.tope,
                    (SELECT min(a.id) FROM ledger.asientos a
                      WHERE a.origen_tipo = 'provision' AND a.origen_id = p.id AND a.reversa_de IS NULL
                        AND a.empresa_id = p.empresa_id) AS asiento_id
               FROM ledger.provisiones_cartera p
              WHERE ${E('p.empresa_id')} AND p.monto > 0
         ), r AS (
             SELECT p.*,
                    EXISTS (SELECT 1 FROM p q WHERE q.empresa_id = p.empresa_id AND q.fecha = p.fecha
                               AND q.asiento_id > p.asiento_id) AS hay_posterior
               FROM p
         ), x AS (
             SELECT r.*,
                    (SELECT coalesce(sum(m.haber - m.debe), 0) FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                       JOIN ledger.cuentas c ON c.id = m.cuenta_id
                      WHERE c.codigo = '${ESTIMACION}' AND a.empresa_id = r.empresa_id
                        AND (a.fecha < r.fecha OR (a.fecha = r.fecha AND (NOT r.hay_posterior OR a.id <= r.asiento_id)))) AS reserva
               FROM r
         )
         SELECT id, to_char(fecha, 'YYYY-MM-DD') AS fecha, tope::text, asiento_id, hay_posterior,
                reserva::text AS reserva_al_corte
           FROM x WHERE reserva > tope`,
    )
    await revisar(
        '13.diferencia_de_cobro_mal_contabilizada (decisión B: un asiento diferencia_cobro de la diferencia, de la empresa de su factura: 5.3.05 debe = CxC haber = monto con el cliente de la factura, nada más)',
        `WITH mov AS (
             SELECT a.id, a.origen_id, a.empresa_id, a.reversa_de,
                    sum(CASE WHEN c.codigo = '${DIFERENCIAS}' THEN m.debe - m.haber ELSE 0 END) AS gasto,
                    sum(CASE WHEN c.codigo = '${CXC}' THEN m.haber - m.debe ELSE 0 END) AS cxc,
                    count(*) FILTER (WHERE c.codigo NOT IN ('${DIFERENCIAS}', '${CXC}')) AS ajenos,
                    max(CASE WHEN c.codigo = '${CXC}' THEN m.cliente_id END) AS cliente_max,
                    min(CASE WHEN c.codigo = '${CXC}' THEN m.cliente_id END) AS cliente_min
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'diferencia_cobro' AND ${E('a.empresa_id')}
              GROUP BY a.id
         )
         SELECT 'diferencia' AS que, d.id, d.monto::text, mov.gasto::text, mov.cxc::text, mov.ajenos::int
           FROM billing.diferencias_cobro d JOIN billing.facturas f ON f.id = d.factura_id
           LEFT JOIN mov ON mov.id = d.asiento_id
          WHERE ${E('d.empresa_id')}
            AND (mov.id IS NULL OR mov.reversa_de IS NOT NULL OR mov.origen_id <> d.id OR mov.empresa_id <> f.empresa_id
                 OR d.empresa_id <> f.empresa_id OR mov.gasto <> d.monto OR mov.cxc <> d.monto OR mov.ajenos <> 0
                 OR mov.cliente_max <> f.cliente_id OR mov.cliente_min <> f.cliente_id OR d.monto <= 0)
         UNION ALL
         -- todo asiento diferencia_cobro original es el de una diferencia (su reverso lo revisa 2.reverso_no_es_espejo)
         SELECT 'asiento', mov.id, NULL, mov.gasto::text, mov.cxc::text, mov.ajenos::int
           FROM mov
          WHERE mov.reversa_de IS NULL
            AND NOT EXISTS (SELECT 1 FROM billing.diferencias_cobro d WHERE d.asiento_id = mov.id AND d.id = mov.origen_id)`,
    )
    await revisar(
        '13.diferencia_de_cobro_vigente (decisión B: vigente ⇒ factura pagada con pagado + Σ vigentes = total, su pago registrado y aplicado a la factura, y ningún pago anulado aplicado a ella después; revertida ⇒ un pago aplicado a la factura se anuló)',
        `WITH d AS (
             SELECT d.*, NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = d.asiento_id) AS vigente,
                    (SELECT r.created_at FROM ledger.asientos r WHERE r.reversa_de = d.asiento_id) AS revertida_en,
                    (SELECT a.created_at FROM ledger.asientos a WHERE a.id = d.asiento_id) AS cerrada_en
               FROM billing.diferencias_cobro d WHERE ${E('d.empresa_id')}
         )
         SELECT d.id, d.factura_id, d.pago_id, d.monto::text, d.vigente, f.estado, f.total::text, f.pagado::text, p.estado AS estado_pago
           FROM d JOIN billing.facturas f ON f.id = d.factura_id JOIN billing.pagos p ON p.id = d.pago_id
          WHERE NOT EXISTS (SELECT 1 FROM billing.pagos_aplicaciones ap WHERE ap.pago_id = d.pago_id AND ap.factura_id = d.factura_id)
             OR (d.vigente AND (f.estado <> 'pagada' OR p.estado <> 'registrado'
                                OR f.pagado + (SELECT coalesce(sum(x.monto), 0) FROM d x WHERE x.factura_id = f.id AND x.vigente) <> f.total
                                -- desvío (b): anular cualquier pago aplicado a la factura revierte sus diferencias vigentes
                                OR EXISTS (SELECT 1 FROM billing.pagos_aplicaciones ap JOIN billing.pagos pa ON pa.id = ap.pago_id
                                            WHERE ap.factura_id = f.id AND pa.estado = 'anulado' AND pa.anulado_en > d.cerrada_en)))
             OR (NOT d.vigente AND NOT EXISTS (SELECT 1 FROM billing.pagos_aplicaciones ap JOIN billing.pagos pa ON pa.id = ap.pago_id
                                                WHERE ap.factura_id = f.id AND pa.estado = 'anulado'))`,
    )

    /*
    | 13 · Decisiones del líder sobre la fase 4 (en HALLAZGOS_ABIERTOS hasta que A3 las suba)
    */
    await revisar(
        '5.factura_pagado_sin_castigo (decisión (g): pagado = solo dinero y notas; el castigo se lee de castigos_facturas y nunca suma a pagado)',
        `WITH x AS (
             SELECT f.id, f.estado, f.total, f.pagado,
                    coalesce((SELECT sum(a.monto) FROM billing.pagos_aplicaciones a JOIN billing.pagos p ON p.id = a.pago_id
                               WHERE a.factura_id = f.id AND p.estado = 'registrado'), 0)
                  + coalesce((SELECT sum(n.monto) FROM billing.notas_credito n WHERE n.factura_id = f.id AND NOT ${anulada('n')}), 0)
                  + coalesce((SELECT sum(a.monto) FROM billing.saldos_iniciales_aplicaciones a
                               JOIN billing.saldos_iniciales s ON s.id = a.saldo_inicial_id
                              WHERE a.factura_id = f.id AND s.anulado_en IS NULL), 0) AS cobrado,
                    EXISTS (SELECT 1 FROM ledger.castigos_facturas cf WHERE cf.factura_id = f.id) AS castigada
               FROM billing.facturas f
              WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')} AND f.estado <> 'anulada'
         )
         SELECT id, estado, total::text, pagado::text, cobrado::text FROM x WHERE castigada AND pagado <> cobrado`,
    )
    await revisar(
        '5.factura_castigada_inconsistente (decisión (g): estado castigada ⇔ castigo; pagado + castigado = total; fuera de cartera y del corte)',
        `SELECT f.id, f.estado, f.total::text, f.pagado::text,
                (SELECT sum(cf.monto) FROM ledger.castigos_facturas cf WHERE cf.factura_id = f.id)::text AS castigado
           FROM billing.facturas f
          WHERE ${E('f.empresa_id')} AND ${C('f.cliente_id')}
            AND ((f.estado = 'castigada') <> EXISTS (SELECT 1 FROM ledger.castigos_facturas cf WHERE cf.factura_id = f.id)
                 OR (f.estado = 'castigada'
                     AND f.pagado + (SELECT sum(cf.monto) FROM ledger.castigos_facturas cf WHERE cf.factura_id = f.id) <> f.total))`,
    )
    // la cuenta de recuperación la agrega A3 al paquete GT; se busca por su nombre
    const [recuperacion] = await filas(
        `SELECT string_agg(codigo, ',') AS codigos FROM ledger.cuentas
          WHERE pais = 'GT' AND nombre ILIKE 'Recuperaci%n de cuentas incobrables%' AND imputable`,
    )
    const cuentasRecuperacion = String(recuperacion?.codigos ?? '')
        .split(',')
        .filter((c) => /^[0-9.]+$/.test(c))
    if (cuentasRecuperacion.length > 0 || opciones.incluirHallazgosAbiertos) {
        const lista =
            cuentasRecuperacion.length > 0 ? cuentasRecuperacion.map((c) => `'${c}'`).join(', ') : "''"
        await revisar(
            '13.recuperacion_de_castigada (decisión (g): lo cobrado después de un castigo es recuperación, nunca aplicación a la factura ni anticipo eterno; recuperado ≤ castigado)',
            `WITH castigado AS (
                 SELECT k.empresa_id, k.cliente_id, sum(k.monto) AS monto, min(k.created_at) AS desde
                   FROM ledger.castigos k WHERE ${E('k.empresa_id')} GROUP BY 1, 2
             ), recuperado AS (
                 -- H17: base (4.2.03, con el cliente) + IVA (2.1.11, sin cliente) de los pagos vigentes; el
                 -- documento y el libro se cruzan en 13.recuperacion_mal_contabilizada
                 SELECT a.empresa_id, p.cliente_id, sum(m.haber - m.debe) AS monto
                   FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                   JOIN ledger.cuentas c ON c.id = m.cuenta_id
                   JOIN billing.pagos p ON a.origen_tipo = 'pago' AND p.id = a.origen_id
                  WHERE (c.codigo IN (${lista}) OR (c.codigo = '${IVA_TRANSICION}'))
                    AND ${E('a.empresa_id')}
                  GROUP BY 1, 2
             ), anticipo AS (
                 SELECT a.empresa_id, m.cliente_id, sum(m.haber - m.debe) AS saldo
                   FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                   JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE c.codigo = '${ANTICIPOS}' AND ${E('a.empresa_id')}
                  GROUP BY 1, 2
             )
             SELECT k.empresa_id, k.cliente_id, k.monto::text AS castigado, coalesce(r.monto, 0)::text AS recuperado,
                    coalesce(an.saldo, 0)::text AS anticipo,
                    (SELECT count(*) FROM billing.pagos_aplicaciones ap JOIN ledger.castigos_facturas cf ON cf.factura_id = ap.factura_id
                       JOIN ledger.castigos kk ON kk.id = cf.castigo_id
                      WHERE kk.cliente_id = k.cliente_id AND kk.empresa_id = k.empresa_id AND ap.created_at > kk.created_at)::int AS aplicaciones_posteriores
               FROM castigado k
               LEFT JOIN recuperado r ON r.empresa_id = k.empresa_id AND r.cliente_id = k.cliente_id
               LEFT JOIN anticipo an ON an.empresa_id = k.empresa_id AND an.cliente_id = k.cliente_id
              WHERE coalesce(r.monto, 0) > k.monto OR coalesce(r.monto, 0) < 0
                 -- con algo por recuperar, el dinero del cliente no se queda como anticipo
                 OR (coalesce(r.monto, 0) < k.monto AND coalesce(an.saldo, 0) > 0
                     AND NOT EXISTS (SELECT 1 FROM billing.facturas f WHERE f.empresa_id = k.empresa_id
                                      AND f.cliente_id = k.cliente_id AND f.estado IN ${ESTADOS_PENDIENTES}))
                 OR EXISTS (SELECT 1 FROM billing.pagos_aplicaciones ap JOIN ledger.castigos_facturas cf ON cf.factura_id = ap.factura_id
                              JOIN ledger.castigos kk ON kk.id = cf.castigo_id
                             WHERE kk.cliente_id = k.cliente_id AND kk.empresa_id = k.empresa_id AND ap.created_at > kk.created_at)`,
        )
    }
    const RECUPERACION = CUENTAS_GT.RECUPERACION_INCOBRABLES
    await revisar(
        '13.recuperacion_mal_contabilizada (H17: el asiento del pago lleva Haber 4.2.03 = Σ base, con su cliente, y Haber 2.1.11 = Σ IVA de sus recuperaciones; 4.2.03 solo en pagos; castigo, pago, cliente y empresa coinciden)',
        `WITH doc AS (
             SELECT pago_id, sum(base) AS base, sum(iva) AS iva FROM ledger.recuperaciones_castigo GROUP BY 1
         ), libro AS (
             SELECT a.origen_id AS pago_id,
                    sum(CASE WHEN c.codigo = '${RECUPERACION}' THEN m.haber - m.debe ELSE 0 END) AS base,
                    sum(CASE WHEN c.codigo = '${IVA_TRANSICION}' THEN m.haber - m.debe ELSE 0 END) AS iva,
                    bool_and(c.codigo <> '${RECUPERACION}' OR m.cliente_id IS NOT NULL) AS con_cliente,
                    max(CASE WHEN c.codigo = '${RECUPERACION}' THEN m.cliente_id END) AS cliente_id,
                    min(CASE WHEN c.codigo = '${RECUPERACION}' THEN m.cliente_id END) AS cliente_min
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'pago' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
                AND c.codigo IN ('${RECUPERACION}', '${IVA_TRANSICION}')
              GROUP BY 1
         )
         SELECT 'pago' AS que, coalesce(doc.pago_id, libro.pago_id) AS id, doc.base::text, doc.iva::text,
                libro.base::text AS base_libro, libro.iva::text AS iva_libro
           FROM doc FULL JOIN libro ON libro.pago_id = doc.pago_id
           LEFT JOIN billing.pagos p ON p.id = coalesce(doc.pago_id, libro.pago_id)
          WHERE ${E('p.empresa_id')}
            AND (coalesce(doc.base, 0) <> coalesce(libro.base, 0) OR coalesce(doc.iva, 0) <> coalesce(libro.iva, 0)
                 OR NOT coalesce(libro.con_cliente, true)
                 OR libro.cliente_id <> p.cliente_id OR libro.cliente_min <> p.cliente_id)
         UNION ALL
         SELECT 'fila', rc.id, rc.base::text, rc.iva::text, NULL, NULL
           FROM ledger.recuperaciones_castigo rc JOIN ledger.castigos k ON k.id = rc.castigo_id
           JOIN billing.pagos p ON p.id = rc.pago_id
          WHERE ${E('rc.empresa_id')}
            AND (rc.empresa_id <> k.empresa_id OR rc.empresa_id <> p.empresa_id OR k.cliente_id <> p.cliente_id
                 OR rc.base + rc.iva <> rc.monto OR rc.monto <= 0)
         UNION ALL
         SELECT 'asiento_ajeno', a.id, (m.haber - m.debe)::text, NULL, a.origen_tipo, NULL
           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE c.codigo = '${RECUPERACION}' AND a.origen_tipo <> 'pago' AND ${E('a.empresa_id')}`,
    )
    await revisar(
        '13.recuperacion_mal_repartida (H17: el castigo más antiguo primero; IVA de cada parte = redondeo(Σ recuperado vigente × IVA / monto del castigo) − IVA ya recuperado; Σ vigente ≤ castigado; recuperado todo, Σ IVA = IVA del castigo al centavo)',
        `WITH r AS (
             SELECT rc.*, k.monto AS k_monto, k.iva AS k_iva, k.empresa_id AS k_empresa, k.cliente_id AS k_cliente,
                    -- lo vigente del mismo castigo al insertar la fila (pagos anteriores no anulados todavía)
                    coalesce((SELECT sum(o.monto) FROM ledger.recuperaciones_castigo o JOIN billing.pagos op ON op.id = o.pago_id
                               WHERE o.castigo_id = rc.castigo_id AND o.id < rc.id
                                 AND (op.anulado_en IS NULL OR op.anulado_en > rc.created_at)), 0) AS previo,
                    coalesce((SELECT sum(o.iva) FROM ledger.recuperaciones_castigo o JOIN billing.pagos op ON op.id = o.pago_id
                               WHERE o.castigo_id = rc.castigo_id AND o.id < rc.id
                                 AND (op.anulado_en IS NULL OR op.anulado_en > rc.created_at)), 0) AS iva_previo
               FROM ledger.recuperaciones_castigo rc JOIN ledger.castigos k ON k.id = rc.castigo_id
              WHERE ${E('rc.empresa_id')}
         ), fila AS (
             SELECT r.*, least(r.monto, greatest(0, round((r.previo + r.monto) * r.k_iva / r.k_monto, 2) - r.iva_previo)) AS iva_esperado
               FROM r
         ), vig AS (
             SELECT k.id, k.monto, k.iva, coalesce(sum(rc.monto), 0) AS monto_rec, coalesce(sum(rc.iva), 0) AS iva_rec
               FROM ledger.castigos k
               LEFT JOIN ledger.recuperaciones_castigo rc ON rc.castigo_id = k.id
                    AND EXISTS (SELECT 1 FROM billing.pagos p WHERE p.id = rc.pago_id AND p.estado = 'registrado')
              WHERE ${E('k.empresa_id')}
              GROUP BY k.id
         )
         SELECT 'fila' AS que, id, castigo_id, monto::text, iva::text, iva_esperado::text AS esperado, previo::text
           FROM fila
          WHERE iva <> iva_esperado OR previo + monto > k_monto
             -- el más antiguo primero: al insertar, ningún castigo anterior del cliente tenía saldo por recuperar
             OR EXISTS (SELECT 1 FROM ledger.castigos k2
                         WHERE k2.empresa_id = fila.k_empresa AND k2.cliente_id = fila.k_cliente AND k2.id < fila.castigo_id
                           AND k2.created_at <= fila.created_at
                           AND k2.monto > coalesce((SELECT sum(o.monto) FROM ledger.recuperaciones_castigo o
                                                      JOIN billing.pagos op ON op.id = o.pago_id
                                                     WHERE o.castigo_id = k2.id AND o.created_at <= fila.created_at
                                                       AND (op.anulado_en IS NULL OR op.anulado_en > fila.created_at)), 0))
         UNION ALL
         SELECT 'castigo', id, id, monto_rec::text, iva_rec::text, iva::text, monto::text
           FROM vig
          WHERE monto_rec > monto OR iva_rec > iva OR (monto_rec - iva_rec) > (monto - iva)
             OR (monto_rec = monto AND iva_rec <> iva)`,
    )
    await revisar(
        '13.llegada_reatribuida (decisión (c): a lo sumo una llegada viva por documento y por línea; la reatribuida tiene su reverso espejo)',
        `WITH llegadas AS (
             SELECT a.id, a.origen_tipo AS tipo, a.origen_id AS documento_id,
                    NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id) AS viva,
                    (SELECT count(*) FROM ledger.asientos r WHERE r.reversa_de = a.id) AS reversos
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo IN ('deposito', 'traslado') AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
                AND c.codigo = '${TRANSITO}' AND m.haber > 0
         )
         SELECT 'documento' AS que, tipo || ' ' || documento_id AS id, count(*) FILTER (WHERE viva)::int AS vivas,
                max(reversos)::int AS reversos
           FROM llegadas GROUP BY tipo, documento_id
         HAVING count(*) FILTER (WHERE viva) > 1 OR max(reversos) > 1
         UNION ALL
         SELECT 'linea', x.linea_id::text, count(*)::int, 0
           FROM ledger.transitos_acreditados x
          WHERE ${E('x.empresa_id')} AND ${llegadaViva('x.tipo', 'x.documento_id')}
            -- E11: deshacer la conciliación revierte la llegada (fila con su reatribución); el mismo
            -- depósito puede llegar otra vez con la misma línea y solo cuenta la llegada vigente
            AND NOT EXISTS (SELECT 1 FROM ledger.transitos_reatribuciones rr WHERE rr.acreditado_id = x.id)
          GROUP BY x.linea_id HAVING count(*) > 1`,
    )

    /*
    | 15 · Compras, proveedores, retenciones, activos y diferidos (fase 5; contrato §3.4, §3.5, §10.10
    | y §19). Los de A3 (antes en `tests/ledger/verificar_compras.ts`, revisados por el auditor) más los del
    | auditor: el cálculo exacto de cada cuota, el alta y la baja de activos, el documento de la
    | compra y el libro de compras con SQL propio (sin la función del producto).
    */
    const PROVEEDORES = CUENTAS_GT.PROVEEDORES
    const IVA_CREDITO = CUENTAS_GT.IVA_CREDITO
    const RET_IVA_POR_PAGAR = CUENTAS_GT.RETENCIONES_IVA_POR_PAGAR
    const RET_ISR_POR_PAGAR = CUENTAS_GT.RETENCIONES_ISR_POR_PAGAR
    const compraAnulada = (c: string) =>
        `EXISTS (SELECT 1 FROM ledger.compras_anulaciones xa WHERE xa.compra_id = ${c}.id)`
    const pagoProveedorVivo = (pago: string) =>
        `NOT EXISTS (SELECT 1 FROM ledger.pagos_proveedores_anulaciones xp WHERE xp.pago_id = ${pago})`
    const signoCompra = (c: string) => `(CASE WHEN ${c}.tipo_documento = 'NCRE' THEN -1 ELSE 1 END)`
    /** saldo pendiente de la compra `c` al crédito: neto − NCRE vigentes − pagos vigentes − anticipos aplicados vigentes (B8) (0 si no es pagable) */
    const SALDO_COMPRA = `(CASE WHEN c.condicion <> 'credito' OR c.tipo_documento = 'NCRE' OR ${compraAnulada('c')} THEN 0
                       ELSE c.total - c.retencion_iva - c.retencion_isr
                            - coalesce((SELECT sum(n.total) FROM ledger.compras n WHERE n.compra_referencia_id = c.id
                                         AND n.tipo_documento = 'NCRE' AND NOT ${compraAnulada('n')}), 0)
                            - coalesce((SELECT sum(ap.monto) FROM ledger.pagos_proveedores_aplicaciones ap
                                         WHERE ap.compra_id = c.id AND ${pagoProveedorVivo('ap.pago_id')}), 0)
                            -- B8: las aplicaciones de anticipo vigentes pagan la compra igual que un pago
                            - coalesce((SELECT sum(aa.monto) FROM ledger.anticipos_proveedores_aplicaciones aa
                                         WHERE aa.compra_id = c.id AND NOT ${aplicacionAnticipoAnulada('aa.id')}), 0)
                  END)`
    await revisar(
        '15.auxiliar_sin_proveedor (2.1.03 sin proveedor_id o con un proveedor de otra empresa)',
        `SELECT m.id, m.asiento_id, c.codigo, m.proveedor_id
           FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
           JOIN ledger.asientos a ON a.id = m.asiento_id
           LEFT JOIN ledger.proveedores p ON p.id = m.proveedor_id
          WHERE ${E('a.empresa_id')}
            AND ((c.auxiliar_proveedor AND m.proveedor_id IS NULL)
                 OR (m.proveedor_id IS NOT NULL AND (p.empresa_id <> a.empresa_id OR NOT c.auxiliar_proveedor)))`,
    )
    await revisar(
        '15.cxp_distinta_de_compras_pendientes (2.1.03 por empresa y proveedor = Σ saldo de sus compras al crédito)',
        `WITH libro AS (
             SELECT a.empresa_id, m.proveedor_id, sum(m.haber - m.debe) AS saldo
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${PROVEEDORES}' AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         ), docs AS (
             SELECT c.empresa_id, c.proveedor_id, sum(${SALDO_COMPRA}) AS saldo
               FROM ledger.compras c WHERE ${E('c.empresa_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(l.empresa_id, d.empresa_id) AS empresa_id, coalesce(l.proveedor_id, d.proveedor_id) AS proveedor_id,
                coalesce(l.saldo, 0)::text AS libro, coalesce(d.saldo, 0)::text AS compras
           FROM libro l FULL JOIN docs d ON d.empresa_id = l.empresa_id AND d.proveedor_id = l.proveedor_id
          WHERE coalesce(l.saldo, 0) <> coalesce(d.saldo, 0)`,
    )
    await revisar(
        '15.compra_con_saldo_fuera_de_rango (0 ≤ saldo ≤ neto; Σ aplicaciones = monto del pago; solo a compras al crédito vigentes y nunca antes de su fecha)',
        `SELECT 'compra' AS que, c.id, (${SALDO_COMPRA})::text AS saldo, (c.total - c.retencion_iva - c.retencion_isr)::text AS neto
           FROM ledger.compras c WHERE ${E('c.empresa_id')}
            AND ((${SALDO_COMPRA}) < 0 OR (${SALDO_COMPRA}) > c.total - c.retencion_iva - c.retencion_isr)
         UNION ALL
         SELECT 'pago', pp.id, coalesce(sum(ap.monto), 0)::text, pp.monto::text FROM ledger.pagos_proveedores pp
           LEFT JOIN ledger.pagos_proveedores_aplicaciones ap ON ap.pago_id = pp.id
          WHERE ${E('pp.empresa_id')} GROUP BY pp.id, pp.monto HAVING coalesce(sum(ap.monto), 0) <> pp.monto
         UNION ALL
         SELECT 'aplicacion', ap.id, ap.monto::text, c.condicion || ' ' || c.tipo_documento
           FROM ledger.pagos_proveedores_aplicaciones ap JOIN ledger.compras c ON c.id = ap.compra_id
           JOIN ledger.pagos_proveedores pp ON pp.id = ap.pago_id
          WHERE ${E('c.empresa_id')}
            AND (c.condicion <> 'credito' OR c.tipo_documento = 'NCRE' OR c.proveedor_id <> pp.proveedor_id
                 -- observación del auditor (A3 la cerró con 422 pago_anterior_a_compra): no se paga antes de la compra
                 OR pp.fecha < c.fecha
                 OR c.empresa_id <> pp.empresa_id OR (${compraAnulada('c')} AND ${pagoProveedorVivo('pp.id')}))`,
    )
    await revisar(
        '15.compra_mal_contabilizada (un asiento con la fecha de la compra: IVA crédito con su etiqueta, retenciones y contrapartida por el neto; al contado su egreso por el neto; desde un egreso, el egreso vigente por el neto y su cuenta)',
        `WITH mov AS (
             SELECT a.origen_id AS compra_id, count(DISTINCT a.id) AS asientos, min(a.fecha) AS fecha,
                    sum(CASE WHEN c.codigo = '${IVA_CREDITO}' THEN m.debe - m.haber ELSE 0 END) AS iva,
                    sum(CASE WHEN c.codigo = '${RET_IVA_POR_PAGAR}' THEN m.haber - m.debe ELSE 0 END) AS ret_iva,
                    sum(CASE WHEN c.codigo = '${RET_ISR_POR_PAGAR}' THEN m.haber - m.debe ELSE 0 END) AS ret_isr,
                    sum(CASE WHEN c.codigo = '${PROVEEDORES}' THEN m.haber - m.debe ELSE 0 END) AS cxp,
                    bool_and(c.codigo <> '${PROVEEDORES}' OR m.proveedor_id = co.proveedor_id) AS proveedor_ok,
                    sum(CASE WHEN ${CAJA_O_BANCO('c.codigo')} THEN m.haber - m.debe ELSE 0 END) AS dinero,
                    sum(CASE WHEN m.cuadricula LIKE '_C_IVA' THEN (CASE WHEN m.cuadricula LIKE '+%' THEN 1 ELSE -1 END) * (m.debe + m.haber) ELSE 0 END) AS etiqueta_iva
               FROM ledger.asientos a JOIN ledger.compras co ON co.id = a.origen_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'compra' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
              GROUP BY 1
         )
         SELECT co.id, co.tipo_documento, co.condicion, co.iva::text, co.credito_fiscal, mov.iva::text AS iva_libro,
                mov.ret_iva::text, mov.ret_isr::text, mov.cxp::text, mov.dinero::text, mov.etiqueta_iva::text, mov.asientos,
                to_char(mov.fecha, 'YYYY-MM-DD') AS fecha_asiento, to_char(co.fecha, 'YYYY-MM-DD') AS fecha
           FROM ledger.compras co LEFT JOIN mov ON mov.compra_id = co.id
           LEFT JOIN ledger.egresos eg ON eg.compra_id = co.id
           LEFT JOIN ledger.egresos ee ON ee.id = co.egreso_id
          WHERE ${E('co.empresa_id')}
            AND (mov.compra_id IS NULL OR mov.asientos <> 1 OR NOT mov.proveedor_ok OR mov.fecha <> co.fecha
                 OR mov.iva <> (CASE WHEN co.credito_fiscal THEN co.iva ELSE 0 END) * ${signoCompra('co')}
                 OR mov.etiqueta_iva <> (CASE WHEN co.credito_fiscal THEN co.iva ELSE 0 END) * ${signoCompra('co')}
                 OR mov.ret_iva <> co.retencion_iva OR mov.ret_isr <> co.retencion_isr
                 OR mov.cxp <> (CASE WHEN co.condicion = 'credito' THEN (co.total - co.retencion_iva - co.retencion_isr)
                                     * ${signoCompra('co')} ELSE 0 END)
                 OR mov.dinero <> (CASE WHEN co.condicion = 'contado' AND co.egreso_id IS NULL
                                        THEN co.total - co.retencion_iva - co.retencion_isr ELSE 0 END)
                 OR (co.condicion = 'contado' AND co.egreso_id IS NULL
                     AND (eg.id IS NULL OR eg.monto <> co.total - co.retencion_iva - co.retencion_isr
                          OR eg.empresa_id <> co.empresa_id))
                 OR (co.condicion = 'credito' AND (eg.id IS NOT NULL OR co.egreso_id IS NOT NULL))
                 -- desde un egreso (§3.4 punto 3): el egreso pagó el neto, sigue vigente mientras la compra lo esté
                 -- y la reclasificación abona su cuenta por el neto
                 OR (co.egreso_id IS NOT NULL
                     AND (co.condicion <> 'contado' OR eg.id IS NOT NULL
                          OR ee.monto <> co.total - co.retencion_iva - co.retencion_isr
                          OR (NOT ${compraAnulada('co')}
                              AND EXISTS (SELECT 1 FROM ledger.egresos_anulaciones x WHERE x.egreso_id = ee.id))
                          OR (SELECT coalesce(sum(m.haber), 0) FROM ledger.asientos a
                                JOIN ledger.movimientos m ON m.asiento_id = a.id
                                JOIN ledger.egresos_categorias ec ON ec.id = ee.categoria_id AND ec.cuenta_id = m.cuenta_id
                               WHERE a.origen_tipo = 'compra' AND a.origen_id = co.id AND a.reversa_de IS NULL)
                             <> co.total - co.retencion_iva - co.retencion_isr)))`,
    )
    await revisar(
        '15.compra_distinta_de_su_documento (total = Σ líneas; IVA = Σ IVA de líneas; retención por impuesto = Σ de compras_retenciones; constancia emitida = su retención)',
        `WITH lin AS (
             SELECT compra_id, sum(base + iva) AS total, sum(iva) AS iva, sum(base) FILTER (WHERE exento) AS exento
               FROM ledger.compras_lineas GROUP BY 1
         ), ret AS (
             SELECT compra_id, coalesce(sum(monto) FILTER (WHERE impuesto = 'iva'), 0) AS iva,
                    coalesce(sum(monto) FILTER (WHERE impuesto = 'isr'), 0) AS isr
               FROM ledger.compras_retenciones GROUP BY 1
         )
         SELECT 'compra' AS que, co.id, co.total::text, lin.total::text AS lineas, co.iva::text, lin.iva::text AS iva_lineas,
                co.retencion_iva::text, coalesce(ret.iva, 0)::text AS ret_iva, co.retencion_isr::text, coalesce(ret.isr, 0)::text AS ret_isr
           FROM ledger.compras co LEFT JOIN lin ON lin.compra_id = co.id LEFT JOIN ret ON ret.compra_id = co.id
          WHERE ${E('co.empresa_id')}
            AND (lin.compra_id IS NULL OR lin.total <> co.total OR lin.iva <> co.iva OR coalesce(lin.exento, 0) <> co.exento
                 OR co.retencion_iva <> coalesce(ret.iva, 0) OR co.retencion_isr <> coalesce(ret.isr, 0))
         UNION ALL
         SELECT 'constancia', k.id, k.monto::text, r.monto::text, k.impuesto, r.impuesto, k.impuesto_codigo, r.impuesto_codigo, NULL, NULL
           FROM ledger.constancias_retencion k
           LEFT JOIN ledger.compras_retenciones r ON r.compra_id = k.compra_id AND r.impuesto_codigo = k.impuesto_codigo
          WHERE ${E('k.empresa_id')} AND k.direccion = 'emitida'
            AND (r.id IS NULL OR r.monto <> k.monto OR r.impuesto <> k.impuesto)`,
    )
    await revisar(
        '15.compra_anulada_mal (reverso espejo del asiento de la compra y, al contado, su egreso anulado con ese reverso)',
        `SELECT co.id, x.asiento_id, a.reversa_de, eg.id AS egreso_id, ea.asiento_id AS reverso_egreso
           FROM ledger.compras co JOIN ledger.compras_anulaciones x ON x.compra_id = co.id
           LEFT JOIN ledger.asientos a ON a.id = x.asiento_id
           LEFT JOIN ledger.egresos eg ON eg.compra_id = co.id
           LEFT JOIN ledger.egresos_anulaciones ea ON ea.egreso_id = eg.id
          WHERE ${E('co.empresa_id')}
            AND (a.id IS NULL OR a.origen_tipo <> 'compra' OR a.origen_id <> co.id
                 OR a.reversa_de IS DISTINCT FROM (SELECT o.id FROM ledger.asientos o WHERE o.origen_tipo = 'compra'
                                                     AND o.origen_id = co.id AND o.reversa_de IS NULL)
                 OR (eg.id IS NOT NULL AND ea.asiento_id IS DISTINCT FROM x.asiento_id))`,
    )
    await revisar(
        '15.reverso_de_compra_sin_sus_etiquetas (desvío c: el reverso de una compra copia cada etiqueta de impuesto con el signo contrario, para que el libro reste la anulación)',
        `WITH et AS (
             SELECT a.id AS asiento_id, coalesce(a.reversa_de, a.id) AS original, a.reversa_de IS NOT NULL AS es_reverso,
                    substr(m.cuadricula, 2) AS etiqueta,
                    sum(CASE WHEN left(m.cuadricula, 1) = '+' THEN 1 ELSE -1 END * (m.debe + m.haber)) AS valor
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
              WHERE a.origen_tipo = 'compra' AND m.cuadricula IS NOT NULL AND ${E('a.empresa_id')}
              GROUP BY 1, 2, 3, 4
         ), r AS (
             SELECT r.id, r.reversa_de FROM ledger.asientos r
              WHERE r.origen_tipo = 'compra' AND r.reversa_de IS NOT NULL AND ${E('r.empresa_id')}
         )
         , pares AS (
             SELECT r.id, r.reversa_de, e.etiqueta FROM r JOIN et e ON e.asiento_id IN (r.id, r.reversa_de)
              GROUP BY 1, 2, 3
         )
         SELECT p.id AS reverso, p.reversa_de AS original, p.etiqueta,
                o.valor::text AS original_valor, x.valor::text AS reverso_valor
           FROM pares p
           LEFT JOIN et o ON o.asiento_id = p.reversa_de AND o.etiqueta = p.etiqueta
           LEFT JOIN et x ON x.asiento_id = p.id AND x.etiqueta = p.etiqueta
          WHERE coalesce(x.valor, 0) <> -coalesce(o.valor, 0)`,
    )
    await revisar(
        '15.egreso_de_compra_con_asiento_propio (el pago al contado no genera otro asiento)',
        `SELECT e.id, e.compra_id FROM ledger.egresos e
          WHERE ${E('e.empresa_id')} AND e.compra_id IS NOT NULL
            AND EXISTS (SELECT 1 FROM ledger.asientos a WHERE a.origen_tipo = 'egreso' AND a.origen_id = e.id)`,
    )
    await revisar(
        '15.retenciones_por_pagar_distintas (2.1.04 = Σ retención de IVA, 2.1.05 = Σ retención de ISR de las compras vigentes + Σ ISR de los premios de sorteo entregados − los pagos vigentes de sus declaraciones)',
        `WITH docs AS (
             SELECT empresa_id, sum(iva) AS iva, sum(isr) AS isr FROM (
                 SELECT c.empresa_id, c.retencion_iva AS iva, c.retencion_isr AS isr
                   FROM ledger.compras c WHERE ${E('c.empresa_id')} AND NOT ${compraAnulada('c')}
                 UNION ALL
                 SELECT s.empresa_id, 0, g.retencion_isr
                   FROM lealtad.sorteos_ganadores g JOIN lealtad.sorteos s ON s.id = g.sorteo_id
                  WHERE ${E('s.empresa_id')} AND g.estado = 'entregado'
                 UNION ALL
                 -- fase 7 PR C: el pago vigente de una declaración de retenciones las salda
                 SELECT dp.empresa_id, CASE WHEN d.impuesto = 'retenciones_iva' THEN -dp.impuesto ELSE 0 END,
                        CASE WHEN d.impuesto = 'retenciones_isr' THEN -dp.impuesto ELSE 0 END
                   FROM fiscal.declaraciones_pagos dp JOIN fiscal.declaraciones d ON d.id = dp.declaracion_id
                  WHERE ${E('dp.empresa_id')} AND d.impuesto IN ('retenciones_iva', 'retenciones_isr')
                    AND NOT EXISTS (SELECT 1 FROM fiscal.declaraciones_pagos_anulaciones x WHERE x.pago_id = dp.id)
             ) x GROUP BY 1
         ), libro AS (
             SELECT a.empresa_id,
                    sum(CASE WHEN c.codigo = '${RET_IVA_POR_PAGAR}' THEN m.haber - m.debe ELSE 0 END) AS iva,
                    sum(CASE WHEN c.codigo = '${RET_ISR_POR_PAGAR}' THEN m.haber - m.debe ELSE 0 END) AS isr
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE ${E('a.empresa_id')} AND c.codigo IN ('${RET_IVA_POR_PAGAR}', '${RET_ISR_POR_PAGAR}')
              GROUP BY 1
         )
         SELECT coalesce(d.empresa_id, l.empresa_id) AS empresa_id, coalesce(d.iva, 0)::text AS docs_iva,
                coalesce(l.iva, 0)::text AS libro_iva, coalesce(d.isr, 0)::text AS docs_isr, coalesce(l.isr, 0)::text AS libro_isr
           FROM docs d FULL JOIN libro l ON l.empresa_id = d.empresa_id
          WHERE coalesce(d.iva, 0) <> coalesce(l.iva, 0) OR coalesce(d.isr, 0) <> coalesce(l.isr, 0)`,
    )
    await revisar(
        '15.pago_proveedor_mal_contabilizado (2.1.03 debe = monto con su proveedor; la cuenta de su caja, banco o cuenta bancaria haber = monto; fecha del pago; anulado = reverso)',
        `WITH mov AS (
             SELECT a.origen_id AS pago_id, min(a.fecha) AS fecha,
                    sum(CASE WHEN c.codigo = '${PROVEEDORES}' AND m.proveedor_id = pp.proveedor_id THEN m.debe - m.haber ELSE 0 END) AS cxp,
                    sum(CASE WHEN m.cuenta_id = pp.cuenta_id THEN m.haber - m.debe ELSE 0 END) AS dinero,
                    count(*) AS lineas,
                    bool_or(EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)) AS revertido
               FROM ledger.asientos a JOIN ledger.pagos_proveedores pp ON pp.id = a.origen_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'pago_proveedor' AND a.reversa_de IS NULL
              GROUP BY 1
         )
         SELECT pp.id, pp.metodo, pp.monto::text, mov.cxp::text, mov.dinero::text, mov.lineas, mov.revertido,
                NOT ${pagoProveedorVivo('pp.id')} AS anulado
           FROM ledger.pagos_proveedores pp LEFT JOIN mov ON mov.pago_id = pp.id
           LEFT JOIN ledger.cajas cj ON cj.id = pp.caja_id
           LEFT JOIN ledger.cajas_turnos t ON t.id = pp.turno_id
           LEFT JOIN ledger.bancos b ON b.id = pp.banco_id
           LEFT JOIN billing.cuentas_bancarias cb ON cb.id = pp.cuenta_bancaria_id
          WHERE ${E('pp.empresa_id')}
            AND (mov.pago_id IS NULL OR mov.cxp <> pp.monto OR mov.dinero <> pp.monto OR mov.lineas <> 2
                 OR mov.fecha <> pp.fecha
                 OR mov.revertido = ${pagoProveedorVivo('pp.id')}
                 OR pp.cuenta_id IS DISTINCT FROM coalesce(cj.cuenta_id, b.cuenta_id, cb.cuenta_id)
                 OR coalesce(cj.empresa_id, cb.empresa_id, pp.empresa_id) <> pp.empresa_id
                 OR (pp.turno_id IS NOT NULL AND t.caja_id IS DISTINCT FROM pp.caja_id))`,
    )
    /*
    | 15 bis · Anticipos a proveedores (B8, plan de contabilidad §7): 1.1.16 con auxiliar por proveedor;
    | el anticipo sale de caja o banco y se aplica a compras al crédito del mismo proveedor; se deshace
    | o se anula solo con asiento de reverso.
    */
    const ANTICIPOS_PROV = CUENTAS_GT.ANTICIPOS_PROVEEDORES
    await revisar(
        '15.anticipos_a_proveedores_distintos (B8: 1.1.16 por empresa y proveedor = Σ (monto − aplicaciones vigentes) de sus anticipos vigentes; un anticipo anulado no deja saldo)',
        `WITH libro AS (
             SELECT a.empresa_id, m.proveedor_id, sum(m.debe - m.haber) AS saldo
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${ANTICIPOS_PROV}' AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         ), docs AS (
             SELECT ap.empresa_id, ap.proveedor_id,
                    sum(ap.monto - coalesce((SELECT sum(aa.monto) FROM ledger.anticipos_proveedores_aplicaciones aa
                                              WHERE aa.anticipo_id = ap.id AND NOT ${aplicacionAnticipoAnulada('aa.id')}), 0)) AS saldo
               FROM ledger.anticipos_proveedores ap
              WHERE ${E('ap.empresa_id')} AND NOT ${anticipoProveedorAnulado('ap.id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(l.empresa_id, d.empresa_id) AS empresa_id, coalesce(l.proveedor_id, d.proveedor_id) AS proveedor_id,
                coalesce(l.saldo, 0)::text AS libro, coalesce(d.saldo, 0)::text AS anticipos
           FROM libro l FULL JOIN docs d ON d.empresa_id = l.empresa_id AND d.proveedor_id IS NOT DISTINCT FROM l.proveedor_id
          WHERE coalesce(l.saldo, 0) <> coalesce(d.saldo, 0)`,
    )
    await revisar(
        '15.movimiento_en_1.1.16_de_origen_inesperado (B8: 1.1.16 solo la mueven el anticipo, su aplicación y sus reversos)',
        `SELECT m.id, m.asiento_id, a.origen_tipo, m.debe::text, m.haber::text
           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE c.codigo = '${ANTICIPOS_PROV}' AND ${E('a.empresa_id')}
            AND a.origen_tipo NOT IN ('anticipo_proveedor', 'aplicacion_anticipo')`,
    )
    await revisar(
        '15.anticipo_proveedor_mal_contabilizado (B8: un asiento anticipo_proveedor original de su empresa con la fecha del anticipo: 1.1.16 debe = monto con su proveedor y la cuenta de su caja, banco o cuenta bancaria haber = monto, nada más; caja con su turno, banco sin turno; anulado ⇔ ese asiento tiene un reverso, uno, y la anulación apunta a él; nunca anulado con aplicaciones vigentes; ningún asiento anticipo_proveedor sin su anticipo)',
        `WITH orig AS (
             SELECT a.origen_id AS anticipo_id, count(*) AS asientos, min(a.id) AS asiento_id, min(a.fecha) AS fecha,
                    bool_and(a.empresa_id = ap.empresa_id) AS misma_empresa
               FROM ledger.asientos a JOIN ledger.anticipos_proveedores ap ON ap.id = a.origen_id
              WHERE a.origen_tipo = 'anticipo_proveedor' AND a.reversa_de IS NULL
              GROUP BY 1
         ), mov AS (
             SELECT o.anticipo_id,
                    sum(CASE WHEN c.codigo = '${ANTICIPOS_PROV}' AND m.proveedor_id = ap.proveedor_id THEN m.debe - m.haber ELSE 0 END) AS anticipo,
                    sum(CASE WHEN m.cuenta_id = ap.cuenta_id THEN m.haber - m.debe ELSE 0 END) AS dinero,
                    count(*) AS lineas,
                    (SELECT count(*) FROM ledger.asientos r WHERE r.reversa_de = o.asiento_id) AS reversos,
                    (SELECT max(r.id) FROM ledger.asientos r WHERE r.reversa_de = o.asiento_id) AS reverso_id
               FROM orig o JOIN ledger.anticipos_proveedores ap ON ap.id = o.anticipo_id
               JOIN ledger.movimientos m ON m.asiento_id = o.asiento_id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              GROUP BY o.anticipo_id, o.asiento_id
         )
         SELECT 'anticipo' AS que, ap.id, ap.metodo, ap.monto::text, mov.anticipo::text, mov.dinero::text, mov.lineas, mov.reversos,
                x.asiento_id AS asiento_anulacion, mov.reverso_id
           FROM ledger.anticipos_proveedores ap
           LEFT JOIN orig o ON o.anticipo_id = ap.id LEFT JOIN mov ON mov.anticipo_id = ap.id
           LEFT JOIN ledger.anticipos_proveedores_anulaciones x ON x.anticipo_id = ap.id
           LEFT JOIN ledger.cajas cj ON cj.id = ap.caja_id
           LEFT JOIN ledger.cajas_turnos t ON t.id = ap.turno_id
           LEFT JOIN ledger.bancos b ON b.id = ap.banco_id
           LEFT JOIN billing.cuentas_bancarias cb ON cb.id = ap.cuenta_bancaria_id
           LEFT JOIN ledger.proveedores pv ON pv.id = ap.proveedor_id
          WHERE ${E('ap.empresa_id')}
            AND (o.anticipo_id IS NULL OR o.asientos <> 1 OR NOT o.misma_empresa OR o.fecha <> ap.fecha
                 OR mov.anticipo <> ap.monto OR mov.dinero <> ap.monto OR mov.lineas <> 2
                 OR pv.empresa_id <> ap.empresa_id
                 OR ap.cuenta_id IS DISTINCT FROM coalesce(cj.cuenta_id, b.cuenta_id, cb.cuenta_id)
                 OR coalesce(cj.empresa_id, cb.empresa_id, ap.empresa_id) <> ap.empresa_id
                 OR (ap.metodo = 'caja' AND (ap.turno_id IS NULL OR t.caja_id IS DISTINCT FROM ap.caja_id))
                 OR (ap.metodo <> 'caja' AND ap.turno_id IS NOT NULL)
                 OR (x.id IS NULL AND mov.reversos <> 0)
                 OR (x.id IS NOT NULL AND (mov.reversos <> 1 OR x.asiento_id IS DISTINCT FROM mov.reverso_id))
                 OR (x.id IS NOT NULL AND EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_aplicaciones aa
                                                   WHERE aa.anticipo_id = ap.id AND NOT ${aplicacionAnticipoAnulada('aa.id')})))
         UNION ALL
         SELECT 'asiento_sin_anticipo', a.id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
           FROM ledger.asientos a LEFT JOIN ledger.anticipos_proveedores ap ON ap.id = a.origen_id
          WHERE a.origen_tipo = 'anticipo_proveedor' AND ${E('a.empresa_id')}
            AND (ap.id IS NULL OR ap.empresa_id <> a.empresa_id)`,
    )
    await revisar(
        '15.aplicacion_anticipo_mal (B8: cada aplicación con un asiento aplicacion_anticipo original de su empresa y fecha: 2.1.03 debe = 1.1.16 haber = monto, los dos con el proveedor, nada más; deshecha ⇔ ese asiento tiene un reverso, uno, y la anulación apunta a él; solo a compras al crédito vigentes (no NCRE) del proveedor y la empresa del anticipo, nunca antes de la compra ni del anticipo; Σ aplicaciones vigentes ≤ monto del anticipo; ningún asiento aplicacion_anticipo sin su aplicación)',
        `WITH orig AS (
             SELECT a.origen_id AS aplicacion_id, count(*) AS asientos, min(a.id) AS asiento_id, min(a.fecha) AS fecha,
                    bool_and(a.empresa_id = ap.empresa_id) AS misma_empresa
               FROM ledger.asientos a
               JOIN ledger.anticipos_proveedores_aplicaciones aa ON aa.id = a.origen_id
               JOIN ledger.anticipos_proveedores ap ON ap.id = aa.anticipo_id
              WHERE a.origen_tipo = 'aplicacion_anticipo' AND a.reversa_de IS NULL
              GROUP BY 1
         ), mov AS (
             SELECT o.aplicacion_id,
                    sum(CASE WHEN c.codigo = '${PROVEEDORES}' AND m.proveedor_id = ap.proveedor_id THEN m.debe - m.haber ELSE 0 END) AS cxp,
                    sum(CASE WHEN c.codigo = '${ANTICIPOS_PROV}' AND m.proveedor_id = ap.proveedor_id THEN m.haber - m.debe ELSE 0 END) AS anticipo,
                    count(*) AS lineas,
                    (SELECT count(*) FROM ledger.asientos r WHERE r.reversa_de = o.asiento_id) AS reversos,
                    (SELECT max(r.id) FROM ledger.asientos r WHERE r.reversa_de = o.asiento_id) AS reverso_id
               FROM orig o JOIN ledger.anticipos_proveedores_aplicaciones aa ON aa.id = o.aplicacion_id
               JOIN ledger.anticipos_proveedores ap ON ap.id = aa.anticipo_id
               JOIN ledger.movimientos m ON m.asiento_id = o.asiento_id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              GROUP BY o.aplicacion_id, o.asiento_id
         )
         SELECT 'aplicacion' AS que, aa.id, aa.anticipo_id, aa.compra_id, aa.monto::text, mov.cxp::text, mov.anticipo::text,
                mov.lineas, mov.reversos, x.asiento_id AS asiento_anulacion
           FROM ledger.anticipos_proveedores_aplicaciones aa
           JOIN ledger.anticipos_proveedores ap ON ap.id = aa.anticipo_id
           JOIN ledger.compras c ON c.id = aa.compra_id
           LEFT JOIN orig o ON o.aplicacion_id = aa.id LEFT JOIN mov ON mov.aplicacion_id = aa.id
           LEFT JOIN ledger.anticipos_proveedores_aplicaciones_anulaciones x ON x.aplicacion_id = aa.id
          WHERE ${E('ap.empresa_id')}
            AND (o.aplicacion_id IS NULL OR o.asientos <> 1 OR NOT o.misma_empresa OR o.fecha <> aa.fecha
                 OR mov.cxp <> aa.monto OR mov.anticipo <> aa.monto OR mov.lineas <> 2
                 OR c.condicion <> 'credito' OR c.tipo_documento = 'NCRE'
                 OR c.proveedor_id <> ap.proveedor_id OR c.empresa_id <> ap.empresa_id
                 OR aa.fecha < c.fecha OR aa.fecha < ap.fecha
                 OR (x.id IS NULL AND (mov.reversos <> 0 OR ${compraAnulada('c')} OR ${anticipoProveedorAnulado('ap.id')}))
                 OR (x.id IS NOT NULL AND (mov.reversos <> 1 OR x.asiento_id IS DISTINCT FROM mov.reverso_id)))
         UNION ALL
         SELECT 'anticipo_aplicado_de_mas', ap.id, ap.id, NULL, ap.monto::text, sum(aa.monto)::text, NULL, NULL, NULL, NULL
           FROM ledger.anticipos_proveedores ap JOIN ledger.anticipos_proveedores_aplicaciones aa ON aa.anticipo_id = ap.id
          WHERE ${E('ap.empresa_id')} AND NOT ${aplicacionAnticipoAnulada('aa.id')}
          GROUP BY ap.id, ap.monto HAVING sum(aa.monto) > ap.monto
         UNION ALL
         SELECT 'asiento_sin_aplicacion', a.id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'aplicacion_anticipo' AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_aplicaciones aa
                              JOIN ledger.anticipos_proveedores ap ON ap.id = aa.anticipo_id
                             WHERE aa.id = a.origen_id AND ap.empresa_id = a.empresa_id)`,
    )

    /*
    | 15 ter · Constancias por recibir (B10, plan de contabilidad §5.8, decisión N6 del PM): la retención
    | que el cliente descontó sin entregar la constancia va a 1.1.05 / 1.1.06 sin etiqueta (fuera de la
    | declaración); al llegar, el asiento constancia_recibida pasa la etiqueta al mes de la recepción y
    | se revierte con el pago.
    */
    const [migracionB10] = await filas(
        `SELECT coalesce(min(migration_time), now()) AS desde FROM adonis_schema WHERE name LIKE '%create_constancias_por_recibir_table'`,
    )
    const desdeB10 =
        migracionB10?.desde instanceof Date ? migracionB10.desde.toISOString() : String(migracionB10?.desde)
    const RET_IVA = CUENTAS_GT.IVA_RETENIDO_CLIENTES
    const RET_ISR = CUENTAS_GT.ISR_RETENIDO_CLIENTES
    const cuentaRetencion = (impuesto: string) =>
        `(CASE ${impuesto} WHEN 'iva' THEN '${RET_IVA}' ELSE '${RET_ISR}' END)`
    const etiquetaRetencion = (impuesto: string) =>
        `(CASE ${impuesto} WHEN 'iva' THEN 'RET_IVA_REC' ELSE 'RET_ISR_REC' END)`
    await revisar(
        '15.constancia_por_recibir_mal (B10: la por recibir es de la empresa y el pagador de su pago, aplicado a su factura; recibida: su constancia con número es del mismo pago, empresa, cliente, impuesto, código y monto, y su asiento constancia_recibida de su empresa con la fecha de la recepción es 1.1.05|1.1.06 debe = monto con +RET_*_REC y la misma cuenta haber = monto sin etiqueta, nada más; su asiento se revierte ⇔ el pago está anulado; sin recepción, ningún asiento; ningún asiento constancia_recibida sin su recepción)',
        `WITH r AS (
             SELECT rr.*, kp.empresa_id, kp.impuesto, kp.monto, kp.pago_id,
                    (SELECT count(*) FROM ledger.asientos a WHERE a.origen_tipo = 'constancia_recibida' AND a.origen_id = kp.id
                        AND a.reversa_de IS NULL) AS originales,
                    (SELECT count(*) FROM ledger.asientos x WHERE x.reversa_de = rr.asiento_id) AS reversos
               FROM ledger.constancias_por_recibir_recepciones rr JOIN ledger.constancias_por_recibir kp ON kp.id = rr.por_recibir_id
         ), mov AS (
             SELECT r.id AS recepcion_id, count(*) AS lineas,
                    sum(CASE WHEN c.codigo = ${cuentaRetencion('r.impuesto')} AND m.debe > 0
                              AND m.cuadricula = '+' || ${etiquetaRetencion('r.impuesto')} AND m.impuesto_codigo IS NOT NULL
                             THEN m.debe ELSE 0 END) AS con_etiqueta,
                    sum(CASE WHEN c.codigo = ${cuentaRetencion('r.impuesto')} AND m.haber > 0 AND m.cuadricula IS NULL
                              AND m.impuesto_codigo IS NULL THEN m.haber ELSE 0 END) AS sin_etiqueta
               FROM r JOIN ledger.movimientos m ON m.asiento_id = r.asiento_id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              GROUP BY r.id
         )
         SELECT 'por_recibir' AS que, kp.id, kp.pago_id, kp.impuesto, kp.monto::text, NULL AS detalle
           FROM ledger.constancias_por_recibir kp JOIN billing.pagos p ON p.id = kp.pago_id
          WHERE ${E('kp.empresa_id')}
            AND (p.empresa_id <> kp.empresa_id OR p.cliente_id <> kp.cliente_id
                 OR (kp.factura_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM billing.pagos_aplicaciones pa
                                                                 WHERE pa.pago_id = kp.pago_id AND pa.factura_id = kp.factura_id))
                 OR (NOT ${constanciaRecibida('kp.id')}
                     AND EXISTS (SELECT 1 FROM ledger.asientos a WHERE a.origen_tipo = 'constancia_recibida' AND a.origen_id = kp.id)))
         UNION ALL
         SELECT 'recepcion', r.por_recibir_id, r.pago_id, r.impuesto, r.monto::text,
                json_build_object('lineas', mov.lineas, 'con_etiqueta', mov.con_etiqueta, 'sin_etiqueta', mov.sin_etiqueta,
                                  'originales', r.originales, 'reversos', r.reversos)::text
           FROM r JOIN ledger.constancias_retencion k ON k.id = r.constancia_id
           JOIN ledger.constancias_por_recibir kp ON kp.id = r.por_recibir_id
           JOIN ledger.asientos a ON a.id = r.asiento_id
           JOIN billing.pagos p ON p.id = r.pago_id
           LEFT JOIN mov ON mov.recepcion_id = r.id
          WHERE ${E('r.empresa_id')}
            AND (k.direccion <> 'recibida' OR k.pago_id <> kp.pago_id OR k.empresa_id <> kp.empresa_id
                 OR k.cliente_id IS DISTINCT FROM kp.cliente_id OR k.impuesto <> kp.impuesto
                 OR k.impuesto_codigo <> kp.impuesto_codigo OR k.monto <> kp.monto OR k.numero IS NULL
                 OR a.origen_tipo <> 'constancia_recibida' OR a.origen_id <> kp.id OR a.reversa_de IS NOT NULL
                 OR a.empresa_id <> kp.empresa_id OR a.fecha <> r.fecha OR r.originales <> 1
                 OR mov.lineas <> 2 OR mov.con_etiqueta <> kp.monto OR mov.sin_etiqueta <> kp.monto
                 OR (p.estado = 'anulado') <> (r.reversos = 1) OR r.reversos > 1)
         UNION ALL
         SELECT 'asiento_sin_recepcion', a.id, NULL, NULL, NULL, NULL
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'constancia_recibida' AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.constancias_por_recibir_recepciones rr
                              JOIN ledger.constancias_por_recibir kp ON kp.id = rr.por_recibir_id
                             WHERE kp.id = a.origen_id AND kp.empresa_id = a.empresa_id
                               AND (rr.asiento_id = a.id OR rr.asiento_id = a.reversa_de))`,
    )
    await revisar(
        '5.pago_con_etiqueta_de_retencion_distinta (B10: en los asientos originales del pago, 1.1.05 / 1.1.06 con etiqueta +RET_*_REC = Σ constancias con número entregadas con el pago (no las que llegaron después) y sin etiqueta = Σ sus retenciones por recibir, por impuesto)',
        `WITH mov AS (
             SELECT a.origen_id AS pago_id,
                    sum(CASE WHEN c.codigo = '${RET_IVA}' AND m.cuadricula = '+RET_IVA_REC' THEN m.debe - m.haber ELSE 0 END) AS iva_etiqueta,
                    sum(CASE WHEN c.codigo = '${RET_IVA}' AND m.cuadricula IS NULL THEN m.debe - m.haber ELSE 0 END) AS iva_sin,
                    sum(CASE WHEN c.codigo = '${RET_ISR}' AND m.cuadricula = '+RET_ISR_REC' THEN m.debe - m.haber ELSE 0 END) AS isr_etiqueta,
                    sum(CASE WHEN c.codigo = '${RET_ISR}' AND m.cuadricula IS NULL THEN m.debe - m.haber ELSE 0 END) AS isr_sin
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'pago' AND a.reversa_de IS NULL AND a.created_at > '${desdeB10}'::timestamptz
              GROUP BY 1
         ), docs AS (
             SELECT p.id AS pago_id,
                    coalesce((SELECT sum(k.monto) FROM ledger.constancias_retencion k WHERE k.pago_id = p.id AND k.direccion = 'recibida'
                                AND k.impuesto = 'iva'
                                AND NOT EXISTS (SELECT 1 FROM ledger.constancias_por_recibir_recepciones rr WHERE rr.constancia_id = k.id)), 0) AS iva_etiqueta,
                    coalesce((SELECT sum(kp.monto) FROM ledger.constancias_por_recibir kp WHERE kp.pago_id = p.id AND kp.impuesto = 'iva'), 0) AS iva_sin,
                    coalesce((SELECT sum(k.monto) FROM ledger.constancias_retencion k WHERE k.pago_id = p.id AND k.direccion = 'recibida'
                                AND k.impuesto = 'isr'
                                AND NOT EXISTS (SELECT 1 FROM ledger.constancias_por_recibir_recepciones rr WHERE rr.constancia_id = k.id)), 0) AS isr_etiqueta,
                    coalesce((SELECT sum(kp.monto) FROM ledger.constancias_por_recibir kp WHERE kp.pago_id = p.id AND kp.impuesto = 'isr'), 0) AS isr_sin
               FROM billing.pagos p WHERE ${E('p.empresa_id')}
         )
         SELECT d.pago_id, mov.iva_etiqueta::text, d.iva_etiqueta::text AS docs_iva_etiqueta, mov.iva_sin::text, d.iva_sin::text AS docs_iva_sin,
                mov.isr_etiqueta::text, d.isr_etiqueta::text AS docs_isr_etiqueta, mov.isr_sin::text, d.isr_sin::text AS docs_isr_sin
           FROM docs d JOIN mov ON mov.pago_id = d.pago_id
          WHERE mov.iva_etiqueta <> d.iva_etiqueta OR mov.iva_sin <> d.iva_sin
             OR mov.isr_etiqueta <> d.isr_etiqueta OR mov.isr_sin <> d.isr_sin`,
    )
    await revisar(
        '15.etiquetas_de_retencion_distintas_de_constancias (B10 y declaración: por empresa, mes e impuesto, Σ etiquetas RET_IVA_REC / RET_ISR_REC = Σ constancias recibidas con número en el mes de su asiento (el del pago o, si llegó después, el de constancia_recibida) − las del mes del reverso de ese asiento; las por recibir no suman)',
        `WITH k AS (
             SELECT k.empresa_id, k.impuesto, k.monto,
                    coalesce((SELECT rr.asiento_id FROM ledger.constancias_por_recibir_recepciones rr WHERE rr.constancia_id = k.id),
                             (SELECT min(a.id) FROM ledger.asientos a
                               WHERE a.origen_tipo = 'pago' AND a.origen_id = k.pago_id AND a.reversa_de IS NULL)) AS asiento_id
               FROM ledger.constancias_retencion k
              WHERE k.direccion = 'recibida' AND ${E('k.empresa_id')}
         ), docs AS (
             SELECT empresa_id, impuesto, mes, sum(monto) AS monto FROM (
                 SELECT k.empresa_id, k.impuesto, to_char(a.fecha, 'YYYY-MM') AS mes, k.monto
                   FROM k JOIN ledger.asientos a ON a.id = k.asiento_id AND a.created_at > '${desdeB10}'::timestamptz
                 UNION ALL
                 SELECT k.empresa_id, k.impuesto, to_char(r.fecha, 'YYYY-MM'), -k.monto
                   FROM k JOIN ledger.asientos r ON r.reversa_de = k.asiento_id AND r.created_at > '${desdeB10}'::timestamptz
             ) x GROUP BY 1, 2, 3
         ), libro AS (
             SELECT a.empresa_id, CASE substr(m.cuadricula, 2) WHEN 'RET_IVA_REC' THEN 'iva' ELSE 'isr' END AS impuesto,
                    to_char(a.fecha, 'YYYY-MM') AS mes,
                    sum(CASE WHEN left(m.cuadricula, 1) = '+' THEN 1 ELSE -1 END * (m.debe + m.haber)) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
              WHERE substr(m.cuadricula, 2) IN ('RET_IVA_REC', 'RET_ISR_REC') AND ${E('a.empresa_id')}
                AND a.created_at > '${desdeB10}'::timestamptz
              GROUP BY 1, 2, 3
         )
         SELECT coalesce(d.empresa_id, l.empresa_id) AS empresa_id, coalesce(d.impuesto, l.impuesto) AS impuesto,
                coalesce(d.mes, l.mes) AS mes, coalesce(d.monto, 0)::text AS constancias, coalesce(l.monto, 0)::text AS etiquetas
           FROM docs d FULL JOIN libro l ON l.empresa_id = d.empresa_id AND l.impuesto = d.impuesto AND l.mes = d.mes
          WHERE coalesce(d.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '15.retenciones_recibidas_distintas (1.1.05 y 1.1.06 sin la liquidación del IVA = Σ constancias recibidas + por recibir sin recepción (B10) de pagos vigentes, por impuesto; lo que la liquidación usa lo revisa el inv. 22)',
        `WITH docs AS (
             SELECT k.empresa_id,
                    sum(CASE WHEN k.impuesto = 'iva' THEN k.monto ELSE 0 END) AS iva,
                    sum(CASE WHEN k.impuesto = 'isr' THEN k.monto ELSE 0 END) AS isr
               FROM (SELECT empresa_id, pago_id, impuesto, monto FROM ledger.constancias_retencion WHERE direccion = 'recibida'
                     UNION ALL
                     -- B10: la retención por recibir está en 1.1.05 / 1.1.06 (sin etiqueta) hasta que llega
                     SELECT kp.empresa_id, kp.pago_id, kp.impuesto, kp.monto FROM ledger.constancias_por_recibir kp
                      WHERE NOT ${constanciaRecibida('kp.id')}) k
               JOIN billing.pagos p ON p.id = k.pago_id
              WHERE p.estado = 'registrado' AND ${E('k.empresa_id')}
              GROUP BY 1
         ), libro AS (
             SELECT a.empresa_id,
                    sum(CASE WHEN c.codigo = '${CUENTAS_GT.IVA_RETENIDO_CLIENTES}' THEN m.debe - m.haber ELSE 0 END) AS iva,
                    sum(CASE WHEN c.codigo = '${CUENTAS_GT.ISR_RETENIDO_CLIENTES}' THEN m.debe - m.haber ELSE 0 END) AS isr
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE ${E('a.empresa_id')} AND a.origen_tipo <> 'liquidacion_impuesto'
                AND c.codigo IN ('${CUENTAS_GT.IVA_RETENIDO_CLIENTES}', '${CUENTAS_GT.ISR_RETENIDO_CLIENTES}')
              GROUP BY 1
         )
         SELECT coalesce(d.empresa_id, l.empresa_id) AS empresa_id, coalesce(d.iva, 0)::text AS docs_iva,
                coalesce(l.iva, 0)::text AS libro_iva, coalesce(d.isr, 0)::text AS docs_isr, coalesce(l.isr, 0)::text AS libro_isr
           FROM docs d FULL JOIN libro l ON l.empresa_id = d.empresa_id
          WHERE coalesce(d.iva, 0) <> coalesce(l.iva, 0) OR coalesce(d.isr, 0) <> coalesce(l.isr, 0)`,
    )
    await revisar(
        '15.libro_compras_distinto_de_1.1.04 (desvío c: por empresa y mes, Σ IVA con crédito de las compras por periodo_iva − anulaciones en el mes de su reverso = movimiento de 1.1.04; 1.1.04 solo lo mueven compras y la liquidación del IVA, que revisa el inv. 22)',
        `WITH docs AS (
             SELECT empresa_id, mes, sum(monto) AS monto FROM (
                 SELECT c.empresa_id, to_char(c.periodo_iva, 'YYYY-MM') AS mes, c.iva * ${signoCompra('c')} AS monto
                   FROM ledger.compras c WHERE c.credito_fiscal AND ${E('c.empresa_id')}
                 UNION ALL
                 SELECT c.empresa_id, to_char(a.fecha, 'YYYY-MM'), -c.iva * ${signoCompra('c')}
                   FROM ledger.compras c JOIN ledger.compras_anulaciones x ON x.compra_id = c.id
                   JOIN ledger.asientos a ON a.id = x.asiento_id
                  WHERE c.credito_fiscal AND ${E('c.empresa_id')}
             ) d GROUP BY 1, 2
         ), libro AS (
             SELECT a.empresa_id, to_char(a.fecha, 'YYYY-MM') AS mes, sum(m.debe - m.haber) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${IVA_CREDITO}' AND a.origen_tipo = 'compra' AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(d.empresa_id, l.empresa_id) AS empresa_id, coalesce(d.mes, l.mes) AS mes,
                coalesce(d.monto, 0)::text AS libro_compras, coalesce(l.monto, 0)::text AS cuenta, NULL AS origen
           FROM docs d FULL JOIN libro l ON l.empresa_id = d.empresa_id AND l.mes = d.mes
          WHERE coalesce(d.monto, 0) <> coalesce(l.monto, 0)
         UNION ALL
         SELECT a.empresa_id, to_char(a.fecha, 'YYYY-MM'), NULL, (m.debe - m.haber)::text, a.origen_tipo
           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE c.codigo = '${IVA_CREDITO}' AND a.origen_tipo NOT IN ('compra', 'liquidacion_impuesto') AND ${E('a.empresa_id')}`,
    )
    await revisar(
        '15.activo_depreciado_de_mas (inicial + Σ cuotas vigentes ≤ costo − residual; una cuota por activo y mes)',
        `SELECT ac.id, ac.costo::text, ac.valor_residual::text, coalesce(sum(q.monto), 0)::text AS depreciado
           FROM ledger.activos ac LEFT JOIN ledger.activos_cuotas q ON q.activo_id = ac.id
                AND NOT EXISTS (SELECT 1 FROM ledger.asientos qr WHERE qr.reversa_de = q.asiento_id)
          WHERE ${E('ac.empresa_id')}
          GROUP BY ac.id, ac.costo, ac.valor_residual, ac.depreciacion_inicial
         HAVING ac.depreciacion_inicial + coalesce(sum(q.monto), 0) > ac.costo - ac.valor_residual
             OR count(q.id) <> count(DISTINCT q.mes)`,
    )
    await revisar(
        '15.cuota_de_depreciacion_mal_calculada (lineal: cuota = redondeo((costo − residual) × tasa / 1200), la última completa lo depreciable; meses seguidos desde el inicio y terminados)',
        `WITH q AS (
             SELECT q.*, ac.costo, ac.valor_residual, ac.depreciacion_inicial, ac.inicio_depreciacion, ac.empresa_id,
                    round((ac.costo - ac.valor_residual) * ac.tasa_anual::numeric / 1200, 2) AS cuota,
                    row_number() OVER (PARTITION BY q.activo_id ORDER BY q.mes) AS n,
                    ac.depreciacion_inicial + coalesce(sum(q.monto) OVER (PARTITION BY q.activo_id ORDER BY q.mes
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS previo
               FROM ledger.activos_cuotas q JOIN ledger.activos ac ON ac.id = q.activo_id
              WHERE ${E('ac.empresa_id')}
         ), x AS (
             SELECT q.*, costo - valor_residual - previo AS restante FROM q
         )
         SELECT x.id, x.activo_id, to_char(x.mes, 'YYYY-MM') AS mes, x.n::int, x.monto::text, x.cuota::text, x.restante::text
           FROM x
          WHERE x.monto <> CASE WHEN x.cuota > 0 AND x.cuota < x.restante THEN x.cuota ELSE x.restante END
             OR x.mes <> (x.inicio_depreciacion + make_interval(months => (x.n - 1)::int))::date
             OR x.mes >= date_trunc('month', x.created_at AT TIME ZONE 'America/Guatemala')::date`,
    )
    await revisar(
        '15.cuota_posterior_a_la_baja (H20: el mes de la baja y los siguientes no quedan depreciados: la baja retroactiva revierte esas cuotas, cada reverso en la fecha de su cuota; solo se revierte una cuota así)',
        `SELECT 'vigente' AS que, q.id, q.activo_id, to_char(q.mes, 'YYYY-MM') AS mes, q.monto::text, to_char(b.fecha, 'YYYY-MM-DD') AS baja
           FROM ledger.activos_cuotas q JOIN ledger.activos_bajas b ON b.activo_id = q.activo_id AND b.tipo <> 'anulacion'
           JOIN ledger.activos ac ON ac.id = q.activo_id
          WHERE ${E('ac.empresa_id')} AND q.mes >= date_trunc('month', b.fecha)::date
            AND NOT EXISTS (SELECT 1 FROM ledger.asientos qr WHERE qr.reversa_de = q.asiento_id)
         UNION ALL
         SELECT 'revertida', q.id, q.activo_id, to_char(q.mes, 'YYYY-MM'), q.monto::text, to_char(b.fecha, 'YYYY-MM-DD')
           FROM ledger.activos_cuotas q JOIN ledger.activos ac ON ac.id = q.activo_id
           JOIN ledger.asientos a ON a.id = q.asiento_id
           JOIN ledger.asientos r ON r.reversa_de = q.asiento_id
           LEFT JOIN ledger.activos_bajas b ON b.activo_id = q.activo_id AND b.tipo <> 'anulacion'
          WHERE ${E('ac.empresa_id')}
            AND (b.id IS NULL OR q.mes < date_trunc('month', b.fecha)::date OR r.fecha <> a.fecha
                 OR (SELECT count(*) FROM ledger.asientos r2 WHERE r2.reversa_de = q.asiento_id) <> 1)`,
    )
    await revisar(
        '15.depreciacion_acumulada_distinta (1.2.02.NN = inicial + Σ cuotas de los activos vivos de su clase)',
        `WITH docs AS (
             SELECT ac.empresa_id, ac.cuenta_depreciacion_id AS cuenta_id,
                    sum(ac.depreciacion_inicial + coalesce((SELECT sum(q.monto) FROM ledger.activos_cuotas q
                                                             WHERE q.activo_id = ac.id), 0)) AS monto
               FROM ledger.activos ac
              WHERE ${E('ac.empresa_id')} AND NOT EXISTS (SELECT 1 FROM ledger.activos_bajas b WHERE b.activo_id = ac.id)
              GROUP BY 1, 2
         ), libro AS (
             SELECT a.empresa_id, m.cuenta_id, sum(m.haber - m.debe) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo LIKE '${CUENTAS_GT.DEPRECIACION_ACUMULADA}.%' AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(d.empresa_id, l.empresa_id) AS empresa_id,
                (SELECT codigo FROM ledger.cuentas WHERE id = coalesce(d.cuenta_id, l.cuenta_id)) AS cuenta,
                coalesce(d.monto, 0)::text AS cuotas, coalesce(l.monto, 0)::text AS libro
           FROM docs d FULL JOIN libro l ON l.empresa_id = d.empresa_id AND l.cuenta_id = d.cuenta_id
          WHERE coalesce(d.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '15.costo_de_activos_distinto (1.2.01.NN = Σ costo de los activos vivos de su clase)',
        `WITH docs AS (
             SELECT ac.empresa_id, ac.cuenta_activo_id AS cuenta_id, sum(ac.costo) AS monto
               FROM ledger.activos ac
              WHERE ${E('ac.empresa_id')} AND NOT EXISTS (SELECT 1 FROM ledger.activos_bajas b WHERE b.activo_id = ac.id)
              GROUP BY 1, 2
         ), libro AS (
             SELECT a.empresa_id, m.cuenta_id, sum(m.debe - m.haber) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo LIKE '${CUENTAS_GT.PROPIEDAD_PLANTA_EQUIPO}.%' AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(d.empresa_id, l.empresa_id) AS empresa_id,
                (SELECT codigo FROM ledger.cuentas WHERE id = coalesce(d.cuenta_id, l.cuenta_id)) AS cuenta,
                coalesce(d.monto, 0)::text AS activos, coalesce(l.monto, 0)::text AS libro
           FROM docs d FULL JOIN libro l ON l.empresa_id = d.empresa_id AND l.cuenta_id = d.cuenta_id
          WHERE coalesce(d.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '15.cuota_de_depreciacion_mal_contabilizada (asiento depreciacion del activo: gasto debe = cuota, 1.2.02 haber = cuota y nada más; fecha al cierre de su mes o después)',
        `SELECT q.id, q.monto::text, a.empresa_id, ac.empresa_id AS empresa_activo, a.origen_tipo, a.origen_id,
                to_char(a.fecha, 'YYYY-MM-DD') AS fecha, count(m.id)::int AS lineas,
                sum(CASE WHEN m.cuenta_id = ac.cuenta_gasto_id THEN m.debe - m.haber ELSE 0 END)::text AS gasto,
                sum(CASE WHEN m.cuenta_id = ac.cuenta_depreciacion_id THEN m.haber - m.debe ELSE 0 END)::text AS acumulada
           FROM ledger.activos_cuotas q JOIN ledger.activos ac ON ac.id = q.activo_id
           JOIN ledger.asientos a ON a.id = q.asiento_id
           JOIN ledger.movimientos m ON m.asiento_id = a.id
          WHERE ${E('ac.empresa_id')}
          GROUP BY q.id, q.monto, q.mes, a.empresa_id, ac.empresa_id, a.origen_tipo, a.origen_id, a.fecha, a.reversa_de, ac.id
         HAVING a.empresa_id <> ac.empresa_id OR a.origen_tipo <> 'depreciacion' OR a.origen_id <> ac.id
             OR a.reversa_de IS NOT NULL OR count(m.id) <> 2
             OR a.fecha < (q.mes + interval '1 month' - interval '1 day')::date
             OR sum(CASE WHEN m.cuenta_id = ac.cuenta_gasto_id THEN m.debe - m.haber ELSE 0 END) <> q.monto
             OR sum(CASE WHEN m.cuenta_id = ac.cuenta_depreciacion_id THEN m.haber - m.debe ELSE 0 END) <> q.monto
         UNION ALL
         SELECT NULL, NULL, a.empresa_id, NULL, a.origen_tipo, a.id, to_char(a.fecha, 'YYYY-MM-DD'), NULL, NULL, NULL
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'depreciacion' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.activos_cuotas q WHERE q.asiento_id = a.id)`,
    )
    await revisar(
        '15.alta_de_activo_mal_contabilizada (desde la compra: su línea activo_fijo, costo = base con crédito o base + IVA sin él, sin asiento propio; a mano: alta_activo 1.2.01 = costo / 1.2.02 = inicial + contrapartida; en comodato: el asiento de su asignación, 1.2.01 = costo / 1.1.14, o en Q0 sin asiento ni cuotas)',
        `WITH alta AS (
             SELECT a.origen_id AS activo_id, count(DISTINCT a.id) AS asientos,
                    sum(CASE WHEN m.cuenta_id = ac.cuenta_activo_id THEN m.debe - m.haber ELSE 0 END) AS costo,
                    sum(CASE WHEN m.cuenta_id = ac.cuenta_depreciacion_id THEN m.haber - m.debe ELSE 0 END) AS inicial,
                    sum(CASE WHEN c.codigo IN ('${CUENTAS.SALDOS_APERTURA}', '${CUENTAS_GT.CAPITAL_SOCIAL}', '${CUENTAS_GT.UTILIDADES_ACUMULADAS}')
                             THEN m.haber - m.debe ELSE 0 END) AS contrapartida,
                    count(*) FILTER (WHERE m.cuenta_id NOT IN (ac.cuenta_activo_id, ac.cuenta_depreciacion_id)
                                       AND c.codigo NOT IN ('${CUENTAS.SALDOS_APERTURA}', '${CUENTAS_GT.CAPITAL_SOCIAL}', '${CUENTAS_GT.UTILIDADES_ACUMULADAS}')) AS ajenos
               FROM ledger.asientos a JOIN ledger.activos ac ON ac.id = a.origen_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'alta_activo' AND a.reversa_de IS NULL
              GROUP BY 1
         )
         SELECT ac.id, ac.compra_id, ac.compra_linea_id, ac.costo::text, ac.depreciacion_inicial::text,
                l.base::text AS base_linea, l.iva::text AS iva_linea, co.credito_fiscal, alta.asientos, alta.costo::text AS costo_libro
           FROM ledger.activos ac
           LEFT JOIN ledger.compras_lineas l ON l.id = ac.compra_linea_id
           LEFT JOIN ledger.compras co ON co.id = l.compra_id
           LEFT JOIN alta ON alta.activo_id = ac.id
          WHERE ${E('ac.empresa_id')}
            AND CASE -- inventario fase B: el alta de un equipo en comodato es el asiento de su asignación
                     -- (origen inventario): 1.2.01.NN = costo / 1.1.14 = costo, nada más (inv. 24.comodato_*)
                     WHEN ac.unidad_id IS NOT NULL AND ac.costo = 0
                     -- un equipo totalmente depreciado que se presta otra vez: activo en Q0, sin asiento
                     THEN ac.compra_id IS NOT NULL OR ac.compra_linea_id IS NOT NULL OR alta.activo_id IS NOT NULL
                          OR ac.depreciacion_inicial <> 0 OR ac.valor_residual <> 0
                          OR EXISTS (SELECT 1 FROM ledger.activos_cuotas q WHERE q.activo_id = ac.id)
                          OR NOT EXISTS (
                              SELECT 1 FROM inventario.movimientos im
                               WHERE im.tipo = 'asignacion_comodato' AND im.unidad_id = ac.unidad_id
                                 AND im.fecha = ac.fecha_alta AND im.costo_total = 0 AND im.asiento_id IS NULL)
                     WHEN ac.unidad_id IS NOT NULL
                     THEN ac.compra_id IS NOT NULL OR ac.compra_linea_id IS NOT NULL OR alta.activo_id IS NOT NULL
                          OR ac.depreciacion_inicial <> 0
                          OR NOT EXISTS (
                              SELECT 1 FROM inventario.movimientos im JOIN ledger.asientos ia ON ia.id = im.asiento_id
                               WHERE im.tipo = 'asignacion_comodato' AND im.unidad_id = ac.unidad_id
                                 AND im.fecha = ac.fecha_alta AND im.costo_total = -ac.costo
                                 AND ia.origen_tipo = 'inventario' AND ia.origen_id = im.id
                                 AND (SELECT coalesce(sum(mm.debe - mm.haber), 0) FROM ledger.movimientos mm
                                       WHERE mm.asiento_id = ia.id AND mm.cuenta_id = ac.cuenta_activo_id) = ac.costo
                                 AND (SELECT count(*) FROM ledger.movimientos mm JOIN ledger.cuentas mc ON mc.id = mm.cuenta_id
                                       WHERE mm.asiento_id = ia.id AND mm.cuenta_id <> ac.cuenta_activo_id
                                         AND mc.codigo <> '${CUENTAS_GT.INVENTARIOS}') = 0)
                     WHEN ac.compra_linea_id IS NOT NULL OR ac.compra_id IS NOT NULL
                     THEN l.id IS NULL OR co.id IS DISTINCT FROM ac.compra_id OR l.tipo <> 'activo_fijo'
                          OR co.empresa_id <> ac.empresa_id OR l.cuenta_id <> ac.cuenta_activo_id
                          OR ac.costo <> CASE WHEN co.credito_fiscal THEN l.base ELSE l.base + l.iva END
                          OR ac.depreciacion_inicial <> 0 OR alta.activo_id IS NOT NULL
                     ELSE alta.activo_id IS NULL OR alta.asientos <> 1 OR alta.costo <> ac.costo
                          OR alta.inicial <> ac.depreciacion_inicial OR alta.contrapartida <> ac.costo - ac.depreciacion_inicial
                          OR alta.ajenos <> 0 END`,
    )
    await revisar(
        '15.baja_de_activo_mal_contabilizada (venta o retiro: 1.2.02 = inicial + Σ cuotas, cobro = precio, 1.2.01 = costo y la diferencia a 4.2.02 o 5.3.06, nada más; anulación: sin asiento, su compra anulada y sin cuotas; devolución de comodato: su asiento (origen inventario) 1.1.14 = valor en libros + 1.2.02 = acumulada / 1.2.01 = costo, sin resultado; un activo de comodato en Q0 se da de baja sin asiento)',
        `WITH mov AS (
             SELECT b.id AS baja_id, count(DISTINCT a.id) AS asientos, min(a.fecha) AS fecha,
                    sum(CASE WHEN m.cuenta_id = ac.cuenta_depreciacion_id THEN m.debe - m.haber ELSE 0 END) AS acumulada,
                    sum(CASE WHEN m.cuenta_id = ac.cuenta_activo_id THEN m.haber - m.debe ELSE 0 END) AS costo,
                    sum(CASE WHEN m.cuenta_id = b.cuenta_cobro_id THEN m.debe - m.haber ELSE 0 END) AS cobro,
                    sum(CASE WHEN c.codigo = '${CUENTAS_GT.GANANCIA_VENTA_ACTIVOS}' THEN m.haber - m.debe ELSE 0 END) AS ganancia,
                    sum(CASE WHEN c.codigo = '${CUENTAS_GT.PERDIDA_BAJA_ACTIVOS}' THEN m.debe - m.haber ELSE 0 END) AS perdida,
                    sum(CASE WHEN c.codigo = '${CUENTAS_GT.INVENTARIOS}' THEN m.debe - m.haber ELSE 0 END) AS inventario,
                    count(*) FILTER (WHERE m.cuenta_id NOT IN (ac.cuenta_depreciacion_id, ac.cuenta_activo_id)
                                       AND m.cuenta_id IS DISTINCT FROM b.cuenta_cobro_id
                                       AND c.codigo NOT IN ('${CUENTAS_GT.GANANCIA_VENTA_ACTIVOS}', '${CUENTAS_GT.PERDIDA_BAJA_ACTIVOS}')
                                       AND (b.tipo <> 'devolucion_comodato' OR c.codigo <> '${CUENTAS_GT.INVENTARIOS}')) AS ajenos
               FROM ledger.activos_bajas b JOIN ledger.activos ac ON ac.id = b.activo_id
               -- la devolución de comodato (inventario fase B) lleva el asiento de su movimiento: b.asiento_id
               JOIN ledger.asientos a ON a.reversa_de IS NULL
                    AND CASE WHEN b.tipo = 'devolucion_comodato' THEN a.id = b.asiento_id AND a.origen_tipo = 'inventario'
                             ELSE a.origen_tipo = 'baja_activo' AND a.origen_id = ac.id END
               JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              GROUP BY b.id
         ), x AS (
             SELECT b.*, ac.costo AS costo_activo, ac.compra_id,
                    ac.depreciacion_inicial + coalesce((SELECT sum(q.monto) FROM ledger.activos_cuotas q WHERE q.activo_id = ac.id
                                                          AND NOT EXISTS (SELECT 1 FROM ledger.asientos qr WHERE qr.reversa_de = q.asiento_id)), 0) AS acumulada_real,
                    mov.asientos, mov.fecha AS fecha_asiento, mov.acumulada AS acumulada_libro, mov.costo AS costo_libro,
                    mov.cobro, mov.ganancia, mov.perdida, mov.ajenos, mov.inventario, ac.unidad_id
               FROM ledger.activos_bajas b JOIN ledger.activos ac ON ac.id = b.activo_id
               LEFT JOIN mov ON mov.baja_id = b.id
              WHERE ${E('ac.empresa_id')}
         )
         SELECT id, activo_id, tipo, costo::text, depreciacion_acumulada::text, acumulada_real::text, valor_libros::text,
                precio_venta::text, acumulada_libro::text, costo_libro::text, cobro::text, ganancia::text, perdida::text, ajenos::int
           FROM x
          WHERE costo <> costo_activo OR depreciacion_acumulada <> acumulada_real OR valor_libros <> costo - depreciacion_acumulada
             OR CASE WHEN costo = 0 AND tipo <> 'anulacion'
                     -- el activo en Q0 de un comodato: su devolución o pérdida no mueve el libro
                     THEN unidad_id IS NULL OR asiento_id IS NOT NULL OR asientos IS NOT NULL OR acumulada_real <> 0
                          OR valor_libros <> 0 OR precio_venta <> 0 OR tipo NOT IN ('devolucion_comodato', 'retiro')
                     WHEN tipo = 'devolucion_comodato'
                     THEN unidad_id IS NULL OR asientos IS DISTINCT FROM 1 OR fecha_asiento <> fecha
                          OR acumulada_libro <> acumulada_real OR costo_libro <> costo OR inventario <> valor_libros
                          OR precio_venta <> 0 OR cobro <> 0 OR ganancia <> 0 OR perdida <> 0 OR ajenos <> 0
                     WHEN tipo = 'anulacion'
                     THEN asiento_id IS NOT NULL OR asientos IS NOT NULL OR acumulada_real <> 0 OR precio_venta <> 0
                          OR NOT EXISTS (SELECT 1 FROM ledger.compras_anulaciones xa WHERE xa.compra_id = x.compra_id)
                     ELSE asientos IS DISTINCT FROM 1 OR fecha_asiento <> fecha OR acumulada_libro <> acumulada_real
                          OR costo_libro <> costo OR cobro <> precio_venta
                          OR ganancia <> greatest(precio_venta - valor_libros, 0) OR perdida <> greatest(valor_libros - precio_venta, 0)
                          OR ajenos <> 0 OR (tipo = 'retiro' AND precio_venta <> 0) END`,
    )
    await revisar(
        '15.diferido_amortizado_de_mas (Σ cuotas ≤ total; una cuota por diferimiento y mes)',
        `SELECT d.id, d.total::text, coalesce(sum(q.monto), 0)::text AS amortizado
           FROM ledger.diferimientos d LEFT JOIN ledger.diferimientos_cuotas q ON q.diferimiento_id = d.id
          WHERE ${E('d.empresa_id')}
          GROUP BY d.id, d.total
         HAVING coalesce(sum(q.monto), 0) > d.total OR count(q.id) <> count(DISTINCT q.mes)`,
    )
    await revisar(
        '15.cuota_diferida_mal_calculada (cuota = redondeo(total / meses), la última completa el total; meses seguidos desde el inicio; asiento diferido: gasto / 1.1.13 o 2.1.12 / ingreso por la cuota)',
        `WITH q AS (
             SELECT q.*, d.total, d.meses, d.inicio, d.origen, d.empresa_id, d.cuenta_diferida_id, d.cuenta_destino_id,
                    row_number() OVER (PARTITION BY q.diferimiento_id ORDER BY q.mes) AS n,
                    coalesce(sum(q.monto) OVER (PARTITION BY q.diferimiento_id ORDER BY q.mes
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS previo
               FROM ledger.diferimientos_cuotas q JOIN ledger.diferimientos d ON d.id = q.diferimiento_id
              WHERE ${E('d.empresa_id')}
         ), mov AS (
             SELECT a.id, a.origen_tipo, a.origen_id, a.empresa_id, a.fecha, count(*) AS lineas,
                    array_agg(m.cuenta_id ORDER BY m.debe DESC) AS cuentas, max(m.debe) AS debe, max(m.haber) AS haber
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
              WHERE a.origen_tipo = 'diferido' GROUP BY a.id
         )
         SELECT q.id, q.diferimiento_id, to_char(q.mes, 'YYYY-MM') AS mes, q.n::int, q.monto::text, q.total::text, q.meses, q.previo::text
           FROM q LEFT JOIN mov ON mov.id = q.asiento_id
          WHERE q.monto <> CASE WHEN q.n >= q.meses THEN q.total - q.previo
                                ELSE least(round(q.total / q.meses, 2), q.total - q.previo) END
             OR q.n > q.meses
             OR q.mes <> (q.inicio + make_interval(months => (q.n - 1)::int))::date
             OR q.mes >= date_trunc('month', q.created_at AT TIME ZONE 'America/Guatemala')::date
             OR mov.id IS NULL OR mov.origen_id <> q.diferimiento_id OR mov.empresa_id <> q.empresa_id OR mov.lineas <> 2
             OR mov.debe <> q.monto OR mov.haber <> q.monto
             OR mov.fecha < (q.mes + interval '1 month' - interval '1 day')::date
             OR mov.cuentas <> CASE WHEN q.origen = 'compra' THEN ARRAY[q.cuenta_destino_id, q.cuenta_diferida_id]
                                    ELSE ARRAY[q.cuenta_diferida_id, q.cuenta_destino_id] END`,
    )
    await revisar(
        '15.saldo_diferido_distinto (1.1.13 y 2.1.12 = Σ pendiente de amortizar de los diferimientos vigentes)',
        `WITH docs AS (
             SELECT d.empresa_id, d.cuenta_diferida_id AS cuenta_id,
                    sum(d.total - coalesce((SELECT sum(q.monto) FROM ledger.diferimientos_cuotas q WHERE q.diferimiento_id = d.id), 0)) AS monto
               FROM ledger.diferimientos d
              WHERE ${E('d.empresa_id')} AND NOT EXISTS (SELECT 1 FROM ledger.diferimientos_cancelaciones x WHERE x.diferimiento_id = d.id)
              GROUP BY 1, 2
         ), libro AS (
             SELECT a.empresa_id, m.cuenta_id,
                    sum(CASE WHEN c.codigo = '${CUENTAS_GT.GASTOS_PAGADOS_ANTICIPADO}' THEN m.debe - m.haber ELSE m.haber - m.debe END) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo IN ('${CUENTAS_GT.GASTOS_PAGADOS_ANTICIPADO}', '${CUENTAS_GT.INGRESOS_COBRADOS_ANTICIPADO}') AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         )
         SELECT coalesce(d.empresa_id, l.empresa_id) AS empresa_id,
                (SELECT codigo FROM ledger.cuentas WHERE id = coalesce(d.cuenta_id, l.cuenta_id)) AS cuenta,
                coalesce(d.monto, 0)::text AS pendiente, coalesce(l.monto, 0)::text AS libro
           FROM docs d FULL JOIN libro l ON l.empresa_id = d.empresa_id AND l.cuenta_id = d.cuenta_id
          WHERE coalesce(d.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '15.retencion_iva_sin_dte (H19: constancia de IVA recibida, o por recibir (B10), en un pago cuyo IVA recuperado de un castigo vuelve a 2.1.11 sin documento fiscal)',
        `SELECT p.id AS pago_id, k.numero, k.monto::text AS constancia, rc.iva::text AS iva_recuperado_sin_dte
           FROM billing.pagos p
           JOIN (SELECT pago_id, numero, monto FROM ledger.constancias_retencion WHERE direccion = 'recibida' AND impuesto = 'iva'
                 UNION ALL
                 SELECT pago_id, NULL, monto FROM ledger.constancias_por_recibir WHERE impuesto = 'iva') k ON k.pago_id = p.id
           JOIN (SELECT pago_id, sum(iva) AS iva FROM ledger.recuperaciones_castigo GROUP BY 1) rc ON rc.pago_id = p.id
          WHERE ${E('p.empresa_id')} AND p.estado = 'registrado' AND rc.iva > 0`,
    )

    /*
    | 14 · Programa de lealtad, fase 1 (`contratos/lealtad.md` §3, §4 y §6)
    */
    await revisar(
        '14.pasivo_de_lealtad_distinto (por empresa: 2.1.10 = Σ valor vivo de los lotes = valor − Σ consumos)',
        `WITH esperado AS (
             SELECT l.empresa_id,
                    sum(l.valor - coalesce((SELECT sum(c.valor) FROM lealtad.consumos c WHERE c.lote_id = l.id), 0)) AS monto
               FROM lealtad.movimientos l WHERE l.puntos > 0 AND ${E('l.empresa_id')} GROUP BY 1
         ), libro AS (
             SELECT a.empresa_id, sum(m.haber - m.debe) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${PASIVO_LEALTAD}' AND ${E('a.empresa_id')}
              GROUP BY 1
         )
         SELECT coalesce(e.empresa_id, l.empresa_id) AS empresa_id, coalesce(e.monto, 0)::text AS lotes,
                coalesce(l.monto, 0)::text AS libro
           FROM esperado e FULL JOIN libro l ON l.empresa_id = e.empresa_id
          WHERE coalesce(e.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '14.movimiento_de_lealtad_mal_contabilizado (con valor: un asiento lealtad de su empresa por el valor; acumulación y ajuste+ 4.1.05 / 2.1.10, vencimiento (y canje, fase 2) 2.1.10 / 4.1.06, reverso y ajuste− 2.1.10 / 4.1.05, reverso+ de un canje (espejo de su salida, lealtad §15.2) 4.1.06 / 2.1.10; sin valor, sin asiento)',
        `WITH x AS (
             SELECT lm.id, lm.empresa_id, lm.tipo, lm.puntos, lm.valor, lm.asiento_id, a.empresa_id AS empresa_asiento,
                    a.origen_tipo, a.origen_id,
                    (SELECT count(*) FROM ledger.movimientos m WHERE m.asiento_id = a.id) AS n,
                    (SELECT coalesce(sum(m.debe), 0) FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
                      WHERE m.asiento_id = a.id AND c.codigo = CASE WHEN lm.puntos > 0 AND lm.tipo = 'reverso' THEN '${INGRESOS_PUNTOS}'
                                                                     WHEN lm.puntos > 0 THEN '${DIFERIDOS_LEALTAD}' ELSE '${PASIVO_LEALTAD}' END) AS debe,
                    (SELECT coalesce(sum(m.haber), 0) FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
                      WHERE m.asiento_id = a.id AND c.codigo = CASE WHEN lm.puntos > 0 THEN '${PASIVO_LEALTAD}'
                                                                     WHEN lm.tipo IN ('vencimiento', 'canje') THEN '${INGRESOS_PUNTOS}'
                                                                     ELSE '${DIFERIDOS_LEALTAD}' END) AS haber,
                    (SELECT count(*) FROM ledger.asientos o WHERE o.origen_tipo = 'lealtad' AND o.origen_id = lm.id) AS asientos
               FROM lealtad.movimientos lm LEFT JOIN ledger.asientos a ON a.id = lm.asiento_id
              WHERE ${E('lm.empresa_id')}
         )
         SELECT id, tipo, puntos, valor::text, asiento_id, empresa_asiento, n::int, debe::text, haber::text, asientos::int
           FROM x
          WHERE (valor = 0 AND (asiento_id IS NOT NULL OR asientos <> 0))
             OR (valor > 0 AND (asiento_id IS NULL OR asientos <> 1 OR origen_tipo <> 'lealtad' OR origen_id <> id
                                OR empresa_asiento <> empresa_id OR n <> 2 OR debe <> valor OR haber <> valor))`,
    )
    await revisar(
        '14.asiento_de_lealtad_sin_movimiento (todo asiento lealtad es el de un movimiento de puntos)',
        `SELECT a.id, a.origen_id FROM ledger.asientos a
          WHERE a.origen_tipo = 'lealtad' AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM lealtad.movimientos lm WHERE lm.id = a.origen_id AND lm.asiento_id = a.id)`,
    )
    await revisar(
        '14.salida_distinta_de_sus_consumos (salida: −puntos = Σ consumos y valor = Σ valor de consumos; un lote no se consume de más; reverso solo de su lote)',
        `WITH s AS (
             SELECT lm.id, lm.tipo, lm.puntos, lm.valor, lm.reversa_de,
                    coalesce((SELECT sum(c.puntos) FROM lealtad.consumos c WHERE c.movimiento_id = lm.id), 0) AS puntos_consumos,
                    coalesce((SELECT sum(c.valor) FROM lealtad.consumos c WHERE c.movimiento_id = lm.id), 0) AS valor_consumos,
                    (SELECT count(*) FROM lealtad.consumos c WHERE c.movimiento_id = lm.id
                       AND (lm.reversa_de IS NULL OR c.lote_id <> lm.reversa_de)) AS ajenos
               FROM lealtad.movimientos lm WHERE ${E('lm.empresa_id')}
         ), lotes AS (
             SELECT l.id, l.puntos, l.valor, coalesce(sum(c.puntos), 0) AS usados, coalesce(sum(c.valor), 0) AS valor_usado
               FROM lealtad.movimientos l LEFT JOIN lealtad.consumos c ON c.lote_id = l.id
              WHERE l.puntos > 0 AND ${E('l.empresa_id')} GROUP BY l.id, l.puntos, l.valor
         )
         SELECT 'salida' AS que, id, tipo, puntos, valor::text, puntos_consumos::int, valor_consumos::text
           FROM s
          WHERE (puntos < 0 AND (-puntos <> puntos_consumos OR valor <> valor_consumos))
             OR (puntos > 0 AND puntos_consumos <> 0)
             OR (tipo = 'reverso' AND ajenos <> 0)
         UNION ALL
         SELECT 'lote', id, null, puntos, valor::text, usados::int, valor_usado::text
           FROM lotes
          WHERE usados > puntos OR valor_usado > valor OR (usados = puntos AND valor_usado <> valor)`,
    )
    await revisar(
        '14.lealtad_mezcla_empresas (movimiento, programa, servicio, asiento y lotes consumidos de la misma empresa y cliente)',
        `SELECT lm.id, lm.empresa_id, p.empresa_id AS empresa_programa, sv.empresa_id AS empresa_servicio,
                sv.cliente_id AS cliente_servicio, lm.cliente_id
           FROM lealtad.movimientos lm
           JOIN lealtad.programas p ON p.id = lm.programa_id
           LEFT JOIN core.servicios sv ON sv.id = lm.servicio_id
          WHERE ${E('lm.empresa_id')}
            AND (p.empresa_id <> lm.empresa_id OR sv.empresa_id <> lm.empresa_id OR sv.cliente_id <> lm.cliente_id
                 OR EXISTS (SELECT 1 FROM lealtad.consumos c JOIN lealtad.movimientos l ON l.id = c.lote_id
                             WHERE c.movimiento_id = lm.id AND (l.empresa_id <> lm.empresa_id OR l.cliente_id <> lm.cliente_id)))`,
    )
    await revisar(
        '14.lote_revertido_dos_veces (a lo sumo un reverso por lote; el reverso de un lote nunca es lote; los reversos+ de un canje se validan en 14.canje_revertido_mal)',
        `SELECT reversa_de, count(*)::int AS reversos FROM lealtad.movimientos
          WHERE reversa_de IS NOT NULL AND ${E('empresa_id')}
            AND NOT (tipo = 'reverso' AND puntos > 0 AND origen_tipo = 'canje')
          GROUP BY reversa_de HAVING count(*) > 1 OR bool_or(puntos > 0)`,
    )
    await revisar(
        '14.canje_revertido_mal (reverso+ de un canje, lealtad §15.2: reversa_de = la salida canje de ese canje, de su empresa y cliente, con el canje revertido; uno por lote consumido (clave reverso:canje:<canje>:lote:<lote>) con los puntos, el valor y el vencimiento de ese consumo; Σ = la salida)',
        `WITH r AS (
             SELECT r.id, r.empresa_id, r.cliente_id, r.origen_id, r.reversa_de, r.puntos, r.valor, r.vence_en,
                    nullif(split_part(r.clave_unica, ':lote:', 2), '')::bigint AS lote_id
               FROM lealtad.movimientos r
              WHERE r.tipo = 'reverso' AND r.puntos > 0 AND ${E('r.empresa_id')}
         )
         SELECT 'reverso' AS que, r.id, r.reversa_de, r.origen_id AS canje_id, r.lote_id, r.puntos, r.valor::text,
                s.tipo AS tipo_salida, cj.estado AS estado_canje, c.puntos AS puntos_consumo, c.valor::text AS valor_consumo
           FROM r
           LEFT JOIN lealtad.movimientos s ON s.id = r.reversa_de
           LEFT JOIN lealtad.canjes cj ON cj.id = r.origen_id
           LEFT JOIN lealtad.consumos c ON c.movimiento_id = r.reversa_de AND c.lote_id = r.lote_id
           LEFT JOIN lealtad.movimientos l ON l.id = r.lote_id
          WHERE (SELECT origen_tipo FROM lealtad.movimientos WHERE id = r.id) <> 'canje'
             OR s.id IS NULL OR s.tipo <> 'canje' OR s.origen_tipo <> 'canje' OR s.origen_id <> r.origen_id
             OR s.empresa_id <> r.empresa_id OR s.cliente_id <> r.cliente_id
             OR cj.id IS NULL OR cj.estado <> 'revertido' OR cj.movimiento_id IS DISTINCT FROM s.id
             OR c.id IS NULL OR c.puntos <> r.puntos OR c.valor <> r.valor OR l.vence_en IS DISTINCT FROM r.vence_en
         UNION ALL
         SELECT 'salida', s.id, NULL, s.origen_id, NULL, sum(r.puntos)::int, sum(r.valor)::text, s.tipo, NULL,
                s.puntos, s.valor::text
           FROM r JOIN lealtad.movimientos s ON s.id = r.reversa_de
          GROUP BY s.id, s.origen_id, s.tipo, s.puntos, s.valor
         HAVING sum(r.puntos) <> -s.puntos OR sum(r.valor) <> s.valor OR count(*) <> count(DISTINCT r.lote_id)`,
    )

    /*
    | 16 · Sorteos (`contratos/lealtad.md` §7 y §8; rama a3/sorteos): ganadores = resultado y premio
    | entregado = su asiento vigente. Efectivo: egreso `premios` (5.1.03) por valor − ISR y asiento sorteo
    | 5.1.03 / 2.1.05 por el ISR; bien ligado a su compra (decisión del PM): 5.1.03 / cuenta de la línea por
    | su base (nada si la línea ya fue a 5.1.03) más el ISR; bien contra un activo: 5.1.03 (valor + ISR) /
    | activo (valor) / 2.1.05; servicio: canje sin puntos del ganador y, si retiene, 5.1.03 / 2.1.05. Una
    | entrega anulada (`sorteos.anular_entrega`) deja sus asientos revertidos y el ganador sin documentos.
    | Boletos por canje: inv. 14. El ISR de los premios en 2.1.05: inv. 15.retenciones.
    */
    await revisar(
        '16.premio_de_sorteo_mal_contabilizado (bien desde el inventario: su salida premio al costo con su asiento 5.1.03 / 1.1.14 (inv. 24) y el asiento sorteo solo con el ISR; entregado, titular o suplente con el premio de un no reclamado; el bien de una compra por su parte compra_base de la línea, nunca de activo fijo: ISR = round(valor × pct), un asiento sorteo vigente de su empresa con origen = ganador, efectivo con egreso premios por valor − ISR, bien con su compra (5.1.03 / cuenta de la línea por la base) o contra un activo (valor), servicio con canje sin puntos del ganador; sin entregar, sin documentos ni asientos vigentes)',
        `WITH g AS (
             SELECT g.id, g.sorteo_id, g.estado, g.tipo, g.retencion_isr, g.asiento_id, g.egreso_id, g.canje_id,
                    g.compra_linea_id, g.compra_unidades, g.compra_base, g.movimiento_inventario_id, s.empresa_id, p.tipo AS premio, p.valor, pa.cliente_id,
                    CASE WHEN p.retiene_isr THEN round(p.valor * p.isr_pct / 100, 2) ELSE 0 END AS isr,
                    cl.base AS base_compra, cuc.codigo AS cuenta_compra, cl.tipo AS tipo_linea, co.empresa_id AS empresa_compra,
                    co.tipo_documento, ${compraAnulada('co')} AS compra_anulada
               FROM lealtad.sorteos_ganadores g
               JOIN lealtad.sorteos s ON s.id = g.sorteo_id
               JOIN lealtad.sorteos_participantes pa ON pa.id = g.participante_id
               LEFT JOIN lealtad.sorteos_premios p ON p.sorteo_id = g.sorteo_id
                    AND p.posicion = coalesce(g.premio_posicion, g.premio_sustitucion)
               LEFT JOIN ledger.compras_lineas cl ON cl.id = g.compra_linea_id
               LEFT JOIN ledger.compras co ON co.id = cl.compra_id
               LEFT JOIN ledger.cuentas cuc ON cuc.id = cl.cuenta_id
              WHERE ${E('s.empresa_id')}
         ), x AS (
             SELECT g.*, a.empresa_id AS empresa_asiento, a.origen_tipo, a.origen_id,
                    (SELECT count(*) FROM ledger.asientos o
                      WHERE o.origen_tipo = 'sorteo' AND o.origen_id = g.id AND o.reversa_de IS NULL
                        AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = o.id)) AS asientos,
                    (SELECT count(DISTINCT m.cuenta_id) FROM ledger.movimientos m WHERE m.asiento_id = a.id) AS n,
                    (SELECT coalesce(sum(m.debe), 0) FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
                      WHERE m.asiento_id = a.id AND c.codigo = '${CUENTAS_GT.PREMIOS_PROMOCIONES}') AS gasto,
                    (SELECT coalesce(sum(m.haber), 0) FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
                      WHERE m.asiento_id = a.id AND c.codigo = '${CUENTAS_GT.RETENCIONES_ISR_POR_PAGAR}') AS isr_libro,
                    (SELECT coalesce(sum(m.haber), 0) FROM ledger.movimientos m JOIN ledger.cuentas c ON c.id = m.cuenta_id
                      WHERE m.asiento_id = a.id AND c.codigo NOT IN ('${CUENTAS_GT.RETENCIONES_ISR_POR_PAGAR}', '${CUENTAS_GT.PREMIOS_PROMOCIONES}')
                        AND CASE WHEN g.compra_linea_id IS NOT NULL THEN c.codigo = g.cuenta_compra
                                 ELSE c.tipo = 'activo' AND (c.empresa_id IS NULL OR c.empresa_id = g.empresa_id) END) AS contra,
                    e.monto AS egreso_monto, e.empresa_id AS empresa_egreso, ec.clave AS categoria,
                    cc.codigo AS cuenta_categoria, k.puntos AS canje_puntos, k.cliente_id AS canje_cliente,
                    k.empresa_id AS canje_empresa, k.sorteo_ganador_id AS canje_ganador,
                    -- lo que el bien carga a 5.1.03 además del ISR y lo que acredita a su contrapartida
                    -- fase C del inventario: el bien sale del kardex al costo con su propio asiento (inv. 24);
                    -- el asiento sorteo solo lleva el ISR
                    CASE WHEN g.movimiento_inventario_id IS NOT NULL THEN 0
                         WHEN g.compra_linea_id IS NULL THEN g.valor
                         WHEN g.cuenta_compra = '${CUENTAS_GT.PREMIOS_PROMOCIONES}' THEN 0 ELSE g.compra_base END AS bien
               FROM g
               LEFT JOIN ledger.asientos a ON a.id = g.asiento_id
               LEFT JOIN ledger.egresos e ON e.id = g.egreso_id
               LEFT JOIN ledger.egresos_categorias ec ON ec.id = e.categoria_id
               LEFT JOIN ledger.cuentas cc ON cc.id = ec.cuenta_id
               LEFT JOIN lealtad.canjes k ON k.id = g.canje_id
         )
         SELECT id, sorteo_id, estado, premio, valor::text, isr::text, retencion_isr::text, asiento_id, asientos::int,
                n::int, gasto::text, isr_libro::text, contra::text, bien::text, egreso_id, egreso_monto::text, categoria,
                canje_id, compra_linea_id
           FROM x
          WHERE (estado <> 'entregado' AND (asiento_id IS NOT NULL OR egreso_id IS NOT NULL OR canje_id IS NOT NULL
                                            OR movimiento_inventario_id IS NOT NULL
                                            OR compra_linea_id IS NOT NULL OR compra_unidades IS NOT NULL
                                            OR compra_base IS NOT NULL OR asientos <> 0 OR retencion_isr IS NOT NULL))
             OR (estado = 'entregado' AND (
                    premio IS NULL OR retencion_isr IS DISTINCT FROM isr
                 OR asientos <> CASE WHEN (premio = 'bien' AND bien > 0) OR isr > 0 THEN 1 ELSE 0 END
                 OR (asientos = 0) <> (asiento_id IS NULL)
                 OR (asiento_id IS NOT NULL AND (
                        origen_tipo <> 'sorteo' OR origen_id <> id OR empresa_asiento <> empresa_id
                     OR gasto <> CASE WHEN premio = 'bien' THEN bien + isr ELSE isr END
                     OR isr_libro <> isr
                     OR contra <> CASE WHEN premio = 'bien' THEN bien ELSE 0 END
                     OR n <> (CASE WHEN premio = 'bien' AND bien > 0 THEN 2 ELSE 0 END)
                             + (CASE WHEN isr > 0 THEN CASE WHEN premio = 'bien' AND bien > 0 THEN 1 ELSE 2 END ELSE 0 END)))
                 OR (premio = 'efectivo' AND (egreso_id IS NULL OR categoria IS DISTINCT FROM 'premios'
                        OR cuenta_categoria IS DISTINCT FROM '${CUENTAS_GT.PREMIOS_PROMOCIONES}'
                        OR egreso_monto <> valor - isr OR empresa_egreso <> empresa_id))
                 OR (premio <> 'efectivo' AND egreso_id IS NOT NULL)
                 OR (premio = 'servicio' AND (canje_id IS NULL OR canje_puntos <> 0 OR canje_ganador IS DISTINCT FROM id
                        OR canje_cliente <> cliente_id OR canje_empresa <> empresa_id))
                 OR (premio <> 'servicio' AND canje_id IS NOT NULL)
                 OR (premio <> 'bien' AND compra_linea_id IS NOT NULL)
                 OR (movimiento_inventario_id IS NOT NULL AND (premio <> 'bien' OR compra_linea_id IS NOT NULL))
                 OR (compra_linea_id IS NOT NULL AND (tipo_linea <> 'bien' OR empresa_compra <> empresa_id
                        OR tipo_documento = 'NCRE' OR compra_unidades IS NULL OR compra_unidades < 1
                        OR compra_base IS NULL OR compra_base < 0
                        OR cuenta_compra LIKE '${CUENTAS_GT.PROPIEDAD_PLANTA_EQUIPO}.%'
                        OR cuenta_compra LIKE '${CUENTAS_GT.DEPRECIACION_ACUMULADA}.%'))
                 OR (compra_linea_id IS NULL AND (compra_unidades IS NOT NULL OR compra_base IS NOT NULL))))`,
    )
    await revisar(
        '16.asiento_de_sorteo_sin_ganador (todo asiento sorteo original es de un ganador de su empresa: el vigente es el de su entrega; uno revertido, de una entrega anulada que ya no lo tiene)',
        `SELECT a.id, a.origen_id, a.empresa_id,
                EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id) AS revertido
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'sorteo' AND a.reversa_de IS NULL AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM lealtad.sorteos_ganadores g JOIN lealtad.sorteos s ON s.id = g.sorteo_id
                             WHERE g.id = a.origen_id AND s.empresa_id = a.empresa_id
                               AND CASE WHEN EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)
                                        THEN g.asiento_id IS DISTINCT FROM a.id
                                        ELSE g.asiento_id = a.id END)`,
    )
    await revisar(
        '16.premio_entregado_deshecho (un premio entregado no tiene su egreso anulado, su canje revertido, su asiento revertido ni su compra anulada)',
        `SELECT g.id, g.sorteo_id, g.egreso_id, g.canje_id, g.asiento_id, g.compra_linea_id, k.estado AS estado_canje
           FROM lealtad.sorteos_ganadores g JOIN lealtad.sorteos s ON s.id = g.sorteo_id
           LEFT JOIN lealtad.canjes k ON k.id = g.canje_id
           LEFT JOIN ledger.compras_lineas cl ON cl.id = g.compra_linea_id
           LEFT JOIN ledger.compras co ON co.id = cl.compra_id
          WHERE g.estado = 'entregado' AND ${E('s.empresa_id')}
            AND (EXISTS (SELECT 1 FROM ledger.egresos_anulaciones x WHERE x.egreso_id = g.egreso_id)
                 OR k.estado = 'revertido'
                 OR EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = g.asiento_id)
                 OR (co.id IS NOT NULL AND ${compraAnulada('co')}))`,
    )
    await revisar(
        '16.asiento_de_sorteo_revertido (un asiento sorteo se revierte solo al anular la entrega: el reverso es uno por asiento y su ganador queda sin entregar o con otra entrega)',
        `SELECT r.id, r.reversa_de, r.empresa_id, o.origen_id AS ganador_id
           FROM ledger.asientos r JOIN ledger.asientos o ON o.id = r.reversa_de
          WHERE r.origen_tipo = 'sorteo' AND ${E('r.empresa_id')}
            AND (o.origen_tipo <> 'sorteo' OR o.origen_id IS DISTINCT FROM r.origen_id
                 OR (SELECT count(*) FROM ledger.asientos r2 WHERE r2.reversa_de = o.id) <> 1
                 OR EXISTS (SELECT 1 FROM lealtad.sorteos_ganadores g WHERE g.id = o.origen_id AND g.asiento_id = o.id))`,
    )
    await revisar(
        '16.unidades_de_compra_de_mas (por línea de compra: Σ unidades de las entregas vivas ≤ cantidad y Σ compra_base ≤ base; con todas las unidades entregadas, Σ compra_base = base; cada parte = su prorrateo ± el resto de la última)',
        `SELECT l.id AS linea_id, l.cantidad, l.base::text, sum(g.compra_unidades)::int AS unidades,
                sum(g.compra_base)::text AS base_entregada
           FROM ledger.compras_lineas l JOIN lealtad.sorteos_ganadores g ON g.compra_linea_id = l.id
           JOIN lealtad.sorteos s ON s.id = g.sorteo_id
          WHERE ${E('s.empresa_id')} AND g.estado = 'entregado'
          GROUP BY l.id, l.cantidad, l.base
         HAVING sum(g.compra_unidades) > l.cantidad OR sum(g.compra_base) > l.base
             OR (sum(g.compra_unidades) = l.cantidad AND sum(g.compra_base) <> l.base)
             OR bool_or(abs(g.compra_base - l.base * g.compra_unidades / l.cantidad) >= g.compra_unidades * 0.01 + 0.01)`,
    )
    await revisar(
        '16.sustitucion_mal_formada (sorteos-2: el suplente que toma un premio sustituye a un ganador del mismo sorteo que quedó sustituido, sin entregar, con ese mismo premio; todo sustituido tiene un solo suplente; un no reclamado, ninguno)',
        `SELECT g.id, g.sorteo_id, g.tipo, g.sustituye_a, g.premio_sustitucion, o.estado AS estado_sustituido,
                coalesce(o.premio_posicion, o.premio_sustitucion) AS premio_sustituido
           FROM lealtad.sorteos_ganadores g JOIN lealtad.sorteos s ON s.id = g.sorteo_id
           LEFT JOIN lealtad.sorteos_ganadores o ON o.id = g.sustituye_a
          WHERE ${E('s.empresa_id')} AND g.sustituye_a IS NOT NULL
            AND (o.id IS NULL OR o.sorteo_id <> g.sorteo_id OR g.tipo <> 'suplente' OR o.estado <> 'sustituido'
                 OR coalesce(o.premio_posicion, o.premio_sustitucion) IS DISTINCT FROM g.premio_sustitucion
                 OR g.premio_posicion IS NOT NULL)
         UNION ALL
         SELECT o.id, o.sorteo_id, o.tipo, NULL, NULL, o.estado, coalesce(o.premio_posicion, o.premio_sustitucion)
           FROM lealtad.sorteos_ganadores o JOIN lealtad.sorteos s ON s.id = o.sorteo_id
          WHERE ${E('s.empresa_id')}
            AND ((o.estado = 'sustituido' AND (SELECT count(*) FROM lealtad.sorteos_ganadores g WHERE g.sustituye_a = o.id) <> 1)
                 OR (o.estado <> 'sustituido' AND EXISTS (SELECT 1 FROM lealtad.sorteos_ganadores g WHERE g.sustituye_a = o.id))
                 OR (o.estado IN ('sustituido', 'no_reclamado') AND (o.no_reclamado_en IS NULL
                     OR coalesce(o.premio_posicion, o.premio_sustitucion) IS NULL)))`,
    )
    await revisar(
        '16.ganadores_distintos_del_resultado (ejecutado: SHA-256(semilla) = compromiso, lista_hash = la de los participantes, resultado = columnas, ganadores = elegidos en orden, titulares primero y premio por puesto; sin ejecutar, sin semilla ni ganadores)',
        `WITH s AS (
             SELECT s.* FROM lealtad.sorteos s WHERE ${E('s.empresa_id')}
         ), lista AS (
             SELECT p.sorteo_id,
                    encode(sha256(convert_to(string_agg(p.codigo_publico || '|' || p.boletos || chr(10), ''
                                                        ORDER BY p.codigo_publico COLLATE "C"), 'UTF8')), 'hex') AS hash
               FROM lealtad.sorteos_participantes p WHERE p.sorteo_id IN (SELECT id FROM s) GROUP BY 1
         ), elegidos AS (
             SELECT s.id AS sorteo_id, e.codigo, e.i::int AS posicion
               FROM s, jsonb_array_elements_text(s.resultado -> 'elegidos') WITH ORDINALITY e(codigo, i)
              WHERE s.resultado IS NOT NULL
         ), puestos AS (
             SELECT x.sorteo_id, x.posicion AS premio,
                    row_number() OVER (PARTITION BY x.sorteo_id ORDER BY x.posicion, k)::int AS puesto
               FROM lealtad.sorteos_premios x, generate_series(1, x.cantidad) k
              WHERE x.sorteo_id IN (SELECT id FROM s)
         ), ganadores AS (
             SELECT g.sorteo_id, g.posicion, g.tipo, g.premio_posicion, p.codigo_publico AS codigo
               FROM lealtad.sorteos_ganadores g JOIN lealtad.sorteos_participantes p ON p.id = g.participante_id
              WHERE g.sorteo_id IN (SELECT id FROM s)
         )
         SELECT 'sorteo' AS que, s.id AS sorteo_id, null::int AS posicion, s.estado, null AS codigo
           FROM s LEFT JOIN lista l ON l.sorteo_id = s.id
          WHERE (s.estado IN ('ejecutado', 'acta_cerrada', 'premios_entregados') AND (
                    s.resultado IS NULL
                 OR encode(sha256(decode(s.semilla, 'hex')), 'hex') IS DISTINCT FROM s.compromiso
                 OR l.hash IS DISTINCT FROM s.lista_hash
                 OR s.resultado ->> 'semilla' IS DISTINCT FROM s.semilla
                 OR s.resultado ->> 'valor_publico' IS DISTINCT FROM s.valor_publico
                 OR s.resultado ->> 'lista_hash' IS DISTINCT FROM s.lista_hash
                 OR s.resultado ->> 'bases_hash' IS DISTINCT FROM s.bases_hash
                 OR s.resultado ->> 'algoritmo' IS DISTINCT FROM s.algoritmo
                 OR (s.resultado ->> 'suplentes')::int IS DISTINCT FROM s.suplentes
                 OR (s.resultado ->> 'titulares')::int
                    IS DISTINCT FROM (SELECT count(*) FROM puestos u WHERE u.sorteo_id = s.id)::int))
             OR (s.estado NOT IN ('ejecutado', 'acta_cerrada', 'premios_entregados')
                 AND (s.resultado IS NOT NULL OR s.semilla IS NOT NULL
                      OR EXISTS (SELECT 1 FROM ganadores g WHERE g.sorteo_id = s.id)))
         UNION ALL
         SELECT 'ganador', coalesce(g.sorteo_id, e.sorteo_id), coalesce(g.posicion, e.posicion), g.tipo,
                coalesce(g.codigo, e.codigo)
           FROM ganadores g
           FULL JOIN elegidos e ON e.sorteo_id = g.sorteo_id AND e.posicion = g.posicion
           JOIN s ON s.id = coalesce(g.sorteo_id, e.sorteo_id)
           LEFT JOIN puestos u ON u.sorteo_id = g.sorteo_id AND u.puesto = g.posicion
          WHERE s.estado IN ('ejecutado', 'acta_cerrada', 'premios_entregados')
            AND (g.codigo IS DISTINCT FROM e.codigo
                 OR (g.tipo = 'titular') <> (g.posicion <= (s.resultado ->> 'titulares')::int)
                 OR (g.tipo = 'titular' AND g.premio_posicion IS DISTINCT FROM u.premio))`,
    )

    /*
    | 17 · Bloqueos del libro (fase 6 PR A; contrato de localización fiscal §9.2, §10.4 y §20): ningún
    | asiento con fecha bajo un bloqueo que le aplicaba cuando se registró, salvo con su excepción
    | vigente (nunca bajo el duro); el duro solo avanza y nada queda antes de él; ningún mes bajo el
    | duro se reabre; un automático trasladado guarda su fecha real en fecha_documento.
    */
    /** el bloqueo de un tipo vigente para la empresa `e` en el instante `t` (el último creado antes) */
    const bloqueoEn = (tipo: string, e: string, t: string) => `(SELECT b.hasta FROM ledger.bloqueos b
          WHERE b.empresa_id = ${e} AND b.tipo = '${tipo}' AND b.created_at < ${t} ORDER BY b.id DESC LIMIT 1)`
    await revisar(
        '17.asiento_bajo_bloqueo (al registrarse: fecha ≤ duro → nunca; fecha ≤ global, ventas (diario de ventas), compras (diario de compras, compra o pago a proveedor) o impuestos (cuenta con impuesto o etiqueta) → solo con una excepción de ese tipo, de su empresa y su usuario, vigente en ese instante)',
        `WITH a AS (
             SELECT a.id, a.empresa_id, a.fecha, a.origen_tipo, a.created_at, a.created_by, a.excepcion_id,
                    d.tipo AS diario, ledger.asiento_con_impuesto(a.id) AS con_impuesto,
                    ${bloqueoEn('duro', 'a.empresa_id', 'a.created_at')} AS duro,
                    ${bloqueoEn('global', 'a.empresa_id', 'a.created_at')} AS global,
                    ${bloqueoEn('ventas', 'a.empresa_id', 'a.created_at')} AS ventas,
                    ${bloqueoEn('compras', 'a.empresa_id', 'a.created_at')} AS compras,
                    ${bloqueoEn('impuestos', 'a.empresa_id', 'a.created_at')} AS impuestos
               FROM ledger.asientos a
               LEFT JOIN ledger.asientos_numeros n ON n.asiento_id = a.id
               LEFT JOIN ledger.diarios d ON d.id = n.diario_id
              WHERE ${E('a.empresa_id')}
                AND EXISTS (SELECT 1 FROM ledger.bloqueos b WHERE b.empresa_id = a.empresa_id AND b.created_at < a.created_at)
         ), t AS (
             SELECT a.*, x.tipo
               FROM a CROSS JOIN LATERAL (VALUES
                    ('global', a.global IS NOT NULL AND a.fecha <= a.global),
                    ('ventas', a.diario = 'ventas' AND a.ventas IS NOT NULL AND a.fecha <= a.ventas),
                    ('compras', (a.diario = 'compras' OR a.origen_tipo IN ('compra', 'pago_proveedor'))
                                AND a.compras IS NOT NULL AND a.fecha <= a.compras),
                    ('impuestos', a.con_impuesto AND a.impuestos IS NOT NULL AND a.fecha <= a.impuestos)
               ) AS x(tipo, aplica)
              WHERE x.aplica
         )
         SELECT id, empresa_id, fecha, origen_tipo, 'duro' AS tipo, duro AS hasta, excepcion_id FROM a
          WHERE duro IS NOT NULL AND fecha <= duro
         UNION ALL
         SELECT t.id, t.empresa_id, t.fecha, t.origen_tipo, t.tipo,
                CASE t.tipo WHEN 'global' THEN t.global WHEN 'ventas' THEN t.ventas WHEN 'compras' THEN t.compras
                            ELSE t.impuestos END, t.excepcion_id
           FROM t
          WHERE NOT EXISTS (
                    SELECT 1 FROM ledger.bloqueos_excepciones x
                     WHERE x.id = t.excepcion_id AND x.empresa_id = t.empresa_id AND x.tipo = t.tipo
                       AND x.created_at <= t.created_at AND x.hasta_en > t.created_at
                       AND (x.usuario_id IS NULL OR x.usuario_id = t.created_by)
                       AND NOT EXISTS (SELECT 1 FROM ledger.bloqueos_excepciones_revocaciones r
                                        WHERE r.excepcion_id = x.id AND r.created_at <= t.created_at))`,
    )
    await revisar(
        '17.bloqueo_regresivo (por empresa: cada duro posterior a otro avanza; ningún bloqueo de otro tipo queda antes del duro vigente al crearse (ni se quita); impuestos no retrocede; anterior = el hasta previo de su tipo)',
        `WITH b AS (
             SELECT b.*,
                    (SELECT p.hasta FROM ledger.bloqueos p WHERE p.empresa_id = b.empresa_id AND p.tipo = 'duro' AND p.id < b.id
                      ORDER BY p.id DESC LIMIT 1) AS duro_previo,
                    (SELECT p.hasta FROM ledger.bloqueos p WHERE p.empresa_id = b.empresa_id AND p.tipo = b.tipo AND p.id < b.id
                      ORDER BY p.id DESC LIMIT 1) AS previo,
                    EXISTS (SELECT 1 FROM ledger.bloqueos p WHERE p.empresa_id = b.empresa_id AND p.tipo = b.tipo AND p.id < b.id) AS hay_previo
               FROM ledger.bloqueos b WHERE ${E('b.empresa_id')}
         )
         SELECT id, empresa_id, tipo, hasta, anterior, previo, duro_previo FROM b
          WHERE (tipo = 'duro' AND (hasta IS NULL OR (duro_previo IS NOT NULL AND hasta <= duro_previo)))
             OR (tipo <> 'duro' AND duro_previo IS NOT NULL AND (hasta IS NULL OR hasta < duro_previo))
             OR (tipo = 'impuestos' AND previo IS NOT NULL AND (hasta IS NULL OR hasta < previo))
             OR (hay_previo AND anterior IS DISTINCT FROM previo) OR (NOT hay_previo AND anterior IS NOT NULL)`,
    )
    await revisar(
        '17.reapertura_bajo_duro (ningún mes con fecha ≤ el duro vigente se reabre después de fijarlo)',
        `SELECT r.id, c.empresa_id, to_char(c.periodo, 'YYYY-MM') AS periodo, r.reabierto_en
           FROM ledger.reaperturas_mensuales r JOIN ledger.cierres_mensuales c ON c.id = r.cierre_id
          WHERE ${E('c.empresa_id')}
            AND EXISTS (SELECT 1 FROM ledger.bloqueos b WHERE b.empresa_id = c.empresa_id AND b.tipo = 'duro'
                         AND b.created_at < r.reabierto_en AND c.periodo <= b.hasta)`,
    )
    await revisar(
        '17.fecha_documento_mal_trasladada (un asiento trasladado va después de su fecha real, y su fecha real estaba bajo un bloqueo o en un mes cerrado al registrarse)',
        `SELECT a.id, a.empresa_id, a.fecha, a.fecha_documento, a.origen_tipo
           FROM ledger.asientos a
          WHERE ${E('a.empresa_id')} AND a.fecha_documento IS NOT NULL AND a.fecha_documento <> a.fecha
            AND (a.fecha_documento > a.fecha
                 OR NOT (EXISTS (SELECT 1 FROM ledger.bloqueos b WHERE b.empresa_id = a.empresa_id AND b.created_at < a.created_at
                                  AND b.hasta >= a.fecha_documento
                                  AND b.id = (SELECT max(p.id) FROM ledger.bloqueos p WHERE p.empresa_id = b.empresa_id
                                                AND p.tipo = b.tipo AND p.created_at < a.created_at))
                         OR EXISTS (SELECT 1 FROM ledger.cierres_mensuales c WHERE c.empresa_id = a.empresa_id
                                     AND c.periodo = date_trunc('month', a.fecha_documento)::date AND c.created_at < a.created_at)))`,
    )

    /*
    | 18 · Lista de verificación de cierre (fase 6 PR B; contrato de localización fiscal §10.5): el
    | cierre de un mes y el bloqueo duro exigen sus checks revisados o supervisados al momento de
    | hacerse; un check automático nunca se escribe a mano y una supervisión copia el resultado que
    | supervisa, con nota y quien la hizo. Las claves salen de la tabla de §10.5 (no del código).
    */
    const CHECKS_MENSUALES = [
        'cxc_antiguedad',
        'cxc_auxiliar',
        'cxp_antiguedad',
        'apertura_cero',
        'iva_por_certificar',
        'turnos_cerrados',
        'fondos_transito',
        'cobros_por_liquidar',
        'extractos_conciliados',
        'dte_pendientes',
        'por_certificar',
        'compras_sin_periodo',
        'secuencias_sin_huecos',
        'hash_verificado',
        'depreciacion_al_dia',
    ]
    /**
     * B1 (§5.7): revisiones del efectivo. `custodia_en_plazo` es un aviso (siempre `ok`, nunca bloquea).
     * Las otras dos se exigen al cerrar el mes solo si el cierre ya las calculaba (hay una fila suya
     * para ese mes): los cierres anteriores a que `CHECKS` las incluya no las tienen.
     */
    const CHECKS_CUSTODIA_EXIGIDOS = ['entregas_recibidas', 'custodia_cuadra']
    const CHECKS_CUSTODIA = [...CHECKS_CUSTODIA_EXIGIDOS, 'custodia_en_plazo']
    /**
     * B10 (§5.8, N6 del PM): `constancias_pendientes` es un aviso (nunca bloquea). Hoy A3 lo calcula al
     * leer la lista (`avisos[]`) y no lo guarda; si se guarda en `ledger.cierres_checks`, es automático
     * y siempre `ok` (como `custodia_en_plazo`), y no se exige para cerrar.
     */
    const CHECKS_AVISOS = ['constancias_pendientes']
    const CHECKS_ANUALES = ['incobrables', 'resultados_cero', 'comprobacion_cuadra']
    const CHECKS_IMPUESTOS = ['iva_cuadrado', 'iva_liquidado', 'retenciones_cuadradas']
    const listaSql = (claves: string[]) => `(${claves.map((c) => `'${c}'`).join(', ')})`
    /** claves de `tipo` sin un check vigente que pase para la empresa `e` y el periodo `p` en el instante `t` */
    const checksQueNoPasan = (tipo: string, claves: string[], e: string, p: string, t: string) =>
        `(SELECT array_agg(k.clave ORDER BY k.clave) FROM unnest(ARRAY[${claves.map((c) => `'${c}'`).join(', ')}]) AS k(clave)
           WHERE NOT EXISTS (
                 SELECT 1 FROM ledger.cierres_checks x
                  WHERE x.empresa_id = ${e} AND x.tipo = '${tipo}' AND x.periodo = ${p} AND x.clave = k.clave
                    AND x.created_at <= ${t} AND x.estado IN ('revisado', 'supervisado')
                    AND x.id = (SELECT max(y.id) FROM ledger.cierres_checks y
                                 WHERE y.empresa_id = x.empresa_id AND y.tipo = x.tipo AND y.periodo = x.periodo
                                   AND y.clave = x.clave AND y.created_at <= ${t})))`
    const custodiaQueNoPasa = (e: string, p: string, t: string) =>
        `(CASE WHEN EXISTS (SELECT 1 FROM ledger.cierres_checks z WHERE z.empresa_id = ${e} AND z.tipo = 'mensual'
                             AND z.periodo = ${p} AND z.clave IN ${listaSql(CHECKS_CUSTODIA)} AND z.created_at <= ${t})
              THEN ${checksQueNoPasan('mensual', CHECKS_CUSTODIA_EXIGIDOS, e, p, t)} END)`
    /** desde que existe la lista (la primera fila): los cierres de antes de la PR B no la tenían */
    const desdeLista = `(SELECT min(created_at) FROM ledger.cierres_checks)`
    await revisar(
        '18.cierre_con_checks_pendientes (al cerrar un mes, cada check mensual de §10.5 tenía su última fila revisada o supervisada; al fijar el bloqueo duro, los del mes de su fecha)',
        `WITH c AS (
             SELECT 'cierre' AS que, c.id, c.empresa_id, c.periodo, c.created_at,
                    ${checksQueNoPasan('mensual', CHECKS_MENSUALES, 'c.empresa_id', 'c.periodo', 'c.created_at')} AS pendientes,
                    ${custodiaQueNoPasa('c.empresa_id', 'c.periodo', 'c.created_at')} AS pendientes_custodia
               FROM ledger.cierres_mensuales c
              WHERE ${E('c.empresa_id')} AND c.created_at >= ${desdeLista}
             UNION ALL
             SELECT 'duro', b.id, b.empresa_id, date_trunc('month', b.hasta)::date, b.created_at,
                    ${checksQueNoPasan('mensual', CHECKS_MENSUALES, 'b.empresa_id', "date_trunc('month', b.hasta)::date", 'b.created_at')},
                    ${custodiaQueNoPasa('b.empresa_id', "date_trunc('month', b.hasta)::date", 'b.created_at')}
               FROM ledger.bloqueos b
              WHERE ${E('b.empresa_id')} AND b.tipo = 'duro' AND b.created_at >= ${desdeLista}
         )
         SELECT que, id, empresa_id, to_char(periodo, 'YYYY-MM') AS periodo, pendientes, pendientes_custodia
           FROM c WHERE pendientes IS NOT NULL OR pendientes_custodia IS NOT NULL`,
    )
    await revisar(
        '18.check_mal_formado (clave de su tipo en §10.5; un automático lleva revisado si ok y anomalia si no, sin nota ni revisor; una revisión manual copia esperado, obtenido y resultado de la fila vigente que revisa, que estaba en anomalía, cambia su estado y lleva nota y revisor)',
        `WITH k AS (
             SELECT k.*,
                    (SELECT p.id FROM ledger.cierres_checks p
                      WHERE p.empresa_id = k.empresa_id AND p.tipo = k.tipo AND p.periodo = k.periodo
                        AND p.clave = k.clave AND p.id < k.id ORDER BY p.id DESC LIMIT 1) AS previa
               FROM ledger.cierres_checks k WHERE ${E('k.empresa_id')}
         )
         SELECT k.id, k.empresa_id, k.tipo, to_char(k.periodo, 'YYYY-MM') AS periodo, k.clave, k.automatico, k.estado,
                k.resultado, p.estado AS estado_previo
           FROM k LEFT JOIN ledger.cierres_checks p ON p.id = k.previa
          WHERE (k.tipo = 'mensual' AND k.clave NOT IN ${listaSql([...CHECKS_MENSUALES, ...CHECKS_CUSTODIA, ...CHECKS_AVISOS])})
             OR (k.tipo = 'anual' AND k.clave NOT IN ${listaSql(CHECKS_ANUALES)})
             OR (k.tipo = 'impuestos' AND k.clave NOT IN ${listaSql(CHECKS_IMPUESTOS)})
             OR (k.automatico AND (k.estado <> CASE WHEN k.resultado = 'ok' THEN 'revisado' ELSE 'anomalia' END
                                   OR k.nota IS NOT NULL OR k.revisado_por IS NOT NULL
                                   OR (k.clave IN ('por_certificar', 'custodia_en_plazo', ${CHECKS_AVISOS.map((c) => `'${c}'`).join(', ')})
                                       AND k.resultado <> 'ok')))
             OR (NOT k.automatico AND (p.id IS NULL OR p.resultado <> 'anomalia' OR k.resultado <> 'anomalia'
                                       OR p.valor_esperado IS DISTINCT FROM k.valor_esperado
                                       OR p.valor_obtenido IS DISTINCT FROM k.valor_obtenido
                                       OR p.estado = k.estado OR k.revisado_por IS NULL
                                       OR length(btrim(coalesce(k.nota, ''))) < 3))`,
    )

    /*
    | 19 · Cierre anual (fase 6 PR C; contrato de localización fiscal §9.1, §10.8 y §20, desvíos (o) y
    | (p)): un cierre vigente por empresa y año, sus asientos del 31-dic cancelan ingresos y gastos
    | contra 3.3.03 y dejan el resultado en 3.3.01 (menos la reserva legal); el ISR tecleado cuadra con
    | sus cuentas; una reapertura revierte cada asiento del cierre con fecha 31-dic; los años se
    | cierran en orden y el duro que cruza un fin de año lo exige cerrado.
    */
    /** neto (debe − haber) de las cuentas `codigos` en los asientos cierre_anual originales del cierre `c` */
    const netoCierre = (c: string, codigos: string) =>
        `(SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
            JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
           WHERE a.origen_tipo = 'cierre_anual' AND a.origen_id = ${c}.id AND a.reversa_de IS NULL AND cu.codigo IN (${codigos}))`
    const vigenteAnual = (c: string) =>
        `NOT EXISTS (SELECT 1 FROM ledger.reaperturas_anuales r WHERE r.cierre_id = ${c}.id)`
    await revisar(
        '19.cierre_anual_mal_contabilizado (vigente: uno por empresa y año; sus asientos del 31-dic sin reverso; ingresos, gastos, 3.3.03 y 3.3.02 del año en cero; resultado antes del ISR = el de las cuentas de resultados sin el cierre; ISR 5.5.01 / 1.1.07 (trimestral) + 1.1.08 (ISO) + 2.1.07 (el resto); 3.2.01 = reserva y 3.3.01 = resultado − reserva; diciembre cerrado)',
        `WITH c AS (
             SELECT c.* FROM ledger.cierres_anuales c WHERE ${E('c.empresa_id')} AND ${vigenteAnual('c')}
         ), x AS (
             SELECT c.id, c.empresa_id, c.anio, c.isr, c.isr_acreditado_trimestral AS trimestral, c.isr_acreditado_iso AS iso,
                    c.resultado_antes_isr, c.resultado, c.reserva_legal,
                    (SELECT count(*) FROM ledger.cierres_anuales o WHERE o.empresa_id = c.empresa_id AND o.anio = c.anio
                       AND ${vigenteAnual('o')}) AS vigentes,
                    (SELECT count(*) FROM ledger.asientos a WHERE a.origen_tipo = 'cierre_anual' AND a.origen_id = c.id
                       AND a.reversa_de IS NULL
                       AND (a.fecha <> make_date(c.anio, 12, 31) OR a.empresa_id <> c.empresa_id
                            OR EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id))) AS asientos_mal,
                    (SELECT count(*) FROM (
                        SELECT m.cuenta_id FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                          JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                         WHERE a.empresa_id = c.empresa_id AND a.fecha BETWEEN make_date(c.anio, 1, 1) AND make_date(c.anio, 12, 31)
                           AND (cu.reinicia_anual OR cu.codigo IN ('${CUENTAS_GT.PERDIDAS_GANANCIAS}', '${CUENTAS_GT.RESULTADO_EJERCICIO}'))
                         GROUP BY m.cuenta_id HAVING sum(m.debe - m.haber) <> 0) s) AS cuentas_sin_cancelar,
                    (SELECT coalesce(sum(m.haber - m.debe), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                       JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                      WHERE a.empresa_id = c.empresa_id AND a.fecha BETWEEN make_date(c.anio, 1, 1) AND make_date(c.anio, 12, 31)
                        AND a.origen_tipo <> 'cierre_anual' AND cu.reinicia_anual) AS resultado_libro,
                    ${netoCierre('c', `'${CUENTAS_GT.ISR_PAGOS_TRIMESTRALES}'`)} AS trimestral_libro,
                    ${netoCierre('c', `'${CUENTAS_GT.ISO_POR_ACREDITAR}'`)} AS iso_libro,
                    ${netoCierre('c', `'${CUENTAS_GT.ISR_POR_PAGAR}'`)} AS por_pagar_libro,
                    ${netoCierre('c', `'${CUENTAS_GT.RESERVA_LEGAL}'`)} AS reserva_libro,
                    ${netoCierre('c', `'${CUENTAS_GT.UTILIDADES_ACUMULADAS}'`)} AS acumuladas_libro,
                    (SELECT coalesce(sum(m.debe), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                       JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                      WHERE a.origen_tipo = 'cierre_anual' AND a.origen_id = c.id AND a.reversa_de IS NULL
                        AND cu.codigo = '${CUENTAS_GT.IMPUESTO_SOBRE_RENTA}'
                        AND NOT EXISTS (SELECT 1 FROM ledger.movimientos m2 JOIN ledger.cuentas c2 ON c2.id = m2.cuenta_id
                                         WHERE m2.asiento_id = a.id AND c2.codigo = '${CUENTAS_GT.PERDIDAS_GANANCIAS}')) AS isr_libro,
                    EXISTS (SELECT 1 FROM ledger.cierres_mensuales cm WHERE cm.empresa_id = c.empresa_id
                             AND cm.periodo = make_date(c.anio, 12, 1)
                             AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_mensuales rm WHERE rm.cierre_id = cm.id)) AS diciembre_cerrado
               FROM c
         )
         SELECT id, empresa_id, anio, vigentes::int, asientos_mal::int, cuentas_sin_cancelar::int, isr::text, isr_libro::text,
                trimestral::text, trimestral_libro::text, iso::text, iso_libro::text, por_pagar_libro::text,
                resultado_antes_isr::text, resultado_libro::text, resultado::text, reserva_legal::text, reserva_libro::text,
                acumuladas_libro::text, diciembre_cerrado
           FROM x
          WHERE vigentes <> 1 OR asientos_mal <> 0 OR cuentas_sin_cancelar <> 0 OR NOT diciembre_cerrado
             OR isr_libro <> isr OR -trimestral_libro <> trimestral OR -iso_libro <> iso
             OR -por_pagar_libro <> isr - trimestral - iso
             OR resultado_libro <> resultado_antes_isr
             OR -reserva_libro <> reserva_legal
             OR -acumuladas_libro <> resultado - reserva_legal`,
    )
    await revisar(
        '19.cierre_anual_reabierto_mal (un cierre reabierto tiene cada asiento revertido una vez, con fecha 31-dic (desvío p), y ningún año siguiente cerrado al reabrirse; todo asiento cierre_anual es de un cierre de su empresa)',
        `SELECT 'reapertura' AS que, c.id, c.empresa_id, c.anio,
                (SELECT count(*) FROM ledger.asientos a WHERE a.origen_tipo = 'cierre_anual' AND a.origen_id = c.id AND a.reversa_de IS NULL
                   AND (SELECT count(*) FROM ledger.asientos rv WHERE rv.reversa_de = a.id AND rv.fecha = make_date(c.anio, 12, 31)) <> 1)::int AS sin_reverso
           FROM ledger.cierres_anuales c JOIN ledger.reaperturas_anuales r ON r.cierre_id = c.id
          WHERE ${E('c.empresa_id')}
            AND ((SELECT count(*) FROM ledger.asientos a WHERE a.origen_tipo = 'cierre_anual' AND a.origen_id = c.id AND a.reversa_de IS NULL
                   AND (SELECT count(*) FROM ledger.asientos rv WHERE rv.reversa_de = a.id AND rv.fecha = make_date(c.anio, 12, 31)) <> 1) > 0
                 OR EXISTS (SELECT 1 FROM ledger.cierres_anuales s WHERE s.empresa_id = c.empresa_id AND s.anio = c.anio + 1
                             AND s.created_at < r.reabierto_en
                             AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_anuales rs WHERE rs.cierre_id = s.id
                                              AND rs.reabierto_en < r.reabierto_en)))
         UNION ALL
         SELECT 'asiento_sin_cierre', a.id, a.empresa_id, extract(year FROM a.fecha)::int, NULL
           FROM ledger.asientos a
          WHERE ${E('a.empresa_id')} AND a.origen_tipo = 'cierre_anual' AND a.reversa_de IS NULL
            AND NOT EXISTS (SELECT 1 FROM ledger.cierres_anuales c WHERE c.id = a.origen_id AND c.empresa_id = a.empresa_id)`,
    )
    await revisar(
        '19.ejercicios_fuera_de_orden (desvío o: al cerrarse un año, ningún año anterior con ingresos o gastos quedaba sin cierre vigente; el duro que cubre un 31-dic exige ese año cerrado)',
        `WITH anios AS (
             SELECT a.empresa_id, extract(year FROM a.fecha)::int AS anio
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
              WHERE ${E('a.empresa_id')} AND cu.reinicia_anual
              GROUP BY 1, 2
         )
         SELECT 'cierre' AS que, c.id, c.empresa_id, c.anio, y.anio AS anio_abierto
           FROM ledger.cierres_anuales c JOIN anios y ON y.empresa_id = c.empresa_id AND y.anio < c.anio
          WHERE ${E('c.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.cierres_anuales p WHERE p.empresa_id = c.empresa_id AND p.anio = y.anio
                             AND p.created_at <= c.created_at
                             AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_anuales rp WHERE rp.cierre_id = p.id
                                              AND rp.reabierto_en <= c.created_at))
         UNION ALL
         SELECT 'duro', b.id, b.empresa_id, extract(year FROM b.hasta)::int, y.anio
           FROM ledger.bloqueos b JOIN anios y ON y.empresa_id = b.empresa_id AND make_date(y.anio, 12, 31) <= b.hasta
          WHERE ${E('b.empresa_id')} AND b.tipo = 'duro'
            AND b.created_at >= (SELECT coalesce(min(created_at), 'infinity') FROM ledger.cierres_anuales)
            AND NOT EXISTS (SELECT 1 FROM ledger.cierres_anuales p WHERE p.empresa_id = b.empresa_id AND p.anio = y.anio
                             AND p.created_at <= b.created_at
                             AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_anuales rp WHERE rp.cierre_id = p.id
                                              AND rp.reabierto_en <= b.created_at))`,
    )

    /*
    | 20 · Libros legales con folio (fase 6 PR D; contrato de localización fiscal §3.7, §7 y §20,
    | desvíos (s), (t), (u) y (v)): habilitaciones correlativas por (empresa, libro); emisiones con
    | folios contiguos dentro de lo habilitado, un folio por página; cada emisión de meses completos
    | que estaban cerrados y bajo el bloqueo global o duro al emitirse, con el último hash del cierre
    | de su último mes y la reimpresión bien enlazada; y mientras sus meses sigan cerrados por los
    | mismos cierres, el Diario y el Mayor emitidos cuadran con `ledger` del periodo y el libro
    | rehecho da el mismo contenido.
    */
    const [hayLibros] = await filas(`SELECT to_regclass('fiscal.libros_emisiones') IS NOT NULL AS existe`)
    /** el mes `mes` de la empresa de `e` tenía un cierre vigente al crearse la emisión `e` */
    const cierreAlEmitir = (e: string, mes: string) =>
        `(SELECT c.id FROM ledger.cierres_mensuales c
           WHERE c.empresa_id = ${e}.empresa_id AND c.periodo = ${mes} AND c.created_at <= ${e}.created_at
             AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_mensuales r WHERE r.cierre_id = c.id
                              AND r.reabierto_en <= ${e}.created_at)
           ORDER BY c.id DESC LIMIT 1)`
    /** los meses de `e` siguen cerrados por cierres anteriores a la emisión (nada se reabrió) */
    const sigueCerrada = (e: string) =>
        `NOT EXISTS (SELECT 1 FROM generate_series(${e}.desde, ${e}.hasta, interval '1 month') g(mes)
                      WHERE NOT EXISTS (SELECT 1 FROM ledger.cierres_mensuales c
                                         WHERE c.empresa_id = ${e}.empresa_id AND c.periodo = g.mes::date
                                           AND c.created_at <= ${e}.created_at
                                           AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_mensuales r
                                                            WHERE r.cierre_id = c.id)))`
    const bloqueoAlEmitir = (e: string, tipo: string) =>
        `(SELECT b.hasta FROM ledger.bloqueos b WHERE b.empresa_id = ${e}.empresa_id AND b.tipo = '${tipo}'
            AND b.created_at <= ${e}.created_at ORDER BY b.id DESC LIMIT 1)`
    if (hayLibros?.existe) {
        await revisar(
            '20.folios_de_libro_no_correlativos (por empresa y libro: cada habilitación empieza en el folio siguiente a la anterior; cada emisión en el siguiente de la anterior, la primera en el primero habilitado, un folio por página y sin pasar del último habilitado al emitir)',
            `WITH h AS (
                 SELECT h.id, h.empresa_id, h.libro, h.folio_desde, h.folio_hasta,
                        lag(h.folio_hasta) OVER (PARTITION BY h.empresa_id, h.libro ORDER BY h.id) AS previo
                   FROM fiscal.libros_habilitados h WHERE ${E('h.empresa_id')}
             ), e AS (
                 SELECT e.id, e.empresa_id, e.libro, e.folio_inicial, e.folio_final, e.paginas, e.created_at,
                        lag(e.folio_final) OVER (PARTITION BY e.empresa_id, e.libro ORDER BY e.id) AS previo
                   FROM fiscal.libros_emisiones e WHERE ${E('e.empresa_id')}
             )
             SELECT 'habilitacion' AS que, h.id, h.empresa_id, h.libro, h.folio_desde AS desde, h.folio_hasta AS hasta,
                    h.previo, NULL::int AS tope
               FROM h WHERE h.folio_desde < 1 OR h.folio_hasta < h.folio_desde
                         OR (h.previo IS NOT NULL AND h.folio_desde <> h.previo + 1)
             UNION ALL
             SELECT 'emision', e.id, e.empresa_id, e.libro, e.folio_inicial, e.folio_final, e.previo, x.tope
               FROM e CROSS JOIN LATERAL (
                        SELECT min(x.folio_desde) AS primero, max(x.folio_hasta) AS tope
                          FROM fiscal.libros_habilitados x
                         WHERE x.empresa_id = e.empresa_id AND x.libro = e.libro AND x.created_at <= e.created_at) x
              WHERE e.paginas < 1 OR e.folio_final <> e.folio_inicial + e.paginas - 1 OR x.tope IS NULL
                 OR e.folio_final > x.tope
                 OR (e.previo IS NULL AND e.folio_inicial <> x.primero)
                 OR (e.previo IS NOT NULL AND e.folio_inicial <> e.previo + 1)`,
        )
        await revisar(
            '20.libro_emitido_sin_cierre_o_bloqueo (meses completos; al emitir, cada mes con su cierre vigente y el mayor de los bloqueos global y duro hasta el último día; último sello y hash = los del cierre del último mes; reimpresion_de = la última emisión anterior del libro que se cruza con el rango)',
            `SELECT e.id, e.empresa_id, e.libro, to_char(e.desde, 'YYYY-MM-DD') AS desde, to_char(e.hasta, 'YYYY-MM-DD') AS hasta,
                    (SELECT array_agg(to_char(g.mes, 'YYYY-MM')) FROM generate_series(e.desde, e.hasta, interval '1 month') g(mes)
                      WHERE ${cierreAlEmitir('e', 'g.mes::date')} IS NULL) AS meses_abiertos,
                    to_char(greatest(${bloqueoAlEmitir('e', 'global')}, ${bloqueoAlEmitir('e', 'duro')}), 'YYYY-MM-DD') AS bloqueo,
                    e.ultimo_sello, e.ultimo_hash, cu.ultimo_sello AS sello_cierre, cu.ultimo_hash AS hash_cierre,
                    e.reimpresion_de,
                    (SELECT max(o.id) FROM fiscal.libros_emisiones o WHERE o.empresa_id = e.empresa_id AND o.libro = e.libro
                        AND o.id < e.id AND o.desde <= e.hasta AND o.hasta >= e.desde) AS reimprime
               FROM fiscal.libros_emisiones e
               LEFT JOIN ledger.cierres_mensuales cu
                      ON cu.id = ${cierreAlEmitir('e', "date_trunc('month', e.hasta)::date")}
              WHERE ${E('e.empresa_id')}
                AND (e.desde <> date_trunc('month', e.desde)::date
                     OR e.hasta <> (date_trunc('month', e.hasta) + interval '1 month - 1 day')::date
                     OR EXISTS (SELECT 1 FROM generate_series(e.desde, e.hasta, interval '1 month') g(mes)
                                 WHERE ${cierreAlEmitir('e', 'g.mes::date')} IS NULL)
                     OR coalesce(greatest(${bloqueoAlEmitir('e', 'global')}, ${bloqueoAlEmitir('e', 'duro')}) < e.hasta, true)
                     OR cu.id IS NULL OR e.ultimo_hash IS DISTINCT FROM cu.ultimo_hash
                     OR e.ultimo_sello IS DISTINCT FROM cu.ultimo_sello
                     OR e.reimpresion_de IS DISTINCT FROM
                        (SELECT max(o.id) FROM fiscal.libros_emisiones o WHERE o.empresa_id = e.empresa_id AND o.libro = e.libro
                            AND o.id < e.id AND o.desde <= e.hasta AND o.hasta >= e.desde))`,
        )
        await revisar(
            '20.libro_emitido_distinto_del_mayor (Diario y Mayor emitidos, con sus meses aún cerrados por los mismos cierres: Σ debe = Σ haber = los movimientos de ledger de la empresa en el rango; el Diario tiene una fila por movimiento y una de total por asiento)',
            `WITH l AS (
                 SELECT e.id AS emision_id, e.empresa_id, e.libro, e.filas, e.totales ->> 'debe' AS debe, e.totales ->> 'haber' AS haber,
                        (SELECT coalesce(sum(m.debe), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                          WHERE a.empresa_id = e.empresa_id AND a.fecha BETWEEN e.desde AND e.hasta) AS debe_libro,
                        (SELECT coalesce(sum(m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                          WHERE a.empresa_id = e.empresa_id AND a.fecha BETWEEN e.desde AND e.hasta) AS haber_libro,
                        (SELECT count(m.id) + count(DISTINCT a.id) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                          WHERE a.empresa_id = e.empresa_id AND a.fecha BETWEEN e.desde AND e.hasta) AS filas_diario
                   FROM fiscal.libros_emisiones e
                  WHERE ${E('e.empresa_id')} AND e.libro IN ('diario', 'mayor') AND ${sigueCerrada('e')}
             )
             SELECT emision_id, empresa_id, libro, filas, filas_diario::int, debe, haber, debe_libro::text, haber_libro::text
               FROM l
              WHERE debe IS NULL OR haber IS NULL OR debe::numeric <> debe_libro OR haber::numeric <> haber_libro
                 OR debe_libro <> haber_libro OR (libro = 'diario' AND filas <> filas_diario)`,
        )
        // fase 7 PR B: la liquidación del IVA (`liquidacion_impuesto`) mueve 2.1.02 sin ser venta: no cuenta.
        // Un ajuste manual a 2.1.02 lo rompe a propósito.
        // Emisión anterior a H48 (`notas_importadas IS NULL`): la nota sobre una importada con fecha en
        // un mes de un libro así no sale en él; va de ajuste al primer mes siguiente sin una emisión así
        // (si se anuló antes de ese mes, no sale). Su 2.1.02 se cuenta en ese mes, no en el suyo.
        const sinNotasImportadas = (mes: string) => `EXISTS (SELECT 1 FROM fiscal.libros_emisiones v
              WHERE v.empresa_id = a.empresa_id AND v.libro = 'ventas' AND v.notas_importadas IS NOT TRUE
                AND ${mes} BETWEEN v.desde AND v.hasta)`
        const ivaDebito = (e: string) => `(
            WITH mov AS (
                SELECT a.id, a.fecha, a.origen_tipo, a.origen_id, a.reversa_de, m.haber - m.debe AS iva
                  FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                  JOIN ledger.cuentas c ON c.id = m.cuenta_id
                 WHERE a.empresa_id = ${e}.empresa_id AND c.codigo = '${IVA}' AND a.origen_tipo <> 'liquidacion_impuesto'
            ), desp AS (
                SELECT n.id AS nota_id,
                       (SELECT min(g)::date FROM generate_series(date_trunc('month', o.fecha) + interval '1 month',
                                                                  date_trunc('month', o.fecha) + interval '240 months',
                                                                  interval '1 month') g
                         WHERE NOT ${sinNotasImportadas('g::date')}) AS ajuste_en,
                       (SELECT min(r.fecha) FROM ledger.asientos r WHERE r.reversa_de = o.id) AS anul
                  FROM billing.notas_credito n JOIN billing.facturas f ON f.id = n.factura_id AND f.clave_externa IS NOT NULL
                  JOIN ledger.asientos o ON o.origen_tipo = 'nota_credito' AND o.origen_id = n.id AND o.reversa_de IS NULL
                  JOIN ledger.asientos a ON a.id = o.id
                 WHERE n.empresa_id = ${e}.empresa_id AND ${sinNotasImportadas('o.fecha')}
            )
            SELECT coalesce(sum(mov.iva), 0) FROM mov LEFT JOIN desp ON mov.origen_tipo = 'nota_credito' AND desp.nota_id = mov.origen_id
             WHERE NOT (desp.nota_id IS NOT NULL AND desp.anul IS NOT NULL AND desp.anul < desp.ajuste_en)
               AND CASE WHEN desp.nota_id IS NOT NULL AND mov.reversa_de IS NULL THEN desp.ajuste_en ELSE mov.fecha END
                   BETWEEN ${e}.desde AND ${e}.hasta)`
        await revisar(
            '20.libro_ventas_distinto_del_iva_debito (libro de ventas emitido, con sus meses aún cerrados: Σ IVA = movimiento de 2.1.02 de la empresa en el rango sin la liquidación del IVA (fase 7 PR B); cada venta suma una sola vez y en el mes en que se movió el débito; una nota sobre una importada en un mes de un libro emitido antes de H48 (`notas_importadas` NULL) cuenta en el mes de su ajuste)',
            `SELECT e.id AS emision_id, e.empresa_id, to_char(e.desde, 'YYYY-MM') AS desde, to_char(e.hasta, 'YYYY-MM') AS hasta,
                    e.totales ->> 'iva' AS iva_libro, ${ivaDebito('e')}::text AS iva_debito
               FROM fiscal.libros_emisiones e
              WHERE ${E('e.empresa_id')} AND e.libro = 'ventas' AND ${sigueCerrada('e')}
                AND (e.totales ->> 'iva')::numeric IS DISTINCT FROM ${ivaDebito('e')}`,
        )
        if (!opciones.sinFuncionesProducto) {
            const emisiones = await filas(
                `SELECT e.id, e.empresa_id, e.libro, to_char(e.desde, 'YYYY-MM-DD') AS desde,
                        to_char(e.hasta, 'YYYY-MM-DD') AS hasta, e.filas, e.totales
                   FROM fiscal.libros_emisiones e
                  WHERE ${E('e.empresa_id')} AND ${sigueCerrada('e')}
                  ORDER BY e.id`,
            )
            for (const e of emisiones) {
                const libro = String(e.libro)
                if (!esLibroEmitible(libro)) continue
                const rehecho = await construirLibro(
                    libro,
                    Number(e.empresa_id),
                    { desde: String(e.desde), hasta: String(e.hasta) },
                    clienteLectura ?? db.connection(),
                )
                const guardados = (
                    typeof e.totales === 'string' ? JSON.parse(e.totales) : e.totales
                ) as Record<string, unknown>
                const ahora = rehecho.reporte.totales as Record<string, unknown>
                const distintos = [...new Set([...Object.keys(guardados), ...Object.keys(ahora)])].filter(
                    (k) => (guardados[k] ?? null) !== (ahora[k] ?? null),
                )
                if (distintos.length > 0 || Number(e.filas) !== rehecho.reporte.filas.length) {
                    violaciones.push({
                        invariante:
                            '20.libro_emitido_cambio (con sus meses aún cerrados y bloqueados, el libro rehecho del mismo rango da otras filas o totales que los guardados en la emisión)',
                        detalle: {
                            emision_id: Number(e.id),
                            empresa_id: Number(e.empresa_id),
                            libro,
                            filas: [Number(e.filas), rehecho.reporte.filas.length],
                            totales: Object.fromEntries(distintos.map((k) => [k, [guardados[k], ahora[k]]])),
                        },
                    })
                }
            }
        }
    }

    /*
    | 21 · Calendario fiscal (fase 7 PR A; contrato de localización fiscal §3.7, §9.3, §11.3 y §21):
    | obligaciones de empresas con localización, con el periodo de su periodicidad, un vencimiento
    | posterior al periodo y hábil mientras siga abierta, el 4.º trimestre del ISR fuera si va con la
    | anual, estado coherente con su motivo y cada cambio con `audit.cambios`; alertas una por
    | obligación (o año) y umbral, con su umbral bien elegido y exactamente un evento por alerta.
    */
    const [hayCalendario] = await filas(`SELECT to_regclass('fiscal.obligaciones') IS NOT NULL AS existe`)
    if (hayCalendario?.existe) {
        const MENSUALES = `('iva_mensual', 'pc_mensual', 'isr_opcional_mensual', 'retenciones_iva', 'retenciones_isr')`
        const TRIMESTRALES = `('isr_trimestral', 'iso_trimestral')`
        const unidad = (o: string) =>
            `CASE WHEN ${o}.impuesto IN ${MENSUALES} THEN 'month' WHEN ${o}.impuesto IN ${TRIMESTRALES} THEN 'quarter' ELSE 'year' END`
        const duracion = (o: string) =>
            `CASE WHEN ${o}.impuesto IN ${MENSUALES} THEN interval '1 month' WHEN ${o}.impuesto IN ${TRIMESTRALES} THEN interval '3 months' ELSE interval '1 year' END`
        await revisar(
            '21.obligacion_mal_formada (empresa con localización; periodo = un mes, trimestre o año según el impuesto; vence después del periodo y, abierta en una empresa activa, en día hábil sin feriado vigente; ISR del 4.º trimestre abierto cuando va con la anual; no_aplica con motivo y pendiente sin él; version > 1 con audit.cambios)',
            `WITH f AS (
                 SELECT DISTINCT ON (fecha) fecha, activo FROM fiscal.feriados ORDER BY fecha, id DESC
             )
             SELECT o.id, o.empresa_id, o.impuesto, to_char(o.periodo_desde, 'YYYY-MM-DD') AS desde,
                    to_char(o.periodo_hasta, 'YYYY-MM-DD') AS hasta, to_char(o.vence_en, 'YYYY-MM-DD') AS vence_en,
                    o.estado, o.motivo_estado, o.version
               FROM fiscal.obligaciones o JOIN core.empresas e ON e.id = o.empresa_id
              WHERE ${E('o.empresa_id')}
                AND (NOT EXISTS (SELECT 1 FROM fiscal.instalaciones i WHERE i.empresa_id = o.empresa_id)
                     OR o.periodo_desde <> date_trunc(${unidad('o')}, o.periodo_desde)::date
                     OR o.periodo_hasta <> (date_trunc(${unidad('o')}, o.periodo_desde)
                                            + ${duracion('o')} - interval '1 day')::date
                     OR o.vence_en <= o.periodo_hasta
                     OR (o.estado IN ('pendiente', 'borrador') AND e.activa
                         AND (extract(isodow FROM o.vence_en) > 5
                              OR EXISTS (SELECT 1 FROM f WHERE f.fecha = o.vence_en AND f.activo)))
                     OR (o.estado IN ('pendiente', 'borrador') AND o.impuesto = 'isr_trimestral'
                         AND extract(quarter FROM o.periodo_desde) = 4
                         AND o.regla -> 'valor' ->> 'cuarto_trimestre' = 'con_la_anual')
                     OR (o.estado = 'no_aplica' AND coalesce(o.motivo_estado, '') = '')
                     OR (o.estado = 'pendiente' AND o.motivo_estado IS NOT NULL)
                     OR (o.version > 1 AND NOT EXISTS (SELECT 1 FROM audit.cambios c
                                                         WHERE c.entidad_tipo = 'obligacion_fiscal' AND c.entidad_id = o.id)))`,
        )
        await revisar(
            '21.alerta_fiscal_mal_formada (vencimiento_proximo: de una obligación de su empresa, clave obligación:umbral, umbral 7/3/1/0 = el menor alcanzado por los días; limite_pc: clave año:umbral; cada alerta con exactamente un evento y cada evento con su alerta)',
            `WITH a AS (
                 SELECT a.*, (a.datos ->> 'umbral')::int AS umbral, (a.datos ->> 'dias')::int AS dias
                   FROM fiscal.alertas a WHERE ${E('a.empresa_id')}
             ), ev AS (
                 SELECT x.evento, x.payload FROM audit.outbox x
                  WHERE x.evento IN ('fiscal.vencimiento_proximo', 'fiscal.limite_pc')
                    AND ${E("(x.payload ->> 'empresa_id')::bigint")}
             )
             SELECT 'alerta' AS que, a.id, a.empresa_id, a.tipo, a.clave, a.umbral, a.dias,
                    (SELECT count(*) FROM ev WHERE (a.tipo = 'vencimiento_proximo' AND ev.evento = 'fiscal.vencimiento_proximo'
                                                     AND (ev.payload ->> 'obligacion_id')::bigint = a.obligacion_id
                                                     AND (ev.payload ->> 'umbral')::int = a.umbral)
                                                 OR (a.tipo = 'limite_pc' AND ev.evento = 'fiscal.limite_pc'
                                                     AND (ev.payload ->> 'empresa_id')::bigint = a.empresa_id
                                                     AND (ev.payload ->> 'anio') || ':' || (ev.payload ->> 'umbral_pct') = a.clave))::int AS eventos
               FROM a LEFT JOIN fiscal.obligaciones o ON o.id = a.obligacion_id
              WHERE (a.tipo = 'vencimiento_proximo'
                     AND (o.id IS NULL OR o.empresa_id <> a.empresa_id OR a.clave <> o.id || ':' || a.umbral
                          OR a.umbral NOT IN (7, 3, 1, 0) OR a.dias < 0 OR a.dias > a.umbral
                          OR a.dias <= CASE a.umbral WHEN 7 THEN 3 WHEN 3 THEN 1 WHEN 1 THEN 0 ELSE -1 END))
                 OR (a.tipo = 'limite_pc' AND a.clave !~ '^[0-9]{4}:[0-9]+\\.[0-9]{2}$')
                 OR (SELECT count(*) FROM ev WHERE (a.tipo = 'vencimiento_proximo' AND ev.evento = 'fiscal.vencimiento_proximo'
                                                     AND (ev.payload ->> 'obligacion_id')::bigint = a.obligacion_id
                                                     AND (ev.payload ->> 'umbral')::int = a.umbral)
                                                 OR (a.tipo = 'limite_pc' AND ev.evento = 'fiscal.limite_pc'
                                                     AND (ev.payload ->> 'empresa_id')::bigint = a.empresa_id
                                                     AND (ev.payload ->> 'anio') || ':' || (ev.payload ->> 'umbral_pct') = a.clave)) <> 1
             UNION ALL
             SELECT 'evento_sin_alerta', NULL, (ev.payload ->> 'empresa_id')::bigint, ev.evento, NULL, NULL, NULL, NULL
               FROM ev
              WHERE NOT EXISTS (SELECT 1 FROM a WHERE (ev.evento = 'fiscal.vencimiento_proximo' AND a.tipo = 'vencimiento_proximo'
                                                        AND a.obligacion_id = (ev.payload ->> 'obligacion_id')::bigint
                                                        AND a.umbral = (ev.payload ->> 'umbral')::int)
                                                    OR (ev.evento = 'fiscal.limite_pc' AND a.tipo = 'limite_pc'
                                                        AND a.clave = (ev.payload ->> 'anio') || ':' || (ev.payload ->> 'umbral_pct')))`,
        )
    }

    /*
    | 22 · Declaraciones de IVA y de pequeño contribuyente (fase 7 PR B; contrato de localización
    | fiscal §9.3, §10.2, §10.4–§10.6 y §21): aritmética del borrador; la liquidación del periodo =
    | el neto de su última versión revisada y deja 2.1.02 (y 1.1.04 salvo el remanente) del mes en
    | cero; el remanente pasa al mes siguiente; el pago a 2.1.06/2.1.09 y la mora y multa a 5.4.02 desde
    | caja o banco de la misma empresa; el bloqueo de impuestos fijado; las etiquetas V_IVA en su
    | partida y con su signo; las cuadrículas del mes = la declaración revisada.
    */
    const [hayDeclaraciones] = await filas(`SELECT to_regclass('fiscal.declaraciones') IS NOT NULL AS existe`)
    if (hayDeclaraciones?.existe) {
        const t = (d: string, k: string) => `coalesce((${d}.totales ->> '${k}')::numeric, 0)`
        /** última versión revisada (liquidada) de cada (empresa, impuesto, periodo) */
        const revisadas = `(SELECT DISTINCT ON (d.empresa_id, d.impuesto, d.periodo_desde) d.*
                              FROM fiscal.declaraciones d WHERE d.revisada_en IS NOT NULL AND ${E('d.empresa_id')}
                             ORDER BY d.empresa_id, d.impuesto, d.periodo_desde, d.version DESC)`
        /** neto (debe − haber) de la cuenta en los asientos `liquidacion_impuesto` del periodo de `d` */
        const liquidado = (d: string, cuenta: string) =>
            `(SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
               WHERE a.origen_tipo = 'liquidacion_impuesto' AND a.empresa_id = ${d}.empresa_id AND cu.codigo = '${cuenta}'
                 AND a.origen_id IN (SELECT x.id FROM fiscal.declaraciones x WHERE x.empresa_id = ${d}.empresa_id
                                      AND x.impuesto = ${d}.impuesto AND x.periodo_desde = ${d}.periodo_desde))`
        /** neto del mes de `d` en la cuenta sin las liquidaciones */
        const delMes = (d: string, cuenta: string) =>
            `(SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
               WHERE a.empresa_id = ${d}.empresa_id AND cu.codigo = '${cuenta}' AND a.origen_tipo <> 'liquidacion_impuesto'
                 AND a.fecha BETWEEN ${d}.periodo_desde AND ${d}.periodo_hasta)`
        await revisar(
            '22.declaracion_mal_calculada (IVA: determinado = D − C − R; el crédito (C + remanente + venta neta negativa) se usa primero, luego las retenciones; a pagar y remanentes lo que queda; el remanente anterior es el de la declaración enlazada del mes anterior. PC: tasa sobre el total de ventas menos retenciones. Una obligación de la misma empresa e impuesto)',
            `WITH d AS (
                 SELECT d.*, ${t('d', 'debito')} AS dd, ${t('d', 'credito')} AS cc, ${t('d', 'retenciones')} AS rr,
                        ${t('d', 'remanente_credito_anterior')} AS ac, ${t('d', 'remanente_retenciones_anterior')} AS ar,
                        (d.detalle ->> 'anterior_id')::bigint AS anterior_id
                   FROM fiscal.declaraciones d WHERE ${E('d.empresa_id')}
             ), iva AS (
                 SELECT d.*, greatest(d.dd, 0) AS deb, d.cc + d.ac + greatest(-d.dd, 0) AS cred FROM d WHERE d.impuesto = 'iva_mensual'
             ), iva2 AS (
                 SELECT iva.*, least(iva.deb, iva.cred) AS cu FROM iva
             ), iva3 AS (
                 SELECT iva2.*, least(iva2.deb - iva2.cu, greatest(iva2.rr + iva2.ar, 0)) AS ru FROM iva2
             )
             SELECT 'iva' AS que, i.id, i.empresa_id, to_char(i.periodo_desde, 'YYYY-MM') AS periodo, i.version, i.totales
               FROM iva3 i LEFT JOIN fiscal.declaraciones p ON p.id = i.anterior_id
               LEFT JOIN fiscal.obligaciones o ON o.id = i.obligacion_id
              WHERE ${t('i', 'impuesto_determinado')} <> i.dd - i.cc - i.rr
                 OR ${t('i', 'credito_usado')} <> i.cu OR ${t('i', 'retenciones_usadas')} <> i.ru
                 OR ${t('i', 'a_pagar')} <> i.deb - i.cu - i.ru
                 OR ${t('i', 'remanente_credito')} <> i.cred - i.cu
                 OR ${t('i', 'remanente_retenciones')} <> i.rr + i.ar - i.ru
                 OR (i.anterior_id IS NULL AND (i.ac <> 0 OR i.ar <> 0))
                 OR (i.anterior_id IS NOT NULL AND (p.id IS NULL OR p.empresa_id <> i.empresa_id OR p.impuesto <> i.impuesto
                     OR p.periodo_desde <> (i.periodo_desde - interval '1 month')::date OR p.revisada_en IS NULL
                     OR i.ac <> ${t('p', 'remanente_credito')} OR i.ar <> ${t('p', 'remanente_retenciones')}))
                 OR o.id IS NULL OR o.empresa_id <> i.empresa_id OR o.impuesto <> i.impuesto OR o.periodo_desde <> i.periodo_desde
             UNION ALL
             SELECT 'pc', d.id, d.empresa_id, to_char(d.periodo_desde, 'YYYY-MM'), d.version, d.totales
               FROM d LEFT JOIN fiscal.obligaciones o ON o.id = d.obligacion_id,
                    LATERAL (SELECT (x ->> 'valor')::numeric AS tasa FROM jsonb_array_elements(d.parametros) x
                              WHERE x ->> 'clave' = 'impuesto:IVA_PC' LIMIT 1) tasa
              WHERE d.impuesto = 'pc_mensual'
                AND (${t('d', 'base')} <> greatest(${t('d', 'ventas')}, 0)
                     OR ${t('d', 'impuesto')} <> round(${t('d', 'base')} * tasa.tasa / 100, 2)
                     OR ${t('d', 'retenciones_usadas')} <> least(${t('d', 'impuesto')}, greatest(d.rr + d.ar, 0))
                     OR ${t('d', 'a_pagar')} <> ${t('d', 'impuesto')} - ${t('d', 'retenciones_usadas')}
                     OR ${t('d', 'remanente_retenciones')} <> d.rr + d.ar - ${t('d', 'retenciones_usadas')}
                     OR o.id IS NULL OR o.empresa_id <> d.empresa_id OR o.impuesto <> d.impuesto)`,
        )
        await revisar(
            '22.liquidacion_distinta_de_la_declaracion (por periodo, Σ asientos liquidacion_impuesto = el neto de la última versión revisada: IVA 2.1.02 = D, 1.1.04 = −crédito usado (+|D| si D < 0), 1.1.05 = −retenciones usadas, 2.1.06 = −a pagar; PC 5.3.04 = impuesto, 2.1.09 = −a pagar, 1.1.05 = −retenciones usadas; ISR opcional 5.5.01 = isr, 1.1.06 = −retenciones usadas, 2.1.07 = −a pagar; ISR trimestral 1.1.07 = isr, 1.1.08 = −ISO acreditado, 2.1.07 = −a pagar; ISO 1.1.08 = impuesto, 2.1.08 = −a pagar; ISR anual y retenciones sin asiento; solo esas cuentas; cada asiento de una declaración revisada de su empresa, IVA y PC el primero al último día del mes, ISR e ISO desde él)',
            `WITH r AS ${revisadas}
             SELECT 'periodo' AS que, r.id, r.empresa_id, r.impuesto, to_char(r.periodo_desde, 'YYYY-MM') AS periodo
               FROM r
              WHERE (r.impuesto = 'iva_mensual' AND (
                        ${liquidado('r', IVA)} <> ${t('r', 'debito')}
                     OR ${liquidado('r', IVA_CREDITO)} <> greatest(-${t('r', 'debito')}, 0) - ${t('r', 'credito_usado')}
                     OR ${liquidado('r', CUENTAS_GT.IVA_RETENIDO_CLIENTES)} <> -${t('r', 'retenciones_usadas')}
                     OR ${liquidado('r', CUENTAS_GT.IVA_POR_PAGAR)} <> -${t('r', 'a_pagar')}))
                 OR (r.impuesto = 'pc_mensual' AND (
                        ${liquidado('r', CUENTAS_GT.IMPUESTO_PC)} <> ${t('r', 'impuesto')}
                     OR ${liquidado('r', CUENTAS_GT.PC_POR_PAGAR)} <> -${t('r', 'a_pagar')}
                     OR ${liquidado('r', CUENTAS_GT.IVA_RETENIDO_CLIENTES)} <> -${t('r', 'retenciones_usadas')}))
                 -- fase 7 PR C
                 OR (r.impuesto = 'isr_opcional_mensual' AND (
                        ${liquidado('r', CUENTAS_GT.IMPUESTO_SOBRE_RENTA)} <> ${t('r', 'isr')}
                     OR ${liquidado('r', CUENTAS_GT.ISR_RETENIDO_CLIENTES)} <> -${t('r', 'retenciones_usadas')}
                     OR ${liquidado('r', CUENTAS_GT.ISR_POR_PAGAR)} <> -${t('r', 'a_pagar')}))
                 OR (r.impuesto = 'isr_trimestral' AND (
                        ${liquidado('r', CUENTAS_GT.ISR_PAGOS_TRIMESTRALES)} <> ${t('r', 'isr')}
                     OR ${liquidado('r', CUENTAS_GT.ISO_POR_ACREDITAR)} <> -${t('r', 'iso_acreditado')}
                     OR ${liquidado('r', CUENTAS_GT.ISR_POR_PAGAR)} <> -${t('r', 'a_pagar')}))
                 OR (r.impuesto = 'iso_trimestral' AND (
                        ${liquidado('r', CUENTAS_GT.ISO_POR_ACREDITAR)} <> ${t('r', 'impuesto')}
                     OR ${liquidado('r', CUENTAS_GT.ISO_POR_PAGAR)} <> -${t('r', 'a_pagar')}))
             UNION ALL
             SELECT 'asiento', a.id, a.empresa_id, cu.codigo, to_char(a.fecha, 'YYYY-MM-DD')
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
               LEFT JOIN fiscal.declaraciones d ON d.id = a.origen_id
              WHERE a.origen_tipo = 'liquidacion_impuesto' AND ${E('a.empresa_id')}
                AND (d.id IS NULL OR d.empresa_id <> a.empresa_id OR d.revisada_en IS NULL OR d.asiento_id IS DISTINCT FROM a.id
                     OR a.reversa_de IS NOT NULL OR m.cuadricula IS NOT NULL
                     OR NOT (cu.codigo = ANY (CASE d.impuesto
                            WHEN 'iva_mensual' THEN ARRAY['${IVA}', '${IVA_CREDITO}', '${CUENTAS_GT.IVA_RETENIDO_CLIENTES}', '${CUENTAS_GT.IVA_POR_PAGAR}']
                            WHEN 'pc_mensual' THEN ARRAY['${CUENTAS_GT.IMPUESTO_PC}', '${CUENTAS_GT.PC_POR_PAGAR}', '${CUENTAS_GT.IVA_RETENIDO_CLIENTES}']
                            WHEN 'isr_opcional_mensual' THEN ARRAY['${CUENTAS_GT.IMPUESTO_SOBRE_RENTA}', '${CUENTAS_GT.ISR_RETENIDO_CLIENTES}', '${CUENTAS_GT.ISR_POR_PAGAR}']
                            WHEN 'isr_trimestral' THEN ARRAY['${CUENTAS_GT.ISR_PAGOS_TRIMESTRALES}', '${CUENTAS_GT.ISO_POR_ACREDITAR}', '${CUENTAS_GT.ISR_POR_PAGAR}']
                            WHEN 'iso_trimestral' THEN ARRAY['${CUENTAS_GT.ISO_POR_ACREDITAR}', '${CUENTAS_GT.ISO_POR_PAGAR}']
                            ELSE ARRAY[]::text[] END))
                     -- el IVA y el PC liquidan al último día del mes; ISR e ISO al primer día abierto desde él
                     OR (d.impuesto IN ('iva_mensual', 'pc_mensual') AND a.fecha <> d.periodo_hasta AND NOT EXISTS (
                            SELECT 1 FROM fiscal.declaraciones x JOIN ledger.asientos xa ON xa.id = x.asiento_id
                             WHERE x.empresa_id = d.empresa_id AND x.impuesto = d.impuesto AND x.periodo_desde = d.periodo_desde
                               AND x.version < d.version))
                     OR a.fecha < d.periodo_hasta)`,
        )
        await revisar(
            '22.iva_del_mes_sin_liquidar (IVA con su versión revisada: 2.1.02 del mes + sus liquidaciones = 0; 1.1.04 del mes + sus liquidaciones = remanente − remanente anterior; el remanente anterior de la última versión revisada de un mes = el remanente que dejó la última revisada del mes anterior)',
            `WITH r AS ${revisadas}
             SELECT r.id, r.empresa_id, to_char(r.periodo_desde, 'YYYY-MM') AS periodo, r.version,
                    (${delMes('r', IVA)} + ${liquidado('r', IVA)})::text AS iva_debito,
                    (${delMes('r', IVA_CREDITO)} + ${liquidado('r', IVA_CREDITO)})::text AS iva_credito,
                    (${t('r', 'remanente_credito')} - ${t('r', 'remanente_credito_anterior')})::text AS remanente,
                    ${t('r', 'remanente_credito_anterior')}::text AS anterior, ${t('p', 'remanente_credito')}::text AS dejo_el_anterior
               FROM r LEFT JOIN r p ON p.empresa_id = r.empresa_id AND p.impuesto = r.impuesto
                                   AND p.periodo_desde = (r.periodo_desde - interval '1 month')::date
              WHERE r.impuesto = 'iva_mensual'
                AND (${delMes('r', IVA)} + ${liquidado('r', IVA)} <> 0
                     OR ${delMes('r', IVA_CREDITO)} + ${liquidado('r', IVA_CREDITO)}
                        <> ${t('r', 'remanente_credito')} - ${t('r', 'remanente_credito_anterior')}
                     OR (p.id IS NOT NULL AND (${t('r', 'remanente_credito_anterior')} <> ${t('p', 'remanente_credito')}
                                             OR ${t('r', 'remanente_retenciones_anterior')} <> ${t('p', 'remanente_retenciones')})))`,
        )
        await revisar(
            '22.cuadriculas_distintas_de_la_declaracion (IVA con su versión revisada: Σ V_IVA del mes (más el 2.1.02 de venta sin etiqueta) = débito, Σ C_IVA = crédito, Σ RET_IVA_REC = retenciones; PC: RET_IVA_REC = retenciones y 2.1.02 del mes en cero)',
            `WITH r AS ${revisadas}, q AS (
                 SELECT r.id,
                        (SELECT coalesce(sum(CASE WHEN left(m.cuadricula, 1) = '+' THEN 1 ELSE -1 END * (m.debe + m.haber)), 0)
                           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                          WHERE a.empresa_id = r.empresa_id AND a.fecha BETWEEN r.periodo_desde AND r.periodo_hasta
                            AND substr(m.cuadricula, 2) = 'V_IVA')
                        + (SELECT coalesce(sum(m.haber - m.debe), 0)
                             FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                            WHERE a.empresa_id = r.empresa_id AND a.fecha BETWEEN r.periodo_desde AND r.periodo_hasta
                              AND cu.codigo = '${IVA}' AND m.cuadricula IS NULL
                              AND a.origen_tipo IN ('factura', 'mora', 'nota_credito', 'reclasificacion')) AS v_iva,
                        (SELECT coalesce(sum(CASE WHEN left(m.cuadricula, 1) = '+' THEN 1 ELSE -1 END * (m.debe + m.haber)), 0)
                           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                          WHERE a.empresa_id = r.empresa_id AND a.fecha BETWEEN r.periodo_desde AND r.periodo_hasta
                            AND substr(m.cuadricula, 2) = 'C_IVA') AS c_iva,
                        (SELECT coalesce(sum(CASE WHEN left(m.cuadricula, 1) = '+' THEN 1 ELSE -1 END * (m.debe + m.haber)), 0)
                           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                          WHERE a.empresa_id = r.empresa_id AND a.fecha BETWEEN r.periodo_desde AND r.periodo_hasta
                            AND substr(m.cuadricula, 2) = 'RET_IVA_REC') AS ret
                   FROM r
             )
             SELECT r.id, r.empresa_id, r.impuesto, to_char(r.periodo_desde, 'YYYY-MM') AS periodo, q.v_iva::text,
                    q.c_iva::text, q.ret::text, r.totales
               FROM r JOIN q ON q.id = r.id
              WHERE (r.impuesto = 'iva_mensual' AND (q.v_iva <> ${t('r', 'debito')} OR q.c_iva <> ${t('r', 'credito')}
                                                     OR q.ret <> ${t('r', 'retenciones')}))
                 OR (r.impuesto = 'pc_mensual' AND (q.ret <> ${t('r', 'retenciones')} OR ${delMes('r', IVA)} <> 0))`,
        )
        await revisar(
            '22.pago_de_declaracion_mal_contabilizado (pago_impuesto de una declaración revisada de su empresa: su cuenta por pagar (2.1.04–2.1.09 según el impuesto) debe = impuesto, 5.4.02 debe = mora + multa, caja o banco haber = total; impuesto = a pagar de su versión − lo pagado antes (vigente) en el periodo; un pago anulado con su reverso pago_impuesto; un pago vigente por versión)',
            `SELECT 'pago' AS que, dp.id, dp.empresa_id, dp.declaracion_id, dp.total::text,
                    (SELECT json_agg(json_build_object('cuenta', cu.codigo, 'debe', m.debe, 'haber', m.haber))
                       FROM ledger.movimientos m JOIN ledger.cuentas cu ON cu.id = m.cuenta_id WHERE m.asiento_id = dp.asiento_id) AS partidas
               FROM fiscal.declaraciones_pagos dp JOIN fiscal.declaraciones d ON d.id = dp.declaracion_id
               JOIN ledger.asientos a ON a.id = dp.asiento_id
               LEFT JOIN fiscal.declaraciones_pagos_anulaciones an ON an.pago_id = dp.id
               LEFT JOIN ledger.asientos ra ON ra.id = an.asiento_id
              WHERE ${E('dp.empresa_id')}
                AND (d.empresa_id <> dp.empresa_id OR a.empresa_id <> dp.empresa_id OR a.origen_tipo <> 'pago_impuesto'
                     OR a.origen_id <> d.id OR d.revisada_en IS NULL OR a.fecha <> dp.fecha
                     OR (SELECT coalesce(sum(m.debe), 0) FROM ledger.movimientos m JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                          WHERE m.asiento_id = a.id
                            AND cu.codigo = CASE d.impuesto WHEN 'pc_mensual' THEN '${CUENTAS_GT.PC_POR_PAGAR}' WHEN 'iva_mensual' THEN '${CUENTAS_GT.IVA_POR_PAGAR}'
                                  WHEN 'iso_trimestral' THEN '${CUENTAS_GT.ISO_POR_PAGAR}' WHEN 'retenciones_iva' THEN '${CUENTAS_GT.RETENCIONES_IVA_POR_PAGAR}'
                                  WHEN 'retenciones_isr' THEN '${CUENTAS_GT.RETENCIONES_ISR_POR_PAGAR}' ELSE '${CUENTAS_GT.ISR_POR_PAGAR}' END) <> dp.impuesto
                     OR (SELECT coalesce(sum(m.debe), 0) FROM ledger.movimientos m JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                          WHERE m.asiento_id = a.id AND cu.codigo = '${CUENTAS_GT.MULTAS_TRIBUTARIAS}') <> dp.mora + dp.multa
                     OR (SELECT coalesce(sum(m.haber), 0) FROM ledger.movimientos m JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                          WHERE m.asiento_id = a.id AND ${CAJA_O_BANCO('cu.codigo')}) <> dp.total
                     OR (SELECT count(*) FROM ledger.movimientos m WHERE m.asiento_id = a.id) > 3
                     -- e3bfefd: el pago queda fuera del bloqueo de impuestos; solo puede tocar su deuda, 5.4.02 y caja o banco
                     OR EXISTS (SELECT 1 FROM ledger.movimientos m JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                                 WHERE m.asiento_id = a.id AND m.cuadricula IS NULL
                                   AND NOT (cu.codigo IN (CASE d.impuesto WHEN 'pc_mensual' THEN '${CUENTAS_GT.PC_POR_PAGAR}' WHEN 'iva_mensual' THEN '${CUENTAS_GT.IVA_POR_PAGAR}'
                                  WHEN 'iso_trimestral' THEN '${CUENTAS_GT.ISO_POR_PAGAR}' WHEN 'retenciones_iva' THEN '${CUENTAS_GT.RETENCIONES_IVA_POR_PAGAR}'
                                  WHEN 'retenciones_isr' THEN '${CUENTAS_GT.RETENCIONES_ISR_POR_PAGAR}' ELSE '${CUENTAS_GT.ISR_POR_PAGAR}' END, '${CUENTAS_GT.MULTAS_TRIBUTARIAS}')
                                            OR ${CAJA_O_BANCO('cu.codigo')}))
                     OR EXISTS (SELECT 1 FROM ledger.movimientos m WHERE m.asiento_id = a.id AND m.cuadricula IS NOT NULL)
                     -- el pago es lo que su versión dejó por pagar menos lo pagado antes en el periodo; una
                     -- sustitutiva posterior (cascada H34) puede dejar saldo a favor en 2.1.06 sin tocar el pago
                     OR dp.impuesto <> ${t('d', 'a_pagar')} - coalesce((SELECT sum(x.impuesto) FROM fiscal.declaraciones_pagos x
                          JOIN fiscal.declaraciones y ON y.id = x.declaracion_id
                         WHERE y.empresa_id = d.empresa_id AND y.impuesto = d.impuesto AND y.periodo_desde = d.periodo_desde
                           AND x.id < dp.id
                           AND NOT EXISTS (SELECT 1 FROM fiscal.declaraciones_pagos_anulaciones z WHERE z.pago_id = x.id)), 0)
                     -- un pago anulado tiene su reverso pago_impuesto de la misma declaración; un pago vigente por versión
                     OR (an.id IS NOT NULL AND (ra.id IS NULL OR ra.reversa_de IS DISTINCT FROM a.id OR ra.origen_tipo <> 'pago_impuesto'
                                                OR ra.empresa_id <> dp.empresa_id OR an.empresa_id <> dp.empresa_id))
                     OR (an.id IS NULL AND (EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)
                                            OR EXISTS (SELECT 1 FROM fiscal.declaraciones_pagos o WHERE o.declaracion_id = dp.declaracion_id
                                                         AND o.id <> dp.id
                                                         AND NOT EXISTS (SELECT 1 FROM fiscal.declaraciones_pagos_anulaciones z WHERE z.pago_id = o.id)))))
             UNION ALL
             SELECT 'asiento_sin_pago', a.id, a.empresa_id, a.origen_id, NULL, NULL
               FROM ledger.asientos a
              WHERE a.origen_tipo = 'pago_impuesto' AND ${E('a.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM fiscal.declaraciones_pagos dp WHERE dp.asiento_id = a.id)
                AND NOT EXISTS (SELECT 1 FROM fiscal.declaraciones_pagos_anulaciones x WHERE x.asiento_id = a.id)`,
        )
        await revisar(
            '22.revisada_sin_bloqueo_de_impuestos (al revisar una declaración de IVA, PC o retenciones el bloqueo de impuestos de su empresa llega al último día de su mes, y no retrocede; ISR e ISO no lo fijan)',
            `SELECT d.id, d.empresa_id, to_char(d.periodo_hasta, 'YYYY-MM-DD') AS hasta,
                    to_char(ledger.bloqueo_vigente(d.empresa_id, 'impuestos'), 'YYYY-MM-DD') AS bloqueo
               FROM fiscal.declaraciones d
              WHERE ${E('d.empresa_id')} AND d.revisada_en IS NOT NULL
                AND d.impuesto IN ('iva_mensual', 'pc_mensual', 'retenciones_iva', 'retenciones_isr')
                AND coalesce(ledger.bloqueo_vigente(d.empresa_id, 'impuestos') < d.periodo_hasta, true)`,
        )
        const [migracion] = await filas(
            `SELECT coalesce(min(migration_time), now()) AS desde FROM adonis_schema WHERE name LIKE '%create_fiscal_declaraciones_table'`,
        )
        const desdeEtiquetas =
            migracion?.desde instanceof Date ? migracion.desde.toISOString() : String(migracion?.desde)
        if (!opciones.sinFuncionesProducto) {
            // desvío e: una empresa en pequeño contribuyente en la fecha del documento no separa IVA
            const conIva = await filas(
                `SELECT DISTINCT a.empresa_id, to_char(a.fecha, 'YYYY-MM-DD') AS fecha
                   FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                  WHERE ${E('a.empresa_id')} AND a.reversa_de IS NULL AND a.origen_tipo IN ('factura', 'mora', 'nota_credito')
                    AND cu.codigo IN ('${IVA}', '${IVA_TRANSICION}')
                 UNION
                 SELECT f.empresa_id, to_char((f.emitida_en AT TIME ZONE 'America/Guatemala')::date, 'YYYY-MM-DD')
                   FROM billing.facturas f WHERE ${E('f.empresa_id')} AND f.iva <> 0 AND f.clave_externa IS NULL AND f.emitida_en IS NOT NULL`,
            )
            for (const fila of conIva) {
                if (
                    await sinIvaPorRegimen(
                        clienteLectura ?? db.connection(),
                        Number(fila.empresa_id),
                        String(fila.fecha),
                    )
                ) {
                    violaciones.push({
                        invariante:
                            '22.pequeno_contribuyente_con_iva (desvío e: en régimen PC en la fecha del documento, la factura, la mora y la nota no separan IVA ni tocan 2.1.02 ni 2.1.11)',
                        detalle: fila,
                    })
                }
            }
        }
        await revisar(
            '22.etiqueta_de_venta_mal_puesta (V_IVA solo en 2.1.02 de factura, mora, nota_credito o reclasificacion, + en el haber y − en el debe; desde la fase 7 toda partida de 2.1.02 de esos orígenes lleva su etiqueta, salvo el reverso de una partida sin ella; ninguna liquidación etiquetada)',
            `SELECT m.id, m.asiento_id, a.origen_tipo, cu.codigo, m.cuadricula, m.debe::text, m.haber::text
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
              WHERE ${E('a.empresa_id')}
                AND ((substr(m.cuadricula, 2) = 'V_IVA'
                      AND (cu.codigo <> '${IVA}' OR a.origen_tipo NOT IN ('factura', 'mora', 'nota_credito', 'reclasificacion')
                           OR (left(m.cuadricula, 1) = '+' AND m.haber = 0) OR (left(m.cuadricula, 1) = '-' AND m.debe = 0)
                           OR m.impuesto_codigo IS DISTINCT FROM 'IVA12'))
                     OR (cu.codigo = '${IVA}' AND m.cuadricula IS NULL
                         AND a.origen_tipo IN ('factura', 'mora', 'nota_credito', 'reclasificacion')
                         AND a.created_at > '${desdeEtiquetas}'::timestamptz
                         AND NOT EXISTS (SELECT 1 FROM ledger.movimientos o WHERE o.asiento_id = a.reversa_de
                                          AND o.cuenta_id = m.cuenta_id AND o.cuadricula IS NULL)))`,
        )
    }

    /*
    | 23 · ISO por acreditar y cierre anual con la declaración (fase 7 PR C; contrato §9.1, §9.3 y §21,
    | §15 #75–#83): cada ISO trimestral vigente con su fila `origen`; nada acreditado dos veces, de más,
    | fuera de su ventana o por quien no es ISR; 1.1.08 = Σ orígenes − acreditado − vencido; el cierre
    | anual con declaración ISR anual toma sus montos.
    */
    const [hayIso] = await filas(`SELECT to_regclass('fiscal.iso_acreditamientos') IS NOT NULL AS existe`)
    if (hayIso?.existe) {
        const tt = (d: string, k: string) => `coalesce((${d}.totales ->> '${k}')::numeric, 0)`
        const isoVigente = `(SELECT ia.*, d.impuesto AS d_impuesto, d.periodo_desde AS d_desde, d.periodo_hasta AS d_hasta
                             FROM fiscal.iso_acreditamientos ia
                             LEFT JOIN fiscal.declaraciones d ON d.id = ia.declaracion_id
                            WHERE ${E('ia.empresa_id')}
                              AND ((ia.declaracion_id IS NOT NULL AND d.estado IN ('revisada', 'presentada'))
                                   OR (ia.cierre_id IS NOT NULL AND NOT EXISTS (
                                        SELECT 1 FROM ledger.reaperturas_anuales r WHERE r.cierre_id = ia.cierre_id))))`
        await revisar(
            '23.iso_por_acreditar_mal_llevado (cada ISO trimestral revisado o presentado con impuesto > 0 tiene una fila origen = su impuesto, del trimestre y con la ventana del 1-ene siguiente al 31-dic del tercer año; por trimestre Σ acreditado + vencido ≤ origen; lo acreditado es de un ISR trimestral o anual cuyo periodo cae en la ventana, Σ por declaración = su iso_acreditado; lo vencido, de un cierre de un año ≥ el fin de la ventana)',
            `WITH v AS ${isoVigente}
             SELECT 'iso_sin_origen' AS que, d.id, d.empresa_id, to_char(d.periodo_desde, 'YYYY-MM-DD') AS periodo, NULL::text AS detalle
               FROM fiscal.declaraciones d
              WHERE ${E('d.empresa_id')} AND d.impuesto = 'iso_trimestral' AND d.estado IN ('revisada', 'presentada')
                AND ${tt('d', 'impuesto')} > 0
                AND (SELECT count(*) FROM fiscal.iso_acreditamientos o WHERE o.declaracion_id = d.id AND o.tipo = 'origen'
                        AND o.monto = ${tt('d', 'impuesto')} AND o.iso_periodo = d.periodo_desde AND o.empresa_id = d.empresa_id
                        AND o.acreditable_desde = make_date(extract(year FROM d.periodo_desde)::int + 1, 1, 1)
                        AND o.vence_en = make_date(extract(year FROM d.periodo_desde)::int + 3, 12, 31)) <> 1
             UNION ALL
             SELECT 'origen_ajeno', v.id, v.empresa_id, to_char(v.iso_periodo, 'YYYY-MM-DD'), v.d_impuesto
               FROM v WHERE v.tipo = 'origen' AND (v.d_impuesto <> 'iso_trimestral' OR v.d_desde <> v.iso_periodo)
             UNION ALL
             SELECT 'saldo_negativo', NULL, v.empresa_id, to_char(v.iso_periodo, 'YYYY-MM-DD'),
                    sum(CASE WHEN v.tipo = 'origen' THEN v.monto ELSE -v.monto END)::text
               FROM v GROUP BY v.empresa_id, v.iso_periodo
             HAVING sum(CASE WHEN v.tipo = 'origen' THEN v.monto ELSE -v.monto END) < 0
             UNION ALL
             SELECT 'acreditado_mal', v.id, v.empresa_id, to_char(v.iso_periodo, 'YYYY-MM-DD'), v.d_impuesto
               FROM v LEFT JOIN v o ON o.tipo = 'origen' AND o.empresa_id = v.empresa_id AND o.iso_periodo = v.iso_periodo
              WHERE v.tipo = 'acreditado'
                AND (v.d_impuesto NOT IN ('isr_trimestral', 'isr_anual') OR o.id IS NULL
                     OR v.d_hasta < o.acreditable_desde OR v.d_desde > o.vence_en)
             UNION ALL
             SELECT 'acreditado_distinto_de_la_declaracion', d.id, d.empresa_id, to_char(d.periodo_desde, 'YYYY-MM-DD'),
                    ${tt('d', 'iso_acreditado')}::text
               FROM fiscal.declaraciones d
              WHERE ${E('d.empresa_id')} AND d.impuesto IN ('isr_trimestral', 'isr_anual') AND d.estado IN ('revisada', 'presentada')
                AND ${tt('d', 'iso_acreditado')} <> coalesce((SELECT sum(a.monto) FROM fiscal.iso_acreditamientos a
                                                              WHERE a.declaracion_id = d.id AND a.tipo = 'acreditado'), 0)
             UNION ALL
             SELECT 'vencido_antes_de_tiempo', v.id, v.empresa_id, to_char(v.iso_periodo, 'YYYY-MM-DD'), ca.anio::text
               FROM v JOIN ledger.cierres_anuales ca ON ca.id = v.cierre_id
              WHERE v.tipo = 'vencido' AND (make_date(ca.anio, 12, 31) < v.vence_en OR ca.empresa_id <> v.empresa_id)`,
        )
        await revisar(
            '23.iso_por_acreditar_distinto_de_1.1.08 (por empresa: 1.1.08 = Σ orígenes vigentes − lo acreditado por los ISR trimestrales vigentes − lo acreditado en los cierres anuales vigentes − lo vencido; más los ajustes manuales a 1.1.08, que traen el saldo de antes de ArgosIsp)',
            `WITH v AS ${isoVigente}, e AS (
                 SELECT x.empresa_id FROM (
                     SELECT empresa_id FROM v
                     UNION SELECT a.empresa_id FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                             JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                            WHERE ${E('a.empresa_id')} AND cu.codigo = '${CUENTAS_GT.ISO_POR_ACREDITAR}') x
             )
             SELECT e.empresa_id,
                    (SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                       JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                      WHERE a.empresa_id = e.empresa_id AND cu.codigo = '${CUENTAS_GT.ISO_POR_ACREDITAR}')::text AS libro,
                    ((SELECT coalesce(sum(monto), 0) FROM v WHERE v.empresa_id = e.empresa_id AND v.tipo = 'origen')
                     - (SELECT coalesce(sum(monto), 0) FROM v WHERE v.empresa_id = e.empresa_id AND v.tipo = 'acreditado'
                         AND v.d_impuesto = 'isr_trimestral')
                     - (SELECT coalesce(sum(ca.isr_acreditado_iso), 0) FROM ledger.cierres_anuales ca
                         WHERE ca.empresa_id = e.empresa_id
                           AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_anuales r WHERE r.cierre_id = ca.id))
                     - (SELECT coalesce(sum(monto), 0) FROM v WHERE v.empresa_id = e.empresa_id AND v.tipo = 'vencido')
                     + (SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                          JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                         WHERE a.empresa_id = e.empresa_id AND cu.codigo = '${CUENTAS_GT.ISO_POR_ACREDITAR}' AND a.origen_tipo = 'ajuste'))::text AS documentos
               FROM e
              WHERE (SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                       JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                      WHERE a.empresa_id = e.empresa_id AND cu.codigo = '${CUENTAS_GT.ISO_POR_ACREDITAR}')
                    <> (SELECT coalesce(sum(monto), 0) FROM v WHERE v.empresa_id = e.empresa_id AND v.tipo = 'origen')
                     - (SELECT coalesce(sum(monto), 0) FROM v WHERE v.empresa_id = e.empresa_id AND v.tipo = 'acreditado'
                         AND v.d_impuesto = 'isr_trimestral')
                     - (SELECT coalesce(sum(ca.isr_acreditado_iso), 0) FROM ledger.cierres_anuales ca
                         WHERE ca.empresa_id = e.empresa_id
                           AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_anuales r WHERE r.cierre_id = ca.id))
                     - (SELECT coalesce(sum(monto), 0) FROM v WHERE v.empresa_id = e.empresa_id AND v.tipo = 'vencido')
                     + (SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                          JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                         WHERE a.empresa_id = e.empresa_id AND cu.codigo = '${CUENTAS_GT.ISO_POR_ACREDITAR}' AND a.origen_tipo = 'ajuste')`,
        )
        await revisar(
            '23.cierre_anual_distinto_de_la_declaracion (un cierre vigente de un año con declaración ISR anual revisada o presentada toma su ISR, el trimestral acreditado y el ISO acreditado de su última versión, que es la que tiene filas de ISO acreditado)',
            `SELECT ca.id, ca.empresa_id, ca.anio, ca.isr::text, ca.isr_acreditado_trimestral::text AS trimestral,
                    ca.isr_acreditado_iso::text AS iso, d.id AS declaracion_id, d.totales
               FROM ledger.cierres_anuales ca
               JOIN LATERAL (SELECT d.* FROM fiscal.declaraciones d WHERE d.empresa_id = ca.empresa_id AND d.impuesto = 'isr_anual'
                               AND d.periodo_desde = make_date(ca.anio, 1, 1) ORDER BY d.version DESC LIMIT 1) d ON true
              WHERE ${E('ca.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM ledger.reaperturas_anuales r WHERE r.cierre_id = ca.id)
                AND d.created_at <= ca.created_at
                AND (d.estado NOT IN ('revisada', 'presentada') OR ca.isr <> ${tt('d', 'isr')}
                     OR ca.isr_acreditado_trimestral <> ${tt('d', 'trimestral_acreditado')}
                     OR ca.isr_acreditado_iso <> ${tt('d', 'iso_acreditado')})`,
        )
    }

    /*
    | 24 · Inventario, fase A (`contratos/inventario.md` §5 y §8; rama a3/inventario-a). El kardex
    | (`inventario.movimientos`, solo inserción) es la verdad: 1.1.14 = Σ `costo_total` a cualquier
    | fecha y por empresa (§8.1), la proyección `inventario.saldos` = Σ kardex por producto y bodega
    | (§8.2), ninguna existencia negativa ni valor sin existencia en ninguna fecha (§8.4) y cada
    | asiento mueve 1.1.14 exactamente por los movimientos que lo citan (§8.5). Más los del auditor:
    | la contrapartida de cada asiento propio, la entrada de cada compra = sus líneas de inventario
    | (al costo con o sin IVA según su crédito fiscal), el reverso de las anuladas, los traslados en
    | pareja y sin asiento. SQL propio: no usa `valorKardex` ni `existenciasDelKardex` (esas se cruzan
    | con estos en `verificarConFuncionesProducto`).
    */
    await revisar(
        '24.libro_distinto_del_kardex_a_una_fecha (§8.1: saldo de 1.1.14 al día = Σ costo_total del kardex hasta ese día, por empresa)',
        `WITH libro AS (
             SELECT a.empresa_id, a.fecha, sum(m.debe - m.haber) AS neto
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE (c.codigo = '${INVENTARIOS}' OR c.codigo LIKE '${INVENTARIOS}.%') AND ${E('a.empresa_id')}
              GROUP BY 1, 2
         ), kardex AS (
             SELECT empresa_id, fecha, sum(costo_total) AS neto FROM inventario.movimientos
              WHERE ${E('empresa_id')} GROUP BY 1, 2
         ), dias AS (
             SELECT empresa_id, fecha FROM libro UNION SELECT empresa_id, fecha FROM kardex
         ), acumulado AS (
             SELECT d.empresa_id, d.fecha,
                    (SELECT coalesce(sum(l.neto), 0) FROM libro l WHERE l.empresa_id = d.empresa_id AND l.fecha <= d.fecha) AS libro,
                    (SELECT coalesce(sum(k.neto), 0) FROM kardex k WHERE k.empresa_id = d.empresa_id AND k.fecha <= d.fecha) AS kardex
               FROM dias d
         )
         SELECT empresa_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, libro::text, kardex::text
           FROM acumulado WHERE libro <> kardex ORDER BY empresa_id, fecha`,
    )
    await revisar(
        '24.saldos_distintos_del_kardex (§8.2: inventario.saldos = Σ kardex por producto y bodega, cantidad y valor, de la misma empresa)',
        `WITH k AS (
             SELECT empresa_id, producto_id, bodega_id, sum(cantidad) AS cantidad, sum(costo_total) AS valor
               FROM inventario.movimientos WHERE ${E('empresa_id')} GROUP BY 1, 2, 3
         ), s AS (
             SELECT * FROM inventario.saldos WHERE ${E('empresa_id')}
         )
         SELECT coalesce(k.producto_id, s.producto_id) AS producto_id, coalesce(k.bodega_id, s.bodega_id) AS bodega_id,
                k.empresa_id AS empresa_kardex, s.empresa_id AS empresa_saldo,
                k.cantidad::text AS cantidad_kardex, s.cantidad::text AS cantidad_saldo,
                k.valor::text AS valor_kardex, s.valor::text AS valor_saldo
           FROM k FULL JOIN s ON s.producto_id = k.producto_id AND s.bodega_id = k.bodega_id
          WHERE (k.producto_id IS NULL AND (s.cantidad <> 0 OR s.valor <> 0))
             OR (s.producto_id IS NULL)
             OR k.cantidad <> s.cantidad OR k.valor <> s.valor OR k.empresa_id <> s.empresa_id`,
    )
    await revisar(
        '24.existencia_negativa_en_una_fecha (§8.4: por producto y bodega, al cierre de cada día del kardex, cantidad ≥ 0, valor ≥ 0 y sin valor cuando no hay existencia)',
        `WITH d AS (
             SELECT empresa_id, producto_id, bodega_id, fecha, sum(cantidad) AS cantidad, sum(costo_total) AS valor
               FROM inventario.movimientos WHERE ${E('empresa_id')} GROUP BY 1, 2, 3, 4
         ), acumulado AS (
             SELECT d.*, sum(cantidad) OVER w AS existencia, sum(valor) OVER w AS saldo
               FROM d WINDOW w AS (PARTITION BY producto_id, bodega_id ORDER BY fecha)
         )
         SELECT empresa_id, producto_id, bodega_id, to_char(fecha, 'YYYY-MM-DD') AS fecha,
                existencia::text, saldo::text
           FROM acumulado WHERE existencia < 0 OR saldo < 0 OR (existencia = 0 AND saldo <> 0)`,
    )
    await revisar(
        '24.existencia_negativa_en_orden_de_registro (lo mismo después de cada movimiento, en el orden del costo promedio)',
        `WITH acumulado AS (
             SELECT m.id, m.empresa_id, m.producto_id, m.bodega_id,
                    sum(m.cantidad) OVER w AS existencia, sum(m.costo_total) OVER w AS saldo
               FROM inventario.movimientos m WHERE ${E('m.empresa_id')}
             WINDOW w AS (PARTITION BY m.producto_id, m.bodega_id ORDER BY m.id)
         )
         SELECT id AS movimiento_id, empresa_id, producto_id, bodega_id, existencia::text, saldo::text
           FROM acumulado WHERE existencia < 0 OR saldo < 0 OR (existencia = 0 AND saldo <> 0)`,
    )
    await revisar(
        '24.movimiento_mal_formado (con costo y sin asiento salvo el traslado; traslado con asiento; costo_unitario = |costo| / |cantidad|; producto y bodega de su empresa)',
        `SELECT m.id, m.empresa_id, m.tipo, m.cantidad::text, m.costo_unitario::text, m.costo_total::text, m.asiento_id,
                p.empresa_id AS empresa_producto, b.empresa_id AS empresa_bodega
           FROM inventario.movimientos m
           JOIN inventario.productos p ON p.id = m.producto_id
           JOIN inventario.bodegas b ON b.id = m.bodega_id
          WHERE ${E('m.empresa_id')}
            AND ((m.tipo <> 'traslado' AND m.costo_total <> 0 AND m.asiento_id IS NULL)
                 OR (m.tipo = 'traslado' AND m.asiento_id IS NOT NULL)
                 OR m.costo_unitario <> round(abs(m.costo_total) / abs(m.cantidad), 6)
                 OR p.empresa_id <> m.empresa_id OR b.empresa_id <> m.empresa_id)`,
    )
    await revisar(
        '24.asiento_mueve_1114_distinto_del_kardex (§8.5: en cada asiento, 1.1.14 neto = Σ costo_total de los movimientos del kardex que lo citan; ningún asiento mueve 1.1.14 sin kardex)',
        `WITH l AS (
             SELECT a.id, a.empresa_id, a.origen_tipo, a.origen_id, sum(m.debe - m.haber) AS neto
               FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE (c.codigo = '${INVENTARIOS}' OR c.codigo LIKE '${INVENTARIOS}.%') AND ${E('a.empresa_id')}
              GROUP BY a.id
         ), k AS (
             SELECT asiento_id AS id, sum(costo_total) AS neto FROM inventario.movimientos
              WHERE asiento_id IS NOT NULL AND ${E('empresa_id')} GROUP BY 1
         )
         SELECT coalesce(l.id, k.id) AS asiento_id, l.empresa_id, l.origen_tipo, l.origen_id,
                coalesce(l.neto, 0)::text AS libro, coalesce(k.neto, 0)::text AS kardex
           FROM l FULL JOIN k ON k.id = l.id
          WHERE coalesce(l.neto, 0) <> coalesce(k.neto, 0)`,
    )
    await revisar(
        '24.asiento_propio_mal_ligado (consumo, ajuste, baja, saldo inicial y comodato: su asiento es origen inventario con origen_id = el movimiento, sin reverso; todo asiento inventario es de un movimiento de su empresa que lo cita; compras y devoluciones al proveedor: el original de su compra o NCRE, y el reverso el espejo del de su entrada)',
        `SELECT m.id AS movimiento_id, m.tipo, m.asiento_id, a.origen_tipo, a.origen_id, a.reversa_de
           FROM inventario.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
          WHERE ${E('m.empresa_id')}
            AND CASE
                    WHEN m.tipo IN ('consumo', 'ajuste', 'baja', 'saldo_inicial', 'ajuste_conteo',
                                    'asignacion_comodato', 'devolucion_comodato',
                                    -- fase C: venta y su reverso, premio y su reverso
                                    'venta', 'reverso_venta', 'premio', 'reverso_premio') THEN
                        a.origen_tipo <> 'inventario' OR a.origen_id <> m.id OR a.reversa_de IS NOT NULL
                        OR EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)
                    WHEN m.tipo IN ('entrada_compra', 'devolucion_proveedor') THEN
                        a.origen_tipo <> 'compra' OR m.origen_tipo IS DISTINCT FROM 'compra' OR a.origen_id <> m.origen_id
                        OR a.reversa_de IS NOT NULL
                    WHEN m.tipo = 'reverso_compra' THEN
                        a.origen_tipo <> 'compra' OR a.origen_id <> m.origen_id
                        OR a.reversa_de IS DISTINCT FROM (SELECT e.asiento_id FROM inventario.movimientos e WHERE e.id = m.reverso_de)
                    ELSE false
                END
         UNION ALL
         SELECT NULL, 'sin_movimiento', a.id, a.origen_tipo, a.origen_id, a.reversa_de
           FROM ledger.asientos a
          WHERE a.origen_tipo = 'inventario' AND ${E('a.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM inventario.movimientos m
                             WHERE m.id = a.origen_id AND m.asiento_id = a.id AND m.empresa_id = a.empresa_id)`,
    )
    await revisar(
        '24.asiento_propio_con_otra_contrapartida (consumo, venta y su reverso → una sola cuenta de gasto (la de costo del producto o 5.6.01 en la venta); premio y su reverso → 5.1.03; consumo, la cuenta_consumo del producto o 5.2.07, que puede haber cambiado después; baja y faltante → 5.6.02; sobrante → 4.2.04; saldo inicial → 2.9.01; asignación en comodato → la 1.2.01.NN de su activo; solo esa cuenta contra 1.1.14, por −costo_total. La devolución de comodato la revisa 15.baja_de_activo)',
        `WITH esperado AS (
             SELECT m.id, m.tipo, m.asiento_id, m.costo_total,
                    CASE
                        -- la del asiento si es de gasto (la del producto pudo cambiar después del consumo)
                        WHEN m.tipo IN ('consumo', 'venta', 'reverso_venta') THEN coalesce(
                            (SELECT min(c.codigo) FROM ledger.movimientos mm JOIN ledger.cuentas c ON c.id = mm.cuenta_id
                              WHERE mm.asiento_id = m.asiento_id AND c.tipo = 'gasto' AND c.imputable),
                            CASE WHEN m.tipo = 'consumo' THEN coalesce(p.cuenta_consumo, '${CUENTAS_GT.MATERIALES_INSTALACION}')
                                 ELSE coalesce(p.cuenta_costo, '${CUENTAS_GT.COSTO_EQUIPO_VENDIDO}') END)
                        WHEN m.tipo IN ('premio', 'reverso_premio') THEN '${CUENTAS_GT.PREMIOS_PROMOCIONES}'
                        WHEN m.tipo = 'baja' THEN '${CUENTAS_GT.MERMAS_INVENTARIO}'
                        WHEN m.tipo IN ('ajuste', 'ajuste_conteo') AND m.cantidad < 0 THEN '${CUENTAS_GT.MERMAS_INVENTARIO}'
                        WHEN m.tipo IN ('ajuste', 'ajuste_conteo') THEN '${CUENTAS_GT.SOBRANTES_INVENTARIO}'
                        WHEN m.tipo = 'saldo_inicial' THEN '${APERTURA}'
                        WHEN m.tipo = 'asignacion_comodato' THEN coalesce(
                            (SELECT min(c.codigo) FROM ledger.movimientos mm JOIN ledger.cuentas c ON c.id = mm.cuenta_id
                              WHERE mm.asiento_id = m.asiento_id AND c.codigo LIKE '${CUENTAS_GT.PROPIEDAD_PLANTA_EQUIPO}.%'),
                            '${CUENTAS_GT.PROPIEDAD_PLANTA_EQUIPO}')
                    END AS cuenta
               FROM inventario.movimientos m JOIN inventario.productos p ON p.id = m.producto_id
              WHERE m.asiento_id IS NOT NULL AND ${E('m.empresa_id')}
                AND m.tipo IN ('consumo', 'ajuste', 'baja', 'saldo_inicial', 'ajuste_conteo', 'asignacion_comodato',
                               'venta', 'reverso_venta', 'premio', 'reverso_premio')
         )
         SELECT x.id AS movimiento_id, x.tipo, x.asiento_id, x.cuenta AS esperada, x.costo_total::text,
                (SELECT string_agg(c.codigo || ' ' || (mm.debe - mm.haber)::text, ', ' ORDER BY mm.id)
                   FROM ledger.movimientos mm JOIN ledger.cuentas c ON c.id = mm.cuenta_id
                  WHERE mm.asiento_id = x.asiento_id AND c.codigo <> '${INVENTARIOS}') AS contrapartidas
           FROM esperado x
          WHERE EXISTS (SELECT 1 FROM ledger.movimientos mm JOIN ledger.cuentas c ON c.id = mm.cuenta_id
                         WHERE mm.asiento_id = x.asiento_id AND c.codigo NOT IN ('${INVENTARIOS}', x.cuenta))
             OR (SELECT coalesce(sum(mm.debe - mm.haber), 0) FROM ledger.movimientos mm JOIN ledger.cuentas c ON c.id = mm.cuenta_id
                  WHERE mm.asiento_id = x.asiento_id AND c.codigo = x.cuenta) <> -x.costo_total`,
    )
    await revisar(
        '24.compra_distinta_de_su_entrada (por compra, producto y bodega: Σ entradas = Σ cantidad de sus líneas de inventario, al costo base con crédito fiscal o base + IVA sin él; una NCRE, en negativo con devolucion_proveedor, fase B §6)',
        `WITH lineas AS (
             SELECT c.id AS compra_id, l.producto_id, l.bodega_id,
                    sum(CASE WHEN c.tipo_documento = 'NCRE' THEN -l.cantidad ELSE l.cantidad END) AS cantidad,
                    sum((CASE WHEN c.credito_fiscal THEN l.base ELSE l.base + l.iva END)
                        * CASE WHEN c.tipo_documento = 'NCRE' THEN -1 ELSE 1 END) AS costo
               FROM ledger.compras c JOIN ledger.compras_lineas l ON l.compra_id = c.id
              WHERE l.producto_id IS NOT NULL AND ${E('c.empresa_id')}
              GROUP BY 1, 2, 3
         ), entradas AS (
             SELECT origen_id AS compra_id, producto_id, bodega_id, sum(cantidad) AS cantidad, sum(costo_total) AS costo
               FROM inventario.movimientos
              WHERE tipo IN ('entrada_compra', 'devolucion_proveedor') AND ${E('empresa_id')}
              GROUP BY 1, 2, 3
         )
         SELECT coalesce(l.compra_id, e.compra_id) AS compra_id, coalesce(l.producto_id, e.producto_id) AS producto_id,
                coalesce(l.bodega_id, e.bodega_id) AS bodega_id, l.cantidad::text AS cantidad_lineas,
                e.cantidad::text AS cantidad_kardex, l.costo::text AS costo_lineas, e.costo::text AS costo_kardex
           FROM lineas l FULL JOIN entradas e
             ON e.compra_id = l.compra_id AND e.producto_id = l.producto_id AND e.bodega_id = l.bodega_id
          WHERE l.compra_id IS NULL OR e.compra_id IS NULL OR l.cantidad <> e.cantidad OR l.costo <> e.costo`,
    )
    await revisar(
        '24.compra_anulada_sin_reverso_de_su_entrada (anulada ⇔ cada entrada o devolución al proveedor tiene su reverso_compra espejo: mismo producto, bodega, unidad, −cantidad y −costo; un reverso siempre de una entrada o devolución)',
        `SELECT m.id AS entrada_id, m.origen_id AS compra_id, m.cantidad::text, m.costo_total::text,
                r.id AS reverso_id, r.cantidad::text AS cantidad_reverso, r.costo_total::text AS costo_reverso
           FROM inventario.movimientos m
           LEFT JOIN inventario.movimientos r ON r.reverso_de = m.id
          WHERE m.tipo IN ('entrada_compra', 'devolucion_proveedor') AND ${E('m.empresa_id')}
            AND (EXISTS (SELECT 1 FROM ledger.compras_anulaciones x WHERE x.compra_id = m.origen_id) <> (r.id IS NOT NULL)
                 OR (r.id IS NOT NULL AND (r.tipo <> 'reverso_compra' OR r.producto_id <> m.producto_id
                     OR r.bodega_id <> m.bodega_id OR r.cantidad <> -m.cantidad OR r.costo_total <> -m.costo_total
                     OR r.unidad_id IS DISTINCT FROM m.unidad_id
                     OR r.origen_id IS DISTINCT FROM m.origen_id)))
         UNION ALL
         SELECT r.reverso_de, r.origen_id, NULL, NULL, r.id, r.cantidad::text, r.costo_total::text
           FROM inventario.movimientos r LEFT JOIN inventario.movimientos m ON m.id = r.reverso_de
          WHERE r.tipo = 'reverso_compra' AND ${E('r.empresa_id')}
            AND (m.id IS NULL OR m.tipo NOT IN ('entrada_compra', 'devolucion_proveedor'))`,
    )
    await revisar(
        '24.traslado_mal_formado (por traslado_id, un par por unidad, o un solo par por cantidad: del mismo producto, empresa y fecha, de una bodega a otra, que suma cero en cantidad y costo)',
        `WITH t AS (
             SELECT traslado_id, coalesce(unidad_id, 0) AS unidad, count(*) AS movimientos, sum(cantidad) AS cantidad,
                    sum(costo_total) AS costo, count(DISTINCT bodega_id) AS bodegas,
                    count(DISTINCT producto_id) AS productos, count(DISTINCT fecha) AS fechas,
                    count(DISTINCT empresa_id) AS empresas,
                    min(bodega_id) FILTER (WHERE cantidad < 0) AS origen, min(bodega_id) FILTER (WHERE cantidad > 0) AS destino,
                    min(producto_id) AS producto_id, min(fecha) AS fecha
               FROM inventario.movimientos
              WHERE tipo = 'traslado' AND ${E('empresa_id')}
              GROUP BY 1, 2
         )
         SELECT traslado_id, unidad, movimientos::int, cantidad::text, costo::text, bodegas::int, productos::int, fechas::int
           FROM t
          WHERE movimientos <> 2 OR cantidad <> 0 OR costo <> 0 OR bodegas <> 2 OR productos <> 1 OR fechas <> 1 OR empresas <> 1
         UNION ALL
         SELECT traslado_id, NULL, count(*)::int, NULL, NULL, count(DISTINCT (origen, destino))::int,
                count(DISTINCT producto_id)::int, count(DISTINCT fecha)::int
           FROM t GROUP BY traslado_id
         HAVING count(DISTINCT (origen, destino)) <> 1 OR count(DISTINCT producto_id) <> 1 OR count(DISTINCT fecha) <> 1
             OR (count(*) > 1 AND bool_or(unidad = 0))`,
    )

    await revisar(
        '24.movimiento_de_serie_sin_unidad (un producto de serie se mueve de una unidad en una: ±1 con unidad_id; uno por cantidad, sin unidad)',
        `SELECT m.id, m.tipo, p.seguimiento, m.unidad_id, m.cantidad::text, u.producto_id AS producto_unidad
           FROM inventario.movimientos m JOIN inventario.productos p ON p.id = m.producto_id
           LEFT JOIN inventario.unidades u ON u.id = m.unidad_id
          WHERE ${E('m.empresa_id')}
            AND ((p.seguimiento = 'serie') <> (m.unidad_id IS NOT NULL)
                 OR (m.unidad_id IS NOT NULL AND (abs(m.cantidad) <> 1 OR u.producto_id <> m.producto_id OR u.empresa_id <> m.empresa_id)))`,
    )
    await revisar(
        '24.unidad_distinta_de_su_kardex (en bodega, disponible o en reparación: Σ cantidad de sus movimientos = 1 en su bodega y Σ costo = su costo; fuera de bodega: Σ cantidad = 0 y Σ costo = 0)',
        `WITH k AS (
             SELECT m.unidad_id, sum(m.cantidad) AS cantidad, sum(m.costo_total) AS costo,
                    sum(m.cantidad) FILTER (WHERE m.bodega_id = u.bodega_id) AS en_su_bodega
               FROM inventario.movimientos m JOIN inventario.unidades u ON u.id = m.unidad_id
              WHERE m.unidad_id IS NOT NULL AND ${E('m.empresa_id')}
              GROUP BY m.unidad_id
         )
         SELECT u.id AS unidad_id, u.estado, u.bodega_id, u.costo::text, k.cantidad::text, k.costo::text AS costo_kardex,
                k.en_su_bodega::text
           FROM inventario.unidades u LEFT JOIN k ON k.unidad_id = u.id
          WHERE ${E('u.empresa_id')}
            AND CASE WHEN u.estado IN ('disponible', 'en_reparacion')
                     THEN coalesce(k.cantidad, 0) <> 1 OR coalesce(k.en_su_bodega, 0) <> 1 OR coalesce(k.costo, 0) <> u.costo
                     ELSE coalesce(k.cantidad, 0) <> 0 OR coalesce(k.costo, 0) <> 0 END`,
    )
    await revisar(
        '24.saldo_de_serie_distinto_de_sus_unidades (producto de serie: saldos = número y Σ costo de sus unidades disponibles o en reparación en la bodega)',
        `WITH u AS (
             SELECT producto_id, bodega_id, count(*) AS cantidad, sum(costo) AS valor
               FROM inventario.unidades
              WHERE estado IN ('disponible', 'en_reparacion') AND ${E('empresa_id')}
              GROUP BY 1, 2
         ), s AS (
             SELECT s.* FROM inventario.saldos s JOIN inventario.productos p ON p.id = s.producto_id
              WHERE p.seguimiento = 'serie' AND ${E('s.empresa_id')}
         )
         SELECT coalesce(u.producto_id, s.producto_id) AS producto_id, coalesce(u.bodega_id, s.bodega_id) AS bodega_id,
                u.cantidad::text AS unidades, s.cantidad::text AS saldo, u.valor::text AS costo_unidades, s.valor::text AS valor_saldo
           FROM u FULL JOIN s ON s.producto_id = u.producto_id AND s.bodega_id = u.bodega_id
          WHERE coalesce(u.cantidad, 0) <> coalesce(s.cantidad, 0) OR coalesce(u.valor, 0) <> coalesce(s.valor, 0)`,
    )
    await revisar(
        '24.comodato_sin_su_activo (§8.3: cada unidad en comodato o por recuperar tiene su activo vigente, de su empresa, con unidad_id = ella y costo = el de la unidad; cada activo de una unidad sin baja la tiene en uno de esos dos estados con activo_id = él; una unidad dada de baja después de un comodato, con la baja de su activo)',
        `SELECT u.id AS unidad_id, u.estado, u.activo_id, ac.id AS activo, ac.unidad_id AS unidad_del_activo,
                u.costo::text, ac.costo::text AS costo_activo, (b.id IS NOT NULL) AS activo_con_baja
           FROM inventario.unidades u
           LEFT JOIN ledger.activos ac ON ac.id = u.activo_id
           LEFT JOIN ledger.activos_bajas b ON b.activo_id = ac.id
          WHERE ${E('u.empresa_id')} AND u.estado IN ('en_comodato', 'por_recuperar')
            AND (ac.id IS NULL OR ac.unidad_id IS DISTINCT FROM u.id OR ac.costo <> u.costo OR b.id IS NOT NULL
                 OR ac.empresa_id <> u.empresa_id)
         UNION ALL
         SELECT u.id, u.estado, u.activo_id, ac.id, ac.unidad_id, u.costo::text, ac.costo::text, false
           FROM ledger.activos ac JOIN inventario.unidades u ON u.id = ac.unidad_id
          WHERE ${E('ac.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM ledger.activos_bajas b WHERE b.activo_id = ac.id)
            AND (u.estado NOT IN ('en_comodato', 'por_recuperar') OR u.activo_id IS DISTINCT FROM ac.id)
         UNION ALL
         SELECT u.id, u.estado, NULL, NULL, NULL, u.costo::text, NULL, NULL
           FROM inventario.unidades u
          WHERE ${E('u.empresa_id')} AND u.estado = 'dada_de_baja'
            AND EXISTS (SELECT 1 FROM ledger.activos ac WHERE ac.unidad_id = u.id
                         AND NOT EXISTS (SELECT 1 FROM ledger.activos_bajas b WHERE b.activo_id = ac.id))`,
    )
    await revisar(
        '24.comodato_mal_ligado (cada activo de una unidad nace con la asignación de esa unidad, k-ésima con k-ésima: su fecha de alta, costo = −costo_total y el servicio; cada devolución de comodato es la baja devolucion_comodato de su activo, con el mismo asiento, fecha y valor en libros)',
        `WITH act AS (
             SELECT ac.*, row_number() OVER (PARTITION BY ac.unidad_id ORDER BY ac.id) AS k
               FROM ledger.activos ac WHERE ac.unidad_id IS NOT NULL AND ${E('ac.empresa_id')}
         ), asig AS (
             SELECT m.*, row_number() OVER (PARTITION BY m.unidad_id ORDER BY m.id) AS k
               FROM inventario.movimientos m WHERE m.tipo = 'asignacion_comodato' AND ${E('m.empresa_id')}
         ), dev AS (
             SELECT m.*, row_number() OVER (PARTITION BY m.unidad_id ORDER BY m.id) AS k
               FROM inventario.movimientos m WHERE m.tipo = 'devolucion_comodato' AND ${E('m.empresa_id')}
         ), bajas AS (
             SELECT b.*, act.unidad_id, act.k FROM ledger.activos_bajas b JOIN act ON act.id = b.activo_id
              WHERE b.tipo = 'devolucion_comodato'
         )
         SELECT 'alta' AS que, act.unidad_id, act.k, act.id AS activo_id, asig.id AS movimiento_id,
                to_char(act.fecha_alta, 'YYYY-MM-DD') AS fecha_activo, to_char(asig.fecha, 'YYYY-MM-DD') AS fecha_movimiento,
                act.costo::text, asig.costo_total::text
           FROM act FULL JOIN asig ON asig.unidad_id = act.unidad_id AND asig.k = act.k
          WHERE act.id IS NULL OR asig.id IS NULL OR act.fecha_alta <> asig.fecha OR act.costo <> -asig.costo_total
             OR act.depreciacion_inicial <> 0
         UNION ALL
         SELECT 'devolucion', coalesce(b.unidad_id, dev.unidad_id), coalesce(b.k, dev.k), b.activo_id, dev.id,
                to_char(b.fecha, 'YYYY-MM-DD'), to_char(dev.fecha, 'YYYY-MM-DD'), b.valor_libros::text, dev.costo_total::text
           FROM bajas b FULL JOIN dev ON dev.unidad_id = b.unidad_id AND dev.k = b.k
          WHERE b.id IS NULL OR dev.id IS NULL OR b.asiento_id IS DISTINCT FROM dev.asiento_id OR b.fecha <> dev.fecha
             OR b.valor_libros <> dev.costo_total OR b.precio_venta <> 0`,
    )

    await revisar(
        '24.venta_distinta_de_su_factura (fase C: cada línea de cargo único con producto vendió del kardex su cantidad, de su producto, bodega y unidad y de su empresa; anulada, o acreditada por completo (la línea o la factura entera con notas vigentes), lo reingresó; cada movimiento de venta es de una línea con producto)',
        `WITH l AS (
             SELECT l.id, l.factura_id, l.producto_id, l.bodega_id, l.unidad_id, l.cantidad, l.total AS total_linea,
                    f.empresa_id, f.estado, f.total,
                    l.total - abs(coalesce(l.descuento, 0)) AS neto,
                    (SELECT coalesce(sum(nl.monto), 0) FROM billing.notas_credito_lineas nl
                       JOIN billing.notas_credito nn ON nn.id = nl.nota_id
                      WHERE nl.linea_id = l.id AND NOT ${anulada('nn')}) AS acreditado,
                    (SELECT coalesce(sum(n.monto), 0) FROM billing.notas_credito n
                      WHERE n.factura_id = f.id AND NOT ${anulada('n')}) AS notas
               FROM billing.facturas_lineas l JOIN billing.facturas f ON f.id = l.factura_id
              WHERE l.producto_id IS NOT NULL AND ${E('f.empresa_id')}
         ), k AS (
             SELECT m.factura_linea_id, -sum(m.cantidad) AS vendido,
                    bool_or(m.producto_id <> l.producto_id OR m.bodega_id <> l.bodega_id
                            OR m.unidad_id IS DISTINCT FROM l.unidad_id OR m.empresa_id <> l.empresa_id) AS ajeno
               FROM inventario.movimientos m JOIN l ON l.id = m.factura_linea_id
              WHERE m.tipo IN ('venta', 'reverso_venta')
              GROUP BY 1
         )
         SELECT l.id AS linea_id, l.factura_id, l.estado, l.cantidad::text, coalesce(k.vendido, 0)::text AS vendido,
                l.acreditado::text, l.neto::text, l.notas::text, l.total::text, k.ajeno
           FROM l LEFT JOIN k ON k.factura_linea_id = l.id
          WHERE coalesce(k.ajeno, false)
             OR coalesce(k.vendido, 0) <> CASE WHEN l.estado = 'anulada' OR l.notas >= l.total OR l.acreditado >= l.neto
                                               THEN 0 ELSE l.cantidad END
         UNION ALL
         SELECT NULL, m.origen_id, m.tipo, m.cantidad::text, NULL, NULL, NULL, NULL, NULL, NULL
           FROM inventario.movimientos m
          WHERE m.tipo IN ('venta', 'reverso_venta') AND ${E('m.empresa_id')}
            AND (m.factura_linea_id IS NULL OR m.origen_tipo NOT IN ('factura', 'nota_credito')
                 OR NOT EXISTS (SELECT 1 FROM billing.facturas_lineas fl WHERE fl.id = m.factura_linea_id AND fl.producto_id IS NOT NULL))`,
    )
    await revisar(
        '24.premio_del_kardex_mal_ligado (fase C: cada salida premio cita a su ganador (sorteo_ganador) de la misma empresa; vigente ⇔ el ganador entregado la guarda en movimiento_inventario_id; su reverso, uno solo y espejo)',
        `SELECT m.id AS movimiento_id, m.tipo, m.origen_tipo, m.origen_id, g.id AS ganador_id, g.estado,
                g.movimiento_inventario_id, (r.id IS NOT NULL) AS revertido
           FROM inventario.movimientos m
           LEFT JOIN lealtad.sorteos_ganadores g ON m.origen_tipo = 'sorteo_ganador' AND g.id = m.origen_id
           LEFT JOIN lealtad.sorteos s ON s.id = g.sorteo_id
           LEFT JOIN inventario.movimientos r ON r.reverso_de = m.id AND r.tipo = 'reverso_premio'
          WHERE m.tipo = 'premio' AND ${E('m.empresa_id')}
            AND (g.id IS NULL OR s.empresa_id <> m.empresa_id
                 OR (r.id IS NULL) <> (g.estado = 'entregado' AND g.movimiento_inventario_id IS NOT DISTINCT FROM m.id)
                 OR (r.id IS NOT NULL AND (r.cantidad <> -m.cantidad OR r.costo_total <> -m.costo_total
                     OR r.bodega_id <> m.bodega_id OR r.unidad_id IS DISTINCT FROM m.unidad_id)))
         UNION ALL
         SELECT g.movimiento_inventario_id, m.tipo, NULL, NULL, g.id, g.estado, g.movimiento_inventario_id, NULL
           FROM lealtad.sorteos_ganadores g JOIN lealtad.sorteos s ON s.id = g.sorteo_id
           LEFT JOIN inventario.movimientos m ON m.id = g.movimiento_inventario_id
          WHERE ${E('s.empresa_id')} AND g.movimiento_inventario_id IS NOT NULL
            AND (m.id IS NULL OR m.tipo <> 'premio' OR g.estado <> 'entregado' OR m.origen_id <> g.id)
         UNION ALL
         SELECT r.id, r.tipo, r.origen_tipo, r.origen_id, NULL, NULL, NULL, NULL
           FROM inventario.movimientos r LEFT JOIN inventario.movimientos m ON m.id = r.reverso_de
          WHERE r.tipo = 'reverso_premio' AND ${E('r.empresa_id')} AND (m.id IS NULL OR m.tipo <> 'premio')`,
    )

    /*
    | 25 · Inventario, fase D (`contratos/inventario.md` D.8; rama a3/inventario-v2). Los checks D.8 a–e
    | que propuso A3, revisados por el auditor. D.8.a (cada `traslado_id` suma 0 y sin asiento) ya lo
    | cubren 24.traslado_mal_formado y 24.movimiento_mal_formado; aquí van b–e reforzados: cada orden
    | contra su kardex por línea y bodega (no solo el total de la bodega de tránsito), las unidades en los
    | dos sentidos, la bodega de tránsito que solo mueven las órdenes y los borradores de compra. Las
    | tablas son de la fase D: en una base sin ellas, estos checks no corren.
    */
    const [faseD] = await filas(
        `SELECT to_regclass('inventario.ordenes_traslado') IS NOT NULL AND to_regclass('inventario.compras_borradores') IS NOT NULL AS existe`,
    )
    if (faseD?.existe) {
        await revisar(
            '25.orden_de_traslado_mal_formada (origen y destino de su empresa y que no son de tránsito; su bodega de tránsito, la de su empresa; recibida ⇔ cada línea con cantidad y costo recibidos; en tránsito o cancelada, sin ellos; el costo recibido de una línea por cantidad es su parte redondeada del costo enviado)',
            `SELECT o.id AS orden_id, o.empresa_id, o.estado, l.id AS linea_id, bo.tipo AS origen_tipo, bd.tipo AS destino_tipo,
                    bt.tipo AS transito_tipo, l.cantidad::text, l.costo_total::text, l.cantidad_recibida::text, l.costo_recibido::text
               FROM inventario.ordenes_traslado o
               JOIN inventario.bodegas bo ON bo.id = o.bodega_origen_id
               JOIN inventario.bodegas bd ON bd.id = o.bodega_destino_id
               JOIN inventario.bodegas bt ON bt.id = o.bodega_transito_id
               LEFT JOIN inventario.ordenes_traslado_lineas l ON l.orden_id = o.id
              WHERE ${E('o.empresa_id')}
                AND (l.id IS NULL OR bo.empresa_id <> o.empresa_id OR bd.empresa_id <> o.empresa_id OR bt.empresa_id <> o.empresa_id
                     OR bo.tipo = 'transito' OR bd.tipo = 'transito' OR bt.tipo <> 'transito'
                     OR NOT EXISTS (SELECT 1 FROM inventario.productos p WHERE p.id = l.producto_id AND p.empresa_id = o.empresa_id)
                     OR (l.cantidad_recibida IS NOT NULL) <> (o.estado IN ('recibida', 'recibida_con_diferencias'))
                     OR (o.estado = 'recibida' AND (l.cantidad_recibida <> l.cantidad OR l.costo_recibido <> l.costo_total))
                     OR (o.estado = 'recibida_con_diferencias' AND NOT EXISTS (
                            SELECT 1 FROM inventario.ordenes_traslado_lineas x
                             WHERE x.orden_id = o.id AND x.cantidad_recibida < x.cantidad))
                     OR (l.cantidad_recibida IS NOT NULL AND l.cantidad_recibida <> l.cantidad
                         AND NOT EXISTS (SELECT 1 FROM inventario.ordenes_traslado_unidades u WHERE u.linea_id = l.id)
                         AND l.costo_recibido <> round(l.cantidad_recibida * l.costo_total / l.cantidad, 2)))`,
        )
        await revisar(
            '25.orden_de_traslado_distinta_de_su_kardex (D.8.b por línea: Σ kardex de la orden por producto y bodega = en tránsito: origen −enviado y tránsito +enviado; recibida: origen −recibido y destino +recibido (el faltante volvió al origen); cancelada: todo en 0; en cantidad y en costo)',
            `WITH l AS (
                 SELECT o.id AS orden_id, o.estado, o.bodega_origen_id, o.bodega_destino_id, o.bodega_transito_id,
                        l.producto_id, l.cantidad, l.costo_total,
                        coalesce(l.cantidad_recibida, 0) AS cr, coalesce(l.costo_recibido, 0) AS vr
                   FROM inventario.ordenes_traslado o JOIN inventario.ordenes_traslado_lineas l ON l.orden_id = o.id
                  WHERE ${E('o.empresa_id')}
             ), esperado AS (
                 SELECT orden_id, producto_id, bodega_origen_id AS bodega_id, 'origen' AS papel,
                        CASE estado WHEN 'en_transito' THEN -cantidad WHEN 'cancelada' THEN 0 ELSE -cr END AS cantidad,
                        CASE estado WHEN 'en_transito' THEN -costo_total WHEN 'cancelada' THEN 0 ELSE -vr END AS costo
                   FROM l
                 UNION ALL
                 SELECT orden_id, producto_id, bodega_destino_id, 'destino',
                        CASE WHEN estado IN ('recibida', 'recibida_con_diferencias') THEN cr ELSE 0 END,
                        CASE WHEN estado IN ('recibida', 'recibida_con_diferencias') THEN vr ELSE 0 END
                   FROM l
                 UNION ALL
                 SELECT orden_id, producto_id, bodega_transito_id, 'transito',
                        CASE WHEN estado = 'en_transito' THEN cantidad ELSE 0 END,
                        CASE WHEN estado = 'en_transito' THEN costo_total ELSE 0 END
                   FROM l
             ), k AS (
                 SELECT m.origen_id AS orden_id, m.producto_id, m.bodega_id, sum(m.cantidad) AS cantidad, sum(m.costo_total) AS costo
                   FROM inventario.movimientos m
                  WHERE m.origen_tipo = 'orden_traslado' AND ${E('m.empresa_id')}
                  GROUP BY 1, 2, 3
             )
             SELECT coalesce(e.orden_id, k.orden_id) AS orden_id, coalesce(e.producto_id, k.producto_id) AS producto_id,
                    coalesce(e.bodega_id, k.bodega_id) AS bodega_id, e.papel,
                    e.cantidad::text AS esperado, k.cantidad::text AS kardex, e.costo::text AS costo_esperado, k.costo::text AS costo_kardex
               FROM esperado e FULL JOIN k ON k.orden_id = e.orden_id AND k.producto_id = e.producto_id AND k.bodega_id = e.bodega_id
              WHERE coalesce(e.cantidad, 0) <> coalesce(k.cantidad, 0) OR coalesce(e.costo, 0) <> coalesce(k.costo, 0)
                 OR (e.orden_id IS NULL AND k.orden_id IS NOT NULL)`,
        )
        await revisar(
            '25.transito_distinto_de_sus_ordenes (D.8.b por empresa y producto: saldo de la bodega de tránsito = Σ líneas de órdenes en tránsito, en cantidad y en valor; en 0 sin órdenes en tránsito)',
            `WITH s AS (
                 SELECT s.empresa_id, s.producto_id, sum(s.cantidad) AS cantidad, sum(s.valor) AS valor
                   FROM inventario.saldos s JOIN inventario.bodegas b ON b.id = s.bodega_id
                  WHERE b.tipo = 'transito' AND ${E('s.empresa_id')}
                  GROUP BY 1, 2
             ), l AS (
                 SELECT o.empresa_id, l.producto_id, sum(l.cantidad) AS cantidad, sum(l.costo_total) AS valor
                   FROM inventario.ordenes_traslado o JOIN inventario.ordenes_traslado_lineas l ON l.orden_id = o.id
                  WHERE o.estado = 'en_transito' AND ${E('o.empresa_id')}
                  GROUP BY 1, 2
             )
             SELECT coalesce(s.empresa_id, l.empresa_id) AS empresa_id, coalesce(s.producto_id, l.producto_id) AS producto_id,
                    s.cantidad::text AS saldo, l.cantidad::text AS lineas, s.valor::text AS valor, l.valor::text AS valor_lineas
               FROM s FULL JOIN l ON l.empresa_id = s.empresa_id AND l.producto_id = s.producto_id
              WHERE coalesce(s.cantidad, 0) <> coalesce(l.cantidad, 0) OR coalesce(s.valor, 0) <> coalesce(l.valor, 0)`,
        )
        await revisar(
            '25.unidad_de_orden_mal_ligada (D.8.c en los dos sentidos: una unidad en la bodega de tránsito viaja en una línea de una orden en tránsito de su empresa, y cada unidad de una orden en tránsito está en esa bodega, disponible o en reparación; la línea de serie tiene tantas unidades como su cantidad y su costo es su Σ; recibida: Σ recibidas = cantidad y costo recibidos; en tránsito o cancelada, sin marcar)',
            `SELECT u.id AS unidad_id, u.bodega_id, u.estado, NULL::bigint AS orden_id, NULL AS detalle
               FROM inventario.unidades u JOIN inventario.bodegas b ON b.id = u.bodega_id
              WHERE b.tipo = 'transito' AND ${E('u.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM inventario.ordenes_traslado_unidades x
                                  JOIN inventario.ordenes_traslado_lineas l ON l.id = x.linea_id
                                  JOIN inventario.ordenes_traslado o ON o.id = l.orden_id
                                 WHERE x.unidad_id = u.id AND o.estado = 'en_transito' AND x.recibida IS NULL
                                   AND o.bodega_transito_id = u.bodega_id AND o.empresa_id = u.empresa_id)
             UNION ALL
             SELECT u.id, u.bodega_id, u.estado, o.id, 'en_transito'
               FROM inventario.ordenes_traslado o
               JOIN inventario.ordenes_traslado_lineas l ON l.orden_id = o.id
               JOIN inventario.ordenes_traslado_unidades x ON x.linea_id = l.id
               JOIN inventario.unidades u ON u.id = x.unidad_id
              WHERE o.estado = 'en_transito' AND ${E('o.empresa_id')}
                AND (u.bodega_id IS DISTINCT FROM o.bodega_transito_id OR u.estado NOT IN ('disponible', 'en_reparacion')
                     OR x.recibida IS NOT NULL OR u.producto_id <> l.producto_id)
             UNION ALL
             SELECT NULL, NULL, NULL, o.id, 'linea ' || l.id || ': ' || count(x.id) || ' unidades, Σ ' || coalesce(sum(x.costo), 0)
                    || ', recibidas ' || count(x.id) FILTER (WHERE x.recibida)
               FROM inventario.ordenes_traslado o
               JOIN inventario.ordenes_traslado_lineas l ON l.orden_id = o.id
               JOIN inventario.productos p ON p.id = l.producto_id
               LEFT JOIN inventario.ordenes_traslado_unidades x ON x.linea_id = l.id
              WHERE ${E('o.empresa_id')}
              GROUP BY o.id, o.estado, l.id, l.cantidad, l.costo_total, l.cantidad_recibida, l.costo_recibido, p.seguimiento
             HAVING (p.seguimiento = 'serie') <> (count(x.id) > 0)
                 OR (count(x.id) > 0 AND (count(x.id) <> l.cantidad OR coalesce(sum(x.costo), 0) <> l.costo_total
                     OR (o.estado IN ('recibida', 'recibida_con_diferencias')
                         AND (bool_or(x.recibida IS NULL) OR count(x.id) FILTER (WHERE x.recibida) <> l.cantidad_recibida
                              OR coalesce(sum(x.costo) FILTER (WHERE x.recibida), 0) <> l.costo_recibido))
                     OR (o.estado IN ('en_transito', 'cancelada') AND bool_or(x.recibida IS NOT NULL))))`,
        )
        await revisar(
            '25.movimiento_de_orden_ajeno (D.8.d: cada movimiento con origen orden_traslado es un traslado sin asiento que cita una orden de su empresa, de un producto de sus líneas y en su origen, destino o tránsito; y la bodega de tránsito solo la mueven las órdenes)',
            `SELECT m.id AS movimiento_id, m.tipo, m.origen_tipo, m.origen_id, m.bodega_id, m.producto_id, m.empresa_id
               FROM inventario.movimientos m
               LEFT JOIN inventario.ordenes_traslado o ON o.id = m.origen_id
              WHERE m.origen_tipo = 'orden_traslado' AND ${E('m.empresa_id')}
                AND (o.id IS NULL OR o.empresa_id <> m.empresa_id OR m.tipo <> 'traslado' OR m.asiento_id IS NOT NULL
                     OR m.traslado_id IS NULL
                     OR m.bodega_id NOT IN (o.bodega_origen_id, o.bodega_destino_id, o.bodega_transito_id)
                     OR NOT EXISTS (SELECT 1 FROM inventario.ordenes_traslado_lineas l
                                     WHERE l.orden_id = o.id AND l.producto_id = m.producto_id))
             UNION ALL
             SELECT m.id, m.tipo, m.origen_tipo, m.origen_id, m.bodega_id, m.producto_id, m.empresa_id
               FROM inventario.movimientos m JOIN inventario.bodegas b ON b.id = m.bodega_id
              WHERE b.tipo = 'transito' AND ${E('m.empresa_id')} AND m.origen_tipo IS DISTINCT FROM 'orden_traslado'`,
        )
        await revisar(
            '25.borrador_de_compra_mal_ligado (D.8.e: confirmado ⇔ compra de su empresa, una compra por borrador, con su serie y su número)',
            `SELECT b.id AS borrador_id, b.empresa_id, b.estado, b.compra_id, c.empresa_id AS empresa_compra,
                    b.serie, c.serie AS serie_compra, b.numero, c.numero AS numero_compra
               FROM inventario.compras_borradores b
               LEFT JOIN ledger.compras c ON c.id = b.compra_id
              WHERE ${E('b.empresa_id')}
                AND ((b.estado = 'confirmado') <> (c.id IS NOT NULL)
                     OR (c.id IS NOT NULL AND (c.empresa_id <> b.empresa_id
                         OR upper(coalesce(c.serie, '')) <> upper(coalesce(b.serie, ''))
                         OR upper(c.numero) <> upper(coalesce(b.numero, ''))))
                     OR EXISTS (SELECT 1 FROM inventario.compras_borradores x WHERE x.compra_id = b.compra_id AND x.id <> b.id))`,
        )
        await revisar(
            '25.compra_de_borrador_con_otro_emisor (hallazgo H74: la compra confirmada desde un borrador es del proveedor cuyo NIT emitió la factura, sin distinguir guiones ni mayúsculas)',
            `SELECT b.id AS borrador_id, b.empresa_id, b.emisor_nit, p.nit AS nit_proveedor, c.id AS compra_id
               FROM inventario.compras_borradores b
               JOIN ledger.compras c ON c.id = b.compra_id
               JOIN ledger.proveedores p ON p.id = c.proveedor_id
              WHERE ${E('b.empresa_id')}
                AND upper(regexp_replace(p.nit, '[\\s-]', '', 'g')) <> upper(regexp_replace(coalesce(b.emisor_nit, ''), '[\\s-]', '', 'g'))`,
        )
        await revisar(
            '25.compra_con_autorizacion_repetida (hallazgo H74: una autorización FEL (UUID) es de un solo documento; dos compras vigentes de la empresa con la misma son la misma factura registrada dos veces)',
            `SELECT c.empresa_id, upper(btrim(c.autorizacion)) AS autorizacion, array_agg(c.id ORDER BY c.id) AS compras
               FROM ledger.compras c
              WHERE c.autorizacion IS NOT NULL AND btrim(c.autorizacion) <> '' AND NOT ${compraAnulada('c')}
                AND ${E('c.empresa_id')}
              GROUP BY 1, 2
             HAVING count(*) > 1`,
        )
        await revisar(
            '25.compra_de_borrador_distinta_de_la_factura (hallazgo H75: la compra de un borrador está en la moneda del libro (GTQ) y su total es el de la factura leída: Σ líneas = totales.total)',
            `SELECT b.id AS borrador_id, b.datos->>'moneda' AS moneda, b.datos->'totales'->>'total' AS total_factura,
                    c.total::text AS total_compra
               FROM inventario.compras_borradores b JOIN ledger.compras c ON c.id = b.compra_id
              WHERE ${E('b.empresa_id')}
                AND (upper(coalesce(b.datos->>'moneda', 'GTQ')) <> 'GTQ'
                     OR (b.datos->'totales'->>'total') IS NULL
                     OR (b.datos->'totales'->>'total')::numeric <> c.total)`,
        )
        await revisar(
            '25.saldo_inicial_despues_del_cierre_de_apertura (hallazgo H76: un saldo inicial del kardex (1.1.14 / 2.9.01) es la existencia con la que la empresa empezó; después de cerrar la apertura (2.9.01 trasladado a patrimonio) ya no entra: lo comprado va por una compra)',
            `SELECT m.id AS movimiento_id, m.empresa_id, to_char(m.fecha, 'YYYY-MM-DD') AS fecha, m.costo_total::text,
                    a.id AS cierre_apertura, to_char(a.fecha, 'YYYY-MM-DD') AS fecha_cierre
               FROM inventario.movimientos m
               JOIN ledger.asientos a ON a.empresa_id = m.empresa_id AND a.origen_tipo = 'ajuste' AND a.origen_id IS NULL
                AND a.reversa_de IS NULL AND a.created_at < m.created_at
                AND NOT EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id)
                AND (SELECT count(*) FROM ledger.movimientos x WHERE x.asiento_id = a.id) = 2
                AND EXISTS (SELECT 1 FROM ledger.movimientos x JOIN ledger.cuentas c ON c.id = x.cuenta_id
                             WHERE x.asiento_id = a.id AND c.codigo = '${APERTURA}')
                AND EXISTS (SELECT 1 FROM ledger.movimientos x JOIN ledger.cuentas c ON c.id = x.cuenta_id
                             WHERE x.asiento_id = a.id AND c.codigo IN ('${CUENTAS_GT.UTILIDADES_ACUMULADAS}', '${CUENTAS_GT.CAPITAL_SOCIAL}'))
              WHERE m.tipo = 'saldo_inicial' AND ${E('m.empresa_id')}`,
        )
        await revisar(
            '25.cobro_por_modalidad_mal_formado (D.3: la factura de un consumo consumible_cobro es un cargo único cuyas líneas venden todas del kardex, una por producto, con la orden de Iris de la factura en cada venta)',
            `SELECT f.id AS factura_id, f.empresa_id, l.id AS linea_id, l.producto_id, m.id AS movimiento_id,
                    f.origen_externo_id, m.origen_externo_id AS origen_venta
               FROM billing.facturas f
               JOIN billing.facturas_lineas l ON l.factura_id = f.id AND l.tipo <> 'descuento'
               LEFT JOIN inventario.movimientos m ON m.factura_linea_id = l.id AND m.tipo = 'venta'
              WHERE f.reglas_snapshot->>'cobro_por_modalidad' = 'true' AND ${E('f.empresa_id')}
                AND (l.producto_id IS NULL OR m.id IS NULL OR (f.reglas_snapshot->>'cargo_unico') IS DISTINCT FROM 'true'
                     OR m.origen_externo_id IS DISTINCT FROM f.origen_externo_id)`,
        )
    }

    /*
    | 26 · Comprobantes y reconexión temporal (contrato Iris 0.6.0 §7.2–§7.4; rama a3/iris-060). Un
    | comprobante no mueve el libro: solo su aprobación, por `RegistrarPago`, deja un pago (uno por
    | comprobante, con sus mismos datos y su empresa). La reconexión temporal es una promesa de tipo
    | `reconexion_temporal` ligada a un comprobante del mismo cliente, empresa y servicio, que cubre
    | facturas del servicio por su monto, y nunca sigue activa con el comprobante rechazado.
    */
    const [conReconexion] = await filas(
        `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_schema = 'billing' AND table_name = 'promesas' AND column_name = 'tipo') AS existe`,
    )
    if (conReconexion?.existe) {
        await revisar(
            '26.comprobante_aprobado_sin_su_pago (el aprobado es un pago de RegistrarPago con su monto, método, referencia, cuenta, cliente y empresa)',
            `SELECT k.id AS comprobante_id, k.empresa_id, k.monto::text, k.pago_id, p.monto::text AS monto_pago,
                    p.empresa_id AS empresa_pago, p.cliente_id AS cliente_pago
               FROM billing.comprobantes k LEFT JOIN billing.pagos p ON p.id = k.pago_id
              WHERE k.estado = 'aprobado' AND ${E('k.empresa_id')} AND ${C('k.cliente_id')}
                AND (p.id IS NULL OR p.monto <> k.monto OR p.empresa_id <> k.empresa_id OR p.cliente_id <> k.cliente_id
                     OR p.metodo <> k.metodo OR p.referencia IS DISTINCT FROM k.referencia
                     OR p.cuenta_bancaria_id IS DISTINCT FROM k.cuenta_bancaria_id)`,
        )
        await revisar(
            '26.comprobante_sin_aprobar_con_pago (pendiente o rechazado: ni pago ni asiento)',
            `SELECT k.id AS comprobante_id, k.estado, k.pago_id
               FROM billing.comprobantes k
              WHERE k.estado <> 'aprobado' AND k.pago_id IS NOT NULL AND ${E('k.empresa_id')} AND ${C('k.cliente_id')}`,
        )
        await revisar(
            '26.pago_de_varios_comprobantes (un depósito, un pago)',
            `SELECT k.pago_id, array_agg(k.id ORDER BY k.id) AS comprobantes
               FROM billing.comprobantes k
              WHERE k.pago_id IS NOT NULL AND ${E('k.empresa_id')}
              GROUP BY k.pago_id HAVING count(*) > 1`,
        )
        await revisar(
            '26.comprobante_de_otra_empresa_que_su_cuenta (la empresa del comprobante es la de la cuenta bancaria de destino)',
            `SELECT k.id AS comprobante_id, k.empresa_id, cb.empresa_id AS empresa_cuenta
               FROM billing.comprobantes k JOIN billing.cuentas_bancarias cb ON cb.id = k.cuenta_bancaria_id
              WHERE k.empresa_id <> cb.empresa_id AND ${E('k.empresa_id')}`,
        )
        await revisar(
            '26.reconexion_mal_ligada (mismo cliente, empresa y servicio que su comprobante; regla facturas; canal ia u operador)',
            `SELECT p.id AS promesa_id, p.empresa_id, p.cliente_id, p.servicio_id, p.canal, p.regla_cumplimiento,
                    k.id AS comprobante_id, k.empresa_id AS empresa_comprobante, k.cliente_id AS cliente_comprobante,
                    k.servicio_id AS servicio_comprobante, s.empresa_id AS empresa_servicio
               FROM billing.promesas p
               JOIN billing.comprobantes k ON k.id = p.comprobante_id
               JOIN core.servicios s ON s.id = p.servicio_id
              WHERE p.tipo = 'reconexion_temporal' AND ${E('p.empresa_id')} AND ${C('p.cliente_id')}
                AND (k.cliente_id <> p.cliente_id OR k.empresa_id <> p.empresa_id OR s.cliente_id <> p.cliente_id
                     OR (k.servicio_id IS NOT NULL AND k.servicio_id <> p.servicio_id)
                     OR p.regla_cumplimiento <> 'facturas' OR p.canal NOT IN ('ia', 'operador'))`,
        )
        await revisar(
            '26.reconexion_activa_con_comprobante_rechazado (rechazar el comprobante cancela su reconexión en la misma transacción)',
            `SELECT p.id AS promesa_id, p.servicio_id, k.id AS comprobante_id
               FROM billing.promesas p JOIN billing.comprobantes k ON k.id = p.comprobante_id
              WHERE p.tipo = 'reconexion_temporal' AND p.estado = 'activa' AND k.estado = 'rechazado'
                AND ${E('p.empresa_id')} AND ${C('p.cliente_id')}`,
        )
        await revisar(
            '26.promesa_cubre_factura_ajena (promesas_facturas: facturas del servicio y la empresa de la promesa, por un monto > 0)',
            `SELECT p.id AS promesa_id, p.empresa_id, pf.factura_id, pf.empresa_id AS empresa_linea,
                    f.empresa_id AS empresa_factura, f.servicio_id AS servicio_factura, p.servicio_id
               FROM billing.promesas_facturas pf
               JOIN billing.promesas p ON p.id = pf.promesa_id
               JOIN billing.facturas f ON f.id = pf.factura_id
              WHERE ${E('p.empresa_id')} AND ${C('p.cliente_id')}
                AND (pf.empresa_id <> p.empresa_id OR f.empresa_id <> p.empresa_id
                     OR f.servicio_id IS DISTINCT FROM p.servicio_id)`,
        )
        await revisar(
            '26.reconexion_por_otro_monto_que_sus_facturas (monto = Σ promesas_facturas, lo vencido al crearla)',
            `SELECT p.id AS promesa_id, p.monto::text, coalesce(sum(pf.monto), 0)::text AS cubierto, count(pf.factura_id)::int AS facturas
               FROM billing.promesas p LEFT JOIN billing.promesas_facturas pf ON pf.promesa_id = p.id
              WHERE p.tipo = 'reconexion_temporal' AND ${E('p.empresa_id')} AND ${C('p.cliente_id')}
              GROUP BY p.id
             HAVING count(pf.factura_id) = 0 OR p.monto <> coalesce(sum(pf.monto), 0)`,
        )
        await revisar(
            '26.comprobante_aprobado_por_otro_que_su_pago (quien verifica el comprobante registra su pago: verificado_por = registrado_por, también desde Iris con el usuario vinculado)',
            `SELECT k.id AS comprobante_id, k.verificado_por, p.id AS pago_id, p.registrado_por
               FROM billing.comprobantes k JOIN billing.pagos p ON p.id = k.pago_id
              WHERE k.estado = 'aprobado' AND ${E('k.empresa_id')} AND ${C('k.cliente_id')}
                AND k.verificado_por IS DISTINCT FROM p.registrado_por`,
        )
    }

    /*
    | 26.via · Actuación vinculada (contrato Iris 0.7.0 §7.7, A23). Un operador de Iris aprueba o
    | rechaza **como su usuario de Argos vinculado**: `audit.acciones.via_token_id` guarda el token
    | Iris. Solo `comprobantes.aprobar|rechazar` corren con vía, solo sobre comprobantes de
    | `canal = iris`, con un usuario como actor; las anidadas (pago, evaluación, promesa) llevan la
    | misma vía y el mismo actor que su acción raíz en el mismo request, y el pago queda a nombre de
    | ese usuario.
    */
    const [conVia] = await filas(
        `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_schema = 'audit' AND table_name = 'acciones' AND column_name = 'via_token_id') AS existe`,
    )
    if (conVia?.existe) {
        await revisar(
            '26.via_revision_fuera_de_iris (con vía solo se resuelven comprobantes de canal iris, y el actor es un usuario)',
            `SELECT a.id AS accion_id, a.accion, a.entidad_id AS comprobante_id, k.canal, a.actor_tipo, a.actor_id
               FROM audit.acciones a JOIN billing.comprobantes k ON k.id = a.entidad_id
              WHERE a.via_token_id IS NOT NULL AND a.entidad_tipo = 'comprobante' AND a.resultado = 'ok'
                AND a.accion IN ('comprobantes.aprobar', 'comprobantes.rechazar')
                AND ${E('k.empresa_id')} AND ${C('k.cliente_id')}
                AND (k.canal <> 'iris' OR a.actor_tipo <> 'usuario' OR a.actor_id IS NULL)`,
        )
        await revisar(
            '26.via_sin_su_accion_raiz (toda fila con vía comparte request, vía y actor con un comprobantes.aprobar|rechazar)',
            `SELECT a.id AS accion_id, a.accion, a.request_id, a.actor_id, a.via_token_id
               FROM audit.acciones a
              WHERE a.via_token_id IS NOT NULL AND a.resultado = 'ok' AND ${E('a.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM audit.acciones r
                                 WHERE r.request_id = a.request_id AND r.via_token_id = a.via_token_id
                                   AND r.actor_id IS NOT DISTINCT FROM a.actor_id
                                   AND r.accion IN ('comprobantes.aprobar', 'comprobantes.rechazar'))`,
        )
        await revisar(
            '26.via_pago_de_otro_usuario (el pago registrado con vía es del mismo usuario que la acción auditada)',
            `SELECT a.id AS accion_id, a.entidad_id AS pago_id, a.actor_id, p.registrado_por
               FROM audit.acciones a JOIN billing.pagos p ON p.id = a.entidad_id
              WHERE a.via_token_id IS NOT NULL AND a.accion = 'pagos.registrar' AND a.resultado = 'ok'
                AND a.entidad_tipo = 'pago' AND ${E('p.empresa_id')} AND ${C('p.cliente_id')}
                AND p.registrado_por IS DISTINCT FROM a.actor_id`,
        )
    }

    /*
    | 27 · Caja chica (B9, plan de contabilidad §5.7; rama agente/b9-b11-cajas). Una caja de `tipo = gastos`
    | tiene fondo fijo, sin turnos ni cobros: su efectivo = Σ reposiciones − Σ gastos vigentes ± conteos.
    | En todo momento: efectivo (libro) + gastos vigentes sin reponer − diferencias de conteo sin reponer =
    | fondo de la última reposición (0 antes de la primera). Cada cifra sale del libro y de los documentos,
    | no de `estadoCajaChica`.
    */
    await revisar(
        '27.caja_chica_no_cuadra (efectivo en el libro + gastos vigentes sin reponer − diferencias de conteo sin reponer = fondo de la última reposición, 0 sin reposiciones)',
        `WITH cc AS (
             SELECT cj.id AS caja_id, cj.empresa_id, cj.nombre, cj.cuenta_id FROM ledger.cajas cj
              WHERE cj.tipo = 'gastos' AND ${E('cj.empresa_id')}
         ), efectivo AS (
             SELECT cc.caja_id, coalesce(sum(m.debe - m.haber), 0) AS saldo
               FROM cc LEFT JOIN ledger.movimientos m ON m.cuenta_id = cc.cuenta_id GROUP BY 1
         ), gastos AS (
             SELECT cc.caja_id, coalesce(sum(e.monto), 0) AS monto
               FROM cc LEFT JOIN ledger.egresos e ON e.caja_id = cc.caja_id
                    AND NOT EXISTS (SELECT 1 FROM ledger.egresos_anulaciones x WHERE x.egreso_id = e.id)
                    AND NOT EXISTS (SELECT 1 FROM ledger.reposiciones_documentos rd
                                     WHERE rd.documento_tipo = 'egreso' AND rd.documento_id = e.id)
              GROUP BY 1
         ), difs AS (
             SELECT cc.caja_id, coalesce(sum(k.diferencia), 0) AS monto
               FROM cc LEFT JOIN ledger.conteos_caja k ON k.caja_id = cc.caja_id
                    AND NOT EXISTS (SELECT 1 FROM ledger.reposiciones_documentos rd
                                     WHERE rd.documento_tipo = 'conteo' AND rd.documento_id = k.id)
              GROUP BY 1
         ), fondo AS (
             SELECT cc.caja_id, coalesce((SELECT r.fondo FROM ledger.reposiciones r WHERE r.caja_id = cc.caja_id
                                           ORDER BY r.id DESC LIMIT 1), 0) AS monto
               FROM cc
         )
         SELECT cc.caja_id, cc.empresa_id, cc.nombre, efectivo.saldo::text AS efectivo, gastos.monto::text AS gastos_sin_reponer,
                difs.monto::text AS diferencias_sin_reponer, fondo.monto::text AS fondo_vigente
           FROM cc JOIN efectivo USING (caja_id) JOIN gastos USING (caja_id) JOIN difs USING (caja_id) JOIN fondo USING (caja_id)
          WHERE efectivo.saldo + gastos.monto - difs.monto <> fondo.monto`,
    )
    await revisar(
        '27.reposicion_mal_contabilizada (un solo asiento reposicion_caja de su empresa y fecha: Caja chica por lo repuesto / 1.1.15 de quien repone (desde la custodia) o el banco del libro (desde el banco) y nada más; la caja es de gastos de su empresa; efectivo_antes = el efectivo del libro justo antes; fondo = efectivo_antes + monto)',
        `WITH rep AS (
             SELECT r.id, r.empresa_id, r.origen, r.custodio_id, r.cuenta_id, r.monto, r.fondo, r.efectivo_antes,
                    to_char(r.fecha, 'YYYY-MM-DD') AS fecha, cj.cuenta_id AS cuenta_caja, cj.empresa_id AS empresa_caja,
                    cj.tipo AS tipo_caja, cu.codigo AS codigo_origen,
                    coalesce((SELECT cb.cuenta_id FROM billing.cuentas_bancarias cb WHERE cb.id = r.cuenta_bancaria_id),
                             (SELECT b.cuenta_id FROM ledger.bancos b WHERE b.id = r.banco_id)) AS cuenta_banco
               FROM ledger.reposiciones r JOIN ledger.cajas cj ON cj.id = r.caja_id
               JOIN ledger.cuentas cu ON cu.id = r.cuenta_id
              WHERE ${E('r.empresa_id')}
         ), asi AS (
             SELECT a.origen_id AS id, count(*) AS asientos, min(a.id) AS asiento_id, min(a.empresa_id) AS empresa_asiento,
                    min(to_char(a.fecha, 'YYYY-MM-DD')) AS fecha,
                    count(*) FILTER (WHERE a.reversa_de IS NOT NULL) AS reversos
               FROM ledger.asientos a WHERE a.origen_tipo = 'reposicion_caja' AND ${E('a.empresa_id')} GROUP BY 1
         ), mov AS (
             SELECT a.origen_id AS id, count(*) AS lineas,
                    coalesce(sum(m.debe) FILTER (WHERE m.cuenta_id = rep.cuenta_caja), 0) AS caja_debe,
                    coalesce(sum(m.haber) FILTER (WHERE m.cuenta_id = rep.cuenta_id), 0) AS origen_haber
               FROM ledger.asientos a JOIN rep ON rep.id = a.origen_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id
              WHERE a.origen_tipo = 'reposicion_caja' GROUP BY 1
         )
         SELECT rep.id AS reposicion_id, rep.empresa_id, rep.origen, rep.monto::text, rep.fondo::text, rep.efectivo_antes::text,
                coalesce(asi.asientos, 0)::int AS asientos, mov.caja_debe::text, mov.origen_haber::text, mov.lineas::int,
                rep.codigo_origen, asi.fecha AS fecha_asiento, rep.fecha,
                (SELECT coalesce(sum(m.debe - m.haber), 0)::text FROM ledger.movimientos m JOIN ledger.asientos a2 ON a2.id = m.asiento_id
                  WHERE m.cuenta_id = rep.cuenta_caja AND a2.id < asi.asiento_id) AS efectivo_libro_antes
           FROM rep LEFT JOIN asi ON asi.id = rep.id LEFT JOIN mov ON mov.id = rep.id
          WHERE rep.tipo_caja <> 'gastos' OR rep.empresa_caja <> rep.empresa_id
             OR coalesce(asi.asientos, 0) <> 1 OR asi.reversos <> 0 OR asi.empresa_asiento <> rep.empresa_id OR asi.fecha <> rep.fecha
             OR mov.lineas <> 2 OR mov.caja_debe <> rep.monto OR mov.origen_haber <> rep.monto
             OR rep.efectivo_antes + rep.monto <> rep.fondo
             OR (rep.origen = 'custodia' AND rep.codigo_origen <> '${CUENTAS_GT.EFECTIVO_EN_CUSTODIA}')
             OR (rep.origen = 'banco' AND (rep.codigo_origen NOT LIKE '${CUENTAS.BANCOS}.%' OR rep.cuenta_banco IS DISTINCT FROM rep.cuenta_id))
             OR rep.efectivo_antes <> (SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.movimientos m
                                        JOIN ledger.asientos a2 ON a2.id = m.asiento_id
                                       WHERE m.cuenta_id = rep.cuenta_caja AND a2.id < asi.asiento_id)`,
    )
    await revisar(
        '27.asiento_de_reposicion_o_conteo_sin_documento (un asiento reposicion_caja o conteo_caja cuyo origen no es un documento de su empresa)',
        `SELECT a.id AS asiento_id, a.origen_tipo, a.origen_id, a.empresa_id
           FROM ledger.asientos a
          WHERE ${E('a.empresa_id')}
            AND ((a.origen_tipo = 'reposicion_caja'
                  AND NOT EXISTS (SELECT 1 FROM ledger.reposiciones r WHERE r.id = a.origen_id AND r.empresa_id = a.empresa_id))
              OR (a.origen_tipo = 'conteo_caja'
                  AND NOT EXISTS (SELECT 1 FROM ledger.conteos_caja k WHERE k.id = a.origen_id AND k.empresa_id = a.empresa_id)))`,
    )
    await revisar(
        '27.reposicion_distinta_de_sus_documentos (lo repuesto = Σ gastos sellados − Σ diferencias selladas + el cambio de fondo respecto de la reposición anterior (la primera pone el fondo entero); ningún gasto sellado anulado, de otra caja o sin comprobante; ninguna diferencia sellada de otra caja; cada documento se sella una sola vez)',
        `WITH rep AS (
             SELECT r.id, r.empresa_id, r.caja_id, r.monto, r.fondo,
                    coalesce((SELECT p.fondo FROM ledger.reposiciones p WHERE p.caja_id = r.caja_id AND p.id < r.id
                               ORDER BY p.id DESC LIMIT 1), 0) AS fondo_previo
               FROM ledger.reposiciones r WHERE ${E('r.empresa_id')}
         ), doc AS (
             SELECT rd.reposicion_id,
                    coalesce(sum(rd.monto) FILTER (WHERE rd.documento_tipo = 'egreso'), 0) AS gastos,
                    coalesce(sum(rd.monto) FILTER (WHERE rd.documento_tipo = 'conteo'), 0) AS difs,
                    count(*) FILTER (WHERE rd.documento_tipo = 'egreso' AND NOT EXISTS (
                        SELECT 1 FROM ledger.egresos e WHERE e.id = rd.documento_id AND e.empresa_id = rd.empresa_id
                           AND e.caja_id = (SELECT r.caja_id FROM ledger.reposiciones r WHERE r.id = rd.reposicion_id)
                           AND e.monto = rd.monto)) AS egresos_ajenos,
                    count(*) FILTER (WHERE rd.documento_tipo = 'egreso' AND EXISTS (
                        SELECT 1 FROM ledger.egresos_anulaciones x WHERE x.egreso_id = rd.documento_id)) AS egresos_anulados,
                    count(*) FILTER (WHERE rd.documento_tipo = 'egreso' AND NOT EXISTS (
                        SELECT 1 FROM ledger.egresos_comprobantes ec WHERE ec.egreso_id = rd.documento_id)) AS sin_comprobante,
                    count(*) FILTER (WHERE rd.documento_tipo = 'conteo' AND NOT EXISTS (
                        SELECT 1 FROM ledger.conteos_caja k WHERE k.id = rd.documento_id AND k.empresa_id = rd.empresa_id
                           AND k.caja_id = (SELECT r.caja_id FROM ledger.reposiciones r WHERE r.id = rd.reposicion_id)
                           AND k.diferencia = rd.monto AND k.diferencia <> 0)) AS conteos_ajenos
               FROM ledger.reposiciones_documentos rd GROUP BY 1
         )
         SELECT rep.id AS reposicion_id, rep.empresa_id, rep.monto::text, rep.fondo::text, rep.fondo_previo::text,
                coalesce(doc.gastos, 0)::text AS gastos, coalesce(doc.difs, 0)::text AS diferencias,
                coalesce(doc.egresos_ajenos, 0)::int AS egresos_ajenos, coalesce(doc.egresos_anulados, 0)::int AS egresos_anulados,
                coalesce(doc.sin_comprobante, 0)::int AS sin_comprobante, coalesce(doc.conteos_ajenos, 0)::int AS conteos_ajenos
           FROM rep LEFT JOIN doc ON doc.reposicion_id = rep.id
          WHERE rep.monto <> coalesce(doc.gastos, 0) - coalesce(doc.difs, 0) + rep.fondo - rep.fondo_previo
             OR coalesce(doc.egresos_ajenos, 0) > 0 OR coalesce(doc.egresos_anulados, 0) > 0
             OR coalesce(doc.sin_comprobante, 0) > 0 OR coalesce(doc.conteos_ajenos, 0) > 0`,
    )
    await revisar(
        '27.gasto_de_caja_chica_mal (todo egreso de una caja chica: de su empresa, sin turno, con su asiento Gasto / Caja chica por el monto; los sellados por una reposición, con su comprobante de la misma empresa)',
        `WITH eg AS (
             SELECT e.id, e.empresa_id, e.monto, e.turno_id, e.compra_id, cj.cuenta_id AS cuenta_caja, cj.empresa_id AS empresa_caja,
                    coalesce(e.cuenta_id, ec.cuenta_id) AS cuenta_gasto
               FROM ledger.egresos e JOIN ledger.cajas cj ON cj.id = e.caja_id
               JOIN ledger.egresos_categorias ec ON ec.id = e.categoria_id
              WHERE cj.tipo = 'gastos' AND ${E('e.empresa_id')}
         ), mov AS (
             SELECT a.origen_id AS id, count(DISTINCT a.id) FILTER (WHERE a.reversa_de IS NULL) AS asientos,
                    coalesce(sum(m.haber) FILTER (WHERE m.cuenta_id = eg.cuenta_caja AND a.reversa_de IS NULL), 0) AS caja_haber,
                    coalesce(sum(m.debe) FILTER (WHERE m.cuenta_id = eg.cuenta_gasto AND a.reversa_de IS NULL), 0) AS gasto_debe
               FROM ledger.asientos a JOIN eg ON eg.id = a.origen_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id
              WHERE a.origen_tipo = 'egreso' GROUP BY 1
         )
         SELECT eg.id AS egreso_id, eg.empresa_id, eg.monto::text, coalesce(mov.asientos, 0)::int AS asientos,
                mov.caja_haber::text, mov.gasto_debe::text, eg.turno_id
           FROM eg LEFT JOIN mov ON mov.id = eg.id
          WHERE eg.empresa_caja <> eg.empresa_id OR eg.turno_id IS NOT NULL
             -- la compra al contado (compra_id) sale con el asiento de la compra, no con uno propio del egreso
             OR (eg.compra_id IS NULL AND (coalesce(mov.asientos, 0) <> 1 OR mov.caja_haber <> eg.monto OR mov.gasto_debe <> eg.monto))
             OR (EXISTS (SELECT 1 FROM ledger.reposiciones_documentos rd WHERE rd.documento_tipo = 'egreso' AND rd.documento_id = eg.id)
                 AND NOT EXISTS (SELECT 1 FROM ledger.egresos_comprobantes c WHERE c.egreso_id = eg.id AND c.empresa_id = eg.empresa_id))`,
    )
    await revisar(
        '27.conteo_mal_contabilizado (esperado = el efectivo del libro justo antes, diferencia = contado − esperado, motivo si hay diferencia; sin diferencia no hay asiento; con ella, un solo asiento conteo_caja: faltante = Faltantes de caja / Caja chica, sobrante = Caja chica / Sobrantes de caja, y nada más)',
        `WITH k AS (
             SELECT k.id, k.empresa_id, k.esperado, k.contado, k.diferencia, k.motivo, to_char(k.fecha, 'YYYY-MM-DD') AS fecha,
                    cj.cuenta_id AS cuenta_caja, cj.empresa_id AS empresa_caja, cj.tipo AS tipo_caja
               FROM ledger.conteos_caja k JOIN ledger.cajas cj ON cj.id = k.caja_id WHERE ${E('k.empresa_id')}
         ), asi AS (
             SELECT a.origen_id AS id, count(*) AS asientos, min(a.id) AS asiento_id, min(to_char(a.fecha, 'YYYY-MM-DD')) AS fecha,
                    count(*) FILTER (WHERE a.reversa_de IS NOT NULL) AS reversos
               FROM ledger.asientos a WHERE a.origen_tipo = 'conteo_caja' AND ${E('a.empresa_id')} GROUP BY 1
         ), mov AS (
             SELECT a.origen_id AS id, count(*) AS lineas,
                    coalesce(sum(m.debe) FILTER (WHERE m.cuenta_id = k.cuenta_caja), 0) AS caja_debe,
                    coalesce(sum(m.haber) FILTER (WHERE m.cuenta_id = k.cuenta_caja), 0) AS caja_haber,
                    coalesce(sum(m.debe) FILTER (WHERE c.codigo = '${CUENTAS.FALTANTES_CAJA}'), 0) AS faltante,
                    coalesce(sum(m.haber) FILTER (WHERE c.codigo = '${CUENTAS.SOBRANTES_CAJA}'), 0) AS sobrante
               FROM ledger.asientos a JOIN k ON k.id = a.origen_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.origen_tipo = 'conteo_caja' GROUP BY 1
         )
         SELECT k.id AS conteo_id, k.empresa_id, k.esperado::text, k.contado::text, k.diferencia::text,
                coalesce(asi.asientos, 0)::int AS asientos, mov.faltante::text, mov.sobrante::text
           FROM k LEFT JOIN asi ON asi.id = k.id LEFT JOIN mov ON mov.id = k.id
          WHERE k.tipo_caja <> 'gastos' OR k.empresa_caja <> k.empresa_id OR k.diferencia <> k.contado - k.esperado
             OR (k.diferencia <> 0 AND length(btrim(coalesce(k.motivo, ''))) < 3)
             OR (asi.asiento_id IS NOT NULL AND k.esperado <> (SELECT coalesce(sum(m.debe - m.haber), 0) FROM ledger.movimientos m
                                                             JOIN ledger.asientos a2 ON a2.id = m.asiento_id
                                                            WHERE m.cuenta_id = k.cuenta_caja AND a2.id < asi.asiento_id))
             OR (k.diferencia = 0 AND coalesce(asi.asientos, 0) <> 0)
             OR (k.diferencia <> 0 AND (coalesce(asi.asientos, 0) <> 1 OR asi.reversos <> 0 OR asi.fecha <> k.fecha OR mov.lineas <> 2
                 OR mov.faltante <> greatest(-k.diferencia, 0) OR mov.sobrante <> greatest(k.diferencia, 0)
                 OR mov.caja_haber <> greatest(-k.diferencia, 0) OR mov.caja_debe <> greatest(k.diferencia, 0)))`,
    )
    await revisar(
        '27.caja_chica_con_turnos_cobros_o_pagos (la caja chica no abre turnos, no cobra, no entrega ni deposita, y de ella no sale un pago ni un anticipo (B8) a proveedor ni un impuesto: solo gastos y compras al contado)',
        `SELECT 'turno' AS que, t.id::text AS id, cj.empresa_id FROM ledger.cajas_turnos t JOIN ledger.cajas cj ON cj.id = t.caja_id
          WHERE cj.tipo = 'gastos' AND ${E('cj.empresa_id')}
         UNION ALL
         SELECT 'cobro', p.id::text, p.empresa_id FROM billing.pagos p JOIN ledger.cajas cj ON cj.id = p.caja_id
          WHERE cj.tipo = 'gastos' AND ${E('p.empresa_id')}
         UNION ALL
         SELECT 'deposito', d.id::text, d.empresa_id FROM ledger.depositos d JOIN ledger.cajas cj ON cj.id = d.caja_id
          WHERE cj.tipo = 'gastos' AND ${E('d.empresa_id')}
         UNION ALL
         SELECT 'entrega', e.id::text, e.empresa_id FROM ledger.entregas e JOIN ledger.cajas cj ON cj.id = e.caja_id
          WHERE cj.tipo = 'gastos' AND ${E('e.empresa_id')}
         UNION ALL
         SELECT 'pago_proveedor', pp.id::text, pp.empresa_id FROM ledger.pagos_proveedores pp
           JOIN ledger.cajas cj ON cj.cuenta_id = pp.cuenta_id
          WHERE cj.tipo = 'gastos' AND ${E('pp.empresa_id')}
         UNION ALL
         -- B8: tampoco un anticipo a proveedor
         SELECT 'anticipo_proveedor', ap.id::text, ap.empresa_id FROM ledger.anticipos_proveedores ap
           JOIN ledger.cajas cj ON cj.cuenta_id = ap.cuenta_id
          WHERE cj.tipo = 'gastos' AND ${E('ap.empresa_id')}
         UNION ALL
         SELECT 'pago_impuesto', dp.id::text, a.empresa_id FROM fiscal.declaraciones_pagos dp
           JOIN ledger.asientos a ON a.id = dp.asiento_id JOIN ledger.movimientos m ON m.asiento_id = a.id
           JOIN ledger.cajas cj ON cj.cuenta_id = m.cuenta_id
          WHERE cj.tipo = 'gastos' AND ${E('a.empresa_id')}`,
    )

    /**
     * `ledger.cajas.fiscal` se puede cambiar (`cajas.editar`, con `audit.cambios`): los documentos viejos
     * conservan lo que valía la bandera al emitirse (el recibo y la marca son de ese momento), así que las
     * comparaciones con la bandera de hoy solo valen para una caja cuya bandera nunca cambió.
     */
    const fiscalFija = (caja: string) =>
        `NOT EXISTS (SELECT 1 FROM audit.cambios ac WHERE ac.entidad_tipo = 'caja' AND ac.entidad_id = ${caja}.id AND ac.campo = 'fiscal'
                          AND ac.antes IS NOT NULL AND ac.antes <> 'null'::jsonb AND ac.antes IS DISTINCT FROM ac.despues)`

    /*
    | 28 · Caja sin factura (B11; rama agente/b9-b11-cajas). Cobrar en una caja `fiscal = false` o cubrir un
    | cargo no facturable deja un recibo no fiscal (numeración propia por empresa); la factura cubierta solo con
    | dinero sin factura sale de la SAT (asiento `recibo_interno`: ingreso e IVA por certificar a 4.3.01); el gasto
    | de una caja sin factura va a 5.7.01. Las dos cuentas son internas (fuera de ISR y libros fiscales).
    */
    await revisar(
        '28.recibos_no_correlativos (por empresa: los números son 1..n sin huecos ni repetidos, crecen con el id y la secuencia guardada = el último; una secuencia sin recibos es 0)',
        `WITH r AS (
             SELECT empresa_id, count(*) AS n, count(DISTINCT numero) AS distintos, min(numero) AS minimo, max(numero) AS maximo
               FROM billing.recibos WHERE ${E('empresa_id')} GROUP BY 1
         )
         SELECT coalesce(r.empresa_id, s.empresa_id) AS empresa_id, r.n::int, r.minimo::int, r.maximo::int,
                coalesce(s.ultimo, 0)::int AS secuencia
           FROM r FULL JOIN billing.recibos_secuencias s ON s.empresa_id = r.empresa_id
          WHERE ${E('coalesce(r.empresa_id, s.empresa_id)')}
            AND (r.n IS NULL AND s.ultimo <> 0
                 OR r.n IS NOT NULL AND (r.minimo <> 1 OR r.maximo <> r.n OR r.distintos <> r.n OR coalesce(s.ultimo, 0) <> r.maximo))
         UNION ALL
         SELECT x.empresa_id, x.numero::int, NULL, NULL, NULL
           FROM billing.recibos x
          WHERE ${E('x.empresa_id')} AND EXISTS (SELECT 1 FROM billing.recibos p WHERE p.empresa_id = x.empresa_id AND p.id < x.id AND p.numero > x.numero)`,
    )
    await revisar(
        '28.recibo_mal_ligado (el recibo es de la empresa, el cliente, la caja y el monto de su pago; caja_sin_factura exige una caja sin factura; cargo_no_facturable, una factura con marca de cargo no facturable; todo cobro en una caja sin factura y todo pago de un cargo no facturable tiene su recibo)',
        `SELECT 'recibo' AS que, r.id, r.empresa_id, r.numero::text AS detalle
           FROM billing.recibos r JOIN billing.pagos p ON p.id = r.pago_id LEFT JOIN ledger.cajas cj ON cj.id = r.caja_id
          WHERE ${E('r.empresa_id')}
            AND (p.empresa_id <> r.empresa_id OR p.cliente_id <> r.cliente_id OR p.caja_id IS DISTINCT FROM r.caja_id
                 OR p.monto <> r.monto OR (cj.id IS NOT NULL AND cj.empresa_id <> r.empresa_id)
                 OR (r.motivo = 'caja_sin_factura' AND (cj.id IS NULL OR (cj.fiscal AND ${fiscalFija('cj')})))
                 OR (r.motivo = 'cargo_no_facturable' AND NOT EXISTS (
                        SELECT 1 FROM billing.pagos_aplicaciones pa JOIN billing.facturas_no_fiscales nf ON nf.factura_id = pa.factura_id
                         WHERE pa.pago_id = r.pago_id AND nf.motivo = 'cargo_no_facturable')))
         UNION ALL
         SELECT 'pago_sin_recibo', p.id, p.empresa_id, 'caja sin factura'
           FROM billing.pagos p JOIN ledger.cajas cj ON cj.id = p.caja_id
          WHERE NOT cj.fiscal AND ${fiscalFija('cj')} AND NOT p.historico AND ${E('p.empresa_id')}
            AND NOT EXISTS (SELECT 1 FROM billing.recibos r WHERE r.pago_id = p.id)
         UNION ALL
         SELECT 'pago_sin_recibo', p.id, p.empresa_id, 'cargo no facturable'
           FROM billing.pagos p
          WHERE p.estado = 'registrado' AND NOT p.historico AND ${E('p.empresa_id')}
            AND EXISTS (SELECT 1 FROM billing.pagos_aplicaciones pa JOIN billing.facturas_no_fiscales nf ON nf.factura_id = pa.factura_id
                         WHERE pa.pago_id = p.id AND nf.motivo = 'cargo_no_facturable' AND nf.created_at <= p.created_at)
            AND NOT EXISTS (SELECT 1 FROM billing.recibos r WHERE r.pago_id = p.id)`,
    )
    await revisar(
        '28.factura_fuera_de_la_sat_mal_marcada (una sola marca vigente por factura, de su empresa; caja_sin_factura: factura de servicio pagada, sin DTE, y todo lo que la cubre (pagos vigentes) viene de cajas sin factura; cargo_no_facturable: sin IVA; ninguna factura con marca vigente tiene DTE)',
        `WITH nf AS (
             SELECT n.id, n.factura_id, n.empresa_id, n.motivo, n.recibo_id, n.pago_id, n.base, n.iva FROM billing.facturas_no_fiscales n
              WHERE ${E('n.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones x WHERE x.no_fiscal_id = n.id)
         )
         SELECT nf.id AS marca_id, nf.factura_id, nf.empresa_id, nf.motivo, f.estado, f.iva::text AS iva_factura,
                (SELECT count(*) FROM billing.facturas_no_fiscales o WHERE o.factura_id = nf.factura_id
                    AND NOT EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones x WHERE x.no_fiscal_id = o.id))::int AS marcas_vigentes
           FROM nf JOIN billing.facturas f ON f.id = nf.factura_id
          WHERE f.empresa_id <> nf.empresa_id
             OR EXISTS (SELECT 1 FROM fiscal.dte d WHERE d.documento_tipo = 'factura' AND d.documento_id = f.id AND d.estado <> 'rechazado')
             OR (SELECT count(*) FROM billing.facturas_no_fiscales o WHERE o.factura_id = nf.factura_id
                    AND NOT EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones x WHERE x.no_fiscal_id = o.id)) > 1
             OR (nf.motivo = 'cargo_no_facturable' AND f.iva <> 0)
             OR (nf.motivo = 'caja_sin_factura' AND (
                    f.estado <> 'pagada' OR f.tipo <> 'servicio' OR NOT f.aviso_cobro
                    OR nf.recibo_id IS NULL OR nf.pago_id IS NULL
                    OR NOT EXISTS (SELECT 1 FROM billing.pagos_aplicaciones pa JOIN billing.pagos p ON p.id = pa.pago_id
                                    WHERE pa.factura_id = f.id AND p.estado <> 'anulado')
                    OR EXISTS (SELECT 1 FROM billing.pagos_aplicaciones pa JOIN billing.pagos p ON p.id = pa.pago_id
                                 LEFT JOIN ledger.cajas cj ON cj.id = p.caja_id
                                WHERE pa.factura_id = f.id AND p.estado <> 'anulado'
                                  AND (cj.id IS NULL OR (cj.fiscal AND ${fiscalFija('cj')})))))`,
    )
    await revisar(
        '28.nota_de_credito_sobre_factura_fuera_de_la_sat (una factura cobrada solo en cajas sin factura ya no es un documento fiscal: su ingreso y su IVA están en 4.3.01, así que no admite una nota de crédito, que debitaría 4.1.xx y 2.1.11 que ya no tiene; la nota del cargo no facturable debita 4.3.01 y es válida)',
        `SELECT n.id AS nota_id, n.factura_id, n.empresa_id, n.monto::text, n.iva::text
           FROM billing.notas_credito n JOIN billing.facturas_no_fiscales nf ON nf.factura_id = n.factura_id
          WHERE nf.motivo = 'caja_sin_factura' AND ${E('n.empresa_id')} AND NOT ${anulada('n')}
            AND NOT EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones x WHERE x.no_fiscal_id = nf.id)`,
    )
    await revisar(
        '28.recibo_interno_mal_contabilizado (cada marca caja_sin_factura tiene un solo asiento recibo_interno de su empresa: 4.3.01 por base + IVA, contra los ingresos y 2.1.11 de la factura por lo mismo, sin IVA débito; vigente sin reverso, anulada con su reverso; la marca anulada del pago anulado; el cargo no facturable lleva todo su ingreso a 4.3.01, sin IVA ni otra cuenta de ingreso y sin asiento recibo_interno)',
        `WITH nf AS (
             SELECT n.id, n.factura_id, n.empresa_id, n.motivo, n.base, n.iva,
                    EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones x WHERE x.no_fiscal_id = n.id) AS anulada
               FROM billing.facturas_no_fiscales n WHERE ${E('n.empresa_id')}
         ), asi AS (
             SELECT nf.id,
                    count(DISTINCT a.id) FILTER (WHERE a.reversa_de IS NULL) AS originales,
                    count(DISTINCT a.id) FILTER (WHERE a.reversa_de IS NOT NULL) AS reversos,
                    count(DISTINCT a.id) FILTER (WHERE a.empresa_id <> nf.empresa_id) AS ajenos,
                    coalesce(sum(m.haber) FILTER (WHERE c.codigo = '${CUENTAS_GT.INGRESOS_INTERNOS}' AND a.reversa_de IS NULL), 0) AS internos,
                    coalesce(sum(m.debe) FILTER (WHERE c.codigo <> '${CUENTAS_GT.INGRESOS_INTERNOS}' AND a.reversa_de IS NULL), 0) AS salidas,
                    coalesce(sum(m.debe) FILTER (WHERE c.codigo = '${IVA_TRANSICION}' AND a.reversa_de IS NULL), 0) AS iva_transicion,
                    coalesce(sum(m.debe + m.haber) FILTER (WHERE c.codigo = '${IVA}'), 0) AS iva_debito
               FROM nf JOIN ledger.asientos a ON a.origen_tipo = 'recibo_interno' AND a.origen_id = nf.id
               JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              GROUP BY 1
         ), orig AS (
             -- lo que la factura acreditó a ingresos y a 2.1.11 en su propio asiento (todo menos la CxC)
             SELECT nf.id, coalesce(sum(m.haber - m.debe), 0) AS neto,
                    coalesce(sum(m.haber - m.debe) FILTER (WHERE c.codigo = '${IVA_TRANSICION}'), 0) AS iva
               FROM nf JOIN ledger.asientos a ON a.origen_tipo = 'factura' AND a.origen_id = nf.factura_id AND a.reversa_de IS NULL
               JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo <> '${CXC}' GROUP BY 1
         ), ing AS (
             SELECT nf.id, coalesce(sum(m.haber - m.debe) FILTER (WHERE c.codigo = '${CUENTAS_GT.INGRESOS_INTERNOS}'), 0) AS internos,
                    coalesce(sum(m.haber - m.debe) FILTER (WHERE c.codigo <> '${CUENTAS_GT.INGRESOS_INTERNOS}' AND c.codigo <> '${CXC}'), 0) AS otros
               FROM nf JOIN ledger.asientos a ON a.origen_tipo = 'factura' AND a.origen_id = nf.factura_id
               JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              GROUP BY 1
         )
         SELECT nf.id AS marca_id, nf.factura_id, nf.empresa_id, nf.motivo, nf.anulada, nf.base::text, nf.iva::text,
                coalesce(asi.originales, 0)::int AS originales, coalesce(asi.reversos, 0)::int AS reversos,
                asi.internos::text, asi.salidas::text, orig.neto::text AS factura_neto, ing.internos::text AS factura_internos, ing.otros::text AS factura_otros
           FROM nf LEFT JOIN asi ON asi.id = nf.id LEFT JOIN orig ON orig.id = nf.id LEFT JOIN ing ON ing.id = nf.id
          WHERE (nf.motivo = 'caja_sin_factura' AND (
                    coalesce(asi.originales, 0) <> 1 OR coalesce(asi.ajenos, 0) > 0
                    OR (nf.anulada AND asi.reversos <> 1) OR (NOT nf.anulada AND asi.reversos <> 0)
                    OR asi.internos <> nf.base + nf.iva OR asi.salidas <> nf.base + nf.iva OR asi.iva_transicion <> nf.iva
                    OR asi.iva_debito <> 0 OR orig.neto IS DISTINCT FROM nf.base + nf.iva OR orig.iva IS DISTINCT FROM nf.iva))
             OR (nf.motivo = 'cargo_no_facturable' AND (
                    asi.originales IS NOT NULL OR nf.base <> 0 OR nf.iva <> 0 OR ing.otros <> 0 OR ing.internos <= 0))`,
    )
    await revisar(
        '28.cuenta_4_3_01_distinta_de_sus_documentos (4.3.01 Ingresos por recibos internos = Σ (base + IVA) de las facturas sacadas de la SAT por una caja sin factura (vigentes) + el ingreso de los cargos no facturables; nada más la mueve)',
        `WITH esperado AS (
             SELECT empresa_id, sum(monto) AS monto FROM (
                 SELECT n.empresa_id, n.base + n.iva AS monto FROM billing.facturas_no_fiscales n
                  WHERE n.motivo = 'caja_sin_factura' AND ${E('n.empresa_id')}
                    AND NOT EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones x WHERE x.no_fiscal_id = n.id)
                 UNION ALL
                 -- el cargo no facturable: lo que su asiento de factura acredita a 4.3.01 (con su reverso si se anula)
                 SELECT n.empresa_id, m.haber - m.debe
                   FROM billing.facturas_no_fiscales n
                   JOIN ledger.asientos a ON a.origen_tipo = 'factura' AND a.origen_id = n.factura_id
                   JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE n.motivo = 'cargo_no_facturable' AND c.codigo = '${CUENTAS_GT.INGRESOS_INTERNOS}' AND ${E('n.empresa_id')}
                 UNION ALL
                 -- sus notas de crédito (y los reversos de las notas anuladas) debitan 4.3.01
                 SELECT n.empresa_id, m.haber - m.debe
                   FROM billing.facturas_no_fiscales n
                   JOIN billing.notas_credito nc ON nc.factura_id = n.factura_id
                   JOIN ledger.asientos a ON a.origen_tipo = 'nota_credito' AND a.origen_id = nc.id
                   JOIN ledger.movimientos m ON m.asiento_id = a.id JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE n.motivo = 'cargo_no_facturable' AND c.codigo = '${CUENTAS_GT.INGRESOS_INTERNOS}' AND ${E('n.empresa_id')}
             ) x GROUP BY 1
         ), libro AS (
             SELECT a.empresa_id, sum(m.haber - m.debe) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${CUENTAS_GT.INGRESOS_INTERNOS}' AND ${E('a.empresa_id')} GROUP BY 1
         )
         SELECT coalesce(e.empresa_id, l.empresa_id) AS empresa_id, coalesce(e.monto, 0)::text AS documentos, coalesce(l.monto, 0)::text AS libro
           FROM esperado e FULL JOIN libro l ON l.empresa_id = e.empresa_id
          WHERE coalesce(e.monto, 0) <> coalesce(l.monto, 0)`,
    )
    await revisar(
        '28.cuenta_5_7_01_distinta_de_sus_egresos (5.7.01 Gastos internos sin factura = Σ egresos vigentes de cajas sin factura; todo egreso con cuenta propia va a una cuenta interna y viene de una caja sin factura; todo egreso de una caja sin factura va a 5.7.01 con ese asiento; ningún gasto de una caja fiscal cae en 5.7.01)',
        `WITH esperado AS (
             SELECT e.empresa_id, sum(e.monto) AS monto FROM ledger.egresos e
               JOIN ledger.cuentas c ON c.id = e.cuenta_id
              WHERE c.codigo = '${CUENTAS_GT.GASTOS_INTERNOS}' AND ${E('e.empresa_id')}
                AND NOT EXISTS (SELECT 1 FROM ledger.egresos_anulaciones x WHERE x.egreso_id = e.id)
              GROUP BY 1
         ), libro AS (
             SELECT a.empresa_id, sum(m.debe - m.haber) AS monto
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${CUENTAS_GT.GASTOS_INTERNOS}' AND ${E('a.empresa_id')} GROUP BY 1
         )
         SELECT 'saldo' AS que, coalesce(e.empresa_id, l.empresa_id) AS empresa_id, NULL::bigint AS egreso_id,
                coalesce(e.monto, 0)::text AS documentos, coalesce(l.monto, 0)::text AS libro
           FROM esperado e FULL JOIN libro l ON l.empresa_id = e.empresa_id
          WHERE coalesce(e.monto, 0) <> coalesce(l.monto, 0)
         UNION ALL
         SELECT 'egreso', e.empresa_id, e.id, cu.codigo, cj.fiscal::text
           FROM ledger.egresos e LEFT JOIN ledger.cuentas cu ON cu.id = e.cuenta_id LEFT JOIN ledger.cajas cj ON cj.id = e.caja_id
          WHERE ${E('e.empresa_id')}
            AND ((e.cuenta_id IS NOT NULL AND (NOT cu.interna OR cj.id IS NULL OR (cj.fiscal AND ${fiscalFija('cj')})))
                 OR (cj.id IS NOT NULL AND NOT cj.fiscal AND ${fiscalFija('cj')}
                     AND (e.cuenta_id IS NULL OR cu.codigo <> '${CUENTAS_GT.GASTOS_INTERNOS}'))
                 OR (e.cuenta_id IS NOT NULL AND e.compra_id IS NOT NULL)
                 OR (e.cuenta_id IS NOT NULL AND NOT EXISTS (
                        SELECT 1 FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
                         WHERE a.origen_tipo = 'egreso' AND a.origen_id = e.id AND a.reversa_de IS NULL
                           AND m.cuenta_id = e.cuenta_id AND m.debe = e.monto)))`,
    )
    await revisar(
        '28.asiento_de_recibo_o_caja_de_otra_empresa (el asiento recibo_interno es de la empresa de su marca; la marca y el recibo, de la de su factura y su pago; la caja sin factura es de la empresa de sus pagos)',
        `SELECT a.id AS asiento_id, a.empresa_id, n.empresa_id AS empresa_marca
           FROM ledger.asientos a LEFT JOIN billing.facturas_no_fiscales n ON n.id = a.origen_id
          WHERE a.origen_tipo = 'recibo_interno' AND ${E('a.empresa_id')} AND (n.id IS NULL OR n.empresa_id <> a.empresa_id)
         UNION ALL
         SELECT NULL::bigint, n.empresa_id, p.empresa_id
           FROM billing.facturas_no_fiscales n JOIN billing.pagos p ON p.id = n.pago_id
          WHERE ${E('n.empresa_id')} AND p.empresa_id <> n.empresa_id`,
    )

    /*
    | 11 · Integridad (§10.10): la parte sellada de la cadena de hash de cada empresa verifica
    */
    for (const empresa of empresas) {
        const integridad = await verificarCadena(empresa, {}, clienteLectura ?? db.connection())
        if (integridad.ruptura) {
            violaciones.push({
                invariante: '11.cadena_de_hash_rota (recalcular la cadena no da el hash guardado)',
                detalle: { empresa_id: empresa, ...integridad.ruptura },
            })
        }
    }

    if (!opciones.sinFuncionesProducto) {
        violaciones.push(...(await verificarConFuncionesProducto(empresas, opciones.clientes)))
    }
    return violaciones
}

/** Resumen del cierre comparable (sin la fecha de cálculo, con montos como texto con 2 decimales). */
export function normalizarResumen(resumen: unknown) {
    const r = (typeof resumen === 'string' ? JSON.parse(resumen) : resumen) as {
        empresa_id: number
        desde: string
        hasta: string
        asientos: number
        debe: string
        haber: string
        cuentas: Array<{ codigo: string; debe: string; haber: string }>
    }
    return {
        empresa_id: Number(r.empresa_id),
        desde: r.desde,
        hasta: r.hasta,
        asientos: Number(r.asientos),
        debe: dec(r.debe).toFixed(2),
        haber: dec(r.haber).toFixed(2),
        cuentas: r.cuentas.map((c) => [c.codigo, dec(c.debe).toFixed(2), dec(c.haber).toFixed(2)]),
    }
}

/**
 * Invariantes que comparan funciones del producto con la base: `saldoCliente` por empresa,
 * `saldoAnticipos`, Σ auxiliares = cuenta de control en el balance, y el consolidado del balance
 * y del estado de resultados = suma de las empresas.
 */
async function verificarConFuncionesProducto(
    empresas: number[],
    clientes: number[] | undefined,
): Promise<Violacion[]> {
    const violaciones: Violacion[] = []
    const E = (col: string) => en(col, empresas)

    // 24 · lecturas del inventario para el auditor (`#inventario/kardex`): `valorKardex` = 1.1.14 del
    // libro (§8.1) y `existenciasDelKardex` = `inventario.saldos` (§8.2), hoy
    for (const empresaId of empresas) {
        const [libro] = await filas(
            `SELECT coalesce(sum(m.debe - m.haber), 0)::text AS saldo
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.empresa_id = ${empresaId} AND (c.codigo = '${INVENTARIOS}' OR c.codigo LIKE '${INVENTARIOS}.%')`,
        )
        const kardex = await valorKardex(empresaId, null, clienteLectura ?? db.connection())
        if (!kardex.equals(dec(String(libro!.saldo)))) {
            violaciones.push({
                invariante: '24.valorKardex_distinto_de_1.1.14',
                detalle: { empresa_id: empresaId, valorKardex: kardex.toFixed(2), libro: libro!.saldo },
            })
        }
        const existencias = await existenciasDelKardex(empresaId, null, clienteLectura ?? db.connection())
        const saldos = await filas(
            `SELECT producto_id, bodega_id, cantidad::text, valor::text FROM inventario.saldos
              WHERE empresa_id = ${empresaId} ORDER BY producto_id, bodega_id`,
        )
        const clave = (f: { producto_id: unknown; bodega_id: unknown; cantidad: unknown; valor: unknown }) =>
            `${Number(f.producto_id)}/${Number(f.bodega_id)}:${dec(String(f.cantidad)).toFixed(3)}/${dec(String(f.valor)).toFixed(2)}`
        const a = existencias.map(clave).join(' ')
        const b = saldos.map((f) => clave(f as never)).join(' ')
        if (a !== b) {
            violaciones.push({
                invariante: '24.existenciasDelKardex_distintas_de_saldos',
                detalle: { empresa_id: empresaId, existenciasDelKardex: a, saldos: b },
            })
        }
    }

    // 28 · B11: las cuentas internas (4.3.01 y 5.7.01) no entran a los resultados de la renta: ingresos y
    // gastos de `resultadosDelRango` = los del libro sin las cuentas `interna`
    for (const empresaId of empresas) {
        const rango = await resultadosDelRango(
            clienteLectura ?? db.connection(),
            empresaId,
            '2000-01-01',
            '2100-12-31',
        )
        const [libro] = await filas(
            `SELECT coalesce(sum(m.haber - m.debe) FILTER (WHERE c.tipo = 'ingreso'), 0)::text AS ingresos,
                    coalesce(sum(m.debe - m.haber) FILTER (WHERE c.tipo = 'gasto'), 0)::text AS gastos
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE a.empresa_id = ${empresaId} AND a.origen_tipo <> 'cierre_anual' AND c.tipo IN ('ingreso', 'gasto') AND NOT c.interna`,
        )
        const internas = rango.renglones.filter((r) =>
            [CUENTAS_GT.INGRESOS_INTERNOS, CUENTAS_GT.GASTOS_INTERNOS].some((c) =>
                r.documento.startsWith(`${c} `),
            ),
        )
        if (
            internas.length > 0 ||
            !rango.ingresos.equals(dec(String(libro!.ingresos))) ||
            !rango.gastos.equals(dec(String(libro!.gastos)))
        ) {
            violaciones.push({
                invariante:
                    '28.resultados_de_renta_con_cuentas_internas (resultadosDelRango = el libro sin las cuentas internas)',
                detalle: {
                    empresa_id: empresaId,
                    ingresos: rango.ingresos.toFixed(2),
                    gastos: rango.gastos.toFixed(2),
                    libro,
                    internas: internas.map((r) => r.documento),
                },
            })
        }
    }

    // 3 · saldo del cliente (función del producto) = suma de su auxiliar, y Σ auxiliares = control
    const conMovimientos = clientes
        ? []
        : await filas(
              `SELECT DISTINCT m.cliente_id FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                WHERE m.cliente_id IS NOT NULL AND ${E('a.empresa_id')}`,
          )
    const lista = clientes ?? conMovimientos.map((f) => Number(f.cliente_id))
    const sumaAuxiliares = new Map<number, Dec>()
    for (const clienteId of lista) {
        const porEmpresa = await saldoClientePorEmpresa(clienteId)
        for (const empresaId of empresas) {
            const saldo = porEmpresa.get(empresaId) ?? CERO
            sumaAuxiliares.set(empresaId, (sumaAuxiliares.get(empresaId) ?? CERO).plus(saldo))
            const [auxiliar] = await filas(
                `SELECT coalesce(sum(m.debe - m.haber) FILTER (WHERE c.codigo = '${CXC}'), 0)::text AS cxc,
                        coalesce(sum(m.haber - m.debe) FILTER (WHERE c.codigo = '${ANTICIPOS}'), 0)::text AS anticipos
                   FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                   JOIN ledger.cuentas c ON c.id = m.cuenta_id
                  WHERE c.codigo IN ('${CXC}', '${ANTICIPOS}') AND m.cliente_id = ${clienteId} AND a.empresa_id = ${empresaId}`,
            )
            if (!dec(String(auxiliar!.cxc)).equals(saldo)) {
                violaciones.push({
                    invariante: '3.saldoCliente_distinto_del_auxiliar',
                    detalle: {
                        clienteId,
                        empresaId,
                        saldoCliente: saldo.toFixed(2),
                        auxiliar: auxiliar!.cxc,
                    },
                })
            }
            const anticipo = await saldoAnticipos(db.connection(), clienteId, empresaId)
            if (!dec(String(auxiliar!.anticipos)).equals(anticipo)) {
                violaciones.push({
                    invariante: '3.saldoAnticipos_distinto_del_auxiliar',
                    detalle: {
                        clienteId,
                        empresaId,
                        saldoAnticipos: anticipo.toFixed(2),
                        auxiliar: auxiliar!.anticipos,
                    },
                })
            }
        }
    }

    // 3 · antigüedad de CxC (reporte cartera-vencida al día de hoy): Σ tramos = total = auxiliar CxC
    for (const empresaId of empresas) {
        const reporte = await carteraVencida({ agrupar: 'cliente' }, undefined, {
            empresas: [empresaId],
            consolidado: false,
        })
        let tramos = CERO
        let total = CERO
        let vencido = CERO
        let porVencer = CERO
        for (const fila of reporte.filas as Array<Record<string, string>>) {
            if (clientes && !clientes.includes(Number(fila.grupo_id))) continue
            for (const k of ['por_vencer', 'dias_0_30', 'dias_31_60', 'dias_61_90', 'dias_mas_90']) {
                tramos = tramos.plus(dec(fila[k]))
            }
            total = total.plus(dec(fila.total))
            vencido = vencido.plus(dec(fila.vencido))
            porVencer = porVencer.plus(dec(fila.por_vencer))
        }
        const [cxc] = await filas(
            `SELECT coalesce(sum(m.debe - m.haber), 0)::text AS saldo
               FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
               JOIN ledger.cuentas c ON c.id = m.cuenta_id
              WHERE c.codigo = '${CXC}' AND a.empresa_id = ${empresaId} AND ${en('m.cliente_id', clientes)}`,
        )
        if (
            !tramos.equals(total) ||
            !porVencer.plus(vencido).equals(total) ||
            !total.equals(dec(String(cxc!.saldo)))
        ) {
            violaciones.push({
                invariante: '3.antiguedad_de_cxc_distinta_del_saldo (reporte cartera-vencida)',
                detalle: {
                    empresaId,
                    tramos: tramos.toFixed(2),
                    total: total.toFixed(2),
                    por_vencer_mas_vencido: porVencer.plus(vencido).toFixed(2),
                    auxiliar_cxc: cxc!.saldo,
                },
            })
        }
    }

    // 6 · consolidado = Σ empresas; cada empresa cuadra (debe = haber, activo = pasivo + resultado)
    const balance = await balanceSaldos({}, empresas)
    const sumaPorCuenta = new Map<string, Dec>()
    for (const seccion of balance.empresas) {
        if (!seccion.totales.cuadra) {
            violaciones.push({
                invariante: '1.balance_de_empresa_no_cuadra',
                detalle: { empresa_id: seccion.empresa_id, totales: seccion.totales },
            })
        }
        for (const cuenta of seccion.cuentas) {
            const clave = `${cuenta.codigo}|debe`
            sumaPorCuenta.set(clave, (sumaPorCuenta.get(clave) ?? CERO).plus(dec(cuenta.debe)))
            const claveH = `${cuenta.codigo}|haber`
            sumaPorCuenta.set(claveH, (sumaPorCuenta.get(claveH) ?? CERO).plus(dec(cuenta.haber)))
        }
        // Σ auxiliares (saldoCliente por empresa) = saldo de la cuenta de control en el balance
        if (!clientes && seccion.empresa_id !== null) {
            const control = seccion.cuentas.find((c) => c.codigo === CXC)
            const auxiliares = sumaAuxiliares.get(seccion.empresa_id) ?? CERO
            if (!dec(control?.saldo ?? '0').equals(auxiliares)) {
                violaciones.push({
                    invariante: '3.suma_auxiliares_distinta_de_cuenta_control',
                    detalle: {
                        empresa_id: seccion.empresa_id,
                        control: control?.saldo ?? '0.00',
                        auxiliares: auxiliares.toFixed(2),
                    },
                })
            }
        }
    }
    for (const cuenta of balance.total.cuentas) {
        const debe = sumaPorCuenta.get(`${cuenta.codigo}|debe`) ?? CERO
        const haber = sumaPorCuenta.get(`${cuenta.codigo}|haber`) ?? CERO
        if (!debe.equals(dec(cuenta.debe)) || !haber.equals(dec(cuenta.haber))) {
            violaciones.push({
                invariante: '6.consolidado_distinto_de_la_suma_de_empresas (balance)',
                detalle: {
                    cuenta: cuenta.codigo,
                    consolidado: [cuenta.debe, cuenta.haber],
                    suma: [debe, haber],
                },
            })
        }
    }
    if (!balance.total.totales.cuadra) {
        violaciones.push({ invariante: '6.consolidado_no_cuadra', detalle: balance.total.totales })
    }
    const resultados = await estadoResultados({ desde: '2000-01-01' }, empresas)
    const suma = resultados.empresas.reduce((s, e) => s.plus(dec(e.totales.resultado)), CERO)
    if (!suma.equals(dec(resultados.total.totales.resultado))) {
        violaciones.push({
            invariante: '6.consolidado_distinto_de_la_suma_de_empresas (estado de resultados)',
            detalle: { consolidado: resultados.total.totales.resultado, suma: suma.toFixed(2) },
        })
    }
    return violaciones
}

/** Falla la prueba con la lista de violaciones (vacía = el libro está bien). */
export async function afirmarLibro(
    assert: { deepEqual: (a: unknown, b: unknown, m?: string) => void },
    empresaId?: number | number[] | null,
    opciones: OpcionesVerificacion = {},
) {
    const violaciones = await verificarLibro(empresaId, opciones)
    assert.deepEqual(
        violaciones,
        [],
        `Invariantes contables rotos (empresa ${empresaId ?? 'todas'}):\n${JSON.stringify(violaciones, null, 2)}`,
    )
}

/*
|--------------------------------------------------------------------------
| Fotos: inmutabilidad y "dejar todo como estaba"
|--------------------------------------------------------------------------
*/

/**
 * Huella de cada asiento (cabecera y movimientos) y de cada fila de auditoría de las empresas dadas.
 * `compararFotoLibro(antes, despues)` exige que todo lo de antes siga idéntico después: nada se
 * editó ni se borró en `ledger` ni en `audit` (solo se agregan filas).
 */
export interface FotoLibro {
    asientos: Map<number, string>
    auditoria: Map<number, string>
    outbox: Map<number, string>
}

export async function fotoLibro(empresas: number[], desdeAuditoria = 0, desdeOutbox = 0): Promise<FotoLibro> {
    const asientos = await filas(
        `SELECT a.id, md5(concat_ws('|', a.empresa_id, a.fecha, a.descripcion, a.origen_tipo, a.origen_id, a.reversa_de,
                       a.created_at, string_agg(concat_ws(':', m.id, m.cuenta_id, m.cliente_id, m.debe, m.haber, m.impuesto_codigo, m.cuadricula), ',' ORDER BY m.id))) AS h
           FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
          WHERE ${en('a.empresa_id', empresas)}
          GROUP BY a.id`,
    )
    const auditoria = await filas(
        `SELECT id, md5(concat_ws('|', actor_tipo, actor_id, canal, accion, entidad_tipo, entidad_id, entrada::text,
                       resultado::text, error::text, request_id, created_at, empresa_id)) AS h
           FROM audit.acciones WHERE id > ${Number(desdeAuditoria)}`,
    )
    const outbox = await filas(
        `SELECT id, md5(concat_ws('|', evento, payload::text, created_at)) AS h FROM audit.outbox WHERE id > ${Number(desdeOutbox)}`,
    )
    const mapa = (lista: Fila[]) => new Map(lista.map((f) => [Number(f.id), String(f.h)]))
    return { asientos: mapa(asientos), auditoria: mapa(auditoria), outbox: mapa(outbox) }
}

/** Filas de antes que cambiaron o desaparecieron (debe quedar vacío). */
export function compararFotoLibro(antes: FotoLibro, despues: FotoLibro): Violacion[] {
    const violaciones: Violacion[] = []
    for (const [nombre, a, d] of [
        ['ledger.asientos/movimientos', antes.asientos, despues.asientos],
        ['audit.acciones', antes.auditoria, despues.auditoria],
        ['audit.outbox', antes.outbox, despues.outbox],
    ] as const) {
        const cambiadas: number[] = []
        for (const [id, huella] of a) {
            if (d.get(id) !== huella) cambiadas.push(id)
        }
        if (cambiadas.length > 0) {
            violaciones.push({
                invariante: `2.fila_editada_o_borrada (${nombre})`,
                detalle: cambiadas.slice(0, 20),
            })
        }
    }
    return violaciones
}

/**
 * Foto del estado contable visible de unas empresas: saldo de cada (cuenta, cliente) en su libro y
 * `pagado`/`estado` de cada factura. Dos fotos iguales = "todo quedó como estaba".
 */
export async function fotoEstado(empresas: number[]) {
    const saldos = await filas(
        `SELECT a.empresa_id, c.codigo, m.cliente_id, sum(m.debe - m.haber)::text AS saldo
           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
           JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE ${en('a.empresa_id', empresas)}
          GROUP BY 1, 2, 3 HAVING sum(m.debe - m.haber) <> 0
          ORDER BY 1, 2, 3`,
    )
    const facturas = await filas(
        `SELECT id, estado, pagado::text FROM billing.facturas WHERE ${en('empresa_id', empresas)} ORDER BY id`,
    )
    return { saldos, facturas }
}

/** Último id de audit.acciones y audit.outbox (para acotar las fotos a lo de una prueba). */
export async function marcasAuditoria() {
    const [fila] = await filas(
        `SELECT (SELECT coalesce(max(id), 0) FROM audit.acciones) AS acciones,
                (SELECT coalesce(max(id), 0) FROM audit.outbox) AS outbox`,
    )
    return { acciones: Number(fila!.acciones), outbox: Number(fila!.outbox) }
}

/** Cantidad de asientos de unas empresas (para afirmar que un rechazo no escribió nada). */
export async function contarAsientos(empresas: number[]): Promise<number> {
    const [fila] = await filas(
        `SELECT count(*)::int AS n FROM ledger.asientos WHERE ${en('empresa_id', empresas)}`,
    )
    return Number(fila!.n)
}

/**
 * Huella (filas + md5 del contenido) de cada tabla de `ledger`, `fiscal` y `audit`: dos huellas
 * iguales = nada se escribió (fase 8: tablero y comparador solo leen).
 */
export async function huellaTablas(): Promise<Record<string, string>> {
    const tablas = await filas(
        `SELECT table_schema || '.' || table_name AS t FROM information_schema.tables
          WHERE table_schema IN ('ledger', 'fiscal', 'audit') AND table_type = 'BASE TABLE' ORDER BY 1`,
    )
    const huella: Record<string, string> = {}
    for (const { t } of tablas) {
        const [fila] = await filas(
            `SELECT count(*)::text || ':' || coalesce(md5(string_agg(md5(x::text), '' ORDER BY md5(x::text))), '') AS h
               FROM ${String(t)} x`,
        )
        huella[String(t)] = String(fila!.h)
    }
    return huella
}
