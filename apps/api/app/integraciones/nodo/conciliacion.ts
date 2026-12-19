import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { contextoSistema, usuarioDelActor, type ContextoAccion } from '#shared/contexto'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { Conflicto, Problema } from '#shared/errores'
import type { AbonadoCalculado } from '#core/iptv'
import { leerAbonadoNodo, type AbonadoLeidoNodo } from '#integraciones/nodo/cliente'
import { NodoNoConfigurado, NodoNoDisponible, NodoRechazo } from '#integraciones/nodo/http'
import { TABLA_CONECTOR_NODO, conectorListo, configNodo } from '#integraciones/nodo/configuracion'
import { conNombres, type ConNombres } from '#integraciones/nodo/nombres'

/**
 * Conciliación Argos → Nodo (`contratos/nodo-iptv.md` 0.4.5 §8). Aquí va lo que no es la acción de un
 * lote (`actions/conciliar_nodo.ts`): la comparación de un abonado, la vista de una corrida, el
 * recorrido por lotes con su lock y el cron nocturno.
 *
 * Nunca se hace una llamada a Nodo con una transacción abierta: las lecturas de un lote van primero,
 * fuera de toda transacción, y después una transacción corta por lote compara, encola y suma los
 * contadores a la corrida.
 */

export const TABLA_CONCILIACIONES_NODO = 'integraciones.nodo_conciliaciones'

/** Espacio de los advisory locks de sesión de la conciliación (`pg_try_advisory_lock(4115, hashtext(…))`). */
export const LOCK_CONCILIAR_NODO = 4115
/** Nombre del lock de la corrida programada completa (todas las empresas). */
export const LOCK_CRON_CONCILIAR_NODO = 'conciliar'

/** Servicios por lote (`NODO_CONCILIAR_LOTE`, 100 por defecto; se lee en cada corrida). */
export function tamanoLoteConciliacion(): number {
    const n = Number(process.env.NODO_CONCILIAR_LOTE ?? 100)
    return Number.isInteger(n) && n > 0 ? Math.min(n, 1000) : 100
}

/** Ejemplos que guarda una corrida (los primeros de cada resultado distinto de `igual`). */
export const EJEMPLOS_MAXIMOS = 20

export type ResultadoServicio =
    'igual' | 'reenviado' | 'creado' | 'en_cola' | 'contrasena_en_nodo' | 'fallido' | 'solo_en_nodo'

export interface EjemploConciliacion {
    servicio_id: number
    resultado: Exclude<ResultadoServicio, 'igual'>
    /** campos que difieren (`estado`, `aviso_mora`, `plan_id`, `nombre`, `contacto`, `zona`, `no_existe`) */
    diferencias: string[]
    /** `code` de Nodo o el error, sin secretos */
    detalle: string | null
}

export type EstadoConciliacion = 'en_curso' | 'completa' | 'con_fallos' | 'interrumpida'

export interface FilaConciliacionNodo {
    id: number
    empresa_id: number
    origen: 'programado' | 'manual'
    estado: EstadoConciliacion
    revisados: number
    iguales: number
    reenviados: number
    creados: number
    en_cola: number
    contrasena_en_nodo: number
    fallidos: number
    solo_en_nodo: number
    ejemplos: EjemploConciliacion[] | string
    lotes: number
    total: number | null
    lotes_total: number | null
    error: string | null
    usuario_id: number | null
    request_id: string | null
    iniciada_en: Date
    terminada_en: Date | null
    created_at: Date
    updated_at: Date
}

