#!/usr/bin/env node
// SmartOLT simulado para pruebas (e2e del panel y pruebas manuales): imita las lecturas de
// «SmartOLT API 1.0» (`https://www.smartolt.com/openapi.json`) que usa Argos para «Probar» y para
// «Traer configuración de SmartOLT», y las rutas del TR-069 integrado (Wi-Fi, equipos conectados,
// historial, reinicio y restauración; contrato equipos-olt-acs §10). Sin dependencias. Lo único con
// estado es el Wi-Fi de cada ONU (en memoria, por cuenta) y el tope de 5 cambios por ONU y hora.
//
//   node infra/smartolt-simulado/servidor.mjs            # http://127.0.0.1:4610 … :4617
//   SMARTOLT_SIM_PUERTO=4700 SMARTOLT_SIM_CUENTAS=2 SMARTOLT_SIM_HOST=0.0.0.0 node …/servidor.mjs
//
// Cada puerto es una «cuenta» (un subdominio): Argos registra cada URL una sola vez
// (409 `subdominio_duplicado`), así que cada prueba usa su propio puerto. Todas dan los mismos datos.
// El token elige el comportamiento: con «403» responde 403 (token inválido); con «429», el límite de
// llamadas (`Retry-After: 600`); cualquier otro token no vacío, los datos. Detalle en README.md.

import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

/** La cuenta simulada (la misma que dibujan los fixtures del panel, `apps/web/fixtures/smartoltTraer`). */
export const CUENTA = {
    olts: [
        { id: '1', name: 'OLT Centro', olt_hardware_version: 'Huawei MA5800-X7', ip: '10.20.0.11' },
        { id: '2', name: 'OLT-NORTE-02', olt_hardware_version: 'ZTE C320', ip: '10.20.0.12' },
    ],
    puertos: [
        { board: '1', pon_port: '1', onus_count: 42 },
        { board: '1', pon_port: '2', onus_count: 35 },
        { board: '1', pon_port: '3', onus_count: 0 },
    ],
    vlans: [
        { id: '1', vlan: '120', description: 'Internet', scope: 'internet' },
        { id: '2', vlan: '900', description: 'IPTV', scope: 'iptv' },
    ],
    zonas: [
        { id: '1', name: 'Centro' },
        { id: '2', name: 'Parramos' },
    ],
    // velocidades en kbps, como las da SmartOLT
    perfiles: [
        { id: 11, name: '10M', speed: '10240', direction: 'download', type: 'internet' },
        { id: 12, name: '5M', speed: '5120', direction: 'upload', type: 'internet' },
        { id: 13, name: '300M', speed: '307200', direction: 'download', type: 'internet' },
        { id: 14, name: '100M-UP', speed: '102400', direction: 'upload', type: 'internet' },
    ],
    // tipos de ONU (`get_onu_types`): con ruteo y Wi-Fi sin CATV, con CATV, genérica y puente sin Wi-Fi
    tiposOnu: [
        {
            id: '30',
            name: 'HG8546M',
            pon_type: 'gpon',
            capability: 'Bridging/Routing',
            ethernet_ports: 4,
            wifi_ports: 4,
            voip_ports: 1,
            catv: '0',
            allow_custom_profiles: '1',
            wifi_radios: 2,
        },
        {
            id: '31',
            name: 'HG8247H',
            pon_type: 'gpon',
            capability: 'Bridging/Routing',
            ethernet_ports: 4,
            wifi_ports: 4,
            voip_ports: 2,
            catv: '1',
            allow_custom_profiles: '1',
            wifi_radios: 2,
        },
        {
            id: '40',
            name: 'Generic-GPON',
            pon_type: 'gpon',
            capability: 'Bridging/Routing',
            ethernet_ports: 4,
            wifi_ports: 4,
            voip_ports: 0,
            catv: '0',
            allow_custom_profiles: '0',
            wifi_radios: null,
        },
        {
            id: '41',
            name: 'ZTE-F601',
            pon_type: 'gpon',
            capability: 'Bridging',
            ethernet_ports: 1,
            wifi_ports: 0,
            voip_ports: 0,
            catv: '0',
            allow_custom_profiles: '0',
            wifi_radios: null,
        },
    ],
    presets: [
        { id: 100, name: 'Residencial 10M', bajada: '10M', subida: '5M' },
        { id: 101, name: 'Residencial 300M', bajada: '300M', subida: '100M-UP' },
    ],
}

