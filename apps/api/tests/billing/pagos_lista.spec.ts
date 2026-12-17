import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, usuarioConRoles } from '#tests/ayudas'
import { afirmarLibroCuadrado, cajeroDe, nuevaCaja } from '#tests/ledger/ayudas_libro'
import RegistrarPago from '#billing/actions/registrar_pago'
import {
    bancoId,
    cuentaBancariaPrueba,
    escenario,
    facturasDe,
    generar,
    unicoBd,
} from '#tests/billing/ayudas_billing'
import { marcaReimpresion } from '#billing/actions/reimprimir_recibo'

/**
 * Diseño Facturación › Pagos (aprobado por el PM el 16 dic 2026): columnas y filtros de GET /pagos,
 * acciones con motivo en GET /pagos/:id, historial con pagos.ver, reimpresión auditada y el 409
 * `pago_cambiado` con la versión del pago.
 */

const RUTA = '/api/v1/pagos'
/** Cuerpo de la respuesta tras verificar el status. */
async function cuerpoDe(peticion: Parameters<typeof estado>[0], status: number) {
    const respuesta = await estado(peticion, status)
    return respuesta.body()
}

const idsDe = (cuerpo: { data: Array<{ id: number }> }) => cuerpo.data.map((p) => p.id)

async function campo(ver: () => Promise<Record<string, unknown>>, nombre: string): Promise<unknown> {
    const cuerpo = await ver()
    return cuerpo[nombre]
}

const tipo = (codigo: string) => `urn:argosisp:problema:${codigo}`

const pagar = (
    clienteId: number,
    monto: string,
    actorId: number | null = null,
    extra: Record<string, unknown> = {},
) =>
    new RegistrarPago().execute(
        { cliente_id: clienteId, metodo: 'caja', monto, ...extra },
        contextoPrueba(actorId),
    )

/** Dos facturas de Q150 (septiembre y octubre). */
async function conDosFacturas() {
    const datos = await escenario({ fecha_instalacion: '2026-09-01' })
    await generar(datos.servicioId, '2026-10-01')
    const cliente = await db.from('core.clientes').where('id', datos.clienteId).select('codigo').firstOrFail()
    return { ...datos, codigo: cliente.codigo as string }
}

/** Enciende la FEL opcional de la empresa 1 mientras corre `fn` y la deja como estaba. */
async function conFelOpcional(fn: () => Promise<void>) {
    const previo = (await db.from('fiscal.fel_configuracion').where('empresa_id', 1).first()) as {
        modo: string
        proveedor: string | null
    } | null
    await db.rawQuery(
        `INSERT INTO fiscal.fel_configuracion (empresa_id, proveedor, modo) VALUES (1, 'falso', 'opcional')
         ON CONFLICT (empresa_id) DO UPDATE SET proveedor = 'falso', modo = 'opcional'`,
    )
    try {
        await fn()
    } finally {
        if (previo) {
            await db
                .from('fiscal.fel_configuracion')
                .where('empresa_id', 1)
                .update({ modo: previo.modo, proveedor: previo.proveedor })
        } else {
            await db.from('fiscal.fel_configuracion').where('empresa_id', 1).update({ modo: 'desactivada' })
        }
    }
}

async function dte(facturaId: number, estadoDte: 'certificado' | 'rechazado') {
    await db.table('fiscal.dte').insert({
        empresa_id: 1,
        documento_tipo: 'factura',
        documento_id: facturaId,
        tipo_dte: 'FACT',
        estado: estadoDte,
        proveedor: 'falso',
        ambiente: 'pruebas',
        identificador: randomUUID(),
        receptor: JSON.stringify({ nit: 'CF', nombre: 'Consumidor final' }),
        total: '150.00',
        iva: '16.07',
        definitivo: estadoDte === 'rechazado',
        ...(estadoDte === 'certificado'
            ? { autorizacion: randomUUID(), serie: 'A', numero: '1', certificado_en: new Date() }
            : { ultimo_error: 'NIT inválido' }),
    })
}

