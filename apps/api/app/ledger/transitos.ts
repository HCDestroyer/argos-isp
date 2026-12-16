import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado } from '#shared/errores'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import { paginar, type OpcionesPaginacion } from '#shared/paginacion'
import { CERO, aTexto, dec } from '#ledger/dinero'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'

/**
 * Fondos en tránsito (`1.1.11`, contrato de localización fiscal §10.3): depósitos de caja y
 * traslados entre cuentas propias, desde que salen hasta que el extracto del banco de destino
 * los concilia (`ledger.transitos_acreditados`). Lectura.
 *
 * Invariante (check `fondos_transito`): saldo de `1.1.11` de la empresa = Σ depósitos y traslados
 * sin acreditar.
 */

export type TipoTransito = 'deposito' | 'traslado'

export interface DepositoVista {
    id: number
    empresa_id: number
    /** caja de la que salió (null en un depósito desde la custodia sin caja) */
    caja_id: number | null
    caja_nombre: string | null
    /** turno del que salió el efectivo (null si salió de la custodia, B1) */
    turno_id: number | null
    /** B1: `turno` (efectivo de un turno abierto) o `custodia` (de quien dijo «Recibí») */
    origen: 'turno' | 'custodia'
    custodio_id: number | null
    custodio_nombre: string | null
    cuenta_id: number
    cuenta_codigo: string
    cuenta_nombre: string
    cuenta_bancaria_id: number | null
    banco_id: number | null
    monto: string
    boleta: string
    fecha: string
    estado: 'en_transito' | 'acreditado'
    /** B5: se anuló antes de llegar al banco (`POST /depositos/:id/anular`) */
    anulado: boolean
    acreditado_en: string | null
    /** B5: cuándo se anuló y por qué (null si sigue vigente) */
    anulado_en: Date | null
    motivo_anulacion: string | null
    /** B5: quién lo anuló (null si vigente) */
    anulado_por: number | null
    anulado_por_nombre: string | null
    /** foto o PDF de la boleta (opcional): se lee en GET /depositos/:id/archivo */
    con_archivo: boolean
    archivo_tipo: string | null
    archivo_tamano: number | null
    archivo_nombre: string | null
    registrado_por: number | null
    /** nombre de quien lo registró (null si el usuario ya no existe o fue el sistema) */
    registrado_por_nombre: string | null
    /** cajero del turno del que salió (quien abrió el turno); null desde la custodia */
    turno_cajero_id: number | null
    turno_cajero_nombre: string | null
    /** asiento del depósito (1.1.11 / Caja o 1.1.15) y, si se anuló, su reverso */
    asiento_id: number | null
    asiento_reverso_id: number | null
    /** diferencia de conciliación que lo usa y espera aprobación (no se puede anular mientras tanto) */
    diferencia_pendiente_id: number | null
    created_at: Date
}

export interface TrasladoVista {
    id: number
    empresa_id: number
    cuenta_origen_id: number
    cuenta_origen_codigo: string
    cuenta_destino_id: number
    cuenta_destino_codigo: string
    monto: string
    fecha: string
    referencia: string
    estado: 'en_transito' | 'acreditado'
    acreditado_en: string | null
    registrado_por: number | null
    created_at: Date
}

function acreditado(cliente: QueryClientContract, tipo: TipoTransito, alias: string) {
    return cliente.raw(
        `(SELECT to_char(x.fecha, 'YYYY-MM-DD') FROM ledger.transitos_acreditados x
           WHERE x.tipo = '${tipo}' AND x.documento_id = ${alias}.id AND NOT EXISTS (SELECT 1 FROM ledger.transitos_reatribuciones rr WHERE rr.acreditado_id = x.id)) as acreditado_en`,
    )
}

