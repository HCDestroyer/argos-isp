import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila } from '#tests/core/fabricas'
import RegistrarPago from '#billing/actions/registrar_pago'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CrearCaja from '#ledger/actions/crear_caja'
import EditarCaja from '#ledger/actions/editar_caja'
import SolicitarCertificacion from '#fiscal/actions/solicitar_certificacion'
import { avisosPorCertificar } from '#fiscal/fel/cola'
import { resumenTurnoAbierto } from '#ledger/resumen_turno'
import { listarCajas } from '#ledger/cajas'
import { reportePorCertificar } from '#billing/por_certificar'
import { errorDe, sacarDeLaColaFel, type Empresas } from '#tests/contabilidad/ayudas_contabilidad'
import {
    IVA_POR_CERTIFICAR,
    cola,
    configurarModo,
    datosNit,
    dtesDe,
    empresasFel,
    eventosDe,
    saldo,
    servicioFel,
} from '#tests/fiscal/ayudas_fel'
import type { CertificacionCaja } from '#billing/certificacion_caja'
import type { ContextoAccion } from '#shared/contexto'

/**
 * Certificación opcional al cobrar, fases C1 y C3 (`contratos/certificacion-en-caja.md`, aprobado por
 * el PM el 16 dic 2026): una prueba por celda de la tabla del §1, el caso «omitida y luego
 * certificada», la idempotencia del cobro, el cuadre con 2.1.11, el cierre de caja y el lote.
 */

async function libroCuadra(
    assert: { equal: (a: unknown, b: unknown, m?: string) => void },
    empresaId: number,
) {
    const fila = await db
        .from('ledger.movimientos as m')
        .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
        .where('a.empresa_id', empresaId)
        .select(
            db.raw('coalesce(sum(m.debe), 0)::text as debe'),
            db.raw('coalesce(sum(m.haber), 0)::text as haber'),
        )
        .firstOrFail()
    assert.equal(fila.debe, fila.haber, `Debe = Haber en la empresa ${empresaId}`)
}

/** Caja de cobros con factura de la empresa B con el ajuste dado, con su turno abierto. */
async function cajaCon(
    e: Empresas,
    certificacion: CertificacionCaja,
    certificarPorDefecto?: boolean,
    empresaId = e.B,
) {
    const caja = await new CrearCaja().execute(
        {
            nombre: unico(`Caja ${certificacion}`),
            empresa_id: empresaId,
            certificacion,
            ...(certificarPorDefecto === undefined ? {} : { certificar_por_defecto: certificarPorDefecto }),
        },
        e.ctx,
    )
    await new AbrirCaja().execute({ caja_id: caja.id }, e.ctx)
    return caja
}

/** Aviso de 112.00 (12.00 de IVA) de un cliente con NIT en la empresa B. */
async function aviso(e: Empresas, empresaId = e.B) {
    const s = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()), empresaId)
    return { clienteId: s.clienteId, facturaId: s.facturas[0]!.id }
}

async function cobrar(
    e: Empresas,
    datos: {
        clienteId: number
        cajaId: number
        certificar?: boolean
        motivo?: 'no_la_pidio' | 'certificar_luego' | 'falta_nit'
    },
    ctx: ContextoAccion = e.ctx,
    empresaId = e.B,
) {
    return new RegistrarPago().execute(
        {
            cliente_id: datos.clienteId,
            metodo: 'caja',
            monto: '112.00',
            caja_id: datos.cajaId,
            empresa_id: empresaId,
            ...(datos.certificar === undefined ? {} : { certificar: datos.certificar }),
            ...(datos.motivo ? { motivo_no_certificar: datos.motivo } : {}),
        },
        ctx,
    )
}

async function decision(pagoId: number) {
    return (await db.from('billing.pagos_certificacion').where('pago_id', pagoId).firstOrFail()) as {
        caja_id: number | null
        certificacion: string
        motivo: string | null
        eligio_operador: boolean
    }
}

