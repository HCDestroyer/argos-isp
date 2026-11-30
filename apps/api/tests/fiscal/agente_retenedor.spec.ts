import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import RegistrarPago from '#billing/actions/registrar_pago'
import AgregarFrase from '#fiscal/actions/agregar_frase'
import EditarParametro from '#fiscal/actions/editar_parametro'
import MarcarAgenteRetenedor from '#fiscal/actions/marcar_agente_retenedor'
import { frasesObligatoriasFaltantes, traducirErroresCertificador } from '#fiscal/agente_retenedor'
import { frasesVigentes } from '#fiscal/frases'
import { controlFelFalso } from '#fiscal/fel/falso'
import { errorDe } from '#tests/contabilidad/ayudas_contabilidad'
import { cola, dtesDe, empresasFel, eventosDe, servicioFel } from '#tests/fiscal/ayudas_fel'
import { empresaInstalada, esquemas, eventos, exigirCampos } from '#tests/fiscal/ayudas_fiscal'

/**
 * Agente de retención del IVA (caso del PM, 30 nov 2026): la marca por empresa con vigencia y
 * resolución, la frase 2-1 derivada en el DTE sin duplicar la manual, y el rechazo 2615 del
 * certificador traducido a un mensaje claro.
 */

const RECHAZO_2615 =
    'FEL Reglas y Validaciones · FEL-GUI-30 | 2.6.1 | No. 5 | Error - El Tipo de Frase "Agente de Retención del IVA" debe estar presente. (2615)'

const frase21 = <F extends { tipo_frase: number | null; escenario: number | null }>(frases: F[]) =>
    frases.filter((f) => f.tipo_frase === 2 && f.escenario === 1)

/** Veces que el XML lleva la frase tipo 2 escenario 1. */
const vecesFrase21 = (xml: string) =>
    (xml.match(/<dte:Frase CodigoEscenario="1" TipoFrase="2"\/>/g) ?? []).length