function consultaDepositos(cliente: QueryClientContract) {
    return cliente
        .from('ledger.depositos as d')
        .leftJoin('ledger.cajas as cj', 'cj.id', 'd.caja_id')
        .join('ledger.cuentas as c', 'c.id', 'd.cuenta_id')
        .select(
            'd.id',
            'd.empresa_id',
            'd.caja_id',
            'cj.nombre as caja_nombre',
            'd.turno_id',
            'd.origen',
            'd.custodio_id',
            cliente.raw(
                '(SELECT u.nombre FROM core.usuarios u WHERE u.id = d.custodio_id) AS custodio_nombre',
            ),
            'd.cuenta_id',
            'c.codigo as cuenta_codigo',
            'c.nombre as cuenta_nombre',
            'd.cuenta_bancaria_id',
            'd.banco_id',
            'd.monto',
            'd.boleta',
            cliente.raw(`to_char(d.fecha, 'YYYY-MM-DD') as fecha`),
            acreditado(cliente, 'deposito', 'd'),
            cliente.raw(
                '(SELECT x.anulado_en FROM ledger.depositos_anulaciones x WHERE x.deposito_id = d.id) AS anulado_en',
            ),
            cliente.raw(
                '(SELECT x.motivo FROM ledger.depositos_anulaciones x WHERE x.deposito_id = d.id) AS motivo_anulacion',
            ),
            cliente.raw(
                '(SELECT x.anulado_por FROM ledger.depositos_anulaciones x WHERE x.deposito_id = d.id) AS anulado_por',
            ),
            cliente.raw(
                `(SELECT u.nombre FROM ledger.depositos_anulaciones x JOIN core.usuarios u ON u.id = x.anulado_por
                   WHERE x.deposito_id = d.id) AS anulado_por_nombre`,
            ),
            cliente.raw('(d.archivo IS NOT NULL) AS con_archivo'),
            'd.archivo_tipo',
            'd.archivo_tamano',
            'd.archivo_nombre',
            'd.registrado_por',
            cliente.raw(
                '(SELECT u.nombre FROM core.usuarios u WHERE u.id = d.registrado_por) AS registrado_por_nombre',
            ),
            cliente.raw(
                '(SELECT ct.abierto_por FROM ledger.cajas_turnos ct WHERE ct.id = d.turno_id) AS turno_cajero_id',
            ),
            cliente.raw(
                `(SELECT u.nombre FROM ledger.cajas_turnos ct JOIN core.usuarios u ON u.id = ct.abierto_por
                   WHERE ct.id = d.turno_id) AS turno_cajero_nombre`,
            ),
            cliente.raw(
                `(SELECT a.id FROM ledger.asientos a WHERE a.origen_tipo = 'deposito' AND a.origen_id = d.id
                     AND a.reversa_de IS NULL ORDER BY a.id LIMIT 1) AS asiento_id`,
            ),
            cliente.raw(
                '(SELECT x.asiento_id FROM ledger.depositos_anulaciones x WHERE x.deposito_id = d.id) AS asiento_reverso_id',
            ),
            // la del 409 `deposito_en_aprobacion` de `cajas.anular_deposito` (solo las que piden aprobación)
            cliente.raw(
                `(SELECT dc.id FROM billing.diferencias_conciliacion dc
                   WHERE dc.requiere_aprobacion
                     AND dc.solicitud -> 'depositos' @> to_jsonb(d.id)
                     AND NOT EXISTS (SELECT 1 FROM billing.diferencias_conciliacion_decisiones k WHERE k.diferencia_id = dc.id)
                   ORDER BY dc.id LIMIT 1) AS diferencia_pendiente_id`,
            ),
            'd.created_at',
        )
}

function consultaTraslados(cliente: QueryClientContract) {
    return cliente
        .from('ledger.traslados as t')
        .join('ledger.cuentas as co', 'co.id', 't.cuenta_origen_id')
        .join('ledger.cuentas as cd', 'cd.id', 't.cuenta_destino_id')
        .select(
            't.id',
            't.empresa_id',
            't.cuenta_origen_id',
            'co.codigo as cuenta_origen_codigo',
            't.cuenta_destino_id',
            'cd.codigo as cuenta_destino_codigo',
            't.monto',
            cliente.raw(`to_char(t.fecha, 'YYYY-MM-DD') as fecha`),
            't.referencia',
            acreditado(cliente, 'traslado', 't'),
            't.registrado_por',
            't.created_at',
        )
}

const numeroONulo = (v: unknown) => (v === null || v === undefined ? null : Number(v))

function conEstado<T extends { acreditado_en: string | null; anulado_en?: Date | null }>(fila: T) {
    const ids =
        'asiento_id' in fila
            ? {
                  turno_cajero_id: numeroONulo((fila as Record<string, unknown>).turno_cajero_id),
                  anulado_por: numeroONulo((fila as Record<string, unknown>).anulado_por),
                  asiento_id: numeroONulo((fila as Record<string, unknown>).asiento_id),
                  asiento_reverso_id: numeroONulo((fila as Record<string, unknown>).asiento_reverso_id),
                  diferencia_pendiente_id: numeroONulo(
                      (fila as Record<string, unknown>).diferencia_pendiente_id,
                  ),
              }
            : {}
    return {
        ...fila,
        ...ids,
        estado: fila.acreditado_en ? ('acreditado' as const) : ('en_transito' as const),
        // B5: solo los depósitos se anulan (los traslados no traen anulado_en)
        ...('anulado_en' in fila ? { anulado: fila.anulado_en !== null } : {}),
    }
}

