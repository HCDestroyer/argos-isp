import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { Problema, type ErrorCampo } from '#shared/errores'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import { CUENTAS, PAIS_PLAN } from '#ledger/plan_cuentas'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { siguienteCodigoSubcuenta } from '#ledger/subcuentas'
import { aTexto } from '#ledger/dinero'

/**
 * Cuentas de ingreso (diseño aprobado por el PM el 16 dic 2026; `contratos/cuentas-ingreso.md`): a qué
 * cuenta de ingreso va lo que se cobra, **por empresa**.
 *
 * - **La de siempre** (`billing.cuentas_ingreso`, `ambito = defecto`): una por tipo de cobro
 *   (`internet`, `cable`, `iptv`, `adicional`, `concepto`). Sin fila o con `cuenta_id` null es la de
 *   fábrica (`DE_FABRICA`: lo que se usaba antes, así nada cambia al instalar).
 * - **Propia**: la de un plan por componente (`ambito = plan`), la de un adicional (`adicional`) y la de
 *   un concepto de cargo (`billing.conceptos_cargo.cuenta_codigo`; null = la de siempre).
 * - **Emisión**: propia → la de siempre de la empresa → la de fábrica, y se guarda en
 *   `facturas_lineas.cuenta_codigo` de cada línea. Lo ya facturado no cambia (la cuenta quedó en su
 *   línea; las líneas viejas sin cuenta usan la de su tipo, `cuentaIngresoDeLinea`).
 * - **Permitidas** (decisión 1): cuentas imputables y activas de 4.1 y sus subcuentas, comunes o de la
 *   empresa, menos las del sistema (`CUENTAS_SISTEMA`). Nunca 4.2 ni la interna 4.3.01.
 * - **Fijas del sistema**: mora 4.1.02, cargo que no se factura 4.3.01 (B11), descuentos 5.1.01,
 *   sobrantes 4.1.04 y lealtad 4.1.05 / 4.1.06; la promoción de velocidad sigue la cuenta de su plan.
 */

export const CLAVES_DEFECTO = ['internet', 'cable', 'iptv', 'adicional', 'concepto'] as const
export type ClaveDefecto = (typeof CLAVES_DEFECTO)[number]
export const COMPONENTES = ['internet', 'cable', 'iptv'] as const
export type Componente = (typeof COMPONENTES)[number]
export const AMBITOS = ['defecto', 'plan', 'concepto', 'adicional'] as const
export type AmbitoCuenta = (typeof AMBITOS)[number]

/** La de fábrica de cada tipo de cobro: lo que usaba la emisión antes de esta pantalla. */
export const DE_FABRICA: Record<ClaveDefecto, string> = {
    internet: CUENTAS.INGRESOS_INTERNET,
    // P-N14: hasta que el contador cree sus subcuentas, cable e IPTV caen en internet (con aviso)
    cable: CUENTAS.INGRESOS_INTERNET,
    iptv: CUENTAS.INGRESOS_INTERNET,
    adicional: CUENTAS.OTROS_INGRESOS,
    concepto: CUENTAS.OTROS_INGRESOS,
}

/** Grupo de las cuentas que se pueden elegir. */
export const GRUPO_ASIGNABLE = '4.1'

/** Las de 4.1 que usa el sistema y no se eligen (mora, sobrantes, lealtad). */
export const CUENTAS_SISTEMA: readonly string[] = [
    CUENTAS.RECARGOS_MORA,
    CUENTAS.SOBRANTES_CAJA,
    CUENTAS_GT.INGRESOS_DIFERIDOS_LEALTAD,
    CUENTAS_GT.INGRESOS_PUNTOS,
]

export interface CuentaResumen {
    id: number
    codigo: string
    nombre: string
}

export interface FijaSistema {
    clave: string
    cuenta: CuentaResumen | null
    motivo: string
}

const FIJAS: Array<{ clave: string; codigo: string | null; motivo: string }> = [
    { clave: 'mora', codigo: CUENTAS.RECARGOS_MORA, motivo: 'Recargos por mora' },
    {
        clave: 'promocion_velocidad',
        codigo: null,
        motivo: 'La promoción de velocidad va a la cuenta de la mensualidad de su plan',
    },
    {
        clave: 'cargo_no_facturable',
        codigo: CUENTAS_GT.INGRESOS_INTERNOS,
        motivo: 'Cargo que no se factura (B11): cuenta interna',
    },
    { clave: 'descuentos', codigo: CUENTAS.DESCUENTOS, motivo: 'Descuentos, contra la cuenta de la línea' },
    { clave: 'sobrantes_caja', codigo: CUENTAS.SOBRANTES_CAJA, motivo: 'Sobrantes de caja' },
    {
        clave: 'lealtad_diferidos',
        codigo: CUENTAS_GT.INGRESOS_DIFERIDOS_LEALTAD,
        motivo: 'Ingresos diferidos por lealtad',
    },
    { clave: 'lealtad_puntos', codigo: CUENTAS_GT.INGRESOS_PUNTOS, motivo: 'Puntos canjeados o vencidos' },
]

