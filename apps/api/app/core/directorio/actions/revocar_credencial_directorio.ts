import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { exigirPeticionDirectorio, type PeticionFirmada } from '#core/directorio/peticion_dueno'

export interface EntradaRevocarCredencial {
    /** panel del dueño: la credencial a revocar */
    id?: number
    /** el propio directorio da de baja la conexión (`POST …/conexion/revocar`, firmada) */
    peticion?: PeticionFirmada
}

/**
 * `directorio.revocar_credencial` (contrato Iris 0.20.0 §16.9), en el servidor dueño. Lo pide el admin del
 * dueño (`directorio.exponer`, motivo `dueno`) o el Argos directorio al dar de baja la conexión
 * (`POST …/directorio/conexion/revocar`, firmada, motivo `directorio`). Revoca la credencial y su token
 * `atk_`: el directorio recibe `401` desde entonces (`sin_acceso` / `credencial_revocada`). Repetirla
 * desde el panel no cambia nada; repetirla desde el directorio responde `401` (el token ya no vale).
 */
export default class RevocarCredencialDirectorio extends DomainAction<
    EntradaRevocarCredencial,
    { id: number }
> {
    readonly nombre = 'directorio.revocar_credencial'

    protected override ajustarEntradaAuditada(entrada: unknown): unknown {
        const e = entrada as { id?: number }
        return { id: e.id ?? null }
    }

    protected async handle(input: EntradaRevocarCredencial, t: Transaccion): Promise<{ id: number }> {
        t.fijarEmpresa(null)
        let id: number
        let motivo: 'dueno' | 'directorio'
        if (input.peticion) {
            const credencial = await exigirPeticionDirectorio(input.peticion, t.trx, {
                exigirExpuesto: false,
            })
            id = credencial.id
            motivo = 'directorio'
        } else {
            id = Number(input.id)
            motivo = 'dueno'
        }
        t.fijarEntidad('directorio_credencial', id)
        await revocarCredencial(t, id, motivo)
        return { id }
    }
}

/** Revoca una credencial y su token (sin la acción de tokens: el actor no necesita cubrir sus permisos). */
export async function revocarCredencial(
    t: Transaccion,
    id: number,
    motivo: 'dueno' | 'directorio' | 'uid_regenerado',
): Promise<boolean> {
    const fila = (await t.trx
        .from('core.directorio_credenciales')
        .where('id', id)
        .forUpdate()
        .select('id', 'token_api_id', 'revocada_en')
        .first()) as { id: number; token_api_id: number; revocada_en: Date | null } | null
    if (!fila) throw new NoEncontrado(`La credencial de directorio ${id} no existe`)
    if (fila.revocada_en) return false
    await t.trx
        .from('core.directorio_credenciales')
        .where('id', id)
        .update({
            revocada_en: t.trx.knexRawQuery('now()'),
            motivo_revocacion: motivo,
            updated_at: t.trx.knexRawQuery('now()'),
        })
    await t.trx
        .from('core.tokens_api')
        .where('id', fila.token_api_id)
        .whereNull('revocado_en')
        .update({ revocado_en: t.trx.knexRawQuery('now()'), updated_at: t.trx.knexRawQuery('now()') })
    await t.registrarCambios(
        { tipo: 'directorio_credencial', id },
        { revocada: false, motivo_revocacion: null },
        { revocada: true, motivo_revocacion: motivo },
    )
    await t.registrarCambios(
        { tipo: 'token_api', id: Number(fila.token_api_id) },
        { revocado: false },
        { revocado: true },
    )
    return true
}
