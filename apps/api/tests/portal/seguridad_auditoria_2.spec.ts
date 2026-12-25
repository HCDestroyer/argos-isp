import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import db from '@adonisjs/lucid/services/db'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import {
    EnviadorFalso,
    cookieDeSesion,
    crearServicio,
    crearSesion,
    nitAleatorio,
    usarEnviadorCodigo,
} from '#tests/portal/ayudas_portal'

/**
 * Auditoría de seguridad del portal, segunda ronda (`docs/seguridad/auditoria-2026-12/portal.md`).
 * Cada prueba falla sin su arreglo.
 *
 * - PORTAL-4: la contraseña que la empresa da a todos sus clientes ya no basta para entrar como otro:
 *   la primera entrada con ella pide un código al correo o Telegram registrado; sin canal registrado no
 *   se entra; la sesión de «Ver mi cuenta» en `/corte` no puede fijar la contraseña.
 * - PORTAL-2: un código de corte que `GET /portal/destino-corte` entregó a una IP sin sesión PPPoE
 *   (router `ip_estatica`) abre «Ver mi cuenta» solo con lo mismo que exige la IP.
 */

const VARIABLES = [
    'PORTAL_PROXIES_CONFIABLES',
    'PORTAL_REDIS_PREFIJO',
    'PORTAL_LIMITE_PETICIONES',
    'PORTAL_CODIGO_MAX_HORA',
] as const

const CONTRASENA_DEFECTO = 'Bienvenido2026'

let secuencia = Math.floor(Math.random() * 60_000)
/** IPs de 100.123.0.0/16: fuera de `redUnica()` (100.64…) y de las otras suites del portal (100.124–127). */
function ipNueva(): string {
    secuencia += 1
    const n = secuencia % (256 * 254)
    return `100.123.${Math.floor(n / 254) % 256}.${(n % 254) + 1}`
}

let enviador: EnviadorFalso

function prepararGrupo(group: { each: { setup: (fn: () => () => void) => void } }, prefijo: string) {
    group.each.setup(() => {
        const previo = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]))
        process.env.PORTAL_PROXIES_CONFIABLES = '127.0.0.1/32, ::1'
        process.env.PORTAL_REDIS_PREFIJO = unico(prefijo)
        delete process.env.PORTAL_LIMITE_PETICIONES
        delete process.env.PORTAL_CODIGO_MAX_HORA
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
}

/** Admin con la empresa 1 activa: configura la contraseña por defecto de esa empresa. */
async function configurarDefecto(client: ApiClient): Promise<void> {
    const { token } = await usuarioConRoles(['admin'])
    const actual = await estado(
        client.get('/api/v1/empresa/contrasena-portal').bearerToken(token).header('X-Empresa-Id', '1'),
        200,
    )
    await estado(
        client
            .put('/api/v1/empresa/contrasena-portal')
            .bearerToken(token)
            .header('X-Empresa-Id', '1')
            .json({ contrasena: CONTRASENA_DEFECTO, version: actual.body().version }),
        200,
    )
}

function entrar(client: ApiClient, ip: string, cuerpo: Record<string, unknown>) {
    return client.post('/api/v1/portal/entrar').header('X-Forwarded-For', ip).json(cuerpo)
}

async function sesionesDe(clienteId: number): Promise<number> {
    const filas = await db.from('core.portal_sesiones').where('cliente_id', clienteId).select('id')
    return filas.length
}