/*
|--------------------------------------------------------------------------
| Validación de la cuenta elegida
|--------------------------------------------------------------------------
*/

/** Condición SQL de las cuentas que se pueden elegir (alias `c`), sin la empresa. */
export function sqlAsignable(alias = 'c'): string {
    const sistema = CUENTAS_SISTEMA.map((c) => `'${c}'`).join(', ')
    return `${alias}.pais = '${PAIS_PLAN}' AND ${alias}.tipo = 'ingreso' AND ${alias}.imputable
        AND NOT ${alias}.interna AND ${alias}.codigo LIKE '${GRUPO_ASIGNABLE}.%'
        AND ${alias}.codigo NOT IN (${sistema})`
}

/**
 * La cuenta `cuentaId` se puede asignar en la empresa: 422 en `campo` con `cuenta_no_permitida` (no es
 * de 4.1, no es imputable o es del sistema), `cuenta_inactiva` o `cuenta_de_otra_empresa`.
 */
export async function exigirCuentaAsignable(
    cliente: QueryClientContract,
    cuentaId: number,
    empresaId: number,
    campo = 'cuenta_id',
): Promise<CuentaResumen> {
    const cuenta = (await cliente
        .from('ledger.cuentas as c')
        .where('c.id', cuentaId)
        .select(
            'c.id',
            'c.codigo',
            'c.nombre',
            'c.activa',
            'c.empresa_id',
            cliente.raw(`(${sqlAsignable('c')}) as permitida`),
        )
        .first()) as {
        id: number
        codigo: string
        nombre: string
        activa: boolean
        empresa_id: number | null
        permitida: boolean
    } | null
    const fallo = (regla: string, mensaje: string) =>
        new ReglaCuenta(mensaje, regla, [{ field: campo, message: mensaje, rule: regla }])
    if (!cuenta || !cuenta.permitida) {
        throw fallo(
            'cuenta_no_permitida',
            cuenta
                ? `${cuenta.codigo} ${cuenta.nombre} no se puede elegir: solo cuentas de 4.1 y sus subcuentas, menos las del sistema (4.1.02, 4.1.04, 4.1.05, 4.1.06)`
                : `La cuenta ${cuentaId} no existe`,
        )
    }
    if (cuenta.empresa_id !== null && Number(cuenta.empresa_id) !== empresaId) {
        throw fallo('cuenta_de_otra_empresa', `${cuenta.codigo} ${cuenta.nombre} es de otra empresa`)
    }
    if (!cuenta.activa) {
        throw fallo('cuenta_inactiva', `${cuenta.codigo} ${cuenta.nombre} está inactiva`)
    }
    return { id: Number(cuenta.id), codigo: cuenta.codigo, nombre: cuenta.nombre }
}

/** 422 con el código propio de la regla (no `validacion`) y el campo en `errors[]`. */
export class ReglaCuenta extends Problema {
    constructor(detalle: string, codigo: string, errores: ErrorCampo[]) {
        super(422, codigo, 'Cuenta de ingreso no válida', detalle, errores)
    }
}

/*
|--------------------------------------------------------------------------
| Resolución en la emisión
|--------------------------------------------------------------------------
*/

/** La de siempre de la empresa para `clave` (la de fábrica si no la cambiaron). */
export async function cuentaDefecto(
    cliente: QueryClientContract,
    empresaId: number,
    clave: ClaveDefecto,
): Promise<string> {
    const fila = (await cliente
        .from('billing.cuentas_ingreso as ci')
        .join('ledger.cuentas as c', 'c.id', 'ci.cuenta_id')
        .where({ 'ci.empresa_id': empresaId, 'ci.ambito': 'defecto', 'ci.clave': clave })
        .select('c.codigo')
        .first()) as { codigo: string } | null
    return fila?.codigo ?? DE_FABRICA[clave]
}

async function propia(
    cliente: QueryClientContract,
    empresaId: number,
    ambito: 'plan' | 'adicional',
    referenciaId: number,
    componente: Componente | null,
): Promise<string | null> {
    const fila = (await cliente
        .from('billing.cuentas_ingreso as ci')
        .join('ledger.cuentas as c', 'c.id', 'ci.cuenta_id')
        .where({ 'ci.empresa_id': empresaId, 'ci.ambito': ambito, 'ci.referencia_id': referenciaId })
        .if(componente !== null, (q) => q.where('ci.componente', componente!))
        .select('c.codigo')
        .first()) as { codigo: string } | null
    return fila?.codigo ?? null
}

