import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { TABLA_CORRIDAS, type FilaCorrida } from '#importacion/corridas'
import type { ReporteImportacion } from '#importacion/reporte'

export interface EntradaTerminarCorrida {
    id: number
    estado: 'terminada' | 'fallida'
    /** el reporte de la corrida (también en una fallida por claves pendientes: sus `claves_routers`) */
    reporte?: ReporteImportacion | null
    error_codigo?: string | null
    error?: string | null
}

/**
 * `importacion.terminar_corrida` (sistema; worker `importacion`): cierra una corrida `corriendo` como
 * `terminada` (con su reporte) o `fallida` (código y mensaje; una real fallida no guardó nada: la
 * importación es una sola transacción). La auditoría guarda solo el resultado, no el reporte.
 */
export default class TerminarCorrida extends DomainAction<EntradaTerminarCorrida, { estado: string }> {
    readonly nombre = 'importacion.terminar_corrida'
    protected override readonly camposEntradaOcultos = ['reporte']

    protected async handle(input: EntradaTerminarCorrida, t: Transaccion): Promise<{ estado: string }> {
        t.fijarEntidad('corrida_importacion', input.id)
        const fila = (await t.trx
            .from(TABLA_CORRIDAS)
            .where('id', input.id)
            .forUpdate()
            .first()) as FilaCorrida | null
        if (!fila) throw new NoEncontrado(`La corrida ${input.id} no existe`)
        t.fijarEmpresa(Number(fila.empresa_id))
        if (fila.estado === 'terminada' || fila.estado === 'fallida') return { estado: fila.estado }
        await t.trx
            .from(TABLA_CORRIDAS)
            .where('id', input.id)
            .update({
                estado: input.estado,
                reporte: input.reporte ? JSON.stringify(input.reporte) : null,
                error_codigo: input.estado === 'fallida' ? (input.error_codigo ?? 'error') : null,
                error: input.estado === 'fallida' ? (input.error ?? null) : null,
                terminada_en: new Date(),
                updated_at: new Date(),
            })
        t.anotarAuditoria({
            modo: input.reporte?.modo ?? null,
            servicios: input.reporte?.resumen.servicios ?? null,
            claves_nuevas: input.reporte?.diferencias.claves_nuevas.length ?? null,
        })
        return { estado: input.estado }
    }
}
