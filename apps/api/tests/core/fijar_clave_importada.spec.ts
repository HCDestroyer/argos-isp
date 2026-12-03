import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { descifrar } from '#shared/cifrado'
import { Problema } from '#shared/errores'
import { contextoSistema } from '#shared/contexto'
import EditarRouter from '#network/actions/editar_router'
import EditarServicio from '#core/actions/editar_servicio'
import FijarClaveImportada from '#core/actions/fijar_clave_importada'
import { RouterOSFalso } from '#network/routeros/falso'
import { importar } from '#importacion/importador'
import { leerOrigen } from '#importacion/origenes/index'
import { reporteCsv, reporteMarkdown } from '#importacion/reporte_salidas'
import { formatearReporte } from '#importacion/reporte'
import { crearPlantillaFila } from '#tests/billing/ayudas_billing'
import { archivoSintetico } from '#tests/importacion/ayudas_importacion'
import { contextoPrueba, usuarioConRoles } from '#tests/ayudas'

/**
 * `servicios.fijar_clave_importada` (`contratos/importar-otros.md` §5.2, pedido de A6): un servicio
 * importado antes de agregar su router recibe la clave del `/ppp secret` del router, sin Disconnect
 * (`motivo: 'clave_importada'`), con auditoría `***` y sin pisar una clave cambiada a mano.
 */

/** Como el ejemplo de la API pública de SmartISP: base64 de 88 caracteres. */
const CIFRADA = 'Iu8laQXSAMyHQFlzaPnUbpQMvI0T1aflYS5IMYSisoikdXc+B/D0XK51VaNZoDo1jt6l9YPzbHP4hAexuYnnNA=='
const CLAVE_ROUTER = 'clave-real-llave'

async function volcadoConClaveCifrada(): Promise<string> {
    const original = await readFile(await archivoSintetico('smartisp'), 'utf8')
    const cambiado = original.replace("'si.llave', 'clave-si-2'", `'si.llave', '${CIFRADA}'`)
    if (cambiado === original) throw new Error('no se encontró el servicio 2 en el volcado sintético')
    const dir = await mkdtemp(join(tmpdir(), 'argos-clave-importada-'))
    const ruta = join(dir, 'smartisp-cifrada.sql')
    await writeFile(ruta, cambiado)
    return ruta
}

async function servicioImportado(trx: TransactionClientContract, externo: string) {
    return (await trx
        .from('core.servicios as s')
        .join('core.ids_externos as e', (q) =>
            q
                .on('e.entidad_id', 's.id')
                .andOnVal('e.entidad_tipo', 'servicio')
                .andOnVal('e.sistema', 'smartisp'),
        )
        .where('e.externo_id', externo)
        .select('s.id', 's.pass_ppp', 's.router_id', 's.version')
        .first()) as { id: number; pass_ppp: string; router_id: number; version: number }
}

async function codigoDe(promesa: Promise<unknown>): Promise<{ status: number; code: string }> {
    try {
        await promesa
    } catch (error) {
        if (error instanceof Problema) return { status: error.status, code: String(error.code) }
        throw error
    }
    throw new Error('se esperaba un error')
}

