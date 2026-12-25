import { test } from '@japa/runner'
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, usuarioConRoles } from '#tests/ayudas'
import { ROLES_BASE } from '#core/permisos'
import { saludSistema } from '#monitoreo/salud'
import { registrarCanal, reiniciarCanales } from '#notify/canales/registro'
import { fijarChatEquipo } from '#notify/alertas'
import { recargarConfiguracion } from '#notify/configuracion'
import { ConsumidorAlertas } from '#notify/consumidor_alertas'
import ConfigurarNotificaciones from '#notify/actions/configurar_notificaciones'
import { CanalFalso, ColaFalsa, eventoOutbox } from '#tests/notify/ayudas_notify'
import { ejecutarSincronizarRespaldos } from '#operacion/respaldos/cron'
import { ESPERA_DESPACHO_MS } from '#operacion/actions/sincronizar_respaldos'
import type { RespaldoAgente, TrabajoAgente } from '#operacion/respaldos/agente'

/**
 * Respaldos desde el panel (E1–E4 de `contratos/respaldos-y-migracion.md`). El servicio `backup` se
 * simula con un agente HTTP en el proceso que habla el mismo protocolo que `infra/backups/agente.mjs`
 * (sus pruebas propias: `node --test infra/backups/agente.test.mjs`).
 */

const TOKEN = 'token-del-agente-de-pruebas-0123456789'

class AgenteSimulado {
    servidor: Server | null = null
    respaldos: RespaldoAgente[] = []
    trabajos: TrabajoAgente[] = []
    cifrado = true
    remoto = false
    ocupado = false
    /** BACKUP_HORA que informa el agente; undefined = agente anterior al campo */
    horaUtc: string | null | undefined = '03:13'
    contenido = Buffer.alloc(0)
    peticiones: string[] = []

    url() {
        return `http://127.0.0.1:${(this.servidor!.address() as AddressInfo).port}`
    }

    async iniciar() {
        this.servidor = createServer((req, res) => void this.atender(req, res))
        await new Promise<void>((r) => this.servidor!.listen(0, '127.0.0.1', r))
    }

    async detener() {
        await new Promise<void>((r) => (this.servidor ? this.servidor.close(() => r()) : r()))
        this.servidor = null
    }

    reiniciar() {
        this.respaldos = []
        this.trabajos = []
        this.cifrado = true
        this.remoto = false
        this.ocupado = false
        this.horaUtc = '03:13'
        this.peticiones = []
        this.contenido = Buffer.from('age-encryption.org/v1\n' + 'x'.repeat(200_000))
    }

    archivo(clave: string, extra: Partial<RespaldoAgente> = {}): RespaldoAgente {
        const marca = /(\d{8}T\d{6}Z)/.exec(clave)![1]!
        const r: RespaldoAgente = {
            clave,
            origen: clave.endsWith('-manual') ? 'manual' : 'programado',
            fecha: `${marca.slice(0, 4)}-${marca.slice(4, 6)}-${marca.slice(6, 8)}T${marca.slice(9, 11)}:${marca.slice(11, 13)}:${marca.slice(13, 15)}Z`,
            archivo: `${clave}.dump.age`,
            tamano_bytes: this.contenido.length,
            cifrado: true,
            sha256: createHash('sha256').update(this.contenido).digest('hex'),
            verificado: true,
            ubicacion: 'local',
            version: '1.38.0',
            ultima_migracion: '1797141447278_create_respaldos_table',
            filas_total: 1234,
            trabajo: null,
            comprobantes: null,
            ...extra,
        }
        this.respaldos.unshift(r)
        return r
    }

    /** El trabajo `id` termina bien: queda su archivo `-manual`. */
    terminar(id: string, clave: string) {
        const t = this.trabajos.find((x) => x.id === id)!
        this.archivo(clave, { trabajo: id })
        Object.assign(t, { estado: 'listo', clave, fin: new Date().toISOString() })
    }