/** Condición SQL (B5): el depósito `alias` no está anulado. */
export const SQL_DEPOSITO_VIGENTE = (alias: string) =>
    `NOT EXISTS (SELECT 1 FROM ledger.depositos_anulaciones xa WHERE xa.deposito_id = ${alias}.id)`

export async function verDeposito(id: number, cliente: QueryClientContract = db.connection()) {
    const fila = await consultaDepositos(cliente).where('d.id', id).first()
    if (!fila) throw new NoEncontrado(`El depósito ${id} no existe`)
    return conEstado(fila) as DepositoVista
}

export async function verTraslado(id: number, cliente: QueryClientContract = db.connection()) {
    const fila = await consultaTraslados(cliente).where('t.id', id).first()
    if (!fila) throw new NoEncontrado(`El traslado ${id} no existe`)
    return conEstado(fila) as TrasladoVista
}

type FiltrosTransito = OpcionesPaginacion & { estado?: 'en_transito' | 'acreditado' }

function filtrarEstado(tipo: TipoTransito, alias: string, estado: FiltrosTransito['estado']) {
    return (q: { whereRaw: (sql: string) => unknown }) => {
        const existe = `EXISTS (SELECT 1 FROM ledger.transitos_acreditados x WHERE x.tipo = '${tipo}' AND x.documento_id = ${alias}.id AND NOT EXISTS (SELECT 1 FROM ledger.transitos_reatribuciones rr WHERE rr.acreditado_id = x.id))`
        // B5: solo los depósitos se anulan; un traslado nunca está anulado
        const vigente = tipo === 'deposito' ? SQL_DEPOSITO_VIGENTE(alias) : 'TRUE'
        if (estado === 'acreditado') q.whereRaw(existe)
        if (estado === 'en_transito') q.whereRaw(`NOT ${existe} AND ${vigente}`)
    }
}

export async function listarDepositos(
    filtros: FiltrosTransito & { caja_id?: number; turno_id?: number; anulados?: 'incluir' | 'solo' },
    empresas: number[] | null,
) {
    const consulta = consultaDepositos(db.connection())
    filtrarEstado('deposito', 'd', filtros.estado)(consulta)
    // B5: sin `anulados`, solo los vigentes; `incluir` los muestra con anulado = true; `solo`, únicamente esos
    if (filtros.anulados === undefined) consulta.whereRaw(SQL_DEPOSITO_VIGENTE('d'))
    if (filtros.anulados === 'solo') consulta.whereRaw(`NOT ${SQL_DEPOSITO_VIGENTE('d')}`)
    if (filtros.caja_id !== undefined) consulta.where('d.caja_id', filtros.caja_id)
    if (filtros.turno_id !== undefined) consulta.where('d.turno_id', filtros.turno_id)
    filtrarPorEmpresa(consulta, empresas, (q, ids) => q.whereIn('d.empresa_id', ids))
    const pagina = await paginar<DepositoVista>(consulta, filtros, { columna: 'd.id' })
    return { ...pagina, data: pagina.data.map(conEstado) }
}

export async function listarTraslados(filtros: FiltrosTransito, empresas: number[] | null) {
    const consulta = consultaTraslados(db.connection())
    filtrarEstado('traslado', 't', filtros.estado)(consulta)
    filtrarPorEmpresa(consulta, empresas, (q, ids) => q.whereIn('t.empresa_id', ids))
    const pagina = await paginar<TrasladoVista>(consulta, filtros, { columna: 't.id' })
    return { ...pagina, data: pagina.data.map(conEstado) }
}

/** Efectivo depositado al banco desde un turno; baja el esperado del cierre como un egreso (sin los anulados, B5). */
export async function depositosDelTurno(cliente: QueryClientContract, turnoId: number): Promise<string> {
    const fila = (await cliente
        .from('ledger.depositos as d')
        .where('d.turno_id', turnoId)
        .whereRaw(SQL_DEPOSITO_VIGENTE('d'))
        .select(cliente.raw('coalesce(sum(monto), 0)::text as total'))
        .first()) as { total: string }
    return fila.total
}

/**
 * Condición SQL: el depósito `alias` sigue en camino: no está anulado (B5) y aún no se acreditó en
 * el banco (o su acreditación se reatribuyó).
 */
