import type { Problem, Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, numeroQuery, paginar, problemaTipado, registrarAccion, versionCambiada } from '../comun'
import { problemasTipoPlan } from '~/utils/esquemasPlan'
import { advertenciasPlan, TIPOS_PLAN } from './tipos'
import { validarVelocidad, velocidadDePlan, vistaPreviaVelocidad } from './velocidad'

type Plan = Schema<'Plan'>
type Errores = NonNullable<Problem['errors']>

const MONTO = /^\d{1,12}(\.\d{1,2})?$/

function entero(valor: unknown, min: number, max: number): boolean {
    return typeof valor === 'number' && Number.isInteger(valor) && valor >= min && valor <= max
}

/**
 * Como `crearPlanValidator` + `validarVelocidad` (A1): tipos y rangos por campo y luego las
 * reglas cruzadas del modelo de velocidad, cada una en su campo.
 */
const TIPOS_SERVICIO_PLAN = ['internet', 'cable', 'iptv', 'mixto'] as const
const COMPONENTES_PLAN = ['internet', 'cable', 'iptv'] as const

/** Sin velocidad solo el cable solo (`capacidadesDe(...).requiereVelocidad` de A1). */
function planConVelocidadFixture(plan: Plan): boolean {
    return (plan.componentes ?? ['internet']).some(c => c !== 'cable')
}

function validar(plan: Plan): Errores {
    const errores: Errores = []
    // Tipo de servicio (`validarPlanPorTipo` de A1).
    for (const p of problemasTipoPlan({ tipo_servicio: plan.tipo_servicio ?? 'internet', componentes: plan.componentes ?? [], precio: plan.precio, precio_cable: plan.precio_cable ?? '', precio_iptv: plan.precio_iptv ?? '' })) {
        errores.push({ field: p.campo, message: p.mensaje, rule: 'tipo_servicio' })
    }
    if (plan.equipos_max !== null && plan.equipos_max !== undefined && plan.pantallas !== null && plan.pantallas !== undefined && plan.equipos_max < plan.pantallas) {
        errores.push({ field: 'equipos_max', message: 'No puede ser menor que las pantallas', rule: 'equipos_max' })
    }
    if (!planConVelocidadFixture(plan)) {
        // El cable no tiene velocidad: solo nombre, precio y tipo.
        if (plan.nombre.trim().length < 2 || plan.nombre.length > 100) {
            errores.push({ field: 'nombre', message: 'El nombre debe tener entre 2 y 100 caracteres', rule: 'minLength' })
        }
        if (!MONTO.test(plan.precio)) {
            errores.push({ field: 'precio', message: 'Monto inválido', rule: 'dinero' })
        }
        return errores
    }
    if (plan.nombre.trim().length < 2 || plan.nombre.length > 100) {
        errores.push({ field: 'nombre', message: 'El nombre debe tener entre 2 y 100 caracteres', rule: 'minLength' })
    }
    if (!MONTO.test(plan.precio)) {
        errores.push({ field: 'precio', message: 'Monto inválido', rule: 'dinero' })
    }
    if (!TIPOS_PLAN.includes(plan.tipo ?? 'residencial')) {
        errores.push({ field: 'tipo', message: 'Debe ser residencial, empresarial o dedicado', rule: 'enum' })
    }
    for (const campo of ['bajada_kbps', 'subida_kbps', 'bajada_limitada_kbps', 'subida_limitada_kbps'] as const) {
        if (!entero(plan[campo], 1, 100_000_000)) {
            errores.push({ field: campo, message: 'Debe ser un entero entre 1 y 100000000', rule: 'range' })
        }
    }
    if (errores.length) {
        return errores
    }
    const velocidad = velocidadDePlan(plan)
    return velocidad ? validarVelocidad(velocidad).map(e => ({ field: e.field, message: e.message, rule: 'velocidad' })) : []
}