    private json(res: ServerResponse, status: number, cuerpo: unknown) {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(cuerpo))
    }

    private async atender(req: IncomingMessage, res: ServerResponse) {
        const url = new URL(req.url!, 'http://x')
        this.peticiones.push(`${req.method} ${url.pathname}${url.search}`)
        if (req.headers.authorization !== `Bearer ${TOKEN}`) {
            return this.json(res, 401, { codigo: 'no_autorizado' })
        }
        if (url.pathname === '/salud') {
            return this.json(res, 200, {
                version: '1.38.0',
                cifrado: this.cifrado,
                remoto: this.remoto,
                retencion_dias: 14,
                ...(this.horaUtc === undefined ? {} : { hora_diaria_utc: this.horaUtc }),
                en_curso: this.ocupado ? 'otro' : null,
            })
        }
        if (url.pathname === '/respaldos' && req.method === 'GET') {
            return this.json(res, 200, { data: this.respaldos })
        }
        if (url.pathname === '/trabajos' && req.method === 'GET') {
            return this.json(res, 200, { data: this.trabajos })
        }
        if (url.pathname === '/trabajos' && req.method === 'POST') {
            let texto = ''
            for await (const parte of req) texto += parte
            const { id } = JSON.parse(texto) as { id: string }
            const existente = this.trabajos.find((x) => x.id === id)
            if (existente) return this.json(res, 200, { trabajo: existente })
            if (this.ocupado) return this.json(res, 409, { codigo: 'ocupado' })
            const trabajo: TrabajoAgente = {
                id,
                origen: 'manual',
                estado: 'en_curso',
                inicio: new Date().toISOString(),
                fin: null,
                clave: null,
                causa: null,
                aviso: null,
            }
            this.trabajos.unshift(trabajo)
            return this.json(res, 202, { trabajo })
        }
        const m = /^\/respaldos\/([^/]+)(\/archivo)?$/.exec(url.pathname)
        if (m) {
            const r = this.respaldos.find((x) => x.clave === decodeURIComponent(m[1]!))
            if (!r) return this.json(res, 404, { codigo: 'no_existe' })
            if (m[2]) {
                if (!r.cifrado) return this.json(res, 409, { codigo: 'sin_cifrar' })
                const total = this.contenido.length
                const rango = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
                const inicio = rango ? Number(rango[1]) : 0
                if (inicio >= total) {
                    res.writeHead(416, { 'content-range': `bytes */${total}` })
                    return res.end()
                }
                res.writeHead(rango ? 206 : 200, {
                    'content-type': 'application/octet-stream',
                    'content-length': total - inicio,
                    'x-archivo': r.archivo,
                    'x-sha256': r.sha256 ?? '',
                    ...(rango ? { 'content-range': `bytes ${inicio}-${total - 1}/${total}` } : {}),
                })
                return res.end(this.contenido.subarray(inicio))
            }
            if (req.method === 'DELETE') {
                if (!r.clave.endsWith('-manual')) return this.json(res, 409, { codigo: 'automatico' })
                this.respaldos = this.respaldos.filter((x) => x !== r)
                return this.json(res, 200, {
                    borrados: [r.archivo, `${r.archivo}.sha256`],
                    remoto: 'sin_remoto',
                })
            }
        }
        return this.json(res, 404, { codigo: 'no_existe' })
    }
}

/** outbox es inmutable: cada prueba mira solo lo emitido después de su marca */
let marcaOutbox = 0

async function eventos(evento: string) {
    return (await db
        .from('audit.outbox')
        .where('evento', evento)
        .where('id', '>', marcaOutbox)
        .orderBy('id', 'asc')) as Array<{
        payload: Record<string, unknown>
    }>
}

async function fila(id: number) {
    return (await db.from('core.respaldos').where('id', id).firstOrFail()) as Record<string, unknown>
}

