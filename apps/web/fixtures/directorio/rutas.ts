import type { Schema } from '@argosisp/contracts'
import type { ManejadorFixture, RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, normalizar, problema, problemaTipado, registrarAccion, sinSesion, usuariosPorToken, versionCambiada } from '../comun'

/**
 * Directorio de clientes en modo fixtures (A1, `start/routes/directorio.ts`): las mismas rutas, los
 * mismos códigos de error y los mismos recortes por nivel. Las rutas que llama otro Argos
 * (`servidor/*`, `conexion/*`) no se simulan: el panel nunca las llama.
 */

/** Como `permisosAlternos` de la API: basta uno de la lista. */
function conAlguno(permisos: readonly string[], manejador: ManejadorFixture): ManejadorFixture {
    return (solicitud) => {
        const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
        if (!usuario) {
            return sinSesion()
        }
        if (!permisos.some(p => usuario.permisos.includes(p))) {
            return problema(403, 'Sin permiso', `Falta el permiso ${permisos[0]}.`)
        }
        return manejador(solicitud)
    }
}

const capacidadNoDisponible = (): RespuestaFixture => problemaTipado(422, 'capacidad_no_disponible', 'Directorio no disponible', 'Este Argos no tiene encendido el directorio de clientes (capacidades.directorio_clientes = false)')

/** Conexiones vivas (sin dar de baja). */
function vivas(): Schema<'ConexionDirectorio'>[] {
    return bd.directorio.conexiones.filter(c => !c.dado_de_baja_en)
}

/**
 * Los servidores del alcance de la persona de los fixtures (como en el tablero: Norte, Sur, Oriente y
 * Altiplano). Costa, Petén y Occidente están conectados pero fuera de su alcance.
 */
const ALCANCE_FIXTURE = [1, 2, 3, 4]

function delAlcance(): Schema<'ConexionDirectorio'>[] {
    return vivas().filter(c => ALCANCE_FIXTURE.includes(c.id) || !bd.directorio.estados[c.id])
}

type EstadoConsulta = { estado: Schema<'PruebaConexionDirectorio'>['estado'], motivo: Schema<'PruebaConexionDirectorio'>['motivo'] }

/**
 * Estado de una conexión al consultarla: lo guardado (`sin_acceso`) manda; Oriente responde al
 * reintentar. Cada intento real reemplaza su `ultimo_estado`, como `core.directorio_servidores_estado`
 * de la API; con el circuito abierto (`en_pausa`) no se llama al dueño y no cambia.
 */
function consultar(conexion: Schema<'ConexionDirectorio'>, origen: Schema<'UltimoEstadoConexionDirectorio'>['origen']): EstadoConsulta {
    let resultado: EstadoConsulta
    if (conexion.sin_acceso_motivo) {
        resultado = { estado: 'sin_acceso', motivo: conexion.sin_acceso_motivo }
    }
    else {
        resultado = bd.directorio.estados[conexion.id] ?? { estado: 'ok' as const, motivo: null }
        if (resultado.estado === 'sin_respuesta') {
            // La siguiente consulta responde (para probar «Reintentar los que faltan»).
            bd.directorio.estados[conexion.id] = { estado: 'ok', motivo: null }
        }
    }
    registrarIntento(conexion, resultado, origen)
    return resultado
}

function registrarIntento(conexion: Schema<'ConexionDirectorio'>, { estado, motivo }: EstadoConsulta, origen: Schema<'UltimoEstadoConexionDirectorio'>['origen']) {
    if (estado === 'en_pausa') {
        return
    }
    const cuando = ahora()
    const anterior = conexion.ultimo_estado ?? null
    const fallo = estado === 'sin_respuesta'
    conexion.ultimo_estado = {
        estado: conexion.sin_acceso_motivo ? 'sin_acceso' : conexion.incompatible_desde ? 'incompatible' : estado,
        resultado: estado,
        motivo,
        problema: null,
        origen,
        contrato_directorio: conexion.contrato_directorio,
        ultimo_intento_en: cuando,
        ultimo_exito_en: estado === 'ok' ? cuando : anterior?.ultimo_exito_en ?? null,
        circuito: 'cerrado',
        fallos_seguidos: fallo ? (anterior?.fallos_seguidos ?? 0) + 1 : 0,
        pausa_hasta: null,
    }
}