test.group('Auditoría 2026-12: primera entrada con la contraseña de la empresa (PORTAL-4)', (group) => {
    prepararGrupo(group, 'prueba-seg2-contrasena')

    test('quien sabe la contraseña de la empresa y el documento de otro no entra sin el código', async ({
        client,
        assert,
    }) => {
        await configurarDefecto(client)
        const nit = nitAleatorio()
        const victima = await crearServicio({
            nit,
            empresaId: 1,
            telegram: '700123456',
            canal: 'telegram',
        })
        const atacante = ipNueva()

        const r = await estado(
            entrar(client, atacante, { documento: nit, contrasena: CONTRASENA_DEFECTO }),
            200,
        )
        assert.equal(r.body().resultado, 'codigo_requerido')
        assert.isNull(r.body().sesion)
        assert.isNull(cookieDeSesion(r))
        assert.equal(await sesionesDe(victima.clienteId), 0)
        // El código fue al Telegram registrado de la víctima, con el aviso de primera entrada.
        assert.lengthOf(enviador.mensajes, 1)
        assert.equal(enviador.mensajes[0]!.canal, 'telegram')
        assert.equal(enviador.mensajes[0]!.destino, '700123456')
        assert.include(enviador.mensajes[0]!.cuerpo, 'Si no fuiste tú, ignora este mensaje')
        const codigo = await db
            .from('core.portal_codigos')
            .where('solicitud', r.body().codigo.solicitud)
            .firstOrFail()
        assert.equal(codigo.proposito, 'contrasena_defecto')

        // Sin el código no hay cómo fijar la contraseña ni ver nada; un código inventado no sirve.
        await estado(
            client
                .post('/api/v1/portal/contrasena')
                .header('X-Forwarded-For', atacante)
                .json({ contrasena_actual: CONTRASENA_DEFECTO, contrasena_nueva: 'DelAtacante1' }),
            401,
        )
        const inventado = enviador.ultimoCodigo() === '000000' ? '000001' : '000000'
        await estado(
            client
                .post('/api/v1/portal/verificar')
                .header('X-Forwarded-For', atacante)
                .json({ solicitud: r.body().codigo.solicitud, codigo: inventado }),
            422,
        )
        assert.equal(await sesionesDe(victima.clienteId), 0)
        assert.isNull(
            await db.from('core.portal_credenciales').where('cliente_id', victima.clienteId).first(),
        )

        // El titular, con el código que le llegó: sesión obligada a fijar su contraseña.
        const v = await estado(
            client
                .post('/api/v1/portal/verificar')
                .header('X-Forwarded-For', ipNueva())
                .json({ solicitud: r.body().codigo.solicitud, codigo: enviador.ultimoCodigo() }),
            200,
        )
        assert.containsSubset(v.body(), { origen: 'contrasena', debe_cambiar_contrasena: true })
        const cookie = cookieDeSesion(v)!
        const bloqueada = await estado(client.get('/api/v1/portal/cuenta').header('Cookie', cookie), 403)
        assert.equal(bloqueada.body().type, 'urn:argosisp:problema:cambio_contrasena_requerido')
    })

    test('sin correo ni Telegram registrado: 403 sin_canal_registrado, pide ayuda a la empresa, sin sesión', async ({
        client,
        assert,
    }) => {
        await configurarDefecto(client)
        const nit = nitAleatorio()
        const s = await crearServicio({ nit, empresaId: 1, email: null })
        const ip = ipNueva()

        const r = await estado(entrar(client, ip, { documento: nit, contrasena: CONTRASENA_DEFECTO }), 403)
        assert.equal(r.body().type, 'urn:argosisp:problema:sin_canal_registrado')
        assert.equal(r.body().title, 'Pide ayuda para entrar')
        assert.include(r.body().detail, 'no tienes ninguno registrado')
        assert.include(r.body().detail, 'Comunícate con')
        assert.isNull(cookieDeSesion(r))
        assert.equal(await sesionesDe(s.clienteId), 0)
        assert.lengthOf(enviador.mensajes, 0)

        // Con la contraseña errada sigue siendo el mensaje genérico: no dice que el cliente no tiene canal.
        const errada = await estado(entrar(client, ip, { documento: nit, contrasena: 'otra-cosa-9' }), 422)
        assert.equal(errada.body().type, 'urn:argosisp:problema:credenciales_invalidas')

        // Con correo registrado pero sin el canal configurado en el servidor: otro texto, mismo tipo.
        const documento = nitAleatorio()
        const conCorreo = await crearServicio({ nit: documento, empresaId: 1 })
        enviador.canales = []
        const sinCanal = await estado(entrar(client, ip, { documento, contrasena: CONTRASENA_DEFECTO }), 403)
        assert.equal(sinCanal.body().type, 'urn:argosisp:problema:sin_canal_registrado')
        assert.include(sinCanal.body().detail, 'ahora no podemos enviarlo')
        assert.equal(await sesionesDe(conCorreo.clienteId), 0)
    })

    test('la contraseña acertada sin canal no cuenta como intento fallido', async ({ client }) => {
        process.env.PORTAL_CONTRASENA_FALLOS_DOCUMENTO = '2'
        try {
            await configurarDefecto(client)
            const nit = nitAleatorio()
            await crearServicio({ nit, empresaId: 1, email: null })
            for (let i = 0; i < 4; i++) {
                await estado(
                    entrar(client, ipNueva(), { documento: nit, contrasena: CONTRASENA_DEFECTO }),
                    403,
                )
            }
        } finally {
            delete process.env.PORTAL_CONTRASENA_FALLOS_DOCUMENTO
        }
    })

    test('límite de códigos por hora: 429 con Retry-After y texto propio', async ({ client, assert }) => {
        process.env.PORTAL_CODIGO_MAX_HORA = '1'
        await configurarDefecto(client)
        const nit = nitAleatorio()
        await crearServicio({ nit, empresaId: 1 })
        const ip = ipNueva()
        await estado(entrar(client, ip, { documento: nit, contrasena: CONTRASENA_DEFECTO }), 200)
        const r = await estado(entrar(client, ip, { documento: nit, contrasena: CONTRASENA_DEFECTO }), 429)
        assert.include(r.body().detail, 'Ya te enviamos varios códigos')
        assert.isAbove(Number(r.headers()['retry-after']), 0)
        assert.lengthOf(enviador.mensajes, 1)
    })

    test('la sesión de «Ver mi cuenta» en /corte no fija la contraseña: 403 sesion_insuficiente', async ({
        client,
        assert,
    }) => {
        await configurarDefecto(client)
        const s = await crearServicio({ nit: nitAleatorio(), empresaId: 1 })
        const ip = ipNueva()
        await crearSesion(s, { ipv4: ip })
        const abierta = await estado(
            client.post('/api/v1/portal/corte/sesion').header('X-Forwarded-For', ip),
            200,
        )
        const r = await estado(
            client
                .post('/api/v1/portal/contrasena')
                .header('Cookie', cookieDeSesion(abierta)!)
                .header('X-Forwarded-For', ip)
                .json({ contrasena_actual: CONTRASENA_DEFECTO, contrasena_nueva: 'DelVecino123' }),
            403,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:sesion_insuficiente')
        assert.include(r.body().detail, 'Para cambiar tu contraseña')
        assert.isNull(await db.from('core.portal_credenciales').where('cliente_id', s.clienteId).first())
    })
})

test.group('Auditoría 2026-12: código de corte entregado por IP sin PPPoE (PORTAL-2)', (group) => {
    prepararGrupo(group, 'prueba-seg2-corte')

    /** Servicio suspendido con IP estática asignada (sin sesión PPPoE): router `ip_estatica`. */
    async function servicioEstatico() {
        const s = await crearServicio({ nit: nitAleatorio(), empresaId: 1 })
        const tercero = 10 + (secuencia % 200)
        const cuarto = (secuencia % 250) + 1
        secuencia += 1
        const red = `10.247.${tercero}.0/24`
        const ip = `10.247.${tercero}.${cuarto}`
        const [fila] = await db
            .table('network.redes_ipv4')
            .insert({ router_id: s.routerId, cidr: red, tipo: 'estatico' })
            .returning('id')
        await db
            .table('network.ipv4_asignaciones')
            .insert({ servicio_id: s.servicioId, red_id: fila.id, ip: `${ip}/32` })
        return { ...s, ip }
    }

    async function destinoCorte(client: ApiClient, ip: string): Promise<string> {
        const r = await estado(client.get('/api/v1/portal/destino-corte').header('X-Forwarded-For', ip), 200)
        const codigo = r.body().codigo as string | null
        if (!codigo) throw new Error('destino-corte no entregó código')
        return codigo
    }

    test('ip_estatica: el código entregado por IP no abre «Ver mi cuenta» desde otra conexión ni desde esa', async ({
        client,
        assert,
    }) => {
        const s = await servicioEstatico()
        const codigo = await destinoCorte(client, s.ip)
        const fila = await db.from('core.codigos_corte').where('codigo', codigo).firstOrFail()
        assert.isNotNull(fila.entregado_sin_sesion_en)
        // Marcarlo deja su fila de auditoría (sin el código).
        const auditada = await db
            .from('audit.acciones')
            .where('accion', 'portal.codigo_corte.emitir')
            .where('entidad_id', String(s.servicioId))
            .select('entrada')
        assert.lengthOf(auditada, 1)
        assert.notInclude(JSON.stringify(auditada), codigo)

        for (const ip of [ipNueva(), s.ip]) {
            const r = await estado(
                client.post(`/api/v1/portal/corte/sesion?c=${codigo}`).header('X-Forwarded-For', ip),
                422,
            )
            assert.equal(r.body().type, 'urn:argosisp:problema:no_identificado')
            assert.include(r.body().detail, 'Con esta conexión no podemos abrir tu cuenta directamente')
            assert.isNull(cookieDeSesion(r))
        }
        assert.equal(await sesionesDe(s.clienteId), 0)

        // Lo que no da datos personales sigue funcionando con el código: monto y estado de /corte.
        const quien = await estado(
            client.get(`/api/v1/portal/quien-soy?c=${codigo}`).header('X-Forwarded-For', ipNueva()),
            200,
        )
        assert.isTrue(quien.body().identificado)

        // Una segunda entrega no vuelve a auditar ni cambia la marca.
        assert.equal(await destinoCorte(client, s.ip), codigo)
        const otraVez = await db.from('core.codigos_corte').where('codigo', codigo).firstOrFail()
        assert.equal(
            new Date(otraVez.entregado_sin_sesion_en).getTime(),
            new Date(fila.entregado_sin_sesion_en).getTime(),
        )
        assert.lengthOf(
            await db
                .from('audit.acciones')
                .where('accion', 'portal.codigo_corte.emitir')
                .where('entidad_id', String(s.servicioId)),
            1,
        )
    })

    test('marcado, pero la conexión de la petición está en una sesión PPPoE del servicio: entra (igual que por IP)', async ({
        client,
        assert,
    }) => {
        const s = await servicioEstatico()
        const codigo = await destinoCorte(client, s.ip)
        const pppoe = ipNueva()
        await crearSesion(s, { ipv4: pppoe })
        const r = await estado(
            client.post(`/api/v1/portal/corte/sesion?c=${codigo}`).header('X-Forwarded-For', pppoe),
            200,
        )
        assert.equal(r.body().origen, 'corte')
    })

    test('PPPoE: el código entregado a una IP en sesión vigente no se marca y abre desde el segundo salto', async ({
        client,
        assert,
    }) => {
        const s = await crearServicio({ nit: nitAleatorio(), empresaId: 1 })
        const ip = ipNueva()
        await crearSesion(s, { ipv4: ip })
        const codigo = await destinoCorte(client, ip)
        const fila = await db.from('core.codigos_corte').where('codigo', codigo).firstOrFail()
        assert.isNull(fila.entregado_sin_sesion_en)
        const r = await estado(
            client.post(`/api/v1/portal/corte/sesion?c=${codigo}`).header('X-Forwarded-For', ipNueva()),
            200,
        )
        assert.equal(r.body().origen, 'corte')
    })
})
