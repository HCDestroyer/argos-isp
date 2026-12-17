import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { errorDe, lineas, prepararEmpresas, servicioEn } from '#tests/contabilidad/ayudas_contabilidad'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import { unicoBdMayusculas } from '#tests/billing/ayudas_billing'
import { crearPlanFila } from '#tests/core/fabricas'
import { periodosHasta } from '#billing/periodos'
import EmitirFactura from '#billing/actions/emitir_factura'
import EmitirCargoUnico from '#billing/actions/emitir_cargo_unico'
import EmitirNotaCredito from '#billing/actions/emitir_nota_credito'
import AsignarCuentasIngreso from '#billing/actions/asignar_cuentas_ingreso'
import CrearConceptoCargo from '#billing/actions/crear_concepto_cargo'
import EditarConceptoCargo from '#billing/actions/editar_concepto_cargo'
import { listarConceptosCargo, verConceptoCargo } from '#billing/cargos_unicos'
import {
    cuentasAsignables,
    listarAdicionalesCuentas,
    listarPlanesCuentas,
    resumenCuentasIngreso,
} from '#billing/cuentas_ingreso'
import CrearCuenta from '#ledger/actions/crear_cuenta'
import DesactivarCuenta from '#ledger/actions/desactivar_cuenta'
import CrearAdicional from '#core/actions/crear_adicional'
import AgregarAdicionalServicio from '#core/actions/agregar_adicional_servicio'

/**
 * Cuentas de ingreso (diseño aprobado por el PM el 16 dic 2026, `contratos/cuentas-ingreso.md`): la
 * de siempre por tipo de cobro y la propia de cada plan (por componente), concepto y adicional, por
 * empresa. Solo aplica a lo que se facture desde ahora: lo ya facturado queda en su cuenta.
 */

const PERIODOS = periodosHasta({ ciclo: 'dia_fijo', dia: 1, prorrateo: true }, '2026-10-01', '2026-12-01')
const OCTUBRE = PERIODOS[0]!
const NOVIEMBRE = PERIODOS[1]!

async function idCuenta(codigo: string): Promise<number> {
    const fila = await db.from('ledger.cuentas').where('codigo', codigo).select('id').firstOrFail()
    return Number(fila.id)
}

async function subcuenta(empresaId: number, ctx: Parameters<CrearCuenta['execute']>[1], nombre?: string) {
    return new CrearCuenta().execute(
        { padre_id: await idCuenta('4.1'), nombre: nombre ?? unico('Ingresos por'), empresa_id: empresaId },
        ctx,
    )
}

async function lineasFactura(facturaId: number) {
    const filas = await db
        .from('billing.facturas_lineas')
        .where('factura_id', facturaId)
        .orderBy('id')
        .select('tipo', 'cuenta_codigo', 'total')
    return filas.map((l) => [l.tipo, l.cuenta_codigo, l.total])
}

async function facturaDe(servicioId: number, periodo: string): Promise<number> {
    const r = await new EmitirFactura().execute(
        { servicio_id: servicioId, periodo: PERIODOS.find((p) => p.periodo === periodo)! },
        contexto!,
    )
    return r.factura_id!
}

/** contexto de la prueba en curso (el de `prepararEmpresas`) */
let contexto: Parameters<EmitirFactura['execute']>[1] | null = null

