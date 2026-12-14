import { createHash } from 'node:crypto'
import { once } from 'node:events'
import type { Writable } from 'node:stream'
import { crc32, createDeflateRaw } from 'node:zlib'

/**
 * Un .zip escrito **en flujo** (sin tener el archivo en memoria; `contratos/respaldos-y-migracion.md`
 * §9 «exportación enorme»): cada entrada se comprime con deflate mientras llega y lleva su CRC y sus
 * tamaños en el descriptor de datos que va después (bit 3). Nombres en UTF-8 (bit 11). Sin ZIP64: un
 * archivo o una entrada de más de 4 GiB falla con `ZipMuyGrande` (el generador lo marca `fallida`).
 */

const LIMITE_32 = 0xffffffff
const BANDERAS = 0x0808 // bit 3: descriptor de datos; bit 11: nombre en UTF-8
const DEFLATE = 8
const VERSION = 20

export class ZipMuyGrande extends Error {
    constructor() {
        super('La exportación pasa de 4 GiB (el formato .zip sin ZIP64 no la admite)')
    }
}

export interface EntradaEscrita {
    nombre: string
    /** bytes sin comprimir */
    bytes: number
    /** SHA-256 del contenido sin comprimir */
    sha256: string
}

interface Central {
    nombre: Buffer
    crc: number
    comprimido: number
    bytes: number
    offset: number
}

function fechaDos(fecha: Date): { hora: number; dia: number } {
    const anio = Math.max(fecha.getUTCFullYear(), 1980)
    return {
        hora:
            (fecha.getUTCHours() << 11) |
            (fecha.getUTCMinutes() << 5) |
            Math.floor(fecha.getUTCSeconds() / 2),
        dia: ((anio - 1980) << 9) | ((fecha.getUTCMonth() + 1) << 5) | fecha.getUTCDate(),
    }
}

export class ZipEnFlujo {
    #offset = 0
    #entradas: Central[] = []
    #fecha: { hora: number; dia: number }

    constructor(
        private readonly salida: Writable,
        fecha = new Date(),
    ) {
        this.#fecha = fechaDos(fecha)
    }

    /** bytes escritos hasta ahora */
    get tamano(): number {
        return this.#offset
    }

    async #escribir(buf: Buffer): Promise<void> {
        this.#offset += buf.length
        if (this.#offset > LIMITE_32) throw new ZipMuyGrande()
        if (!this.salida.write(buf)) await once(this.salida, 'drain')
    }

    /** Agrega una entrada con el contenido que entrega `partes` (texto en UTF-8 o bytes). */
    async agregar(nombre: string, partes: Iterable<string | Buffer> | AsyncIterable<string | Buffer>) {
        const nombreBuf = Buffer.from(nombre, 'utf8')
        const offset = this.#offset
        const cabecera = Buffer.alloc(30)
        cabecera.writeUInt32LE(0x04034b50, 0)
        cabecera.writeUInt16LE(VERSION, 4)
        cabecera.writeUInt16LE(BANDERAS, 6)
        cabecera.writeUInt16LE(DEFLATE, 8)
        cabecera.writeUInt16LE(this.#fecha.hora, 10)
        cabecera.writeUInt16LE(this.#fecha.dia, 12)
        // crc y tamaños en 0: van en el descriptor de datos
        cabecera.writeUInt16LE(nombreBuf.length, 26)
        cabecera.writeUInt16LE(0, 28)
        await this.#escribir(cabecera)
        await this.#escribir(nombreBuf)

        const deflate = createDeflateRaw({ level: 6 })
        let comprimido = 0
        const consumir = (async () => {
            for await (const trozo of deflate as AsyncIterable<Buffer>) {
                comprimido += trozo.length
                await this.#escribir(trozo)
            }
        })()
        let crc = 0
        let bytes = 0
        const hash = createHash('sha256')
        try {
            for await (const parte of partes) {
                const b = typeof parte === 'string' ? Buffer.from(parte, 'utf8') : parte
                if (b.length === 0) continue
                crc = crc32(b, crc)
                bytes += b.length
                if (bytes > LIMITE_32) throw new ZipMuyGrande()
                hash.update(b)
                if (!deflate.write(b)) await Promise.race([once(deflate, 'drain'), consumir])
            }
            deflate.end()
            await consumir
        } catch (error) {
            deflate.destroy()
            await consumir.catch(() => undefined)
            throw error
        }

        const descriptor = Buffer.alloc(16)
        descriptor.writeUInt32LE(0x08074b50, 0)
        descriptor.writeUInt32LE(crc >>> 0, 4)
        descriptor.writeUInt32LE(comprimido, 8)
        descriptor.writeUInt32LE(bytes, 12)
        await this.#escribir(descriptor)
        this.#entradas.push({ nombre: nombreBuf, crc: crc >>> 0, comprimido, bytes, offset })
        return { nombre, bytes, sha256: hash.digest('hex') } satisfies EntradaEscrita
    }

    /** Escribe el directorio central y cierra la salida. */
    async cerrar(): Promise<number> {
        const inicio = this.#offset
        for (const e of this.#entradas) {
            const c = Buffer.alloc(46)
            c.writeUInt32LE(0x02014b50, 0)
            c.writeUInt16LE(VERSION, 4)
            c.writeUInt16LE(VERSION, 6)
            c.writeUInt16LE(BANDERAS, 8)
            c.writeUInt16LE(DEFLATE, 10)
            c.writeUInt16LE(this.#fecha.hora, 12)
            c.writeUInt16LE(this.#fecha.dia, 14)
            c.writeUInt32LE(e.crc, 16)
            c.writeUInt32LE(e.comprimido, 20)
            c.writeUInt32LE(e.bytes, 24)
            c.writeUInt16LE(e.nombre.length, 28)
            c.writeUInt32LE(e.offset, 42)
            await this.#escribir(c)
            await this.#escribir(e.nombre)
        }
        const fin = Buffer.alloc(22)
        fin.writeUInt32LE(0x06054b50, 0)
        fin.writeUInt16LE(this.#entradas.length, 8)
        fin.writeUInt16LE(this.#entradas.length, 10)
        fin.writeUInt32LE(this.#offset - inicio, 12)
        fin.writeUInt32LE(inicio, 16)
        await this.#escribir(fin)
        const cerrado = once(this.salida, 'finish')
        this.salida.end()
        await cerrado
        return this.#offset
    }
}
