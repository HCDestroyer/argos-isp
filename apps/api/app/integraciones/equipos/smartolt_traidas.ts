import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { nombreUsuario } from '#integraciones/equipos/acs'
import {
    TABLA_ELEMENTOS,
    TABLA_TRAIDAS,
    instanciaParaTraer,
} from '#integraciones/equipos/smartolt_configuracion'
import type { ContextoAccion } from '#shared/contexto'
import { Conflicto, NoEncontrado, Problema, type ProblemaJson } from '#shared/errores'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { instanciaVisible, leerFilaInstancia } from '#integraciones/equipos/smartolt_instancias'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'

/**
 * Traídas de configuración de SmartOLT: cada `POST …/traer` acepta (202), guarda un elemento por cada
 * cosa elegida y el worker (`equipos`, job `traer`) los lleva por la acción de dominio de cada uno.
 * Un fallo no deshace lo demás; lo fallido se reintenta y la última traída se puede deshacer mientras
 * nada de lo creado se use.
 */

export type TipoElementoTraida = 'olt' | 'puerto_pon' | 'vlan' | 'zona' | 'plan_perfil' | 'plan_nuevo'
export type AccionElemento = 'ligar' | 'crear' | 'adoptar' | 'omitir'
export type EstadoElemento = 'pendiente' | 'hecho' | 'fallido' | 'omitido' | 'deshecho'

/** Orden de trabajo: lo que otros necesitan va primero (la OLT antes que sus puertos, el puerto antes que la VLAN). */
export const ORDEN_TIPOS: TipoElementoTraida[] = [
    'zona',
    'olt',
    'puerto_pon',
    'plan_nuevo',
    'plan_perfil',
    'vlan',
]

export interface ElementoTraer {
    tipo: TipoElementoTraida
    smartolt_id: string
    accion: AccionElemento
    destino_id?: number | null
    router_id?: number | null
    interfaz_padre?: string | null
    nombre?: string | null
    /** VLAN: el puerto de SmartOLT (`olt:board/port`) del que cuelga en Argos */
    puerto_smartolt_id?: string | null
    plan?: {
        nombre: string
        precio: string
        bajada_limitada_kbps?: number | null
        subida_limitada_kbps?: number | null
    } | null
}

export interface ResultadoElemento {
    entidad_tipo: 'olt' | 'puerto_pon' | 'vlan' | 'zona' | 'plan'
    entidad_id: number
    /** se creó en esta traída (deshacer lo elimina si nadie lo usa) */
    creado: boolean
    /** se ligó en esta traída (deshacer lo suelta) */
    ligado: boolean
    /** `core.ids_externos.id` escrito en esta traída */
    externo_id: number | null
    /** OLT: fila de `smartolt_olts` ligada */
    smartolt_olt_ref_id?: number | null
    /** planes: `equipos_perfiles.id` creados y si se escribió `smartolt_planes_perfiles` */
    perfiles_creados?: number[]
    plan_perfil?: boolean
    /** aviso para quien mira (p. ej. en la simulación: «se lee el router al traer») */
    nota?: string | null
}

export interface FilaTraida {
    id: number
    instancia_id: number
    empresa_id: number | null
    empresa_activa_id: number
    lectura_id: number | null
    huella: string
    estado: 'en_proceso' | 'terminada' | 'con_fallos'
    creada_por_id: number | null
    creada_en: Date
    terminada_en: Date | null
    deshecha_en: Date | null
    deshecha_por_id: number | null
    proximo_intento_en: Date | null
    request_id: string | null
}

export interface FilaElemento {
    id: number
    traida_id: number
    orden: number
    tipo: TipoElementoTraida
    smartolt_id: string
    nombre: string | null
    accion: AccionElemento
    entrada: ElementoTraer & { smartolt?: Record<string, unknown> }
    estado: EstadoElemento
    resultado: ResultadoElemento | null
    causa: string | null
    reintentable: boolean | null
    problema: ProblemaJson | null
    intentos: number
    conservado_motivo: string | null
    actualizado_en: Date
}

