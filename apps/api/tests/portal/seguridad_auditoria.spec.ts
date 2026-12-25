import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, unico } from '#tests/ayudas'
import {
    cookieDeSesion,
    crearServicio,
    crearSesion,
    nitAleatorio,
    sesionDirecta,
} from '#tests/portal/ayudas_portal'
import { generarCodigoCorte } from '#portal/codigos_corte'
import { renderizarHtml, validarPlantilla } from '#portal/documentos/render'
import { vistaDeEjemplo } from '#portal/documentos/variables'
import { ValidacionFallida } from '#shared/errores'

/**
 * Auditoría de seguridad del portal, diciembre de 2026 (`docs/seguridad/auditoria-2026-12/portal.md`).
 * Cada prueba falla sin su arreglo.
 *
 * - PORTAL-1: la sesión de «Ver mi cuenta» en `/corte` (solo IP o código de corte) no cambia los
 *   canales de la cuenta (correo, teléfonos, Telegram, WhatsApp): 403 `sesion_insuficiente`.
 * - PORTAL-3: una plantilla de documento no puede sacar datos sin escapar cambiando los delimitadores
 *   de Mustache (`{{=<% %>=}}<%& x %>`) ni con parciales.
 */

const VARIABLES = ['PORTAL_PROXIES_CONFIABLES', 'PORTAL_REDIS_PREFIJO', 'PORTAL_LIMITE_PETICIONES'] as const

let secuencia = Math.floor(Math.random() * 60_000)
/** IPs de 100.127.0.0/16: fuera de `redUnica()` (100.64…) y de las otras suites del portal (100.124–126). */
function ipNueva(): string {
    secuencia += 1
    const n = secuencia % (256 * 254)
    return `100.127.${Math.floor(n / 254) % 256}.${(n % 254) + 1}`
}

