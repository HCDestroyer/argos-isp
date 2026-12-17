import { isAbsolute } from 'node:path'
import app from '@adonisjs/core/services/app'
import env from '#start/env'
import { NoEncontrado } from '#shared/errores'
import { AlmacenamientoLocal } from '#shared/almacenamiento/local'
import { AlmacenamientoS3 } from '#shared/almacenamiento/s3'
import {
    ArchivoNoEncontrado,
    ClaveInvalida,
    unirClave,
    validarClave,
    type ContenidoArchivo,
    type ControladorAlmacenamiento,
    type OpcionesGuardar,
    type RangoLectura,
} from '#shared/almacenamiento/tipos'

export * from '#shared/almacenamiento/tipos'
export { AlmacenamientoLocal } from '#shared/almacenamiento/local'
export { AlmacenamientoS3 } from '#shared/almacenamiento/s3'

/**
 * Almacenamiento de archivos único de la API (CLAUDE.md §14, `contratos/almacenamiento.md`).
 *
 * Comprobantes, adjuntos de caja chica y depósitos, gestiones de cobro, logos, anuncios, sorteos,
 * inventario, libros legales, importaciones y exportaciones pasan por aquí. El controlador sale de
 * `ALMACENAMIENTO_CONTROLADOR`:
 * - `local` (por defecto): la carpeta `COMPROBANTES_DIR`, igual que siempre.
 * - `s3`: un bucket compatible con S3 (`ALMACENAMIENTO_S3_*`). Las claves son las mismas rutas
 *   relativas que guardan las filas, así que mover archivos de un controlador al otro no toca la base
 *   (`node ace almacenamiento:migrar`).
 */

/** Carpeta raíz del controlador local (absoluta): `COMPROBANTES_DIR` o `storage/comprobantes`. */
export function directorioLocal(): string {
    const configurado = env.get('COMPROBANTES_DIR')
    if (!configurado) return app.makePath('storage', 'comprobantes')
    return isAbsolute(configurado) ? configurado : app.makePath(configurado)
}

export type NombreControlador = 'local' | 's3'

export function controladorConfigurado(): NombreControlador {
    return env.get('ALMACENAMIENTO_CONTROLADOR') ?? 'local'
}

/** Controlador S3 con la configuración de `ALMACENAMIENTO_S3_*` (error claro si falta algo). */
export function crearS3DesdeEntorno(): AlmacenamientoS3 {
    const faltan = (
        ['ALMACENAMIENTO_S3_BUCKET', 'ALMACENAMIENTO_S3_ACCESS_KEY', 'ALMACENAMIENTO_S3_SECRET_KEY'] as const
    ).filter((n) => !env.get(n))
    if (faltan.length > 0) {
        throw new Error(`ALMACENAMIENTO_CONTROLADOR=s3 necesita ${faltan.join(', ')}`)
    }
    return new AlmacenamientoS3({
        endpoint: env.get('ALMACENAMIENTO_S3_ENDPOINT') || null,
        region: env.get('ALMACENAMIENTO_S3_REGION') || 'us-east-1',
        bucket: env.get('ALMACENAMIENTO_S3_BUCKET')!,
        prefijo: env.get('ALMACENAMIENTO_S3_PREFIJO') || null,
        accessKeyId: env.get('ALMACENAMIENTO_S3_ACCESS_KEY')!,
        secretAccessKey: env.get('ALMACENAMIENTO_S3_SECRET_KEY')!,
        forzarRuta: env.get('ALMACENAMIENTO_S3_FORZAR_RUTA') ?? true,
    })
}

let actual: ControladorAlmacenamiento | undefined
let fijado: ControladorAlmacenamiento | undefined

/** El controlador de esta instancia (uno por proceso; sin estado entre peticiones). */
export function almacenamiento(): ControladorAlmacenamiento {
    if (fijado) return fijado
    if (!actual) {
        actual =
            controladorConfigurado() === 's3'
                ? crearS3DesdeEntorno()
                : new AlmacenamientoLocal(directorioLocal())
    }
    return actual
}

/** Solo pruebas: usa otro controlador (sin argumento, vuelve al configurado). */
export function fijarAlmacenamiento(controlador?: ControladorAlmacenamiento): void {
    fijado = controlador
}

export interface MensajesEspacio {
    /** clave inválida (ruta que sale de la carpeta): 404 con este texto */
    invalida: string
    /** el archivo no está: 404 con este texto */
    noEsta: string
}

/**
 * Una subcarpeta del almacenamiento con los mensajes de su módulo. Los errores de clave o de archivo
 * ausente salen como `NoEncontrado` (404), igual que antes con el disco.
 */
export class EspacioAlmacenamiento {
    constructor(
        readonly carpeta: string,
        readonly mensajes: MensajesEspacio,
    ) {}

    get controlador(): ControladorAlmacenamiento {
        return almacenamiento()
    }

    clave(ruta: string): string {
        try {
            validarClave(ruta)
            return this.carpeta ? unirClave(this.carpeta, ruta) : ruta
        } catch (error) {
            if (error instanceof ClaveInvalida) throw new NoEncontrado(this.mensajes.invalida)
            throw error
        }
    }

    #traducir(error: unknown): never {
        if (error instanceof ArchivoNoEncontrado) throw new NoEncontrado(this.mensajes.noEsta)
        throw error
    }

    guardar(ruta: string, contenido: ContenidoArchivo, opciones?: OpcionesGuardar): Promise<number> {
        return this.controlador.guardar(this.clave(ruta), contenido, opciones)
    }

    async leer(ruta: string): Promise<Buffer> {
        try {
            return await this.controlador.leer(this.clave(ruta))
        } catch (error) {
            this.#traducir(error)
        }
    }

    async leerTexto(ruta: string): Promise<string> {
        const bytes = await this.leer(ruta)
        return bytes.toString('utf8')
    }

    async leerFlujo(ruta: string, rango?: RangoLectura) {
        try {
            return await this.controlador.leerFlujo(this.clave(ruta), rango)
        } catch (error) {
            this.#traducir(error)
        }
    }

    async existe(ruta: string): Promise<boolean> {
        try {
            return (await this.controlador.info(this.clave(ruta))) !== null
        } catch {
            return false
        }
    }

    info(ruta: string) {
        return this.controlador.info(this.clave(ruta))
    }

    borrar(ruta: string): Promise<void> {
        return this.controlador.borrar(this.clave(ruta))
    }

    async aRutaLocal(ruta: string) {
        try {
            return await this.controlador.aRutaLocal(this.clave(ruta))
        } catch (error) {
            this.#traducir(error)
        }
    }
}

export function espacio(carpeta: string, mensajes: MensajesEspacio): EspacioAlmacenamiento {
    return new EspacioAlmacenamiento(carpeta, mensajes)
}