const NIVELES = ['resultado', 'basica', 'servicios'] as const

function menor(a: (typeof NIVELES)[number], b: (typeof NIVELES)[number]): (typeof NIVELES)[number] {
    return NIVELES.indexOf(a) <= NIVELES.indexOf(b) ? a : b
}

/** Coincide por teléfono exacto, código exacto o nombre que contiene q (sin tildes); nunca por NIT. */
function coincidencia(cliente: Schema<'FichaDirectorio'>['cliente'], q: string): Schema<'FilaDirectorio'>['coincidencia'] | null {
    const digitos = q.replace(/\D/g, '')
    const telefonos = [cliente.telefono, cliente.movil].filter((t): t is string => !!t).map(t => t.replace(/\D/g, ''))
    if (digitos.length >= 8 && telefonos.some(t => t.endsWith(digitos))) {
        return 'telefono'
    }
    if (normalizar(cliente.codigo) === normalizar(q)) {
        return 'codigo'
    }
    return normalizar(cliente.nombre).includes(normalizar(q)) ? 'nombre' : null
}

function fila(c: (typeof bd.directorio.clientes)[number], conexion: Schema<'ConexionDirectorio'>, coincide: Schema<'FilaDirectorio'>['coincidencia']): Schema<'FilaDirectorio'> {
    const telefono = (c.cliente.movil ?? c.cliente.telefono)?.replace(/\D/g, '') ?? null
    return {
        servidor_id: conexion.id,
        servidor_uid: conexion.servidor_uid ?? '',
        empresa: c.empresa,
        cliente_id: c.cliente.id,
        codigo: c.cliente.codigo,
        nombre: c.cliente.nombre,
        tipo: c.cliente.tipo,
        estado_general: c.cliente.estado_general as Schema<'FilaDirectorio'>['estado_general'],
        servicios_total: c.cliente.servicios_total,
        servicios_total_cliente: c.cliente.servicios_total_cliente,
        zona: c.cliente.zona,
        municipio: c.cliente.municipio,
        telefono_final: telefono ? telefono.slice(-4) : null,
        coincidencia: coincide,
        grupo: c.grupo,
        grupo_tipo: c.grupo ? 'misma_ficha' : null,
    }
}

function exigirEncendido(solicitud: SolicitudFixture, manejador: ManejadorFixture): RespuestaFixture | Promise<RespuestaFixture> {
    return bd.directorio.ajustes.activo ? manejador(solicitud) : capacidadNoDisponible()
}

