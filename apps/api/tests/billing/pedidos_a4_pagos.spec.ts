import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila } from '#tests/core/fabricas'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import { escenario, generar } from '#tests/billing/ayudas_billing'
import { sacarDeLaColaFel } from '#tests/contabilidad/ayudas_contabilidad'
import { datosNit, empresasFel, servicioFel } from '#tests/fiscal/ayudas_fel'
import RegistrarPago from '#billing/actions/registrar_pago'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CrearCaja from '#ledger/actions/crear_caja'
import { certificacionDePago } from '#billing/certificacion_caja'
import { reimpresionDeCobro } from '#billing/reimpresiones'
import { marcaReimpresion } from '#billing/actions/reimprimir_recibo'

/**
 * Pedidos de A4 del 17 dic para la pantalla de Pagos (#471): la certificación del cobro en
 * `GET /pagos/:id`, la reimpresión registrada que el PDF del recibo de cobro estampa y el saldo pequeño
 * que `cerrar_diferencia` cerraría, con la misma regla que la acción.
 */

const RUTA = '/api/v1/pagos'

test.group('billing · pedidos de A4 · Pagos (17 dic)', (group) => {
    group.each.teardown(async () => {
        await sacarDeLaColaFel()
        await soloEmpresaPrincipal()
    })

    test('certificacion_cobro: quién eligió no certificar y por qué; la caja decide sin nombre; null sin decisión', async ({
        client,
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const caja = await new CrearCaja().execute(
            { nombre: unico('Caja elige'), empresa_id: e.B, certificacion: 'elige_operador' },
            e.ctx,
        )
        await new AbrirCaja().execute({ caja_id: caja.id }, e.ctx)
        const usuario = await db.from('core.usuarios').where('id', e.usuarioId).select('nombre').firstOrFail()
        const nombre = usuario.nombre as string

        const s = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()), e.B)
        const omitido = await new RegistrarPago().execute(
            {
                cliente_id: s.clienteId,
                metodo: 'caja',
                monto: '112.00',
                caja_id: caja.id,
                empresa_id: e.B,
                certificar: false,
                motivo_no_certificar: 'no_la_pidio',
            },
            e.ctx,
        )
        const detalle = await estado(
            client.get(`${RUTA}/${omitido.id}`).bearerToken(e.token).header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.containSubset(detalle.body().certificacion_cobro, {
            certificacion: 'omitida',
            motivo: 'no_la_pidio',
            motivo_texto: 'No la pidió',
            decidio: 'operador',
            elegido_por: e.usuarioId,
            elegido_por_nombre: nombre,
            caja_id: caja.id,
        })

        // sin interruptor: decide la caja (su valor por defecto), sin nombre
        const otro = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()), e.B)
        const porCaja = await new RegistrarPago().execute(
            {
                cliente_id: otro.clienteId,
                metodo: 'caja',
                monto: '112.00',
                caja_id: caja.id,
                empresa_id: e.B,
            },
            e.ctx,
        )
        assert.deepInclude(await certificacionDePago(porCaja.id), {
            certificacion: 'automatica',
            motivo: null,
            motivo_texto: null,
            decidio: 'caja',
            elegido_por: null,
            elegido_por_nombre: null,
        })

        // un pago sin fila (de antes de la certificación en caja): null
        assert.isNull(await certificacionDePago(999_999_999))
    })

    test('reimpresión: devuelve su id y el PDF del cobro la reconoce solo para ese cobro', async ({
        client,
        assert,
    }) => {
        const datos = await escenario({ fecha_instalacion: '2026-09-01' })
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const pago = await new RegistrarPago().execute(
            { cliente_id: datos.clienteId, metodo: 'caja', monto: '150.00' },
            contextoPrueba(usuario.id),
        )
        const r = await estado(
            client.post(`${RUTA}/${pago.id}/recibo/reimpresion`).bearerToken(token).json({}),
            200,
        )
        const id = r.body().reimpresion.id as number
        assert.isNumber(id)
        const auditada = await db.from('audit.acciones').where('id', id).firstOrFail()
        assert.deepEqual(
            [auditada.accion, auditada.entidad_tipo, Number(auditada.entidad_id)],
            ['pagos.reimprimir_recibo', 'pago', pago.id],
        )

        const registrada = await reimpresionDeCobro(id, pago.cobro_id!)
        assert.isNotNull(registrada)
        assert.deepInclude(registrada!, {
            id,
            pago_id: pago.id,
            cobro_id: pago.cobro_id,
            usuario_id: usuario.id,
            usuario_nombre: usuario.nombre,
        })
        assert.equal(registrada!.marca, marcaReimpresion(new Date(registrada!.en), usuario.nombre))
        assert.match(registrada!.marca, /^REIMPRESIÓN · \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · /)
        // otro cobro u otra acción: no hay marca
        assert.isNull(await reimpresionDeCobro(id, pago.cobro_id! + 1_000_000))
        const otraAccion = await db
            .from('audit.acciones')
            .where('accion', 'pagos.registrar')
            .where('entidad_id', pago.id)
            .select('id')
            .firstOrFail()
        assert.isNull(await reimpresionDeCobro(Number(otraAccion.id), pago.cobro_id!))
    })

    test('diferencia: el saldo que cerraría la acción, con su tope; misma regla y mismo type', async ({
        client,
        assert,
    }) => {
        const datos = await escenario({ fecha_instalacion: '2026-09-01' })
        await generar(datos.servicioId, '2026-10-01')
        const { token: conta } = await usuarioConRoles(['contabilidad'])
        const ver = async (pagoId: number) => {
            const respuesta = await estado(client.get(`${RUTA}/${pagoId}`).bearerToken(conta), 200)
            return respuesta.body()
        }
        const accion = (cuerpo: { acciones: Array<{ accion: string }> }) =>
            cuerpo.acciones.find((a) => a.accion === 'cerrar_diferencia') as Record<string, unknown>

        // deja Q0.50 en la primera factura: cabe
        const pequeno = await new RegistrarPago().execute(
            { cliente_id: datos.clienteId, metodo: 'caja', monto: '149.50' },
            contextoPrueba(null),
        )
        const d1 = await ver(pequeno.id)
        assert.containSubset(d1.diferencia, { pendiente: '0.50', tope: '1.00', cabe: true })
        assert.lengthOf(d1.diferencia.facturas, 1)
        assert.equal(d1.diferencia.facturas[0].pendiente, '0.50')
        assert.containSubset(accion(d1), { permitida: true })

        // cerrar: ya no queda saldo → diferencia null y sin_diferencia
        await estado(client.post(`${RUTA}/${pequeno.id}/cerrar-diferencia`).bearerToken(conta).json({}), 201)
        const d3 = await ver(pequeno.id)
        assert.isNull(d3.diferencia)
        assert.containSubset(accion(d3), { permitida: false, motivo: { codigo: 'sin_diferencia' } })

        // deja Q50 en la segunda: no cabe en el tope
        const grande = await new RegistrarPago().execute(
            { cliente_id: datos.clienteId, metodo: 'caja', monto: '100.00' },
            contextoPrueba(null),
        )
        const d4 = await ver(grande.id)
        assert.containSubset(d4.diferencia, { pendiente: '50.00', cabe: false })
        assert.containSubset(accion(d4), { permitida: false, motivo: { codigo: 'diferencia_sobre_tope' } })
        const r422 = await estado(
            client.post(`${RUTA}/${grande.id}/cerrar-diferencia`).bearerToken(conta).json({}),
            422,
        )
        assert.match(r422.body().type, /diferencia_sobre_tope$/)

        // su factura en anulación con el certificador: 409 anulacion_en_proceso en los dos lados (antes que el tope)
        const facturaId = d4.diferencia.facturas[0].factura_id as number
        await db.table('fiscal.dte').insert({
            empresa_id: 1,
            documento_tipo: 'factura',
            documento_id: facturaId,
            tipo_dte: 'FACT',
            estado: 'anulacion_pendiente',
            proveedor: 'falso',
            ambiente: 'pruebas',
            identificador: randomUUID(),
            autorizacion: randomUUID(),
            serie: 'A',
            numero: '1',
            certificado_en: new Date(),
            receptor: JSON.stringify({ nit: 'CF', nombre: 'Consumidor final' }),
            total: '150.00',
            iva: '16.07',
            definitivo: false,
        })
        const d5 = await ver(grande.id)
        assert.containSubset(accion(d5), { permitida: false, motivo: { codigo: 'anulacion_en_proceso' } })
        const r409 = await estado(
            client.post(`${RUTA}/${grande.id}/cerrar-diferencia`).bearerToken(conta).json({}),
            409,
        )
        assert.match(r409.body().type, /anulacion_en_proceso$/)

        await afirmarLibroCuadrado(assert)
    })
})
