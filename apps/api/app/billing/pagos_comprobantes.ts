import { createHash, randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ContextoAccion } from '#shared/contexto'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado, Problema, ValidacionFallida } from '#shared/errores'
import type { MetodoPago } from '#shared/eventos'
import { espacio } from '#shared/almacenamiento/index'
import {
    TAMANO_MAXIMO_COMPROBANTE,
    detectarTipoComprobante,
    extensionComprobante,
    type TipoComprobante,
} from '#billing/comprobantes_archivos'

/**
 * Comprobante adjunto al pago (diseño «Adjuntar comprobante al cobrar», aprobado por el PM el 16 dic
 * 2026). La foto o el PDF de la boleta, la transferencia o la remesa que el cajero adjunta al cobrar
 * (`POST /pagos` con `comprobante_adjunto_id`) o después (`POST /pagos/:id/comprobante`). Siempre
 * opcional; solo con los métodos de `METODOS_CON_COMPROBANTE`. No pasa por `billing.comprobantes` (la
 * bandeja de revisión del portal e Iris): el cajero ya validó el pago al cobrar.
 *
 * - El archivo se sube aparte (`POST /pagos/adjuntos`) a `billing.pagos_adjuntos` y vive en el
 *   almacenamiento compartido (`pagos/AAAA/MM/<uuid>.<ext>`); el tipo sale de la firma (JPG, PNG, WebP
 *   o PDF), hasta 5 MB.
 * - `billing.pagos_comprobantes` liga el adjunto al pago, solo inserciones. Reemplazar agrega una fila
 *   con `reemplaza_id` y motivo; el vigente es el que nadie reemplaza. Con el pago anulado se puede ver,
 *   no cambiar.
 */

/** Transferencia (mismo banco y ACH), depósito (boleta y agente bancario) y remesa. */
export const METODOS_CON_COMPROBANTE = ['transferencia', 'ach', 'deposito', 'agente', 'remesa'] as const

export type OrigenComprobantePago = 'cobro' | 'despues' | 'reemplazo'

/** Un adjunto sin usar más viejo que esto lo borra el cron `billing.adjuntos`. */
export const HORAS_ADJUNTO_HUERFANO = 24

export interface ComprobantePago {
    /** id de la fila en `billing.pagos_comprobantes` */
    id: number
    adjunto_id: number
    nombre: string | null
    tipo: TipoComprobante
    tamano: number
    sha256: string
    origen: OrigenComprobantePago
    subido_por: number | null
    subido_por_nombre: string | null
    subido_en: Date
    /** solo en un reemplazo: el comprobante que reemplazó y el motivo */
    reemplaza_id: number | null
    motivo: string | null
}

export interface ComprobanteAnterior extends ComprobantePago {
    /** el comprobante que lo reemplazó */
    reemplazado_por_id: number
}

export interface AdjuntoPagoVista {
    adjunto_id: number
    nombre: string | null
    tipo: TipoComprobante
    tamano: number
    sha256: string
}

export const archivosPagos = espacio('pagos', {
    invalida: 'El archivo del comprobante no existe',
    noEsta: 'El archivo del comprobante no está en el almacenamiento',
})

/** Ruta relativa (dentro de `pagos/`) para un adjunto nuevo: `AAAA/MM/<uuid>.<ext>`. */
export function nuevaRutaAdjunto(tipo: TipoComprobante, ahora = new Date()): string {
    const anio = String(ahora.getUTCFullYear())
    const mes = String(ahora.getUTCMonth() + 1).padStart(2, '0')
    return `${anio}/${mes}/${randomUUID()}.${extensionComprobante(tipo)}`
}

export class ComprobanteNoPermitidoMetodo extends Problema {
    constructor(metodo: string) {
        super(
            422,
            'comprobante_no_permitido_metodo',
            'Comprobante no permitido',
            `Un pago con método ${metodo} no lleva comprobante adjunto (solo transferencia, ACH, depósito, agente bancario y remesa)`,
            [{ field: 'metodo', message: 'Este método no lleva comprobante', rule: 'comprobante' }],
        )
    }
}

