import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
    CreateBucketCommand,
    DeleteObjectCommand,
    HeadBucketCommand,
    GetObjectCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import {
    ArchivoExistente,
    ArchivoNoEncontrado,
    unirClave,
    validarClave,
    type ArchivoEnFlujo,
    type ContenidoArchivo,
    type ControladorAlmacenamiento,
    type InfoArchivo,
    type OpcionesGuardar,
    type RangoLectura,
} from '#shared/almacenamiento/tipos'

export interface ConfigS3 {
    /** `https://s3.us-east-1.amazonaws.com`, `http://minio:9000`… (vacío = AWS por región) */
    endpoint?: string | null
    region: string
    bucket: string
    /** prefijo de las claves dentro del bucket (`argosisp/`); vacío = raíz del bucket */
    prefijo?: string | null
    accessKeyId: string
    secretAccessKey: string
    /** rutas `endpoint/bucket/clave` (MinIO y la mayoría de compatibles); false = `bucket.endpoint` */
    forzarRuta?: boolean
    /** tamaño de cada parte de una subida en flujo (mínimo 5 MiB) */
    tamanoParte?: number
}

function estado(error: unknown): number | undefined {
    return (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode
}

function noExiste(error: unknown): boolean {
    const nombre = (error as { name?: string })?.name
    return nombre === 'NoSuchKey' || nombre === 'NotFound' || estado(error) === 404
}

/**
 * Controlador `s3`: cualquier almacenamiento compatible con S3 (AWS, MinIO, Backblaze B2, Wasabi,
 * Cloudflare R2…). Todas las instancias de la API y de los workers ven los mismos archivos (CLAUDE.md
 * §14). Las credenciales llegan por variables de entorno (`ALMACENAMIENTO_S3_*`), nunca por el repo.
 */
export class AlmacenamientoS3 implements ControladorAlmacenamiento {
    readonly nombre = 's3' as const
    readonly cliente: S3Client
    readonly bucket: string
    readonly prefijo: string
    readonly #tamanoParte: number

    constructor(config: ConfigS3, cliente?: S3Client) {
        this.bucket = config.bucket
        this.prefijo = config.prefijo ? `${unirClave(config.prefijo)}/` : ''
        this.#tamanoParte = Math.max(config.tamanoParte ?? 8 * 1024 * 1024, 5 * 1024 * 1024)
        this.cliente =
            cliente ??
            new S3Client({
                region: config.region,
                endpoint: config.endpoint || undefined,
                forcePathStyle: config.forzarRuta ?? true,
                credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
                // solo pide la suma de verificación cuando la operación la exige: varios compatibles
                // (versiones viejas de MinIO, B2) rechazan las sumas CRC nuevas por defecto del SDK
                requestChecksumCalculation: 'WHEN_REQUIRED',
                responseChecksumValidation: 'WHEN_REQUIRED',
            })
    }

    describir(): string {
        return `s3:${this.bucket}/${this.prefijo}`
    }

    #llave(clave: string): string {
        return `${this.prefijo}${validarClave(clave)}`
    }

    async guardar(
        clave: string,
        contenido: ContenidoArchivo,
        opciones: OpcionesGuardar = {},
    ): Promise<number> {
        const Key = this.#llave(clave)
        // Las claves de Argos llevan un UUID: el HEAD solo protege de un error de programación.
        if (!opciones.sobrescribir && (await this.info(clave))) throw new ArchivoExistente(clave)
        if (!(contenido instanceof Readable)) {
            await this.cliente.send(
                new PutObjectCommand({
                    Bucket: this.bucket,
                    Key,
                    Body: contenido,
                    ContentLength: contenido.length,
                    ContentType: opciones.tipo,
                }),
            )
            return contenido.length
        }
        let bytes = 0
        const contar = new Transform({
            transform(trozo: Buffer | string, _c, listo) {
                const b = typeof trozo === 'string' ? Buffer.from(trozo) : trozo
                bytes += b.length
                listo(null, b)
            },
        })
        contenido.once('error', (e) => contar.destroy(e))
        contenido.pipe(contar)
        const subida = new Upload({
            client: this.cliente,
            params: { Bucket: this.bucket, Key, Body: contar, ContentType: opciones.tipo },
            partSize: this.#tamanoParte,
            queueSize: 2,
            leavePartsOnError: false,
        })
        // Si el flujo de entrada falla (413, cliente que se cae), la subida se aborta y el objeto no
        // aparece: S3 solo lo publica al completar el multipart.
        const errorEntrada = new Promise<never>((_r, rechazar) => contar.once('error', rechazar))
        errorEntrada.catch(() => undefined)
        try {
            await Promise.race([subida.done(), errorEntrada])
        } catch (error) {
            await subida.abort().catch(() => undefined)
            throw error
        }
        return bytes
    }

    async leer(clave: string): Promise<Buffer> {
        try {
            const r = await this.cliente.send(
                new GetObjectCommand({ Bucket: this.bucket, Key: this.#llave(clave) }),
            )
            return Buffer.from(await r.Body!.transformToByteArray())
        } catch (error) {
            if (noExiste(error)) throw new ArchivoNoEncontrado(clave)
            throw error
        }
    }

    async leerFlujo(clave: string, rango?: RangoLectura): Promise<ArchivoEnFlujo> {
        try {
            const r = await this.cliente.send(
                new GetObjectCommand({
                    Bucket: this.bucket,
                    Key: this.#llave(clave),
                    Range: rango ? `bytes=${rango.inicio}-${rango.fin ?? ''}` : undefined,
                }),
            )
            const total = /\/(\d+)$/.exec(r.ContentRange ?? '')?.[1]
            return { flujo: r.Body as Readable, tamano: Number(total ?? r.ContentLength ?? 0) }
        } catch (error) {
            if (noExiste(error)) throw new ArchivoNoEncontrado(clave)
            throw error
        }
    }

    async info(clave: string): Promise<InfoArchivo | null> {
        try {
            const r = await this.cliente.send(
                new HeadObjectCommand({ Bucket: this.bucket, Key: this.#llave(clave) }),
            )
            return { clave, tamano: Number(r.ContentLength ?? 0), modificado: r.LastModified ?? new Date(0) }
        } catch (error) {
            if (noExiste(error)) return null
            throw error
        }
    }

    async borrar(clave: string): Promise<void> {
        await this.cliente.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.#llave(clave) }))
    }

    async *listar(prefijo = ''): AsyncIterable<InfoArchivo> {
        const base = prefijo ? `${this.prefijo}${unirClave(prefijo)}/` : this.prefijo
        let token: string | undefined
        do {
            const r = await this.cliente.send(
                new ListObjectsV2Command({ Bucket: this.bucket, Prefix: base, ContinuationToken: token }),
            )
            for (const o of r.Contents ?? []) {
                if (!o.Key || o.Key.endsWith('/')) continue
                yield {
                    clave: o.Key.slice(this.prefijo.length),
                    tamano: Number(o.Size ?? 0),
                    modificado: o.LastModified ?? new Date(0),
                }
            }
            token = r.IsTruncated ? r.NextContinuationToken : undefined
        } while (token)
    }

    async aRutaLocal(clave: string) {
        const { flujo } = await this.leerFlujo(clave)
        const dir = await mkdtemp(join(tmpdir(), 'argosisp-almacen-'))
        const liberar = () => rm(dir, { recursive: true, force: true })
        const ruta = join(dir, validarClave(clave).split('/').at(-1)!)
        try {
            await pipeline(flujo, createWriteStream(ruta, { flags: 'wx', mode: 0o600 }))
        } catch (error) {
            await liberar()
            throw error
        }
        return { ruta, liberar }
    }

    /**
     * Comprueba que el bucket existe; si no y `crear`, lo crea (el MinIO incluido en el compose de
     * producción). En un S3 externo el bucket lo crea quien lo contrata.
     */
    async asegurarBucket(crear: boolean): Promise<'existe' | 'creado'> {
        try {
            await this.cliente.send(new HeadBucketCommand({ Bucket: this.bucket }))
            return 'existe'
        } catch (error) {
            if (!crear || !noExiste(error)) throw error
        }
        await this.cliente.send(new CreateBucketCommand({ Bucket: this.bucket }))
        return 'creado'
    }

    async probar(): Promise<void> {
        const clave = `.salud/${randomUUID()}`
        await this.guardar(clave, Buffer.from('ok'), { sobrescribir: true })
        await this.borrar(clave)
    }
}
