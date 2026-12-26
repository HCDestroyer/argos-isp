import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal } from '#tests/ayudas'
import { crearClienteFila } from '#tests/core/fabricas'
import { cola, datosNit, dtesDe, empresasFel, factura, servicioFel } from '#tests/fiscal/ayudas_fel'
import { errorDe } from '#tests/contabilidad/ayudas_contabilidad'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { controlFelFalso, ProveedorFelFalso } from '#fiscal/fel/falso'
import { procesarColaFel, enParaleloPorGrupo } from '#fiscal/fel/cola'
import CertificarDte, { PrepararEnvioDte, PLAZO_ENVIO_MIN } from '#fiscal/actions/certificar_dte'
import AnularFactura from '#billing/actions/anular_factura'
import { proveedorFel } from '#fiscal/fel/proveedor'

/**
 * Cola FEL sin candado global (rendimiento): la llamada al certificador va sin transacción abierta,
 * varios DTE en paralelo con tope por empresa, y nunca se certifica dos veces: ni con dos workers a
 * la vez ni tras una caída que deja un DTE `enviando`.
 */

/** Hace lenta la certificación del falso (para que dos corridas se crucen de verdad). */
function certificacionLenta(ms: number) {
    const original = ProveedorFelFalso.prototype.certificar
    ProveedorFelFalso.prototype.certificar = async function (this: ProveedorFelFalso, ...args) {
        await new Promise((r) => setTimeout(r, ms))
        return original.apply(this, args)
    }
    return () => {
        ProveedorFelFalso.prototype.certificar = original
    }
}

async function intentos(dteId: number) {
    return (await db
        .from('fiscal.dte_intentos')
        .where('dte_id', dteId)
        .orderBy('id')
        .select('operacion', 'resultado')) as Array<{ operacion: string; resultado: string }>
}

