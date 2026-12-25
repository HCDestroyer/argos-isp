import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import { prepararEmpresasGt } from '#tests/ledger/ayudas_bancos'
import { errorDe, servicioFacturado } from '#tests/contabilidad/ayudas_contabilidad'
import RegistrarPago from '#billing/actions/registrar_pago'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import DepositarCaja from '#ledger/actions/depositar_caja'
import EditarCaja from '#ledger/actions/editar_caja'
import EntregarCaja from '#ledger/actions/entregar_caja'
import RechazarEntrega from '#ledger/actions/rechazar_entrega'

/**
 * Auditoría de seguridad 2026-12, área dinero (`docs/seguridad/auditoria-2026-12/dinero.md`):
 * DINERO-2 (depositar desde una caja ajena), DINERO-3 (reentregar el turno de otro) y la
 * verificación permanente de que el libro y la auditoría no admiten UPDATE, DELETE ni TRUNCATE.
 */

/**
 * Tablas de `ledger` que son catálogos editables (con `version` y su diff en `audit.cambios`), no
 * hechos contables. Una tabla nueva de `ledger` que no esté aquí debe nacer inmutable.
 */
const CATALOGOS_LEDGER = new Set([
    'ledger.bancos',
    'ledger.cajas',
    'ledger.cajas_ajustes',
    'ledger.cuentas',
    'ledger.diarios',
    'ledger.egresos_categorias',
    'ledger.proveedores',
    'ledger.proveedores_cobro',
    'ledger.reglas_conciliacion',
])

test.group('seguridad · cajas y libro (auditoría 2026-12)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('DINERO-2: fuera de la lista de usuarios de la caja no se deposita desde su turno', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const cajaId = e.cajas.get(e.B)!
        const s = await servicioFacturado(e.B, '2026-10-01', { instalacion: '2026-09-01' })
        await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '80.00', caja_id: cajaId, empresa_id: e.B },
            e.ctx,
        )
        const caja = await db.from('ledger.cajas').where('id', cajaId).select('version').firstOrFail()
        await new EditarCaja().execute(
            { caja_id: cajaId, version: Number(caja.version), usuarios: [e.usuarioId] },
            e.ctx,
        )
        const intruso = await usuarioConRoles(['cajero'])
        const deposito = {
            caja_id: cajaId,
            desde: 'turno' as const,
            monto: '50.00',
            cuenta_bancaria_id: e.banco.get(e.B)!.id,
            empresa_id: e.B,
        }
        const rechazo = await errorDe(
            new DepositarCaja().execute(
                { ...deposito, boleta: unico('B') },
                contextoPrueba(intruso.usuario.id),
            ),
        )
        assert.equal(rechazo.status, 404)
        const depositos = await db.from('ledger.depositos').where('caja_id', cajaId).count('* as n')
        assert.equal(Number(depositos[0]!.n), 0)

        // el de la lista sí
        const hecho = await new DepositarCaja().execute({ ...deposito, boleta: unico('B') }, e.ctx)
        assert.containSubset(hecho, { origen: 'turno', caja_id: cajaId })
        await afirmarLibroCuadrado(assert)
    })

    test('DINERO-3: otro cajero no reentrega el efectivo de un turno ajeno; quien lo cerró sí', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const cajaId = e.cajas.get(e.B)!
        const conta = await usuarioConRoles(['contabilidad'])
        const intruso = await usuarioConRoles(['cajero'])
        const turno = await new CerrarCaja().execute(
            { caja_id: cajaId, contado: '100.00', fondo_siguiente: '0.00', entregado_a: conta.usuario.id },
            e.ctx,
        )
        await new RechazarEntrega().execute(
            { entrega_id: turno.entrega_id!, motivo: 'no me llegó el sobre' },
            contextoPrueba(conta.usuario.id),
        )
        // el intruso se lo entregaba a sí mismo («lo deposito yo»): pasaba a su custodia
        const rechazo = await errorDe(
            new EntregarCaja().execute(
                { turno_id: turno.id, entregado_a: intruso.usuario.id },
                contextoPrueba(intruso.usuario.id),
            ),
        )
        assert.deepEqual([rechazo.status, rechazo.codigo], [403, 'turno_de_otra_persona'])
        const entregas = await db.from('ledger.entregas').where('turno_id', turno.id).count('* as n')
        assert.equal(Number(entregas[0]!.n), 1, 'solo la entrega rechazada')

        const otraVez = await new EntregarCaja().execute(
            { turno_id: turno.id, entregado_a: conta.usuario.id },
            e.ctx,
        )
        assert.containSubset(otraVez, { origen: 'reentrega', estado: 'por_recibir' })
        await afirmarLibroCuadrado(assert)
    })

    test('libro inmutable: toda tabla de ledger (salvo catálogos) y de audit rechaza UPDATE y DELETE por trigger', async ({
        assert,
    }) => {
        const { rows } = (await db.rawQuery(`
            SELECT n.nspname || '.' || c.relname AS tabla, c.relispartition AS particion,
                   coalesce(bool_or(t.tgtype & 16 > 0), false) AS upd,
                   coalesce(bool_or(t.tgtype & 8 > 0), false) AS del,
                   coalesce(bool_or(t.tgtype & 32 > 0), false) AS trunc
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              LEFT JOIN pg_trigger t ON t.tgrelid = c.oid AND NOT t.tgisinternal AND (t.tgtype & 2) > 0
             WHERE n.nspname IN ('ledger', 'audit') AND c.relkind IN ('r', 'p')
             GROUP BY 1, 2
             ORDER BY 1`)) as {
            rows: Array<{ tabla: string; particion: boolean; upd: boolean; del: boolean; trunc: boolean }>
        }
        assert.isAbove(rows.length, 50)
        const sinProteger = rows
            .filter((r) => !CATALOGOS_LEDGER.has(r.tabla))
            .filter((r) => !r.upd || !r.del || (r.tabla.startsWith('ledger.') && !r.trunc))
            .map((r) => r.tabla)
        assert.deepEqual(sinProteger, [], 'tablas de ledger/audit sin trigger de inmutabilidad')

        // y el trigger de verdad rechaza (no solo existe)
        const asiento = await db.from('ledger.asientos').select('id').first()
        if (asiento) {
            const error = await db
                .from('ledger.asientos')
                .where('id', asiento.id)
                .update({ descripcion: 'editado' })
                .then(() => null)
                .catch((e: Error) => e)
            assert.match(String(error?.message), /inmutable/)
        }
    })
})
