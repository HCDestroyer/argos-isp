import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { afirmarLibroCuadrado, saldoTexto } from '#tests/ledger/ayudas_libro'
import { afirmarLibro as afirmarLibroAuditor } from '#tests/contabilidad/verificar_libro'
import { crearClienteFila } from '#tests/core/fabricas'
import RegistrarPago from '#billing/actions/registrar_pago'
import AnularPago from '#billing/actions/anular_pago'
import AnularFactura from '#billing/actions/anular_factura'
import { saldoAnticipos } from '#billing/cobros'
import { sustituirTransporteReportes, type MensajeReporte } from '#billing/reportes/correo'
import { errorDe } from '#tests/contabilidad/ayudas_contabilidad'
import { estadoServicio, eventosDe, facturasDe, servicioCortado } from '#tests/billing/ayudas_billing'
import { cola, datosNit, empresasFel, envejecerFactura, servicioFel } from '#tests/fiscal/ayudas_fel'

/**
 * Tableros «Factura, servicio y empresa» (aprobados por el PM el 30 nov 2026): anular una factura con
 * pagos en un paso (saldo a favor, otra factura, anular el pago, nota de crédito fuera de plazo), la
 * simulación, desaplicar y reasignar pagos, acciones de la factura, lista con pestañas y filtro SAT,
 * PDF, envío y la configuración de la empresa. El libro se revisa con los invariantes del auditor.
 */

/** Invariantes del auditor (`tests/contabilidad/verificar_libro.ts`), sin excepciones. */
const afirmarLibro = afirmarLibroAuditor

async function pagar(clienteId: number, monto: string) {
    return new RegistrarPago().execute({ cliente_id: clienteId, metodo: 'caja', monto }, contextoPrueba())
}

async function aFavor(clienteId: number, empresaId = 1) {
    const saldo = await saldoAnticipos(db.connection(), clienteId, empresaId)
    return saldo.toFixed(2)
}

async function campoFactura(id: number, campo: 'estado' | 'pagado'): Promise<string> {
    const fila = (await db.from('billing.facturas').where('id', id).firstOrFail()) as Record<string, string>
    return fila[campo]!
}

async function estadoPago(id: number): Promise<string> {
    const fila = await db.from('billing.pagos').where('id', id).firstOrFail()
    return fila.estado
}

