import { readFile } from 'node:fs/promises'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'

/**
 * `argosisp limpiar` (`infra/backups/limpiar.sh`) decide con `infra/backups/limpiar-tablas.txt` qué
 * tablas se conservan y cuáles quedan vacías. Esta prueba falla si una migración agrega una tabla sin
 * clasificarla (limpiar.sh la conservaría con un aviso) y fija lo que el PM pidió conservar.
 */

interface Regla {
    accion: 'conservar' | 'vaciar' | 'filtrar'
    patron: RegExp
}

async function reglas(): Promise<Regla[]> {
    const texto = await readFile(app.makePath('..', '..', 'infra', 'backups', 'limpiar-tablas.txt'), 'utf8')
    return texto
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'))
        .map((l) => {
            const [accion, patron] = l.split(/\s+/) as [Regla['accion'], string]
            // mismo comodín que `case` de sh: solo `*`
            const re = new RegExp(`^${patron.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`)
            return { accion, patron: re }
        })
}

function clasificar(lista: Regla[], tabla: string): Regla['accion'] | null {
    return lista.find((r) => r.patron.test(tabla))?.accion ?? null
}

test.group('operacion · limpiar-tablas.txt', () => {
    test('cada tabla de la base está clasificada', async ({ assert }) => {
        const lista = await reglas()
        for (const r of lista) assert.include(['conservar', 'vaciar', 'filtrar'], r.accion)
        const tablas = (await db.rawQuery(
            `SELECT n.nspname || '.' || c.relname AS tabla
               FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
                AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'`,
        )) as { rows: Array<{ tabla: string }> }
        const sinClasificar = tablas.rows.map((t) => t.tabla).filter((t) => clasificar(lista, t) === null)
        assert.deepEqual(sinClasificar, [], 'agrégalas a infra/backups/limpiar-tablas.txt')
    })

    test('conserva la configuración y vacía la operación', async ({ assert }) => {
        const lista = await reglas()
        for (const t of [
            'core.empresas',
            'core.usuarios',
            'core.roles',
            'core.roles_permisos',
            'network.routers',
            'network.routers_conexion',
            'network.wireguard_servidor',
            'network.redes_ipv4',
            'network.planes',
            'network.planes_routers',
            'fiscal.fel_configuracion',
            'fiscal.fel_credenciales',
            'ledger.cuentas',
            'billing.plantillas_facturacion',
            'notify.configuracion_canales',
            'public.adonis_schema',
        ]) {
            assert.equal(clasificar(lista, t), 'conservar', t)
        }
        for (const t of [
            'core.clientes',
            'core.servicios',
            'billing.facturas',
            'billing.pagos',
            'ledger.asientos',
            'ledger.movimientos',
            'ledger.secuencias',
            'fiscal.dte',
            'audit.acciones',
            'audit.outbox',
            'network.sesiones',
            'network.ipv4_asignaciones',
            'notify.envios',
        ]) {
            assert.equal(clasificar(lista, t), 'vaciar', t)
        }
        assert.equal(clasificar(lista, 'core.ids_externos'), 'filtrar')
    })
})
