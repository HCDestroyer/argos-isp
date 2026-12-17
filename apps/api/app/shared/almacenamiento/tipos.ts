import type { Readable } from 'node:stream'

/**
 * Contrato de un controlador de almacenamiento de archivos (`contratos/almacenamiento.md`).
 *
 * Las claves son rutas relativas con `/` (`logos/empresas/3/<uuid>.png`), las mismas que hoy
 * guardan las filas de la base (sin la subcarpeta del módulo, que pone `espacio()`). Nunca empiezan
 * con `/` ni llevan `..`: `validarClave` lo revisa antes de llegar al controlador.
 */

export type ContenidoArchivo = Uint8Array | Readable

export interface OpcionesGuardar {
    /** `Content-Type` (en S3 queda en el objeto; en local no se usa) */
    tipo?: string
    /**
     * `false` (por defecto): la clave es nueva y nunca reemplaza (las rutas llevan un UUID). En local
     * es `wx`; en S3, `If-None-Match: *` cuando el proveedor lo soporta.
     */
    sobrescribir?: boolean
}

export interface InfoArchivo {
    clave: string
    tamano: number
    /** fecha de escritura (los archivos de Argos se escriben una vez) */
    modificado: Date
}

export interface RangoLectura {
    /** primer byte, incluido */
    inicio: number
    /** último byte, incluido (sin él, hasta el final) */
    fin?: number
}

export interface ArchivoEnFlujo {
    flujo: Readable
    /** tamaño total del archivo (no del rango) */
    tamano: number
}

export interface ControladorAlmacenamiento {
    readonly nombre: 'local' | 's3'
    /** Descripción legible sin secretos (`local:/comprobantes`, `s3:argos/archivos/`). */
    describir(): string
    /**
     * Escribe el archivo completo. Con un flujo, lo escribe mientras llega; nunca deja un archivo a
     * medias visible con la clave final (local: `.parcial` + rename; S3: el objeto aparece al
     * completar la subida). Devuelve los bytes escritos.
     */
    guardar(clave: string, contenido: ContenidoArchivo, opciones?: OpcionesGuardar): Promise<number>
    /** Contenido completo. `ArchivoNoEncontrado` si no está. */
    leer(clave: string): Promise<Buffer>
    /** Flujo de lectura (con rango opcional) y tamaño total. `ArchivoNoEncontrado` si no está. */
    leerFlujo(clave: string, rango?: RangoLectura): Promise<ArchivoEnFlujo>
    /** Tamaño y fecha, o null si no está. */
    info(clave: string): Promise<InfoArchivo | null>
    /** Borra el archivo; no falla si ya no está. */
    borrar(clave: string): Promise<void>
    /** Todos los archivos bajo `prefijo` (vacío = todo), sin orden garantizado. */
    listar(prefijo?: string): AsyncIterable<InfoArchivo>
    /**
     * Ruta de un archivo en el disco de esta instancia para quien solo sabe leer rutas (el
     * importador lee el volcado SQL con `readFile`). En local es la ruta real y `liberar` no hace
     * nada; en S3 se descarga a un temporal que `liberar` borra.
     */
    aRutaLocal(clave: string): Promise<{ ruta: string; liberar: () => Promise<void> }>
    /** Comprueba que el almacenamiento responde y se puede escribir (salud). */
    probar(): Promise<void>
}

/** El archivo no está en el almacenamiento (el `ENOENT` de cualquier controlador). */
export class ArchivoNoEncontrado extends Error {
    readonly code = 'ENOENT'
    constructor(readonly clave: string) {
        super(`El archivo ${clave} no está en el almacenamiento`)
        this.name = 'ArchivoNoEncontrado'
    }
}

/** La clave ya existe y no se pidió sobrescribir (el `EEXIST` de cualquier controlador). */
export class ArchivoExistente extends Error {
    readonly code = 'EEXIST'
    constructor(readonly clave: string) {
        super(`El archivo ${clave} ya existe en el almacenamiento`)
        this.name = 'ArchivoExistente'
    }
}

/** Clave inválida (vacía, absoluta o con `..`). */
export class ClaveInvalida extends Error {
    constructor(readonly clave: string) {
        super(`Clave de almacenamiento inválida: ${JSON.stringify(clave)}`)
        this.name = 'ClaveInvalida'
    }
}

/** Normaliza y valida una clave relativa. */
export function validarClave(clave: string): string {
    if (typeof clave !== 'string' || clave.length === 0 || clave.length > 1024) throw new ClaveInvalida(clave)
    if (clave.includes('\0') || clave.includes('\\')) throw new ClaveInvalida(clave)
    if (clave.startsWith('/')) throw new ClaveInvalida(clave)
    const partes = clave.split('/')
    if (partes.some((p) => p === '' || p === '.' || p === '..')) throw new ClaveInvalida(clave)
    return clave
}

/** Une segmentos de clave con `/` (sin dobles barras). */
export function unirClave(...partes: string[]): string {
    return partes
        .flatMap((p) => p.split('/'))
        .filter((p) => p !== '')
        .join('/')
}