export async function leerTraida(
    id: number,
    cliente: QueryClientContract = db.connection(),
    opciones: { bloquear?: boolean } = {},
): Promise<FilaTraida | null> {
    let q = cliente.from(TABLA_TRAIDAS).where('id', id)
    if (opciones.bloquear) q = q.forUpdate()
    const fila = (await q.first()) as FilaTraida | null
    return fila ? { ...fila, id: Number(fila.id), instancia_id: Number(fila.instancia_id) } : null
}

export async function elementosDe(traidaId: number, cliente: QueryClientContract = db.connection()) {
    return (
        (await cliente
            .from(TABLA_ELEMENTOS)
            .where('traida_id', traidaId)
            .orderBy('orden')
            .orderBy('id')) as FilaElemento[]
    ).map((e) => ({ ...e, id: Number(e.id), traida_id: Number(e.traida_id) }))
}

/** La traída que ve la empresa activa (por su instancia); 404 si no. */
export async function traidaVisible(
    ctx: ContextoAccion,
    id: number,
    cliente: QueryClientContract = db.connection(),
    opciones: { bloquear?: boolean } = {},
): Promise<FilaTraida> {
    const empresaId = exigirEmpresaActivaDelContexto(ctx)
    const traida = await leerTraida(id, cliente, opciones)
    if (!traida) throw new NoEncontrado(`La traída ${id} no existe`)
    const instancia = await leerFilaInstancia(traida.instancia_id, cliente)
    if (!instancia || !instanciaVisible(instancia, empresaId)) {
        throw new NoEncontrado(`La traída ${id} no existe`)
    }
    return traida
}

export interface ElementoTraidaVista {
    elemento_id: number
    tipo: TipoElementoTraida
    smartolt_id: string
    nombre: string | null
    accion: AccionElemento
    estado: EstadoElemento
    resultado: ResultadoElemento | null
    causa: string | null
    reintentable: boolean | null
    problema: ProblemaJson | null
    intentos: number
    /** al deshacer: por qué se conservó (ya se usa) */
    conservado_motivo: string | null
}

export interface TraidaVista {
    id: number
    instancia_id: number
    empresa_id: number | null
    estado: FilaTraida['estado']
    creada_por: { id: number; nombre: string | null } | null
    creada_en: string
    terminada_en: string | null
    deshecha_en: string | null
    deshecha_por: { id: number; nombre: string | null } | null
    totales: Record<EstadoElemento, number>
    hecho: ElementoTraidaVista[]
    fallido: ElementoTraidaVista[]
    omitido: ElementoTraidaVista[]
    pendiente: ElementoTraidaVista[]
    deshecho: ElementoTraidaVista[]
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)

async function persona(id: number | null, cliente: QueryClientContract) {
    return id === null ? null : { id: Number(id), nombre: await nombreUsuario(Number(id), cliente) }
}

export function vistaElemento(e: FilaElemento): ElementoTraidaVista {
    return {
        elemento_id: e.id,
        tipo: e.tipo,
        smartolt_id: e.smartolt_id,
        nombre: e.nombre,
        accion: e.accion,
        estado: e.estado,
        resultado: e.resultado,
        causa: e.causa,
        reintentable: e.reintentable,
        problema: e.problema,
        intentos: e.intentos,
        conservado_motivo: e.conservado_motivo,
    }
}

export async function vistaTraida(
    traida: FilaTraida,
    cliente: QueryClientContract = db.connection(),
): Promise<TraidaVista> {
    const elementos = await elementosDe(traida.id, cliente)
    const por = (estado: EstadoElemento) => elementos.filter((e) => e.estado === estado).map(vistaElemento)
    const totales = { pendiente: 0, hecho: 0, fallido: 0, omitido: 0, deshecho: 0 } as Record<
        EstadoElemento,
        number
    >
    for (const e of elementos) totales[e.estado]++
    return {
        id: traida.id,
        instancia_id: traida.instancia_id,
        empresa_id: traida.empresa_id === null ? null : Number(traida.empresa_id),
        estado: traida.estado,
        creada_por: await persona(traida.creada_por_id, cliente),
        creada_en: new Date(traida.creada_en).toISOString(),
        terminada_en: iso(traida.terminada_en),
        deshecha_en: iso(traida.deshecha_en),
        deshecha_por: await persona(traida.deshecha_por_id, cliente),
        totales,
        hecho: por('hecho'),
        fallido: por('fallido'),
        omitido: por('omitido'),
        pendiente: por('pendiente'),
        deshecho: por('deshecho'),
    }
}

