import type { Schema } from '@argosisp/contracts'

/**
 * Directorio de clientes (contrato Iris §16, A1): este servidor («Norte») y los que tiene conectados,
 * como en los tableros `Dir*` (aprobados por el PM el 26 dic 2026). Cada conexión con el estado que
 * da en una búsqueda: Norte y Sur responden, Oriente no responde la primera vez (responde al
 * reintentar), Altiplano está en pausa, Costa revocó la conexión, Petén habla otra versión y
 * Occidente respondió con otro identificador. `ultimo_estado` de cada una como lo guarda la API
 * (`core.directorio_servidores_estado`): el último intento (búsqueda, lectura o «Probar») con su hora,
 * el último contacto y el circuito; las horas se fijan relativas al momento de cargar los fixtures
 * (`directorioInicial`) para que «hace 2 min» se lea como en el tablero.
 */

const creado = '2026-12-03T16:00:00.000Z'

export const UID_NORTE = '0193f5a0-1d22-7a10-8c55-0b7e6f9d2c31'

export const ajustesDirectorio: Schema<'AjustesDirectorio'> = {
    activo: true,
    expone: true,
    nombre_servidor: 'Norte',
    busquedas_persona_minuto: 30,
    busquedas_persona_dia: 300,
    lecturas_persona_minuto: 60,
    busquedas_conector_minuto: 300,
    version: 4,
    servidor_uid: UID_NORTE,
    uid_estado: 'confirmado',
    contrato_directorio: '1.1.0',
}

type Conexion = Schema<'ConexionDirectorio'>
type UltimoEstado = Schema<'UltimoEstadoConexionDirectorio'>

const MINUTO = 60_000

function haceMin(ahora: number, minutos: number): string {
    return new Date(ahora - minutos * MINUTO).toISOString()
}

/** Último estado con los mismos valores por defecto que la API tras una búsqueda que respondió. */
function ultimo(ahora: number, datos: Partial<UltimoEstado> = {}): UltimoEstado {
    return {
        estado: 'ok',
        resultado: 'ok',
        motivo: null,
        problema: null,
        origen: 'busqueda',
        contrato_directorio: '1.1.0',
        ultimo_intento_en: haceMin(ahora, 2),
        ultimo_exito_en: haceMin(ahora, 2),
        circuito: 'cerrado',
        fallos_seguidos: 0,
        pausa_hasta: null,
        ...datos,
    }
}

function conexion(datos: Pick<Conexion, 'id' | 'nombre' | 'url_base' | 'servidor_uid' | 'empresas' | 'nivel_maximo'> & Partial<Conexion>): Conexion {
    return {
        propio: false,
        credencial: '***',
        secreto_firma: '***',
        version_argos: '1.49.1',
        contrato_directorio: '1.1.0',
        limite_por_minuto: 600,
        sin_acceso_motivo: null,
        sin_acceso_desde: null,
        incompatible_desde: null,
        uid_rechazado: null,
        dado_de_baja_en: null,
        version: 1,
        created_at: creado,
        ultimo_estado: null,
        ...datos,
    }
}

