import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal } from '#tests/ayudas'
import {
    adminDirectorio,
    darAlcance,
    encenderDirectorio,
    irisDirectorio,
    limpiarDirectorio,
    operadorIris,
} from '#tests/core/ayudas_directorio'
import { fijarResolutorDns } from '#integraciones/destino_seguro'
import { FalloConexion, peticionHttp } from '#core/directorio/cliente_http'
import { cifrar } from '#shared/cifrado'
import { uuidV7 } from '#shared/uuid_v7'

/**
 * Directorio de clientes e INF-17 (`destino_seguro`): toda llamada a un dueño va por `fetchSeguro`, que
 * resuelve el DNS y rechaza un nombre que resuelve a loopback, aunque la URL pasara la revisión del
 * literal al guardarse (rebinding de DNS). Sin el modo laboratorio ni `INTEGRACIONES_DESTINO_LOCAL`.
 */

const HOST = 'dueno-directorio.ejemplo.test'
const BANDERAS = ['INTEGRACIONES_DESTINO_LOCAL', 'DIRECTORIO_PERMITIR_HTTP'] as const
let guardadas: Record<string, string | undefined> = {}
const consultados: string[] = []

test.group('Directorio · destino seguro (INF-17)', (group) => {
    group.each.setup(async () => {
        guardadas = Object.fromEntries(BANDERAS.map((b) => [b, process.env[b]]))
        await limpiarDirectorio()
        await encenderDirectorio()
        consultados.length = 0
        // el nombre resuelve a loopback (una IP literal la habría rechazado ya al guardar)
        fijarResolutorDns(async (host) => {
            consultados.push(host)
            return host === HOST
                ? [{ address: '127.0.0.1', family: 4 }]
                : [{ address: '93.184.216.34', family: 4 }]
        })
        process.env.INTEGRACIONES_DESTINO_LOCAL = 'false'
        process.env.DIRECTORIO_PERMITIR_HTTP = 'false'
        return async () => {
            fijarResolutorDns()
            for (const b of BANDERAS) {
                if (guardadas[b] === undefined) delete process.env[b]
                else process.env[b] = guardadas[b]
            }
        }
    })
    group.teardown(async () => {
        await limpiarDirectorio()
        await soloEmpresaPrincipal()
    })

    test('el cliente del directorio rechaza el destino antes de conectar', async ({ assert }) => {
        const error = await peticionHttp({
            url: `https://${HOST}/api/v1/directorio/servidor/version`,
            metodo: 'GET',
            cabeceras: {},
        }).then(
            () => null,
            (e: unknown) => e,
        )
        assert.instanceOf(error, FalloConexion)
        assert.equal((error as FalloConexion).tipo, 'destino_prohibido')
        assert.include(consultados, HOST)
    })

    test('canjear: 422 destino_prohibido en el enlace, sin guardar la conexión', async ({
        client,
        assert,
    }) => {
        const admin = await adminDirectorio()
        const r = await estado(
            client
                .post('/api/v1/directorio/conexiones')
                .bearerToken(admin.token)
                .json({ enlace: `https://${HOST}/conectar#${'c'.repeat(40)}` }),
            422,
        )
        assert.deepInclude(r.body().errors[0], { field: 'enlace', rule: 'destino_prohibido' })
        assert.include(consultados, HOST)
        const filas = await db
            .from('core.directorio_servidores')
            .where('url_base', `https://${HOST}`)
            .whereNull('dado_de_baja_en')
        assert.lengthOf(filas, 0)
    })

    test('buscar y leer: una conexión que ahora resuelve a loopback no se consulta', async ({
        client,
        assert,
    }) => {
        const iris = await irisDirectorio()
        const [fila] = (await db
            .table('core.directorio_servidores')
            .insert({
                propio: false,
                nombre: 'Rebinding',
                url_base: `https://${HOST}`,
                servidor_uid: uuidV7(),
                credencial_cifrada: cifrar(`atk_${'x'.repeat(40)}`),
                secreto_firma_cifrado: cifrar(`dsec_${'y'.repeat(40)}`),
                contrato_directorio: '1.0.0',
                empresas: JSON.stringify([{ id: 1, nombre: 'E', es_demo: false }]),
                nivel_maximo: 'servicios',
            })
            .returning('id')) as Array<{ id: number }>
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: Number(fila!.id), empresa_id: 1 }])
        const r = await estado(
            client
                .post('/api/v1/directorio/buscar')
                .bearerToken(iris)
                .header('X-Iris-Actor', op.actor)
                .json({ q: 'Cualquiera' }),
            200,
        )
        assert.include(r.body().servidores[0], { estado: 'sin_respuesta', motivo: 'error', resultados: null })
        assert.lengthOf(r.body().data, 0)
        assert.isFalse(r.body().completa)
        assert.include(consultados, HOST)
        const l = await estado(
            client
                .post('/api/v1/directorio/clientes/leer')
                .bearerToken(iris)
                .header('X-Iris-Actor', op.actor)
                .json({ servidor_id: Number(fila!.id), empresa_id: 1, cliente_id: 1, nivel: 'basica' }),
            503,
        )
        assert.include(l.body().extensions.servidor, { estado: 'sin_respuesta', motivo: 'error' })
    })
})
