import { Decimal } from 'decimal.js'
import db from '@adonisjs/lucid/services/db'
import type { DatabaseQueryBuilderContract } from '@adonisjs/lucid/types/querybuilder'
import { filtrarPorAlcance, type Alcance } from '#core/acl'
import { CUENTAS } from '#ledger/plan_cuentas'
import { ESTADOS_SERVICIO } from '#shared/eventos'

/**
 * Piezas de la búsqueda avanzada de clientes (diseño aprobado por el PM el 16 dic 2026): dirección
 * sin tildes y por partes, factura y recibo por número, la fila con su resumen (servicios por
 * estado, saldo y días de la deuda más vieja) y el «por qué coincidió» de cada fila.
 *
 * Todo es **lectura**: el saldo sale del auxiliar CxC (`ledger.movimientos` de la cuenta
 * `1.1.03`, debe − haber), nunca de una columna; facturas, recibos, pagos y DTE se leen sin escribir
 * (A3 y fiscal son sus dueños). Siempre por las empresas de la lista y el alcance del usuario.
 */

type Consulta = DatabaseQueryBuilderContract<any>

/** Permisos de quien busca, para lo que no es del cliente (facturas, recibos, cuenta). */
export interface PermisosBusqueda {
    /** alcance con `facturas.ver` (null: sin permiso; `q` no busca facturas) */
    facturas: Alcance | null
    /** alcance con `pagos.ver` (null: sin permiso; `q` no busca recibos ni filtra «paga con») */
    pagos: Alcance | null
    /** tiene `clientes.estado_cuenta`: saldo y días de deuda en la fila y en los filtros */
    estadoCuenta: boolean
}

/** Zona de las fechas calendario que ve la persona (CLAUDE.md: UTC en la base). */
const ZONA = 'America/Guatemala'
export const HOY_GT = `(now() AT TIME ZONE '${ZONA}')::date`

/*
|--------------------------------------------------------------------------
| Texto por partes
|--------------------------------------------------------------------------
*/

/**
 * Espejo en JS de `core.texto_busqueda` (migración `busqueda_clientes_indices`): sin tildes, en
 * minúsculas, ordinales sin sufijo y todo lo que no es letra o dígito como espacio. Solo se usa para
 * partir la búsqueda en palabras; la comparación la hace SQL con la función.
 */
export function textoBusqueda(valor: string): string {
    return valor
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/(\d+)(ta|to|ra|ro|da|do|va|vo|na|no|ma|mo|a|o)\b\.?/g, '$1')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
}

/** Palabras de una búsqueda por dirección (máximo 8, sin repetir). */
export function palabrasDireccion(texto: string): string[] {
    return [...new Set(textoBusqueda(texto).split(' ').filter(Boolean))].slice(0, 8)
}

/**
 * Dirección y referencia de un cliente ya normalizadas: columna generada `direccion_busqueda`
 * (`texto_busqueda(direccion || ' ' || referencia)`, índice GIN de trigramas).
 */
export const dirCliente = (a: string) => `${a}.direccion_busqueda`
/** Lo mismo de un servicio (`core.servicios.direccion_busqueda`). */
export const dirServicio = (a: string) => `${a}.direccion_busqueda`

/** `expr LIKE '%p1%' AND expr LIKE '%p2%'…`: cada palabra por separado para que use el índice. */
export function sqlPalabras(expr: string, palabras: string[]): { sql: string; valores: string[] } {
    return {
        sql: palabras.map(() => `${expr} LIKE ?`).join(' AND '),
        valores: palabras.map((p) => `%${p}%`),
    }
}

/** `col IN (?, ?, …)` con los ids de empresa (o `true` sin filtro, `false` sin empresas). */
export function sqlEmpresas(columna: string, empresas: number[] | null): { sql: string; valores: number[] } {
    if (empresas === null) return { sql: 'true', valores: [] }
    if (empresas.length === 0) return { sql: 'false', valores: [] }
    return { sql: `${columna} IN (${empresas.map(() => '?').join(', ')})`, valores: empresas }
}

/** Ids de clientes con algún servicio (de las empresas) cuya dirección o referencia tiene todas las palabras. */
export function subServiciosPorDireccion(palabras: string[], empresas: number[] | null): Consulta {
    const p = sqlPalabras(dirServicio('s_d'), palabras)
    const e = sqlEmpresas('s_d.empresa_id', empresas)
    return db
        .from('core.servicios as s_d')
        .select('s_d.cliente_id')
        .whereRaw(p.sql, p.valores)
        .whereRaw(e.sql, e.valores)
}

