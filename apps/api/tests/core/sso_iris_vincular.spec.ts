import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'

/**
 * Bug del PM (1 dic 2026, Iris 0.40.1): «al amarrar usuarios de Argos con Iris, Argos no devuelve
 * nada y no pasa nada». Recorrido de punta a punta como lo hace Iris (contrato Iris §1.3, 0.7.0 A23
 * y 0.7.1 A24): enlace → canje → contrato → encender → `POST /integraciones/iris/sso/tickets` con el
 * `atk_` y `X-Iris-Actor`, **sin** `Idempotency-Key`, con `correo`/`nombre` reales o `null` y sin
 * `destino` → URL del panel público → canje → vincular → sesión.
 *
 * La API siempre responde (201, 409 `iris_apagado`, 410 `ticket_invalido`), en RFC 9457. El vínculo
 * solo nace en `POST /auth/sso/vincular`: el canje nunca vincula por correo y un vínculo que ya
 * existía abre la sesión sin crear otro (la página avisa con qué usuario; prueba en apps/web).
 */

const BASE_IRIS = '/api/v1/integraciones/iris'
const TICKETS = `${BASE_IRIS}/sso/tickets`
const IRIS = 'https://iris.isp.example:8443'
const ARGOS = 'https://api.argos.isp.example'
const PANEL = 'https://panel.argos.isp.example'
/** `Origin` del panel para el canje: uno de `CORS_ORIGINS` del entorno de pruebas. */
const ORIGEN_PANEL = 'http://localhost:3000'

async function limpiarIris() {
    await db.from('integraciones.iris_enlaces').delete()
    await db.from('integraciones.iris_conector').delete()
}

/** Conector Iris preparado con un enlace, como en producción. Devuelve el `atk_` del canje. */
async function conectarIris(client: ApiClient, admin: string): Promise<string> {
    const enlace = await estado(client.post(`${BASE_IRIS}/enlace`).bearerToken(admin), 201)
    const codigo = (enlace.body().enlace as string).split('#')[1]!
    const canje = await estado(
        client.post(`${BASE_IRIS}/conexion/canjear`).json({
            codigo,
            sistema: 'iris',
            base_url: IRIS,
            token: `iris_pat_${'Qw7Er6Ty'.repeat(5)}`,
            webhook: {
                url: `${IRIS}/api/v1/integraciones/argosisp/webhook`,
                secreto: 'secreto-del-receptor-de-iris-0123456789',
            },
            contrato: '0.8.1',
            receptor_argos: true,
        }),
        200,
    )
    exigirPanelUrl(canje.body().panel_url)
    const atk = canje.body().token as string
    await estado(
        client
            .put(`${BASE_IRIS}/contrato`)
            .bearerToken(atk)
            .json({ contrato: '0.8.1', receptor_argos: true }),
        200,
    )
    return atk
}

function exigirPanelUrl(panelUrl: unknown) {
    if (panelUrl !== PANEL) throw new Error(`panel_url del canje: ${String(panelUrl)}`)
}

async function encender(client: ApiClient, admin: string, activo: boolean) {
    const actual = await estado(client.get(BASE_IRIS).bearerToken(admin), 200)
    await estado(
        client.put(BASE_IRIS).bearerToken(admin).json({ version: actual.body().version, activo }),
        200,
    )
}

/** Petición de ticket como la arma Iris: Bearer, `X-Iris-Actor` y sin `Idempotency-Key`. */
function pedirTicket(client: ApiClient, atk: string, idIris: string, cuerpo: Record<string, unknown>) {
    return client
        .post(TICKETS)
        .bearerToken(atk)
        .header('X-Iris-Actor', `usuario:${idIris}`)
        .json({ ...cuerpo, usuario: { id_externo: idIris, ...(cuerpo.usuario as object) } })
}

const canjear = (client: ApiClient, ticket: string) =>
    client.post('/api/v1/auth/sso/canjear').header('Origin', ORIGEN_PANEL).json({ ticket })

const ticketDe = (url: string) => url.slice(url.indexOf('#') + 1)

const vinculos = (idIris: string) =>
    db
        .from('core.vinculaciones_externas')
        .where({ conector: 'iris', id_externo: idIris })
        .whereNull('revocada_en')

