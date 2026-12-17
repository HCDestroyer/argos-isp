import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado, Prohibido, ValidacionFallida } from '#shared/errores'
import { listarClientesValidator, type LISTAS_BUSQUEDA } from '#core/validators'

/**
 * Búsquedas guardadas (búsqueda avanzada, 16 dic 2026): criterios con nombre de una lista. Cada
 * quien ve las suyas y las compartidas por el equipo en sus empresas (la de la búsqueda o ninguna).
 * Se guardan criterios, nunca resultados.
 */

export type ListaBusqueda = (typeof LISTAS_BUSQUEDA)[number]

export interface BusquedaGuardadaVista {
    id: number
    usuario_id: number
    usuario_nombre: string | null
    empresa_id: number | null
    lista: ListaBusqueda
    nombre: string
    criterios: Record<string, unknown>
    compartida: boolean
    /** es de quien consulta (puede renombrarla, compartirla y borrarla) */
    propia: boolean
    version: number
    created_at: Date
    updated_at: Date
}

/** Validador de los criterios de cada lista: el mismo de su `GET`. */
const VALIDADORES = { clientes: listarClientesValidator } satisfies Record<ListaBusqueda, unknown>

/** Tamaño máximo de los criterios guardados (JSON). */
const MAXIMO_CRITERIOS = 4000

/** Permiso para ver la lista de cada tipo de búsqueda. */
export const PERMISO_LISTA: Record<ListaBusqueda, string> = { clientes: 'clientes.ver' }

/**
 * Valida los criterios con el validador de su lista (lo que no conoce se descarta) y les quita la
 * paginación: al abrir la búsqueda se empieza desde la primera página.
 */
export async function validarCriterios(
    lista: ListaBusqueda,
    criterios: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    const validados = (await VALIDADORES[lista].validate(criterios)) as Record<string, unknown>
    const resto = { ...validados }
    delete resto.cursor
    delete resto.limit
    const limpios = Object.fromEntries(Object.entries(resto).filter(([, v]) => v !== undefined))
    if (JSON.stringify(limpios).length > MAXIMO_CRITERIOS) {
        throw new ValidacionFallida([
            {
                field: 'criterios',
                message: `Los criterios no pueden pasar de ${MAXIMO_CRITERIOS} caracteres`,
                rule: 'maxLength',
            },
        ])
    }
    return limpios
}

function columnas(cliente: QueryClientContract, usuarioId: number) {
    return [
        'b.id',
        'b.usuario_id',
        cliente.raw('(SELECT u.nombre FROM core.usuarios u WHERE u.id = b.usuario_id) AS usuario_nombre'),
        'b.empresa_id',
        'b.lista',
        'b.nombre',
        'b.criterios',
        'b.compartida',
        cliente.raw('(b.usuario_id = ?) AS propia', [usuarioId]),
        'b.version',
        'b.created_at',
        'b.updated_at',
    ]
}

/** Las mías y las compartidas del equipo en mis empresas (`empresas` null = todas), por nombre. */
export async function listarBusquedasGuardadas(
    usuarioId: number,
    lista: ListaBusqueda,
    empresas: number[] | null,
): Promise<BusquedaGuardadaVista[]> {
    const conexion = db.connection()
    const filas = (await conexion
        .from('core.busquedas_guardadas as b')
        .where('b.lista', lista)
        .where((w) =>
            w.where('b.usuario_id', usuarioId).orWhere((c) => {
                c.where('b.compartida', true)
                if (empresas !== null) {
                    c.where((e) => e.whereNull('b.empresa_id').orWhereIn('b.empresa_id', empresas))
                }
            }),
        )
        .orderByRaw('(b.usuario_id = ?) DESC, lower(b.nombre) ASC, b.id ASC', [usuarioId])
        .select(columnas(conexion, usuarioId))) as BusquedaGuardadaVista[]
    return filas.map((f) => ({ ...f, id: Number(f.id), usuario_id: Number(f.usuario_id) }))
}

/** Una búsqueda guardada **propia** (404 si no existe o no se ve; 403 si es de otro). */
export async function verBusquedaPropia(
    cliente: QueryClientContract,
    id: number,
    usuarioId: number,
): Promise<BusquedaGuardadaVista> {
    const fila = (await cliente
        .from('core.busquedas_guardadas as b')
        .where('b.id', id)
        .select(columnas(cliente, usuarioId))
        .first()) as BusquedaGuardadaVista | null
    if (!fila || (!fila.propia && !fila.compartida)) {
        throw new NoEncontrado(`La búsqueda guardada ${id} no existe`)
    }
    if (!fila.propia) throw new Prohibido('Solo quien guardó la búsqueda puede cambiarla')
    return { ...fila, id: Number(fila.id), usuario_id: Number(fila.usuario_id) }
}
