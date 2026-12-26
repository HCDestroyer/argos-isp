import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEmpresaFila, crearServicioFila, crearZonaFila } from '#tests/core/fabricas'
import { escenario, generar } from '#tests/billing/ayudas_billing'
import { tokenIris } from '#tests/core/ayudas_iris_0100'
import VencerFacturas from '#billing/actions/vencer_facturas'
import RegistrarPago from '#billing/actions/registrar_pago'
import { saldoCliente } from '#ledger/consultas'
import { ROLES_BASE } from '#core/permisos'
import { CUENTAS } from '#ledger/plan_cuentas'
import { interpretarDocumento, textoBusqueda } from '#core/consultas/busqueda_clientes'

/**
 * Búsqueda avanzada de clientes (diseño aprobado por el PM el 16 dic 2026): dirección y factura en
 * `q`, el porqué de cada fila, filtros nuevos, resumen de la fila, contar, exportar y búsquedas
 * guardadas.
 */

type Coincidencia = {
    campo: string
    etiqueta: string
    texto: string
    servicio_id: number | null
    factura_id: number | null
}
type Fila = {
    id: number
    coincidencias?: Coincidencia[]
    servicios_resumen?: Record<string, number>
    saldo?: string | null
    deuda_dias?: number | null
}

/** Marca de solo letras (las palabras de la dirección son letras y dígitos). */
function marca(prefijo: string): string {
    return unico(prefijo)
        .replace(/[^A-Za-z0-9]/g, '')
        .toLowerCase()
}

/** Número de DTE aleatorio de 7 dígitos (no choca con ids internos ni recibos de prueba). */
function numeroDte(): string {
    return String(Math.floor(1_000_000 + Math.random() * 8_999_999))
}

/** Cliente con un servicio y dos facturas vencidas (septiembre y octubre), con el DTE de la primera. */
async function clienteConFacturas(serie = 'FAC-A') {
    const datos = await escenario({ fecha_instalacion: '2026-09-01' })
    await generar(datos.servicioId, '2026-10-01')
    await new VencerFacturas().execute(
        { servicio_id: datos.servicioId, hasta: '2026-10-07' },
        contextoPrueba(),
    )
    const factura = (await db
        .from('billing.facturas')
        .where('servicio_id', datos.servicioId)
        .orderBy('id', 'asc')
        .select('id', 'total', 'iva')
        .firstOrFail()) as { id: number; total: string; iva: string }
    const numero = numeroDte()
    const uuid = randomUUID().toUpperCase()
    await db.table('fiscal.dte').insert({
        empresa_id: 1,
        documento_tipo: 'factura',
        documento_id: factura.id,
        tipo_dte: 'FACT',
        estado: 'certificado',
        proveedor: 'infile',
        ambiente: 'pruebas',
        identificador: randomUUID(),
        autorizacion: uuid,
        serie,
        numero: `00${numero}`,
        receptor: JSON.stringify({ tipo: 'cf', id: null, nombre: null }),
        total: factura.total,
        iva: factura.iva,
    })
    return { ...datos, facturaId: Number(factura.id), numero, uuid }
}

const listar = (client: any, token: string, qs: Record<string, unknown>) =>
    estado(client.get('/api/v1/clientes').qs(qs).bearerToken(token), 200)

async function filasDe(client: any, token: string, qs: Record<string, unknown>): Promise<Fila[]> {
    const r = await listar(client, token, qs)
    return r.body().data as Fila[]
}

async function idsDe(
    client: any,
    token: string,
    qs: Record<string, unknown>,
    ordenar = false,
): Promise<number[]> {
    const filas = await filasDe(client, token, qs)
    const ids = filas.map((f) => f.id)
    return ordenar ? ids.toSorted() : ids
}

/** `GET /clientes/contar` (filtra en bloque, no por fila). */
async function contarDe(client: any, token: string, qs: Record<string, unknown>): Promise<number> {
    const r = await estado(client.get('/api/v1/clientes/contar').qs(qs).bearerToken(token), 200)
    return (r.body() as { total: number }).total
}

async function busquedasDe(client: any, token: string): Promise<Array<{ id: number; propia: boolean }>> {
    const r = await estado(client.get('/api/v1/busquedas-guardadas').bearerToken(token), 200)
    return r.body() as Array<{ id: number; propia: boolean }>
}

