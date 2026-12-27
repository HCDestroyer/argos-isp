import http from 'node:http'
import type { AddressInfo } from 'node:net'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import { unico, usuarioConRoles } from '#tests/ayudas'
import { tokenIris, conectorIris } from '#tests/core/ayudas_iris_0100'
import { crearClienteFila, crearPlanFila, crearRouterFila } from '#tests/core/fabricas'
import { verificarFirma } from '#integraciones/horus/firma'
import { uuidV7 } from '#shared/uuid_v7'
import { prefijoColas, redis } from '#shared/redis'

/**
 * Ayudas de las pruebas del directorio de clientes (contrato Iris 0.20.0 §16).
 *
 * Servidores dueños **simulados** (`DuenoSimulado`): un servidor HTTP en el mismo proceso, con su propia
 * «instalación lógica» (su `servidor_uid`, sus clientes de prueba y su secreto), que verifica la firma v2
 * del directorio con `verificarFirma` y responde lo de §16.9. Las pruebas no pueden levantar otros Argos
 * con bases separadas en la misma corrida: el dueño real se prueba aparte contra esta misma API
 * (`directorio_dueno.spec.ts`), y también conectado al directorio por la interfaz local (`loopback`).
 */

export const BASE_API = `http://127.0.0.1:${env.get('PORT')}`

/** Habilita `http://` y 127.0.0.1 para el directorio (modo laboratorio). */
export function modoLaboratorio() {
    process.env.DIRECTORIO_PERMITIR_HTTP = 'true'
}

export type ModoDueno =
    | 'ok'
    | 'error500'
    | 'lento'
    | 'revocada'
    | 'no_expuesto'
    | 'otra_version'
    | 'uid_cambiado'
    | 'limite'
    | 'sin_firma_valida'

export interface FilaSimulada {
    empresa: { id: number; nombre: string; es_demo: boolean }
    cliente_id: number
    codigo: string
    nombre: string
    tipo?: 'persona' | 'empresa'
    [extra: string]: unknown
}

export class DuenoSimulado {
    readonly uid: string
    readonly credencial = `atk_${unico('sim').replace(/[^A-Za-z0-9]/g, '')}${'x'.repeat(20)}`
    readonly secreto = `dsec_${unico('secreto').replace(/[^A-Za-z0-9]/g, '')}${'y'.repeat(20)}`
    modo: ModoDueno = 'ok'
    /** demora de cada respuesta firmada (para ver peticiones concurrentes) */
    demoraMs = 0
    filas: FilaSimulada[] = []
    fichas = new Map<string, Record<string, unknown>>()
    empresas: Array<{ id: number; nombre: string; es_demo: boolean }> = [
        { id: 1, nombre: 'Empresa Sim', es_demo: false },
    ]
    nivel: 'resultado' | 'basica' | 'servicios' = 'servicios'
    peticiones: Array<{ ruta: string; cuerpo: any; firmaValida: boolean }> = []
    /** `contrato_directorio` que informa (1.1.0 distingue `cliente_fuera_de_empresa`) */
    contrato = '1.1.0'
    /** `empresa:cliente` que existen en el dueño pero ya no están en esa empresa (0.20.1) */
    fueraDeEmpresa = new Set<string>()
    private servidor: http.Server | null = null
    puerto = 0

    constructor(
        readonly nombre: string,
        uid?: string,
    ) {
        this.uid = uid ?? uuidV7()
    }

    get url(): string {
        return `http://127.0.0.1:${this.puerto}`
    }

    enlace(): string {
        return `${this.url}/conectar#${'c'.repeat(10)}${unico('cod').replace(/[^A-Za-z0-9]/g, '')}`
    }

    async iniciar(): Promise<void> {
        this.servidor = http.createServer((req, res) => {
            const partes: Buffer[] = []
            req.on('data', (p) => partes.push(p))
            req.on('end', () => void this.atender(req, Buffer.concat(partes).toString('utf8'), res))
        })
        await new Promise<void>((r) => this.servidor!.listen(0, '127.0.0.1', () => r()))
        this.puerto = (this.servidor.address() as AddressInfo).port
    }

    async detener(): Promise<void> {
        if (!this.servidor) return
        this.servidor.closeAllConnections()
        await new Promise<void>((r) => this.servidor!.close(() => r()))
        this.servidor = null
    }

    private responder(res: http.ServerResponse, status: number, cuerpo: unknown, uid = this.uid) {
        res.writeHead(status, {
            'content-type': status >= 400 ? 'application/problem+json' : 'application/json',
            'x-directorio-servidor-uid': uid,
            'x-directorio-contrato': this.modo === 'otra_version' ? '2.0.0' : this.contrato,
        })
        res.end(cuerpo === undefined ? '' : JSON.stringify(cuerpo))
    }

