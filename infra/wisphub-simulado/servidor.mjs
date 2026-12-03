#!/usr/bin/env node
// WispHub simulado para pruebas: imita las LECTURAS de la API de WispHub 1.2.0
// (https://wisphub.net/api-docs/, `https://wisphub.net/static/yaml/api/api-main.yaml`) que usa el
// importador de Argos (`apps/api/app/importacion/origenes/wisphub_api.ts`). Sin dependencias.
//
//   node infra/wisphub-simulado/servidor.mjs                       # http://127.0.0.1:4620
//   WISPHUB_SIM_PUERTO=4700 WISPHUB_SIM_HOST=0.0.0.0 node …/servidor.mjs
//
// Cabecera `Authorization: Api-Key <clave>`. La clave elige el comportamiento:
//   «401» → 401 en todo; «403» → 403 en /facturas/ (falta «Lista de Facturas»);
//   «429» → la primera petición de cada ruta responde 429 con `Retry-After: 0`;
//   «500» → 500 en todo; cualquier otra no vacía → los datos.
// Solo GET: cualquier otro método responde 405. Datos inventados (redes 198.18.110.0/24 y
// 198.18.120.0/24); los casos difíciles están anotados en DATOS.

import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const fp = (id, nombre) => ({ id, nombre })

export const DATOS = {
    routers: [
        { id: 1, nombre: 'Nodo Centro', ip: '198.18.110.1' },
        { id: 2, nombre: 'Nodo Norte', ip: '198.18.120.1' },
    ],
    zonas: [fp(1, 'Centro'), fp(2, 'Norte')],
    formasPago: [fp(1, 'Efectivo'), fp(2, 'Transferencia')],
    planes: [
        { id: 1, nombre: 'Hogar 10M', tipo: 'PPPoE' },
        { id: 2, nombre: 'Empresarial 20M', tipo: 'Simple Queue' },
        { id: 3, nombre: 'Hotspot diario', tipo: 'Hotspot' }, // tipo desconocido: plan y servicio omitidos
        { id: 4, nombre: 'Sin detalle', tipo: 'PPPoE' }, // su detalle responde 404
    ],
    detalles: {
        'pppoe/1': { nombre: 'Hogar 10M', precio: 150.0, perfil: 'hogar10', bajada: '10M', subida: '5M' },
        'queue/2': { nombre: 'Empresarial 20M', precio: 300.0, bajada: '20M', subida: '10M' },
    },
    clientes: [
        // PPPoE con clave; saldo = lo pendiente (factura 101)
        cliente(10, 'ana@isp', 'Ana López', { plan: 1, router: 1, zona: 1, rb: 'ana', clave: 'clave-ana', ip: '198.18.110.10', estado: 'Activo', saldo: '150.00', rfc: '1234567-8', instalacion: '2025-01-15T10:00:00' }),
        // PPPoE sin clave (pendiente) y suspendido; saldo 300 = facturas 102 y 103
        cliente(11, 'bruno@isp', 'Bruno Pérez', { plan: 1, router: 1, zona: 1, rb: 'bruno', clave: '', ip: '198.18.110.11', estado: 'Suspendido', saldo: '300.00', cedula: '2500 12345 0101' }),
        // cola simple (IP estática), persona moral; factura 104 pagada sin total_cobrado
        cliente(12, 'sol@isp', 'Comercial Sol', { plan: 2, router: 2, zona: 2, rb: 'sol', ip: '198.18.120.20', mac: 'AA-BB-CC-DD-EE-01', estado: 'Activo', saldo: '0.00', tipoPersona: 'Persona Moral', razon: 'Comercial Sol, S.A.' }),
        // cancelado: el servicio no entra; su factura pendiente sí (cargo único del cliente)
        cliente(13, 'diana@isp', 'Diana Ruiz', { plan: 1, router: 1, zona: 1, rb: 'diana', clave: 'clave-diana', ip: '198.18.110.13', estado: 'Cancelado', saldo: '100.00', instalacion: '2025-02-01T09:00:00' }),
        // plan de tipo desconocido
        cliente(14, 'ernesto@isp', 'Ernesto Gil', { plan: 3, router: 1, zona: 1, rb: 'ernesto', clave: 'x1', ip: '198.18.110.14', estado: 'Activo', saldo: '0.00' }),
        // «Gratis»: entra activo con aviso; factura 108 «En Revision» con abono de 20
        cliente(15, 'fabiola@isp', 'Fabiola Soto', { plan: 1, router: 1, zona: 1, rb: 'fabiola', clave: 'fab-123', ip: '198.18.110.15', estado: 'Gratis', saldo: '30.00' }),
        // estado desconocido
        cliente(16, 'gil@isp', 'Gilberto Paz', { plan: 1, router: 1, zona: 1, rb: 'gil', clave: 'gil-1', ip: '198.18.110.16', estado: 'Moroso', saldo: '0.00' }),
    ],
    facturas: [
        factura(100, 'ana@isp', '2026-10-01', 150, 'Pagada', { cobrado: 150, pago: '2026-10-05T14:30:00', forma: fp(1, 'Efectivo') }),
        factura(101, 'ana@isp', '2026-11-01', 150, 'Pendiente de Pago'),
        factura(102, 'bruno@isp', '2026-10-01', 150, 'Pendiente de Pago'),
        factura(103, 'bruno@isp', '2026-11-01', 150, 'Pendiente de Pago'),
        factura(104, 'sol@isp', '2026-11-01', 300, 'Pagada'), // sin total_cobrado: saldada en el origen
        factura(105, 'diana@isp', '2025-03-01', 100, 'Pendiente de Pago'),
        factura(106, 'ana@isp', '2026-09-01', 150, 'Cancelada'),
        factura(107, 'bruno@isp', '2026-09-01', 150, 'Se Transfirio'),
        factura(108, 'fabiola@isp', '2026-11-01', 50, 'En Revision', { cobrado: 20, pago: '2026-11-10T09:00:00', forma: fp(2, 'Transferencia') }),
        factura(109, 'fantasma@isp', '2026-11-01', 80, 'Pendiente de Pago'), // cliente que no está en /clientes/
    ],
}