export interface VistaConciliacionNodo {
    id: number
    empresa_id: number
    origen: 'programado' | 'manual'
    /**
     * `en_curso` mientras recorre; `con_fallos`: Nodo no respondió o rechazó la lectura de algún
     * servicio; `interrumpida`: la corrida se cortó (los lotes ya hechos quedan hechos)
     */
    estado: EstadoConciliacion
    revisados: number
    iguales: number
    /** se volvió a encolar el estado completo (incluye los `creados`) */
    reenviados: number
    /** servicios con IPTV de antes de las credenciales de TV: se les crearon y se dieron de alta */
    creados: number
    /** tenían una llamada pendiente en la cola: la cola los pone al día */
    en_cola: number
    /** Nodo no los tiene y la contraseña la puso Nodo: no se reenvían (hace falta «Restablecer») */
    contrasena_en_nodo: number
    fallidos: number
    /** servicios eliminados en Argos que Nodo aún tiene: no se tocan */
    solo_en_nodo: number
    ejemplos: Array<EjemploConciliacion & Partial<ConNombres>>
    /** lotes ya aplicados (cada uno en su transacción) */
    lotes: number
    /**
     * servicios con IPTV que la corrida va a revisar (la barra de avance es `revisados / total`); se
     * fija al empezar a recorrer. null en las corridas anteriores a ◆5 o antes de contar
     */
    total: number | null
    /** lotes que va a aplicar (servicios más los eliminados que Nodo aún tiene); null igual que `total` */
    lotes_total: number | null
    /** por qué se interrumpió, sin secretos */
    error: string | null
    usuario_id: number | null
    iniciada_en: string
    terminada_en: string | null
}

export function vistaConciliacion(f: FilaConciliacionNodo): VistaConciliacionNodo {
    const ejemplos = typeof f.ejemplos === 'string' ? JSON.parse(f.ejemplos) : f.ejemplos
    return {
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        origen: f.origen,
        estado: f.estado,
        revisados: Number(f.revisados),
        iguales: Number(f.iguales),
        reenviados: Number(f.reenviados),
        creados: Number(f.creados),
        en_cola: Number(f.en_cola),
        contrasena_en_nodo: Number(f.contrasena_en_nodo),
        fallidos: Number(f.fallidos),
        solo_en_nodo: Number(f.solo_en_nodo),
        ejemplos: (ejemplos ?? []) as EjemploConciliacion[],
        lotes: Number(f.lotes),
        total: f.total === null || f.total === undefined ? null : Number(f.total),
        lotes_total: f.lotes_total === null || f.lotes_total === undefined ? null : Number(f.lotes_total),
        error: f.error ?? null,
        usuario_id: f.usuario_id === null ? null : Number(f.usuario_id),
        iniciada_en: new Date(f.iniciada_en).toISOString(),
        terminada_en: f.terminada_en ? new Date(f.terminada_en).toISOString() : null,
    }
}

/**
 * Las corridas con los nombres de sus ejemplos (◆2): código y nombre del servicio, cliente y plan, en
 * una consulta para toda la página.
 */
export async function conNombresConciliaciones(
    corridas: VistaConciliacionNodo[],
): Promise<VistaConciliacionNodo[]> {
    const todos = corridas.flatMap((c) => c.ejemplos)
    const conAmbos = await conNombres(todos.map((e) => ({ ...e, plan_id: null })))
    let i = 0
    return corridas.map((c) => ({
        ...c,
        ejemplos: c.ejemplos.map(() => {
            const ejemplo: EjemploConciliacion & ConNombres & { plan_id?: null } = { ...conAmbos[i++]! }
            delete ejemplo.plan_id
            return ejemplo
        }),
    }))
}

/** Plan con IPTV en SQL (igual que `conIptv`): tipo `iptv` o `mixto` con el componente `iptv`. */
export const SQL_PLAN_CON_IPTV = `(p.tipo_servicio = 'iptv' OR (p.tipo_servicio = 'mixto' AND 'iptv' = ANY(p.componentes)))`

/**
 * Servicios que se concilian en la empresa, en orden de id: los de plan con IPTV que no están
 * retirados, más los que tienen credenciales de TV (`core.servicios_iptv`) aunque estén retirados o
 * su plan ya no tenga IPTV (Nodo debe tenerlos en `baja`). Un retirado sin credenciales nunca llegó a
 * Nodo: no entra (no se le da de alta).
 */