/**
 * Escenarios de cuenta (`crearEstado({ escenario })`, o `SMARTOLT_SIM_ESCENARIOS` por puerto):
 * - `normal`: la cuenta de arriba.
 * - `sin_presets`: token que no ve `get_authorization_presets` (lista vacía en cada OLT) y perfiles de
 *   velocidad que solo se emparejan por velocidad igual (20M ↓ con 20M ↑).
 * - `asimetrica`: suma el plan 50M ↓ · 10M ↑ (perfiles 15 y 16 y el preset 102 «Residencial 50M»).
 */
export const ESCENARIOS = {
    normal: {},
    sin_presets: {
        presets: [],
        perfiles: [
            ...CUENTA.perfiles,
            { id: 21, name: '20M', speed: '20480', direction: 'download', type: 'internet' },
            { id: 22, name: '20M', speed: '20480', direction: 'upload', type: 'internet' },
        ],
    },
    asimetrica: {
        perfiles: [
            ...CUENTA.perfiles,
            { id: 15, name: '50M', speed: '51200', direction: 'download', type: 'internet' },
            { id: 16, name: '10M-UP', speed: '10240', direction: 'upload', type: 'internet' },
        ],
        presets: [...CUENTA.presets, { id: 102, name: 'Residencial 50M', bajada: '50M', subida: '10M-UP' }],
    },
}

const ok = (response, extra = {}) => ({ status: 200, cuerpo: { status: true, ...extra, response } })
const error = (status, codigo, mensaje) => ({
    status,
    cuerpo: { status: false, error: mensaje, error_code: codigo },
})

/**
 * ONU por su id externo (cualquiera existe). El id elige el caso: con «sintr069», TR-069 apagado; con
 * «sinconexion», TR-069 activo sin sesión en el ACS de SmartOLT; con «offline», fuera de línea; con
 * «solo24», sin 5 GHz; con «resyncfallido», la última resincronización falló (`resync_config` la
 * arregla); con «noexiste», 400 `specify_valid_field`. Las demás: en línea, TR-069 activo con perfil
 * integrado, Wi-Fi de 2.4 y 5 GHz.
 */
export function onuSimulada(externo) {
    const tr069 = !externo.includes('sintr069')
    return {
        unique_external_id: externo,
        sn: `HWTC${externo
            .replace(/[^0-9A-Za-z]/g, '')
            .slice(-8)
            .toUpperCase()
            .padStart(8, '0')}`,
        olt_id: '1',
        olt_name: 'OLT Centro',
        board: '1',
        port: '1',
        onu: '7',
        onu_type_name: externo.includes('generica')
            ? 'Generic-GPON'
            : externo.includes('puente')
              ? 'ZTE-F601'
              : externo.includes('concatv')
                ? 'HG8247H'
                : 'HG8546M',
        mode: 'Routing',
        wan_mode: 'PPPoE',
        mgmt_ip_mode: 'DHCP',
        tr069: tr069 ? 'Enabled' : 'Disabled',
        tr069_profile: tr069 ? 'SmartOLT' : null,
        tr069_device_id: tr069 && !externo.includes('sinconexion') ? `00259E-HG8546M-${externo}` : null,
        administrative_status: 'Enabled',
        is_failed_resync_config: externo.includes('resyncfallido') ? 1 : 0,
        status: externo.includes('offline') ? 'Offline' : 'Online',
        last_status_change: '2026-12-01 08:00:00',
        signal: externo.includes('senalcritica') ? 'Critical' : externo.includes('senalbaja') ? 'Warning' : 'Very good',
        // «senalcritica»: bajo la sensibilidad de la clase B+; «senalbaja»: en el margen de aviso; «saturada»: sobre -8
        signal_1310: externo.includes('senalcritica') ? '-30.10' : '-21.40',
        signal_1490: externo.includes('senalcritica')
            ? '-28.50'
            : externo.includes('senalbaja')
              ? '-26.00'
              : externo.includes('saturada')
                ? '-6.50'
                : '-19.80',
        wifi_ports: [],
    }
}

