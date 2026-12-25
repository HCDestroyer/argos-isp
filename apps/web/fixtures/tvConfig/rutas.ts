import type { Schema } from '@argosisp/contracts'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, paginar, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'
import { empresaRequerida } from '../operacionPm/comun'
import { vistaAcs } from '../operacionPm/equipos'
import { conectorNodoVacio, serviciosCableDe } from './datos'
import { reintentarEnvioDeServicio } from '../servicios/iptv'

/**
 * «Configuración de TV» en modo fixtures: como `integraciones/nodo` (A6), `GET/PUT /empresas/:id/iptv`
 * (A1), `POST /planes/:id/sincronizar-nodo` (A1) y el cable por modelo del ACS (A6). Los secretos nunca
 * salen: `***` en la vista y una sola vez el secreto de entrada nuevo o el token `atk_`.
 */
type ConectorNodo = Schema<'ConectorNodo'>

function vistaNodo(empresaId: number): ConectorNodo {
    const guardado = bd.tv.nodo[empresaId] ?? conectorNodoVacio(empresaId)
    const url = guardado.vista.url_base
    // Comparten: las otras empresas con la misma URL (las que ve el usuario y el total).
    const otras = url ? Object.values(bd.tv.nodo).filter(c => c.vista.empresa_id !== empresaId && c.vista.url_base === url) : []
    const propios = bd.tv.envios.filter(e => e.empresa_id === empresaId)
    return {
        ...guardado.vista,
        comparten: otras.map(c => ({ empresa_id: c.vista.empresa_id, nombre: bd.empresas.find(e => e.id === c.vista.empresa_id)?.nombre_comercial ?? `Empresa ${c.vista.empresa_id}` })),
        comparten_total: otras.length,
        envios: {
            pendientes: propios.filter(e => e.estado === 'pendiente').length,
            rechazados: propios.filter(e => e.estado === 'rechazado').length,
            fallidos: propios.filter(e => e.estado === 'fallido').length,
        },
    }
}

function texto(valor: unknown): string | null {
    return typeof valor === 'string' && valor.trim() ? valor.trim() : null
}

/** El conector apagado o sin URL: las lecturas a Nodo responden 503 como la API. */
function nodoNoConfigurado(empresaId: number): RespuestaFixture | null {
    const c = bd.tv.nodo[empresaId]
    return c?.vista.activo && c.vista.url_base ? null : problemaTipado(503, 'nodo_no_configurado', 'Nodo no está configurado', 'Enciende el conector con Nodo y escribe su URL')
}

function acsNoOperativo(empresaId: number): RespuestaFixture | null {
    return vistaAcs(empresaId).operativo ? null : problemaTipado(409, 'acs_no_operativo', 'El ACS no está operativo', 'Configura, enciende y prueba el ACS antes de usarlo')
}

const TIPOS_VALOR = ['xsd:boolean', 'xsd:unsignedInt', 'xsd:int', 'xsd:string'] as const
const RUTA_TR069 = /^(InternetGatewayDevice|Device)(\.[A-Za-z0-9_-]+)+$/

