import type { Problem, Schema } from '@argosisp/contracts'
import type { RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd } from '../bd'
import { vistaAntena } from '../puntosAcceso/rutas'
import { conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, problemaTipado, registrarAccion } from '../comun'

/**
 * Equipos en casa del cliente y sus claves como la API de A6 (§10.15): listar sin la clave, agregar
 * (409 por rol repetido), editar con versión, anotar la clave y verla (cada lectura auditada, 404 sin
 * clave). La clave de la antena de la torre (A1): fijar con versión y ver.
 */
type Equipo = Schema<'EquipoCliente'>
const ROLES = ['antena_cliente', 'router_cliente', 'onu'] as const
const MAC = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/

function servicioDe(solicitud: SolicitudFixture): Schema<'Servicio'> | undefined {
    return bd.servicios.find(s => s.id === idDe(solicitud))
}

function equipoDe(solicitud: SolicitudFixture, servicioId: number): Equipo | undefined {
    const id = Number(solicitud.params.equipoId ?? solicitud.params.equipo_id)
    return bd.equiposCliente.find(e => e.id === id && e.servicio_id === servicioId)
}

function texto(cuerpo: Record<string, unknown>, clave: string, previo: string | null): string | null {
    if (!(clave in cuerpo)) {
        return previo
    }
    const v = cuerpo[clave]
    return typeof v === 'string' && v.trim() ? v.trim() : null
}

function validar(cuerpo: Record<string, unknown>, servicioId: number): NonNullable<Problem['errors']> {
    const errores: NonNullable<Problem['errors']> = []
    if (typeof cuerpo.mac === 'string' && cuerpo.mac && !MAC.test(cuerpo.mac)) {
        errores.push({ field: 'mac', message: 'Una MAC: AA:BB:CC:DD:EE:FF' })
    }
    if (typeof cuerpo.puerto === 'number' && (cuerpo.puerto < 1 || cuerpo.puerto > 65535)) {
        errores.push({ field: 'puerto', message: 'De 1 a 65535' })
    }
    if (typeof cuerpo.unidad_id === 'number' && !bd.unidadesInventario.some(u => u.id === cuerpo.unidad_id && u.servicio_id === servicioId)) {
        errores.push({ field: 'unidad_id', message: 'Esa unidad no está en comodato en este servicio' })
    }
    return errores
}

function aplicar(e: Equipo, cuerpo: Record<string, unknown>): void {
    e.marca = texto(cuerpo, 'marca', e.marca)
    e.modelo = texto(cuerpo, 'modelo', e.modelo)
    e.serie = texto(cuerpo, 'serie', e.serie)?.toUpperCase() ?? null
    e.mac = texto(cuerpo, 'mac', e.mac)?.toUpperCase().replaceAll('-', ':') ?? null
    e.ip_gestion = texto(cuerpo, 'ip_gestion', e.ip_gestion)
    e.usuario = texto(cuerpo, 'usuario', e.usuario)
    if ('puerto' in cuerpo) {
        e.puerto = typeof cuerpo.puerto === 'number' ? cuerpo.puerto : null
    }
    if ('unidad_id' in cuerpo) {
        e.unidad_id = typeof cuerpo.unidad_id === 'number' ? cuerpo.unidad_id : null
    }
    e.actualizado_en = new Date().toISOString()
}