test.group('billing · pagos · lista (diseño 16 dic)', () => {
    test('columnas: cliente con código, caja y cajero, procedencia, comprobante y SAT; filtros nuevos y cantidad', async ({
        client,
        assert,
    }) => {
        const { clienteId, codigo } = await conDosFacturas()
        const { usuario } = await usuarioConRoles(['cajero'])
        const { token } = await usuarioConRoles(['admin'])
        const referencia = await unicoBd('BOL')
        const pago = await pagar(clienteId, '150.00', usuario.id, { referencia })
        await afirmarLibroCuadrado(assert)

        const pagina = await estado(
            client.get(RUTA).qs({ cliente_id: clienteId, con_cantidad: 1 }).bearerToken(token),
            200,
        )
        assert.equal(pagina.body().cantidad, 1)
        const fila = pagina.body().data[0]
        assert.containSubset(fila, {
            id: pago.id,
            cliente_codigo: codigo,
            cajero_id: usuario.id,
            cajero_nombre: usuario.nombre,
            tiene_comprobante: false,
            comprobante_id: null,
            recibo_numero: null,
            procedencia: { tipo: 'caja' },
            sat: { estado: 'no_aplica', facturas: 1, certificadas: 0, rechazadas: 0 },
        })
        assert.isString(fila.caja_nombre)
        assert.equal(fila.procedencia.texto, fila.caja_nombre)
        // sin con_cantidad no hay cantidad
        const sinTotal = await estado(client.get(RUTA).qs({ cliente_id: clienteId }).bearerToken(token), 200)
        assert.notProperty(sinTotal.body(), 'cantidad')

        const buscar = async (qs: Record<string, unknown>) =>
            idsDe(await cuerpoDe(client.get(RUTA).qs(qs).bearerToken(token), 200))
        assert.deepEqual(await buscar({ q: codigo }), [pago.id])
        assert.deepEqual(await buscar({ q: referencia.slice(2).toLowerCase() }), [pago.id])
        assert.include(await buscar({ q: `Recibo #${pago.id}` }), pago.id)
        assert.deepEqual(await buscar({ q: 'no-existe-%_', cliente_id: clienteId }), [])
        assert.deepEqual(await buscar({ comprobante: 'con', cliente_id: clienteId }), [])
        assert.deepEqual(await buscar({ comprobante: 'sin', cliente_id: clienteId }), [pago.id])
        assert.deepEqual(await buscar({ cajero_id: usuario.id }), [pago.id])
        // la FEL está apagada: ningún pago sale como «sin certificar»
        assert.deepEqual(await buscar({ sat: 'sin_certificar', cliente_id: clienteId }), [])

        // sin caja: la procedencia dice de dónde vino
        const cuenta = await cuentaBancariaPrueba()
        const transferencia = await pagar(clienteId, '150.00', usuario.id, {
            metodo: 'transferencia',
            banco_origen_id: await bancoId(),
            cuenta_bancaria_id: cuenta.id,
            referencia: await unicoBd('TRF'),
        })
        const vista = await estado(client.get(`${RUTA}/${transferencia.id}`).bearerToken(token), 200)
        assert.equal(vista.body().caja_nombre, null)
        assert.equal(vista.body().procedencia.tipo, 'banco')
        assert.match(vista.body().procedencia.texto, /^Banco · /)
    })

    test('resumen SAT por pago y filtro sat: sin certificar → rechazada → certificada', async ({
        client,
        assert,
    }) => {
        await conFelOpcional(async () => {
            const { clienteId, servicioId } = await conDosFacturas()
            const { token } = await usuarioConRoles(['admin'])
            const pago = await pagar(clienteId, '300.00')
            const [septiembre, octubre] = await facturasDe(servicioId)
            const ver = async () => await cuerpoDe(client.get(`${RUTA}/${pago.id}`).bearerToken(token), 200)
            const ids = async (sat: string) =>
                idsDe(
                    await cuerpoDe(
                        client.get(RUTA).qs({ sat, cliente_id: clienteId }).bearerToken(token),
                        200,
                    ),
                )

            assert.deepEqual(await campo(ver, 'sat'), {
                estado: 'sin_certificar',
                facturas: 2,
                certificadas: 0,
                rechazadas: 0,
            })
            assert.deepEqual(await ids('sin_certificar'), [pago.id])
            const acciones = (await campo(ver, 'acciones')) as Array<{ accion: string }>
            const certificar = acciones.find((a) => a.accion === 'certificar')
            assert.containSubset(certificar, { permitida: true, detalle: '2 de 2 sin certificar' })

            await dte(septiembre!.id, 'certificado')
            await dte(octubre!.id, 'rechazado')
            const mixta = await ver()
            assert.deepEqual(mixta.sat, { estado: 'rechazada', facturas: 2, certificadas: 1, rechazadas: 1 })
            assert.deepEqual(await ids('rechazada'), [pago.id])
            assert.deepEqual(await ids('sin_certificar'), [pago.id])
            assert.containSubset(
                mixta.acciones.find((a: { accion: string }) => a.accion === 'reintentar_sat'),
                { permitida: true },
            )
            assert.containSubset(mixta.fel_facturas, [
                { factura_id: septiembre!.id, fel_estado: 'certificado' },
                { factura_id: octubre!.id, fel_estado: 'rechazado' },
            ])

            await dte(octubre!.id, 'certificado')
            const lista = await ver()
            assert.deepEqual(lista.sat, {
                estado: 'certificada',
                facturas: 2,
                certificadas: 2,
                rechazadas: 0,
            })
            assert.deepEqual(await ids('sin_certificar'), [])
            assert.containSubset(
                lista.acciones.find((a: { accion: string }) => a.accion === 'certificar'),
                { permitida: false, motivo: { codigo: 'ya_certificada' } },
            )
        })
    })
})

