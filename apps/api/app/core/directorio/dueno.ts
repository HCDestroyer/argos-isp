import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { normalizarTelefono } from '#core/telefonos'
import { claveTelefono, sqlClaveTelefono } from '#core/consultas/clientes'
import type { Nivel } from '#core/directorio/errores'

/**
 * Lo que responde un servidor dueño del directorio de clientes (contrato Iris 0.20.0 §16.4, §16.5 y
 * §16.9). Lo usan las rutas `…/directorio/servidor/*` (otro Argos con su credencial) y la consulta en
 * proceso del servidor propio, con las mismas reglas.
 *
 * - **Coincidencia de `q`:** teléfono (`normalizarTelefono`) exacto contra `telefono` y `movil` (por su
 *   clave de dígitos, la de `GET /clientes?telefono=`); si no, código exacto sin distinguir mayúsculas o
 *   nombre que contiene `q` sin tildes ni mayúsculas (`core.texto_busqueda`). Nunca por NIT/CUI,
 *   dirección, IP, `user_ppp` ni factura.
 * - **Una fila por (empresa, cliente):** el cliente está en una empresa si tiene algún servicio en ella
 *   (también retirado). Un cliente sin ningún servicio está en todas las empresas consultadas (la misma
 *   regla de multiempresa: «lo ve cualquier empresa»), con `estado_general: sin_servicios`.
 * - **Datos mínimos (C6):** ningún saldo, deuda, factura, precio, documento, credencial, IP, router ni
 *   coordenada. `huellas` va `null` hasta la fase F3.
 */

export type TipoBusqueda = 'telefono' | 'codigo' | 'nombre'

/** Si `q` es un teléfono según la regla de Argos (§16.4); si no, código o nombre. */
export function esBusquedaTelefono(q: string): boolean {
    return normalizarTelefono(q) !== null
}

export interface EmpresaDirectorio {
    id: number
    nombre: string
    es_demo: boolean
}

export interface FilaDueno {
    empresa: EmpresaDirectorio
    cliente_id: number
    codigo: string
    nombre: string
    tipo: 'persona' | 'empresa'
    estado_general: string
    servicios_total: number
    servicios_total_cliente: number
    zona: { id: number; nombre: string } | null
    municipio: string | null
    telefono_final: string | null
    coincidencia: TipoBusqueda
    huellas: null
}

/** Orden de gravedad de `estado_general` (§16.4): el peor estado de los servicios en esa empresa. */
const GRAVEDAD = ['suspendido', 'limitado', 'pendiente_instalacion', 'activo', 'retirado']

export function estadoGeneral(estados: string[] | null | undefined): string {
    const lista = (estados ?? []).filter(Boolean)
    if (lista.length === 0) return 'sin_servicios'
    for (const estado of GRAVEDAD) if (lista.includes(estado)) return estado
    return lista[0]!
}

/** Últimos 4 dígitos del primer teléfono normalizado (móvil antes que teléfono), o null. */
export function telefonoFinal(movil: string | null, telefono: string | null): string | null {
    for (const valor of [movil, telefono]) {
        const normalizado = valor ? normalizarTelefono(valor) : null
        if (normalizado) return normalizado.replace(/\D/g, '').slice(-4)
    }
    return null
}

/** Arreglo de Postgres como texto (`{1,2}`): knex expandiría un arreglo JS en la lista de bindings. */
function arregloPg(ids: number[]): string {
    return `{${ids.map((id) => Math.trunc(id)).join(',')}}`
}

export async function empresasActivas(
    ids: number[],
    cliente: QueryClientContract = db.connection(),
): Promise<EmpresaDirectorio[]> {
    if (ids.length === 0) return []
    const filas = (await cliente
        .from('core.empresas')
        .whereIn('id', ids)
        .where('activa', true)
        .orderBy('id')
        .select('id', 'nombre_comercial', 'es_demo')) as Array<{
        id: number
        nombre_comercial: string
        es_demo: boolean
    }>
    return filas.map((f) => ({ id: Number(f.id), nombre: f.nombre_comercial, es_demo: f.es_demo === true }))
}

/**
 * SQL de `buscarComoDueno` (aparte para medirlo con `EXPLAIN` en `directorio_rendimiento.spec.ts`). Usa los
 * índices `clientes_nombre_busqueda_trgm` (nombre), `clientes_codigo_mayusculas` (código),
 * `clientes_telefono_clave` y `clientes_movil_clave` (teléfono) y `servicios_cliente` (empresas).
 */