test.group('Búsqueda de clientes · piezas', () => {
    test('texto por partes: sin tildes, ordinales y puntuación', ({ assert }) => {
        assert.equal(textoBusqueda('5ta. Calle 0-41, Zona 1'), '5 calle 0 41 zona 1')
        assert.equal(textoBusqueda('5a calle zona 1'), '5 calle zona 1')
        assert.equal(textoBusqueda('Ñuñoa 2do. Avenida Güegüe'), 'nunoa 2 avenida guegue')
    })

    test('número de documento en sus formas', ({ assert }) => {
        assert.deepInclude(interpretarDocumento('4512')!, { numero: '4512', interno: 4512, recibo: 4512 })
        assert.deepInclude(interpretarDocumento('A-4512')!, { numero: '4512', serie: 'A' })
        assert.deepInclude(interpretarDocumento('FAC-A 004512')!, { numero: '4512', serie: 'FACA' })
        assert.deepEqual(interpretarDocumento('#9101'), { interno: 9101 })
        assert.deepEqual(interpretarDocumento('a1b2c3d4e5f60718293a4b5c6d7e8f90'), {
            uuid: 'A1B2C3D4-E5F6-0718-293A-4B5C6D7E8F90',
        })
        assert.isNull(interpretarDocumento('María López'))
    })

    test('la función de la base y la de JS parten igual', async ({ assert }) => {
        const texto = 'Calle Mariscal 3ra. Avenida, Zona 11 (frente a la iglesia)'
        const fila = await db.rawQuery('SELECT core.texto_busqueda(?) AS t', [texto])
        assert.equal(fila.rows[0].t, textoBusqueda(texto))
    })
})

test.group('Búsqueda de clientes · dirección', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('q encuentra por la dirección del cliente y de sus servicios, y dice por qué', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const m = marca('Dir')
        const porCliente = await crearClienteFila({ direccion: `5ta. Calle 0-41, Zona 1, ${m}` })
        const otro = await crearClienteFila({ referencia: `Frente a la iglesia ${m}` })
        const conServicio = await crearClienteFila()
        const servicioId = await crearServicioFila({
            cliente_id: conServicio,
            direccion: `Barrio El Centro, lote 7, ${m}`,
        })
        const { codigo } = await db
            .from('core.servicios')
            .where('id', servicioId)
            .select('codigo')
            .firstOrFail()

        const r = await listar(client, token, { q: `5a calle zona 1 ${m}` })
        const filas = r.body().data as Fila[]
        assert.deepEqual(
            filas.map((f) => f.id),
            [porCliente],
        )
        assert.deepEqual(filas[0]!.coincidencias, [
            {
                campo: 'direccion',
                etiqueta: 'Dirección',
                texto: `5ta. Calle 0-41, Zona 1, ${m}`,
                servicio_id: null,
                factura_id: null,
            },
        ])

        const iglesia = await filasDe(client, token, { q: `iglesia ${m}` })
        assert.deepEqual(
            iglesia.map((f) => f.id),
            [otro],
        )
        assert.equal(iglesia[0]!.coincidencias![0]!.campo, 'referencia')

        const centro = await filasDe(client, token, { q: `barrio centro ${m}` })
        assert.deepEqual(
            centro.map((f) => f.id),
            [conServicio],
        )
        assert.deepEqual(centro[0]!.coincidencias, [
            {
                campo: 'servicio_direccion',
                etiqueta: `Servicio ${codigo}`,
                texto: `Barrio El Centro, lote 7, ${m}`,
                servicio_id: servicioId,
                factura_id: null,
            },
        ])
        // la fila trae el resumen de servicios por estado
        assert.deepInclude(centro[0]!.servicios_resumen!, { activo: 1, suspendido: 0, retirado: 0 })
    })

    test('filtro direccion: en el cliente, en el servicio o en las dos', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const m = marca('Dirf')
        const enCliente = await crearClienteFila({ direccion: `Colonia Las Flores ${m}` })
        const enServicio = await crearClienteFila()
        await crearServicioFila({ cliente_id: enServicio, direccion: `Colonia Las Flores casa 3 ${m}` })
        const ids = async (qs: Record<string, unknown>) => idsDe(client, token, qs, true)

        assert.deepEqual(await ids({ direccion: `las flores ${m}` }), [enCliente, enServicio].toSorted())
        assert.deepEqual(await ids({ direccion: `las flores ${m}`, direccion_en: 'cliente' }), [enCliente])
        assert.deepEqual(await ids({ direccion: `las flores ${m}`, direccion_en: 'servicio' }), [enServicio])
        const conteo = await estado(
            client
                .get('/api/v1/clientes/contar')
                .qs({ direccion: `las flores ${m}` })
                .bearerToken(token),
            200,
        )
        assert.deepEqual(conteo.body(), { total: 2 })
    })

    test('el token de Iris no busca por dirección ni recibe lo de la búsqueda avanzada (contrato 0.8.1)', async ({
        client,
        assert,
    }) => {
        const m = marca('Diri')
        await crearClienteFila({ direccion: `Aldea San Juan ${m}` })
        const nombrado = await crearClienteFila({ nombre: `Cliente ${m}` })
        const iris = await tokenIris()
        const r = await estado(
            client
                .get('/api/v1/clientes')
                .qs({ q: `san juan ${m}` })
                .bearerToken(iris),
            200,
        )
        assert.lengthOf(r.body().data, 0)
        const porNombre = await estado(client.get('/api/v1/clientes').qs({ q: m }).bearerToken(iris), 200)
        const filas = porNombre.body().data as Array<Record<string, unknown>>
        assert.deepEqual(
            filas.map((f) => f.id),
            [nombrado],
        )
        for (const campo of ['coincidencias', 'servicios_resumen', 'saldo', 'deuda_dias']) {
            assert.notProperty(filas[0], campo)
        }
        assert.notProperty(porNombre.body(), 'factura_exacta')
    })
})

