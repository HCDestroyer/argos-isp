import { test } from '@japa/runner'
import type { ApiClient, ApiResponse } from '@japa/api-client'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import { servicioCortado } from '#tests/billing/ayudas_billing'
import {
    EnviadorFalso,
    crearServicio,
    nitAleatorio,
    procesarCodigosEncolados,
    sesionDirecta,
    usarEnviadorCodigo,
} from '#tests/portal/ayudas_portal'
import { CSP_BASE, CSP_HTML } from '#shared/cabeceras_seguridad'
import { colaCodigosPortal, encolarEnvioCodigo, jobIdCodigo, procesarEnvioCodigo } from '#portal/cola_codigos'
import { MOTIVO_CODIGO_ACCESO } from '#portal/actions/solicitar_codigo'

/**
 * Auditoría de seguridad del portal, tercera ronda (`docs/seguridad/auditoria-2026-12/portal.md`).
 *
 * - PORTAL-6: `POST /portal/codigo` con `identificador` responde igual exista o no el cliente: mismo
 *   status, mismo cuerpo y tiempo parecido, nunca 503 por el canal. El envío se encola en
 *   `portal-codigos` (solo si el cliente existe) y lo hace el worker (`portal.enviar_codigo`), que
 *   deja el fallo en la cola y en la auditoría. Sin el arreglo, el cliente existente con el canal
 *   caído respondía 503 y el inexistente 202.
 * - Páginas HTML de la API (índice de la auditoría): toda respuesta de `apps/api` lleva
 *   `X-Frame-Options: DENY` y `frame-ancestors 'none'`, y una página HTML (la pasarela de prueba) una CSP
 *   sin scripts ni recursos. Sin el arreglo ninguna respuesta traía esas cabeceras.
 */

const VARIABLES = ['PORTAL_PROXIES_CONFIABLES', 'PORTAL_REDIS_PREFIJO', 'PORTAL_LIMITE_PETICIONES'] as const

let secuencia = Math.floor(Math.random() * 60_000)
/** IPs de 100.122.0.0/16: ninguna otra suite la usa (las del portal van en 100.123–127). */
function ipNueva(): string {
    secuencia += 1
    const n = secuencia % (256 * 254)
    return `100.122.${Math.floor(n / 254) % 256}.${(n % 254) + 1}`
}

let enviador: EnviadorFalso

function pedirCodigo(client: ApiClient, identificador: string) {
    return client.post('/api/v1/portal/codigo').header('X-Forwarded-For', ipNueva()).json({ identificador })
}

/** Lo que el cliente HTTP ve de una respuesta, sin los valores aleatorios (solicitud y vencimiento). */
function forma(respuesta: ApiResponse) {
    const cuerpo = respuesta.body() as Record<string, unknown>
    return {
        status: respuesta.status(),
        tipo: String(respuesta.header('content-type')),
        claves: Object.keys(cuerpo).sort(),
        destino: cuerpo.destino,
        solicitud: /^[0-9a-f-]{36}$/.test(String(cuerpo.solicitud)),
        vence_en_min: Math.round((Date.parse(String(cuerpo.expira_en)) - Date.now()) / 60_000),
    }
}

function mediana(valores: number[]): number {
    const orden = [...valores].sort((a, b) => a - b)
    return orden[Math.floor(orden.length / 2)]!
}