test.group('Cuentas de ingreso', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('sin asignar nada todo queda igual: la de fábrica, guardada en la línea', async ({ assert }) => {
        const e = await prepararEmpresas()
        contexto = e.ctx
        const s = await servicioEn(e.B, { precio: '112.00', instalacion: '2026-10-01' })
        const resumen = await resumenCuentasIngreso(e.B)
        assert.deepEqual(
            resumen.defectos.map((d) => [
                d.clave,
                d.cuenta.codigo,
                d.de_fabrica,
                d.falta_cuenta_contador,
                d.version,
            ]),
            [
                ['internet', '4.1.01', true, false, 0],
                ['cable', '4.1.01', true, true, 0],
                ['iptv', '4.1.01', true, true, 0],
                ['adicional', '4.1.03', true, false, 0],
                ['concepto', '4.1.03', true, false, 0],
            ],
        )
        assert.isAtLeast(resumen.defectos[0]!.siguen, 1)
        assert.includeMembers(
            resumen.fijas.map((f) => f.clave),
            ['mora', 'promocion_velocidad', 'cargo_no_facturable', 'descuentos'],
        )
        const factura = await facturaDe(s.servicioId, OCTUBRE.periodo)
        assert.deepEqual(await lineasFactura(factura), [['servicio', '4.1.01', '112.00']])
        assert.deepEqual(await lineas('factura', factura), [
            ['1.1.03', '112.00', '0.00'],
            ['4.1.01', '0.00', '100.00'],
            ['2.1.02', '0.00', '12.00'],
        ])
        await afirmarLibroCuadrado(assert)
    })

    test('la cuenta del plan aplica solo a lo nuevo: lo ya facturado y sus notas no cambian; Debe = Haber', async ({
        assert,
    }) => {
        const e = await prepararEmpresas()
        contexto = e.ctx
        const s = await servicioEn(e.B, { precio: '112.00', instalacion: '2026-10-01' })
        const otra = await servicioEn(e.C, { precio: '112.00', instalacion: '2026-10-01' })
        const octubre = await facturaDe(s.servicioId, OCTUBRE.periodo)
        const asientoAntes = await lineas('factura', octubre)
        await afirmarLibroCuadrado(assert)

        const propia = await subcuenta(e.B, e.ctx, 'Ingresos por fibra empresarial')
        const planes = await listarPlanesCuentas(e.B, { limit: 200 })
        const fila = planes.data.find((p) => p.plan_id === s.planId)!
        assert.deepEqual(
            fila.componentes.map((c) => [c.componente, c.cuenta.codigo, c.propia, c.version]),
            [['internet', '4.1.01', false, 0]],
        )
        const r = await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'plan',
                referencias: [{ id: s.planId, version: 0 }],
                cuenta_id: propia.id,
            },
            e.ctx,
        )
        assert.deepEqual(r.cambios, [
            {
                clave: null,
                referencia_id: s.planId,
                componente: 'internet',
                de: null,
                a: propia.codigo,
                version: 1,
            },
        ])
        await afirmarLibroCuadrado(assert)

        // la nueva factura (noviembre) va a la propia; octubre sigue en 4.1.01
        const noviembre = await facturaDe(s.servicioId, NOVIEMBRE.periodo)
        assert.deepEqual(await lineasFactura(noviembre), [['servicio', propia.codigo, '112.00']])
        assert.deepEqual(await lineas('factura', noviembre), [
            ['1.1.03', '112.00', '0.00'],
            [propia.codigo, '0.00', '100.00'],
            ['2.1.02', '0.00', '12.00'],
        ])
        assert.deepEqual(await lineasFactura(octubre), [['servicio', '4.1.01', '112.00']])
        assert.deepEqual(await lineas('factura', octubre), asientoAntes)
        await afirmarLibroCuadrado(assert)

        // la nota de crédito de la factura vieja rebaja la cuenta de su línea (4.1.01), no la nueva
        const nota = await new EmitirNotaCredito().execute(
            { factura_id: octubre, monto: '56.00', motivo: 'Compensación por falla' },
            e.ctx,
        )
        const movNota = await lineas('nota_credito', nota.id)
        assert.isTrue(
            movNota.some(([c, debe]) => c === '4.1.01' && debe === '50.00'),
            JSON.stringify(movNota),
        )
        assert.isFalse(movNota.some(([c]) => c === propia.codigo))

        // la otra empresa no cambia (multiempresa)
        const deC = await facturaDe(otra.servicioId, OCTUBRE.periodo)
        assert.deepEqual(await lineasFactura(deC), [['servicio', '4.1.01', '112.00']])

        // auditoría y evento
        const cambios = await db
            .from('audit.cambios')
            .where('entidad_tipo', 'cuenta_ingreso')
            .whereIn('campo', ['cuenta'])
            .orderBy('id', 'desc')
            .first()
        assert.equal(JSON.parse(JSON.stringify(cambios.despues)), propia.codigo)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'libro.cuentas_ingreso_cambiadas')
            .whereRaw(`(payload->>'empresa_id')::bigint = ?`, [e.B])
            .orderBy('id', 'desc')
            .firstOrFail()
        assert.containSubset(evento.payload, {
            ambito: 'plan',
            referencias: [{ id: s.planId, componente: 'internet', de: null, a: propia.codigo }],
            a: propia.codigo,
        })
        await afirmarLibroCuadrado(assert)
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('solo 4.1 y sus subcuentas de la empresa, activas y no del sistema; componentes y versión', async ({
        assert,
    }) => {
        const e = await prepararEmpresas()
        const planId = await crearPlanFila()
        const asignar = (cuentaId: number | null, version = 0, componente?: 'cable') =>
            new AsignarCuentasIngreso().execute(
                {
                    empresa_id: e.B,
                    ambito: 'plan',
                    referencias: [{ id: planId, version, componente }],
                    cuenta_id: cuentaId,
                },
                e.ctx,
            )
        for (const codigo of ['4.1.02', '4.1.04', '4.1.05', '4.1.06', '4.2.01', '4.3.01', '4.1', '1.1.03']) {
            const error = await errorDe(asignar(await idCuenta(codigo)))
            assert.deepEqual([error.status, error.codigo], [422, 'cuenta_no_permitida'], codigo)
        }
        const deC = await subcuenta(e.C, e.ctx)
        const otra = await errorDe(asignar(deC.id))
        assert.deepEqual([otra.status, otra.codigo], [422, 'cuenta_de_otra_empresa'])
        const inactiva = await subcuenta(e.B, e.ctx)
        await new DesactivarCuenta().execute({ cuenta_id: inactiva.id }, e.ctx)
        const error = await errorDe(asignar(inactiva.id))
        assert.deepEqual([error.status, error.codigo], [422, 'cuenta_inactiva'])
        const componente = await errorDe(asignar(await idCuenta('4.1.03'), 0, 'cable'))
        assert.deepEqual([componente.status, componente.codigo], [422, 'componente_inexistente'])

        // la de fábrica 4.1.03 sí se puede elegir; versión vieja → 409 y no guarda
        await asignar(await idCuenta('4.1.03'))
        const conflicto = await errorDe(asignar(null, 0))
        assert.deepEqual([conflicto.status, conflicto.codigo], [409, 'conflicto_version'])
        await asignar(null, 1)

        // el selector solo ofrece las permitidas de la empresa
        const permitidas = await cuentasAsignables(e.B, null)
        const selector = permitidas.map((c) => c.codigo)
        assert.include(selector, '4.1.01')
        assert.include(selector, '4.1.03')
        for (const codigo of [
            '4.1.02',
            '4.1.04',
            '4.1.05',
            '4.1.06',
            '4.2.01',
            '4.3.01',
            deC.codigo,
            inactiva.codigo,
        ]) {
            assert.notInclude(selector, codigo)
        }
    })

    test('combo: una cuenta por componente; varios planes a la vez y «Deshacer»', async ({ assert }) => {
        const e = await prepararEmpresas()
        const combo = await crearPlanFila({
            tipo_servicio: 'mixto',
            componentes: ['internet', 'cable'],
            precio: '250.00',
            precio_cable: '100.00',
        })
        const otro = await crearPlanFila()
        const tv = await subcuenta(e.B, e.ctx, 'Ingresos por cable (empresa)')
        await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'plan',
                referencias: [{ id: combo, componente: 'cable', version: 0 }],
                cuenta_id: tv.id,
            },
            e.ctx,
        )
        const planesDeB = (filtros: { propia?: boolean }) =>
            listarPlanesCuentas(e.B, { ...filtros, limit: 200 }).then((r) => r.data)
        const planDeB = (filtros: { propia?: boolean }) =>
            planesDeB(filtros).then((planes) => planes.find((p) => p.plan_id === combo)!)
        let fila = await planDeB({})
        assert.deepEqual(
            fila.componentes.map((c) => [c.componente, c.cuenta.codigo, c.propia]),
            [
                ['internet', '4.1.01', false],
                ['cable', tv.codigo, true],
            ],
        )

        // varios a la vez: internet del combo y el otro plan
        const varios = await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'plan',
                referencias: [
                    { id: combo, componente: 'internet', version: 0 },
                    { id: otro, version: 0 },
                ],
                cuenta_id: tv.id,
            },
            e.ctx,
        )
        assert.lengthOf(varios.cambios, 2)
        // «Deshacer»: vuelve a la de siempre con la versión nueva de cada uno
        await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'plan',
                referencias: varios.cambios.map((c) => ({
                    id: c.referencia_id!,
                    componente: c.componente,
                    version: c.version,
                })),
                cuenta_id: null,
            },
            e.ctx,
        )
        fila = await planDeB({ propia: true })
        assert.deepEqual(
            fila.componentes.map((c) => [c.componente, c.propia, c.version]),
            [
                ['internet', false, 2],
                ['cable', true, 1],
            ],
        )
        const conPropia = await planesDeB({ propia: true })
        assert.notInclude(
            conPropia.map((p) => p.plan_id),
            otro,
        )
    })

    test('la de siempre de conceptos y adicionales; el concepto en 4.1.03 sigue la de siempre', async ({
        assert,
    }) => {
        const e = await prepararEmpresas()
        contexto = e.ctx
        const s = await servicioEn(e.B, { precio: '112.00', instalacion: '2026-10-01' })
        const servicios = await subcuenta(e.B, e.ctx, 'Ingresos por servicios técnicos')
        const extras = await subcuenta(e.B, e.ctx, 'Ingresos por adicionales')
        const resumen = await resumenCuentasIngreso(e.B)
        const versionConcepto = resumen.defectos.find((d) => d.clave === 'concepto')!.version
        await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'defecto',
                clave: 'concepto',
                version: versionConcepto,
                cuenta_id: servicios.id,
            },
            e.ctx,
        )
        const conceptos = await listarConceptosCargo({}, [e.B])
        const visita = conceptos.find((k) => k.nombre === 'Visita técnica')!
        assert.deepEqual([visita.cuenta_codigo, visita.cuenta_propia], [servicios.codigo, false])
        const cargo = await new EmitirCargoUnico().execute(
            { servicio_id: s.servicioId, lineas: [{ concepto_id: visita.id, precio_unitario: '56.00' }] },
            e.ctx,
        )
        assert.deepEqual(await lineasFactura(Number(cargo.id)), [['otro', servicios.codigo, '56.00']])

        // un formulario que devuelve la cuenta que leyó no vuelve propia al concepto
        const editado = await new EditarConceptoCargo().execute(
            {
                id: visita.id,
                version: visita.version,
                cuenta_codigo: servicios.codigo,
                gravable: true,
                puede_asignar_cuenta: false,
            },
            e.ctx,
        )
        assert.isFalse(editado.cuenta_propia)
        // cambiarla sin libro.asignar_cuentas: 403
        const sinPermiso = await errorDe(
            new EditarConceptoCargo().execute(
                {
                    id: visita.id,
                    version: editado.version,
                    cuenta_codigo: '4.1.01',
                    puede_asignar_cuenta: false,
                },
                e.ctx,
            ),
        )
        assert.equal(sinPermiso.status, 403)
        const creado = await new CrearConceptoCargo().execute(
            { empresa_id: e.B, nombre: unico('Traslado'), cuenta_codigo: servicios.codigo },
            e.ctx,
        )
        const releido = await verConceptoCargo(creado.id)
        assert.isFalse(releido.cuenta_propia)

        // adicional: la propia gana a la de siempre
        const iptv = await new CrearAdicional().execute(
            { empresa_id: e.B, codigo: await unicoBdMayusculas('IPTV'), nombre: 'Usuario de IPTV' },
            e.ctx,
        )
        const asignacion = await new AgregarAdicionalServicio().execute(
            {
                servicio_id: s.servicioId,
                adicional_id: iptv.id,
                modalidad: 'cobrado',
                precio: '33.60',
            } as never,
            e.ctx,
        )
        await db.rawQuery(
            `UPDATE core.servicios_adicionales SET cobrado_desde = (?::date)::timestamp AT TIME ZONE 'America/Guatemala' WHERE id = ?`,
            [OCTUBRE.periodo, asignacion.id],
        )
        await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'adicional',
                referencias: [{ id: iptv.id, version: 0 }],
                cuenta_id: extras.id,
            },
            e.ctx,
        )
        const adicionales = await listarAdicionalesCuentas(e.B, {})
        assert.deepEqual(
            adicionales.data
                .filter((a) => a.adicional_id === iptv.id)
                .map((a) => [a.cuenta.codigo, a.propia]),
            [[extras.codigo, true]],
        )
        const octubre = await facturaDe(s.servicioId, OCTUBRE.periodo)
        assert.deepEqual(await lineasFactura(octubre), [
            ['servicio', '4.1.01', '112.00'],
            ['otro', extras.codigo, '33.60'],
        ])
        assert.deepEqual(await lineas('factura', octubre), [
            ['1.1.03', '145.60', '0.00'],
            ['4.1.01', '0.00', '100.00'],
            [extras.codigo, '0.00', '30.00'],
            ['2.1.02', '0.00', '15.60'],
        ])
        await afirmarLibroCuadrado(assert)
        await afirmarLibro(assert, [e.B])
    })

    test('desactivar una subcuenta asignada: 409 cuenta_asignada con dónde se usa', async ({ assert }) => {
        const e = await prepararEmpresas()
        const planId = await crearPlanFila({ nombre: unico('Fibra') })
        const cuenta = await subcuenta(e.B, e.ctx)
        await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'plan',
                referencias: [{ id: planId, version: 0 }],
                cuenta_id: cuenta.id,
            },
            e.ctx,
        )
        await new AsignarCuentasIngreso().execute(
            { empresa_id: e.B, ambito: 'defecto', clave: 'iptv', version: 0, cuenta_id: cuenta.id },
            e.ctx,
        )
        const error = await errorDe(new DesactivarCuenta().execute({ cuenta_id: cuenta.id }, e.ctx))
        assert.deepEqual([error.status, error.codigo], [409, 'cuenta_asignada'])
        assert.deepEqual(error.reglas, ['cuenta_asignada', 'cuenta_asignada'])
        assert.include(error.detalle, 'Fibra')

        await new AsignarCuentasIngreso().execute(
            { empresa_id: e.B, ambito: 'plan', referencias: [{ id: planId, version: 1 }], cuenta_id: null },
            e.ctx,
        )
        await new AsignarCuentasIngreso().execute(
            { empresa_id: e.B, ambito: 'defecto', clave: 'iptv', version: 1, cuenta_id: null },
            e.ctx,
        )
        const inactiva = await new DesactivarCuenta().execute({ cuenta_id: cuenta.id }, e.ctx)
        assert.isFalse(inactiva.activa)
    })

    test('HTTP: libro.ver lee, libro.asignar_cuentas cambia (403 sin él)', async ({ client, assert }) => {
        const e = await prepararEmpresas()
        const planId = await crearPlanFila()
        const lectura = await usuarioConRoles([])
        const [rol] = (await db
            .table('core.roles')
            .insert({ nombre: unico('solo_libro'), descripcion: 'Solo ver el libro' })
            .returning('id')) as Array<{ id: number }>
        await db.rawQuery(
            `INSERT INTO core.roles_permisos (role_id, permiso_id) SELECT ?, id FROM core.permisos WHERE nombre = 'libro.ver'`,
            [rol!.id],
        )
        await db.table('core.usuarios_roles').insert({ usuario_id: lectura.usuario.id, role_id: rol!.id })

        const resumen = await estado(
            client
                .get('/api/v1/libro/cuentas-ingreso')
                .bearerToken(lectura.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.lengthOf(resumen.body().defectos, 5)
        const planes = await estado(
            client
                .get('/api/v1/libro/cuentas-ingreso/planes')
                .bearerToken(lectura.token)
                .header('X-Empresa-Id', String(e.B))
                .qs({ propia: false, limit: 200 }),
            200,
        )
        assert.property(planes.body(), 'nextCursor')
        await estado(
            client
                .post('/api/v1/libro/cuentas-ingreso/asignar')
                .bearerToken(lectura.token)
                .header('X-Empresa-Id', String(e.B))
                .json({ ambito: 'plan', referencias: [{ id: planId, version: 0 }], cuenta_id: null }),
            403,
        )
        const cuenta = await idCuenta('4.1.03')
        const r = await estado(
            client
                .post('/api/v1/libro/cuentas-ingreso/defecto/internet')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B))
                .header('Idempotency-Key', unico('cuentas'))
                .json({ cuenta_id: cuenta, version: 0 }),
            200,
        )
        assert.equal(r.body().cuenta.codigo, '4.1.03')
        await estado(
            client
                .post('/api/v1/libro/cuentas-ingreso/defecto/otra')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B))
                .json({ cuenta_id: null, version: 0 }),
            404,
        )
        const selector = await estado(
            client
                .get('/api/v1/libro/cuentas-ingreso/cuentas')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B))
                .qs({ q: '4.1.0' }),
            200,
        )
        assert.notInclude(
            selector.body().map((c: { codigo: string }) => c.codigo),
            '4.1.02',
        )
        const usos = await estado(
            client
                .get(`/api/v1/libro/cuentas/${cuenta}/usos`)
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.deepEqual(
            usos.body().map((u: { campo?: string; ambito: string; clave: string }) => [u.ambito, u.clave]),
            [['defecto', 'internet']],
        )
    })
})
