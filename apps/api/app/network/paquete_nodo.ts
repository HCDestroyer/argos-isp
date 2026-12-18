import type { Transaccion } from '#shared/domain_action'
import { ValidacionFallida, type ErrorCampo } from '#shared/errores'
import type { ComponenteServicio, TipoServicio } from '#core/tipos_servicio'
import { conIptv } from '#core/iptv'
import { guardarPaqueteNodo } from '#integraciones/nodo/cliente'
import type { PlanVista } from '#network/consultas/planes'

/**
 * Plan de IPTV en Nodo (`contratos/nodo-iptv.md` §5, N-A3): `pantallas` (reproducciones a la vez),
 * `equipos_max` (null = Nodo usa `pantallas + 2`) y `grupos[]` (ids de grupos de canales del catálogo de
 * Nodo, `GET /integraciones/nodo/grupos-canales`). Solo en planes `iptv` y `mixto` con IPTV; en los demás
 * quedan vacíos. Al crear o cambiar un plan con IPTV se encola `PUT /integracion/paquetes/{plan_id}` en
 * la transacción de la acción (los planes son compartidos: va a cada Nodo con un conector encendido).
 */

export interface CamposIptvPlan {
    pantallas: number | null
    equipos_max: number | null
    /** JSON para la columna jsonb */
    grupos: string
}

/** Lo que guarda el plan de IPTV según su tipo; 422 por campo si no es coherente. */
export function camposIptvPlan(
    tipo: { tipo_servicio: TipoServicio; componentes: readonly ComponenteServicio[] },
    datos: { pantallas?: number | null; equipos_max?: number | null; grupos?: unknown[] | null },
): CamposIptvPlan {
    if (!conIptv(tipo.tipo_servicio, tipo.componentes)) {
        return { pantallas: null, equipos_max: null, grupos: '[]' }
    }
    const errores: ErrorCampo[] = []
    const pantallas = datos.pantallas ?? 1
    const grupos = datos.grupos ?? []
    for (const [i, g] of grupos.entries()) {
        const valido =
            (typeof g === 'string' && g.trim().length >= 1 && g.length <= 100) ||
            (typeof g === 'number' && Number.isInteger(g) && g >= 0)
        if (!valido) {
            errores.push({
                field: `grupos.${i}`,
                rule: 'grupo',
                message: 'Cada grupo es el id de Nodo (texto o entero)',
            })
        }
    }
    if (new Set(grupos.map(String)).size !== grupos.length) {
        errores.push({ field: 'grupos', rule: 'distintos', message: 'Los grupos de canales no se repiten' })
    }
    if (datos.equipos_max !== null && datos.equipos_max !== undefined && datos.equipos_max < pantallas) {
        errores.push({
            field: 'equipos_max',
            rule: 'min',
            message: 'Los equipos a la vez no pueden ser menos que las pantallas',
        })
    }
    if (errores.length > 0) throw new ValidacionFallida(errores, errores[0]!.message)
    return { pantallas, equipos_max: datos.equipos_max ?? null, grupos: JSON.stringify(grupos) }
}

const CAMPOS_PAQUETE = [
    'nombre',
    'pantallas',
    'equipos_max',
    'grupos',
    'activo',
    'tipo_servicio',
    'componentes',
] as const

/**
 * Encola el paquete en Nodo si el plan tiene IPTV y cambió algo que Nodo usa (o se acaba de crear). Un
 * plan que pierde la IPTV va a Nodo con `activo: false`. Devuelve si encoló algo.
 */
export async function sincronizarPaqueteNodo(
    t: Transaccion,
    antes: PlanVista | null,
    despues: PlanVista,
    opciones: { forzar?: boolean } = {},
): Promise<boolean> {
    const tenia = antes !== null && conIptv(antes.tipo_servicio, antes.componentes)
    const tiene = conIptv(despues.tipo_servicio, despues.componentes)
    if (!tiene && !tenia) return false
    const cambio =
        opciones.forzar ||
        antes === null ||
        CAMPOS_PAQUETE.some((c) => JSON.stringify(antes[c] ?? null) !== JSON.stringify(despues[c] ?? null))
    if (!cambio) return false
    const fuente = tiene ? despues : antes!
    const encolados = await guardarPaqueteNodo(t, {
        plan_id: despues.id,
        empresa_id: null,
        nombre: despues.nombre,
        pantallas: fuente.pantallas ?? 1,
        equipos_max: fuente.equipos_max ?? null,
        grupos: (fuente.grupos ?? []) as Array<string | number>,
        activo: tiene && despues.activo,
    })
    return encolados.length > 0
}