export const rutasDirectorio: RutasFixture = {
    /** §16.4: 20 por servidor como mucho; un servidor que falla nunca hace fallar la búsqueda. */
    'POST /api/v1/directorio/buscar': conPermiso('directorio.buscar', solicitud => exigirEncendido(solicitud, () => {
        const cuerpo = cuerpoObjeto(solicitud)
        const q = typeof cuerpo.q === 'string' ? cuerpo.q.trim() : ''
        if (q.length < 3 || q.length > 100) {
            return datosInvalidos([{ field: 'q', message: 'Escribe de 3 a 100 caracteres', rule: 'length' }])
        }
        const pedidos = Array.isArray(cuerpo.servidores) ? cuerpo.servidores.filter((id): id is number => typeof id === 'number') : null
        const conexiones = delAlcance().filter(c => !pedidos || pedidos.includes(c.id))
        bd.directorio.busquedas++
        const data: Schema<'FilaDirectorio'>[] = []
        const servidores = conexiones.map((conexion) => {
            const { estado, motivo } = consultar(conexion, 'busqueda')
            const filas = estado === 'ok'
                ? bd.directorio.clientes.flatMap((c) => {
                        const coincide = c.servidor_id === conexion.id ? coincidencia(c.cliente, q) : null
                        return coincide ? [fila(c, conexion, coincide)] : []
                    })
                : []
            data.push(...filas.slice(0, 20))
            return { id: conexion.id, servidor_uid: conexion.servidor_uid, nombre: conexion.nombre, propio: conexion.propio, estado, motivo, resultados: estado === 'ok' ? Math.min(filas.length, 20) : null, truncado: filas.length > 20 }
        })
        registrarAccion(solicitud, 'directorio.buscar', { tipo: 'directorio', id: 1 }, { tipo_q: 'nombre', servidores: servidores.map(s => ({ id: s.id, estado: s.estado })) })
        return { status: 200, cuerpo: { data, servidores, completa: servidores.every(s => s.estado === 'ok') } satisfies Schema<'BusquedaDirectorio'> }
    })),

    /** §16.5: recorta al menor de lo que pide la persona y lo que da el servidor. */
    'POST /api/v1/directorio/clientes/leer': conPermiso('directorio.buscar', solicitud => exigirEncendido(solicitud, () => {
        const cuerpo = cuerpoObjeto(solicitud)
        const conexion = vivas().find(c => c.id === cuerpo.servidor_id)
        if (!conexion) {
            return datosInvalidos([{ field: 'servidor_id', message: 'Ese servidor no está en tu alcance', rule: 'servidor_no_disponible' }])
        }
        const nivel = cuerpo.nivel === 'servicios' ? 'servicios' : 'basica'
        if (menor(nivel, conexion.nivel_maximo) !== nivel) {
            return problemaTipado(403, 'nivel_no_permitido', 'Nivel no permitido', `${conexion.nombre} te deja ver hasta ${conexion.nivel_maximo}`)
        }
        const { estado } = consultar(conexion, 'lectura')
        if (estado !== 'ok') {
            return problemaTipado(503, 'servidor_no_disponible', 'Servidor no disponible', `${conexion.nombre} no respondió`)
        }
        const delCliente = bd.directorio.clientes.filter(c => c.servidor_id === conexion.id && c.cliente.id === cuerpo.cliente_id)
        if (!delCliente.length) {
            return problemaTipado(404, 'cliente_no_encontrado', 'Cliente no encontrado', 'El cliente no existe en ese servidor')
        }
        const encontrado = delCliente.find(c => c.empresa.id === cuerpo.empresa_id)
        if (!encontrado) {
            return problemaTipado(404, 'cliente_fuera_de_empresa', 'Cliente fuera de la empresa', 'El cliente ya no tiene presencia en esa empresa de ese servidor')
        }
        const ficha: Schema<'FichaDirectorio'> = {
            servidor_id: conexion.id,
            servidor_uid: conexion.servidor_uid ?? '',
            empresa: encontrado.empresa,
            nivel,
            cliente: encontrado.cliente,
            leido_en: ahora(),
            ...(nivel === 'servicios' ? { servicios: encontrado.servicios } : {}),
        }
        return { status: 200, cuerpo: ficha }
    })),

    'GET /api/v1/directorio/servidores': conPermiso('directorio.buscar', solicitud => exigirEncendido(solicitud, () => ({
        status: 200,
        cuerpo: {
            data: delAlcance().map(c => ({
                id: c.id,
                servidor_uid: c.servidor_uid,
                nombre: c.nombre,
                propio: c.propio,
                nivel_maximo: c.nivel_maximo,
                estado: c.ultimo_estado?.estado ?? (c.sin_acceso_motivo ? 'sin_acceso' as const : null),
            })),
        } satisfies Schema<'ServidoresDirectorio'>,
    }))),

    /** Campana: sin acceso (también `uid_cambiado`) o versión incompatible; vacío con el directorio apagado. */
    'GET /api/v1/directorio/avisos': conPermiso('directorio.conexiones', () => ({
        status: 200,
        cuerpo: {
            data: bd.directorio.ajustes.activo
                ? vivas().filter(c => !c.propio).flatMap((c): Schema<'AvisoDirectorio'>[] => {
                        if (c.sin_acceso_motivo) {
                            return [{ id: `directorio:${c.id}:sin_acceso:${c.sin_acceso_motivo}:${c.sin_acceso_desde ?? ''}`, servidor_id: c.id, servidor_nombre: c.nombre, estado: 'sin_acceso', motivo: c.sin_acceso_motivo, contrato_directorio: null, desde: c.sin_acceso_desde ?? c.created_at }]
                        }
                        if (c.incompatible_desde) {
                            return [{ id: `directorio:${c.id}:incompatible:version:${c.incompatible_desde}`, servidor_id: c.id, servidor_nombre: c.nombre, estado: 'incompatible', motivo: 'version', contrato_directorio: c.contrato_directorio, desde: c.incompatible_desde }]
                        }
                        return []
                    })
                : [],
        },
    })),

    'GET /api/v1/directorio/ajustes': conAlguno(['directorio.conexiones', 'directorio.exponer', 'directorio.alcance'], () => ({ status: 200, cuerpo: bd.directorio.ajustes })),

    'PUT /api/v1/directorio/ajustes': conPermiso('directorio.conexiones', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const ajustes = bd.directorio.ajustes
        if (cuerpo.version !== ajustes.version) {
            return versionCambiada()
        }
        if (cuerpo.nombre_servidor !== undefined && (typeof cuerpo.nombre_servidor !== 'string' || !cuerpo.nombre_servidor.trim())) {
            return datosInvalidos([{ field: 'nombre_servidor', message: 'Es obligatorio', rule: 'required' }])
        }
        for (const campo of ['activo', 'nombre_servidor', 'busquedas_persona_minuto', 'busquedas_persona_dia', 'lecturas_persona_minuto', 'busquedas_conector_minuto'] as const) {
            if (cuerpo[campo] !== undefined) {
                Object.assign(ajustes, { [campo]: cuerpo[campo] })
            }
        }
        const propio = bd.directorio.conexiones.find(c => c.propio)
        if (propio && typeof cuerpo.nombre_servidor === 'string') {
            propio.nombre = cuerpo.nombre_servidor.trim()
        }
        ajustes.version++
        registrarAccion(solicitud, 'directorio.cambiar_ajustes', { tipo: 'directorio', id: 1 }, cuerpo)
        return { status: 200, cuerpo: ajustes }
    }),

    'GET /api/v1/directorio/conexiones': conAlguno(['directorio.conexiones', 'directorio.alcance'], () => ({ status: 200, cuerpo: { data: bd.directorio.conexiones } })),

    /** Canje simulado por el código del enlace: `vencido`, `noexp`, `incomp`, `nodisp` y `dup` dan sus errores. */
    'POST /api/v1/directorio/conexiones': conPermiso('directorio.conexiones', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const enlace = typeof cuerpo.enlace === 'string' ? cuerpo.enlace.trim() : ''
        const partes = /^https?:\/\/([^/\s]+)(?:\/[^\s#]*)?\/conectar#(\S+)$/.exec(enlace)
        if (!partes) {
            return datosInvalidos([{ field: 'enlace', message: 'El enlace no tiene la forma https://<servidor>/conectar#<código>', rule: 'enlace' }])
        }
        const [, host = '', codigo = ''] = partes
        const errores: Record<string, RespuestaFixture> = {
            vencido: problemaTipado(422, 'codigo_no_valido', 'Código no válido', 'El servidor dueño rechazó el canje (410)'),
            noexp: problemaTipado(422, 'directorio_no_expuesto', 'No expuesto', 'El servidor dueño rechazó el canje (403)'),
            incomp: problemaTipado(422, 'contrato_incompatible', 'Contrato incompatible', 'El dueño habla el contrato 2.0.0'),
            nodisp: problemaTipado(422, 'servidor_no_disponible', 'Servidor no disponible', 'El servidor dueño no respondió a tiempo'),
            dup: problemaTipado(409, 'servidor_uid_duplicado', 'Servidor duplicado', 'Ese servidor_uid ya tiene otra conexión viva (¿dos máquinas con la misma base?)'),
        }
        const error = Object.entries(errores).find(([clave]) => codigo.startsWith(clave))?.[1]
        if (error) {
            return error
        }
        const nombre = typeof cuerpo.nombre === 'string' && cuerpo.nombre.trim() ? cuerpo.nombre.trim() : host.split('.')[0]?.replace(/^\w/, l => l.toUpperCase()) ?? host
        const nueva: Schema<'ConexionDirectorio'> = {
            id: siguienteId(bd.directorio.conexiones),
            propio: false,
            nombre,
            url_base: `https://${host}`,
            servidor_uid: crypto.randomUUID(),
            credencial: '***',
            secreto_firma: '***',
            version_argos: '1.49.1',
            contrato_directorio: '1.1.0',
            empresas: [{ id: 1, nombre: `${nombre} Net`, es_demo: false }],
            nivel_maximo: 'servicios',
            limite_por_minuto: 600,
            sin_acceso_motivo: null,
            sin_acceso_desde: null,
            incompatible_desde: null,
            uid_rechazado: null,
            dado_de_baja_en: null,
            version: 1,
            created_at: ahora(),
            ultimo_estado: null,
        }
        bd.directorio.conexiones.push(nueva)
        bd.directorio.estados[nueva.id] = { estado: 'ok', motivo: null }
        registrarAccion(solicitud, 'directorio.conectar_servidor', { tipo: 'directorio_servidor', id: nueva.id }, { enlace: '***', nombre })
        return { status: 201, cuerpo: nueva }
    }),

    /** «Probar» limpia el sin acceso si vuelve a responder, salvo `uid_cambiado`. */
    'POST /api/v1/directorio/conexiones/:id/probar': conPermiso('directorio.conexiones', (solicitud) => {
        const conexion = vivas().find(c => c.id === idDe(solicitud))
        if (!conexion) {
            return noEncontrado('la conexión')
        }
        const resultado = consultar(conexion, 'prueba')
        registrarAccion(solicitud, 'directorio.probar_servidor', { tipo: 'directorio_servidor', id: conexion.id }, resultado)
        return { status: 200, cuerpo: { ...resultado, servidor: conexion } satisfies Schema<'PruebaConexionDirectorio'> }
    }),

    'POST /api/v1/directorio/conexiones/:id/baja': conPermiso('directorio.conexiones', (solicitud) => {
        const conexion = vivas().find(c => c.id === idDe(solicitud) && !c.propio)
        if (!conexion) {
            return noEncontrado('la conexión')
        }
        conexion.dado_de_baja_en = ahora()
        conexion.credencial = null
        conexion.secreto_firma = null
        registrarAccion(solicitud, 'directorio.dar_baja_servidor', { tipo: 'directorio_servidor', id: conexion.id }, {})
        return { status: 200, cuerpo: conexion }
    }),

    'GET /api/v1/directorio/alcances/roles/:id': conPermiso('directorio.alcance', solicitud => verAlcance('rol', idDe(solicitud))),
    'GET /api/v1/directorio/alcances/usuarios/:id': conPermiso('directorio.alcance', solicitud => verAlcance('usuario', idDe(solicitud))),
    'PUT /api/v1/directorio/alcances/roles/:id': conPermiso('directorio.alcance', solicitud => fijarAlcance(solicitud, 'rol')),
    'PUT /api/v1/directorio/alcances/usuarios/:id': conPermiso('directorio.alcance', solicitud => fijarAlcance(solicitud, 'usuario')),

    'PUT /api/v1/directorio/exposicion': conPermiso('directorio.exponer', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const ajustes = bd.directorio.ajustes
        if (cuerpo.version !== ajustes.version) {
            return versionCambiada()
        }
        ajustes.expone = cuerpo.expone === true
        ajustes.version++
        registrarAccion(solicitud, 'directorio.cambiar_exposicion', { tipo: 'directorio', id: 1 }, { expone: ajustes.expone })
        return { status: 200, cuerpo: ajustes }
    }),

    'POST /api/v1/directorio/exposicion/codigos': conPermiso('directorio.exponer', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        if (!bd.directorio.ajustes.expone) {
            return problemaTipado(403, 'directorio_no_expuesto', 'No expuesto', 'Este servidor no comparte su directorio')
        }
        const empresas = Array.isArray(cuerpo.empresas) ? cuerpo.empresas.filter((id): id is number => typeof id === 'number') : []
        if (!empresas.length) {
            return datosInvalidos([{ field: 'empresas', message: 'Elige al menos una empresa', rule: 'minLength' }])
        }
        if (!NIVELES.includes(cuerpo.nivel_maximo as (typeof NIVELES)[number])) {
            return datosInvalidos([{ field: 'nivel_maximo', message: 'Elige hasta qué nivel', rule: 'enum' }])
        }
        const azar = Array.from(crypto.getRandomValues(new Uint8Array(24)), n => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 56]).join('')
        registrarAccion(solicitud, 'directorio.generar_codigo', { tipo: 'directorio', id: 1 }, { empresas, nivel_maximo: cuerpo.nivel_maximo, limite_por_minuto: cuerpo.limite_por_minuto ?? 600 })
        return { status: 201, cuerpo: { enlace: `https://norte.redesdelvalle.gt/conectar#dk_${azar}`, vence_en: new Date(Date.now() + 15 * 60_000).toISOString() } satisfies Schema<'CodigoDirectorio'> }
    }),

    'GET /api/v1/directorio/exposicion/credenciales': conPermiso('directorio.exponer', () => ({ status: 200, cuerpo: { data: bd.directorio.credenciales } })),

    'POST /api/v1/directorio/exposicion/credenciales/:id/revocar': conPermiso('directorio.exponer', (solicitud) => {
        const credencial = bd.directorio.credenciales.find(c => c.id === idDe(solicitud))
        if (!credencial) {
            return noEncontrado('la credencial')
        }
        if (!credencial.revocada_en) {
            credencial.revocada_en = ahora()
            credencial.motivo_revocacion = 'dueno'
        }
        registrarAccion(solicitud, 'directorio.revocar_credencial', { tipo: 'directorio_credencial', id: credencial.id }, {})
        return { status: 204 }
    }),
}

