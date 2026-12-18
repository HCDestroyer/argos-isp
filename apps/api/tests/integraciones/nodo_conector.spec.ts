import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { Worker } from 'bullmq'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { definirRuta } from '#shared/rutas'
import { montarRuta } from '#shared/montar_ruta'
import { firmar, verificarFirma } from '#integraciones/horus/firma'
import ConfigurarNodo from '#integraciones/nodo/actions/configurar_nodo'
import ProbarNodo from '#integraciones/nodo/actions/probar_nodo'
import { empresasQueCompartenNodo } from '#integraciones/nodo/configuracion'
import {
    cambiarEstadoAbonadoNodo,
    eliminarAbonadoNodo,
    enviarCredencialesNodo,
    estadoAbonadoNodo,
    guardarAbonadoNodo,
    guardarPaqueteNodo,
    leerAbonadoNodo,
    leerGruposCanalesNodo,
    type AbonadoNodo,
} from '#integraciones/nodo/cliente'
import {
    INTENTOS_MAXIMOS_NODO,
    REINTENTOS_NODO_S,
    procesarClaveNodo,
    procesarPendientesNodo,
    versionActualNodo,
} from '#integraciones/nodo/envios'
import { crearWorkerNodo, fijarPrefijoColaNodo } from '#integraciones/nodo/cola'
import { NodoSimulado, conectorListoEn, empresaNueva } from '#tests/integraciones/nodo_simulado'

/**
 * Conector Nodo (IPTV) por empresa y su cliente saliente (N-A1, `contratos/nodo-iptv.md` 0.4.1 §3 y §4.1):
 * configuración sin secretos a la vista, firma v1, `Idempotency-Key = X-Webhook-Id` igual en cada
 * reintento, reintentos 1 min, 5 min, 30 min, 2 h, 12 h, lectura de cada código, orden y `version`
 * por servicio y por plan, y la contraseña de TV fuera del log, la auditoría y el outbox.
 */

const TOKEN = 'token-de-sistema-nodo-123'
const SALIDA = 'secreto-de-nodo-para-argos-1234'
const ENTRADA = 'whsec_secreto-de-argos-para-nodo'
const CONTRASENA = 'Tv!Secreta-98765'

const ctxEmpresa = (empresaId: number) => ({ ...contextoPrueba(), empresaId, empresasPermitidas: null })

let servicioSiguiente = 900_000_000 + Math.floor(Math.random() * 1_000_000)
const nuevoServicio = () => ++servicioSiguiente

function abonado(empresaId: number, servicioId: number, extra: Partial<AbonadoNodo> = {}): AbonadoNodo {
    return {
        servicio_id: servicioId,
        cliente_id: 77,
        empresa_id: empresaId,
        nombre: 'Ana Pérez',
        contacto: { telefono: '5555-0000', email: 'ana@example.com' },
        zona: { id: 3, nombre: 'Centro' },
        plan_id: 12,
        estado: 'activo',
        aviso_mora: false,
        ...extra,
    }
}

async function campo(id: number, nombre: 'estado' | 'intentos') {
    const fila = await envio(id)
    return fila[nombre]
}

const enMs = (base: Date, s: number) => new Date(base.getTime() + s * 1000)

async function envio(id: number) {
    return (await db.from('integraciones.nodo_envios').where('id', id).firstOrFail()) as Record<string, any>
}

/** Ejecuta `trabajo` dentro de una DomainAction (como lo hará A1). */
class AccionDePrueba<T> extends DomainAction<{ falla?: boolean }, T> {
    readonly nombre = 'nodo.probar'
    constructor(private trabajo: (t: Transaccion) => Promise<T>) {
        super()
    }
    protected async handle(input: { falla?: boolean }, t: Transaccion): Promise<T> {
        const r = await this.trabajo(t)
        if (input.falla) throw new Error('falla después de encolar')
        return r
    }
}

const RUTA_FIRMADA = definirRuta({
    metodo: 'post',
    ruta: '/pruebas/nodo-firma',
    operacion: 'pruebasNodoFirma',
    resumen: 'Ruta de prueba con la firma de Nodo',
    etiqueta: 'pruebas',
    permiso: null,
    firmaNodo: true,
    respuesta: { status: 200, descripcion: 'ok' },
    handler: async (ctx) => ({ ok: true, empresa: ctx.empresa?.activa ?? null }),
})
montarRuta(RUTA_FIRMADA)