test.group('Búsqueda de clientes · factura y recibo', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('q encuentra por el número del DTE en sus formas, el UUID y el id interno; factura_exacta', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const { clienteId, facturaId, numero, uuid } = await clienteConFacturas('FAC-A')
        const factura = (await db
            .from('billing.facturas as f')
            .join('core.clientes as c', 'c.id', 'f.cliente_id')
            .where('f.id', facturaId)
            .select('c.nombre', 'f.total', 'f.estado', db.raw(`to_char(f.periodo, 'YYYY-MM-DD') AS periodo`))
            .firstOrFail()) as { nombre: string; total: string; estado: string; periodo: string }
        assert.match(factura.periodo, /^2026-\d{2}-01$/)
        for (const q of [numero, `A-${numero}`, `FAC-A 00${numero}`, uuid.toLowerCase()]) {
            const r = await listar(client, token, { q })
            const filas = r.body().data as Fila[]
            assert.deepEqual(
                filas.map((f) => f.id),
                [clienteId],
                q,
            )
            assert.deepInclude(filas[0]!.coincidencias!, {
                campo: 'factura',
                etiqueta: 'Factura',
                texto: `FAC-A 00${numero}`,
                servicio_id: null,
                factura_id: facturaId,
            })
            assert.deepEqual(r.body().factura_exacta, {
                id: facturaId,
                numero: `FAC-A 00${numero}`,
                cliente_id: clienteId,
                cliente_nombre: factura.nombre,
                periodo: factura.periodo,
                total: factura.total,
                estado: factura.estado,
            })
            assert.match(r.body().factura_exacta.total, /^\d+\.\d{2}$/)
        }
        // serie que no termina así: no coincide
        assert.lengthOf(await filasDe(client, token, { q: `B-${numero}` }), 0)
        // id interno con #
        const interno = await listar(client, token, { q: `#${facturaId}` })
        assert.include(
            (interno.body().data as Fila[]).map((f) => f.id),
            clienteId,
        )
        assert.equal(interno.body().factura_exacta.id, facturaId)
    })

    test('sin facturas.ver, en otra empresa o con otra empresa pedida no descubre la factura', async ({
        client,
        assert,
    }) => {
        const { numero } = await clienteConFacturas()
        assert.notInclude([...ROLES_BASE.tecnico!.permisos], 'facturas.ver')
        const tecnico = await usuarioConRoles(['tecnico'])
        const r = await listar(client, tecnico.token, { q: numero })
        assert.lengthOf(r.body().data, 0)
        assert.isNull(r.body().factura_exacta)

        const { token } = await usuarioConRoles(['admin'])
        const otra = await crearEmpresaFila()
        const ajena = await listar(client, token, { q: numero, empresa_id: otra })
        assert.lengthOf(ajena.body().data, 0)

        // un usuario de una sola empresa no puede pedir otra
        const soporte = await usuarioConRoles(['soporte'])
        await db.from('core.usuarios').where('id', soporte.usuario.id).update({ alcance_global: false })
        await db.table('core.usuarios_empresas').insert({ usuario_id: soporte.usuario.id, empresa_id: 1 })
        await estado(
            client.get('/api/v1/clientes').qs({ q: numero, empresa_id: otra }).bearerToken(soporte.token),
            403,
        )
    })

    test('q encuentra por número de recibo', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const clienteId = await crearClienteFila()
        const pago = await new RegistrarPago().execute(
            { cliente_id: clienteId, metodo: 'caja', monto: '25.00' },
            contextoPrueba(),
        )
        const numero = Number(numeroDte())
        await db.table('billing.recibos').insert({
            empresa_id: 1,
            numero,
            pago_id: pago.id,
            caja_id: pago.caja_id,
            cliente_id: clienteId,
            monto: '25.00',
            motivo: 'caja_sin_factura',
        })
        const filas = await filasDe(client, token, { q: String(numero) })
        assert.deepEqual(
            filas.map((f) => f.id),
            [clienteId],
        )
        assert.deepInclude(filas[0]!.coincidencias!, {
            campo: 'recibo',
            etiqueta: 'Recibo',
            texto: `Recibo #${numero}`,
            servicio_id: null,
            factura_id: null,
        })
    })
})