/** Validador de `POST/PUT …/modelos-catv` y `GuardarModeloCatvAcs` (A6). */
function datosModelo(cuerpo: Record<string, unknown>): { ok: true, datos: Pick<Schema<'ModeloCatvAcs'>, 'modelo' | 'ruta' | 'valor_encendido' | 'valor_apagado' | 'tipo_valor' | 'nota'> } | { ok: false, falla: RespuestaFixture } {
    const modelo = texto(cuerpo.modelo)
    const ruta = texto(cuerpo.ruta)
    const encendido = texto(cuerpo.valor_encendido)
    const apagado = texto(cuerpo.valor_apagado)
    const tipo = TIPOS_VALOR.find(t => t === cuerpo.tipo_valor)
    const errores = [
        ...(modelo ? [] : [{ field: 'modelo', rule: 'required', message: 'Escribe el modelo' }]),
        ...(ruta && RUTA_TR069.test(ruta) ? [] : [{ field: 'ruta', rule: 'ruta_tr069', message: 'Debe ser un parámetro que empiece con InternetGatewayDevice. o Device., sin comodines' }]),
        ...(encendido ? [] : [{ field: 'valor_encendido', rule: 'required', message: 'Escribe el valor de encendido' }]),
        ...(apagado ? [] : [{ field: 'valor_apagado', rule: 'required', message: 'Escribe el valor de apagado' }]),
        ...(encendido && apagado && encendido === apagado ? [{ field: 'valor_apagado', rule: 'distinto', message: 'El valor de apagado debe ser distinto del de encendido' }] : []),
        ...(tipo ? [] : [{ field: 'tipo_valor', rule: 'enum', message: 'Elige el tipo' }]),
    ]
    if (errores.length || !modelo || !ruta || !encendido || !apagado || !tipo) {
        return { ok: false, falla: datosInvalidos(errores) }
    }
    return { ok: true, datos: { modelo, ruta, valor_encendido: encendido, valor_apagado: apagado, tipo_valor: tipo, nota: texto(cuerpo.nota) } }
}

function vistaModelo(m: Schema<'ModeloCatvAcs'>): Schema<'ModeloCatvAcs'> {
    return { ...m, servicios_cable: serviciosCableDe(bd.tv, m.modelo) }
}

/** La prueba de la fixture: una ruta con «X_HW_CATV.Enable» o «X_ZTE» responde; las demás no existen. */
function probarRuta(datos: { modelo: string, ruta: string, valor_encendido: string, valor_apagado: string }, servicioId: number | null): Schema<'PruebaRutaCatv'> | RespuestaFixture {
    if (servicioId !== null) {
        const servicios = bd.tv.serviciosPorModelo[datos.modelo.trim().toLowerCase()] ?? []
        if (!servicios.includes(servicioId)) {
            return problemaTipado(422, 'equipo_sin_acs', 'El equipo no está en el ACS', `El servicio ${servicioId} no tiene una ONU de este modelo en el ACS`)
        }
    }
    const existe = /X_HW_CATV\.Enable$|X_ZTE-COM_CATV\.Enable$/.test(datos.ruta)
    return existe
        ? { ok: true, dispositivo: `onu-${datos.modelo}`, valor: datos.valor_encendido, estado: 'encendido', escribible: true, en_vivo: servicioId !== null, error: null, clase_producto: datos.modelo }
        : { ok: false, dispositivo: `onu-${datos.modelo}`, valor: null, estado: null, escribible: null, en_vivo: servicioId !== null, error: 'el parámetro no existe en este equipo', clase_producto: datos.modelo }
}

function esRespuesta(valor: Schema<'PruebaRutaCatv'> | RespuestaFixture): valor is RespuestaFixture {
    return 'status' in valor && 'cuerpo' in valor
}

function ajustesIptv(empresaId: number): Schema<'AjustesIptvEmpresa'> {
    return bd.tv.iptvEmpresas[empresaId] ?? { empresa_id: empresaId, entrega_credenciales: 'ninguno', version: 0, actualizado_por: null, actualizado_en: null }
}

function usuarioDe(solicitud: SolicitudFixture): { id: number, nombre: string } | null {
    const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
    return usuario ? { id: usuario.id, nombre: usuario.nombre } : null
}

