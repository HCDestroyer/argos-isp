import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, usuarioConRoles } from '#tests/ayudas'
import { nuevaCaja } from '#tests/ledger/ayudas_libro'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import { registrarCanal, reiniciarCanales } from '#notify/canales/registro'
import { fijarChatEquipo } from '#notify/alertas'
import { ConsumidorAlertas } from '#notify/consumidor_alertas'
import { CanalFalso, ColaFalsa, bloqueIdsEvento } from '#tests/notify/ayudas_notify'

const CHAT = '-1009990077'

/** Último `caja.abierta` del turno, tal como lo escribió `AbrirCaja` en el outbox. */
async function eventoApertura(turnoId: number) {
    const fila = (await db
        .from('audit.outbox')
        .where('evento', 'caja.abierta')
        .whereRaw(`(payload->>'turno_id')::bigint = ?`, [turnoId])
        .orderBy('id', 'desc')
        .select('id', 'payload')
        .firstOrFail()) as { id: number; payload: Record<string, unknown> }
    return fila.payload
}

async function enviosDe(incidenteId: number) {
    return (await db
        .from('notify.envios')
        .whereLike('origen', `alerta:${incidenteId}:%`)
        .orderBy('canal')
        .select('canal', 'destino', 'asunto', 'cuerpo', 'estado', 'empresa_id')) as Array<{
        canal: string
        destino: string
        asunto: string | null
        cuerpo: string
        estado: string
        empresa_id: number | null
    }>
}

/**
 * Aviso a supervisión cuando una caja abre con diferencia (`caja.abierta`, diseño «Abrir y cerrar
 * caja» del 16 dic 2026), con el flujo real de A3: abrir cuadrada no avisa; abrir con faltante avisa
 * una vez por turno al chat del equipo y por correo a contabilidad, a quien recibió la entrega del
 * turno anterior y a los admin. Nunca la nota del cajero.
 */
test.group('notify · caja abierta con diferencia', (group) => {
    let siguienteId = 0
    group.each.setup(async () => {
        siguienteId = await bloqueIdsEvento()
        registrarCanal('telegram', new CanalFalso('telegram'))
        registrarCanal('correo', new CanalFalso('correo'))
        fijarChatEquipo(CHAT)
        return () => {
            reiniciarCanales()
            fijarChatEquipo(undefined)
        }
    })

    test('cuadrada no avisa; con faltante avisa una vez a la supervisión, sin la nota', async ({
        assert,
    }) => {
        const cola = new ColaFalsa()
        const consumidor = new ConsumidorAlertas(cola)
        const entregar = (payload: Record<string, unknown>, id = ++siguienteId) =>
            consumidor.procesar({ id, evento: 'caja.abierta', payload, requestId: `prueba-${id}` })

        const cajaId = await nuevaCaja()
        const caja = (await db.from('ledger.cajas').where('id', cajaId).select('nombre').firstOrFail()) as {
            nombre: string
        }
        const { usuario: cajero } = await usuarioConRoles(['cajero'])
        const { usuario: recibe } = await usuarioConRoles(['contabilidad'])
        const { usuario: admin } = await usuarioConRoles(['admin'])
        await db.table('core.usuarios_empresas').insert({ usuario_id: admin.id, empresa_id: 1 })

        // Primer turno: abre con lo esperado (cuadra) y cierra entregando a `recibe`
        const primero = await new AbrirCaja().execute({ caja_id: cajaId }, contextoPrueba(cajero.id))
        const cuadrada = await eventoApertura(primero.id)
        assert.equal(Number(cuadrada.diferencia), 0)
        const idCuadrada = ++siguienteId
        await entregar(cuadrada, idCuadrada)
        assert.isNull(
            await db.from('notify.alertas_eventos').where('origen', `outbox:${idCuadrada}`).first(),
            'una caja que abre cuadrada ni se audita',
        )
        await new CerrarCaja().execute(
            {
                caja_id: cajaId,
                contado: primero.fondo_inicial,
                fondo_siguiente: '100.00',
                entregado_a: recibe.id,
            },
            contextoPrueba(cajero.id),
        )

        // Segundo turno: dejó Q 100.00 y faltan Q 20.00 al abrir
        const segundo = await new AbrirCaja().execute(
            {
                caja_id: cajaId,
                fondo_inicial: '80.00',
                motivo: 'falto_al_cerrar',
                nota: 'Nota secreta del cajero',
            },
            contextoPrueba(cajero.id),
        )
        const payload = await eventoApertura(segundo.id)
        assert.containSubset(payload, {
            esperado: '100.00',
            contado: '80.00',
            diferencia: '-20.00',
            motivo: 'falto_al_cerrar',
            entrega_recibe_id: recibe.id,
        })
        const id = ++siguienteId
        await entregar(payload, id)
        await entregar(payload, id)

        const incidente = (await db
            .from('notify.incidentes')
            .where('clave', `caja-apertura:${segundo.id}`)
            .select('id', 'estado', 'eventos')
            .firstOrFail()) as { id: number; estado: string; eventos: number }
        assert.equal(incidente.estado, 'cerrado', 'un hecho puntual')
        const envios = await enviosDe(incidente.id)
        assert.deepEqual(
            envios.map((e) => e.canal),
            ['correo', 'telegram'],
        )
        const [correo, telegram] = envios
        assert.equal(telegram!.destino, CHAT)
        assert.include(correo!.destino, recibe.email)
        assert.include(correo!.destino, admin.email)
        assert.include(correo!.asunto!, 'faltante')
        for (const envio of envios) {
            assert.equal(envio.estado, 'encolado')
            assert.equal(envio.empresa_id, 1)
            assert.include(envio.cuerpo, caja.nombre)
            assert.include(envio.cuerpo, cajero.nombre)
            assert.include(envio.cuerpo, recibe.nombre)
            assert.include(envio.cuerpo, 'Q 100.00')
            assert.include(envio.cuerpo, 'Q 80.00')
            assert.include(envio.cuerpo, '-Q 20.00')
            assert.include(envio.cuerpo, 'Faltó al cerrar el turno anterior')
            assert.notInclude(envio.cuerpo, 'Nota secreta')
        }
        assert.equal(new Set(cola.ids).size, 2, 'los dos envíos van a la cola (la entrega doble no suma)')

        // El mismo turno reemitido con otro id no repite el aviso
        await entregar(payload)
        assert.lengthOf(await enviosDe(incidente.id), 2)
        const despues = (await db
            .from('notify.incidentes')
            .where('clave', `caja-apertura:${segundo.id}`)
            .count('* as n')
            .first()) as { n: string }
        assert.equal(Number(despues.n), 1)
    })
})