test.group('Búsqueda de clientes · cuenta y filtros', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('saldo del auxiliar y días de la deuda más vieja; filtros de saldo y deuda', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['contabilidad'])
        const { clienteId } = await clienteConFacturas()
        const m = marca('Cta')
        await db
            .from('core.clientes')
            .where('id', clienteId)
            .update({ nombre: `Cliente ${m}` })
        const saldo = await saldoCliente(clienteId, db.connection(), 1)
        const esperado = saldo.toFixed(2)
        const r = await listar(client, token, { q: m })
        const fila = (r.body().data as Fila[])[0]!
        assert.equal(fila.saldo, esperado)
        assert.isAbove(Number(esperado), 0)
        assert.isAbove(fila.deuda_dias!, 30)

        const ids = async (qs: Record<string, unknown>) => idsDe(client, token, { q: m, ...qs })
        assert.deepEqual(await ids({ saldo_min: esperado }), [clienteId])
        assert.deepEqual(await ids({ saldo_min: '999999' }), [])
        assert.deepEqual(await ids({ saldo_max: '0' }), [])
        assert.deepEqual(await ids({ deuda_dias_min: 30 }), [clienteId])
        assert.deepEqual(await ids({ deuda_dias_max: 1 }), [])
        // el conteo filtra en bloque (un GROUP BY): mismo resultado que la lista
        const contar = (qs: Record<string, unknown>) => contarDe(client, token, { q: m, ...qs })
        assert.equal(await contar({ saldo_min: esperado }), 1)
        assert.equal(await contar({ saldo_max: '0' }), 0)
        assert.equal(await contar({ deuda_dias_min: 30 }), 1)
        assert.equal(await contar({ deuda_dias_min: 30, deuda_dias_max: 36500 }), 1)
        assert.equal(await contar({ deuda_dias_max: 1 }), 0)
    })

    test('filtro de saldo en bloque: a favor, en cero y sin movimientos, igual que la columna', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['contabilidad'])
        const m = marca('Sal')
        const cuenta = async (codigo: string) =>
            Number(
                (
                    (await db.from('ledger.cuentas').where('codigo', codigo).select('id').firstOrFail()) as {
                        id: number
                    }
                ).id,
            )
        const cxc = await cuenta(CUENTAS.CXC_CLIENTES)
        const caja = await cuenta(CUENTAS.CAJA_PRINCIPAL)
        /** Asiento de ajuste cuadrado: CxC del cliente (debe − haber) contra caja. */
        const ajuste = (clienteId: number, debe: string, haber: string) =>
            db.transaction(async (trx) => {
                const [a] = (await trx
                    .insertQuery()
                    .table('ledger.asientos')
                    .insert({ fecha: '2026-10-19', descripcion: unico('ajuste'), origen_tipo: 'ajuste' })
                    .returning('id')) as Array<{ id: number }>
                await trx
                    .insertQuery()
                    .table('ledger.movimientos')
                    .multiInsert([
                        { asiento_id: a!.id, cuenta_id: cxc, cliente_id: clienteId, debe, haber },
                        { asiento_id: a!.id, cuenta_id: caja, debe: haber, haber: debe },
                    ])
            })
        const debe = await crearClienteFila({ nombre: `Debe ${m}` })
        const favor = await crearClienteFila({ nombre: `Favor ${m}` })
        const sin = await crearClienteFila({ nombre: `Sin ${m}` })
        const cero = await crearClienteFila({ nombre: `Cero ${m}` })
        await ajuste(debe, '100.00', '0')
        await ajuste(favor, '0', '40.00')
        await ajuste(favor, '5.00', '0')
        await ajuste(cero, '30.00', '0')
        await ajuste(cero, '0', '30.00')

        const filas = await filasDe(client, token, { q: m })
        const saldos = new Map(filas.map((f) => [f.id, f.saldo]))
        assert.deepEqual(Object.fromEntries([debe, favor, sin, cero].map((id) => [id, saldos.get(id)])), {
            [debe]: '100.00',
            [favor]: '-35.00',
            [sin]: '0.00',
            [cero]: '0.00',
        })

        const casos: Array<[Record<string, string>, number[]]> = [
            [{ saldo_min: '0' }, [debe, sin, cero]],
            [{ saldo_max: '0' }, [favor, sin, cero]],
            [{ saldo_min: '0', saldo_max: '0' }, [sin, cero]],
            [{ saldo_min: '0.01' }, [debe]],
            [{ saldo_min: '0.01', saldo_max: '99.99' }, []],
            [{ saldo_min: '100', saldo_max: '100' }, [debe]],
            [{ saldo_max: '100' }, [debe, favor, sin, cero]],
        ]
        for (const [filtro, esperado] of casos) {
            const obtenidos = await idsDe(client, token, { q: m, ...filtro }, true)
            assert.deepEqual(obtenidos, esperado.toSorted(), JSON.stringify(filtro))
            const conteo = await estado(
                client
                    .get('/api/v1/clientes/contar')
                    .qs({ q: m, ...filtro })
                    .bearerToken(token),
                200,
            )
            assert.deepEqual(conteo.body(), { total: esperado.length }, JSON.stringify(filtro))
        }
    })

    test('sin clientes.estado_cuenta: saldo null y los filtros de cuenta responden 403', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['tecnico'])
        const m = marca('Tec')
        await crearClienteFila({ nombre: `Cliente ${m}` })
        const [fila] = await filasDe(client, token, { q: m })
        assert.isNull(fila!.saldo)
        assert.isNull(fila!.deuda_dias)
        await estado(client.get('/api/v1/clientes').qs({ saldo_min: '1' }).bearerToken(token), 403)
        await estado(client.get('/api/v1/clientes/contar').qs({ deuda_dias_min: 1 }).bearerToken(token), 403)
    })

    test('paga con: el método más usado en los últimos 12 meses', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const m = marca('Paga')
        const clienteId = await crearClienteFila({ nombre: `Cliente ${m}` })
        const pagar = () =>
            new RegistrarPago().execute(
                { cliente_id: clienteId, metodo: 'caja', monto: '10.00' },
                contextoPrueba(),
            )
        await pagar()
        await pagar()
        const ids = async (qs: Record<string, unknown>) => idsDe(client, token, { q: m, ...qs })
        assert.deepEqual(await ids({ metodos_pago: 'caja' }), [clienteId])
        assert.deepEqual(await ids({ metodos_pago: ['deposito', 'caja'] }), [clienteId])
        assert.deepEqual(await ids({ metodos_pago: 'deposito' }), [])
        const contar = (qs: Record<string, unknown>) => contarDe(client, token, { q: m, ...qs })
        assert.equal(await contar({ metodos_pago: ['deposito', 'caja'] }), 1)
        assert.equal(await contar({ metodos_pago: 'deposito' }), 0)
    })

    test('zonas, estados y tipos varios, alta, correo, teléfono y datos propios', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const m = marca('Fil')
        const zona1 = await crearZonaFila()
        const zona2 = await crearZonaFila()
        const a = await crearClienteFila({
            nombre: `A ${m}`,
            zona_id: zona1,
            email: 'a@prueba.local',
            campos_personalizados: JSON.stringify({ torre: 'Norte' }),
        })
        const b = await crearClienteFila({ nombre: `B ${m}`, zona_id: zona2, telefono: '+50255123344' })
        const c = await crearClienteFila({ nombre: `C ${m}` })
        await crearServicioFila({ cliente_id: a, estado: 'suspendido' })
        await crearServicioFila({ cliente_id: b, tipo_servicio: 'internet' })
        const ids = async (qs: Record<string, unknown>) => idsDe(client, token, { q: m, ...qs }, true)

        assert.deepEqual(await ids({ zonas: [zona1, zona2] }), [a, b].toSorted())
        assert.deepEqual(await ids({ zonas: zona2 }), [b])
        assert.deepEqual(await ids({ estados_servicio: ['suspendido', 'limitado'] }), [a])
        assert.deepEqual(await ids({ tipos_servicio: 'internet' }), [a, b].toSorted())
        assert.deepEqual(await ids({ servicio_alta_desde: '2000-01-01' }), [a, b].toSorted())
        assert.deepEqual(await ids({ servicio_alta_hasta: '2000-01-01' }), [])
        assert.deepEqual(await ids({ con_correo: true }), [a])
        assert.deepEqual(await ids({ con_correo: false }), [b, c].toSorted())
        assert.deepEqual(await ids({ con_telefono: true }), [b])
        assert.deepEqual(await ids({ campo_personalizado: 'torre', campo_valor: 'norte' }), [a])
        assert.deepEqual(await ids({ campo_personalizado: 'torre' }), [a])
        assert.deepEqual(await ids({ cliente_desde: '2000-01-01' }), [a, b, c].toSorted())
        assert.deepEqual(await ids({ cliente_hasta: '2000-01-01' }), [])

        const conteo = await estado(
            client
                .get('/api/v1/clientes/contar')
                .qs({ q: m, zonas: [zona1, zona2] })
                .bearerToken(token),
            200,
        )
        assert.deepEqual(conteo.body(), { total: 2 })
    })
})