test.group('operacion · respaldos desde el panel (fase E)', (group) => {
    const simulado = new AgenteSimulado()
    let admin = ''
    let adminId = 0
    let lectura = ''
    const previo = { url: process.env.BACKUP_AGENTE_URL, token: process.env.BACKUP_AGENTE_TOKEN }

    group.setup(async () => {
        await simulado.iniciar()
        const a = await usuarioConRoles(['admin'])
        admin = a.token
        adminId = a.usuario.id
        const l = await usuarioConRoles(['lectura'])
        lectura = l.token
        return async () => {
            await simulado.detener()
            // salud lee el último `listo` de la tabla cuando la API no ve BACKUP_DIR
            await db.rawQuery('DELETE FROM core.respaldos')
            for (const [k, v] of [
                ['BACKUP_AGENTE_URL', previo.url],
                ['BACKUP_AGENTE_TOKEN', previo.token],
            ] as const) {
                if (v === undefined) delete process.env[k]
                else process.env[k] = v
            }
        }
    })

    group.each.setup(async () => {
        simulado.reiniciar()
        process.env.BACKUP_AGENTE_URL = simulado.url()
        process.env.BACKUP_AGENTE_TOKEN = TOKEN
        await db.rawQuery('DELETE FROM core.respaldos')
        const filas = (await db.from('audit.outbox').max('id as max')) as Array<{ max: number | null }>
        marcaOutbox = Number(filas[0]?.max ?? 0)
    })

    test('permisos: solo admin (lectura no ve respaldos aunque tenga los .ver)', async ({
        client,
        assert,
    }) => {
        for (const p of ['respaldos.ver', 'respaldos.crear', 'respaldos.descargar', 'respaldos.borrar']) {
            assert.include(ROLES_BASE.admin!.permisos, p)
            for (const [rol, def] of Object.entries(ROLES_BASE)) {
                if (rol !== 'admin') assert.notInclude(def.permisos, p, `${rol} no debe tener ${p}`)
            }
        }
        await estado(client.get('/api/v1/respaldos').bearerToken(lectura), 403)
        await estado(client.post('/api/v1/respaldos').bearerToken(lectura), 403)
    })

    test('sin agente configurado: 503 visible y nada pedido; la lista lo dice', async ({
        client,
        assert,
    }) => {
        delete process.env.BACKUP_AGENTE_TOKEN
        const r = await estado(client.post('/api/v1/respaldos').bearerToken(admin), 503)
        assert.include(r.header('content-type'), 'application/problem+json')
        assert.equal(r.body().type.split(':').at(-1), 'respaldos_no_configurado')
        assert.lengthOf(await db.from('core.respaldos'), 0)
        const lista = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
        assert.deepInclude(lista.body().servicio, { configurado: false, disponible: false })
        assert.deepEqual(lista.body().data, [])
    })

    test('agente caído: 503 respaldos_servicio_no_responde, sin pedido y con el error auditado', async ({
        client,
        assert,
    }) => {
        await simulado.detener()
        try {
            const r = await estado(client.post('/api/v1/respaldos').bearerToken(admin), 503)
            assert.equal(r.body().type.split(':').at(-1), 'respaldos_servicio_no_responde')
            assert.lengthOf(await db.from('core.respaldos'), 0)
            const auditada = await db
                .from('audit.acciones')
                .where('accion', 'respaldos.crear')
                .where('actor_id', adminId)
                .orderBy('id', 'desc')
                .first()
            assert.equal(auditada.resultado, 'error')
            const lista = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
            assert.isFalse(lista.body().servicio.disponible)
            assert.match(lista.body().servicio.error, /no respondió|no contestó|ECONNREFUSED|sin conexión/)
            assert.isNull(lista.body().servicio.hora_diaria)
        } finally {
            await simulado.iniciar()
            process.env.BACKUP_AGENTE_URL = simulado.url()
        }
    })

    test('E1: respaldar ahora → en curso en el servicio; uno a la vez; al terminar listo con respaldo.creado', async ({
        client,
        assert,
    }) => {
        const r = await estado(client.post('/api/v1/respaldos').bearerToken(admin), 202)
        const pedido = r.body()
        assert.equal(pedido.estado, 'en_curso')
        assert.equal(pedido.origen, 'manual')
        assert.deepEqual(pedido.solicitado_por.id, adminId)
        assert.include(simulado.peticiones, 'POST /trabajos')
        assert.equal(simulado.trabajos[0]!.id, `m-${pedido.id}`)

        // otro pedido (en cualquier instancia de la API) mientras corre: 409
        const otro = await estado(client.post('/api/v1/respaldos').bearerToken(admin), 409)
        assert.equal(otro.body().type.split(':').at(-1), 'respaldo_en_curso')

        const auditada = await db
            .from('audit.acciones')
            .where('accion', 'respaldos.crear')
            .where('resultado', 'ok')
            .orderBy('id', 'desc')
            .first()
        assert.equal(auditada.actor_id, adminId)
        assert.equal(auditada.entidad_tipo, 'respaldo')
        assert.equal(Number(auditada.entidad_id), pedido.id)

        simulado.terminar(`m-${pedido.id}`, 'argosisp-20261213T150000Z-manual')
        const lista = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
        assert.deepInclude(lista.body().servicio, {
            configurado: true,
            disponible: true,
            cifrado: true,
            hora_diaria: '21:13',
        })
        const listo = lista.body().data.find((x: { id: number }) => x.id === pedido.id)
        assert.include(listo, {
            estado: 'listo',
            clave: 'argosisp-20261213T150000Z-manual',
            cifrado: true,
            verificado: true,
            ubicacion: 'local',
            descargable: true,
            borrable: true,
            archivo: 'argosisp-20261213T150000Z-manual.dump.age',
        })
        assert.equal(listo.tamano_bytes, simulado.contenido.length)
        const creados = await eventos('respaldo.creado')
        assert.lengthOf(creados, 1)
        assert.include(creados[0]!.payload, { respaldo_id: pedido.id, origen: 'manual', cifrado: true })

        // sincronizar otra vez no duplica nada ni deja fila de auditoría
        const antes = await db.from('audit.acciones').where('accion', 'respaldos.sincronizar').count('* as n')
        const s = await ejecutarSincronizarRespaldos()
        assert.equal(s.cambios, 0)
        const despues = await db
            .from('audit.acciones')
            .where('accion', 'respaldos.sincronizar')
            .count('* as n')
        assert.equal(despues[0].n, antes[0].n)
        assert.lengthOf(await eventos('respaldo.creado'), 1)
        // y ya se puede pedir otro
        await estado(client.post('/api/v1/respaldos').bearerToken(admin), 202)
    })

    test('E1: con el respaldo diario corriendo el pedido espera y el cron lo despacha al terminar', async ({
        client,
        assert,
    }) => {
        simulado.ocupado = true
        const r = await estado(client.post('/api/v1/respaldos').bearerToken(admin), 202)
        assert.equal(r.body().estado, 'solicitado')
        assert.match(r.body().aviso, /otro respaldo en curso/)
        simulado.ocupado = false
        await ejecutarSincronizarRespaldos()
        const f = await fila(r.body().id)
        assert.equal(f.estado, 'en_curso')
        assert.equal(f.trabajo_id, `m-${r.body().id}`)
        assert.isNull(f.aviso)
    })

    test('E1: el pedido que el servicio no acepta en el plazo falla visible con respaldo.fallido', async ({
        client,
        assert,
    }) => {
        simulado.ocupado = true
        const respId = await estado(client.post('/api/v1/respaldos').bearerToken(admin), 202)
        const { id } = respId.body()
        await simulado.detener()
        try {
            await db
                .from('core.respaldos')
                .where('id', id)
                .update({ solicitado_en: new Date(Date.now() - ESPERA_DESPACHO_MS - 60_000) })
            const s = await ejecutarSincronizarRespaldos()
            assert.isFalse(s.disponible)
            const f = await fila(id)
            assert.equal(f.estado, 'fallido')
            assert.match(String(f.causa), /no respondió/)
            const fallidos = await eventos('respaldo.fallido')
            assert.lengthOf(fallidos, 1)
            assert.include(fallidos[0]!.payload, { respaldo_id: id, origen: 'manual' })
        } finally {
            await simulado.iniciar()
            process.env.BACKUP_AGENTE_URL = simulado.url()
        }
    })

    test('E1: un respaldo manual que falla en el servicio queda fallido con su causa', async ({
        client,
        assert,
    }) => {
        const respId = await estado(client.post('/api/v1/respaldos').bearerToken(admin), 202)
        const { id } = respId.body()
        Object.assign(simulado.trabajos[0]!, {
            estado: 'fallido',
            fin: new Date().toISOString(),
            causa: 'Falló: pg_dump de la base (código 1). Detalle en el registro del servicio backup',
        })
        const lista = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
        const f = lista.body().data.find((x: { id: number }) => x.id === id)
        assert.equal(f.estado, 'fallido')
        assert.match(f.causa, /pg_dump/)
        assert.isFalse(f.descargable)
        assert.lengthOf(await eventos('respaldo.fallido'), 1)
    })

    test('E2: respaldos diarios, los ya existentes, los fallidos y los que borró la retención', async ({
        client,
        assert,
    }) => {
        // diario terminado (trabajo p-*), diario fallido y un archivo anterior a esta versión (sin trabajo)
        simulado.trabajos.push(
            {
                id: 'p-20261213t031300z',
                origen: 'programado',
                estado: 'listo',
                inicio: '2026-12-13T03:13:00Z',
                fin: '2026-12-13T03:14:00Z',
                clave: 'argosisp-20261213T031300Z',
                causa: null,
                aviso: null,
            },
            {
                id: 'p-20261212t031300z',
                origen: 'programado',
                estado: 'fallido',
                inicio: '2026-12-12T03:13:00Z',
                fin: '2026-12-12T03:13:05Z',
                clave: null,
                causa: 'Falló: cifrado con age (código 1). Detalle en el registro del servicio backup',
                aviso: null,
            },
        )
        simulado.archivo('argosisp-20261201T031300Z', {
            cifrado: false,
            archivo: 'argosisp-20261201T031300Z.dump',
        })
        simulado.archivo('argosisp-20261213T031300Z', {
            trabajo: 'p-20261213t031300z',
            ubicacion: 'solo_local',
        })

        const lista = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
        const data = lista.body().data as Array<Record<string, unknown>>
        assert.lengthOf(data, 3)
        const diario = data.find((x) => x.clave === 'argosisp-20261213T031300Z')!
        assert.include(diario, {
            origen: 'programado',
            estado: 'listo',
            ubicacion: 'solo_local',
            borrable: false,
        })
        assert.isNull(diario.solicitado_por)
        const viejo = data.find((x) => x.clave === 'argosisp-20261201T031300Z')!
        assert.include(viejo, { estado: 'listo', cifrado: false, descargable: false })
        const fallido = data.find((x) => x.estado === 'fallido')!
        assert.include(fallido, { origen: 'programado' })
        assert.match(String(fallido.causa), /age/)

        // eventos: el diario terminado y el fallido; el anterior a esta versión se registra sin evento
        assert.lengthOf(await eventos('respaldo.creado'), 1)
        assert.lengthOf(await eventos('respaldo.fallido'), 1)

        // la copia remota se reintentó: cambia la ubicación sin evento nuevo
        simulado.respaldos.find((x) => x.clave === 'argosisp-20261213T031300Z')!.ubicacion = 'local_y_remoto'
        // la retención borró el viejo
        simulado.respaldos = simulado.respaldos.filter((x) => x.clave !== 'argosisp-20261201T031300Z')
        const otra = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
        const claves = (otra.body().data as Array<{ clave: string }>).map((x) => x.clave)
        assert.notInclude(claves, 'argosisp-20261201T031300Z')
        const expirados = await estado(
            client.get('/api/v1/respaldos?estado=expirado').bearerToken(admin),
            200,
        )
        assert.equal(expirados.body().data[0].clave, 'argosisp-20261201T031300Z')
        assert.equal(
            otra.body().data.find((x: { clave: string }) => x.clave === 'argosisp-20261213T031300Z')
                .ubicacion,
            'local_y_remoto',
        )
        assert.lengthOf(await eventos('respaldo.creado'), 1)

        // paginación por cursor
        const p1 = await estado(client.get('/api/v1/respaldos?limit=1').bearerToken(admin), 200)
        assert.lengthOf(p1.body().data, 1)
        assert.isString(p1.body().nextCursor)
        const p2 = await estado(
            client.get(`/api/v1/respaldos?limit=1&cursor=${p1.body().nextCursor}`).bearerToken(admin),
            200,
        )
        assert.notEqual(p2.body().data[0].id, p1.body().data[0].id)
    })

    test('E3: descarga en flujo con X-Sha256, por rango (206), auditada con IP; .sha256', async ({
        client,
        assert,
    }) => {
        simulado.archivo('argosisp-20261213T031300Z')
        const respData = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
        const { data } = respData.body()
        const r = data[0]

        const peticion = client
            .get(`/api/v1/respaldos/${r.id}/descarga`)
            .bearerToken(admin)
            .header('User-Agent', 'navegador-de-prueba')
        peticion.request.responseType('blob')
        const descarga = await estado(peticion, 200)
        assert.equal(descarga.header('content-type'), 'application/octet-stream')
        assert.include(descarga.header('content-disposition'), 'argosisp-20261213T031300Z.dump.age')
        assert.equal(descarga.header('x-sha256'), r.sha256)
        assert.equal(Number(descarga.header('content-length')), simulado.contenido.length)
        assert.isTrue((descarga.body() as Buffer).equals(simulado.contenido))

        const parcial = client
            .get(`/api/v1/respaldos/${r.id}/descarga`)
            .bearerToken(admin)
            .header('Range', 'bytes=100-')
        parcial.request.responseType('blob')
        const resto = await estado(parcial, 206)
        assert.equal(
            resto.header('content-range'),
            `bytes 100-${simulado.contenido.length - 1}/${simulado.contenido.length}`,
        )
        assert.isTrue((resto.body() as Buffer).equals(simulado.contenido.subarray(100)))

        const auditadas = await db
            .from('audit.acciones')
            .where('accion', 'respaldos.descargar')
            .where('entidad_id', r.id)
            .where('resultado', 'ok')
            .orderBy('id', 'asc')
        assert.lengthOf(auditadas, 2)
        assert.equal(auditadas[0].actor_id, adminId)
        assert.isString(auditadas[0].entrada.ip)
        assert.equal(auditadas[0].entrada.user_agent, 'navegador-de-prueba')
        assert.equal(auditadas[1].entrada.rango, 'bytes=100-')
        // el evento solo al empezar desde el byte 0
        const descargados = await eventos('respaldo.descargado')
        assert.lengthOf(descargados, 1)
        assert.deepEqual(descargados[0]!.payload, { respaldo_id: r.id, usuario_id: adminId, parte: 'dump' })

        const suma = await estado(client.get(`/api/v1/respaldos/${r.id}/sha256`).bearerToken(admin), 200)
        assert.equal(suma.text(), `${r.sha256}  argosisp-20261213T031300Z.dump.age\n`)

        await estado(client.get(`/api/v1/respaldos/${r.id}/descarga`).bearerToken(lectura), 403)
        const fuera = client
            .get(`/api/v1/respaldos/${r.id}/descarga`)
            .bearerToken(admin)
            .header('Range', 'bytes=9999999-')
        await estado(fuera, 416)
        await estado(
            client.get(`/api/v1/respaldos/${r.id}/descarga?parte=comprobantes`).bearerToken(admin),
            404,
        )
    })

    test('E3: sin cifrar o sin destinatarios age la descarga se rechaza con error claro', async ({
        client,
        assert,
    }) => {
        simulado.archivo('argosisp-20261201T031300Z', {
            cifrado: false,
            archivo: 'argosisp-20261201T031300Z.dump',
        })
        simulado.archivo('argosisp-20261213T031300Z')
        const respData = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
        const { data } = respData.body()
        const plano = data.find((x: { cifrado: boolean }) => !x.cifrado)
        const cifrado = data.find((x: { cifrado: boolean }) => x.cifrado)

        const r1 = await estado(client.get(`/api/v1/respaldos/${plano.id}/descarga`).bearerToken(admin), 409)
        assert.equal(r1.body().type.split(':').at(-1), 'respaldo_sin_cifrar')

        simulado.cifrado = false
        const r2 = await estado(
            client.get(`/api/v1/respaldos/${cifrado.id}/descarga`).bearerToken(admin),
            409,
        )
        assert.equal(r2.body().type.split(':').at(-1), 'respaldo_sin_destinatarios')
        assert.notInclude(simulado.peticiones, `GET /respaldos/${cifrado.clave}/archivo?parte=dump`)
        assert.lengthOf(await eventos('respaldo.descargado'), 0)
        // el intento queda auditado como error
        const intento = await db
            .from('audit.acciones')
            .where('accion', 'respaldos.descargar')
            .where('entidad_id', cifrado.id)
            .first()
        assert.equal(intento.resultado, 'error')
    })

    test('hora del diario: BACKUP_HORA (UTC) del agente en hora de Guatemala; null si no la informa', async ({
        client,
        assert,
    }) => {
        const hora = async () => {
            const r = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
            return r.body().servicio.hora_diaria
        }
        simulado.horaUtc = '05:40'
        assert.equal(await hora(), '23:40')
        simulado.horaUtc = '23:59'
        assert.equal(await hora(), '17:59')
        simulado.horaUtc = null
        assert.isNull(await hora())
        simulado.horaUtc = undefined
        assert.isNull(await hora())
        simulado.horaUtc = '25:00'
        assert.isNull(await hora())
    })

    test('E4: borrar solo manuales y con la clave escrita; los automáticos no', async ({
        client,
        assert,
    }) => {
        simulado.archivo('argosisp-20261213T031300Z')
        simulado.archivo('argosisp-20261213T150000Z-manual')
        const respData = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
        const { data } = respData.body()
        const auto = data.find((x: { origen: string }) => x.origen === 'programado')
        const manual = data.find((x: { origen: string }) => x.origen === 'manual')

        const r1 = await estado(
            client
                .post(`/api/v1/respaldos/${auto.id}/borrar`)
                .bearerToken(admin)
                .json({ confirmacion: auto.clave, motivo: 'Respaldo de prueba antes de migrar' }),
            409,
        )
        assert.equal(r1.body().type.split(':').at(-1), 'respaldo_automatico')
        await estado(
            client
                .post(`/api/v1/respaldos/${manual.id}/borrar`)
                .bearerToken(admin)
                .json({ confirmacion: 'si', motivo: 'Respaldo de prueba antes de migrar' }),
            422,
        )
        await estado(
            client
                .post(`/api/v1/respaldos/${manual.id}/borrar`)
                .bearerToken(lectura)
                .json({ confirmacion: manual.clave, motivo: 'Respaldo de prueba antes de migrar' }),
            403,
        )
        // sin motivo, o con menos de 5 caracteres: 422 y nada borrado
        const sinMotivo = await estado(
            client
                .post(`/api/v1/respaldos/${manual.id}/borrar`)
                .bearerToken(admin)
                .json({ confirmacion: manual.clave }),
            422,
        )
        assert.include(
            sinMotivo.body().errors.map((e: { field: string }) => e.field),
            'motivo',
        )
        await estado(
            client
                .post(`/api/v1/respaldos/${manual.id}/borrar`)
                .bearerToken(admin)
                .json({ confirmacion: manual.clave, motivo: '  abc  ' }),
            422,
        )
        await estado(
            client
                .post(`/api/v1/respaldos/${manual.id}/borrar`)
                .bearerToken(admin)
                .json({ confirmacion: manual.clave, motivo: 'x'.repeat(501) }),
            422,
        )
        assert.lengthOf(simulado.respaldos, 2)

        const ok = await estado(
            client
                .post(`/api/v1/respaldos/${manual.id}/borrar`)
                .bearerToken(admin)
                .json({ confirmacion: manual.clave, motivo: 'Respaldo de prueba antes de migrar' }),
            200,
        )
        assert.include(ok.body(), { estado: 'borrado', borrable: false, descargable: false })
        assert.equal(ok.body().borrado_por.id, adminId)
        assert.include(simulado.peticiones, `DELETE /respaldos/${manual.clave}`)
        assert.lengthOf(simulado.respaldos, 1)
        const borrados = await eventos('respaldo.borrado')
        assert.lengthOf(borrados, 1)
        assert.deepEqual(borrados[0]!.payload, {
            respaldo_id: manual.id,
            clave: manual.clave,
            usuario_id: adminId,
            motivo: 'Respaldo de prueba antes de migrar',
        })
        const auditada = await db
            .from('audit.acciones')
            .where('accion', 'respaldos.borrar')
            .where('resultado', 'ok')
            .orderBy('id', 'desc')
            .first()
        assert.equal(auditada.entrada.motivo, 'Respaldo de prueba antes de migrar')
        assert.equal(auditada.entrada.auditoria.motivo, 'Respaldo de prueba antes de migrar')
        const cambio = await db
            .from('audit.cambios')
            .where('entidad_tipo', 'respaldo')
            .where('entidad_id', manual.id)
            .first()
        assert.equal(cambio.campo, 'estado')

        // ya borrado: no se borra dos veces y no reaparece como expirado al sincronizar
        await estado(
            client
                .post(`/api/v1/respaldos/${manual.id}/borrar`)
                .bearerToken(admin)
                .json({ confirmacion: manual.clave, motivo: 'Respaldo de prueba antes de migrar' }),
            409,
        )
        await ejecutarSincronizarRespaldos()
        const final = await fila(manual.id)
        assert.equal(final.estado, 'borrado')
    })

    test('seguridad INF-1: un admin de una sola empresa (con otras activas) no pide, baja ni borra respaldos', async ({
        client,
        assert,
    }) => {
        // el respaldo es la base de todas las empresas: sin acceso total, 403 y nada pedido ni borrado
        const [otra] = (await db
            .table('core.empresas')
            .insert({ nombre_comercial: `Otra ${Date.now()}`, activa: true })
            .returning('id')) as Array<{ id: number }>
        const acotado = await usuarioConRoles(['admin'])
        await db.from('core.usuarios').where('id', acotado.usuario.id).update({ alcance_global: false })
        await db.table('core.usuarios_empresas').insert({ usuario_id: acotado.usuario.id, empresa_id: 1 })
        try {
            simulado.archivo('argosisp-20261213T150000Z-manual')
            const lista = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
            const manual = lista.body().data[0]
            const pedido = await estado(
                client.post('/api/v1/respaldos').bearerToken(acotado.token).header('X-Empresa-Id', '1'),
                403,
            )
            assert.equal(pedido.body().type.split(':').at(-1), 'empresa_no_permitida')
            assert.notInclude(simulado.peticiones, 'POST /trabajos')
            await estado(
                client
                    .get(`/api/v1/respaldos/${manual.id}/descarga`)
                    .bearerToken(acotado.token)
                    .header('X-Empresa-Id', '1'),
                403,
            )
            await estado(
                client
                    .post(`/api/v1/respaldos/${manual.id}/borrar`)
                    .bearerToken(acotado.token)
                    .header('X-Empresa-Id', '1')
                    .json({ confirmacion: manual.clave, motivo: 'Intento desde otra empresa' }),
                403,
            )
            const sigue = await fila(manual.id)
            assert.equal(sigue.estado, 'listo')
            assert.isFalse(simulado.peticiones.some((p) => p.startsWith('DELETE')))

            // con una sola empresa activa, quien la ve tiene acceso total: igual que antes
            await db.from('core.empresas').where('id', otra!.id).update({ activa: false })
            const peticion = client
                .get(`/api/v1/respaldos/${manual.id}/descarga`)
                .bearerToken(acotado.token)
                .header('X-Empresa-Id', '1')
            peticion.request.responseType('blob')
            await estado(peticion, 200)
        } finally {
            await db.from('core.empresas').where('id', otra!.id).update({ activa: false })
        }
    })

    test('salud: sin BACKUP_DIR en la API usa el último respaldo registrado', async ({ assert }) => {
        const previoDir = process.env.BACKUP_DIR
        delete process.env.BACKUP_DIR
        try {
            const marca = new Date(Date.now() - 3600_000)
            const clave = `argosisp-${marca.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`
            simulado.archivo(clave)
            await ejecutarSincronizarRespaldos()
            const salud = await saludSistema()
            const c = salud.componentes.find((x: { id: string }) => x.id === 'respaldos')!
            assert.equal(c.estado, 'ok')
            assert.equal(c.metricas.archivo, `${clave}.dump.age`)
        } finally {
            if (previoDir !== undefined) process.env.BACKUP_DIR = previoDir
        }
    })

    test('seguridad INF-7: remoto sin clave age → solo_local con motivo, aviso en el servicio y en la salud', async ({
        client,
        assert,
    }) => {
        const previoDir = process.env.BACKUP_DIR
        delete process.env.BACKUP_DIR
        try {
            simulado.cifrado = false
            simulado.remoto = true
            const marca = new Date(Date.now() - 3600_000)
            const clave = `argosisp-${marca.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`
            simulado.archivo(clave, {
                archivo: `${clave}.dump`,
                cifrado: false,
                ubicacion: 'solo_local',
                ubicacion_motivo: 'sin_cifrar',
            })
            const lista = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
            assert.deepInclude(lista.body().servicio, {
                cifrado: false,
                remoto: true,
                remoto_sin_cifrar: true,
            })
            assert.include(lista.body().data[0], {
                clave,
                ubicacion: 'solo_local',
                ubicacion_motivo: 'sin_cifrar',
                descargable: false,
            })
            const salud = await saludSistema()
            const c = salud.componentes.find((x: { id: string }) => x.id === 'respaldos')!
            assert.equal(c.estado, 'degradado')
            assert.match(c.detalle, /Sin clave de cifrado \(age\).*argosisp clave-respaldos generar/)
            assert.equal(c.metricas.remoto, 'sin_cifrar')

            // con la clave puesta y el respaldo nuevo ya copiado, el aviso se va
            simulado.cifrado = true
            const nueva = new Date(Date.now() - 60_000)
            const clave2 = `argosisp-${nueva.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`
            simulado.archivo(clave2, { ubicacion: 'local_y_remoto' })
            const lista2 = await estado(client.get('/api/v1/respaldos').bearerToken(admin), 200)
            assert.equal(lista2.body().servicio.remoto_sin_cifrar, false)
            assert.include(lista2.body().data[0], { clave: clave2, ubicacion_motivo: null })
            const salud2 = await saludSistema()
            const c2 = salud2.componentes.find((x: { id: string }) => x.id === 'respaldos')!
            assert.equal(c2.estado, 'ok')
            assert.notMatch(c2.detalle, /Sin clave/)
        } finally {
            if (previoDir !== undefined) process.env.BACKUP_DIR = previoDir
        }
    })

    test('respaldo.fallido avisa al equipo por Telegram una sola vez (§9)', async ({ assert }) => {
        await db.from('notify.configuracion_canales').delete()
        registrarCanal('telegram', new CanalFalso('telegram'))
        fijarChatEquipo(undefined)
        try {
            await new ConfigurarNotificaciones().execute(
                {
                    version: 0,
                    empresa_id: null,
                    telegram: { token: `7770606:${'R'.repeat(35)}`, chat_equipo: '-1007770606' },
                },
                contextoPrueba(),
            )
            await recargarConfiguracion()
            const payload = {
                respaldo_id: 987_654,
                origen: 'programado',
                causa: 'Falló: pg_dump de la base (código 1)',
            }
            const id = await eventoOutbox('respaldo.fallido', payload)
            const consumidor = new ConsumidorAlertas(new ColaFalsa())
            assert.isTrue(consumidor.acepta('respaldo.fallido'))
            for (let i = 0; i < 2; i++) {
                await consumidor.procesar({
                    id,
                    evento: 'respaldo.fallido',
                    payload,
                    requestId: `prueba-${id}`,
                })
            }
            const inc = (await db.from('notify.incidentes').where('clave', 'respaldo:987654').first()) as {
                id: number
            }
            const envios = (await db
                .from('notify.envios')
                .whereLike('origen', `alerta:${inc.id}:%`)) as Array<{
                canal: string
                destino: string
                cuerpo: string
            }>
            assert.lengthOf(envios, 1)
            assert.equal(envios[0]!.canal, 'telegram')
            assert.equal(envios[0]!.destino, '-1007770606')
            assert.include(envios[0]!.cuerpo, 'Respaldo de la base fallido')
            assert.include(envios[0]!.cuerpo, 'automático (diario)')
            assert.include(envios[0]!.cuerpo, 'pg_dump')
        } finally {
            reiniciarCanales()
            await db.from('notify.configuracion_canales').delete()
            await recargarConfiguracion()
        }
    })
})
