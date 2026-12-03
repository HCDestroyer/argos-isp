import { DomainAction, type Transaccion } from '#shared/domain_action'
import { verOlt, verPuertoPon, type PuertoPonVista } from '#network/red_acceso/consultas'
import { exigirUnico, exigirVisible } from '#network/red_acceso/reglas'
import { editarPunto, type CambiosComunesPunto } from '#network/red_acceso/puntos_acceso_edicion'

export interface EntradaEditarPuertoPon extends Omit<CambiosComunesPunto, 'nombre' | 'empresa_id'> {
    id: number
    version: number
    identificador?: string
}

/**
 * Edita un puerto PON (control optimista por `version`). Es un punto de acceso (`contratos/antenas.md`):
 * además de su identificador, lo común (router, zona, activo, origen, rango) pasa por `editarPunto`, el
 * mismo código que las antenas.
 */
export default class EditarPuertoPon extends DomainAction<EntradaEditarPuertoPon, PuertoPonVista> {
    readonly nombre = 'olts.editar'

    protected async handle(input: EntradaEditarPuertoPon, t: Transaccion): Promise<PuertoPonVista> {
        const { id, version, identificador, ...comunes } = input
        t.fijarEntidad('puerto_pon', id)
        const antes = await verPuertoPon(id, t.trx)
        const olt = await verOlt(antes.olt_id, t.trx)
        exigirVisible(t.ctx, olt.empresa_id)
        if (identificador) {
            await exigirUnico(
                t.trx,
                'network.olt_puertos_pon',
                (q) => q.where('olt_id', antes.olt_id).where('identificador', identificador),
                'puerto_duplicado',
                `La OLT «${olt.nombre}» ya tiene el puerto ${identificador}`,
                id,
            )
        }
        await editarPunto(t, {
            id,
            version,
            comunes,
            columnasPropias: identificador !== undefined ? { identificador } : {},
        })
        return verPuertoPon(id, t.trx)
    }
}