test.group('billing · anular factura con pagos', () => {
    test('saldo_a_favor: el pago queda vigente, la factura se anula y el dinero queda a favor', async ({
        client,
        assert,
    }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre, octubre] = await facturasDe(servicioId)
        const pago = await pagar(clienteId, '300.00')
        assert.equal(await estadoServicio(servicioId), 'activo')
        const { token: cajero } = await usuarioConRoles(['cajero'])
        const { token } = await usuarioConRoles(['contabilidad'])
        const ruta = `/api/v1/facturas/${septiembre!.id}/anular`

        const sin = await estado(
            client.post(ruta).bearerToken(token).json({ motivo: 'se emitió dos veces' }),
            409,
        )
        assert.equal(sin.body().type, 'urn:argosisp:problema:factura_con_pagos')
        await estado(
            client
                .post(ruta)
                .bearerToken(cajero)
                .json({ motivo: 'se emitió dos veces', pagos: { modo: 'saldo_a_favor' } }),
            403,
        )

        // la simulación no cambia nada
        const asientosAntes = await db.from('ledger.asientos').count('* as n').first()
        const sim = await estado(
            client.post(`${ruta}/simular`).bearerToken(token).json({ motivo: 'se emitió dos veces' }),
            200,
        )
        assert.isTrue(sim.body().simulacion)
        assert.equal(sim.body().factura.estado, 'anulada')
        assert.containSubset(sim.body().anulacion.pagos, [
            { pago_id: pago.id, modo: 'saldo_a_favor', aplicado: '150.00', a_saldo_a_favor: '150.00' },
        ])
        assert.containSubset(sim.body().modos, [
            { modo: 'saldo_a_favor', permitido: true },
            { modo: 'anular_pago', permitido: true },
        ])
        assert.lengthOf(sim.body().pagos_aplicados, 1)
        assert.equal(sim.body().anulacion.cliente.saldo_a_favor_despues, '150.00')
        assert.deepEqual(await db.from('ledger.asientos').count('* as n').first(), asientosAntes)
        assert.equal(await campoFactura(septiembre!.id, 'estado'), 'pagada')

        const r = await estado(
            client
                .post(ruta)
                .bearerToken(token)
                .json({ motivo: 'se emitió dos veces', pagos: { modo: 'saldo_a_favor' } }),
            200,
        )
        assert.equal(r.body().estado, 'anulada')
        assert.equal(r.body().anulacion.sat.camino, 'sin_dte')
        assert.equal(r.body().anulacion.sat.resultado, 'anulada')
        assert.containSubset(r.body().anulacion.facturas, [
            { factura_id: septiembre!.id, estado_antes: 'pagada', estado_despues: 'anulada' },
        ])
        assert.equal(r.body().anulacion.cliente.saldo_a_favor_despues, '150.00')
        assert.isAbove(r.body().anulacion.asientos.length, 1)

        const p = await db.from('billing.pagos').where('id', pago.id).firstOrFail()
        assert.equal(p.estado, 'registrado')
        assert.equal(await aFavor(clienteId), '150.00')
        assert.equal(await saldoTexto(clienteId), '0.00')
        assert.equal(await campoFactura(octubre!.id, 'estado'), 'pagada')
        const [evento] = await eventosDe('pago.reasignado', 'pago_id', pago.id)
        assert.containSubset(evento.payload, {
            pago_id: pago.id,
            factura_origen_id: septiembre!.id,
            destino: 'saldo_a_favor',
            factura_destino_id: null,
            monto: '150.00',
            origen: 'anulacion_factura',
            anulacion_factura_id: septiembre!.id,
            servicios: [servicioId],
        })
        // GET /pagos/:id: lo aplicado neto, sin la factura de la que salió
        const verPago = await estado(client.get(`/api/v1/pagos/${pago.id}`).bearerToken(token), 200)
        assert.deepEqual(
            verPago.body().aplicaciones.map((a: { factura_id: number }) => a.factura_id),
            [octubre!.id],
        )
        await afirmarLibroCuadrado(assert)
        await afirmarLibro(assert, 1, { clientes: [clienteId] })

        // anular el pago después: no revive la factura anulada y deja todo en cero
        await new AnularPago().execute({ pago_id: pago.id, motivo: 'devolución' }, contextoPrueba())
        assert.equal(await campoFactura(septiembre!.id, 'estado'), 'anulada')
        assert.equal(await campoFactura(octubre!.id, 'estado'), 'vencida')
        assert.equal(await aFavor(clienteId), '0.00')
        assert.equal(await saldoTexto(clienteId), '150.00')
        await afirmarLibro(assert, 1, { clientes: [clienteId] })
    })

    test('saldo_a_favor con otra deuda: el dinero paga enseguida la otra factura y reactiva', async ({
        assert,
    }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre, octubre] = await facturasDe(servicioId)
        await pagar(clienteId, '150.00')
        assert.equal(await estadoServicio(servicioId), 'limitado')
        const r = await new AnularFactura().execute(
            { factura_id: septiembre!.id, motivo: 'no correspondía', pagos: { modo: 'saldo_a_favor' } },
            contextoPrueba(),
        )
        assert.equal(r.estado, 'anulada')
        assert.equal(await campoFactura(octubre!.id, 'estado'), 'pagada')
        assert.equal(await aFavor(clienteId), '0.00')
        assert.containSubset(r.anulacion.servicio, { de: 'limitado', a: 'activo', cambiado: true })
        await afirmarLibro(assert, 1, { clientes: [clienteId] })
    })

    test('otra_factura: pasa al destino hasta su saldo y lo demás queda a favor', async ({ assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre, octubre] = await facturasDe(servicioId)
        // 200 = septiembre completa + 50 a octubre
        const pago = await pagar(clienteId, '200.00')
        // un cargo de otro servicio del cliente no hace falta: octubre es la destino (debe 100)
        const r = await new AnularFactura().execute(
            {
                factura_id: septiembre!.id,
                motivo: 'periodo equivocado',
                pagos: { modo: 'otra_factura', factura_destino_id: octubre!.id },
            },
            contextoPrueba(),
        )
        assert.containSubset(r.anulacion.pagos, [
            {
                pago_id: pago.id,
                modo: 'otra_factura',
                aplicado: '150.00',
                a_factura: { factura_id: octubre!.id, monto: '100.00' },
                a_saldo_a_favor: '50.00',
            },
        ])
        assert.equal(await campoFactura(octubre!.id, 'estado'), 'pagada')
        assert.equal(await aFavor(clienteId), '50.00')
        assert.lengthOf(await eventosDe('pago.reasignado', 'pago_id', pago.id), 2)
        const destinoMal = await errorDe(
            new AnularFactura().execute(
                {
                    factura_id: octubre!.id,
                    motivo: 'otra vez',
                    pagos: { modo: 'otra_factura', factura_destino_id: octubre!.id },
                },
                contextoPrueba(),
            ),
        )
        assert.equal(destinoMal.codigo, 'factura_destino_invalida')
        await afirmarLibro(assert, 1, { clientes: [clienteId] })
    })

    test('anular_pago: devuelve el dinero y sus otras facturas vuelven a deber', async ({
        client,
        assert,
    }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre, octubre] = await facturasDe(servicioId)
        const pago = await pagar(clienteId, '300.00')
        const { token } = await usuarioConRoles(['contabilidad'])
        const r = await estado(
            client
                .post(`/api/v1/facturas/${septiembre!.id}/anular`)
                .bearerToken(token)
                .json({ motivo: 'cobro duplicado', pagos: { modo: 'anular_pago' } }),
            200,
        )
        assert.containSubset(r.body().anulacion.pagos, [{ pago_id: pago.id, pago_anulado: true }])
        assert.equal(await estadoPago(pago.id), 'anulado')
        assert.equal(await campoFactura(septiembre!.id, 'estado'), 'anulada')
        assert.equal(await campoFactura(octubre!.id, 'estado'), 'vencida')
        assert.containSubset(r.body().anulacion.facturas, [
            { factura_id: octubre!.id, estado_antes: 'pagada', estado_despues: 'vencida' },
        ])
        assert.equal(await saldoTexto(clienteId), '150.00')
        assert.equal(await estadoServicio(servicioId), 'limitado')
        await afirmarLibro(assert, 1, { clientes: [clienteId] })
    })
})

