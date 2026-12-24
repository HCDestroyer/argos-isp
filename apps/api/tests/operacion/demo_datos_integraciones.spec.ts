import { spawn } from 'node:child_process'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import { cifrar } from '#shared/cifrado'
import { nombreInstalacion, revisarIntegracionesReales } from '#operacion/demo/integraciones_reales'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { sinIntegracionesReales } from '#tests/operacion/integraciones_demo'

/**
 * `pnpm demo:datos` (`scripts/demo/datos.mjs`) revisa las integraciones reales igual que
 * `demo:operacion`: pide la revisión a la API (`GET /demo/integraciones-reales`). Aquí corre el script
 * de verdad contra el servidor de las pruebas y se comprueba que se detiene antes de crear nada, con
 * código 4 y el texto en español. Cada prueba parte de una instalación «de laboratorio»
 * (`sinIntegracionesReales`) y deja su fixture como estaba.
 */

const SCRIPT = app.makePath('..', '..', 'scripts', 'demo', 'datos.mjs')

let credenciales: { email: string; password: string } | null = null
async function admin() {
    if (!credenciales) {
        const { usuario, password } = await usuarioConRoles(['admin'])
        credenciales = { email: usuario.email, password }
    }
    return credenciales
}

/** Corre `pnpm demo:datos` (sin terminal) contra la API de las pruebas. */
async function demoDatos(args: string[] = []): Promise<{ codigo: number | null; salida: string }> {
    const { email, password } = await admin()
    return new Promise((resolve, reject) => {
        const hijo = spawn(process.execPath, [SCRIPT, ...args], {
            env: {
                PATH: process.env.PATH,
                API_URL: `http://127.0.0.1:${env.get('PORT')}`,
                DEMO_EMAIL: email,
                DEMO_PASSWORD: password,
            },
            stdio: ['ignore', 'pipe', 'pipe'],
        })
        let salida = ''
        hijo.stdout.on('data', (d) => (salida += String(d)))
        hijo.stderr.on('data', (d) => (salida += String(d)))
        const limite = setTimeout(() => hijo.kill('SIGKILL'), 60_000)
        hijo.on('error', reject)
        hijo.on('close', (codigo) => {
            clearTimeout(limite)
            resolve({ codigo, salida })
        })
    })
}

/** Lo que una demo detenida no debe haber creado. */
async function foto() {
    const n = async (tabla: string) =>
        Number(((await db.from(tabla).count('* as n').first()) as { n: string }).n)
    return {
        empresas: await n('core.empresas'),
        zonas: await n('core.zonas'),
        clientes: await n('core.clientes'),
        servicios: await n('core.servicios'),
        routers: await n('network.routers'),
        planes: await n('network.planes'),
        facturas: await n('billing.facturas'),
    }
}

async function empresaPrincipal(): Promise<number> {
    const fila = (await db
        .from('core.empresas')
        .where('activa', true)
        .orderBy('id')
        .select('id')
        .first()) as {
        id: number
    }
    return Number(fila.id)
}

/** Nodo (IPTV) encendido con URL en la empresa principal; devuelve cómo dejarlo como estaba. */
async function encenderNodo(): Promise<() => Promise<void>> {
    const empresaId = await empresaPrincipal()
    const antes = (await db.from('integraciones.nodo_conectores').where('empresa_id', empresaId).first()) as
        { activo: boolean; url_base: string | null } | undefined
    await db.rawQuery(
        `INSERT INTO integraciones.nodo_conectores (empresa_id, activo, url_base)
         VALUES (?, true, 'https://nodo.real.example')
         ON CONFLICT (empresa_id) DO UPDATE SET activo = true, url_base = EXCLUDED.url_base`,
        [empresaId],
    )
    return async () => {
        if (antes) {
            await db
                .from('integraciones.nodo_conectores')
                .where('empresa_id', empresaId)
                .update({ activo: antes.activo, url_base: antes.url_base })
        } else {
            await db.from('integraciones.nodo_conectores').where('empresa_id', empresaId).delete()
        }
    }
}

