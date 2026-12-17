import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { COLUMNAS_CON_ERROR, limpiarErroresGuardados, valorLimpio } from '#shared/limpiar_errores_guardados'
import { unico } from '#tests/ayudas'

/**
 * Limpieza del SQL viejo en columnas de error (PM, 17 dic 2026): reescribe con la misma función de
 * la API, deja igual el texto de negocio y una segunda corrida no cambia nada.
 */

const PROHIBIDO = [/insert into/i, /values \(/i, /Key \(/, /"core"/i, /core\."/i, /\$1/, /Failing row/i]

const SQL_DUPLICADO =
    'insert into "core"."clientes" ("nit_cui", "nombre") values ($1, $2) returning "id" - duplicate key value violates unique constraint "clientes_nit_cui_unique"'
const SQL_FK =
    'Iris no respondió: update "integraciones"."iris_envios" set "estado" = $1 where "id" = $2 - insert or update on table "iris_envios" violates foreign key constraint "iris_envios_empresa_id_foreign"\nDetail: Key (empresa_id)=(99) is not present in table "empresas".'
const SQL_CHECK =
    '23514: insert into "core"."respaldos" ("estado") values ($1) - new row for relation "respaldos" violates check constraint "respaldos_estado_check"\nFailing row contains (1, raro).\n    at Parser.parseErrorMessage (node_modules/pg-protocol/dist/parser.js:287:98)'

function sinSql(assert: { notMatch: (v: string, r: RegExp, m?: string) => void }, texto: string) {
    for (const r of PROHIBIDO) assert.notMatch(texto, r, `quedó ${r} en: ${texto}`)
}

test.group('Limpieza de errores guardados', () => {
    test('la lista nunca toca audit ni ledger ni tablas inmutables', ({ assert }) => {
        for (const c of COLUMNAS_CON_ERROR) {
            assert.notMatch(c.tabla, /^(audit|ledger)\./)
            assert.notInclude(['inventario.movimientos', 'fiscal.dte_intentos'], c.tabla)
        }
    })

    test('valorLimpio solo cambia lo inseguro', ({ assert }) => {
        assert.isUndefined(valorLimpio('Iris respondió 503', 'texto'))
        assert.isUndefined(valorLimpio('sin_onu', 'texto'))
        assert.isUndefined(valorLimpio('Cambió la configuración: vuelve a probar la cuenta', 'texto_si_sql'))
        assert.isUndefined(valorLimpio({ ok: true, detalle: 'Credenciales válidas' }, 'json'))
        const limpio = valorLimpio(SQL_DUPLICADO, 'texto') as string
        sinSql(assert, limpio)
        assert.include(limpio, 'clientes_nit_cui_unique')
        assert.isUndefined(valorLimpio(limpio, 'texto'))
    })

    test('reescribe las columnas con SQL, conserva el negocio y es idempotente', async ({ assert }) => {
        const clave = unico('limpieza')
        const [sucio] = await db
            .table('core.cron_corridas')
            .insert({
                clave: `${clave}-a`,
                origen: 'manual',
                instancia: 'prueba',
                estado: 'error',
                error: SQL_CHECK,
                detalle: JSON.stringify({
                    procesados: 3,
                    errores: [{ cuenta_id: 7, error: SQL_DUPLICADO }],
                    nota: 'sin cambios en la cuenta 8',
                }),
            })
            .returning('id')
        const [limpioNegocio] = await db
            .table('core.cron_corridas')
            .insert({
                clave: `${clave}-b`,
                origen: 'manual',
                instancia: 'prueba',
                estado: 'error',
                error: 'Redis no respondió: ECONNREFUSED',
                detalle: JSON.stringify({ procesados: 0, causa: 'sin_onu' }),
            })
            .returning('id')
        const [envio] = await db
            .table('integraciones.iris_envios')
            .insert({
                evento_id: unico('evt'),
                evento: 'servicio.estado_cambiado',
                estado: 'enviado',
                cuerpo: JSON.stringify({
                    id: 'x',
                    evento: 'routeros.fallido',
                    datos: { servicio_id: 1, operacion: 'aplicar', error: SQL_DUPLICADO },
                }),
                ultimo_error: SQL_FK,
            })
            .returning('id')
        const [notificacion] = await db
            .table('notify.envios')
            .insert({
                evento: 'factura.emitida',
                canal: 'correo',
                destino: 'cliente@example.com',
                origen: 'evento',
                error: SQL_DUPLICADO,
            })
            .returning('id')

        const primera = await limpiarErroresGuardados(db.connection(), { lote: 2 })
        assert.isAtLeast(primera['core.cron_corridas.error'] ?? 0, 1)
        assert.isAtLeast(primera['core.cron_corridas.detalle'] ?? 0, 1)
        assert.isAtLeast(primera['integraciones.iris_envios.cuerpo'] ?? 0, 1)
        assert.isAtLeast(primera['integraciones.iris_envios.ultimo_error'] ?? 0, 1)
        assert.isAtLeast(primera['notify.envios.error'] ?? 0, 1)

        const a = await db.from('core.cron_corridas').where('id', sucio.id).firstOrFail()
        sinSql(assert, a.error)
        assert.notInclude(a.error, 'at Parser')
        assert.include(a.error, 'respaldos_estado_check')
        sinSql(assert, JSON.stringify(a.detalle))
        assert.equal(a.detalle.procesados, 3)
        assert.equal(a.detalle.nota, 'sin cambios en la cuenta 8')
        assert.equal(a.detalle.errores[0].cuenta_id, 7)

        const b = await db.from('core.cron_corridas').where('id', limpioNegocio.id).firstOrFail()
        assert.equal(b.error, 'Redis no respondió: ECONNREFUSED')
        assert.deepEqual(b.detalle, { procesados: 0, causa: 'sin_onu' })

        const e = await db.from('integraciones.iris_envios').where('id', envio.id).firstOrFail()
        sinSql(assert, e.ultimo_error)
        assert.match(e.ultimo_error, /^Iris no respondió: /)
        sinSql(assert, e.cuerpo)
        const cuerpo = JSON.parse(e.cuerpo)
        assert.equal(cuerpo.evento, 'routeros.fallido')
        assert.equal(cuerpo.datos.servicio_id, 1)
        assert.equal(e.estado, 'enviado')

        const n = await db.from('notify.envios').where('id', notificacion.id).firstOrFail()
        sinSql(assert, n.error)
        assert.equal(n.destino, 'cliente@example.com')

        // segunda corrida: nada cambia
        const segunda = await limpiarErroresGuardados(db.connection(), { lote: 2 })
        assert.deepEqual(
            Object.entries(segunda).filter(([, v]) => v > 0),
            [],
        )
    })

    test('se niega a limpiar audit o ledger', async ({ assert }) => {
        await assert.rejects(() =>
            limpiarErroresGuardados(db.connection(), {
                columnas: [{ tabla: 'audit.acciones', columna: 'error', modo: 'texto' }],
            }),
        )
    })
})