/** Conexiones con su último estado, con las horas relativas a `ahora`. */
export function conexionesDirectorio(ahora: number = Date.now()): Conexion[] {
    return [
        conexion({
            id: 1,
            propio: true,
            nombre: 'Norte',
            url_base: null,
            servidor_uid: UID_NORTE,
            credencial: null,
            secreto_firma: null,
            limite_por_minuto: null,
            empresas: [{ id: 1, nombre: 'ArgosNet', es_demo: false }, { id: 2, nombre: 'Fibra del Sur', es_demo: false }],
            nivel_maximo: 'servicios',
            ultimo_estado: ultimo(ahora, { ultimo_intento_en: haceMin(ahora, 3), ultimo_exito_en: haceMin(ahora, 3) }),
        }),
        conexion({
            id: 2,
            nombre: 'Sur',
            url_base: 'https://sur.redesdelvalle.gt',
            servidor_uid: '0193f5a0-2b10-7c44-9a10-3c5d7e8f9a01',
            empresas: [{ id: 1, nombre: 'Internet Sur', es_demo: false }, { id: 2, nombre: 'Demo Sur', es_demo: true }],
            nivel_maximo: 'servicios',
            ultimo_estado: ultimo(ahora),
        }),
        conexion({
            id: 3,
            nombre: 'Oriente',
            url_base: 'https://oriente.redesdelvalle.gt',
            servidor_uid: '0193f5a0-3c21-7d55-8b21-4d6e8f9a0b12',
            version_argos: '1.48.0',
            contrato_directorio: '1.0.0',
            empresas: [{ id: 1, nombre: 'Oriente Fibra', es_demo: false }],
            nivel_maximo: 'basica',
            ultimo_estado: ultimo(ahora, { estado: 'sin_respuesta', resultado: 'sin_respuesta', motivo: 'timeout', contrato_directorio: '1.0.0', ultimo_intento_en: haceMin(ahora, 25), ultimo_exito_en: haceMin(ahora, 3 * 60), fallos_seguidos: 1 }),
        }),
        conexion({
            id: 4,
            nombre: 'Altiplano',
            url_base: 'https://altiplano.redesdelvalle.gt',
            servidor_uid: '0193f5a0-4d32-7e66-9c32-5e7f9a0b1c23',
            empresas: [{ id: 1, nombre: 'Altiplano Net', es_demo: false }],
            nivel_maximo: 'servicios',
            ultimo_estado: ultimo(ahora, { estado: 'en_pausa', resultado: 'sin_respuesta', motivo: 'timeout', ultimo_intento_en: haceMin(ahora, 0.25), ultimo_exito_en: haceMin(ahora, 26 * 60), circuito: 'abierto', fallos_seguidos: 3, pausa_hasta: new Date(ahora + 15_000).toISOString() }),
        }),
        conexion({
            id: 5,
            nombre: 'Costa',
            url_base: 'https://costa.redesdelvalle.gt',
            servidor_uid: '0193f5a0-5e43-7f77-8d43-6f8a0b1c2d34',
            version_argos: '1.49.0',
            empresas: [{ id: 1, nombre: 'Costa Sur', es_demo: false }],
            nivel_maximo: 'resultado',
            sin_acceso_motivo: 'credencial_revocada',
            sin_acceso_desde: '2026-12-22T15:00:00.000Z',
            ultimo_estado: ultimo(ahora, { estado: 'sin_acceso', resultado: 'sin_acceso', motivo: 'credencial_revocada', origen: 'prueba', ultimo_intento_en: '2026-12-22T15:00:00.000Z', ultimo_exito_en: '2026-12-22T14:10:00.000Z' }),
        }),
        conexion({
            id: 6,
            nombre: 'Petén',
            url_base: 'https://peten.redesdelvalle.gt',
            servidor_uid: '0193f5a0-6f54-7a88-9e54-7a9b1c2d3e45',
            version_argos: '2.0.0',
            contrato_directorio: '2.0.0',
            empresas: [{ id: 1, nombre: 'Petén Wifi', es_demo: false }],
            nivel_maximo: 'basica',
            incompatible_desde: '2026-12-20T15:00:00.000Z',
            ultimo_estado: ultimo(ahora, { estado: 'incompatible', resultado: 'incompatible', motivo: 'version', contrato_directorio: '2.0.0', origen: 'lectura', ultimo_intento_en: haceMin(ahora, 50), ultimo_exito_en: '2026-12-20T14:30:00.000Z' }),
        }),
        conexion({
            id: 7,
            nombre: 'Occidente',
            url_base: 'https://occidente.redesdelvalle.gt',
            servidor_uid: '0193f5a0-7a65-7b99-8f65-8bac2d3e4f56',
            empresas: [{ id: 1, nombre: 'Occidente Net', es_demo: false }],
            nivel_maximo: 'servicios',
            sin_acceso_motivo: 'uid_cambiado',
            sin_acceso_desde: '2026-12-24T18:00:00.000Z',
            uid_rechazado: '0193f5a0-ffff-7b99-8f65-000000000000',
            ultimo_estado: ultimo(ahora, { estado: 'sin_acceso', resultado: 'sin_acceso', motivo: 'uid_cambiado', origen: 'prueba', ultimo_intento_en: '2026-12-24T18:00:00.000Z', ultimo_exito_en: '2026-12-24T16:00:00.000Z' }),
        }),
    ]
}

/** Estado que da cada conexión al buscar o al probar (la primera vez; Oriente responde al reintentar). */
export const estadosDirectorio: Record<number, { estado: Schema<'PruebaConexionDirectorio'>['estado'], motivo: Schema<'PruebaConexionDirectorio'>['motivo'] }> = {
    1: { estado: 'ok', motivo: null },
    2: { estado: 'ok', motivo: null },
    3: { estado: 'sin_respuesta', motivo: 'timeout' },
    4: { estado: 'en_pausa', motivo: 'circuito_abierto' },
    5: { estado: 'sin_acceso', motivo: 'credencial_revocada' },
    6: { estado: 'incompatible', motivo: 'version' },
    7: { estado: 'sin_acceso', motivo: 'uid_cambiado' },
}