test.group('billing · pagos · acciones, versión, historial y reimpresión', () => {
    test('acciones: el rol esconde, el estado apaga con motivo', async ({ client, assert }) => {
        const { clienteId } = await conDosFacturas()
        const { token: cajero } = await usuarioConRoles(['cajero'])
        const { token: conta } = await usuarioConRoles(['contabilidad'])
        // deja Q0.50 en septiembre: cabe en el tope de diferencia
        const pago = await pagar(clienteId, '149.50')

        const delCajero = await cuerpoDe(client.get(`${RUTA}/${pago.id}`).bearerToken(cajero), 200)
        assert.deepEqual(
            delCajero.acciones.map((a: { accion: string }) => a.accion),
            ['reimprimir', 'historial', 'cobrar_otra_vez'],
        )
        assert.equal(delCajero.documento, 'comprobante_cobro')

        const deConta = await cuerpoDe(client.get(`${RUTA}/${pago.id}`).bearerToken(conta), 200)
        const accion = (nombre: string) =>
            deConta.acciones.find((a: { accion: string }) => a.accion === nombre) as Record<string, unknown>
        assert.containSubset(accion('anular'), { permitida: true, permiso: 'pagos.anular', grupo: 'cuidado' })
        assert.containSubset(accion('mover_a_favor'), { permitida: true, permiso: 'pagos.desaplicar' })
        assert.containSubset(accion('mover_a_factura'), { permitida: true, permiso: 'pagos.reasignar' })
        assert.containSubset(accion('cerrar_diferencia'), { permitida: true })
        assert.match(accion('cerrar_diferencia').detalle as string, /^Quedan Q 0\.50/)
        assert.containSubset(accion('contabilidad'), { permitida: true, permiso: 'libro.ver' })

        await estado(
            client.post(`${RUTA}/${pago.id}/anular`).bearerToken(conta).json({ motivo: 'Cobro duplicado' }),
            200,
        )
        const anulado = await cuerpoDe(client.get(`${RUTA}/${pago.id}`).bearerToken(conta), 200)
        for (const nombre of ['anular', 'mover_a_favor', 'mover_a_factura', 'cerrar_diferencia']) {
            assert.containSubset(
                anulado.acciones.find((a: { accion: string }) => a.accion === nombre),
                { permitida: false, motivo: { codigo: 'pago_anulado' } },
                nombre,
            )
        }
        // el mismo motivo es el type de la acción
        const otraVez = await estado(
            client.post(`${RUTA}/${pago.id}/anular`).bearerToken(conta).json({ motivo: 'Otra vez' }),
            422,
        )
        assert.equal(otraVez.body().type, tipo('pago_anulado'))
        await afirmarLibroCuadrado(assert)
    })

    test('version e If-Match: 409 pago_cambiado si otra persona lo movió', async ({ client, assert }) => {
        const { clienteId } = await conDosFacturas()
        const { token } = await usuarioConRoles(['contabilidad'])
        const pago = await pagar(clienteId, '149.50')
        const leido = await cuerpoDe(client.get(`${RUTA}/${pago.id}`).bearerToken(token), 200)
        const leida = leido.version as number

        // otra persona cierra la diferencia: el pago cambia de versión
        await estado(
            client.post(`${RUTA}/${pago.id}/cerrar-diferencia`).bearerToken(token).json({ version: leida }),
            201,
        )
        const conflicto = await estado(
            client
                .post(`${RUTA}/${pago.id}/anular`)
                .bearerToken(token)
                .header('If-Match', `"${leida}"`)
                .json({ motivo: 'Cobro duplicado' }),
            409,
        )
        assert.equal(conflicto.body().type, tipo('pago_cambiado'))
        assert.containSubset(conflicto.body().errors, [{ field: 'version', rule: 'pago_cambiado' }])
        const sigueVigente = await cuerpoDe(client.get(`${RUTA}/${pago.id}`).bearerToken(token), 200)
        assert.equal(sigueVigente.estado, 'registrado')
        assert.equal(sigueVigente.version, leida + 1)

        // con los datos nuevos sí se anula
        await estado(
            client
                .post(`${RUTA}/${pago.id}/anular`)
                .bearerToken(token)
                .header('If-Match', String(sigueVigente.version))
                .json({ motivo: 'Cobro duplicado' }),
            200,
        )
        await afirmarLibroCuadrado(assert)
    })

    test('reimpresión sin confirmación: queda auditada, sale marcada y aparece en el historial (pagos.ver)', async ({
        client,
        assert,
    }) => {
        const { clienteId } = await conDosFacturas()
        const { usuario, token: cajero } = await usuarioConRoles(['cajero'])
        const { token: conta } = await usuarioConRoles(['contabilidad'])
        const pago = await pagar(clienteId, '150.00', usuario.id)

        const r = await cuerpoDe(
            client.post(`${RUTA}/${pago.id}/recibo/reimpresion`).bearerToken(cajero).json({}),
            200,
        )
        assert.equal(r.documento, 'comprobante_cobro')
        assert.equal(r.cobro.id, pago.cobro_id)
        assert.equal(r.pago.id, pago.id)
        assert.equal(r.reimpresion.usuario_id, usuario.id)
        assert.equal(r.reimpresion.marca, marcaReimpresion(new Date(r.reimpresion.en), usuario.nombre))
        assert.match(r.reimpresion.marca, /^REIMPRESIÓN · \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · /)
        const auditada = await db
            .from('audit.acciones')
            .where('accion', 'pagos.reimprimir_recibo')
            .where('entidad_tipo', 'pago')
            .where('entidad_id', pago.id)
            .first()
        assert.isNotNull(auditada)
        assert.equal(
            await db
                .from('audit.outbox')
                .where('request_id', auditada.request_id)
                .count('* as n')
                .first()
                .then((f) => Number(f.n)),
            0,
        )

        await estado(
            client
                .post(`${RUTA}/${pago.id}/anular`)
                .bearerToken(conta)
                .json({ motivo: 'Se cobró al cliente equivocado' }),
            200,
        )
        // el cajero no tiene bitacora.ver, pero ve el historial del pago
        await estado(client.get('/api/v1/bitacora/acciones').bearerToken(cajero), 403)
        const historial = await cuerpoDe(client.get(`${RUTA}/${pago.id}/historial`).bearerToken(cajero), 200)
        assert.equal(historial.pago_id, pago.id)
        assert.deepEqual(
            historial.data.map((e: { accion: string }) => e.accion),
            ['pagos.registrar', 'pagos.reimprimir_recibo', 'pagos.anular'],
        )
        const [cobro, reimpresion, anulacion] = historial.data
        assert.containSubset(cobro, {
            titulo: 'Cobro registrado',
            actor: { tipo: 'usuario', id: usuario.id, nombre: usuario.nombre },
            caja: { id: pago.caja_id },
            detalle: { monto: '150.00' },
        })
        assert.containSubset(reimpresion, { titulo: 'Recibo reimpreso', actor: { id: usuario.id } })
        assert.containSubset(anulacion, {
            titulo: 'Pago anulado',
            detalle: { motivo: 'Se cobró al cliente equivocado' },
        })
        assert.isString(anulacion.tecnico.request_id)
        // nada de la entrada fuera de motivo, monto y facturas
        assert.notProperty(anulacion, 'entrada')
        assert.notProperty(anulacion.detalle, 'pago_id')
    })

    test('alcance por caja: un cajero de otra caja no ve la lista, el historial ni reimprime', async ({
        client,
        assert,
    }) => {
        const { clienteId } = await conDosFacturas()
        const pago = await pagar(clienteId, '150.00')
        const { token } = await cajeroDe(await nuevaCaja())
        const lista = await cuerpoDe(client.get(RUTA).qs({ cliente_id: clienteId }).bearerToken(token), 200)
        assert.deepEqual(lista.data, [])
        await estado(client.get(`${RUTA}/${pago.id}/historial`).bearerToken(token), 403)
        await estado(client.post(`${RUTA}/${pago.id}/recibo/reimpresion`).bearerToken(token).json({}), 403)
    })
})
