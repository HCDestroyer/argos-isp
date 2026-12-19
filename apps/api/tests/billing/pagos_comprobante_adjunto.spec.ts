import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import { bancoId, cuentaBancariaPrueba, escenario, unicoBd } from '#tests/billing/ayudas_billing'
import { archivosPagos } from '#billing/pagos_comprobantes'
import LimpiarAdjuntosPago from '#billing/actions/limpiar_adjuntos_pago'
import Usuario from '#core/models/usuario'

/**
 * Comprobante adjunto al pago (diseño «Adjuntar comprobante al cobrar», aprobado por el PM el 16 dic
 * 2026): subir aparte, ligar al cobrar o después, reemplazar con motivo, ver y descargar, permisos,
 * pago anulado y limpieza de huérfanos.
 */

const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
)
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n')
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)])

type Cliente = ApiClient

async function subir(client: Cliente, token: string, archivo: Buffer, nombre = 'boleta.png') {
    return client
        .post('/api/v1/pagos/adjuntos')
        .bearerToken(token)
        .header('Idempotency-Key', unico('adj'))
        .file('archivo', archivo, { filename: nombre })
}

async function adjuntoId(client: Cliente, token: string, archivo: Buffer = PNG, nombre?: string) {
    const r = await estado(subir(client, token, archivo, nombre), 201)
    return r.body().adjunto_id as number
}

async function pagoBancario(
    client: Cliente,
    token: string,
    extra: Record<string, unknown> = {},
    metodo: 'transferencia' | 'deposito' | 'remesa' = 'deposito',
) {
    const { clienteId } = await escenario()
    const cuenta = await cuentaBancariaPrueba()
    const cuerpo: Record<string, unknown> = {
        cliente_id: clienteId,
        monto: '50.00',
        metodo,
        cuenta_bancaria_id: cuenta.id,
        referencia: await unicoBd('boleta'),
        ...extra,
    }
    if (metodo === 'transferencia') cuerpo.banco_origen_id = await bancoId('Banco Industrial')
    return client
        .post('/api/v1/pagos')
        .bearerToken(token)
        .header('Idempotency-Key', unico('pago'))
        .json(cuerpo)
}

/** Cuerpo de una respuesta 201. */
async function creado(peticion: ReturnType<typeof pagoBancario>) {
    const r = await estado(peticion, 201)
    return r.body()
}

