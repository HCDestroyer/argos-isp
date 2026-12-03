import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import env from '#start/env'
import { claveDesdeTexto } from '#shared/cifrado'
import { clienteDeRouter, RouterSinCredenciales, type RouterApi } from '#network/routeros/router'

/**
 * Claves PPPoE desde el `/ppp secret` del router ya agregado a ArgosIsp
 * (`contratos/importar-otros.md` §5, respuestas 1 y 2 del PM).
 *
 * Flujo del PM: (1) se agrega el router a ArgosIsp (túnel WireGuard y API REST); (2) se importa y
 * ArgosIsp completa las claves que el origen no dio en claro con las del router; (3) el
 * administrador decide el `modo_seguridad` del router. La importación nunca cambia ese modo.
 *
 * Solo lectura (`GET /rest/ppp/secret`): no queda en `audit.red`, que registra escrituras. El usuario
 * de la API necesita la política `sensitive` para que RouterOS devuelva `password`.
 */

export type EstadoSecretos = 'listo' | 'no_agregado' | 'sin_credenciales' | 'inalcanzable' | 'sin_permiso'

export type ResultadoSecretos =
    | { ok: true; secretos: Map<string, string> }
    | { ok: false; estado: Exclude<EstadoSecretos, 'listo' | 'no_agregado'>; motivo: string }

export interface LectorSecretosPpp {
    leer(routerId: number, trx: TransactionClientContract): Promise<ResultadoSecretos>
}

/** Nombre del secret tal como lo compara el importador (RouterOS no distingue mayúsculas en PPP). */
export function claveSecret(nombre: string): string {
    return nombre.trim().toLowerCase()
}

/** Lector real: la API REST del router con las credenciales guardadas en `network.routers`. */
export const lectorSecretosRouterOS: LectorSecretosPpp = {
    async leer(routerId, trx) {
        const fila = (await trx
            .from('network.routers')
            .where('id', routerId)
            .select('id', 'host', 'api_usuario', 'api_password', 'api_url', 'api_tls_verificar', 'api_ca')
            .first()) as RouterApi | null
        if (!fila) return { ok: false, estado: 'sin_credenciales', motivo: 'el router no existe en ArgosIsp' }
        let cliente
        try {
            cliente = clienteDeRouter(
                { ...fila, id: Number(fila.id) },
                { clave: claveDesdeTexto(env.get('AAA_PPP_KEY')), timeoutMs: 10_000, reintentos: 1 },
            )
        } catch (error) {
            if (!(error instanceof RouterSinCredenciales)) throw error
            return {
                ok: false,
                estado: 'sin_credenciales',
                motivo: 'el router no tiene usuario y clave de su API REST en ArgosIsp',
            }
        }
        let objetos
        try {
            objetos = await cliente.listar('/ppp/secret')
        } catch (error) {
            return {
                ok: false,
                estado: 'inalcanzable',
                motivo: `su API REST no respondió (${(error as Error).name}): revisar el túnel WireGuard y la API`,
            }
        }
        if (objetos.some((o) => o.password === undefined)) {
            return {
                ok: false,
                estado: 'sin_permiso',
                motivo: 'el usuario de la API no tiene la política sensitive: RouterOS no devuelve las claves',
            }
        }
        const secretos = new Map<string, string>()
        for (const o of objetos) {
            if (o.name && o.password) secretos.set(claveSecret(o.name), o.password)
        }
        return { ok: true, secretos }
    },
}