type Ficha = Schema<'FichaDirectorio'>

/** Clientes de cada servidor dueño (lo que respondería su `servidor/buscar` y `servidor/clientes/leer`). */
export interface ClienteDirectorioFixture {
    servidor_id: number
    empresa: Ficha['empresa']
    cliente: Ficha['cliente']
    servicios: NonNullable<Ficha['servicios']>
    grupo: number | null
}

function cliente(datos: Pick<Ficha['cliente'], 'id' | 'codigo' | 'nombre' | 'estado_general' | 'servicios_total' | 'servicios_total_cliente' | 'zona' | 'municipio'> & Partial<Ficha['cliente']>): Ficha['cliente'] {
    return { tipo: 'persona', telefono: null, movil: null, email: null, direccion: null, referencia: null, ...datos }
}

export const clientesDirectorio: ClienteDirectorioFixture[] = [
    {
        servidor_id: 1,
        empresa: { id: 1, nombre: 'ArgosNet', es_demo: false },
        cliente: cliente({ id: 877, codigo: 'C-000877', nombre: 'Juan Pérez López', estado_general: 'activo', servicios_total: 1, servicios_total_cliente: 2, zona: { id: 1, nombre: 'Escuintla centro' }, municipio: 'Escuintla', telefono: '+502 2233-4455', movil: '+502 5512-3344', email: 'juan@example.com', direccion: '4a calle 3-21 zona 1, Escuintla', referencia: 'Portón negro' }),
        servicios: [
            { id: 1203, codigo: 'S-001203', tipo_servicio: 'internet', estado: 'activo', plan: { id: 1, nombre: 'Hogar 20 Mbps' }, direccion: '4a calle 3-21 zona 1, Escuintla', desde: '2025-03-14' },
            { id: 655, codigo: 'S-000655', tipo_servicio: 'iptv', estado: 'retirado', plan: { id: 9, nombre: 'TV Básica' }, direccion: null, desde: '2023-02-02' },
        ],
        grupo: 1,
    },
    {
        servidor_id: 1,
        empresa: { id: 2, nombre: 'Fibra del Sur', es_demo: false },
        cliente: cliente({ id: 877, codigo: 'C-000877', nombre: 'Juan Pérez López', estado_general: 'suspendido', servicios_total: 1, servicios_total_cliente: 2, zona: { id: 1, nombre: 'Escuintla centro' }, municipio: 'Escuintla', telefono: '+502 2233-4455', movil: '+502 5512-3344', email: 'juan@example.com', direccion: '4a calle 3-21 zona 1, Escuintla' }),
        servicios: [{ id: 1404, codigo: 'S-001404', tipo_servicio: 'internet', estado: 'suspendido', plan: { id: 3, nombre: 'Fibra 50 Mbps' }, direccion: null, desde: '2026-01-10' }],
        grupo: 1,
    },
    {
        servidor_id: 2,
        empresa: { id: 1, nombre: 'Internet Sur', es_demo: false },
        cliente: cliente({ id: 214, codigo: 'C-000214', nombre: 'Juan Pérez Ajú', estado_general: 'limitado', servicios_total: 2, servicios_total_cliente: 2, zona: { id: 4, nombre: 'Santa Lucía' }, municipio: 'Santa Lucía Cotzumalguapa', movil: '+502 4410-7781', direccion: 'Lotificación El Rosario, lote 12' }),
        servicios: [],
        grupo: null,
    },
    {
        servidor_id: 2,
        empresa: { id: 1, nombre: 'Internet Sur', es_demo: false },
        cliente: cliente({ id: 1090, codigo: 'C-001090', nombre: 'Ferretería Juan Pérez', tipo: 'empresa', estado_general: 'activo', servicios_total: 1, servicios_total_cliente: 1, zona: { id: 7, nombre: 'Mercado central' }, municipio: null, telefono: '+502 7882-1020' }),
        servicios: [],
        grupo: null,
    },
    {
        servidor_id: 3,
        empresa: { id: 1, nombre: 'Oriente Fibra', es_demo: false },
        cliente: cliente({ id: 51, codigo: 'C-000051', nombre: 'Juana Pérez Morales', estado_general: 'pendiente_instalacion', servicios_total: 1, servicios_total_cliente: 1, zona: { id: 2, nombre: 'Chiquimula centro' }, municipio: 'Chiquimula', movil: '+502 3010-5566' }),
        servicios: [],
        grupo: null,
    },
]

