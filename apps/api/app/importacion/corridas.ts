import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import type { Readable } from 'node:stream'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import env from '#start/env'
import { directorioComprobantes } from '#billing/comprobantes_archivos'
import { espacio } from '#shared/almacenamiento/index'
import { NoEncontrado, Problema } from '#shared/errores'
import { paginar, type Pagina } from '#shared/paginacion'
import { ARCHIVO_SALDOS_A_FAVOR } from '#importacion/origenes/wisphub'
import type { ReporteImportacion } from '#importacion/reporte'
import type { CodigoProblema, Entidad, ProblemaFila } from '#importacion/canonico'
import type { FormatoDecimal, SeparadorDecimal } from '#importacion/montos'
import {
    ARCHIVOS,
    leerArchivoEntidad,
    revisarArchivoEntidad,
    TAMANO_MAXIMO_ARCHIVO_ENTIDAD,
    type FormatoArchivoEntidad,
    type RevisionArchivoEntidad,
    type TablaLeida,
} from '#importacion/origenes/csv'

/**
 * Importar desde el panel (`contratos/importar-otros.md` §7; tableros `Pend1203Importar*`, PM 3 dic
 * 2026): archivos subidos y corridas.
 *
 * **Almacenamiento compartido (CLAUDE.md §14).** El volcado SQL y el CSV de saldos a favor se guardan
 * en el almacenamiento compartido (`#shared/almacenamiento`: `COMPROBANTES_DIR` en local o un bucket
 * S3), subcarpeta `importacion/<empresa>/`, que ven la API e `importacion-worker`; nunca en la base. La fila de
 * `importacion.archivos` guarda la ruta relativa, el tamaño y el sha256.
 */

export const TIPOS_ARCHIVO = ['volcado', 'saldos_a_favor', 'csv'] as const
export type TipoArchivo = (typeof TIPOS_ARCHIVO)[number]

export const ORIGENES_PANEL = ['mikrowisp', 'smartisp', 'wisphub', 'csv'] as const
export type OrigenPanel = (typeof ORIGENES_PANEL)[number]

export const ESTADOS_CORRIDA = ['en_cola', 'corriendo', 'terminada', 'fallida'] as const
export type EstadoCorrida = (typeof ESTADOS_CORRIDA)[number]

/** Fases de una corrida, en orden (las del importador más la lectura del origen). */
export const FASES_CORRIDA = [
    'leyendo',
    'routers',
    'redes',
    'planes',
    'zonas',
    'clientes',
    'servicios',
    'facturas',
    'pagos',
    'saldos',
    'promesas',
    'cuadre',
] as const

/** Tamaño máximo del CSV de saldos a favor. */
export const TAMANO_MAXIMO_SALDOS = 5 * 1024 * 1024

/** Tamaño máximo de un volcado (`IMPORTACION_VOLCADO_MAX_MB`, 2048 por defecto). */
export function tamanoMaximoVolcado(): number {
    return (env.get('IMPORTACION_VOLCADO_MAX_MB') ?? 2048) * 1024 * 1024
}

export function tamanoMaximo(tipo: TipoArchivo): number {
    if (tipo === 'volcado') return tamanoMaximoVolcado()
    return tipo === 'csv' ? TAMANO_MAXIMO_ARCHIVO_ENTIDAD : TAMANO_MAXIMO_SALDOS
}

// ── Almacenamiento ────────────────────────────────────────────────────────────────────────────

/** Carpeta raíz de los archivos de importación (absoluta), dentro del almacenamiento compartido. */
export function directorioImportacion(): string {
    return join(directorioComprobantes(), 'importacion')
}

const archivosImportacion = espacio('importacion', {
    invalida: 'El archivo de la importación no existe',
    noEsta: 'El archivo subido ya no está en el almacenamiento',
})

/**
 * Ruta absoluta de un archivo guardado con el controlador `local` (pruebas y consola); rechaza rutas
 * que salgan de la carpeta. Con `s3` no hay ruta: usar `conArchivoLocal`.
 */
export function rutaAbsoluta(ruta: string): string {
    return join(directorioImportacion(), ...archivosImportacion.clave(ruta).split('/').slice(1))
}

export interface ArchivoGuardado {
    ruta: string
    tamano: number
    sha256: string
}

