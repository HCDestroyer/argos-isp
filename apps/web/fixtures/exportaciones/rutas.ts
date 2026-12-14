import type { Schema } from '@argosisp/contracts'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conIdempotencia, conPermiso, empresaActivaDe, empresaNoPermitida, idDe, noEncontrado, paginar, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'
import { datosLista, exportacion } from './datos'

type Exportacion = Schema<'Exportacion'>

/** En los fixtures, el worker toma la exportación al segundo y la termina a los 4 s. */
const ESPERA_MS = 1000
const DURACION_MS = 4000
/** Se conservan las 5 listas más nuevas por empresa; las demás pasan a `expirada`. */
const RETENCION = 5

/** Lo que haría `importacion-worker`: en_cola → generando → lista, y la retención. */
function avanzar(): void {
    for (const e of bd.exportaciones) {
        const desde = Date.now() - new Date(e.solicitada_en).getTime()
        if (e.estado === 'en_cola' && desde >= ESPERA_MS) {
            Object.assign(e, { estado: 'generando', iniciada_en: ahora() } satisfies Partial<Exportacion>)
        }
        if (e.estado === 'generando' && desde >= DURACION_MS) {
            Object.assign(e, datosLista(e.id, e.empresa_id, e.iniciada_en ?? e.solicitada_en))
            const listas = bd.exportaciones.filter(x => x.empresa_id === e.empresa_id && x.estado === 'lista').sort((a, b) => b.id - a.id)
            for (const vieja of listas.slice(RETENCION)) {
                Object.assign(vieja, { estado: 'expirada', expirada_en: ahora(), descargable: false } satisfies Partial<Exportacion>)
            }
        }
    }
}

/** Como `exigirEmpresaActivaDelContexto`: 403 fuera del alcance, 422 `empresa_requerida` sin empresa. */
function empresaDe(solicitud: SolicitudFixture): number | RespuestaFixture {
    const prohibida = empresaNoPermitida(solicitud)
    if (prohibida) {
        return prohibida
    }
    const empresa = empresaActivaDe(solicitud)
    return empresa ?? problemaTipado(422, 'empresa_requerida', 'Empresa requerida', 'Elige la empresa con la que trabajas (cabecera X-Empresa-Id) o indica empresa_id')
}

function deEmpresa(solicitud: SolicitudFixture, empresa: number): Exportacion | undefined {
    return bd.exportaciones.find(x => x.id === idDe(solicitud) && x.empresa_id === empresa)
}

export const rutasExportaciones: RutasFixture = {
    /** Como `exportacionesListar`: de la empresa activa, de la más nueva a la más vieja. */
    'GET /api/v1/exportaciones': conPermiso('exportar.datos', (solicitud) => {
        const empresa = empresaDe(solicitud)
        if (typeof empresa !== 'number') {
            return empresa
        }
        avanzar()
        const estado = solicitud.query.get('estado')
        const filas = bd.exportaciones
            .filter(e => e.empresa_id === empresa && (!estado || e.estado === estado))
            .sort((a, b) => b.id - a.id)
        return { status: 200, cuerpo: paginar(filas, solicitud, 20) }
    }),

    'GET /api/v1/exportaciones/:id': conPermiso('exportar.datos', (solicitud) => {
        const empresa = empresaDe(solicitud)
        if (typeof empresa !== 'number') {
            return empresa
        }
        avanzar()
        const e = deEmpresa(solicitud, empresa)
        return e ? { status: 200, cuerpo: e } : noEncontrado('la exportación')
    }),

    /** Como `SolicitarExportacion`: 202 `en_cola`; 409 `exportacion_en_curso` con otra en cola o generándose. */
    'POST /api/v1/exportaciones': conPermiso('exportar.datos', conIdempotencia((solicitud) => {
        const empresa = empresaDe(solicitud)
        if (typeof empresa !== 'number') {
            return empresa
        }
        avanzar()
        if (bd.exportaciones.some(e => e.empresa_id === empresa && (e.estado === 'en_cola' || e.estado === 'generando'))) {
            return problemaTipado(409, 'exportacion_en_curso', 'Exportación en curso', 'Ya hay una exportación de esta empresa en cola o generándose; espera a que termine')
        }
        const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
        const nueva = exportacion({
            id: siguienteId(bd.exportaciones),
            empresa_id: empresa,
            estado: 'en_cola',
            solicitada_en: ahora(),
            solicitada_por: usuario ? { id: usuario.id, nombre: usuario.nombre } : null,
        })
        bd.exportaciones.push(nueva)
        registrarAccion(solicitud, 'exportar.datos', { tipo: 'exportacion', id: nueva.id }, { formato: 'csv' })
        return { status: 202, cuerpo: nueva }
    })),

    /** Como `DescargarExportacion`: el .zip; 409 `exportacion_no_disponible` si no está lista. */
    'GET /api/v1/exportaciones/:id/descarga': conPermiso('exportar.datos', (solicitud) => {
        const empresa = empresaDe(solicitud)
        if (typeof empresa !== 'number') {
            return empresa
        }
        avanzar()
        const e = deEmpresa(solicitud, empresa)
        if (!e) {
            return noEncontrado('la exportación')
        }
        if (e.estado !== 'lista') {
            return problemaTipado(409, 'exportacion_no_disponible', 'La exportación no está disponible', 'Solo se descarga una exportación lista.')
        }
        registrarAccion(solicitud, 'exportaciones.descargar', { tipo: 'exportacion', id: e.id }, {})
        // Un .zip vacío (solo el registro de fin de directorio): los fixtures no arman los CSV.
        const zip = new Uint8Array([0x50, 0x4B, 0x05, 0x06, ...new Array<number>(18).fill(0)])
        return { status: 200, cuerpo: zip, contentType: 'application/zip', headers: { 'Content-Disposition': `attachment; filename="${e.archivo ?? `exportacion-${e.id}.zip`}"` } }
    }),
}
