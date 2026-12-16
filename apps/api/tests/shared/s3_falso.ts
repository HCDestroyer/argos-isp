import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AlmacenamientoS3 } from '#shared/almacenamiento/index'

/**
 * Servidor S3 falso en memoria para las pruebas (sin Docker ni MinIO). Atiende lo que usa
 * `AlmacenamientoS3`: PutObject, GetObject (con `Range`), HeadObject, DeleteObject, ListObjectsV2
 * (con paginación) y la subida multiparte de `@aws-sdk/lib-storage`. No valida firmas.
 *
 * Con un MinIO de verdad: `S3_PRUEBAS_ENDPOINT=http://127.0.0.1:9000` (y `S3_PRUEBAS_BUCKET`,
 * `S3_PRUEBAS_ACCESS_KEY`, `S3_PRUEBAS_SECRET_KEY`) y las pruebas usan ese en lugar del falso.
 */

interface Objeto {
    cuerpo: Buffer
    tipo: string | null
    modificado: Date
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function leerCuerpo(req: IncomingMessage): Promise<Buffer> {
    const trozos: Buffer[] = []
    for await (const t of req) trozos.push(t as Buffer)
    const crudo = Buffer.concat(trozos)
    // el SDK puede mandar el cuerpo con `aws-chunked` (firma por trozos): se desenvuelve
    if (
        /aws-chunked/.test(String(req.headers['content-encoding'] ?? '')) ||
        req.headers['x-amz-decoded-content-length']
    ) {
        const partes: Buffer[] = []
        let i = 0
        while (i < crudo.length) {
            const fin = crudo.indexOf('\r\n', i)
            if (fin < 0) break
            const tam = Number.parseInt(crudo.subarray(i, fin).toString().split(';')[0]!, 16)
            if (!tam) break
            partes.push(crudo.subarray(fin + 2, fin + 2 + tam))
            i = fin + 2 + tam + 2
        }
        return Buffer.concat(partes)
    }
    return crudo
}

export class S3Falso {
    readonly objetos = new Map<string, Objeto>()
    /** buckets que existen (todos, salvo los de `sinBucket`) */
    readonly sinBucket = new Set<string>()
    readonly multipartes = new Map<string, { clave: string; partes: Map<number, Buffer> }>()
    /** peticiones recibidas (`METODO clave`) */
    readonly registro: string[] = []
    /** tamaño de página de ListObjectsV2 (pequeño para probar la paginación) */
    maxClaves = 1000
    #server?: Server
    puerto = 0

    get endpoint() {
        return `http://127.0.0.1:${this.puerto}`
    }