/** Componentes del plan (`network.planes.componentes`). */
export async function componentesDePlan(cliente: QueryClientContract, planId: number): Promise<Componente[]> {
    const fila = (await cliente.from('network.planes').where('id', planId).select('componentes').first()) as {
        componentes: Componente[] | null
    } | null
    return fila?.componentes?.length ? fila.componentes : ['internet']
}

/**
 * Componente de la línea única del plan: internet si el plan lo trae; si no, el primero (cable, IPTV).
 * La factura de hoy lleva una sola línea por el precio del plan; cuando T4 la desglose por componente
 * (`contratos/tipos-servicio.md`), cada línea usará la cuenta de su componente.
 */
export function componentePrincipal(componentes: readonly Componente[]): Componente {
    if (componentes.includes('internet')) return 'internet'
    return COMPONENTES.find((c) => componentes.includes(c)) ?? 'internet'
}

/** Cuenta de la mensualidad del plan en la empresa: propia del componente → la de siempre → fábrica. */
export async function cuentaDePlan(
    cliente: QueryClientContract,
    empresaId: number,
    planId: number,
    componente?: Componente,
): Promise<string> {
    const comp = componente ?? componentePrincipal(await componentesDePlan(cliente, planId))
    return (await propia(cliente, empresaId, 'plan', planId, comp)) ?? cuentaDefecto(cliente, empresaId, comp)
}

/** Cuenta de un adicional cobrado (`core.adicionales.id`). */
export async function cuentaDeAdicional(
    cliente: QueryClientContract,
    empresaId: number,
    adicionalId: number,
): Promise<string> {
    return (
        (await propia(cliente, empresaId, 'adicional', adicionalId, null)) ??
        cuentaDefecto(cliente, empresaId, 'adicional')
    )
}

/** Cuenta de un concepto de cargo: la suya (`cuenta_codigo`) o la de siempre de los conceptos. */
export async function cuentaDeConcepto(
    cliente: QueryClientContract,
    empresaId: number,
    cuentaCodigo: string | null,
): Promise<string> {
    return cuentaCodigo ?? cuentaDefecto(cliente, empresaId, 'concepto')
}

/** SQL: código vigente de la de siempre `clave` de la empresa en la columna `empresaSql`. */
export function sqlCuentaDefecto(empresaSql: string, clave: ClaveDefecto): string {
    return `coalesce((SELECT cd.codigo FROM billing.cuentas_ingreso cid JOIN ledger.cuentas cd ON cd.id = cid.cuenta_id
        WHERE cid.empresa_id = ${empresaSql} AND cid.ambito = 'defecto' AND cid.clave = '${clave}'), '${DE_FABRICA[clave]}')`
}

/*
|--------------------------------------------------------------------------
| Dónde se usa una cuenta (409 cuenta_asignada al desactivarla)
|--------------------------------------------------------------------------
*/

export interface UsoCuenta {
    empresa_id: number
    ambito: AmbitoCuenta
    clave: ClaveDefecto | null
    referencia_id: number | null
    componente: Componente | null
    nombre: string
}

const NOMBRE_DEFECTO: Record<ClaveDefecto, string> = {
    internet: 'La de siempre de la mensualidad de internet',
    cable: 'La de siempre de la mensualidad de cable',
    iptv: 'La de siempre de la mensualidad de IPTV',
    adicional: 'La de siempre de los servicios adicionales',
    concepto: 'La de siempre de los conceptos de cargo',
}

/** Dónde está asignada la cuenta (por su id o código), en todas sus empresas. */
export async function usosDeCuenta(cliente: QueryClientContract, cuentaId: number): Promise<UsoCuenta[]> {
    const filas = (await cliente
        .from('billing.cuentas_ingreso as ci')
        .leftJoin('network.planes as p', (j) =>
            j.on('p.id', 'ci.referencia_id').andOnVal('ci.ambito', 'plan'),
        )
        .leftJoin('core.adicionales as a', (j) =>
            j.on('a.id', 'ci.referencia_id').andOnVal('ci.ambito', 'adicional'),
        )
        .where('ci.cuenta_id', cuentaId)
        .orderBy('ci.id', 'asc')
        .select(
            'ci.empresa_id',
            'ci.ambito',
            'ci.clave',
            'ci.referencia_id',
            'ci.componente',
            'p.nombre as plan',
            'a.nombre as adicional',
        )) as Array<{
        ambito: 'defecto' | 'plan' | 'adicional'
        clave: ClaveDefecto | null
        referencia_id: number | null
        componente: Componente | null
        plan: string | null
        adicional: string | null
        empresa_id: number
    }>
    const conceptos = (await cliente
        .from('billing.conceptos_cargo as k')
        .join('ledger.cuentas as c', (j) => j.on('c.codigo', 'k.cuenta_codigo').andOnVal('c.pais', PAIS_PLAN))
        .where('c.id', cuentaId)
        .orderBy('k.id', 'asc')
        .select('k.id', 'k.nombre', 'k.empresa_id')) as Array<{
        id: number
        nombre: string
        empresa_id: number
    }>
    return [
        ...filas.map((f) => ({
            empresa_id: Number(f.empresa_id),
            ambito: f.ambito,
            clave: f.clave,
            referencia_id: f.referencia_id === null ? null : Number(f.referencia_id),
            componente: f.componente,
            nombre:
                f.ambito === 'defecto'
                    ? NOMBRE_DEFECTO[f.clave!]
                    : f.ambito === 'plan'
                      ? `Plan ${f.plan} (${f.componente})`
                      : `Adicional ${f.adicional}`,
        })),
        ...conceptos.map((k) => ({
            empresa_id: Number(k.empresa_id),
            ambito: 'concepto' as const,
            clave: null,
            referencia_id: Number(k.id),
            componente: null,
            nombre: `Concepto de cargo ${k.nombre}`,
        })),
    ]
}