export async function serviciosAConciliar(
    cliente: QueryClientContract,
    empresaId: number,
): Promise<Array<{ id: number; con_fila: boolean }>> {
    const filas = (await cliente
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .leftJoin('core.servicios_iptv as si', 'si.servicio_id', 's.id')
        .where('s.empresa_id', empresaId)
        .where((q) =>
            q
                .whereNotNull('si.servicio_id')
                .orWhere((r) => r.whereRaw(SQL_PLAN_CON_IPTV).whereNot('s.estado', 'retirado')),
        )
        .orderBy('s.id')
        .select('s.id', cliente.raw('(si.servicio_id IS NOT NULL) AS con_fila'))) as Array<{
        id: number | string
        con_fila: boolean
    }>
    return filas.map((f) => ({ id: Number(f.id), con_fila: Boolean(f.con_fila) }))
}

/**
 * Servicios que alguna vez llegaron al Nodo de la empresa (tienen llamadas en la cola) y ya no existen
 * en Argos (eliminados sin historial: salió un `DELETE`). Si Nodo aún los tiene, son «solo en Nodo»:
 * se cuentan y no se tocan.
 */
export async function serviciosEliminadosConNodo(
    cliente: QueryClientContract,
    empresaId: number,
): Promise<number[]> {
    const filas = (await cliente
        .from('integraciones.nodo_envios as e')
        .where('e.empresa_id', empresaId)
        .whereNotNull('e.servicio_id')
        .whereNotExists((q) => q.from('core.servicios as s').whereRaw('s.id = e.servicio_id'))
        .distinct('e.servicio_id')
        .orderBy('e.servicio_id')) as Array<{ servicio_id: number | string }>
    return filas.map((f) => Number(f.servicio_id))
}

