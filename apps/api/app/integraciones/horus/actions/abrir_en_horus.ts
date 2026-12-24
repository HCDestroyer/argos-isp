import { DomainAction, type Transaccion } from '#shared/domain_action'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { configHorus, errorUrl } from '#integraciones/horus/configuracion'
import {
    esOmisionDemo,
    llamarHorus,
    reintentarEnDe,
    type AlcanceLlamadaHorus,
} from '#integraciones/horus/cliente'
import { ConectorNoDisponible, HorusRespondioError } from '#integraciones/horus/errores'
import { usuarioDelActor } from '#shared/contexto'
import { DETALLE_EMPRESA_DEMO } from '#shared/empresa_demo'

export const RUTA_TICKETS_HORUS = '/api/v1/integrations/argosisp/sso/tickets'
export const TIPOS_DESTINO = ['cliente', 'servicio', 'router', 'hallazgo'] as const
export type TipoDestino = (typeof TIPOS_DESTINO)[number]

export interface EntradaAbrirEnHorus {
    destino: { tipo: TipoDestino; id_externo: string }
}

export interface SalidaAbrirEnHorus {
    /** `https://<horus>/sso/entrar#<ticket>`: el panel la abre; un solo uso, 60 s */
    url: string
    expira_en: string | null
}

/**
 * `horus.abrir`: "Ver en Horus" (§1.5, paso 1, Argos es el origen). El **servidor**
 * de Argos pide el ticket a Horus con el `hf_pat_` (scope `sso.issue`), con el usuario de la
 * sesión (`id_externo` = `u-<id>`, correo y nombre) y el destino, y devuelve al panel solo la URL.
 * El navegador nunca pide el ticket. Horus aplica su propio ACL al entrar.
 *
 * Auditada (quién, a qué recurso). La URL devuelta solo se acepta si tiene la forma del contrato
 * (`https://<panel de Horus>/sso/entrar#<ticket>`, ver `urlEntradaValida`).
 */
export default class AbrirEnHorus extends DomainAction<EntradaAbrirEnHorus, SalidaAbrirEnHorus> {
    readonly nombre = 'horus.abrir'

    protected async handle(input: EntradaAbrirEnHorus, t: Transaccion): Promise<SalidaAbrirEnHorus> {
        const config = await configHorus()
        if (!config.activo || !config.urlBase || !config.token) throw new ConectorNoDisponible()
        const usuarioId = usuarioDelActor(t.ctx.actor)
        if (!usuarioId) throw new ConectorNoDisponible('"Ver en Horus" necesita un usuario con sesión')
        const usuario = (await t.trx
            .from('core.usuarios')
            .where('id', usuarioId)
            .select('nombre', 'email')
            .first()) as { nombre: string; email: string } | null
        if (input.destino.tipo === 'servicio') t.fijarEntidad('servicio', Number(input.destino.id_externo))
        else if (input.destino.tipo === 'cliente') t.fijarEntidad('cliente', Number(input.destino.id_externo))

        // empresa demo (`#shared/empresa_demo`): un servicio, cliente o router demo no se pide a Horus;
        // un hallazgo es de Horus (sin empresa en Argos) y no pasa por la guarda
        const id = Number(input.destino.id_externo)
        const de: AlcanceLlamadaHorus =
            input.destino.tipo === 'servicio'
                ? { servicioIds: [id] }
                : input.destino.tipo === 'cliente'
                  ? { clienteId: id }
                  : input.destino.tipo === 'router'
                    ? { routerId: id }
                    : {}
        let datos: { url?: string; expira_en?: string }
        try {
            const respuesta = await llamarHorus<{ url?: string; expira_en?: string }>(
                config,
                'POST',
                RUTA_TICKETS_HORUS,
                {
                    usuario: {
                        id_externo: `u-${usuarioId}`,
                        correo: usuario?.email ?? null,
                        nombre: usuario?.nombre ?? null,
                    },
                    destino: { tipo: input.destino.tipo, id_externo: String(input.destino.id_externo) },
                },
                { de },
            )
            datos = respuesta.datos ?? {}
        } catch (error) {
            // 422 con el motivo `empresa_demo` en `detail` (queda en la auditoría del error)
            if (esOmisionDemo(error)) throw new ConectorNoDisponible(DETALLE_EMPRESA_DEMO)
            throw new HorusRespondioError(mensajeErrorSeguro(error), reintentarEnDe(error))
        }
        if (!datos.url || !urlEntradaValida(datos.url)) {
            throw new HorusRespondioError(
                'Horus devolvió una URL de autologin que no es https://<panel>/sso/entrar#<ticket>',
            )
        }
        return { url: datos.url, expira_en: datos.expira_en ?? null }
    }
}

/**
 * La URL de autologin que devuelve Horus la abre el navegador del usuario (contrato §1.5, 1.5.0):
 * https (http solo en laboratorio), sin credenciales ni consulta, con la ruta `/sso/entrar` y el
 * ticket en el fragmento. Su origen es el del panel de Horus, que puede no ser el de su API.
 */
export function urlEntradaValida(valor: string): boolean {
    if (valor.length > 4096 || errorUrl(valor)) return false
    const url = new URL(valor)
    const ticket = url.hash.replace(/^#/, '')
    return (
        !url.username &&
        !url.password &&
        !url.search &&
        url.pathname.replace(/\/+$/, '') === '/sso/entrar' &&
        ticket.length >= 16 &&
        ticket.length <= 512
    )
}
