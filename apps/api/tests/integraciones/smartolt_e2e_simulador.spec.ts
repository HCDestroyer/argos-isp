import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearServicioFila } from '#tests/core/fabricas'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import { usuarioIris } from '#core/integraciones_iris'
import { fijarEsperaReintentos } from '#integraciones/equipos/http'
import { procesarAprovisionamiento, procesarTraida } from '#integraciones/equipos/cola'
import { limpiarPresupuestos } from '#integraciones/equipos/smartolt'
import { configurarEquipos, limpiarEquipos } from '#tests/integraciones/equipos_simulado'

/**
 * Punta a punta de SmartOLT contra el simulador de `infra/smartolt-simulado` (HTTP real, sin
 * respuestas a mano) y Postgres real: «Traer de SmartOLT» (OLT, perfiles de velocidad, planes con y
 * sin presets, planes asimétricos de Argos) y la autorización de la ONU con el preset que dejó la
 * traída. Una cuenta por escenario del simulador (`normal`, `sin_presets`, `asimetrica`).
 */

interface Simulador {
    urls: string[]
    cerrar: () => Promise<unknown>
}

const [NORMAL, SIN_PRESETS, ASIMETRICA] = [0, 1, 2]
const TOKEN = 'e2e-smartolt-123'

async function planArgos(nombre: string, bajada: number, subida: number, precio = '300.00') {
    const [p] = await db
        .table('network.planes')
        .insert({
            nombre: unico(nombre),
            precio,
            bajada_kbps: bajada,
            subida_kbps: subida,
            bajada_limitada_kbps: 1024,
            subida_limitada_kbps: 512,
        })
        .returning('id')
    return Number(p.id)
}

/** Solo estos planes cuentan para emparejar: el resto de la base de pruebas se apaga. */
const soloPlanes = (ids: number[]) =>
    db.from('network.planes').whereNotIn('id', ids).update({ activo: false })

async function tokenIris() {
    const { token } = await new GenerarTokenIris().execute({ nombre: unico('Iris') }, contextoPrueba())
    const id = (await usuarioIris())!
    await db.from('core.usuarios').where('id', id).update({ activo: true, alcance_global: true })
    await db.from('core.usuarios_empresas').where('usuario_id', id).delete()
    return token
}

