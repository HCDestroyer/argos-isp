import { DomainAction, type Transaccion } from '#shared/domain_action'
import {
    TABLA_OMITIDOS,
    instanciaParaTraer,
    type TipoElemento,
} from '#integraciones/equipos/smartolt_configuracion'

export interface EntradaOmitir {
    instancia_id: number
    tipo: TipoElemento
    smartolt_id: string
    nombre?: string | null
}

/**
 * `smartolt.omitir_siempre` (`POST …/instancias/:id/omitidos`, pedido 10): «Omitir siempre» un
 * elemento de SmartOLT: la lectura ya no lo sugiere y lo cuenta en `ocultos`. Idempotente.
 */
export default class OmitirSiempreSmartOlt extends DomainAction<EntradaOmitir, { creado: boolean }> {
    readonly nombre = 'smartolt.omitir_siempre'

    protected async handle(input: EntradaOmitir, t: Transaccion): Promise<{ creado: boolean }> {
        const { fila } = await instanciaParaTraer(t.ctx, input.instancia_id, t.trx)
        t.fijarEntidad('instancia_smartolt', input.instancia_id)
        t.fijarEmpresa(fila.empresa_id === null ? null : Number(fila.empresa_id))
        const filas = (await t.trx
            .insertQuery()
            .table(TABLA_OMITIDOS)
            .insert({
                instancia_id: input.instancia_id,
                tipo: input.tipo,
                smartolt_id: input.smartolt_id,
                nombre: input.nombre ?? null,
                omitido_por_id:
                    t.ctx.actor.tipo === 'sistema' || t.ctx.actor.tipo === 'cliente' ? null : t.ctx.actor.id,
            })
            .knexQuery.onConflict(['instancia_id', 'tipo', 'smartolt_id'])
            .ignore()
            .returning('id')) as Array<{ id: number }>
        if (filas.length > 0) {
            await t.registrarCambios({ tipo: 'omitido_smartolt', id: Number(filas[0]!.id) }, null, {
                tipo: input.tipo,
                smartolt_id: input.smartolt_id,
                nombre: input.nombre ?? null,
            })
        }
        return { creado: filas.length > 0 }
    }
}

/** `smartolt.volver_a_sugerir` (`DELETE …/omitidos?tipo=&smartolt_id=`): deja de omitirlo siempre. */
export class VolverASugerirSmartOlt extends DomainAction<
    Omit<EntradaOmitir, 'nombre'>,
    { quitado: boolean }
> {
    readonly nombre = 'smartolt.volver_a_sugerir'

    protected async handle(
        input: Omit<EntradaOmitir, 'nombre'>,
        t: Transaccion,
    ): Promise<{ quitado: boolean }> {
        const { fila } = await instanciaParaTraer(t.ctx, input.instancia_id, t.trx)
        t.fijarEntidad('instancia_smartolt', input.instancia_id)
        t.fijarEmpresa(fila.empresa_id === null ? null : Number(fila.empresa_id))
        const antes = await t.trx
            .from(TABLA_OMITIDOS)
            .where({ instancia_id: input.instancia_id, tipo: input.tipo, smartolt_id: input.smartolt_id })
            .first()
        if (!antes) return { quitado: false }
        await t.trx.from(TABLA_OMITIDOS).where('id', antes.id).delete()
        await t.registrarCambios(
            { tipo: 'omitido_smartolt', id: Number(antes.id) },
            { tipo: antes.tipo, smartolt_id: antes.smartolt_id, nombre: antes.nombre },
            null,
        )
        return { quitado: true }
    }
}
