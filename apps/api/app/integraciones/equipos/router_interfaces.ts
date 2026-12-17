import { routerDispatcher } from '#network/routeros/consultas'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { bitacoraRed, fabricaPorDefecto, type OpcionesDispatcher } from '#network/routeros/dispatcher'
import { ErrorRouterOS, RouterOSInalcanzable } from '#network/routeros/errores'
import { RouterNoResponde } from '#network/routeros/inventario_acceso'
import type { ObjetoRouterOS } from '#network/routeros/cliente'

/**
 * Interfaces de un router para el desplegable «Interfaz» de una VLAN nueva en «Traer configuración de
 * SmartOLT» (pedido de A4, 1 dic 2026). Lo mínimo de lectura, reutilizando el cliente de RouterOS de
 * `network/routeros` (frente de A2): **un** `GET /rest/interface`, nada se escribe. El GET queda en
 * `audit.red` (`operacion: interfaces_router`, con `request_id`), como las lecturas de descubrir.
 *
 * Sin objetos dinámicos (sesiones `<pppoe-…>`, VLAN dinámicas). Router inexistente, sin credenciales
 * de la API REST o que no responde: 502 `router_no_responde` (el mismo error que descubrir).
 */

export interface InterfazRouter {
    nombre: string
    /** tipo de RouterOS: `ether`, `sfp`, `vlan`, `bridge`, `bond`, `wg`… */
    tipo: string
    deshabilitada: boolean
    /** `running` de RouterOS (con enlace); null si el router no lo dice */
    activa: boolean | null
    comentario: string | null
}

export interface InterfacesRouter {
    router_id: number
    interfaces: InterfazRouter[]
}

const si = (v: string | undefined) => v === 'true' || v === 'yes'

export function interfacesDe(lista: ObjetoRouterOS[]): InterfazRouter[] {
    return lista
        .filter((o) => !si(o.dynamic) && (o.name ?? '') !== '')
        .map((o) => ({
            nombre: o.name!,
            tipo: o.type ?? '',
            deshabilitada: si(o.disabled),
            activa: o.running === undefined ? null : si(o.running),
            comentario: o.comment === undefined || o.comment === '' ? null : o.comment,
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))
}

export async function leerInterfacesRouter(
    routerId: number,
    requestId: string,
    opciones: OpcionesDispatcher = {},
): Promise<InterfacesRouter> {
    const router = await routerDispatcher(routerId, undefined, opciones.red)
    if (!router) throw new RouterNoResponde(routerId, `el router ${routerId} no existe`)
    if (!router.con_credenciales) {
        throw new RouterNoResponde(routerId, `el router ${routerId} no tiene credenciales de la API REST`)
    }
    const cliente = (opciones.clientes ?? fabricaPorDefecto)(router.api)
    const comando = {
        metodo: 'GET',
        ruta: '/interface',
        operacion: 'interfaces_router',
        request_id: requestId,
    }
    const inicio = performance.now()
    try {
        const lista = await cliente.listar('/interface')
        await bitacoraRed.registrar({
            tipo: 'routeros',
            router_id: routerId,
            servicio_id: null,
            comando,
            respuesta: { status: 200, objetos: lista.length, rtt_ms: Math.round(performance.now() - inicio) },
            ok: true,
        })
        return { router_id: routerId, interfaces: interfacesDe(lista) }
    } catch (error) {
        await bitacoraRed.registrar({
            tipo: 'routeros',
            router_id: routerId,
            servicio_id: null,
            comando,
            respuesta: { error: mensajeErrorSeguro(error) },
            ok: false,
        })
        if (error instanceof RouterOSInalcanzable || error instanceof ErrorRouterOS) {
            throw new RouterNoResponde(
                routerId,
                `el router ${routerId} no respondió: ${mensajeErrorSeguro(error)}`,
            )
        }
        throw error
    } finally {
        cliente.cerrar()
    }
}
