import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado } from '#shared/errores'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import { paginar, type OpcionesPaginacion } from '#shared/paginacion'
import { dec, type Dec } from '#ledger/dinero'
import type { MetodoEgreso } from '#ledger/egresos'

/**
 * Anticipos a proveedores (B8 del plan de contabilidad, decisión 8 del PM). Lectura; las acciones
 * (`compras.registrar_anticipo`, `compras.aplicar_anticipo`, `compras.anular_anticipo`,
 * `compras.anular_aplicacion_anticipo`) viven en `actions/`.
 *
 * - Un anticipo es `1.1.16 Anticipos a proveedores (auxiliar) / Caja | Banco`: dinero que sale antes
 *   de la factura del proveedor. Solo inserción; anular = fila en `anticipos_proveedores_anulaciones`
 *   con su reverso (solo sin aplicaciones vigentes).
 * - Aplicarlo a una compra al crédito es `2.1.03 Proveedores / 1.1.16`, con el proveedor en las dos
 *   partidas; la compra baja su saldo como con un pago. Deshacer la aplicación = reverso.
 * - Saldo del anticipo = monto − aplicaciones vigentes (0 si está anulado). La suma de los saldos de
 *   los anticipos vigentes del proveedor = su auxiliar en `1.1.16`.
 */

export interface AplicacionAnticipoVista {
    id: number
    compra_id: number
    documento: string
    fecha: string
    monto: string
    estado: 'vigente' | 'anulada'
    anulado_en: Date | null
    motivo_anulacion: string | null
    asiento_id: number | null
    asiento_reverso_id: number | null
}

export interface AnticipoProveedorVista {
    id: number
    empresa_id: number
    proveedor_id: number
    proveedor_nombre: string
    fecha: string
    metodo: MetodoEgreso
    caja_id: number | null
    turno_id: number | null
    banco_id: number | null
    cuenta_bancaria_id: number | null
    cuenta_id: number
    cuenta_codigo: string
    monto: string
    /** monto − aplicaciones vigentes (0 si está anulado) */
    saldo: string
    aplicado: string
    referencia: string | null
    descripcion: string | null
    asiento_id: number | null
    estado: 'vigente' | 'anulado'
    anulado_en: Date | null
    motivo_anulacion: string | null
    asiento_reverso_id: number | null
    registrado_por: number | null
    registrado_por_nombre: string | null
    created_at: Date
    aplicaciones: AplicacionAnticipoVista[]
}

/** SQL de lo aplicado vigente del anticipo `alias`. */
export function sqlAplicadoAnticipo(alias: string): string {
    return `coalesce((SELECT sum(aa.monto) FROM ledger.anticipos_proveedores_aplicaciones aa
                       WHERE aa.anticipo_id = ${alias}.id
                         AND NOT EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_aplicaciones_anulaciones x
                                          WHERE x.aplicacion_id = aa.id)), 0)`
}

/** SQL del saldo del anticipo `alias` (0 si está anulado). */
export function sqlSaldoAnticipo(alias: string): string {
    return `(CASE WHEN EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_anulaciones xa WHERE xa.anticipo_id = ${alias}.id)
                  THEN 0 ELSE ${alias}.monto - ${sqlAplicadoAnticipo(alias)} END)`
}

function consulta(cliente: QueryClientContract) {
    return cliente
        .from('ledger.anticipos_proveedores as ap')
        .join('ledger.proveedores as p', 'p.id', 'ap.proveedor_id')
        .join('ledger.cuentas as c', 'c.id', 'ap.cuenta_id')
        .leftJoin('ledger.anticipos_proveedores_anulaciones as an', 'an.anticipo_id', 'ap.id')
        .select(
            'ap.id',
            'ap.empresa_id',
            'ap.proveedor_id',
            'p.nombre as proveedor_nombre',
            cliente.raw(`to_char(ap.fecha, 'YYYY-MM-DD') as fecha`),
            'ap.metodo',
            'ap.caja_id',
            'ap.turno_id',
            'ap.banco_id',
            'ap.cuenta_bancaria_id',
            'ap.cuenta_id',
            'c.codigo as cuenta_codigo',
            'ap.monto',
            cliente.raw(`(${sqlSaldoAnticipo('ap')})::numeric(14,2)::text as saldo`),
            cliente.raw(`(${sqlAplicadoAnticipo('ap')})::numeric(14,2)::text as aplicado`),
            'ap.referencia',
            'ap.descripcion',
            cliente.raw(
                `(SELECT a.id FROM ledger.asientos a WHERE a.origen_tipo = 'anticipo_proveedor' AND a.origen_id = ap.id
                     AND a.reversa_de IS NULL ORDER BY a.id LIMIT 1) as asiento_id`,
            ),
            cliente.raw(`case when an.id is null then 'vigente' else 'anulado' end as estado`),
            'an.anulado_en',
            'an.motivo as motivo_anulacion',
            'an.asiento_id as asiento_reverso_id',
            'ap.registrado_por',
            cliente.raw(
                '(SELECT u.nombre FROM core.usuarios u WHERE u.id = ap.registrado_por) as registrado_por_nombre',
            ),
            'ap.created_at',
        )
}

type Fila = Omit<AnticipoProveedorVista, 'aplicaciones'>

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))