test.group('Auditoría 2026-12: sesión de /corte no cambia los canales de la cuenta (PORTAL-1)', (group) => {
    group.each.setup(() => {
        const previo = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]))
        process.env.PORTAL_PROXIES_CONFIABLES = '127.0.0.1/32, ::1'
        process.env.PORTAL_REDIS_PREFIJO = unico('prueba-seg-auditoria')
        delete process.env.PORTAL_LIMITE_PETICIONES
        return () => {
            for (const variable of VARIABLES) {
                if (previo[variable] === undefined) delete process.env[variable]
                else process.env[variable] = previo[variable]
            }
        }
    })

    test('por IP: ve la cuenta, pero correo, teléfono, Telegram y WhatsApp → 403 sin cambiar nada', async ({
        client,
        assert,
    }) => {
        const s = await crearServicio({ nit: nitAleatorio(), empresaId: 1 })
        const ip = ipNueva()
        await crearSesion(s, { ipv4: ip })
        const abierta = await estado(
            client.post('/api/v1/portal/corte/sesion').header('X-Forwarded-For', ip),
            200,
        )
        const cookie = cookieDeSesion(abierta)!

        // Ver sigue «directo» (decisión del PM).
        const cuenta = await estado(
            client.get('/api/v1/portal/cuenta').header('Cookie', cookie).header('X-Forwarded-For', ip),
            200,
        )
        const version = cuenta.body().cliente.version
        const antes = await db
            .from('core.clientes')
            .where('id', s.clienteId)
            .select('email', 'movil')
            .firstOrFail()

        const peticiones = [
            client
                .put('/api/v1/portal/contacto')
                .header('Cookie', cookie)
                .header('X-Forwarded-For', ip)
                .json({ version, email: 'atacante@example.com' }),
            client
                .put('/api/v1/portal/contacto')
                .header('Cookie', cookie)
                .header('X-Forwarded-For', ip)
                .json({ version, movil: '+502 5555-9999' }),
            client
                .post('/api/v1/portal/telegram/vincular')
                .header('Cookie', cookie)
                .header('X-Forwarded-For', ip)
                .json({}),
            client
                .post('/api/v1/portal/telegram/desvincular')
                .header('Cookie', cookie)
                .header('X-Forwarded-For', ip),
            client
                .post('/api/v1/portal/whatsapp')
                .header('Cookie', cookie)
                .header('X-Forwarded-For', ip)
                .json({ estado: 'baja' }),
        ]
        for (const peticion of peticiones) {
            const r = await estado(peticion, 403)
            assert.equal(r.body().type, 'urn:argosisp:problema:sesion_insuficiente')
            assert.include(r.body().detail, 'código o tu contraseña')
        }

        const despues = await db
            .from('core.clientes')
            .where('id', s.clienteId)
            .select('email', 'movil')
            .firstOrFail()
        assert.deepEqual(despues, antes)
        const editado = await db
            .from('audit.acciones')
            .where('accion', 'portal.editar_contacto')
            .where('entidad_id', s.clienteId)
            .where('resultado', 'ok')
            .first()
        assert.isNull(editado)
    })

    test('por código de corte: igual, 403 al cambiar el correo', async ({ client, assert }) => {
        const s = await crearServicio({ nit: nitAleatorio(), empresaId: 1 })
        const servicio = await db.from('core.servicios').where('id', s.servicioId).firstOrFail()
        const codigo = generarCodigoCorte()
        await db.table('core.codigos_corte').insert({
            servicio_id: s.servicioId,
            empresa_id: servicio.empresa_id,
            codigo,
        })
        const ip = ipNueva()
        const abierta = await estado(
            client.post(`/api/v1/portal/corte/sesion?c=${codigo}`).header('X-Forwarded-For', ip),
            200,
        )
        const cookie = cookieDeSesion(abierta)!
        const cuenta = await estado(
            client.get('/api/v1/portal/cuenta').header('Cookie', cookie).header('X-Forwarded-For', ip),
            200,
        )
        const r = await estado(
            client
                .put('/api/v1/portal/contacto')
                .header('Cookie', cookie)
                .header('X-Forwarded-For', ip)
                .json({ version: cuenta.body().cliente.version, email: 'atacante@example.com' }),
            403,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:sesion_insuficiente')
    })

    test('con la sesión por código de acceso o contraseña el cliente sí cambia su correo', async ({
        client,
        assert,
    }) => {
        const s = await crearServicio({ nit: nitAleatorio(), empresaId: 1 })
        const { cookie } = await sesionDirecta(s.clienteId)
        const ip = ipNueva()
        const cuenta = await estado(
            client.get('/api/v1/portal/cuenta').header('Cookie', cookie).header('X-Forwarded-For', ip),
            200,
        )
        const r = await estado(
            client
                .put('/api/v1/portal/contacto')
                .header('Cookie', cookie)
                .header('X-Forwarded-For', ip)
                .json({ version: cuenta.body().cliente.version, email: 'propio@example.com' }),
            200,
        )
        assert.equal(r.body().email, 'propio@example.com')
    })
})

test.group('Auditoría 2026-12: plantillas de documentos sin datos sin escapar (PORTAL-3)', () => {
    function rechaza(assert: any, html: string) {
        let error: unknown
        try {
            validarPlantilla(html)
        } catch (e) {
            error = e
        }
        assert.instanceOf(error, ValidacionFallida, html)
        assert.equal((error as ValidacionFallida).errores?.[0]?.field, 'html')
    }

    test('cambio de delimitadores, triple bigote, & y parciales → 422 en html', ({ assert }) => {
        rechaza(assert, '{{=<% %>=}}<p><%& cliente.nombre %></p>')
        rechaza(assert, '{{= <% %> =}}<p><%{ cliente.nombre }%></p>')
        rechaza(assert, '{{#factura}}{{=[[ ]]=}}[[&numero]][[/factura]]')
        rechaza(assert, '<p>{{{cliente.nombre}}}</p>')
        rechaza(assert, '<p>{{ & cliente.nombre}}</p>')
        rechaza(assert, '<p>{{> pie}}</p>')
        // lo normal sigue valiendo
        validarPlantilla('<p>{{cliente.nombre}}</p>{{#factura}}{{numero}}{{/factura}}{{! nota }}')
    })

    test('un nombre con marcas sale escapado en el HTML del documento', async ({ assert }) => {
        const vista = await vistaDeEjemplo()
        vista.cliente.nombre = '<b onclick="x()">Ana</b>'
        const html = renderizarHtml('<p>{{cliente.nombre}}</p>', vista)
        assert.notInclude(html, '<b onclick')
        assert.include(html, '&lt;b')
        assert.throws(() => renderizarHtml('{{=<% %>=}}<p><%& cliente.nombre %></p>', vista))
    })
})
