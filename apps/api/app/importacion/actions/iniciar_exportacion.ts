import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { TABLA_EXPORTACIONES, type FilaExportacion } from '#importacion/exportacion/registro'

/**
 * `exportaciones.iniciar` (sistema; worker `importacion` o `pnpm exportar`): pasa una exportación
 * `en_cola` a `generando`. Devuelve false si ya no estaba en cola (otra instancia la tomó o terminó).
 */
export default class IniciarExportacion extends DomainAction<{ id: number }, { iniciada: boolean }> {
    readonly nombre = 'exportaciones.iniciar'

    protected async handle(input: { id: number }, t: Transaccion): Promise<{ iniciada: boolean }> {
        t.fijarEntidad('exportacion', input.id)
        const fila = (await t.trx
            .from(TABLA_EXPORTACIONES)
            .where('id', input.id)
            .forUpdate()
            .first()) as FilaExportacion | null
        if (!fila) throw new NoEncontrado(`La exportación ${input.id} no existe`)
        t.fijarEmpresa(Number(fila.empresa_id))
        if (fila.estado !== 'en_cola') return { iniciada: false }
        await t.trx
            .from(TABLA_EXPORTACIONES)
            .where('id', input.id)
            .update({ estado: 'generando', iniciada_en: new Date(), updated_at: new Date() })
        return { iniciada: true }
    }
}
