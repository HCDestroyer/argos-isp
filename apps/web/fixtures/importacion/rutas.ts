import type { Schema } from '@argosisp/contracts'
import type { RutasFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, empresaActivaDe, idDe, noEncontrado, paginar, problemaTipado, registrarAccion } from '../comun'

/**
 * Importar desde otro sistema como la API de A6 (`contratos/importar-otros.md` §6 y §7): conexión de
 * WispHub (la clave nunca vuelve; «Probar» con una clave que empieza con `mala` responde 401 y con
 * `sinfacturas` el 403 del permiso «Lista de Facturas»), archivos subidos, y corridas que avanzan una
 * fase por lectura. La vista previa en seco deja 2 routers sin clave (214 + 3 servicios); la real
 * falla con `claves_pendientes` si no se aceptan claves nuevas.
 */
type Corrida = Schema<'CorridaImportacion'>
type Fase = NonNullable<Corrida['fase']>

export interface ImportacionFixtures {
    conexion: Schema<'ConexionOrigen'> | null
    /** Solo fixtures: la clave guardada, para simular la prueba. */
    clave: string | null
    archivos: Schema<'ArchivoImportacion'>[]
    corridas: Corrida[]
}

export function importacionInicial(): ImportacionFixtures {
    return { conexion: null, clave: null, archivos: [], corridas: [] }
}

const FASES: Fase[] = ['leyendo', 'routers', 'redes', 'planes', 'zonas', 'clientes', 'servicios', 'facturas', 'pagos', 'saldos', 'promesas', 'cuadre']
const TOTALES: Partial<Record<Fase, number>> = { routers: 6, planes: 19, zonas: 9, clientes: 1318, servicios: 1318, facturas: 9640, pagos: 8904, saldos: 35 }

const im = () => bd.importacion

function fila(origen: number, creados: number, existentes = 0, omitidos = 0) {
    return { origen, creados, existentes, omitidos }
}

function resultado(aceptadas: boolean, conSaldos: boolean): Schema<'ResultadoImportacion'> {
    return {
        problemas_formato: [],
        problemas_formato_cuantos: 0,
        por_archivo: [],
        resumen: {
            routers: fila(6, 0, 4, 2),
            redes: fila(0, 0, 12),
            planes: fila(18, 8, 11),
            zonas: fila(9, 2, 7),
            clientes: fila(1341, 1318, 0, 23),
            implementaciones: fila(18, 18),
            servicios: fila(1341, 1318, 0, 23),
            facturas: fila(9812, 9640, 0, 172),
            saldos: fila(conSaldos ? 37 : 0, conSaldos ? 35 : 0, 0, conSaldos ? 2 : 0),
            pagos: fila(0, 8904),
            promesas: fila(0, 0),
        },
        saldos: { clientes: 486, suma_origen: '121825.00', suma_importada: '121825.00', diferencia: '0.00', cuadra: true },
        dinero: {
            origen: { facturado: '2450300.00', cobrado: '2328475.00', pendiente: '121825.00', pagos: '2328475.00' },
            argosisp: { facturado: '2450300.00', cobrado: '2328475.00', pendiente: '121825.00', pagos: '2328475.00', saldos_iniciales: conSaldos ? '4320.00' : '0.00' },
            diferencia: { facturado: '0.00', cobrado: '0.00', pendiente: '0.00', pagos: '0.00' },
            explicacion: ['172 facturas «Se Transfirió» o anuladas entran solo como archivo.', '6 facturas «En revisión» entran pendientes (decisión del PM).'],
        },
        claves_routers: [
            { router_origen: '10.10.0.1', router_id: 1, nombre: 'RB-Centro', estado: 'listo', motivo: null, servicios: 512, del_router: 512, sin_clave: 0 },
            { router_origen: '10.10.0.2', router_id: 2, nombre: 'CCR-Mixco', estado: 'listo', motivo: '3 servicios no están en su /ppp secret: tendrán clave nueva', servicios: 301, del_router: 298, sin_clave: 3 },
            { router_origen: '10.10.0.3', router_id: null, nombre: 'MK Sur', estado: 'no_agregado', motivo: 'Router no agregado', servicios: 214, del_router: 0, sin_clave: 214 },
        ],
        claves_nuevas: aceptadas
            ? [
                    { servicio_origen: '1840', servicio_id: 1, router_origen: 'MK Sur', user_ppp: 'carlos.aju1840', entrega: 'acs', motivo: 'Router no agregado' },
                    { servicio_origen: '655', servicio_id: 2, router_origen: 'CCR-Mixco', user_ppp: 'pedro.xol655', entrega: 'visita', motivo: 'No estaba en el /ppp secret' },
                ]
            : [],
        claves_fijadas: 810,
        claves_por_fijar: [],
        sin_clave: 217,
        mismo_documento: [
            { tipo: 'dpi', documento: '2547 88912 0101', clientes_origen: ['Rosa Méndez (412)', 'Rosa A. Méndez (977)'] },
            { tipo: 'nit', documento: '4518732-1', clientes_origen: ['Ferretería El Clavo (1102)', 'Ferretería El Clavo (1103)'] },
        ],
        errores_csv: conSaldos
            ? [
                    { linea: 12, cliente_origen: '8841', mensaje: 'No existe en WispHub.', aviso: false },
                    { linea: 30, cliente_origen: '1290', mensaje: 'Saldo «−50.00»: debe ser mayor que cero.', aviso: false },
                ]
            : [],
        errores: [{ entidad: 'servicio', id_origen: '2231', accion: 'omitido', mensaje: 'La IP 192.168.9.4 no cabe en ninguna red de su router en Argos' }],
    }
}

