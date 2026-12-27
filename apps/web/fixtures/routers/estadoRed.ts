import type { Schema } from '@argosisp/contracts'
import type { RutasFixture } from '~/utils/fetchFixtures'
import { bd } from '../bd'
import { conPermiso, empresasDeLista, paginar, usuariosPorToken } from '../comun'
import { direccionamiento } from './pools'

/**
 * `GET /routers/estado-red` (A2, PR #536): por router, las cifras de `resumen-sesiones` (null sin
 * `sesiones.ver`), la ocupación IPv4 y sus redes como en `direccionamiento`, con los mismos filtros
 * que `GET /routers`. La lista de routers lo lee en una sola llamada.
 */
export const rutasEstadoRed: RutasFixture = {
    'GET /api/v1/routers/estado-red': conPermiso('routers.ver', (solicitud) => {
        const activo = solicitud.query.get('activo')
        const empresas = empresasDeLista(solicitud)
        const verSesiones = Boolean(solicitud.token && usuariosPorToken[solicitud.token]?.permisos.includes('sesiones.ver'))
        const filas = bd.routers
            .filter(router => activo === null || String(router.activo) === activo)
            .filter(router => empresas === null || router.empresa_sugerida_id === null || empresas.includes(router.empresa_sugerida_id)
                || bd.servicios.some(s => s.router_id === router.id && empresas.includes(s.empresa_id)))
            .map((router): Schema<'EstadoRedRouter'> => {
                const servicios = bd.servicios.filter(s => s.router_id === router.id && !['retirado', 'pendiente_instalacion'].includes(s.estado) && (s.tipo_conexion ?? 'pppoe') === 'pppoe')
                const abiertas = bd.sesiones.filter(s => s.router_id === router.id && s.fin === null)
                const direcciones = direccionamiento(router.id)
                return {
                    router_id: router.id,
                    sesiones: verSesiones
                        ? { servicios: servicios.length, con_sesion_activa: servicios.filter(s => abiertas.some(a => a.servicio_id === s.id)).length, sesiones_activas: abiertas.length }
                        : null,
                    ocupacion_ipv4: direcciones.ocupacion.ipv4,
                    redes_ipv4: direcciones.redes_ipv4.map(red => ({ id: red.id, nombre: red.nombre, cidr: red.cidr, uso: red.uso ?? 'clientes', ocupacion: red.ocupacion })),
                }
            })
        return { status: 200, cuerpo: paginar(filas, solicitud) }
    }),
}