test.group('servicios.fijar_clave_importada', (group) => {
    let falso: RouterOSFalso
    let volcado: string

    group.setup(async () => {
        volcado = await volcadoConClaveCifrada()
    })
    group.each.setup(async () => {
        falso = new RouterOSFalso()
        await falso.levantar()
        return () => falso.cerrar()
    })

    /**
     * 1. Se importa sin el router agregado (clave nueva, `--aceptar-claves-nuevas`).
     * 2. El administrador agrega la API del router (el simulado, con el secret).
     * Devuelve el servicio importado y el plantilla para volver a importar.
     */
    async function importadoSinRouter(trx: TransactionClientContract) {
        const fuente = await leerOrigen('smartisp', volcado)
        const plantillaId = await crearPlantillaFila()
        const r1 = await importar(fuente, {
            sistema: 'smartisp',
            dryRun: false,
            trx,
            plantillaId,
            aceptarClavesNuevas: true,
        })
        const nueva = r1.diferencias.claves_nuevas.map((x) => x.servicio_origen)
        const servicio = await servicioImportado(trx, '2')
        const router = (await trx
            .from('network.routers')
            .where('id', servicio.router_id)
            .select('id', 'version')
            .first()) as { id: number; version: number }
        await new EditarRouter().execute(
            {
                id: Number(router.id),
                version: Number(router.version),
                api_url: falso.url,
                api_usuario: falso.usuario,
                api_password: falso.password,
            },
            contextoSistema('consola'),
            { trx },
        )
        falso.tabla('/ppp/secret').push({ '.id': '*A1', name: 'SI.Llave', password: CLAVE_ROUTER })
        return { fuente, plantillaId, servicio, nueva }
    }

    test('servicio importado antes: toma la clave del router, sin Disconnect, con auditoría y evento', async ({
        assert,
    }) => {
        const trx = await db.transaction()
        try {
            const { fuente, plantillaId, servicio, nueva } = await importadoSinRouter(trx)
            assert.include(nueva, '2')
            assert.notEqual(descifrar(servicio.pass_ppp), CLAVE_ROUTER)

            const r2 = await importar(fuente, { sistema: 'smartisp', dryRun: false, trx, plantillaId })
            assert.deepEqual(r2.errores, [])
            assert.deepEqual(r2.diferencias.claves_fijadas, [
                { servicio_origen: '2', servicio_id: Number(servicio.id), router_origen: '1' },
            ])
            assert.deepEqual(r2.diferencias.claves_por_fijar, [])

            const despues = await servicioImportado(trx, '2')
            assert.equal(descifrar(despues.pass_ppp), CLAVE_ROUTER)
            assert.equal(Number(despues.version), Number(servicio.version) + 1)

            // auditoría: la acción con su actor y el diff `***`, nunca el valor
            const accion = (await trx
                .from('audit.acciones')
                .where({ accion: 'servicios.fijar_clave_importada', entidad_id: servicio.id })
                .select('actor_tipo', 'resultado', 'entrada', 'request_id')
                .first()) as { actor_tipo: string; resultado: string; entrada: unknown; request_id: string }
            assert.equal(accion.actor_tipo, 'sistema')
            assert.equal(accion.resultado, 'ok')
            assert.notInclude(JSON.stringify(accion.entrada), CLAVE_ROUTER)
            const cambios = (await trx
                .from('audit.cambios')
                .where({ entidad_tipo: 'servicio', entidad_id: servicio.id, request_id: accion.request_id })
                .select('campo', 'antes', 'despues')) as Array<{
                campo: string
                antes: unknown
                despues: unknown
            }>
            assert.deepEqual(
                cambios.map((c) => [c.campo, c.antes, c.despues]),
                [['pass_ppp', '***', '***']],
            )

            // evento: credenciales con `clave_importada` (coa no desconecta) y ningún Disconnect pedido
            const eventos = (await trx
                .from('audit.outbox')
                .where('request_id', accion.request_id)
                .whereRaw("(payload->>'servicio_id')::bigint = ?", [servicio.id])
                .select('evento', 'payload')) as Array<{ evento: string; payload: Record<string, unknown> }>
            const config = eventos.filter((e) => e.evento === 'servicio.config_cambiada')
            assert.lengthOf(config, 1)
            assert.deepEqual(config[0]!.payload.campos, ['credenciales'])
            assert.equal(config[0]!.payload.motivo, 'clave_importada')
            assert.notInclude(JSON.stringify(config[0]!.payload), CLAVE_ROUTER)
            assert.isFalse(eventos.some((e) => e.evento === 'sesion.desconexion_solicitada'))

            // al router solo se le leyó; ninguna clave en el reporte
            assert.isTrue(falso.peticiones.every((p) => p.metodo === 'GET'))
            const salidas = [
                JSON.stringify(r2),
                reporteMarkdown(r2),
                reporteCsv(r2),
                formatearReporte(r2),
            ].join('\n')
            assert.notInclude(salidas, CLAVE_ROUTER)
            assert.include(formatearReporte(r2), 'Claves del router escritas en servicios ya importados')

            // una tercera corrida no vuelve a escribir: la clave ya es la del router
            const r3 = await importar(fuente, {
                sistema: 'smartisp',
                dryRun: true,
                trx,
                plantillaId,
                fuente: 'x',
            })
            assert.deepEqual(r3.diferencias.claves_fijadas, [])
            assert.deepEqual(r3.diferencias.claves_por_fijar, [])
        } finally {
            await trx.rollback()
        }
    })

    test('409 si la clave se cambió a mano después de importar; el importador no la pisa', async ({
        assert,
    }) => {
        const trx = await db.transaction()
        try {
            const { fuente, plantillaId, servicio } = await importadoSinRouter(trx)
            await new EditarServicio().execute(
                { id: Number(servicio.id), version: Number(servicio.version), pass_ppp: 'puesta-a-mano' },
                contextoPrueba(),
                { trx },
            )

            const error = await codigoDe(
                new FijarClaveImportada().execute(
                    { servicio_id: Number(servicio.id), pass_ppp: CLAVE_ROUTER, origen: 'smartisp' },
                    contextoSistema('consola'),
                    { trx },
                ),
            )
            assert.deepEqual(error, { status: 409, code: 'E_CLAVE_CAMBIADA_A_MANO' })

            const r2 = await importar(fuente, { sistema: 'smartisp', dryRun: false, trx, plantillaId })
            assert.deepEqual(r2.diferencias.claves_fijadas, [])
            assert.lengthOf(r2.diferencias.claves_por_fijar, 1)
            assert.equal(r2.diferencias.claves_por_fijar[0]!.servicio_id, Number(servicio.id))
            assert.include(r2.diferencias.claves_por_fijar[0]!.motivo, 'después de importarlo')
            const despues = await servicioImportado(trx, '2')
            assert.equal(descifrar(despues.pass_ppp), 'puesta-a-mano')
        } finally {
            await trx.rollback()
        }
    })

    test('solo admin: otro usuario recibe 403; un servicio no importado, 422', async ({ assert }) => {
        const { usuario: soporte } = await usuarioConRoles(['soporte'])
        const { usuario: admin } = await usuarioConRoles(['admin'])
        const trx = await db.transaction()
        try {
            const { servicio } = await importadoSinRouter(trx)
            const entrada = { servicio_id: Number(servicio.id), pass_ppp: CLAVE_ROUTER, origen: 'smartisp' }

            const prohibido = await codigoDe(
                new FijarClaveImportada().execute(entrada, contextoPrueba(soporte.id), { trx }),
            )
            assert.equal(prohibido.status, 403)
            const intacto = await servicioImportado(trx, '2')
            assert.notEqual(descifrar(intacto.pass_ppp), CLAVE_ROUTER)

            const otroOrigen = await codigoDe(
                new FijarClaveImportada().execute(
                    { ...entrada, origen: 'wisphub' },
                    contextoPrueba(admin.id),
                    { trx },
                ),
            )
            assert.deepEqual(otroOrigen, { status: 422, code: 'E_SERVICIO_NO_IMPORTADO' })

            const r = await new FijarClaveImportada().execute(entrada, contextoPrueba(admin.id), { trx })
            assert.deepEqual(r, { servicio_id: Number(servicio.id), cambiada: true })
            const fijado = await servicioImportado(trx, '2')
            assert.equal(descifrar(fijado.pass_ppp), CLAVE_ROUTER)
            const accion = (await trx
                .from('audit.acciones')
                .where({
                    accion: 'servicios.fijar_clave_importada',
                    entidad_id: servicio.id,
                    resultado: 'ok',
                })
                .select('actor_tipo', 'actor_id')
                .first()) as { actor_tipo: string; actor_id: number }
            assert.deepEqual([accion.actor_tipo, Number(accion.actor_id)], ['usuario', admin.id])

            // misma clave otra vez: nada que cambiar
            const otraVez = await new FijarClaveImportada().execute(entrada, contextoPrueba(admin.id), {
                trx,
            })
            assert.isFalse(otraVez.cambiada)
        } finally {
            await trx.rollback()
        }
    })
})
