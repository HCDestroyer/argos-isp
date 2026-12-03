import { isIP } from 'node:net'
import { sqlExterno, type IdExterno } from '#core/ids_externos'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { DatabaseQueryBuilderContract } from '@adonisjs/lucid/types/querybuilder'
import { NoEncontrado, ValidacionFallida } from '#shared/errores'
import {
    LIMITE_MAXIMO,
    LIMITE_POR_DEFECTO,
    codificarCursor,
    decodificarCursor,
    paginar,
    type OpcionesPaginacion,
    type Pagina,
} from '#shared/paginacion'
import type { EstadoServicioConPendiente } from '#shared/eventos'
import { filtrarPorAlcance, type Alcance, type DimensionesRecurso, type FiltrosDimension } from '#core/acl'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import type { COINCIDENCIAS_TELEFONO } from '#core/telefonos'
import { sqlNitNormalizado } from '#core/identidad'

/**
 * Lecturas de clientes y zonas. `buscarClientes` busca por nombre, código (`C-000455`) o código
 * externo (exactos), nombre fiscal, NIT/CUI,
 * teléfono o móvil, correo, user_ppp de alguno de sus servicios o una IP (IPv4 vigente o IPv6
 * dentro de un prefijo vigente). Con `buscar_red=false` (contrato Iris 0.8.1) no compara contra
 * datos de red: ni IPv4, ni prefijos IPv6, ni user_ppp.
 */

export const COLUMNAS_CLIENTE = [
    'id',
    'codigo',
    'codigo_externo',
    'nombre',
    'tipo',
    'tipo_documento_fiscal',
    'nit_cui',
    'nit_cui_invalido',
    'nombre_fiscal',
    'direccion_fiscal',
    'pais_fiscal',
    'agente_retencion_iva',
    'sector_publico',
    'email',
    'telefono',
    'movil',
    'direccion',
    'referencia',
    'coordenadas',
    'zona_id',
    'campos_personalizados',
    'canal_preferido',
    'telegram_chat_id',
    'responsable_pago_id',
    'referido_por_id',
    'referido_empresa_id',
    'nit_verificado_en',
    'nit_verificado_por',
    'version',
    'created_at',
    'updated_at',
] as const

export type ClienteVista = Record<(typeof COLUMNAS_CLIENTE)[number], unknown> & {
    id: number
    version: number
    responsable_pago_id: number | null
    /** nombre del responsable de pago (lectura; no es columna) */
    responsable_pago_nombre: string | null
    /** nombre de quien verificó el NIT (Iris 0.14.1; lectura, no es columna) */
    nit_verificado_por_nombre: string | null
    /** códigos de referido del cliente, uno por empresa (`core.codigos_referido`; lectura) */
    codigos_referido: Array<{ empresa_id: number; codigo: string }>
    /** id en el sistema de origen (`core.ids_externos`, importador) o null */
    externo: IdExterno | null
    /** solo con el filtro `telefono` (contrato Iris 0.6.0 §7.6) */
    coincide_en?: Array<(typeof COINCIDENCIAS_TELEFONO)[number]>
    /** solo con el filtro `posibles_duplicados`: el grupo con el mismo DPI o NIT */
    duplicado?: GrupoDuplicado
}

/** Clientes con el mismo DPI (CUI) o NIT normalizado (respuesta 4 del PM, 3 dic 2026). */
export interface GrupoDuplicado {
    /** el id menor del grupo: lo identifica sin exponer el documento */
    grupo_id: number
    /** todos los clientes del grupo, este incluido, por id */
    clientes: number[]
}

/** Nombre del responsable de pago de `core.clientes as c` (subconsulta escalar). */
const NOMBRE_RESPONSABLE =
    '(SELECT r.nombre FROM core.clientes r WHERE r.id = c.responsable_pago_id) AS responsable_pago_nombre'

/** Nombre del usuario que verificó el NIT de `core.clientes as c` (subconsulta escalar). */
const NOMBRE_VERIFICADOR_NIT =
    '(SELECT u.nombre FROM core.usuarios u WHERE u.id = c.nit_verificado_por) AS nit_verificado_por_nombre'

