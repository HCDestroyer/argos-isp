import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Tipo de plan (decisión del PM, 19 oct): `residencial`, `empresarial` o `dedicado`
 * (`network.planes.tipo`). Las reglas son **solo advertencias** (`warnings[]` en la respuesta de
 * crear o editar), nunca un 422:
 *
 * - `plan_dedicado_asimetrico`: un `dedicado` con bajada distinta de la subida.
 * - `plan_dedicado_compartido`: un `dedicado` con `reuso` (compartición 1:N) distinto de 1.
 * - `servicio_cliente_cf`: un servicio de un plan `empresarial` o `dedicado` cuyo cliente factura
 *   como CF (`tipo_documento_fiscal = 'cf'`).
 */
export const TIPOS_PLAN = ['residencial', 'empresarial', 'dedicado'] as const
export type TipoPlan = (typeof TIPOS_PLAN)[number]

export interface Advertencia {
    codigo:
        | 'plan_dedicado_asimetrico'
        | 'plan_dedicado_compartido'
        | 'servicio_cliente_cf'
        | 'punto_rango_no_usado'
        | 'ip_publica_pendiente'
        /** alta de un servicio de cable con `router_id`: el cable no usa router y se ignoró (`tipos-servicio.md` §2) */
        | 'router_ignorado_cable'
    mensaje: string
}

export function advertenciasPlan(plan: {
    tipo: TipoPlan
    /** null solo en un plan de cable (`contratos/tipos-servicio.md`) */
    bajada_kbps: number | null
    subida_kbps: number | null
    reuso: number
}): Advertencia[] {
    if (plan.tipo !== 'dedicado') return []
    const advertencias: Advertencia[] = []
    if (plan.bajada_kbps !== null && Number(plan.bajada_kbps) !== Number(plan.subida_kbps)) {
        advertencias.push({
            codigo: 'plan_dedicado_asimetrico',
            mensaje: `Plan dedicado asimétrico: ${plan.bajada_kbps} kbps de bajada y ${plan.subida_kbps} de subida`,
        })
    }
    if (Number(plan.reuso) !== 1) {
        advertencias.push({
            codigo: 'plan_dedicado_compartido',
            mensaje: `Plan dedicado con compartición 1:${plan.reuso}; un dedicado suele ser 1:1`,
        })
    }
    return advertencias
}

/**
 * Advertencias de un servicio: el tipo de su plan con el documento fiscal de su cliente y, desde los
 * puntos de acceso (`contratos/antenas.md`, decisión del PM del 3 dic 2026), la IP pública que manda sobre
 * el rango del punto (`punto_rango_no_usado`) y la IP pública pendiente tras un cambio de router
 * (`ip_publica_pendiente`). Nunca bloquean.
 */
export async function advertenciasServicio(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<Advertencia[]> {
    const fila = (await cliente
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .join('core.clientes as c', 'c.id', 's.cliente_id')
        .where('s.id', servicioId)
        .select(
            'p.tipo',
            'p.nombre',
            'c.tipo_documento_fiscal',
            's.ip_publica_pendiente_desde',
            cliente.raw(`(SELECT COALESCE(pa.nombre, o.nombre || ' · ' || pa.identificador)
                            FROM network.puntos_acceso pa LEFT JOIN network.olts o ON o.id = pa.olt_id
                           WHERE pa.id = s.punto_acceso_id
                             AND EXISTS (SELECT 1 FROM network.redes_ipv4 rr WHERE rr.punto_acceso_id = pa.id)
                             AND EXISTS (SELECT 1 FROM network.ipv4_asignaciones a
                                           JOIN network.redes_ipv4 r ON r.id = a.red_id
                                          WHERE a.servicio_id = s.id AND a.fin IS NULL AND r.publica)
                         ) AS punto_rango_no_usado`),
        )
        .first()) as {
        tipo: TipoPlan
        nombre: string
        tipo_documento_fiscal: string | null
        ip_publica_pendiente_desde: string | null
        punto_rango_no_usado: string | null
    } | null
    if (!fila) return []
    const advertencias: Advertencia[] = []
    if (fila.tipo !== 'residencial' && fila.tipo_documento_fiscal === 'cf') {
        advertencias.push({
            codigo: 'servicio_cliente_cf',
            mensaje: `El plan ${fila.nombre} es ${fila.tipo} y el cliente factura como consumidor final (CF)`,
        })
    }
    if (fila.punto_rango_no_usado) {
        advertencias.push({
            codigo: 'punto_rango_no_usado',
            mensaje: `El servicio tiene IP pública: no se usó el rango de «${fila.punto_rango_no_usado}»`,
        })
    }
    if (fila.ip_publica_pendiente_desde) {
        advertencias.push({
            codigo: 'ip_publica_pendiente',
            mensaje:
                'Cambió de router y el router nuevo no tiene IP pública libre: conserva la anterior hasta que se decida',
        })
    }
    return advertencias
}