/** 413 `archivo_muy_grande`. */
export class ArchivoMuyGrande extends Problema {
    constructor(maximo: number) {
        super(
            413,
            'archivo_muy_grande',
            'Archivo muy grande',
            `El archivo pasa del máximo de ${Math.round(maximo / 1024 / 1024)} MB`,
        )
    }
}

/**
 * Escribe un archivo subido en el almacenamiento compartido mientras llega (sin cargarlo en memoria),
 * con su sha256. Pasado `maximo` corta y borra lo escrito (413).
 */
export async function guardarEnAlmacenamiento(
    contenido: Readable,
    empresaId: number,
    tipo: TipoArchivo,
    maximo = tamanoMaximo(tipo),
    extension: string = tipo === 'volcado' ? 'sql' : 'csv',
): Promise<ArchivoGuardado> {
    const ahora = new Date()
    const ruta = `${empresaId}/${ahora.getUTCFullYear()}/${String(ahora.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${extension}`
    const hash = createHash('sha256')
    let tamano = 0
    const contar = new Transform({
        transform(trozo: Buffer, _codificacion, listo) {
            tamano += trozo.length
            if (tamano > maximo) return listo(new ArchivoMuyGrande(maximo))
            hash.update(trozo)
            listo(null, trozo)
        },
    })
    // el controlador publica el archivo solo si el flujo terminó bien (413 o corte: no queda nada)
    contenido.once('error', (e) => contar.destroy(e))
    await archivosImportacion.guardar(ruta, contenido.pipe(contar))
    return { ruta, tamano, sha256: hash.digest('hex') }
}

export async function borrarDelAlmacenamiento(ruta: string): Promise<void> {
    await archivosImportacion.borrar(ruta)
}

// Sin traducir a 404: el worker clasifica el `ENOENT` (`ArchivoNoEncontrado`) como `archivo_no_disponible`.
export async function leerDelAlmacenamiento(ruta: string): Promise<string> {
    const bytes = await leerBytesDelAlmacenamiento(ruta)
    return bytes.toString('utf8')
}

export async function leerBytesDelAlmacenamiento(ruta: string): Promise<Buffer> {
    return archivosImportacion.controlador.leer(archivosImportacion.clave(ruta))
}

/** ¿El archivo sigue en el almacenamiento? (un volumen mal montado en el worker se ve aquí) */
export async function existeEnAlmacenamiento(ruta: string): Promise<boolean> {
    return archivosImportacion.existe(ruta)
}

/**
 * Corre `fn` con una ruta del disco de esta instancia (el importador lee el volcado con `readFile`).
 * En local es el archivo mismo; en S3, un temporal que se borra al terminar.
 */
export async function conArchivoLocal<T>(ruta: string, fn: (rutaLocal: string) => Promise<T>): Promise<T> {
    const local = await archivosImportacion.controlador.aRutaLocal(archivosImportacion.clave(ruta))
    try {
        return await fn(local.ruta)
    } finally {
        await local.liberar()
    }
}

// ── Archivos ──────────────────────────────────────────────────────────────────────────────────

export const TABLA_ARCHIVOS = 'importacion.archivos'
export const TABLA_CORRIDAS = 'importacion.corridas'

export interface FilaArchivo {
    id: number
    empresa_id: number
    tipo: TipoArchivo
    nombre: string
    ruta: string
    tamano: number | string
    sha256: string
    subido_por: number | null
    created_at: Date | string
    /** solo `csv`: entidad del formato canónico, formato (.csv o .xlsx), hoja, encabezado y filas */
    entidad: Entidad | null
    formato: FormatoArchivoEntidad | null
    hoja: string | null
    columnas: string[] | null
    filas: number | null
}

export interface VistaArchivo {
    id: number
    tipo: TipoArchivo
    nombre: string
    tamano: number
    sha256: string
    subido_en: string
    entidad: Entidad | null
    formato: FormatoArchivoEntidad | null
    hoja: string | null
    filas: number | null
}

export function vistaArchivo(f: FilaArchivo): VistaArchivo {
    return {
        id: Number(f.id),
        tipo: f.tipo,
        nombre: f.nombre,
        tamano: Number(f.tamano),
        sha256: f.sha256,
        subido_en: new Date(f.created_at).toISOString(),
        entidad: f.entidad ?? null,
        formato: f.formato ?? null,
        hoja: f.hoja ?? null,
        filas: aEntero(f.filas),
    }
}

