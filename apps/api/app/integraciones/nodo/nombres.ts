import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Nombres para leer la pantalla de Nodo sin pedir cada servicio aparte (diseño «Configuración de TV»,
 * ◆2): código y nombre del servicio, nombre del cliente y nombre del plan de los envíos y de los
 * ejemplos de una conciliación. Se leen al responder (un nombre cambia y la bitácora no se reescribe).
 * Un servicio eliminado (solo en Nodo) o un plan borrado quedan en null.
 */

export interface NombresServicio {
    servicio_codigo: string | null
    servicio_nombre: string | null
    cliente_id: number | null
    cliente_nombre: string | null
    plan_id: number | null
    plan_nombre: string | null
}

const SIN_NOMBRES: NombresServicio = {
    servicio_codigo: null,
    servicio_nombre: null,
    cliente_id: null,
    cliente_nombre: null,
    plan_id: null,
    plan_nombre: null,
}

/** Código, nombre, cliente y plan de cada servicio de la lista (una consulta). */
export async function nombresDeServicios(
    ids: number[],
    cliente: QueryClientContract = db.connection(),
): Promise<Map<number, NombresServicio>> {
    const unicos = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))]
    if (unicos.length === 0) return new Map()
    const filas = (await cliente
        .from('core.servicios as s')
        .leftJoin('core.clientes as c', 'c.id', 's.cliente_id')
        .leftJoin('network.planes as p', 'p.id', 's.plan_id')
        .whereIn('s.id', unicos)
        .select(
            's.id',
            's.codigo',
            's.nombre',
            's.cliente_id',
            'c.nombre as cliente_nombre',
            's.plan_id',
            'p.nombre as plan_nombre',
        )) as Array<Record<string, unknown>>
    return new Map(
        filas.map((f) => [
            Number(f.id),
            {
                servicio_codigo: (f.codigo as string | null) ?? null,
                servicio_nombre: (f.nombre as string | null) ?? null,
                cliente_id: f.cliente_id === null ? null : Number(f.cliente_id),
                cliente_nombre: (f.cliente_nombre as string | null) ?? null,
                plan_id: f.plan_id === null ? null : Number(f.plan_id),
                plan_nombre: (f.plan_nombre as string | null) ?? null,
            },
        ]),
    )
}

/** Nombre de cada plan de la lista (una consulta). */
export async function nombresDePlanes(
    ids: number[],
    cliente: QueryClientContract = db.connection(),
): Promise<Map<number, string>> {
    const unicos = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))]
    if (unicos.length === 0) return new Map()
    const filas = (await cliente
        .from('network.planes')
        .whereIn('id', unicos)
        .select('id', 'nombre')) as Array<{ id: number | string; nombre: string }>
    return new Map(filas.map((f) => [Number(f.id), f.nombre]))
}

/** Campos que suma cada fila con `servicio_id` y `plan_id` (el plan propio manda sobre el del servicio). */
export interface ConNombres {
    servicio_codigo: string | null
    servicio_nombre: string | null
    cliente_id: number | null
    cliente_nombre: string | null
    plan_nombre: string | null
}

/**
 * Suma los nombres a cada fila. `plan_nombre` es el del `plan_id` de la fila si lo trae (un paquete);
 * si no, el del plan actual del servicio.
 */
export async function conNombres<T extends { servicio_id: number | null; plan_id?: number | null }>(
    filas: T[],
    cliente: QueryClientContract = db.connection(),
): Promise<Array<T & ConNombres>> {
    const servicios = await nombresDeServicios(
        filas.map((f) => f.servicio_id).filter((id): id is number => id !== null),
        cliente,
    )
    const planes = await nombresDePlanes(
        filas.map((f) => f.plan_id ?? null).filter((id): id is number => id !== null),
        cliente,
    )
    return filas.map((f) => {
        const s = (f.servicio_id !== null ? servicios.get(f.servicio_id) : undefined) ?? SIN_NOMBRES
        const planPropio = f.plan_id ? (planes.get(f.plan_id) ?? null) : null
        return {
            ...f,
            servicio_codigo: s.servicio_codigo,
            servicio_nombre: s.servicio_nombre,
            cliente_id: s.cliente_id,
            cliente_nombre: s.cliente_nombre,
            plan_nombre: f.plan_id ? planPropio : s.plan_nombre,
        }
    })
}

/**
 * Filtro `q` de una lista con `servicio_id` y `plan_id` (envíos a Nodo): parte del código o del nombre
 * del servicio, del nombre del titular o del nombre del plan, los mismos que suma `conNombres` (el plan
 * propio de la fila si lo trae; si no, el plan actual del servicio). Sin distinguir mayúsculas; `%`, `_`
 * y `\` del texto se buscan literales. Devuelve el SQL y sus valores para un `whereRaw` sobre `tabla`.
 */
export function filtroNombres(tabla: string, texto: string): [string, string[]] {
    const patron = `%${texto.replace(/[%_\\]/g, '\\$&')}%`
    const sql = `(EXISTS (
            SELECT 1 FROM core.servicios s
            LEFT JOIN core.clientes c ON c.id = s.cliente_id
            LEFT JOIN network.planes p ON p.id = s.plan_id
            WHERE s.id = ${tabla}.servicio_id
              AND (s.codigo ILIKE ? OR s.nombre ILIKE ? OR c.nombre ILIKE ?
                   OR (${tabla}.plan_id IS NULL AND p.nombre ILIKE ?))
        ) OR EXISTS (
            SELECT 1 FROM network.planes pp WHERE pp.id = ${tabla}.plan_id AND pp.nombre ILIKE ?
        ))`
    return [sql, [patron, patron, patron, patron, patron]]
}