    private problema(res: http.ServerResponse, status: number, code: string) {
        this.responder(res, status, { type: `urn:argosisp:problema:${code}`, title: code, status })
    }

    private async atender(req: http.IncomingMessage, crudo: string, res: http.ServerResponse) {
        const ruta = (req.url ?? '').replace(/^\/api\/v1\/directorio/, '')
        let cuerpo: any = null
        try {
            cuerpo = crudo ? JSON.parse(crudo) : null
        } catch {
            cuerpo = null
        }
        if (ruta === '/conexion/canjear') {
            this.responder(res, 201, {
                credencial: this.credencial,
                secreto_firma: this.secreto,
                conexion_id: 7,
                servidor: {
                    servidor_uid: this.uid,
                    nombre: this.nombre,
                    version_argos: '1.50.0',
                    contrato_directorio: this.contrato,
                },
                empresas: this.empresas,
                nivel_maximo: this.nivel,
                limite_por_minuto: 600,
            })
            return
        }
        const firma = verificarFirma({
            secreto: this.secreto,
            cuerpo: crudo,
            timestamp: String(req.headers['x-directorio-timestamp'] ?? ''),
            firma: String(req.headers['x-directorio-firma'] ?? ''),
            id: String(req.headers['x-directorio-id'] ?? ''),
        })
        const autorizado = req.headers.authorization === `Bearer ${this.credencial}`
        this.peticiones.push({ ruta, cuerpo, firmaValida: firma.ok && autorizado })
        if (!firma.ok || !autorizado) return this.problema(res, 401, 'firma_invalida')
        if (this.demoraMs > 0) await new Promise((r) => setTimeout(r, this.demoraMs))
        switch (this.modo) {
            case 'error500':
                return this.problema(res, 500, 'error_interno')
            case 'lento':
                await new Promise((r) => setTimeout(r, 3000))
                break
            case 'revocada':
                return this.problema(res, 401, 'no_autenticado')
            case 'no_expuesto':
                return this.problema(res, 403, 'directorio_no_expuesto')
            case 'limite':
                return this.problema(res, 429, 'limite_busquedas')
            case 'otra_version':
                return this.problema(res, 422, 'contrato_incompatible')
            default:
                break
        }
        const uid = this.modo === 'uid_cambiado' ? uuidV7() : this.uid
        if (ruta === '/servidor/version') {
            return this.responder(
                res,
                200,
                {
                    servidor_uid: uid,
                    contrato_directorio: this.contrato,
                    version_argos: '1.50.0',
                    expone: true,
                    huella_versiones: [],
                },
                uid,
            )
        }
        if (ruta === '/servidor/buscar') {
            const empresas: number[] = cuerpo?.empresas ?? this.empresas.map((e) => e.id)
            const data = this.filas
                .filter((f) => empresas.includes(f.empresa.id))
                .map((f) => ({
                    tipo: 'persona',
                    estado_general: 'activo',
                    servicios_total: 1,
                    servicios_total_cliente: 1,
                    zona: null,
                    municipio: null,
                    telefono_final: null,
                    coincidencia: 'nombre',
                    huellas: null,
                    ...f,
                }))
            return this.responder(
                res,
                200,
                { servidor_uid: uid, data: data.slice(0, cuerpo?.limite ?? 20), truncado: false },
                uid,
            )
        }
        if (ruta === '/servidor/clientes/leer') {
            if (!this.empresas.some((e) => e.id === cuerpo?.empresa_id)) {
                return this.problema(res, 403, 'empresa_no_permitida')
            }
            const clave = `${cuerpo?.empresa_id}:${cuerpo?.cliente_id}`
            if (this.fueraDeEmpresa.has(clave)) return this.problema(res, 404, 'cliente_fuera_de_empresa')
            const ficha = this.fichas.get(clave)
            if (!ficha) return this.problema(res, 404, 'cliente_no_encontrado')
            return this.responder(
                res,
                200,
                { servidor_uid: uid, nivel: cuerpo.nivel, leido_en: new Date().toISOString(), ...ficha },
                uid,
            )
        }
        if (ruta === '/conexion/revocar') return this.responder(res, 204, undefined)
        return this.problema(res, 404, 'no_encontrado')
    }
}

/** Admin con permisos de administrar el directorio (rol admin). */
export async function adminDirectorio() {
    return usuarioConRoles(['admin'])
}

/** Rol con `directorio.buscar` (nadie lo tiene por defecto). */
export async function rolBuscador(): Promise<number> {
    const nombre = unico('buscador')
    const [rol] = (await db
        .table('core.roles')
        .insert({ nombre, descripcion: 'Busca en el directorio' })
        .returning('id')) as Array<{
        id: number
    }>
    await db.rawQuery(
        `INSERT INTO core.roles_permisos (role_id, permiso_id) SELECT ?, id FROM core.permisos WHERE nombre = 'directorio.buscar'`,
        [rol!.id],
    )
    return Number(rol!.id)
}

