import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { escenario } from '#tests/billing/ayudas_billing'
import { textoDePdf } from '#tests/portal/ayudas_pdf'
import RegistrarPago from '#billing/actions/registrar_pago'
import { reimpresionDeCobro } from '#billing/reimpresiones'

/**
 * `GET /documentos/recibo-cobro/:cobroId?reimpresion_id=` (pedido de A3 del 18 dic): la marca
 * «REIMPRESIÓN · fecha · usuario» de una reimpresión registrada, arriba y como marca de agua, en carta
 * y en el rollo de 80 mm; 422 en `reimpresion_id` si no es de ese cobro.
 */

const ANCHO_POS = (80 * 72) / 25.4

/** `[ancho, alto]` de cada página. */
function paginas(documento: Buffer): Array<[number, number]> {
    return [...documento.toString('latin1').matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [
        Number(m[1]),
        Number(m[2]),
    ])
}

async function limpiarPlantillas() {
    await db.from('core.plantillas_documentos').delete()
}

/** Un pago de caja (un cobro) del admin y su reimpresión registrada por la API de A3. */
async function cobroReimpreso(client: ApiClient) {
    const datos = await escenario({ fecha_instalacion: '2026-09-01' })
    const { usuario, token } = await usuarioConRoles(['admin'])
    const pago = await new RegistrarPago().execute(
        { cliente_id: datos.clienteId, metodo: 'caja', monto: '150.00' },
        contextoPrueba(usuario.id),
    )
    const r = await estado(
        client.post(`/api/v1/pagos/${pago.id}/recibo/reimpresion`).bearerToken(token).json({}),
        200,
    )
    return {
        token,
        usuario,
        cobroId: pago.cobro_id!,
        reimpresionId: r.body().reimpresion.id as number,
        marca: r.body().reimpresion.marca as string,
    }
}

async function pdf(client: ApiClient, token: string, cobroId: number, qs: Record<string, unknown> = {}) {
    const r = await estado(
        client.get(`/api/v1/documentos/recibo-cobro/${cobroId}`).qs(qs).bearerToken(token),
        200,
    )
    if (r.header('content-type') !== 'application/pdf') throw new Error('se esperaba application/pdf')
    return Buffer.from(r.body() as Buffer)
}

test.group('Portal · recibo de cobro · marca de reimpresión', (group) => {
    group.each.setup(limpiarPlantillas)
    group.each.teardown(limpiarPlantillas)
    group.each.teardown(() => soloEmpresaPrincipal())

    test('con reimpresion_id: la marca arriba y como marca de agua, en carta y en POS 80 mm', async ({
        client,
        assert,
    }) => {
        const c = await cobroReimpreso(client)
        assert.match(c.marca, /^REIMPRESIÓN · \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · /)
        assert.include(c.marca, c.usuario.nombre)
        const registrada = await reimpresionDeCobro(c.reimpresionId, c.cobroId)
        assert.equal(registrada!.marca, c.marca)

        // carta (la de fábrica predeterminada)
        const carta = await pdf(client, c.token, c.cobroId, { reimpresion_id: c.reimpresionId })
        assert.deepEqual(paginas(carta), [[612, 792]])
        const textoCarta = textoDePdf(carta)
        assert.include(textoCarta, c.marca)
        assert.include(textoCarta, 'Comprobante de cobro')
        // la línea completa arriba y la marca de agua aparte: «REIMPRESIÓN» al menos dos veces
        assert.isAtLeast(textoCarta.split('REIMPRESIÓN').length - 1, 2)

        // POS 80 mm
        const pos = await estado(
            client
                .post('/api/v1/plantillas-documentos')
                .bearerToken(c.token)
                .json({ tipo: 'recibo_cobro', nombre: 'POS 80 mm', formato: 'pos_80' }),
            201,
        )
        const ticket = await pdf(client, c.token, c.cobroId, {
            reimpresion_id: c.reimpresionId,
            plantilla_id: pos.body().id,
        })
        const [[ancho]] = paginas(ticket) as [[number, number]]
        assert.closeTo(ancho, ANCHO_POS, 0.01)
        const textoTicket = textoDePdf(ticket)
        assert.include(textoTicket, c.marca)
        assert.include(textoTicket, 'Comprobante de cobro')
        assert.isAtLeast(textoTicket.split('REIMPRESIÓN').length - 1, 2)
    })

    test('sin reimpresion_id: el PDF de siempre, sin marca', async ({ client, assert }) => {
        const c = await cobroReimpreso(client)
        const normal = await pdf(client, c.token, c.cobroId)
        const texto = textoDePdf(normal)
        assert.include(texto, 'Comprobante de cobro')
        assert.notInclude(texto, 'REIMPRESIÓN')
        assert.deepEqual(paginas(normal), [[612, 792]])
    })

    test('reimpresion_id de otro cobro o inexistente: 422 en reimpresion_id', async ({ client, assert }) => {
        const c = await cobroReimpreso(client)
        const otro = await cobroReimpreso(client)
        assert.notEqual(otro.cobroId, c.cobroId)

        for (const reimpresionId of [otro.reimpresionId, 999_999_999]) {
            const r = await estado(
                client
                    .get(`/api/v1/documentos/recibo-cobro/${c.cobroId}`)
                    .qs({ reimpresion_id: reimpresionId })
                    .bearerToken(c.token),
                422,
            )
            assert.equal(r.header('content-type')?.split(';')[0], 'application/problem+json')
            assert.containSubset(r.body().errors, [{ field: 'reimpresion_id' }])
        }

        // otra acción auditada sobre un pago del mismo cobro tampoco es una reimpresión
        const registrar = await db
            .from('audit.acciones')
            .where('accion', 'pagos.registrar')
            .orderBy('id', 'desc')
            .select('id')
            .firstOrFail()
        await estado(
            client
                .get(`/api/v1/documentos/recibo-cobro/${c.cobroId}`)
                .qs({ reimpresion_id: Number(registrar.id) })
                .bearerToken(c.token),
            422,
        )
    })

    test('los permisos de la ruta siguen: sin pagos.ver, 403 aunque traiga reimpresion_id', async ({
        client,
    }) => {
        const c = await cobroReimpreso(client)
        const tecnico = await usuarioConRoles(['tecnico'])
        await estado(
            client
                .get(`/api/v1/documentos/recibo-cobro/${c.cobroId}`)
                .qs({ reimpresion_id: c.reimpresionId })
                .bearerToken(tecnico.token),
            403,
        )
    })
})