test.group('SSO Iris → Argos · vincular de punta a punta (bug PM 1 dic 2026)', (group) => {
    group.each.setup(async () => {
        process.env.API_PUBLIC_URL = ARGOS
        process.env.PANEL_URL_PUBLICA = PANEL
        await limpiarIris()
        return async () => {
            await limpiarIris()
            delete process.env.API_PUBLIC_URL
            delete process.env.PANEL_URL_PUBLICA
            await soloEmpresaPrincipal()
        }
    })

    test('apagado: 409 iris_apagado en problem+json; encendido: 201 con la URL del panel público', async ({
        client,
        assert,
    }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const atk = await conectarIris(client, admin)
        const idIris = unico('42').replace(/[^A-Za-z0-9_-]/g, '_')

        const apagado = await estado(pedirTicket(client, atk, idIris, {}), 409)
        assert.include(String(apagado.header('content-type')), 'application/problem+json')
        assert.equal(apagado.body().type, 'urn:argosisp:problema:iris_apagado')
        assert.isString(apagado.body().detail)

        await encender(client, admin, true)
        for (const usuario of [
            { correo: 'ana@iris.isp.example', nombre: 'Ana Iris' },
            { correo: null, nombre: null },
            {},
        ]) {
            const r = await estado(pedirTicket(client, atk, idIris, { usuario }), 201)
            const url = new URL(r.body().url as string)
            assert.equal(url.origin, PANEL, 'host del panel público, nunca el de la API ni localhost')
            assert.equal(url.pathname, '/sso/entrar')
            assert.equal(url.search, '')
            assert.isAbove(url.hash.length, 20)
            assert.isAbove(new Date(r.body().expira_en as string).getTime(), Date.now())
        }
        const conDestino = await estado(
            pedirTicket(client, atk, idIris, { destino: { tipo: 'cliente', id_externo: '1' } }),
            201,
        )
        assert.match(conDestino.body().url as string, /^https:\/\/panel\.argos\.isp\.example\/sso\/entrar#/)

        await encender(client, admin, false)
        await estado(pedirTicket(client, atk, idIris, {}), 409)
    })

    test('canje sin vínculo: pide vincular (no vincula por correo); vincular crea uno; luego sesión sin otro', async ({
        client,
        assert,
    }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const atk = await conectarIris(client, admin)
        await encender(client, admin, true)
        const cajero = await usuarioConRoles(['cajero'])
        const idIris = unico('op').replace(/[^A-Za-z0-9_-]/g, '_')

        // el correo del ticket es el del usuario de Argos: aun así no vincula
        const emitido = await estado(
            pedirTicket(client, atk, idIris, {
                usuario: { correo: cajero.usuario.email, nombre: 'Ana Iris' },
            }),
            201,
        )
        const canje = await estado(canjear(client, ticketDe(emitido.body().url as string)), 200)
        assert.equal(canje.body().resultado, 'vinculacion_requerida')
        assert.isNull(canje.body().sesion)
        assert.equal(canje.body().ruta, '/')
        assert.equal(canje.body().conector, 'iris')
        assert.equal(canje.body().vinculacion.instalacion, 'iris.isp.example:8443')
        assert.deepEqual(canje.body().vinculacion.usuario_externo, {
            id_externo: idIris,
            correo: cajero.usuario.email,
            nombre: 'Ana Iris',
        })
        assert.lengthOf(await vinculos(idIris), 0, 'el canje nunca crea el vínculo')

        // el mismo ticket otra vez: 410 visible, nunca vacío
        const usado = await estado(canjear(client, ticketDe(emitido.body().url as string)), 410)
        assert.equal(usado.body().type, 'urn:argosisp:problema:ticket_invalido')
        assert.include(String(usado.header('content-type')), 'application/problem+json')

        const vinculado = await estado(
            client.post('/api/v1/auth/sso/vincular').header('Origin', ORIGEN_PANEL).json({
                token_vinculacion: canje.body().vinculacion.token,
                email: cajero.usuario.email,
                password: cajero.password,
            }),
            200,
        )
        assert.equal(vinculado.body().resultado, 'sesion')
        assert.equal(vinculado.body().sesion.usuario.email, cajero.usuario.email)
        assert.isString(vinculado.body().sesion.usuario.nombre)
        const filas = await vinculos(idIris)
        assert.lengthOf(filas, 1)
        assert.equal(Number(filas[0].usuario_id), cajero.usuario.id)

        // ya vinculado: el canje abre la sesión de ese usuario (la página lo avisa) y no crea otro vínculo
        const otro = await estado(
            pedirTicket(client, atk, idIris, { usuario: { correo: null, nombre: null } }),
            201,
        )
        const sesion = await estado(canjear(client, ticketDe(otro.body().url as string)), 200)
        assert.equal(sesion.body().resultado, 'sesion')
        assert.equal(sesion.body().ruta, '/')
        assert.equal(sesion.body().sesion.usuario.email, cajero.usuario.email)
        assert.isNull(sesion.body().vinculacion)
        assert.lengthOf(await vinculos(idIris), 1)
    })

    test('conector desconectado (Iris revocó su atk_): el ticket emitido antes ya no canjea, 410', async ({
        client,
        assert,
    }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const atk = await conectarIris(client, admin)
        await encender(client, admin, true)
        const idIris = unico('op').replace(/[^A-Za-z0-9_-]/g, '_')
        const emitido = await estado(pedirTicket(client, atk, idIris, {}), 201)
        await estado(client.post(`${BASE_IRIS}/conexion/revocar`).bearerToken(atk), 204)
        const r = await estado(canjear(client, ticketDe(emitido.body().url as string)), 410)
        assert.equal(r.body().type, 'urn:argosisp:problema:ticket_invalido')
        // y el token revocado ya no pide tickets
        await estado(pedirTicket(client, atk, idIris, {}), 401)
    })
})