test.group('FEL · envío en paralelo sin certificar dos veces', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('dos workers con el mismo DTE: uno lo envía, el otro lo omite; sin transacción durante la llamada', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const [dte] = await dtesDe('factura', s.facturas[0]!.id)
        const restaurar = certificacionLenta(300)
        let durante: Record<string, any> | undefined
        try {
            const vigia = (async () => {
                await new Promise((r) => setTimeout(r, 150))
                // mientras habla con el certificador el DTE se ve `enviando` y la fila no está bloqueada
                durante = await db.from('fiscal.dte').where('id', dte!.id).forUpdate().noWait().first()
            })()
            const [a, b] = await Promise.all([
                new CertificarDte().execute({ dte_id: Number(dte!.id) }, e.ctx),
                new CertificarDte().execute({ dte_id: Number(dte!.id) }, e.ctx),
                vigia,
            ])
            assert.sameMembers(
                [a.omitido, b.omitido],
                [null, 'en_proceso'],
                'uno certifica y el otro lo encuentra tomado',
            )
        } finally {
            restaurar()
        }
        assert.equal(durante?.estado, 'enviando')
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        const [final] = await dtesDe('factura', s.facturas[0]!.id)
        assert.equal(final!.estado, 'certificado')
        assert.equal(await factura(s.facturas[0]!.id).then((r) => r.estado), 'emitida')
        await afirmarLibro(assert, e.B)
    })

    test('dos corridas de la cola a la vez con varios DTE de la misma empresa: cada uno se certifica una vez', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const facturas: number[] = []
        for (let i = 0; i < 5; i++) {
            const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
            facturas.push(s.facturas[0]!.id)
        }
        const restaurar = certificacionLenta(100)
        try {
            // cuatro envíos a la vez por empresa en cada corrida (en .env.test el tope es 1: el falso
            // responde en el orden de las llamadas y las demás pruebas guían sus respuestas por id)
            const limites = { porGrupo: 4, total: 8 }
            await Promise.all([procesarColaFel(e.ctx, { limites }), procesarColaFel(e.ctx, { limites })])
        } finally {
            restaurar()
        }
        assert.equal(controlFelFalso.llamadas.certificar, facturas.length)
        for (const id of facturas) {
            const dtes = await dtesDe('factura', id)
            assert.lengthOf(dtes, 1)
            assert.equal(dtes[0]!.estado, 'certificado')
            assert.equal(await factura(id).then((r) => r.estado), 'emitida')
        }
        await afirmarLibro(assert, e.B)
    })

    test('caída entre el envío y la respuesta: queda enviando; al vencer el plazo consulta y no reenvía', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const [dte] = await dtesDe('factura', f.id)
        // paso 1 y el envío; el proceso «muere» antes de aplicar la respuesta
        const preparado = await new PrepararEnvioDte().execute({ dte_id: Number(dte!.id) }, e.ctx)
        assert.equal(preparado.tipo, 'enviar')
        if (preparado.tipo !== 'enviar') return
        const { envio, cred } = preparado
        const certificado = await proveedorFel('falso')!.certificar(envio!, cred, 'pruebas')
        assert.equal(certificado.resultado, 'certificado')
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        const [enviando] = await dtesDe('factura', f.id)
        assert.equal(enviando!.estado, 'enviando')
        assert.deepEqual(await intentos(Number(dte!.id)), [
            { operacion: 'certificar', resultado: 'enviando' },
        ])

        // con el plazo vigente nadie lo toca (podría seguir en curso)
        await cola(e)
        assert.equal(await dtesDe('factura', f.id).then((r) => r[0]!.estado), 'enviando')
        assert.equal(controlFelFalso.llamadas.consultar, 0)
        // anular la factura mientras se envía: 409, no deja una factura anulada y certificada
        const anulacion = await errorDe(
            new AnularFactura().execute({ factura_id: f.id, motivo: 'prueba' }, e.ctx),
        )
        assert.equal(anulacion.codigo, 'dte_en_proceso')
        assert.include(anulacion.detalle, 'se está enviando al certificador')

        // vence el plazo: la cola lo retoma, consulta primero y toma el certificado
        await db.rawQuery(
            `UPDATE fiscal.dte SET proximo_intento = now() - make_interval(mins => ?) WHERE id = ?`,
            [PLAZO_ENVIO_MIN, dte!.id],
        )
        await cola(e)
        const [final] = await dtesDe('factura', f.id)
        assert.equal(final!.estado, 'certificado')
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        assert.equal(controlFelFalso.llamadas.consultar, 1)
        assert.deepEqual(await intentos(Number(dte!.id)).then((r) => r.map((i) => i.operacion)), [
            'certificar',
            'consultar',
        ])
        assert.equal(await factura(f.id).then((r) => r.estado), 'emitida')
        await afirmarLibro(assert, e.B)
    })

    test('enParaleloPorGrupo respeta el tope por grupo y el total', async ({ assert }) => {
        const enCurso = new Map<string, number>()
        let total = 0
        let maxTotal = 0
        const maxGrupo = new Map<string, number>()
        const elementos = Array.from({ length: 20 }, (_, i) => ({ grupo: i % 3 === 0 ? 'a' : 'b', i }))
        const hechos: number[] = []
        await enParaleloPorGrupo(
            elementos,
            (x) => x.grupo,
            async (x) => {
                enCurso.set(x.grupo, (enCurso.get(x.grupo) ?? 0) + 1)
                total += 1
                maxTotal = Math.max(maxTotal, total)
                maxGrupo.set(x.grupo, Math.max(maxGrupo.get(x.grupo) ?? 0, enCurso.get(x.grupo)!))
                await new Promise((r) => setTimeout(r, 5))
                enCurso.set(x.grupo, enCurso.get(x.grupo)! - 1)
                total -= 1
                hechos.push(x.i)
                if (x.i === 4) throw new Error('un error no detiene a los demás')
            },
            { porGrupo: 2, total: 3 },
        )
        assert.lengthOf(hechos, 20)
        assert.isAtMost(maxTotal, 3)
        assert.isAtMost(maxGrupo.get('a')!, 2)
        assert.isAtMost(maxGrupo.get('b')!, 2)
    })
})