/** El campo de `errors[]` de un uso: `defecto.internet`, `plan.12.cable`, `adicional.3`, `concepto.7`. */
export function campoDeUso(u: UsoCuenta): string {
    if (u.ambito === 'defecto') return `defecto.${u.clave}`
    if (u.ambito === 'plan') return `plan.${u.referencia_id}.${u.componente}`
    return `${u.ambito}.${u.referencia_id}`
}

/*
|--------------------------------------------------------------------------
| Lectura de la pantalla
|--------------------------------------------------------------------------
*/

export interface UsuarioResumen {
    id: number
    nombre: string
}

export interface AsignacionVista {
    cuenta: CuentaResumen
    /** true = cuenta propia; false = la de siempre */
    propia: boolean
    actualizado_por: UsuarioResumen | null
    actualizado_en: Date | null
    /** la que se manda al cambiarla (0 = nunca se asignó) */
    version: number
}

export interface DefectoVista {
    clave: ClaveDefecto
    cuenta: CuentaResumen
    /** true = la de fábrica (nadie la cambió) */
    de_fabrica: boolean
    /** cable e IPTV en la de fábrica (4.1.01): falta la cuenta del contador (P-N14) */
    falta_cuenta_contador: boolean
    /** cuántos planes, conceptos o adicionales la siguen */
    siguen: number
    version: number
    actualizado_por: UsuarioResumen | null
    actualizado_en: Date | null
}

export interface ResumenCuentasIngreso {
    empresa_id: number
    defectos: DefectoVista[]
    fijas: FijaSistema[]
    totales: { planes: number; conceptos: number; adicionales: number }
    /** cuántos de cada pestaña tienen cuenta propia (pedido de A4, 17 dic) */
    propias: { planes: number; conceptos: number; adicionales: number }
}

async function cuentasPorCodigo(
    cliente: QueryClientContract,
    codigos: string[],
): Promise<Map<string, CuentaResumen>> {
    const filas = (await cliente
        .from('ledger.cuentas')
        .where('pais', PAIS_PLAN)
        .whereIn('codigo', codigos.length > 0 ? codigos : [''])
        .select('id', 'codigo', 'nombre')) as CuentaResumen[]
    return new Map(filas.map((f) => [f.codigo, { id: Number(f.id), codigo: f.codigo, nombre: f.nombre }]))
}

/** Planes que ve la empresa: los activos y los que tienen servicios suyos sin retirar. */
function sqlPlanVisible(alias: string, empresaSql: string): string {
    return `(${alias}.activo OR EXISTS (SELECT 1 FROM core.servicios sv WHERE sv.plan_id = ${alias}.id
        AND sv.empresa_id = ${empresaSql} AND sv.estado <> 'retirado'))`
}

function usuario(id: number | null, nombre: string | null): UsuarioResumen | null {
    return id === null ? null : { id: Number(id), nombre: nombre ?? '' }
}

