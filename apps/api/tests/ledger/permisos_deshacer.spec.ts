import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { NOMBRES_PERMISOS, ROLES_BASE } from '#core/permisos'
import rutasBancos from '#start/routes/bancos'
import rutasCompras from '#start/routes/compras'
import rutasActivos from '#start/routes/activos'
import rutasBilling from '#start/routes/billing'
import AnularConciliacion from '#ledger/actions/anular_conciliacion'
import CrearReglaConciliacion from '#ledger/actions/crear_regla_conciliacion'
import EditarReglaConciliacion from '#ledger/actions/editar_regla_conciliacion'
import AnularPagoProveedor from '#ledger/actions/anular_pago_proveedor'
import RegistrarDiferimiento from '#ledger/actions/registrar_diferimiento'
import AmortizarDiferidos from '#ledger/actions/amortizar_diferidos'
import DepreciarActivos from '#ledger/actions/depreciar_activos'
import VencerFacturas from '#billing/actions/vencer_facturas'
import EjecutarCorte from '#billing/actions/ejecutar_corte'
import ConciliarPasarela from '#billing/actions/conciliar_pasarela'
import AnularDeposito from '#ledger/actions/anular_deposito'
import DevolverSaldoFavor from '#billing/actions/devolver_saldo_favor'
import AnularDevolucionSaldo from '#billing/actions/anular_devolucion_saldo'

/**
 * B8 del plan de contabilidad (E9, regla 2): cada ruta que deshace o ejecuta un proceso pide el
 * permiso con el nombre de su acción; y B5: anular depósito y devolver saldo con el suyo. De fábrica
 * los tienen admin y contabilidad.
 */

const rutas = [...rutasBancos, ...rutasCompras, ...rutasActivos, ...rutasBilling]

const CASOS: Array<[metodo: string, ruta: string, accion: { nombre: string }]> = [
    ['post', '/bancos/conciliaciones/:id/anular', new AnularConciliacion()],
    ['post', '/bancos/reglas', new CrearReglaConciliacion()],
    ['put', '/bancos/reglas/:id', new EditarReglaConciliacion()],
    ['post', '/pagos-proveedores/:id/anular', new AnularPagoProveedor()],
    ['post', '/diferimientos', new RegistrarDiferimiento()],
    ['post', '/diferimientos/amortizar', new AmortizarDiferidos()],
    ['post', '/activos/depreciar', new DepreciarActivos()],
    ['post', '/facturas/vencer', new VencerFacturas()],
    ['post', '/facturas/corte', new EjecutarCorte()],
    ['post', '/pasarela/conciliar', new ConciliarPasarela()],
    ['post', '/depositos/:id/anular', new AnularDeposito()],
    ['post', '/clientes/:id/devolver-saldo', new DevolverSaldoFavor()],
    ['post', '/devoluciones-saldo/:id/anular', new AnularDevolucionSaldo()],
]

test.group('B8 · permisos propios para deshacer (E9)', () => {
    test('cada ruta pide el permiso con el nombre de su acción', ({ assert }) => {
        for (const [metodo, ruta, accion] of CASOS) {
            const definida = rutas.find((r) => r.metodo === metodo && r.ruta === ruta)
            assert.exists(definida, `${metodo} ${ruta}`)
            assert.equal(definida!.permiso, accion.nombre, `${metodo} ${ruta}`)
            assert.include(NOMBRES_PERMISOS, accion.nombre)
        }
    })

    test('de fábrica: admin y contabilidad; ni cajero, ni soporte, ni técnico, ni lectura', async ({
        assert,
    }) => {
        const permisos = CASOS.map(([, , accion]) => accion.nombre)
        for (const permiso of permisos) {
            assert.include(ROLES_BASE.admin!.permisos, permiso)
            assert.include(ROLES_BASE.contabilidad!.permisos, permiso, permiso)
            for (const rol of ['cajero', 'soporte', 'tecnico', 'lectura']) {
                assert.notInclude(ROLES_BASE[rol]!.permisos, permiso, `${rol}: ${permiso}`)
            }
        }
        const filas = (await db
            .from('core.roles_permisos as rp')
            .join('core.roles as r', 'r.id', 'rp.role_id')
            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
            .whereIn('p.nombre', permisos)
            .whereIn('r.nombre', ['admin', 'contabilidad'])
            .select('r.nombre as rol', 'p.nombre as permiso')) as Array<{ rol: string; permiso: string }>
        assert.lengthOf(filas, permisos.length * 2)
    })
})