test.group('Búsqueda de clientes · exportar', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('CSV con las columnas pedidas, auditado con criterios y filas; nunca contraseñas', async ({
        client,
        assert,
    }) => {
        const { token, usuario } = await usuarioConRoles(['contabilidad'])
        const m = marca('Exp')
        const id = await crearClienteFila({ nombre: `Cliente ${m}`, nit_cui: 'CF', direccion: 'Zona 1' })
        await crearServicioFila({ cliente_id: id })
        const r = await estado(
            client
                .get('/api/v1/clientes/exportar')
                .qs({
                    q: m,
                    formato: 'csv',
                    columnas: ['codigo', 'nombre', 'direccion', 'servicios', 'saldo'],
                })
                .bearerToken(token),
            200,
        )
        assert.include(r.header('content-type'), 'text/csv')
        assert.equal(r.header('x-filas'), '1')
        const texto = r.text()
        assert.include(texto, 'Código,Nombre,Dirección,Servicios,Saldo')
        assert.include(texto, `Cliente ${m}`)
        assert.include(texto, '1 activos')
        assert.notInclude(texto, 'cifrada')

        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'clientes.exportar', actor_id: usuario.id })
            .orderBy('id', 'desc')
            .firstOrFail()
        const entrada = typeof accion.entrada === 'string' ? JSON.parse(accion.entrada) : accion.entrada
        assert.equal(entrada.criterios.q, m)
        assert.equal(entrada.formato, 'csv')
        assert.equal(entrada.auditoria.filas, 1)
        assert.notProperty(entrada, 'permisos')

        // XLSX por defecto
        const xlsx = await estado(
            client.get('/api/v1/clientes/exportar').qs({ q: m }).bearerToken(token),
            200,
        )
        assert.include(xlsx.header('content-type'), 'spreadsheetml')
    })

    test('solo admin y contabilidad exportan de fábrica', async ({ client, assert }) => {
        for (const rol of ['cajero', 'soporte', 'tecnico', 'lectura']) {
            assert.notInclude([...ROLES_BASE[rol]!.permisos], 'clientes.exportar', rol)
            const { token } = await usuarioConRoles([rol])
            await estado(client.get('/api/v1/clientes/exportar').bearerToken(token), 403)
        }
        const migrados = await db
            .from('core.roles_permisos as rp')
            .join('core.roles as r', 'r.id', 'rp.role_id')
            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
            .where('p.nombre', 'clientes.exportar')
            .select('r.nombre')
        assert.sameMembers(
            [...new Set(migrados.map((f) => f.nombre))].filter((n) => n in ROLES_BASE),
            ['admin', 'contabilidad'],
        )
    })
})

