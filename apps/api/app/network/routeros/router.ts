import { descifrar } from '#shared/cifrado'
import { errorDestinoProhibido } from '#integraciones/destino_seguro'
import {
    ClienteRouterOS,
    type Bitacora,
    type ConexionRouterOS,
    type ContactoRouter,
} from '#network/routeros/cliente'

/**
 * Datos de `network.routers` que hacen falta para hablar con su API REST (columnas de A1, contrato en
 * `contratos/routeros.md`, "Conexión del router"). `api_password` va cifrada (`v1`, `AAA_PPP_KEY`);
 * se descifra aquí y nunca sale del proceso.
 */
export interface RouterApi {
    id: number
    host: string
    api_usuario: string | null
    api_password: string | null
    /** `https://host:puerto` explícito; null = `https://<host>` */
    api_url: string | null
    /**
     * Verificar el certificado del router (columna NOT NULL, por defecto true). Es la única fuente:
     * para un certificado autofirmado se carga `api_ca` o se pone false en ese router.
     */
    api_tls_verificar: boolean
    /** CA en PEM para routers con certificado propio */
    api_ca: string | null
}

export class RouterSinCredenciales extends Error {
    constructor(routerId: number, motivo: string) {
        super(`router ${routerId}: ${motivo}`)
        this.name = 'RouterSinCredenciales'
    }
}

/**
 * La URL de la API del router apunta al propio servidor o a enlace local (`#integraciones/destino_seguro`,
 * auditoría de seguridad dic-2026). Hereda de `RouterSinCredenciales`: quien ya trata una configuración
 * inservible (reconciliar, sondear, diagnóstico) trata esta igual, sin conectar.
 */
export class RouterDestinoProhibido extends RouterSinCredenciales {
    constructor(routerId: number, motivo: string) {
        super(routerId, motivo)
        this.name = 'RouterDestinoProhibido'
    }
}

/**
 * Laboratorio: `ROUTEROS_DESTINO_LOCAL=true` deja usar `127.0.0.1` (un CHR o un RouterOS simulado en el
 * mismo equipo; lo usan las pruebas). También vale `INTEGRACIONES_DESTINO_LOCAL` (lo mira
 * `errorDestinoProhibido`). Nunca en producción.
 */
function destinoLocalPermitido(): boolean {
    const v = process.env.ROUTEROS_DESTINO_LOCAL
    return v === 'true' || v === '1'
}

/**
 * Mensaje para la persona si la URL REST del router (la de `urlDeRouter`) apunta a loopback, `localhost`,
 * `0.0.0.0` o `169.254.0.0/16` (metadatos de la nube): una URL así solo sirve para que Argos se hable a sí
 * mismo con la clave del router (SSRF). Las IP privadas de la LAN y del túnel siguen permitidas, y
 * `http://` también (los MikroTik de la LAN). null si se puede usar o si la URL no se entiende (eso lo
 * rechaza otra validación).
 */
export function errorDestinoRouter(router: Pick<RouterApi, 'host' | 'api_url'>): string | null {
    if (destinoLocalPermitido()) return null
    let url: URL
    try {
        url = new URL(urlDeRouter(router))
    } catch {
        return null
    }
    const error = errorDestinoProhibido(url.hostname)
    return error ? error.replace('La URL', 'La URL de la API del router') : null
}

export interface OpcionesRouter {
    clave: Buffer
    bitacora?: Bitacora
    /** Respuestas 2xx → contacto del router (`Router.en_linea`); null = no anotar */
    contacto?: ContactoRouter | null
    timeoutMs?: number
    reintentos?: number
    esperaMs?: number
}

export function urlDeRouter(router: Pick<RouterApi, 'host' | 'api_url'>): string {
    if (router.api_url) return router.api_url
    return router.host.includes('://') ? router.host : `https://${router.host}`
}

export function conexionDeRouter(router: RouterApi, op: OpcionesRouter): ConexionRouterOS {
    // Al conectar también: un router guardado antes de la validación (o escrito sin pasar por la API).
    const destino = errorDestinoRouter(router)
    if (destino) throw new RouterDestinoProhibido(router.id, destino)
    if (!router.api_usuario || !router.api_password) {
        throw new RouterSinCredenciales(router.id, 'sin api_usuario o api_password')
    }
    let password: string
    try {
        password = descifrar(router.api_password, op.clave)
    } catch {
        throw new RouterSinCredenciales(router.id, 'api_password no se puede descifrar')
    }
    return {
        routerId: router.id,
        url: urlDeRouter(router),
        usuario: router.api_usuario,
        password,
        tls: {
            verificar: router.api_tls_verificar,
            ...(router.api_ca ? { ca: router.api_ca } : {}),
        },
        timeoutMs: op.timeoutMs,
        reintentos: op.reintentos,
        esperaMs: op.esperaMs,
    }
}

export function clienteDeRouter(router: RouterApi, op: OpcionesRouter): ClienteRouterOS {
    return new ClienteRouterOS(conexionDeRouter(router, op), {
        bitacora: op.bitacora,
        contacto: op.contacto ?? null,
    })
}