export function consultaBuscarComoDueno(
    q: string,
    telefono: string | null,
    empresaIds: number[],
    limite: number,
): { sql: string; valores: Array<string | number> } {
    const ids = arregloPg(empresaIds)

    let condicion: string
    let coincidencia: string
    let valores: string[]
    if (telefono) {
        const clave = claveTelefono(telefono)
        condicion = `(${sqlClaveTelefono('c.telefono')} = ? OR ${sqlClaveTelefono('c.movil')} = ?)`
        coincidencia = `'telefono'`
        valores = [clave, clave]
    } else {
        condicion = `(upper(c.codigo) = upper(?) OR (core.texto_busqueda(?) <> '' AND core.texto_busqueda(c.nombre) LIKE '%' || core.texto_busqueda(?) || '%'))`
        coincidencia = `CASE WHEN upper(c.codigo) = upper(?) THEN 'codigo' ELSE 'nombre' END`
        valores = [q, q, q]
    }
    const coincidenciaValores = telefono ? [] : [q]

    const sql = `WITH cand AS (
                SELECT c.id, c.codigo, c.nombre, c.tipo, c.zona_id, c.telefono, c.movil,
                       ${coincidencia} AS coincidencia
                  FROM core.clientes c
                 WHERE ${condicion}
            ),
            pres AS (
                SELECT DISTINCT s.cliente_id, s.empresa_id
                  FROM core.servicios s JOIN cand ON cand.id = s.cliente_id
                 WHERE s.empresa_id = ANY(?::bigint[])
                UNION
                SELECT cand.id, e.id
                  FROM cand CROSS JOIN unnest(?::bigint[]) AS e(id)
                 WHERE NOT EXISTS (SELECT 1 FROM core.servicios s2 WHERE s2.cliente_id = cand.id)
            )
            SELECT cand.id, cand.codigo, cand.nombre, cand.tipo, cand.zona_id, cand.telefono, cand.movil,
                   cand.coincidencia, pres.empresa_id,
                   z.nombre AS zona_nombre, z.municipio,
                   (SELECT count(*) FROM core.servicios s WHERE s.cliente_id = cand.id
                       AND s.empresa_id = pres.empresa_id AND s.estado <> 'retirado')::int AS servicios_total,
                   (SELECT count(*) FROM core.servicios s WHERE s.cliente_id = cand.id
                       AND s.empresa_id = ANY(?::bigint[]) AND s.estado <> 'retirado')::int AS servicios_total_cliente,
                   (SELECT array_agg(DISTINCT s.estado) FROM core.servicios s WHERE s.cliente_id = cand.id
                       AND s.empresa_id = pres.empresa_id) AS estados
              FROM cand
              JOIN pres ON pres.cliente_id = cand.id
              LEFT JOIN core.zonas z ON z.id = cand.zona_id
             ORDER BY CASE WHEN cand.coincidencia = 'nombre' THEN 1 ELSE 0 END,
                      lower(cand.nombre), cand.id, pres.empresa_id
             LIMIT ?`
    return {
        sql,
        valores: [...coincidenciaValores, ...valores, ids, ids, ids, limite + 1] as Array<string | number>,
    }
}

/**
 * Busca en las `empresas` dadas (ya recortadas por quien llama: credencial del directorio, o alcance de
 * la persona en el servidor propio). Devuelve como mucho `limite` filas y `truncado` si había más.
 */
export async function buscarComoDueno(
    entrada: { q: string; empresas: number[]; limite: number },
    cliente: QueryClientContract = db.connection(),
): Promise<{ data: FilaDueno[]; truncado: boolean; tipo: TipoBusqueda }> {
    const q = entrada.q.trim()
    const telefono = normalizarTelefono(q)
    const tipo: TipoBusqueda = telefono ? 'telefono' : 'nombre'
    const empresas = await empresasActivas(entrada.empresas, cliente)
    if (empresas.length === 0) return { data: [], truncado: false, tipo }
    const consulta = consultaBuscarComoDueno(
        q,
        telefono,
        empresas.map((e) => e.id),
        entrada.limite,
    )
    const resultado = await cliente.rawQuery(consulta.sql, consulta.valores)
    const filas = resultado.rows as Array<{
        id: number
        codigo: string
        nombre: string
        tipo: 'persona' | 'empresa'
        zona_id: number | null
        telefono: string | null
        movil: string | null
        coincidencia: TipoBusqueda
        empresa_id: number
        zona_nombre: string | null
        municipio: string | null
        servicios_total: number
        servicios_total_cliente: number
        estados: string[] | null
    }>
    const porId = new Map(empresas.map((e) => [e.id, e]))
    const data = filas.slice(0, entrada.limite).map((f): FilaDueno => ({
        empresa: porId.get(Number(f.empresa_id))!,
        cliente_id: Number(f.id),
        codigo: f.codigo,
        nombre: f.nombre,
        tipo: f.tipo,
        estado_general: estadoGeneral(f.estados),
        servicios_total: Number(f.servicios_total),
        servicios_total_cliente: Number(f.servicios_total_cliente),
        zona:
            f.zona_id !== null && f.zona_nombre !== null
                ? { id: Number(f.zona_id), nombre: f.zona_nombre }
                : null,
        municipio: f.zona_id !== null ? (f.municipio ?? null) : null,
        telefono_final: telefonoFinal(f.movil, f.telefono),
        coincidencia: f.coincidencia,
        huellas: null,
    }))
    const tipoReal: TipoBusqueda = telefono
        ? 'telefono'
        : data.some((d) => d.coincidencia === 'codigo')
          ? 'codigo'
          : 'nombre'
    return { data, truncado: filas.length > entrada.limite, tipo: tipoReal }
}