function planDe(cuerpo: Record<string, unknown>, base: Plan): Plan {
    const valor = <K extends keyof Plan>(campo: K): Plan[K] => (campo in cuerpo ? cuerpo[campo] as Plan[K] : base[campo])
    return {
        ...base,
        nombre: typeof cuerpo.nombre === 'string' ? cuerpo.nombre.trim() : base.nombre,
        tipo: valor('tipo') ?? 'residencial',
        precio: typeof cuerpo.precio === 'string' ? cuerpo.precio : base.precio,
        bajada_kbps: valor('bajada_kbps'),
        subida_kbps: valor('subida_kbps'),
        bajada_limitada_kbps: valor('bajada_limitada_kbps'),
        subida_limitada_kbps: valor('subida_limitada_kbps'),
        reuso: valor('reuso'),
        garantizado_pct: valor('garantizado_pct'),
        rafaga_bajada_kbps: valor('rafaga_bajada_kbps'),
        rafaga_subida_kbps: valor('rafaga_subida_kbps'),
        rafaga_umbral_pct: valor('rafaga_umbral_pct'),
        rafaga_segundos: valor('rafaga_segundos'),
        prioridad: valor('prioridad'),
        dual_stack: valor('dual_stack'),
        tamano_prefijo_delegado: valor('tamano_prefijo_delegado'),
        global: valor('global'),
        activo: valor('activo'),
        ...tipoDe(cuerpo, base),
        pantallas: valor('pantallas') ?? null,
        equipos_max: valor('equipos_max') ?? null,
        grupos: valor('grupos') ?? [],
    }
}

/** Tipo y componentes como `exigirTipoPlanValido` (A1): al cambiar de tipo sin componentes, se recalculan. */
function tipoDe(cuerpo: Record<string, unknown>, base: Plan): Pick<Plan, 'tipo_servicio' | 'componentes' | 'precio_cable' | 'precio_iptv'> {
    const tipo = TIPOS_SERVICIO_PLAN.find(t => t === cuerpo.tipo_servicio) ?? base.tipo_servicio ?? 'internet'
    const pedidos = Array.isArray(cuerpo.componentes) ? COMPONENTES_PLAN.filter(c => (cuerpo.componentes as unknown[]).includes(c)) : null
    const componentes = tipo === 'mixto'
        ? (pedidos?.length ? pedidos : (base.tipo_servicio === 'mixto' ? base.componentes ?? [] : []))
        : [tipo]
    const precio = (campo: 'precio_cable' | 'precio_iptv') => (campo in cuerpo ? (typeof cuerpo[campo] === 'string' ? cuerpo[campo] : null) : (base[campo] ?? null))
    return { tipo_servicio: tipo, componentes, precio_cable: tipo === 'mixto' ? precio('precio_cable') : null, precio_iptv: tipo === 'mixto' ? precio('precio_iptv') : null }
}

function guardar(solicitud: SolicitudFixture, base: Plan, accion: string, status: number): RespuestaFixture {
    const plan = planDe(cuerpoObjeto(solicitud), base)
    const errores = validar(plan)
    if (errores.length) {
        return datosInvalidos(errores)
    }
    // Cambiar el tipo de un plan con servicios (`EditarPlan` de A1): a cable aún no; sin router, no.
    const servicios = bd.servicios.filter(s => s.plan_id === plan.id)
    if (plan.tipo_servicio !== (base.tipo_servicio ?? 'internet') && servicios.length) {
        if (!planConVelocidadFixture(plan)) {
            return problemaTipado(422, 'alta_cable_pendiente', 'Regla de negocio', 'Pasar a cable un plan con servicios llega en el lote T2 del plan v3')
        }
        if (servicios.some(s => s.router_id === null)) {
            return problemaTipado(422, 'tipo_sin_router', 'Regla de negocio', `Hay servicios del plan sin router: no pueden pasar a ${plan.tipo_servicio}`)
        }
    }
    if (bd.planes.some(p => p.id !== plan.id && p.nombre.toLowerCase() === plan.nombre.toLowerCase())) {
        const cuerpo: Problem = { type: 'urn:argosisp:problema:plan_duplicado', title: 'Conflicto', status: 409, detail: `Ya existe el plan ${plan.nombre}` }
        return { status: 409, cuerpo }
    }
    plan.precio = new Decimal(plan.precio).toFixed(2)
    const indice = bd.planes.findIndex(p => p.id === plan.id)
    if (indice >= 0) {
        bd.planes[indice] = plan
    }
    else {
        bd.planes.push(plan)
    }
    registrarAccion(solicitud, accion, { tipo: 'plan', id: plan.id }, cuerpoObjeto(solicitud))
    // Como la API (A1): crear y editar traen `warnings[]` del tipo de plan (nunca bloquean).
    return { status, cuerpo: { ...plan, warnings: advertenciasPlan(plan) } }
}

/** Como la API (A40): cada plan trae los routers con implementación propia (`planes_routers`). */
function vistaPlan(plan: Plan): Plan {
    const routers = Object.entries(bd.planesPorRouter)
        .filter(([, ids]) => ids.includes(plan.id))
        .map(([id]) => Number(id))
        .sort((a, b) => a - b)
    return { ...plan, routers }
}