/** Enciende el directorio (y opcionalmente la exposición) con topes altos para no estorbar. */
export async function encenderDirectorio(datos: Record<string, unknown> = {}) {
    await db
        .from('core.directorio_ajustes')
        .where('id', 1)
        .update({
            activo: true,
            expone: true,
            busquedas_persona_minuto: 10000,
            busquedas_persona_dia: 100000,
            lecturas_persona_minuto: 10000,
            busquedas_conector_minuto: 100000,
            ...datos,
        })
}

/** Limpia conexiones, alcances, credenciales y contadores entre pruebas. */
export async function limpiarDirectorio() {
    await db.from('core.directorio_alcances').delete()
    await db.from('core.directorio_alcance_opciones').delete()
    await db
        .from('core.directorio_servidores')
        .where('propio', false)
        .whereNull('dado_de_baja_en')
        .update({ dado_de_baja_en: new Date() })
    await db
        .from('core.directorio_credenciales')
        .whereNull('revocada_en')
        .update({ revocada_en: new Date(), motivo_revocacion: 'dueno' })
    await db.from('core.directorio_servidores_estado').delete()
    const r = redis()
    const claves = await r.keys(`${prefijoColas()}:directorio:*`)
    const limites = await r.keys(`${prefijoColas()}:limite:directorio:*`)
    if (claves.length + limites.length > 0) await r.del(...claves, ...limites)
}

/** Id del servidor propio. */
export async function servidorPropio(): Promise<number> {
    const fila = (await db.from('core.directorio_servidores').where('propio', true).select('id').first()) as {
        id: number
    }
    return Number(fila.id)
}

/** Da al usuario un alcance de directorio (filas directas). */
export async function darAlcance(
    usuarioId: number,
    pares: Array<{ servidor_id: number; empresa_id: number; nivel?: string }>,
    sujeto: 'usuario' | 'rol' = 'usuario',
) {
    for (const p of pares) {
        await db.table('core.directorio_alcances').insert({
            sujeto_tipo: sujeto,
            sujeto_id: usuarioId,
            servidor_id: p.servidor_id,
            empresa_id: p.empresa_id,
            nivel: p.nivel ?? 'servicios',
        })
    }
}

/** Operador de Iris vinculado a un usuario de Argos con `directorio.buscar`. */
export async function operadorIris(opciones: { conPermiso?: boolean } = {}) {
    const roles = ['lectura']
    const local = await usuarioConRoles(roles)
    if (opciones.conPermiso !== false) {
        await db
            .table('core.usuarios_roles')
            .insert({ usuario_id: local.usuario.id, role_id: await rolBuscador() })
    }
    const idIris = unico('op').replace(/[^A-Za-z0-9_-]/g, '_')
    await db
        .table('core.vinculaciones_externas')
        .insert({ conector: 'iris', id_externo: idIris, usuario_id: local.usuario.id })
    return { ...local, idIris, actor: `usuario:${idIris}` }
}

/** Token de Iris con conector de contrato 0.20.0. */
export async function irisDirectorio(contrato: string = '0.20.0', empresas: number[] | null = null) {
    const token = await tokenIris(empresas)
    await conectorIris(contrato)
    return token
}

/** Cliente del servidor propio con un servicio en la empresa dada. */
export async function clienteConServicio(
    datos: Record<string, unknown> = {},
    empresaId = 1,
    estado = 'activo',
) {
    const clienteId = await crearClienteFila(datos)
    await db.table('core.servicios').insert({
        cliente_id: clienteId,
        router_id: await crearRouterFila(),
        plan_id: await crearPlanFila(),
        user_ppp: unico('ppp'),
        pass_ppp: 'cifrada',
        empresa_id: empresaId,
        estado,
    })
    return clienteId
}

/** Primera fila de una consulta y el valor de una columna. */
export async function columna<T = any>(
    consulta: PromiseLike<Record<string, any> | null | undefined>,
    nombre: string,
): Promise<T> {
    const fila = await consulta
    return fila?.[nombre] as T
}

/** Mayor id de `audit.acciones` (para ver qué filas dejó una petición). */
export async function maxAccion(): Promise<number> {
    const fila = await db.from('audit.acciones').max('id as m').first()
    return Number(fila?.m ?? 0)
}

/** Status de una petición del cliente HTTP del directorio. */
export async function statusDe(peticion: Promise<{ status: number }>): Promise<number> {
    const r = await peticion
    return r.status
}