/** Alcance de directorio por rol y por usuario (`sujeto_tipo:sujeto_id`). Soporte busca en tres servidores. */
export const alcancesDirectorio: Record<string, Schema<'AlcanceDirectorio'>> = {
    'rol:3': {
        sujeto_tipo: 'rol',
        sujeto_id: 3,
        excluir_propio: false,
        pares: [
            { servidor_id: 1, empresa_id: 1, nivel: 'servicios' },
            { servidor_id: 1, empresa_id: 2, nivel: 'basica' },
            { servidor_id: 2, empresa_id: 1, nivel: 'servicios' },
            { servidor_id: 3, empresa_id: 1, nivel: 'resultado' },
        ],
        version: 2,
    },
    'usuario:3': {
        sujeto_tipo: 'usuario',
        sujeto_id: 3,
        excluir_propio: null,
        pares: [
            { servidor_id: 1, empresa_id: 2, nivel: 'ninguno' },
            { servidor_id: 2, empresa_id: 1, nivel: 'basica' },
        ],
        version: 1,
    },
}

export const credencialesDirectorio: Schema<'CredencialDirectorio'>[] = [
    { id: 1, usuario_id: 40, directorio_nombre: 'Central (con Iris)', directorio_url_base: 'https://central.redesdelvalle.gt', directorio_version_argos: '1.49.1', directorio_contrato: '1.1.0', empresas: [{ id: 1, nombre: 'ArgosNet', es_demo: false }, { id: 2, nombre: 'Fibra del Sur', es_demo: false }], nivel_maximo: 'servicios', limite_por_minuto: 600, credencial: '***', secreto_firma: '***', revocada_en: null, motivo_revocacion: null, created_at: creado },
    { id: 2, usuario_id: 41, directorio_nombre: 'Sucursal Sur', directorio_url_base: 'https://sur.redesdelvalle.gt', directorio_version_argos: '1.49.1', directorio_contrato: '1.1.0', empresas: [{ id: 1, nombre: 'ArgosNet', es_demo: false }], nivel_maximo: 'resultado', limite_por_minuto: 120, credencial: '***', secreto_firma: '***', revocada_en: null, motivo_revocacion: null, created_at: '2026-11-18T16:00:00.000Z' },
    { id: 3, usuario_id: 42, directorio_nombre: 'Prueba de laboratorio', directorio_url_base: 'https://lab.redesdelvalle.gt', directorio_version_argos: '1.48.0', directorio_contrato: '1.0.0', empresas: [{ id: 2, nombre: 'Fibra del Sur', es_demo: false }], nivel_maximo: 'basica', limite_por_minuto: 600, credencial: '***', secreto_firma: '***', revocada_en: '2026-11-20T16:00:00.000Z', motivo_revocacion: 'directorio', created_at: '2026-11-02T16:00:00.000Z' },
    { id: 4, usuario_id: 43, directorio_nombre: 'Central (antes)', directorio_url_base: 'https://central.redesdelvalle.gt', directorio_version_argos: '1.47.0', directorio_contrato: '1.0.0', empresas: [{ id: 1, nombre: 'ArgosNet', es_demo: false }], nivel_maximo: 'servicios', limite_por_minuto: 600, credencial: '***', secreto_firma: '***', revocada_en: '2026-12-01T16:00:00.000Z', motivo_revocacion: 'dueno', created_at: '2026-10-20T16:00:00.000Z' },
]

export interface DirectorioFixtures {
    ajustes: Schema<'AjustesDirectorio'>
    conexiones: Conexion[]
    estados: typeof estadosDirectorio
    clientes: ClienteDirectorioFixture[]
    alcances: Record<string, Schema<'AlcanceDirectorio'>>
    credenciales: Schema<'CredencialDirectorio'>[]
    /** Búsquedas hechas (las pruebas comprueban que no se dispara una por tecla). */
    busquedas: number
}

export function directorioInicial(): DirectorioFixtures {
    return structuredClone({
        ajustes: ajustesDirectorio,
        conexiones: conexionesDirectorio(),
        estados: estadosDirectorio,
        clientes: clientesDirectorio,
        alcances: alcancesDirectorio,
        credenciales: credencialesDirectorio,
        busquedas: 0,
    })
}
