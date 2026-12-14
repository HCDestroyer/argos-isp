import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { estado, usuarioConRoles } from '#tests/ayudas'
import { PLANTILLAS_BASE } from '#notify/plantillas_base'
import { ejemploDeEvento, vistaPrevia } from '#notify/catalogo'
import { renderizar } from '#notify/plantillas'
import { CODIGOS_DESDE_0150, VARIABLES_IRIS, variablesParaIris, type CodigoIris } from '#notify/whatsapp'
import type { Variables } from '#notify/variables'

/**
 * Los seis avisos del bloque C (contrato Iris 0.15.0 §6.3) tienen su plantilla evento × WhatsApp en
 * `notify.plantillas`, como los demás códigos: es su interruptor en Ajustes › Avisos. Su texto de
 * Argos (correo y Telegram) es el respaldo cuando Iris no tiene la plantilla aprobada.
 */

const AHORA = DateTime.fromISO('2026-12-14T15:00:00Z', { zone: 'utc' })

/** Evento × WhatsApp de cada código del bloque C, con la variación del ejemplo que lo elige. */
const CASOS: Array<{ codigo: CodigoIris; evento: string; ajuste?: (v: Variables) => void }> = [
    { codigo: 'corte_proximo', evento: 'recordatorio.corte_proximo' },
    { codigo: 'promesa_por_vencer', evento: 'recordatorio.promesa_por_vencer' },
    { codigo: 'debito_fallido', evento: 'debito.fallido' },
    { codigo: 'debito_desactivado', evento: 'debito.desactivado' },
    { codigo: 'suscripcion_suspendida', evento: 'suscripcion.estado_cambiada' },
    {
        codigo: 'suscripcion_reactivada',
        evento: 'suscripcion.estado_cambiada',
        ajuste: (v) => {
            Object.assign(v.suscripcion as Variables, {
                de: 'suspendida',
                a: 'activa',
                suspendida: false,
                reactivada: true,
            })
        },
    },
]

test.group('notify · avisos del bloque C por WhatsApp de Iris', () => {
    test('cada código de §6.3 que pide Argos sale de una plantilla evento × WhatsApp', ({ assert }) => {
        assert.sameMembers(
            CASOS.map((c) => c.codigo),
            [...CODIGOS_DESDE_0150],
        )
        const cuerpos = PLANTILLAS_BASE.filter((p) => p.canal === 'whatsapp').map((p) => p.cuerpo)
        // `bienvenida_servicio` sale de la plantilla `bienvenida` con un Iris ≥ 0.9.0 (§12.5)
        const sinPlantilla = Object.keys(VARIABLES_IRIS).filter(
            (codigo) =>
                codigo !== 'bienvenida_servicio' &&
                !cuerpos.some((cuerpo) => new RegExp(`(^|[^\\w])${codigo}([^\\w]|$)`).test(cuerpo)),
        )
        assert.deepEqual(sinPlantilla, [])
        for (const { evento } of CASOS) {
            const canales = PLANTILLAS_BASE.filter((p) => p.evento === evento).map((p) => p.canal)
            assert.sameMembers(canales, ['whatsapp', 'correo', 'telegram'], evento)
        }
    })

    test('con las variables del catálogo, la plantilla da el código y las variables de Iris completas', async ({
        assert,
    }) => {
        for (const { codigo, evento, ajuste } of CASOS) {
            const variables = await ejemploDeEvento(db.connection(), evento, null, AHORA)
            ajuste?.(variables)
            const plantilla = PLANTILLAS_BASE.find((p) => p.evento === evento && p.canal === 'whatsapp')!
            assert.equal(renderizar(plantilla.cuerpo, variables).trim(), codigo, evento)
            const deIris = await variablesParaIris(db.connection(), codigo, variables)
            assert.isNotNull(deIris, codigo)
            assert.sameMembers(Object.keys(deIris!), [...VARIABLES_IRIS[codigo]], codigo)
        }
        // otra transición de la suscripción no pide nada a Iris
        const otra = await ejemploDeEvento(db.connection(), 'suscripcion.estado_cambiada', null, AHORA)
        Object.assign(otra.suscripcion as Variables, { suspendida: false, reactivada: false })
        const plantilla = PLANTILLAS_BASE.find(
            (p) => p.evento === 'suscripcion.estado_cambiada' && p.canal === 'whatsapp',
        )!
        assert.equal(renderizar(plantilla.cuerpo, otra).trim(), '')
    })

    test('el texto de Argos (correo y Telegram) se arma con las mismas variables', async ({ assert }) => {
        const correo = await vistaPrevia(
            db.connection(),
            PLANTILLAS_BASE.find((p) => p.evento === 'recordatorio.corte_proximo' && p.canal === 'correo')!,
            null,
            AHORA,
        )
        assert.deepEqual(correo.variables_desconocidas, [])
        assert.include(correo.cuerpo, 'se suspenderá el 17/12/2026 por un saldo pendiente de Q 200.00')
        const debito = await vistaPrevia(
            db.connection(),
            PLANTILLAS_BASE.find((p) => p.evento === 'debito.fallido' && p.canal === 'telegram')!,
            null,
            AHORA,
        )
        assert.include(debito.mensaje, 'Lo intentaremos de nuevo el 17/12/2026.')
        const suscripcion = await vistaPrevia(
            db.connection(),
            PLANTILLAS_BASE.find((p) => p.evento === 'suscripcion.estado_cambiada' && p.canal === 'correo')!,
            null,
            AHORA,
        )
        assert.equal(suscripcion.asunto, 'Suscripción suspendida: TV Premium')
    })

    test('GET /notificaciones/plantillas trae el interruptor de WhatsApp de cada aviso (seed)', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const respuesta = await estado(
            client.get('/api/v1/notificaciones/plantillas').bearerToken(token),
            200,
        )
        const lista = respuesta.body() as Array<{
            evento: string
            canal: string
            cuerpo: string
            activa: boolean
        }>
        for (const { codigo, evento } of CASOS) {
            const fila = lista.find((p) => p.evento === evento && p.canal === 'whatsapp')
            assert.exists(fila, evento)
            assert.include(fila!.cuerpo, codigo)
            assert.isTrue(fila!.activa)
        }
        const enBase = await db
            .from('notify.plantillas')
            .where('canal', 'whatsapp')
            .whereIn('evento', [...new Set(CASOS.map((c) => c.evento))])
            .count('* as n')
            .first()
        assert.equal(Number(enBase!.n), 5)
    })
})
