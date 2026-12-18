import logger from '@adonisjs/core/services/logger'
import { contextoSistema } from '#shared/contexto'
import ProgramarNotificacion from '#notify/actions/programar_notificacion'
import type { ColaEnvios } from '#notify/cola'
import type { ConsumidorEventos, EventoEntrante } from '#shared/eventos_bus'
import { EVENTOS_LEALTAD_CLIENTE } from '#notify/lealtad'
import { EVENTOS_AVISO_TITULAR } from '#notify/contactos'
import { EVENTOS_SOPORTE } from '#notify/soporte'
import ProgramarDatosTv from '#notify/actions/programar_datos_tv'
import { entregaPuedeAvisar, esCambioCredencialesTv, leerEntregaIptv } from '#notify/datos_tv'
import db from '@adonisjs/lucid/services/db'

// La interfaz del bus vive en `app/shared/eventos_bus.ts` (A1, tarea 10); se reexporta aquí
// para no romper los imports existentes.
export type { ConsumidorEventos, EventoEntrante } from '#shared/eventos_bus'

/** Eventos de negocio que pueden generar una notificación al cliente (si hay plantilla activa). */
export const EVENTOS_NOTIFICABLES = [
    'factura.emitida',
    'factura.vencida',
    'servicio.estado_cambiado',
    'pago.registrado',
    'promesa.creada',
    'promesa.cumplida',
    'promesa.incumplida',
    // un periodo o cargo en Q0 no tiene factura: se avisa al cliente (`lealtad.ts`)
    'bonificacion.registrada',
    // lealtad y sorteos (`lealtad.ts`): los demás `lealtad.*` no avisan al cliente y los demás
    // `sorteo.*` son alertas internas (README, "Avisos de lealtad")
    ...EVENTOS_LEALTAD_CLIENTE,
    // avisos al titular (`contactos.ts`): contacto agregado, servicio a su nombre, intento de recuperación
    ...EVENTOS_AVISO_TITULAR,
    // avisos de soporte de Iris (`soporte.ts`, contrato 0.9.0 §6.6): tickets y solicitudes
    ...EVENTOS_SOPORTE,
    // reenvío de la bienvenida (contrato Iris 0.9.0 §12.5, `ReenviarBienvenida`)
    'servicio.bienvenida_solicitada',
] as const

/**
 * Eventos que solo cuentan para un aviso propio: `servicio.config_cambiada` con `credenciales_iptv`
 * («Datos de tu TV», `datos_tv.ts`), cuando la empresa entrega la clave por Argos.
 */
const EVENTOS_DATOS_TV = ['servicio.config_cambiada']

/** Prefijos aceptados además de la lista (familias de eventos de A3). */
const PREFIJOS_NOTIFICABLES = ['promesa.', 'comprobante.']

/**
 * Consumidor de notify: por cada evento notificable programa el envío (acción
 * `ProgramarNotificacion`, idempotente por `outbox:<id>`) y encola en BullMQ lo que quedó
 * `encolado`. Si falla, lanza: el relay debe reintentar la entrega del evento.
 */
export class ConsumidorNotify implements ConsumidorEventos {
    readonly nombre = 'notify'

    constructor(private readonly cola: ColaEnvios) {}

    acepta(evento: string): boolean {
        return (
            (EVENTOS_NOTIFICABLES as readonly string[]).includes(evento) ||
            EVENTOS_DATOS_TV.includes(evento) ||
            PREFIJOS_NOTIFICABLES.some((prefijo) => evento.startsWith(prefijo))
        )
    }

    async procesar(evento: EventoEntrante): Promise<void> {
        if (!this.acepta(evento.evento)) return
        if (EVENTOS_DATOS_TV.includes(evento.evento)) return this.datosTv(evento)
        const resultado = await new ProgramarNotificacion().execute(
            { origen: `outbox:${evento.id}`, evento: evento.evento, payload: evento.payload ?? {} },
            contextoSistema('worker', evento.requestId ?? `outbox-${evento.id}`),
        )
        await this.cola.encolar(resultado.encolar)
        if (resultado.envios.length > 0) {
            logger.debug(
                {
                    outboxId: evento.id,
                    evento: evento.evento,
                    envios: resultado.envios.map((e) => e.id),
                    requestId: evento.requestId ?? null,
                },
                'Notificación programada',
            )
        }
    }

    /**
     * «Datos de tu TV» (◆1): solo con `credenciales_iptv` y la empresa entregando la clave por Argos (sin
     * acción ni auditoría en cualquier otro caso: la gran mayoría de los cambios de configuración).
     */
    private async datosTv(evento: EventoEntrante): Promise<void> {
        const payload = evento.payload ?? {}
        if (!esCambioCredencialesTv(evento.evento, payload)) return
        const servicioId = Number(payload.servicio_id)
        const empresaId = Number(payload.empresa_id)
        if (!Number.isInteger(servicioId) || servicioId <= 0) return
        if (
            !Number.isInteger(empresaId) ||
            !entregaPuedeAvisar(await leerEntregaIptv(empresaId, db.connection()))
        ) {
            return
        }
        const resultado = await new ProgramarDatosTv().execute(
            { origen: `outbox:${evento.id}`, servicio_id: servicioId },
            contextoSistema('worker', evento.requestId ?? `outbox-${evento.id}`),
        )
        await this.cola.encolar(resultado.encolar)
    }
}