/** Problema de una fila para el panel (`resultado.problemas_formato[]` y la revisión al subir). */
export interface ProblemaFormato {
    /** archivo del formato (`facturas.csv`, también si se subió un Excel) o tabla del volcado */
    archivo: string
    /** entidad del formato canónico, o null en un volcado */
    entidad: Entidad | null
    /** línea del archivo o fila de la hoja (1 = encabezado) */
    linea: number
    id_origen: string | null
    columna: string | null
    valor: string | null
    motivo: string
    codigo: CodigoProblema
    /** true: la fila no entra; false: entra sin ese dato */
    omitida: boolean
}

const ENTIDAD_DE_ARCHIVO = new Map<string, Entidad>(
    Object.entries(ARCHIVOS).map(([e, a]) => [a, e as Entidad]),
)

export function problemaFormato(p: ProblemaFila): ProblemaFormato {
    return {
        archivo: p.archivo,
        entidad: ENTIDAD_DE_ARCHIVO.get(p.archivo) ?? null,
        linea: p.linea,
        id_origen: p.id,
        columna: p.columna ?? null,
        valor: p.valor ?? null,
        motivo: p.motivo ?? p.mensaje,
        codigo: p.codigo ?? 'otro',
        omitida: !p.aviso,
    }
}

/** Revisión de un archivo `csv` (al subirlo o con otro separador decimal). */
export interface RevisionArchivo extends Omit<RevisionArchivoEntidad, 'problemas'> {
    /** los primeros `PROBLEMAS_REVISION` problemas */
    problemas: ProblemaFormato[]
    problemas_cuantos: number
}

/** Problemas que devuelve la revisión de un archivo (el resto, en la vista previa). */
export const PROBLEMAS_REVISION = 200

/** Lee del almacenamiento el archivo de una entidad (`csv`). */
export async function leerArchivoCsv(
    a: { ruta: string; nombre: string; entidad: Entidad },
    decimal: SeparadorDecimal = 'punto',
) {
    return leerArchivoEntidad(await leerBytesDelAlmacenamiento(a.ruta), a.nombre, a.entidad, decimal)
}

/** Revisa un archivo ya leído con el separador decimal dado. */
export function revision(
    entidad: Entidad,
    tabla: TablaLeida,
    decimal: SeparadorDecimal = 'punto',
): RevisionArchivo {
    const r = revisarArchivoEntidad(entidad, tabla, decimal)
    return {
        ...r,
        problemas: r.problemas.slice(0, PROBLEMAS_REVISION).map(problemaFormato),
        problemas_cuantos: r.problemas.length,
    }
}

export async function leerArchivo(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<FilaArchivo | null> {
    return ((await cliente.from(TABLA_ARCHIVOS).where('id', id).first()) ?? null) as FilaArchivo | null
}

// ── Corridas ──────────────────────────────────────────────────────────────────────────────────

export interface FilaCorrida {
    id: number
    empresa_id: number
    origen: OrigenPanel
    en_seco: boolean
    desde: string | Date | null
    inferir_redes: number | null
    aceptar_claves_nuevas: boolean
    volcado_id: number | null
    saldos_a_favor_id: number | null
    /** clave de idempotencia: el origen, o el sistema que exportó los archivos (`csv`) */
    sistema: string
    sistema_nombre: string | null
    /** solo `csv`: entidad → archivo subido */
    archivos: Partial<Record<Entidad, number>> | null
    /** solo `csv`: separador decimal general y por archivo (`facturas.csv`) */
    decimales: FormatoDecimal | null
    estado: EstadoCorrida
    fase: string | null
    fase_detalle: string | null
    fase_hechos: number | null
    fase_total: number | null
    avance_en: Date | string | null
    reporte: ReporteImportacion | null
    error_codigo: string | null
    error: string | null
    creada_por: number | null
    request_id: string | null
    iniciada_en: Date | string | null
    terminada_en: Date | string | null
    created_at: Date | string
    updated_at: Date | string
}

export async function leerCorrida(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<FilaCorrida | null> {
    return ((await cliente.from(TABLA_CORRIDAS).where('id', id).first()) ?? null) as FilaCorrida | null
}

/** Entero de una columna `bigint`/`integer` (Postgres los devuelve como texto) o null. */
export function aEntero(v: number | string | null | undefined): number | null {
    return v === null || v === undefined ? null : Number.parseInt(String(v), 10)
}

const iso = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString())
const fecha = (v: Date | string | null) =>
    v === null ? null : typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10)

