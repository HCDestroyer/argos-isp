import type { Problem, Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import type { ManejadorFixture, RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { ipEnCidr, ipv4ANumero, PATRON_IPV4 } from '~/utils/red'
import { bd, planesDelRouter, siguienteId } from '../bd'
import { localAddressServicio, resolverServidorServicio } from '../redAcceso/rutas'
import {
    ahora,
    conIdempotencia,
    conPermiso,
    cuerpoObjeto,
    datosInvalidos,
    empresaActivaDe,
    empresasDeLista,
    idDe,
    noEncontrado,
    normalizar,
    numeroQuery,
    paginar,
    problemaTipado,
    registrarAccion,
    usuariosPorToken,
    versionCambiada,
} from '../comun'
import { nuevaSesion } from '../sesiones/datos'
import { codigoServicio, precioMensualServicio } from './datos'
import { asignarIncluidos, aplicarBloqueoPorEstado, bajaPorRetiro, bloqueoCambioEmpresa, reconciliarIncluidos } from '../adicionales/rutas'
import { advertenciasServicio, TIPOS_PLAN } from '../planes/tipos'
import { pendienteInstalacion } from './instalacion'
import { planTemporalDe } from './planesTemporales'
import { iptvResumen, planSinSincronizar, registrarIptvAlta, validarIptvAlta } from './iptv'
import { errorTelefono, telefonoGuardado } from '../telefonos'

type Servicio = Schema<'Servicio'>
type Errores = NonNullable<Problem['errors']>

function numeroAIp(numero: number): string {
    return [24, 16, 8, 0].map(desplazamiento => Math.floor(numero / 2 ** desplazamiento) % 256).join('.')
}

/**
 * Siguiente IP libre de las redes estáticas del router (salta red, gateway y broadcast); con
 * `redId` (`red_ipv4_id`), solo de esa red.
 */
function ipLibre(routerId: number, redId?: number): string | null {
    const usadas = new Set(bd.servicios.map(s => s.ipv4).filter(Boolean))
    for (const red of bd.redesIpv4.filter(r => r.router_id === routerId && (redId === undefined ? r.tipo === 'estatico' : r.id === redId))) {
        const [base = '', prefijo = '32'] = red.cidr.split('/')
        const inicio = ipv4ANumero(base) ?? 0
        const tamano = 2 ** (32 - Number(prefijo))
        for (let numero = inicio + 2; numero < inicio + tamano - 1; numero++) {
            const ip = numeroAIp(numero)
            if (!usadas.has(ip) && ip !== red.gateway) {
                return ip
            }
        }
    }
    return null
}

/** Nombres que la vista `Servicio` de la API trae con subconsultas (día 3). */
export function nombresDe(clienteId: number, planId: number, routerId: number | null): Pick<Servicio, 'cliente_nombre' | 'plan_nombre' | 'plan_tipo' | 'router_nombre' | 'zona_nombre'> {
    const cliente = bd.clientes.find(c => c.id === clienteId)
    const plan = bd.planes.find(p => p.id === planId)
    return {
        cliente_nombre: cliente?.nombre ?? '',
        plan_nombre: plan?.nombre ?? '',
        // Tipo del plan (A1, solo lectura): sigue al plan si se cambia ahí.
        plan_tipo: plan?.tipo ?? 'residencial',
        router_nombre: bd.routers.find(r => r.id === routerId)?.nombre ?? '',
        zona_nombre: bd.zonas.find(z => z.id === cliente?.zona_id)?.nombre ?? null,
    }
}

/** El servicio como lo devuelve la API: con los nombres al día (un cliente renombrado, por ejemplo). */
function vista(servicio: Servicio): Servicio {
    // Red de acceso (A1): la API siempre envía el servidor PPPoE y el local-address (null si no hay).
    // Tipo, adicionales activos resumidos, Nodo e IPTV (A1, 17 dic): la API siempre los manda.
    const plan = bd.planes.find(p => p.id === servicio.plan_id)
    const adicionales = bd.adicionalesServicio
        .filter(a => a.servicio_id === servicio.id && a.estado === 'activo')
        .map(a => ({ id: a.id, adicional_id: a.adicional_id, nombre: a.adicional_nombre, modalidad: a.modalidad, estado: a.estado, precio: a.precio, bloqueo: a.bloqueo }))
    return { ...servicio, tipo_servicio: plan?.tipo_servicio ?? 'internet', componentes: plan?.componentes ?? ['internet'], adicionales, nodo: servicio.nodo ?? null, iptv: iptvResumen(servicio.id), ...nombresDe(servicio.cliente_id, servicio.plan_id, servicio.router_id), precio_mensual: precioMensualServicio(servicio.costo_override, servicio.plan_id, bd.planes), moneda: 'GTQ', plan_temporal: planTemporalDe(servicio.id), servidor_pppoe_id: servicio.servidor_pppoe_id ?? null, local_address: servicio.local_address ?? null, local_address_derivado: servicio.local_address_derivado ?? false }
}

function texto(valor: unknown): string | null {
    return typeof valor === 'string' && valor.trim() ? valor.trim() : null
}

const TIPOS = ['pppoe', 'ip_estatica', 'dhcp_fija'] as const
const PATRON_MAC_FIXTURE = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/

function tipoDe(valor: unknown): Servicio['tipo_conexion'] | null {
    return typeof valor === 'string' && (TIPOS as readonly string[]).includes(valor) ? (valor as Servicio['tipo_conexion']) : null
}

/**
 * Como `validarTipoConexion` (A1): sin PPPoE no hay credenciales ni IPv6 por RADIUS ni plan solo
 * IPv6; `dhcp_fija` y el amarre exigen MAC; el amarre es solo sin PPPoE.
 */
function validarTipo(tipo: Servicio['tipo_conexion'], datos: { modo: string, mac: string | null, amarre: boolean, planV6: boolean, conUsuario: boolean, conClave: boolean }): Errores {
    const errores: Errores = []
    if (tipo !== 'pppoe') {
        if (datos.conUsuario) {
            errores.push({ field: 'user_ppp', message: 'Solo los servicios pppoe tienen user_ppp', rule: 'tipo_conexion' })
        }
        if (datos.conClave) {
            errores.push({ field: 'pass_ppp', message: 'Solo los servicios pppoe tienen pass_ppp', rule: 'tipo_conexion' })
        }
        if (datos.modo === 'radius_servicio' || datos.modo === 'radius_pool') {
            errores.push({ field: 'ipv6_modo', message: 'Sin PPPoE no hay RADIUS: el modo IPv6 debe ser duid, estatico o ninguno', rule: 'tipo_conexion' })
        }
        if (datos.planV6) {
            errores.push({ field: 'tipo_conexion', message: 'Un servicio sin PPPoE necesita IPv4 y el plan es solo IPv6', rule: 'plan' })
        }
    }
    if (datos.mac !== null && !PATRON_MAC_FIXTURE.test(datos.mac)) {
        errores.push({ field: 'mac', message: 'MAC inválida', rule: 'regex' })
    }
    if (tipo === 'dhcp_fija' && !datos.mac) {
        errores.push({ field: 'mac', message: 'dhcp_fija requiere la MAC del equipo', rule: 'required' })
    }
    if (datos.amarre) {
        if (tipo === 'pppoe') {
            errores.push({ field: 'amarre_ip_mac', message: 'El amarre IP-MAC es solo para servicios sin PPPoE', rule: 'tipo_conexion' })
        }
        else if (!datos.mac) {
            errores.push({ field: 'mac', message: 'El amarre IP-MAC requiere la MAC del equipo', rule: 'required' })
        }
    }
    return errores
}

/** `MENSAJE_PPPOE_LOCAL_REQUIERE_API` de A2 (`apps/api/app/network/modo_seguridad.ts`). */
export const MENSAJE_API_PPPOE_LOCAL = 'Este router no usa RADIUS: los clientes PPPoE se crean como secrets por su API REST, y el router no '
    + 'tiene usuario y contraseña de la API. Complétalos en el router o usa uno con RADIUS'

/**
 * Como `exigirPppoeAdmitido` (A2, `contratos/pppoe-local.md` §9): un PPPoE en un router `api` sin
 * usuario o contraseña de la API responde 422 `pppoe_local_requiere_api` en `router_id`.
 */
function pppoeSinRadius(routerId: number | null, tipo: Servicio['tipo_conexion']): RespuestaFixture | null {
    const router = bd.routers.find(r => r.id === routerId)
    if ((tipo ?? 'pppoe') !== 'pppoe' || router?.modo_seguridad !== 'api' || (router.api_usuario && router.tiene_api_password)) {
        return null
    }
    return problemaTipado(422, 'pppoe_local_requiere_api', 'Regla de negocio', MENSAJE_API_PPPOE_LOCAL, [
        { field: 'router_id', rule: 'pppoe_local_requiere_api', message: MENSAJE_API_PPPOE_LOCAL },
    ])
}

/** Ubicación y contacto en sitio (pedidos A12–A14 de Iris): largo y teléfono solo si cambia. */
function erroresContacto(cuerpo: Record<string, unknown>, actual?: Servicio): Errores {
    const errores: Errores = []
    for (const [campo, maximo] of [['referencia', 300], ['contacto_nombre', 200]] as const) {
        const valor = cuerpo[campo]
        if (typeof valor === 'string' && valor.trim().length > maximo) {
            errores.push({ field: campo, message: `Máximo ${maximo} caracteres`, rule: 'maxLength' })
        }
    }
    const telefono = errorTelefono('contacto_telefono', cuerpo.contacto_telefono, actual?.contacto_telefono)
    if (telefono) {
        errores.push(telefono)
    }
    return errores
}

/** Tipo del router (`contratos/tipo-conexion-router.md`): el servicio lo toma (sin router, el de siempre). */
function tipoDelRouter(routerId: number | null): Servicio['tipo_conexion'] & string {
    return bd.routers.find(r => r.id === routerId)?.tipo_conexion ?? 'pppoe'
}

const ETIQUETA_TIPO_SERVICIO: Record<string, string> = { pppoe: 'PPPoE', ip_estatica: 'IP estática', dhcp_fija: 'DHCP fija' }

/** Como `exigirTipoDelRouter` (A1): otro tipo que el del router → 422 `tipo_conexion_del_router`. */
function tipoDistintoDelRouter(tipoRouter: string, pedido: unknown): RespuestaFixture | null {
    if (pedido === undefined || pedido === tipoRouter || !tipoDe(pedido)) {
        return null
    }
    const mensaje = `El tipo de conexión lo define el router: este router es ${ETIQUETA_TIPO_SERVICIO[tipoRouter]} y todos sus `
        + `servicios usan ese tipo. No mandes tipo_conexion (o manda ${tipoRouter}); para usar `
        + `${ETIQUETA_TIPO_SERVICIO[String(pedido)]}, elige un router de ese tipo o cambia el tipo del router`
    return problemaTipado(422, 'tipo_conexion_del_router', 'Regla de negocio', mensaje, [
        { field: 'tipo_conexion', rule: 'tipo_conexion_del_router', message: mensaje },
    ])
}

function validarAlta(cuerpo: Record<string, unknown>): Errores {
    const errores: Errores = []
    const tipo = cuerpo.tipo_conexion === undefined ? tipoDelRouter(Number(cuerpo.router_id)) : tipoDe(cuerpo.tipo_conexion)
    if (!tipo) {
        errores.push({ field: 'tipo_conexion', message: 'Debe ser pppoe, ip_estatica o dhcp_fija', rule: 'enum' })
    }
    else {
        errores.push(...validarTipo(tipo, {
            modo: typeof cuerpo.ipv6_modo === 'string' ? cuerpo.ipv6_modo : 'radius_servicio',
            mac: texto(cuerpo.mac),
            amarre: cuerpo.amarre_ip_mac === true,
            planV6: bd.planes.find(p => p.id === cuerpo.plan_id)?.dual_stack === 'v6',
            conUsuario: cuerpo.user_ppp !== undefined,
            conClave: cuerpo.pass_ppp !== undefined,
        }))
    }
    const { cliente_id: clienteId, router_id: routerId, plan_id: planId, user_ppp: usuario, ipv4 } = cuerpo
    if (!bd.clientes.some(c => c.id === clienteId)) {
        errores.push({ field: 'cliente_id', message: 'El cliente no existe', rule: 'exists' })
    }
    if (!bd.routers.some(r => r.id === routerId && r.activo)) {
        errores.push({ field: 'router_id', message: 'El router no existe o está inactivo', rule: 'exists' })
    }
    const planAlta = bd.planes.find(p => p.id === planId)
    if (!planAlta?.global && !(bd.planesPorRouter[Number(routerId)] ?? []).includes(Number(planId))) {
        errores.push({ field: 'plan_id', message: 'El plan no está implementado en ese router', rule: 'plan_router' })
    }
    if (typeof usuario === 'string' && bd.servicios.some(s => s.user_ppp === usuario)) {
        errores.push({ field: 'user_ppp', message: 'Ese usuario PPP ya existe', rule: 'unique' })
    }
    errores.push(...erroresContacto(cuerpo))
    errores.push(...validarIptvAlta(cuerpo))
    if (cuerpo.estado_inicial !== undefined && cuerpo.estado_inicial !== 'activo' && cuerpo.estado_inicial !== 'pendiente_instalacion') {
        errores.push({ field: 'estado_inicial', message: 'Debe ser activo o pendiente_instalacion', rule: 'enum' })
    }
    const redId = cuerpo.red_ipv4_id
    if (redId !== undefined && !bd.redesIpv4.some(r => r.id === redId && r.router_id === routerId)) {
        errores.push({ field: 'red_ipv4_id', message: 'La red no existe o no es del router', rule: 'red_router' })
    }
    // Sin `plantilla_facturacion_id` (técnico sin plantillas.ver): la única plantilla, o 422 si hay varias.
    if (!('plantilla_facturacion_id' in cuerpo) && bd.plantillas.length > 1) {
        errores.push({ field: 'plantilla_facturacion_id', message: 'Hay varias plantillas de facturación: elige una', rule: 'required' })
    }
    if (typeof ipv4 === 'string') {
        if (bd.servicios.some(s => s.ipv4 === ipv4)) {
            errores.push({ field: 'ipv4', message: 'Esa IP ya está asignada a otro servicio', rule: 'unique' })
        }
        else if (!bd.redesIpv4.some(r => r.router_id === routerId && ipEnCidr(ipv4, r.cidr))) {
            errores.push({ field: 'ipv4', message: 'La IP no pertenece a ninguna red del router', rule: 'red' })
        }
    }
    return errores
}

/** Empresa de un servicio nuevo, como `CrearServicio` (A1): explícita > zona > router > activa > 1. */
function empresaDelAlta(solicitud: SolicitudFixture, cuerpo: Record<string, unknown>, routerId: number): number {
    if (typeof cuerpo.empresa_id === 'number') {
        return cuerpo.empresa_id
    }
    const cliente = bd.clientes.find(c => c.id === Number(cuerpo.cliente_id))
    const zona = bd.zonas.find(z => z.id === cliente?.zona_id)?.empresa_sugerida_id
    const router = bd.routers.find(r => r.id === routerId)?.empresa_sugerida_id
    return zona ?? router ?? empresaActivaDe(solicitud) ?? 1
}
function crearServicio(solicitud: SolicitudFixture): Servicio | Errores {
    const cuerpo = cuerpoObjeto(solicitud)
    const errores = validarAlta(cuerpo)
    if (errores.length) {
        return errores
    }
    const routerId = Number(cuerpo.router_id)
    const ipv4 = texto(cuerpo.ipv4) ?? ipLibre(routerId, typeof cuerpo.red_ipv4_id === 'number' ? cuerpo.red_ipv4_id : undefined)
    if (!ipv4) {
        return [{ field: 'ipv4', message: 'No quedan IPs libres en las redes del router', rule: 'agotado' }]
    }
    const id = siguienteId(bd.servicios)
    const cliente = bd.clientes.find(c => c.id === cuerpo.cliente_id)
    const plan = bd.planes.find(p => p.id === cuerpo.plan_id)
    const tipo = tipoDelRouter(routerId)
    const modo = (cuerpo.ipv6_modo as Servicio['ipv6_modo'] | undefined) ?? (tipo === 'pppoe' ? 'radius_servicio' : 'ninguno')
    const conV6 = modo === 'radius_servicio' && plan?.dual_stack !== 'v4' && bd.ipv6Bloques.some(b => b.router_id === routerId)
    const momento = ahora()
    const pendiente = cuerpo.estado_inicial === 'pendiente_instalacion'
    return {
        id,
        codigo: codigoServicio(id),
        nombre: texto(cuerpo.nombre) ?? null,
        cliente_id: Number(cuerpo.cliente_id),
        // Multiempresa (A1): explícita > la sugerida de la zona del cliente > la del router > la activa > la 1.
        empresa_id: empresaDelAlta(solicitud, cuerpo, routerId),
        router_id: routerId,
        plan_id: Number(cuerpo.plan_id),
        plantilla_facturacion_id: 'plantilla_facturacion_id' in cuerpo
            ? (typeof cuerpo.plantilla_facturacion_id === 'number' ? cuerpo.plantilla_facturacion_id : null)
            : (bd.plantillas[0]?.id ?? null),
        // `estado_inicial` (A1, `contratos/instalacion.md` §1): `activo` por defecto.
        estado: pendiente ? 'pendiente_instalacion' : 'activo',
        promesa_activa: false,
        tipo_conexion: tipo,
        amarre_ip_mac: tipo !== 'pppoe' && cuerpo.amarre_ip_mac === true,
        user_ppp: tipo === 'pppoe' ? (texto(cuerpo.user_ppp) ?? `cliente${cliente?.id ?? id}.${id}`) : null,
        mac: texto(cuerpo.mac),
        direccion: texto(cuerpo.direccion),
        referencia: texto(cuerpo.referencia),
        contacto_nombre: texto(cuerpo.contacto_nombre),
        contacto_telefono: telefonoGuardado(cuerpo.contacto_telefono, null),
        coordenadas: texto(cuerpo.coordenadas),
        fecha_instalacion: texto(cuerpo.fecha_instalacion),
        // Un pendiente no tiene fecha de activación hasta `activar-instalacion`.
        instalado_en: pendiente ? null : momento,
        planta: null,
        costo_override: texto(cuerpo.costo_override),
        precio_mensual: precioMensualServicio(texto(cuerpo.costo_override), Number(cuerpo.plan_id), bd.planes),
        moneda: 'GTQ',
        excluir_firewall: cuerpo.excluir_firewall === true,
        ipv4,
        prefijo_enlace_v6: conV6 ? `2001:db8:1000:${(id * 16).toString(16)}::/64` : null,
        prefijo_delegado_v6: modo === 'estatico'
            ? texto(cuerpo.prefijo_delegado_v6)
            : conV6 ? `2001:db8:10${(40 + id).toString(16)}:${(id * 256).toString(16)}::/${plan?.tamano_prefijo_delegado ?? 56}` : null,
        ipv6_modo: plan?.dual_stack === 'v4' ? 'ninguno' : modo,
        ipv6_duid: texto(cuerpo.ipv6_duid),
        suspension_manual: false,
        suspension_manual_motivo: null,
        ...nombresDe(Number(cuerpo.cliente_id), Number(cuerpo.plan_id), routerId),
        excepciones: typeof cuerpo.excepciones === 'object' && cuerpo.excepciones !== null ? (cuerpo.excepciones as Schema<'ExcepcionesServicio'>) : {},
        plan_temporal: null,
        externo: null,
        version: 1,
        created_at: momento,
        updated_at: momento,
    }
}

/** Contraseña PPPoE determinista para los servicios de los fixtures (la API la genera al dar de alta). */
export function claveGenerada(id: number): string {
    const alfabeto = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    let semilla = id * 7919 + 104729
    let clave = ''
    for (let i = 0; i < 12; i++) {
        semilla = (semilla * 48271) % 2147483647
        clave += alfabeto[semilla % alfabeto.length]
    }
    return clave
}

type EstadoServicio = Servicio['estado']

interface ReglaAccion {
    permiso: string
    /** Estados desde los que se permite; fuera de ellos, 422 como `ReglaNegocio`. */
    desde: EstadoServicio[]
    /** Estado al que pasa; `null` = no cambia (desconectar). */
    a: EstadoServicio | null
    /** Motivo del 422 cuando el estado no lo permite. */
    rechazo: (estado: EstadoServicio) => string
}

/**
 * Acciones explícitas del servicio con las mismas reglas que la máquina de estados de A1
 * (`cambiar_estado_servicio.ts`, `retirar_servicio.ts`): desde `retirado` no hay vuelta, y
 * retirar libera IPv4 y prefijos IPv6. Las que hoy responden 501 en la API se pueden simular
 * con `simularFalla('POST /api/v1/servicios/:id/suspender', 501)`.
 */
const REGLAS: Record<string, ReglaAccion> = {
    'suspender': {
        permiso: 'servicios.suspender',
        desde: ['activo', 'limitado'],
        a: 'suspendido',
        rechazo: estado => `El servicio está ${estado}; solo se suspende un servicio activo o limitado`,
    },
    'reactivar': {
        permiso: 'servicios.reactivar',
        desde: ['suspendido'],
        a: 'activo',
        rechazo: estado => `El servicio está ${estado}; solo se reactiva un servicio suspendido`,
    },
    'limitar': {
        permiso: 'servicios.limitar',
        desde: ['activo'],
        a: 'limitado',
        rechazo: estado => `El servicio está ${estado}; solo se limita un servicio activo`,
    },
    'quitar-limite': {
        permiso: 'servicios.quitar_limite',
        desde: ['limitado'],
        a: 'activo',
        rechazo: estado => `El servicio está ${estado}; no tiene límite que quitar`,
    },
    'retirar': {
        permiso: 'servicios.retirar',
        // Desde un pendiente también: la venta se cae antes de instalar (`contratos/instalacion.md` §1).
        desde: ['pendiente_instalacion', 'activo', 'limitado', 'suspendido'],
        a: 'retirado',
        rechazo: () => 'El servicio ya está retirado',
    },
    'desconectar': {
        permiso: 'servicios.desconectar',
        desde: ['activo', 'limitado', 'suspendido'],
        a: null,
        rechazo: () => 'El servicio está retirado y no tiene sesión',
    },
}

/** Verbo del 422 `servicio_pendiente_instalacion`, como `ServicioPendienteInstalacion` de A1. */
const VERBOS_PENDIENTE: Record<string, string> = {
    'suspender': 'suspender',
    'reactivar': 'reactivar',
    'limitar': 'limitar',
    'quitar-limite': 'quitar el límite de',
    'desconectar': 'desconectar',
}

/** Tolerancia de reloj de `instalado_en` (`TOLERANCIA_RELOJ_MS` de A1). */
const TOLERANCIA_RELOJ_MS = 5 * 60 * 1000
const CAMPOS_PLANTA = ['caja', 'puerto', 'olt', 'slot', 'pon', 'potencia_dbm'] as const

/**
 * Como `ActivarInstalacionServicio` (A1, `contratos/instalacion.md` §2): `Idempotency-Key`
 * obligatoria (400), 422 `servicio_no_pendiente` antes que la versión (409), `instalado_en` ni
 * futuro (5 min de tolerancia) ni anterior al alta, y la planta normalizada (potencia a 2 decimales).
 */
const activarInstalacion: ManejadorFixture = (solicitud) => {
    const indice = bd.servicios.findIndex(s => s.id === idDe(solicitud))
    const actual = bd.servicios[indice]
    if (!actual) {
        return noEncontrado('el servicio')
    }
    if (actual.estado !== 'pendiente_instalacion') {
        return problemaTipado(422, 'servicio_no_pendiente', 'Regla de negocio', `El servicio ${actual.id} no está pendiente de instalación (está ${actual.estado})`)
    }
    const cuerpo = cuerpoObjeto(solicitud)
    if (cuerpo.version !== actual.version) {
        return versionCambiada()
    }
    const errores: Errores = []
    const momento = Date.now()
    let instaladoEn = momento
    if (cuerpo.instalado_en !== undefined) {
        const fecha = typeof cuerpo.instalado_en === 'string' ? Date.parse(cuerpo.instalado_en) : Number.NaN
        if (Number.isNaN(fecha)) {
            errores.push({ field: 'instalado_en', message: 'Fecha y hora ISO 8601', rule: 'instante' })
        }
        else if (fecha > momento + TOLERANCIA_RELOJ_MS) {
            errores.push({ field: 'instalado_en', message: 'La fecha de instalación no puede ser futura', rule: 'no_futura' })
        }
        else if (fecha < Date.parse(actual.created_at)) {
            errores.push({ field: 'instalado_en', message: 'La fecha de instalación no puede ser anterior a la creación del servicio', rule: 'posterior_al_alta' })
        }
        else {
            instaladoEn = Math.min(fecha, momento)
        }
    }
    const entrada = typeof cuerpo.planta === 'object' && cuerpo.planta !== null ? (cuerpo.planta as Record<string, unknown>) : null
    const planta: NonNullable<Servicio['planta']> = {}
    for (const campo of CAMPOS_PLANTA) {
        const valor = entrada?.[campo]
        if (valor === undefined) {
            continue
        }
        if (typeof valor !== 'string' || !valor.trim()) {
            errores.push({ field: `planta.${campo}`, message: 'Texto de 1 a 100 caracteres', rule: 'string' })
            continue
        }
        if (campo === 'potencia_dbm') {
            if (!/^-?\d{1,2}(\.\d{1,2})?$/.test(valor.trim()) || new Decimal(valor).lt(-60) || new Decimal(valor).gt(10)) {
                errores.push({ field: 'planta.potencia_dbm', message: 'La potencia debe estar entre -60 y 10 dBm', rule: 'rango' })
                continue
            }
            planta.potencia_dbm = new Decimal(valor).toFixed(2)
            continue
        }
        planta[campo] = valor.trim()
    }
    if (errores.length) {
        return datosInvalidos(errores)
    }
    const instalado = new Date(instaladoEn).toISOString()
    const despues: Servicio = {
        ...actual,
        estado: 'activo',
        instalado_en: instalado,
        ...(entrada ? { planta } : {}),
        // Si estaba vacía, el día de `instalado_en` en Guatemala (UTC-6, sin horario de verano).
        fecha_instalacion: actual.fecha_instalacion ?? new Date(instaladoEn - 6 * 3600 * 1000).toISOString().slice(0, 10),
        version: actual.version + 1,
        updated_at: ahora(),
    }
    bd.servicios[indice] = despues
    registrarAccion(solicitud, 'servicios.activar_instalacion', { tipo: 'servicio', id: actual.id }, cuerpo)
    return { status: 200, cuerpo: vista(despues) }
}

/** Sin `Idempotency-Key`: 400 `idempotency_key_requerida` (`idempotente: 'obligatoria'` de A1). */
function conIdempotenciaObligatoria(manejador: ManejadorFixture): ManejadorFixture {
    const conClave = conIdempotencia(manejador)
    return solicitud => (solicitud.headers.get('Idempotency-Key')
        ? conClave(solicitud)
        : problemaTipado(400, 'idempotency_key_requerida', 'Falta Idempotency-Key', 'Esta operación exige la cabecera Idempotency-Key'))
}

function terminarSesiones(servicioId: number, causa: string): void {
    const momento = ahora()
    for (const sesion of bd.sesiones) {
        if (sesion.servicio_id === servicioId && sesion.fin === null) {
            sesion.fin = momento
            sesion.causa_fin = causa
        }
    }
}

const rutasAcciones: RutasFixture = Object.fromEntries(Object.entries(REGLAS).map(([ruta, regla]) => [
    `POST /api/v1/servicios/:id/${ruta}`,
    conPermiso(regla.permiso, conIdempotencia((solicitud) => {
        const indice = bd.servicios.findIndex(s => s.id === idDe(solicitud))
        const actual = bd.servicios[indice]
        if (!actual) {
            return noEncontrado('el servicio')
        }
        const motivo = texto(cuerpoObjeto(solicitud).motivo)
        if (!motivo || motivo.length < 3) {
            return datosInvalidos([{ field: 'motivo', message: 'El motivo debe tener al menos 3 caracteres', rule: 'minLength' }])
        }
        if (actual.estado === 'pendiente_instalacion' && ruta !== 'retirar') {
            return pendienteInstalacion(VERBOS_PENDIENTE[ruta])
        }
        if (actual.suspension_manual && (ruta === 'limitar' || ruta === 'quitar-limite')) {
            const rechazo: Problem = {
                type: 'urn:argosisp:problema:suspension_manual',
                title: 'Regla de negocio',
                status: 422,
                detail: 'El servicio está suspendido manualmente: reactívalo antes de cambiar su estado',
            }
            return { status: 422, cuerpo: rechazo }
        }
        if (!regla.desde.includes(actual.estado)) {
            const rechazo: Problem = { type: 'urn:argosisp:problema:regla_negocio', title: 'Regla de negocio', status: 422, detail: regla.rechazo(actual.estado) }
            return { status: 422, cuerpo: rechazo }
        }
        const despues: Servicio = regla.a === null
            ? actual
            : {
                    ...actual,
                    estado: regla.a,
                    version: actual.version + 1,
                    updated_at: ahora(),
                    ...(regla.a === 'retirado' ? { ipv4: null, prefijo_enlace_v6: null, prefijo_delegado_v6: null } : {}),
                    // `suspender` pone la marca de suspensión manual; solo `reactivar` la quita.
                    ...(ruta === 'suspender' ? { suspension_manual: true, suspension_manual_motivo: motivo } : {}),
                    ...(ruta === 'reactivar' ? { suspension_manual: false, suspension_manual_motivo: null } : {}),
                }
        bd.servicios[indice] = despues
        // Suspender bloquea sus adicionales y reactivar los desbloquea, en el mismo cambio (A1).
        aplicarBloqueoPorEstado(actual.id, actual.estado, despues.estado, motivo)
        if (regla.a === 'retirado') {
            // Retirar da de baja todos sus adicionales activos con el motivo del retiro (A1).
            bajaPorRetiro(actual.id, motivo)
        }
        // Suspender y limitar van por CoA (la sesión sigue); reactivar va por Disconnect-Request
        // (decisión del PM en lideres.md), igual que desconectar y retirar.
        if (regla.a === null || regla.a === 'retirado' || ruta === 'reactivar') {
            terminarSesiones(actual.id, 'Admin-Reset')
        }
        if (ruta === 'reactivar') {
            // El CPE vuelve a marcar enseguida y RADIUS ya lo autoriza como activo.
            bd.sesiones.push(nuevaSesion(siguienteId(bd.sesiones), despues, ahora()))
        }
        registrarAccion(solicitud, regla.permiso, { tipo: 'servicio', id: actual.id }, { id: actual.id, motivo })
        return { status: 200, cuerpo: vista(despues) }
    })),
]))

/**
 * Como `CambiarEmpresaServicio` (A1): `{ empresa_id, version, motivo }`. 422 `servicio_con_saldo`
 * si le quedan facturas por cobrar, 422 `servicio_retirado`, 403 `empresa_no_permitida` sin acceso a
 * las dos empresas, 409 por versión. Misma empresa: 200 sin cambios.
 */
const cambiarEmpresa: ManejadorFixture = (solicitud) => {
    const indice = bd.servicios.findIndex(s => s.id === idDe(solicitud))
    const actual = bd.servicios[indice]
    if (!actual) {
        return noEncontrado('el servicio')
    }
    const cuerpo = cuerpoObjeto(solicitud)
    if (cuerpo.version !== actual.version) {
        return versionCambiada()
    }
    const motivo = texto(cuerpo.motivo)
    const nueva = bd.empresas.find(e => e.id === cuerpo.empresa_id)
    const errores: NonNullable<Problem['errors']> = []
    if (!motivo || motivo.length < 3) {
        errores.push({ field: 'motivo', message: 'El motivo debe tener al menos 3 caracteres', rule: 'minLength' })
    }
    if (!nueva || !nueva.activa) {
        errores.push({ field: 'empresa_id', message: 'La empresa no existe o está inactiva', rule: 'exists' })
    }
    if (errores.length || !nueva) {
        return datosInvalidos(errores)
    }
    const actor = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
    const sinAcceso = [actual.empresa_id, nueva.id].find(id => !actor?.alcance_global && !(actor?.empresas ?? []).some(e => e.id === id))
    if (sinAcceso !== undefined) {
        return problemaTipado(403, 'empresa_no_permitida', 'Empresa no permitida', `No tienes acceso a la empresa ${sinAcceso}`)
    }
    if (actual.estado === 'retirado') {
        return problemaTipado(422, 'servicio_retirado', 'Regla de negocio', 'El servicio está retirado')
    }
    const saldo = bd.facturas
        .filter(f => f.servicio_id === actual.id && f.estado !== 'pagada' && f.estado !== 'anulada' && f.estado !== 'por_certificar')
        .reduce((total, f) => total.plus(f.total).minus(f.pagado), new Decimal(0))
    if (saldo.gt(0)) {
        return problemaTipado(422, 'servicio_con_saldo', 'Regla de negocio', `El servicio tiene Q ${saldo.toFixed(2)} pendientes: cóbralos o anúlalos antes de cambiar de empresa`)
    }
    if (nueva.id === actual.empresa_id) {
        return { status: 200, cuerpo: vista(actual) }
    }
    // Adicionales (A1): con cortesía o cobrado vigentes no se cambia; los incluidos se rehacen.
    const conAdicionales = bloqueoCambioEmpresa(actual.id)
    if (conAdicionales) {
        return conAdicionales
    }
    const despues: Servicio = { ...actual, empresa_id: nueva.id, version: actual.version + 1, updated_at: ahora() }
    bd.servicios[indice] = despues
    reconciliarIncluidos(despues, 'cambio_empresa')
    registrarAccion(solicitud, 'servicios.cambiar_empresa', { tipo: 'servicio', id: actual.id }, cuerpo)
    return { status: 200, cuerpo: vista(despues) }
}

/**
 * `POST /servicios/:id/sincronizar-router` (`servicios.sincronizar_router`, A1): en RB-Centro la
 * primera vez corrige la cola y la address-list y después responde `ya_estaba_bien`; CCR-Mixco no
 * tiene certificado en www-ssl (200 con `error`); un router inactivo o sin API → 422 `router_sin_api`.
 */
function sincronizarRouter(solicitud: SolicitudFixture): ReturnType<ManejadorFixture> {
    const servicio = bd.servicios.find(s => s.id === idDe(solicitud))
    if (!servicio) {
        return noEncontrado('el servicio')
    }
    if (servicio.estado === 'pendiente_instalacion') {
        return problemaTipado(422, 'servicio_pendiente_instalacion', 'Servicio pendiente de instalación', 'El servicio está pendiente de instalación: no tiene nada en el router hasta que se active la instalación (Activar instalación crea su configuración en el router)')
    }
    const router = bd.routers.find(r => r.id === servicio.router_id)
    if (!router || !router.activo) {
        return problemaTipado(422, 'router_sin_api', 'Router sin API', 'El router del servicio está inactivo: Argos no le envía comandos. Actívalo en su ficha')
    }
    if (!router.api_usuario || !router.tiene_api_password) {
        return problemaTipado(422, 'router_sin_api', 'Router sin API', `Argos no controla el router ${router.nombre} por la API: le falta el usuario y la clave de la API REST. Cárgalos en la ficha del router o genera su script de conexión`)
    }
    const base = { servicio_id: servicio.id, router_id: router.id }
    const falla = bd.fallasRouterOs[router.id]
    if (falla) {
        return { status: 200, cuerpo: { ...base, cambios: [], ya_estaba_bien: false, avisos: [], error: falla } satisfies Schema<'SincronizacionServicio'> }
    }
    if (router.id === 2) {
        return { status: 200, cuerpo: { ...base, cambios: [], ya_estaba_bien: false, avisos: [], error: { motivo: 'sin_certificado', detalle: 'El router no tiene certificado en www-ssl, así que no puede hacer HTTPS. En el router (New Terminal):\n/certificate add name=argos-ca common-name=argos-ca key-usage=key-cert-sign,crl-sign days-valid=3650\n/certificate sign argos-ca' } } satisfies Schema<'SincronizacionServicio'> }
    }
    const yaSincronizado = bd.acciones.some(a => a.accion === 'servicios.sincronizar_router' && a.entidad_id === servicio.id)
    const cambios: Schema<'SincronizacionServicio'>['cambios'] = yaSincronizado
        ? []
        : [
                { router_id: router.id, ruta: '/queue/simple', comment: `argosisp:servicio:${servicio.id}`, accion: 'actualizado' },
                { router_id: router.id, ruta: '/ip/firewall/address-list', comment: `argosisp:servicio:${servicio.id}`, accion: 'creado', duplicados: 1 },
            ]
    if (cambios.length) {
        registrarAccion(solicitud, 'servicios.sincronizar_router', { tipo: 'servicio', id: servicio.id }, {})
    }
    const avisos = servicio.estado === 'suspendido' ? ['El servicio está suspendido: queda en la address-list de corte hasta que se reactive'] : []
    return { status: 200, cuerpo: { ...base, cambios, ya_estaba_bien: cambios.length === 0, avisos, error: null } satisfies Schema<'SincronizacionServicio'> }
}

/**
 * La IPv4 nueva de `PUT /servicios/:id`, como `asignarIpv4` (A1, `network/ipam_v4.ts`): 422 en
 * `ipv4` si no es IPv4, si no es de una red del router o si es red, broadcast o gateway; 409
 * `ip_ocupada` si otro servicio la tiene.
 */
function ipv4DeEdicion(servicio: Servicio, ip: unknown, tipo: string): { errores: Errores } | { conflicto: RespuestaFixture } | { ip: string | null } {
    if (ip === undefined) {
        return { ip: servicio.ipv4 }
    }
    // `ipv4: null` (A1, `a1/tipo-por-router`): solo PPPoE la quita y queda en el pool del router.
    if (ip === null) {
        return tipo === 'pppoe'
            ? { ip: null }
            : { errores: [{ field: 'ipv4', message: 'Sin PPPoE la IPv4 es obligatoria: la cola, la address-list y el lease se identifican por ella. Cámbiala por otra en vez de quitarla', rule: 'required' }] }
    }
    if (typeof ip !== 'string' || !PATRON_IPV4.test(ip)) {
        return { errores: [{ field: 'ipv4', message: 'El campo ipv4 debe ser una dirección IPv4 válida', rule: 'ipAddress' }] }
    }
    const red = bd.redesIpv4.find(r => r.router_id === servicio.router_id && ipEnCidr(ip, r.cidr))
    if (!red) {
        return { errores: [{ field: 'ipv4', message: 'La IP no pertenece a ninguna red IPv4 del router', rule: 'red' }] }
    }
    const [base = '', prefijo = '32'] = red.cidr.split('/')
    const inicio = ipv4ANumero(base) ?? 0
    const numero = ipv4ANumero(ip) ?? 0
    const tamano = 2 ** (32 - Number(prefijo))
    if (numero === inicio || numero === inicio + tamano - 1 || ip === red.gateway) {
        return { errores: [{ field: 'ipv4', message: 'Es la dirección de red, broadcast o gateway', rule: 'reservada' }] }
    }
    const otro = bd.servicios.find(s => s.id !== servicio.id && s.ipv4 === ip)
    if (otro) {
        return { conflicto: problemaTipado(409, 'ip_ocupada', 'Conflicto', `La IP ${ip} ya está asignada al servicio ${otro.id}`) }
    }
    // Cuarentena sin TTL (A1, `a1/reuso`): una sesión abierta de otro servicio con esa IP la retiene.
    const sesion = bd.sesiones.find(x => x.fin === null && x.ipv4 === ip && x.servicio_id !== servicio.id)
    if (sesion) {
        return { conflicto: problemaTipado(409, 'ip_en_sesion', 'IP en uso por una sesión', `La IP ${ip} la usa todavía una sesión abierta${sesion.servicio_id ? ` del servicio ${sesion.servicio_id}` : ''}: se puede asignar cuando el router la cierre`) }
    }
    return { ip }
}

/**
 * Credenciales en `PUT /servicios/:id`, como `EditarServicio` (A1): `user_ppp` solo en PPPoE (con el
 * patrón del validador; 409 `user_ppp_duplicado` aparte); `pass_ppp` de 6 a 64 (y solo en PPPoE, lo
 * revisa `validarTipo`).
 */
function erroresCredencialesEdicion(cuerpo: Record<string, unknown>, tipo: string): Errores {
    const errores: Errores = []
    if (cuerpo.user_ppp !== undefined && tipo !== 'pppoe') {
        errores.push({ field: 'user_ppp', message: 'Solo los servicios pppoe tienen user_ppp', rule: 'tipo_conexion' })
    }
    else if (cuerpo.user_ppp !== undefined && (typeof cuerpo.user_ppp !== 'string' || !/^[A-Za-z0-9._@-]{3,64}$/.test(cuerpo.user_ppp.trim()))) {
        errores.push({ field: 'user_ppp', message: 'El formato de user_ppp no es válido', rule: 'regex' })
    }
    const clave = cuerpo.pass_ppp
    if (clave !== undefined && (typeof clave !== 'string' || clave.length < 6 || clave.length > 64)) {
        errores.push({ field: 'pass_ppp', message: 'El campo pass_ppp debe tener de 6 a 64 caracteres', rule: 'minLength' })
    }
    return errores
}

export const rutasServicios: RutasFixture = {
    'POST /api/v1/servicios/:id/sincronizar-router': conPermiso('servicios.sincronizar_router', conIdempotencia(sincronizarRouter)),
    'POST /api/v1/servicios/:id/activar-instalacion': conPermiso('servicios.activar_instalacion', conIdempotenciaObligatoria(activarInstalacion)),
    'POST /api/v1/servicios/:id/cambiar-empresa': conPermiso('servicios.cambiar_empresa', conIdempotencia(cambiarEmpresa)),
    // Inicio (A1, `agente/a1-datos-inicio`): conteo por estado con `servicios.ver`. Va antes de `:id`.
    'GET /api/v1/servicios/por-estado': conPermiso('servicios.ver', (solicitud) => {
        const empresas = empresasDeLista(solicitud)
        const filas = bd.servicios.filter(s => empresas === null || empresas.includes(s.empresa_id))
        const contar = (estado: Schema<'Servicio'>['estado']) => filas.filter(s => s.estado === estado).length
        const clientes = (estado: Schema<'Servicio'>['estado']) => new Set(filas.filter(s => s.estado === estado).map(s => s.cliente_id)).size
        const cuerpo: Schema<'ServiciosPorEstado'> = {
            servicios: { pendientes_instalacion: contar('pendiente_instalacion'), activos: contar('activo'), limitados: contar('limitado'), suspendidos: contar('suspendido'), retirados: contar('retirado') },
            clientes: { activos: clientes('activo'), limitados: clientes('limitado'), cortados: clientes('suspendido') },
        }
        return { status: 200, cuerpo }
    }),
    'GET /api/v1/servicios': conPermiso('servicios.ver', (solicitud) => {
        const q = normalizar(solicitud.query.get('q')?.trim())
        const cliente = numeroQuery(solicitud, 'cliente_id')
        const router = numeroQuery(solicitud, 'router_id')
        const plan = numeroQuery(solicitud, 'plan_id')
        const punto = numeroQuery(solicitud, 'punto_acceso_id')
        // «Ver sus servicios» de una red IPv4 (◆3 de Redes): con una IPv4 vigente dentro de esa red.
        const redIpv4 = numeroQuery(solicitud, 'red_ipv4_id')
        const cidrRed = redIpv4 === undefined ? null : (bd.redesIpv4.find(r => r.id === redIpv4)?.cidr ?? '0.0.0.0/32')
        const estado = solicitud.query.get('estado')
        const zona = numeroQuery(solicitud, 'zona_id')
        const deuda = solicitud.query.get('con_deuda_vencida')
        const tipo = solicitud.query.get('tipo_conexion')
        const tipoPlan = solicitud.query.get('tipo')
        // `modelo_onu` (◆8 de Configuración de TV): servicios con una ONU de ese modelo.
        const modeloOnu = solicitud.query.get('modelo_onu')?.trim().toLowerCase()
        if (tipoPlan && !(TIPOS_PLAN as readonly string[]).includes(tipoPlan)) {
            return datosInvalidos([{ field: 'tipo', message: 'Debe ser residencial, empresarial o dedicado', rule: 'enum' }])
        }
        const empresas = empresasDeLista(solicitud)
        const filas = bd.servicios
            .filter(s => empresas === null || empresas.includes(s.empresa_id))
            .filter(s => !tipoPlan || (bd.planes.find(p => p.id === s.plan_id)?.tipo ?? 'residencial') === tipoPlan)
            .filter(s => !tipo || (s.tipo_conexion ?? 'pppoe') === tipo)
            .filter(s => zona === undefined || bd.clientes.find(c => c.id === s.cliente_id)?.zona_id === zona)
            .filter(s => deuda === null || bd.facturas.some(f => f.servicio_id === s.id && f.estado === 'vencida') === (deuda === 'true'))
            .filter(s => cliente === undefined || s.cliente_id === cliente)
            .filter(s => router === undefined || s.router_id === router)
            .filter(s => cidrRed === null || (s.estado !== 'retirado' && s.ipv4 !== null && ipEnCidr(s.ipv4, cidrRed)))
            .filter(s => plan === undefined || s.plan_id === plan)
            .filter(s => punto === undefined || (bd.puntosAcceso.servicios[punto] ?? []).includes(s.id))
            .filter(s => solicitud.query.get('ip_publica_pendiente') !== 'true' || Boolean(s.ip_publica_pendiente_desde))
            .filter(s => !estado || s.estado === estado)
            .filter(s => !modeloOnu || (bd.tv.serviciosPorModelo[modeloOnu] ?? []).includes(s.id))
            .filter((s) => {
                if (!q) {
                    return true
                }
                const nombre = bd.clientes.find(c => c.id === s.cliente_id)?.nombre
                return normalizar(s.user_ppp).includes(q) || s.ipv4 === q || normalizar(nombre).includes(q)
            })
            .sort((a, b) => b.id - a.id)
        return { status: 200, cuerpo: paginar(filas.map(vista), solicitud) }
    }),

    'GET /api/v1/servicios/:id': conPermiso('servicios.ver', (solicitud) => {
        const servicio = bd.servicios.find(s => s.id === idDe(solicitud))
        return servicio ? { status: 200, cuerpo: vista(servicio) } : noEncontrado('el servicio')
    }),

    'POST /api/v1/servicios': conPermiso('servicios.crear', conIdempotencia((solicitud) => {
        const distinto = tipoDistintoDelRouter(tipoDelRouter(Number(cuerpoObjeto(solicitud).router_id)), cuerpoObjeto(solicitud).tipo_conexion)
        if (distinto) {
            return distinto
        }
        const sinSincronizar = planSinSincronizar(Number(cuerpoObjeto(solicitud).plan_id))
        if (sinSincronizar) {
            return sinSincronizar
        }
        const resultado = crearServicio(solicitud)
        if (Array.isArray(resultado)) {
            return datosInvalidos(resultado)
        }
        const sinRadius = pppoeSinRadius(resultado.router_id, resultado.tipo_conexion)
        if (sinRadius) {
            return sinRadius
        }
        // Servidor PPPoE (A1, `contratos/red-acceso.md` §3): el elegido o el único; con varios, 422.
        const alta = cuerpoObjeto(solicitud)
        const servidor = resolverServidorServicio({
            routerId: resultado.router_id,
            tipo: resultado.tipo_conexion ?? 'pppoe',
            servidorId: typeof alta.servidor_pppoe_id === 'number' ? alta.servidor_pppoe_id : null,
            ipv4: typeof alta.ipv4 === 'string' ? alta.ipv4 : null,
            redIpv4Id: typeof alta.red_ipv4_id === 'number' ? alta.red_ipv4_id : null,
        })
        if ('status' in servidor) {
            return servidor
        }
        resultado.servidor_pppoe_id = servidor.servidor?.id ?? null
        const local = resultado.tipo_conexion === 'pppoe' ? localAddressServicio(resultado) : { local_address: null, derivado: false }
        resultado.local_address = local.local_address
        resultado.local_address_derivado = local.derivado
        bd.servicios.push(resultado)
        const { pass_ppp: clave, ...entrada } = cuerpoObjeto(solicitud)
        if (resultado.tipo_conexion === 'pppoe') {
            bd.clavesPpp[resultado.id] = typeof clave === 'string' && clave ? clave : claveGenerada(resultado.id)
        }
        registrarAccion(solicitud, 'servicios.crear', { tipo: 'servicio', id: resultado.id }, { ...entrada, pass_ppp: '***' })
        // Adicionales incluidos del plan (A1) y `warnings[]` del tipo de plan (nunca bloquean).
        asignarIncluidos(resultado)
        registrarIptvAlta(resultado, cuerpoObjeto(solicitud))
        return { status: 201, cuerpo: { ...vista(resultado), warnings: advertenciasServicio(resultado) } }
    })),

    /**
     * Como `EditarServicio` (A1): 409 por versión; `validarTipoConexion` sobre el resultado; pasar
     * a PPPoE genera credenciales y salir de PPPoE las borra.
     */
    'PUT /api/v1/servicios/:id': conPermiso('servicios.editar', (solicitud) => {
        const indice = bd.servicios.findIndex(s => s.id === idDe(solicitud))
        const actual = bd.servicios[indice]
        if (!actual) {
            return noEncontrado('el servicio')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== actual.version) {
            return versionCambiada()
        }
        const tipoAntes = actual.tipo_conexion ?? 'pppoe'
        const pedido = cuerpo.tipo_conexion === undefined ? undefined : tipoDe(cuerpo.tipo_conexion)
        if (pedido === null) {
            return datosInvalidos([{ field: 'tipo_conexion', message: 'Debe ser pppoe, ip_estatica o dhcp_fija', rule: 'enum' }])
        }
        // Como `tipoEfectivo` (A1): en el mismo router, el que tiene o el del router; otro, 422.
        if (pedido !== undefined && pedido !== tipoAntes) {
            const distinto = tipoDistintoDelRouter(tipoDelRouter(actual.router_id), pedido)
            if (distinto) {
                return distinto
            }
        }
        const tipo = pedido ?? tipoAntes
        const mac = 'mac' in cuerpo ? texto(cuerpo.mac) : actual.mac
        const modo = typeof cuerpo.ipv6_modo === 'string' ? (cuerpo.ipv6_modo as Servicio['ipv6_modo']) : actual.ipv6_modo
        const amarre = tipo !== 'pppoe' && (typeof cuerpo.amarre_ip_mac === 'boolean' ? cuerpo.amarre_ip_mac : (actual.amarre_ip_mac ?? false))
        const planId = typeof cuerpo.plan_id === 'number' ? cuerpo.plan_id : actual.plan_id
        const errores = validarTipo(tipo, {
            modo,
            mac,
            amarre: cuerpo.amarre_ip_mac === true || amarre,
            planV6: bd.planes.find(p => p.id === planId)?.dual_stack === 'v6',
            conUsuario: false,
            conClave: cuerpo.pass_ppp !== undefined,
        })
        errores.push(...erroresCredencialesEdicion(cuerpo, tipo))
        const ipv4 = ipv4DeEdicion(actual, cuerpo.ipv4, tipo)
        if ('errores' in ipv4) {
            errores.push(...ipv4.errores)
        }
        // Un servicio de solo cable no tiene router: el plan no se busca en ninguno.
        if (actual.router_id !== null && !planesDelRouter(actual.router_id).includes(planId)) {
            errores.push({ field: 'plan_id', message: 'El plan no está implementado en ese router', rule: 'plan_router' })
        }
        errores.push(...erroresContacto(cuerpo, actual))
        if (errores.length) {
            return datosInvalidos(errores)
        }
        // Pasar a PPPoE en un router `api` exige sus credenciales de la API (A2, `pppoe-local.md` §9).
        const sinRadius = tipo !== tipoAntes ? pppoeSinRadius(actual.router_id, tipo) : null
        if (sinRadius) {
            return sinRadius
        }
        if ('conflicto' in ipv4) {
            return ipv4.conflicto
        }
        const usuarioNuevo = typeof cuerpo.user_ppp === 'string' ? cuerpo.user_ppp.trim() : null
        if (usuarioNuevo && usuarioNuevo !== actual.user_ppp && bd.servicios.some(s => s.user_ppp === usuarioNuevo)) {
            return problemaTipado(409, 'user_ppp_duplicado', 'Conflicto', `El user_ppp ${usuarioNuevo} ya existe`)
        }
        const sesionUsuario = usuarioNuevo && usuarioNuevo !== actual.user_ppp
            ? bd.sesiones.find(x => x.fin === null && x.user_ppp === usuarioNuevo && x.servicio_id !== actual.id)
            : undefined
        if (sesionUsuario) {
            return problemaTipado(409, 'user_ppp_en_sesion', 'Usuario PPPoE en uso', `El user_ppp ${usuarioNuevo} tiene todavía una sesión abierta (${sesionUsuario.id}) de otro servicio: se puede usar cuando el router la cierre`)
        }
        // Servidor PPPoE: se conserva; se elige o cambia con `servidor_pppoe_id`; al dejar PPPoE, null.
        let servidorId = tipo === 'pppoe' ? (actual.servidor_pppoe_id ?? null) : null
        if (tipo === 'pppoe' && ('servidor_pppoe_id' in cuerpo || tipoAntes !== 'pppoe')) {
            const servidor = resolverServidorServicio({ routerId: actual.router_id, tipo, servidorId: typeof cuerpo.servidor_pppoe_id === 'number' ? cuerpo.servidor_pppoe_id : null, ipv4: actual.ipv4 })
            if ('status' in servidor) {
                return servidor
            }
            servidorId = servidor.servidor?.id ?? null
        }
        const actualizado: Servicio = {
            ...actual,
            servidor_pppoe_id: servidorId,
            local_address: tipo === 'pppoe' ? localAddressServicio({ ...actual, servidor_pppoe_id: servidorId }).local_address : null,
            local_address_derivado: tipo === 'pppoe' && localAddressServicio({ ...actual, servidor_pppoe_id: servidorId }).derivado,
            plan_id: planId,
            tipo_conexion: tipo,
            amarre_ip_mac: amarre,
            user_ppp: tipo === 'pppoe' ? (usuarioNuevo ?? actual.user_ppp ?? `cliente${actual.cliente_id}.${actual.id}`) : null,
            mac,
            ipv4: 'ip' in ipv4 ? ipv4.ip : actual.ipv4,
            ipv6_modo: modo,
            ipv6_duid: 'ipv6_duid' in cuerpo ? texto(cuerpo.ipv6_duid) : actual.ipv6_duid,
            direccion: 'direccion' in cuerpo ? texto(cuerpo.direccion) : actual.direccion,
            referencia: 'referencia' in cuerpo ? texto(cuerpo.referencia) : (actual.referencia ?? null),
            contacto_nombre: 'contacto_nombre' in cuerpo ? texto(cuerpo.contacto_nombre) : (actual.contacto_nombre ?? null),
            contacto_telefono: telefonoGuardado(cuerpo.contacto_telefono, actual.contacto_telefono),
            coordenadas: 'coordenadas' in cuerpo ? texto(cuerpo.coordenadas) : actual.coordenadas,
            fecha_instalacion: 'fecha_instalacion' in cuerpo ? texto(cuerpo.fecha_instalacion) : actual.fecha_instalacion,
            costo_override: 'costo_override' in cuerpo ? texto(cuerpo.costo_override) : actual.costo_override,
            excluir_firewall: typeof cuerpo.excluir_firewall === 'boolean' ? cuerpo.excluir_firewall : actual.excluir_firewall,
            version: actual.version + 1,
            updated_at: ahora(),
        }
        if (tipo === 'pppoe' && tipoAntes !== 'pppoe') {
            bd.clavesPpp[actual.id] = typeof cuerpo.pass_ppp === 'string' ? cuerpo.pass_ppp : claveGenerada(actual.id)
        }
        else if (tipo === 'pppoe' && typeof cuerpo.pass_ppp === 'string') {
            bd.clavesPpp[actual.id] = cuerpo.pass_ppp
        }
        if (tipo !== 'pppoe') {
            bd.clavesPpp = Object.fromEntries(Object.entries(bd.clavesPpp).filter(([id]) => Number(id) !== actual.id))
        }
        bd.servicios[indice] = actualizado
        if (actualizado.plan_id !== actual.plan_id) {
            reconciliarIncluidos(actualizado)
        }
        // La contraseña nunca llega a la bitácora (A1: `***`).
        registrarAccion(solicitud, 'servicios.editar', { tipo: 'servicio', id: actual.id }, 'pass_ppp' in cuerpo ? { ...cuerpo, pass_ppp: '***' } : cuerpo)
        return { status: 200, cuerpo: { ...vista(actualizado), warnings: advertenciasServicio(actualizado) } }
    }),

    'GET /api/v1/servicios/:id/credenciales': conPermiso('servicios.ver_credenciales', (solicitud) => {
        const servicio = bd.servicios.find(s => s.id === idDe(solicitud))
        if (!servicio) {
            return noEncontrado('el servicio')
        }
        if (servicio.user_ppp === null) {
            // Igual que la API: un servicio WISP sin PPPoE no tiene credenciales.
            return { status: 422, cuerpo: { type: 'urn:argosisp:problema:sin_credenciales_ppp', title: 'Regla de negocio', status: 422, detail: 'El servicio no usa PPPoE' } }
        }
        registrarAccion(solicitud, 'servicios.ver_credenciales', { tipo: 'servicio', id: servicio.id }, { id: servicio.id })
        const credenciales: Schema<'CredencialesPpp'> = {
            servicio_id: servicio.id,
            user_ppp: servicio.user_ppp,
            pass_ppp: bd.clavesPpp[servicio.id] ?? claveGenerada(servicio.id),
        }
        return { status: 200, cuerpo: credenciales }
    }),

    ...rutasAcciones,
}
