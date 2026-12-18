import { DomainAction, type Transaccion } from '#shared/domain_action'
import { servicioParaCorte, type CausaCorteManual } from '#integraciones/equipos/cortes_manuales'
import {
    TABLA_CATV_ORDENES,
    accionDeseada,
    resolverViaCatv,
    type AccionCatv,
    type EstadoCatv,
    type FilaOrdenCatv,
} from '#integraciones/equipos/catv'
import { encolarEquipos } from '#integraciones/equipos/cola'

export interface EntradaSeguirCatvServicio {
    servicio_id: number
    /** id de `audit.outbox` del `servicio.estado_cambiado` (idempotencia); null en un reintento */
    origen_outbox_id: number | null
    origen: 'estado_cambiado' | 'reintento'
}

export interface SalidaSeguirCatvServicio {
    /**
     * `orden_creada`; `repetido` (el mismo evento ya creó su orden); `cancelada` (se canceló una orden
     * pendiente contraria y no hace falta otra); `respaldo` (no hay vía remota: lo pide T3a a Iris);
     * `sin_cambio`.
     */
    resultado: 'orden_creada' | 'repetido' | 'cancelada' | 'respaldo' | 'sin_cambio'
    orden_id: number | null
    accion: AccionCatv | null
    causa: CausaCorteManual | null
}

/**
 * `catv.seguir_servicio` (lotes T3b y T3c, `contratos/tipos-servicio.md` §5.2 y §5 bis): deja el CATV de
 * acuerdo con el estado **actual** del servicio. Solo servicios con el componente `cable` (en un `mixto`,
 * solo esa parte; internet e IPTV nunca llaman a SmartOLT ni al ACS).
 *
 * - `suspendido` → cortar; `activo` o `limitado` → reconectar, solo si Argos lo cortó (el cable no se
 *   limita: pasar de `activo` a `limitado` no hace ninguna llamada, por el límite semanal de SmartOLT).
 * - Idempotente por `origen_outbox_id`: el mismo evento nunca crea dos órdenes.
 * - Una orden contraria aún `pendiente` se cancela (nunca salió); una `en_curso` se respeta y la nueva
 *   espera a que termine.
 * - Sin vía remota (`resolverViaCatv`): no crea nada; el respaldo a Iris lo pide `cortes_manuales.
 *   seguir_servicio` con la misma decisión.
 */
export default class SeguirCatvServicio extends DomainAction<
    EntradaSeguirCatvServicio,
    SalidaSeguirCatvServicio
> {
    readonly nombre = 'catv.seguir_servicio'

    protected async handle(
        input: EntradaSeguirCatvServicio,
        t: Transaccion,
    ): Promise<SalidaSeguirCatvServicio> {
        const nada = { resultado: 'sin_cambio' as const, orden_id: null, accion: null, causa: null }
        const servicio = await servicioParaCorte(t.trx, input.servicio_id, true)
        if (!servicio?.cable) return nada
        t.fijarEmpresa(servicio.empresa_id)
        t.fijarEntidad('servicio', servicio.id)
        if (input.origen_outbox_id !== null) {
            const previa = (await t.trx
                .from(TABLA_CATV_ORDENES)
                .where('origen_outbox_id', input.origen_outbox_id)
                .first()) as FilaOrdenCatv | null
            if (previa) {
                return {
                    resultado: 'repetido',
                    orden_id: Number(previa.id),
                    accion: previa.accion,
                    causa: null,
                }
            }
        }
        const deseada = accionDeseada(servicio.estado)
        if (!deseada) return nada
        const ordenes = (await t.trx
            .from(TABLA_CATV_ORDENES)
            .where('servicio_id', servicio.id)
            .orderBy('id', 'desc')
            .forUpdate()) as FilaOrdenCatv[]
        const abiertas = ordenes.filter((o) => o.estado === 'pendiente' || o.estado === 'en_curso')
        if (abiertas.some((o) => o.accion === deseada)) return { ...nada, accion: deseada }

        let cancelada: FilaOrdenCatv | null = null
        const contraria = abiertas.find((o) => o.accion !== deseada) ?? null
        if (contraria?.estado === 'pendiente') {
            await t.trx
                .from(TABLA_CATV_ORDENES)
                .where('id', contraria.id)
                .update({ estado: 'cancelada', updated_at: new Date(), version: contraria.version + 1 })
            await t.registrarCambios(
                { tipo: 'catv_orden', id: Number(contraria.id) },
                { estado: contraria.estado },
                { estado: 'cancelada' },
            )
            cancelada = contraria
        }
        const enCursoContraria = contraria?.estado === 'en_curso'

        const equipo = (await t.trx
            .from('integraciones.equipos_servicio')
            .where('servicio_id', servicio.id)
            .select('catv_estado')
            .first()) as { catv_estado: EstadoCatv | null } | null
        const catv = equipo?.catv_estado ?? null
        const ultimaAplicada = ordenes.find((o) => o.estado === 'aplicado') ?? null
        const forzar = input.origen === 'reintento'
        const necesita =
            forzar ||
            enCursoContraria ||
            (deseada === 'cortar'
                ? catv !== 'deshabilitado' && catv !== 'no_soportado'
                : catv === 'deshabilitado' || (ultimaAplicada?.accion === 'cortar' && catv !== 'habilitado'))
        if (!necesita) {
            return cancelada
                ? {
                      resultado: 'cancelada',
                      orden_id: Number(cancelada.id),
                      accion: cancelada.accion,
                      causa: null,
                  }
                : nada
        }

        const via = await resolverViaCatv(servicio, t.trx)
        if (via.via === 'respaldo') {
            return { resultado: 'respaldo', orden_id: null, accion: deseada, causa: via.causa }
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
                accion: deseada,
                origen: input.origen,
                origen_outbox_id: input.origen_outbox_id,
                request_id: t.ctx.requestId,
            })
            .returning('*')) as FilaOrdenCatv[]
        await t.registrarCambios({ tipo: 'catv_orden', id: Number(fila!.id) }, null, {
            servicio_id: servicio.id,
            via: via.via,
            accion: deseada,
            estado: 'pendiente',
        })
        t.alConfirmar(() => encolarEquipos('catv', 0))
        return { resultado: 'orden_creada', orden_id: Number(fila!.id), accion: deseada, causa: null }
    }
}