/** Grupo de clientes del origen con el mismo DPI o NIT (se unen a mano; respuesta 3 del PM). */
export interface GrupoDocumento {
    tipo: 'dpi' | 'nit'
    documento: string
    clientes_origen: string[]
}

/** Fila del CSV de saldos a favor con problema (no se usó o se usó con aviso). */
export interface ErrorCsv {
    linea: number
    cliente_origen: string | null
    mensaje: string
    /** true: la fila se usó con aviso; false: no se usó */
    aviso: boolean
}

/** Lo que el panel pinta del reporte (pestañas de `Pend1203ImportarRevisar` y el resultado). */
export interface ResultadoPanel {
    resumen: ReporteImportacion['resumen']
    saldos: ReporteImportacion['saldos']
    dinero: ReporteImportacion['dinero']
    claves_routers: ReporteImportacion['claves_routers']
    claves_nuevas: ReporteImportacion['diferencias']['claves_nuevas']
    claves_fijadas: number
    claves_por_fijar: ReporteImportacion['diferencias']['claves_por_fijar']
    /** servicios que quedarían (o quedaron) con clave PPPoE nueva por routers no `listo` */
    sin_clave: number
    mismo_documento: GrupoDocumento[]
    errores_csv: ErrorCsv[]
    errores: ReporteImportacion['errores']
    /** filas que no entraron (`omitida`) o entraron sin un dato, con columna, valor y por qué */
    problemas_formato: ProblemaFormato[]
    /** cuántos problemas hay (en la lista de corridas, `problemas_formato` trae solo los primeros) */
    problemas_formato_cuantos: number
    /** resumen por archivo (o tabla del volcado), del cuadre por tabla del reporte */
    por_archivo: ResumenArchivo[]
}

/** Una fila del resumen por archivo de la vista previa (`reporte.tablas` y los problemas). */
export interface ResumenArchivo {
    archivo: string
    entidad: Entidad | null
    /** nombre con que se subió (solo `csv`), p. ej. `routers.xlsx` */
    nombre: string | null
    leidas: number
    /** creadas + existentes + al saldo */
    entran: number
    creadas: number
    existentes: number
    al_saldo: number
    solo_archivo: number
    omitidas: number
    /** filas que no entran por un problema de formato (parte de `omitidas`) */
    con_problemas: number
    /** filas que entran sin algún dato */
    con_avisos: number
}

/** Problemas de formato que trae cada corrida de la lista (el detalle los trae todos). */
export const PROBLEMAS_EN_LISTA = 100

/** Los grupos con el mismo DPI o NIT: los que agrupa el adaptador y los NIT repetidos del núcleo. */
export function gruposDocumento(r: ReporteImportacion): GrupoDocumento[] {
    const grupos: GrupoDocumento[] = [...(r.diferencias.documentos_compartidos ?? [])]
    const vistos = new Set(grupos.map((g) => [...g.clientes_origen].sort().join('|')))
    for (const x of r.diferencias.clientes_nit_duplicado ?? []) {
        const clave = [...x.clientes_origen].sort().join('|')
        if (vistos.has(clave)) continue
        vistos.add(clave)
        grupos.push({ tipo: 'nit', documento: x.nit, clientes_origen: x.clientes_origen })
    }
    return grupos
}

export function resultadoPanel(
    r: ReporteImportacion,
    opciones: { completo?: boolean; nombres?: Map<string, string> } = {},
): ResultadoPanel {
    const problemas = (r.formato ?? []).map(problemaFormato)
    const lineas = (archivo: string, omitida: boolean) =>
        new Set(problemas.filter((p) => p.archivo === archivo && p.omitida === omitida).map((p) => p.linea))
    return {
        resumen: r.resumen,
        saldos: r.saldos,
        dinero: r.dinero,
        claves_routers: r.claves_routers,
        claves_nuevas: r.diferencias.claves_nuevas,
        claves_fijadas: r.diferencias.claves_fijadas.length,
        claves_por_fijar: r.diferencias.claves_por_fijar,
        sin_clave: r.claves_routers.reduce((n, x) => n + (x.estado === 'listo' ? 0 : x.sin_clave), 0),
        mismo_documento: gruposDocumento(r),
        errores_csv: r.formato
            .filter(
                (p) =>
                    p.archivo === ARCHIVO_SALDOS_A_FAVOR ||
                    p.archivo.startsWith(`${ARCHIVO_SALDOS_A_FAVOR}:`),
            )
            .map((p) => ({ linea: p.linea, cliente_origen: p.id, mensaje: p.mensaje, aviso: p.aviso })),
        errores: r.errores,
        problemas_formato: opciones.completo ? problemas : problemas.slice(0, PROBLEMAS_EN_LISTA),
        problemas_formato_cuantos: problemas.length,
        por_archivo: (r.tablas ?? []).map((t) => {
            const omitidas = lineas(t.tabla, true)
            return {
                archivo: t.tabla,
                entidad: ENTIDAD_DE_ARCHIVO.get(t.tabla) ?? null,
                nombre: opciones.nombres?.get(t.tabla) ?? null,
                leidas: t.leidas,
                entran: t.creadas + t.existentes + t.al_saldo,
                creadas: t.creadas,
                existentes: t.existentes,
                al_saldo: t.al_saldo,
                solo_archivo: t.solo_archivo,
                omitidas: t.omitidas,
                con_problemas: omitidas.size,
                con_avisos: [...lineas(t.tabla, false)].filter((l) => l > 1 && !omitidas.has(l)).length,
            }
        }),
    }
}