class AdjuntoNoEncontrado extends Problema {
    constructor(campo: string, adjuntoId: number) {
        super(
            422,
            'adjunto_no_encontrado',
            'Adjunto no encontrado',
            `El adjunto ${adjuntoId} no existe, ya se borró o lo subió otro usuario u otra empresa`,
            [{ field: campo, message: 'Sube el archivo otra vez', rule: 'exists' }],
        )
    }
}

/** 422 `archivo_muy_grande`: más de 5 MB (también lo usa la ruta antes de leer el archivo). */
export class ArchivoMuyGrande extends Problema {
    constructor(bytes: number) {
        super(
            422,
            'archivo_muy_grande',
            'Archivo muy grande',
            `El archivo pesa ${(bytes / 1024 / 1024).toFixed(1)} MB; el máximo es 5 MB`,
            [{ field: 'archivo', message: 'El máximo es 5 MB', rule: 'tamano' }],
        )
    }
}

/** Valida el archivo por su contenido: requerido, hasta 5 MB y JPG, PNG, WebP o PDF por la firma. */
export function validarArchivoAdjunto(contenido: Uint8Array | undefined): TipoComprobante {
    if (!contenido || contenido.length === 0) {
        throw new ValidacionFallida([{ field: 'archivo', message: 'Falta el archivo', rule: 'required' }])
    }
    if (contenido.length > TAMANO_MAXIMO_COMPROBANTE) throw new ArchivoMuyGrande(contenido.length)
    const tipo = detectarTipoComprobante(contenido)
    if (!tipo) {
        throw new Problema(
            422,
            'archivo_tipo_no_permitido',
            'Tipo de archivo no permitido',
            'Solo fotos JPG, PNG o WebP, o un PDF (se revisa el contenido, no la extensión)',
            [{ field: 'archivo', message: 'Solo fotos JPG, PNG o WebP, o un PDF', rule: 'tipo' }],
        )
    }
    return tipo
}

export function sha256De(contenido: Uint8Array): string {
    return createHash('sha256').update(contenido).digest('hex')
}

interface PagoBloqueado {
    id: number
    empresa_id: number
    cliente_id: number
    metodo: MetodoPago
    estado: string
}

/** Bloquea el pago (serializa los adjuntos del mismo pago). 404 si no existe. */
export async function bloquearPago(trx: TransactionClientContract, pagoId: number): Promise<PagoBloqueado> {
    const fila = (await trx
        .from('billing.pagos')
        .where('id', pagoId)
        .forUpdate()
        .select('id', 'empresa_id', 'cliente_id', 'metodo', 'estado')
        .first()) as PagoBloqueado | null
    if (!fila) throw new NoEncontrado(`El pago ${pagoId} no existe`)
    return {
        ...fila,
        id: Number(fila.id),
        empresa_id: Number(fila.empresa_id),
        cliente_id: Number(fila.cliente_id),
    }
}

/** 422 si el método no lleva comprobante; 409 `pago_anulado` si el pago está anulado. */
export function exigirPagoAdjuntable(pago: PagoBloqueado): void {
    if (!(METODOS_CON_COMPROBANTE as readonly string[]).includes(pago.metodo)) {
        throw new ComprobanteNoPermitidoMetodo(pago.metodo)
    }
    if (pago.estado === 'anulado') {
        throw new Conflicto(
            `El pago ${pago.id} está anulado: su comprobante se puede ver, no cambiar`,
            'pago_anulado',
            'Pago anulado',
        )
    }
}