async function certificacionDelEvento(pagoId: number) {
    const [evento] = await eventosDe('pago.registrado', 'pago_id', pagoId)
    return evento!.payload.certificacion
}

async function estadoDte(facturaId: number) {
    const dtes = await dtesDe('factura', facturaId)
    return dtes.at(-1)?.estado ?? null
}

/** Cajero con un rol a la medida que le suma `pagos.elegir_certificacion` (sin `fel.certificar`). */
async function cajeroQueElige() {
    const { usuario, token } = await usuarioConRoles(['cajero'])
    const [rol] = (await db
        .table('core.roles')
        .insert({ nombre: unico('rol-elige'), descripcion: 'cajero que elige' })
        .returning('id')) as Array<{ id: number }>
    const permiso = (await db
        .from('core.permisos')
        .where('nombre', 'pagos.elegir_certificacion')
        .select('id')
        .firstOrFail()) as { id: number }
    await db.table('core.roles_permisos').insert({ role_id: rol!.id, permiso_id: permiso.id })
    await db.table('core.usuarios_roles').insert({ usuario_id: usuario.id, role_id: rol!.id })
    return { ctx: contextoPrueba(usuario.id), token, usuarioId: usuario.id }
}

/** Usuario cajero (sin `pagos.elegir_certificacion`) y su contexto. */
async function cajero() {
    const { usuario, token } = await usuarioConRoles(['cajero'])
    return { ctx: contextoPrueba(usuario.id), token }
}