test.group('Portal: auditoría de seguridad, 3.ª ronda (PORTAL-6)', (group) => {
    group.each.setup(() => {
        const previo = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]))
        process.env.PORTAL_PROXIES_CONFIABLES = '127.0.0.1/32, ::1'
        process.env.PORTAL_REDIS_PREFIJO = unico('prueba-seg3')
        delete process.env.PORTAL_LIMITE_PETICIONES
        enviador = new EnviadorFalso()
        usarEnviadorCodigo(enviador)
        return () => {
            usarEnviadorCodigo(undefined)
            for (const variable of VARIABLES) {
                if (previo[variable] === undefined) delete process.env[variable]
                else process.env[variable] = previo[variable]
            }
        }
    })

    test('con el canal caído: el cliente existente responde igual que el inexistente (sin 503)', async ({
        client,
        assert,
    }) => {
        const nit = nitAleatorio()
        const s = await crearServicio({ nit, email: 'existe@example.com' })
        enviador.fallar = true

        const existe = await pedirCodigo(client, nit)
        const noExiste = await pedirCodigo(client, nitAleatorio())
        assert.deepEqual(forma(existe), forma(noExiste))
        assert.equal(existe.status(), 202)
        assert.isNull(existe.body().destino)

        // El fallo no se ve en la respuesta: queda en el job y en la auditoría del envío.
        const [procesado] = await procesarCodigosEncolados(existe.body().solicitud)
        assert.equal(
            (procesado!.error as { tipo?: string }).tipo,
            'urn:argosisp:problema:envio_codigo_fallido',
        )
        const auditado = await db
            .from('audit.acciones')
            .where('accion', 'portal.enviar_codigo')
            .where('entidad_tipo', 'cliente')
            .where('entidad_id', s.clienteId)
            .select('resultado', 'request_id')
            .firstOrFail()
        assert.equal(auditado.resultado, 'error')
        const pedido = await db
            .from('audit.acciones')
            .where('accion', 'portal.solicitar_codigo')
            .where('entidad_id', s.clienteId)
            .select('resultado', 'request_id', 'entrada')
            .firstOrFail()
        assert.equal(pedido.resultado, 'ok')
        assert.deepEqual(pedido.entrada.auditoria, { envio: 'encolado' })
        // Las dos filas comparten el request_id de la petición.
        assert.equal(auditado.request_id, pedido.request_id)
        const codigos = await db.from('core.portal_codigos').where('cliente_id', s.clienteId).count('* as n')
        assert.equal(Number(codigos[0].n), 0)
    })

    test('el job queda encolado solo cuando el cliente existe; la petición no toca el canal', async ({
        client,
        assert,
    }) => {
        const nit = nitAleatorio()
        const s = await crearServicio({ nit, email: 'encolado@example.com' })

        const existe = await estado(pedirCodigo(client, nit), 202)
        const noExiste = await estado(pedirCodigo(client, 'nadie-portal-6'), 202)

        const cola = colaCodigosPortal()
        const job = await cola.getJob(jobIdCodigo(existe.body().solicitud))
        assert.exists(job)
        assert.deepInclude(job!.data, {
            cliente_id: s.clienteId,
            solicitud: existe.body().solicitud,
            expira_en: existe.body().expira_en,
        })
        // El código nunca viaja por Redis.
        assert.notProperty(job!.data, 'codigo')
        assert.isUndefined(await cola.getJob(jobIdCodigo(noExiste.body().solicitud)))

        // Nada salió durante la petición: ni mensaje ni fila en notify.envios ni código guardado.
        assert.lengthOf(enviador.mensajes, 0)
        const envios = await db
            .from('notify.envios')
            .where('cliente_id', s.clienteId)
            .where('evento', MOTIVO_CODIGO_ACCESO)
            .count('* as n')
        assert.equal(Number(envios[0].n), 0)

        // El worker lo envía; procesarlo otra vez no manda un segundo código (idempotente por solicitud).
        const datos = job!.data as Parameters<typeof procesarEnvioCodigo>[0]
        assert.deepEqual(await procesarEnvioCodigo(datos), { resultado: 'enviado', canal: 'correo' })
        assert.deepEqual(await procesarEnvioCodigo(datos), { resultado: 'ya_emitido' })
        await job!.remove()
        assert.lengthOf(enviador.mensajes, 1)
        assert.equal(enviador.mensajes[0]!.destino, 'encolado@example.com')
        const fila = await db
            .from('core.portal_codigos')
            .where('solicitud', existe.body().solicitud)
            .select('cliente_id')
            .firstOrFail()
        assert.equal(Number(fila.cliente_id), s.clienteId)

        const auditoria = await db
            .from('audit.acciones')
            .where('accion', 'portal.enviar_codigo')
            .where('entidad_id', s.clienteId)
            .orderBy('id')
            .select('resultado', 'canal', 'actor_tipo', 'entrada')
        assert.deepEqual(
            auditoria.map((a) => [a.resultado, a.canal, a.actor_tipo, a.entrada.auditoria.resultado]),
            [
                ['ok', 'portal', 'sistema', 'enviado'],
                ['ok', 'portal', 'sistema', 'ya_emitido'],
            ],
        )
        assert.notInclude(JSON.stringify(auditoria), enviador.ultimoCodigo())
    })

    test('encolar dos veces la misma solicitud deja un solo job; vencida no se envía', async ({ assert }) => {
        const s = await crearServicio({ nit: nitAleatorio(), email: 'doble@example.com' })
        const solicitud = randomUUID()
        const datos = {
            cliente_id: s.clienteId,
            solicitud,
            expira_en: DateTime.utc().minus({ seconds: 1 }).toISO()!,
            ip: ipNueva(),
            request_id: randomUUID(),
        }
        assert.equal(await encolarEnvioCodigo(datos, solicitud), 'encolado')
        assert.equal(await encolarEnvioCodigo(datos, solicitud), 'encolado')
        const cola = colaCodigosPortal()
        const pendientes = await cola.getJobs(['waiting', 'delayed', 'prioritized'])
        const jobs = pendientes.filter((j) => (j.data as { solicitud?: string }).solicitud === solicitud)
        assert.lengthOf(jobs, 1)
        assert.deepEqual(await procesarCodigosEncolados(solicitud), [
            { solicitud, resultado: { resultado: 'vencida' } },
        ])
        assert.lengthOf(enviador.mensajes, 0)
    })

    test('tiempo parecido exista o no el cliente', async ({ client, assert }) => {
        const nit = nitAleatorio()
        await crearServicio({ nit, email: 'tiempo@example.com' })
        // Calentar conexiones (Redis de la cola, pool de Postgres).
        await pedirCodigo(client, nit)
        await pedirCodigo(client, nitAleatorio())

        const tiempos = { existe: [] as number[], noExiste: [] as number[] }
        for (let i = 0; i < 5; i += 1) {
            for (const [clave, identificador] of [
                ['existe', nit],
                ['noExiste', nitAleatorio()],
            ] as const) {
                const inicio = performance.now()
                await estado(pedirCodigo(client, identificador), 202)
                tiempos[clave].push(performance.now() - inicio)
            }
        }
        // Antes el existente esperaba al canal (cientos de ms con SMTP real). Ahora la diferencia es
        // una escritura en Redis; el margen es amplio para no fallar en una máquina cargada.
        const diferencia = Math.abs(mediana(tiempos.existe) - mediana(tiempos.noExiste))
        assert.isBelow(diferencia, 150, JSON.stringify(tiempos))
        await procesarCodigosEncolados()
    })
})

