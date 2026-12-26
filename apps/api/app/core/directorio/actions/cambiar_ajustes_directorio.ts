import { DomainAction, type Transaccion } from '#shared/domain_action'
import { actualizarConVersion } from '#shared/version'
import { leerAjustesDirectorio, type AjustesDirectorio } from '#core/directorio/ajustes'

export interface EntradaAjustesDirectorio {
    activo?: boolean
    nombre_servidor?: string
    busquedas_persona_minuto?: number
    busquedas_persona_dia?: number
    lecturas_persona_minuto?: number
    busquedas_conector_minuto?: number
    version: number
}

/**
 * `directorio.cambiar_ajustes` (permiso `directorio.conexiones`, contrato Iris 0.20.0 §16.2 y §16.8):
 * enciende o apaga el rol de directorio (`capacidades.directorio_clientes` hacia Iris), el nombre de este
 * servidor y los topes. Diff en `audit.cambios` y `directorio.conexion_cambiada` (`ajustes`).
 */
export default class CambiarAjustesDirectorio extends DomainAction<
    EntradaAjustesDirectorio,
    AjustesDirectorio
> {
    readonly nombre = 'directorio.cambiar_ajustes'

    protected async handle(input: EntradaAjustesDirectorio, t: Transaccion): Promise<AjustesDirectorio> {
        t.fijarEmpresa(null)
        t.fijarEntidad('directorio_ajustes', 1)
        const antes = await leerAjustesDirectorio(t.trx)
        const { version, ...cambios } = input
        const limpios = Object.fromEntries(Object.entries(cambios).filter(([, v]) => v !== undefined))
        await actualizarConVersion(t.trx, 'core.directorio_ajustes', 1, version, limpios)
        const despues = await leerAjustesDirectorio(t.trx)
        const campos = await t.registrarCambios({ tipo: 'directorio_ajustes', id: 1 }, antes, despues)
        if (campos.length > 0) {
            await t.emit('directorio.conexion_cambiada', { servidor_id: null, accion: 'ajustes', campos })
        }
        return despues
    }
}
