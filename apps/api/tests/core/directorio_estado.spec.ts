import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { estado, soloEmpresaPrincipal } from '#tests/ayudas'
import { prefijoColas, redis } from '#shared/redis'
import { clavePausa } from '#core/directorio/circuito'
import {
    DuenoSimulado,
    adminDirectorio,
    darAlcance,
    encenderDirectorio,
    irisDirectorio,
    limpiarDirectorio,
    modoLaboratorio,
    operadorIris,
    servidorPropio,
} from '#tests/core/ayudas_directorio'

/**
 * Último estado conocido de cada conexión del directorio (pedido de A4, pantalla Servidores): `ultimo_estado`
 * en `ConexionDirectorio`, guardado en `core.directorio_servidores_estado` por cada intento real (canje,
 * «Probar», búsqueda, lectura), sin TTL y sin consultar al dueño al leerlo.
 */

let admin: { token: string; usuario: { id: number } }
let iris: string
const duenos: DuenoSimulado[] = []

async function dueno(nombre: string): Promise<DuenoSimulado> {
    const d = new DuenoSimulado(nombre)
    await d.iniciar()
    duenos.push(d)
    return d
}

async function conectar(client: ApiClient, d: DuenoSimulado): Promise<Record<string, any>> {
    const r = await estado(
        client.post('/api/v1/directorio/conexiones').bearerToken(admin.token).json({ enlace: d.enlace() }),
        201,
    )
    return r.body()
}

async function conexion(client: ApiClient, id: number): Promise<Record<string, any>> {
    const r = await estado(client.get('/api/v1/directorio/conexiones').bearerToken(admin.token), 200)
    return (r.body().data as Array<Record<string, any>>).find((c) => c.id === id)!
}

async function ultimo(client: ApiClient, id: number) {
    const c = await conexion(client, id)
    return c.ultimo_estado
}

async function ultimoTrasProbar(client: ApiClient, id: number) {
    const r = await probar(client, id)
    return r.body().servidor.ultimo_estado
}

function probar(client: ApiClient, id: number) {
    return estado(client.post(`/api/v1/directorio/conexiones/${id}/probar`).bearerToken(admin.token), 200)
}

function leer(client: ApiClient, actor: string, cuerpo: Record<string, unknown>) {
    return client
        .post('/api/v1/directorio/clientes/leer')
        .bearerToken(iris)
        .header('X-Iris-Actor', actor)
        .json(cuerpo)
}