export interface VistaCorrida {
    id: number
    empresa_id: number
    origen: OrigenPanel
    en_seco: boolean
    desde: string | null
    inferir_redes: number | null
    aceptar_claves_nuevas: boolean
    volcado: VistaArchivo | null
    saldos_a_favor: VistaArchivo | null
    /** clave de idempotencia (`[a-z0-9_]`): el origen, o el sistema que exportó los archivos en `csv` */
    sistema: string
    /** como lo escribió la persona («Gestión Pro»); null si no lo dio */
    sistema_nombre: string | null
    /** solo `csv`: el archivo subido de cada entidad */
    archivos: Partial<Record<Entidad, VistaArchivo>> | null
    /** solo `csv`: separador decimal general y por archivo */
    decimal: FormatoDecimal | null
    estado: EstadoCorrida
    fase: string | null
    fase_detalle: string | null
    /** hechos de la fase en curso */
    fase_hechos: number | null
    /** cuántos trae la fase en curso; null = no se sabe (barra indeterminada) */
    fase_total: number | null
    avance_en: string | null
    error: { codigo: string; mensaje: string } | null
    creada_por: number | null
    creada_en: string
    iniciada_en: string | null
    terminada_en: string | null
    resultado: ResultadoPanel | null
    /** solo WispHub: si la empresa tiene la clave de API guardada (nunca la clave); null en otros orígenes */
    wisphub: { clave_guardada: boolean } | null
}

async function archivosDe(ids: number[]): Promise<Map<number, VistaArchivo>> {
    if (ids.length === 0) return new Map()
    const filas = (await db.from(TABLA_ARCHIVOS).whereIn('id', ids)) as FilaArchivo[]
    return new Map(filas.map((f) => [Number(f.id), vistaArchivo(f)]))
}

/** Empresas (de las dadas) con la clave de API de WispHub guardada. */
async function empresasConClaveWisphub(empresas: number[]): Promise<Set<number>> {
    if (empresas.length === 0) return new Set()
    const filas = (await db
        .from('importacion.conexiones_origen')
        .where('sistema', 'wisphub')
        .whereIn('empresa_id', empresas)
        .whereNotNull('api_key_cifrada')
        .select('empresa_id')) as Array<{ empresa_id: number }>
    return new Set(filas.map((f) => Number(f.empresa_id)))
}

/** Ids de los archivos de una corrida (volcado, saldos a favor y los de `csv`). */
function idsArchivos(f: FilaCorrida): number[] {
    return [f.volcado_id, f.saldos_a_favor_id, ...Object.values(f.archivos ?? {})]
        .filter((x): x is number => x !== null && x !== undefined)
        .map(Number)
}