export const rutasPlanes: RutasFixture = {
    'GET /api/v1/planes': conPermiso('planes.ver', (solicitud) => {
        const activo = solicitud.query.get('activo')
        const router = numeroQuery(solicitud, 'router_id')
        const tipo = solicitud.query.get('tipo')
        if (tipo && !(TIPOS_PLAN as readonly string[]).includes(tipo)) {
            return datosInvalidos([{ field: 'tipo', message: 'Debe ser residencial, empresarial o dedicado', rule: 'enum' }])
        }
        const tipoServicio = solicitud.query.get('tipo_servicio')
        // Como `listarPlanes` (A1): el cable no usa router y no se lista por router (422 `tipo_sin_router`).
        if (router !== undefined && tipoServicio === 'cable') {
            return { status: 422, cuerpo: { type: 'urn:argosisp:problema:tipo_sin_router', title: 'Regla de negocio', status: 422, detail: 'Un plan de cable no usa router: no se lista por router' } }
        }
        const filas = bd.planes
            .filter(plan => !tipoServicio || (plan.tipo_servicio ?? 'internet') === tipoServicio)
            .filter(plan => !tipo || (plan.tipo ?? 'residencial') === tipo)
            .filter(plan => activo === null || String(plan.activo) === activo)
            .filter(plan => router === undefined || ((plan.tipo_servicio ?? 'internet') !== 'cable' && (bd.planesPorRouter[router] ?? []).includes(plan.id)))
            .map(vistaPlan)
        return { status: 200, cuerpo: paginar(filas, solicitud) }
    }),

    /** Como `POST /planes/vista-previa` (A1): no guarda; 422 por campo con las reglas de crear. */
    'POST /api/v1/planes/vista-previa': conPermiso('planes.ver', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const momento = ahora()
        const base: Plan = {
            id: 0,
            nombre: 'Vista previa',
            tipo: 'residencial',
            precio: '0.00',
            bajada_kbps: 0,
            subida_kbps: 0,
            bajada_limitada_kbps: 0,
            subida_limitada_kbps: 0,
            reuso: 1,
            garantizado_pct: null,
            rafaga_bajada_kbps: null,
            rafaga_subida_kbps: null,
            rafaga_umbral_pct: 75,
            rafaga_segundos: 16,
            prioridad: 8,
            dual_stack: 'ambos',
            tamano_prefijo_delegado: 56,
            global: true,
            activo: true,
            version: 1,
            created_at: momento,
            updated_at: momento,
        }
        const plan = planDe(cuerpo, base)
        const errores = validar(plan)
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const activos = typeof cuerpo.activos === 'number' ? cuerpo.activos : 1
        const override = typeof cuerpo.rate_limit_override === 'string' ? cuerpo.rate_limit_override : null
        const velocidad = velocidadDePlan(plan)
        if (!velocidad) {
            return datosInvalidos([{ field: 'bajada_kbps', message: 'La velocidad de bajada es obligatoria', rule: 'required' }])
        }
        return { status: 200, cuerpo: vistaPreviaVelocidad(velocidad, activos, override) }
    }),

    'GET /api/v1/planes/:id': conPermiso('planes.ver', (solicitud) => {
        const plan = bd.planes.find(p => p.id === idDe(solicitud))
        return plan ? { status: 200, cuerpo: plan } : noEncontrado('el plan')
    }),

    'POST /api/v1/planes': conPermiso('planes.crear', (solicitud) => {
        const momento = ahora()
        const base: Plan = {
            id: siguienteId(bd.planes),
            nombre: '',
            tipo: 'residencial',
            precio: '',
            bajada_kbps: 0,
            subida_kbps: 0,
            bajada_limitada_kbps: 0,
            subida_limitada_kbps: 0,
            reuso: 1,
            garantizado_pct: null,
            rafaga_bajada_kbps: null,
            rafaga_subida_kbps: null,
            rafaga_umbral_pct: 75,
            rafaga_segundos: 16,
            prioridad: 8,
            dual_stack: 'ambos',
            tamano_prefijo_delegado: 56,
            global: true,
            activo: true,
            version: 1,
            created_at: momento,
            updated_at: momento,
        }
        return guardar(solicitud, base, 'planes.crear', 201)
    }),

    'PUT /api/v1/planes/:id': conPermiso('planes.editar', (solicitud) => {
        const plan = bd.planes.find(p => p.id === idDe(solicitud))
        if (!plan) {
            return noEncontrado('el plan')
        }
        if (cuerpoObjeto(solicitud).version !== plan.version) {
            return versionCambiada()
        }
        return guardar(solicitud, { ...plan, version: plan.version + 1, updated_at: ahora() }, 'planes.editar', 200)
    }),
}