/** Una instancia de SmartOLT encendida (compartida); devuelve cómo quitarla. */
async function encenderSmartolt(): Promise<() => Promise<void>> {
    const [fila] = await db
        .table('integraciones.smartolt_instancias')
        .insert({
            empresa_id: null,
            nombre: unico('SmartOLT real'),
            url: `https://${unico('olt').toLowerCase()}.smartolt.example`,
            token_cifrado: cifrar('token-smartolt-real-123'),
            activo: true,
        })
        .returning('id')
    const id = Number(fila.id)
    return async () => {
        await db.from('integraciones.smartolt_instancias').where('id', id).delete()
    }
}

/** GenieACS encendido con URL en la empresa principal; devuelve cómo dejarlo como estaba. */
async function encenderAcs(): Promise<() => Promise<void>> {
    const empresaId = await empresaPrincipal()
    const antes = (await db.from('integraciones.acs_config').where('empresa_id', empresaId).first()) as
        { activo: boolean; url: string | null } | undefined
    await db
        .knexQuery()
        .table('integraciones.acs_config')
        .insert({ empresa_id: empresaId, activo: true, url: 'https://acs.real.example:7557' })
        .onConflict('empresa_id')
        .merge(['activo', 'url'])
    return async () => {
        if (antes) {
            await db
                .from('integraciones.acs_config')
                .where('empresa_id', empresaId)
                .update({ activo: antes.activo, url: antes.url })
        } else {
            await db.from('integraciones.acs_config').where('empresa_id', empresaId).delete()
        }
    }
}

/** FEL con INFILE (pruebas) en la empresa principal; devuelve cómo dejarla como estaba. */
async function encenderFelReal(): Promise<() => Promise<void>> {
    const empresaId = await empresaPrincipal()
    const antes = (await db.from('fiscal.fel_configuracion').where('empresa_id', empresaId).first()) as
        { proveedor: string | null; ambiente: string; modo: string } | undefined
    await db.rawQuery(
        `INSERT INTO fiscal.fel_configuracion (empresa_id, proveedor, ambiente, modo)
         VALUES (?, 'infile', 'pruebas', 'obligatoria')
         ON CONFLICT (empresa_id) DO UPDATE SET proveedor = EXCLUDED.proveedor, ambiente = EXCLUDED.ambiente, modo = EXCLUDED.modo`,
        [empresaId],
    )
    return async () => {
        if (antes) {
            await db
                .from('fiscal.fel_configuracion')
                .where('empresa_id', empresaId)
                .update({ proveedor: antes.proveedor, ambiente: antes.ambiente, modo: antes.modo })
        } else {
            await db
                .from('fiscal.fel_configuracion')
                .where('empresa_id', empresaId)
                .update({ proveedor: null, modo: 'desactivada', ambiente: 'pruebas' })
        }
    }
}