/**
 * Alta de una ONU: `GET unconfigured_onus?sn=` (toda serie sin autorizar aparece en la OLT 1, puerto 1/1,
 * salvo las que contienen «NOHAY»), `GET get_onus_details_by_sn/{sn}` y `POST authorize_onu` con el perfil
 * de autorización (preset). Null si la ruta no es de este grupo.
 */
function responderAlta(ruta, consulta, metodo, form, estado, C) {
    const porSerie = /^\/api\/onu\/get_onus_details_by_sn\/([^/]+)$/.exec(ruta)
    if (metodo === 'GET' && porSerie) {
        const sn = decodeURIComponent(porSerie[1]).toUpperCase()
        const a = estado?.autorizadas?.get(sn)
        return {
            status: 200,
            cuerpo: {
                status: true,
                onus: a
                    ? [{ ...onuSimulada(a.externo), unique_external_id: a.externo, sn, olt_id: a.olt_id }]
                    : [],
            },
        }
    }
    if (metodo === 'GET' && ruta === '/api/onu/unconfigured_onus') {
        const sn = (consulta.get('sn') ?? '').toUpperCase()
        const hay = sn && !sn.includes('NOHAY') && !estado?.autorizadas?.has(sn)
        return ok(
            hay
                ? [
                      {
                          id: 0,
                          pon_type: 'gpon',
                          board: '1',
                          port: '1',
                          onu: '1',
                          sn,
                          onu_type_name: 'HG8546M',
                          onu_type_id: '30',
                          olt_id: '1',
                          is_disabled: 0,
                          external_id: null,
                          actions: ['authorize'],
                      },
                  ]
                : [],
        )
    }
    if (metodo === 'POST' && ruta === '/api/onu/authorize_onu') {
        const campo = (n) => form.get(n) ?? ''
        for (const n of ['olt_id', 'pon_type', 'sn', 'board', 'port', 'authorization_preset_id', 'onu_external_id']) {
            if (!campo(n)) return error(400, 'specify_field', `Invalid parameters: ${n}`)
        }
        // lo que el perfil de autorización ya fija no se repite
        for (const n of ['vlan', 'download_speed', 'upload_speed', 'zone', 'onu_mode']) {
            if (form.has(n)) {
                return error(
                    400,
                    'authorization_preset_conflicting_parameter',
                    `The authorization preset already sets ${n}`,
                )
            }
        }
        if (!C.olts.some((o) => o.id === campo('olt_id'))) return error(404, null, 'OLT not found')
        if (!C.presets.some((p) => String(p.id) === campo('authorization_preset_id'))) {
            return error(400, 'authorization_preset_not_found', 'Authorization preset not found')
        }
        const sn = campo('sn').toUpperCase()
        if (estado?.autorizadas?.has(sn)) return error(400, 'onu_already_authorized', 'ONU already authorized')
        estado?.autorizadas?.set(sn, {
            externo: campo('onu_external_id'),
            olt_id: campo('olt_id'),
            board: campo('board'),
            port: campo('port'),
            preset: Number(campo('authorization_preset_id')),
        })
        return ok('ONU configuration saved')
    }
    return null
}

/** Estado de una cuenta: Wi-Fi de cada ONU y los cambios de la última hora. */
export function crearEstado({ escenario = 'normal' } = {}) {
    if (!ESCENARIOS[escenario]) throw new Error(`Escenario desconocido: ${escenario}`)
    return {
        wifi: new Map(),
        cambios: new Map(),
        resincronizadas: new Set(),
        borradas: new Set(),
        series: new Map(),
        // ONU autorizadas por `authorize_onu` (serie → { externo, olt_id, board, port, preset })
        autorizadas: new Map(),
        cuenta: { ...CUENTA, ...ESCENARIOS[escenario] },
    }
}

function wifiDe(estado, onu) {
    if (!estado.wifi.has(onu.unique_external_id)) {
        const redes = [
            {
                port: 'wifi_0/1',
                band: '2.4GHz',
                ssid: 'Casa',
                password: null,
                status: 'enabled',
                auth: 'WPA2',
            },
        ]
        if (!onu.unique_external_id.includes('solo24')) {
            redes.push({
                port: 'wifi_0/5',
                band: '5GHz',
                ssid: 'Casa_5G',
                password: null,
                status: 'enabled',
                auth: 'WPA2',
            })
        }
        estado.wifi.set(onu.unique_external_id, redes)
    }
    return estado.wifi.get(onu.unique_external_id)
}