export async function verTraida(ctx: ContextoAccion, id: number): Promise<TraidaVista> {
    return vistaTraida(await traidaVisible(ctx, id))
}

/** La traída más nueva de la cuenta (la única que se puede deshacer). */
export async function ultimaTraida(instanciaId: number, cliente: QueryClientContract = db.connection()) {
    const fila = (await cliente
        .from(TABLA_TRAIDAS)
        .where('instancia_id', instanciaId)
        .orderBy('id', 'desc')
        .first()) as FilaTraida | null
    return fila ? { ...fila, id: Number(fila.id), instancia_id: Number(fila.instancia_id) } : null
}

export interface ResumenTraida {
    id: number
    estado: FilaTraida['estado']
    creada_por: { id: number; nombre: string | null } | null
    creada_en: string
    terminada_en: string | null
    deshecha_en: string | null
    deshecha_por: { id: number; nombre: string | null } | null
    totales: Record<EstadoElemento, number>
    deshacer: {
        posible: boolean
        /** `no_es_la_ultima`, `ya_deshecha`, `en_curso`, `nada_que_deshacer`, `en_uso` o null */
        motivo_codigo: string | null
        motivo: string | null
        deshacibles: number
        conservados: number
    }
}

/**
 * `GET /integraciones/smartolt/instancias/:id/traidas`: el historial, la más nueva primero. Solo la
 * última se puede deshacer; para ella `deshacer` sale de simular el deshacer (`simular`), así dice
 * por qué ya no («Ya no: Fibra 25 tiene 38 servicios»).
 */
export async function listarTraidas(
    ctx: ContextoAccion,
    instanciaId: number,
    opciones: OpcionesPaginacion,
    simular: (traida: FilaTraida) => Promise<{ deshacibles: number; conservados: Array<{ motivo: string }> }>,
): Promise<Pagina<ResumenTraida>> {
    await instanciaParaTraer(ctx, instanciaId).catch((error: unknown) => {
        // el token ilegible no impide ver el historial
        if (!(error instanceof Problema) || !error.tipo.endsWith(':token_ilegible')) throw error
    })
    const ultima = await ultimaTraida(instanciaId)
    const pagina = await paginar(db.from(TABLA_TRAIDAS).where('instancia_id', instanciaId), opciones, {
        direccion: 'desc',
    })
    const data: ResumenTraida[] = []
    for (const f of pagina.data as FilaTraida[]) {
        const fila = { ...f, id: Number(f.id), instancia_id: Number(f.instancia_id) }
        const vista = await vistaTraida(fila)
        let deshacer: ResumenTraida['deshacer']
        if (fila.deshecha_en) {
            deshacer = {
                posible: false,
                motivo_codigo: 'ya_deshecha',
                motivo: 'Ya se deshizo',
                deshacibles: 0,
                conservados: 0,
            }
        } else if (ultima?.id !== fila.id) {
            deshacer = {
                posible: false,
                motivo_codigo: 'no_es_la_ultima',
                motivo: 'Solo se deshace la última traída',
                deshacibles: 0,
                conservados: 0,
            }
        } else if (fila.estado === 'en_proceso') {
            deshacer = {
                posible: false,
                motivo_codigo: 'en_curso',
                motivo: 'Todavía se está trayendo',
                deshacibles: 0,
                conservados: 0,
            }
        } else {
            const s = await simular(fila)
            deshacer =
                s.deshacibles > 0
                    ? {
                          posible: true,
                          motivo_codigo: null,
                          motivo: null,
                          deshacibles: s.deshacibles,
                          conservados: s.conservados.length,
                      }
                    : {
                          posible: false,
                          motivo_codigo: s.conservados.length ? 'en_uso' : 'nada_que_deshacer',
                          motivo: s.conservados.length
                              ? `Ya no: ${s.conservados[0]!.motivo}`
                              : 'No creó ni ligó nada',
                          deshacibles: 0,
                          conservados: s.conservados.length,
                      }
        }
        data.push({
            id: fila.id,
            estado: fila.estado,
            creada_por: vista.creada_por,
            creada_en: vista.creada_en,
            terminada_en: vista.terminada_en,
            deshecha_en: vista.deshecha_en,
            deshecha_por: vista.deshecha_por,
            totales: vista.totales,
            deshacer,
        })
    }
    return { data, nextCursor: pagina.nextCursor }
}

