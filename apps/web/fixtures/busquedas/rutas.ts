import type { Schema } from '@argosisp/contracts'
import type { RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import {
    ahora,
    conIdempotencia,
    conPermiso,
    cuerpoObjeto,
    datosInvalidos,
    empresaActivaDe,
    idDe,
    noEncontrado,
    problema,
    problemaTipado,
    registrarAccion,
    usuariosPorToken,
    versionCambiada,
} from '../comun'

type BusquedaGuardada = Schema<'BusquedaGuardada'>

/** Parámetros que la API descarta de los criterios (`crearBusquedaGuardadaValidator`). */
const SIN_GUARDAR = new Set(['cursor', 'limit', 'empresas'])

function usuarioDe(solicitud: SolicitudFixture): Schema<'Me'> | null {
    return (solicitud.token ? usuariosPorToken[solicitud.token] : undefined) ?? null
}

/** La fila tal como la ve quien consulta (`propia` depende de quién pregunta). */
function vista(busqueda: BusquedaGuardada, usuarioId: number): BusquedaGuardada {
    return { ...busqueda, propia: busqueda.usuario_id === usuarioId }
}

function nombreValido(valor: unknown): string | null {
    const nombre = typeof valor === 'string' ? valor.trim() : ''
    return nombre.length >= 1 && nombre.length <= 80 ? nombre : null
}

/** Propia y con la versión leída; si no, el error que daría la acción de A1. */
function propiaConVersion(solicitud: SolicitudFixture, version: unknown): BusquedaGuardada | ReturnType<typeof noEncontrado> {
    const usuario = usuarioDe(solicitud)
    const busqueda = bd.busquedasGuardadas.find(b => b.id === idDe(solicitud))
    if (!busqueda || !usuario || (busqueda.usuario_id !== usuario.id && !busqueda.compartida)) {
        return noEncontrado('la búsqueda guardada')
    }
    if (busqueda.usuario_id !== usuario.id) {
        return problema(403, 'Sin permiso', 'Solo quien la guardó puede cambiarla.')
    }
    if (Number(version) !== busqueda.version) {
        return versionCambiada()
    }
    return busqueda
}

function esFila(valor: BusquedaGuardada | ReturnType<typeof noEncontrado>): valor is BusquedaGuardada {
    return 'nombre' in valor
}

function limpiarCriterios(criterios: unknown): BusquedaGuardada['criterios'] {
    const resultado: BusquedaGuardada['criterios'] = {}
    if (criterios && typeof criterios === 'object' && !Array.isArray(criterios)) {
        for (const [clave, valor] of Object.entries(criterios)) {
            if (!SIN_GUARDAR.has(clave) && valor !== undefined && valor !== null && valor !== '') {
                resultado[clave] = valor
            }
        }
    }
    return resultado
}

/** Búsquedas guardadas (A1 #457): las mías primero y luego las compartidas por el equipo. */
export const rutasBusquedas: RutasFixture = {
    'GET /api/v1/busquedas-guardadas': conPermiso('clientes.ver', (solicitud) => {
        const usuario = usuarioDe(solicitud)
        const empresa = empresaActivaDe(solicitud)
        const filas = bd.busquedasGuardadas
            .filter(b => b.lista === (solicitud.query.get('lista') ?? 'clientes'))
            .filter(b => b.usuario_id === usuario?.id || (b.compartida && (empresa === null || b.empresa_id === null || b.empresa_id === empresa)))
            .map(b => vista(b, usuario?.id ?? 0))
            .sort((a, b) => Number(b.propia) - Number(a.propia) || a.nombre.localeCompare(b.nombre))
        return { status: 200, cuerpo: filas }
    }),

    'POST /api/v1/busquedas-guardadas': conPermiso('busquedas.guardar', conIdempotencia((solicitud) => {
        const usuario = usuarioDe(solicitud)
        const cuerpo = cuerpoObjeto(solicitud)
        const nombre = nombreValido(cuerpo.nombre)
        if (!nombre) {
            return datosInvalidos([{ field: 'nombre', message: 'Escribe un nombre de 1 a 80 caracteres', rule: 'minLength' }])
        }
        if (!usuario) {
            return problema(401, 'Sin sesión')
        }
        const compartida = cuerpo.compartida === true
        if (compartida && !usuario.permisos.includes('busquedas.compartir')) {
            return problema(403, 'Sin permiso', 'Falta el permiso busquedas.compartir.')
        }
        if (bd.busquedasGuardadas.some(b => b.usuario_id === usuario.id && b.lista === 'clientes' && b.nombre.toLowerCase() === nombre.toLowerCase())) {
            return problemaTipado(409, 'busqueda_repetida', 'Ya tienes una búsqueda con ese nombre', `Ya guardaste «${nombre}». Usa otro nombre.`)
        }
        const momento = ahora()
        const busqueda: BusquedaGuardada = {
            id: siguienteId(bd.busquedasGuardadas),
            usuario_id: usuario.id,
            usuario_nombre: usuario.nombre,
            empresa_id: empresaActivaDe(solicitud),
            lista: 'clientes',
            nombre,
            criterios: limpiarCriterios(cuerpo.criterios),
            compartida,
            propia: true,
            version: 1,
            created_at: momento,
            updated_at: momento,
        }
        bd.busquedasGuardadas.push(busqueda)
        registrarAccion(solicitud, 'busquedas.guardar', { tipo: 'busqueda_guardada', id: busqueda.id }, { nombre, compartida })
        return { status: 201, cuerpo: busqueda }
    })),

    'POST /api/v1/busquedas-guardadas/:id/renombrar': conPermiso('busquedas.renombrar', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const fila = propiaConVersion(solicitud, cuerpo.version)
        if (!esFila(fila)) {
            return fila
        }
        const nombre = nombreValido(cuerpo.nombre)
        if (!nombre) {
            return datosInvalidos([{ field: 'nombre', message: 'Escribe un nombre de 1 a 80 caracteres', rule: 'minLength' }])
        }
        Object.assign(fila, { nombre, version: fila.version + 1, updated_at: ahora() })
        registrarAccion(solicitud, 'busquedas.renombrar', { tipo: 'busqueda_guardada', id: fila.id }, { nombre })
        return { status: 200, cuerpo: vista(fila, fila.usuario_id) }
    }),

    'POST /api/v1/busquedas-guardadas/:id/criterios': conPermiso('busquedas.cambiar_criterios', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const fila = propiaConVersion(solicitud, cuerpo.version)
        if (!esFila(fila)) {
            return fila
        }
        Object.assign(fila, { criterios: limpiarCriterios(cuerpo.criterios), version: fila.version + 1, updated_at: ahora() })
        registrarAccion(solicitud, 'busquedas.cambiar_criterios', { tipo: 'busqueda_guardada', id: fila.id }, {})
        return { status: 200, cuerpo: vista(fila, fila.usuario_id) }
    }),

    'POST /api/v1/busquedas-guardadas/:id/compartir': conPermiso('busquedas.compartir', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const fila = propiaConVersion(solicitud, cuerpo.version)
        if (!esFila(fila)) {
            return fila
        }
        Object.assign(fila, { compartida: cuerpo.compartida === true, version: fila.version + 1, updated_at: ahora() })
        registrarAccion(solicitud, 'busquedas.compartir', { tipo: 'busqueda_guardada', id: fila.id }, { compartida: fila.compartida })
        return { status: 200, cuerpo: vista(fila, fila.usuario_id) }
    }),

    'DELETE /api/v1/busquedas-guardadas/:id': conPermiso('busquedas.eliminar', (solicitud) => {
        const fila = propiaConVersion(solicitud, solicitud.query.get('version'))
        if (!esFila(fila)) {
            return fila
        }
        bd.busquedasGuardadas = bd.busquedasGuardadas.filter(b => b.id !== fila.id)
        registrarAccion(solicitud, 'busquedas.eliminar', { tipo: 'busqueda_guardada', id: fila.id }, {})
        return { status: 204 }
    }),
}