test.group('Búsquedas guardadas', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('todos los roles base guardan las suyas; un rol sin busquedas.guardar recibe 403', async ({
        client,
        assert,
    }) => {
        const propias = [
            'busquedas.guardar',
            'busquedas.renombrar',
            'busquedas.cambiar_criterios',
            'busquedas.eliminar',
        ]
        for (const rol of Object.keys(ROLES_BASE)) {
            for (const permiso of propias) {
                assert.include([...ROLES_BASE[rol]!.permisos], permiso, `${rol} ${permiso}`)
            }
            const enBase = await db
                .from('core.roles_permisos as rp')
                .join('core.roles as r', 'r.id', 'rp.role_id')
                .join('core.permisos as p', 'p.id', 'rp.permiso_id')
                .where('r.nombre', rol)
                .whereIn('p.nombre', propias)
                .count('* as n')
                .firstOrFail()
            assert.equal(Number(enBase.n), propias.length, rol)
        }

        // un rol propio con clientes.ver pero sin busquedas.guardar
        const nombreRol = unico('solo_ver')
        const [rol] = (await db.table('core.roles').insert({ nombre: nombreRol }).returning('id')) as Array<{
            id: number
        }>
        await db.rawQuery(
            `INSERT INTO core.roles_permisos (role_id, permiso_id) SELECT ?, id FROM core.permisos WHERE nombre = 'clientes.ver'`,
            [rol!.id],
        )
        const { token } = await usuarioConRoles([nombreRol])
        await estado(
            client
                .post('/api/v1/busquedas-guardadas')
                .json({ lista: 'clientes', nombre: unico('B'), criterios: {} })
                .bearerToken(token),
            403,
        )
        // ve la lista de guardadas (las del equipo) aunque no pueda guardar
        await estado(client.get('/api/v1/busquedas-guardadas').bearerToken(token), 200)

        // lectura sí guarda las suyas
        const lectura = await usuarioConRoles(['lectura'])
        await estado(
            client
                .post('/api/v1/busquedas-guardadas')
                .json({ lista: 'clientes', nombre: unico('B'), criterios: {} })
                .bearerToken(lectura.token),
            201,
        )
    })

    test('guardar, listar, renombrar con version (409), compartir y borrar; auditadas', async ({
        client,
        assert,
    }) => {
        const duena = await usuarioConRoles(['soporte'])
        const otra = await usuarioConRoles(['cajero'])
        const nombre = unico('Para cortar mañana')
        const creada = await estado(
            client
                .post('/api/v1/busquedas-guardadas')
                .json({
                    lista: 'clientes',
                    nombre,
                    criterios: {
                        estados_servicio: ['suspendido'],
                        con_deuda_vencida: true,
                        cursor: 'x',
                        otro: 1,
                    },
                })
                .bearerToken(duena.token),
            201,
        )
        const b = creada.body()
        assert.deepEqual(b.criterios, { estados_servicio: ['suspendido'], con_deuda_vencida: true })
        assert.isFalse(b.compartida)
        assert.isTrue(b.propia)

        // el mismo nombre: 409
        await estado(
            client
                .post('/api/v1/busquedas-guardadas')
                .json({ lista: 'clientes', nombre: ` ${nombre.toUpperCase()} `, criterios: {} })
                .bearerToken(duena.token),
            409,
        )
        // criterios inválidos: 422
        await estado(
            client
                .post('/api/v1/busquedas-guardadas')
                .json({ lista: 'clientes', nombre: unico('Mala'), criterios: { saldo_min: 'mucho' } })
                .bearerToken(duena.token),
            422,
        )

        const deOtra = async () => {
            const lista = await busquedasDe(client, otra.token)
            return lista.map((x) => x.id)
        }
        assert.notInclude(await deOtra(), b.id)

        const renombrada = await estado(
            client
                .post(`/api/v1/busquedas-guardadas/${b.id}/renombrar`)
                .json({ version: b.version, nombre: `${nombre} 2` })
                .bearerToken(duena.token),
            200,
        )
        // la misma version otra vez: 409
        await estado(
            client
                .post(`/api/v1/busquedas-guardadas/${b.id}/renombrar`)
                .json({ version: b.version, nombre: `${nombre} 3` })
                .bearerToken(duena.token),
            409,
        )
        // otra persona no la cambia
        await estado(
            client
                .post(`/api/v1/busquedas-guardadas/${b.id}/renombrar`)
                .json({ version: renombrada.body().version, nombre: 'Mía' })
                .bearerToken(otra.token),
            404,
        )
        // cajero no comparte (sin busquedas.compartir)
        await estado(
            client
                .post(`/api/v1/busquedas-guardadas/${b.id}/compartir`)
                .json({ version: renombrada.body().version, compartida: true })
                .bearerToken(otra.token),
            403,
        )
        const compartida = await estado(
            client
                .post(`/api/v1/busquedas-guardadas/${b.id}/compartir`)
                .json({ version: renombrada.body().version, compartida: true })
                .bearerToken(duena.token),
            200,
        )
        assert.isTrue(compartida.body().compartida)
        assert.include(await deOtra(), b.id)
        const vistas = await busquedasDe(client, otra.token)
        const vista = vistas.find((x) => x.id === b.id)!
        assert.isFalse(vista.propia)

        const conCriterios = await estado(
            client
                .post(`/api/v1/busquedas-guardadas/${b.id}/criterios`)
                .json({ version: compartida.body().version, criterios: { q: 'zona 1' } })
                .bearerToken(duena.token),
            200,
        )
        assert.equal(conCriterios.body().criterios.q, 'zona 1')

        await estado(
            client
                .delete(`/api/v1/busquedas-guardadas/${b.id}`)
                .qs({ version: b.version })
                .bearerToken(duena.token),
            409,
        )
        await estado(
            client
                .delete(`/api/v1/busquedas-guardadas/${b.id}`)
                .qs({ version: conCriterios.body().version })
                .bearerToken(duena.token),
            204,
        )
        assert.notInclude(await deOtra(), b.id)

        const acciones = await db
            .from('audit.acciones')
            .where({ entidad_tipo: 'busqueda_guardada', entidad_id: b.id })
            .whereNull('error')
            .orderBy('id', 'asc')
            .select('accion')
        assert.deepEqual(
            acciones.map((a) => a.accion),
            [
                'busquedas.guardar',
                'busquedas.renombrar',
                'busquedas.compartir',
                'busquedas.cambiar_criterios',
                'busquedas.eliminar',
            ],
        )
        const cambios = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'busqueda_guardada', entidad_id: b.id, campo: 'nombre' })
            .count('* as n')
            .firstOrFail()
        assert.isAtLeast(Number(cambios.n), 2)
    })

    test('guardarla ya compartida pide busquedas.compartir; sin clientes.ver no hay búsquedas', async ({
        client,
    }) => {
        const cajero = await usuarioConRoles(['cajero'])
        await estado(
            client
                .post('/api/v1/busquedas-guardadas')
                .json({ lista: 'clientes', nombre: unico('B'), criterios: {}, compartida: true })
                .bearerToken(cajero.token),
            403,
        )
        const contabilidad = await usuarioConRoles(['contabilidad'])
        await estado(
            client
                .post('/api/v1/busquedas-guardadas')
                .json({ lista: 'clientes', nombre: unico('B'), criterios: {}, compartida: true })
                .bearerToken(contabilidad.token),
            201,
        )
        const sinRoles = await usuarioConRoles([])
        await estado(client.get('/api/v1/busquedas-guardadas').bearerToken(sinRoles.token), 403)
    })
})