export async function resumenCuentasIngreso(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ResumenCuentasIngreso> {
    const filas = (await cliente
        .from('billing.cuentas_ingreso as ci')
        .leftJoin('ledger.cuentas as c', 'c.id', 'ci.cuenta_id')
        .leftJoin('core.usuarios as u', 'u.id', 'ci.actualizado_por')
        .where({ 'ci.empresa_id': empresaId, 'ci.ambito': 'defecto' })
        .select(
            'ci.clave',
            'ci.version',
            'ci.actualizado_por',
            'ci.actualizado_en',
            'u.nombre as usuario',
            'c.id as cuenta_id',
            'c.codigo',
            'c.nombre',
        )) as Array<{
        clave: ClaveDefecto
        version: number
        actualizado_por: number | null
        actualizado_en: Date
        usuario: string | null
        cuenta_id: number | null
        codigo: string | null
        nombre: string | null
    }>
    const porClave = new Map(filas.map((f) => [f.clave, f]))
    const fabrica = await cuentasPorCodigo(cliente, [
        ...new Set([...Object.values(DE_FABRICA), ...FIJAS.flatMap((f) => (f.codigo ? [f.codigo] : []))]),
    ])
    const e = Number(empresaId)
    const contar = async (sql: string, bindings: Array<string | number>) => {
        const r = (await cliente.rawQuery(sql, bindings)) as { rows: Array<{ n: string }> }
        return Number(r.rows[0]!.n)
    }
    const planesSiguen = (comp: Componente) =>
        contar(
            `SELECT count(*) AS n FROM network.planes p
              WHERE ${sqlPlanVisible('p', '?')} AND ? = ANY (p.componentes)
                AND NOT EXISTS (SELECT 1 FROM billing.cuentas_ingreso ci WHERE ci.empresa_id = ? AND ci.ambito = 'plan'
                                 AND ci.referencia_id = p.id AND ci.componente = ? AND ci.cuenta_id IS NOT NULL)`,
            [e, comp, e, comp],
        )
    const siguen: Record<ClaveDefecto, number> = {
        internet: await planesSiguen('internet'),
        cable: await planesSiguen('cable'),
        iptv: await planesSiguen('iptv'),
        adicional: await contar(
            `SELECT count(*) AS n FROM core.adicionales a WHERE a.empresa_id = ?
                AND NOT EXISTS (SELECT 1 FROM billing.cuentas_ingreso ci WHERE ci.empresa_id = a.empresa_id
                                 AND ci.ambito = 'adicional' AND ci.referencia_id = a.id AND ci.cuenta_id IS NOT NULL)`,
            [e],
        ),
        concepto: await contar(
            `SELECT count(*) AS n FROM billing.conceptos_cargo WHERE empresa_id = ? AND cuenta_codigo IS NULL AND facturable`,
            [e],
        ),
    }
    const defectos = CLAVES_DEFECTO.map((clave): DefectoVista => {
        const fila = porClave.get(clave)
        const propiaCuenta =
            fila?.cuenta_id !== null && fila?.cuenta_id !== undefined
                ? { id: Number(fila.cuenta_id), codigo: fila.codigo!, nombre: fila.nombre! }
                : null
        const cuenta = propiaCuenta ?? fabrica.get(DE_FABRICA[clave])!
        return {
            clave,
            cuenta,
            de_fabrica: propiaCuenta === null,
            falta_cuenta_contador: (clave === 'cable' || clave === 'iptv') && propiaCuenta === null,
            siguen: siguen[clave],
            version: fila ? Number(fila.version) : 0,
            actualizado_por: usuario(fila?.actualizado_por ?? null, fila?.usuario ?? null),
            actualizado_en: fila?.actualizado_en ?? null,
        }
    })
    const totales = {
        planes: await contar(`SELECT count(*) AS n FROM network.planes p WHERE ${sqlPlanVisible('p', '?')}`, [
            e,
        ]),
        conceptos: await contar(`SELECT count(*) AS n FROM billing.conceptos_cargo WHERE empresa_id = ?`, [
            e,
        ]),
        adicionales: await contar(`SELECT count(*) AS n FROM core.adicionales WHERE empresa_id = ?`, [e]),
    }
    // las mismas condiciones que el filtro `propia=true` de cada lista
    const propias = {
        planes: await contar(
            `SELECT count(*) AS n FROM network.planes p WHERE ${sqlPlanVisible('p', '?')}
                AND EXISTS (SELECT 1 FROM billing.cuentas_ingreso ci WHERE ci.empresa_id = ? AND ci.ambito = 'plan'
                             AND ci.referencia_id = p.id AND ci.cuenta_id IS NOT NULL)`,
            [e, e],
        ),
        conceptos: await contar(
            `SELECT count(*) AS n FROM billing.conceptos_cargo WHERE empresa_id = ? AND cuenta_codigo IS NOT NULL`,
            [e],
        ),
        adicionales: await contar(
            `SELECT count(*) AS n FROM core.adicionales a WHERE a.empresa_id = ?
                AND EXISTS (SELECT 1 FROM billing.cuentas_ingreso ci WHERE ci.empresa_id = a.empresa_id
                             AND ci.ambito = 'adicional' AND ci.referencia_id = a.id AND ci.cuenta_id IS NOT NULL)`,
            [e],
        ),
    }
    return {
        empresa_id: e,
        defectos,
        fijas: FIJAS.map((f) => ({
            clave: f.clave,
            cuenta: f.codigo ? (fabrica.get(f.codigo) ?? null) : null,
            motivo: f.motivo,
        })),
        totales,
        propias,
    }
}

export interface FiltrosAsignaciones extends OpcionesPaginacion {
    q?: string | null
    /** true = solo con cuenta propia; false = solo la de siempre */
    propia?: boolean | null
}

export interface PlanCuentasVista {
    plan_id: number
    nombre: string
    tipo_servicio: string
    /** tipo comercial: residencial, empresarial o dedicado */
    tipo: string
    /** precio de lista del plan (mensualidad con IVA) */
    precio: string
    activo: boolean
    /** servicios de la empresa con el plan, sin retirar */
    servicios: number
    componentes: Array<AsignacionVista & { componente: Componente }>
}

export interface ConceptoCuentaVista extends AsignacionVista {
    concepto_id: number
    nombre: string
    tipo: string
    activo: boolean
    /** B11: false = no se factura, va a 4.3.01 (no aplica la cuenta) */
    facturable: boolean
}

export interface AdicionalCuentaVista extends AsignacionVista {
    adicional_id: number
    nombre: string
    codigo: string
    activo: boolean
}

const COLUMNAS_ASIGNACION = (alias: string) => [
    `${alias}.version as asig_version`,
    `${alias}.actualizado_por as asig_por`,
    `${alias}.actualizado_en as asig_en`,
    `${alias}.cuenta_id as asig_cuenta_id`,
]

function texto(q: string | null | undefined): string | null {
    const limpio = q?.trim()
    return limpio ? `%${limpio.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
}

export async function listarPlanesCuentas(
    empresaId: number,
    filtros: FiltrosAsignaciones,
    cliente: QueryClientContract = db.connection(),
): Promise<Pagina<PlanCuentasVista>> {
    const e = Number(empresaId)
    const patron = texto(filtros.q)
    const propiaSql = `EXISTS (SELECT 1 FROM billing.cuentas_ingreso ci WHERE ci.empresa_id = ${e} AND ci.ambito = 'plan'
        AND ci.referencia_id = p.id AND ci.cuenta_id IS NOT NULL)`
    const consulta = cliente
        .from('network.planes as p')
        .whereRaw(sqlPlanVisible('p', String(e)))
        .if(patron !== null, (q) => q.whereILike('p.nombre', patron!))
        .if(filtros.propia === true, (q) => q.whereRaw(propiaSql))
        .if(filtros.propia === false, (q) => q.whereRaw(`NOT ${propiaSql}`))
        .select(
            'p.id',
            'p.nombre',
            'p.tipo_servicio',
            'p.tipo',
            cliente.raw('p.precio::text as precio'),
            'p.activo',
            'p.componentes',
            cliente.raw(
                `(SELECT count(*) FROM core.servicios sv WHERE sv.plan_id = p.id AND sv.empresa_id = ${e}
                    AND sv.estado <> 'retirado')::int as servicios`,
            ),
        )
    const pagina = (await paginar(consulta, filtros, { columna: 'p.id', direccion: 'asc' })) as Pagina<{
        id: number
        nombre: string
        tipo_servicio: string
        tipo: string
        precio: string
        activo: boolean
        componentes: Componente[]
        servicios: number
    }>
    const ids = pagina.data.map((p) => Number(p.id))
    const asignaciones = await filasAsignacion(cliente, e, 'plan', ids)
    const defectos = await vigentesDefecto(cliente, e)
    return {
        nextCursor: pagina.nextCursor,
        data: pagina.data.map((p) => ({
            plan_id: Number(p.id),
            nombre: p.nombre,
            tipo_servicio: p.tipo_servicio,
            tipo: p.tipo,
            precio: aTexto(p.precio),
            activo: p.activo,
            servicios: Number(p.servicios),
            componentes: (p.componentes.length ? p.componentes : (['internet'] as Componente[])).map(
                (comp) => ({
                    componente: comp,
                    ...vistaAsignacion(asignaciones.get(`${p.id}:${comp}`), defectos.get(comp)!),
                }),
            ),
        })),
    }
}

export async function listarConceptosCuentas(
    empresaId: number,
    filtros: FiltrosAsignaciones,
    cliente: QueryClientContract = db.connection(),
): Promise<Pagina<ConceptoCuentaVista>> {
    const e = Number(empresaId)
    const patron = texto(filtros.q)
    const consulta = cliente
        .from('billing.conceptos_cargo as k')
        .leftJoin('ledger.cuentas as c', (j) =>
            j.on('c.codigo', 'k.cuenta_codigo').andOnVal('c.pais', PAIS_PLAN),
        )
        .leftJoin('core.usuarios as u', 'u.id', 'k.cuenta_actualizada_por')
        .where('k.empresa_id', e)
        .if(patron !== null, (q) => q.whereILike('k.nombre', patron!))
        .if(filtros.propia === true, (q) => q.whereNotNull('k.cuenta_codigo'))
        .if(filtros.propia === false, (q) => q.whereNull('k.cuenta_codigo'))
        .select(
            'k.id',
            'k.nombre',
            'k.tipo',
            'k.activo',
            'k.facturable',
            'k.version',
            'k.cuenta_actualizada_por',
            'k.cuenta_actualizada_en',
            'u.nombre as usuario',
            'c.id as cuenta_id',
            'c.codigo',
            'c.nombre as cuenta_nombre',
        )
    const pagina = (await paginar(consulta, filtros, { columna: 'k.id', direccion: 'asc' })) as Pagina<{
        id: number
        nombre: string
        tipo: string
        activo: boolean
        facturable: boolean
        version: number
        cuenta_actualizada_por: number | null
        cuenta_actualizada_en: Date | null
        usuario: string | null
        cuenta_id: number | null
        codigo: string | null
        cuenta_nombre: string | null
    }>
    const vigentes = await vigentesDefecto(cliente, e)
    const defecto = vigentes.get('concepto')!
    return {
        nextCursor: pagina.nextCursor,
        data: pagina.data.map((k) => ({
            concepto_id: Number(k.id),
            nombre: k.nombre,
            tipo: k.tipo,
            activo: k.activo,
            facturable: k.facturable,
            cuenta:
                k.codigo !== null
                    ? { id: Number(k.cuenta_id), codigo: k.codigo, nombre: k.cuenta_nombre! }
                    : defecto,
            propia: k.codigo !== null,
            actualizado_por: usuario(k.cuenta_actualizada_por, k.usuario),
            actualizado_en: k.cuenta_actualizada_en,
            version: Number(k.version),
        })),
    }
}

export async function listarAdicionalesCuentas(
    empresaId: number,
    filtros: FiltrosAsignaciones,
    cliente: QueryClientContract = db.connection(),
): Promise<Pagina<AdicionalCuentaVista>> {
    const e = Number(empresaId)
    const patron = texto(filtros.q)
    const propiaSql = `EXISTS (SELECT 1 FROM billing.cuentas_ingreso ci WHERE ci.empresa_id = a.empresa_id
        AND ci.ambito = 'adicional' AND ci.referencia_id = a.id AND ci.cuenta_id IS NOT NULL)`
    const consulta = cliente
        .from('core.adicionales as a')
        .where('a.empresa_id', e)
        .if(patron !== null, (q) =>
            q.where((w) => w.whereILike('a.nombre', patron!).orWhereILike('a.codigo', patron!)),
        )
        .if(filtros.propia === true, (q) => q.whereRaw(propiaSql))
        .if(filtros.propia === false, (q) => q.whereRaw(`NOT ${propiaSql}`))
        .select('a.id', 'a.nombre', 'a.codigo', 'a.activo')
    const pagina = (await paginar(consulta, filtros, { columna: 'a.id', direccion: 'asc' })) as Pagina<{
        id: number
        nombre: string
        codigo: string
        activo: boolean
    }>
    const asignaciones = await filasAsignacion(
        cliente,
        e,
        'adicional',
        pagina.data.map((a) => Number(a.id)),
    )
    const vigentes = await vigentesDefecto(cliente, e)
    const defecto = vigentes.get('adicional')!
    return {
        nextCursor: pagina.nextCursor,
        data: pagina.data.map((a) => ({
            adicional_id: Number(a.id),
            nombre: a.nombre,
            codigo: a.codigo,
            activo: a.activo,
            ...vistaAsignacion(asignaciones.get(`${a.id}:`), defecto),
        })),
    }
}

interface FilaAsignacion {
    referencia_id: number
    componente: Componente | null
    asig_version: number
    asig_por: number | null
    asig_en: Date
    asig_cuenta_id: number | null
    usuario: string | null
    codigo: string | null
    nombre: string | null
}

async function filasAsignacion(
    cliente: QueryClientContract,
    empresaId: number,
    ambito: 'plan' | 'adicional',
    ids: number[],
): Promise<Map<string, FilaAsignacion>> {
    if (ids.length === 0) return new Map()
    const filas = (await cliente
        .from('billing.cuentas_ingreso as ci')
        .leftJoin('ledger.cuentas as c', 'c.id', 'ci.cuenta_id')
        .leftJoin('core.usuarios as u', 'u.id', 'ci.actualizado_por')
        .where({ 'ci.empresa_id': empresaId, 'ci.ambito': ambito })
        .whereIn('ci.referencia_id', ids)
        .select(
            'ci.referencia_id',
            'ci.componente',
            ...COLUMNAS_ASIGNACION('ci'),
            'u.nombre as usuario',
            'c.codigo',
            'c.nombre',
        )) as FilaAsignacion[]
    return new Map(filas.map((f) => [`${f.referencia_id}:${f.componente ?? ''}`, f]))
}

/** La de siempre vigente de cada clave en la empresa, con su id y nombre. */
async function vigentesDefecto(
    cliente: QueryClientContract,
    empresaId: number,
): Promise<Map<ClaveDefecto, CuentaResumen>> {
    const codigos = new Map<ClaveDefecto, string>()
    for (const clave of CLAVES_DEFECTO) codigos.set(clave, await cuentaDefecto(cliente, empresaId, clave))
    const cuentas = await cuentasPorCodigo(cliente, [...new Set(codigos.values())])
    return new Map([...codigos].map(([clave, codigo]) => [clave, cuentas.get(codigo)!]))
}

function vistaAsignacion(fila: FilaAsignacion | undefined, defecto: CuentaResumen): AsignacionVista {
    const propiaCuenta =
        fila?.asig_cuenta_id !== null && fila?.asig_cuenta_id !== undefined
            ? { id: Number(fila.asig_cuenta_id), codigo: fila.codigo!, nombre: fila.nombre! }
            : null
    return {
        cuenta: propiaCuenta ?? defecto,
        propia: propiaCuenta !== null,
        actualizado_por: usuario(fila?.asig_por ?? null, fila?.usuario ?? null),
        actualizado_en: fila?.asig_en ?? null,
        version: fila ? Number(fila.asig_version) : 0,
    }
}

/** Cuenta del selector: además, de quién es (null = del plan de cuentas, común a todas las empresas). */
export interface CuentaAsignable extends CuentaResumen {
    empresa_id: number | null
}

/** Selector de cuentas: solo las que se pueden elegir en la empresa (comunes y suyas), activas. */
export async function cuentasAsignables(
    empresaId: number,
    q: string | null | undefined,
    cliente: QueryClientContract = db.connection(),
): Promise<CuentaAsignable[]> {
    const patron = texto(q)
    const filas = (await cliente
        .from('ledger.cuentas as c')
        .whereRaw(sqlAsignable('c'))
        .where('c.activa', true)
        .where((w) => w.whereNull('c.empresa_id').orWhere('c.empresa_id', empresaId))
        .if(patron !== null, (w) =>
            w.where((x) => x.whereILike('c.nombre', patron!).orWhereILike('c.codigo', patron!)),
        )
        .orderBy('c.codigo', 'asc')
        .select('c.id', 'c.codigo', 'c.nombre', 'c.empresa_id')) as Array<
        CuentaResumen & { empresa_id: number | string | null }
    >
    return filas.map((f) => ({
        id: Number(f.id),
        codigo: f.codigo,
        nombre: f.nombre,
        empresa_id: f.empresa_id === null ? null : Number(f.empresa_id),
    }))
}

export interface SiguienteCodigoIngreso {
    empresa_id: number
    /** el grupo 4.1, padre de la subcuenta nueva (`padre_id` de `POST /libro/cuentas`) */
    padre_id: number
    padre_codigo: string
    /** el código que tendrá la subcuenta nueva (null = 4.1 ya no tiene números libres) */
    siguiente_codigo: string | null
}

/**
 * Qué número tendrá una subcuenta nueva de 4.1 en la empresa (`GET /libro/cuentas-ingreso/
 * siguiente-codigo`): la misma regla que `libro.crear_cuenta` (`siguienteCodigoSubcuenta`, entre las
 * hijas de 4.1 de todas las empresas y sin 4.1.97 ni 4.1.98). Es lo que daría ahora; si otra persona
 * crea una antes, `POST /libro/cuentas` responde con el código que tomó de verdad.
 */
export async function siguienteCodigoIngreso(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<SiguienteCodigoIngreso> {
    const padre = (await cliente
        .from('ledger.cuentas')
        .where({ pais: PAIS_PLAN, codigo: GRUPO_ASIGNABLE })
        .whereNull('empresa_id')
        .select('id', 'codigo')
        .first()) as { id: number; codigo: string } | null
    if (!padre) {
        throw new Problema(404, 'no_encontrado', 'No encontrado', `No existe la cuenta ${GRUPO_ASIGNABLE}`)
    }
    const hijas = (await cliente
        .from('ledger.cuentas')
        .where('padre_id', padre.id)
        .select('codigo')) as Array<{
        codigo: string
    }>
    return {
        empresa_id: Number(empresaId),
        padre_id: Number(padre.id),
        padre_codigo: padre.codigo,
        siguiente_codigo: siguienteCodigoSubcuenta(
            padre.codigo,
            hijas.map((h) => h.codigo),
        ),
    }
}

/** 422 si la entrada no tiene sentido (componente o referencia). */
export function errorReferencia(campo: string, regla: string, mensaje: string): ReglaCuenta {
    return new ReglaCuenta(mensaje, regla, [{ field: campo, message: mensaje, rule: regla }])
}