/** Como el job: una fase por lectura; al terminar, el resultado o `claves_pendientes`. */
function avanzar(corrida: Corrida): void {
    if (corrida.estado === 'en_cola') {
        corrida.estado = 'corriendo'
        corrida.iniciada_en = ahora()
        corrida.fase = 'leyendo'
        return
    }
    if (corrida.estado !== 'corriendo') {
        return
    }
    const i = FASES.indexOf(corrida.fase ?? 'leyendo')
    const siguiente = FASES[i + 1]
    if (!siguiente) {
        if (!corrida.en_seco && !corrida.aceptar_claves_nuevas) {
            corrida.estado = 'fallida'
            corrida.error = { codigo: 'claves_pendientes', mensaje: '217 servicios quedarían sin su clave PPPoE' }
        }
        else {
            corrida.estado = 'terminada'
            corrida.resultado = resultado(corrida.aceptar_claves_nuevas, Boolean(corrida.saldos_a_favor))
        }
        corrida.terminada_en = ahora()
        corrida.fase_hechos = null
        corrida.fase_total = null
        return
    }
    corrida.fase = siguiente
    corrida.fase_total = TOTALES[siguiente] ?? null
    corrida.fase_hechos = corrida.fase_total === null ? null : Math.round(corrida.fase_total / 3)
    corrida.avance_en = ahora()
}

