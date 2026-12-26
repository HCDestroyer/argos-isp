import type { Problem } from '@argosisp/contracts'
import type { RutasFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, registrarAccion, versionCambiada } from '../comun'

export const rutasZonas: RutasFixture = {
    'GET /api/v1/zonas': conPermiso('zonas.ver', () => ({ status: 200, cuerpo: bd.zonas })),

    /** Como `CrearZona` (A1): nombre único, municipio opcional (texto libre) y empresa sugerida. */
    'POST /api/v1/zonas': conPermiso('zonas.crear', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const errores = validarZona(cuerpo, null)
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const zona = {
            id: siguienteId(bd.zonas),
            nombre: String(cuerpo.nombre).trim(),
            empresa_sugerida_id: (cuerpo.empresa_sugerida_id ?? null) as number | null,
            municipio: typeof cuerpo.municipio === 'string' ? cuerpo.municipio.trim() : null,
            activo: true,
            version: 1,
            created_at: ahora(),
            updated_at: ahora(),
        }
        bd.zonas.push(zona)
        registrarAccion(solicitud, 'zonas.crear', { tipo: 'zona', id: zona.id }, cuerpo)
        return { status: 201, cuerpo: zona }
    }),

    /** Como `EditarZona` (A1): nombre, municipio y empresa sugerida (`null` los quita), con `version` (409). */
    'PUT /api/v1/zonas/:id': conPermiso('zonas.editar', (solicitud) => {
        const zona = bd.zonas.find(z => z.id === idDe(solicitud))
        if (!zona) {
            return noEncontrado('la zona')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== zona.version) {
            return versionCambiada()
        }
        const errores = validarZona(cuerpo, zona.id)
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const sugerida = cuerpo.empresa_sugerida_id
        zona.nombre = String(cuerpo.nombre).trim()
        if (sugerida !== undefined) {
            zona.empresa_sugerida_id = sugerida as number | null
        }
        if (cuerpo.municipio !== undefined) {
            zona.municipio = typeof cuerpo.municipio === 'string' ? cuerpo.municipio.trim() : null
        }
        if (typeof cuerpo.activo === 'boolean') {
            zona.activo = cuerpo.activo
        }
        zona.version += 1
        zona.updated_at = ahora()
        registrarAccion(solicitud, 'zonas.editar', { tipo: 'zona', id: zona.id }, cuerpo)
        return { status: 200, cuerpo: zona }
    }),
}

/** Las reglas del validador de A1: nombre de 2 a 100 y sin repetir, municipio de 1 a 100 o `null`, empresa activa. */
function validarZona(cuerpo: Record<string, unknown>, id: number | null): NonNullable<Problem['errors']> {
    const errores: NonNullable<Problem['errors']> = []
    const nombre = typeof cuerpo.nombre === 'string' ? cuerpo.nombre.trim() : ''
    if (nombre.length < 2 || nombre.length > 100) {
        errores.push({ field: 'nombre', message: 'Escribe de 2 a 100 caracteres', rule: 'length' })
    }
    else if (bd.zonas.some(z => z.id !== id && z.nombre.toLowerCase() === nombre.toLowerCase())) {
        errores.push({ field: 'nombre', message: `Ya existe la zona ${nombre}`, rule: 'unique' })
    }
    const municipio = cuerpo.municipio
    if (municipio !== undefined && municipio !== null && (typeof municipio !== 'string' || !municipio.trim() || municipio.trim().length > 100)) {
        errores.push({ field: 'municipio', message: 'Escribe de 1 a 100 caracteres o déjalo vacío', rule: 'length' })
    }
    const sugerida = cuerpo.empresa_sugerida_id
    if (sugerida !== undefined && sugerida !== null && !bd.empresas.some(e => e.id === sugerida && e.activa)) {
        errores.push({ field: 'empresa_sugerida_id', message: 'La empresa no existe o está inactiva', rule: 'exists' })
    }
    return errores
}