/** Códigos de referido de `core.clientes as c`, por empresa (subconsulta escalar). */
const CODIGOS_REFERIDO =
    "(SELECT coalesce(jsonb_agg(jsonb_build_object('empresa_id', k.empresa_id, 'codigo', k.codigo) ORDER BY k.empresa_id), '[]'::jsonb) FROM core.codigos_referido k WHERE k.cliente_id = c.id) AS codigos_referido"

function columnasVista(cliente: QueryClientContract) {
    return [
        ...COLUMNAS_CLIENTE.map((col) => `c.${col}`),
        cliente.raw(NOMBRE_RESPONSABLE),
        cliente.raw(NOMBRE_VERIFICADOR_NIT),
        cliente.raw(CODIGOS_REFERIDO),
        cliente.raw(sqlExterno('cliente', 'c.id')),
    ]
}

export interface FiltrosClientes extends OpcionesPaginacion {
    q?: string
    zona_id?: number
    /** cliente con al menos un servicio que cumpla a la vez estado, router y plan */
    estado_servicio?: EstadoServicioConPendiente
    router_id?: number
    plan_id?: number
    /** alguna `billing.facturas` en estado `vencida` (true) o ninguna (false) */
    con_deuda_vencida?: boolean
    /** alguna `billing.promesas` en estado `activa` (true) o ninguna (false) */
    con_promesa_activa?: boolean
    /** dependientes de este responsable de pago */
    responsable_pago_id?: number
    /** solo clientes con al menos un servicio no retirado (el mismo que cumpla estado, router y plan) */
    excluir_retirados?: boolean
    /** documento fiscal marcado inválido por la migración (true) o no (false) */
    nit_cui_invalido?: boolean
    /**
     * Teléfono ya normalizado (`normalizarTelefono`, contrato Iris 0.6.0 §7.6): coincidencia exacta
     * de dígitos sobre `telefono`, `movil` y el `contacto_telefono` de sus servicios no retirados.
     * Cada fila trae además `coincide_en[]`.
     */
    telefono?: string
    /**
     * false: `q` no coincide por datos de red del servicio (IPv4, prefijo IPv6, user_ppp). Por
     * defecto true, el comportamiento de siempre (contrato Iris 0.8.1).
     */
    buscar_red?: boolean
    /**
     * true: solo los clientes que comparten DPI (CUI) o NIT con otro, agrupados (cada fila con
     * `duplicado`), ordenados por grupo y luego por id. Solo lectura: nunca los une.
     */
    posibles_duplicados?: boolean
}

/** Opciones de lectura que no son filtros del usuario. */
export interface OpcionesBusquedaClientes {
    /**
     * La búsqueda `q` no compara contra `nit_cui` (usuario técnico Iris, contrato 0.6.0 §1.1: si
     * buscar por el documento encontrara al cliente, Iris podría probar documentos sin el límite de
     * `clientes.verificar_identidad`).
     */
    sinDocumento?: boolean
}

/**
 * Clave de comparación de un teléfono: solo dígitos, sin `00` internacional delante y con `502`
 * delante si quedan 8 dígitos (teléfonos viejos guardados sin normalizar, `5512-3344`).
 */
export function claveTelefono(valor: string): string {
    let digitos = valor.replace(/\D/g, '')
    if (digitos.startsWith('00')) digitos = digitos.slice(2)
    return digitos.length === 8 ? `502${digitos}` : digitos
}

/** La misma `claveTelefono` en SQL sobre una columna. */
export function sqlClaveTelefono(columna: string): string {
    const d = `regexp_replace(coalesce(${columna}, ''), '\\D', '', 'g')`
    return `(CASE WHEN ${d} LIKE '00%' THEN substr(${d}, 3) WHEN length(${d}) = 8 THEN '502' || ${d} ELSE ${d} END)`
}

/** Servicio no retirado del cliente `c` cuyo contacto en sitio tiene esa clave (y empresas, si hay). */
function sqlContactoServicio(empresas: number[] | null): { sql: string; extra: number[] } {
    // un placeholder por empresa: knex expande los arreglos de los bindings
    const filtroEmpresa = !empresas
        ? ''
        : empresas.length === 0
          ? ' AND false'
          : ` AND s_tel.empresa_id IN (${empresas.map(() => '?').join(', ')})`
    return {
        sql: `EXISTS (SELECT 1 FROM core.servicios s_tel WHERE s_tel.cliente_id = c.id AND s_tel.estado <> 'retirado'${filtroEmpresa} AND ${sqlClaveTelefono('s_tel.contacto_telefono')} = ?)`,
        extra: empresas ?? [],
    }
}

