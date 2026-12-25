import type { Transaccion } from '#shared/domain_action'
import { esUsuarioTecnico } from '#core/usuarios_tecnicos'

export interface CredencialesRevocadas {
    /** sesiones de login cerradas (Bearer `oat_` y cookie del panel) */
    sesiones_cerradas: number
    /** tokens `atk_` vigentes que se revocaron */
    tokens_revocados: number
    /** tokens `atk_` vigentes que se conservaron (solo los de un usuario técnico de integración) */
    tokens_conservados: number
}

/**
 * Cierra las sesiones y revoca los tokens de API de un usuario al cambiar o restablecer su contraseña
 * (auditoría 2026-12, NUC-3): quien tomó la cuenta y se creó un `atk_` pierde el acceso junto con la
 * contraseña vieja.
 *
 * - Sesiones (`core.auth_access_tokens`): se cierran todas, salvo `conservarSesionId` (la sesión con
 *   la que el propio usuario se cambia la contraseña).
 * - Tokens `atk_` vigentes: se revocan, cada uno con su diff en `audit.cambios`
 *   (`revocado_en`, `motivo: contrasena_cambiada`). Su uso siguiente responde 401.
 * - Usuarios técnicos de Iris, Horus y Nodo (`#core/usuarios_tecnicos`): sus tokens no se tocan.
 *   Son la conexión de la integración y nadie usa su contraseña (aleatoria); se revocan con su propia
 *   acción (`tokens.revocar`, `iris.revocar_token`, `horus.revocar_token`, `nodo.revocar_token`).
 */
export async function revocarCredencialesUsuario(
    t: Transaccion,
    usuarioId: number,
    opciones: { conservarSesionId?: number | null } = {},
): Promise<CredencialesRevocadas> {
    const sesiones = t.trx.from('core.auth_access_tokens').where('tokenable_id', usuarioId)
    if (opciones.conservarSesionId) sesiones.whereNot('id', opciones.conservarSesionId)
    const sesionesCerradas = Number(await sesiones.delete())

    const vigentes = t.trx.from('core.tokens_api').where('usuario_id', usuarioId).whereNull('revocado_en')
    if (await esUsuarioTecnico(t.trx, usuarioId)) {
        const [fila] = (await vigentes.count('* as total')) as Array<{ total: string | number }>
        return {
            sesiones_cerradas: sesionesCerradas,
            tokens_revocados: 0,
            tokens_conservados: Number(fila?.total ?? 0),
        }
    }

    const revocados = (await vigentes
        .update({ revocado_en: t.trx.knexRawQuery('now()'), updated_at: t.trx.knexRawQuery('now()') })
        .returning(['id', 'revocado_en'])) as Array<{ id: number; revocado_en: Date | string }>
    for (const token of revocados.sort((a, b) => Number(a.id) - Number(b.id))) {
        await t.registrarCambios(
            { tipo: 'token_api', id: Number(token.id) },
            { revocado_en: null },
            { revocado_en: token.revocado_en, motivo: 'contrasena_cambiada' },
        )
    }
    return { sesiones_cerradas: sesionesCerradas, tokens_revocados: revocados.length, tokens_conservados: 0 }
}
