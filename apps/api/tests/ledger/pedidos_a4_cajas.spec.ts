import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import RegistrarPago from '#billing/actions/registrar_pago'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import CrearCaja from '#ledger/actions/crear_caja'
import RecibirEntrega from '#ledger/actions/recibir_entrega'
import ReponerCajaChica from '#ledger/actions/reponer_caja_chica'
import RegistrarEgreso from '#ledger/actions/registrar_egreso'
import { servicioFacturado } from '#tests/contabilidad/ayudas_contabilidad'
import { prepararEmpresasGt, type EmpresasGt } from '#tests/ledger/ayudas_bancos'
import { cuentaBancariaPrueba } from '#tests/billing/ayudas_billing'

/**
 * Pedidos de A4 sobre cajas y efectivo (27 nov 2026): foto de la boleta del depósito, tipo del
 * comprobante de un egreso y categorías de egreso para quien tiene cajas.ver o caja_chica.registrar_gasto.
 */

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const PDF = Buffer.from('%PDF-1.4\n%mínimo')

async function archivoTemporal(contenido: Buffer, nombre: string) {
    const dir = await mkdtemp(join(tmpdir(), 'argos-a4-'))
    const ruta = join(dir, nombre)
    await writeFile(ruta, contenido)
    return ruta
}

/** Contabilidad con Q70 en custodia (cobro en caja, cierre entregado y «Recibí»). */
async function contadorConCustodia(e: EmpresasGt) {
    const conta = await usuarioConRoles(['contabilidad'])
    const ctx = contextoPrueba(conta.usuario.id)
    const cajaId = e.cajas.get(e.B)!
    const s = await servicioFacturado(e.B, '2026-10-01', { instalacion: '2026-09-01' })
    await new RegistrarPago().execute(
        { cliente_id: s.clienteId, metodo: 'caja', monto: '70.00', caja_id: cajaId, empresa_id: e.B },
        e.ctx,
    )
    const turno = await new CerrarCaja().execute(
        { caja_id: cajaId, contado: '170.00', fondo_siguiente: '100.00', entregado_a: conta.usuario.id },
        e.ctx,
    )
    await new RecibirEntrega().execute({ entrega_id: turno.entrega_id! }, ctx)
    return conta
}

test.group('A4 · boleta del depósito de custodia', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('con archivo: se guarda, sale en la respuesta, en la lista y se lee; sin archivo sigue igual', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const conta = await contadorConCustodia(e)
        const cuenta = e.banco.get(e.B)!.id

        const boleta = unico('B')
        const ruta = await archivoTemporal(JPG, 'boleta.jpg')
        const creado = await estado(
            client
                .post('/api/v1/custodia/depositar')
                .bearerToken(conta.token)
                .header('X-Empresa-Id', String(e.B))
                .header('Idempotency-Key', unico('dep'))
                .fields({ monto: '30.00', boleta, cuenta_bancaria_id: cuenta })
                .file('archivo', ruta),
            201,
        )
        const deposito = creado.body()
        assert.containSubset(deposito, {
            origen: 'custodia',
            con_archivo: true,
            archivo_tipo: 'image/jpeg',
            archivo_tamano: JPG.length,
            archivo_nombre: 'boleta.jpg',
        })

        // la fila guarda ruta del almacenamiento compartido (depositos/…), no el contenido
        const fila = await db.from('ledger.depositos').where('id', deposito.id).firstOrFail()
        assert.match(fila.archivo as string, /^depositos\/.+\.jpg$/)

        const leido = await client.get(`/api/v1/depositos/${deposito.id}/archivo`).bearerToken(conta.token)
        leido.assertStatus(200)
        assert.equal(leido.header('content-type'), 'image/jpeg')
        assert.deepEqual(Buffer.from(leido.response.body as Buffer), JPG)

        const lista = await estado(
            client
                .get('/api/v1/bancos/depositos')
                .qs({ limit: 50 })
                .bearerToken(conta.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        const enLista = lista.body().data.find((d: { id: number }) => d.id === deposito.id)
        assert.containSubset(enLista, { con_archivo: true, archivo_tipo: 'image/jpeg' })

        // la auditoría guarda nombre y tamaño, nunca el contenido
        const auditoria = await db
            .from('audit.acciones')
            .where('accion', 'cajas.depositar')
            .where('entidad_id', String(deposito.id))
            .select('entrada')
        assert.isAbove(auditoria.length, 0)
        for (const a of auditoria) {
            const texto = JSON.stringify(a.entrada)
            assert.include(texto, 'boleta.jpg')
            assert.notInclude(texto, '255,216')
        }

        // sin archivo: como antes, y el archivo no existe (404)
        const sin = await estado(
            client
                .post('/api/v1/custodia/depositar')
                .bearerToken(conta.token)
                .header('X-Empresa-Id', String(e.B))
                .json({ monto: '10.00', boleta: unico('B'), cuenta_bancaria_id: cuenta }),
            201,
        )
        assert.containSubset(sin.body(), {
            con_archivo: false,
            archivo_tipo: null,
            archivo_tamano: null,
            archivo_nombre: null,
        })
        await estado(client.get(`/api/v1/depositos/${sin.body().id}/archivo`).bearerToken(conta.token), 404)
    })

    test('archivo inválido → 422 en archivo sin crear el depósito; un PDF sirve; sin permiso no se lee', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const conta = await contadorConCustodia(e)
        const cuenta = e.banco.get(e.B)!.id
        const peticion = (contenido: Buffer, nombre: string, boleta: string) =>
            archivoTemporal(contenido, nombre).then((ruta) =>
                client
                    .post('/api/v1/custodia/depositar')
                    .bearerToken(conta.token)
                    .header('X-Empresa-Id', String(e.B))
                    .fields({ monto: '5.00', boleta, cuenta_bancaria_id: cuenta })
                    .file('archivo', ruta),
            )

        const boletaMala = unico('B')
        const mala = await estado(peticion(Buffer.from('MZ ejecutable'), 'boleta.jpg', boletaMala), 422)
        assert.deepEqual(
            mala.body().errors.map((x: { field: string; rule: string }) => [x.field, x.rule]),
            [['archivo', 'tipo']],
        )
        assert.lengthOf(await db.from('ledger.depositos').where('boleta', boletaMala), 0)

        const pdf = await estado(peticion(PDF, 'boleta.pdf', unico('B')), 201)
        assert.containSubset(pdf.body(), { archivo_tipo: 'application/pdf', con_archivo: true })

        const soporte = await usuarioConRoles(['soporte'])
        await estado(client.get(`/api/v1/depositos/${pdf.body().id}/archivo`).bearerToken(soporte.token), 403)
    })
})

