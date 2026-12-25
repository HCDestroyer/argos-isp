import { ErrorEquipos, llamar } from '#integraciones/equipos/http'
import type { ConfigGenieAcs } from '#integraciones/equipos/configuracion'

/**
 * Adaptador del NBI de GenieACS (puerto 7557). Fuentes:
 *
 * - Referencia oficial del API (`https://docs.genieacs.com/en/latest/api-reference.html`):
 *   `GET /<colección>/?query=<JSON>&projection=`, `POST /devices/<id>/tasks?connection_request`
 *   con `setParameterValues` (`parameterValues: [[ruta, valor, tipo]]`) y `refreshObject`,
 *   `DELETE /tasks/<id>`, `DELETE /faults/<id>` y el ejemplo de Wi-Fi en TR-098
 *   (`InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID`).
 * - Código del NBI (`lib/nbi.ts` de genieacs/genieacs): `200` si la tarea se ejecutó, `202` con
 *   `statusText` «Task queued but not processed» (el equipo no abrió sesión a tiempo) o «Task faulted»
 *   (el equipo la rechazó); `404 No such device`; `?timeout=` = ms que espera la sesión; `limit` en
 *   las búsquedas. `lib/db/synth.ts`: `DeviceID.SerialNumber` se guarda como `_deviceId._SerialNumber`.
 *   `lib/cwmp/db.ts`: cada parámetro es `{ _value, _type, _timestamp, _writable }`.
 * - Variables de entorno (`environment-variables.html`): **el NBI no tiene autenticación** y por
 *   defecto escucha solo en 127.0.0.1. Si Argos no está en el mismo host, va detrás de un proxy con
 *   autenticación básica: Argos manda `Authorization: Basic` cuando la empresa guarda usuario y clave.
 * - Claves Wi-Fi: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.KeyPassphrase` (TR-098) y
 *   `Device.WiFi.AccessPoint.1.Security.KeyPassphrase` (TR-181), del ejemplo «editable virtual
 *   parameter for WPA passphrase» de `virtual-parameters.html`. El SSID en TR-181
 *   (`Device.WiFi.SSID.1.SSID`) y PPPoE (`…WANPPPConnection.1.Username/Password` en TR-098,
 *   `Device.PPP.Interface.1.Username/Password` en TR-181) son del modelo de datos de Broadband
 *   Forum, no de la documentación de GenieACS: pendientes de verificar con los equipos reales.
 */

export const TIMEOUT_TAREA_MS = Number(process.env.GENIEACS_TIMEOUT_TAREA_MS ?? 140_000)
export const TIMEOUT_LECTURA_MS = Number(process.env.GENIEACS_TIMEOUT_MS ?? 15_000)
/** ms que el NBI espera a que el equipo abra sesión tras el connection request (`?timeout=`). */
export const ESPERA_SESION_MS = Number(process.env.GENIEACS_ESPERA_SESION_MS ?? 10_000)

export type ModeloDatos = 'tr098' | 'tr181'

/** Parámetros por modelo de datos (primera red Wi-Fi, primera conexión PPP). */
export const PARAMETROS: Record<
    ModeloDatos,
    { ssid: string; clave: string; pppUsuario: string; pppClave: string; firmware: string }
> = {
    tr098: {
        ssid: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID',
        clave: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.KeyPassphrase',
        pppUsuario: 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Username',
        pppClave: 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Password',
        firmware: 'InternetGatewayDevice.DeviceInfo.SoftwareVersion',
    },
    tr181: {
        ssid: 'Device.WiFi.SSID.1.SSID',
        clave: 'Device.WiFi.AccessPoint.1.Security.KeyPassphrase',
        pppUsuario: 'Device.PPP.Interface.1.Username',
        pppClave: 'Device.PPP.Interface.1.Password',
        firmware: 'Device.DeviceInfo.SoftwareVersion',
    },
}

const PROYECCION = [
    '_id',
    '_lastInform',
    '_deviceId',
    PARAMETROS.tr098.ssid,
    PARAMETROS.tr098.firmware,
    PARAMETROS.tr181.ssid,
    PARAMETROS.tr181.firmware,
    'InternetGatewayDevice.DeviceInfo.Manufacturer',
    'Device.DeviceInfo.Manufacturer',
].join(',')

function cabeceras(config: ConfigGenieAcs, json = false): Record<string, string> {
    const h: Record<string, string> = {}
    if (config.usuario) {
        h.authorization = `Basic ${Buffer.from(`${config.usuario}:${config.clave ?? ''}`).toString('base64')}`
    }
    if (json) h['content-type'] = 'application/json'
    return h
}

