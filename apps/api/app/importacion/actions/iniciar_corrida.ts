import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { TABLA_CORRIDAS, type FilaCorrida } from '#importacion/corridas'

/**
 * `importacion.iniciar_corrida` (sistema; worker `importacion`): pasa una corrida `en_cola` a
 * `corriendo`. Devuelve false si ya no estaba en cola (otra instancia la tomó o terminó).
 */
export default class IniciarCorrida extends DomainAction<{ id: number }, { iniciada: boolean }> {
    readonly nombre = 'importacion.iniciar_corrida'

    protected async handle(input: { id: number }, t: Transaccion): Promise<{ iniciada: boolean }> {
        t.fijarEntidad('corrida_importacion', input.id)
        const fila = (await t.trx
            .from(TABLA_CORRIDAS)
            .where('id', input.id)
            .forUpdate()
            .first()) as FilaCorrida | null
        if (!fila) throw new NoEncontrado(`La corrida ${input.id} no existe`)
        t.fijarEmpresa(Number(fila.empresa_id))
        if (fila.estado !== 'en_cola') return { iniciada: false }
        await t.trx
            .from(TABLA_CORRIDAS)
            .where('id', input.id)
            .update({ estado: 'corriendo', iniciada_en: new Date(), updated_at: new Date(), fase: 'leyendo' })
        return { iniciada: true }
    }
}
