import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import {
    ESTADOS_TERMINALES_CORTE,
    TABLA_CORTES_MANUALES,
    servicioParaCorte,
    type EstadoIrisCorte,
    type FilaCorteManual,
} from '#integraciones/equipos/cortes_manuales'
import SeguirCorteServicio from '#integraciones/equipos/actions/seguir_corte_servicio'

export interface EntradaAplicarEstadoCorteManual {
    solicitud_id: number
    empresa_id: number
    /** contador de Iris por solicitud (independiente del de Argos) */
    version: number
    estado: EstadoIrisCorte
    motivo_codigo: 'sin_acceso' | 'equipo_no_encontrado' | 'otro' | null
    referencia: string | null
    referencia_tipo: 'orden' | 'ticket' | null
    ocurrido_en: string | null
}

export interface SalidaAplicarEstadoCorteManual {
    resultado: 'estado_aplicado' | 'version_vieja' | 'terminal'
    servicio_id: number
    cliente_id: number | null
}

/**
 * `cortes_manuales.aplicar_estado` (contrato Iris 0.15.0 §6.6 y §13.2, B3): aplica un
 * `corte_manual.estado_cambiado` de Iris. La llama el receptor (`iris.recibir_webhook`), que ya
 * deduplicó por `X-Webhook-Id`.
 *
 * - `solicitud_id` desconocida o de otra empresa: `404 no_encontrado` (sin decir cuál).
 * - Solo una `version` mayor que la última de Iris aplicada; una igual o menor no cambia nada.
 * - Los terminales (`resuelta`, `cancelada`, `no_realizada`) no retroceden: con uno ya guardado, solo
 *   sube `version_iris`. `motivo_codigo` solo con `no_realizada`; `referencia` y `referencia_tipo` se
 *   guardan para la ficha («Corte pendiente en Iris, orden …»).
 * - Emite el interno `corte_manual.estado_aplicado` (alertas con `no_realizada`; panel).
 * - Tras un `resuelta`, deja el respaldo de acuerdo con el estado actual del servicio
 *   (`cortes_manuales.seguir_servicio`): un corte hecho después de que el servicio se reactivó pide la
 *   reconexión con una solicitud nueva (B4).
 */
export default class AplicarEstadoCorteManual extends DomainAction<
    EntradaAplicarEstadoCorteManual,
    SalidaAplicarEstadoCorteManual
> {
    readonly nombre = 'cortes_manuales.aplicar_estado'

    protected async handle(
        input: EntradaAplicarEstadoCorteManual,
        t: Transaccion,
    ): Promise<SalidaAplicarEstadoCorteManual> {
        const previa = (await t.trx
            .from(TABLA_CORTES_MANUALES)
            .where('id', input.solicitud_id)
            .where('empresa_id', input.empresa_id)
            .select('servicio_id')
            .first()) as { servicio_id: number } | null
        if (!previa) throw new NoEncontrado('La solicitud de corte manual no existe')
        // mismo orden de bloqueo que `cortes_manuales.seguir_servicio`: el servicio y después la solicitud
        await servicioParaCorte(t.trx, Number(previa.servicio_id), true)
        const fila = (await t.trx
            .from(TABLA_CORTES_MANUALES)
            .where('id', input.solicitud_id)
            .forUpdate()
            .first()) as FilaCorteManual | null
        if (!fila) throw new NoEncontrado('La solicitud de corte manual no existe')
        t.fijarEmpresa(Number(fila.empresa_id))
        t.fijarEntidad('servicio', Number(fila.servicio_id))
        const base = {
            servicio_id: Number(fila.servicio_id),
            cliente_id: fila.cliente_id === null ? null : Number(fila.cliente_id),
        }
        if (input.version <= Number(fila.version_iris)) return { resultado: 'version_vieja', ...base }
        const terminal = (ESTADOS_TERMINALES_CORTE as readonly string[]).includes(fila.estado)
        if (terminal) {
            await t.trx
                .from(TABLA_CORTES_MANUALES)
                .where('id', fila.id)
                .update({ version_iris: input.version, updated_at: t.trx.knexRawQuery('now()') })
            return { resultado: 'terminal', ...base }
        }
        const ocurrido =
            input.ocurrido_en && !Number.isNaN(Date.parse(input.ocurrido_en))
                ? new Date(input.ocurrido_en)
                : new Date()
        const cierra = (ESTADOS_TERMINALES_CORTE as readonly string[]).includes(input.estado)
        const cambios = {
            estado: input.estado,
            motivo_codigo: input.estado === 'no_realizada' ? (input.motivo_codigo ?? 'otro') : null,
            referencia: input.referencia ? input.referencia.slice(0, 100) : fila.referencia,
            referencia_tipo: input.referencia ? input.referencia_tipo : fila.referencia_tipo,
            resuelta_en: cierra ? ocurrido : null,
            version_iris: input.version,
            estado_iris_en: ocurrido,
        }
        await t.trx
            .from(TABLA_CORTES_MANUALES)
            .where('id', fila.id)
            .update({ ...cambios, updated_at: t.trx.knexRawQuery('now()') })
        await t.registrarCambios(
            { tipo: 'corte_manual', id: Number(fila.id) },
            {
                estado: fila.estado,
                motivo_codigo: fila.motivo_codigo,
                referencia: fila.referencia,
                referencia_tipo: fila.referencia_tipo,
            },
            {
                estado: cambios.estado,
                motivo_codigo: cambios.motivo_codigo,
                referencia: cambios.referencia,
                referencia_tipo: cambios.referencia_tipo,
            },
        )
        await t.emit('corte_manual.estado_aplicado', {
            solicitud_id: Number(fila.id),
            servicio_id: base.servicio_id,
            empresa_id: Number(fila.empresa_id),
            cliente_id: base.cliente_id,
            accion: fila.accion,
            de: fila.estado,
            a: input.estado,
            motivo_codigo: cambios.motivo_codigo,
            referencia: cambios.referencia,
            referencia_tipo: cambios.referencia_tipo,
        })
        if (input.estado === 'resuelta') {
            await new SeguirCorteServicio().execute(
                { servicio_id: base.servicio_id, origen: 'respuesta_iris' },
                t.ctx,
                { trx: t.trx },
            )
        }
        return { resultado: 'estado_aplicado', ...base }
    }
}
