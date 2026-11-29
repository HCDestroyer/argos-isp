import { DomainAction, type Transaccion } from '#shared/domain_action'
import {
    TABLA_CORTES_MANUALES,
    causaSinCatv,
    corteAbierto,
    servicioParaCorte,
    type FilaCorteManual,
} from '#integraciones/equipos/cortes_manuales'
import SolicitarCorteManual from '#integraciones/equipos/actions/solicitar_corte_manual'
import CancelarCorteManual from '#integraciones/equipos/actions/cancelar_corte_manual'

export interface EntradaSeguirCorteServicio {
    servicio_id: number
    /** de dónde viene: `estado_cambiado` (consumidor) o `respuesta_iris` (tras un `resuelta`) */
    origen: 'estado_cambiado' | 'respuesta_iris'
}

export interface SalidaSeguirCorteServicio {
    /** qué hizo: nada, pidió corte o reconexión, o canceló la pendiente */
    resultado: 'sin_cambio' | 'corte_solicitado' | 'reconexion_solicitada' | 'cancelada' | 'sin_respaldo'
    solicitud_id: number | null
}

/**
 * `cortes_manuales.seguir_servicio` (lote T3a, `contratos/tipos-servicio.md` §5.2 punto 7 y §6): deja el
 * respaldo del cable de acuerdo con el estado **actual** del servicio (no con el del evento: un evento
 * repetido o atrasado no deshace nada). Solo para servicios con el componente `cable`.
 *
 * - `suspendido`: si el CATV no está cortado (ni hay un corte abierto) y SmartOLT no lo puede hacer
 *   (`causaSinCatv`: sin ONU o instancia no operativa), pide el corte. Si es gestionable, lo hace SmartOLT
 *   (lote T3b) y aquí no hay nada (`sin_respaldo`).
 * - `activo` o `limitado` (el cable no se limita): cancela el corte abierto; si el corte ya está
 *   `resuelta` sin reconexión después, pide la reconexión (prioridad alta en Iris, B5).
 * - `retirado` y `pendiente_instalacion`: nada.
 */
export default class SeguirCorteServicio extends DomainAction<
    EntradaSeguirCorteServicio,
    SalidaSeguirCorteServicio
> {
    readonly nombre = 'cortes_manuales.seguir_servicio'

    protected async handle(
        input: EntradaSeguirCorteServicio,
        t: Transaccion,
    ): Promise<SalidaSeguirCorteServicio> {
        const sinCambio = { resultado: 'sin_cambio' as const, solicitud_id: null }
        const servicio = await servicioParaCorte(t.trx, input.servicio_id, true)
        if (!servicio?.cable) return sinCambio
        t.fijarEmpresa(servicio.empresa_id)
        t.fijarEntidad('servicio', servicio.id)
        const filas = (await t.trx
            .from(TABLA_CORTES_MANUALES)
            .where('servicio_id', servicio.id)
            .orderBy('id', 'desc')
            .forUpdate()) as FilaCorteManual[]
        const abierta = (accion: 'corte' | 'reconexion') =>
            filas.find((f) => f.accion === accion && corteAbierto(f)) ?? null
        // ¿el respaldo dejó el CATV cortado? el último resuelto decide
        const ultimoResuelto = filas.find((f) => f.estado === 'resuelta') ?? null
        const cortado = ultimoResuelto?.accion === 'corte'

        if (servicio.estado === 'suspendido') {
            if (abierta('corte') || (cortado && !abierta('reconexion'))) return sinCambio
            const causa = await causaSinCatv(servicio, t.trx)
            if (!causa) {
                // gestionable: lo corta SmartOLT (T3b); una reconexión abierta ya no toca
                const reconexion = abierta('reconexion')
                if (reconexion) {
                    await new CancelarCorteManual().execute(
                        { solicitud_id: Number(reconexion.id), motivo: 'suspendido' },
                        t.ctx,
                        { trx: t.trx },
                    )
                    return { resultado: 'cancelada', solicitud_id: Number(reconexion.id) }
                }
                return { resultado: 'sin_respaldo', solicitud_id: null }
            }
            const r = await new SolicitarCorteManual().execute(
                { servicio_id: servicio.id, accion: 'corte', causa },
                t.ctx,
                { trx: t.trx },
            )
            return r.creada ? { resultado: 'corte_solicitado', solicitud_id: r.solicitud_id } : sinCambio
        }

        if (servicio.estado === 'activo' || servicio.estado === 'limitado') {
            const corte = abierta('corte')
            if (corte) {
                await new CancelarCorteManual().execute(
                    { solicitud_id: Number(corte.id), motivo: 'reactivado' },
                    t.ctx,
                    { trx: t.trx },
                )
                return { resultado: 'cancelada', solicitud_id: Number(corte.id) }
            }
            if (!cortado || abierta('reconexion')) return sinCambio
            const causa = (await causaSinCatv(servicio, t.trx)) ?? ultimoResuelto!.causa
            const r = await new SolicitarCorteManual().execute(
                { servicio_id: servicio.id, accion: 'reconexion', causa },
                t.ctx,
                { trx: t.trx },
            )
            return r.creada ? { resultado: 'reconexion_solicitada', solicitud_id: r.solicitud_id } : sinCambio
        }
        return sinCambio
    }
}
