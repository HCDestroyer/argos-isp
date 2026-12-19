import type { Problem, Schema } from '@argosisp/contracts'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, numeroQuery, problemaTipado, registrarAccion } from '../comun'
import { claveGenerada } from './rutas'

type Servicio = Schema<'Servicio'>
type Errores = NonNullable<Problem['errors']>
type EnvioNodo = Schema<'EnvioNodo'>

/**
 * IPTV con Nodo en los fixtures (A1, `contratos/nodo-iptv.md` §4 y §7; tableros `ServClienteIptv` y
 * `ServAltaIptv`): el usuario sugerido y comprobado, el bloque del servicio, ver la contraseña
 * (auditado), restablecerla y reintentar el envío a Nodo. El envío se da por hecho al momento.
 */
const PATRON_USUARIO = /^[a-z0-9._-]{4,32}$/
const PATRON_CONTRASENA = /^[!-~]{8,64}$/

function usuarioOcupado(usuario: string, salvo?: number): boolean {
    return Object.entries(bd.iptvServicios).some(([id, fila]) => Number(id) !== salvo && fila.iptv.usuario === usuario)
}

/** «Ana Lucía Morales» → `amorales`, y un número si ya está usado. */
function sugerir(nombre: string): string {
    const partes = nombre.normalize('NFD').replace(/[\u0300-\u036F]/g, '').toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean)
    const base = `${partes[0]?.[0] ?? 'tv'}${partes[1] ?? partes[0] ?? 'cliente'}`.slice(0, 28)
    let usuario = base.length >= 4 ? base : `${base}tv00`.slice(0, 6)
    for (let n = 2; usuarioOcupado(usuario); n++) {
        usuario = `${base}${n}`
    }
    return usuario
}

/** El plan lleva IPTV (IPTV o mixto con IPTV). */
export function planConIptv(planId: number): boolean {
    const plan = bd.planes.find(p => p.id === planId)
    return (plan?.componentes ?? []).includes('iptv')
}

/** Como `validarCredencialesIptv` (A1): formato de §7 y usuario único en el Nodo. */
export function validarIptvAlta(cuerpo: Record<string, unknown>): Errores {
    const plan = bd.planes.find(p => p.id === cuerpo.plan_id)
    if (!plan || !(plan.componentes ?? []).includes('iptv')) {
        return []
    }
    const errores: Errores = []
    const iptv = typeof cuerpo.iptv === 'object' && cuerpo.iptv !== null ? cuerpo.iptv as { usuario?: unknown, contrasena?: unknown } : {}
    if (typeof iptv.usuario === 'string') {
        if (!PATRON_USUARIO.test(iptv.usuario)) {
            errores.push({ field: 'iptv.usuario', message: '4 a 32: minúsculas, números, punto, guion o guion bajo', rule: 'credenciales_invalidas' })
        }
        else if (usuarioOcupado(iptv.usuario)) {
            errores.push({ field: 'iptv.usuario', message: `«${iptv.usuario}» ya lo usa otro servicio en este Nodo`, rule: 'iptv_usuario_ocupado' })
        }
    }
    if (typeof iptv.contrasena === 'string' && !PATRON_CONTRASENA.test(iptv.contrasena)) {
        errores.push({ field: 'iptv.contrasena', message: '8 a 64 caracteres, sin espacios', rule: 'credenciales_invalidas' })
    }
    return errores
}

/** 422 `iptv_plan_sin_sincronizar` si el plan con IPTV todavía no está en Nodo. */
export function planSinSincronizar(planId: number) {
    const plan = bd.planes.find(p => p.id === planId)
    if (plan && (plan.componentes ?? []).includes('iptv') && plan.nodo?.sincronizado === false) {
        return problemaTipado(422, 'iptv_plan_sin_sincronizar', 'Regla de negocio', `El plan ${plan.nombre} aún no está en Nodo: sincronízalo antes de asignarlo`)
    }
    return null
}

/** Al crear: guarda el acceso a la TV y deja el envío a Nodo hecho (`enviado`). */
export function registrarIptvAlta(servicio: Servicio, cuerpo: Record<string, unknown>): void {
    if (!planConIptv(servicio.plan_id)) {
        return
    }
    const iptv = typeof cuerpo.iptv === 'object' && cuerpo.iptv !== null ? cuerpo.iptv as { usuario?: string, contrasena?: string } : {}
    const plan = bd.planes.find(p => p.id === servicio.plan_id)
    const momento = ahora()
    bd.iptvServicios[servicio.id] = {
        contrasena: iptv.contrasena ?? claveGenerada(servicio.id),
        iptv: {
            servicio_id: servicio.id,
            usuario: iptv.usuario ?? sugerir(bd.clientes.find(c => c.id === servicio.cliente_id)?.nombre ?? 'cliente'),
            abonado_id: null,
            origen_contrasena: 'argos',
            vinculado_en: null,
            primer_ingreso_en: null,
            credenciales_cambiadas_en: momento,
            estado_nodo: 'activo',
            aviso_mora: false,
            pantallas: plan?.pantallas ?? null,
            equipos_max: plan?.equipos_max ?? null,
            equipos: [],
        },
    }
    servicio.nodo = { estado: 'enviado', envio_id: 1000 + servicio.id, intentos: 1, proximo_intento_en: null, code: null, detail: null, actualizado_en: momento }
}

/** Lo que la vista `Servicio` trae de IPTV: el resumen del acceso, nunca la contraseña. */
export function iptvResumen(servicioId: number): Servicio['iptv'] {
    const fila = bd.iptvServicios[servicioId]
    if (!fila) {
        return null
    }
    const { usuario, abonado_id, origen_contrasena, vinculado_en, primer_ingreso_en } = fila.iptv
    return { usuario, abonado_id, origen_contrasena, vinculado_en, primer_ingreso_en }
}

