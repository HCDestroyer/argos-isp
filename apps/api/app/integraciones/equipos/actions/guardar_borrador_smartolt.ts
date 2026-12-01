import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ConflictoVersion, NoEncontrado } from '#shared/errores'
import {
    TABLA_BORRADORES,
    instanciaParaTraer,
    leerBorrador,
    leerLectura,
    vistaBorrador,
    type FilaBorrador,
    type VistaBorrador,
} from '#integraciones/equipos/smartolt_configuracion'

export interface EntradaGuardarBorrador {
    instancia_id: number
    /** 0 = no hay borrador aún */
    version: number
    paso: FilaBorrador['paso']
    elecciones: Array<Record<string, unknown>>
    lectura_id?: number | null
    huella?: string | null
}

/**
 * `smartolt.guardar_borrador` (`PUT /integraciones/smartolt/instancias/:id/borrador`, pedido 9): la
 * traída a medias, **una por cuenta** (decisión del PM): la ve y la retoma cualquiera con permiso, con
 * quién la guardó. `version` (0 la primera vez; 409 si otro la guardó antes). En Postgres, nunca en
 * memoria (varias instancias de la API).
 */
export default class GuardarBorradorSmartOlt extends DomainAction<EntradaGuardarBorrador, VistaBorrador> {
    readonly nombre = 'smartolt.guardar_borrador'

    protected async handle(input: EntradaGuardarBorrador, t: Transaccion): Promise<VistaBorrador> {
        const { fila, empresaId } = await instanciaParaTraer(t.ctx, input.instancia_id, t.trx, {
            bloquear: true,
        })
        t.fijarEntidad('instancia_smartolt', input.instancia_id)
        t.fijarEmpresa(fila.empresa_id === null ? null : Number(fila.empresa_id))
        if (input.lectura_id) {
            const lectura = await leerLectura(input.lectura_id, t.trx)
            if (!lectura || lectura.instancia_id !== input.instancia_id) {
                throw new NoEncontrado(`La lectura ${input.lectura_id} no existe`)
            }
        }
        const antes = await leerBorrador(input.instancia_id, t.trx)
        if ((antes?.version ?? 0) !== input.version) {
            throw new ConflictoVersion('borrador de SmartOLT', input.instancia_id)
        }
        const datos = {
            paso: input.paso,
            elecciones: JSON.stringify(input.elecciones),
            empresa_id: empresaId,
            lectura_id: input.lectura_id ?? null,
            huella: input.huella ?? null,
            guardado_por_id:
                t.ctx.actor.tipo === 'sistema' || t.ctx.actor.tipo === 'cliente' ? null : t.ctx.actor.id,
            guardado_en: new Date(),
            version: input.version + 1,
        }
        if (antes) await t.trx.from(TABLA_BORRADORES).where('instancia_id', input.instancia_id).update(datos)
        else await t.trx.table(TABLA_BORRADORES).insert({ instancia_id: input.instancia_id, ...datos })
        await t.registrarCambios(
            { tipo: 'borrador_smartolt', id: input.instancia_id },
            antes
                ? {
                      paso: antes.paso,
                      elecciones: (antes.elecciones ?? []).length,
                      lectura_id: antes.lectura_id,
                  }
                : null,
            { paso: input.paso, elecciones: input.elecciones.length, lectura_id: input.lectura_id ?? null },
        )
        return vistaBorrador((await leerBorrador(input.instancia_id, t.trx))!, t.trx)
    }
}

/** `smartolt.descartar_borrador` (`DELETE …/borrador`): «Descartar» la traída a medias (204 aunque no haya). */
export class DescartarBorradorSmartOlt extends DomainAction<{ instancia_id: number }, void> {
    readonly nombre = 'smartolt.descartar_borrador'

    protected async handle(input: { instancia_id: number }, t: Transaccion): Promise<void> {
        const { fila } = await instanciaParaTraer(t.ctx, input.instancia_id, t.trx)
        t.fijarEntidad('instancia_smartolt', input.instancia_id)
        t.fijarEmpresa(fila.empresa_id === null ? null : Number(fila.empresa_id))
        const antes = await leerBorrador(input.instancia_id, t.trx)
        if (!antes) return
        await t.trx.from(TABLA_BORRADORES).where('instancia_id', input.instancia_id).delete()
        await t.registrarCambios(
            { tipo: 'borrador_smartolt', id: input.instancia_id },
            { paso: antes.paso, elecciones: (antes.elecciones ?? []).length, lectura_id: antes.lectura_id },
            null,
        )
    }
}
