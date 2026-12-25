import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'

/**
 * Auditoría de seguridad 2026-12, DINERO-5 y DINERO-6 (pedido de A3): la aplicación conecta con
 * `DB_APP_USER`, miembro de `argosisp_app`, que **no es dueño** de nada (el dueño es `DB_OWNER_USER`,
 * que solo usa `migrate`). Por eso no puede desactivar los triggers de inmutabilidad, ni hacer UPDATE,
 * DELETE o TRUNCATE en el libro y en `audit`, particiones incluidas. Esta prueba vigila que ninguna
 * migración nueva lo rompa.
 */

const ROL = 'argosisp_app'

/**
 * Pendientes conocidos (INF-16, para el dueño de `inventario`): tienen trigger contra UPDATE y DELETE,
 * así que hoy nadie puede modificarlas, pero el GRANT por defecto de `inventario` le deja UPDATE a la
 * aplicación. Falta una migración con `REVOKE UPDATE`. Quítalas de aquí cuando esté.
 */
const PENDIENTES_INF16 = new Set(
    [
        'alertas_tecnico',
        'avisos_recuperacion',
        'cambios_equipo',
        'contactos_recuperacion',
        'intentos_recuperacion',
        'unidades_historial',
    ].map((t) => `inventario.${t} UPDATE`),
)

async function hayRol(): Promise<boolean> {
    return Boolean(await db.from('pg_roles').where('rolname', ROL).first())
}

test.group('operacion · roles de la base (inmutabilidad del libro y la auditoría)', () => {
    test('argosisp_app (ni sus miembros) no es dueño de ninguna tabla, función ni secuencia', async ({
        assert,
    }) => {
        if (!(await hayRol())) return assert.fail(`Falta el rol ${ROL} (migración crear_rol_app)`)
        const { rows } = (await db.rawQuery(
            `WITH app AS (
                 SELECT oid FROM pg_roles WHERE rolname = ?
                 UNION
                 SELECT m.member FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid WHERE r.rolname = ?
             )
             SELECT n.nspname || '.' || c.relname AS objeto
               FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE c.relowner IN (SELECT oid FROM app)
                AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_temp%'
             UNION ALL
             SELECT n.nspname || '.' || p.proname
               FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE p.proowner IN (SELECT oid FROM app) AND n.nspname NOT IN ('pg_catalog', 'information_schema')
             UNION ALL
             SELECT nspname FROM pg_namespace WHERE nspowner IN (SELECT oid FROM app)`,
            [ROL, ROL],
        )) as { rows: Array<{ objeto: string }> }
        assert.deepEqual(
            rows.map((r) => r.objeto),
            [],
        )
    })

    test('audit.* (particiones incluidas): solo SELECT e INSERT, sin UPDATE, DELETE ni TRUNCATE', async ({
        assert,
    }) => {
        if (!(await hayRol())) return assert.fail(`Falta el rol ${ROL}`)
        // fuerza una partición nueva, creada por la función SECURITY DEFINER como la crea el cron
        await db.rawQuery(`SELECT audit.crear_particiones(date '2031-01-01', 1)`)
        const { rows } = (await db.rawQuery(
            `SELECT c.relname AS tabla,
                    has_table_privilege(?, c.oid, 'UPDATE') AS actualizar,
                    has_table_privilege(?, c.oid, 'DELETE') AS borrar,
                    has_table_privilege(?, c.oid, 'TRUNCATE') AS truncar
               FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'audit' AND c.relkind IN ('r', 'p')`,
            [ROL, ROL, ROL],
        )) as { rows: Array<{ tabla: string; actualizar: boolean; borrar: boolean; truncar: boolean }> }
        assert.isAbove(rows.length, 3)
        assert.isTrue(
            rows.some((r) => r.tabla.includes('2031_01')),
            'la partición nueva está en la lista',
        )
        const malas = rows.filter((r) => r.actualizar || r.borrar || r.truncar).map((r) => r.tabla)
        assert.deepEqual(malas, [])
    })

    test('lo que un trigger de inmutabilidad prohíbe (UPDATE, DELETE, TRUNCATE) tampoco lo concede el GRANT', async ({
        assert,
    }) => {
        if (!(await hayRol())) return assert.fail(`Falta el rol ${ROL}`)
        // tgtype: 8 = DELETE, 16 = UPDATE, 32 = TRUNCATE (bits de pg_trigger); se juntan los de cada tabla
        const { rows } = (await db.rawQuery(
            `SELECT n.nspname || '.' || c.relname AS tabla,
                    bit_or(t.tgtype::int) AS eventos,
                    has_table_privilege(?, c.oid, 'UPDATE') AS actualizar,
                    has_table_privilege(?, c.oid, 'DELETE') AS borrar,
                    has_table_privilege(?, c.oid, 'TRUNCATE') AS truncar
               FROM pg_trigger t
               JOIN pg_class c ON c.oid = t.tgrelid
               JOIN pg_namespace n ON n.oid = c.relnamespace
               JOIN pg_proc p ON p.oid = t.tgfoid
              WHERE NOT t.tgisinternal AND p.proname = 'rechazar_modificacion'
              GROUP BY 1, c.oid`,
            [ROL, ROL, ROL],
        )) as {
            rows: Array<{
                tabla: string
                eventos: number
                actualizar: boolean
                borrar: boolean
                truncar: boolean
            }>
        }
        const asientos = rows.find((r) => r.tabla === 'ledger.asientos')
        assert.isDefined(asientos)
        assert.equal(asientos!.eventos & (8 | 16 | 32), 8 | 16 | 32, 'ledger.asientos es inmutable del todo')
        const malas = rows.flatMap((r) => [
            ...(r.eventos & 16 && r.actualizar ? [`${r.tabla} UPDATE`] : []),
            ...(r.eventos & 8 && r.borrar ? [`${r.tabla} DELETE`] : []),
            ...(r.eventos & 32 && r.truncar ? [`${r.tabla} TRUNCATE`] : []),
        ])
        assert.deepEqual(
            malas.filter((m) => !PENDIENTES_INF16.has(m)),
            [],
        )
    })

    test('con el rol de la aplicación no se puede truncar una partición ni desactivar un trigger', async ({
        assert,
    }) => {
        if (!(await hayRol())) return assert.fail(`Falta el rol ${ROL}`)
        for (const sentencia of [
            'TRUNCATE audit.acciones_default',
            'ALTER TABLE ledger.asientos DISABLE TRIGGER USER',
            'DROP TABLE audit.red_default',
        ]) {
            const trx = await db.transaction()
            try {
                await trx.rawQuery(`GRANT ${ROL} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`)
                await trx.rawQuery(`SET LOCAL ROLE ${ROL}`)
                let error: { code?: string } | null = null
                await trx.rawQuery(sentencia).catch((e) => {
                    error = e
                })
                // 42501 insufficient_privilege (TRUNCATE) o «must be owner» (ALTER, DROP), también 42501
                assert.equal((error as { code?: string } | null)?.code, '42501', sentencia)
            } finally {
                await trx.rollback()
            }
        }
    })
})
