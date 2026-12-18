import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { TABLA_MODELOS_CATV, type FilaModeloCatv } from '#integraciones/equipos/catv'

/**
 * `acs.eliminar_modelo_catv` (lote T3c): quita la ruta TR-069 del CATV de un modelo. Sus servicios dejan
 * de cortarse por el ACS y pasan al respaldo a Iris (`acs_sin_parametro`); una orden pendiente del modelo
 * se deriva al salir. Diff en `audit.cambios` y `equipos.config_cambiada`.
 */
export default class EliminarModeloCatvAcs extends DomainAction<{ id: number }, { eliminado: true }> {
    readonly nombre = 'acs.eliminar_modelo_catv'

    protected async handle(input: { id: number }, t: Transaccion): Promise<{ eliminado: true }> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        t.fijarEmpresa(empresaId)
        const fila = (await t.trx
            .from(TABLA_MODELOS_CATV)
            .where('id', input.id)
            .where('empresa_id', empresaId)
            .forUpdate()
            .first()) as FilaModeloCatv | null
        if (!fila) throw new NoEncontrado('Modelo de CATV no encontrado')
        t.fijarEntidad('modelo_catv', Number(fila.id))
        await t.trx.from(TABLA_MODELOS_CATV).where('id', fila.id).delete()
        const campos = await t.registrarCambios(
            { tipo: 'modelo_catv', id: Number(fila.id) },
            {
                modelo: fila.modelo,
                ruta: fila.ruta,
                valor_encendido: fila.valor_encendido,
                valor_apagado: fila.valor_apagado,
            },
            null,
        )
        await t.emit('equipos.config_cambiada', {
            sistema: 'acs',
            empresa_id: empresaId,
            instancia_id: null,
            accion: 'modelo_catv',
            campos,
            operativa: true,
            modelo_catv_id: Number(fila.id),
            cambio: 'eliminado',
        })
        return { eliminado: true }
    }
}