export interface FichaDueno {
    empresa: EmpresaDirectorio
    nivel: Exclude<Nivel, 'resultado'>
    cliente: {
        id: number
        codigo: string
        nombre: string
        tipo: 'persona' | 'empresa'
        estado_general: string
        servicios_total: number
        servicios_total_cliente: number
        zona: { id: number; nombre: string } | null
        municipio: string | null
        telefono: string | null
        movil: string | null
        email: string | null
        direccion: string | null
        referencia: string | null
    }
    servicios?: Array<{
        id: number
        codigo: string
        tipo_servicio: string
        estado: string
        plan: { id: number; nombre: string }
        direccion: string | null
        desde: string
    }>
    leido_en: string
}

/**
 * Ficha de un cliente en una empresa, al nivel pedido (ya comprobado por quien llama). null si el
 * cliente no existe o no tiene presencia en esa empresa (404 `cliente_no_encontrado`).
 * `empresasCliente` son las empresas que cuentan para `servicios_total_cliente`.
 */
export async function leerComoDueno(
    entrada: {
        empresa_id: number
        cliente_id: number
        nivel: Exclude<Nivel, 'resultado'>
        empresasCliente: number[]
    },
    cliente: QueryClientContract = db.connection(),
): Promise<FichaDueno | 'no_encontrado' | 'fuera_de_empresa'> {
    const fila = (await cliente
        .from('core.clientes as c')
        .leftJoin('core.zonas as z', 'z.id', 'c.zona_id')
        .where('c.id', entrada.cliente_id)
        .select(
            'c.id',
            'c.codigo',
            'c.nombre',
            'c.tipo',
            'c.zona_id',
            'c.telefono',
            'c.movil',
            'c.email',
            'c.direccion',
            'c.referencia',
            'z.nombre as zona_nombre',
            'z.municipio',
        )
        .first()) as {
        id: number
        codigo: string
        nombre: string
        tipo: 'persona' | 'empresa'
        zona_id: number | null
        telefono: string | null
        movil: string | null
        email: string | null
        direccion: string | null
        referencia: string | null
        zona_nombre: string | null
        municipio: string | null
    } | null
    if (!fila) return 'no_encontrado'
    // el cliente existe: sin presencia en esa empresa es `fuera_de_empresa` (0.20.1), nunca a cuál pasó
    const [empresa] = await empresasActivas([entrada.empresa_id], cliente)
    if (!empresa) return 'fuera_de_empresa'
    const servicios = (await cliente
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .where('s.cliente_id', entrada.cliente_id)
        .orderBy('s.id')
        .select(
            's.id',
            's.codigo',
            's.tipo_servicio',
            's.estado',
            's.empresa_id',
            's.direccion',
            'p.id as plan_id',
            'p.nombre as plan_nombre',
            db.raw(
                `to_char((coalesce(s.instalado_en, s.created_at) AT TIME ZONE 'America/Guatemala')::date, 'YYYY-MM-DD') AS desde`,
            ),
        )) as Array<{
        id: number
        codigo: string
        tipo_servicio: string
        estado: string
        empresa_id: number
        direccion: string | null
        plan_id: number
        plan_nombre: string
        desde: string
    }>
    const enEmpresa = servicios.filter((s) => Number(s.empresa_id) === empresa.id)
    if (servicios.length > 0 && enEmpresa.length === 0) return 'fuera_de_empresa'
    const ficha: FichaDueno = {
        empresa,
        nivel: entrada.nivel,
        cliente: {
            id: Number(fila.id),
            codigo: fila.codigo,
            nombre: fila.nombre,
            tipo: fila.tipo,
            estado_general: estadoGeneral(enEmpresa.map((s) => s.estado)),
            servicios_total: enEmpresa.filter((s) => s.estado !== 'retirado').length,
            servicios_total_cliente: servicios.filter(
                (s) => s.estado !== 'retirado' && entrada.empresasCliente.includes(Number(s.empresa_id)),
            ).length,
            zona:
                fila.zona_id !== null && fila.zona_nombre !== null
                    ? { id: Number(fila.zona_id), nombre: fila.zona_nombre }
                    : null,
            municipio: fila.zona_id !== null ? (fila.municipio ?? null) : null,
            telefono: fila.telefono,
            movil: fila.movil,
            email: fila.email,
            direccion: fila.direccion,
            referencia: fila.referencia,
        },
        leido_en: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    }
    if (entrada.nivel === 'servicios') {
        ficha.servicios = enEmpresa.map((s) => ({
            id: Number(s.id),
            codigo: s.codigo,
            tipo_servicio: s.tipo_servicio,
            estado: s.estado,
            plan: { id: Number(s.plan_id), nombre: s.plan_nombre },
            direccion: s.direccion,
            desde: s.desde,
        }))
    }
    return ficha
}
