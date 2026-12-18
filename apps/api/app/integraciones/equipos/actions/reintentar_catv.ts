import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Problema } from '#shared/errores'
import { ProblemaConExtensiones } from '#integraciones/equipos/equipos'
import { servicioParaCorte } from '#integraciones/equipos/cortes_manuales'
import { TABLA_CATV_ORDENES, accionDeseada, type FilaOrdenCatv } from '#integraciones/equipos/catv'
import SeguirCatvServicio from '#integraciones/equipos/actions/seguir_catv_servicio'

export interface EntradaReintentarCatv {
    servicio_id: number
}

export interface SalidaReintentarCatv {
    orden_id: number
    accion: 'cortar' | 'reconectar'
}

/**
 * `catv.reintentar` (`POST /servicios/:id/catv/reintentar`; `contratos/tipos-servicio.md` §5.3): vuelve a
 * pedir el corte o la reconexión del CATV según el estado actual del servicio, por la vía de ahora
 * (SmartOLT, el ACS), después de una orden `fallido` o `derivada` (p. ej. tras cargar la ruta TR-069 del
 * modelo o encender la instancia).
 *
 * - `422 servicio_sin_cable`: el servicio no tiene el componente `cable`.
 * - `409 catv_orden_en_curso`: ya hay una orden abierta. `409 catv_sin_fallo`: la última no falló.
 * - `409 catv_sin_accion`: el estado del servicio no pide cortar ni reconectar (`retirado`, pendiente).
 * - `409 catv_sin_via`: ni SmartOLT ni el ACS pueden (`extensions.causa`): queda el respaldo a Iris.
 */
export default class ReintentarCatv extends DomainAction<EntradaReintentarCatv, SalidaReintentarCatv> {
    readonly nombre = 'catv.reintentar'

    protected async handle(input: EntradaReintentarCatv, t: Transaccion): Promise<SalidaReintentarCatv> {
        const servicio = await servicioParaCorte(t.trx, input.servicio_id, true)
        if (!servicio) throw new Problema(404, 'no_encontrado', 'Servicio no encontrado')
        t.fijarEmpresa(servicio.empresa_id)
        t.fijarEntidad('servicio', servicio.id)
        if (!servicio.cable) {
            throw new Problema(
                422,
                'servicio_sin_cable',
                'Sin cable',
                'El servicio no tiene el componente cable',
            )
        }
        const ultima = (await t.trx
            .from(TABLA_CATV_ORDENES)
            .where('servicio_id', servicio.id)
            .orderBy('id', 'desc')
            .first()) as FilaOrdenCatv | null
        const abierta = (await t.trx
            .from(TABLA_CATV_ORDENES)
            .where('servicio_id', servicio.id)
            .whereIn('estado', ['pendiente', 'en_curso'])
            .first()) as FilaOrdenCatv | null
        if (abierta) {
            throw new Problema(
                409,
                'catv_orden_en_curso',
                'Orden en curso',
                'Ya hay una orden de CATV abierta para este servicio',
            )
        }
        if (!ultima || (ultima.estado !== 'fallido' && ultima.estado !== 'derivada')) {
            throw new Problema(
                409,
                'catv_sin_fallo',
                'Nada que reintentar',
                'La última orden de CATV no falló',
            )
        }
        if (!accionDeseada(servicio.estado)) {
            throw new Problema(
                409,
                'catv_sin_accion',
                'Nada que hacer',
                `Un servicio ${servicio.estado} no pide cortar ni reconectar el CATV`,
            )
        }
        const r = await new SeguirCatvServicio().execute(
            { servicio_id: servicio.id, origen_outbox_id: null, origen: 'reintento' },
            t.ctx,
            { trx: t.trx },
        )
        if (r.resultado === 'respaldo') {
            throw new ProblemaConExtensiones(
                409,
                'catv_sin_via',
                'Sin corte remoto',
                `Ni SmartOLT ni el ACS pueden hacerlo (${r.causa}); queda el respaldo a Iris`,
                { causa: r.causa },
            )
        }
        if (r.resultado !== 'orden_creada' || r.orden_id === null || r.accion === null) {
            throw new Problema(
                409,
                'catv_orden_en_curso',
                'Orden en curso',
                'No se pudo crear la orden de CATV',
            )
        }
        return { orden_id: r.orden_id, accion: r.accion }
    }
}