/** Filtro de dirección del cliente, de sus servicios o de los dos. */
export function aplicarDireccion(
    consulta: Consulta,
    palabras: string[],
    lugar: 'cliente' | 'servicio' | 'ambas',
    empresas: number[] | null,
) {
    if (palabras.length === 0) return
    const cliente = sqlPalabras(dirCliente('c'), palabras)
    if (lugar === 'cliente') consulta.whereRaw(cliente.sql, cliente.valores)
    else if (lugar === 'servicio') consulta.whereIn('c.id', subServiciosPorDireccion(palabras, empresas))
    else {
        consulta.where((w) =>
            w
                .whereRaw(`(${cliente.sql})`, cliente.valores)
                .orWhereIn('c.id', subServiciosPorDireccion(palabras, empresas)),
        )
    }
}

/*
|--------------------------------------------------------------------------
| Facturas y recibos por número
|--------------------------------------------------------------------------
*/

/** Lo que puede ser un número de documento escrito en la caja. */
export interface NumeroDocumento {
    /** autorización (UUID) del DTE, en mayúsculas con guiones */
    uuid?: string
    /** número del DTE sin ceros a la izquierda */
    numero?: string
    /** serie escrita (solo letras y dígitos, en mayúsculas): la del DTE debe terminar así */
    serie?: string
    /** id interno de la factura (`#9101` o `9101`) */
    interno?: number
    /** número de recibo no fiscal */
    recibo?: number
    /** id de la factura en el sistema de origen (importación, p. ej. Mikrowisp) */
    externo?: string
}

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i

/**
 * Formas aceptadas: «4512», «A-4512», «FAC-A 004512», «#9101» (interno), un UUID de autorización y
 * el id de origen de una importación. null si el texto no parece un número de documento.
 */