test.group('Certificación al cobrar · ajuste de la caja (§1)', (group) => {
    group.each.teardown(async () => {
        await sacarDeLaColaFel()
        await soloEmpresaPrincipal()
    })

    test('de fábrica la caja es automática; con FEL opcional acepta las tres y completa el interruptor', async ({
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const cajasB = await listarCajas(undefined, [e.B])
        const [fabrica] = cajasB.filter((c) => c.id === e.cajas.get(e.B))
        assert.include(fabrica, {
            certificacion: 'automatica',
            certificar_por_defecto: null,
            fel_modo: 'opcional',
        })

        const elige = await cajaCon(e, 'elige_operador')
        assert.include(elige, { certificacion: 'elige_operador', certificar_por_defecto: true })
        const apagado = await cajaCon(e, 'elige_operador', false)
        assert.include(apagado, { certificacion: 'elige_operador', certificar_por_defecto: false })
        const despues = await cajaCon(e, 'manual')
        assert.include(despues, { certificacion: 'manual', certificar_por_defecto: null })

        // el interruptor es solo de «El cajero elige»
        const mal = await errorDe(
            new CrearCaja().execute(
                {
                    nombre: unico('Caja'),
                    empresa_id: e.B,
                    certificacion: 'manual',
                    certificar_por_defecto: true,
                },
                e.ctx,
            ),
        )
        assert.equal(mal.status, 422)
        assert.deepEqual(mal.reglas, ['solo_elige_operador'])

        // editar: pasar a automática borra el interruptor; el diff y caja.cambiada lo dicen
        const editada = await new EditarCaja().execute(
            { caja_id: apagado.id, version: apagado.version, certificacion: 'automatica' },
            e.ctx,
        )
        assert.include(editada, { certificacion: 'automatica', certificar_por_defecto: null })
        const [cambio] = await eventosDe('caja.cambiada', 'caja_id', apagado.id)
        assert.sameMembers(cambio!.payload.campos as string[], ['certificacion', 'certificar_por_defecto'])
        const diff = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'caja', entidad_id: apagado.id, campo: 'certificacion' })
            .orderBy('id', 'desc')
            .firstOrFail()
        assert.equal(diff.despues, 'automatica')
    })

    test('caja sin factura y caja chica no tienen el ajuste; al pasar a sin factura vuelve a automática', async ({
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const sinFactura = await errorDe(
            new CrearCaja().execute(
                { nombre: unico('Caja'), empresa_id: e.B, fiscal: false, certificacion: 'manual' },
                e.ctx,
            ),
        )
        assert.equal(sinFactura.status, 422)
        assert.deepEqual(sinFactura.reglas, ['caja_sin_factura'])
        const chica = await errorDe(
            new CrearCaja().execute(
                {
                    nombre: unico('Caja chica'),
                    empresa_id: e.B,
                    tipo: 'gastos',
                    cajero_id: e.usuarioId,
                    certificacion: 'elige_operador',
                },
                e.ctx,
            ),
        )
        assert.deepEqual(chica.reglas, ['caja_chica'])

        const caja = await new CrearCaja().execute(
            { nombre: unico('Caja'), empresa_id: e.B, certificacion: 'elige_operador' },
            e.ctx,
        )
        const sinFacturaYa = await new EditarCaja().execute(
            { caja_id: caja.id, version: caja.version, fiscal: false },
            e.ctx,
        )
        assert.include(sinFacturaYa, {
            fiscal: false,
            certificacion: 'automatica',
            certificar_por_defecto: null,
        })
    })

    test('FEL obligatoria: «El cajero elige» y «Después» no se permiten (422 certificacion_incompatible)', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        for (const valor of ['elige_operador', 'manual'] as const) {
            const crear = await errorDe(
                new CrearCaja().execute(
                    { nombre: unico('Caja'), empresa_id: e.B, certificacion: valor },
                    e.ctx,
                ),
            )
            assert.equal(crear.status, 422)
            assert.equal(crear.codigo, 'certificacion_incompatible')
        }
        const cajasB = await listarCajas(undefined, [e.B])
        const caja = cajasB.find((c) => c.id === e.cajas.get(e.B))!
        const editar = await errorDe(
            new EditarCaja().execute(
                { caja_id: caja.id, version: caja.version, certificacion: 'manual' },
                e.ctx,
            ),
        )
        assert.equal(editar.codigo, 'certificacion_incompatible')
        // automática sí
        const ok = await new CrearCaja().execute(
            { nombre: unico('Caja'), empresa_id: e.B, certificacion: 'automatica' },
            e.ctx,
        )
        assert.equal(ok.certificacion, 'automatica')
    })

    test('pasar la empresa a obligatoria con cajas que no certifican siempre: 422 con la lista; tras pasarlas a automática, sí', async ({
        client,
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const elige = await cajaCon(e, 'elige_operador')
        const despues = await cajaCon(e, 'manual')
        const actual = await client
            .get('/api/v1/fel/configuracion')
            .bearerToken(e.token)
            .header('X-Empresa-Id', String(e.B))
        const r = await estado(
            client
                .put('/api/v1/fel/configuracion')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B))
                .json({
                    proveedor: 'falso',
                    ambiente: 'pruebas',
                    modo: 'obligatoria',
                    version: actual.body().version,
                }),
            422,
        )
        assert.isTrue(String(r.body().type).endsWith('certificacion_incompatible'))
        assert.sameDeepMembers(
            r.body().errors.map((x: { caja_id: number; certificacion: string; field: string }) => ({
                caja_id: x.caja_id,
                certificacion: x.certificacion,
                field: x.field,
            })),
            [
                { caja_id: elige.id, certificacion: 'elige_operador', field: 'modo' },
                { caja_id: despues.id, certificacion: 'manual', field: 'modo' },
            ],
        )
        for (const caja of [elige, despues]) {
            await new EditarCaja().execute(
                { caja_id: caja.id, version: caja.version, certificacion: 'automatica' },
                e.ctx,
            )
        }
        const cambiada = await configurarModo(e, e.B, 'obligatoria')
        assert.equal(cambiada.modo, 'obligatoria')
    })
})