export interface DispositivoAcs {
    id: string
    modelo_datos: ModeloDatos | null
    ultimo_contacto: string | null
    fabricante: string | null
    clase_producto: string | null
    serie: string | null
    ssid: string | null
    firmware: string | null
}

function valor(doc: Record<string, unknown>, ruta: string): unknown {
    let actual: unknown = doc
    for (const parte of ruta.split('.')) {
        if (!actual || typeof actual !== 'object') return undefined
        actual = (actual as Record<string, unknown>)[parte]
    }
    if (actual && typeof actual === 'object' && '_value' in (actual as Record<string, unknown>)) {
        return (actual as Record<string, unknown>)._value
    }
    return actual
}

function texto(v: unknown): string | null {
    return typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : null
}

export function dispositivoDe(doc: Record<string, unknown>): DispositivoAcs {
    const modelo: ModeloDatos | null =
        'InternetGatewayDevice' in doc ? 'tr098' : 'Device' in doc ? 'tr181' : null
    const id = (doc._deviceId ?? {}) as Record<string, unknown>
    const p = modelo ? PARAMETROS[modelo] : null
    const ultimo = doc._lastInform
    return {
        id: String(doc._id),
        modelo_datos: modelo,
        ultimo_contacto:
            typeof ultimo === 'string' || ultimo instanceof Date ? new Date(ultimo).toISOString() : null,
        fabricante: texto(id._Manufacturer),
        clase_producto: texto(id._ProductClass),
        serie: texto(id._SerialNumber),
        ssid: p ? texto(valor(doc, p.ssid)) : null,
        firmware: p ? texto(valor(doc, p.firmware)) : null,
    }
}

async function buscar(
    config: ConfigGenieAcs,
    consulta: Record<string, unknown>,
    servicioId: number | null,
): Promise<DispositivoAcs[]> {
    const ruta = `/devices/?query=${encodeURIComponent(JSON.stringify(consulta))}&projection=${encodeURIComponent(PROYECCION)}&limit=2`
    const r = await llamar<unknown>({
        sistema: 'genieacs',
        empresaId: config.empresaId ?? null,
        metodo: 'GET',
        base: config.url,
        ruta,
        cabeceras: cabeceras(config),
        ca: config.ca,
        servicioId,
        timeoutMs: TIMEOUT_LECTURA_MS,
    })
    return Array.isArray(r.datos) ? (r.datos as Array<Record<string, unknown>>).map(dispositivoDe) : []
}

/** Prueba de conexión: una búsqueda de un solo dispositivo. */
export async function probar(config: ConfigGenieAcs): Promise<{ dispositivos: number }> {
    const r = await llamar<unknown>({
        sistema: 'genieacs',
        empresaId: config.empresaId ?? null,
        metodo: 'GET',
        base: config.url,
        ruta: `/devices/?query=${encodeURIComponent('{}')}&projection=_id&limit=1`,
        cabeceras: cabeceras(config),
        ca: config.ca,
        timeoutMs: TIMEOUT_LECTURA_MS,
        reintentos: 0,
    })
    if (!Array.isArray(r.datos)) {
        throw new ErrorEquipos('GenieACS respondió algo que no es una lista', 'genieacs', 'http', r.status)
    }
    return { dispositivos: r.datos.length }
}

/** Equipos que se leen como mucho al buscar las clases de producto del ACS (`clasesDeProducto`). */
export const MUESTRA_CLASES = Number(process.env.GENIEACS_MUESTRA_CLASES ?? 5000)

/**
 * Clases de producto (`_ProductClass`) que conoce el ACS, con su fabricante y cuántos equipos hay de
 * cada una. GenieACS no agrupa: se leen hasta `MUESTRA_CLASES` equipos proyectando solo `_deviceId`
 * (pocos bytes por equipo) y se cuentan aquí. `truncado` si había más.
 */
