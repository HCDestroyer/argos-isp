import { isIP } from 'node:net'
import { sqlExterno, type IdExterno } from '#core/ids_externos'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { DatabaseQueryBuilderContract } from '@adonisjs/lucid/types/querybuilder'
import { NoEncontrado, Prohibido, ValidacionFallida } from '#shared/errores'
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
import type { TipoServicio } from '#core/tipos_servicio'
import type { MetodoPago } from '#shared/eventos'
import {
    aplicarDireccion,
    coincidenciasDePagina,
    completarResumen,
    consultaFacturasPorNumero,
    consultaRecibosPorNumero,
    dirCliente,
    facturaExacta,
    interpretarDocumento,
    palabrasDireccion,
    sqlDeudaDias,
    sqlClientesPorDeudaDias,
    sqlMetodoHabitual,
    sqlClientesPorMetodoHabitual,
    sqlClientesPorSaldo,
    saldoCeroEnRango,
    sqlPalabras,
    sqlResumenServicios,
    sqlSaldo,
    subServiciosPorDireccion,
    textoBusqueda,
    type Coincidencia,
    type FacturaExacta,
    type PermisosBusqueda,
    type ResumenServicios,
} from '#core/consultas/busqueda_clientes'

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
    /** Iris 0.15.1 (A57): qué datos de contacto cuentan como registrados (lectura; no es columna) */
    contactos_registrados: ContactosRegistrados
    /** id en el sistema de origen (`core.ids_externos`, importador) o null */
    externo: IdExterno | null
    /** solo con el filtro `telefono` (contrato Iris 0.6.0 §7.6) */
    coincide_en?: Array<(typeof COINCIDENCIAS_TELEFONO)[number]>
    /** solo con el filtro `posibles_duplicados`: el grupo con el mismo DPI o NIT */
    duplicado?: GrupoDuplicado
    /** búsqueda avanzada (16 dic): por qué coincidió con `q` (no con el token de Iris) */
    coincidencias?: Coincidencia[]
    /** búsqueda avanzada: servicios del cliente por estado (empresas de la lista) */
    servicios_resumen?: ResumenServicios
    /** búsqueda avanzada: saldo del auxiliar CxC (null sin `clientes.estado_cuenta`) */
    saldo?: string | null
    /** búsqueda avanzada: días de la deuda vencida más vieja (null si no debe vencido o sin permiso) */
    deuda_dias?: number | null
}

