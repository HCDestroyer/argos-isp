import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal } from '#tests/ayudas'
import { crearClienteFila, crearEmpresaFila } from '#tests/core/fabricas'
import {
    adelantarReintento,
    cola,
    configurarModo,
    datosNit,
    dtesDe,
    empresasFel,
    factura,
    servicioFel,
} from '#tests/fiscal/ayudas_fel'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { controlFelFalso, ProveedorFelFalso } from '#fiscal/fel/falso'
import { proveedorFel } from '#fiscal/fel/proveedor'
import ActualizarLocalizacion from '#fiscal/actions/actualizar_localizacion'
import GuardarCredencialesFel from '#fiscal/actions/guardar_credenciales_fel'
import {
    AplicarRespuestaDte,
    PLAZO_ENVIO_MIN,
    PrepararEnvioDte,
    RESPUESTAS_SIN_APLICAR_ALERTA,
} from '#fiscal/actions/certificar_dte'

/**
 * Envío FEL retomado (pruebas que pidió la revisión de #538): un DTE que quedó `enviando` (el proceso
 * cayó entre el envío y la respuesta) se retoma al vencer el plazo sin certificar dos veces.
 */

type Empresas = Awaited<ReturnType<typeof empresasFel>>

/** Procesa lo que otras pruebas dejaron en la cola y reinicia el falso. */
async function sinPendientesAjenos(e: Empresas) {
    await cola(e)
    controlFelFalso.reiniciar()
}

function estadoDte(facturaId: number) {
    return dtesDe('factura', facturaId).then((r) => r[0]!)
}

async function vencerPlazo(dteId: number) {
    await db.rawQuery(
        `UPDATE fiscal.dte SET proximo_intento = now() - make_interval(mins => ?) WHERE id = ?`,
        [PLAZO_ENVIO_MIN, dteId],
    )
}

async function intentos(dteId: number) {
    return (await db
        .from('fiscal.dte_intentos')
        .where('dte_id', dteId)
        .orderBy('id')
        .select('operacion', 'resultado')) as Array<{ operacion: string; resultado: string }>
}

function intentosDemo(dteId: number) {
    return intentos(dteId).then((r) => r.filter((i) => i.resultado === 'empresa_demo'))
}

/** Paso 1 y el envío al falso; el proceso «cae» antes del paso 3. Devuelve el DTE y la versión del paso 1. */
async function enviarYCaer(e: Empresas, dteId: number) {
    const p = await new PrepararEnvioDte().execute({ dte_id: dteId }, e.ctx)
    if (p.tipo !== 'enviar') throw new Error(`paso 1 sin envío: ${JSON.stringify(p)}`)
    const respuesta = await proveedorFel('falso')!.certificar(p.envio!, p.cred, 'pruebas')
    return { version: p.version, respuesta }
}

/** El falso se comporta como INFILE (`reenvioIdempotente`) mientras dure. */
function comoInfile() {
    const falso = proveedorFel('falso') as unknown as { reenvioIdempotente?: boolean }
    const antes = falso.reenvioIdempotente
    Object.defineProperty(falso, 'reenvioIdempotente', { value: true, configurable: true, writable: true })
    return () =>
        Object.defineProperty(falso, 'reenvioIdempotente', {
            value: antes,
            configurable: true,
            writable: true,
        })
}

/** Empresa demo con la FEL configurada con el falso. */
async function empresaDemo(e: Empresas): Promise<number> {
    const demo = await crearEmpresaFila({ es_demo: true })
    await new ActualizarLocalizacion().execute({ empresa_id: demo }, e.ctx)
    await configurarModo(e, demo, 'obligatoria')
    await new GuardarCredencialesFel().execute(
        { empresa_id: demo, ambiente: 'pruebas', secreto: { usuario: 'prueba', llave: 'llave-secreta-1' } },
        e.ctx,
    )
    return demo
}

