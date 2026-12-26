import { crearFetchSeguro } from '#integraciones/destino_seguro'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { usuarioDelActor } from '#shared/contexto'
import { ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { configIris, errorUrlIris, permiteHttpIris } from '#integraciones/iris/configuracion'
import { ConectorIrisNoDisponible, IrisRechazoDestino, IrisRespondioError } from '#integraciones/iris/errores'

/** `fetch` con el destino validado por DNS y la conexión fijada (INF-16) */
const fetchDestino = crearFetchSeguro(permiteHttpIris)

/** Ruta de tickets de autologin en Iris (contrato Iris §1.3: `<prefijo>` = `integraciones/argosisp`). */
export const RUTA_TICKETS_IRIS = '/api/v1/integraciones/argosisp/sso/tickets'
/**
 * Destinos que abre Iris (§1.3, lista cerrada): `ticket`, `orden` y `prospecto` por `id_externo`
 * (id de Iris) y, desde 0.16.1 (A58 / B37), `plantilla_whatsapp` por `ruta` (la de §6.7, tal cual).
 */
export const TIPOS_DESTINO_IRIS = ['ticket', 'orden', 'prospecto', 'plantilla_whatsapp'] as const
export type TipoDestinoIris = (typeof TIPOS_DESTINO_IRIS)[number]
/** Timeout de la llamada a Iris. */
export const TIMEOUT_IRIS_MS = 4000

/**
 * Ruta de la ficha de una plantilla de WhatsApp en el panel de Iris (contrato 0.16.1 §6.7 y §1.3):
 * relativa, sin dominio, esquema, `..`, `#` ni más parámetros que `?empresa=`. El mismo patrón que
 * valida Iris al emitir el ticket; Argos nunca la arma ni la modifica.
 */
export const PATRON_RUTA_PLANTILLA_IRIS =
    /^\/administracion\/plantillas-whatsapp\/[1-9][0-9]{0,17}(\?empresa=[1-9][0-9]{0,17})?$/

/** La `ruta` de §6.7 cumple el patrón exacto (sin recortar ni normalizar). */
export function rutaPlantillaIrisValida(valor: unknown): valor is string {
    return typeof valor === 'string' && PATRON_RUTA_PLANTILLA_IRIS.test(valor)
}

export interface EntradaAbrirEnIris {
    /** `id_externo` obligatorio con `ticket`, `orden` y `prospecto`; `ruta` solo y obligatoria con `plantilla_whatsapp`. */
    destino: { tipo: TipoDestinoIris; id_externo?: string | null; ruta?: string | null }
}

export interface SalidaAbrirEnIris {
    /** `https://<iris>/sso/entrar#<ticket>`: el panel la abre; un solo uso, 60 s */
    url: string
    expira_en: string | null
}

/**
 * `iris.abrir`: "Ver en Iris" (Argos es el origen del autologin, contrato Iris §1.3 → Horus §1.5).
 * El **servidor** de Argos pide el ticket a Iris con el `iris_pat_` guardado, con el usuario de la
 * sesión (`id_externo` = `u-<id>`, correo, nombre y `correo_verificado: false`, porque Argos no
 * verifica correos; contrato Iris 0.3.1 §1.3) y el destino (`ticket`, `orden` o `prospecto`,
 * ids de Iris, o desde 0.16.1 `plantilla_whatsapp` con la `ruta` de §6.7 tal cual), y devuelve al
 * panel solo la URL. El navegador nunca pide el ticket; Iris aplica su propio ACL al entrar.
 * Auditada (quién y a qué recurso).
 *
 * 422 `validacion` si el destino no trae lo que pide su tipo (o la ruta no cumple el patrón);
 * 422 `iris_apagado` con el conector apagado o sin URL/token; 422 `iris_destino_rechazado` si Iris
 * responde 422 (p. ej. la plantilla ya no existe o cambió de empresa: `destino.ruta`); 502
 * `iris_error` si Iris falla o devuelve una URL que no es `https://<panel de Iris>/sso/entrar#<ticket>`.
 */
export default class AbrirEnIris extends DomainAction<EntradaAbrirEnIris, SalidaAbrirEnIris> {
    readonly nombre = 'iris.abrir'

    protected async handle(input: EntradaAbrirEnIris, t: Transaccion): Promise<SalidaAbrirEnIris> {
        t.fijarEmpresa(null)
        const destino = destinoParaIris(input.destino)
        const config = await configIris(t.trx)
        if (!config.activo || !config.urlBase || !config.token) throw new ConectorIrisNoDisponible()
        const usuarioId = usuarioDelActor(t.ctx.actor)
        if (!usuarioId) throw new ConectorIrisNoDisponible('"Ver en Iris" necesita un usuario con sesión')
        const usuario = (await t.trx
            .from('core.usuarios')
            .where('id', usuarioId)
            .select('nombre', 'email')
            .first()) as {
            nombre: string
            email: string
        } | null

        let respuesta: Response
        try {
            respuesta = await fetchDestino(`${config.urlBase}${RUTA_TICKETS_IRIS}`, {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${config.token}`,
                    'content-type': 'application/json',
                    accept: 'application/json',
                },
                body: JSON.stringify({
                    usuario: {
                        id_externo: `u-${usuarioId}`,
                        correo: usuario?.email ?? null,
                        nombre: usuario?.nombre ?? null,
                        // Argos no verifica correos (contrato Iris 0.3.1 §1.3): con false, Iris no
                        // vincula por su cuenta y el vínculo lo hace un admin de Iris
                        correo_verificado: false,
                    },
                    destino,
                }),
                signal: AbortSignal.timeout(TIMEOUT_IRIS_MS),
            })
        } catch (error) {
            const causa =
                error instanceof Error && error.name === 'TimeoutError'
                    ? `sin respuesta en ${TIMEOUT_IRIS_MS} ms`
                    : describirError(error)
            throw new IrisRespondioError(`No se pudo llamar a Iris: ${causa}`)
        }
        const texto = await respuesta.text().catch(() => '')
        if (respuesta.status === 422) {
            const { detalle, errores } = problemaDeIris(texto)
            throw new IrisRechazoDestino(detalle, errores)
        }
        if (!respuesta.ok) {
            throw new IrisRespondioError(`Iris respondió ${respuesta.status}: ${detalleDe(texto)}`)
        }
        let datos: { url?: unknown; expira_en?: unknown } = {}
        try {
            datos = JSON.parse(texto) as typeof datos
        } catch {
            throw new IrisRespondioError('Iris respondió algo que no es JSON')
        }
        if (typeof datos.url !== 'string' || !urlEntradaIrisValida(datos.url)) {
            throw new IrisRespondioError(
                'Iris devolvió una URL de autologin que no es https://<panel>/sso/entrar#<ticket>',
            )
        }
        return { url: datos.url, expira_en: typeof datos.expira_en === 'string' ? datos.expira_en : null }
    }
}

/**
 * El destino que viaja a Iris: `{ tipo, id_externo }` con `ticket`, `orden` y `prospecto`;
 * `{ tipo: 'plantilla_whatsapp', ruta }` con la ruta tal cual (§1.3, 0.16.1). 422 `validacion` si falta
 * lo que pide el tipo o sobra la `ruta`.
 */
export function destinoParaIris(destino: EntradaAbrirEnIris['destino']): Record<string, string> {
    const idExterno = destino.id_externo ?? null
    const ruta = destino.ruta ?? null
    if (destino.tipo === 'plantilla_whatsapp') {
        if (!rutaPlantillaIrisValida(ruta)) {
            throw new ValidacionFallida([
                {
                    field: 'destino.ruta',
                    message:
                        'La ruta de la plantilla no es /administracion/plantillas-whatsapp/<id>?empresa=<id>',
                    rule: 'regex',
                },
            ])
        }
        // id_externo es opcional con este tipo y, si viene, Iris exige el id de la ruta: no se manda
        return { tipo: destino.tipo, ruta }
    }
    if (ruta !== null) {
        throw new ValidacionFallida([
            {
                field: 'destino.ruta',
                message: 'La ruta solo va con el destino plantilla_whatsapp',
                rule: 'prohibido',
            },
        ])
    }
    if (!idExterno) {
        throw new ValidacionFallida([
            { field: 'destino.id_externo', message: 'Falta el id de Iris del destino', rule: 'required' },
        ])
    }
    return { tipo: destino.tipo, id_externo: String(idExterno) }
}

/** `detail` y `errors[]` (solo `field` y `message`, recortados) del problem+json de un 422 de Iris. */
function problemaDeIris(texto: string): { detalle: string; errores: ErrorCampo[] } {
    let json: { detail?: unknown; title?: unknown; errors?: unknown } = {}
    try {
        json = JSON.parse(texto) as typeof json
    } catch {
        json = {}
    }
    const errores: ErrorCampo[] = (Array.isArray(json.errors) ? json.errors : [])
        .filter(
            (e): e is { field: string; message: string } =>
                !!e && typeof e === 'object' && typeof e.field === 'string' && typeof e.message === 'string',
        )
        .slice(0, 10)
        .map((e) => ({ field: e.field.slice(0, 100), message: e.message.slice(0, 300) }))
    const detalle =
        typeof json.detail === 'string'
            ? json.detail.slice(0, 500)
            : typeof json.title === 'string'
              ? json.title.slice(0, 500)
              : 'Iris rechazó el destino'
    return { detalle, errores }
}

function describirError(error: unknown): string {
    if (error instanceof Error) {
        const causa = (error as Error & { cause?: { code?: string; message?: string } }).cause
        return causa?.code ?? mensajeErrorSeguro(causa?.message ? causa : error)
    }
    return mensajeErrorSeguro(error)
}

/** `detail` o `title` del problem+json de Iris, o el texto recortado. */
function detalleDe(texto: string): string {
    try {
        const json = JSON.parse(texto) as { detail?: string; title?: string }
        return json.detail ?? json.title ?? texto.slice(0, 200)
    } catch {
        return texto.slice(0, 200) || 'sin cuerpo'
    }
}

/**
 * La URL que devuelve Iris la abre el navegador del usuario: https (http solo en laboratorio), sin
 * credenciales ni consulta, ruta `/sso/entrar` y el ticket en el fragmento. Su origen es el del
 * panel de Iris, que puede no ser el de su API.
 */
export function urlEntradaIrisValida(valor: string): boolean {
    if (valor.length > 4096 || errorUrlIris(valor)) return false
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