export const rutasImportacion: RutasFixture = {
    'GET /api/v1/importacion/conexiones': conPermiso('importacion.ver_conexiones', () => ({ status: 200, cuerpo: { data: im().conexion ? [im().conexion] : [], nextCursor: null } })),

    'PUT /api/v1/importacion/conexiones/:sistema': conPermiso('importacion.guardar_conexion', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const url = typeof cuerpo.url === 'string' && cuerpo.url ? cuerpo.url : 'https://api.wisphub.net'
        if (!url.startsWith('https://')) {
            return datosInvalidos([{ field: 'url', message: 'La URL debe empezar con https://' }])
        }
        const previa = im().conexion
        if (previa && cuerpo.version !== previa.version) {
            return problemaTipado(409, 'conflicto_version', 'Conflicto de versión', 'Otra persona cambió la conexión')
        }
        if (!previa && typeof cuerpo.api_key !== 'string') {
            return datosInvalidos([{ field: 'api_key', message: 'Pega la clave de API' }])
        }
        if (typeof cuerpo.api_key === 'string') {
            im().clave = cuerpo.api_key
        }
        const cambio = !previa || previa.url !== url || typeof cuerpo.api_key === 'string'
        im().conexion = {
            id: 1,
            empresa_id: empresaActivaDe(solicitud) ?? 1,
            sistema: 'wisphub',
            url,
            tiene_clave: im().clave !== null,
            version: (previa?.version ?? 0) + 1,
            probado_en: cambio ? null : previa?.probado_en ?? null,
            prueba_ok: cambio ? null : previa?.prueba_ok ?? null,
            prueba_error: cambio ? null : previa?.prueba_error ?? null,
            prueba_servicios: cambio ? null : previa?.prueba_servicios ?? null,
            prueba_latencia_ms: cambio ? null : previa?.prueba_latencia_ms ?? null,
            actualizado_en: ahora(),
        }
        registrarAccion(solicitud, 'importacion.guardar_conexion', { tipo: 'conexion_origen', id: 1 }, { url, api_key: '***' })
        return { status: 200, cuerpo: im().conexion }
    }),

    'POST /api/v1/importacion/conexiones/:sistema/probar': conPermiso('importacion.probar_conexion', () => {
        const conexion = im().conexion
        if (!conexion) {
            return noEncontrado('la conexión con WispHub')
        }
        const clave = im().clave ?? ''
        const codigo = clave.startsWith('mala') ? 'wisphub_clave_invalida' : clave.startsWith('sinfacturas') ? 'wisphub_permiso' : null
        const error = codigo === 'wisphub_clave_invalida'
            ? 'WispHub dice que la clave de API no es válida (401). Revisa que la copiaste completa.'
            : codigo ? 'Al usuario de la clave le falta el permiso «Lista de Facturas» de WispHub (403).' : null
        Object.assign(conexion, { probado_en: ahora(), prueba_ok: !codigo, prueba_error: error, prueba_servicios: codigo ? null : 1341, prueba_latencia_ms: 800 })
        const prueba: Schema<'PruebaConexionOrigen'> = { ok: !codigo, codigo, error, servicios: conexion.prueba_servicios, latencia_ms: 800, conexion }
        return { status: 200, cuerpo: prueba }
    }),

    'POST /api/v1/importacion/archivos': conPermiso('importacion.subir_archivo', (solicitud) => {
        const tipo = solicitud.query.get('tipo') === 'saldos_a_favor' ? 'saldos_a_favor' : 'volcado'
        const archivo = cuerpoObjeto(solicitud).archivo
        const nombre = archivo instanceof File ? archivo.name : 'archivo'
        const tamano = archivo instanceof File ? archivo.size : 0
        if (tipo === 'saldos_a_favor' && !nombre.toLowerCase().endsWith('.csv')) {
            return datosInvalidos([{ field: 'archivo', message: 'El CSV de saldos a favor debe ser .csv' }])
        }
        const fila: Schema<'ArchivoImportacion'> = { id: siguienteId(im().archivos), tipo, nombre, tamano, sha256: '0'.repeat(64), subido_en: ahora(), entidad: null, formato: null, hoja: null, filas: null }
        im().archivos.push(fila)
        const revisado: Schema<'ArchivoImportacionRevisado'> = { ...fila, revision: null }
        return { status: 201, cuerpo: revisado }
    }),

    'POST /api/v1/importacion/corridas': conPermiso('importacion.correr', conIdempotencia((solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const origen = cuerpo.origen === 'mikrowisp' || cuerpo.origen === 'smartisp' ? cuerpo.origen : 'wisphub'
        if (im().corridas.some(c => c.estado === 'en_cola' || c.estado === 'corriendo')) {
            return problemaTipado(409, 'importacion_en_curso', 'Importación en curso', 'Ya hay una importación corriendo en esta empresa')
        }
        if (origen === 'wisphub' && !im().conexion?.tiene_clave) {
            return problemaTipado(409, 'wisphub_sin_conexion', 'Sin conexión con WispHub', 'Guarda y prueba la conexión con WispHub primero')
        }
        const volcado = im().archivos.find(a => a.id === cuerpo.volcado_id) ?? null
        if (origen !== 'wisphub' && !volcado) {
            return datosInvalidos([{ field: 'volcado_id', message: 'Sube el volcado primero' }])
        }
        const corrida: Corrida = {
            id: siguienteId(im().corridas),
            empresa_id: empresaActivaDe(solicitud) ?? 1,
            origen,
            sistema: origen,
            sistema_nombre: null,
            archivos: null,
            decimal: null,
            en_seco: cuerpo.en_seco !== false,
            desde: typeof cuerpo.desde === 'string' ? cuerpo.desde : null,
            inferir_redes: typeof cuerpo.inferir_redes === 'number' ? cuerpo.inferir_redes : null,
            aceptar_claves_nuevas: cuerpo.aceptar_claves_nuevas === true,
            volcado,
            saldos_a_favor: im().archivos.find(a => a.id === cuerpo.saldos_a_favor_id) ?? null,
            estado: 'en_cola',
            fase: null,
            fase_detalle: null,
            fase_hechos: null,
            fase_total: null,
            avance_en: null,
            error: null,
            creada_por: 1,
            creada_en: ahora(),
            iniciada_en: null,
            terminada_en: null,
            resultado: null,
            wisphub: origen === 'wisphub' ? { clave_guardada: Boolean(im().conexion?.tiene_clave) } : null,
        }
        im().corridas.push(corrida)
        registrarAccion(solicitud, 'importacion.correr', { tipo: 'corrida_importacion', id: corrida.id }, { origen, en_seco: corrida.en_seco })
        const encolada: Schema<'CorridaEncolada'> = { id: corrida.id, estado: 'en_cola' }
        return { status: 202, cuerpo: encolada }
    })),

    'GET /api/v1/importacion/corridas': conPermiso('importacion.ver_corridas', (solicitud) => {
        const filas = [...im().corridas].sort((a, b) => b.id - a.id)
        return { status: 200, cuerpo: paginar(filas, solicitud, 50) }
    }),

    'GET /api/v1/importacion/corridas/:id': conPermiso('importacion.ver_corridas', (solicitud) => {
        const corrida = im().corridas.find(c => c.id === idDe(solicitud))
        if (!corrida) {
            return noEncontrado('la corrida')
        }
        avanzar(corrida)
        return { status: 200, cuerpo: structuredClone(corrida) }
    }),
}
