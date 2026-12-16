import type { HttpContext } from '@adonisjs/core/http'
import { alcancesDelToken } from '#middleware/autorizar_middleware'
import { alcanceDePermiso } from '#core/acl'

/**
 * B11: ¿el usuario ve las cuentas internas (`contabilidad.ver_cuentas_internas`)? Sin él, el plan de
 * cuentas, el diario, el mayor, el asiento por id, los estados y el balance de comprobación las
 * ocultan o las agregan en «Interno (restringido)».
 */
export async function veInternas(ctx: HttpContext): Promise<boolean> {
    const usuario = ctx.auth.user
    if (!usuario) return false
    return Boolean(
        await alcanceDePermiso(usuario.id, 'contabilidad.ver_cuentas_internas', alcancesDelToken(ctx)),
    )
}