function aplicarTelefono(
    consulta: DatabaseQueryBuilderContract<any>,
    telefono: string,
    empresas: number[] | null,
) {
    const clave = claveTelefono(telefono)
    const contacto = sqlContactoServicio(empresas)
    const tel = sqlClaveTelefono('c.telefono')
    const movil = sqlClaveTelefono('c.movil')
    consulta.select(
        db.raw(
            `array_remove(ARRAY[
                CASE WHEN ${tel} = ? THEN 'telefono' END,
                CASE WHEN ${movil} = ? THEN 'movil' END,
                CASE WHEN ${contacto.sql} THEN 'contacto_servicio' END
            ], NULL) AS coincide_en`,
            [clave, clave, ...contacto.extra, clave],
        ),
    )
    consulta.where((w) =>
        w
            .whereRaw(`${tel} = ?`, [clave])
            .orWhereRaw(`${movil} = ?`, [clave])
            .orWhereRaw(contacto.sql, [...contacto.extra, clave]),
    )
}

/** Cómo se filtra `core.clientes as c` por alcance. */
export const dimensionesCliente: FiltrosDimension = {
    zona: (q, ids) => q.whereIn('c.zona_id', ids),
    router: (q, ids) =>
        q.whereExists((s) =>
            s
                .from('core.servicios as s_al')
                .whereRaw('s_al.cliente_id = c.id')
                .whereIn('s_al.router_id', ids),
        ),
}

