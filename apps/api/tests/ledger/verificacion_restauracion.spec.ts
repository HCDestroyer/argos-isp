import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal } from '#tests/ayudas'
import { prepararEmpresas } from '#tests/contabilidad/ayudas_contabilidad'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'
import SellarAsientos from '#ledger/actions/sellar_asientos'
import { CUENTAS } from '#ledger/plan_cuentas'
import { informeConsistenciaMarkdown, verificarConsistenciaLibro } from '#ledger/verificacion_restauracion'

/**
 * R4 (`contratos/respaldos-y-migracion.md`): `contabilidad:verificar` revisa el libro después de
 * restaurar un respaldo. Un libro armado con las acciones cuadra; una alteración hecha por fuera de la
 * aplicación (como dueño de las tablas) se reporta y el comando sale con 1.
 */

async function alterarAsientoComoDueno(id: number) {
    const trx = await db.transaction()
    await trx.rawQuery('ALTER TABLE ledger.asientos DISABLE TRIGGER asientos_inmutable')
    await trx.rawQuery(`UPDATE ledger.asientos SET descripcion = 'alterado' WHERE id = ${id}`)
    await trx.rawQuery('ALTER TABLE ledger.asientos ENABLE TRIGGER asientos_inmutable')
    await trx.commit()
}

test.group('ledger · verificación del libro tras restaurar (R4)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('un libro hecho con las acciones cuadra; una alteración por fuera se reporta', async ({
        assert,
    }) => {
        const e = await prepararEmpresas()
        const asiento = await new RegistrarAsiento().execute(
            {
                empresa_id: e.B,
                fecha: '2026-10-02',
                descripcion: 'Ajuste de prueba (R4)',
                origen_tipo: 'ajuste',
                movimientos: [
                    { cuenta: CUENTAS.GASTO_OTROS, debe: '12.00' },
                    { cuenta: CUENTAS.BANCO_PRINCIPAL, haber: '12.00' },
                ],
            },
            e.ctx,
        )
        await new SellarAsientos().execute({ empresa_id: e.B }, e.ctx)

        const bien = await verificarConsistenciaLibro({ empresaId: e.B })
        assert.isTrue(bien.ok, JSON.stringify(bien.reglas.filter((r) => r.resultado === 'anomalia')))
        assert.deepEqual(bien.empresas, [e.B])
        const claves = new Set(bien.reglas.map((r) => r.clave))
        for (const clave of [
            'asientos_cuadrados',
            'libro_cuadrado',
            'auxiliar_clientes',
            'cartera_cuadra',
            'sello_integridad',
        ]) {
            assert.isTrue(claves.has(clave), clave)
        }
        assert.include(informeConsistenciaMarkdown(bien), 'TODO CUADRA')

        await alterarAsientoComoDueno(asiento.id)
        const mal = await verificarConsistenciaLibro({ empresaId: e.B })
        assert.isFalse(mal.ok)
        assert.equal(mal.reglas.find((r) => r.clave === 'sello_integridad')?.resultado, 'anomalia')
        assert.include(informeConsistenciaMarkdown(mal), 'NO ABRIR EL SISTEMA')
    })

    test('comando: escribe el informe y sale con 0 si cuadra', async ({ assert }) => {
        const dir = await mkdtemp(join(tmpdir(), 'r4-verificar-'))
        const escribir = process.stdout.write
        try {
            process.stdout.write = (() => true) as typeof process.stdout.write
            const ace = await app.container.make('ace')
            const e = await prepararEmpresas()
            const salida = await ace.exec('contabilidad:verificar', [
                '--empresa',
                String(e.B),
                '--salida',
                join(dir, 'r.md'),
            ])
            process.stdout.write = escribir
            assert.equal(salida.exitCode, 0)
            assert.include(await readFile(join(dir, 'r.md'), 'utf8'), 'TODO CUADRA')
        } finally {
            process.stdout.write = escribir
            await rm(dir, { recursive: true, force: true })
        }
    })
})
