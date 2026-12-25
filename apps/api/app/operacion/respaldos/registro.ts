import db from '@adonisjs/lucid/services/db'
import { NoEncontrado } from '#shared/errores'
import { codificarCursor, decodificarCursor, LIMITE_MAXIMO, LIMITE_POR_DEFECTO } from '#shared/paginacion'
import type {
    ComprobantesAgente,
    MotivoUbicacionRespaldo,
    OrigenRespaldo,
    UbicacionRespaldo,
} from '#operacion/respaldos/agente'

/** Lectura de `core.respaldos` (fase E de `contratos/respaldos-y-migracion.md`). */

export const ESTADOS_RESPALDO = ['solicitado', 'en_curso', 'listo', 'fallido', 'borrado', 'expirado'] as const
export type EstadoRespaldo = (typeof ESTADOS_RESPALDO)[number]
/** Estados que la lista muestra por defecto (los borrados y expirados solo con `?estado=`). */
export const ESTADOS_VISIBLES: EstadoRespaldo[] = ['solicitado', 'en_curso', 'listo', 'fallido']

export interface FilaRespaldo {
    id: number
    origen: OrigenRespaldo
    estado: EstadoRespaldo
    trabajo_id: string | null
    clave: string | null
    solicitado_por: number | null
    solicitado_en: Date
    iniciado_en: Date | null
    terminado_en: Date | null
    fecha: Date | null
    archivo: string | null
    tamano_bytes: string | number | null
    cifrado: boolean | null
    sha256: string | null
    verificado: boolean | null
    ubicacion: UbicacionRespaldo | null
    ubicacion_motivo: MotivoUbicacionRespaldo | null
    version_argosisp: string | null
    ultima_migracion: string | null
    filas_total: string | number | null
    comprobantes: ComprobantesAgente | null
    causa: string | null
    aviso: string | null
    intentos_despacho: number
    borrado_por: number | null
    borrado_en: Date | null
    actualizado_en: Date
}

export interface Respaldo {
    id: number
    origen: OrigenRespaldo
    estado: EstadoRespaldo
    clave: string | null
    fecha: string | null
    solicitado_por: { id: number; nombre: string } | null
    solicitado_en: string
    iniciado_en: string | null
    terminado_en: string | null
    archivo: string | null
    tamano_bytes: number | null
    cifrado: boolean | null
    sha256: string | null
    verificado: boolean | null
    ubicacion: UbicacionRespaldo | null
    ubicacion_motivo: MotivoUbicacionRespaldo | null
    version_argosisp: string | null
    ultima_migracion: string | null
    filas_total: number | null
    comprobantes: ComprobantesAgente | null
    causa: string | null
    aviso: string | null
    borrado_por: { id: number; nombre: string } | null
    borrado_en: string | null
    /** listo y cifrado con age (la descarga además exige destinatarios configurados en el servicio) */
    descargable: boolean
    /** manual y listo */
    borrable: boolean
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)
const numero = (v: string | number | null) => (v === null ? null : Number(v))

type FilaConNombres = FilaRespaldo & { solicitado_nombre: string | null; borrado_nombre: string | null }

export function serializarRespaldo(f: FilaConNombres): Respaldo {
    return {
        id: Number(f.id),
        origen: f.origen,
        estado: f.estado,
        clave: f.clave,
        fecha: iso(f.fecha),
        solicitado_por: f.solicitado_por
            ? { id: Number(f.solicitado_por), nombre: f.solicitado_nombre ?? '' }
            : null,
        solicitado_en: new Date(f.solicitado_en).toISOString(),
        iniciado_en: iso(f.iniciado_en),
        terminado_en: iso(f.terminado_en),
        archivo: f.archivo,
        tamano_bytes: numero(f.tamano_bytes),
        cifrado: f.cifrado,
        sha256: f.sha256,
        verificado: f.verificado,
        ubicacion: f.ubicacion,
        ubicacion_motivo: f.ubicacion_motivo ?? null,
        version_argosisp: f.version_argosisp,
        ultima_migracion: f.ultima_migracion,
        filas_total: numero(f.filas_total),
        comprobantes: f.comprobantes,
        causa: f.causa,
        aviso: f.aviso,
        borrado_por: f.borrado_por ? { id: Number(f.borrado_por), nombre: f.borrado_nombre ?? '' } : null,
        borrado_en: iso(f.borrado_en),
        descargable: f.estado === 'listo' && f.cifrado === true,
        borrable: f.estado === 'listo' && f.origen === 'manual',
    }
}

type Cliente = Pick<typeof db, 'from'>

function consulta(cliente: Cliente) {
    return cliente
        .from('core.respaldos as r')
        .leftJoin('core.usuarios as us', 'us.id', 'r.solicitado_por')
        .leftJoin('core.usuarios as ub', 'ub.id', 'r.borrado_por')
        .select('r.*', 'us.nombre as solicitado_nombre', 'ub.nombre as borrado_nombre')
}

export async function verRespaldo(id: number, cliente: Cliente = db): Promise<Respaldo> {
    const fila = (await consulta(cliente).where('r.id', id).first()) as FilaConNombres | null
    if (!fila) throw new NoEncontrado('El respaldo no existe')
    return serializarRespaldo(fila)
}

/** Del más nuevo al más viejo (por id), paginado por cursor. */
export async function listarRespaldos(opciones: {
    estado?: EstadoRespaldo
    cursor?: string
    limit?: number
}): Promise<{ data: Respaldo[]; nextCursor: string | null }> {
    const limite = Math.min(Math.max(opciones.limit ?? LIMITE_POR_DEFECTO, 1), LIMITE_MAXIMO)
    const q = consulta(db)
    if (opciones.estado) q.where('r.estado', opciones.estado)
    else q.whereIn('r.estado', ESTADOS_VISIBLES)
    if (opciones.cursor) q.where('r.id', '<', decodificarCursor(opciones.cursor))
    const filas = (await q.orderBy('r.id', 'desc').limit(limite + 1)) as FilaConNombres[]
    const hayMas = filas.length > limite
    const data = (hayMas ? filas.slice(0, limite) : filas).map(serializarRespaldo)
    return { data, nextCursor: hayMas ? codificarCursor(data.at(-1)!.id) : null }
}