function escaparLike(texto: string): string {
    return texto.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** Búsqueda con forma de teléfono: `5512-3344`, `+502 7777 6655`, `(502) 2233.4455`. */
const PARECE_TELEFONO = /^\+?[\d\s().-]+$/

function aplicarBusqueda(
    consulta: DatabaseQueryBuilderContract<any>,
    q: string,
    sinDocumento = false,
    buscarRed = true,
) {
    const texto = q.trim()
    if (texto === '') return
    const esIp = isIP(texto) !== 0

    if (esIp && buscarRed) {
        consulta.whereExists((s) =>
            s
                .from('core.servicios as s_ip')
                .whereRaw('s_ip.cliente_id = c.id')
                .where((w) =>
                    w
                        .whereExists((a) =>
                            a
                                .from('network.ipv4_asignaciones as a4')
                                .whereRaw('a4.servicio_id = s_ip.id')
                                .whereNull('a4.fin')
                                .whereRaw('a4.ip = ?::inet', [texto]),
                        )
                        .orWhereExists((a) =>
                            a
                                .from('network.ipv6_asignaciones as a6')
                                .whereRaw('a6.servicio_id = s_ip.id')
                                .whereNull('a6.fin')
                                .whereRaw('a6.prefijo >>= ?::inet', [texto]),
                        ),
                ),
        )
        return
    }

    const patron = `%${escaparLike(texto)}%`
    const digitos = texto.replace(/\D/g, '')
    const nit = texto.replace(/[\s-]/g, '').toUpperCase()
    consulta.where((w) => {
        w.whereILike('c.nombre', patron)
            .orWhere('c.codigo', texto.toUpperCase())
            .orWhereRaw('lower(c.codigo_externo) = ?', [texto.toLowerCase()])
            .orWhereILike('c.nombre_fiscal', patron)
            .orWhereILike('c.email', patron)
        if (!sinDocumento) w.orWhere('c.nit_cui', nit)
        if (buscarRed) {
            w.orWhereExists((s) =>
                s
                    .from('core.servicios as s_q')
                    .whereRaw('s_q.cliente_id = c.id')
                    .whereILike('s_q.user_ppp', patron),
            )
        }
        // Teléfono solo si la búsqueda tiene forma de teléfono (dígitos, espacios, guiones, `+`,
        // paréntesis o puntos). Con texto mezclado («Pagina1234abcd», un código, un correo) sus
        // dígitos sueltos encontraban clientes ajenos por su teléfono.
        // Una IP (`buscar_red=false`) no es un teléfono aunque tenga dígitos y puntos.
        if (!esIp && digitos.length >= 4 && PARECE_TELEFONO.test(texto)) {
            // teléfonos guardados con espacios o guiones: se comparan solo los dígitos
            const tel = `%${digitos}%`
            w.orWhereRaw(`regexp_replace(coalesce(c.telefono, ''), '\\D', '', 'g') LIKE ?`, [tel]).orWhereRaw(
                `regexp_replace(coalesce(c.movil, ''), '\\D', '', 'g') LIKE ?`,
                [tel],
            )
        }
    })
}

/**
 * Filtros del listado (pedido del PM): estado, router y plan se exigen sobre el MISMO servicio;
 * deuda vencida y promesa activa son solo lectura sobre `billing` (A3 es dueño de esas tablas).
 */
function aplicarFiltrosAvanzados(consulta: DatabaseQueryBuilderContract<any>, filtros: FiltrosClientes) {
    if (filtros.estado_servicio || filtros.router_id || filtros.plan_id || filtros.excluir_retirados) {
        consulta.whereExists((s) => {
            s.from('core.servicios as s_f').whereRaw('s_f.cliente_id = c.id')
            if (filtros.estado_servicio) s.where('s_f.estado', filtros.estado_servicio)
            if (filtros.excluir_retirados) s.whereNot('s_f.estado', 'retirado')
            if (filtros.router_id) s.where('s_f.router_id', filtros.router_id)
            if (filtros.plan_id) s.where('s_f.plan_id', filtros.plan_id)
        })
    }
    if (filtros.con_deuda_vencida !== undefined) {
        const deuda = (s: DatabaseQueryBuilderContract<any>) =>
            s.from('billing.facturas as f_v').whereRaw('f_v.cliente_id = c.id').where('f_v.estado', 'vencida')
        if (filtros.con_deuda_vencida) consulta.whereExists(deuda)
        else consulta.whereNotExists(deuda)
    }
    if (filtros.con_promesa_activa !== undefined) {
        const promesa = (s: DatabaseQueryBuilderContract<any>) =>
            s.from('billing.promesas as p_a').whereRaw('p_a.cliente_id = c.id').where('p_a.estado', 'activa')
        if (filtros.con_promesa_activa) consulta.whereExists(promesa)
        else consulta.whereNotExists(promesa)
    }
}

/**
 * Multiempresa: el cliente no tiene empresa, sus servicios sí. Con `empresas` (filtro de
 * `empresasDeLaLista`) solo salen los clientes con algún servicio en esas empresas y los que aún no
 * tienen servicios (recién creados: los ve cualquier empresa). null = todos.
 */
export function clienteEnEmpresas(q: DatabaseQueryBuilderContract<any>, ids: number[]) {
    q.where((w) =>
        w
            .whereExists((s) =>
                s
                    .from('core.servicios as s_em')
                    .whereRaw('s_em.cliente_id = c.id')
                    .whereIn('s_em.empresa_id', ids),
            )
            .orWhereNotExists((s) => s.from('core.servicios as s_sin').whereRaw('s_sin.cliente_id = c.id')),
    )
}

export async function buscarClientes(
    filtros: FiltrosClientes,
    alcance?: Alcance,
    empresas: number[] | null = null,
    opciones: OpcionesBusquedaClientes = {},
): Promise<Pagina<ClienteVista>> {
    const consulta = db.from('core.clientes as c').select(columnasVista(db.connection()))
    if (filtros.zona_id) consulta.where('c.zona_id', filtros.zona_id)
    if (filtros.responsable_pago_id) consulta.where('c.responsable_pago_id', filtros.responsable_pago_id)
    if (filtros.nit_cui_invalido !== undefined) consulta.where('c.nit_cui_invalido', filtros.nit_cui_invalido)
    if (filtros.q) aplicarBusqueda(consulta, filtros.q, opciones.sinDocumento, filtros.buscar_red ?? true)
    if (filtros.telefono) aplicarTelefono(consulta, filtros.telefono, empresas)
    aplicarFiltrosAvanzados(consulta, filtros)
    filtrarPorAlcance(consulta, alcance, dimensionesCliente)
    filtrarPorEmpresa(consulta, empresas, clienteEnEmpresas)
    if (filtros.posibles_duplicados) {
        if (opciones.sinDocumento) {
            // el usuario técnico de Iris no compara documentos (contrato 0.6.0 §1.1)
            throw new ValidacionFallida([
                {
                    field: 'posibles_duplicados',
                    message: 'No disponible con el token de Iris',
                    rule: 'posibles_duplicados',
                },
            ])
        }
        return paginarDuplicados(consulta, filtros, empresas)
    }
    return paginar<ClienteVista>(consulta, filtros, { columna: 'c.id' })
}

/** Documentos que cuentan para «Posibles duplicados»: DPI (CUI) y NIT; nunca CF ni pasaporte. */
const DOCUMENTOS_DUPLICADO = `('nit', 'cui')`

/**
 * «Posibles duplicados» (respuesta 4 del PM, 3 dic 2026): los clientes cuyo DPI o NIT normalizado
 * (`sqlNitNormalizado`: sin espacios ni guiones, en mayúsculas) lo tiene también otro cliente de las
 * mismas empresas. Cada grupo sale junto: orden por `grupo_id` (el id menor) y luego por id, con un
 * cursor de las dos claves. Solo lee; unirlos es una acción aparte que hace una persona.
 */
async function paginarDuplicados(
    consulta: DatabaseQueryBuilderContract<any>,
    opciones: OpcionesPaginacion,
    empresas: number[] | null,
): Promise<Pagina<ClienteVista>> {
    const norm = sqlNitNormalizado
    let filtroEmpresa = ''
    if (empresas) {
        filtroEmpresa =
            empresas.length === 0
                ? ' AND false'
                : ` AND (EXISTS (SELECT 1 FROM core.servicios s_d WHERE s_d.cliente_id = d.id AND s_d.empresa_id IN (${empresas.map(() => '?').join(', ')}))
                     OR NOT EXISTS (SELECT 1 FROM core.servicios s_d WHERE s_d.cliente_id = d.id))`
    }
    consulta
        .joinRaw(
            `JOIN (SELECT ${norm('d.nit_cui')} AS documento, min(d.id) AS grupo_id,
                          array_agg(d.id ORDER BY d.id) AS clientes
                     FROM core.clientes d
                    WHERE d.tipo_documento_fiscal IN ${DOCUMENTOS_DUPLICADO}
                      AND ${norm('d.nit_cui')} <> ''${filtroEmpresa}
                    GROUP BY 1
                   HAVING count(*) > 1) dup
               ON dup.documento = ${norm('c.nit_cui')} AND c.tipo_documento_fiscal IN ${DOCUMENTOS_DUPLICADO}`,
            empresas ?? [],
        )
        .select('dup.grupo_id as duplicado_grupo_id', 'dup.clientes as duplicado_clientes')
    if (opciones.cursor) {
        const valor = decodificarCursor(opciones.cursor)
        const partes = typeof valor === 'string' ? valor.split(':').map(Number) : []
        if (partes.length !== 2 || partes.some((p) => !Number.isSafeInteger(p))) {
            throw new ValidacionFallida([{ field: 'cursor', message: 'Cursor inválido', rule: 'cursor' }])
        }
        const [grupo, id] = partes as [number, number]
        consulta.whereRaw('(dup.grupo_id > ? OR (dup.grupo_id = ? AND c.id > ?))', [grupo, grupo, id])
    }
    const limite = Math.min(Math.max(opciones.limit ?? LIMITE_POR_DEFECTO, 1), LIMITE_MAXIMO)
    const filas = (await consulta
        .orderBy('dup.grupo_id', 'asc')
        .orderBy('c.id', 'asc')
        .limit(limite + 1)) as Array<
        ClienteVista & { duplicado_grupo_id?: number | string; duplicado_clientes?: Array<number | string> }
    >
    const hayMas = filas.length > limite
    const data = (hayMas ? filas.slice(0, limite) : filas).map((f) => {
        const { duplicado_grupo_id: grupo, duplicado_clientes: ids, ...resto } = f
        return {
            ...resto,
            duplicado: { grupo_id: Number(grupo), clientes: (ids ?? []).map(Number) },
        } as ClienteVista
    })
    const ultima = data.at(-1)
    return {
        data,
        nextCursor: hayMas && ultima ? codificarCursor(`${ultima.duplicado!.grupo_id}:${ultima.id}`) : null,
    }
}

export async function verCliente(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ClienteVista> {
    const fila = (await cliente
        .from('core.clientes as c')
        .where('c.id', id)
        .select(columnasVista(cliente))
        .first()) as ClienteVista | null
    if (!fila) throw new NoEncontrado(`El cliente ${id} no existe`)
    return fila
}

/** Fila de `GET /clientes/:id/dependientes`. */
export interface DependienteVista {
    id: number
    nombre: string
    nit_cui: string | null
    /** servicios no retirados */
    servicios: number
    /**
     * Estado resumido de sus servicios: el más grave entre los no retirados
     * (`suspendido` > `limitado` > `activo`); `retirado` si todos lo están; null sin servicios.
     */
    estado_servicio: EstadoServicioConPendiente | null
}

const RESUMEN_SERVICIOS = `
    (SELECT count(*) FILTER (WHERE s.estado <> 'retirado')::int
       FROM core.servicios s WHERE s.cliente_id = c.id) AS servicios,
    (SELECT CASE
                WHEN bool_or(s.estado = 'suspendido') THEN 'suspendido'
                WHEN bool_or(s.estado = 'limitado') THEN 'limitado'
                WHEN bool_or(s.estado = 'activo') THEN 'activo'
                WHEN bool_or(s.estado = 'pendiente_instalacion') THEN 'pendiente_instalacion'
                WHEN count(*) > 0 THEN 'retirado'
            END
       FROM core.servicios s WHERE s.cliente_id = c.id) AS estado_servicio`

/**
 * Clientes de los que `responsableId` es responsable de pago (A4 los muestra debajo del pagador
 * en el cobro). 404 si el responsable no existe. Paginado por cursor sobre `c.id`.
 */
export async function listarDependientes(
    responsableId: number,
    opciones: OpcionesPaginacion,
    alcance?: Alcance,
): Promise<Pagina<DependienteVista>> {
    const existe = await db.from('core.clientes').where('id', responsableId).select('id').first()
    if (!existe) throw new NoEncontrado(`El cliente ${responsableId} no existe`)
    const consulta = db
        .from('core.clientes as c')
        .where('c.responsable_pago_id', responsableId)
        .select('c.id', 'c.nombre', 'c.nit_cui', db.raw(RESUMEN_SERVICIOS))
    filtrarPorAlcance(consulta, alcance, dimensionesCliente)
    return paginar<DependienteVista>(consulta, opciones, { columna: 'c.id', direccion: 'asc' })
}

/** Dimensiones de alcance de un cliente: su zona y los routers de sus servicios. */
export async function dimensionesDeCliente(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<DimensionesRecurso> {
    const fila = (await cliente.from('core.clientes').where('id', id).select('zona_id').first()) as {
        zona_id: number | null
    } | null
    if (!fila) throw new NoEncontrado(`El cliente ${id} no existe`)
    const routers = (await cliente
        .from('core.servicios')
        .where('cliente_id', id)
        .distinct('router_id')) as Array<{ router_id: number }>
    return { zona: [fila.zona_id], router: routers.map((r) => r.router_id) }
}

const COLUMNAS_ZONA = ['id', 'nombre', 'empresa_sugerida_id', 'activo', 'version', 'created_at', 'updated_at']

/** Zonas por nombre; `activo` filtra (sin él, todas: activas e inactivas). */
export async function listarZonas(filtros: { activo?: boolean } = {}) {
    const consulta = db.from('core.zonas').orderBy('nombre').select(COLUMNAS_ZONA)
    if (filtros.activo !== undefined) consulta.where('activo', filtros.activo)
    return consulta
}

export async function verZona(id: number, cliente: QueryClientContract = db.connection()) {
    const fila = await cliente.from('core.zonas').where('id', id).select(COLUMNAS_ZONA).first()
    if (!fila) throw new NoEncontrado(`La zona ${id} no existe`)
    return fila as {
        id: number
        nombre: string
        empresa_sugerida_id: number | null
        activo: boolean
        version: number
    }
}