function servicioDe(solicitud: SolicitudFixture): Servicio | undefined {
    return bd.servicios.find(s => s.id === idDe(solicitud))
}

export const rutasIptv: RutasFixture = {
    'GET /api/v1/iptv/usuario-sugerido': conPermiso('servicios.crear', (solicitud) => {
        const clienteId = numeroQuery(solicitud, 'cliente_id')
        const empresaId = numeroQuery(solicitud, 'empresa_id') ?? bd.empresas[0]?.id ?? 1
        const pedido = solicitud.query.get('usuario')
        if (pedido) {
            return { status: 200, cuerpo: { usuario: pedido, libre: !usuarioOcupado(pedido), formato_valido: PATRON_USUARIO.test(pedido), empresa_id: empresaId } }
        }
        const nombre = bd.clientes.find(c => c.id === clienteId)?.nombre ?? solicitud.query.get('nombre') ?? 'cliente'
        return { status: 200, cuerpo: { usuario: sugerir(nombre), libre: true, formato_valido: true, empresa_id: empresaId } }
    }),

    'GET /api/v1/servicios/:id/iptv': conPermiso('servicios.ver', (solicitud) => {
        const servicio = servicioDe(solicitud)
        const fila = servicio ? bd.iptvServicios[servicio.id] : undefined
        if (!servicio) {
            return noEncontrado('el servicio')
        }
        return fila ? { status: 200, cuerpo: fila.iptv } : problemaTipado(422, 'servicio_sin_iptv', 'Regla de negocio', 'El servicio no tiene IPTV')
    }),

    'POST /api/v1/servicios/:id/iptv/ver-credenciales': conPermiso('iptv.ver_credenciales', (solicitud) => {
        const servicio = servicioDe(solicitud)
        const fila = servicio ? bd.iptvServicios[servicio.id] : undefined
        if (!servicio || !fila) {
            return noEncontrado('el acceso a la TV')
        }
        registrarAccion(solicitud, 'iptv.ver_credenciales', { tipo: 'servicio', id: servicio.id }, {})
        return { status: 200, cuerpo: { servicio_id: servicio.id, usuario: fila.iptv.usuario, contrasena: fila.iptv.origen_contrasena === 'nodo' ? null : fila.contrasena, origen_contrasena: fila.iptv.origen_contrasena } }
    }),

    'POST /api/v1/servicios/:id/iptv/restablecer-credenciales': conPermiso('iptv.restablecer_credenciales', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        const fila = servicio ? bd.iptvServicios[servicio.id] : undefined
        if (!servicio || !fila) {
            return noEncontrado('el acceso a la TV')
        }
        const pedida = cuerpoObjeto(solicitud).contrasena
        if (pedida !== undefined && (typeof pedida !== 'string' || !PATRON_CONTRASENA.test(pedida))) {
            return datosInvalidos([{ field: 'contrasena', message: '8 a 64 caracteres, sin espacios', rule: 'credenciales_invalidas' }])
        }
        fila.contrasena = typeof pedida === 'string' ? pedida : claveGenerada(servicio.id + Date.now() % 997)
        fila.iptv = { ...fila.iptv, origen_contrasena: 'argos', credenciales_cambiadas_en: ahora() }
        registrarAccion(solicitud, 'iptv.restablecer_credenciales', { tipo: 'servicio', id: servicio.id }, { contrasena: '***' })
        return { status: 200, cuerpo: fila.iptv }
    })),
}

/**
 * Reintentar el envío a Nodo de un servicio (`servicio.nodo.envio_id`): la ruta vive en `tvConfig/rutas.ts`
 * con la cola de envíos y delega aquí cuando el envío no está en `bd.tv.envios`.
 */
export function reintentarEnvioDeServicio(solicitud: SolicitudFixture): RespuestaFixture {
    const servicio = bd.servicios.find(s => s.nodo?.envio_id === idDe(solicitud))
    if (!servicio?.nodo) {
        return noEncontrado('el envío a Nodo')
    }
    if ((servicio.nodo.estado !== 'rechazado' && servicio.nodo.estado !== 'fallido') || servicio.nodo.envio_id === null) {
        return problemaTipado(422, 'envio_no_reintentable', 'Regla de negocio', 'Solo se reintenta un envío rechazado o fallido')
    }
    const envioId = servicio.nodo.envio_id
    const momento = ahora()
    servicio.nodo = { ...servicio.nodo, estado: 'pendiente', intentos: 0, proximo_intento_en: momento, code: null, detail: null, actualizado_en: momento }
    registrarAccion(solicitud, 'nodo.reintentar_envio', { tipo: 'envio_nodo', id: envioId }, {})
    const envio: EnvioNodo = {
        id: envioId,
        empresa_id: servicio.empresa_id,
        operacion: 'abonado_guardar',
        metodo: 'PUT',
        ruta: `/abonados/${servicio.id}`,
        servicio_id: servicio.id,
        plan_id: servicio.plan_id,
        version: servicio.version,
        webhook_id: `fixture-${servicio.nodo.envio_id}`,
        cuerpo: null,
        estado: 'pendiente',
        intentos: 0,
        proximo_intento_en: momento,
        ultimo_status: null,
        ultimo_codigo: null,
        ultimo_error: null,
        enviado_en: null,
        reintentos_manuales: 1,
        reintentable: false,
        created_at: momento,
    }
    return { status: 200, cuerpo: envio }
}