test.group('Nodo · conector por empresa y cliente saliente', (group) => {
    const nodo = new NodoSimulado()
    const otroNodo = new NodoSimulado()
    let A = 0
    let B = 0
    let C = 0

    group.setup(async () => {
        process.env.NODO_PERMITIR_HTTP = 'true'
        process.env.NODO_SIN_COLA = 'true'
        await nodo.iniciar()
        await otroNodo.iniciar()
        A = await empresaNueva(unico('Nodo A'))
        B = await empresaNueva(unico('Nodo B'))
        C = await empresaNueva(unico('Nodo C'))
        return async () => {
            await nodo.detener()
            await otroNodo.detener()
            await db.from('integraciones.nodo_conectores').whereIn('empresa_id', [A, B, C]).delete()
            await soloEmpresaPrincipal()
            delete process.env.NODO_SIN_COLA
            delete process.env.NODO_PERMITIR_HTTP
        }
    })
    group.each.setup(async () => {
        nodo.limpiar()
        otroNodo.limpiar()
        await db.from('integraciones.nodo_envios').whereIn('empresa_id', [A, B, C]).delete()
        await db.from('integraciones.nodo_conectores').whereIn('empresa_id', [A, B, C]).delete()
    })

    test('configurar por la API: secretos cifrados y como *** en respuesta, auditoría y evento', async ({
        client,
        assert,
    }) => {
        const { token, usuario } = await usuarioConRoles(['admin'])
        await db.from('core.usuarios').where('id', usuario.id).update({ alcance_global: true })
        const ver = () =>
            client.get('/api/v1/integraciones/nodo').bearerToken(token).header('X-Empresa-Id', String(A))
        const inicial = await estado(ver(), 200)
        assert.equal(inicial.body().version, 0)
        assert.isFalse(inicial.body().activo)

        const sinToken = await estado(
            client
                .put('/api/v1/integraciones/nodo')
                .bearerToken(token)
                .header('X-Empresa-Id', String(A))
                .json({ version: 0, activo: true, url_base: nodo.url }),
            422,
        )
        assert.equal(sinToken.body().errors[0].field, 'activo')

        const guardado = await estado(
            client
                .put('/api/v1/integraciones/nodo')
                .bearerToken(token)
                .header('X-Empresa-Id', String(A))
                .json({
                    version: 0,
                    activo: true,
                    url_base: `${nodo.url}/`,
                    token: TOKEN,
                    secreto_salida: SALIDA,
                }),
            200,
        )
        const cuerpo = guardado.body()
        assert.equal(cuerpo.url_base, nodo.url)
        assert.equal(cuerpo.token, '***')
        assert.equal(cuerpo.secreto_salida, '***')
        assert.equal(cuerpo.secreto_entrada, '***')
        assert.match(cuerpo.secreto_entrada_nuevo, /^whsec_/)
        assert.isFalse(cuerpo.operativo, 'sin prueba no está operativo')
        assert.equal(cuerpo.version, 1)

        const fila = await db.from('integraciones.nodo_conectores').where('empresa_id', A).firstOrFail()
        assert.notInclude(JSON.stringify(fila), TOKEN)
        assert.notInclude(JSON.stringify(fila), SALIDA)

        const otraVez = await estado(ver(), 200)
        assert.isNull(otraVez.body().secreto_entrada_nuevo ?? null)
        assert.notProperty(otraVez.body(), 'secreto_entrada_nuevo')

        // versión vieja: 409
        await estado(
            client
                .put('/api/v1/integraciones/nodo')
                .bearerToken(token)
                .header('X-Empresa-Id', String(A))
                .json({ version: 0, activo: false }),
            409,
        )

        const auditoria = JSON.stringify(
            await db
                .from('audit.acciones')
                .where('accion', 'nodo.configurar')
                .where('empresa_id', A)
                .select('entrada'),
        )
        const cambios = JSON.stringify(
            await db
                .from('audit.cambios')
                .where({ entidad_tipo: 'conector_nodo', entidad_id: A })
                .select('antes', 'despues'),
        )
        const eventos = await db
            .from('audit.outbox')
            .where('evento', 'nodo.config_cambiada')
            .whereRaw(`(payload->>'empresa_id')::bigint = ?`, [A])
            .select('payload')
        for (const texto of [auditoria, cambios, JSON.stringify(eventos)]) {
            assert.notInclude(texto, TOKEN)
            assert.notInclude(texto, SALIDA)
            assert.notInclude(texto, cuerpo.secreto_entrada_nuevo)
        }
        assert.include(auditoria, '***')
        assert.lengthOf(eventos, 1)
        assert.equal(eventos[0].payload.accion, 'creada')
        assert.includeMembers(eventos[0].payload.campos, [
            'activo',
            'url_base',
            'token',
            'secreto_salida',
            'secreto_entrada',
        ])
        assert.notInclude(JSON.stringify(eventos[0].payload), nodo.url)
    })

    test('empresas que comparten Nodo por URL y vista con comparten', async ({ assert }) => {
        await conectorListoEn(A, nodo.url)
        await conectorListoEn(B, `${nodo.url}`)
        await conectorListoEn(C, otroNodo.url)
        assert.deepEqual(
            await empresasQueCompartenNodo(A),
            [A, B].toSorted((x, y) => x - y),
        )
        assert.deepEqual(await empresasQueCompartenNodo(C), [C])
        const sinConector = await empresaNueva(unico('Sin conector'))
        assert.deepEqual(await empresasQueCompartenNodo(sinConector), [sinConector])

        const probado = await new ProbarNodo().execute({}, ctxEmpresa(A))
        assert.equal(probado.config.comparten_total, 1)
        assert.deepEqual(
            probado.config.comparten.map((e) => e.empresa_id),
            [B],
        )
    })

    test('probar: GET grupos-canales con Bearer y firma; operativo y evento solo al cambiar', async ({
        assert,
    }) => {
        nodo.responder('GET /integracion/grupos-canales', (p) => {
            const firma = verificarFirma({
                secreto: SALIDA,
                cuerpo: p.cuerpo,
                timestamp: p.cabeceras['x-webhook-timestamp'] as string,
                firma: p.cabeceras['x-webhook-signature'] as string,
            })
            if (p.cabeceras.authorization !== `Bearer ${TOKEN}` || !firma.ok) {
                return { status: 401, cuerpo: {} }
            }
            return {
                status: 200,
                cuerpo: [
                    { id: 'g1', nombre: 'Nacionales' },
                    { id: 'g2', nombre: 'Deportes' },
                ],
            }
        })
        const { version } = await new ConfigurarNodo().execute(
            { version: 0, activo: true, url_base: nodo.url, token: TOKEN, secreto_salida: SALIDA },
            ctxEmpresa(A),
        )
        assert.equal(version, 1)
        const r = await new ProbarNodo().execute({}, ctxEmpresa(A))
        assert.isTrue(r.ok, r.error ?? '')
        assert.equal(r.grupos_canales, 2)
        assert.isTrue(r.config.operativo)

        const grupos = await leerGruposCanalesNodo(A)
        assert.deepEqual(
            grupos.map((g) => g.id),
            ['g1', 'g2'],
        )

        const desde = await db.from('audit.outbox').max('id as m').first()
        await new ProbarNodo().execute({}, ctxEmpresa(A))
        const nuevos = await db
            .from('audit.outbox')
            .where('id', '>', Number(desde.m ?? 0))
            .where('evento', 'nodo.config_cambiada')
            .whereRaw(`(payload->>'empresa_id')::bigint = ?`, [A])
        assert.lengthOf(nuevos, 0, 'probar otra vez con el mismo resultado no emite')

        nodo.responder('GET /integracion/grupos-canales', () => ({
            status: 401,
            cuerpo: { code: 'token_invalido' },
        }))
        const mal = await new ProbarNodo().execute({}, ctxEmpresa(A))
        assert.isFalse(mal.ok)
        assert.isFalse(mal.config.operativo)
        assert.include(mal.error!, '401')
    })

    test('abonado con credenciales: firma v1, Idempotency-Key = X-Webhook-Id y contraseña solo hacia Nodo', async ({
        assert,
    }) => {
        await conectorListoEn(A, nodo.url, { token: TOKEN, salida: SALIDA })
        const servicio = nuevoServicio()
        nodo.responder(`PUT /integracion/abonados/${servicio}`, () => ({
            status: 200,
            cuerpo: { aplicado: true },
        }))

        const encolado = await new AccionDePrueba((t) =>
            guardarAbonadoNodo(
                t,
                abonado(A, servicio, { credenciales: { usuario: 'ana.perez', contrasena: CONTRASENA } }),
            ),
        ).execute({}, ctxEmpresa(A))
        assert.isNotNull(encolado)
        assert.equal(encolado!.version, 1)

        const fila = await envio(encolado!.envio_id)
        assert.equal(fila.estado, 'pendiente')
        assert.notInclude(fila.cuerpo, CONTRASENA)
        assert.include(fila.cuerpo, '"contrasena":"***"')
        assert.notInclude(fila.contrasena_cifrada, CONTRASENA)

        const r = await procesarClaveNodo(A, `servicio:${servicio}`)
        assert.equal(r.enviados, 1)
        const [p] = nodo.de(`PUT /integracion/abonados/${servicio}`)
        assert.exists(p)
        assert.equal(p!.cabeceras.authorization, `Bearer ${TOKEN}`)
        assert.equal(p!.cabeceras['x-webhook-id'], encolado!.webhook_id)
        assert.equal(p!.cabeceras['idempotency-key'], encolado!.webhook_id)
        const ts = p!.cabeceras['x-webhook-timestamp'] as string
        assert.equal(p!.cabeceras['x-webhook-signature'], firmar(SALIDA, ts, p!.cuerpo))
        assert.equal(p!.json.credenciales.contrasena, CONTRASENA)
        assert.equal(p!.json.credenciales.usuario, 'ana.perez')
        assert.equal(p!.json.version, 1)
        assert.equal(p!.json.servicio_id, servicio)
        assert.equal(p!.json.empresa_id, A)
        assert.equal(await campo(encolado!.envio_id, 'estado'), 'enviado')

        // nunca en auditoría ni outbox
        const auditoria = JSON.stringify(await db.from('audit.acciones').where('request_id', fila.request_id))
        assert.notInclude(auditoria, CONTRASENA)
        const outbox = JSON.stringify(
            await db
                .from('audit.outbox')
                .whereRaw(`payload::text LIKE ?`, [`%${CONTRASENA}%`])
                .select('id'),
        )
        assert.equal(outbox, '[]')
    })

    test('credenciales con formato inválido: 422 credenciales_invalidas en iptv.usuario / iptv.contrasena', async ({
        assert,
    }) => {
        await conectorListoEn(A, nodo.url)
        const servicio = nuevoServicio()
        try {
            await enviarCredencialesNodo(null, {
                empresa_id: A,
                servicio_id: servicio,
                usuario: 'Ana',
                contrasena: 'corta',
            })
            assert.fail('debía rechazar')
        } catch (error: any) {
            assert.equal(error.status, 422)
            assert.equal(error.tipo, 'urn:argosisp:problema:credenciales_invalidas')
            assert.deepEqual(
                error.errores.map((e: { field: string }) => e.field),
                ['iptv.usuario', 'iptv.contrasena'],
            )
        }
        assert.equal(await versionActualNodo('servicio', servicio), 0, 'no subió la version')
    })

    test('reintentos 1 min, 5 min, 30 min, 2 h, 12 h con el mismo X-Webhook-Id y después fallido', async ({
        assert,
    }) => {
        await conectorListoEn(A, nodo.url)
        const servicio = nuevoServicio()
        nodo.responder(`POST /integracion/abonados/${servicio}/estado`, () => ({
            status: 503,
            cuerpo: { code: 'mantenimiento' },
        }))
        const e = await cambiarEstadoAbonadoNodo(null, {
            empresa_id: A,
            servicio_id: servicio,
            estado: 'corte',
            aviso_mora: true,
        })
        let ahora = new Date()
        for (let i = 0; i < INTENTOS_MAXIMOS_NODO; i++) {
            await procesarClaveNodo(A, `servicio:${servicio}`, { ahora })
            const fila = await envio(e!.envio_id)
            assert.equal(fila.intentos, i + 1)
            assert.equal(fila.ultimo_status, 503)
            if (i < REINTENTOS_NODO_S.length) {
                assert.equal(fila.estado, 'pendiente')
                const espera = (new Date(fila.proximo_intento_en).getTime() - ahora.getTime()) / 1000
                assert.equal(Math.round(espera), REINTENTOS_NODO_S[i])
                // antes de tiempo no sale
                await procesarClaveNodo(A, `servicio:${servicio}`, {
                    ahora: enMs(ahora, REINTENTOS_NODO_S[i]! - 5),
                })
                assert.equal(await campo(e!.envio_id, 'intentos'), i + 1)
                ahora = enMs(ahora, REINTENTOS_NODO_S[i]!)
            } else {
                assert.equal(fila.estado, 'fallido')
                assert.isNull(fila.proximo_intento_en)
            }
        }
        const ids = new Set(
            nodo.de(`POST /integracion/abonados/${servicio}/estado`).map((p) => p.cabeceras['x-webhook-id']),
        )
        assert.equal(ids.size, 1, 'el mismo X-Webhook-Id en cada reintento')
        const claves = new Set(
            nodo
                .de(`POST /integracion/abonados/${servicio}/estado`)
                .map((p) => p.cabeceras['idempotency-key']),
        )
        assert.deepEqual([...claves], [...ids])
    })

    test('lectura de cada código: 2xx entregado; 408, 429 (Retry-After) y 5xx reintento; otro 4xx rechazado', async ({
        assert,
    }) => {
        await conectorListoEn(A, nodo.url)
        const casos: Array<{
            status: number
            cabeceras?: Record<string, string>
            estado: string
            espera?: number
        }> = [
            { status: 204, estado: 'enviado' },
            { status: 202, estado: 'enviado' },
            { status: 408, estado: 'pendiente', espera: 60 },
            { status: 429, cabeceras: { 'retry-after': '120' }, estado: 'pendiente', espera: 120 },
            { status: 429, estado: 'pendiente', espera: 60 },
            { status: 500, estado: 'pendiente', espera: 60 },
            { status: 502, estado: 'pendiente', espera: 60 },
            { status: 400, estado: 'rechazado' },
            { status: 409, estado: 'rechazado' },
            { status: 422, estado: 'rechazado' },
        ]
        for (const caso of casos) {
            const servicio = nuevoServicio()
            nodo.responder(`POST /integracion/abonados/${servicio}/estado`, () => ({
                status: caso.status,
                cabeceras: caso.cabeceras,
                cuerpo:
                    caso.status >= 400
                        ? {
                              type: 'https://nodo/problemas/x',
                              title: 'x',
                              status: caso.status,
                              code: `cod_${caso.status}`,
                          }
                        : undefined,
            }))
            const e = await cambiarEstadoAbonadoNodo(null, {
                empresa_id: A,
                servicio_id: servicio,
                estado: 'activo',
                aviso_mora: false,
            })
            const ahora = new Date()
            await procesarClaveNodo(A, `servicio:${servicio}`, { ahora })
            const fila = await envio(e!.envio_id)
            assert.equal(fila.estado, caso.estado, `HTTP ${caso.status}`)
            if (caso.espera) {
                const espera = (new Date(fila.proximo_intento_en).getTime() - ahora.getTime()) / 1000
                assert.equal(Math.round(espera), caso.espera, `espera de HTTP ${caso.status}`)
            }
            if (caso.estado === 'rechazado') {
                assert.equal(fila.ultimo_codigo, `cod_${caso.status}`)
                assert.isNull(fila.proximo_intento_en)
            }
        }

        // sin conexión: reintento
        const servicio = nuevoServicio()
        await conectorListoEn(B, 'http://127.0.0.1:1')
        const e = await cambiarEstadoAbonadoNodo(null, {
            empresa_id: B,
            servicio_id: servicio,
            estado: 'activo',
            aviso_mora: false,
        })
        await procesarClaveNodo(B, `servicio:${servicio}`)
        const fila = await envio(e!.envio_id)
        assert.equal(fila.estado, 'pendiente')
        assert.include(fila.ultimo_error, 'Sin conexión')
    })

    test('rechazado: no se reintenta solo; «Reintentar» por la API lo manda con otro X-Webhook-Id', async ({
        client,
        assert,
    }) => {
        await conectorListoEn(A, nodo.url)
        const servicio = nuevoServicio()
        let responder = 422
        nodo.responder(`POST /integracion/abonados/${servicio}/credenciales`, (p) => ({
            status: responder,
            // Nodo repite la contraseña en su error: Argos no la guarda
            cuerpo: { code: 'iptv_usuario_ocupado', detail: `usuario ocupado (${p.json?.contrasena})` },
        }))
        const e = await enviarCredencialesNodo(null, {
            empresa_id: A,
            servicio_id: servicio,
            usuario: 'ana.perez',
            contrasena: CONTRASENA,
        })
        await procesarClaveNodo(A, `servicio:${servicio}`)
        let fila = await envio(e!.envio_id)
        assert.equal(fila.estado, 'rechazado')
        assert.equal(fila.ultimo_codigo, 'iptv_usuario_ocupado')
        assert.notInclude(fila.ultimo_error, CONTRASENA)
        assert.include(fila.ultimo_error, '***')

        await procesarPendientesNodo({ ahora: enMs(new Date(), 86_400) })
        assert.lengthOf(
            nodo.de(`POST /integracion/abonados/${servicio}/credenciales`),
            1,
            'rechazado no sale solo',
        )

        const { token, usuario } = await usuarioConRoles(['admin'])
        await db.from('core.usuarios').where('id', usuario.id).update({ alcance_global: true })
        const lista = await estado(
            client
                .get('/api/v1/integraciones/nodo/envios')
                .qs({ estado: 'rechazado', servicio_id: servicio })
                .bearerToken(token)
                .header('X-Empresa-Id', String(A)),
            200,
        )
        assert.lengthOf(lista.body().data, 1)
        assert.isTrue(lista.body().data[0].reintentable)
        assert.equal(lista.body().data[0].cuerpo.contrasena, '***')
        assert.notInclude(JSON.stringify(lista.body()), CONTRASENA)

        // otra empresa no la ve ni la reintenta
        await estado(
            client
                .post(`/api/v1/integraciones/nodo/envios/${e!.envio_id}/reintentar`)
                .bearerToken(token)
                .header('X-Empresa-Id', String(B)),
            404,
        )
        responder = 200
        const reintento = await estado(
            client
                .post(`/api/v1/integraciones/nodo/envios/${e!.envio_id}/reintentar`)
                .bearerToken(token)
                .header('X-Empresa-Id', String(A)),
            200,
        )
        assert.equal(reintento.body().estado, 'pendiente')
        assert.notEqual(reintento.body().webhook_id, e!.webhook_id)
        await procesarClaveNodo(A, `servicio:${servicio}`)
        fila = await envio(e!.envio_id)
        assert.equal(fila.estado, 'enviado')
        assert.equal(fila.reintentos_manuales, 1)
        const llamadas = nodo.de(`POST /integracion/abonados/${servicio}/credenciales`)
        assert.lengthOf(llamadas, 2)
        assert.equal(llamadas[1]!.json.contrasena, CONTRASENA)
        assert.equal(llamadas[1]!.json.version, llamadas[0]!.json.version, 'misma version')

        // enviada: no se reintenta
        await estado(
            client
                .post(`/api/v1/integraciones/nodo/envios/${e!.envio_id}/reintentar`)
                .bearerToken(token)
                .header('X-Empresa-Id', String(A)),
            422,
        )
    })

    test('orden por servicio y version monótona: lo nuevo espera a lo anterior; otro servicio no espera', async ({
        assert,
    }) => {
        await conectorListoEn(A, nodo.url)
        const s1 = nuevoServicio()
        const s2 = nuevoServicio()
        let caido = true
        nodo.responder(`POST /integracion/abonados/${s1}/estado`, () => ({ status: caido ? 503 : 200 }))
        nodo.responder(`PUT /integracion/abonados/${s1}`, () => ({ status: 200 }))
        nodo.responder(`POST /integracion/abonados/${s2}/estado`, () => ({ status: 200 }))
        const corte = await cambiarEstadoAbonadoNodo(null, {
            empresa_id: A,
            servicio_id: s1,
            estado: 'corte',
            aviso_mora: true,
        })
        const reconexion = await cambiarEstadoAbonadoNodo(null, {
            empresa_id: A,
            servicio_id: s1,
            estado: 'activo',
            aviso_mora: false,
        })
        const datos = await guardarAbonadoNodo(null, abonado(A, s1))
        const otro = await cambiarEstadoAbonadoNodo(null, {
            empresa_id: A,
            servicio_id: s2,
            estado: 'activo',
            aviso_mora: false,
        })
        assert.deepEqual([corte!.version, reconexion!.version, datos!.version, otro!.version], [1, 2, 3, 1])
        assert.equal(await versionActualNodo('servicio', s1), 3)

        const ahora = new Date()
        await procesarPendientesNodo({ ahora })
        assert.equal(await campo(corte!.envio_id, 'estado'), 'pendiente')
        assert.equal(await campo(reconexion!.envio_id, 'intentos'), 0, 'la reconexión espera al corte')
        assert.equal(await campo(otro!.envio_id, 'estado'), 'enviado', 'otro servicio no espera')

        caido = false
        await procesarPendientesNodo({ ahora: enMs(ahora, 61) })
        for (const e of [corte, reconexion, datos]) {
            assert.equal(await campo(e!.envio_id, 'estado'), 'enviado')
        }
        const versiones = nodo.peticiones
            .filter((p) => p.ruta.startsWith(`/integracion/abonados/${s1}`))
            .map((p) => p.json.version)
        assert.deepEqual(
            versiones,
            [1, 1, 2, 3],
            'el corte (con su reintento), la reconexión y los datos, en orden',
        )

        // dos workers a la vez sobre la misma clave: cada llamada sale una vez
        const s3 = nuevoServicio()
        nodo.responder(`POST /integracion/abonados/${s3}/estado`, async () => {
            await new Promise((r) => setTimeout(r, 30))
            return { status: 200 }
        })
        for (let i = 0; i < 4; i++) {
            await cambiarEstadoAbonadoNodo(null, {
                empresa_id: A,
                servicio_id: s3,
                estado: 'activo',
                aviso_mora: i % 2 === 0,
            })
        }
        await Promise.all([
            procesarClaveNodo(A, `servicio:${s3}`),
            procesarClaveNodo(A, `servicio:${s3}`),
            procesarPendientesNodo(),
        ])
        await procesarClaveNodo(A, `servicio:${s3}`)
        const llamadas = nodo.de(`POST /integracion/abonados/${s3}/estado`).map((p) => p.json.version)
        assert.deepEqual(llamadas, [1, 2, 3, 4])
    })

    test('conector apagado: no se encola; apagado después de encolar: descartado', async ({ assert }) => {
        const servicio = nuevoServicio()
        assert.isNull(
            await cambiarEstadoAbonadoNodo(null, {
                empresa_id: A,
                servicio_id: servicio,
                estado: 'activo',
                aviso_mora: false,
            }),
        )
        assert.equal(await versionActualNodo('servicio', servicio), 0)

        await conectorListoEn(A, nodo.url)
        const e = await eliminarAbonadoNodo(null, { empresa_id: A, servicio_id: servicio })
        assert.isNull(e!.version, 'DELETE sin version en el cuerpo')
        await db.from('integraciones.nodo_conectores').where('empresa_id', A).update({ activo: false })
        await procesarClaveNodo(A, `servicio:${servicio}`)
        assert.equal(await campo(e!.envio_id, 'estado'), 'descartado')
        assert.lengthOf(nodo.peticiones, 0)
    })

    test('la acción que encola se revierte: no queda la llamada ni sube la version', async ({ assert }) => {
        await conectorListoEn(A, nodo.url)
        const servicio = nuevoServicio()
        await assert.rejects(() =>
            new AccionDePrueba((t) =>
                cambiarEstadoAbonadoNodo(t, {
                    empresa_id: A,
                    servicio_id: servicio,
                    estado: 'corte',
                    aviso_mora: true,
                }),
            ).execute({ falla: true }, ctxEmpresa(A)),
        )
        const filas = await db.from('integraciones.nodo_envios').where('servicio_id', servicio)
        assert.lengthOf(filas, 0)
        assert.equal(await versionActualNodo('servicio', servicio), 0)
    })

    test('paquete: version por plan; compartido va una vez a cada Nodo distinto', async ({ assert }) => {
        await conectorListoEn(A, nodo.url)
        await conectorListoEn(B, nodo.url)
        await conectorListoEn(C, otroNodo.url)
        const plan = nuevoServicio()
        nodo.responder(`PUT /integracion/paquetes/${plan}`, () => ({ status: 200 }))
        otroNodo.responder(`PUT /integracion/paquetes/${plan}`, () => ({ status: 200 }))
        const compartido = await guardarPaqueteNodo(null, {
            plan_id: plan,
            empresa_id: null,
            nombre: 'TV Básica',
            pantallas: 2,
            equipos_max: null,
            grupos: ['g1', 'g2'],
            activo: true,
        })
        const destinos = compartido.map((e) => e.empresa_id)
        assert.include(destinos, Math.min(A, B))
        assert.include(destinos, C)
        assert.notInclude(destinos, Math.max(A, B), 'A y B comparten Nodo: una sola llamada')
        assert.isTrue(compartido.every((e) => e.version === 1))

        const propio = await guardarPaqueteNodo(null, {
            plan_id: plan,
            empresa_id: C,
            nombre: 'TV Básica',
            pantallas: 3,
            equipos_max: 4,
            grupos: ['g1'],
            activo: true,
        })
        assert.deepEqual(
            propio.map((e) => [e.empresa_id, e.version]),
            [[C, 2]],
        )
        await procesarPendientesNodo()
        assert.lengthOf(nodo.de(`PUT /integracion/paquetes/${plan}`), 1)
        const enOtro = otroNodo
            .de(`PUT /integracion/paquetes/${plan}`)
            .map((p) => [p.json.version, p.json.pantallas])
        assert.deepEqual(enOtro, [
            [1, 2],
            [2, 3],
        ])
    })

    test('lecturas: abonado (404 → null) y estado de Argos → estado de Nodo', async ({ assert }) => {
        await conectorListoEn(A, nodo.url)
        const servicio = nuevoServicio()
        assert.isNull(await leerAbonadoNodo(A, servicio))
        nodo.responder(`GET /integracion/abonados/${servicio}`, () => ({
            status: 200,
            cuerpo: {
                servicio_id: servicio,
                estado: 'activo',
                version: 4,
                equipos: [{ equipo_id: 'e1', modo: 'stb' }],
            },
        }))
        const leido = await leerAbonadoNodo(A, servicio)
        assert.equal(leido!.version, 4)
        assert.equal(leido!.equipos![0]!.equipo_id, 'e1')
        nodo.responder(`GET /integracion/abonados/${servicio}`, () => ({ status: 503 }))
        await assert.rejects(() => leerAbonadoNodo(A, servicio), /HTTP 503/)
        await assert.rejects(() => leerAbonadoNodo(C, servicio), /no tiene el conector/)

        assert.equal(estadoAbonadoNodo('pendiente_instalacion'), 'pendiente')
        assert.equal(estadoAbonadoNodo('activo'), 'activo')
        assert.equal(estadoAbonadoNodo('suspendido'), 'corte')
        assert.equal(estadoAbonadoNodo('retirado'), 'baja')
    })

    test('firma entrante de Nodo (rutas /iptv/*): válida, inválida, fuera de ventana y conector apagado', async ({
        client,
        assert,
    }) => {
        await conectorListoEn(A, nodo.url, { entrada: ENTRADA })
        const { token, usuario } = await usuarioConRoles(['lectura'])
        await db.from('core.usuarios').where('id', usuario.id).update({ alcance_global: true })
        const cuerpo = JSON.stringify({ servicio_id: 1, cliente_id: 2, empresa_id: A })
        const ahora = Math.floor(Date.now() / 1000)
        const pedir = (firma: string, ts: number, empresa: number | null = A) => {
            const r = client
                .post('/api/v1/pruebas/nodo-firma')
                .bearerToken(token)
                .header('content-type', 'application/json')
                .header('X-Webhook-Id', 'nodo-1')
                .header('X-Webhook-Timestamp', String(ts))
                .header('X-Webhook-Signature', firma)
            if (empresa) r.header('X-Empresa-Id', String(empresa))
            return r.json(JSON.parse(cuerpo))
        }
        const ok = await estado(pedir(firmar(ENTRADA, ahora, cuerpo), ahora), 200)
        assert.equal(ok.body().empresa, A)
        const mala = await estado(pedir(firmar('otro-secreto-cualquiera', ahora, cuerpo), ahora), 401)
        assert.include(mala.body().type, 'firma_invalida')
        const vieja = await estado(pedir(firmar(ENTRADA, ahora - 400, cuerpo), ahora - 400), 401)
        assert.include(vieja.body().type, 'timestamp_fuera_de_ventana')
        await estado(pedir(firmar(ENTRADA, ahora, cuerpo), ahora, null), 400)
        await db.from('integraciones.nodo_conectores').where('empresa_id', A).update({ activo: false })
        const apagado = await estado(pedir(firmar(ENTRADA, ahora, cuerpo), ahora), 503)
        assert.include(apagado.body().type, 'nodo_apagado')
    })

    test('cola BullMQ: el worker entrega lo encolado al confirmar la transacción', async ({ assert }) => {
        await conectorListoEn(A, nodo.url)
        const servicio = nuevoServicio()
        nodo.responder(`POST /integracion/abonados/${servicio}/estado`, () => ({ status: 200 }))
        delete process.env.NODO_SIN_COLA
        await fijarPrefijoColaNodo(`${process.env.COLAS_PREFIJO ?? 'a6nodo'}-prueba-${Date.now()}`)
        const workers: Worker[] = [crearWorkerNodo(), crearWorkerNodo()]
        try {
            const e = await new AccionDePrueba((t) =>
                cambiarEstadoAbonadoNodo(t, {
                    empresa_id: A,
                    servicio_id: servicio,
                    estado: 'corte',
                    aviso_mora: true,
                }),
            ).execute({}, ctxEmpresa(A))
            const limite = Date.now() + 10_000
            while (Date.now() < limite && (await campo(e!.envio_id, 'estado')) !== 'enviado') {
                await new Promise((r) => setTimeout(r, 100))
            }
            assert.equal(await campo(e!.envio_id, 'estado'), 'enviado')
            assert.lengthOf(nodo.de(`POST /integracion/abonados/${servicio}/estado`), 1)
        } finally {
            for (const w of workers) await w.close()
            await fijarPrefijoColaNodo(null)
            process.env.NODO_SIN_COLA = 'true'
        }
    })
})
