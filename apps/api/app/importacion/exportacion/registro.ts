import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { directorioComprobantes } from '#billing/comprobantes_archivos'
import { NoEncontrado } from '#shared/errores'
import { codificarCursor, decodificarCursor, LIMITE_MAXIMO, LIMITE_POR_DEFECTO } from '#shared/paginacion'
import type { Entidad } from '#importacion/canonico'
import type { TotalesExportacion } from '#importacion/exportacion/generador'

/**
 * Registro de las exportaciones portables (`importacion.exportaciones`, fase X) y su lugar en el
 * almacenamiento compartido: `COMPROBANTES_DIR/exportaciones/<empresa>/` (CLAUDE.md §14), montado en
 * la API (descarga) y en `importacion-worker` (genera). Nunca en la base.
 */

export const TABLA_EXPORTACIONES = 'importacion.exportaciones'
export const ESTADOS_EXPORTACION = ['en_cola', 'generando', 'lista', 'fallida', 'expirada'] as const
export type EstadoExportacion = (typeof ESTADOS_EXPORTACION)[number]
export const FORMATOS_EXPORTACION = ['csv'] as const
export type FormatoExportacion = (typeof FORMATOS_EXPORTACION)[number]

/** Listas que se conservan por empresa; al terminar una, las más viejas pasan a `expirada`. */
export const EXPORTACIONES_CONSERVADAS = 5

export interface FilaExportacion {
    id: number
    empresa_id: number
    formato: FormatoExportacion
    estado: EstadoExportacion
    archivo: string | null
    ruta: string | null
    tamano_bytes: string | number | null
    sha256: string | null
    filas: Record<Entidad, number> | null
    totales: TotalesExportacion | null
    error_codigo: string | null
    error: string | null
    solicitada_por: number | null
    canal: string | null
    request_id: string | null
    solicitada_en: Date
    iniciada_en: Date | null
    terminada_en: Date | null
    expirada_en: Date | null
}

export interface Exportacion {
    id: number
    empresa_id: number
    formato: FormatoExportacion
    estado: EstadoExportacion
    archivo: string | null
    tamano_bytes: number | null
    sha256: string | null
    filas: Record<Entidad, number> | null
    totales: TotalesExportacion | null
    error_codigo: string | null
    error: string | null
    solicitada_por: { id: number; nombre: string } | null
    solicitada_en: string
    iniciada_en: string | null
    terminada_en: string | null
    expirada_en: string | null
    descargable: boolean
}

// ── Almacenamiento ────────────────────────────────────────────────────────────────────────────

/** Carpeta raíz de las exportaciones (absoluta). */
export function directorioExportaciones(): string {
    return join(directorioComprobantes(), 'exportaciones')
}

/** Ruta relativa del archivo de una exportación: `<empresa>/argosisp-e<empresa>-<marca>-<id>.zip`. */
export function rutaNueva(empresaId: number, id: number, ahora: Date): { ruta: string; archivo: string } {
    const marca = ahora
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d+Z$/, 'Z')
    const archivo = `argosisp-e${empresaId}-${marca}-${id}.zip`
    return { ruta: `${empresaId}/${archivo}`, archivo }
}

/** Ruta absoluta de un archivo guardado; rechaza rutas que salgan de la carpeta. */
export function rutaAbsolutaExportacion(ruta: string): string {
    const raiz = resolve(directorioExportaciones())
    const destino = resolve(raiz, ruta)
    const rel = relative(raiz, destino)
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
        throw new NoEncontrado('El archivo de la exportación no existe')
    }
    return destino
}

/** Flujo de lectura del archivo y su tamaño; 404 si ya no está. */
export async function abrirArchivo(ruta: string) {
    const absoluta = rutaAbsolutaExportacion(ruta)
    try {
        const s = await stat(absoluta)
        return { flujo: createReadStream(absoluta), tamano: s.size }
    } catch {
        throw new NoEncontrado('El archivo de la exportación ya no está en el almacenamiento')
    }
}

// ── Lectura ───────────────────────────────────────────────────────────────────────────────────

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)

type FilaConNombre = FilaExportacion & { solicitada_nombre: string | null }

export function serializarExportacion(f: FilaConNombre): Exportacion {
    return {
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        formato: f.formato,
        estado: f.estado,
        archivo: f.archivo,
        tamano_bytes: f.tamano_bytes === null ? null : Number(f.tamano_bytes),
        sha256: f.sha256,
        filas: f.filas,
        totales: f.totales,
        error_codigo: f.error_codigo,
        error: f.error,
        solicitada_por: f.solicitada_por
            ? { id: Number(f.solicitada_por), nombre: f.solicitada_nombre ?? '' }
            : null,
        solicitada_en: new Date(f.solicitada_en).toISOString(),
        iniciada_en: iso(f.iniciada_en),
        terminada_en: iso(f.terminada_en),
        expirada_en: iso(f.expirada_en),
        descargable: f.estado === 'lista',
    }
}

function consulta(cliente: Pick<QueryClientContract, 'from'>) {
    return cliente
        .from(`${TABLA_EXPORTACIONES} as x`)
        .leftJoin('core.usuarios as u', 'u.id', 'x.solicitada_por')
        .select('x.*', 'u.nombre as solicitada_nombre')
}

export async function leerExportacion(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<FilaExportacion | null> {
    return (
        ((await cliente.from(TABLA_EXPORTACIONES).where('id', id).first()) as FilaExportacion | null) ?? null
    )
}

/** Una exportación de la empresa activa; 404 si no existe o es de otra empresa. */
export async function verExportacion(id: number, empresaId: number): Promise<Exportacion> {
    const fila = (await consulta(db)
        .where('x.id', id)
        .where('x.empresa_id', empresaId)
        .first()) as FilaConNombre | null
    if (!fila) throw new NoEncontrado('La exportación no existe')
    return serializarExportacion(fila)
}

/** De la más nueva a la más vieja (por id), paginado por cursor. */
export async function listarExportaciones(
    empresaId: number,
    opciones: { estado?: EstadoExportacion; cursor?: string; limit?: number },
): Promise<{ data: Exportacion[]; nextCursor: string | null }> {
    const limite = Math.min(Math.max(opciones.limit ?? LIMITE_POR_DEFECTO, 1), LIMITE_MAXIMO)
    const q = consulta(db).where('x.empresa_id', empresaId)
    if (opciones.estado) q.where('x.estado', opciones.estado)
    if (opciones.cursor) q.where('x.id', '<', decodificarCursor(opciones.cursor))
    const filas = (await q.orderBy('x.id', 'desc').limit(limite + 1)) as FilaConNombre[]
    const hayMas = filas.length > limite
    const data = (hayMas ? filas.slice(0, limite) : filas).map(serializarExportacion)
    return { data, nextCursor: hayMas ? codificarCursor(data.at(-1)!.id) : null }
}