test.group('billing · anular factura certificada fuera de plazo', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('FEL fuera de plazo: con nota_credito acredita la factura por el total en el mismo paso', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const cliente = await crearClienteFila(datosNit())
        const s = await servicioFel(e, 'emitir', '150.00', cliente)
        const f = s.facturas[0]!
        await cola(e)
        await new RegistrarPago().execute(
            { cliente_id: cliente, metodo: 'caja', monto: '150.00', empresa_id: e.B },
            e.ctx,
        )
        await envejecerFactura(f.id, 2)
        const sinNota = await errorDe(
            new AnularFactura().execute(
                { factura_id: f.id, motivo: 'tarde', pagos: { modo: 'saldo_a_favor' } },
                e.ctx,
            ),
        )
        assert.equal(sinNota.codigo, 'anulacion_fuera_de_plazo')
        const r = await new AnularFactura().execute(
            { factura_id: f.id, motivo: 'tarde', pagos: { modo: 'saldo_a_favor' }, nota_credito: true },
            e.ctx,
        )
        assert.equal(r.anulacion.sat.camino, 'nota_credito')
        assert.equal(r.anulacion.sat.resultado, 'acreditada')
        assert.equal(r.anulacion.sat.nota_credito?.monto, '150.00')
        assert.isNotNull(r.anulacion.sat.anulable_hasta)
        assert.equal(r.estado, 'pagada')
        assert.equal(await aFavor(cliente, e.B), '150.00')
        await afirmarLibro(assert, e.B, { clientes: [cliente] })
    })
})