test.group('operacion · demo:datos e integraciones reales', (group) => {
    group.setup(() => soloEmpresaPrincipal())
    group.each.setup(() => sinIntegracionesReales())

    const casos = [
        { nombre: 'Nodo (IPTV)', tipo: 'nodo', encender: encenderNodo, texto: 'Conexión con Nodo (IPTV' },
        { nombre: 'SmartOLT', tipo: 'smartolt', encender: encenderSmartolt, texto: 'SmartOLT «' },
        { nombre: 'ACS (GenieACS)', tipo: 'acs', encender: encenderAcs, texto: 'ACS (GenieACS' },
    ] as const

    for (const caso of casos) {
        test(`${caso.nombre} encendido detiene demo:datos con código 4 sin crear nada`, async ({
            assert,
        }) => {
            const restaurar = await caso.encender()
            try {
                const antes = await foto()
                const { codigo, salida } = await demoDatos()
                assert.equal(codigo, 4, salida)
                assert.include(
                    salida,
                    'La demo NO se cargó: esta instalación tiene conexiones reales configuradas.',
                )
                assert.include(salida, caso.texto)
                assert.include(
                    salida,
                    'Configuración → Integraciones: apague Nodo (IPTV), SmartOLT y el ACS.',
                )
                assert.include(salida, '--acepto-integraciones-reales')
                assert.deepEqual(await foto(), antes)
            } finally {
                await restaurar()
            }
        })
    }

    test('la API devuelve exactamente lo que revisa demo:operacion', async ({ client, assert }) => {
        const restaurar = [await encenderNodo(), await encenderSmartolt(), await encenderAcs()]
        try {
            const { token } = await usuarioConRoles(['admin'])
            const r = await estado(client.get('/api/v1/demo/integraciones-reales').bearerToken(token), 200)
            const cuerpo = r.body()
            // `demo:operacion` sin routers (corrida aislada) = lo mismo que revisa `demo:datos`
            assert.deepEqual(
                cuerpo.hallazgos,
                await revisarIntegracionesReales('operacion', { routers: false }),
            )
            assert.includeMembers(
                cuerpo.hallazgos.map((h: { tipo: string }) => h.tipo),
                ['nodo', 'smartolt', 'acs'],
            )
            assert.isTrue(cuerpo.se_puede_aceptar)
            assert.isNull(cuerpo.confirmacion_coincide)
            assert.equal(cuerpo.nombre, await nombreInstalacion())

            const nombre = await nombreInstalacion()
            // sin mayúsculas ni tildes, como en `demo:operacion`
            const escrito = nombre.toUpperCase()
            const ok = await estado(
                client
                    .get('/api/v1/demo/integraciones-reales')
                    .qs({ confirmacion: escrito })
                    .bearerToken(token),
                200,
            )
            assert.isTrue(ok.body().confirmacion_coincide)

            // sin el permiso de salud del sistema (solo admin), 403
            const { token: cajero } = await usuarioConRoles(['cajero'])
            await estado(client.get('/api/v1/demo/integraciones-reales').bearerToken(cajero), 403)
        } finally {
            for (const r of restaurar.reverse()) await r()
        }
    })

    test('aceptar con otro nombre tampoco sigue', async ({ assert }) => {
        const restaurar = await encenderNodo()
        try {
            const antes = await foto()
            const { codigo, salida } = await demoDatos([
                '--acepto-integraciones-reales',
                '--confirmar-instalacion',
                'Otra instalación',
            ])
            assert.equal(codigo, 4, salida)
            assert.include(salida, 'no coincide')
            assert.deepEqual(await foto(), antes)
        } finally {
            await restaurar()
        }
    })

    test('aceptando sin terminal hace falta --confirmar-instalacion', async ({ assert }) => {
        const restaurar = await encenderAcs()
        try {
            const { codigo, salida } = await demoDatos(['--acepto-integraciones-reales'])
            assert.equal(codigo, 4, salida)
            assert.include(salida, 'Sin terminal para preguntar: agregue --confirmar-instalacion.')
        } finally {
            await restaurar()
        }
    })

    test('con FEL real nunca sigue, ni aceptando con el nombre correcto', async ({ assert }) => {
        const restaurar = await encenderFelReal()
        try {
            const antes = await foto()
            const { codigo, salida } = await demoDatos([
                '--acepto-integraciones-reales',
                '--confirmar-instalacion',
                await nombreInstalacion(),
            ])
            assert.equal(codigo, 4, salida)
            assert.include(salida, 'Facturación electrónica (FEL) con INFILE en pruebas')
            assert.include(salida, 'La FEL real no se puede saltar')
            assert.notInclude(salida, 'repita con --acepto-integraciones-reales')
            assert.deepEqual(await foto(), antes)
        } finally {
            await restaurar()
        }
    })
})
