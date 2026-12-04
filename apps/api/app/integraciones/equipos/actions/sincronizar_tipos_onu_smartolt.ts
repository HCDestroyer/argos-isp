import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Problema } from '#shared/errores'
import { instanciaDesdeFila, instanciaAdministrable } from '#integraciones/equipos/smartolt_instancias'
import { sincronizarTiposOnu, tiposDeInstancia } from '#integraciones/equipos/tipos_onu'
import { errorDeLectura } from '#integraciones/equipos/smartolt_configuracion'

/**
 * `smartolt.sincronizar_tipos_onu` (`POST /integraciones/smartolt/instancias/:id/tipos-onu/sincronizar`;
 * contrato §10.10): lee el catálogo de tipos de ONU de la cuenta (`get_onu_types`, una llamada en el
 * presupuesto) y lo guarda. Lo mismo se hace al probar la cuenta. Nunca por sondeo. Errores de
 * SmartOLT como en «Traer configuración» (`429 smartolt_limite`, `403 smartolt_acceso_negado`, `502`).
 * Emite `equipos.config_cambiada` (`campos: ['tipos_onu']`) si el catálogo cambió.
 */
export default class SincronizarTiposOnuSmartOlt extends DomainAction<
    { id: number },
    { tipos: number; data: Awaited<ReturnType<typeof tiposDeInstancia>> }
> {
    readonly nombre = 'smartolt.sincronizar_tipos_onu'

    protected async handle(input: { id: number }, t: Transaccion) {
        const fila = await instanciaAdministrable(t.trx, t.ctx, input.id)
        t.fijarEntidad('instancia_smartolt', input.id)
        t.fijarEmpresa(fila.empresa_id === null ? null : Number(fila.empresa_id))
        const instancia = instanciaDesdeFila(fila)
        if (!instancia.config) {
            throw new Problema(
                409,
                'instancia_sin_token',
                'Instancia sin token',
                'El token de la instancia no se puede leer: vuelve a guardarlo',
            )
        }
        let r: { tipos: number; cambio: boolean }
        try {
            r = await sincronizarTiposOnu(input.id, instancia.config, t.trx)
        } catch (error) {
            throw errorDeLectura(error)
        }
        t.anotarAuditoria({ tipos_onu: r.tipos })
        if (r.cambio) {
            await t.emit('equipos.config_cambiada', {
                sistema: 'smartolt',
                empresa_id: fila.empresa_id === null ? null : Number(fila.empresa_id),
                instancia_id: input.id,
                accion: 'editada',
                campos: ['tipos_onu'],
                operativa: instancia.operativa,
            })
        }
        return { tipos: r.tipos, data: await tiposDeInstancia(input.id, t.trx) }
    }
}
