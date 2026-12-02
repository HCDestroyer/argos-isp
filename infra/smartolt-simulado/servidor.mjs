#!/usr/bin/env node
// SmartOLT simulado para pruebas (e2e del panel y pruebas manuales): imita las lecturas de
// «SmartOLT API 1.0» (`https://www.smartolt.com/openapi.json`) que usa Argos para «Probar» y para
// «Traer configuración de SmartOLT». Solo lectura, sin dependencias, sin estado entre peticiones.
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
    presets: [
        { id: 100, name: 'Residencial 10M', bajada: '10M', subida: '5M' },
        { id: 101, name: 'Residencial 300M', bajada: '300M', subida: '100M-UP' },
    ],
}

const ok = (response, extra = {}) => ({ status: 200, cuerpo: { status: true, ...extra, response } })

/** Respuesta de una petición GET (ruta sin consulta) o null si la ruta no existe. */
export function responder(ruta, consulta, token) {
    if (!token) return { status: 401, cuerpo: { status: false, error: 'Missing X-Token' } }
    if (token.includes('403')) return { status: 403, cuerpo: { status: false, error: 'Invalid token' } }
    if (token.includes('429')) {
        return {
            status: 429,
            cabeceras: { 'retry-after': '600' },
            cuerpo: { status: false, error: 'Hourly API limit reached', retry_after: 600 },
        }
    }
    const olt = (prefijo) =>
        ruta.startsWith(prefijo) ? decodeURIComponent(ruta.slice(prefijo.length)) : null
    const existe = (id) => CUENTA.olts.some((o) => o.id === id)
    if (ruta === '/api/system/get_olts') {
        return ok(CUENTA.olts.map((o) => ({ ...o, subscription_expired: false })))
    }
    if (ruta === '/api/system/get_zones') return ok(CUENTA.zonas)
    if (ruta === '/api/system/get_speed_profiles') return ok(CUENTA.perfiles)
    let id = olt('/api/system/get_olt_pon_ports_details/')
    if (id !== null) {
        if (!existe(id)) return { status: 404, cuerpo: { status: false, error: 'OLT not found' } }
        return ok(
            CUENTA.puertos.map((p) => ({ ...p, pon_type: 'GPON', admin_status: 'Enabled', description: '' })),
        )
    }
    id = olt('/api/olt/get_vlans/')
    if (id !== null) {
        if (!existe(id)) return { status: 404, cuerpo: { status: false, error: 'OLT not found' } }
        return ok(CUENTA.vlans.map((v) => ({ ...v, olt_id: id })))
    }
    if (ruta === '/api/onu/get_authorization_presets') {
        id = consulta.get('olt_id') ?? ''
        if (!existe(id)) return { status: 404, cuerpo: { status: false, error: 'OLT not found' } }
        return ok(
            {
                authorization_presets: CUENTA.presets.map((p) => ({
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

function atender(req, res) {
    const url = new URL(req.url ?? '/', 'http://simulado')
    let r
    if (url.pathname === '/__salud') r = { status: 200, cuerpo: { ok: true, simulador: 'smartolt' } }
    else if (req.method !== 'GET') r = { status: 405, cuerpo: { status: false, error: 'Solo lectura' } }
    else {
        const token = String(req.headers['x-token'] ?? '').trim()
        r = responder(url.pathname, url.searchParams, token) ?? {
            status: 404,
            cuerpo: { status: false, error: 'Not found' },
        }
    }
    res.writeHead(r.status, { 'content-type': 'application/json', ...(r.cabeceras ?? {}) })
    res.end(JSON.stringify(r.cuerpo))
    req.resume()
}

/**
 * Levanta `cuentas` servidores en puertos seguidos desde `puerto` (0 = puertos libres al azar).
 * Devuelve las URL (una por cuenta) y `cerrar()`.
 */
export async function iniciarSimulador({ puerto = 4610, cuentas = 8, host = '127.0.0.1' } = {}) {
    const servidores = []
    const urls = []
    for (let i = 0; i < cuentas; i++) {
        const s = createServer(atender)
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
    })
    console.log(`SmartOLT simulado: ${sim.urls.join(' ')}`)
    const salir = () => void sim.cerrar().then(() => process.exit(0))
    process.on('SIGINT', salir)
    process.on('SIGTERM', salir)
}