function cliente(id, usuario, nombre, o) {
    return {
        id_servicio: id,
        usuario,
        nombre,
        email: `${usuario.split('@')[0]}@correo.test`,
        cedula: o.cedula ?? '',
        direccion: 'Calle 1',
        localidad: 'Centro',
        ciudad: 'Guatemala',
        telefono: '5512-3344',
        saldo: o.saldo,
        rfc: o.rfc ?? '',
        razon_social: o.razon ?? '',
        tipo_persona: o.tipoPersona ?? 'Persona Física',
        cliente_rb: o.rb,
        password_servicio: o.clave ?? '',
        ip: o.ip,
        ip_local: '198.18.110.1',
        estado: o.estado,
        mac_cpe: o.mac ?? '',
        password_cpe: 'antena-123',
        coordenadas: '14.6349,-90.5069',
        precio_plan: o.plan === 2 ? '300.00' : '150.00',
        fecha_instalacion: o.instalacion ?? '2025-06-01T08:00:00',
        plan_internet: fp(o.plan, `Plan ${o.plan}`),
        zona: fp(o.zona, o.zona === 1 ? 'Centro' : 'Norte'),
        router: fp(o.router, o.router === 1 ? 'Nodo Centro' : 'Nodo Norte'),
    }
}

function factura(id, usuario, emision, total, estado, o = {}) {
    const vence = `${emision.slice(0, 8)}15`
    return {
        id_factura: id,
        folio: id + 5000,
        fecha_emision: emision,
        fecha_vencimiento: vence,
        fecha_pago: o.pago ?? null,
        estado,
        tipo: 1,
        sub_total: total,
        descuento: 0,
        saldo: 0,
        saldo_nuevo: 0,
        impuestos_total: 0,
        total_cobrado: o.cobrado ?? 0,
        total,
        referencia: '',
        forma_pago: o.forma ?? null,
        cliente: { usuario, nombre: usuario },
        articulos: [{ id: id * 10, cantidad: 1, descripcion: `Internet ${emision.slice(0, 7)}`, precio: String(total) }],
    }
}