// ── Ids externos de la cuenta (`core.ids_externos`, `sistema = smartolt:<instancia_id>`) ──────

export type TipoExternoSmartOlt = 'olt' | 'puerto_pon' | 'vlan' | 'zona' | 'plan'

/** La entidad de Argos ya traída con ese id de SmartOLT, o null. */
export async function entidadDeExterno(
    cliente: QueryClientContract,
    sistema: string,
    tipo: TipoExternoSmartOlt,
    externoId: string,
): Promise<number | null> {
    const fila = (await cliente
        .from('core.ids_externos')
        .where({ sistema, entidad_tipo: tipo, externo_id: externoId })
        .select('entidad_id')
        .first()) as { entidad_id: number } | null
    return fila ? Number(fila.entidad_id) : null
}

/**
 * Liga la entidad con su id de SmartOLT (idempotente: si ya estaba ligada igual, null). 409
 * `externo_duplicado` si ese id ya es de otra entidad, `ya_ligado` si la entidad tiene otro id de esta
 * cuenta. Devuelve el id de la fila nueva (para deshacer).
 */
export async function ligarExterno(
    trx: QueryClientContract,
    sistema: string,
    tipo: TipoExternoSmartOlt,
    entidadId: number,
    externoId: string,
): Promise<number | null> {
    await trx.rawQuery(
        `SELECT pg_advisory_xact_lock(hashtext('ids_externos:' || ? || ':' || ? || ':' || ?))`,
        [sistema, tipo, externoId],
    )
    const filas = (await trx
        .from('core.ids_externos')
        .where({ sistema, entidad_tipo: tipo })
        .where((q) => q.where('externo_id', externoId).orWhere('entidad_id', entidadId))
        .select('externo_id', 'entidad_id')) as Array<{ externo_id: string; entidad_id: number }>
    if (filas.some((f) => f.externo_id === externoId && Number(f.entidad_id) === entidadId)) return null
    if (filas.some((f) => f.externo_id === externoId)) {
        throw new Conflicto(
            `Eso de SmartOLT ya está ligado a otro registro de Argos`,
            'externo_duplicado',
            'Ya traído',
        )
    }
    if (filas.length > 0) {
        throw new Conflicto(
            `Ese registro de Argos ya está ligado a otro de esta cuenta de SmartOLT`,
            'ya_ligado',
            'Ya ligado',
        )
    }
    const [fila] = (await trx
        .insertQuery()
        .table('core.ids_externos')
        .insert({ sistema, entidad_tipo: tipo, externo_id: externoId, entidad_id: entidadId })
        .returning('id')) as Array<{ id: number }>
    return Number(fila!.id)
}

export async function idDeExterno(
    cliente: QueryClientContract,
    sistema: string,
    tipo: TipoExternoSmartOlt,
    externoId: string,
) {
    const fila = (await cliente
        .from('core.ids_externos')
        .where({ sistema, entidad_tipo: tipo, externo_id: externoId })
        .select('id')
        .first()) as { id: number } | null
    return fila ? Number(fila.id) : null
}