function verAlcance(sujeto: 'rol' | 'usuario', id: number | null): RespuestaFixture {
    if (!id) {
        return noEncontrado(sujeto === 'rol' ? 'el rol' : 'el usuario')
    }
    const guardado = bd.directorio.alcances[`${sujeto}:${id}`]
    const vacio: Schema<'AlcanceDirectorio'> = { sujeto_tipo: sujeto, sujeto_id: id, excluir_propio: sujeto === 'rol' ? false : null, pares: [], version: 0 }
    return { status: 200, cuerpo: guardado ?? vacio }
}

function fijarAlcance(solicitud: SolicitudFixture, sujeto: 'rol' | 'usuario'): RespuestaFixture {
    const id = idDe(solicitud)
    if (!id) {
        return noEncontrado(sujeto === 'rol' ? 'el rol' : 'el usuario')
    }
    const clave = `${sujeto}:${id}`
    const actual = bd.directorio.alcances[clave]
    const cuerpo = cuerpoObjeto(solicitud)
    if ((actual?.version ?? 0) !== cuerpo.version) {
        return versionCambiada()
    }
    const pares = Array.isArray(cuerpo.pares) ? cuerpo.pares as Schema<'AlcanceDirectorio'>['pares'] : []
    if (sujeto === 'rol' && pares.some(p => p.nivel === 'ninguno')) {
        return datosInvalidos([{ field: 'pares', message: '`ninguno` solo en un usuario', rule: 'nivel' }])
    }
    const siguiente: Schema<'AlcanceDirectorio'> = {
        sujeto_tipo: sujeto,
        sujeto_id: id,
        excluir_propio: typeof cuerpo.excluir_propio === 'boolean' ? cuerpo.excluir_propio : (sujeto === 'rol' ? false : null),
        pares,
        version: (actual?.version ?? 0) + 1,
    }
    bd.directorio.alcances[clave] = siguiente
    registrarAccion(solicitud, 'directorio.fijar_alcance', { tipo: sujeto, id }, { excluir_propio: siguiente.excluir_propio, pares: pares.length })
    return { status: 200, cuerpo: siguiente }
}
