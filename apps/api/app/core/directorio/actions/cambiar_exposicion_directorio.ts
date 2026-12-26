import { DomainAction, type Transaccion } from '#shared/domain_action'
import { actualizarConVersion } from '#shared/version'
import { leerAjustesDirectorio, type AjustesDirectorio } from '#core/directorio/ajustes'

/**
 * `directorio.cambiar_exposicion` (permiso `directorio.exponer`, contrato Iris 0.20.0 §16.9): enciende o
 * apaga para todos los directorios la exposición de este servidor dueño. Apagada, las rutas
 * `…/directorio/servidor/buscar` y `…/clientes/leer` responden `403 directorio_no_expuesto` (el directorio
 * lo ve como `sin_acceso` / `no_expuesto`). Diff en `audit.cambios`.
 */
export default class CambiarExposicionDirectorio extends DomainAction<
    { expone: boolean; version: number },
    AjustesDirectorio
> {
    readonly nombre = 'directorio.cambiar_exposicion'

    protected async handle(input: { expone: boolean; version: number }, t: Transaccion) {
        t.fijarEmpresa(null)
        t.fijarEntidad('directorio_ajustes', 1)
        const antes = await leerAjustesDirectorio(t.trx)
        await actualizarConVersion(t.trx, 'core.directorio_ajustes', 1, input.version, {
            expone: input.expone,
        })
        const despues = await leerAjustesDirectorio(t.trx)
        await t.registrarCambios(
            { tipo: 'directorio_ajustes', id: 1 },
            { expone: antes.expone },
            { expone: despues.expone },
        )
        return despues
    }
}