export function interpretarDocumento(texto: string): NumeroDocumento | null {
    const t = texto.trim()
    if (UUID.test(t)) {
        const hex = t.replaceAll('-', '').toUpperCase()
        return {
            uuid: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
        }
    }
    const interno = /^#\s*(\d{1,15})$/.exec(t)
    if (interno) return { interno: Number(interno[1]) }

    const doc: NumeroDocumento = {}
    const partes = /^(.*?)[\s#-]*(\d{1,20})$/.exec(t)
    if (partes) {
        const prefijo = partes[1]!
        const digitos = partes[2]!
        const numero = digitos.replace(/^0+/, '')
        if (prefijo === '') {
            if (numero !== '') doc.numero = numero
            if (digitos.length <= 15 && Number(digitos) > 0) {
                doc.interno = Number(digitos)
                doc.recibo = Number(digitos)
            }
        } else if (/^[A-Za-z][A-Za-z0-9\s-]{0,19}$/.test(prefijo) && numero !== '') {
            doc.numero = numero
            doc.serie = prefijo.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
        }
    }
    if (/^[\w.:-]{1,60}$/.test(t) && /\d/.test(t)) doc.externo = t
    return Object.keys(doc).length > 0 ? doc : null
}

/** Tipos de DTE que numeran una factura (la de mora es nota de débito). */
const DTE_FACTURA = `d.documento_tipo IN ('factura', 'nota_debito')`
/** Id de origen de una factura importada (`<sistema>:factura:<id>`; la misma expresión del índice). */
const EXTERNO_FACTURA = (a: string) =>
    `substr(${a}.clave_externa, strpos(${a}.clave_externa, ':factura:') + 9)`

/**
 * Ids de las facturas que coinciden con el número, como un `UNION ALL` de consultas que entran cada
 * una por su índice (id, número del DTE, autorización, id de origen). Un `OR` sobre `billing.facturas`
 * hacía que Postgres recorriera todas las facturas de la empresa (96,000 en la prueba de carga).
 */
function sqlIdsFactura(doc: NumeroDocumento): { sql: string; valores: Array<string | number> } {
    const partes: string[] = []
    const valores: Array<string | number> = []
    if (doc.interno !== undefined) {
        partes.push('SELECT ?::bigint AS id')
        valores.push(doc.interno)
    }
    if (doc.numero !== undefined) {
        const serie = doc.serie
            ? ` AND upper(regexp_replace(coalesce(d.serie, ''), '[^A-Za-z0-9]', '', 'g')) LIKE ?`
            : ''
        partes.push(
            `SELECT d.documento_id FROM fiscal.dte d WHERE ltrim(d.numero, '0') = ? AND d.numero IS NOT NULL AND ${DTE_FACTURA}${serie}`,
        )
        valores.push(doc.numero, ...(doc.serie ? [`%${doc.serie}`] : []))
    }
    if (doc.uuid !== undefined) {
        partes.push(
            `SELECT d.documento_id FROM fiscal.dte d WHERE upper(d.autorizacion) = ? AND d.autorizacion IS NOT NULL AND ${DTE_FACTURA}`,
        )
        valores.push(doc.uuid)
    }
    if (doc.externo !== undefined) {
        partes.push(
            `SELECT x.id FROM billing.facturas x WHERE strpos(x.clave_externa, ':factura:') > 0 AND ${EXTERNO_FACTURA('x')} = ?`,
        )
        valores.push(doc.externo)
    }
    return { sql: partes.join(' UNION ALL '), valores }
}

function tieneCondicionFactura(doc: NumeroDocumento): boolean {
    return (
        doc.interno !== undefined ||
        doc.numero !== undefined ||
        doc.uuid !== undefined ||
        doc.externo !== undefined
    )
}

/**
 * Facturas (`f_q`) que coinciden con el número, en las empresas de la lista y con el alcance de
 * `facturas.ver` (zona del cliente, router del servicio). Selecciona lo que se pida.
 */
export function consultaFacturasPorNumero(
    doc: NumeroDocumento,
    empresas: number[] | null,
    alcance: Alcance,
): Consulta | null {
    if (!tieneCondicionFactura(doc)) return null
    const e = sqlEmpresas('f_q.empresa_id', empresas)
    const candidatas = sqlIdsFactura(doc)
    const consulta = db
        .from('billing.facturas as f_q')
        .join('core.clientes as c_fq', 'c_fq.id', 'f_q.cliente_id')
        .leftJoin('core.servicios as s_fq', 's_fq.id', 'f_q.servicio_id')
        .whereRaw(`f_q.id IN (${candidatas.sql})`, candidatas.valores)
        .whereRaw(e.sql, e.valores)
    filtrarPorAlcance(consulta, alcance, {
        zona: (q, ids) => q.whereIn('c_fq.zona_id', ids),
        router: (q, ids) => q.whereIn('s_fq.router_id', ids),
    })
    return consulta
}

/** Recibos (`r_q`) con ese número, en las empresas de la lista y con el alcance de `pagos.ver`. */
export function consultaRecibosPorNumero(
    doc: NumeroDocumento,
    empresas: number[] | null,
    alcance: Alcance,
): Consulta | null {
    if (doc.recibo === undefined) return null
    const e = sqlEmpresas('r_q.empresa_id', empresas)
    const consulta = db
        .from('billing.recibos as r_q')
        .join('core.clientes as c_rq', 'c_rq.id', 'r_q.cliente_id')
        .where('r_q.numero', doc.recibo)
        .whereRaw(e.sql, e.valores)
    filtrarPorAlcance(consulta, alcance, {
        zona: (q, ids) => q.whereIn('c_rq.zona_id', ids),
        caja: (q, ids) => q.whereIn('r_q.caja_id', ids),
    })
    return consulta
}

/** Número a la vista de una factura: serie y número del DTE (`A 004512`) o `#9101`. */
const NUMERO_FACTURA = `coalesce((SELECT d.serie || ' ' || d.numero FROM fiscal.dte d
     WHERE d.documento_id = f_q.id AND d.documento_tipo = CASE WHEN f_q.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END
       AND d.serie IS NOT NULL AND d.numero IS NOT NULL
     ORDER BY (d.estado = 'rechazado'), d.id DESC LIMIT 1), '#' || f_q.id)`

/** `factura_exacta` de `GET /clientes`: la única factura (visible) con ese número. */
export interface FacturaExacta {
    id: number
    numero: string
    cliente_id: number
    cliente_nombre: string
    /** primer día del periodo (`YYYY-MM-DD`) */
    periodo: string
    /** `Dinero`: string con 2 decimales */
    total: string
    estado: string
}

/**
 * Si el texto es **una sola** factura de las empresas y el alcance (facturas y cliente), la
 * devuelve; con dos o más (p. ej. «4512» es el id interno de una y el DTE de otra) o ninguna, null.
 */
export async function facturaExacta(
    texto: string,
    empresas: number[] | null,
    alcance: Alcance,
    filtroCliente: (q: Consulta) => void,
): Promise<FacturaExacta | null> {
    const doc = interpretarDocumento(texto)
    if (!doc) return null
    const consulta = consultaFacturasPorNumero(doc, empresas, alcance)
    if (!consulta) return null
    consulta
        // solo para las facturas candidatas (una o dos), no para todos los clientes
        .whereExists((sub) => {
            sub.from('core.clientes as c').whereRaw('c.id = f_q.cliente_id')
            filtroCliente(sub)
        })
        .select(
            'f_q.id',
            'f_q.cliente_id',
            'f_q.estado',
            db.raw(`${NUMERO_FACTURA} AS numero`),
            db.raw(`to_char(f_q.periodo, 'YYYY-MM-DD') AS periodo`),
            db.raw(`f_q.total::text AS total`),
            db.raw(
                `(SELECT c_n.nombre FROM core.clientes c_n WHERE c_n.id = f_q.cliente_id) AS cliente_nombre`,
            ),
        )
        // sin ORDER BY: con `ORDER BY id LIMIT` Postgres recorre la llave primaria entera
        .limit(2)
    const filas = (await consulta) as Array<{
        id: number | string
        cliente_id: number | string
        numero: string
        cliente_nombre: string
        periodo: string
        total: string
        estado: string
    }>
    if (filas.length !== 1) return null
    const f = filas[0]!
    return {
        id: Number(f.id),
        numero: f.numero,
        cliente_id: Number(f.cliente_id),
        cliente_nombre: f.cliente_nombre,
        periodo: f.periodo,
        total: f.total,
        estado: f.estado,
    }
}

/*
|--------------------------------------------------------------------------
| Resumen de la fila (servicios, saldo, deuda)
|--------------------------------------------------------------------------
*/

/** Cuántos servicios (de las empresas) tiene el cliente `c` en cada estado: jsonb `{ estado: n }`. */
export function sqlResumenServicios(empresas: number[] | null): { sql: string; valores: number[] } {
    const e = sqlEmpresas('s_r.empresa_id', empresas)
    return {
        sql: `(SELECT coalesce(jsonb_object_agg(x.estado, x.n), '{}'::jsonb)
                 FROM (SELECT s_r.estado, count(*) AS n FROM core.servicios s_r
                        WHERE s_r.cliente_id = c.id AND ${e.sql} GROUP BY s_r.estado) x)`,
        valores: e.valores,
    }
}

/** Saldo del cliente `c` en el auxiliar CxC de las empresas (debe − haber; positivo = debe). */
export function sqlSaldo(empresas: number[] | null): { sql: string; valores: Array<number | string> } {
    const e = sqlEmpresas('a_s.empresa_id', empresas)
    return {
        sql: `(SELECT coalesce(sum(m_s.debe - m_s.haber), 0)
                 FROM ledger.movimientos m_s
                 JOIN ledger.cuentas k_s ON k_s.id = m_s.cuenta_id
                 JOIN ledger.asientos a_s ON a_s.id = m_s.asiento_id
                WHERE m_s.cliente_id = c.id AND k_s.codigo = ? AND ${e.sql})`,
        valores: [CUENTAS.CXC_CLIENTES, ...e.valores],
    }
}

/** Días de la factura pendiente vencida más vieja del cliente `c` (null si no debe nada vencido). */
export function sqlDeudaDias(empresas: number[] | null): { sql: string; valores: number[] } {
    const e = sqlEmpresas('f_d.empresa_id', empresas)
    return {
        sql: `(SELECT ${HOY_GT} - min(f_d.vence_en) FROM billing.facturas f_d
                WHERE f_d.cliente_id = c.id AND f_d.estado IN ('emitida', 'parcial', 'vencida')
                  AND f_d.vence_en < ${HOY_GT} AND ${e.sql})`,
        valores: e.valores,
    }
}

/*
| Filtros de cuenta en bloque (auditoría de rendimiento, 26 dic): `sqlSaldo`, `sqlDeudaDias` y
| `sqlMetodoHabitual` son subconsultas correlacionadas por fila de `c`; en el WHERE de
| `/clientes/contar` y de la exportación calculaban el dato de TODOS los clientes uno por uno. Estas
| devuelven los ids de cliente con un solo agregado `GROUP BY cliente_id` + `HAVING`, con el mismo
| cálculo y el mismo filtro por empresas, para usarlas en `c.id IN (…)` / `NOT IN (…)`. La lista
| paginada sigue por fila: con `LIMIT` se detiene al llenar la página (ver `aplicarFiltrosCuenta`).
*/

/** Rango cerrado sobre una expresión SQL: `expr >= min AND expr <= max` (los que vengan). */
function sqlRango(
    expr: string,
    min: string | number | undefined,
    max: string | number | undefined,
    tipo: '::numeric' | '',
): { sql: string; valores: Array<string | number> } {
    const partes: string[] = []
    const valores: Array<string | number> = []
    if (min !== undefined) {
        partes.push(`${expr} >= ?${tipo}`)
        valores.push(min)
    }
    if (max !== undefined) {
        partes.push(`${expr} <= ?${tipo}`)
        valores.push(max)
    }
    return { sql: partes.length ? partes.join(' AND ') : 'true', valores }
}

/**
 * Ids de cliente con movimientos CxC (de las empresas) cuyo saldo (debe − haber) está, o con
 * `negar` NO está, en el rango. Un cliente sin movimientos no sale aquí: su saldo es 0 y quien
 * llama decide con `saldoCeroEnRango` si entra (NOT IN) o no (IN).
 */
export function sqlClientesPorSaldo(
    empresas: number[] | null,
    min: string | undefined,
    max: string | undefined,
    negar: boolean,
): { sql: string; valores: Array<number | string> } {
    const e = sqlEmpresas('a_s.empresa_id', empresas)
    const r = sqlRango('sum(m_s.debe - m_s.haber)', min, max, '::numeric')
    return {
        sql: `SELECT m_s.cliente_id
                FROM ledger.movimientos m_s
                JOIN ledger.cuentas k_s ON k_s.id = m_s.cuenta_id
                JOIN ledger.asientos a_s ON a_s.id = m_s.asiento_id
               WHERE m_s.cliente_id IS NOT NULL AND k_s.codigo = ? AND ${e.sql}
               GROUP BY m_s.cliente_id
              HAVING ${negar ? `NOT (${r.sql})` : r.sql}`,
        valores: [CUENTAS.CXC_CLIENTES, ...e.valores, ...r.valores],
    }
}

/** ¿Un saldo 0 (cliente sin movimientos CxC) cumple el rango? */
export function saldoCeroEnRango(min: string | undefined, max: string | undefined): boolean {
    const cero = new Decimal(0)
    if (min !== undefined && cero.lt(min)) return false
    if (max !== undefined && cero.gt(max)) return false
    return true
}

/**
 * Ids de cliente cuyos días de la factura vencida más vieja (`sqlDeudaDias`) están en el rango. Sin
 * facturas vencidas el dato es null y nunca cumple, igual que en la subconsulta por fila.
 */
export function sqlClientesPorDeudaDias(
    empresas: number[] | null,
    min: number | undefined,
    max: number | undefined,
): { sql: string; valores: number[] } {
    const e = sqlEmpresas('f_d.empresa_id', empresas)
    const r = sqlRango(`(${HOY_GT} - min(f_d.vence_en))`, min, max, '')
    return {
        sql: `SELECT f_d.cliente_id FROM billing.facturas f_d
               WHERE f_d.estado IN ('emitida', 'parcial', 'vencida')
                 AND f_d.vence_en < ${HOY_GT} AND ${e.sql}
               GROUP BY f_d.cliente_id
              HAVING ${r.sql}`,
        valores: [...e.valores, ...(r.valores as number[])],
    }
}

/** Ids de cliente cuyo método habitual (`sqlMetodoHabitual`, mismo desempate) es uno de `metodos`. */
export function sqlClientesPorMetodoHabitual(
    empresas: number[] | null,
    metodos: string[],
): { sql: string; valores: Array<number | string> } {
    const e = sqlEmpresas('p_m.empresa_id', empresas)
    return {
        sql: `SELECT x_m.cliente_id FROM (
                SELECT DISTINCT ON (y_m.cliente_id) y_m.cliente_id, y_m.metodo
                  FROM (SELECT p_m.cliente_id, p_m.metodo, count(*) AS n, max(p_m.created_at) AS ultimo
                          FROM billing.pagos p_m
                         WHERE p_m.estado <> 'anulado'
                           AND p_m.created_at >= now() - interval '12 months' AND ${e.sql}
                         GROUP BY p_m.cliente_id, p_m.metodo) y_m
                 ORDER BY y_m.cliente_id, y_m.n DESC, y_m.ultimo DESC, y_m.metodo) x_m
               WHERE x_m.metodo IN (${metodos.map(() => '?').join(', ')})`,
        valores: [...e.valores, ...metodos],
    }
}

/** Método más usado en los pagos no anulados del cliente `c` en los últimos 12 meses. */
export function sqlMetodoHabitual(empresas: number[] | null): { sql: string; valores: number[] } {
    const e = sqlEmpresas('p_m.empresa_id', empresas)
    return {
        sql: `(SELECT p_m.metodo FROM billing.pagos p_m
                WHERE p_m.cliente_id = c.id AND p_m.estado <> 'anulado'
                  AND p_m.created_at >= now() - interval '12 months' AND ${e.sql}
                GROUP BY p_m.metodo ORDER BY count(*) DESC, max(p_m.created_at) DESC, p_m.metodo LIMIT 1)`,
        valores: e.valores,
    }
}

/** Servicios por estado con todos los estados (0 donde no hay). */
export type ResumenServicios = Record<(typeof ESTADOS_SERVICIO)[number], number>

export function completarResumen(valor: unknown): ResumenServicios {
    const leido = (valor && typeof valor === 'object' ? valor : {}) as Record<string, unknown>
    return Object.fromEntries(ESTADOS_SERVICIO.map((e) => [e, Number(leido[e] ?? 0)])) as ResumenServicios
}

/*
|--------------------------------------------------------------------------
| Por qué coincidió
|--------------------------------------------------------------------------
*/

export const CAMPOS_COINCIDENCIA = [
    'nombre',
    'codigo',
    'codigo_externo',
    'nombre_fiscal',
    'email',
    'nit_cui',
    'telefono',
    'movil',
    'direccion',
    'referencia',
    'servicio_direccion',
    'servicio_referencia',
    'user_ppp',
    'ip',
    'factura',
    'recibo',
] as const

export interface Coincidencia {
    campo: (typeof CAMPOS_COINCIDENCIA)[number]
    /** etiqueta para la fila: «Dirección», «Servicio S-000530», «Factura», «Recibo» */
    etiqueta: string
    /** lo que coincidió, para resaltar (NIT/CUI siempre `***`) */
    texto: string
    servicio_id: number | null
    factura_id: number | null
}

/** Datos del cliente que la búsqueda compara (los de la fila). */
interface ClienteComparable {
    id: number
    nombre: unknown
    codigo: unknown
    codigo_externo: unknown
    nombre_fiscal: unknown
    email: unknown
    nit_cui: unknown
    telefono: unknown
    movil: unknown
    direccion: unknown
    referencia: unknown
}

export interface OpcionesCoincidencias {
    sinDocumento: boolean
    buscarRed: boolean
    esIp: boolean
    pareceTelefono: boolean
    empresas: number[] | null
    permisos: PermisosBusqueda
}

const texto = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))