export const rutasEquiposCliente: RutasFixture = {
    'GET /api/v1/servicios/:id/equipos-cliente': conPermiso('equipos_cliente.ver', (solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        return { status: 200, cuerpo: { data: structuredClone(bd.equiposCliente.filter(e => e.servicio_id === servicio.id)), nextCursor: null } }
    }),

    'POST /api/v1/servicios/:id/equipos-cliente': conPermiso('equipos_cliente.agregar', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const rol = ROLES.find(r => r === cuerpo.rol)
        if (!rol) {
            return datosInvalidos([{ field: 'rol', message: 'Elige el equipo' }])
        }
        if (bd.equiposCliente.some(e => e.servicio_id === servicio.id && e.rol === rol)) {
            return problemaTipado(409, 'equipo_cliente_repetido', 'Ya está anotado', 'El servicio ya tiene un equipo con ese rol: edítalo', [{ field: 'rol', message: 'Ya hay uno con ese rol' }])
        }
        const errores = validar(cuerpo, servicio.id)
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const e: Equipo = { id: Math.max(0, ...bd.equiposCliente.map(x => x.id)) + 1, servicio_id: servicio.id, rol, marca: null, modelo: null, serie: null, mac: null, ip_gestion: null, puerto: null, usuario: null, tiene_clave: false, clave_cambiada_en: null, unidad_id: null, version: 1, actualizado_en: new Date().toISOString() }
        aplicar(e, cuerpo)
        bd.equiposCliente.push(e)
        registrarAccion(solicitud, 'equipos_cliente.agregar', { tipo: 'equipo_cliente', id: e.id }, { ...cuerpo })
        return { status: 201, cuerpo: structuredClone(e) }
    })),

    'PUT /api/v1/servicios/:id/equipos-cliente/:equipoId': conPermiso('equipos_cliente.editar', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        const e = servicio ? equipoDe(solicitud, servicio.id) : undefined
        if (!servicio || !e) {
            return noEncontrado('ese equipo')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== e.version) {
            return problemaTipado(409, 'conflicto_version', 'Otro usuario cambió el equipo', 'Vuelve a abrirlo y repite el cambio.')
        }
        const errores = validar(cuerpo, servicio.id)
        if (errores.length) {
            return datosInvalidos(errores)
        }
        aplicar(e, cuerpo)
        e.version++
        registrarAccion(solicitud, 'equipos_cliente.editar', { tipo: 'equipo_cliente', id: e.id }, { ...cuerpo })
        return { status: 200, cuerpo: structuredClone(e) }
    })),

    'POST /api/v1/servicios/:id/equipos-cliente/clave': conPermiso('equipos_cliente.fijar_clave', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const e = bd.equiposCliente.find(x => x.id === cuerpo.equipo_id && x.servicio_id === servicio.id)
        if (!e) {
            return noEncontrado('ese equipo')
        }
        if (cuerpo.version !== e.version) {
            return problemaTipado(409, 'conflicto_version', 'Otro usuario cambió el equipo', 'Vuelve a abrirlo y repite el cambio.')
        }
        if (typeof cuerpo.clave !== 'string' || !cuerpo.clave) {
            return datosInvalidos([{ field: 'clave', message: 'Escribe la clave' }])
        }
        bd.clavesEquipos[`equipo:${e.id}`] = cuerpo.clave
        if ('usuario' in cuerpo) {
            e.usuario = typeof cuerpo.usuario === 'string' && cuerpo.usuario ? cuerpo.usuario : null
        }
        e.tiene_clave = true
        e.clave_cambiada_en = new Date().toISOString()
        e.version++
        registrarAccion(solicitud, 'equipos_cliente.fijar_clave', { tipo: 'equipo_cliente', id: e.id }, { equipo_id: e.id, usuario: e.usuario, clave: '***' })
        return { status: 200, cuerpo: structuredClone(e) }
    })),

    'POST /api/v1/servicios/:id/equipos-cliente/:equipoId/ver-clave': conPermiso('equipos_cliente.ver_clave', (solicitud) => {
        const servicio = servicioDe(solicitud)
        const e = servicio ? equipoDe(solicitud, servicio.id) : undefined
        const clave = e ? bd.clavesEquipos[`equipo:${e.id}`] : undefined
        if (!e || !clave) {
            return noEncontrado('la clave de ese equipo')
        }
        registrarAccion(solicitud, 'equipos_cliente.ver_clave', { tipo: 'equipo_cliente', id: e.id }, { equipo_id: e.id })
        const r: Schema<'ClaveEquipoCliente'> = { equipo_id: e.id, rol: e.rol, usuario: e.usuario, clave }
        return { status: 200, cuerpo: r }
    }),

    'POST /api/v1/puntos-acceso/:id/fijar-clave': conPermiso('puntos_acceso.fijar_clave', (solicitud) => {
        const fila = bd.puntosAcceso.antenas.find(a => a.id === idDe(solicitud))
        if (!fila?.antena) {
            return problemaTipado(422, 'punto_sin_gestion', 'Sin gestión', 'Solo las antenas tienen clave de gestión')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== fila.version) {
            return problemaTipado(409, 'conflicto_version', 'Otro usuario cambió la antena', 'Vuelve a abrirla y repite el cambio.')
        }
        const { [`punto:${fila.id}`]: _anterior, ...otras } = bd.clavesEquipos
        bd.clavesEquipos = typeof cuerpo.clave === 'string' && cuerpo.clave ? { ...otras, [`punto:${fila.id}`]: cuerpo.clave } : otras
        fila.antena = { ...fila.antena, tiene_clave: Boolean(cuerpo.clave) }
        fila.version++
        registrarAccion(solicitud, 'puntos_acceso.fijar_clave', { tipo: 'punto_acceso', id: fila.id }, { clave: '***' })
        return { status: 200, cuerpo: vistaAntena(fila) }
    }),

    'POST /api/v1/puntos-acceso/:id/ver-clave': conPermiso('puntos_acceso.ver_clave', (solicitud) => {
        const fila = bd.puntosAcceso.antenas.find(a => a.id === idDe(solicitud))
        if (!fila?.antena) {
            return problemaTipado(422, 'punto_sin_gestion', 'Sin gestión', 'Solo las antenas tienen clave de gestión')
        }
        registrarAccion(solicitud, 'puntos_acceso.ver_clave', { tipo: 'punto_acceso', id: fila.id }, {})
        const r: Schema<'ClavePuntoAcceso'> = { punto_acceso_id: fila.id, ip_gestion: fila.antena.ip_gestion, puerto_gestion: fila.antena.puerto_gestion, usuario_gestion: fila.antena.usuario_gestion, clave: bd.clavesEquipos[`punto:${fila.id}`] ?? null }
        return { status: 200, cuerpo: r }
    }),
}