export const SQL_DEPOSITO_SIN_ACREDITAR = (alias: string) =>
    `${SQL_DEPOSITO_VIGENTE(alias)} AND NOT EXISTS (SELECT 1 FROM ledger.transitos_acreditados x WHERE x.tipo = 'deposito' AND x.documento_id = ${alias}.id AND NOT EXISTS (SELECT 1 FROM ledger.transitos_reatribuciones rr WHERE rr.acreditado_id = x.id))`

export interface DepositosEnCamino {
    cantidad: number
    monto: string
    /** fecha (YYYY-MM-DD) del depósito más viejo que el banco aún no muestra; null si no hay */
    mas_viejo: string | null
}

/** Depósitos de caja sin acreditar de las empresas (el aviso «el banco aún no los muestra» del inicio de contabilidad). */
export async function depositosEnCamino(
    empresas: number[],
    cliente: QueryClientContract = db.connection(),
): Promise<DepositosEnCamino> {
    const { rows } = (await cliente.rawQuery(
        `SELECT count(*)::int AS cantidad, coalesce(sum(d.monto), 0)::numeric(14,2)::text AS monto,
                to_char(min(d.fecha), 'YYYY-MM-DD') AS mas_viejo
           FROM ledger.depositos d
          WHERE d.empresa_id = ANY(?::bigint[]) AND ${SQL_DEPOSITO_SIN_ACREDITAR('d')}`,
        [empresas],
    )) as { rows: Array<{ cantidad: number; monto: string; mas_viejo: string | null }> }
    return rows[0]!
}

export interface ResumenTransito {
    empresa_id: number
    /** saldo de 1.1.11 en el libro de la empresa */
    saldo_libro: string
    /** Σ depósitos y traslados sin acreditar */
    pendiente: string
    diferencia: string
    cuadra: boolean
    depositos: number
    traslados: number
}

/** Check `fondos_transito` por empresa (§10.5): 1.1.11 = depósitos y traslados sin conciliar. */
export async function resumenFondosEnTransito(
    empresas: number[] | null,
    cliente: QueryClientContract = db.connection(),
): Promise<ResumenTransito[]> {
    const ids =
        empresas ??
        ((await cliente.from('core.empresas').orderBy('id').select('id')) as Array<{ id: number }>).map((e) =>
            Number(e.id),
        )
    const salida: ResumenTransito[] = []
    for (const empresaId of ids) {
        const libro = (await cliente
            .from('ledger.movimientos as m')
            .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
            .join('ledger.cuentas as c', 'c.id', 'm.cuenta_id')
            .where('c.codigo', CUENTAS_GT.FONDOS_EN_TRANSITO)
            .where('a.empresa_id', empresaId)
            .select(cliente.raw('coalesce(sum(m.debe - m.haber), 0)::text as saldo'))
            .first()) as { saldo: string }
        const pendientes = (await cliente.rawQuery(
            `SELECT tipo, count(*)::int AS n, coalesce(sum(monto), 0)::text AS monto FROM (
                 SELECT 'deposito' AS tipo, d.monto FROM ledger.depositos d
                  WHERE d.empresa_id = ? AND ${SQL_DEPOSITO_SIN_ACREDITAR('d')}
                 UNION ALL
                 SELECT 'traslado', t.monto FROM ledger.traslados t
                  WHERE t.empresa_id = ? AND NOT EXISTS (SELECT 1 FROM ledger.transitos_acreditados x WHERE x.tipo = 'traslado' AND x.documento_id = t.id AND NOT EXISTS (SELECT 1 FROM ledger.transitos_reatribuciones rr WHERE rr.acreditado_id = x.id))
             ) p GROUP BY tipo`,
            [empresaId, empresaId],
        )) as { rows: Array<{ tipo: TipoTransito; n: number; monto: string }> }
        const pendiente = pendientes.rows.reduce((s, f) => s.plus(f.monto), CERO)
        const diferencia = dec(libro.saldo).minus(pendiente)
        if (pendiente.isZero() && dec(libro.saldo).isZero() && empresas === null) continue
        salida.push({
            empresa_id: empresaId,
            saldo_libro: aTexto(libro.saldo),
            pendiente: aTexto(pendiente),
            diferencia: aTexto(diferencia),
            cuadra: diferencia.isZero(),
            depositos: pendientes.rows.find((f) => f.tipo === 'deposito')?.n ?? 0,
            traslados: pendientes.rows.find((f) => f.tipo === 'traslado')?.n ?? 0,
        })
    }
    return salida
}
