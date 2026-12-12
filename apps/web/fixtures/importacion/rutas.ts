import type { Problem, Schema } from '@argosisp/contracts'
import type { RutasFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, empresaActivaDe, idDe, noEncontrado, paginar, problemaTipado, registrarAccion } from '../comun'
import { revisarCsv, revisarXlsx } from './csv'

/**
 * Importar desde otro sistema como la API de A6 (`contratos/importar-otros.md` §6 y §7): conexión de
 * WispHub (la clave nunca vuelve; «Probar» con una clave que empieza con `mala` responde 401 y con
 * `sinfacturas` el 403 del permiso «Lista de Facturas»), archivos subidos, y corridas que avanzan una
 * fase por lectura. La vista previa en seco deja 2 routers sin clave (214 + 3 servicios); la real
 * falla con `claves_pendientes` si no se aceptan claves nuevas.
 *
 * «Otro sistema · Excel o CSV» (§7.2): cada archivo de una entidad se lee al subir (su texto queda
 * en `contenidos` para revisarlo con otro decimal) y la corrida `origen: csv` saca `por_archivo` y
 * `problemas_formato` de esos archivos con el decimal de cada uno. `GET /importacion/sistemas` sale de
 * las corridas terminadas y de `consola` (lo que entró por `pnpm importar`).
 */
type Corrida = Schema<'CorridaImportacion'>
type Fase = NonNullable<Corrida['fase']>

export interface ImportacionFixtures {
    conexion: Schema<'ConexionOrigen'> | null
    /** Solo fixtures: la clave guardada, para simular la prueba. */
    clave: string | null
    archivos: Schema<'ArchivoImportacion'>[]
    corridas: Corrida[]
    /** Solo fixtures: el texto de cada CSV subido (por id), para revisarlo con otro decimal. */
    contenidos: Record<number, string>
    /** Sistemas que ya dejaron filas por consola (`importacion.filas_origen`), sin corrida del panel. */
    consola: { sistema: string, nombre: string | null }[]
}

export function importacionInicial(): ImportacionFixtures {
    return { conexion: null, clave: null, archivos: [], corridas: [], contenidos: {}, consola: [{ sistema: 'gestion_pro', nombre: 'Gestión Pro' }] }
}

type Entidad = NonNullable<Schema<'ArchivoImportacion'>['entidad']>
type Decimal = Schema<'RevisionArchivoImportacion'>['decimal']
const ENTIDADES: Entidad[] = ['routers', 'redes', 'planes', 'clientes', 'servicios', 'facturas', 'saldos', 'pagos', 'promesas']
const OBLIGATORIAS: Entidad[] = ['routers', 'planes', 'clientes', 'servicios']
const MAXIMO_CSV = 50 * 1024 * 1024

function esEntidad(valor: unknown): valor is Entidad {
    return typeof valor === 'string' && (ENTIDADES as string[]).includes(valor)
}

function esDecimal(valor: unknown): valor is Decimal {
    return valor === 'punto' || valor === 'coma'
}

/** La revisión de un archivo `tipo=csv` ya subido, con el decimal pedido. */
function revisar(archivo: Schema<'ArchivoImportacion'>, decimal: Decimal) {
    const entidad = archivo.entidad ?? 'clientes'
    return archivo.formato === 'xlsx' ? revisarXlsx(entidad, decimal) : revisarCsv(entidad, im().contenidos[archivo.id] ?? '', decimal)
}

