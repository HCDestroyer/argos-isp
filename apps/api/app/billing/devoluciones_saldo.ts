import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { Conflicto, NoEncontrado } from '#shared/errores'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import { paginar, type OpcionesPaginacion } from '#shared/paginacion'

/**
 * Devoluciones de saldo a favor (B5 del plan de contabilidad, §5.6 punto 5, corrige E7). Lectura y
 * la condición que usa `aplicarAnticipos` para no aplicar dos veces lo ya devuelto.
 *
 * Una devolución sale del remanente de sus fuentes (pagos con excedente, saldos iniciales a favor y
 * notas de crédito con saldo a favor, en ese orden y la más antigua primero) y queda anotada en
 * `billing.devoluciones_saldo_fuentes`. Anulada, sus fuentes vuelven a tener remanente.
 */

type Fuente = 'pago_id' | 'saldo_inicial_id' | 'nota_credito_id'

/** SQL: lo devuelto (vigente) de la fuente `columna = expresion`. */
export function sqlDevueltoDe(fuente: Fuente, expresion: string): string {
    return `(SELECT coalesce(sum(df.monto), 0) FROM billing.devoluciones_saldo_fuentes df
              WHERE df.${fuente} = ${expresion}
                AND NOT EXISTS (SELECT 1 FROM billing.devoluciones_saldo_anulaciones da WHERE da.devolucion_id = df.devolucion_id))`
}

export interface DevolucionSaldoVista {
    id: number
    empresa_id: number
    cliente_id: number
    cliente_nombre: string
    /** código estable del cliente (`C-000233`) */
    cliente_codigo: string
    monto: string
    metodo: 'transferencia' | 'cheque'
    cuenta_bancaria_id: number
    cuenta_id: number
    cuenta_codigo: string
    cuenta_nombre: string
    referencia: string
    motivo: string
    fecha: string
    asiento_id: number
    estado: 'vigente' | 'anulada'
    anulada_en: Date | null
    motivo_anulacion: string | null
    fuentes: Array<{ tipo: 'pago' | 'saldo_inicial' | 'nota_credito'; id: number; monto: string }>
    registrado_por: number | null
    registrado_por_nombre: string | null
    created_at: Date
}

function consulta(cliente: QueryClientContract) {
    return cliente
        .from('billing.devoluciones_saldo as d')
        .join('core.clientes as c', 'c.id', 'd.cliente_id')
        .join('ledger.cuentas as cu', 'cu.id', 'd.cuenta_id')
        .leftJoin('billing.devoluciones_saldo_anulaciones as a', 'a.devolucion_id', 'd.id')
        .select(
            'd.id',
            'd.empresa_id',
            'd.cliente_id',
            'c.nombre as cliente_nombre',
            'c.codigo as cliente_codigo',
            'd.monto',
            'd.metodo',
            'd.cuenta_bancaria_id',
            'd.cuenta_id',
            'cu.codigo as cuenta_codigo',
            'cu.nombre as cuenta_nombre',
            'd.referencia',
            'd.motivo',
            cliente.raw(`to_char(d.fecha, 'YYYY-MM-DD') as fecha`),
            cliente.raw(
                `(SELECT x.id FROM ledger.asientos x WHERE x.origen_tipo = 'devolucion_saldo' AND x.origen_id = d.id AND x.reversa_de IS NULL ORDER BY x.id LIMIT 1) as asiento_id`,
            ),
            'a.anulado_en as anulada_en',
            'a.motivo as motivo_anulacion',
            cliente.raw(`coalesce((
                SELECT json_agg(json_build_object(
                    'tipo', CASE WHEN f.pago_id IS NOT NULL THEN 'pago'
                                 WHEN f.saldo_inicial_id IS NOT NULL THEN 'saldo_inicial'
                                 ELSE 'nota_credito' END,
                    'id', coalesce(f.pago_id, f.saldo_inicial_id, f.nota_credito_id),
                    'monto', f.monto::text) ORDER BY f.id)
                  FROM billing.devoluciones_saldo_fuentes f WHERE f.devolucion_id = d.id), '[]'::json) as fuentes`),
            'd.registrado_por',
            cliente.raw(
                '(SELECT u.nombre FROM core.usuarios u WHERE u.id = d.registrado_por) as registrado_por_nombre',
            ),
            'd.created_at',
        )
}

function conEstado(fila: Omit<DevolucionSaldoVista, 'estado'>): DevolucionSaldoVista {
    return {
        ...fila,
        id: Number(fila.id),
        empresa_id: Number(fila.empresa_id),
        cliente_id: Number(fila.cliente_id),
        estado: fila.anulada_en ? 'anulada' : 'vigente',
    }
}

export async function verDevolucionSaldo(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<DevolucionSaldoVista> {
    const fila = await consulta(cliente).where('d.id', id).first()
    if (!fila) throw new NoEncontrado(`La devolución ${id} no existe`)
    return conEstado(fila)
}

export async function listarDevolucionesSaldo(
    filtros: OpcionesPaginacion & { cliente_id?: number; estado?: 'vigente' | 'anulada' },
    empresas: number[] | null,
) {
    const q = consulta(db.connection())
    if (filtros.cliente_id !== undefined) q.where('d.cliente_id', filtros.cliente_id)
    if (filtros.estado === 'vigente') q.whereNull('a.id')
    if (filtros.estado === 'anulada') q.whereNotNull('a.id')
    filtrarPorEmpresa(q, empresas, (x, ids) => x.whereIn('d.empresa_id', ids))
    const pagina = await paginar<Omit<DevolucionSaldoVista, 'estado'>>(q, filtros, { columna: 'd.id' })
    return { ...pagina, data: pagina.data.map(conEstado) }
}

/**
 * 409 `con_devolucion` si la fuente tiene una devolución vigente: anularla dejaría el saldo a
 * favor negativo. Primero se anula la devolución (`POST /devoluciones-saldo/:id/anular`).
 */
export async function exigirSinDevolucion(
    cliente: QueryClientContract,
    fuente: Fuente,
    id: number,
    documento: string,
): Promise<void> {
    const fila = (await cliente
        .from('billing.devoluciones_saldo_fuentes as df')
        .where(`df.${fuente}`, id)
        .whereNotExists((q) =>
            q
                .from('billing.devoluciones_saldo_anulaciones as da')
                .whereRaw('da.devolucion_id = df.devolucion_id'),
        )
        .select('df.devolucion_id')
        .first()) as { devolucion_id: number } | null
    if (fila) {
        throw new Conflicto(
            `${documento} tiene saldo a favor devuelto al cliente (devolución ${fila.devolucion_id}): anula primero la devolución`,
            'con_devolucion',
            'Con devolución de saldo',
        )
    }
}
