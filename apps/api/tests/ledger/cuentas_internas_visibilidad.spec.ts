import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila } from '#tests/core/fabricas'
import RegistrarPago from '#billing/actions/registrar_pago'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CrearCaja from '#ledger/actions/crear_caja'
import { balanceComprobacion } from '#ledger/comprobacion'
import { LINEA_INTERNA } from '#ledger/estados_financieros'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { datosNit, empresasFel, servicioFel } from '#tests/fiscal/ayudas_fel'

/**
 * H73 (B11): sin `contabilidad.ver_cuentas_internas`, `GET /libro/asientos/:id` de un asiento que toca
 * una cuenta interna responde 403 `cuenta_interna_restringida` y `GET /libro/comprobacion` junta las
 * cuentas internas en «Interno (restringido)» sin cambiar los totales.
 */

const INTERNOS = CUENTAS_GT.INGRESOS_INTERNOS

test.group('H73 · cuentas internas en el asiento por id y el balance de comprobación', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('lectura: 403 en el asiento interno, comprobación agregada con los mismos totales; contabilidad lo ve todo', async ({
        assert,
        client,
    }) => {
        const e = await empresasFel('obligatoria')
        const lectura = await usuarioConRoles(['lectura'])
        const conta = await usuarioConRoles(['contabilidad'])
        const caja = await new CrearCaja().execute(
            { nombre: unico('Caja sin factura'), empresa_id: e.B, fiscal: false },
            e.ctx,
        )
        await new AbrirCaja().execute({ caja_id: caja.id }, e.ctx)
        const s = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()))
        await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '112.00', caja_id: caja.id, empresa_id: e.B },
            e.ctx,
        )
        const interno = await db
            .from('ledger.asientos')
            .where({ empresa_id: e.B, origen_tipo: 'recibo_interno' })
            .firstOrFail()
        const fiscal = await db
            .from('ledger.asientos')
            .where({ empresa_id: e.B, origen_tipo: 'factura' })
            .firstOrFail()
        const get = (ruta: string, token: string) =>
            client.get(ruta).bearerToken(token).header('X-Empresa-Id', String(e.B))

        // asiento por id
        const restringido = await get(`/api/v1/libro/asientos/${interno.id}`, lectura.token)
        assert.equal(restringido.status(), 403)
        assert.include(String(restringido.body().type), 'cuenta_interna_restringida')
        assert.notInclude(JSON.stringify(restringido.body()), INTERNOS)
        const visible = await get(`/api/v1/libro/asientos/${fiscal.id}`, lectura.token)
        assert.equal(visible.status(), 200)
        const completo = await get(`/api/v1/libro/asientos/${interno.id}`, conta.token)
        assert.equal(completo.status(), 200)
        assert.include(JSON.stringify(completo.body()), INTERNOS)

        // balance de comprobación
        const sin = await get('/api/v1/libro/comprobacion', lectura.token)
        const con = await get('/api/v1/libro/comprobacion', conta.token)
        assert.equal(sin.status(), 200)
        assert.equal(con.status(), 200)
        assert.notInclude(JSON.stringify(sin.body()), INTERNOS)
        assert.include(JSON.stringify(con.body()), INTERNOS)
        type Linea = { codigo: string; nombre: string; haber: string; saldo_final_acreedor: string }
        type Seccion = { cuentas: Linea[]; grupos: Linea[]; totales: Record<string, unknown> }
        const seccionSin = (sin.body().empresas as Array<Seccion & { empresa_id: number }>).find(
            (x) => x.empresa_id === e.B,
        )!
        const seccionCon = (con.body().empresas as Array<Seccion & { empresa_id: number }>).find(
            (x) => x.empresa_id === e.B,
        )!
        assert.deepEqual(seccionSin.totales, seccionCon.totales)
        assert.isTrue(seccionSin.totales.cuadra as boolean)
        const agregada = seccionSin.cuentas.find((c) => c.nombre === LINEA_INTERNA)
        const real = seccionCon.cuentas.find((c) => c.codigo === INTERNOS)!
        assert.equal(agregada?.saldo_final_acreedor, real.saldo_final_acreedor)
        assert.isFalse(seccionSin.grupos.some((g) => g.nombre.includes('internos')))
        // el grupo 4 Ingresos suma lo mismo con o sin permiso
        const grupo4 = (x: Seccion) => x.grupos.find((g) => g.codigo === '4')
        assert.deepEqual(grupo4(seccionSin), grupo4(seccionCon))

        // la función, sin la ruta: por defecto lo muestra todo (checks del cierre)
        const directo = await balanceComprobacion({}, [e.B])
        assert.isTrue(directo.empresas[0]!.cuentas.some((c) => c.codigo === INTERNOS))
    })
})
