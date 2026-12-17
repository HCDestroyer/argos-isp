import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'
import HttpExceptionHandler from '#exceptions/handler'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import {
    esErrorBaseDatos,
    limpiarErroresEnValor,
    limpiarTextoError,
    mensajeErrorSeguro,
    pareceSql,
    textoErrorSeguro,
} from '#shared/error_seguro'
import { insertarEvento } from '#shared/outbox'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'

/**
 * Regla de seguridad del PM (16 dic 2026): ningún SQL, parámetro ni `detail` de Postgres sale del
 * log interno: ni en `audit.acciones.error`, ni en el outbox (webhooks a Iris y Horus), ni en la
 * respuesta HTTP, ni al leer filas viejas.
 */

/** Lo que nunca puede aparecer fuera del log. */
const PROHIBIDO = [
    /insert into/i,
    /select /i,
    /values \(/i,
    /Key \(/,
    /core\."/i,
    /"core"/i,
    /delete from/i,
    /update "/i,
    /\$1/,
    /Failing row/i,
    /syntax error/i,
]

function sinSql(
    assert: { notMatch: (v: string, r: RegExp, m?: string) => void },
    texto: unknown,
    donde: string,
) {
    const t = typeof texto === 'string' ? texto : JSON.stringify(texto)
    for (const r of PROHIBIDO) assert.notMatch(t, r, `${donde} filtra SQL: ${t}`)
}

type Caso = 'duplicado' | 'fk' | 'check' | 'sintaxis' | 'evento'

/** Provoca errores reales de Postgres dentro de una acción. */
class AccionQueFalla extends DomainAction<{ caso: Caso; zonaId?: number }, void> {
    readonly nombre = 'zonas.crear'

    protected async handle(input: { caso: Caso; zonaId?: number }, t: Transaccion) {
        switch (input.caso) {
            case 'duplicado':
                // id ya usado: `insert into "core"."zonas" ... - duplicate key ... Key (id)=(…)`
                await t.trx.rawQuery(
                    'INSERT INTO core.zonas (id, nombre) OVERRIDING SYSTEM VALUE VALUES (?, ?)',
                    [input.zonaId!, 'Dato personal: Juan Pérez NIT 1234567'],
                )
                return
            case 'fk':
                await t.trx.rawQuery('CREATE TEMP TABLE t_padre (id int PRIMARY KEY) ON COMMIT DROP')
                await t.trx.rawQuery(
                    'CREATE TEMP TABLE t_hijo (padre_id int REFERENCES t_padre (id)) ON COMMIT DROP',
                )
                await t.trx.insertQuery().table('t_hijo').insert({ padre_id: 424242 })
                return
            case 'check':
                await t.trx.rawQuery('CREATE TEMP TABLE t_chk (n int CHECK (n > 0)) ON COMMIT DROP')
                await t.trx.insertQuery().table('t_chk').insert({ n: -5 })
                return
            case 'sintaxis':
                await t.trx.rawQuery("SELEC nombre FROM core.zonas WHERE nombre = 'secreto'")
                return
            case 'evento': {
                // una acción descuidada que mete el mensaje de knex en un payload
                let mensaje = ''
                await t.trx
                    .transaction(async (sp) => {
                        await sp.rawQuery(
                            'INSERT INTO core.zonas (id, nombre) OVERRIDING SYSTEM VALUE VALUES (?, ?)',
                            [input.zonaId!, 'dup'],
                        )
                    })
                    .catch((e: Error) => {
                        mensaje = e.message // error-seguro: ok (la prueba simula el descuido)
                    })
                await t.emit('routeros.fallido', {
                    servicio_id: null,
                    router_id: 1,
                    operacion: 'prueba',
                    error: mensaje,
                })
                return
            }
        }
    }
}

async function zonaExistente(): Promise<number> {
    const [fila] = (await db
        .table('core.zonas')
        .insert({ nombre: unico('Zona') })
        .returning('id')) as Array<{ id: number }>
    return fila!.id
}

/** Captura lo que el exception handler respondería. */
async function responder(error: unknown) {
    let status = 0
    let cuerpo = ''
    const ctx = {
        response: {
            status: (s: number) => {
                status = s
            },
            header: () => {},
            getHeader: () => undefined,
            send: (c: string) => {
                cuerpo = c
            },
        },
    } as unknown as HttpContext
    await new HttpExceptionHandler().handle(error, ctx)
    return { status, cuerpo: JSON.parse(cuerpo) as Record<string, unknown> }
}

async function errorPg(sql: string): Promise<unknown> {
    try {
        await db.rawQuery(sql)
    } catch (e) {
        return e
    }
    throw new Error('la consulta no falló')
}

test.group('Errores seguros · funciones', () => {
    test('un error de Postgres de knex da el texto genérico con SQLSTATE y restricción', async ({
        assert,
    }) => {
        const id = await zonaExistente()
        const error = await errorPg(
            `INSERT INTO core.zonas (id, nombre) OVERRIDING SYSTEM VALUE VALUES (${id}, 'Juan Pérez')`,
        )
        assert.isTrue(esErrorBaseDatos(error))
        // el mensaje crudo sí trae SQL (es lo que se filtraba)
        assert.isTrue(pareceSql((error as Error).message))
        const texto = textoErrorSeguro(error)
        assert.match(texto, /^23505: Registro duplicado \(SQLSTATE 23505, restricción zonas_pkey\)$/)
        sinSql(assert, texto, 'textoErrorSeguro')
        sinSql(assert, mensajeErrorSeguro(error), 'mensajeErrorSeguro')
        assert.notInclude(texto, 'Juan')
    })

    test('textos viejos con SQL se limpian al leer, conservando código y contexto', ({ assert }) => {
        assert.equal(
            limpiarTextoError(
                '23505: insert into "core"."clientes" ("nit") values ($1) - duplicate key value violates unique constraint "clientes_nit_unique"',
            ),
            '23505: Registro duplicado (SQLSTATE 23505, restricción clientes_nit_unique)',
        )
        assert.equal(
            limpiarTextoError(
                'Iris no respondió: select * from "core"."x" where "id" = $1 - deadlock detected',
            ),
            'Iris no respondió: Conflicto de concurrencia; reintenta (SQLSTATE 40P01)',
        )
        const conDetalle = limpiarTextoError('Key (nit)=(1234567) already exists.')!
        sinSql(assert, conDetalle, 'detail')
        assert.notInclude(conDetalle, '1234567')
    })

    test('los mensajes de negocio se conservan; secretos, stack y longitud no', ({ assert }) => {
        assert.equal(
            limpiarTextoError('E_REGLA_NEGOCIO: El servicio ya está retirado'),
            'E_REGLA_NEGOCIO: El servicio ya está retirado',
        )
        assert.equal(limpiarTextoError('El cliente selecciona el plan'), 'El cliente selecciona el plan')
        assert.equal(
            limpiarTextoError('falló password=abc123 en https://u:secreto@h/x con Bearer abcdefghijk'),
            'falló password=*** en https://u:***@h/x con Bearer ***',
        )
        const conStack = new Error('se cayó')
        assert.equal(textoErrorSeguro(conStack), 'se cayó')
        assert.isAtMost(limpiarTextoError('x'.repeat(5000))!.length, 1000)
    })

    test('limpiarErroresEnValor solo toca textos con SQL o claves de error', ({ assert }) => {
        const valor = { motivo: 'cambio de plan', nested: [{ error: 'insert into "core"."x" values ($1)' }] }
        const limpio = limpiarErroresEnValor(valor)
        assert.equal(limpio.motivo, 'cambio de plan')
        sinSql(assert, limpio, 'payload')
        const igual = { a: 1, b: ['x'] }
        assert.strictEqual(limpiarErroresEnValor(igual), igual)
    })
})

test.group('Errores seguros · auditoría, outbox y HTTP', () => {
    for (const caso of ['duplicado', 'fk', 'check', 'sintaxis'] as const) {
        test(`audit.acciones.error no guarda SQL (${caso})`, async ({ assert }) => {
            const ctx = contextoPrueba(1)
            const zonaId = await zonaExistente()
            const error = await new AccionQueFalla().execute({ caso, zonaId }, ctx).catch((e: unknown) => e)
            assert.isTrue(esErrorBaseDatos(error), 'debe ser un error real de Postgres')

            const [fila] = await db.from('audit.acciones').where('request_id', ctx.requestId)
            assert.equal(fila.resultado, 'error')
            assert.match(fila.error, /^[0-9A-Z]{5}: /)
            sinSql(assert, fila.error, 'audit.acciones.error')
            assert.notInclude(fila.error, 'Juan')
            assert.notInclude(fila.error, 'secreto')

            const { status, cuerpo } = await responder(error)
            assert.isAtLeast(status, 400)
            sinSql(assert, cuerpo, 'respuesta HTTP')
        })
    }

    test('el outbox nunca guarda el mensaje de knex aunque la acción lo meta', async ({ assert }) => {
        const ctx = contextoPrueba(1)
        const zonaId = await zonaExistente()
        await new AccionQueFalla().execute({ caso: 'evento', zonaId }, ctx)
        const [fila] = await db.from('audit.outbox').where('request_id', ctx.requestId)
        assert.equal(fila.evento, 'routeros.fallido')
        assert.match(fila.payload.error, /Registro duplicado/)
        sinSql(assert, fila.payload, 'audit.outbox.payload')
    })

    test('insertarEvento limpia cualquier texto con SQL del payload', async ({ assert }) => {
        const requestId = unico('req')
        await insertarEvento(
            db.connection(),
            'aaa.caido',
            {
                nodo: 'aaa-1',
                desde: new Date().toISOString(),
                ultimo_error:
                    'update "core"."servicios" set "estado" = $1 where "id" = $2 - deadlock detected',
            } as never,
            requestId,
        )
        const [fila] = await db.from('audit.outbox').where('request_id', requestId)
        sinSql(assert, fila.payload, 'outbox')
        assert.equal(fila.payload.nodo, 'aaa-1')
    })

    test('un 500 no muestra el mensaje interno ni en desarrollo', async ({ assert }) => {
        const { status, cuerpo } = await responder(new Error('select clave from core.usuarios'))
        assert.equal(status, 500)
        sinSql(assert, cuerpo, '500')
        assert.notInclude(JSON.stringify(cuerpo), 'clave from')
    })

    test('las filas viejas de la bitácora se enmascaran al leer por la API', async ({ client, assert }) => {
        const requestId = unico('req')
        await db.table('audit.acciones').insert({
            actor_tipo: 'sistema',
            canal: 'cron',
            accion: 'clientes.crear',
            resultado: 'error',
            request_id: requestId,
            error: '23505: insert into "core"."clientes" ("nombre", "nit_cui") values ($1, $2) returning "id" - duplicate key value violates unique constraint "clientes_nit_cui_unique"',
        })
        const { token } = await usuarioConRoles(['admin'])
        const r = await estado(
            client.get('/api/v1/bitacora/acciones').bearerToken(token).qs({ request_id: requestId }),
            200,
        )
        const [fila] = (r.body() as { data: Array<{ error: string }> }).data
        assert.equal(
            fila!.error,
            '23505: Registro duplicado (SQLSTATE 23505, restricción clientes_nit_cui_unique)',
        )
        sinSql(assert, r.body(), 'GET /bitacora/acciones')
    })
})