export async function clasesDeProducto(config: ConfigGenieAcs): Promise<{
    clases: Array<{ modelo: string; fabricante: string | null; equipos: number }>
    leidos: number
    truncado: boolean
}> {
    const proyeccion = '_deviceId._ProductClass,_deviceId._Manufacturer'
    const r = await llamar<unknown>({
        sistema: 'genieacs',
        empresaId: config.empresaId ?? null,
        metodo: 'GET',
        base: config.url,
        ruta: `/devices/?query=${encodeURIComponent('{}')}&projection=${encodeURIComponent(proyeccion)}&limit=${MUESTRA_CLASES + 1}`,
        cabeceras: cabeceras(config),
        ca: config.ca,
        timeoutMs: TIMEOUT_LECTURA_MS,
    })
    if (!Array.isArray(r.datos)) {
        throw new ErrorEquipos('GenieACS respondió algo que no es una lista', 'genieacs', 'http', r.status)
    }
    const docs = (r.datos as Array<Record<string, unknown>>).slice(0, MUESTRA_CLASES)
    const porClase = new Map<string, { modelo: string; fabricante: string | null; equipos: number }>()
    for (const doc of docs) {
        const id = (doc._deviceId ?? {}) as Record<string, unknown>
        const modelo = texto(id._ProductClass)?.trim()
        if (!modelo) continue
        const clave = modelo.toLowerCase()
        const actual = porClase.get(clave)
        if (actual) actual.equipos++
        else porClase.set(clave, { modelo, fabricante: texto(id._Manufacturer), equipos: 1 })
    }
    return {
        clases: [...porClase.values()],
        leidos: docs.length,
        truncado: (r.datos as unknown[]).length > MUESTRA_CLASES,
    }
}

/** El dispositivo por su serie (`DeviceID.SerialNumber`). */
export async function porSerie(config: ConfigGenieAcs, serie: string, servicioId: number | null) {
    const lista = await buscar(config, { '_deviceId._SerialNumber': serie }, servicioId)
    return lista[0] ?? null
}

/** El dispositivo por la MAC de su WAN (rutas del ejemplo de la documentación y su par TR-181). */
export async function porMac(config: ConfigGenieAcs, mac: string, servicioId: number | null) {
    const lista = await buscar(
        config,
        {
            $or: [
                {
                    'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANIPConnection.1.MACAddress':
                        mac,
                },
                {
                    'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.MACAddress':
                        mac,
                },
                { 'Device.Ethernet.Interface.1.MACAddress': mac },
            ],
        },
        servicioId,
    )
    return lista[0] ?? null
}

export async function porId(config: ConfigGenieAcs, id: string, servicioId: number | null) {
    const lista = await buscar(config, { _id: id }, servicioId)
    return lista[0] ?? null
}

/** Resultado de una tarea: aplicada en el acto, sin respuesta del equipo o rechazada por él. */
export type ResultadoTarea = 'aplicada' | 'sin_respuesta' | 'rechazada'

/**
 * Manda una tarea con connection request y espera su resultado. Si no se aplicó en esta sesión, la
 * tarea se borra de la cola de GenieACS (y su falla): así no se aplica sola en el próximo inform
 * después de que Argos ya contestó «fallido».
 */
export async function tarea(
    config: ConfigGenieAcs,
    dispositivo: string,
    cuerpo: Record<string, unknown>,
    servicioId: number | null,
): Promise<ResultadoTarea> {
    const id = encodeURIComponent(dispositivo)
    const r = await llamar<Record<string, unknown> | null>({
        sistema: 'genieacs',
        empresaId: config.empresaId ?? null,
        metodo: 'POST',
        base: config.url,
        ruta: `/devices/${id}/tasks?connection_request&timeout=${ESPERA_SESION_MS}`,
        cabeceras: cabeceras(config, true),
        ca: config.ca,
        cuerpo: JSON.stringify(cuerpo),
        cuerpoAuditado: cuerpo,
        servicioId,
        timeoutMs: TIMEOUT_TAREA_MS,
        reintentos: 0,
    })
    if (r.status === 200) return 'aplicada'
    const resultado: ResultadoTarea = /fault/i.test(r.statusText) ? 'rechazada' : 'sin_respuesta'
    const tareaId = r.datos && typeof r.datos === 'object' ? r.datos._id : null
    if (typeof tareaId === 'string' && tareaId) {
        for (const ruta of [
            `/tasks/${encodeURIComponent(tareaId)}`,
            ...(resultado === 'rechazada'
                ? [`/faults/${encodeURIComponent(`${dispositivo}:task_${tareaId}`)}`]
                : []),
        ]) {
            await llamar({
                sistema: 'genieacs',
                empresaId: config.empresaId ?? null,
                metodo: 'DELETE',
                base: config.url,
                ruta,
                cabeceras: cabeceras(config),
                ca: config.ca,
                servicioId,
                timeoutMs: TIMEOUT_LECTURA_MS,
                reintentos: 1,
            }).catch(() => undefined)
        }
    }
    return resultado
}