test.group('billing · desaplicar y reasignar pagos', () => {
    test('reasignar mueve lo aplicado a otra factura; desaplicar sin otra deuda responde 409', async ({
        client,
        assert,
    }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre, octubre] = await facturasDe(servicioId)
        const pago = await pagar(clienteId, '150.00')
        const { token } = await usuarioConRoles(['contabilidad'])
        const { token: cajero } = await usuarioConRoles(['cajero'])
        await estado(
            client.post(`/api/v1/pagos/${pago.id}/reasignar`).bearerToken(cajero).json({
                factura_id: septiembre!.id,
                factura_destino_id: octubre!.id,
                motivo: 'se aplicó mal',
            }),
            403,
        )
        const r = await estado(
            client.post(`/api/v1/pagos/${pago.id}/reasignar`).bearerToken(token).json({
                factura_id: septiembre!.id,
                factura_destino_id: octubre!.id,
                monto: '60.00',
                motivo: 'se aplicó mal',
            }),
            200,
        )
        assert.containSubset(r.body().reasignacion, { destino: 'factura', monto: '60.00' })
        assert.equal(await campoFactura(septiembre!.id, 'pagado'), '90.00')
        assert.equal(await campoFactura(octubre!.id, 'pagado'), '60.00')
        const mucho = await estado(
            client.post(`/api/v1/pagos/${pago.id}/reasignar`).bearerToken(token).json({
                factura_id: septiembre!.id,
                factura_destino_id: octubre!.id,
                monto: '95.00',
                motivo: 'más',
            }),
            422,
        )
        assert.equal(mucho.body().type, 'urn:argosisp:problema:monto_mayor_al_aplicado')
        await afirmarLibro(assert, 1, { clientes: [clienteId] })

        // desaplicar de octubre: la única otra deuda es septiembre → lo paga; si sobra con deuda, 409
        const d = await estado(
            client
                .post(`/api/v1/pagos/${pago.id}/desaplicar`)
                .bearerToken(token)
                .json({ factura_id: octubre!.id, motivo: 'a la más vieja' }),
            200,
        )
        assert.containSubset(d.body().aplicado_a, [{ factura_id: septiembre!.id, monto: '60.00' }])
        assert.equal(await campoFactura(septiembre!.id, 'estado'), 'pagada')
        // todo pagado: sacar 10 de septiembre los dejaría a favor mientras septiembre debe
        await pagar(clienteId, '150.00')
        assert.equal(await campoFactura(octubre!.id, 'estado'), 'pagada')
        const conDeuda = await estado(
            client
                .post(`/api/v1/pagos/${pago.id}/desaplicar`)
                .bearerToken(token)
                .json({ factura_id: septiembre!.id, monto: '10.00', motivo: 'sin destino' }),
            409,
        )
        assert.equal(conDeuda.body().type, 'urn:argosisp:problema:saldo_a_favor_con_deuda')
        await afirmarLibro(assert, 1, { clientes: [clienteId] })
    })
})