test.group('FEL · envío retomado', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('INFILE (reenvío idempotente) retoma un enviando vencido reenviando con el mismo identificador, sin consultar', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        await sinPendientesAjenos(e)
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const dte = await estadoDte(f.id)
        const { respuesta } = await enviarYCaer(e, Number(dte.id))
        assert.equal(respuesta.resultado, 'certificado')
        await vencerPlazo(Number(dte.id))
        const restaurar = comoInfile()
        try {
            await cola(e)
        } finally {
            restaurar()
        }
        const final = await estadoDte(f.id)
        assert.equal(final.estado, 'certificado')
        // el reenvío devolvió la misma autorización (un solo documento en la SAT)
        assert.equal(
            final.autorizacion,
            respuesta.resultado === 'certificado' ? respuesta.autorizacion : null,
        )
        assert.equal(controlFelFalso.llamadas.consultar, 0)
        assert.equal(controlFelFalso.llamadas.certificar, 2)
        assert.equal(controlFelFalso.registros.size, 1)
        assert.lengthOf(await dtesDe('factura', f.id), 1)
        await afirmarLibro(assert, e.B)
    })

    test('una respuesta tardía con otra version devuelve retomado y no pisa nada', async ({ assert }) => {
        const e = await empresasFel('obligatoria')
        await sinPendientesAjenos(e)
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const dte = await estadoDte(f.id)
        const { version } = await enviarYCaer(e, Number(dte.id))
        await vencerPlazo(Number(dte.id))
        // la cola lo retoma y lo certifica (consulta primero)
        await cola(e)
        const certificado = await estadoDte(f.id)
        assert.equal(certificado.estado, 'certificado')
        // llega tarde la respuesta del envío viejo, con un rechazo
        const tardia = await new AplicarRespuestaDte({
            resultado: 'rechazado',
            errores: ['respuesta tardía'],
            respuesta: {},
        }).execute({ dte_id: Number(dte.id), version }, e.ctx)
        assert.equal(tardia.omitido, 'retomado')
        const despues = await estadoDte(f.id)
        assert.equal(despues.estado, 'certificado')
        assert.equal(despues.version, certificado.version)
        assert.equal(despues.autorizacion, certificado.autorizacion)
        await afirmarLibro(assert, e.B)
    })

    test('error temporal al retomar (la consulta falla) y la corrida siguiente lo concilia', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        await sinPendientesAjenos(e)
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const dte = await estadoDte(f.id)
        await enviarYCaer(e, Number(dte.id))
        await vencerPlazo(Number(dte.id))
        const original = ProveedorFelFalso.prototype.consultar
        ProveedorFelFalso.prototype.consultar = async function () {
            controlFelFalso.llamadas.consultar += 1
            throw new Error('tiempo agotado consultando (simulado)')
        }
        try {
            await cola(e)
        } finally {
            ProveedorFelFalso.prototype.consultar = original
        }
        const conError = await estadoDte(f.id)
        assert.containSubset(conError, { estado: 'error_temporal', intentos: 1 })
        assert.include(conError.ultimo_error, 'consulta:')
        // la siguiente corrida antes de la espera no hace nada; vencida, consulta y lo toma
        await cola(e)
        assert.equal(controlFelFalso.llamadas.consultar, 1)
        await adelantarReintento(Number(dte.id))
        await cola(e)
        assert.equal(await estadoDte(f.id).then((d) => d.estado), 'certificado')
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        assert.equal(controlFelFalso.llamadas.consultar, 2)
        await afirmarLibro(assert, e.B)
    })

    test('paso 3 que falla: el DTE queda enviando, se retoma y tras varias respuestas sin aplicar alerta', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        await sinPendientesAjenos(e)
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const dte = await estadoDte(f.id)
        const prototipo = AplicarRespuestaDte.prototype as unknown as { handle: () => Promise<unknown> }
        const original = prototipo.handle
        prototipo.handle = async () => {
            throw new Error('falla al aplicar (simulada)')
        }
        try {
            for (let corrida = 1; corrida <= RESPUESTAS_SIN_APLICAR_ALERTA; corrida++) {
                const r = await cola(e)
                assert.equal(r.errores, 1)
                const enviando = await estadoDte(f.id)
                assert.equal(enviando.estado, 'enviando')
                if (corrida < RESPUESTAS_SIN_APLICAR_ALERTA) {
                    assert.notInclude(enviando.ultimo_error ?? '', 'respuesta_sin_aplicar')
                }
                await vencerPlazo(Number(dte.id))
            }
        } finally {
            prototipo.handle = original
        }
        const alertado = await estadoDte(f.id)
        assert.include(alertado.ultimo_error, 'respuesta_sin_aplicar (3 respuestas del certificador)')
        // una sola certificación; las demás corridas consultaron
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        assert.equal(controlFelFalso.llamadas.consultar, RESPUESTAS_SIN_APLICAR_ALERTA - 1)
        // arreglada la causa, la corrida siguiente lo aplica
        await cola(e)
        const final = await estadoDte(f.id)
        assert.equal(final.estado, 'certificado')
        assert.isNull(final.ultimo_error)
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        assert.equal(await factura(f.id).then((r) => r.estado), 'emitida')
        await afirmarLibro(assert, e.B)
    })

    test('empresa demo: el falso por el camino paralelo y por el retomado, aunque el DTE diga INFILE', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        await sinPendientesAjenos(e)
        const demo = await empresaDemo(e)
        const enDemo = () =>
            servicioFel(e, 'emitir', '150.00', undefined, demo).then((s) => s.facturas[0]!.id)
        const paralelas = [await enDemo(), await enDemo(), await enDemo()]
        const retomada = await enDemo()
        // alguien los dejó con INFILE: igual van al falso
        const ids = await db
            .from('fiscal.dte')
            .whereIn('documento_id', [...paralelas, retomada])
            .where('documento_tipo', 'factura')
            .update({ proveedor: 'infile' })
            .returning('id')
        assert.lengthOf(ids, 4)

        // el retomado: paso 1 (decide el falso) y cae tras enviar
        const dteRetomado = await estadoDte(retomada)
        await enviarYCaer(e, Number(dteRetomado.id))
        await vencerPlazo(Number(dteRetomado.id))

        const limites = { porGrupo: 4, total: 8 }
        const { procesarColaFel } = await import('#fiscal/fel/cola')
        await procesarColaFel(e.ctx, { limites })
        for (const id of [...paralelas, retomada]) {
            const d = await estadoDte(id)
            assert.equal(d.estado, 'certificado')
            const demoIntentos = await intentosDemo(Number(d.id))
            assert.isAtLeast(demoIntentos.length, 1)
        }
        // los tres paralelos certificados una vez y el retomado consultado (no reenviado)
        assert.equal(controlFelFalso.llamadas.certificar, 4)
        assert.equal(controlFelFalso.llamadas.consultar, 1)
        assert.lengthOf(await intentosDemo(Number(dteRetomado.id)), 2)
        await afirmarLibro(assert, demo)
    })
})
