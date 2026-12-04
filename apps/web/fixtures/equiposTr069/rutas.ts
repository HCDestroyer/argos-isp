import type { Schema } from '@argosisp/contracts'
import type { RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd } from '../bd'
import { evaluarFibra, limitesDe } from '../limitesSenal/rutas'
import { conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, problemaTipado, registrarAccion } from '../comun'

/**
 * Tarjeta «Equipo» como la API de A6 (`contratos/equipos-olt-acs.md` §10, TR-069 de SmartOLT):
 * diagnóstico, equipos conectados y las acciones (Wi-Fi con 422 y 429, reiniciar, volver a aplicar,
 * restaurar y clave web). Un escenario por servicio para ver cada estado de los tableros
 * `Pend1203Equipo*`: el 1 con TR-069, el 2 fuera de línea, el 3 genérica, el 4 SmartOLT básico, el 5
 * por el ACS, el 6 con SmartOLT sin responder y el 7 inalámbrico (antena sin fuente de lectura). Los
 * demás, con TR-069. Los estados de la señal salen de los límites de la empresa (`limitesSenal`).
 */
export type EscenarioEquipo = 'tr069' | 'offline' | 'generica' | 'omci' | 'acs' | 'error' | 'antena'

const ESCENARIOS: Record<number, EscenarioEquipo> = { 1: 'tr069', 2: 'offline', 3: 'generica', 4: 'omci', 5: 'acs', 6: 'error', 7: 'antena' }

export function escenarioEquipo(servicioId: number): EscenarioEquipo {
    return ESCENARIOS[servicioId] ?? 'tr069'
}

/** Aprovisionamientos lanzados desde el panel: avanzan un paso por lectura, como el worker. */
const aprovisionamientos: Schema<'Aprovisionamiento'>[] = []

/** Cambios de Wi-Fi por servicio en la última hora (SmartOLT: 5 por ONU). */
const cambiosWifi: Record<number, number[]> = {}

function horaSmartolt(minutosAtras: number): string {
    // Hora de la cuenta de SmartOLT (Guatemala), sin zona, como la API.
    const fecha = new Date(Date.now() - minutosAtras * 60_000 - 6 * 3_600_000)
    return fecha.toISOString().slice(0, 19).replace('T', ' ')
}

export function capacidadesFixture(escenario: EscenarioEquipo): Schema<'CapacidadesOnu'> | undefined {
    if (escenario === 'acs') {
        return undefined
    }
    if (escenario === 'generica') {
        return { conocido: true, modelo: 'Generic ONU', generica: true, catv: null, wifi: null, tr069: null, pppoe: null, voip: null, puertos_ethernet: null, ssids_wifi: null, puertos_voip: null, capacidad: null }
    }
    if (escenario === 'omci') {
        return { conocido: true, modelo: 'ZTE F660', generica: false, catv: false, wifi: true, tr069: true, pppoe: true, voip: false, puertos_ethernet: 4, ssids_wifi: 1, puertos_voip: 0, capacidad: 'Bridging/Routing' }
    }
    return { conocido: true, modelo: 'Huawei EG8145V5', generica: false, catv: true, wifi: true, tr069: true, pppoe: true, voip: true, puertos_ethernet: 4, ssids_wifi: 2, puertos_voip: 1, capacidad: 'Bridging/Routing' }
}

/**
 * Señal de la ONU: sin `vivo` solo la recepción en la ONU y en la OLT; en vivo, también transmisión,
 * temperatura y CATV óptico (el 3, genérica, sin CATV). El 4 no logra leer en vivo (aviso de una por
 * minuto). El RF de CATV nunca viene.
 */
