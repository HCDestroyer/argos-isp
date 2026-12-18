import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import db from '@adonisjs/lucid/services/db'
import { cifrar } from '#shared/cifrado'

/**
 * Nodo (plataforma IPTV) simulado: un servidor HTTP local que registra cada petición y responde con el
 * manejador que fije la prueba para `METODO /ruta`. Sin manejador, 404 problem+json.
 */

export interface PeticionNodo {
    metodo: string
    ruta: string
    cabeceras: Record<string, string | string[] | undefined>
    cuerpo: string
    json: any
}

export interface RespuestaSimulada {
    status: number
    cuerpo?: unknown
    cabeceras?: Record<string, string>
}

export type ManejadorNodo = (p: PeticionNodo) => RespuestaSimulada | Promise<RespuestaSimulada>

export class NodoSimulado {
    readonly peticiones: PeticionNodo[] = []
    readonly rutas = new Map<string, ManejadorNodo>()
    #servidor: Server | null = null
    url = ''

    async iniciar(): Promise<this> {
        this.#servidor = createServer((req, res) => void this.#atender(req, res))
        await new Promise<void>((r) => this.#servidor!.listen(0, '127.0.0.1', r))
        const { port } = this.#servidor.address() as AddressInfo
        this.url = `http://127.0.0.1:${port}`
        return this
    }

    responder(clave: string, manejador: ManejadorNodo): this {
        this.rutas.set(clave, manejador)
        return this
    }

    de(clave: string): PeticionNodo[] {
        return this.peticiones.filter((p) => `${p.metodo} ${p.ruta}` === clave)
    }

    limpiar() {
        this.peticiones.length = 0
        this.rutas.clear()
    }

    async detener() {
        await new Promise<void>((r) => (this.#servidor ? this.#servidor.close(() => r()) : r()))
        this.#servidor = null
    }

    async #atender(req: IncomingMessage, res: ServerResponse) {
        const partes: Buffer[] = []
        for await (const parte of req) partes.push(parte as Buffer)
        const cuerpo = Buffer.concat(partes).toString('utf8')
        let json: unknown = null
        try {
            json = cuerpo ? JSON.parse(cuerpo) : null
        } catch {
            json = null
        }
        const ruta = (req.url ?? '/').split('?')[0]!
        const peticion: PeticionNodo = {
            metodo: req.method ?? 'GET',
            ruta,
            cabeceras: req.headers,
            cuerpo,
            json,
        }
        this.peticiones.push(peticion)
        const manejador = this.rutas.get(`${peticion.metodo} ${ruta}`)
        const r = manejador
            ? await manejador(peticion)
            : {
                  status: 404,
                  cuerpo: { type: 'about:blank', title: 'No existe', status: 404, code: 'no_encontrado' },
              }
        res.writeHead(r.status, { 'content-type': 'application/json', ...r.cabeceras })
        res.end(r.cuerpo === undefined ? '' : JSON.stringify(r.cuerpo))
    }
}

/** Empresa nueva para la prueba (multiempresa). */
export async function empresaNueva(nombre: string): Promise<number> {
    const [fila] = (await db
        .table('core.empresas')
        .insert({ nombre_comercial: nombre, activa: true })
        .returning('id')) as Array<{ id: number }>
    return Number(fila!.id)
}

/** Deja el conector de la empresa listo apuntando a `url` (fixture directo; la acción se prueba aparte). */
export async function conectorListoEn(
    empresaId: number,
    url: string,
    secretos: { token?: string; salida?: string; entrada?: string } = {},
) {
    await db.from('integraciones.nodo_conectores').where('empresa_id', empresaId).delete()
    await db.table('integraciones.nodo_conectores').insert({
        empresa_id: empresaId,
        activo: true,
        url_base: url,
        token_cifrado: cifrar(secretos.token ?? 'token-de-sistema-nodo-123'),
        secreto_salida_cifrado: cifrar(secretos.salida ?? 'secreto-de-nodo-para-argos-1234'),
        secreto_entrada_cifrado: cifrar(secretos.entrada ?? 'whsec_secreto-de-argos-para-nodo'),
    })
}
