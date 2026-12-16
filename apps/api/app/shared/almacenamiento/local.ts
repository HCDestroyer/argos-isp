import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { link, mkdir, opendir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
    ArchivoExistente,
    ArchivoNoEncontrado,
    validarClave,
    type ArchivoEnFlujo,
    type ContenidoArchivo,
    type ControladorAlmacenamiento,
    type InfoArchivo,
    type OpcionesGuardar,
    type RangoLectura,
} from '#shared/almacenamiento/tipos'

const esNoExiste = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT'

/**
 * Controlador `local`: una carpeta del disco (`COMPROBANTES_DIR`). Es el de siempre y el de
 * desarrollo y pruebas. En producción con varias instancias de la API la carpeta debe ser un volumen
 * compartido (NFS) o usar el controlador `s3`.
 */
export class AlmacenamientoLocal implements ControladorAlmacenamiento {
    readonly nombre = 'local' as const

    constructor(readonly raiz: string) {}

    describir(): string {
        return `local:${this.raiz}`
    }

    /** Ruta absoluta de una clave (no sale de la raíz: la clave ya se validó). */
    ruta(clave: string): string {
        return join(resolve(this.raiz), ...validarClave(clave).split('/'))
    }

    async guardar(
        clave: string,
        contenido: ContenidoArchivo,
        opciones: OpcionesGuardar = {},
    ): Promise<number> {
        const destino = this.ruta(clave)
        await mkdir(dirname(destino), { recursive: true })
        if (!(contenido instanceof Readable)) {
            try {
                await writeFile(destino, contenido, { flag: opciones.sobrescribir ? 'w' : 'wx' })
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new ArchivoExistente(clave)
                throw error
            }
            return contenido.length
        }
        // Flujo: a un `.parcial` único y se publica al terminar (nadie ve un archivo a medias).
        const parcial = `${destino}.${randomUUID()}.parcial`
        let bytes = 0
        try {
            const contar = async function* (fuente: AsyncIterable<Buffer | string>) {
                for await (const trozo of fuente) {
                    const b = typeof trozo === 'string' ? Buffer.from(trozo) : trozo
                    bytes += b.length
                    yield b
                }
            }
            await pipeline(contenido, contar, createWriteStream(parcial, { flags: 'wx' }))
            if (opciones.sobrescribir) {
                await rename(parcial, destino)
            } else {
                // `link` falla si el destino existe (el equivalente de `wx` para un rename)
                try {
                    await link(parcial, destino)
                    await unlink(parcial)
                } catch (error) {
                    const codigo = (error as NodeJS.ErrnoException).code
                    if (codigo === 'EEXIST') throw new ArchivoExistente(clave)
                    // sistemas de archivos sin enlaces duros (algunos NFS/SMB): rename tras comprobar
                    if (codigo !== 'EPERM' && codigo !== 'ENOTSUP' && codigo !== 'EOPNOTSUPP') throw error
                    if (await this.info(clave)) throw new ArchivoExistente(clave)
                    await rename(parcial, destino)
                }
            }
        } catch (error) {
            await rm(parcial, { force: true }).catch(() => undefined)
            throw error
        }
        return bytes
    }

    async leer(clave: string): Promise<Buffer> {
        try {
            return await readFile(this.ruta(clave))
        } catch (error) {
            if (esNoExiste(error)) throw new ArchivoNoEncontrado(clave)
            throw error
        }
    }

    async leerFlujo(clave: string, rango?: RangoLectura): Promise<ArchivoEnFlujo> {
        const ruta = this.ruta(clave)
        let tamano: number
        try {
            const s = await stat(ruta)
            if (!s.isFile()) throw new ArchivoNoEncontrado(clave)
            tamano = s.size
        } catch (error) {
            if (esNoExiste(error)) throw new ArchivoNoEncontrado(clave)
            throw error
        }
        const flujo = rango
            ? createReadStream(ruta, { start: rango.inicio, end: rango.fin })
            : createReadStream(ruta)
        return { flujo, tamano }
    }

    async info(clave: string): Promise<InfoArchivo | null> {
        try {
            const s = await stat(this.ruta(clave))
            return s.isFile() ? { clave, tamano: s.size, modificado: s.mtime } : null
        } catch (error) {
            if (esNoExiste(error)) return null
            throw error
        }
    }

    async borrar(clave: string): Promise<void> {
        await rm(this.ruta(clave), { force: true })
    }

    async *listar(prefijo = ''): AsyncIterable<InfoArchivo> {
        const raiz = resolve(this.raiz)
        const inicio = prefijo ? join(raiz, ...prefijo.split('/').filter(Boolean)) : raiz
        const pendientes = [inicio]
        while (pendientes.length > 0) {
            const dir = pendientes.pop()!
            let handle
            try {
                handle = await opendir(dir)
            } catch (error) {
                if (esNoExiste(error) || (error as NodeJS.ErrnoException).code === 'ENOTDIR') continue
                throw error
            }
            for await (const entrada of handle) {
                const ruta = join(dir, entrada.name)
                if (entrada.isDirectory()) {
                    pendientes.push(ruta)
                } else if (entrada.isFile() && !entrada.name.endsWith('.parcial')) {
                    try {
                        const s = await stat(ruta)
                        yield {
                            clave: relative(raiz, ruta).split(sep).join('/'),
                            tamano: s.size,
                            modificado: s.mtime,
                        }
                    } catch {
                        // borrado mientras se recorría
                    }
                }
            }
        }
    }

    async aRutaLocal(clave: string) {
        return { ruta: this.ruta(clave), liberar: async () => {} }
    }

    async probar(): Promise<void> {
        const clave = `.salud/${randomUUID()}`
        await this.guardar(clave, Buffer.from('ok'))
        await this.borrar(clave)
    }
}
