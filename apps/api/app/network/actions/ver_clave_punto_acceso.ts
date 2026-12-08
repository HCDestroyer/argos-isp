import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, ReglaNegocio } from '#shared/errores'
import { descifrar } from '#shared/cifrado'
import { exigirVisible } from '#network/red_acceso/reglas'

export interface ClavePuntoAcceso {
    punto_acceso_id: number
    ip_gestion: string | null
    puerto_gestion: number | null
    usuario_gestion: string | null
    clave: string | null
}

/**
 * Muestra la contraseña de gestión de una antena de la torre (decisión del PM, 4 dic 2026). Es una
 * acción, no una lectura: cada consulta queda en `audit.acciones` (quién, cuándo, de qué antena) con la
 * entrada `{ id }`; la clave nunca llega a la auditoría ni a eventos. Solo antenas (422
 * `punto_sin_gestion` en un puerto PON).
 */
export default class VerClavePuntoAcceso extends DomainAction<{ id: number }, ClavePuntoAcceso> {
    readonly nombre = 'puntos_acceso.ver_clave'

    protected async handle(input: { id: number }, t: Transaccion): Promise<ClavePuntoAcceso> {
        const fila = (await t.trx
            .from('network.puntos_acceso as p')
            .leftJoin('network.olts as o', 'o.id', 'p.olt_id')
            .leftJoin('network.puntos_acceso_antena as an', 'an.punto_acceso_id', 'p.id')
            .where('p.id', input.id)
            .select(
                'p.tipo',
                t.trx.raw('COALESCE(p.empresa_id, o.empresa_id) AS empresa_id'),
                t.trx.raw('host(an.ip_gestion) AS ip_gestion'),
                'an.puerto_gestion',
                'an.usuario_gestion',
                'an.contrasena_gestion',
            )
            .first()) as {
            tipo: 'pon' | 'antena'
            empresa_id: number | null
            ip_gestion: string | null
            puerto_gestion: number | null
            usuario_gestion: string | null
            contrasena_gestion: string | null
        } | null
        if (!fila) throw new NoEncontrado(`El punto de acceso ${input.id} no existe`)
        t.fijarEntidad(fila.tipo === 'pon' ? 'puerto_pon' : 'antena', input.id)
        const empresaId = fila.empresa_id === null ? null : Number(fila.empresa_id)
        exigirVisible(t.ctx, empresaId)
        t.fijarEmpresa(empresaId ?? t.ctx.empresaId ?? null)
        if (fila.tipo !== 'antena') {
            throw new ReglaNegocio('Un puerto PON no guarda clave de gestión', 'punto_sin_gestion')
        }
        return {
            punto_acceso_id: input.id,
            ip_gestion: fila.ip_gestion,
            puerto_gestion: fila.puerto_gestion,
            usuario_gestion: fila.usuario_gestion,
            clave: fila.contrasena_gestion === null ? null : descifrar(fila.contrasena_gestion),
        }
    }
}
