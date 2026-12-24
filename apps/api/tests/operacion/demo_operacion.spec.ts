import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { BaseConDatos, EntornoProduccion, cargarOperacionDemo } from '#operacion/demo/operacion'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { soloEmpresaPrincipal } from '#tests/ayudas'
import { sinIntegracionesReales } from '#tests/operacion/integraciones_demo'
import { esCorreoDemo, esTelefonoDemo } from '#notify/destinos_demo'

/**
 * `demo:operacion` en tamaño mínimo (30 clientes, 6 meses): todo por las acciones, con el libro
 * cuadrado, servicios con empresa y estados coherentes, facturas de 6 periodos y auditoría.
 * Corre aislada (`aislar`: empresa propia, nombres, ids externos y redes libres de esta corrida, crons
 * acotados) y al final deja activa solo la empresa principal, como las demás pruebas de multiempresa, para no tocar la
 * empresa principal que usan las demás suites.
 */
test.group('operacion · demo:operacion', (group) => {
    // la base es compartida: lo real que dejaron otras suites (FEL, correo, Iris…) detendría la demo
    group.each.setup(() => sinIntegracionesReales())
    test('carga una operación pequeña por las acciones y la deja cuadrada', async ({ assert }) => {
        const dir = await mkdtemp(join(tmpdir(), 'demo-operacion-'))
        // etiqueta única: nombres, ids externos y redes propios de esta corrida (la base es compartida)
        const etiqueta = `p${Date.now().toString(36)}`
        const antesAuditoria = Number(
            ((await db.from('audit.acciones').max('id as n').first()) as { n: string | null }).n ?? 0,
        )
        let tokenIris: string | null = null
        try {
            const resumen = await cargarOperacionDemo({
                demoIris: true,
                alTokenIris: (token) => {
                    tokenIris = token
                },
                clientes: 30,
                empresas: 1,
                semilla: 4242,
                meses: 6,
                concurrencia: 4,
                forzar: true,
                reanudar: false,
                enviar: false,
                aislar: etiqueta,
                archivoAvance: join(dir, 'avance.json'),
            })
            const empresa = (await db
                .from('core.empresas')
                .where('nombre_comercial', `Conecta Altiplano · ${etiqueta}`)
                .select('id')
                .firstOrFail()) as { id: number }
            const empresaId = Number(empresa.id)

            // el reloj real volvió
            assert.isAtMost(
                Math.abs(new Date().getTime() - performance.timeOrigin - performance.now()),
                60_000,
            )

            // libro: cada asiento cuadra y los invariantes del auditor se cumplen
            assert.isNotEmpty(resumen.libro)
            for (const l of resumen.libro) {
                assert.equal(l.debe, l.haber, `empresa ${l.empresa_id}`)
                assert.equal(l.descuadrados, 0)
            }
            await afirmarLibro(assert, empresaId)

            // servicios de la demo: todos con empresa y en un estado del ciclo de vida
            const servicios = (await db
                .from('core.ids_externos as x')
                .join('core.servicios as s', 's.id', 'x.entidad_id')
                .where({ 'x.sistema': `demo_${etiqueta}`, 'x.entidad_tipo': 'servicio' })
                .select('s.id', 's.empresa_id', 's.estado')) as Array<{
                id: number
                empresa_id: number | null
                estado: string
            }>
            assert.isAbove(servicios.length, 25)
            for (const s of servicios) {
                assert.equal(Number(s.empresa_id), Number(empresaId), `servicio ${s.id}`)
                assert.include(
                    ['pendiente_instalacion', 'activo', 'limitado', 'suspendido', 'retirado'],
                    s.estado,
                )
            }
            const ids = servicios.map((s) => Number(s.id))
            // un pendiente de instalación no factura; un retirado tiene su retiro
            const pendientesFacturados = await db
                .from('billing.facturas')
                .whereIn(
                    'servicio_id',
                    servicios.filter((s) => s.estado === 'pendiente_instalacion').map((s) => Number(s.id)),
                )
                .count('* as n')
                .first()
            assert.equal(Number(pendientesFacturados.n), 0)
            for (const s of servicios.filter((x) => x.estado === 'retirado')) {
                assert.isNotNull(await db.from('core.servicios_retiros').where('servicio_id', s.id).first())
            }
            // un servicio limitado o suspendido debe algo vencido
            for (const s of servicios.filter((x) => x.estado === 'limitado' || x.estado === 'suspendido')) {
                const vencidas = await db
                    .from('billing.facturas')
                    .where('servicio_id', s.id)
                    .where('estado', 'vencida')
                    .count('* as n')
                    .first()
                assert.isAbove(Number(vencidas.n), 0, `servicio ${s.id} ${s.estado} sin facturas vencidas`)
            }

            // facturas de 6 periodos (meses) y cobros
            const meses = (await db
                .from('billing.facturas')
                .whereIn('servicio_id', ids)
                .select(db.raw(`count(DISTINCT to_char(periodo, 'YYYY-MM'))::int as n`))
                .first()) as { n: number }
            assert.equal(meses.n, 6)
            assert.deepEqual(Object.keys(resumen.facturas_por_periodo).length, 6)
            const pagos = await db
                .from('billing.pagos')
                .where('empresa_id', empresaId)
                .count('* as n')
                .first()
            assert.isAbove(Number(pagos.n), 50)
            const turnos = await db
                .from('ledger.cajas_turnos as t')
                .join('ledger.cajas as c', 'c.id', 't.caja_id')
                .where('c.empresa_id', empresaId)
                .whereNotNull('t.cerrado_en')
                .count('* as n')
                .first()
            assert.isAbove(Number(turnos.n), 10)

            // la caja decide la certificación (FEL opcional): «El cajero elige» con el interruptor
            // apagado; el cajero certifica a quien da NIT o CUI y deja sin certificar a CF
            const cajas = (await db
                .from('ledger.cajas')
                .where({ empresa_id: empresaId, tipo: 'cobros' })
                .select('certificacion', 'certificar_por_defecto')) as Array<{
                certificacion: string
                certificar_por_defecto: boolean | null
            }>
            assert.isNotEmpty(cajas)
            for (const c of cajas) {
                assert.deepEqual(c, { certificacion: 'elige_operador', certificar_por_defecto: false })
            }
            const decisiones = (await db
                .from('billing.pagos_certificacion')
                .where('empresa_id', empresaId)
                .groupBy('certificacion', 'eligio_operador')
                .select('certificacion', 'eligio_operador', db.raw('count(*)::int as n'))) as Array<{
                certificacion: string
                eligio_operador: boolean
                n: number
            }>
            const decidio = (c: string) =>
                decisiones.find((x) => x.certificacion === c && x.eligio_operador)?.n ?? 0
            assert.isAbove(decidio('omitida'), 0, 'el cajero deja sin certificar a consumidor final')
            assert.isAbove(decidio('solicitada'), 0, 'el cajero certifica a quien da NIT o CUI')
            const conCertificacion = await db
                .from('audit.outbox')
                .where('evento', 'pago.registrado')
                .whereRaw(`(payload->>'empresa_id')::bigint = ?`, [empresaId])
                .whereRaw(`payload->>'certificacion' = 'omitida'`)
                .count('* as n')
                .first()
            assert.isAbove(Number(conCertificacion.n), 0)
            // transferencias y depósitos los registra el cajero con su caja: ninguno falla
            for (const metodo of ['caja', 'transferencia', 'deposito']) {
                assert.equal(resumen.errores.por_accion[`pagos.registrar (${metodo})`] ?? 0, 0, metodo)
            }

            // auditoría de las acciones de la demo
            const auditadas = (await db
                .from('audit.acciones')
                .where('id', '>', antesAuditoria)
                .where('request_id', 'like', 'demo-operacion-%')
                .where('resultado', 'ok')
                .groupBy('accion')
                .select('accion', db.raw('count(*)::int as n'))) as Array<{ accion: string; n: number }>
            const porAccion = Object.fromEntries(auditadas.map((a) => [a.accion, a.n]))
            for (const accion of [
                'clientes.crear',
                'servicios.crear',
                'facturas.emitir',
                'pagos.registrar',
                'cajas.abrir',
                'cajas.cerrar',
                'routers.crear',
                'planes.crear',
            ]) {
                assert.isAbove(porAccion[accion] ?? 0, 0, `sin auditoría de ${accion}`)
            }
            // los cambios de estado salieron por el outbox
            const eventos = await db
                .from('audit.outbox')
                .where('evento', 'factura.emitida')
                .whereRaw(`(payload->>'empresa_id')::bigint = ?`, [empresaId])
                .count('* as n')
                .first()
            assert.isAbove(Number(eventos.n), 0)

            // demo para Iris: conector listo, el token solo llegó a quien llama, nada se envió
            assert.match(tokenIris ?? '', /^atk_/)
            assert.isNotOk(JSON.stringify(resumen).includes(tokenIris!))
            assert.isNumber(resumen.conector_iris?.token_id)
            assert.equal(resumen.demo_iris?.envios_reales, 'apagados')
            assert.equal(resumen.contadores.notificaciones_enviadas ?? 0, 0)

            // datos de contacto de demostración: nunca de una persona real
            const clientes = (await db
                .from('core.ids_externos as x')
                .join('core.clientes as c', 'c.id', 'x.entidad_id')
                .where({ 'x.sistema': `demo_${etiqueta}`, 'x.entidad_tipo': 'cliente' })
                .select('c.id', 'c.email', 'c.telefono', 'c.movil')) as Array<{
                id: number
                email: string
                telefono: string | null
                movil: string | null
            }>
            assert.isNotEmpty(clientes)
            for (const c of clientes) {
                assert.isTrue(esCorreoDemo(c.email), c.email)
                assert.isTrue(esTelefonoDemo(c.telefono ?? c.movil), `${c.telefono ?? c.movil}`)
            }

            // combos con cable y cable solo, antenas con coordenadas en los inalámbricos
            const planes = (await db
                .from('core.ids_externos as x')
                .join('network.planes as p', 'p.id', 'x.entidad_id')
                .where({ 'x.sistema': `demo_${etiqueta}`, 'x.entidad_tipo': 'plan' })
                .select('p.tipo_servicio')) as Array<{ tipo_servicio: string }>
            assert.includeMembers(
                planes.map((p) => p.tipo_servicio),
                ['internet', 'mixto', 'cable'],
            )
            const antenas = await db
                .from('network.puntos_acceso as a')
                .join('core.ids_externos as x', 'x.entidad_id', 'a.router_id')
                .where({ 'x.sistema': `demo_${etiqueta}`, 'x.entidad_tipo': 'router', 'a.tipo': 'antena' })
                .count('* as n')
                .first()
            assert.isAtLeast(Number(antenas.n), 3)

            // comprobantes de pago: la cola de caja con aprobados, rechazados y pendientes
            assert.isAbove(resumen.contadores.comprobantes ?? 0, 0)
            const estados = (await db
                .from('billing.comprobantes')
                .where('empresa_id', empresaId)
                .groupBy('estado')
                .select('estado')) as Array<{ estado: string }>
            assert.includeMembers(
                estados.map((x) => x.estado),
                ['aprobado', 'rechazado', 'pendiente'],
            )
            for (const accion of Object.keys(resumen.errores.por_accion)) {
                assert.notMatch(
                    accion,
                    /^comprobantes\./,
                    `falló ${accion}: ${resumen.errores.ejemplos.join(' | ')}`,
                )
            }

            // sobre una base con datos se niega sin --forzar
            await assert.rejects(
                () =>
                    cargarOperacionDemo({
                        clientes: 30,
                        empresas: 1,
                        semilla: 4242,
                        meses: 6,
                        concurrencia: 1,
                        forzar: false,
                        reanudar: false,
                        enviar: false,
                        archivoAvance: join(dir, 'otro.json'),
                    }),
                BaseConDatos,
            )
        } finally {
            // los routers inventados (API con hosts inalcanzables) quedan inactivos: lo que reconcilia
            // todos los routers en otras suites (portal_corte) no espera el timeout de cada uno
            await db
                .from('network.routers')
                .whereIn(
                    'id',
                    db
                        .from('core.ids_externos')
                        .where({ sistema: `demo_${etiqueta}`, entidad_tipo: 'router' })
                        .select('entidad_id'),
                )
                .update({ activo: false })
            // como las demás pruebas de multiempresa: la empresa de la demo no queda activa
            await soloEmpresaPrincipal()
            await rm(dir, { recursive: true, force: true })
        }
    }).timeout(600_000)

    test('nunca corre con NODE_ENV=production', async ({ assert }) => {
        const antes = process.env.NODE_ENV
        process.env.NODE_ENV = 'production'
        try {
            await assert.rejects(
                () =>
                    cargarOperacionDemo({
                        clientes: 5,
                        empresas: 1,
                        semilla: 1,
                        meses: 2,
                        concurrencia: 1,
                        forzar: true,
                        reanudar: false,
                        enviar: false,
                    }),
                EntornoProduccion,
            )
        } finally {
            process.env.NODE_ENV = antes
        }
    })
})