/** Comprobante vigente (el que nadie reemplaza) de un pago; null si no tiene. */
export async function comprobanteVigenteId(
    cliente: QueryClientContract,
    pagoId: number,
): Promise<number | null> {
    const fila = (await cliente
        .from('billing.pagos_comprobantes as c')
        .where('c.pago_id', pagoId)
        .whereNotExists((q) => q.from('billing.pagos_comprobantes as r').whereRaw('r.reemplaza_id = c.id'))
        .select('c.id')
        .first()) as { id: number } | null
    return fila ? Number(fila.id) : null
}

/**
 * Liga un adjunto subido (`billing.pagos_adjuntos`) a un pago. El adjunto debe ser del mismo usuario
 * (si el actor es un usuario), de la empresa del pago (o sin empresa) y no estar usado. Devuelve la
 * fila nueva de `billing.pagos_comprobantes`.
 */
export async function ligarAdjunto(
    trx: TransactionClientContract,
    ctx: ContextoAccion,
    datos: {
        pago: PagoBloqueado
        adjunto_id: number
        campo: string
        origen: OrigenComprobantePago
        reemplaza_id?: number | null
        motivo?: string | null
    },
): Promise<{ id: number; adjunto: AdjuntoPagoVista }> {
    const adjunto = (await trx
        .from('billing.pagos_adjuntos')
        .where('id', datos.adjunto_id)
        .forUpdate()
        .select('id', 'empresa_id', 'subido_por', 'nombre', 'tipo', 'tamano', 'sha256')
        .first()) as {
        id: number
        empresa_id: number | null
        subido_por: number | null
        nombre: string | null
        tipo: TipoComprobante
        tamano: number
        sha256: string
    } | null
    const usuario = usuarioDelActor(ctx.actor)
    if (
        !adjunto ||
        (adjunto.empresa_id !== null && Number(adjunto.empresa_id) !== datos.pago.empresa_id) ||
        (usuario !== null && adjunto.subido_por !== null && Number(adjunto.subido_por) !== usuario)
    ) {
        throw new AdjuntoNoEncontrado(datos.campo, datos.adjunto_id)
    }
    const usado = await trx
        .from('billing.pagos_comprobantes')
        .where('adjunto_id', datos.adjunto_id)
        .select('id')
        .first()
    if (usado) {
        throw new Conflicto(
            `El adjunto ${datos.adjunto_id} ya es el comprobante de un pago; sube el archivo otra vez`,
            'adjunto_usado',
            'Adjunto ya usado',
        )
    }
    const [fila] = (await trx
        .table('billing.pagos_comprobantes')
        .insert({
            pago_id: datos.pago.id,
            empresa_id: datos.pago.empresa_id,
            adjunto_id: datos.adjunto_id,
            origen: datos.origen,
            reemplaza_id: datos.reemplaza_id ?? null,
            motivo: datos.motivo ?? null,
            agregado_por: usuario,
        })
        .returning('id')) as Array<{ id: number }>
    return {
        id: Number(fila!.id),
        adjunto: {
            adjunto_id: Number(adjunto.id),
            nombre: adjunto.nombre,
            tipo: adjunto.tipo,
            tamano: Number(adjunto.tamano),
            sha256: adjunto.sha256,
        },
    }
}

interface FilaComprobante {
    id: number
    pago_id: number
    adjunto_id: number
    nombre: string | null
    tipo: TipoComprobante
    tamano: number
    sha256: string
    ruta: string
    origen: OrigenComprobantePago
    agregado_por: number | null
    agregado_por_nombre: string | null
    creado_en: Date
    reemplaza_id: number | null
    motivo: string | null
    reemplazado_por_id: number | null
}

