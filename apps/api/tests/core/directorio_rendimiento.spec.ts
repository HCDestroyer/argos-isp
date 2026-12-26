import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal } from '#tests/ayudas'
import { crearEmpresaFila, crearPlanFila, crearRouterFila } from '#tests/core/fabricas'
import { consultaBuscarComoDueno } from '#core/directorio/dueno'
import { normalizarTelefono } from '#core/telefonos'

/**
 * Rendimiento de la búsqueda del directorio (`buscarComoDueno`): con 10 000 clientes y sus servicios en dos
 * empresas, `EXPLAIN` de la consulta real por nombre (trigramas), por código y por teléfono no recorre
 * `core.clientes` ni `core.servicios` entera (sin `Seq Scan`), también con el recorte por empresa. Todo
 * dentro de una transacción que se deshace: no deja filas para las otras pruebas.
 */

interface Nodo {
    'Node Type': string
    'Relation Name'?: string
    'Index Name'?: string
    Plans?: Nodo[]
}

function recorrer(nodo: Nodo, salida: Nodo[] = []): Nodo[] {
    salida.push(nodo)
    for (const hijo of nodo.Plans ?? []) recorrer(hijo, salida)
    return salida
}

test.group('Directorio · rendimiento de la búsqueda (EXPLAIN con 10 000 clientes)', (group) => {
    group.teardown(async () => {
        await soloEmpresaPrincipal()
    })

    test('nombre, código y teléfono usan índices; el recorte por empresa también', async ({ assert }) => {
        const empresa2 = await crearEmpresaFila()
        const routerId = await crearRouterFila()
        const planId = await crearPlanFila()
        const trx = await db.transaction()
        try {
            await trx.rawQuery(
                `INSERT INTO core.clientes (nombre, tipo, telefono, movil, tipo_documento_fiscal)
                 SELECT 'Rendimiento ' || g || ' ' || md5(g::text), 'persona',
                        '5' || lpad(g::text, 7, '0'), '+502 4' || lpad(g::text, 7, '0'), 'cf'
                   FROM generate_series(1, 10000) AS g`,
            )
            // un servicio por cliente, la mitad en cada empresa (el 10 % sin servicio)
            await trx.rawQuery(
                `INSERT INTO core.servicios (cliente_id, router_id, plan_id, user_ppp, pass_ppp, empresa_id, estado)
                 SELECT c.id, ?, ?, 'rend_' || c.id, 'cifrada',
                        CASE WHEN c.id % 2 = 0 THEN 1 ELSE ? END, 'activo'
                   FROM core.clientes c
                  WHERE c.nombre LIKE 'Rendimiento %' AND c.id % 10 <> 0`,
                [routerId, planId, empresa2],
            )
            await trx.rawQuery('ANALYZE core.clientes')
            await trx.rawQuery('ANALYZE core.servicios')
            const muestra = (await trx
                .from('core.clientes')
                .whereRaw(`nombre LIKE 'Rendimiento 4321 %'`)
                .select('codigo', 'movil')
                .firstOrFail()) as { codigo: string; movil: string }

            const casos: Array<{ caso: string; q: string; indices: string[] }> = [
                {
                    caso: 'nombre',
                    q: 'rendimiento 4321',
                    indices: ['clientes_nombre_busqueda_trgm', 'clientes_codigo_mayusculas'],
                },
                { caso: 'código', q: muestra.codigo.toLowerCase(), indices: ['clientes_codigo_mayusculas'] },
                {
                    caso: 'teléfono',
                    q: muestra.movil,
                    indices: ['clientes_telefono_clave', 'clientes_movil_clave'],
                },
            ]
            for (const empresas of [[1], [1, empresa2]]) {
                for (const { caso, q, indices } of casos) {
                    const consulta = consultaBuscarComoDueno(q, normalizarTelefono(q), empresas, 20)
                    const r = await trx.rawQuery(`EXPLAIN (FORMAT JSON) ${consulta.sql}`, consulta.valores)
                    const plan = (r.rows[0]['QUERY PLAN'] as Array<{ Plan: Nodo }>)[0]!.Plan
                    const nodos = recorrer(plan)
                    const secuenciales = nodos
                        .filter((n) => n['Node Type'] === 'Seq Scan')
                        .map((n) => n['Relation Name'])
                    assert.notInclude(secuenciales, 'clientes', `${caso} recorre core.clientes`)
                    assert.notInclude(secuenciales, 'servicios', `${caso} recorre core.servicios`)
                    const usados = nodos.map((n) => n['Index Name'] ?? '').filter(Boolean)
                    for (const indice of indices) assert.include(usados, indice, `${caso} sin ${indice}`)
                    assert.isTrue(
                        usados.some((u) => u.startsWith('servicios_cliente')),
                        `${caso}: el recorte por empresa no usa servicios_cliente*`,
                    )
                }
            }
            // y la consulta devuelve lo esperado (un cliente sin servicios sale en cada empresa consultada)
            const consulta = consultaBuscarComoDueno(muestra.codigo, null, [1, empresa2], 20)
            const resultado = await trx.rawQuery(consulta.sql, consulta.valores)
            const filas = resultado.rows as Array<{ codigo: string }>
            assert.isAbove(filas.length, 0)
            assert.deepEqual([...new Set(filas.map((f) => f.codigo))], [muestra.codigo])
        } finally {
            await trx.rollback()
        }
    })
})