async function completar(cliente: QueryClientContract, filas: Fila[]): Promise<AnticipoProveedorVista[]> {
    if (filas.length === 0) return []
    const aplicaciones = (await cliente
        .from('ledger.anticipos_proveedores_aplicaciones as aa')
        .join('ledger.compras as c', 'c.id', 'aa.compra_id')
        .leftJoin('ledger.anticipos_proveedores_aplicaciones_anulaciones as x', 'x.aplicacion_id', 'aa.id')
        .whereIn(
            'aa.anticipo_id',
            filas.map((f) => Number(f.id)),
        )
        .orderBy('aa.id')
        .select(
            'aa.id',
            'aa.anticipo_id',
            'aa.compra_id',
            cliente.raw(`to_char(aa.fecha, 'YYYY-MM-DD') as fecha`),
            'aa.monto',
            cliente.raw(
                `c.tipo_documento || ' ' || CASE WHEN c.serie = '' THEN '' ELSE c.serie || '-' END || c.numero as documento`,
            ),
            cliente.raw(`case when x.id is null then 'vigente' else 'anulada' end as estado`),
            'x.anulado_en',
            'x.motivo as motivo_anulacion',
            'x.asiento_id as asiento_reverso_id',
            cliente.raw(
                `(SELECT a.id FROM ledger.asientos a WHERE a.origen_tipo = 'aplicacion_anticipo' AND a.origen_id = aa.id
                     AND a.reversa_de IS NULL ORDER BY a.id LIMIT 1) as asiento_id`,
            ),
        )) as Array<AplicacionAnticipoVista & { anticipo_id: number }>
    return filas.map((f) => ({
        ...f,
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        proveedor_id: Number(f.proveedor_id),
        caja_id: n(f.caja_id),
        turno_id: n(f.turno_id),
        banco_id: n(f.banco_id),
        cuenta_bancaria_id: n(f.cuenta_bancaria_id),
        cuenta_id: Number(f.cuenta_id),
        asiento_id: n(f.asiento_id),
        asiento_reverso_id: n(f.asiento_reverso_id),
        registrado_por: n(f.registrado_por),
        aplicaciones: aplicaciones
            .filter((a) => Number(a.anticipo_id) === Number(f.id))
            .map(({ anticipo_id: _a, ...a }) => ({
                ...a,
                id: Number(a.id),
                compra_id: Number(a.compra_id),
                asiento_id: n(a.asiento_id),
                asiento_reverso_id: n(a.asiento_reverso_id),
            })),
    }))
}

export async function verAnticipoProveedor(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<AnticipoProveedorVista> {
    const fila = (await consulta(cliente).where('ap.id', id).first()) as Fila | null
    if (!fila) throw new NoEncontrado(`El anticipo a proveedor ${id} no existe`)
    const [vista] = await completar(cliente, [fila])
    return vista!
}

export interface FiltrosAnticiposProveedores extends OpcionesPaginacion {
    proveedor_id?: number
    estado?: 'vigente' | 'anulado'
    /** solo los vigentes con saldo por aplicar */
    con_saldo?: boolean
}

export async function listarAnticiposProveedores(
    filtros: FiltrosAnticiposProveedores,
    empresas: number[] | null,
) {
    const q = consulta(db.connection())
        .if(filtros.proveedor_id, (x) => x.where('ap.proveedor_id', filtros.proveedor_id!))
        .if(filtros.estado === 'anulado', (x) => x.whereNotNull('an.id'))
        .if(filtros.estado === 'vigente', (x) => x.whereNull('an.id'))
        .if(filtros.con_saldo === true, (x) => x.whereRaw(`${sqlSaldoAnticipo('ap')} > 0`))
    filtrarPorEmpresa(q, empresas, (x, ids) => x.whereIn('ap.empresa_id', ids))
    const pagina = await paginar<Fila>(q, filtros, { columna: 'ap.id' })
    return { data: await completar(db.connection(), pagina.data), nextCursor: pagina.nextCursor }
}

/** Empresa y caja de un anticipo (para el ACL de la ruta). */
export async function empresaDeAnticipo(
    id: number,
): Promise<{ empresa_id: number; caja: Array<number | null> }> {
    const fila = await db
        .from('ledger.anticipos_proveedores')
        .where('id', id)
        .select('empresa_id', 'caja_id')
        .first()
    if (!fila) throw new NoEncontrado(`El anticipo a proveedor ${id} no existe`)
    return {
        empresa_id: Number(fila.empresa_id),
        caja: [fila.caja_id === null ? null : Number(fila.caja_id)],
    }
}

/** Empresa de una aplicación de anticipo (para el ACL de la ruta). */
export async function empresaDeAplicacionAnticipo(id: number): Promise<{ empresa_id: number }> {
    const fila = await db
        .from('ledger.anticipos_proveedores_aplicaciones as aa')
        .join('ledger.anticipos_proveedores as ap', 'ap.id', 'aa.anticipo_id')
        .where('aa.id', id)
        .select('ap.empresa_id')
        .first()
    if (!fila) throw new NoEncontrado(`La aplicación de anticipo ${id} no existe`)
    return { empresa_id: Number(fila.empresa_id) }
}

/** Saldo vigente de un anticipo dentro de la transacción. */
export async function saldoAnticipo(cliente: QueryClientContract, anticipoId: number): Promise<Dec> {
    const fila = (await cliente
        .from('ledger.anticipos_proveedores as ap')
        .where('ap.id', anticipoId)
        .select(cliente.raw(`(${sqlSaldoAnticipo('ap')})::numeric(14,2)::text as saldo`))
        .first()) as { saldo: string } | null
    return dec(fila?.saldo ?? '0')
}

/** Saldo de anticipos vigentes de un proveedor (lo que se le puede aplicar). */
export async function saldoAnticiposProveedor(
    proveedorId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<Dec> {
    const fila = (await cliente
        .from('ledger.anticipos_proveedores as ap')
        .where('ap.proveedor_id', proveedorId)
        .select(cliente.raw(`coalesce(sum(${sqlSaldoAnticipo('ap')}), 0)::numeric(14,2)::text as saldo`))
        .first()) as { saldo: string }
    return dec(fila.saldo)
}