test.group('billing · acciones, lista, PDF y envío de la factura', () => {
    test('acciones por estado y por rol, con plazos', async ({ client, assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre] = await facturasDe(servicioId)
        const { token: cajero } = await usuarioConRoles(['cajero'])
        const { token } = await usuarioConRoles(['contabilidad'])
        const verComo = async (t: string) =>
            estado(client.get(`/api/v1/facturas/${septiembre!.id}`).bearerToken(t), 200).then((r) => r.body())
        const deCajero = await verComo(cajero)
        assert.sameMembers(
            deCajero.acciones.map((a: { accion: string }) => a.accion),
            ['cobrar', 'imprimir', 'enviar', 'historial', 'descargar_xml'],
        )
        assert.containSubset(deCajero.acciones, [
            { accion: 'cobrar', permitida: true, detalle: 'Tiene saldo de Q 150.00' },
        ])
        assert.isNull(deCajero.anulable_hasta)
        assert.equal(deCajero.documento, 'factura')

        await pagar(clienteId, '150.00')
        const pagada = await verComo(token)
        assert.containSubset(pagada.acciones, [
            { accion: 'cobrar', permitida: false, motivo: { codigo: 'pagada' } },
            { accion: 'sustituir', permitida: false, motivo: { codigo: 'tiene_pagos' } },
            { accion: 'nota_credito', permitida: false, motivo: { codigo: 'sin_saldo' } },
            { accion: 'anular', permitida: true },
        ])
        await new AnularFactura().execute(
            { factura_id: septiembre!.id, motivo: 'duplicada', pagos: { modo: 'saldo_a_favor' } },
            contextoPrueba(),
        )
        const anulada = await verComo(token)
        assert.containSubset(anulada.acciones, [
            { accion: 'imprimir', permitida: true },
            { accion: 'anular', permitida: false, motivo: { codigo: 'factura_anulada' } },
            { accion: 'enviar', permitida: false, motivo: { codigo: 'factura_anulada' } },
        ])
    })

    test('lista: pestañas con conteos y filtro sat', async ({ client, assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre] = await facturasDe(servicioId)
        await pagar(clienteId, '150.00')
        const { token } = await usuarioConRoles(['contabilidad'])
        const todas = await estado(
            client.get(`/api/v1/facturas?cliente_id=${clienteId}`).bearerToken(token),
            200,
        )
        assert.deepEqual(todas.body().conteos, {
            todas: 2,
            pendientes: 0,
            vencidas: 1,
            pagadas: 1,
            sat_por_resolver: 0,
            anuladas: 0,
        })
        const pagadas = await estado(
            client.get(`/api/v1/facturas?cliente_id=${clienteId}&pestana=pagadas`).bearerToken(token),
            200,
        )
        assert.deepEqual(
            pagadas.body().data.map((f: { id: number }) => f.id),
            [septiembre!.id],
        )
        const sinFel = await estado(
            client.get(`/api/v1/facturas?cliente_id=${clienteId}&sat=sin_fel`).bearerToken(token),
            200,
        )
        assert.lengthOf(sinFel.body().data, 2)
        const porResolver = await estado(
            client.get(`/api/v1/facturas?cliente_id=${clienteId}&sat=por_resolver`).bearerToken(token),
            200,
        )
        assert.lengthOf(porResolver.body().data, 0)
    })

    test('lista: «SAT por resolver» y filtro sat miran el DTE vigente o, sin vigente, el último rechazado', async ({
        client,
        assert,
    }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre, octubre] = await facturasDe(servicioId)
        const dte = (facturaId: number, estadoDte: string) =>
            db.rawQuery(
                `INSERT INTO fiscal.dte (empresa_id, documento_tipo, documento_id, tipo_dte, estado, proveedor,
                        ambiente, identificador, receptor, total, iva)
                 SELECT f.empresa_id, 'factura', f.id, 'FACT', ?, 'falso', 'pruebas', gen_random_uuid(), '{}', f.total, f.iva
                   FROM billing.facturas f WHERE f.id = ?`,
                [estadoDte, facturaId],
            )
        // septiembre: solo rechazos → por resolver; octubre: rechazado y después uno vigente en cola
        await dte(septiembre!.id, 'rechazado')
        await dte(septiembre!.id, 'rechazado')
        await dte(octubre!.id, 'rechazado')
        await dte(octubre!.id, 'pendiente')
        const { token } = await usuarioConRoles(['contabilidad'])
        const ids = async (qs: string) =>
            estado(client.get(`/api/v1/facturas?cliente_id=${clienteId}&${qs}`).bearerToken(token), 200).then(
                (r) => r.body().data.map((f: { id: number }) => f.id),
            )
        const todas = await estado(
            client.get(`/api/v1/facturas?cliente_id=${clienteId}`).bearerToken(token),
            200,
        )
        assert.equal(todas.body().conteos.sat_por_resolver, 1)
        assert.equal(todas.body().conteos.todas, 2)
        assert.deepEqual(await ids('sat=por_resolver'), [septiembre!.id])
        assert.deepEqual(await ids('pestana=sat_por_resolver'), [septiembre!.id])
        assert.deepEqual(await ids('sat=en_proceso'), [octubre!.id])
        assert.deepEqual(await ids('sat=sin_fel'), [])
        assert.deepEqual(await ids('sat=certificada'), [])
    })

    test('PDF único y envío por correo (WhatsApp no disponible)', async ({ client, assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre] = await facturasDe(servicioId)
        const { token } = await usuarioConRoles(['cajero'])
        const pdf = await estado(client.get(`/api/v1/facturas/${septiembre!.id}/pdf`).bearerToken(token), 200)
        assert.equal(pdf.header('content-type'), 'application/pdf')
        assert.equal(pdf.header('x-documento'), 'factura')

        const enviados: MensajeReporte[] = []
        sustituirTransporteReportes({
            async enviar(m) {
                enviados.push(m)
                return 'id-prueba'
            },
        })
        try {
            const sinCorreo = await estado(
                client.post(`/api/v1/facturas/${septiembre!.id}/enviar`).bearerToken(token).json({}),
                422,
            )
            assert.equal(sinCorreo.body().type, 'urn:argosisp:problema:envio_fallido')
            await db.from('core.clientes').where('id', clienteId).update({ email: 'cliente@ejemplo.com' })
            const r = await estado(
                client
                    .post(`/api/v1/facturas/${septiembre!.id}/enviar`)
                    .bearerToken(token)
                    .json({ canales: ['correo', 'whatsapp'] }),
                200,
            )
            assert.containSubset(r.body().canales, [
                { canal: 'correo', estado: 'enviado', destino: 'cliente@ejemplo.com' },
                { canal: 'whatsapp', estado: 'no_disponible' },
            ])
            assert.lengthOf(enviados, 1)
            assert.equal(enviados[0]!.adjunto.tipo, 'application/pdf')
            const auditoria = await db
                .from('audit.acciones')
                .where('accion', 'facturas.enviar')
                .whereRaw(`entidad_id = ?`, [septiembre!.id])
                .select('resultado')
            assert.isAtLeast(auditoria.length, 2)
        } finally {
            sustituirTransporteReportes(null)
        }
    })
})

test.group('empresas · configuración por secciones', () => {
    test('estado de las 8 secciones con su avance y la marca de agente de retención', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const r = await estado(client.get('/api/v1/empresas/1/configuracion').bearerToken(token), 200)
        assert.equal(r.body().total, 8)
        assert.deepEqual(
            r.body().secciones.map((s: { seccion: string }) => s.seccion),
            [
                'datos_marca',
                'contacto_pago',
                'regimen_impuestos',
                'frases',
                'establecimientos',
                'factura_electronica',
                'cuentas_bancarias',
                'cajas',
            ],
        )
        assert.containSubset(r.body().secciones, [{ seccion: 'factura_electronica', estado: 'opcional' }])
        assert.equal(
            r.body().completas,
            r.body().secciones.filter((s: { estado: string }) => s.estado === 'completa').length,
        )
        assert.containSubset(r.body().agente_retencion_iva, { activo: false })
    })
})