/** `setParameterValues` con el tipo `xsd:string` de cada valor. */
export function setParametros(valores: Array<[string, string]>): Record<string, unknown> {
    return { name: 'setParameterValues', parameterValues: valores.map(([p, v]) => [p, v, 'xsd:string']) }
}

// ── Un parámetro cualquiera (CATV por TR-069, lote T3c) ───────────────────────────────────────

/** Tipos de valor de `setParameterValues` que Argos admite para el CATV. */
export type TipoValorTr069 = 'xsd:boolean' | 'xsd:unsignedInt' | 'xsd:int' | 'xsd:string'

/** Ruta TR-069 válida: un parámetro (no un objeto ni un comodín) del modelo TR-098 o TR-181. */
export const RUTA_TR069 = /^(InternetGatewayDevice|Device)(\.[A-Za-z0-9_-]+)+$/

export interface LecturaParametro {
    dispositivo: string
    /** el ACS tiene el parámetro en su base (el equipo lo informó alguna vez) */
    existe: boolean
    valor: string | null
    escribible: boolean | null
    clase_producto: string | null
}

function lecturaDe(doc: Record<string, unknown>, ruta: string): LecturaParametro {
    let nodo: unknown = doc
    for (const parte of ruta.split('.')) {
        if (!nodo || typeof nodo !== 'object') {
            nodo = undefined
            break
        }
        nodo = (nodo as Record<string, unknown>)[parte]
    }
    const hoja = nodo && typeof nodo === 'object' ? (nodo as Record<string, unknown>) : null
    const existe = Boolean(hoja && '_value' in hoja)
    const v = existe ? hoja!._value : null
    const escribible = hoja && typeof hoja._writable === 'boolean' ? hoja._writable : null
    const id = (doc._deviceId ?? {}) as Record<string, unknown>
    return {
        dispositivo: String(doc._id),
        existe,
        valor: v === null || v === undefined ? null : typeof v === 'boolean' ? String(v) : String(v),
        escribible,
        clase_producto: texto(id._ProductClass),
    }
}

async function consultarParametro(
    config: ConfigGenieAcs,
    consulta: Record<string, unknown>,
    ruta: string,
    servicioId: number | null,
): Promise<LecturaParametro | null> {
    const proyeccion = ['_id', '_deviceId', ruta].join(',')
    const r = await llamar<unknown>({
        sistema: 'genieacs',
        empresaId: config.empresaId ?? null,
        metodo: 'GET',
        base: config.url,
        ruta: `/devices/?query=${encodeURIComponent(JSON.stringify(consulta))}&projection=${encodeURIComponent(proyeccion)}&limit=1`,
        cabeceras: cabeceras(config),
        ca: config.ca,
        servicioId,
        timeoutMs: TIMEOUT_LECTURA_MS,
    })
    const lista = Array.isArray(r.datos) ? (r.datos as Array<Record<string, unknown>>) : []
    return lista[0] ? lecturaDe(lista[0], ruta) : null
}

/** El valor guardado de `ruta` en el dispositivo `id` (sin hablar con el equipo). null: no existe el equipo. */
export function leerParametro(config: ConfigGenieAcs, id: string, ruta: string, servicioId: number | null) {
    return consultarParametro(config, { _id: id }, ruta, servicioId)
}

/** Un dispositivo de la clase de producto `modelo` con el valor guardado de `ruta` (o null). */
export function parametroDeModelo(config: ConfigGenieAcs, modelo: string, ruta: string) {
    return consultarParametro(config, { '_deviceId._ProductClass': modelo }, ruta, null)
}

/** `setParameterValues` de un valor con su tipo (el CATV suele ser `xsd:boolean`). */
export function setParametroTipado(
    ruta: string,
    dato: string,
    tipo: TipoValorTr069,
): Record<string, unknown> {
    return { name: 'setParameterValues', parameterValues: [[ruta, dato, tipo]] }
}

/** `getParameterValues`: el ACS pide el valor al equipo y lo guarda (para leerlo después). */
export function getParametros(rutas: string[]): Record<string, unknown> {
    return { name: 'getParameterValues', parameterNames: rutas }
}

/** ¿El valor leído es el esperado? Los booleanos de TR-069 llegan como `true`/`false` o `1`/`0`. */
export function mismoValorTr069(leido: string | null, esperado: string): boolean {
    if (leido === null) return false
    const norma = (v: string) => {
        const x = v.trim().toLowerCase()
        return x === 'true' ? '1' : x === 'false' ? '0' : x
    }
    return norma(leido) === norma(esperado)
}