/** Lo que la corrida csv saca de los archivos: el resumen por archivo y los problemas de formato. */
function resultadoCsv(base: Schema<'ResultadoImportacion'>, corrida: Corrida): Schema<'ResultadoImportacion'> {
    const porArchivo: Schema<'ResultadoImportacion'>['por_archivo'] = []
    const problemas: Schema<'ProblemaFormatoImportacion'>[] = []
    const resumen = structuredClone(base.resumen)
    for (const entidad of ENTIDADES) {
        const archivo = corrida.archivos?.[entidad]
        if (!archivo) {
            if (entidad !== 'routers') {
                resumen[entidad] = fila(0, 0)
            }
            continue
        }
        const nombre = `${entidad}.csv` as const
        const decimal = corrida.decimal?.archivos[nombre] ?? corrida.decimal?.general ?? 'punto'
        const r = revisar(archivo, decimal)
        problemas.push(...r.problemas)
        const omitidas = r.revision.filas_con_problemas
        const entran = r.filas - omitidas
        porArchivo.push({ archivo: nombre, entidad, nombre: archivo.nombre, leidas: r.filas, entran, creadas: entran, existentes: 0, al_saldo: 0, solo_archivo: 0, omitidas, con_problemas: omitidas, con_avisos: r.revision.filas_con_avisos })
        resumen[entidad] = fila(r.filas, entran, 0, omitidas)
    }
    resumen.zonas = fila(0, 0)
    // Un router del archivo todavía no está en Argos: su servicio quedaría sin la clave PPPoE.
    const servicios = resumen.servicios.creados
    const claves: Schema<'ResultadoImportacion'>['claves_routers'] = [
        { router_origen: '1', router_id: 1, nombre: 'RB-Centro', estado: 'listo', motivo: null, servicios: Math.max(servicios - 1, 0), del_router: Math.max(servicios - 1, 0), sin_clave: 0 },
        { router_origen: '2', router_id: null, nombre: 'MK Sur', estado: 'no_agregado', motivo: 'Router no agregado', servicios: Math.min(servicios, 1), del_router: 0, sin_clave: Math.min(servicios, 1) },
    ]
    const sinClave = Math.min(servicios, 1)
    return {
        ...base,
        resumen,
        por_archivo: porArchivo,
        problemas_formato: problemas,
        problemas_formato_cuantos: problemas.length,
        errores_csv: [],
        claves_routers: claves,
        sin_clave: sinClave,
        claves_fijadas: Math.max(servicios - sinClave, 0),
        claves_nuevas: corrida.aceptar_claves_nuevas && sinClave ? [{ servicio_origen: '6', servicio_id: 1, router_origen: 'MK Sur', user_ppp: 'carlos.aju6', entrega: 'acs', motivo: 'Router no agregado' }] : [],
    }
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
            const base = resultado(corrida.aceptar_claves_nuevas, Boolean(corrida.saldos_a_favor))
            corrida.resultado = corrida.origen === 'csv' ? resultadoCsv(base, corrida) : base
        }
        corrida.terminada_en = ahora()
        corrida.fase_hechos = null
        corrida.fase_total = null
        return
    }
    corrida.fase = siguiente
    corrida.fase_detalle = siguiente === 'leyendo' && corrida.archivos ? Object.values(corrida.archivos)[0]?.nombre ?? null : null
    corrida.fase_total = TOTALES[siguiente] ?? null
    corrida.fase_hechos = corrida.fase_total === null ? null : Math.round(corrida.fase_total / 3)
    corrida.avance_en = ahora()
}

/**
 * Lo que la API valida de una corrida csv: `sistema`, los archivos por entidad (de la empresa y de
 * esa entidad) y `422 importacion_incompleta` si falta un archivo o una columna obligatoria.
 */
