import hash from '@adonisjs/core/services/hash'
import { exigirRolesSinAlcanceDeRed } from '#core/alcance_usuario_tecnico'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, ReglaNegocio } from '#shared/errores'
import { actualizarConVersion } from '#shared/version'
import { usuarioDelActor } from '#shared/contexto'
import {
    asignacionesActuales,
    describirAsignaciones,
    reemplazarAsignaciones,
    type AsignacionRolEntrada,
} from '#core/asignaciones_rol'
import { verUsuario, type UsuarioVista } from '#core/consultas/acl'
import { revocarCredencialesUsuario } from '#core/auth/credenciales_usuario'
import { CODIGO_ROL_EXCEDE, coberturaDelActor, exigirCoberturaUsuario } from '#core/cobertura_permisos'

export interface EntradaEditarUsuario {
    id: number
    version: number
    nombre?: string
    email?: string
    password?: string
    activo?: boolean
    roles?: AsignacionRolEntrada[]
}

/**
 * Edita datos, contraseña, estado y roles de un usuario. Control optimista por `version` (409).
 * Desactivar revoca sus sesiones de login abiertas. Cambiar la contraseña además revoca sus tokens de
 * API `atk_` (NUC-3; salvo los de un usuario técnico de integración, `revocarCredencialesUsuario`);
 * si el usuario se la cambia a sí mismo, conserva la sesión con la que lo hizo y se cierran las otras.
 *
 * Sin escalada (`#core/cobertura_permisos`, 403 `rol_excede_permisos`): no se edita a un usuario
 * que tiene permisos, alcances o empresas que el actor no cubre (cambiarle la contraseña o el
 * correo sería tomar su cuenta), y los roles nuevos deben quedar cubiertos por lo que el actor
 * tenía antes del cambio (tampoco a sí mismo). Un admin global puede todo.
 */
export default class EditarUsuario extends DomainAction<EntradaEditarUsuario, UsuarioVista> {
    readonly nombre = 'usuarios.editar'

    protected async handle(input: EntradaEditarUsuario, t: Transaccion): Promise<UsuarioVista> {
        t.fijarEntidad('usuario', input.id)
        if (input.activo === false && usuarioDelActor(t.ctx.actor) === input.id) {
            throw new ReglaNegocio('No puedes desactivar tu propio usuario', 'autodesactivacion')
        }

        const actor = await coberturaDelActor(t.trx, t.ctx, CODIGO_ROL_EXCEDE)
        if (actor && actor.usuarioId !== input.id) {
            await exigirCoberturaUsuario(t.trx, actor, input.id, 'editar')
        }
        const antes = await verUsuario(input.id, t.trx)
        const cambios: Record<string, unknown> = {}
        if (input.nombre !== undefined) cambios.nombre = input.nombre
        if (input.activo !== undefined) cambios.activo = input.activo
        if (input.email !== undefined) {
            const email = input.email.toLowerCase()
            const repetido = await t.trx
                .from('core.usuarios')
                .whereRaw('lower(email) = ?', [email])
                .whereNot('id', input.id)
                .first()
            if (repetido) {
                throw new Conflicto(`Ya existe un usuario con el correo ${email}`, 'email_duplicado')
            }
            cambios.email = email
        }
        if (input.password !== undefined) {
            cambios.password_hash = await hash.use('scrypt').make(input.password)
        }

        // La versión se verifica (y se incrementa) aunque solo cambien los roles.
        await actualizarConVersion(t.trx, 'core.usuarios', input.id, input.version, cambios)

        const rolesAntes = await asignacionesActuales(t.trx, input.id)
        if (input.roles !== undefined) {
            await reemplazarAsignaciones(t.trx, input.id, input.roles)
            await exigirCoberturaUsuario(t.trx, actor, input.id, 'asignar')
        }
        // con otro correo puede volverse el usuario técnico de Iris: sus roles no pueden ser de red
        else if (cambios.email !== undefined) await exigirRolesSinAlcanceDeRed(t.trx, input.id)

        if (input.password !== undefined) {
            const propia = usuarioDelActor(t.ctx.actor) === input.id && input.activo !== false
            await revocarCredencialesUsuario(t, input.id, {
                conservarSesionId: propia ? (t.ctx.sesionId ?? null) : null,
            })
        } else if (input.activo === false) {
            await t.trx.from('core.auth_access_tokens').where('tokenable_id', input.id).delete()
        }

        const despues = await verUsuario(input.id, t.trx)
        await t.registrarCambios(
            { tipo: 'usuario', id: input.id },
            {
                nombre: antes.nombre,
                email: antes.email,
                activo: antes.activo,
                roles: rolesAntes,
            },
            {
                nombre: despues.nombre,
                email: despues.email,
                activo: despues.activo,
                roles: describirAsignaciones(despues.roles),
                // la contraseña nunca se audita; solo que cambió
                ...(input.password !== undefined ? { clave_cambiada: true } : {}),
            },
        )
        return despues
    }
}
