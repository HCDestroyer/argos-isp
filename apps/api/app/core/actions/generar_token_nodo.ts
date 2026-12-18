import { DomainAction, type Transaccion } from '#shared/domain_action'
import CrearTokenApi, { type SalidaCrearTokenApi } from '#core/actions/crear_token_api'
import { PERMISOS_NODO, USUARIO_TECNICO_NODO } from '#core/integraciones_nodo'
import { asegurarUsuarioTecnico } from '#core/usuario_tecnico'

export interface EntradaGenerarTokenNodo {
    /** nombre del token (por defecto `Nodo IPTV`) */
    nombre?: string
}

export interface SalidaGenerarTokenNodo extends SalidaCrearTokenApi {
    usuario_id: number
}

/**
 * Genera el token `atk_` que Nodo usa para llamar a Argos (`contratos/nodo-iptv.md` §3, N-A4).
 * La primera vez crea el rol `integracion_nodo` (`iptv.ver`, `iptv.reportar`, `iptv.solicitar`) y el
 * usuario técnico "Nodo" (contraseña aleatoria: no entra al panel). El token lleva esos tres permisos
 * aunque alguien amplíe el rol. El valor se devuelve una sola vez; generar otro no revoca los anteriores.
 * 409 `usuario_nodo_inactivo` si alguien desactivó al usuario técnico.
 */
export default class GenerarTokenNodo extends DomainAction<EntradaGenerarTokenNodo, SalidaGenerarTokenNodo> {
    readonly nombre = 'nodo.generar_token'

    protected async handle(input: EntradaGenerarTokenNodo, t: Transaccion): Promise<SalidaGenerarTokenNodo> {
        const usuarioId = await asegurarUsuarioTecnico(t, USUARIO_TECNICO_NODO)
        const creado = await new CrearTokenApi().execute(
            {
                usuario_id: usuarioId,
                nombre: input.nombre ?? 'Nodo IPTV',
                alcances: { permisos: [...PERMISOS_NODO] },
            },
            t.ctx,
            { trx: t.trx },
        )
        t.fijarEntidad('token_api', creado.datos.id)
        return { ...creado, usuario_id: usuarioId }
    }
}