test.group('SmartOLT e2e con el simulador', (group) => {
    let sim: Simulador
    let admin = ''
    let iris = ''

    group.setup(async () => {
        process.env.EQUIPOS_PERMITIR_HTTP = 'true'
        process.env.EQUIPOS_SIN_COLA = 'true'
        fijarEsperaReintentos(0)
        // .mjs fuera de apps/api: import dinámico con ruta en variable (sin tipos)
        const ruta = new URL('../../../../infra/smartolt-simulado/servidor.mjs', import.meta.url).href
        const modulo = (await import(ruta)) as { iniciarSimulador: (o: object) => Promise<Simulador> }
        sim = await modulo.iniciarSimulador({
            puerto: 0,
            cuentas: 3,
            escenarios: ['normal', 'sin_presets', 'asimetrica'],
        })
        ;({ token: admin } = await usuarioConRoles(['admin']))
        iris = await tokenIris()
        return async () => {
            await sim.cerrar()
            delete process.env.EQUIPOS_PERMITIR_HTTP
            delete process.env.EQUIPOS_SIN_COLA
        }
    })
    group.each.setup(async () => {
        await limpiarEquipos()
        await limpiarPresupuestos()
    })
    group.each.teardown(async () => {
        await limpiarEquipos()
    })

    const instancia = async (cuenta: number) => {
        const { instanciaId } = await configurarEquipos({
            smartolt: { url: sim.urls[cuenta]!, token: TOKEN },
        })
        return instanciaId!
    }

    const leer = async (client: any, instanciaId: number) => {
        const r = await estado(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${instanciaId}/configuracion`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        return r.body()
    }

    /** Trae las OLT como se recomienda y los planes elegidos; devuelve la traída terminada. */
    async function traer(client: any, instanciaId: number, lectura: any, planes: object[]) {
        const olts = lectura.olts
            .filter((o: any) => ['crear', 'ligar'].includes(o.recomendado.accion))
            .map((o: any) => ({
                tipo: 'olt',
                smartolt_id: o.smartolt_id,
                accion: o.recomendado.accion,
                destino_id: o.recomendado.destino_id,
            }))
        const r = await estado(
            client
                .post(`/api/v1/integraciones/smartolt/instancias/${instanciaId}/traer`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .header('Idempotency-Key', unico('traer'))
                .json({
                    lectura_id: lectura.lectura_id,
                    huella: lectura.huella,
                    elementos: [...olts, ...planes],
                }),
            202,
        )
        const id = r.body().traida_id
        const fin = await procesarTraida(id)
        const t = await estado(
            client
                .get(`/api/v1/integraciones/smartolt/traidas/${id}`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        return { fin, traida: t.body() }
    }

    const perfilesDe = (instanciaId: number, planId: number) =>
        db
            .from('integraciones.smartolt_planes_perfiles')
            .where({ instancia_id: instanciaId, plan_id: planId })
            .first()
    const presetsDe = (instanciaId: number, planId: number) =>
        db
            .from('integraciones.equipos_perfiles as p')
            .join('integraciones.smartolt_olts as o', 'o.id', 'p.smartolt_olt_ref_id')
            .where({ 'p.plan_id': planId, 'o.instancia_id': instanciaId })
            .orderBy('o.smartolt_olt_id')
            .select('o.smartolt_olt_id', 'p.authorization_preset_id')

    test('cuenta normal: la lectura trae 2 OLT y los pares con sus presets; traer liga el plan asimétrico y crea el que falta', async ({
        client,
        assert,
    }) => {
        const asim = await planArgos('Fibra 10/5', 10240, 5120)
        await soloPlanes([asim])
        const id = await instancia(NORMAL)
        const l = await leer(client, id)
        assert.isFalse(l.token_restringido)
        assert.sameMembers(
            l.olts.map((o: any) => o.nombre),
            ['OLT Centro', 'OLT-NORTE-02'],
        )
        const p1 = l.planes.find((p: any) => p.smartolt_id === '11:12')
        const p2 = l.planes.find((p: any) => p.smartolt_id === '13:14')
        assert.deepEqual([p1.smartolt.bajada.kbps, p1.smartolt.subida.kbps], [10240, 5120])
        assert.deepEqual([p1.smartolt.olts_con_preset, p1.smartolt.olts_total], [2, 2])
        // el plan asimétrico de Argos (10240 ↓ / 5120 ↑) se reconoce por sus dos velocidades
        assert.equal(p1.argos.estado, 'coincide')
        assert.equal(p1.recomendado.accion, 'ligar')
        assert.equal(p1.recomendado.destino_id, asim)
        assert.equal(p2.argos.estado, 'solo_smartolt')
        assert.equal(p2.recomendado.requiere_dato, 'precio')

        const { fin, traida } = await traer(client, id, l, [
            { tipo: 'plan_perfil', smartolt_id: '11:12', accion: 'ligar', destino_id: asim },
            {
                tipo: 'plan_nuevo',
                smartolt_id: '13:14',
                accion: 'crear',
                plan: { nombre: unico('Fibra 300'), precio: '450.00' },
            },
        ])
        assert.equal(fin, 'terminada')
        assert.lengthOf(traida.fallido, 0)

        const pp = await perfilesDe(id, asim)
        assert.deepInclude(pp, {
            perfil_bajada_id: '11',
            perfil_subida_id: '12',
            perfil_bajada_nombre: '10M',
        })
        let filas = await presetsDe(id, asim)
        assert.deepEqual(
            filas.map((x: any) => [x.smartolt_olt_id, x.authorization_preset_id]),
            [
                ['1', 100],
                ['2', 100],
            ],
        )
        const nuevo = await db
            .from('core.ids_externos')
            .where({ sistema: `smartolt:${id}`, entidad_tipo: 'plan', externo_id: '13:14' })
            .firstOrFail()
        const planNuevo = await db.from('network.planes').where('id', nuevo.entidad_id).firstOrFail()
        assert.deepInclude(planNuevo, { precio: '450.00', bajada_kbps: 307200, subida_kbps: 102400 })
        filas = await presetsDe(id, Number(planNuevo.id))
        assert.deepEqual(
            filas.map((x: any) => x.authorization_preset_id),
            [101, 101],
        )
    })

    test('cuenta sin presets: los perfiles se emparejan por velocidad igual; se liga el plan sin guardar presets', async ({
        client,
        assert,
    }) => {
        const simetrico = await planArgos('Fibra 20/20', 20480, 20480)
        // asimétrico: sin presets, la pareja 10M ↓ · 5M ↑ sale del plan de Argos (#394)
        const otro = await planArgos('Fibra 10/5', 10240, 5120)
        await soloPlanes([simetrico, otro])
        const id = await instancia(SIN_PRESETS)
        const l = await leer(client, id)
        assert.isFalse(l.token_restringido, 'una cuenta sin ningún preset no es un token restringido')
        assert.deepEqual(
            l.planes.map((p: any) => p.smartolt_id),
            ['11:12', '21:22'],
        )
        const asim = l.planes.find((x: any) => x.smartolt_id === '11:12')
        assert.equal(asim.recomendado.accion, 'ligar')
        assert.equal(asim.recomendado.destino_id, otro)
        const p = l.planes.find((x: any) => x.smartolt_id === '21:22')
        assert.deepEqual([p.smartolt.olts_con_preset, p.smartolt.olts_total], [0, 2])
        assert.lengthOf(p.smartolt.presets, 0)
        assert.equal(p.recomendado.accion, 'ligar')
        assert.equal(p.recomendado.destino_id, simetrico)

        const { fin, traida } = await traer(client, id, l, [
            { tipo: 'plan_perfil', smartolt_id: '21:22', accion: 'ligar', destino_id: simetrico },
        ])
        assert.equal(fin, 'terminada')
        assert.lengthOf(traida.fallido, 0)
        assert.deepInclude(await perfilesDe(id, simetrico), {
            perfil_bajada_id: '21',
            perfil_subida_id: '22',
        })
        assert.lengthOf(await presetsDe(id, simetrico), 0)
    })

    test('plan asimétrico por preset: 50M ↓ · 10M ↑ se une con su plan de Argos y no con el simétrico de 50M', async ({
        client,
        assert,
    }) => {
        const asim = await planArgos('Fibra 50/10', 51200, 10240)
        const simetrico = await planArgos('Fibra 50/50', 51200, 51200)
        await soloPlanes([asim, simetrico])
        const id = await instancia(ASIMETRICA)
        const l = await leer(client, id)
        assert.sameMembers(
            l.planes.map((p: any) => p.smartolt_id),
            ['11:12', '13:14', '15:16'],
        )
        const p = l.planes.find((x: any) => x.smartolt_id === '15:16')
        assert.deepEqual([p.smartolt.bajada.kbps, p.smartolt.subida.kbps], [51200, 10240])
        assert.equal(p.smartolt.presets[0].preset_id, 102)
        assert.equal(p.recomendado.accion, 'ligar')
        assert.equal(p.recomendado.destino_id, asim)
        assert.notEqual(p.recomendado.destino_id, simetrico)

        const { fin } = await traer(client, id, l, [
            { tipo: 'plan_perfil', smartolt_id: '15:16', accion: 'ligar', destino_id: asim },
        ])
        assert.equal(fin, 'terminada')
        assert.deepInclude(await perfilesDe(id, asim), { perfil_bajada_id: '15', perfil_subida_id: '16' })
        const filas = await presetsDe(id, asim)
        assert.deepEqual(
            filas.map((x: any) => x.authorization_preset_id),
            [102, 102],
        )
        assert.isNull(await perfilesDe(id, simetrico))
    })

    test('autorizar una ONU: usa el preset que dejó la traída, es idempotente y la serie ausente falla con su causa', async ({
        client,
        assert,
    }) => {
        const plan = await planArgos('Fibra 10/5 ONU', 10240, 5120)
        await soloPlanes([plan])
        const id = await instancia(NORMAL)
        const l = await leer(client, id)
        const { fin } = await traer(client, id, l, [
            { tipo: 'plan_perfil', smartolt_id: '11:12', accion: 'ligar', destino_id: plan },
        ])
        assert.equal(fin, 'terminada')

        const pedir = async (servicioId: number, serie: string, codigo = 202) => {
            const r = await estado(
                client
                    .post(`/api/v1/servicios/${servicioId}/aprovisionar`)
                    .bearerToken(iris)
                    .header('X-Iris-Actor', 'usuario:57')
                    .header('Idempotency-Key', `iris:aprovisionar:3:${unico('i')}`)
                    .json({
                        origen_tipo: 'iris_orden',
                        origen_id: String(servicioId),
                        equipo: { tipo: 'ont', serie },
                    }),
                codigo,
            )
            return Number(r.body().aprovisionamiento_id)
        }
        const servicio = async () => {
            const clienteId = await crearClienteFila()
            const servicioId = await crearServicioFila({
                cliente_id: clienteId,
                empresa_id: 1,
                plan_id: plan,
            })
            await db
                .from('core.servicios')
                .where('id', servicioId)
                .update({ estado: 'pendiente_instalacion', instalado_en: null })
            return servicioId
        }
        const serie = `HWTC${unico('s').replace(/\W/g, '').slice(-8).toUpperCase()}`
        const s1 = await servicio()
        const a1 = await pedir(s1, serie)
        assert.equal(await procesarAprovisionamiento(a1), 'listo')

        // SmartOLT (el simulador) ya la tiene autorizada, con el id externo de Argos
        const enSim = await fetch(`${sim.urls[NORMAL]}/api/onu/get_onus_details_by_sn/${serie}`, {
            headers: { 'x-token': TOKEN },
        })
        const cuerpo = (await enSim.json()) as { onus: Array<{ unique_external_id: string }> }
        assert.lengthOf(cuerpo.onus, 1)
        const externo = cuerpo.onus[0]!.unique_external_id
        const eq = await db.from('integraciones.equipos_servicio').where('servicio_id', s1).firstOrFail()
        assert.equal(eq.smartolt_external_id, externo)

        // el comando enviado lleva el preset de la traída y nada de lo que el preset ya fija
        const red = await db.from('audit.red').where({ tipo: 'smartolt', servicio_id: s1 }).orderBy('id')
        const auth = red.filter((f: any) => f.comando.ruta === '/api/onu/authorize_onu')
        assert.lengthOf(auth, 1)
        assert.deepInclude(auth[0].comando.cuerpo, {
            olt_id: '1',
            authorization_preset_id: '100',
            sn: serie,
        })
        for (const prohibido of ['vlan', 'download_speed', 'upload_speed', 'zone']) {
            assert.notProperty(auth[0].comando.cuerpo, prohibido)
        }

        // la misma serie en el mismo servicio no se autoriza dos veces
        await pedir(s1, serie, 409)
        const tras = await db.from('audit.red').where({ tipo: 'smartolt', servicio_id: s1 })
        assert.lengthOf(
            tras.filter((f: any) => f.comando.ruta === '/api/onu/authorize_onu'),
            1,
        )

        // la misma serie para otro servicio: en uso, sin segunda autorización
        const s2 = await servicio()
        assert.equal(await procesarAprovisionamiento(await pedir(s2, serie)), 'fallido')
        const enUso = await db.from('integraciones.aprovisionamientos').where('servicio_id', s2).firstOrFail()
        assert.equal(enUso.causa, 'equipo_en_uso')

        // una serie que la OLT no ve
        const s3 = await servicio()
        const ausente = `NOHAY${unico('s').replace(/\W/g, '').slice(-7).toUpperCase()}`
        // transitorio: la ONT puede estar por conectarse, así que se reintenta en vez de fallar
        assert.equal(await procesarAprovisionamiento(await pedir(s3, ausente)), 'reintentar')
        const f3 = await db.from('integraciones.aprovisionamientos').where('servicio_id', s3).firstOrFail()
        assert.equal(f3.estado, 'en_proceso')
        assert.isNull(f3.causa)

        // un plan sin preset mapeado: falla antes de autorizar
        const sinPerfil = await planArgos('Fibra sin preset', 777000, 77000)
        const clienteId = await crearClienteFila()
        const s4 = await crearServicioFila({ cliente_id: clienteId, empresa_id: 1, plan_id: sinPerfil })
        await db
            .from('core.servicios')
            .where('id', s4)
            .update({ estado: 'pendiente_instalacion', instalado_en: null })
        const otra = `HWTC${unico('s').replace(/\W/g, '').slice(-8).toUpperCase()}`
        assert.equal(await procesarAprovisionamiento(await pedir(s4, otra)), 'fallido')
        const f4 = await db.from('integraciones.aprovisionamientos').where('servicio_id', s4).firstOrFail()
        assert.equal(f4.causa, 'perfil_sin_mapear')
        const libre = await fetch(`${sim.urls[NORMAL]}/api/onu/get_onus_details_by_sn/${otra}`, {
            headers: { 'x-token': TOKEN },
        })
        assert.lengthOf(((await libre.json()) as { onus: unknown[] }).onus, 0)
    })
})