/** Lo que toda respuesta de la API debe traer contra iframes ajenos. */
function sinIframes(
    assert: {
        equal: (a: unknown, b: unknown, m?: string) => void
        include: (a: string, b: string, m?: string) => void
    },
    respuesta: ApiResponse,
    ruta: string,
) {
    assert.equal(respuesta.header('x-frame-options'), 'DENY', ruta)
    assert.include(String(respuesta.header('content-security-policy')), "frame-ancestors 'none'", ruta)
}

test.group('Portal: auditoría de seguridad, 3.ª ronda (páginas HTML de la API)', (group) => {
    group.each.setup(() => {
        const previo = process.env.PORTAL_PROXIES_CONFIABLES
        process.env.PORTAL_PROXIES_CONFIABLES = '127.0.0.1/32, ::1'
        return () => {
            if (previo === undefined) delete process.env.PORTAL_PROXIES_CONFIABLES
            else process.env.PORTAL_PROXIES_CONFIABLES = previo
        }
    })

    test('GET /pasarela/falsa/:cobro (página HTML): DENY y CSP sin scripts ni recursos', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const cortado = await servicioCortado()
        const cobro = await estado(
            client.post('/api/v1/pasarela/cobros').bearerToken(token).json({ cliente_id: cortado.clienteId }),
            201,
        )
        const ruta = `/api/v1/pasarela/falsa/${cobro.body().id_proveedor}`
        const pagina = await estado(client.get(ruta), 200)
        assert.match(String(pagina.header('content-type')), /^text\/html/)
        sinIframes(assert, pagina, ruta)
        const csp = String(pagina.header('content-security-policy'))
        assert.equal(csp, CSP_HTML)
        assert.include(csp, "default-src 'none'")
        assert.notInclude(csp, 'script-src')
        assert.notInclude(csp, 'unsafe-eval')
        // El formulario sigue funcionando: el 303 al portal no lo bloquea form-action.
        assert.notInclude(csp, 'form-action')
        assert.include(pagina.text(), 'Pagar (simulado)')
    })

    test('PDF del aviso de cobro (portal y panel), JSON y 404: DENY y frame-ancestors', async ({
        client,
        assert,
    }) => {
        const s = await crearServicio({ nit: nitAleatorio() })
        const factura = await db
            .from('billing.facturas')
            .where('servicio_id', s.servicioId)
            .orderBy('id')
            .select('id')
            .firstOrFail()
        const { cookie } = await sesionDirecta(s.clienteId)

        const portalPdf = `/api/v1/portal/facturas/${factura.id}/pdf`
        const pdf = await estado(client.get(portalPdf).header('Cookie', cookie), 200)
        assert.equal(pdf.header('content-type'), 'application/pdf')
        sinIframes(assert, pdf, portalPdf)
        // Un PDF no es HTML: solo frame-ancestors (el visor del navegador no se toca).
        assert.equal(pdf.header('content-security-policy'), CSP_BASE)

        const { token } = await usuarioConRoles(['admin'])
        const panelPdf = `/api/v1/documentos/aviso-cobro/${factura.id}`
        const aviso = await estado(client.get(panelPdf).bearerToken(token), 200)
        sinIframes(assert, aviso, panelPdf)

        const quien = await estado(
            client.get('/api/v1/portal/quien-soy').header('X-Forwarded-For', ipNueva()),
            200,
        )
        sinIframes(assert, quien, '/api/v1/portal/quien-soy')

        const noExiste = await client.get('/api/v1/portal/no-existe-ninguna-ruta')
        assert.equal(noExiste.status(), 404)
        sinIframes(assert, noExiste, '404')
        assert.equal(noExiste.header('content-security-policy'), CSP_BASE)
    })
})