test.group('billing · comprobante adjunto al pago (16 dic)', () => {
    test('subir y cobrar con el adjunto: comprobante de origen cobro, se ve y se descarga, libro cuadrado', async ({
        client,
        assert,
    }) => {
        const { token, usuario } = await usuarioConRoles(['cajero'])
        const subida = await estado(subir(client, token, PNG, 'captura.png'), 201)
        const adj = subida.body()
        assert.containSubset(adj, { nombre: 'captura.png', tipo: 'image/png', tamano: PNG.length })
        assert.match(adj.sha256, /^[0-9a-f]{64}$/)
        const fila = await db.from('billing.pagos_adjuntos').where('id', adj.adjunto_id).firstOrFail()
        assert.match(fila.ruta, /^\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/)
        assert.isTrue(await archivosPagos.existe(fila.ruta))
        const auditSubida = await db
            .from('audit.acciones')
            .where('accion', 'pagos.subir_adjunto')
            .where('entidad_id', adj.adjunto_id)
            .firstOrFail()
        assert.equal(auditSubida.resultado, 'ok')
        assert.notProperty(auditSubida.entrada.archivo, 'contenido')

        const r = await estado(
            pagoBancario(client, token, { comprobante_adjunto_id: adj.adjunto_id }, 'transferencia'),
            201,
        )
        const pago = r.body()
        assert.containSubset(pago.comprobante, {
            adjunto_id: adj.adjunto_id,
            tipo: 'image/png',
            origen: 'cobro',
            subido_por: usuario.id,
            reemplaza_id: null,
            motivo: null,
        })
        assert.deepEqual(pago.comprobantes_anteriores, [])
        const auditPago = await db
            .from('audit.acciones')
            .where('accion', 'pagos.registrar')
            .where('entidad_id', pago.id)
            .firstOrFail()
        assert.equal(auditPago.entrada.auditoria.comprobante.origen, 'cobro')
        await afirmarLibroCuadrado(assert)

        // la lista y el detalle traen el comprobante
        const detalle = await estado(client.get(`/api/v1/pagos/${pago.id}`).bearerToken(token), 200)
        assert.equal(detalle.body().comprobante.id, pago.comprobante.id)
        const lista = await estado(
            client.get('/api/v1/pagos').qs({ cliente_id: pago.cliente_id }).bearerToken(token),
            200,
        )
        assert.equal(lista.body().data[0].comprobante.id, pago.comprobante.id)

        const ver = await estado(client.get(`/api/v1/pagos/${pago.id}/comprobante`).bearerToken(token), 200)
        assert.equal(ver.header('content-type'), 'image/png')
        assert.match(
            ver.header('content-disposition') ?? '',
            /^inline; filename="pago-\d+-comprobante\.png"$/,
        )
        assert.equal(ver.header('x-content-type-options'), 'nosniff')
        const bajar = await estado(
            client.get(`/api/v1/pagos/${pago.id}/comprobante`).qs({ descargar: true }).bearerToken(token),
            200,
        )
        assert.match(bajar.header('content-disposition') ?? '', /^attachment;/)

        // el mismo adjunto no sirve para otro pago
        const otro = await estado(
            pagoBancario(client, token, { comprobante_adjunto_id: adj.adjunto_id }),
            409,
        )
        assert.match(otro.body().type, /adjunto_usado$/)
    })

    test('archivo: tipo por la firma, 5 MB, requerido; la misma Idempotency-Key no sube dos veces', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const falso = await estado(subir(client, token, Buffer.from('no soy una imagen'), 'foto.png'), 422)
        assert.equal(falso.body().type, 'urn:argosisp:problema:archivo_tipo_no_permitido')
        assert.equal(falso.body().errors[0].field, 'archivo')
        const grande = await estado(
            subir(client, token, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'grande.png'),
            422,
        )
        assert.equal(grande.body().type, 'urn:argosisp:problema:archivo_muy_grande')
        const sinArchivo = await estado(
            client.post('/api/v1/pagos/adjuntos').bearerToken(token).field('nada', '1'),
            422,
        )
        assert.equal(sinArchivo.body().errors[0].rule, 'required')

        // PDF y JPG pasan
        await adjuntoId(client, token, PDF, 'boleta.pdf')
        await adjuntoId(client, token, JPG, 'boleta.jpg')

        const clave = unico('repetida')
        const una = await estado(
            client
                .post('/api/v1/pagos/adjuntos')
                .bearerToken(token)
                .header('Idempotency-Key', clave)
                .file('archivo', PNG, { filename: 'a.png' }),
            201,
        )
        const dos = await estado(
            client
                .post('/api/v1/pagos/adjuntos')
                .bearerToken(token)
                .header('Idempotency-Key', clave)
                .file('archivo', PNG, { filename: 'a.png' }),
            201,
        )
        assert.equal(dos.body().adjunto_id, una.body().adjunto_id)
    })

    test('solo transferencia, depósito y remesa: efectivo con adjunto es 422 con type fijo y no cobra', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const adj = await adjuntoId(client, token)
        const { clienteId } = await escenario()
        const antes = await db.from('billing.pagos').where('cliente_id', clienteId).count('* as n').first()
        const r = await estado(
            client
                .post('/api/v1/pagos')
                .bearerToken(token)
                .json({ cliente_id: clienteId, monto: '10.00', metodo: 'caja', comprobante_adjunto_id: adj }),
            422,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:comprobante_no_permitido_metodo')
        const despues = await db.from('billing.pagos').where('cliente_id', clienteId).count('* as n').first()
        assert.equal(Number(despues!.n), Number(antes!.n))

        // un pago en efectivo tampoco lo acepta después
        const efectivo = await estado(
            client
                .post('/api/v1/pagos')
                .bearerToken(token)
                .json({ cliente_id: clienteId, monto: '10.00', metodo: 'caja' }),
            201,
        )
        const despuesCaja = await estado(
            client
                .post(`/api/v1/pagos/${efectivo.body().id}/comprobante`)
                .bearerToken(token)
                .json({ adjunto_id: adj }),
            422,
        )
        assert.equal(despuesCaja.body().type, 'urn:argosisp:problema:comprobante_no_permitido_metodo')
    })

    test('agregar después: origen despues, una sola vez, adjunto de otro usuario y auditoría del pago', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const { token: contador } = await usuarioConRoles(['contabilidad'])
        const pago = await creado(pagoBancario(client, token, {}, 'remesa'))
        assert.isNull(pago.comprobante)

        // el adjunto que subió otro usuario no se liga
        const ajeno = await adjuntoId(client, contador)
        const noEs = await estado(
            client
                .post(`/api/v1/pagos/${pago.id}/comprobante`)
                .bearerToken(token)
                .json({ adjunto_id: ajeno }),
            422,
        )
        assert.equal(noEs.body().type, 'urn:argosisp:problema:adjunto_no_encontrado')

        const adj = await adjuntoId(client, token, PDF, 'boleta.pdf')
        const r = await estado(
            client
                .post(`/api/v1/pagos/${pago.id}/comprobante`)
                .bearerToken(token)
                .header('Idempotency-Key', unico('agregar'))
                .json({ adjunto_id: adj }),
            200,
        )
        assert.containSubset(r.body().comprobante, { origen: 'despues', tipo: 'application/pdf' })
        assert.isFalse(pago.tiene_comprobante)

        // el adjunto del cajero cuenta como comprobante (clip de la fila y filtro con/sin); no es boleta
        const rFicha = await estado(client.get(`/api/v1/pagos/${pago.id}`).bearerToken(token), 200)
        const ficha = rFicha.body()
        assert.isTrue(ficha.tiene_comprobante)
        assert.isNull(ficha.comprobante_id)
        const ids = async (comprobante: 'con' | 'sin') => {
            const rLista = await estado(
                client
                    .get('/api/v1/pagos')
                    .bearerToken(token)
                    .qs({ cliente_id: pago.cliente_id, comprobante }),
                200,
            )
            return rLista.body().data.map((p: { id: number }) => p.id) as number[]
        }
        assert.include(await ids('con'), pago.id)
        assert.notInclude(await ids('sin'), pago.id)
        const rHistorial = await estado(
            client.get(`/api/v1/pagos/${pago.id}/historial`).bearerToken(token),
            200,
        )
        const entradas = rHistorial.body().data as Array<{ accion: string; titulo: string }>
        assert.equal(
            entradas.find((e) => e.accion === 'pagos.adjuntar_comprobante')?.titulo,
            'Comprobante agregado',
        )

        const audit = await db
            .from('audit.acciones')
            .where('accion', 'pagos.adjuntar_comprobante')
            .where('entidad_tipo', 'pago')
            .where('entidad_id', pago.id)
            .where('resultado', 'ok')
            .firstOrFail()
        assert.equal(audit.entrada.auditoria.origen, 'despues')
        // el intento con el adjunto ajeno quedó auditado como error
        const errores = await db
            .from('audit.acciones')
            .where('accion', 'pagos.adjuntar_comprobante')
            .where('entidad_id', pago.id)
            .where('resultado', 'error')
        assert.lengthOf(errores, 1)
        assert.match(audit.entrada.auditoria.archivo.sha256, /^[0-9a-f]{64}$/)

        const otra = await adjuntoId(client, token)
        const ya = await estado(
            client.post(`/api/v1/pagos/${pago.id}/comprobante`).bearerToken(token).json({ adjunto_id: otra }),
            409,
        )
        assert.equal(ya.body().type, 'urn:argosisp:problema:pago_con_comprobante')
    })

    test('reemplazar con motivo: el anterior queda, se puede ver y la base no deja editar ni borrar', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const primero = await adjuntoId(client, token, PNG)
        const pago = await creado(pagoBancario(client, token, { comprobante_adjunto_id: primero }))
        const vigente = pago.comprobante.id
        const nuevo = await adjuntoId(client, token, PDF, 'buena.pdf')
        const url = `/api/v1/pagos/${pago.id}/comprobante/reemplazar`

        const sinMotivo = await estado(
            client
                .post(url)
                .bearerToken(token)
                .json({ adjunto_id: nuevo, comprobante_id: vigente, motivo: 'x' }),
            422,
        )
        assert.equal(sinMotivo.body().errors[0].field, 'motivo')
        const viejo = await estado(
            client
                .post(url)
                .bearerToken(token)
                .json({
                    adjunto_id: nuevo,
                    comprobante_id: vigente + 999999,
                    motivo: 'La foto salió borrosa',
                }),
            409,
        )
        assert.equal(viejo.body().type, 'urn:argosisp:problema:comprobante_cambio')

        const r = await estado(
            client
                .post(url)
                .bearerToken(token)
                .header('Idempotency-Key', unico('reemplazo'))
                .json({ adjunto_id: nuevo, comprobante_id: vigente, motivo: 'La foto salió borrosa' }),
            200,
        )
        const p = r.body()
        assert.containSubset(p.comprobante, {
            origen: 'reemplazo',
            tipo: 'application/pdf',
            reemplaza_id: vigente,
            motivo: 'La foto salió borrosa',
        })
        assert.lengthOf(p.comprobantes_anteriores, 1)
        assert.containSubset(p.comprobantes_anteriores[0], {
            id: vigente,
            origen: 'cobro',
            reemplazado_por_id: p.comprobante.id,
        })
        const audit = await db
            .from('audit.acciones')
            .where('accion', 'pagos.reemplazar_comprobante')
            .where('entidad_id', pago.id)
            .where('resultado', 'ok')
            .firstOrFail()
        assert.equal(audit.entrada.motivo, 'La foto salió borrosa')
        assert.equal(audit.entrada.auditoria.reemplaza_id, vigente)

        const actual = await estado(
            client.get(`/api/v1/pagos/${pago.id}/comprobante`).bearerToken(token),
            200,
        )
        assert.equal(actual.header('content-type'), 'application/pdf')
        const anterior = await estado(
            client
                .get(`/api/v1/pagos/${pago.id}/comprobante`)
                .qs({ comprobante_id: vigente })
                .bearerToken(token),
            200,
        )
        assert.equal(anterior.header('content-type'), 'image/png')
        await estado(
            client
                .get(`/api/v1/pagos/${pago.id}/comprobante`)
                .qs({ comprobante_id: 999999999 })
                .bearerToken(token),
            404,
        )

        await assert.rejects(() =>
            db.from('billing.pagos_comprobantes').where('id', vigente).update({ motivo: 'otro motivo' }),
        )
        await assert.rejects(() => db.from('billing.pagos_comprobantes').where('id', vigente).delete())
    })

    test('pago anulado: el comprobante se ve, no se agrega ni se reemplaza', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const adj = await adjuntoId(client, token)
        const pago = await creado(pagoBancario(client, token, { comprobante_adjunto_id: adj }))
        const sinComprobante = await creado(pagoBancario(client, token))
        for (const id of [pago.id, sinComprobante.id]) {
            await estado(
                client
                    .post(`/api/v1/pagos/${id}/anular`)
                    .bearerToken(token)
                    .json({ motivo: 'Boleta equivocada' }),
                200,
            )
        }
        await estado(client.get(`/api/v1/pagos/${pago.id}/comprobante`).bearerToken(token), 200)
        const otro = await adjuntoId(client, token)
        const agregar = await estado(
            client
                .post(`/api/v1/pagos/${sinComprobante.id}/comprobante`)
                .bearerToken(token)
                .json({ adjunto_id: otro }),
            409,
        )
        assert.equal(agregar.body().type, 'urn:argosisp:problema:pago_anulado')
        const reemplazar = await estado(
            client.post(`/api/v1/pagos/${pago.id}/comprobante/reemplazar`).bearerToken(token).json({
                adjunto_id: otro,
                comprobante_id: pago.comprobante.id,
                motivo: 'Otra foto mejor',
            }),
            409,
        )
        assert.equal(reemplazar.body().type, 'urn:argosisp:problema:pago_anulado')
        await afirmarLibroCuadrado(assert)
    })

    test('permisos: lectura no ve el archivo; soporte lo ve y no lo agrega; sin comprobante 404', async ({
        client,
        assert,
    }) => {
        const { token: cajero } = await usuarioConRoles(['cajero'])
        const { token: soporte } = await usuarioConRoles(['soporte'])
        const { token: lectura } = await usuarioConRoles(['lectura'])
        const adj = await adjuntoId(client, cajero)
        const pago = await creado(pagoBancario(client, cajero, { comprobante_adjunto_id: adj }))
        const sin = await creado(pagoBancario(client, cajero))

        await estado(client.get(`/api/v1/pagos/${pago.id}/comprobante`).bearerToken(lectura), 403)
        await estado(client.get(`/api/v1/pagos/${pago.id}/comprobante`).bearerToken(soporte), 200)
        await estado(
            client.post(`/api/v1/pagos/${sin.id}/comprobante`).bearerToken(soporte).json({ adjunto_id: adj }),
            403,
        )
        await estado(subir(client, soporte, PNG), 403)
        const vacio = await estado(client.get(`/api/v1/pagos/${sin.id}/comprobante`).bearerToken(cajero), 404)
        assert.match(vacio.body().detail, /no tiene comprobante/)
    })

    test('subir con permisos alternos: adjuntar o reemplazar después sin pagos.registrar; sin ninguno 403', async ({
        client,
        assert,
    }) => {
        const { token: cajero } = await usuarioConRoles(['cajero'])
        const soloAdjuntar = await rolConPermisos(['pagos.adjuntar_comprobante'])
        const soloReemplazar = await rolConPermisos(['pagos.reemplazar_comprobante'])
        const ninguno = await rolConPermisos(['pagos.ver_comprobante', 'clientes.ver'])
        const pago = await creado(pagoBancario(client, cajero))

        // agregar después: sube y liga sin pagos.registrar
        const adj = await adjuntoId(client, soloAdjuntar)
        const conComprobante = await estado(
            client
                .post(`/api/v1/pagos/${pago.id}/comprobante`)
                .bearerToken(soloAdjuntar)
                .header('Idempotency-Key', unico('agregar'))
                .json({ adjunto_id: adj }),
            200,
        )
        const vigente = conComprobante.body().comprobante.id as number

        // reemplazar: sube y reemplaza sin pagos.registrar
        const otro = await adjuntoId(client, soloReemplazar, PDF, 'buena.pdf')
        await estado(
            client
                .post(`/api/v1/pagos/${pago.id}/comprobante/reemplazar`)
                .bearerToken(soloReemplazar)
                .header('Idempotency-Key', unico('reemplazo'))
                .json({ adjunto_id: otro, comprobante_id: vigente, motivo: 'La foto salió borrosa' }),
            200,
        )

        const sinPermiso = await estado(subir(client, ninguno, PNG), 403)
        assert.include(
            sinPermiso.body().detail,
            'pagos.registrar o pagos.adjuntar_comprobante o pagos.reemplazar_comprobante',
        )
        await afirmarLibroCuadrado(assert)
    })

    test('cron de huérfanos: borra los adjuntos sin usar de más de 24 h, nunca los ligados', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const suelto = await adjuntoId(client, token)
        const reciente = await adjuntoId(client, token)
        const ligado = await adjuntoId(client, token)
        await estado(pagoBancario(client, token, { comprobante_adjunto_id: ligado }), 201)
        await db.rawQuery(
            `UPDATE billing.pagos_adjuntos SET creado_en = now() - interval '25 hours' WHERE id IN (?, ?)`,
            [suelto, ligado],
        )
        const filaSuelto = await db.from('billing.pagos_adjuntos').where('id', suelto).firstOrFail()
        const rutaSuelto = filaSuelto.ruta as string

        const r = await new LimpiarAdjuntosPago().execute({}, contextoPrueba())
        assert.isAtLeast(r.borrados, 1)
        assert.isNull(await db.from('billing.pagos_adjuntos').where('id', suelto).first())
        assert.isFalse(await archivosPagos.existe(rutaSuelto))
        assert.exists(await db.from('billing.pagos_adjuntos').where('id', reciente).first())
        assert.exists(await db.from('billing.pagos_adjuntos').where('id', ligado).first())
    })
})

/** Usuario con un rol a la medida que solo tiene estos permisos. */
async function rolConPermisos(permisos: string[]): Promise<string> {
    const [rol] = (await db
        .table('core.roles')
        .insert({ nombre: await unicoBd('rol'), descripcion: 'a la medida' })
        .returning('id')) as Array<{ id: number }>
    const filas = (await db.from('core.permisos').whereIn('nombre', permisos).select('id')) as Array<{
        id: number
    }>
    await db
        .table('core.roles_permisos')
        .multiInsert(filas.map((p) => ({ role_id: rol!.id, permiso_id: p.id })))
    const usuario = await Usuario.create({
        nombre: unico('Usuario'),
        email: `${unico('u')}@prueba.local`,
        password: 'clave-de-prueba',
        activo: true,
    })
    await db.table('core.usuarios_roles').insert({ usuario_id: usuario.id, role_id: rol!.id })
    const token = await Usuario.accessTokens.create(usuario)
    return token.value!.release()
}