async function filasComprobantes(
    cliente: QueryClientContract,
    pagoIds: number[],
): Promise<FilaComprobante[]> {
    if (pagoIds.length === 0) return []
    return (await cliente
        .from('billing.pagos_comprobantes as c')
        .join('billing.pagos_adjuntos as a', 'a.id', 'c.adjunto_id')
        .leftJoin('core.usuarios as u', 'u.id', 'c.agregado_por')
        .leftJoin('billing.pagos_comprobantes as r', 'r.reemplaza_id', 'c.id')
        .whereIn('c.pago_id', pagoIds)
        .orderBy('c.id', 'desc')
        .select(
            'c.id',
            'c.pago_id',
            'c.adjunto_id',
            'a.nombre',
            'a.tipo',
            'a.tamano',
            'a.sha256',
            'a.ruta',
            'c.origen',
            'c.agregado_por',
            'u.nombre as agregado_por_nombre',
            'c.creado_en',
            'c.reemplaza_id',
            'c.motivo',
            'r.id as reemplazado_por_id',
        )) as FilaComprobante[]
}

function vista(f: FilaComprobante): ComprobantePago {
    return {
        id: Number(f.id),
        adjunto_id: Number(f.adjunto_id),
        nombre: f.nombre,
        tipo: f.tipo,
        tamano: Number(f.tamano),
        sha256: f.sha256,
        origen: f.origen,
        subido_por: f.agregado_por === null ? null : Number(f.agregado_por),
        subido_por_nombre: f.agregado_por_nombre,
        subido_en: f.creado_en,
        reemplaza_id: f.reemplaza_id === null ? null : Number(f.reemplaza_id),
        motivo: f.motivo,
    }
}

/**
 * Comprobante vigente y anteriores (los reemplazados, el más reciente primero) de cada pago. Solo los
 * datos del archivo: nombre, tipo, tamaño y quién lo subió; el contenido sale por
 * `GET /pagos/:id/comprobante` con `pagos.ver_comprobante`.
 */
export async function comprobantesDePagos(
    cliente: QueryClientContract,
    pagoIds: number[],
): Promise<
    Map<number, { comprobante: ComprobantePago | null; comprobantes_anteriores: ComprobanteAnterior[] }>
> {
    const filas = await filasComprobantes(cliente, pagoIds)
    const salida = new Map<
        number,
        { comprobante: ComprobantePago | null; comprobantes_anteriores: ComprobanteAnterior[] }
    >()
    for (const id of pagoIds) salida.set(Number(id), { comprobante: null, comprobantes_anteriores: [] })
    for (const f of filas) {
        const dePago = salida.get(Number(f.pago_id))!
        if (f.reemplazado_por_id === null) dePago.comprobante = vista(f)
        else {
            dePago.comprobantes_anteriores.push({
                ...vista(f),
                reemplazado_por_id: Number(f.reemplazado_por_id),
            })
        }
    }
    return salida
}

/**
 * Archivo de un comprobante del pago: el vigente o, con `comprobanteId`, uno anterior del mismo pago.
 * 404 si el pago no tiene comprobante o el pedido es de otro pago.
 */
export async function archivoComprobantePago(
    pagoId: number,
    comprobanteId?: number | null,
): Promise<{ contenido: Buffer; tipo: TipoComprobante; nombre: string | null; id: number }> {
    const filas = await filasComprobantes(db.connection(), [pagoId])
    const fila = comprobanteId
        ? filas.find((f) => Number(f.id) === comprobanteId)
        : filas.find((f) => f.reemplazado_por_id === null)
    if (!fila) {
        throw new NoEncontrado(
            comprobanteId
                ? `El comprobante ${comprobanteId} no es del pago ${pagoId}`
                : `El pago ${pagoId} no tiene comprobante`,
        )
    }
    const contenido = await archivosPagos.leer(fila.ruta)
    return { contenido, tipo: fila.tipo, nombre: fila.nombre, id: Number(fila.id) }
}

/** Nombre de archivo seguro para `Content-Disposition` (sin comillas ni caracteres de control). */
export function nombreDescarga(pagoId: number, tipo: TipoComprobante): string {
    return `pago-${pagoId}-comprobante.${extensionComprobante(tipo)}`
}
