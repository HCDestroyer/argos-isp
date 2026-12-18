import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ConflictoVersion } from '#shared/errores'
import { usuarioDelActor } from '#shared/contexto'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { exigirEmpresaActiva } from '#core/empresas'
import { verAjustesIptv, type AjustesIptvEmpresa, type EntregaCredencialesIptv } from '#core/iptv_ajustes'

export interface EntradaConfigurarIptvEmpresa {
    empresa_id: number
    /** la leída en `GET /empresas/:id/iptv` (0 = nunca se guardó); distinta → 409 */
    version: number
    entrega_credenciales: EntregaCredencialesIptv
}

/**
 * `empresas.configurar_iptv` (`PUT /empresas/:id/iptv`; diseño «Configuración de TV» del 18 dic, ◆1):
 * cómo recibe el cliente su usuario y contraseña de TV en la empresa. Control optimista por `version`
 * (409 `conflicto_version`); diff en `audit.cambios` (entidad `iptv_ajustes`, id = empresa, campo `entrega`) y
 * `iptv.config_cambiada` con los nombres de lo que cambió, nunca valores. Lo mismo que ya tiene no
 * cambia nada ni emite evento.
 */
export default class ConfigurarIptvEmpresa extends DomainAction<
    EntradaConfigurarIptvEmpresa,
    AjustesIptvEmpresa
> {
    readonly nombre = 'empresas.configurar_iptv'

    protected async handle(input: EntradaConfigurarIptvEmpresa, t: Transaccion): Promise<AjustesIptvEmpresa> {
        await exigirEmpresaActiva(t.trx, input.empresa_id)
        exigirAccesoEmpresa(t.ctx, input.empresa_id)
        t.fijarEmpresa(input.empresa_id)
        t.fijarEntidad('iptv_ajustes', input.empresa_id)
        // serializa dos guardados de la misma empresa (la primera vez no hay fila que bloquear)
        await t.trx.rawQuery(`SELECT pg_advisory_xact_lock(hashtext('iptv_ajustes:' || ?::text))`, [
            input.empresa_id,
        ])
        const antes = await verAjustesIptv(input.empresa_id, t.trx)
        if (antes.version !== input.version) throw new ConflictoVersion('iptv_ajustes', input.empresa_id)
        if (antes.entrega_credenciales === input.entrega_credenciales) return antes

        const datos = {
            entrega_credenciales: input.entrega_credenciales,
            version: antes.version + 1,
            actualizado_por: usuarioDelActor(t.ctx.actor),
            updated_at: new Date(),
        }
        if (antes.version === 0) {
            await t.trx
                .insertQuery()
                .table('core.iptv_ajustes')
                .insert({ empresa_id: input.empresa_id, ...datos })
        } else {
            await t.trx.from('core.iptv_ajustes').where('empresa_id', input.empresa_id).update(datos)
        }
        const despues = await verAjustesIptv(input.empresa_id, t.trx)
        await t.registrarCambios(
            { tipo: 'iptv_ajustes', id: input.empresa_id },
            // campo `entrega` (no `entrega_credenciales`): el valor no es secreto y la auditoría enmascara
            // como `***` todo campo con «credencial» en el nombre
            { entrega: antes.entrega_credenciales },
            { entrega: despues.entrega_credenciales },
        )
        await t.emit('iptv.config_cambiada', {
            empresa_id: input.empresa_id,
            campos: ['entrega_credenciales'],
        })
        return despues
    }
}