test.group('Directorio · último estado de cada conexión', (group) => {
    group.each.setup(async () => {
        modoLaboratorio()
        await limpiarDirectorio()
        await encenderDirectorio()
        admin = await adminDirectorio()
        iris = await irisDirectorio()
    })
    group.each.teardown(async () => {
        for (const d of duenos.splice(0)) await d.detener()
    })
    group.teardown(async () => {
        await limpiarDirectorio()
        await soloEmpresaPrincipal()
    })

    test('nace null (el canje no es una consulta); «Probar» lo llena con el contrato; leerlo no llama al dueño', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Norte')
        const creada = await conectar(client, d)
        assert.isNull(creada.ultimo_estado)
        assert.isNull(await ultimo(client, creada.id))

        const probada = await ultimoTrasProbar(client, creada.id)
        assert.include(probada, {
            estado: 'ok',
            resultado: 'ok',
            motivo: null,
            problema: null,
            origen: 'prueba',
            contrato_directorio: '1.1.0',
            circuito: 'cerrado',
            fallos_seguidos: 0,
            pausa_hasta: null,
        })
        assert.equal(probada.ultimo_exito_en, probada.ultimo_intento_en)

        const antes = d.peticiones.length
        assert.deepEqual(await ultimo(client, creada.id), probada)
        assert.equal(d.peticiones.length, antes)
        const propio = await conexion(client, await servidorPropio())
        assert.isNull(propio.ultimo_estado)
    })

    test('«Probar» sin respuesta: guarda el intento, conserva el último éxito y abre el circuito al tercero', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Sur')
        const { id } = await conectar(client, d)
        const inicial = await ultimoTrasProbar(client, id)
        d.modo = 'error500'
        const prueba = await probar(client, id)
        assert.include(prueba.body(), { estado: 'sin_respuesta', motivo: 'error' })
        const tras1 = prueba.body().servidor.ultimo_estado
        assert.include(tras1, {
            estado: 'sin_respuesta',
            resultado: 'sin_respuesta',
            motivo: 'error',
            origen: 'prueba',
            circuito: 'cerrado',
            fallos_seguidos: 1,
            ultimo_exito_en: inicial.ultimo_exito_en,
            contrato_directorio: '1.1.0',
        })
        assert.isAbove(Date.parse(tras1.ultimo_intento_en), Date.parse(inicial.ultimo_intento_en))
        assert.deepEqual(await ultimo(client, id), tras1)

        await probar(client, id)
        await probar(client, id)
        const abierta = await ultimo(client, id)
        assert.include(abierta, { estado: 'en_pausa', circuito: 'abierto', fallos_seguidos: 3 })
        assert.isAbove(Date.parse(abierta.pausa_hasta), Date.now())

        // termina la pausa: la próxima consulta es la de prueba
        await redis().del(clavePausa(id))
        assert.include(await ultimo(client, id), {
            estado: 'sin_respuesta',
            circuito: 'medio_abierto',
            pausa_hasta: null,
        })

        d.modo = 'ok'
        const ok = await ultimoTrasProbar(client, id)
        assert.include(ok, { estado: 'ok', resultado: 'ok', circuito: 'cerrado', fallos_seguidos: 0 })
        assert.equal(ok.ultimo_exito_en, ok.ultimo_intento_en)
    })

    test('sin acceso al probar: el estado efectivo sigue la marca aunque una lectura responda', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Oriente')
        const { id } = await conectar(client, d)
        d.modo = 'revocada'
        await probar(client, id)
        assert.include(await ultimo(client, id), {
            estado: 'sin_acceso',
            resultado: 'sin_acceso',
            motivo: 'credencial_revocada',
        })
    })

    test('búsquedas y lecturas también lo escriben; un 4xx de negocio es error_negocio y cuenta como éxito', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Altiplano')
        d.filas = [
            {
                empresa: { id: 1, nombre: 'A', es_demo: false },
                cliente_id: 5,
                codigo: 'C-5',
                nombre: 'Rosa Altiplano',
            },
        ]
        const { id } = await conectar(client, d)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: id, empresa_id: 1 }])

        await estado(
            client
                .post('/api/v1/directorio/buscar')
                .bearerToken(iris)
                .header('X-Iris-Actor', op.actor)
                .json({ q: 'Rosa Altiplano', servidores: [id] }),
            200,
        )
        const busqueda = await ultimo(client, id)
        assert.include(busqueda, { estado: 'ok', resultado: 'ok', origen: 'busqueda' })

        await estado(
            leer(client, op.actor, { servidor_id: id, empresa_id: 1, cliente_id: 999, nivel: 'basica' }),
            404,
        )
        const lectura = await ultimo(client, id)
        assert.include(lectura, {
            estado: 'ok',
            resultado: 'error_negocio',
            motivo: null,
            problema: 'cliente_no_encontrado',
            origen: 'lectura',
            circuito: 'cerrado',
        })
        assert.equal(lectura.ultimo_exito_en, lectura.ultimo_intento_en)

        // `GET /directorio/servidores` (contrato de Iris) sigue publicando solo `estado`
        const lista = await estado(
            client.get('/api/v1/directorio/servidores').bearerToken(iris).header('X-Iris-Actor', op.actor),
            200,
        )
        const fila = (lista.body().data as Array<Record<string, any>>).find((s) => s.id === id)!
        assert.deepEqual(Object.keys(fila).sort(), [
            'estado',
            'id',
            'nivel_maximo',
            'nombre',
            'propio',
            'servidor_uid',
        ])
        assert.equal(fila.estado, 'ok')
    })

    test('se guarda en Postgres: sobrevive a que Redis pierda las claves del directorio', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Costa')
        const { id } = await conectar(client, d)
        d.modo = 'error500'
        await probar(client, id)
        const claves = await redis().keys(`${prefijoColas()}:directorio:*`)
        if (claves.length > 0) await redis().del(...claves)
        assert.include(await ultimo(client, id), {
            estado: 'sin_respuesta',
            resultado: 'sin_respuesta',
            circuito: 'cerrado',
            fallos_seguidos: 0,
        })
    })
})