test.group('Fiscal · agente de retención del IVA', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('marca con vigencia y resolución por la API: lectura, auditoría, eventos, frase derivada y errores', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['contabilidad'])
        const { empresaId } = await empresaInstalada()
        const h = (r: any) => r.bearerToken(token).header('X-Empresa-Id', String(empresaId))

        const antes = await estado(h(client.get('/api/v1/fiscal/agente-retenedor')), 200)
        assert.containSubset(antes.body(), { activo: false, desde: null, resolucion: null, historial: [] })
        assert.containSubset(antes.body().frase, {
            tipo_frase: 2,
            escenario: 1,
            texto: 'Agente de Retención del IVA',
        })
        assert.sameMembers(antes.body().frase.tipos_dte, ['FACT', 'NCRE', 'NDEB'])

        const marcada = await estado(
            h(client.post('/api/v1/fiscal/agente-retenedor')).json({
                vigente_desde: '2026-04-01',
                resolucion: { numero: 'SAT-DSI-123-2026', fecha: '2026-03-15' },
                motivo: 'Designada por la SAT',
            }),
            201,
        )
        const s = await esquemas()
        exigirCampos(assert, s.AgenteRetenedorMarcado!, marcada.body(), 'AgenteRetenedorMarcado')
        exigirCampos(assert, s.AgenteRetenedorIva!, marcada.body().agente_retenedor_iva, 'AgenteRetenedorIva')
        assert.containSubset(marcada.body(), {
            empresa_id: empresaId,
            activo: true,
            anterior: false,
            vigente_desde: '2026-04-01',
            resolucion: { numero: 'SAT-DSI-123-2026', fecha: '2026-03-15' },
        })
        assert.containSubset(marcada.body().agente_retenedor_iva, {
            activo: true,
            desde: '2026-04-01',
            resolucion: { numero: 'SAT-DSI-123-2026', fecha: '2026-03-15' },
        })
        const derivada = frase21(marcada.body().frases)
        assert.lengthOf(derivada, 1)
        assert.containSubset(derivada[0], { origen: 'designacion', id: null, confirmar_contador: true })

        // la marca es el parámetro agente_retencion_iva (lo leen el calendario y las compras)
        const fila = await db
            .from('fiscal.parametros_valores')
            .where('id', marcada.body().valor_id)
            .firstOrFail()
        assert.containSubset(fila, { clave: 'agente_retencion_iva', valor: true, origen: 'usuario' })
        assert.deepEqual(fila.resolucion, { numero: 'SAT-DSI-123-2026', fecha: '2026-03-15' })

        // auditoría con diff y eventos
        const cambios = await db
            .from('audit.cambios')
            .where('entidad_tipo', 'parametro_fiscal')
            .where('entidad_id', marcada.body().valor_id)
            .orderBy('campo')
            .select('campo')
        assert.deepEqual(
            cambios.map((c) => c.campo),
            ['agente_retenedor_iva', 'resolucion'],
        )
        const accion = await db
            .from('audit.acciones')
            .where('accion', 'fiscal.marcar_agente_retenedor')
            .where('empresa_id', empresaId)
            .firstOrFail()
        assert.equal(accion.resultado, 'ok')
        const config = await eventos('fiscal.config_cambiada', 'empresa_id', empresaId)
        assert.deepInclude(config, { empresa_id: empresaId, campos: ['agente_retenedor_iva', 'frases'] })
        const parametros = await eventos('fiscal.parametros_cambiados', 'empresa_id', empresaId)
        assert.deepInclude(parametros, {
            empresa_id: empresaId,
            claves: ['agente_retencion_iva'],
            vigente_desde: '2026-04-01',
        })

        // lectura: la frase rige desde la vigencia; GET de la localización trae la marca
        const frasesAntes = await estado(h(client.get('/api/v1/fiscal/frases?fecha=2026-03-31')), 200)
        assert.lengthOf(frase21(frasesAntes.body().vigentes), 0)
        const frasesDespues = await estado(h(client.get('/api/v1/fiscal/frases?fecha=2026-05-01')), 200)
        assert.lengthOf(frase21(frasesDespues.body().vigentes), 1)
        const localizacion = await estado(
            h(client.get(`/api/v1/fiscal/empresas/${empresaId}/localizacion`)),
            200,
        )
        exigirCampos(assert, s.LocalizacionEmpresa!, localizacion.body(), 'LocalizacionEmpresa')
        assert.containSubset(localizacion.body().agente_retenedor_iva, { activo: true, desde: '2026-04-01' })
        const enMarzo = await estado(h(client.get('/api/v1/fiscal/agente-retenedor?fecha=2026-03-01')), 200)
        assert.isFalse(enMarzo.body().activo)

        // errores: sin cambio, resolución futura, vigencia duplicada, sin permiso
        const igual = await estado(
            h(client.post('/api/v1/fiscal/agente-retenedor')).json({ vigente_desde: '2026-06-01' }),
            422,
        )
        assert.include(
            igual.body().errors.map((e: { rule: string }) => e.rule),
            'sin_cambio',
        )
        const futura = await estado(
            h(client.post('/api/v1/fiscal/agente-retenedor')).json({
                vigente_desde: '2026-06-01',
                activo: false,
                resolucion: { numero: null, fecha: '2099-01-01' },
            }),
            422,
        )
        assert.include(
            futura.body().errors.map((e: { rule: string }) => e.rule),
            'fecha_futura',
        )
        const duplicada = await estado(
            h(client.post('/api/v1/fiscal/agente-retenedor')).json({
                vigente_desde: '2026-04-01',
                activo: false,
            }),
            409,
        )
        assert.equal(duplicada.body().type, 'urn:argosisp:problema:vigencia_duplicada')
        const lectura = await usuarioConRoles(['lectura'])
        await estado(
            client
                .post('/api/v1/fiscal/agente-retenedor')
                .bearerToken(lectura.token)
                .header('X-Empresa-Id', String(empresaId))
                .json({ vigente_desde: '2026-09-01', activo: false }),
            403,
        )

        // fin de la designación: sin resolución, la frase deja de aplicar desde esa fecha
        const fin = await estado(
            h(client.post('/api/v1/fiscal/agente-retenedor')).json({
                vigente_desde: '2026-09-01',
                activo: false,
            }),
            201,
        )
        assert.containSubset(fin.body(), { activo: false, anterior: true, resolucion: null })
        assert.lengthOf(frase21(fin.body().frases), 0)
        assert.lengthOf(frase21(await frasesVigentes(empresaId, '2026-08-31')), 1)
        const historial = await estado(h(client.get('/api/v1/fiscal/agente-retenedor?fecha=2026-10-01')), 200)
        assert.isFalse(historial.body().activo)
        assert.deepEqual(
            historial
                .body()
                .historial.map((m: { activo: boolean; vigente_desde: string }) => [
                    m.activo,
                    m.vigente_desde,
                ]),
            [
                [true, '2026-04-01'],
                [false, '2026-09-01'],
            ],
        )
    })

    test('editar el parámetro a mano también avisa config_cambiada; la frase manual 2-1 no se duplica', async ({
        assert,
    }) => {
        const ctx = contextoPrueba()
        const { empresaId } = await empresaInstalada()
        // la empresa ya tenía la frase 2-1 a mano (como la resolvió el PM)
        await new AgregarFrase().execute(
            {
                empresa_id: empresaId,
                tipo_frase: 2,
                escenario: 1,
                texto: 'Agente de Retención del IVA',
                tipos_dte: ['FACT', 'NCRE', 'NDEB'],
                vigente_desde: '2026-01-01',
                motivo: 'Rechazo 2615 de INFILE',
            },
            ctx,
        )
        await new EditarParametro().execute(
            {
                empresa_id: empresaId,
                clave: 'agente_retencion_iva',
                valor: true,
                vigente_desde: '2026-02-01',
                motivo: 'Designación SAT',
            },
            ctx,
        )
        const config = await eventos('fiscal.config_cambiada', 'empresa_id', empresaId)
        assert.deepInclude(config, { empresa_id: empresaId, campos: ['agente_retenedor_iva', 'frases'] })
        const vigentes = frase21(await frasesVigentes(empresaId, '2026-03-01'))
        assert.lengthOf(vigentes, 1)
        assert.equal(vigentes[0]!.origen, 'manual')

        // una manual que no cubre todos los tipos no oculta la derivada (el DTE la deduplica)
        const otra = await empresaInstalada()
        await new AgregarFrase().execute(
            {
                empresa_id: otra.empresaId,
                tipo_frase: 2,
                escenario: 1,
                texto: 'Agente de Retención del IVA',
                tipos_dte: ['NCRE'],
                vigente_desde: '2026-01-01',
                motivo: 'Solo notas',
            },
            ctx,
        )
        await new MarcarAgenteRetenedor().execute(
            { empresa_id: otra.empresaId, vigente_desde: '2026-02-01' },
            ctx,
        )
        const ambas = frase21(await frasesVigentes(otra.empresaId, '2026-03-01'))
        assert.sameMembers(
            ambas.map((f) => f.origen),
            ['designacion', 'manual'],
        )
    })

    test('el DTE de la empresa marcada lleva la frase 2-1 una sola vez; la otra empresa no', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        await new MarcarAgenteRetenedor().execute(
            { empresa_id: e.B, vigente_desde: '2026-01-01', resolucion: { numero: 'SAT-1' } },
            e.ctx,
        )
        // además la frase manual (lo que hizo el PM a mano): no se duplica en el XML
        await new AgregarFrase().execute(
            {
                empresa_id: e.B,
                tipo_frase: 2,
                escenario: 1,
                texto: 'Agente de Retención del IVA',
                tipos_dte: ['FACT'],
                vigente_desde: '2026-01-01',
                motivo: 'Rechazo 2615 de INFILE',
            },
            e.ctx,
        )
        const sB = await servicioFel(e, 'pagar')
        const sC = await servicioFel(e, 'pagar', '150.00', undefined, e.C)
        for (const [s, empresaId] of [
            [sB, e.B],
            [sC, e.C],
        ] as const) {
            await new RegistrarPago().execute(
                { cliente_id: s.clienteId, metodo: 'caja', monto: '150.00', empresa_id: empresaId },
                e.ctx,
            )
        }
        await cola(e)
        const [dteB] = await dtesDe('factura', sB.facturas[0]!.id)
        const [dteC] = await dtesDe('factura', sC.facturas[0]!.id)
        assert.containSubset(dteB, { estado: 'certificado', tipo_dte: 'FACT' })
        assert.containSubset(dteC, { estado: 'certificado', tipo_dte: 'FACT' })
        assert.equal(vecesFrase21(dteB!.xml), 1)
        assert.equal(vecesFrase21(dteC!.xml), 0)
        // la del régimen sigue yendo
        assert.include(dteB!.xml, 'TipoFrase="1"')
    })

    test('el rechazo 2615 del certificador se guarda con un mensaje claro; el envío exige la frase', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const errores = controlFelFalso.errores
        controlFelFalso.errores = [RECHAZO_2615]
        try {
            const s = await servicioFel(e, 'pagar')
            await new RegistrarPago().execute(
                { cliente_id: s.clienteId, metodo: 'caja', monto: '150.00', empresa_id: e.B },
                e.ctx,
            )
            controlFelFalso.siguiente = ['rechazado']
            await cola(e)
            const [dte] = await dtesDe('factura', s.facturas[0]!.id)
            assert.containSubset(dte, { estado: 'rechazado', definitivo: true })
            assert.include(dte!.ultimo_error, 'agente de retención del IVA')
            assert.include(dte!.ultimo_error, 'Configuración › Fiscal')
            assert.notInclude(dte!.ultimo_error, 'FEL-GUI-30')
            const [rechazo] = await eventosDe('dte.rechazado', 'dte_id', Number(dte!.id))
            assert.include(String(rechazo!.payload.error), 'Configuración › Fiscal')
            // el texto crudo queda en la bitácora del certificador
            const intento = await db
                .from('fiscal.dte_intentos')
                .where('dte_id', dte!.id)
                .where('resultado', 'rechazado')
                .firstOrFail()
            assert.include(JSON.stringify(intento.respuesta), '2615')
        } finally {
            controlFelFalso.errores = errores
            controlFelFalso.siguiente = []
        }

        // otros errores pasan tal cual
        assert.deepEqual(traducirErroresCertificador(['NIT del receptor inválido']), [
            'NIT del receptor inválido',
        ])

        // validación previa al envío: con la marca, un FACT sin la frase 2-1 no se manda
        await new MarcarAgenteRetenedor().execute({ empresa_id: e.C, vigente_desde: '2026-01-01' }, e.ctx)
        const faltan = await frasesObligatoriasFaltantes(e.C, '2026-11-01', 'FACT', [
            { tipo: 1, escenario: 1 },
        ])
        assert.lengthOf(faltan, 1)
        assert.include(faltan[0]!, 'Configuración › Fiscal')
        assert.deepEqual(
            await frasesObligatoriasFaltantes(e.C, '2026-11-01', 'FACT', [
                { tipo: 1, escenario: 1 },
                { tipo: 2, escenario: 1 },
            ]),
            [],
        )
        assert.deepEqual(await frasesObligatoriasFaltantes(e.C, '2026-11-01', 'FCAM', []), [])
        assert.deepEqual(await frasesObligatoriasFaltantes(e.C, '2025-12-31', 'FACT', []), [])
        assert.deepEqual(await frasesObligatoriasFaltantes(e.B, '2026-11-01', 'FACT', []), [])
        const sinCambio = await errorDe(
            new MarcarAgenteRetenedor().execute({ empresa_id: e.C, vigente_desde: '2026-02-01' }, e.ctx),
        )
        assert.include(sinCambio.reglas, 'sin_cambio')
    })
})
