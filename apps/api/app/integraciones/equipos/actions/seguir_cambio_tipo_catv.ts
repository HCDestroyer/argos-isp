import { DomainAction, type Transaccion } from '#shared/domain_action'
import { servicioParaCorte, type CausaCorteManual } from '#integraciones/equipos/cortes_manuales'
import {
    TABLA_CATV_ORDENES,
    accionRespaldo,
    resolverViaCatv,
    type AccionCatv,
    type FilaOrdenCatv,
} from '#integraciones/equipos/catv'
import { encolarEquipos } from '#integraciones/equipos/cola'
import SolicitarCorteManual from '#integraciones/equipos/actions/solicitar_corte_manual'

export interface EntradaSeguirCambioTipoCatv {
    servicio_id: number
    /** `reconectar` si `cambiar-tipo` agregó el cable; `cortar` si lo quitó */
    accion: AccionCatv
}

export interface SalidaSeguirCambioTipoCatv {
    /**
     * `orden_creada` (SmartOLT o ACS); `respaldo` (sin vía remota: solicitud de corte manual a Iris);
     * `ya_abierta` (ya había una orden abierta de esa acción); `no_aplica` (el servicio no coincide con la
     * acción: `reconectar` sin cable, o `cortar` con el cable todavía en el plan).
     */
    resultado: 'orden_creada' | 'respaldo' | 'ya_abierta' | 'no_aplica'
    orden_id: number | null
    solicitud_id: number | null
    causa: CausaCorteManual | null
}

/**
 * `catv.seguir_cambio_tipo` (contrato Iris 0.15.1 §13.4, `contratos/tipos-servicio.md` §5): orden explícita
 * del motor de CATV cuando `servicios.cambiar_tipo` agrega o quita el componente `cable` de un servicio
 * activo. Anidada, en la misma transacción que el cambio de plan.
 *
 * - **Agrega cable** (`reconectar`): enciende el CATV por la vía del servicio (SmartOLT o el ACS, §5 bis),
 *   aunque Argos no lo haya cortado antes (la ONU pudo tenerlo apagado de fábrica).
 * - **Quita cable** (`cortar`): lo apaga aunque el servicio ya no tenga el componente; la orden lleva
 *   origen `cambio_tipo` y `catv.procesar_ordenes` la sigue (derivación y respaldo) con
 *   `accionDeseadaDeServicio`, que pide el corte para un servicio sin cable.
 * - Sin vía remota (sin ONU, SmartOLT o el ACS no operativos, CATV no soportado o el modelo sin ruta):
 *   pide el corte o la reconexión manual a Iris (§13.2, `servicio.corte_manual_solicitado`).
 * - Una orden contraria aún `pendiente` se cancela; una `en_curso` se respeta y la nueva espera.
 */
export default class SeguirCambioTipoCatv extends DomainAction<
    EntradaSeguirCambioTipoCatv,
    SalidaSeguirCambioTipoCatv
> {
    readonly nombre = 'catv.seguir_cambio_tipo'

    protected async handle(
        input: EntradaSeguirCambioTipoCatv,
        t: Transaccion,
    ): Promise<SalidaSeguirCambioTipoCatv> {
        const nada = { orden_id: null, solicitud_id: null, causa: null }
        const servicio = await servicioParaCorte(t.trx, input.servicio_id, true)
        if (!servicio) return { resultado: 'no_aplica', ...nada }
        t.fijarEmpresa(servicio.empresa_id)
        t.fijarEntidad('servicio', servicio.id)
        // la acción tiene que coincidir con el plan ya cambiado
        if ((input.accion === 'reconectar') !== servicio.cable) return { resultado: 'no_aplica', ...nada }

        const ordenes = (await t.trx
            .from(TABLA_CATV_ORDENES)
            .where('servicio_id', servicio.id)
            .whereIn('estado', ['pendiente', 'en_curso'])
            .orderBy('id', 'desc')
            .forUpdate()) as FilaOrdenCatv[]
        const misma = ordenes.find((o) => o.accion === input.accion)
        if (misma) return { resultado: 'ya_abierta', ...nada, orden_id: Number(misma.id) }
        for (const contraria of ordenes.filter((o) => o.estado === 'pendiente')) {
            await t.trx
                .from(TABLA_CATV_ORDENES)
                .where('id', contraria.id)
                .update({ estado: 'cancelada', updated_at: new Date(), version: contraria.version + 1 })
            await t.registrarCambios(
                { tipo: 'catv_orden', id: Number(contraria.id) },
                { estado: contraria.estado },
                { estado: 'cancelada' },
            )
        }

        const via = await resolverViaCatv(servicio, t.trx)
        if (via.via === 'respaldo') {
            const r = await new SolicitarCorteManual().execute(
                {
                    servicio_id: servicio.id,
                    accion: accionRespaldo(input.accion),
                    causa: via.causa,
                    cable_quitado: input.accion === 'cortar',
                },
                t.ctx,
                { trx: t.trx },
            )
            return { resultado: 'respaldo', orden_id: null, solicitud_id: r.solicitud_id, causa: via.causa }
        }
        const [fila] = (await t.trx
            .table(TABLA_CATV_ORDENES)
            .insert({
                empresa_id: servicio.empresa_id,
                servicio_id: servicio.id,
                via: via.via,
                smartolt_instancia_id: via.via === 'smartolt' ? via.instanciaId : null,
                onu_external_id: via.via === 'smartolt' ? via.externo : null,
                acs_device_id: via.via === 'acs' ? via.dispositivo : null,
                acs_modelo_id: via.via === 'acs' ? via.modelo.id : null,
                accion: input.accion,
                origen: 'cambio_tipo',
                request_id: t.ctx.requestId,
            })
            .returning('*')) as FilaOrdenCatv[]
        await t.registrarCambios({ tipo: 'catv_orden', id: Number(fila!.id) }, null, {
            servicio_id: servicio.id,
            via: via.via,
            accion: input.accion,
            estado: 'pendiente',
            origen: 'cambio_tipo',
        })
        t.alConfirmar(() => encolarEquipos('catv', 0))
        return { resultado: 'orden_creada', ...nada, orden_id: Number(fila!.id) }
    }
}