/** El servicio tiene una llamada a Nodo pendiente: la cola lo pondrá al día. */
export async function tieneEnvioPendiente(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<boolean> {
    const fila = await cliente
        .from('integraciones.nodo_envios')
        .where({ servicio_id: servicioId, estado: 'pendiente' })
        .select('id')
        .first()
    return Boolean(fila)
}

const vacio = (v: unknown) => v === null || v === undefined || v === ''

/**
 * Campos en que Nodo difiere de lo que Argos espera. Solo se comparan los que Nodo devuelve (lo que no
 * trae no cuenta como diferencia). Con `baja` esperada solo importa el estado.
 */
export function diferenciasAbonado(esperado: AbonadoCalculado, enNodo: AbonadoLeidoNodo): string[] {
    const estado = esperado.con_iptv ? esperado.estado : 'baja'
    const mora = estado === 'baja' ? false : esperado.aviso_mora
    const diferencias: string[] = []
    if (enNodo.estado !== undefined && enNodo.estado !== estado) diferencias.push('estado')
    if (estado === 'baja') return diferencias
    if (enNodo.aviso_mora !== undefined && Boolean(enNodo.aviso_mora) !== mora) {
        diferencias.push('aviso_mora')
    }
    if (
        enNodo.plan_id !== undefined &&
        enNodo.plan_id !== null &&
        Number(enNodo.plan_id) !== esperado.datos.plan_id
    ) {
        diferencias.push('plan_id')
    }
    if (typeof enNodo.nombre === 'string' && enNodo.nombre !== esperado.datos.nombre) {
        diferencias.push('nombre')
    }
    const contacto = enNodo.contacto
    if (contacto && typeof contacto === 'object' && !Array.isArray(contacto)) {
        const c = contacto as Record<string, unknown>
        const esperadoContacto = esperado.datos.contacto as Record<string, string | null>
        const distinto = Object.keys(esperadoContacto).some(
            (k) => k in c && !(vacio(c[k]) && vacio(esperadoContacto[k])) && c[k] !== esperadoContacto[k],
        )
        if (distinto) diferencias.push('contacto')
    }
    if (enNodo.zona !== undefined) {
        const zona = enNodo.zona as { id?: unknown } | null
        const idNodo = zona && typeof zona === 'object' && 'id' in zona ? Number(zona.id) : null
        if (idNodo !== (esperado.datos.zona?.id ?? null)) diferencias.push('zona')
    }
    return diferencias
}

/** Texto corto de un error de lectura a Nodo, sin secretos. */
export function detalleError(error: unknown): string {
    if (error instanceof NodoRechazo) return `${error.codigoNodo ?? `HTTP ${error.statusNodo}`}`
    if (error instanceof NodoNoDisponible) return `nodo_no_disponible: ${error.message}`.slice(0, 300)
    if (error instanceof Problema) return error.message.slice(0, 300)
    return mensajeErrorSeguro(error).slice(0, 300)
}

/** Conexión de Postgres sacada del pool para un lock de sesión. */
interface ConexionPg {
    query(texto: string, valores: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>
}

/**
 * Corre `trabajo` con el advisory lock **de sesión** `(4115, hashtext(nombre))` tomado sin esperar en una
 * conexión propia (fuera del pool de las transacciones): dura todo el recorrido aunque cada lote abra
 * y cierre su transacción. Si otra instancia lo tiene, devuelve `{ tomado: false }` sin correr nada. Si
 * el proceso muere, Postgres suelta el lock al cerrarse la conexión.
 */
export async function conLockSesion<T>(
    nombre: string,
    trabajo: () => Promise<T>,
): Promise<{ tomado: true; valor: T } | { tomado: false }> {
    const knex = db.connection().getWriteClient()
    const cliente = knex.client as unknown as {
        acquireConnection(): Promise<ConexionPg>
        releaseConnection(conexion: ConexionPg): Promise<void>
    }
    const conexion = await cliente.acquireConnection()
    try {
        const { rows } = await conexion.query('SELECT pg_try_advisory_lock($1, hashtext($2)) AS ok', [
            LOCK_CONCILIAR_NODO,
            nombre,
        ])
        if (!rows[0]?.ok) return { tomado: false }
        try {
            return { tomado: true, valor: await trabajo() }
        } finally {
            await conexion
                .query('SELECT pg_advisory_unlock($1, hashtext($2))', [LOCK_CONCILIAR_NODO, nombre])
                .catch((error) => logger.warn({ err: error, nombre }, 'nodo: no se pudo soltar el lock'))
        }
    } finally {
        await cliente.releaseConnection(conexion)
    }
}

/** Empresas con el conector encendido y completo, en orden de id. */
export async function empresasConConector(cliente: QueryClientContract = db.connection()): Promise<number[]> {
    const filas = (await cliente
        .from(TABLA_CONECTOR_NODO)
        .where('activo', true)
        .whereNotNull('url_base')
        .whereNotNull('token_cifrado')
        .whereNotNull('secreto_salida_cifrado')
        .orderBy('empresa_id')
        .select('empresa_id')) as Array<{ empresa_id: number | string }>
    return filas.map((f) => Number(f.empresa_id))
}

/** Lectura de un servicio en Nodo (fuera de toda transacción). */
export type LecturaNodo =
    | { servicio_id: number; ok: true; abonado: AbonadoLeidoNodo | null }
    | { servicio_id: number; ok: false; detalle: string }

/** Lecturas a Nodo en paralelo (cada GET tiene su propio tiempo límite de 10 s). */
const LECTURAS_A_LA_VEZ = 8

/** Lee en Nodo los servicios de la lista, 8 a la vez, sin transacción abierta. */
export async function leerEnNodo(empresaId: number, ids: number[]): Promise<LecturaNodo[]> {
    const lecturas: LecturaNodo[] = []
    for (let i = 0; i < ids.length; i += LECTURAS_A_LA_VEZ) {
        const tanda = ids.slice(i, i + LECTURAS_A_LA_VEZ)
        lecturas.push(
            ...(await Promise.all(
                tanda.map(async (id): Promise<LecturaNodo> => {
                    try {
                        return { servicio_id: id, ok: true, abonado: await leerAbonadoNodo(empresaId, id) }
                    } catch (error) {
                        return { servicio_id: id, ok: false, detalle: detalleError(error) }
                    }
                }),
            )),
        )
    }
    return lecturas
}

/** Servicios de la lista con una llamada a Nodo pendiente (no se leen: la cola los pone al día). */
async function conEnvioPendiente(ids: number[]): Promise<Set<number>> {
    if (ids.length === 0) return new Set()
    const filas = (await db
        .from('integraciones.nodo_envios')
        .whereIn('servicio_id', ids)
        .where('estado', 'pendiente')
        .distinct('servicio_id')) as Array<{ servicio_id: number | string }>
    return new Set(filas.map((f) => Number(f.servicio_id)))
}

export interface EntradaConciliarEmpresa {
    empresa_id: number
    origen: 'programado' | 'manual'
    /** la llama el cron: sin conector o con otra corrida en curso no corre (null) en vez de fallar */
    programada?: boolean
}

/**
 * Concilia una empresa por lotes (`NODO_CONCILIAR_LOTE`, 100 por defecto). Lock de sesión por empresa:
 * con otra corrida en curso, 409 `conciliacion_en_curso` (o null si la llama el cron). Conector
 * apagado: 503 `nodo_no_configurado` (o null). Crea la corrida `en_curso`; por lote lee en Nodo sin
 * transacción y llama a la acción `ConciliarNodo`, que en una transacción corta compara, encola y suma
 * los contadores. Al final la deja `completa` o `con_fallos`; si algo se corta, `interrumpida` con
 * los lotes ya hechos.
 */
export async function conciliarEmpresaNodo(
    entrada: EntradaConciliarEmpresa,
    ctx: ContextoAccion,
): Promise<VistaConciliacionNodo | null> {
    const { default: ConciliarNodo } = await import('#integraciones/nodo/actions/conciliar_nodo')
    const empresaId = entrada.empresa_id
    const r = await conLockSesion(`empresa:${empresaId}`, async () => {
        if (!conectorListo(await configNodo(empresaId))) {
            if (entrada.programada) return null
            throw new NodoNoConfigurado()
        }
        const [corrida] = (await db
            .table(TABLA_CONCILIACIONES_NODO)
            .insert({
                empresa_id: empresaId,
                origen: entrada.origen,
                estado: 'en_curso',
                usuario_id: usuarioDelActor(ctx.actor),
                request_id: ctx.requestId,
            })
            .returning('id')) as Array<{ id: number | string }>
        const conciliacionId = Number(corrida!.id)
        try {
            const tamano = tamanoLoteConciliacion()
            const servicios = await serviciosAConciliar(db.connection(), empresaId)
            // ◆5: la barra de avance de «Conciliar ahora» (revisados / total)
            await db
                .from(TABLA_CONCILIACIONES_NODO)
                .where('id', conciliacionId)
                .update({
                    total: servicios.length,
                    lotes_total: Math.ceil(servicios.length / tamano),
                    updated_at: db.knexRawQuery('now()'),
                })
            for (let i = 0; i < servicios.length; i += tamano) {
                const lote = servicios.slice(i, i + tamano)
                const pendientes = await conEnvioPendiente(lote.map((s) => s.id))
                const porLeer = lote.filter((s) => s.con_fila && !pendientes.has(s.id)).map((s) => s.id)
                const lecturas = await leerEnNodo(empresaId, porLeer)
                await new ConciliarNodo().execute(
                    {
                        conciliacion_id: conciliacionId,
                        empresa_id: empresaId,
                        servicios: lote.map((s) => s.id),
                        lecturas,
                        eliminados: [],
                    },
                    ctx,
                )
            }
            const eliminados = await serviciosEliminadosConNodo(db.connection(), empresaId)
            if (eliminados.length > 0) {
                await db
                    .from(TABLA_CONCILIACIONES_NODO)
                    .where('id', conciliacionId)
                    .update({
                        lotes_total: db.knexRawQuery('lotes_total + ?', [
                            Math.ceil(eliminados.length / tamano),
                        ]),
                        updated_at: db.knexRawQuery('now()'),
                    })
            }
            for (let i = 0; i < eliminados.length; i += tamano) {
                const lecturas = await leerEnNodo(empresaId, eliminados.slice(i, i + tamano))
                await new ConciliarNodo().execute(
                    {
                        conciliacion_id: conciliacionId,
                        empresa_id: empresaId,
                        servicios: [],
                        lecturas: [],
                        eliminados: lecturas,
                    },
                    ctx,
                )
            }
            await db
                .from(TABLA_CONCILIACIONES_NODO)
                .where('id', conciliacionId)
                .update({
                    estado: db.knexRawQuery(`CASE WHEN fallidos > 0 THEN 'con_fallos' ELSE 'completa' END`),
                    terminada_en: db.knexRawQuery('now()'),
                    updated_at: db.knexRawQuery('now()'),
                })
        } catch (error) {
            await db
                .from(TABLA_CONCILIACIONES_NODO)
                .where('id', conciliacionId)
                .update({
                    estado: 'interrumpida',
                    error: detalleError(error),
                    terminada_en: db.knexRawQuery('now()'),
                    updated_at: db.knexRawQuery('now()'),
                })
                .catch((e) => logger.error({ err: e }, 'nodo: no se pudo cerrar la conciliación'))
            throw error
        }
        const fila = (await db
            .from(TABLA_CONCILIACIONES_NODO)
            .where('id', conciliacionId)
            .first()) as FilaConciliacionNodo
        const [vista] = await conNombresConciliaciones([vistaConciliacion(fila)])
        return vista!
    })
    if (!r.tomado) {
        if (entrada.programada) return null
        throw new Conflicto(
            'Ya hay una conciliación con Nodo en curso para esta empresa',
            'conciliacion_en_curso',
            'Conciliación en curso',
        )
    }
    return r.valor
}

/**
 * Cron nocturno (`nodo.conciliar`, cola `nodo`): una corrida por empresa con el conector encendido.
 * Lock de sesión de toda la vuelta (regla 14): si otra instancia la corre, `{ omitido: true }`. Cada
 * empresa corre además con su propio lock, por si alguien pulsó «Conciliar ahora». Un error en una
 * empresa no detiene a las demás.
 */
export async function conciliarNodoProgramado(
    datos: { origen?: 'programado' | 'manual'; request_id?: string | null } = {},
): Promise<{
    omitido: boolean
    resultado?: Array<VistaConciliacionNodo | { empresa_id: number; error: string }>
}> {
    const r = await conLockSesion(LOCK_CRON_CONCILIAR_NODO, async () => {
        const resultado: Array<VistaConciliacionNodo | { empresa_id: number; error: string }> = []
        for (const empresaId of await empresasConConector()) {
            try {
                const corrida = await conciliarEmpresaNodo(
                    { empresa_id: empresaId, origen: datos.origen ?? 'programado', programada: true },
                    contextoSistema('cron', datos.request_id ?? `nodo-conciliar-${Date.now()}-${empresaId}`),
                )
                if (corrida) resultado.push(corrida)
            } catch (error) {
                logger.warn(
                    { err: error, empresa_id: empresaId },
                    'nodo: la conciliación de una empresa falló',
                )
                resultado.push({ empresa_id: empresaId, error: detalleError(error) })
            }
        }
        return resultado
    })
    return r.tomado ? { omitido: false, resultado: r.valor } : { omitido: true }
}