function senalFixture(e: EscenarioEquipo, vivo: boolean): Schema<'DiagnosticoTr069'>['senal'] {
    if (e === 'acs' || e === 'antena') {
        return null
    }
    const enVivo = vivo && e !== 'omci' && e !== 'offline'
    const niveles = {
        // Un solo valor de ejemplo en toda la tarjeta (tira, Señal y Problemas): −25.6 dBm, en aviso con B+.
        rx_onu_dbm: e === 'offline' ? null : -25.6,
        rx_olt_dbm: e === 'offline' ? null : -24.8,
        tx_dbm: enVivo ? 2.3 : null,
        temperatura_c: enVivo ? 48 : null,
        catv_rx_dbm: enVivo && e === 'tr069' ? -0.8 : null,
    }
    return {
        calidad: e === 'offline' ? null : 'Warning',
        ...niveles,
        ...evaluarFibra(niveles),
        lectura: enVivo ? 'vivo' : 'guardada',
        leido_en: new Date(Date.now() - (enVivo ? 10_000 : 12 * 60_000)).toISOString(),
        aviso: vivo && !enVivo ? (e === 'offline' ? 'La ONU está fuera de línea.' : 'SmartOLT permite una lectura por minuto en esta ONU: se muestra la guardada.') : null,
    }
}

/** La antena del cliente: hoy sin fuente de lectura, todo en null con el aviso (A6, §10.14). */
function diagnosticoAntena(servicioId: number): Schema<'DiagnosticoInalambrico'> {
    const l = limitesDe('inalambrico')
    return {
        servicio_id: servicioId,
        tecnologia: 'inalambrico',
        senal: {
            rssi_dbm: null,
            snr_db: null,
            ccq_pct: null,
            ruido_dbm: null,
            estados: { rssi: null, snr: null, ccq: null },
            limites: { tecnologia: l.tecnologia, perfil: l.perfil, origen: l.origen, valores: structuredClone(l.valores) },
            lectura: null,
            leido_en: null,
            aviso: 'Sin fuente de lectura para esta antena',
        },
        problemas: [],
        leido_en: new Date().toISOString(),
    }
}

function capacidadesDiagnostico(e: EscenarioEquipo): Schema<'DiagnosticoTr069'>['capacidades'] {
    if (e === 'generica') {
        return { wifi: null, bandas: [], puertos_lan: null, catv: null, telefono: null }
    }
    if (e === 'omci') {
        return { wifi: true, bandas: ['2.4'], puertos_lan: 4, catv: false, telefono: false }
    }
    if (e === 'acs') {
        return { wifi: true, bandas: ['2.4', '5'], puertos_lan: 4, catv: null, telefono: null }
    }
    return { wifi: true, bandas: ['2.4', '5'], puertos_lan: 4, catv: true, telefono: true }
}

function redes(escenario: EscenarioEquipo): Schema<'RedWifi'>[] {
    const base = escenario === 'acs' ? 'XOL_FAMILIA' : 'CASA_MENDEZ'
    return [
        { puerto: 'wifi_0/1', banda: '2.4', principal: true, habilitada: true, ssid: base, ssid_origen: 'onu', ssid_reportado: base, ssid_reportado_en: horaSmartolt(12), canal: escenario === 'acs' ? 11 : 6, ancho_canal: '20 MHz', seguridad: 'WPA2' },
        { puerto: 'wifi_0/5', banda: '5', principal: true, habilitada: true, ssid: `${base}_5G`, ssid_origen: 'onu', ssid_reportado: `${base}_5G`, ssid_reportado_en: horaSmartolt(12), canal: escenario === 'acs' ? 44 : 149, ancho_canal: escenario === 'acs' ? '40 MHz' : '80 MHz', seguridad: 'WPA2' },
    ]
}

