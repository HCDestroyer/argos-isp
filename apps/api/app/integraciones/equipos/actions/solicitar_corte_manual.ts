import { DomainAction, type Transaccion } from '#shared/domain_action'
import {
    TABLA_CORTES_MANUALES,
    corteAbierto,
    irisRecibeCortes,
    payloadCorteManual,
    servicioParaCorte,
    type AccionCorteManual,
    type CausaCorteManual,
    type FilaCorteManual,
} from '#integraciones/equipos/cortes_manuales'
import CancelarCorteManual from '#integraciones/equipos/actions/cancelar_corte_manual'

export interface EntradaSolicitarCorteManual {
    servicio_id: number
    accion: AccionCorteManual
    causa: CausaCorteManual
    /** la orden de SmartOLT que se derivó (lote T3b), o null si no hubo */
    catv_orden_id?: number | null
    /**
     * Iris 0.15.1 §13.4: el servicio acaba de perder el cable con `cambiar-tipo`; solo con `accion: corte`
     * se pide aunque ya no tenga el componente
     */
    cable_quitado?: boolean
}

export interface SalidaSolicitarCorteManual {
    solicitud_id: number | null
    /** false: ya había una abierta para el servicio y la acción (se devuelve esa), o no aplica */
    creada: boolean
    estado: FilaCorteManual['estado'] | null
}

/**
 * `cortes_manuales.solicitar` (lote T3a, `contratos/tipos-servicio.md` §6; contrato Iris 0.15.0 §13.2):
 * pide a Iris que corte o reconecte el CATV en campo porque SmartOLT no puede. Anidada (consumidor de
 * `servicio.estado_cambiado`, la respuesta de Iris y, con T3b, la orden de SmartOLT derivada).
 *
 * - Solo servicios con el componente `cable` (en un `mixto`, solo esa parte, B8), salvo el corte de un
 *   servicio que acaba de perder el cable con `cambiar-tipo` (`cable_quitado`, Iris 0.15.1 §13.4).
 * - Una abierta por servicio y acción: si ya existe, la devuelve sin crear otra (también por el índice
 *   único). Una abierta de la acción contraria se cancela antes (`cortes_manuales.cancelar`).
 * - Estado `solicitada` si hay un Iris ≥ 0.15.0 con la marca `corte_manual` y destino de webhooks; si
 *   no, `sin_iris` (alerta interna de notify, sin cola en Argos).
 * - Emite `servicio.corte_manual_solicitado` (`version` 1). Sin nombre, teléfono ni dirección.
 */
export default class SolicitarCorteManual extends DomainAction<
    EntradaSolicitarCorteManual,
    SalidaSolicitarCorteManual
> {
    readonly nombre = 'cortes_manuales.solicitar'

    protected async handle(
        input: EntradaSolicitarCorteManual,
        t: Transaccion,
    ): Promise<SalidaSolicitarCorteManual> {
        const servicio = await servicioParaCorte(t.trx, input.servicio_id, true)
        const sinCableAlCortar = input.cable_quitado === true && input.accion === 'corte'
        if (!servicio || (!servicio.cable && !sinCableAlCortar)) {
            return { solicitud_id: null, creada: false, estado: null }
        }
        t.fijarEmpresa(servicio.empresa_id)
        t.fijarEntidad('servicio', servicio.id)
        const abiertas = (await t.trx
            .from(TABLA_CORTES_MANUALES)
            .where('servicio_id', servicio.id)
            .whereIn('estado', ['solicitada', 'en_curso', 'sin_iris'])
            .whereNull('cancelada_en')
            .forUpdate()) as FilaCorteManual[]
        const misma = abiertas.find((f) => f.accion === input.accion)
        if (misma) return { solicitud_id: Number(misma.id), creada: false, estado: misma.estado }
        for (const contraria of abiertas.filter((f) => corteAbierto(f))) {
            await new CancelarCorteManual().execute(
                {
                    solicitud_id: Number(contraria.id),
                    motivo: input.accion === 'corte' ? 'suspendido' : 'reactivado',
                },
                t.ctx,
                { trx: t.trx },
            )
        }
        const estado = (await irisRecibeCortes(t.trx)) ? 'solicitada' : 'sin_iris'
        const [fila] = (await t.trx
            .table(TABLA_CORTES_MANUALES)
            .insert({
                empresa_id: servicio.empresa_id,
                servicio_id: servicio.id,
                cliente_id: servicio.cliente_id,
                catv_orden_id: input.catv_orden_id ?? null,
                accion: input.accion,
                causa: input.causa,
                estado,
            })
            .returning('*')) as FilaCorteManual[]
        await t.registrarCambios({ tipo: 'corte_manual', id: Number(fila!.id) }, null, {
            servicio_id: servicio.id,
            accion: input.accion,
            causa: input.causa,
            estado,
        })
        await t.emit('servicio.corte_manual_solicitado', payloadCorteManual(fila!))
        return { solicitud_id: Number(fila!.id), creada: true, estado }
    }
}
