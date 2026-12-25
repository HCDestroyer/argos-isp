import { exigirAccesoTotalRespaldos } from '#operacion/respaldos/alcance'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado, ValidacionFallida } from '#shared/errores'
import { usuarioDelActor } from '#shared/contexto'
import { agente } from '#operacion/respaldos/agente'
import type { FilaRespaldo } from '#operacion/respaldos/registro'

/**
 * `respaldos.borrar` (E4): borra un respaldo **manual** del servicio `backup` (local y la copia remota si
 * hay) y deja la fila `borrado` con quién y cuándo. Los automáticos no se borran a mano: los limpia la
 * retención (409 `respaldo_automatico`).
 *
 * Confirmación: `confirmacion` debe ser la clave del respaldo (`argosisp-<marca>-manual`), como al
 * escribirla en el diálogo; si no, 422. `motivo` (5 a 500 caracteres, lo valida la ruta) queda en
 * `audit.acciones` (entrada y anotación) y en el evento. Si el archivo ya no estaba en el servicio, igual
 * queda borrado. Emite `respaldo.borrado`.
 */
export interface EntradaBorrarRespaldo {
    respaldo_id: number
    confirmacion: string
    motivo: string
}

export interface SalidaBorrarRespaldo {
    id: number
    remoto: string
    archivos: number
}

export default class BorrarRespaldo extends DomainAction<EntradaBorrarRespaldo, SalidaBorrarRespaldo> {
    readonly nombre = 'respaldos.borrar'

    protected async handle(input: EntradaBorrarRespaldo, t: Transaccion): Promise<SalidaBorrarRespaldo> {
        t.fijarEntidad('respaldo', input.respaldo_id)
        await exigirAccesoTotalRespaldos(t.ctx, t.trx)
        const fila = (await t.trx
            .from('core.respaldos')
            .where('id', input.respaldo_id)
            .forUpdate()
            .first()) as FilaRespaldo | null
        if (!fila) throw new NoEncontrado('El respaldo no existe')
        if (fila.origen !== 'manual') {
            throw new Conflicto(
                'Los respaldos automáticos los borra la retención; no se borran a mano',
                'respaldo_automatico',
                'Respaldo automático',
            )
        }
        if (fila.estado !== 'listo' || !fila.clave) {
            throw new Conflicto(
                `El respaldo está ${fila.estado.replace('_', ' ')}: solo se borra uno listo`,
                'respaldo_no_disponible',
                'Respaldo no disponible',
            )
        }
        if (input.confirmacion !== fila.clave) {
            throw new ValidacionFallida([
                {
                    field: 'confirmacion',
                    message: `Escribe ${fila.clave} para confirmar`,
                    rule: 'confirmacion',
                },
            ])
        }
        const r = await agente.borrar(fila.clave)
        const usuario = usuarioDelActor(t.ctx.actor)
        await t.trx
            .from('core.respaldos')
            .where('id', fila.id)
            .update({
                estado: 'borrado',
                borrado_por: usuario,
                borrado_en: new Date(),
                aviso:
                    r.remoto === 'fallo'
                        ? 'La copia remota no se pudo borrar; bórrala en el destino remoto'
                        : fila.aviso,
                actualizado_en: new Date(),
            })
        await t.registrarCambios(
            { tipo: 'respaldo', id: Number(fila.id) },
            { estado: 'listo' },
            { estado: 'borrado' },
        )
        await t.emit('respaldo.borrado', {
            respaldo_id: Number(fila.id),
            clave: fila.clave,
            usuario_id: usuario,
            motivo: input.motivo,
        })
        t.anotarAuditoria({
            clave: fila.clave,
            motivo: input.motivo,
            archivos: r.borrados.length,
            remoto: r.remoto,
        })
        return { id: Number(fila.id), remoto: r.remoto, archivos: r.borrados.length }
    }
}