function diagnostico(servicioId: number, vivo: boolean): Schema<'DiagnosticoTr069'> {
    const e = escenarioEquipo(servicioId)
    const instancia = { id: 1, nombre: 'SmartOLT Centro', tr069: e === 'tr069' || e === 'offline' || e === 'generica' }
    const onu = e === 'acs'
        ? null
        : {
                onu_external_id: `argos${servicioId}`,
                modelo: capacidadesFixture(e)?.modelo ?? null,
                generica: e === 'generica',
                estado: e === 'offline' ? 'LOS' : 'Online',
                senal: e === 'offline' ? null : 'Warning',
                tr069: e === 'omci' ? 'apagado' as const : 'activo' as const,
                perfil_tr069: e === 'omci' ? null : 'argos-tr069',
                wan: 'PPPoE',
            }
    const conWifi = e === 'tr069' || e === 'offline' || e === 'acs'
    const historial = e === 'acs'
        ? null
        : {
                porcentaje_en_linea: e === 'offline' ? 86 : e === 'omci' ? 98.7 : e === 'generica' ? 100 : 99.2,
                interrupciones: e === 'offline' ? 3 : e === 'omci' ? 2 : e === 'generica' ? 0 : 1,
                segundos: { online: 85_700, offline: 700 },
                periodos: e === 'generica'
                    ? [{ estado: 'Online', desde: horaSmartolt(1440), hasta: null, segundos: 86_400, causa: null }]
                    : [
                            { estado: 'Online', desde: horaSmartolt(1440), hasta: horaSmartolt(420), segundos: 61_200, causa: null },
                            { estado: e === 'offline' ? 'LOS' : 'Power fail', desde: horaSmartolt(420), hasta: horaSmartolt(411), segundos: 540, causa: e === 'offline' ? 'LOS' : 'Power fail' },
                            { estado: 'Online', desde: horaSmartolt(411), hasta: e === 'offline' ? horaSmartolt(95) : null, segundos: e === 'offline' ? 18_960 : 24_660, causa: null },
                            ...(e === 'offline' ? [{ estado: 'LOS', desde: horaSmartolt(95), hasta: null, segundos: 5_700, causa: 'LOS' }] : []),
                        ],
            }
    const problemas: Schema<'DiagnosticoTr069'>['problemas'] = {
        tr069: [{ codigo: 'senal_baja', severidad: 'aviso' as const, mensaje: 'Señal baja: −25.6 dBm en la última lectura (aviso de SmartOLT).' }],
        offline: [{ codigo: 'los', severidad: 'critico' as const, mensaje: 'Sin señal (LOS): la fibra no llega a la ONU. Cable cortado o desconectado.' }, { codigo: 'caidas', severidad: 'aviso' as const, mensaje: '3 caídas en 24 h: más de las que marcan un problema.' }],
        generica: [{ codigo: 'generica', severidad: 'aviso' as const, mensaje: 'ONU genérica: SmartOLT no reconoce el modelo y sus capacidades no se saben.' }],
        omci: [{ codigo: 'tr069_apagado', severidad: 'aviso' as const, mensaje: 'TR-069 apagado en esta ONU: actívalo en SmartOLT para ver y cambiar el Wi-Fi desde Argos.' }],
        acs: [],
        error: [],
        antena: [],
    }[e]
    return {
        servicio_id: servicioId,
        fuente: e === 'acs' ? 'acs' : e === 'omci' || e === 'generica' ? 'smartolt_omci' : 'smartolt_tr069',
        instancia: e === 'acs' ? null : instancia,
        capacidades: capacidadesDiagnostico(e),
        senal: senalFixture(e, vivo),
        url_smartolt: e === 'acs' ? null : `https://centro.smartolt.com/onu/view/argos${servicioId}`,
        onu,
        wifi: conWifi ? { lectura: vivo ? 'live' : 'cached', leido_en: horaSmartolt(vivo ? 0 : (e === 'offline' ? 210 : 12)), pendiente: false, aviso: null, redes: redes(e) } : null,
        historial,
        problemas,
        leido_en: new Date().toISOString(),
    }
}

function servicioDe(solicitud: SolicitudFixture): Schema<'Servicio'> | undefined {
    return bd.servicios.find(s => s.id === idDe(solicitud))
}

function noResponde(): ReturnType<typeof problemaTipado> {
    return problemaTipado(503, 'smartolt_no_responde', 'SmartOLT no responde', 'SmartOLT no respondió a tiempo')
}