export const rutasTvConfig: RutasFixture = {
    'GET /api/v1/integraciones/nodo': conPermiso('nodo.ver', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        return empresa.ok ? { status: 200, cuerpo: vistaNodo(empresa.id) } : empresa.falla
    }),

    'PUT /api/v1/integraciones/nodo': conPermiso('nodo.configurar', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const actual = bd.tv.nodo[empresa.id] ?? conectorNodoVacio(empresa.id)
        if (cuerpo.version !== actual.vista.version) {
            return problemaTipado(409, 'conflicto_version', 'Conflicto de versión', 'Otra persona cambió el conector mientras lo editabas. Recarga para ver sus cambios.')
        }
        const url = 'url_base' in cuerpo ? texto(cuerpo.url_base) : actual.vista.url_base
        if (url && !/^https:\/\/[^\s/]+/.test(url)) {
            return datosInvalidos([{ field: 'url_base', rule: 'url', message: 'Debe empezar con https://' }])
        }
        const campos = Object.keys(cuerpo).filter(c => c !== 'version')
        const nuevoSecreto = cuerpo.regenerar_secreto_entrada === true ? `nse_${Math.random().toString(36).slice(2, 14)}` : null
        const token = 'token' in cuerpo ? texto(cuerpo.token) : actual.token
        const secretoSalida = 'secreto_salida' in cuerpo ? texto(cuerpo.secreto_salida) : actual.secretoSalida
        const secretoEntrada = nuevoSecreto ?? actual.secretoEntrada
        const activo = typeof cuerpo.activo === 'boolean' ? cuerpo.activo : actual.vista.activo
        // Cambiar la URL o una credencial borra la última prueba (hay que volver a probar).
        const borraPrueba = campos.some(c => c === 'url_base' || c === 'token' || c === 'secreto_salida')
        bd.tv.nodo[empresa.id] = {
            vista: {
                ...actual.vista,
                activo,
                url_base: url,
                token: token ? '***' : null,
                secreto_salida: secretoSalida ? '***' : null,
                secreto_entrada: secretoEntrada ? '***' : null,
                ...(borraPrueba ? { probado_en: null, prueba_ok: null, prueba_error: null, prueba_latencia_ms: null } : {}),
                operativo: activo && Boolean(url) && !borraPrueba && actual.vista.prueba_ok === true,
                version: actual.vista.version + 1,
            },
            token,
            secretoSalida,
            secretoEntrada,
        }
        registrarAccion(solicitud, 'nodo.configurar', { tipo: 'empresa', id: empresa.id }, { campos })
        const guardado: Schema<'ConectorNodoGuardado'> = { ...vistaNodo(empresa.id), secreto_entrada_nuevo: nuevoSecreto }
        return { status: 200, cuerpo: guardado }
    }),

    'POST /api/v1/integraciones/nodo/probar': conPermiso('nodo.probar', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        const actual = bd.tv.nodo[empresa.id]
        if (!actual?.vista.url_base) {
            return problemaTipado(503, 'nodo_no_configurado', 'Nodo no está configurado', 'Escribe la URL de Nodo antes de probar')
        }
        const ok = Boolean(actual.token)
        actual.vista = { ...actual.vista, probado_en: ahora(), prueba_ok: ok, prueba_error: ok ? null : 'Nodo respondió 401: falta el token', prueba_latencia_ms: ok ? 180 : null, operativo: ok && actual.vista.activo }
        registrarAccion(solicitud, 'nodo.probar', { tipo: 'empresa', id: empresa.id }, {})
        const prueba: Schema<'PruebaNodo'> = { ok, latencia_ms: actual.vista.prueba_latencia_ms, error: actual.vista.prueba_error, grupos_canales: ok ? bd.tv.grupos.length : null, config: vistaNodo(empresa.id) }
        return { status: 200, cuerpo: prueba }
    }),

    'GET /api/v1/integraciones/nodo/envios': conPermiso('nodo.ver', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        // `?estado=rechazado,fallido` o repetido (◆3).
        const estados = solicitud.query.getAll('estado').flatMap(e => e.split(',')).filter(Boolean)
        const servicio = Number(solicitud.query.get('servicio_id')) || null
        const plan = Number(solicitud.query.get('plan_id')) || null
        const filas = bd.tv.envios
            .filter(e => e.empresa_id === empresa.id)
            .filter(e => !estados.length || estados.includes(e.estado))
            .filter(e => servicio === null || e.servicio_id === servicio)
            .filter(e => plan === null || e.plan_id === plan)
            .sort((a, b) => b.id - a.id)
        return { status: 200, cuerpo: paginar(filas, solicitud) }
    }),

    'POST /api/v1/integraciones/nodo/envios/:id/reintentar': conPermiso('nodo.reintentar_envio', conIdempotencia((solicitud) => {
        const envio = bd.tv.envios.find(e => e.id === idDe(solicitud))
        if (!envio) {
            // El envío de un servicio de la ficha del cliente (`servicio.nodo.envio_id`).
            return reintentarEnvioDeServicio(solicitud)
        }
        if (!envio.reintentable) {
            return problemaTipado(409, 'envio_no_reintentable', 'No se puede reintentar', 'Solo se reintentan las llamadas rechazadas o que Nodo no respondió')
        }
        Object.assign(envio, { estado: 'pendiente', reintentable: false, reintentos_manuales: envio.reintentos_manuales + 1, webhook_id: `wh-${envio.id}-${envio.reintentos_manuales + 1}`, proximo_intento_en: ahora() })
        // El servicio que muestra ese envío en la ficha del cliente queda «Enviando a Nodo».
        for (const servicio of bd.servicios.filter(s => s.nodo?.envio_id === envio.id)) {
            servicio.nodo = { ...servicio.nodo!, estado: 'pendiente', intentos: 0, proximo_intento_en: envio.proximo_intento_en, code: null, detail: null, actualizado_en: ahora() }
        }
        registrarAccion(solicitud, 'nodo.reintentar_envio', { tipo: 'nodo_envio', id: envio.id }, {})
        return { status: 200, cuerpo: envio }
    })),

    'GET /api/v1/integraciones/nodo/grupos-canales': conPermiso('nodo.ver', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        const apagado = nodoNoConfigurado(empresa.id)
        if (apagado) {
            return apagado
        }
        if (bd.tv.gruposFallan) {
            return problemaTipado(502, 'nodo_no_disponible', 'Nodo no respondió', 'No se pudo leer el catálogo de grupos de canales')
        }
        return { status: 200, cuerpo: { data: bd.tv.grupos } }
    }),

    'POST /api/v1/integraciones/nodo/conciliar': conPermiso('nodo.conciliar', conIdempotencia((solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        const apagado = nodoNoConfigurado(empresa.id)
        if (apagado) {
            return apagado
        }
        if (bd.tv.conciliaciones.some(c => c.empresa_id === empresa.id && c.estado === 'en_curso')) {
            return problemaTipado(409, 'conciliacion_en_curso', 'Ya hay una conciliación corriendo', 'Espera a que termine la que está en curso')
        }
        const momento = ahora()
        const corrida: Schema<'ConciliacionNodo'> = {
            id: siguienteId(bd.tv.conciliaciones),
            empresa_id: empresa.id,
            origen: 'manual',
            estado: 'completa',
            revisados: 412,
            iguales: 410,
            reenviados: 2,
            creados: 0,
            en_cola: 0,
            contrasena_en_nodo: 0,
            fallidos: 0,
            solo_en_nodo: 0,
            ejemplos: [],
            lotes: 5,
            total: 412,
            lotes_total: 5,
            error: null,
            usuario_id: usuarioDe(solicitud)?.id ?? null,
            iniciada_en: momento,
            terminada_en: momento,
        }
        bd.tv.conciliaciones.push(corrida)
        registrarAccion(solicitud, 'nodo.conciliar', { tipo: 'empresa', id: empresa.id }, { origen: 'manual' })
        return { status: 200, cuerpo: corrida }
    })),

    'GET /api/v1/integraciones/nodo/conciliaciones': (solicitud) => {
        const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
        if (usuario && !usuario.permisos.includes('nodo.ver') && !usuario.permisos.includes('nodo.conciliar')) {
            return problemaTipado(403, 'sin_permiso', 'Sin permiso', 'Falta el permiso nodo.ver o nodo.conciliar.')
        }
        return conPermiso(usuario?.permisos.includes('nodo.ver') ? 'nodo.ver' : 'nodo.conciliar', (s) => {
            const empresa = empresaRequerida(s)
            if (!empresa.ok) {
                return empresa.falla
            }
            const filas = bd.tv.conciliaciones.filter(c => c.empresa_id === empresa.id).sort((a, b) => b.id - a.id)
            return { status: 200, cuerpo: paginar(filas, s, 20) }
        })(solicitud)
    },

    'GET /api/v1/integraciones/nodo/tokens': conPermiso('nodo.ver', () => ({ status: 200, cuerpo: [...bd.tv.tokens].sort((a, b) => b.id - a.id) })),

    'POST /api/v1/integraciones/nodo/tokens': conPermiso('nodo.generar_token', (solicitud) => {
        const nombre = texto(cuerpoObjeto(solicitud).nombre) ?? 'Nodo IPTV'
        const datos: Schema<'TokenApi'> = { id: siguienteId(bd.tv.tokens), usuario_id: bd.tv.usuarioNodoId, nombre, alcances: { permisos: ['iptv.ver', 'iptv.reportar', 'iptv.solicitar'] }, ultimo_uso: null, vence_en: null, revocado_en: null, created_at: ahora() }
        bd.tv.tokens.push(datos)
        registrarAccion(solicitud, 'nodo.generar_token', { tipo: 'token', id: datos.id }, { nombre })
        const creado: Schema<'TokenHorusCreado'> = { token: `atk_${Math.random().toString(36).slice(2, 18)}`, datos, usuario_id: bd.tv.usuarioNodoId }
        return { status: 201, cuerpo: creado }
    }),

    'POST /api/v1/integraciones/nodo/tokens/:id/revocar': conPermiso('nodo.revocar_token', (solicitud) => {
        const token = bd.tv.tokens.find(t => t.id === idDe(solicitud))
        if (!token) {
            return noEncontrado('el token')
        }
        const motivo = texto(cuerpoObjeto(solicitud).motivo)
        if (!motivo || motivo.length < 5 || motivo.length > 500) {
            return datosInvalidos([{ field: 'motivo', rule: 'minLength', message: 'Escribe el motivo (5 a 500 caracteres)' }])
        }
        token.revocado_en = token.revocado_en ?? ahora()
        registrarAccion(solicitud, 'nodo.revocar_token', { tipo: 'token', id: token.id }, { motivo })
        return { status: 200, cuerpo: token }
    }),

    'GET /api/v1/empresas/:id/iptv': conPermiso('empresas.ver', (solicitud) => {
        const id = idDe(solicitud)
        return bd.empresas.some(e => e.id === id) ? { status: 200, cuerpo: ajustesIptv(id!) } : noEncontrado('la empresa')
    }),

    'PUT /api/v1/empresas/:id/iptv': conPermiso('empresas.configurar_iptv', conIdempotencia((solicitud) => {
        const id = idDe(solicitud)
        if (!bd.empresas.some(e => e.id === id)) {
            return noEncontrado('la empresa')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const actual = ajustesIptv(id!)
        if (cuerpo.version !== actual.version) {
            return problemaTipado(409, 'conflicto_version', 'Conflicto de versión', 'Otra persona cambió la entrega de la clave. Recarga para ver su cambio.')
        }
        const entrega = (['ninguno', 'iris', 'argos'] as const).find(v => v === cuerpo.entrega_credenciales)
        if (!entrega) {
            return datosInvalidos([{ field: 'entrega_credenciales', rule: 'enum', message: 'Elige en persona, por Iris o por Argos' }])
        }
        bd.tv.iptvEmpresas[id!] = { empresa_id: id!, entrega_credenciales: entrega, version: actual.version + 1, actualizado_por: usuarioDe(solicitud), actualizado_en: ahora() }
        registrarAccion(solicitud, 'empresas.configurar_iptv', { tipo: 'empresa', id: id! }, { entrega_credenciales: entrega })
        return { status: 200, cuerpo: bd.tv.iptvEmpresas[id!] }
    })),

    'POST /api/v1/planes/:id/sincronizar-nodo': conPermiso('planes.sincronizar_nodo', conIdempotencia((solicitud) => {
        const plan = bd.planes.find(p => p.id === idDe(solicitud))
        if (!plan) {
            return noEncontrado('el plan')
        }
        if (!(plan.componentes ?? []).includes('iptv')) {
            return problemaTipado(422, 'plan_sin_iptv', 'El plan no tiene IPTV', 'Solo los planes con IPTV se mandan a Nodo')
        }
        const empresa = empresaRequerida(solicitud)
        const encolado = empresa.ok && nodoNoConfigurado(empresa.id) === null
        if (encolado) {
            const envioId = siguienteId(bd.tv.envios)
            bd.tv.envios.push({ id: envioId, empresa_id: empresa.id, operacion: 'paquete_guardar', metodo: 'PUT', ruta: `/integracion/paquetes/${plan.id}`, servicio_id: null, plan_id: plan.id, estado: 'pendiente', webhook_id: `wh-${envioId}`, intentos: 0, reintentable: false, created_at: ahora(), plan_nombre: plan.nombre, servicio_codigo: null, servicio_nombre: null, cliente_id: null, cliente_nombre: null, cuerpo: null, version: 1, proximo_intento_en: ahora(), ultimo_status: null, ultimo_codigo: null, ultimo_error: null, enviado_en: null, reintentos_manuales: 0 })
            plan.nodo = { estado: 'pendiente', envio_id: envioId, sincronizado: plan.nodo?.sincronizado ?? false, code: null, actualizado_en: ahora() }
        }
        registrarAccion(solicitud, 'planes.sincronizar_nodo', { tipo: 'plan', id: plan.id }, {})
        return { status: 200, cuerpo: { plan, encolado } }
    })),

    'GET /api/v1/integraciones/acs/modelos-catv': conPermiso('acs.ver', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        return { status: 200, cuerpo: { data: bd.tv.modelosCatv.filter(m => m.empresa_id === empresa.id).map(vistaModelo) } }
    }),

    'POST /api/v1/integraciones/acs/modelos-catv': conPermiso('acs.guardar_modelo_catv', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        const r = datosModelo(cuerpoObjeto(solicitud))
        if (!r.ok) {
            return r.falla
        }
        if (bd.tv.modelosCatv.some(m => m.empresa_id === empresa.id && m.modelo.toLowerCase() === r.datos.modelo.toLowerCase())) {
            return problemaTipado(409, 'modelo_catv_repetido', 'Modelo repetido', `El modelo ${r.datos.modelo} ya tiene su ruta de CATV en esta empresa`)
        }
        const modelo: Schema<'ModeloCatvAcs'> = { id: siguienteId(bd.tv.modelosCatv), empresa_id: empresa.id, ...r.datos, probado_en: null, prueba_ok: null, prueba_error: null, prueba_valor: null, version: 1 }
        bd.tv.modelosCatv.push(modelo)
        registrarAccion(solicitud, 'acs.guardar_modelo_catv', { tipo: 'modelo_catv', id: modelo.id }, r.datos)
        return { status: 201, cuerpo: vistaModelo(modelo) }
    }),

    'PUT /api/v1/integraciones/acs/modelos-catv/:id': conPermiso('acs.guardar_modelo_catv', (solicitud) => {
        const actual = bd.tv.modelosCatv.find(m => m.id === idDe(solicitud))
        if (!actual) {
            return noEncontrado('el modelo')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== actual.version) {
            return problemaTipado(409, 'conflicto_version', 'Conflicto de versión', 'Otra persona cambió este modelo. Recarga para ver sus cambios.')
        }
        const r = datosModelo(cuerpo)
        if (!r.ok) {
            return r.falla
        }
        if (bd.tv.modelosCatv.some(m => m.id !== actual.id && m.empresa_id === actual.empresa_id && m.modelo.toLowerCase() === r.datos.modelo.toLowerCase())) {
            return problemaTipado(409, 'modelo_catv_repetido', 'Modelo repetido', `El modelo ${r.datos.modelo} ya tiene su ruta de CATV en esta empresa`)
        }
        // Cambiar ruta, valores o tipo borra la última prueba.
        const cambiaPrueba = r.datos.ruta !== actual.ruta || r.datos.valor_encendido !== actual.valor_encendido || r.datos.valor_apagado !== actual.valor_apagado || r.datos.tipo_valor !== actual.tipo_valor
        Object.assign(actual, r.datos, { version: actual.version + 1 }, cambiaPrueba ? { probado_en: null, prueba_ok: null, prueba_error: null, prueba_valor: null } : {})
        registrarAccion(solicitud, 'acs.guardar_modelo_catv', { tipo: 'modelo_catv', id: actual.id }, r.datos)
        return { status: 200, cuerpo: vistaModelo(actual) }
    }),

    'DELETE /api/v1/integraciones/acs/modelos-catv/:id': conPermiso('acs.eliminar_modelo_catv', (solicitud) => {
        const indice = bd.tv.modelosCatv.findIndex(m => m.id === idDe(solicitud))
        const actual = bd.tv.modelosCatv[indice]
        if (!actual) {
            return noEncontrado('el modelo')
        }
        bd.tv.modelosCatv.splice(indice, 1)
        registrarAccion(solicitud, 'acs.eliminar_modelo_catv', { tipo: 'modelo_catv', id: actual.id }, { modelo: actual.modelo })
        return { status: 204, cuerpo: undefined }
    }),

    'POST /api/v1/integraciones/acs/modelos-catv/probar': conPermiso('acs.probar_modelo_catv', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const r = datosModelo(cuerpo)
        if (!r.ok) {
            return r.falla
        }
        const noOperativo = acsNoOperativo(empresa.id)
        if (noOperativo) {
            return noOperativo
        }
        const prueba = probarRuta(r.datos, typeof cuerpo.servicio_id === 'number' ? cuerpo.servicio_id : null)
        if (!esRespuesta(prueba)) {
            registrarAccion(solicitud, 'acs.probar_modelo_catv', { tipo: 'empresa', id: empresa.id }, { modelo: r.datos.modelo, guardada: false })
        }
        return esRespuesta(prueba) ? prueba : { status: 200, cuerpo: prueba }
    }),

    'POST /api/v1/integraciones/acs/modelos-catv/:id/probar': conPermiso('acs.probar_modelo_catv', (solicitud) => {
        const actual = bd.tv.modelosCatv.find(m => m.id === idDe(solicitud))
        if (!actual) {
            return noEncontrado('el modelo')
        }
        const noOperativo = acsNoOperativo(actual.empresa_id)
        if (noOperativo) {
            return noOperativo
        }
        const servicio = cuerpoObjeto(solicitud).servicio_id
        const prueba = probarRuta(actual, typeof servicio === 'number' ? servicio : null)
        if (esRespuesta(prueba)) {
            return prueba
        }
        Object.assign(actual, { probado_en: ahora(), prueba_ok: prueba.ok, prueba_error: prueba.error, prueba_valor: prueba.valor })
        registrarAccion(solicitud, 'acs.probar_modelo_catv', { tipo: 'modelo_catv', id: actual.id }, { servicio_id: servicio ?? null })
        const resultado: Schema<'PruebaModeloCatv'> = { ...prueba, modelo: vistaModelo(actual) }
        return { status: 200, cuerpo: resultado }
    }),

    'GET /api/v1/integraciones/acs/modelos-vistos': conPermiso('acs.ver', (solicitud) => {
        const empresa = empresaRequerida(solicitud)
        if (!empresa.ok) {
            return empresa.falla
        }
        const noOperativo = acsNoOperativo(empresa.id)
        if (noOperativo) {
            return noOperativo
        }
        const conRuta = new Set(bd.tv.modelosCatv.filter(m => m.empresa_id === empresa.id).map(m => m.modelo.toLowerCase()))
        const data = bd.tv.vistos.filter(v => !conRuta.has(v.modelo.toLowerCase()))
        return { status: 200, cuerpo: { data, leidos: bd.tv.vistos.reduce((suma, v) => suma + v.equipos, 0), truncado: false } }
    }),
}