/**
 * `coincidencias[]` de cada fila de la página: qué campo coincidió con `q` y su texto. Se calcula
 * después de paginar, solo para las filas de la página, con las mismas reglas que el filtro.
 */
export async function coincidenciasDePagina(
    filas: ClienteComparable[],
    q: string,
    opciones: OpcionesCoincidencias,
): Promise<Map<number, Coincidencia[]>> {
    const resultado = new Map<number, Coincidencia[]>(filas.map((f) => [f.id, []]))
    if (filas.length === 0) return resultado
    const ids = filas.map((f) => f.id)
    const t = q.trim()
    const agregar = (
        id: number,
        c: Omit<Coincidencia, 'servicio_id' | 'factura_id'> & Partial<Coincidencia>,
    ) => resultado.get(id)?.push({ servicio_id: null, factura_id: null, ...c })

    if (opciones.esIp) {
        if (!opciones.buscarRed) return resultado
        const e = sqlEmpresas('s.empresa_id', opciones.empresas)
        const servicios = (await db
            .from('core.servicios as s')
            .whereIn('s.cliente_id', ids)
            .whereRaw(e.sql, e.valores)
            .where((w) =>
                w
                    .whereExists((a) =>
                        a
                            .from('network.ipv4_asignaciones as a4')
                            .whereRaw('a4.servicio_id = s.id')
                            .whereNull('a4.fin')
                            .whereRaw('a4.ip = ?::inet', [t]),
                    )
                    .orWhereExists((a) =>
                        a
                            .from('network.ipv6_asignaciones as a6')
                            .whereRaw('a6.servicio_id = s.id')
                            .whereNull('a6.fin')
                            .whereRaw('a6.prefijo >>= ?::inet', [t]),
                    ),
            )
            .orderBy('s.id', 'asc')
            .select('s.id', 's.cliente_id', 's.codigo')) as Array<{
            id: number
            cliente_id: number
            codigo: string
        }>
        for (const s of servicios) {
            agregar(Number(s.cliente_id), {
                campo: 'ip',
                etiqueta: `Servicio ${s.codigo}`,
                texto: t,
                servicio_id: Number(s.id),
            })
        }
        return resultado
    }

    const minus = t.toLowerCase()
    const digitos = t.replace(/\D/g, '')
    const nit = t.replace(/[\s-]/g, '').toUpperCase()
    for (const f of filas) {
        if (texto(f.codigo) === t.toUpperCase()) {
            agregar(f.id, { campo: 'codigo', etiqueta: 'Código', texto: texto(f.codigo) })
        }
        if (texto(f.codigo_externo).toLowerCase() === minus && minus !== '') {
            agregar(f.id, {
                campo: 'codigo_externo',
                etiqueta: 'Código externo',
                texto: texto(f.codigo_externo),
            })
        }
        if (texto(f.nombre).toLowerCase().includes(minus)) {
            agregar(f.id, { campo: 'nombre', etiqueta: 'Nombre', texto: texto(f.nombre) })
        }
        if (texto(f.nombre_fiscal).toLowerCase().includes(minus)) {
            agregar(f.id, {
                campo: 'nombre_fiscal',
                etiqueta: 'Nombre fiscal',
                texto: texto(f.nombre_fiscal),
            })
        }
        if (texto(f.email).toLowerCase().includes(minus)) {
            agregar(f.id, { campo: 'email', etiqueta: 'Correo', texto: texto(f.email) })
        }
        if (!opciones.sinDocumento && texto(f.nit_cui) !== '' && texto(f.nit_cui) === nit) {
            agregar(f.id, { campo: 'nit_cui', etiqueta: 'NIT/CUI', texto: '***' })
        }
        if (opciones.pareceTelefono) {
            if (texto(f.telefono).replace(/\D/g, '').includes(digitos)) {
                agregar(f.id, { campo: 'telefono', etiqueta: 'Teléfono', texto: texto(f.telefono) })
            }
            if (texto(f.movil).replace(/\D/g, '').includes(digitos)) {
                agregar(f.id, { campo: 'movil', etiqueta: 'Móvil', texto: texto(f.movil) })
            }
        }
    }

    // dirección del cliente y de sus servicios (mismas palabras y función que el filtro)
    const palabras = palabrasDireccion(t)
    if (palabras.length > 0) {
        const patrones = palabras.map((p) => `%${p}%`)
        const arreglo = `ARRAY[${patrones.map(() => '?').join(', ')}]::text[]`
        const dir = (await db
            .from('core.clientes as c')
            .whereIn('c.id', ids)
            .select(
                'c.id',
                db.raw(
                    `core.texto_busqueda(coalesce(c.direccion, '')) LIKE ALL (${arreglo}) AS en_direccion`,
                    patrones,
                ),
                db.raw(
                    `core.texto_busqueda(coalesce(c.referencia, '')) LIKE ALL (${arreglo}) AS en_referencia`,
                    patrones,
                ),
                db.raw(`${dirCliente('c')} LIKE ALL (${arreglo}) AS en_ambas`, patrones),
            )) as Array<{ id: number; en_direccion: boolean; en_referencia: boolean; en_ambas: boolean }>
        const porId = new Map(filas.map((f) => [f.id, f]))
        for (const d of dir) {
            const f = porId.get(Number(d.id))!
            if (d.en_direccion || (d.en_ambas && !d.en_referencia)) {
                agregar(f.id, { campo: 'direccion', etiqueta: 'Dirección', texto: texto(f.direccion) })
            }
            if (d.en_referencia) {
                agregar(f.id, { campo: 'referencia', etiqueta: 'Referencia', texto: texto(f.referencia) })
            }
        }
    }

    // servicios: dirección, referencia y usuario PPPoE
    if (palabras.length > 0 || opciones.buscarRed) {
        const patrones = palabras.map((p) => `%${p}%`)
        const arreglo = `ARRAY[${patrones.map(() => '?').join(', ')}]::text[]`
        const e = sqlEmpresas('s.empresa_id', opciones.empresas)
        const columnas: unknown[] = [
            's.id',
            's.cliente_id',
            's.codigo',
            's.direccion',
            's.referencia',
            's.user_ppp',
        ]
        if (palabras.length > 0) {
            columnas.push(
                db.raw(
                    `core.texto_busqueda(coalesce(s.direccion, '')) LIKE ALL (${arreglo}) AS en_direccion`,
                    patrones,
                ),
                db.raw(
                    `core.texto_busqueda(coalesce(s.referencia::text, '')) LIKE ALL (${arreglo}) AS en_referencia`,
                    patrones,
                ),
                db.raw(`${dirServicio('s')} LIKE ALL (${arreglo}) AS en_ambas`, patrones),
            )
        }
        const servicios = (await db
            .from('core.servicios as s')
            .whereIn('s.cliente_id', ids)
            .whereRaw(e.sql, e.valores)
            .orderBy('s.id', 'asc')
            .select(...(columnas as string[]))) as Array<{
            id: number
            cliente_id: number
            codigo: string
            direccion: string | null
            referencia: string | null
            user_ppp: string | null
            en_direccion?: boolean
            en_referencia?: boolean
            en_ambas?: boolean
        }>
        for (const s of servicios) {
            const base = { etiqueta: `Servicio ${s.codigo}`, servicio_id: Number(s.id) }
            const cliente = Number(s.cliente_id)
            if (s.en_direccion || (s.en_ambas && !s.en_referencia)) {
                agregar(cliente, { ...base, campo: 'servicio_direccion', texto: texto(s.direccion) })
            }
            if (s.en_referencia) {
                agregar(cliente, { ...base, campo: 'servicio_referencia', texto: texto(s.referencia) })
            }
            if (opciones.buscarRed && s.user_ppp && s.user_ppp.toLowerCase().includes(minus)) {
                agregar(cliente, { ...base, campo: 'user_ppp', texto: s.user_ppp })
            }
        }
    }

    // facturas y recibos (con su permiso y alcance)
    const doc = interpretarDocumento(t)
    if (doc && !opciones.sinDocumento) {
        if (opciones.permisos.facturas) {
            const consulta = consultaFacturasPorNumero(doc, opciones.empresas, opciones.permisos.facturas)
            if (consulta) {
                const facturas = (await consulta
                    .whereIn('f_q.cliente_id', ids)
                    // el orden se da en JS: `ORDER BY id LIMIT` recorre la llave primaria entera
                    .limit(ids.length * 3)
                    .select(
                        'f_q.id',
                        'f_q.cliente_id',
                        'f_q.estado',
                        db.raw(`${NUMERO_FACTURA} AS numero`),
                        db.raw(`to_char(f_q.periodo, 'YYYY-MM-DD') AS periodo`),
                        db.raw(`f_q.total::text AS total`),
                        db.raw(
                            `(SELECT c_n.nombre FROM core.clientes c_n WHERE c_n.id = f_q.cliente_id) AS cliente_nombre`,
                        ),
                    )) as Array<{
                    id: number
                    cliente_id: number
                    numero: string
                }>
                for (const f of facturas.toSorted((a, b) => Number(a.id) - Number(b.id))) {
                    agregar(Number(f.cliente_id), {
                        campo: 'factura',
                        etiqueta: 'Factura',
                        texto: f.numero,
                        factura_id: Number(f.id),
                    })
                }
            }
        }
        if (opciones.permisos.pagos) {
            const consulta = consultaRecibosPorNumero(doc, opciones.empresas, opciones.permisos.pagos)
            if (consulta) {
                const recibos = (await consulta
                    .whereIn('r_q.cliente_id', ids)
                    .orderBy('r_q.id', 'asc')
                    .select('r_q.cliente_id', 'r_q.numero')) as Array<{ cliente_id: number; numero: number }>
                for (const r of recibos) {
                    agregar(Number(r.cliente_id), {
                        campo: 'recibo',
                        etiqueta: 'Recibo',
                        texto: `Recibo #${r.numero}`,
                    })
                }
            }
        }
    }
    return resultado
}
