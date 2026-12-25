import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { Permiso } from '#core/permisos'
import type { TokenApiVista } from '#core/consultas/acl'
import { EMAIL_USUARIO_NODO } from '#core/usuarios_tecnicos'
import { tokensUsuarioTecnico, usuarioTecnico, type DefinicionUsuarioTecnico } from '#core/usuario_tecnico'

/**
 * Usuario de integración de Nodo, la plataforma IPTV (`contratos/nodo-iptv.md` §3 y §4.2, N-A4): un
 * usuario técnico "Nodo" con el rol `integracion_nodo` y tokens `atk_` recortados a `iptv.ver`,
 * `iptv.reportar` e `iptv.solicitar`. Pasa por el mismo ACL y la misma auditoría que una persona; sus
 * llamadas además van firmadas (`firmaNodo`) con el secreto de entrada del conector de la empresa. Las
 * empresas del usuario son las que puede nombrar en `X-Empresa-Id` (`PUT /usuarios/:id/empresas`).
 */

export { EMAIL_USUARIO_NODO }
export const NOMBRE_USUARIO_NODO = 'Nodo'
export const ROL_NODO = 'integracion_nodo'
export const PERMISOS_NODO = [
    'iptv.ver',
    'iptv.reportar',
    'iptv.solicitar',
] as const satisfies readonly Permiso[]

export const USUARIO_TECNICO_NODO: DefinicionUsuarioTecnico = {
    sistema: 'nodo',
    nombre: NOMBRE_USUARIO_NODO,
    email: EMAIL_USUARIO_NODO,
    rol: ROL_NODO,
    descripcionRol:
        'Integración Nodo (IPTV): conciliar, avisar equipos y primer ingreso, pedir restablecer y ligar abonados',
    permisos: PERMISOS_NODO,
}

/** Id del usuario técnico Nodo, o null si nunca se generó un token. */
export function usuarioNodo(cliente: QueryClientContract = db.connection()): Promise<number | null> {
    return usuarioTecnico(EMAIL_USUARIO_NODO, cliente)
}

/** Tokens del usuario Nodo (vigentes y revocados), los más nuevos primero; nunca su valor. */
export function listarTokensNodo(cliente: QueryClientContract = db.connection()): Promise<TokenApiVista[]> {
    return tokensUsuarioTecnico(EMAIL_USUARIO_NODO, cliente)
}