const SSID_VALIDO = /^[A-Za-z0-9 `~!@#$%^*()_+={}\[\];:'"\\,<.>/?|-]{1,32}$/
const CLAVE_VALIDA = /^[\x20-\x7e]{8,32}$/

/** Rutas de una ONU (`/api/onu/<accion>/<id>`), con el estado de la cuenta. Null si no es de una ONU. */
function responderOnu(ruta, consulta, metodo, form, estado) {
    const m = /^\/api\/onu\/([a-z0-9_]+)\/([^/]+)$/.exec(ruta)
    if (!m) return null
    const [, accion, crudo] = m
    const externo = decodeURIComponent(crudo)
    const onu = onuSimulada(externo)
    if (estado?.series?.has(externo)) onu.sn = estado.series.get(externo)
    const noExiste = externo.includes('noexiste') || Boolean(estado?.borradas?.has(externo))
    const integrado = onu.tr069 === 'Enabled'
    const sinTr069 = () =>
        error(409, 'tr069_not_enabled_integrated', 'TR069 is not enabled or not integrated')
    if (noExiste)
        return error(400, 'specify_valid_field', 'Invalid parameters: Please specify a valid ONU external ID')
    if (metodo === 'GET' && accion === 'get_onu_details') {
        const redes = estado ? wifiDe(estado, onu) : []
        return {
            status: 200,
            cuerpo: {
                status: true,
                onu_details: {
                    ...onu,
                    ...(estado?.resincronizadas?.has(externo) ? { is_failed_resync_config: 0 } : {}),
                    wifi_ports: redes.map((r) => ({
                        port: r.port,
                        band: r.band,
                        ssid: r.ssid,
                        reported_ssid: r.ssid,
                    })),
                },
            },
        }
    }
    if (metodo === 'GET' && accion === 'get_onu_status') {
        return {
            status: 200,
            cuerpo: { status: true, onu_status: onu.status, last_status_change: onu.last_status_change },
        }
    }
    if (metodo === 'GET' && accion === 'get_onu_full_status_info') {
        // texto de la consola de la OLT (ejemplo Huawei de la especificación); «zte»: otra marca, sin esas etiquetas
        const texto = externo.includes('zte')
            ? 'ONU interface: gpon-onu_1/1/1:7\nPhase state: working\nONU Distance: 1945m\n'
            : [
                  'Optical status:',
                  'Module type                            : GPON',
                  `Rx optical power(dBm)                  : ${onu.signal_1490}`,
                  'Tx optical power(dBm)                  : 2.12',
                  `Temperature(C)                         : ${externo.includes('caliente') ? 72 : 47}`,
                  `OLT Rx ONT optical power(dBm)          : ${onu.signal_1310}`,
                  `CATV Rx optical power(dBm)             : ${externo.includes('concatv') ? '-6.30' : '-'}`,
                  'Run state               : online',
                  'MAC address                : 0087-C6AA-082A',
              ].join('\n')
        return { status: 200, cuerpo: { status: true, full_status_info: texto } }
    }
    if (metodo === 'POST' && accion === 'delete') {
        estado?.borradas?.add(externo)
        return ok('ONU was deleted')
    }
    if (metodo === 'POST' && accion === 'update_sn') {
        const nueva = form.get('new_sn') ?? ''
        if (!nueva) return error(400, null, 'Invalid parameters: Please specify the new SN/MAC')
        if (!/^[A-Z0-9]{12}$/.test(nueva))
            return error(400, null, 'Invalid parameters: The SN field must contain 12 uppercase alphanumeric characters')
        estado?.series?.set(externo, nueva)
        return ok(`MAC/SN updated for ONU with ONU external ID ${externo}`)
    }
    if (metodo === 'GET' && accion === 'get_onu_signal') {
        return {
            status: 200,
            cuerpo: {
                status: true,
                onu_signal: onu.signal,
                onu_signal_value: `${onu.signal_1490} dBm / ${onu.signal_1310} dBm`,
                onu_signal_1310: `${onu.signal_1310} dBm`,
                onu_signal_1490: `${onu.signal_1490} dBm`,
            },
        }
    }
    if (metodo === 'GET' && accion === 'get_wifi_settings') {
        if (!integrado) return sinTr069()
        const vivo = consulta.get('live') === '1'
        const leido = '2026-12-03 09:00:12'
        return {
            status: 200,
            cuerpo: {
                source: vivo && onu.status === 'Online' ? 'live' : 'cached',
                read_at: leido,
                pending: false,
                ...(vivo && onu.status !== 'Online'
                    ? { warning: 'The ONU is offline. The reply shows the last stored values.' }
                    : {}),
                wifi_settings: wifiDe(estado, onu).map((r, i) => ({
                    port: r.port,
                    band: r.band,
                    primary: true,
                    status: r.status,
                    ssid: r.ssid,
                    authentication_mode: r.auth,
                    reported_ssid: r.ssid,
                    ssid_reported_at: leido,
                    ssid_source: 'smartolt',
                    channel: i === 0 ? 6 : 36,
                    channel_width: i === 0 ? '20MHz' : '80MHz',
                })),
                status: true,
                response_code: 'success',
            },
        }
    }
    if (metodo === 'POST' && accion === 'set_wifi_settings') {
        if (!integrado) return sinTr069()
        if (!onu.tr069_device_id)
            return error(
                409,
                'tr069_device_not_connected',
                'The ONU is not responding to TR-069 ACS requests',
            )
        if (onu.status !== 'Online') return error(409, 'onu_offline', 'ONU offline')
        const banda = String(form.get('band') ?? '')
            .toLowerCase()
            .replace(/\s|ghz/g, '')
        if (!['2.4', '24', '5'].includes(banda)) {
            return error(400, 'incorrect_band', "Invalid parameters: Allowed values for band are '2.4', '5'")
        }
        const ssid = (form.get('ssid') ?? '').trim()
        const clave = (form.get('password') ?? '').trim()
        if (!ssid && !clave)
            return error(
                400,
                'nothing_to_change',
                'Invalid parameters: Send a new SSID, a new password, or both.',
            )
        if (ssid && !SSID_VALIDO.test(ssid)) {
            return error(400, 'invalid_ssid', 'Invalid parameters: The SSID must have 1 to 32 characters.')
        }
        if (clave && !CLAVE_VALIDA.test(clave)) {
            return error(
                400,
                'invalid_password',
                'Invalid parameters: Invalid password. Must be 8-32 printable ASCII characters',
            )
        }
        const red = wifiDe(estado, onu).find((r) => r.band.startsWith(banda === '5' ? '5' : '2'))
        if (!red)
            return error(
                400,
                'wifi_band_not_found',
                'Invalid parameters: This ONU has no WiFi SSID on the selected band.',
            )
        if ((!ssid || ssid === red.ssid) && (!clave || clave === red.password)) {
            return ok(`WiFi settings already match for ONU with ONU external ID ${externo}`)
        }
        const hora = Date.now() - 3600_000
        const previos = (estado.cambios.get(externo) ?? []).filter((t) => t > hora)
        if (previos.length >= 5) {
            return error(
                429,
                'wifi_settings_onu_limit',
                'You can change the WiFi settings of this ONU 5 times per hour. Try again later.',
            )
        }
        estado.cambios.set(externo, [...previos, Date.now()])
        if (ssid) red.ssid = ssid
        if (clave) red.password = clave
        return ok(`WiFi settings changed on ${red.port} for ONU with ONU external ID ${externo}`)
    }
    if (metodo === 'GET' && accion === 'get_onu_router_hosts') {
        if (!integrado || onu.status !== 'Online') {
            return error(
                400,
                'tr069_unable_to_process_command',
                'TR069 is not enabled or the device is offline',
            )
        }
        return ok({
            hostlist: {
                1: {
                    HostName: 'laptop',
                    IPAddress: '192.168.100.10',
                    MACAddress: 'AA:BB:CC:00:00:01',
                    Active: '1',
                    AddressSource: 'DHCP',
                    Layer2Interface: 'SSID1',
                    wifi_signal_dbm: -61,
                },
                2: {
                    HostName: 'tv',
                    IPAddress: '192.168.100.11',
                    MACAddress: 'AA:BB:CC:00:00:02',
                    Active: '1',
                    AddressSource: 'DHCP',
                    Layer2Interface: 'LAN1',
                    wifi_signal_dbm: null,
                },
            },
        })
    }
    if (metodo === 'GET' && accion === 'get_onu_status_history') {
        const caidas = externo.includes('caidas') ? 4 : 0
        return {
            status: 200,
            cuerpo: {
                onu_external_id: externo,
                from: '2026-12-02 09:00:00',
                to: '2026-12-03 09:00:00',
                timezone: 'America/Guatemala',
                detail: 'transitions',
                summary: {
                    online_percent: caidas ? 97.5 : 100,
                    known_seconds: 86400,
                    seconds: {
                        online: caidas ? 84240 : 86400,
                        los: caidas ? 2160 : 0,
                        power_fail: 0,
                        offline: 0,
                        login: 0,
                        unknown: 0,
                    },
                    interruptions: caidas,
                },
                periods: [
                    {
                        status: 'online',
                        from: '2026-12-02 09:00:00',
                        to: '2026-12-03 09:00:00',
                        seconds: 86400,
                        cause: null,
                    },
                ],
                status: true,
                response_code: 'success',
            },
        }
    }
    if (metodo === 'POST' && accion === 'reboot') return ok('Device reboot command sent')
    if (metodo === 'POST' && accion === 'resync_config') {
        estado?.resincronizadas?.add(externo)
        return ok('ONU config resynced')
    }
    if (metodo === 'POST' && accion === 'enable_tr069') {
        if (!form.get('tr069_profile'))
            return error(400, 'specify_field', 'Invalid parameters: tr069_profile')
        return ok('TR069 profile enabled')
    }
    if (metodo === 'POST' && accion === 'set_onu_wan_mode_pppoe') {
        if (!form.get('username') || !form.get('password'))
            return error(400, 'specify_field', 'Invalid parameters')
        if (form.get('configuration_method') === 'TR069' && !integrado) {
            return error(400, 'tr069_mgmt_ip_required', 'TR069 needs a SmartOLT TR-069 profile and a Mgmt IP')
        }
        return ok(`ONU WAN mode updated to PPPoE for ONU with ONU external ID ${externo}`)
    }
    if (metodo === 'POST' && accion === 'change_web_user_pass') {
        if (!integrado) return error(400, 'tr069_not_enabled_on_onu', 'TR069 is not enabled on this ONU')
        return ok(`Web user pass changed for ONU with ONU external ID ${externo}`)
    }
    if (metodo === 'POST' && accion === 'restore_factory_defaults') {
        estado?.wifi.delete(externo)
        return ok('Restore ONU factory defaults command sent')
    }
    return null
}

/**
 * Respuesta de una petición (ruta sin consulta) o null si la ruta no existe. `metodo`, `form` y `estado`
 * (de `crearEstado()`) solo los usan las rutas de una ONU; sin `estado`, el Wi-Fi no se recuerda.
 */
export function responder(
    ruta,
    consulta,
    token,
    metodo = 'GET',
    form = new URLSearchParams(),
    estado = crearEstado(),
) {
    if (!token) return { status: 401, cuerpo: { status: false, error: 'Missing X-Token' } }
    if (token.includes('403')) return { status: 403, cuerpo: { status: false, error: 'Invalid token' } }
    if (token.includes('429')) {
        return {
            status: 429,
            cabeceras: { 'retry-after': '600' },
            cuerpo: { status: false, error: 'Hourly API limit reached', retry_after: 600 },
        }
    }
    const C = estado?.cuenta ?? CUENTA
    const deAlta = responderAlta(ruta, consulta, metodo, form, estado, C)
    if (deAlta) return deAlta
    const deOnu = responderOnu(ruta, consulta, metodo, form, estado)
    if (deOnu) return deOnu
    if (metodo !== 'GET') return { status: 405, cuerpo: { status: false, error: 'Solo lectura' } }
    const olt = (prefijo) =>
        ruta.startsWith(prefijo) ? decodeURIComponent(ruta.slice(prefijo.length)) : null
    const existe = (id) => C.olts.some((o) => o.id === id)
    if (ruta === '/api/system/get_olts') {
        return ok(C.olts.map((o) => ({ ...o, subscription_expired: false })))
    }
    if (ruta === '/api/system/get_zones') return ok(C.zonas)
    if (ruta === '/api/system/get_onu_types') return ok(C.tiposOnu)
    if (ruta === '/api/system/get_speed_profiles') return ok(C.perfiles)
    let id = olt('/api/system/get_olt_pon_ports_details/')
    if (id !== null) {
        if (!existe(id)) return { status: 404, cuerpo: { status: false, error: 'OLT not found' } }
        return ok(
            C.puertos.map((p) => ({ ...p, pon_type: 'GPON', admin_status: 'Enabled', description: '' })),
        )
    }
    id = olt('/api/olt/get_vlans/')
    if (id !== null) {
        if (!existe(id)) return { status: 404, cuerpo: { status: false, error: 'OLT not found' } }
        return ok(C.vlans.map((v) => ({ ...v, olt_id: id })))
    }
    if (ruta === '/api/onu/get_authorization_presets') {
        id = consulta.get('olt_id') ?? ''
        if (!existe(id)) return { status: 404, cuerpo: { status: false, error: 'OLT not found' } }
        return ok(
            {
                authorization_presets: C.presets.map((p) => ({
                    id: p.id,
                    name: p.name,
                    is_default: false,
                    olt_id: Number(id),
                    criteria: { pon_type: 'gpon' },
                    applies: {
                        vlan: 120,
                        zone_name: null,
                        download_speed_name: p.bajada,
                        upload_speed_name: p.subida,
                    },
                })),
            },
            { response_code: 'success' },
        )
    }
    return null
}

function atender(estado, req, res) {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => {
        const url = new URL(req.url ?? '/', 'http://simulado')
        let r
        if (url.pathname === '/__salud') r = { status: 200, cuerpo: { ok: true, simulador: 'smartolt' } }
        else if (req.method !== 'GET' && req.method !== 'POST') {
            r = { status: 405, cuerpo: { status: false, error: 'Método no permitido' } }
        } else {
            const token = String(req.headers['x-token'] ?? '').trim()
            const form = new URLSearchParams(Buffer.concat(partes).toString('utf8'))
            r = responder(url.pathname, url.searchParams, token, req.method, form, estado) ?? {
                status: 404,
                cuerpo: { status: false, error: 'Not found' },
            }
        }
        res.writeHead(r.status, { 'content-type': 'application/json', ...(r.cabeceras ?? {}) })
        res.end(JSON.stringify(r.cuerpo))
    })
}

/**
 * Levanta `cuentas` servidores en puertos seguidos desde `puerto` (0 = puertos libres al azar).
 * Devuelve las URL (una por cuenta) y `cerrar()`.
 */
export async function iniciarSimulador({ puerto = 4610, cuentas = 8, host = '127.0.0.1', escenarios = [] } = {}) {
    const servidores = []
    const urls = []
    for (let i = 0; i < cuentas; i++) {
        const estado = crearEstado({ escenario: escenarios[i] || 'normal' })
        const s = createServer((req, res) => atender(estado, req, res))
        await new Promise((ok, mal) => {
            s.once('error', mal)
            s.listen(puerto === 0 ? 0 : puerto + i, host, () => ok(undefined))
        })
        servidores.push(s)
        const publicado = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
        urls.push(`http://${publicado}:${s.address().port}`)
    }
    return {
        urls,
        cerrar: () => Promise.all(servidores.map((s) => new Promise((ok) => s.close(() => ok(undefined))))),
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const sim = await iniciarSimulador({
        puerto: Number(process.env.SMARTOLT_SIM_PUERTO ?? 4610),
        cuentas: Number(process.env.SMARTOLT_SIM_CUENTAS ?? 8),
        host: process.env.SMARTOLT_SIM_HOST ?? '127.0.0.1',
        escenarios: (process.env.SMARTOLT_SIM_ESCENARIOS ?? '').split(',').map((e) => e.trim()),
    })
    console.log(`SmartOLT simulado: ${sim.urls.join(' ')}`)
    const salir = () => void sim.cerrar().then(() => process.exit(0))
    process.on('SIGINT', salir)
    process.on('SIGTERM', salir)
}