function accion(nombre: 'reiniciar' | 'restaurar' | 'reaplicar', permiso: string) {
    return conPermiso(permiso, conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        const e = escenarioEquipo(servicio.id)
        if (e === 'acs') {
            return problemaTipado(409, 'equipo_sin_onu', 'Sin ONU', 'Este equipo no es una ONU de SmartOLT')
        }
        if (e === 'error') {
            return noResponde()
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (nombre === 'restaurar' && cuerpo.confirmar !== true) {
            return problemaTipado(422, 'confirmacion_requerida', 'Falta confirmar', 'Restaurar exige confirmar: true')
        }
        if (nombre === 'restaurar' && (typeof cuerpo.motivo !== 'string' || !cuerpo.motivo.trim())) {
            return datosInvalidos([{ field: 'motivo', message: 'Escribe el motivo' }])
        }
        registrarAccion(solicitud, `servicios.${nombre}_equipo`, { tipo: 'servicio', id: servicio.id }, nombre === 'restaurar' ? { motivo: cuerpo.motivo } : {})
        const r: Schema<'AccionEquipo'> = { accion: nombre, encolada: false, mensaje: null }
        return { status: 200, cuerpo: r }
    }))
}

export const rutasEquiposTr069: RutasFixture = {
    /** Como A6 (contrato Iris 0.9.0 §12.2): solo un servicio pendiente de instalación; 202 en proceso. */
    'POST /api/v1/servicios/:id/aprovisionar': conPermiso('servicios.aprovisionar', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        if (servicio.estado !== 'pendiente_instalacion') {
            return problemaTipado(409, 'servicio_no_pendiente', 'El servicio no está pendiente', 'Solo se aprovisiona un servicio pendiente de instalación')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const equipo = typeof cuerpo.equipo === 'object' && cuerpo.equipo !== null ? cuerpo.equipo as Record<string, unknown> : {}
        if (!equipo.serie && !equipo.mac && !equipo.unidad_id) {
            return datosInvalidos([{ field: 'equipo.serie', message: 'Escribe la serie, la MAC o elige un equipo de la bodega' }])
        }
        if (aprovisionamientos.some(a => a.servicio_id === servicio.id && a.estado === 'en_proceso')) {
            return problemaTipado(409, 'aprovisionamiento_en_curso', 'Aprovisionamiento en curso', 'Ya se está aprovisionando este servicio')
        }
        const a: Schema<'Aprovisionamiento'> = {
            aprovisionamiento_id: aprovisionamientos.length + 1,
            servicio_id: servicio.id,
            empresa_id: servicio.empresa_id,
            origen_tipo: 'argos_panel',
            origen_id: null,
            iniciado_por: 'argos',
            estado: 'en_proceso',
            pasos: (['ip', 'equipo', 'wifi', 'activacion'] as const).map(paso => ({ paso, estado: 'pendiente', en: null })),
            causa: null,
            actualizado_en: new Date().toISOString(),
        }
        aprovisionamientos.push(a)
        registrarAccion(solicitud, 'servicios.aprovisionar', { tipo: 'servicio', id: servicio.id }, { equipo })
        const aceptado: Schema<'AprovisionamientoAceptado'> = { aprovisionamiento_id: a.aprovisionamiento_id, estado: 'en_proceso' }
        return { status: 202, cuerpo: aceptado }
    })),

    'GET /api/v1/aprovisionamientos/:id': conPermiso('servicios.aprovisionar', (solicitud) => {
        const a = aprovisionamientos.find(x => x.aprovisionamiento_id === idDe(solicitud))
        if (!a) {
            return noEncontrado('el aprovisionamiento')
        }
        const siguiente = a.pasos?.find(p => p.estado === 'pendiente')
        if (siguiente) {
            siguiente.estado = 'hecho'
            siguiente.en = new Date().toISOString()
        }
        if (!a.pasos?.some(p => p.estado === 'pendiente') && a.estado === 'en_proceso') {
            a.estado = 'listo'
            const servicio = bd.servicios.find(s => s.id === a.servicio_id)
            if (servicio) {
                servicio.estado = 'activo'
            }
        }
        a.actualizado_en = new Date().toISOString()
        return { status: 200, cuerpo: structuredClone(a) }
    }),

    'GET /api/v1/servicios/:id/equipo/tr069': conPermiso('servicios.ver_equipo', (solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        if (escenarioEquipo(servicio.id) === 'error') {
            return noResponde()
        }
        if (escenarioEquipo(servicio.id) === 'antena') {
            return problemaTipado(409, 'equipo_sin_gestion', 'Sin equipo gestionado', 'Ni SmartOLT ni el ACS conocen el equipo de este servicio')
        }
        return { status: 200, cuerpo: diagnostico(servicio.id, solicitud.query.get('vivo') === 'true') }
    }),

    /** Como A6: solo el servicio con antena; los demás, 409 `equipo_sin_gestion`. */
    'GET /api/v1/servicios/:id/equipo/inalambrico': conPermiso('servicios.ver_equipo', (solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        if (escenarioEquipo(servicio.id) !== 'antena') {
            return problemaTipado(409, 'equipo_sin_gestion', 'Sin antena', 'Este servicio no tiene un equipo inalámbrico')
        }
        return { status: 200, cuerpo: diagnosticoAntena(servicio.id) }
    }),

    'GET /api/v1/servicios/:id/equipo/hosts': conPermiso('servicios.ver_equipo', (solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        if (escenarioEquipo(servicio.id) !== 'tr069') {
            return problemaTipado(409, 'equipo_sin_tr069', 'Sin TR-069', 'Los equipos conectados se leen por el TR-069 de SmartOLT')
        }
        const hosts: Schema<'HostEquipo'>[] = [
            { nombre: 'iPhone-de-Rosa', ip: '192.168.100.21', mac: 'A4:C3:F0:12:9B:01', activo: true, interfaz: 'Wi-Fi 5 GHz', origen_direccion: 'DHCP', senal_wifi_dbm: -48 },
            { nombre: 'Smart-TV-Sala', ip: '192.168.100.30', mac: '7C:1C:4E:88:20:9A', activo: true, interfaz: 'Cable · LAN 1', origen_direccion: 'DHCP', senal_wifi_dbm: null },
            { nombre: 'LAPTOP-JUAN', ip: '192.168.100.34', mac: '3C:22:FB:10:6D:44', activo: true, interfaz: 'Wi-Fi 2.4 GHz', origen_direccion: 'DHCP', senal_wifi_dbm: -74 },
        ]
        return { status: 200, cuerpo: { data: hosts } }
    }),

    'POST /api/v1/servicios/:id/equipo/wifi': conPermiso('servicios.cambiar_wifi_equipo', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        const e = escenarioEquipo(servicio.id)
        if (e === 'offline') {
            return problemaTipado(409, 'equipo_fuera_de_linea', 'Fuera de línea', 'La ONU está fuera de línea')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const ssid = typeof cuerpo.ssid === 'string' ? cuerpo.ssid : ''
        if (ssid && (/[^\x20-\x7E]/.test(ssid) || ssid.includes('&'))) {
            return problemaTipado(422, 'wifi_invalido', 'Wi-Fi inválido', 'SmartOLT no acepta tildes, «ñ» ni «&» en el nombre', [{ field: 'ssid', message: 'SmartOLT no acepta tildes ni «ñ» en el nombre (422).' }])
        }
        if (typeof cuerpo.clave === 'string' && (cuerpo.clave.length < 8 || cuerpo.clave.length > 32)) {
            return datosInvalidos([{ field: 'clave', message: 'De 8 a 32 caracteres' }])
        }
        const hora = Date.now() - 3_600_000
        const recientes = (cambiosWifi[servicio.id] ?? []).filter(t => t > hora)
        if (recientes.length >= 5) {
            return problemaTipado(429, 'demasiados_cambios_wifi', 'Demasiados cambios', 'SmartOLT no acepta más cambios de Wi-Fi en esta ONU por ahora')
        }
        cambiosWifi[servicio.id] = [...recientes, Date.now()]
        registrarAccion(solicitud, 'servicios.cambiar_wifi_equipo', { tipo: 'servicio', id: servicio.id }, { banda: cuerpo.banda, ssid, clave: '***' })
        const r: Schema<'WifiEquipoCambiado'> = { fuente: e === 'acs' ? 'acs' : 'smartolt_tr069', puertos: ['wifi_0/1'], sin_cambios: false, aviso: null }
        return { status: 200, cuerpo: r }
    })),

    /** Como A6: con la misma serie ya autorizada, 409 `equipo_ya_autorizado`; con otra, cambia la ONU. */
    'POST /api/v1/servicios/:id/equipo/reaprovisionar': conPermiso('servicios.reaprovisionar_equipo', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        if (escenarioEquipo(servicio.id) === 'acs') {
            return problemaTipado(409, 'equipo_sin_gestion', 'Sin ONU', 'Este equipo no es una ONU de SmartOLT')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const actual = `HWTC8A1B2C${servicio.id}D`
        const serie = typeof cuerpo.serie === 'string' && cuerpo.serie.trim() ? cuerpo.serie.trim().toUpperCase() : actual
        if (!/^[A-Z0-9]{8,16}$/.test(serie)) {
            return datosInvalidos([{ field: 'serie', message: 'La serie no es válida' }])
        }
        if (serie === actual) {
            return problemaTipado(409, 'equipo_ya_autorizado', 'Ya autorizada', 'Esa ONU ya está autorizada con su perfil: usa «Volver a aplicar configuración»')
        }
        registrarAccion(solicitud, 'servicios.reaprovisionar_equipo', { tipo: 'servicio', id: servicio.id }, { serie, motivo: cuerpo.motivo ?? null })
        const r: Schema<'ReaprovisionarEquipo'> = { accion: 'reaprovisionar', modo: 'cambiar_onu', serie, serie_anterior: actual, mensaje: null, comodato: { unidad_id: 1, serie: actual, estado: 'en_comodato', coincide: false } }
        return { status: 200, cuerpo: r }
    })),

    'POST /api/v1/servicios/:id/equipo/desaprovisionar': conPermiso('servicios.desaprovisionar_equipo', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.confirmar !== true) {
            return problemaTipado(422, 'confirmacion_requerida', 'Falta confirmar', 'Desaprovisionar exige confirmar: true')
        }
        if (typeof cuerpo.motivo !== 'string' || !cuerpo.motivo.trim()) {
            return datosInvalidos([{ field: 'motivo', message: 'Escribe el motivo' }])
        }
        registrarAccion(solicitud, 'servicios.desaprovisionar_equipo', { tipo: 'servicio', id: servicio.id }, { motivo: cuerpo.motivo })
        const r: Schema<'DesaprovisionarEquipo'> = { accion: 'desaprovisionar', ya_no_estaba: false, mensaje: null, comodato: { unidad_id: 1, serie: `HWTC8A1B2C${servicio.id}D`, estado: 'en_comodato', coincide: true } }
        return { status: 200, cuerpo: r }
    })),

    'POST /api/v1/servicios/:id/equipo/reiniciar': accion('reiniciar', 'servicios.reiniciar_equipo'),
    'POST /api/v1/servicios/:id/equipo/reaplicar': accion('reaplicar', 'servicios.reaplicar_equipo'),
    'POST /api/v1/servicios/:id/equipo/restaurar': accion('restaurar', 'servicios.restaurar_equipo'),

    'POST /api/v1/servicios/:id/equipo/clave-web': conPermiso('servicios.cambiar_clave_onu', conIdempotencia((solicitud) => {
        const servicio = servicioDe(solicitud)
        if (!servicio) {
            return noEncontrado('ese servicio')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (typeof cuerpo.usuario === 'string' && !/^[A-Za-z0-9]{5,16}$/.test(cuerpo.usuario)) {
            return datosInvalidos([{ field: 'usuario', message: '5 a 16 letras o números' }])
        }
        registrarAccion(solicitud, 'servicios.cambiar_clave_onu', { tipo: 'servicio', id: servicio.id }, { usuario: cuerpo.usuario, clave: '***' })
        return { status: 200, cuerpo: { cambiado: true } }
    })),
}