function validarCsv(cuerpo: Record<string, unknown>): { sistema: string, sistemaNombre: string | null, archivos: NonNullable<Corrida['archivos']>, decimal: NonNullable<Corrida['decimal']> } | ReturnType<typeof datosInvalidos> {
    const sistema = typeof cuerpo.sistema === 'string' ? cuerpo.sistema : ''
    if (!/^[a-z0-9_]{1,40}$/.test(sistema)) {
        return datosInvalidos([{ field: 'sistema', message: sistema ? 'Solo minúsculas, números y _ (hasta 40)' : 'Di de qué sistema salen los archivos' }])
    }
    const pedidos = typeof cuerpo.archivos === 'object' && cuerpo.archivos !== null ? cuerpo.archivos as Record<string, unknown> : {}
    const archivos: NonNullable<Corrida['archivos']> = {}
    const errores: NonNullable<Problem['errors']> = []
    for (const entidad of ENTIDADES) {
        const id = pedidos[entidad]
        if (id === undefined || id === null) {
            continue
        }
        const archivo = im().archivos.find(a => a.id === id && a.tipo === 'csv')
        if (!archivo || archivo.entidad !== entidad) {
            errores.push({ field: `archivos.${entidad}`, message: `No es un archivo de ${entidad} subido en esta empresa` })
            continue
        }
        archivos[entidad] = archivo
    }
    if (errores.length) {
        return datosInvalidos(errores)
    }
    const decimalPedido = typeof cuerpo.decimal === 'object' && cuerpo.decimal !== null ? cuerpo.decimal as Record<string, unknown> : {}
    const general: Decimal = esDecimal(decimalPedido.general) ? decimalPedido.general : 'punto'
    const porArchivo: NonNullable<Corrida['decimal']>['archivos'] = {}
    const pedidosDecimal = typeof decimalPedido.archivos === 'object' && decimalPedido.archivos !== null ? decimalPedido.archivos as Record<string, unknown> : {}
    for (const entidad of ENTIDADES) {
        const valor = pedidosDecimal[`${entidad}.csv`]
        if (esDecimal(valor) && valor !== general) {
            porArchivo[`${entidad}.csv`] = valor
        }
    }
    const incompletos: NonNullable<Problem['errors']> = []
    for (const entidad of OBLIGATORIAS) {
        if (!archivos[entidad]) {
            incompletos.push({ field: `archivos.${entidad}`, rule: 'required', message: `Falta ${entidad}.csv` })
        }
    }
    for (const entidad of ENTIDADES) {
        const archivo = archivos[entidad]
        const faltantes = archivo ? revisar(archivo, general).revision.columnas_faltantes : []
        if (faltantes.length) {
            incompletos.push({ field: `archivos.${entidad}`, rule: 'columnas', message: `Faltan columnas obligatorias en ${entidad}.csv: ${faltantes.join(', ')}` })
        }
    }
    if (incompletos.length) {
        return problemaTipado(422, 'importacion_incompleta', 'Faltan archivos o columnas obligatorias', 'No se importa nada mientras falte un archivo o una columna obligatoria: súbelos y vuelve a intentar', incompletos)
    }
    const nombre = typeof cuerpo.sistema_nombre === 'string' && cuerpo.sistema_nombre.trim() ? cuerpo.sistema_nombre.trim().slice(0, 80) : null
    return { sistema, sistemaNombre: nombre, archivos, decimal: { general, archivos: porArchivo } }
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

    'POST /api/v1/importacion/archivos': conPermiso('importacion.subir_archivo', async (solicitud) => {
        const tipoPedido = solicitud.query.get('tipo')
        const tipo = tipoPedido === 'saldos_a_favor' || tipoPedido === 'csv' ? tipoPedido : 'volcado'
        const entidad = solicitud.query.get('entidad')
        const archivo = cuerpoObjeto(solicitud).archivo
        const nombre = archivo instanceof File ? archivo.name : 'archivo'
        const tamano = archivo instanceof File ? archivo.size : 0
        if (tipo !== 'csv' && entidad) {
            return datosInvalidos([{ field: 'entidad', message: 'entidad solo va con tipo=csv' }])
        }
        if (tipo === 'saldos_a_favor' && !nombre.toLowerCase().endsWith('.csv')) {
            return datosInvalidos([{ field: 'archivo', message: 'El CSV de saldos a favor debe ser .csv' }])
        }
        if (tipo === 'csv') {
            if (!esEntidad(entidad)) {
                return datosInvalidos([{ field: 'entidad', message: 'Con tipo=csv, di qué trae el archivo (entidad)' }])
            }
            if (tamano > MAXIMO_CSV) {
                return problemaTipado(413, 'archivo_muy_grande', 'Archivo muy grande', 'El archivo pasa del máximo de 50 MB')
            }
            const xlsx = nombre.toLowerCase().endsWith('.xlsx')
            if (!xlsx && !nombre.toLowerCase().endsWith('.csv')) {
                return datosInvalidos([{ field: 'archivo', message: nombre.toLowerCase().endsWith('.xls') ? 'Es un Excel 97 (.xls): guárdalo como .xlsx o como CSV UTF-8' : 'Sube un archivo .csv o .xlsx' }])
            }
            const texto = !xlsx && archivo instanceof File ? await archivo.text() : ''
            const decimal = esDecimal(solicitud.query.get('decimal')) ? solicitud.query.get('decimal') as Decimal : 'punto'
            const r = xlsx ? revisarXlsx(entidad, decimal) : revisarCsv(entidad, texto, decimal)
            if (!xlsx && (r.revision.columnas.length === 0 || r.filas === 0)) {
                return datosInvalidos([{ field: 'archivo', message: r.revision.columnas.length ? `${nombre} no tiene filas` : `${nombre} no tiene encabezado` }])
            }
            const fila: Schema<'ArchivoImportacion'> = { id: siguienteId(im().archivos), tipo, nombre, tamano, sha256: '0'.repeat(64), subido_en: ahora(), entidad, formato: xlsx ? 'xlsx' : 'csv', hoja: xlsx ? entidad : null, filas: r.filas }
            im().archivos.push(fila)
            im().contenidos[fila.id] = texto
            registrarAccion(solicitud, 'importacion.subir_archivo', { tipo: 'archivo_importacion', id: fila.id }, { tipo, entidad, nombre })
            const revisado: Schema<'ArchivoImportacionRevisado'> = { ...fila, revision: r.revision }
            return { status: 201, cuerpo: revisado }
        }
        const fila: Schema<'ArchivoImportacion'> = { id: siguienteId(im().archivos), tipo, nombre, tamano, sha256: '0'.repeat(64), subido_en: ahora(), entidad: null, formato: null, hoja: null, filas: null }
        im().archivos.push(fila)
        const revisado: Schema<'ArchivoImportacionRevisado'> = { ...fila, revision: null }
        return { status: 201, cuerpo: revisado }
    }),

    'GET /api/v1/importacion/archivos/:id/revision': conPermiso('importacion.subir_archivo', (solicitud) => {
        const archivo = im().archivos.find(a => a.id === idDe(solicitud) && a.tipo === 'csv')
        if (!archivo) {
            return noEncontrado('el archivo')
        }
        const decimal = esDecimal(solicitud.query.get('decimal')) ? solicitud.query.get('decimal') as Decimal : 'punto'
        const revisado: Schema<'ArchivoImportacionRevisado'> = { ...archivo, revision: revisar(archivo, decimal).revision }
        return { status: 200, cuerpo: revisado }
    }),

    'GET /api/v1/importacion/plantillas': conPermiso('importacion.subir_archivo', () => {
        // Un .zip vacío (solo el registro de fin de directorio): los fixtures no arman las plantillas.
        const zip = new Uint8Array([0x50, 0x4B, 0x05, 0x06, ...new Array<number>(18).fill(0)])
        return { status: 200, cuerpo: zip, contentType: 'application/zip', headers: { 'Content-Disposition': 'attachment; filename="plantillas-importacion.zip"' } }
    }),

    'GET /api/v1/importacion/sistemas': conPermiso('importacion.ver_corridas', () => {
        const porSistema = new Map<string, Schema<'SistemaImportacion'>>()
        for (const c of im().consola) {
            porSistema.set(c.sistema, { sistema: c.sistema, nombre: c.nombre, ultima_importacion: null, ultima_vista_previa: null, importado: true })
        }
        for (const c of [...im().corridas].sort((a, b) => a.id - b.id)) {
            if (c.estado !== 'terminada' || !c.terminada_en) {
                continue
            }
            const previo = porSistema.get(c.sistema) ?? { sistema: c.sistema, nombre: null, ultima_importacion: null, ultima_vista_previa: null, importado: false }
            const marca = { corrida_id: c.id, origen: c.origen, terminada_en: c.terminada_en }
            porSistema.set(c.sistema, {
                ...previo,
                nombre: c.sistema_nombre ?? previo.nombre,
                ultima_importacion: c.en_seco ? previo.ultima_importacion : marca,
                ultima_vista_previa: c.en_seco ? marca : previo.ultima_vista_previa,
                importado: previo.importado || !c.en_seco,
            })
        }
        const data = [...porSistema.values()].sort((a, b) => a.sistema.localeCompare(b.sistema))
        return { status: 200, cuerpo: { data, nextCursor: null } }
    }),

    'POST /api/v1/importacion/corridas': conPermiso('importacion.correr', conIdempotencia((solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const origen = cuerpo.origen === 'mikrowisp' || cuerpo.origen === 'smartisp' || cuerpo.origen === 'csv' ? cuerpo.origen : 'wisphub'
        const csv = origen === 'csv' ? validarCsv(cuerpo) : null
        if (csv && 'status' in csv) {
            return csv
        }
        if (im().corridas.some(c => c.estado === 'en_cola' || c.estado === 'corriendo')) {
            return problemaTipado(409, 'importacion_en_curso', 'Importación en curso', 'Ya hay una importación corriendo en esta empresa')
        }
        if (origen === 'wisphub' && !im().conexion?.tiene_clave) {
            return problemaTipado(409, 'wisphub_sin_conexion', 'Sin conexión con WispHub', 'Guarda y prueba la conexión con WispHub primero')
        }
        const volcado = im().archivos.find(a => a.id === cuerpo.volcado_id) ?? null
        if ((origen === 'mikrowisp' || origen === 'smartisp') && !volcado) {
            return datosInvalidos([{ field: 'volcado_id', message: 'Sube el volcado primero' }])
        }
        const corrida: Corrida = {
            id: siguienteId(im().corridas),
            empresa_id: empresaActivaDe(solicitud) ?? 1,
            origen,
            sistema: csv ? csv.sistema : origen,
            sistema_nombre: csv ? csv.sistemaNombre : null,
            archivos: csv ? csv.archivos : null,
            decimal: csv ? csv.decimal : null,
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
        registrarAccion(solicitud, 'importacion.correr', { tipo: 'corrida_importacion', id: corrida.id }, { origen, en_seco: corrida.en_seco, sistema: corrida.sistema })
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
