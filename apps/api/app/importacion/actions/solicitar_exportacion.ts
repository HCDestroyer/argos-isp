import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto } from '#shared/errores'
import { usuarioDelActor } from '#shared/contexto'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { TABLA_EXPORTACIONES, type FormatoExportacion } from '#importacion/exportacion/registro'

export interface EntradaSolicitarExportacion {
    formato?: FormatoExportacion
}

export interface SalidaSolicitarExportacion {
    id: number
    estado: 'en_cola'
}

/**
 * `exportar.datos` (fase X de `contratos/respaldos-y-migracion.md` §5.2; panel `POST /exportaciones` o
 * `pnpm exportar`): pide la exportación portable de la **empresa activa**. La deja `en_cola`; la genera
 * `importacion-worker` (o el comando, en la misma consola). Una sola en cola o generándose por empresa
 * (índice único parcial, vale entre instancias): la segunda responde 409 `exportacion_en_curso`.
 * Sin evento propio: `exportacion.generada` sale al terminar.
 */
export default class SolicitarExportacion extends DomainAction<
    EntradaSolicitarExportacion,
    SalidaSolicitarExportacion
> {
    readonly nombre = 'exportar.datos'

    protected async handle(
        input: EntradaSolicitarExportacion,
        t: Transaccion,
    ): Promise<SalidaSolicitarExportacion> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        let id: number
        try {
            id = await t.trx.transaction(async (sp) => {
                const [fila] = await sp
                    .table(TABLA_EXPORTACIONES)
                    .insert({
                        empresa_id: empresaId,
                        formato: input.formato ?? 'csv',
                        estado: 'en_cola',
                        solicitada_por: usuarioDelActor(t.ctx.actor),
                        canal: t.ctx.canal,
                        request_id: t.ctx.requestId,
                    })
                    .returning('id')
                return Number((fila as { id: number }).id)
            })
        } catch (error) {
            if ((error as { constraint?: string }).constraint === 'exportaciones_una_activa_por_empresa') {
                throw new Conflicto(
                    'Ya hay una exportación de esta empresa en cola o generándose; espera a que termine',
                    'exportacion_en_curso',
                    'Exportación en curso',
                )
            }
            throw error
        }
        t.fijarEntidad('exportacion', id)
        return { id, estado: 'en_cola' }
    }
}