export function vistaCorrida(
    f: FilaCorrida,
    archivos: Map<number, VistaArchivo>,
    conClaveWisphub: Set<number> = new Set(),
    completo = false,
): VistaCorrida {
    const deCsv = f.archivos
        ? (Object.fromEntries(
              Object.entries(f.archivos)
                  .map(([e, id]) => [e, archivos.get(Number(id))] as const)
                  .filter(([, a]) => a !== undefined),
          ) as Partial<Record<Entidad, VistaArchivo>>)
        : null
    const nombres = new Map(
        Object.entries(deCsv ?? {}).map(([e, a]) => [ARCHIVOS[e as Entidad], a!.nombre] as const),
    )
    return {
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        origen: f.origen,
        en_seco: f.en_seco,
        desde: fecha(f.desde),
        inferir_redes: f.inferir_redes === null ? null : Number(f.inferir_redes),
        aceptar_claves_nuevas: f.aceptar_claves_nuevas,
        volcado: f.volcado_id === null ? null : (archivos.get(aEntero(f.volcado_id)!) ?? null),
        saldos_a_favor:
            f.saldos_a_favor_id === null ? null : (archivos.get(aEntero(f.saldos_a_favor_id)!) ?? null),
        sistema: f.sistema ?? f.origen,
        sistema_nombre: f.sistema_nombre ?? null,
        archivos: deCsv,
        decimal: f.decimales ?? null,
        estado: f.estado,
        fase: f.fase,
        fase_detalle: f.fase_detalle,
        fase_hechos: aEntero(f.fase_hechos),
        fase_total: aEntero(f.fase_total),
        avance_en: iso(f.avance_en),
        error:
            f.estado === 'fallida'
                ? { codigo: f.error_codigo ?? 'error', mensaje: f.error ?? 'La corrida falló' }
                : null,
        creada_por: f.creada_por === null ? null : Number(f.creada_por),
        creada_en: new Date(f.created_at).toISOString(),
        iniciada_en: iso(f.iniciada_en),
        terminada_en: iso(f.terminada_en),
        resultado: f.reporte ? resultadoPanel(f.reporte, { completo, nombres }) : null,
        wisphub:
            f.origen === 'wisphub' ? { clave_guardada: conClaveWisphub.has(Number(f.empresa_id)) } : null,
    }
}

/** Una corrida de la empresa activa, con el reporte completo. 404 si es de otra empresa. */
export async function verCorrida(
    id: number,
    empresaId: number,
): Promise<VistaCorrida & { reporte: ReporteImportacion | null }> {
    const f = await leerCorrida(id)
    if (!f || Number(f.empresa_id) !== empresaId) throw new NoEncontrado(`La corrida ${id} no existe`)
    const archivos = await archivosDe(idsArchivos(f))
    const claves = await empresasConClaveWisphub(f.origen === 'wisphub' ? [Number(f.empresa_id)] : [])
    return { ...vistaCorrida(f, archivos, claves, true), reporte: f.reporte }
}

/** Corridas de la empresa activa, la más nueva primero (sin el reporte completo). */
export async function listarCorridas(
    empresaId: number,
    opciones: {
        cursor?: string | null
        limit?: number | null
        estado?: EstadoCorrida | null
        sistema?: string | null
    },
): Promise<Pagina<VistaCorrida>> {
    const q = db.from(TABLA_CORRIDAS).where('empresa_id', empresaId)
    if (opciones.estado) q.where('estado', opciones.estado)
    if (opciones.sistema) q.where('sistema', opciones.sistema)
    const pagina = await paginar<FilaCorrida>(q as never, opciones)
    const archivos = await archivosDe(pagina.data.flatMap(idsArchivos))
    const claves = await empresasConClaveWisphub(
        pagina.data.some((f) => f.origen === 'wisphub') ? [empresaId] : [],
    )
    return { data: pagina.data.map((f) => vistaCorrida(f, archivos, claves)), nextCursor: pagina.nextCursor }
}

// ── Sistemas ya usados ────────────────────────────────────────────────────────────────────────

/** Un sistema de origen ya usado en la empresa (para el aviso «Ya importaste de…»). */
export interface SistemaUsado {
    sistema: string
    /** el último nombre que escribió la persona para este sistema; null si nunca lo dio */
    nombre: string | null
    /** última importación real terminada desde el panel */
    ultima_importacion: { corrida_id: number; origen: OrigenPanel; terminada_en: string } | null
    /** última vista previa terminada desde el panel */
    ultima_vista_previa: { corrida_id: number; origen: OrigenPanel; terminada_en: string } | null
    /**
     * Hay filas de este sistema en el archivo del origen de la empresa (`importacion.filas_origen`):
     * algo ya entró de verdad, desde el panel o por consola. Lo que vuelva a venir con el mismo id
     * no se duplica.
     */
    importado: boolean
}

/**
 * Sistemas de origen ya usados en la empresa: los de sus corridas del panel y los que dejaron
 * filas en el archivo del origen (también por consola), por orden alfabético.
 */