test.group('A4 · tipo del comprobante de un egreso', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('POST /egresos: con comprobante exige comprobante_tipo; sale en egresos y es null sin comprobante', async ({
        client,
        assert,
    }) => {
        const cuenta = await cuentaBancariaPrueba()
        const { token } = await usuarioConRoles(['contabilidad'])
        const base = {
            categoria: 'energia',
            monto: '80.00',
            metodo: 'cuenta_bancaria',
            cuenta_bancaria_id: cuenta.id,
        }
        const enviar = (cuerpo: Record<string, unknown>, codigo: number) =>
            estado(
                client
                    .post('/api/v1/egresos')
                    .bearerToken(token)
                    .header('Idempotency-Key', unico('e'))
                    .json({ ...base, ...cuerpo }),
                codigo,
            )

        const sinTipo = await enviar({ comprobante: 'A-1' }, 422)
        assert.deepEqual(
            sinTipo.body().errors.map((x: { field: string; rule: string }) => [x.field, x.rule]),
            [['comprobante_tipo', 'required']],
        )
        const invalido = await enviar({ comprobante: 'A-1', comprobante_tipo: 'pagare' }, 422)
        assert.equal(invalido.body().errors[0].field, 'comprobante_tipo')

        const conTipo = await enviar({ comprobante: 'A-2', comprobante_tipo: 'factura' }, 201)
        assert.containSubset(conTipo.body(), { comprobante: 'A-2', comprobante_tipo: 'factura' })
        const sinComprobante = await enviar({}, 201)
        assert.isNull(sinComprobante.body().comprobante_tipo)

        const visto = await estado(client.get(`/api/v1/egresos/${conTipo.body().id}`).bearerToken(token), 200)
        assert.equal(visto.body().comprobante_tipo, 'factura')
        const lista = await estado(client.get('/api/v1/egresos').qs({ limit: 50 }).bearerToken(token), 200)
        const fila = lista.body().data.find((x: { id: number }) => x.id === conTipo.body().id)
        assert.equal(fila.comprobante_tipo, 'factura')

        // un egreso anterior al campo con comprobante queda null: no se inventa el dato
        const antiguo = await new RegistrarEgreso().execute(
            { categoria: 'energia', monto: '5.00', metodo: 'cuenta_bancaria', cuenta_bancaria_id: cuenta.id },
            contextoPrueba(),
        )
        assert.isNull(antiguo.comprobante_tipo)
    })

    test('gasto de caja chica (multipart): comprobante_tipo obligatorio y visible en el gasto y en la lectura del egreso', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const encargado = await usuarioConRoles(['cajero'])
        const chica = await new CrearCaja().execute(
            { nombre: unico('Chica'), tipo: 'gastos', cajero_id: encargado.usuario.id, empresa_id: e.B },
            e.ctx,
        )
        await new ReponerCajaChica().execute(
            {
                caja_id: chica.id,
                desde: 'banco',
                cuenta_bancaria_id: e.cuentas.get(e.B)!,
                referencia: unico('cheque'),
            },
            e.ctx,
        )
        const ruta = await archivoTemporal(JPG, 'ticket.jpg')
        const enviar = (campos: Record<string, string>, codigo: number) =>
            estado(
                client
                    .post(`/api/v1/cajas/${chica.id}/gastos`)
                    .bearerToken(encargado.token)
                    .header('X-Empresa-Id', String(e.B))
                    .header('Idempotency-Key', unico('g'))
                    .fields({ categoria: 'vehiculos', monto: '25.00', descripcion: 'Combustible', ...campos })
                    .file('archivo', ruta),
                codigo,
            )

        const sin = await enviar({}, 422)
        assert.deepEqual(
            sin.body().errors.map((x: { field: string }) => x.field),
            ['comprobante_tipo'],
        )
        await enviar({ comprobante_tipo: 'pagare' }, 422)

        const ok = await enviar({ comprobante_tipo: 'ticket', comprobante: 'T-77' }, 201)
        assert.equal(ok.body().egreso.comprobante_tipo, 'ticket')
        assert.isTrue(ok.body().egreso.con_comprobante)

        const conta = await usuarioConRoles(['contabilidad'])
        const visto = await estado(
            client
                .get(`/api/v1/egresos/${ok.body().egreso.id}`)
                .bearerToken(conta.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.equal(visto.body().comprobante_tipo, 'ticket')
        // lectura del cajero (cajas.ver) por caja: también lo trae
        const delCajero = await estado(
            client
                .get('/api/v1/egresos')
                .qs({ caja_id: chica.id })
                .bearerToken(encargado.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.equal(delCajero.body().data[0].comprobante_tipo, 'ticket')
    })
})

test.group('A4 · categorías de egreso', () => {
    test('las lee quien tiene egresos.ver, cajas.ver o caja_chica.registrar_gasto; sin ninguno, 403', async ({
        client,
        assert,
    }) => {
        const conta = await usuarioConRoles(['contabilidad'])
        const cajero = await usuarioConRoles(['cajero'])
        for (const { token } of [conta, cajero]) {
            const r = await estado(client.get('/api/v1/egresos/categorias').bearerToken(token), 200)
            assert.isAbove(r.body().data?.length ?? r.body().length, 0)
        }
        const soporte = await usuarioConRoles(['soporte'])
        await estado(client.get('/api/v1/egresos/categorias').bearerToken(soporte.token), 403)
    })
})

test.group('A4 · receptores de la entrega', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('el cajero ve a quienes reciben efectivo de la empresa de la caja; sin inactivos ni de otra empresa; soporte 403', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const cajaId = e.cajas.get(e.B)!
        const cajero = await usuarioConRoles(['cajero'])
        const conta = await usuarioConRoles(['contabilidad'])
        const inactivo = await usuarioConRoles(['contabilidad'])
        await db.from('core.usuarios').where('id', inactivo.usuario.id).update({ activo: false })
        const deOtra = await usuarioConRoles(['contabilidad'])
        await db.from('core.usuarios').where('id', deOtra.usuario.id).update({ alcance_global: false })
        await db.table('core.usuarios_empresas').insert({ usuario_id: deOtra.usuario.id, empresa_id: e.C })
        const deEsta = await usuarioConRoles(['contabilidad'])
        await db.from('core.usuarios').where('id', deEsta.usuario.id).update({ alcance_global: false })
        await db.table('core.usuarios_empresas').insert({ usuario_id: deEsta.usuario.id, empresa_id: e.B })

        const lectura = await estado(
            client
                .get('/api/v1/cajas/receptores')
                .qs({ caja_id: cajaId })
                .bearerToken(cajero.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        const cuerpo = lectura.body()
        const ids: number[] = cuerpo.data.map((r: { id: number }) => r.id)
        assert.include(ids, conta.usuario.id)
        assert.include(ids, deEsta.usuario.id)
        assert.notInclude(ids, inactivo.usuario.id)
        assert.notInclude(ids, deOtra.usuario.id)
        assert.notInclude(ids, cajero.usuario.id)
        const fila = cuerpo.data.find((r: { id: number }) => r.id === conta.usuario.id)
        assert.containSubset(fila, { nombre: conta.usuario.nombre })
        assert.include(fila.rol, 'contabilidad')
        assert.isTrue(cuerpo.autoentrega)

        const soporte = await usuarioConRoles(['soporte'])
        await estado(
            client.get('/api/v1/cajas/receptores').qs({ caja_id: cajaId }).bearerToken(soporte.token),
            403,
        )
        await estado(client.get('/api/v1/cajas/receptores').bearerToken(cajero.token), 422)
    })
})