    async iniciar(): Promise<this> {
        this.#server = createServer((req, res) => {
            this.#atender(req)
                .then(({ status, headers, cuerpo }) => {
                    res.writeHead(status, headers)
                    res.end(cuerpo)
                })
                .catch((e) => {
                    res.writeHead(500)
                    res.end(String(e))
                })
        })
        await new Promise<void>((r) => this.#server!.listen(0, '127.0.0.1', r))
        this.puerto = (this.#server.address() as AddressInfo).port
        return this
    }

    async detener() {
        await new Promise<void>((r) => this.#server?.close(() => r()))
    }

    controlador(bucket = 'pruebas', prefijo: string | null = 'argos'): AlmacenamientoS3 {
        return new AlmacenamientoS3({
            endpoint: this.endpoint,
            region: 'us-east-1',
            bucket,
            prefijo,
            accessKeyId: 'falso',
            secretAccessKey: 'falso',
            forzarRuta: true,
            tamanoParte: 5 * 1024 * 1024,
        })
    }

    async #atender(req: IncomingMessage) {
        const url = new URL(req.url!, 'http://x')
        const [, , ...resto] = url.pathname.split('/')
        const clave = decodeURIComponent(resto.join('/'))
        const q = url.searchParams
        const metodo = req.method!
        this.registro.push(`${metodo} ${clave}`)
        const noExiste = () => ({
            status: 404,
            headers: { 'content-type': 'application/xml' },
            cuerpo:
                metodo === 'HEAD' ? undefined : '<Error><Code>NoSuchKey</Code><Message>no</Message></Error>',
        })

        const bucket = url.pathname.split('/')[1] ?? ''
        if (clave === '' && (metodo === 'HEAD' || metodo === 'PUT') && !q.has('list-type')) {
            if (metodo === 'PUT') {
                await leerCuerpo(req)
                this.sinBucket.delete(bucket)
                return { status: 200, headers: {}, cuerpo: '' }
            }
            return { status: this.sinBucket.has(bucket) ? 404 : 200, headers: {}, cuerpo: undefined }
        }
        if (metodo === 'GET' && clave === '' && q.get('list-type') === '2') {
            const prefijo = q.get('prefix') ?? ''
            const todas = [...this.objetos.keys()].filter((k) => k.startsWith(prefijo)).sort()
            const desde = q.get('continuation-token') ? Number(q.get('continuation-token')) : 0
            const pagina = todas.slice(desde, desde + this.maxClaves)
            const truncada = desde + this.maxClaves < todas.length
            const cuerpo =
                '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult>' +
                `<IsTruncated>${truncada}</IsTruncated><KeyCount>${pagina.length}</KeyCount>` +
                (truncada ? `<NextContinuationToken>${desde + this.maxClaves}</NextContinuationToken>` : '') +
                pagina
                    .map((k) => {
                        const o = this.objetos.get(k)!
                        return `<Contents><Key>${xml(k)}</Key><Size>${o.cuerpo.length}</Size><LastModified>${o.modificado.toISOString()}</LastModified></Contents>`
                    })
                    .join('') +
                '</ListBucketResult>'
            return { status: 200, headers: { 'content-type': 'application/xml' }, cuerpo }
        }

        if (metodo === 'POST' && q.has('uploads')) {
            const id = randomUUID()
            this.multipartes.set(id, { clave, partes: new Map() })
            return {
                status: 200,
                headers: { 'content-type': 'application/xml' },
                cuerpo: `<InitiateMultipartUploadResult><Bucket>b</Bucket><Key>${xml(clave)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
            }
        }
        if (metodo === 'PUT' && q.has('uploadId')) {
            const m = this.multipartes.get(q.get('uploadId')!)
            if (!m) return noExiste()
            m.partes.set(Number(q.get('partNumber')), await leerCuerpo(req))
            return { status: 200, headers: { etag: `"${q.get('partNumber')}"` }, cuerpo: '' }
        }
        if (metodo === 'POST' && q.has('uploadId')) {
            await leerCuerpo(req)
            const m = this.multipartes.get(q.get('uploadId')!)
            if (!m) return noExiste()
            const orden = [...m.partes.keys()].sort((a, b) => a - b)
            this.objetos.set(m.clave, {
                cuerpo: Buffer.concat(orden.map((n) => m.partes.get(n)!)),
                tipo: null,
                modificado: new Date(),
            })
            this.multipartes.delete(q.get('uploadId')!)
            return {
                status: 200,
                headers: { 'content-type': 'application/xml' },
                cuerpo: `<CompleteMultipartUploadResult><Key>${xml(m.clave)}</Key><ETag>"x"</ETag></CompleteMultipartUploadResult>`,
            }
        }
        if (metodo === 'DELETE' && q.has('uploadId')) {
            this.multipartes.delete(q.get('uploadId')!)
            return { status: 204, headers: {}, cuerpo: '' }
        }

        if (metodo === 'PUT') {
            this.objetos.set(clave, {
                cuerpo: await leerCuerpo(req),
                tipo: (req.headers['content-type'] as string) ?? null,
                modificado: new Date(),
            })
            return { status: 200, headers: { etag: '"x"' }, cuerpo: '' }
        }
        if (metodo === 'HEAD' || metodo === 'GET') {
            const o = this.objetos.get(clave)
            if (!o) return noExiste()
            const headers: Record<string, string> = {
                'last-modified': o.modificado.toUTCString(),
                etag: '"x"',
                'content-type': o.tipo ?? 'application/octet-stream',
                'accept-ranges': 'bytes',
            }
            const rango = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range ?? ''))
            if (metodo === 'GET' && rango) {
                const inicio = Number(rango[1])
                const fin = rango[2] ? Number(rango[2]) : o.cuerpo.length - 1
                const parte = o.cuerpo.subarray(inicio, fin + 1)
                headers['content-range'] = `bytes ${inicio}-${fin}/${o.cuerpo.length}`
                headers['content-length'] = String(parte.length)
                return { status: 206, headers, cuerpo: parte }
            }
            headers['content-length'] = String(o.cuerpo.length)
            return { status: 200, headers, cuerpo: metodo === 'HEAD' ? undefined : o.cuerpo }
        }
        if (metodo === 'DELETE') {
            this.objetos.delete(clave)
            return { status: 204, headers: {}, cuerpo: '' }
        }
        return { status: 400, headers: {}, cuerpo: 'no soportado' }
    }
}

/** Controlador para las pruebas: MinIO real si `S3_PRUEBAS_ENDPOINT`, si no el falso. */
export function s3DePruebas(falso: S3Falso, prefijo: string): AlmacenamientoS3 {
    const endpoint = process.env.S3_PRUEBAS_ENDPOINT
    if (!endpoint) return falso.controlador('pruebas', prefijo)
    return new AlmacenamientoS3({
        endpoint,
        region: process.env.S3_PRUEBAS_REGION ?? 'us-east-1',
        bucket: process.env.S3_PRUEBAS_BUCKET ?? 'argosisp-pruebas',
        prefijo,
        accessKeyId: process.env.S3_PRUEBAS_ACCESS_KEY ?? 'minioadmin',
        secretAccessKey: process.env.S3_PRUEBAS_SECRET_KEY ?? 'minioadmin',
        forzarRuta: true,
    })
}