export async function listarSistemas(empresaId: number): Promise<SistemaUsado[]> {
    const corridas = (await db
        .from(TABLA_CORRIDAS)
        .where('empresa_id', empresaId)
        .where('estado', 'terminada')
        .orderBy('id', 'desc')
        .select('id', 'origen', 'sistema', 'sistema_nombre', 'en_seco', 'terminada_en')) as Array<
        Pick<FilaCorrida, 'id' | 'origen' | 'sistema' | 'sistema_nombre' | 'en_seco' | 'terminada_en'>
    >
    // Salto por el índice (origen, tabla, id_externo): un paso por sistema, sin recorrer las filas.
    const { rows } = (await db.rawQuery(
        `WITH RECURSIVE s(origen) AS (
             (SELECT origen FROM importacion.filas_origen ORDER BY origen LIMIT 1)
             UNION ALL
             SELECT (SELECT f.origen FROM importacion.filas_origen f WHERE f.origen > s.origen
                      ORDER BY f.origen LIMIT 1)
               FROM s WHERE s.origen IS NOT NULL
         )
         SELECT origen FROM s
          WHERE origen IS NOT NULL
            AND EXISTS (SELECT 1 FROM importacion.filas_origen f WHERE f.origen = s.origen AND f.empresa_id = ?)`,
        [empresaId],
    )) as { rows: Array<{ origen: string }> }
    const sistemas = new Map<string, SistemaUsado>()
    const de = (sistema: string) => {
        let x = sistemas.get(sistema)
        if (!x) {
            x = {
                sistema,
                nombre: null,
                ultima_importacion: null,
                ultima_vista_previa: null,
                importado: false,
            }
            sistemas.set(sistema, x)
        }
        return x
    }
    for (const r of rows) de(r.origen).importado = true
    for (const c of corridas) {
        const x = de(c.sistema)
        x.nombre ??= c.sistema_nombre
        const hecho = { corrida_id: Number(c.id), origen: c.origen, terminada_en: iso(c.terminada_en)! }
        if (c.en_seco) x.ultima_vista_previa ??= hecho
        else {
            x.ultima_importacion ??= hecho
            x.importado = true
        }
    }
    return [...sistemas.values()].sort((a, b) => a.sistema.localeCompare(b.sistema))
}

/**
 * Avance de una corrida (telemetría para la isla del panel, no una acción de nadie; CLAUDE.md §9):
 * escribe `fase`, `fase_detalle`, `fase_hechos` y `fase_total` como mucho una vez por `cadaMs` o al cambiar de
 * fase, fuera de la transacción de la importación (que no se ve hasta terminar).
 */
export class AvanceCorrida {
    #ultimo = 0
    #fase: string | null = null
    #pendiente: {
        fase: string
        detalle: string | null
        hechos: number | null
        cuantos: number | null
    } | null = null
    #cadena: Promise<void> = Promise.resolve()

    constructor(
        readonly id: number,
        readonly cadaMs = 1000,
    ) {}

    avanzar(fase: string, hechos: number | null, cuantos: number | null, detalle: string | null = null) {
        this.#pendiente = { fase, detalle, hechos, cuantos }
        observadorAvance?.({ id: this.id, fase, hechos, cuantos, detalle })
        const ahora = Date.now()
        if (fase === this.#fase && ahora - this.#ultimo < this.cadaMs) return
        this.#fase = fase
        this.#ultimo = ahora
        this.#escribir()
    }

    #escribir() {
        const p = this.#pendiente
        if (!p) return
        this.#pendiente = null
        this.#cadena = this.#cadena
            .then(async () => {
                await db.from(TABLA_CORRIDAS).where('id', this.id).where('estado', 'corriendo').update({
                    fase: p.fase,
                    fase_detalle: p.detalle,
                    fase_hechos: p.hechos,
                    fase_total: p.cuantos,
                    avance_en: new Date(),
                })
            })
            .catch(() => {})
    }

    /** Escribe lo último y espera a que todo quede escrito. */
    async fin(): Promise<void> {
        this.#escribir()
        await this.#cadena
    }
}

let observadorAvance:
    | ((a: {
          id: number
          fase: string
          hechos: number | null
          cuantos: number | null
          detalle: string | null
      }) => void)
    | null = null

/** Pruebas: ver cada avance sin esperar a la escritura en la base. */
export function observarAvance(fn: typeof observadorAvance) {
    observadorAvance = fn
}