function pagina(res, url, lista) {
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 50) || 50, 100)
    const offset = Number(url.searchParams.get('offset') ?? 0) || 0
    return enviar(res, 200, { count: lista.length, next: null, previous: null, results: lista.slice(offset, offset + limit) })
}

function enviar(res, status, cuerpo, cabeceras = {}) {
    res.writeHead(status, { 'content-type': 'application/json', ...cabeceras })
    res.end(JSON.stringify(cuerpo))
}

export function crearAtender() {
    const vistos429 = new Set()
    const peticiones = []
    const atender = (req, res) => {
        const url = new URL(req.url ?? '/', 'http://simulado')
        if (url.pathname === '/__salud') return enviar(res, 200, { ok: true })
        if (req.method !== 'GET') return enviar(res, 405, { detail: 'Método no permitido' })
        const auth = req.headers.authorization ?? ''
        const clave = auth.startsWith('Api-Key ') ? auth.slice(8).trim() : ''
        peticiones.push(url.pathname + url.search)
        if (!clave || clave.includes('401')) return enviar(res, 401, { detail: 'Las credenciales de autenticación no se proveyeron.' })
        if (clave.includes('500')) return enviar(res, 500, { detail: 'error' })
        if (clave.includes('429') && !vistos429.has(url.pathname)) {
            vistos429.add(url.pathname)
            return enviar(res, 429, { detail: 'Demasiadas peticiones' }, { 'retry-after': '0' })
        }
        const ruta = url.pathname
        if (ruta === '/api/clientes/') return pagina(res, url, DATOS.clientes)
        if (ruta === '/api/plan-internet/') return pagina(res, url, DATOS.planes)
        if (ruta === '/api/router/') return pagina(res, url, DATOS.routers)
        if (ruta === '/api/zonas/') return pagina(res, url, DATOS.zonas)
        if (ruta === '/api/formas-de-pago/') return pagina(res, url, DATOS.formasPago)
        const detalle = /^\/api\/plan-internet\/(pppoe|queue)\/(\d+)\/$/.exec(ruta)
        if (detalle) {
            const d = DATOS.detalles[`${detalle[1]}/${detalle[2]}`]
            return d ? enviar(res, 200, d) : enviar(res, 404, { detail: 'No encontrado.' })
        }
        if (ruta === '/api/facturas/') {
            if (clave.includes('403')) return enviar(res, 403, { detail: 'No tiene permiso para realizar esta acción.' })
            const desde = url.searchParams.get('fecha_emision__range_0')
            const hasta = url.searchParams.get('fecha_emision__range_1')
            // Como WispHub: sin filtro de fecha, solo los últimos 3 meses (aquí: nada)
            if (!desde || !hasta) return pagina(res, url, [])
            return pagina(res, url, DATOS.facturas.filter((f) => f.fecha_emision >= desde && f.fecha_emision <= hasta))
        }
        return enviar(res, 404, { detail: 'No encontrado.' })
    }
    return { atender, peticiones }
}

export async function iniciarSimulador({ puerto = 4620, host = '127.0.0.1' } = {}) {
    const { atender, peticiones } = crearAtender()
    const s = createServer(atender)
    await new Promise((ok, mal) => {
        s.once('error', mal)
        s.listen(puerto, host, () => ok(undefined))
    })
    const publicado = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
    return {
        url: `http://${publicado}:${s.address().port}`,
        peticiones,
        cerrar: () => new Promise((ok) => s.close(() => ok(undefined))),
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const sim = await iniciarSimulador({
        puerto: Number(process.env.WISPHUB_SIM_PUERTO ?? 4620),
        host: process.env.WISPHUB_SIM_HOST ?? '127.0.0.1',
    })
    console.log(`WispHub simulado: ${sim.url}`)
    const salir = () => void sim.cerrar().then(() => process.exit(0))
    process.on('SIGINT', salir)
    process.on('SIGTERM', salir)
}
