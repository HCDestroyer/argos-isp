import db from '@adonisjs/lucid/services/db'
import { smtpDeLaboratorio } from '#operacion/demo/integraciones_reales'

/**
 * Apaga por un rato lo que la revisión de integraciones reales de la demo encontraría y que dejaron
 * otras suites en la base compartida (FEL con INFILE, correo o Telegram, Iris, Horus, Nodo, SmartOLT, ACS, routers en 10.255.0.0/16), y devuelve cómo dejarlo como estaba. Ninguna de esas tablas es `ledger.*` ni
 * `audit.*`. Las pruebas de la demo lo usan para partir de una instalación «de laboratorio».
 */
export async function sinIntegracionesReales(): Promise<() => Promise<void>> {
    const fel = (await db
        .from('fiscal.fel_configuracion')
        .whereNotNull('proveedor')
        .whereNot('proveedor', 'falso')
        .select('empresa_id', 'proveedor', 'ambiente', 'modo')) as Array<{
        empresa_id: number
        proveedor: string
        ambiente: string
        modo: string
    }>
    for (const f of fel) {
        await db
            .from('fiscal.fel_configuracion')
            .where('empresa_id', f.empresa_id)
            .update({ proveedor: null, modo: 'desactivada' })
    }
    const canales = (await db
        .from('notify.configuracion_canales')
        .select(
            'id',
            'correo_activo',
            'smtp_host',
            'telegram_clientes_activo',
            'telegram_alertas_activo',
        )) as Array<{
        id: number
        correo_activo: boolean
        smtp_host: string | null
        telegram_clientes_activo: boolean
        telegram_alertas_activo: boolean
    }>
    for (const c of canales) {
        await db
            .from('notify.configuracion_canales')
            .where('id', c.id)
            .update({
                correo_activo: c.correo_activo && smtpDeLaboratorio(c.smtp_host),
                telegram_clientes_activo: false,
                telegram_alertas_activo: false,
            })
    }
    const entorno = { SMTP_HOST: process.env.SMTP_HOST, TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN }
    if (!smtpDeLaboratorio(process.env.SMTP_HOST)) process.env.SMTP_HOST = '127.0.0.1'
    delete process.env.TELEGRAM_BOT_TOKEN
    const conectores: Array<{ tabla: string; activo: boolean }> = []
    for (const tabla of ['integraciones.iris_conector', 'integraciones.horus_conector']) {
        const fila = (await db.from(tabla).where('id', 1).select('activo').first()) as {
            activo: boolean
        } | null
        if (fila) {
            conectores.push({ tabla, activo: fila.activo })
            await db.from(tabla).where('id', 1).update({ activo: false })
        }
    }
    // Nodo (IPTV), SmartOLT y ACS encendidos por otras suites
    const apagados: Array<{ tabla: string; ids: number[] }> = []
    for (const [tabla, clave] of [
        ['integraciones.nodo_conectores', 'empresa_id'],
        ['integraciones.smartolt_instancias', 'id'],
        ['integraciones.acs_config', 'empresa_id'],
    ] as const) {
        const filas = (await db.from(tabla).where('activo', true).select(`${clave} as k`)) as Array<{
            k: number
        }>
        const ids = filas.map((f) => Number(f.k))
        if (ids.length > 0) {
            await db.from(tabla).whereIn(clave, ids).update({ activo: false })
            apagados.push({ tabla, ids })
        }
    }
    // routers de otras suites (tests/network/*) en la red de los routers inventados de la demo
    // (10.255.0.0/16): se apartan a la red de pruebas 198.18.0.0/15 (host y NAS, único) y vuelven
    const apartados = (await db
        .from('network.routers')
        .whereRaw(`host ~ '^10\\.255\\.' OR nas_ip::text ~ '^10\\.255\\.'`)
        .select('id', 'host', db.raw('host(nas_ip) AS nas_ip'))) as Array<{
        id: number
        host: string
        nas_ip: string
    }>
    for (const r of apartados) {
        const id = Number(r.id)
        const ip = `198.${18 + ((id >> 16) & 1)}.${(id >> 8) & 255}.${id & 255}`
        await db.from('network.routers').where('id', id).update({ host: ip, nas_ip: ip })
    }

    return async () => {
        for (const r of apartados) {
            await db.from('network.routers').where('id', r.id).update({ host: r.host, nas_ip: r.nas_ip })
        }
        for (const f of fel) {
            await db
                .from('fiscal.fel_configuracion')
                .where('empresa_id', f.empresa_id)
                .update({ proveedor: f.proveedor, ambiente: f.ambiente, modo: f.modo })
        }
        for (const c of canales) {
            await db.from('notify.configuracion_canales').where('id', c.id).update({
                correo_activo: c.correo_activo,
                telegram_clientes_activo: c.telegram_clientes_activo,
                telegram_alertas_activo: c.telegram_alertas_activo,
            })
        }
        for (const [clave, valor] of Object.entries(entorno)) {
            if (valor === undefined) delete process.env[clave]
            else process.env[clave] = valor
        }
        for (const c of conectores) await db.from(c.tabla).where('id', 1).update({ activo: c.activo })
        for (const a of apagados) {
            const clave = a.tabla === 'integraciones.smartolt_instancias' ? 'id' : 'empresa_id'
            await db.from(a.tabla).whereIn(clave, a.ids).update({ activo: true })
        }
    }
}
