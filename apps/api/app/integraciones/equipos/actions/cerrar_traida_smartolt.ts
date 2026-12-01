import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { TABLA_TRAIDAS } from '#integraciones/equipos/smartolt_configuracion'
import { elementosDe, leerTraida, type FilaTraida } from '#integraciones/equipos/smartolt_traidas'

/**
 * `smartolt.cerrar_traida` (worker): cuando ya no queda nada pendiente, cierra la traída como
 * `terminada` o `con_fallos` y emite `smartolt.configuracion_traida`. Con algo pendiente no hace nada.
 */
export default class CerrarTraidaSmartOlt extends DomainAction<
    { id: number },
    { estado: FilaTraida['estado'] }
> {
    readonly nombre = 'smartolt.cerrar_traida'

    protected auditarExito(salida: { estado: FilaTraida['estado'] }): boolean {
        return salida.estado !== 'en_proceso'
    }

    protected async handle(input: { id: number }, t: Transaccion): Promise<{ estado: FilaTraida['estado'] }> {
        const traida = await leerTraida(input.id, t.trx, { bloquear: true })
        if (!traida) throw new NoEncontrado(`La traída ${input.id} no existe`)
        t.fijarEntidad('traida_smartolt', traida.id)
        t.fijarEmpresa(traida.empresa_id === null ? null : Number(traida.empresa_id))
        if (traida.estado !== 'en_proceso') return { estado: traida.estado }
        const elementos = await elementosDe(traida.id, t.trx)
        if (elementos.some((e) => e.estado === 'pendiente')) return { estado: 'en_proceso' }
        const n = (estado: string) => elementos.filter((e) => e.estado === estado).length
        const estado = n('fallido') > 0 ? 'con_fallos' : 'terminada'
        await t.trx
            .from(TABLA_TRAIDAS)
            .where('id', traida.id)
            .update({ estado, terminada_en: new Date(), proximo_intento_en: null })
        await t.emit('smartolt.configuracion_traida', {
            traida_id: traida.id,
            instancia_id: traida.instancia_id,
            empresa_id: traida.empresa_id === null ? null : Number(traida.empresa_id),
            estado,
            hechos: n('hecho'),
            fallidos: n('fallido'),
            omitidos: n('omitido'),
        })
        return { estado }
    }
}