/** Página de `GET /clientes`: con `factura_exacta` cuando `q` es una sola factura. */
export interface PaginaClientes extends Pagina<ClienteVista> {
    factura_exacta?: FacturaExacta | null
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

/**
 * Contrato Iris 0.15.1 (A57, §7.5): `telefono`, `movil` y `email` de `core.clientes as c` que cuentan como
 * registrados: con valor y fuera de `campos_sin_confirmar` (lo que llegó desde Iris por A43 o A39 hasta que
 * se confirme). Solo booleanos, nunca el valor.
 */
const CONTACTOS_REGISTRADOS = `jsonb_build_object(
    'telefono', coalesce(c.telefono, '') <> '' AND NOT ('telefono' = ANY(c.campos_sin_confirmar)),
    'movil', coalesce(c.movil, '') <> '' AND NOT ('movil' = ANY(c.campos_sin_confirmar)),
    'email', coalesce(c.email, '') <> '' AND NOT ('email' = ANY(c.campos_sin_confirmar))
) AS contactos_registrados`

export interface ContactosRegistrados {
    telefono: boolean
    movil: boolean
    email: boolean
}

/** ¿Cambió `contactos_registrados` entre dos lecturas del cliente? (`cliente.actualizado`, Iris 0.15.1) */
export function cambianContactosRegistrados(antes: ClienteVista, despues: ClienteVista): boolean {
    const a = antes.contactos_registrados
    const d = despues.contactos_registrados
    return a.telefono !== d.telefono || a.movil !== d.movil || a.email !== d.email
}

function columnasVista(cliente: QueryClientContract) {
    return [
        ...COLUMNAS_CLIENTE.map((col) => `c.${col}`),
        cliente.raw(CONTACTOS_REGISTRADOS),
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
    /** búsqueda avanzada (16 dic 2026): todos se cumplen a la vez; los de varios valores, «o» */
    direccion?: string
    direccion_en?: 'cliente' | 'servicio' | 'ambas'
    zonas?: number[]
    estados_servicio?: EstadoServicioConPendiente[]
    tipos_servicio?: TipoServicio[]
    servicio_alta_desde?: string
    servicio_alta_hasta?: string
    cliente_desde?: string
    cliente_hasta?: string
    saldo_min?: string
    saldo_max?: string
    deuda_dias_min?: number
    deuda_dias_max?: number
    metodos_pago?: MetodoPago[]
    con_correo?: boolean
    con_telefono?: boolean
    campo_personalizado?: string
    campo_valor?: string
}

/** Opciones de lectura que no son filtros del usuario. */
export interface OpcionesBusquedaClientes {
    /**
     * La búsqueda `q` no compara contra `nit_cui` (usuario técnico Iris, contrato 0.6.0 §1.1: si
     * buscar por el documento encontrara al cliente, Iris podría probar documentos sin el límite de
     * `clientes.verificar_identidad`).
     */
    sinDocumento?: boolean
    /**
     * Permisos de quien busca (búsqueda avanzada). Sin ellos (token de Iris) la lista se comporta como
     * en el contrato 0.8.1: `q` sin dirección ni factura, filas sin resumen ni `coincidencias`.
     */
    permisos?: PermisosBusqueda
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
    conColumnas = true,
) {
    const clave = claveTelefono(telefono)
    const contacto = sqlContactoServicio(empresas)
    const tel = sqlClaveTelefono('c.telefono')
    const movil = sqlClaveTelefono('c.movil')
    if (conColumnas) {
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
    }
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

/** `q` con forma de teléfono (para buscar por los dígitos del teléfono y el móvil). */
function pareceTelefono(texto: string): boolean {
    return isIP(texto) === 0 && texto.replace(/\D/g, '').length >= 4 && PARECE_TELEFONO.test(texto)
}

function aplicarBusqueda(
    consulta: DatabaseQueryBuilderContract<any>,
    q: string,
    sinDocumento = false,
    buscarRed = true,
    empresas: number[] | null = null,
    permisos?: PermisosBusqueda,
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
        // Búsqueda avanzada (16 dic): dirección y referencia del cliente y de sus servicios, factura
        // y recibo. Sin `permisos` (token de Iris) no: el contrato 0.8.1 no las incluye.
        if (!permisos) return
        const palabras = palabrasDireccion(texto)
        if (palabras.length > 0 && textoBusqueda(texto).replaceAll(' ', '').length >= 3) {
            const dir = sqlPalabras(dirCliente('c'), palabras)
            w.orWhereRaw(`(${dir.sql})`, dir.valores).orWhereIn(
                'c.id',
                subServiciosPorDireccion(palabras, empresas),
            )
        }
        const doc = interpretarDocumento(texto)
        if (doc && !sinDocumento) {
            const facturas = permisos.facturas
                ? consultaFacturasPorNumero(doc, empresas, permisos.facturas)
                : null
            if (facturas) w.orWhereIn('c.id', facturas.select('f_q.cliente_id'))
            const recibos = permisos.pagos ? consultaRecibosPorNumero(doc, empresas, permisos.pagos) : null
            if (recibos) w.orWhereIn('c.id', recibos.select('r_q.cliente_id'))
        }
    })
}

/**
 * Filtros del listado (pedido del PM): estado, router y plan se exigen sobre el MISMO servicio;
 * deuda vencida y promesa activa son solo lectura sobre `billing` (A3 es dueño de esas tablas).
 */
function aplicarFiltrosAvanzados(
    consulta: DatabaseQueryBuilderContract<any>,
    filtros: FiltrosClientes,
    empresas: number[] | null,
    enBloque: boolean,
) {
    const delServicio =
        filtros.estado_servicio ||
        filtros.router_id ||
        filtros.plan_id ||
        filtros.excluir_retirados ||
        filtros.estados_servicio?.length ||
        filtros.tipos_servicio?.length ||
        filtros.servicio_alta_desde ||
        filtros.servicio_alta_hasta
    if (delServicio) {
        const alta = `(coalesce(s_f.instalado_en, s_f.created_at) AT TIME ZONE 'America/Guatemala')::date`
        consulta.whereExists((s) => {
            s.from('core.servicios as s_f').whereRaw('s_f.cliente_id = c.id')
            if (filtros.estado_servicio) s.where('s_f.estado', filtros.estado_servicio)
            if (filtros.estados_servicio?.length) s.whereIn('s_f.estado', filtros.estados_servicio)
            if (filtros.tipos_servicio?.length) s.whereIn('s_f.tipo_servicio', filtros.tipos_servicio)
            if (filtros.excluir_retirados) s.whereNot('s_f.estado', 'retirado')
            if (filtros.router_id) s.where('s_f.router_id', filtros.router_id)
            if (filtros.plan_id) s.where('s_f.plan_id', filtros.plan_id)
            if (filtros.servicio_alta_desde) s.whereRaw(`${alta} >= ?::date`, [filtros.servicio_alta_desde])
            if (filtros.servicio_alta_hasta) s.whereRaw(`${alta} <= ?::date`, [filtros.servicio_alta_hasta])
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
    if (filtros.zonas?.length) consulta.whereIn('c.zona_id', filtros.zonas)
    if (filtros.direccion) {
        aplicarDireccion(
            consulta,
            palabrasDireccion(filtros.direccion),
            filtros.direccion_en ?? 'ambas',
            empresas,
        )
    }
    const creado = `(c.created_at AT TIME ZONE 'America/Guatemala')::date`
    if (filtros.cliente_desde) consulta.whereRaw(`${creado} >= ?::date`, [filtros.cliente_desde])
    if (filtros.cliente_hasta) consulta.whereRaw(`${creado} <= ?::date`, [filtros.cliente_hasta])
    if (filtros.con_correo !== undefined) {
        consulta.whereRaw(`(nullif(btrim(c.email), '') IS ${filtros.con_correo ? 'NOT ' : ''}NULL)`)
    }
    if (filtros.con_telefono !== undefined) {
        const con = `(nullif(btrim(c.telefono), '') IS NOT NULL OR nullif(btrim(c.movil), '') IS NOT NULL)`
        consulta.whereRaw(filtros.con_telefono ? con : `NOT ${con}`)
    }
    if (filtros.campo_personalizado) {
        if (filtros.campo_valor !== undefined && filtros.campo_valor !== '') {
            consulta.whereRaw(`lower(c.campos_personalizados ->> ?) = lower(?)`, [
                filtros.campo_personalizado,
                filtros.campo_valor,
            ])
        } else {
            consulta.whereRaw(`nullif(c.campos_personalizados ->> ?, '') IS NOT NULL`, [
                filtros.campo_personalizado,
            ])
        }
    }
    // cuenta: solo lectura del auxiliar CxC y de las facturas pendientes (A3 es dueño)
    aplicarFiltrosCuenta(consulta, filtros, empresas, enBloque)
}

/**
 * Filtros de cuenta (solo lectura del auxiliar CxC, de las facturas y de los pagos; A3 es dueño).
 *
 * `enBloque` (conteo y exportación, que recorren a todos los clientes): un agregado `GROUP BY
 * cliente_id` por filtro en lugar de una subconsulta por cliente. Medido el 26 dic sobre 10 000
 * clientes y 480 000 movimientos CxC: `contar` con `saldo_min` pasó de ≈ 900 ms a ≈ 250 ms.
 *
 * Sin `enBloque` (la lista paginada): la subconsulta por fila. Con `ORDER BY c.id LIMIT n` Postgres
 * deja de evaluar al llenar la página (≈ 14 ms con muchos deudores), mientras que el agregado
 * siempre recorre el auxiliar entero (≈ 250 ms). Los dos dan exactamente el mismo resultado.
 */
function aplicarFiltrosCuenta(
    consulta: DatabaseQueryBuilderContract<any>,
    filtros: FiltrosClientes,
    empresas: number[] | null,
    enBloque: boolean,
) {
    if (filtros.saldo_min !== undefined || filtros.saldo_max !== undefined) {
        if (enBloque) {
            // sin movimientos CxC el saldo es 0: si 0 cumple, salen todos menos los que no cumplen
            const ceroCumple = saldoCeroEnRango(filtros.saldo_min, filtros.saldo_max)
            const saldo = sqlClientesPorSaldo(empresas, filtros.saldo_min, filtros.saldo_max, ceroCumple)
            consulta.whereRaw(`c.id ${ceroCumple ? 'NOT IN' : 'IN'} (${saldo.sql})`, saldo.valores)
        } else {
            const saldo = sqlSaldo(empresas)
            if (filtros.saldo_min !== undefined) {
                consulta.whereRaw(`${saldo.sql} >= ?::numeric`, [...saldo.valores, filtros.saldo_min])
            }
            if (filtros.saldo_max !== undefined) {
                consulta.whereRaw(`${saldo.sql} <= ?::numeric`, [...saldo.valores, filtros.saldo_max])
            }
        }
    }
    if (filtros.deuda_dias_min !== undefined || filtros.deuda_dias_max !== undefined) {
        if (enBloque) {
            const deuda = sqlClientesPorDeudaDias(empresas, filtros.deuda_dias_min, filtros.deuda_dias_max)
            consulta.whereRaw(`c.id IN (${deuda.sql})`, deuda.valores)
        } else {
            const deuda = sqlDeudaDias(empresas)
            if (filtros.deuda_dias_min !== undefined) {
                consulta.whereRaw(`${deuda.sql} >= ?`, [...deuda.valores, filtros.deuda_dias_min])
            }
            if (filtros.deuda_dias_max !== undefined) {
                consulta.whereRaw(`${deuda.sql} <= ?`, [...deuda.valores, filtros.deuda_dias_max])
            }
        }
    }
    if (filtros.metodos_pago?.length) {
        if (enBloque) {
            const metodo = sqlClientesPorMetodoHabitual(empresas, filtros.metodos_pago)
            consulta.whereRaw(`c.id IN (${metodo.sql})`, metodo.valores)
        } else {
            const metodo = sqlMetodoHabitual(empresas)
            consulta.whereRaw(`${metodo.sql} IN (${filtros.metodos_pago.map(() => '?').join(', ')})`, [
                ...metodo.valores,
                ...filtros.metodos_pago,
            ])
        }
    }
}

/** Filtros de cuenta que piden permisos aparte de `clientes.ver` (403 si no los tiene). */
function exigirPermisosDeFiltros(filtros: FiltrosClientes, permisos: PermisosBusqueda | undefined) {
    const cuenta = ['saldo_min', 'saldo_max', 'deuda_dias_min', 'deuda_dias_max'] as const
    if (cuenta.some((k) => filtros[k] !== undefined) && !permisos?.estadoCuenta) {
        throw new Prohibido('Filtrar por saldo o días de deuda requiere el permiso clientes.estado_cuenta')
    }
    if (filtros.metodos_pago?.length && !permisos?.pagos) {
        throw new Prohibido('Filtrar por «paga con» requiere el permiso pagos.ver')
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

/**
 * Consulta de clientes con todos los filtros, el alcance y las empresas, sin columnas: la comparten
 * la lista, el conteo y la exportación. `cuentaEnBloque`: los filtros de cuenta con un agregado por
 * cliente (conteo y exportación; ver `aplicarFiltrosCuenta`).
 */
function construirConsulta(
    filtros: FiltrosClientes,
    alcance: Alcance | undefined,
    empresas: number[] | null,
    opciones: OpcionesBusquedaClientes,
    conColumnas: boolean,
    cuentaEnBloque = false,
): DatabaseQueryBuilderContract<any> {
    exigirPermisosDeFiltros(filtros, opciones.permisos)
    const consulta = db.from('core.clientes as c')
    if (conColumnas) consulta.select(columnasVista(db.connection()))
    filtrarClientes(consulta, filtros, alcance, empresas, opciones, conColumnas, cuentaEnBloque)
    return consulta
}

/** Aplica a `core.clientes as c` los filtros, el alcance y las empresas. */
function filtrarClientes(
    consulta: DatabaseQueryBuilderContract<any>,
    filtros: FiltrosClientes,
    alcance: Alcance | undefined,
    empresas: number[] | null,
    opciones: OpcionesBusquedaClientes,
    conColumnas = false,
    cuentaEnBloque = false,
) {
    if (filtros.zona_id) consulta.where('c.zona_id', filtros.zona_id)
    if (filtros.responsable_pago_id) consulta.where('c.responsable_pago_id', filtros.responsable_pago_id)
    if (filtros.nit_cui_invalido !== undefined) consulta.where('c.nit_cui_invalido', filtros.nit_cui_invalido)
    if (filtros.q) {
        aplicarBusqueda(
            consulta,
            filtros.q,
            opciones.sinDocumento,
            filtros.buscar_red ?? true,
            empresas,
            opciones.permisos,
        )
    }
    if (filtros.telefono) aplicarTelefono(consulta, filtros.telefono, empresas, conColumnas)
    aplicarFiltrosAvanzados(consulta, filtros, empresas, cuentaEnBloque)
    filtrarPorAlcance(consulta, alcance, dimensionesCliente)
    filtrarPorEmpresa(consulta, empresas, clienteEnEmpresas)
}

/** Columnas del resumen de la fila (búsqueda avanzada): servicios por estado, saldo y deuda. */
function seleccionarResumen(
    consulta: DatabaseQueryBuilderContract<any>,
    empresas: number[] | null,
    permisos: PermisosBusqueda,
) {
    const resumen = sqlResumenServicios(empresas)
    consulta.select(db.raw(`${resumen.sql} AS servicios_resumen`, resumen.valores))
    if (permisos.estadoCuenta) {
        const saldo = sqlSaldo(empresas)
        const deuda = sqlDeudaDias(empresas)
        consulta.select(
            db.raw(`(${saldo.sql})::numeric(14, 2)::text AS saldo`, saldo.valores),
            db.raw(`${deuda.sql} AS deuda_dias`, deuda.valores),
        )
    } else {
        consulta.select(db.raw('NULL::text AS saldo'), db.raw('NULL::integer AS deuda_dias'))
    }
}

function normalizarResumen<T extends ClienteVista>(fila: T): T {
    return {
        ...fila,
        servicios_resumen: completarResumen(fila.servicios_resumen),
        deuda_dias:
            fila.deuda_dias === null || fila.deuda_dias === undefined ? null : Number(fila.deuda_dias),
        saldo: fila.saldo ?? null,
    }
}

export async function buscarClientes(
    filtros: FiltrosClientes,
    alcance?: Alcance,
    empresas: number[] | null = null,
    opciones: OpcionesBusquedaClientes = {},
): Promise<PaginaClientes> {
    const consulta = construirConsulta(filtros, alcance, empresas, opciones, true)
    const permisos = opciones.permisos
    if (permisos) seleccionarResumen(consulta, empresas, permisos)
    let pagina: PaginaClientes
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
        pagina = await paginarDuplicados(consulta, filtros, empresas)
    } else {
        pagina = await paginar<ClienteVista>(consulta, filtros, { columna: 'c.id' })
    }
    if (!permisos) return pagina

    pagina.data = pagina.data.map(normalizarResumen)
    const q = filtros.q?.trim()
    if (q) {
        const porFila = await coincidenciasDePagina(pagina.data, q, {
            sinDocumento: opciones.sinDocumento ?? false,
            buscarRed: filtros.buscar_red ?? true,
            esIp: isIP(q) !== 0,
            pareceTelefono: pareceTelefono(q),
            empresas,
            permisos,
        })
        pagina.data = pagina.data.map((fila) => ({ ...fila, coincidencias: porFila.get(fila.id) ?? [] }))
        pagina.factura_exacta =
            !filtros.cursor && permisos.facturas
                ? await facturaExacta(q, empresas, permisos.facturas, (sub) => {
                      filtrarPorAlcance(sub, alcance, dimensionesCliente)
                      filtrarPorEmpresa(sub, empresas, clienteEnEmpresas)
                  })
                : null
    }
    return pagina
}

/** `GET /clientes/contar`: cuántos clientes cumplen los filtros, sin traer filas («Ver 37 clientes»). */
export async function contarClientes(
    filtros: FiltrosClientes,
    alcance?: Alcance,
    empresas: number[] | null = null,
    opciones: OpcionesBusquedaClientes = {},
): Promise<{ total: number }> {
    const consulta = construirConsulta(filtros, alcance, empresas, opciones, false, true)
    if (filtros.posibles_duplicados) {
        if (opciones.sinDocumento) {
            throw new ValidacionFallida([
                {
                    field: 'posibles_duplicados',
                    message: 'No disponible con el token de Iris',
                    rule: 'posibles_duplicados',
                },
            ])
        }
        unirDuplicados(consulta, empresas)
    }
    const fila = (await consulta.count('* as total').first()) as { total: number | string } | null
    return { total: Number(fila?.total ?? 0) }
}

/** Fila de la exportación (`GET /clientes/exportar`). */
export interface ClienteExportable extends ClienteVista {
    zona_nombre: string | null
}

/**
 * Lee para exportar: todos los que cumplen los filtros, por id, hasta `tope + 1` filas (quien llama
 * decide qué hacer si hay más). Lleva el resumen de la fila y el nombre de la zona.
 */
export async function clientesParaExportar(
    filtros: FiltrosClientes,
    alcance: Alcance | undefined,
    empresas: number[] | null,
    opciones: OpcionesBusquedaClientes & { permisos: PermisosBusqueda },
    tope: number,
): Promise<ClienteExportable[]> {
    const consulta = construirConsulta(filtros, alcance, empresas, opciones, true, true)
    seleccionarResumen(consulta, empresas, opciones.permisos)
    consulta.select(db.raw('(SELECT z.nombre FROM core.zonas z WHERE z.id = c.zona_id) AS zona_nombre'))
    if (filtros.posibles_duplicados) unirDuplicados(consulta, empresas)
    const filas = (await consulta.orderBy('c.id', 'asc').limit(tope + 1)) as ClienteExportable[]
    return filas.map(normalizarResumen)
}

/** Documentos que cuentan para «Posibles duplicados»: DPI (CUI) y NIT; nunca CF ni pasaporte. */
const DOCUMENTOS_DUPLICADO = `('nit', 'cui')`

/** Une `c` con los grupos de «Posibles duplicados» (`dup.grupo_id`, `dup.clientes`). */
function unirDuplicados(consulta: DatabaseQueryBuilderContract<any>, empresas: number[] | null) {
    const norm = sqlNitNormalizado
    let filtroEmpresa = ''
    if (empresas) {
        filtroEmpresa =
            empresas.length === 0
                ? ' AND false'
                : ` AND (EXISTS (SELECT 1 FROM core.servicios s_d WHERE s_d.cliente_id = d.id AND s_d.empresa_id IN (${empresas.map(() => '?').join(', ')}))
                     OR NOT EXISTS (SELECT 1 FROM core.servicios s_d WHERE s_d.cliente_id = d.id))`
    }
    consulta.joinRaw(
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
}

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
    unirDuplicados(consulta, empresas)
    consulta.select('dup.grupo_id as duplicado_grupo_id', 'dup.clientes as duplicado_clientes')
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

const COLUMNAS_ZONA = [
    'id',
    'nombre',
    'empresa_sugerida_id',
    'municipio',
    'activo',
    'version',
    'created_at',
    'updated_at',
]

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
        municipio: string | null
        activo: boolean
        version: number
    }
}