test.group('Certificación al cobrar · cobro (§1 y §2)', (group) => {
    group.each.teardown(async () => {
        await sacarDeLaColaFel()
        await soloEmpresaPrincipal()
    })

    test('opcional + automática: certifica como siempre y el evento no cambia', async ({ assert }) => {
        const e = await empresasFel('opcional')
        const a = await aviso(e)
        const pago = await cobrar(e, { clienteId: a.clienteId, cajaId: e.cajas.get(e.B)!, certificar: false })
        await cola(e)
        assert.equal(await estadoDte(a.facturaId), 'certificado')
        assert.isUndefined(await certificacionDelEvento(pago.id))
        assert.include(await decision(pago.id), { certificacion: 'automatica', eligio_operador: false })
        await libroCuadra(assert, e.B)
    })

    test('opcional + El cajero elige (con permiso): no certificar deja la factura pendiente con su motivo; «Certificar ahora» la certifica', async ({
        client,
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const caja = await cajaCon(e, 'elige_operador')
        const a = await aviso(e)
        const pago = await cobrar(e, {
            clienteId: a.clienteId,
            cajaId: caja.id,
            certificar: false,
            motivo: 'certificar_luego',
        })
        assert.equal(await certificacionDelEvento(pago.id), 'omitida')
        assert.include(await decision(pago.id), {
            certificacion: 'omitida',
            motivo: 'certificar_luego',
            eligio_operador: true,
        })
        // la omisión queda en la bitácora con la caja y quién cobró
        const fila = await db
            .from('audit.acciones')
            .where('accion', 'pagos.registrar')
            .where('entidad_id', pago.id)
            .firstOrFail()
        assert.equal(fila.actor_id, e.usuarioId)
        assert.deepEqual(fila.entrada.auditoria.certificacion, [
            {
                pago_id: pago.id,
                caja_id: caja.id,
                certificacion: 'omitida',
                motivo: 'certificar_luego',
                eligio_operador: true,
            },
        ])

        // la cola y el consumidor del pago no la toman
        assert.notInclude(await avisosPorCertificar(500, [a.facturaId]), a.facturaId)
        const automatica = await new SolicitarCertificacion().execute(
            { factura_id: a.facturaId, automatico: true },
            e.ctx,
        )
        assert.equal(automatica.motivo, 'certificacion_omitida')
        await cola(e)
        assert.isNull(await estadoDte(a.facturaId))
        assert.equal(await saldo(e.B, IVA_POR_CERTIFICAR), '-12.00', 'el IVA sigue en 2.1.11')

        // aparece en «Por certificar» con su caja, cajero y motivo
        const porCaja = await estado(
            client.get('/api/v1/fel/pendientes').bearerToken(e.token).header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.equal(porCaja.body().agrupar, 'caja')
        assert.deepInclude(porCaja.body().cajas, {
            caja_id: caja.id,
            caja_nombre: caja.nombre,
            cantidad: 1,
            total: '112.00',
            iva: '12.00',
            mas_antigua: porCaja.body().cajas[0].mas_antigua,
            tramos: [
                { tramo: '0_7', cantidad: 1, total: '112.00', iva: '12.00' },
                { tramo: '8_15', cantidad: 0, total: '0.00', iva: '0.00' },
                { tramo: '16_30', cantidad: 0, total: '0.00', iva: '0.00' },
                { tramo: 'mas_30', cantidad: 0, total: '0.00', iva: '0.00' },
            ],
        })
        assert.include(porCaja.body(), { alerta_dias: 7, plazo_dias: null })
        const porCajero = await reportePorCertificar(e.B, { agrupar: 'cajero' })
        assert.deepInclude(porCajero.cajeros![0], {
            cajero_id: e.usuarioId,
            omitidas: 1,
            motivos: [{ motivo: 'certificar_luego', cantidad: 1 }],
        })
        const porFactura = await reportePorCertificar(e.B, { agrupar: 'factura' })
        assert.include(porFactura.facturas![0], {
            factura_id: a.facturaId,
            pago_id: pago.id,
            certificacion: 'omitida',
            motivo: 'certificar_luego',
            tramo: '0_7',
            en_alerta: false,
            dte_estado: null,
        })
        // ámbar desde 7 días y «mes cerrado» si se cobró en un mes que ya terminó
        const enDiezDias = await reportePorCertificar(e.B, { agrupar: 'factura', hoy: '2099-01-10' })
        assert.include(enDiezDias.facturas![0], { en_alerta: true, mes_cerrado: true, tramo: 'mas_30' })
        assert.deepEqual(porFactura.cuadre, {
            iva_cobrado_sin_certificar: '12.00',
            iva_avisos_sin_pagar: '0.00',
            saldo_2111: '12.00',
            diferencia: '0.00',
        })

        // «Certificar ahora» = POST /facturas/:id/certificar (fel.certificar), sin lógica nueva
        await estado(
            client
                .post(`/api/v1/facturas/${a.facturaId}/certificar`)
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        await cola(e)
        assert.equal(await estadoDte(a.facturaId), 'certificado')
        assert.equal(await saldo(e.B, IVA_POR_CERTIFICAR), '0.00')
        const despues = await reportePorCertificar(e.B, { agrupar: 'factura' })
        assert.lengthOf(despues.facturas!, 0)
        assert.equal(despues.cuadre.diferencia, '0.00')
        await libroCuadra(assert, e.B)
    })

    test('opcional + El cajero elige (con permiso): certificar = solicitada y certifica', async ({
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const caja = await cajaCon(e, 'elige_operador', false)
        const a = await aviso(e)
        const pago = await cobrar(e, {
            clienteId: a.clienteId,
            cajaId: caja.id,
            certificar: true,
            motivo: 'falta_nit',
        })
        assert.equal(await certificacionDelEvento(pago.id), 'solicitada')
        assert.include(await decision(pago.id), { certificacion: 'solicitada', motivo: null })
        await cola(e)
        assert.equal(await estadoDte(a.facturaId), 'certificado')
    })

    test('opcional + El cajero elige sin el permiso: se ignora lo que mande y vale el interruptor de la caja', async ({
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const c = await cajero()
        const encendida = await cajaCon(e, 'elige_operador', true)
        const apagada = await cajaCon(e, 'elige_operador', false)

        const a1 = await aviso(e)
        const p1 = await cobrar(
            e,
            { clienteId: a1.clienteId, cajaId: encendida.id, certificar: false },
            c.ctx,
        )
        assert.equal(await certificacionDelEvento(p1.id), 'automatica')
        assert.include(await decision(p1.id), { certificacion: 'automatica', eligio_operador: false })

        const a2 = await aviso(e)
        const p2 = await cobrar(e, { clienteId: a2.clienteId, cajaId: apagada.id, certificar: true }, c.ctx)
        assert.equal(await certificacionDelEvento(p2.id), 'omitida')
        assert.include(await decision(p2.id), {
            certificacion: 'omitida',
            motivo: null,
            eligio_operador: false,
        })

        await cola(e)
        assert.equal(await estadoDte(a1.facturaId), 'certificado')
        assert.isNull(await estadoDte(a2.facturaId))
        // un cajero no tiene el permiso de fábrica
        const permisos = await db
            .from('core.roles_permisos as rp')
            .join('core.roles as r', 'r.id', 'rp.role_id')
            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
            .where('p.nombre', 'pagos.elegir_certificacion')
            .select('r.nombre')
        assert.sameMembers(
            permisos.map((p: { nombre: string }) => p.nombre),
            ['admin', 'contabilidad'],
        )
    })

    test('«Certificar ahora» con pagos.elegir_certificacion y sin fel.certificar: solo lo que el cobro dejó sin certificar', async ({
        client,
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const c = await cajeroQueElige()
        const caja = await cajaCon(e, 'elige_operador')
        const omitida = await aviso(e)
        const pago = await cobrar(
            e,
            { clienteId: omitida.clienteId, cajaId: caja.id, certificar: false, motivo: 'no_la_pidio' },
            c.ctx,
        )
        assert.include(await decision(pago.id), { certificacion: 'omitida', eligio_operador: true })
        // un aviso sin cobrar (no lo dejó así ningún cobro): sigue pidiendo fel.certificar
        const otro = await aviso(e)
        const r = await estado(
            client
                .post(`/api/v1/facturas/${otro.facturaId}/certificar`)
                .bearerToken(c.token)
                .header('X-Empresa-Id', String(e.B)),
            403,
        )
        assert.match(String(r.body().detail), /fel\.certificar/)
        await estado(
            client
                .post(`/api/v1/facturas/${omitida.facturaId}/certificar`)
                .bearerToken(c.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        await cola(e)
        assert.equal(await estadoDte(omitida.facturaId), 'certificado')
        // sin ninguno de los dos permisos: 403 que nombra ambos
        const sin = await cajero()
        const r2 = await estado(
            client
                .post(`/api/v1/facturas/${omitida.facturaId}/certificar`)
                .bearerToken(sin.token)
                .header('X-Empresa-Id', String(e.B)),
            403,
        )
        assert.match(String(r2.body().detail), /pagos\.elegir_certificacion/)
        await libroCuadra(assert, e.B)
    })

    test('opcional + Después: no certifica (omitida); al pasar la empresa a obligatoria la cola certifica lo pendiente', async ({
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const caja = await cajaCon(e, 'manual')
        const a = await aviso(e)
        const pago = await cobrar(e, { clienteId: a.clienteId, cajaId: caja.id, certificar: true })
        assert.equal(await certificacionDelEvento(pago.id), 'omitida')
        await cola(e)
        assert.isNull(await estadoDte(a.facturaId))

        // «la regla más estricta manda»: con FEL obligatoria lo omitido entra solo a la cola
        const cajasB = await listarCajas(undefined, [e.B])
        const vista = cajasB.find((x) => x.id === caja.id)!
        await new EditarCaja().execute(
            { caja_id: caja.id, version: vista.version, certificacion: 'automatica' },
            e.ctx,
        )
        await configurarModo(e, e.B, 'obligatoria')
        await cola(e)
        assert.equal(await estadoDte(a.facturaId), 'certificado')
        await libroCuadra(assert, e.B)
    })

    test('obligatoria + automática: certifica; desactivada + cualquier caja: sin DTE y sin campo en el evento', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const a = await aviso(e)
        const pago = await cobrar(e, { clienteId: a.clienteId, cajaId: e.cajas.get(e.B)!, certificar: false })
        await cola(e)
        assert.equal(await estadoDte(a.facturaId), 'certificado')
        assert.isUndefined(await certificacionDelEvento(pago.id))

        // empresa C desactivada con una caja «El cajero elige» (el ajuste no tiene efecto)
        await configurarModo(e, e.C, 'desactivada')
        const caja = await cajaCon(e, 'elige_operador', false, e.C)
        const c = await aviso(e, e.C)
        const pagoC = await cobrar(
            e,
            { clienteId: c.clienteId, cajaId: caja.id, certificar: false },
            e.ctx,
            e.C,
        )
        await cola(e)
        assert.isNull(await estadoDte(c.facturaId))
        assert.isUndefined(await certificacionDelEvento(pagoC.id))
        assert.include(await decision(pagoC.id), { certificacion: 'automatica' })
    })

    test('POST /pagos: certificar con Idempotency-Key se registra una vez; con otro método decide la caja_id enviada', async ({
        client,
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const caja = await cajaCon(e, 'elige_operador')
        const a = await aviso(e)
        const clave = unico('idem-cert')
        const cuerpo = {
            cliente_id: a.clienteId,
            metodo: 'caja',
            monto: '112.00',
            caja_id: caja.id,
            empresa_id: e.B,
            certificar: false,
            motivo_no_certificar: 'no_la_pidio',
        }
        const peticion = () =>
            client
                .post('/api/v1/pagos')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B))
                .header('Idempotency-Key', clave)
                .json(cuerpo)
        const r1 = await estado(peticion(), 201)
        const r2 = await estado(peticion(), 201)
        assert.equal(r1.body().id, r2.body().id)
        const filas = await db
            .from('billing.pagos_certificacion as pc')
            .join('billing.pagos as p', 'p.id', 'pc.pago_id')
            .where('p.cliente_id', a.clienteId)
            .select('pc.certificacion', 'pc.motivo')
        assert.deepEqual(filas, [{ certificacion: 'omitida', motivo: 'no_la_pidio' }])
        assert.lengthOf(await eventosDe('pago.registrado', 'pago_id', r1.body().id), 1)

        // motivo fuera de la lista: 422 del validador
        await estado(
            client
                .post('/api/v1/pagos')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B))
                .json({ ...cuerpo, motivo_no_certificar: 'otro' }),
            422,
        )

        // transferencia desde el cobro rápido con caja_id: manda esa caja
        const b = await aviso(e)
        const cuenta = e.cuentas.get(e.B)!
        const transferencia = await new RegistrarPago().execute(
            {
                cliente_id: b.clienteId,
                metodo: 'deposito',
                monto: '112.00',
                referencia: unico('boleta'),
                cuenta_bancaria_id: cuenta,
                caja_id: caja.id,
                empresa_id: e.B,
                certificar: false,
            },
            e.ctx,
        )
        assert.include(await decision(transferencia.id), { certificacion: 'omitida', caja_id: caja.id })
    })
})

test.group('Certificación al cobrar · cierre de caja y lote (C3)', (group) => {
    group.each.teardown(async () => {
        await sacarDeLaColaFel()
        await soloEmpresaPrincipal()
    })

    test('el resumen del turno separa certificadas y sin certificar con su total; el lote certifica lo omitido y el cuadre sigue en cero', async ({
        client,
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const caja = await cajaCon(e, 'elige_operador')
        const a1 = await aviso(e)
        const a2 = await aviso(e)
        await cobrar(e, { clienteId: a1.clienteId, cajaId: caja.id, certificar: true })
        await cobrar(e, { clienteId: a2.clienteId, cajaId: caja.id, certificar: false })
        // otro aviso sin pagar: su IVA también está en 2.1.11
        await aviso(e)
        await cola(e)

        const resumen = await resumenTurnoAbierto(caja.id)
        assert.deepEqual(resumen.facturas, {
            certificadas: { cantidad: 1, monto: '112.00' },
            sin_certificar: { cantidad: 1, monto: '112.00' },
        })
        const { cuadre } = await reportePorCertificar(e.B)
        assert.deepEqual(cuadre, {
            iva_cobrado_sin_certificar: '12.00',
            iva_avisos_sin_pagar: '12.00',
            saldo_2111: '24.00',
            diferencia: '0.00',
        })

        // «Certificar» por caja: POST /fel/lotes con sus facturas
        const pendientes = await reportePorCertificar(e.B, { agrupar: 'factura' })
        const lote = await estado(
            client
                .post('/api/v1/fel/lotes')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B))
                .json({ facturas: pendientes.facturas!.map((f) => f.factura_id) }),
            200,
        )
        assert.lengthOf(lote.body().errores, 0)
        await cola(e)
        assert.equal(await estadoDte(a2.facturaId), 'certificado')
        const tras = await resumenTurnoAbierto(caja.id)
        assert.deepEqual(tras.facturas, {
            certificadas: { cantidad: 2, monto: '224.00' },
            sin_certificar: { cantidad: 0, monto: '0.00' },
        })
        const final = await reportePorCertificar(e.B)
        assert.equal(final.resumen.cantidad, 0)
        assert.include(final.cuadre, {
            iva_cobrado_sin_certificar: '0.00',
            saldo_2111: '12.00',
            diferencia: '0.00',
        })
        await libroCuadra(assert, e.B)
    })

    test('sin fel.ver no se ve el reporte; una caja sin FEL no trae facturas en el resumen', async ({
        client,
        assert,
    }) => {
        const e = await empresasFel('opcional')
        const { token } = await usuarioConRoles(['tecnico'])
        await estado(
            client.get('/api/v1/fel/pendientes').bearerToken(token).header('X-Empresa-Id', String(e.B)),
            403,
        )
        await configurarModo(e, e.C, 'desactivada')
        const resumen = await resumenTurnoAbierto(e.cajas.get(e.C)!)
        assert.isNull(resumen.facturas)
    })
})
