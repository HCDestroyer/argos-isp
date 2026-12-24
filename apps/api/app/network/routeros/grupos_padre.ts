import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { refrescarAaaAlConfirmar } from '#core/aaa'
import type { Transaccion } from '#shared/domain_action'
import {
    conNivelPlan,
    familia,
    nombrePadreGrupo,
    nombrePadrePlan,
    type Estrategia,
} from '#network/estrategia_velocidad'
import { targetsColaServicio, type ServicioRed } from '#network/routeros/estado_deseado'
import { targetsServicio } from '#network/routeros/consultas'
import { MAX_ELEMENTOS_TARGET } from '#network/routeros/target'
import { targetPadre, type SesionHija } from '#network/routeros/velocidad_router'

/**
 * Padre del plan partido en grupos (`contratos/control-velocidad.md` §14.3, decisión del PM del 24 dic
 * 2026). RouterOS 7 no acepta más de 128 elementos en el `target` de una cola simple; un plan con muchos
 * clientes cuyas direcciones no se agrupan en CIDR no podía tener su padre `argosisp-plan-<id>`. Ahora el
 * padre se parte en `argosisp-plan-<id>-g1` … `-gG`, cada uno con su parte de la velocidad del plan.
 *
 * Solo en la familia de colas simples con nivel de plan (`por_plan` con reuso > 1, o `jerarquico`): los
 * miembros son los servicios que cuelgan del padre del plan (`cuelgaDelPadrePlan`).
 *
 * - **Cuándo se parte:** si el `target` de un solo padre (calculado con Postgres: colas de los servicios y
 *   direcciones de las sesiones abiertas, `targetPadre`) pasaría de 128 elementos.
 * - **Cuándo se vuelve a juntar:** con grupos, si ese `target` cabe en `TOPE_GRUPO` (120). El margen entre
 *   120 y 128 evita partir y juntar con cada alta y baja.
 * - **Peso** de un servicio (`pesoServicio`): elementos que aporta en el peor caso. Una sesión PPPoE
 *   (cola dinámica) cuenta 1 (como mucho su interfaz `<pppoe-usuario>` en el `target`); una cola estática
 *   (`cola_simple`, `pcq_plan`) cuenta los elementos de su `target` (mínimo 1, también sin IP ni sesión,
 *   para reservarle lugar). La suma por grupo no pasa de `TOPE_GRUPO` al asignar, así que cada grupo
 *   cabe en 128 con cualquiera de las formas de `targetPadre`.
 * - **Asignación estable** (`planearGrupos`): al partir, los miembros se ordenan por su IPv4 (direcciones
 *   vecinas en el mismo grupo se agregan mejor) y se llenan G = ceil(peso total / 120) grupos parejos. Después
 *   cada servicio conserva su grupo: un alta va al grupo con menos peso que tenga lugar (o a uno nuevo),
 *   una baja solo libera su lugar. Un grupo que pasa de 128 porque sus servicios crecieron (una IP o un
 *   prefijo más) suelta a los últimos asignados hasta volver a 120.
 * - Se guarda en `network.grupos_padre` dentro del lock del router (`LOCK_ROUTEROS`), lo hacen
 *   `routeros.reconciliar` y `routeros.aplicar_servicio` antes de calcular el estado deseado. Los servicios
 *   PPPoE que cambian de grupo reescriben su `aaa:user:*` al confirmar (`Mikrotik-Group = plan-<id>-g<k>`).
 */

/** Peso máximo de un grupo al asignar (margen hasta los 128 de RouterOS). */
export const TOPE_GRUPO = 120

const SIN_RED = new Set(['retirado', 'pendiente_instalacion'])

/** Estrategia con la que está limitado hoy (la de su sesión PPPoE, si conectó antes de un cambio). */
function vigente(s: ServicioRed): Estrategia {
    return s.tipo_conexion === 'pppoe' && s.estrategia_sesion ? s.estrategia_sesion : s.estrategia
}

function conPadrePlan(e: Estrategia, reuso: number): boolean {
    return familia(e.aplicacion) === 'simple' && conNivelPlan(e, reuso)
}

/** ¿El servicio cuelga (o colgará al reconectar) del padre de su plan? */
export function cuelgaDelPadrePlan(s: ServicioRed): boolean {
    if (SIN_RED.has(s.estado)) return false
    return conPadrePlan(s.estrategia, s.velocidad.reuso) || conPadrePlan(vigente(s), s.velocidad.reuso)
}

/** Elementos del `target` del padre que el servicio aporta en el peor caso (ver el módulo). */
export function pesoServicio(s: ServicioRed): number {
    const e = s.estrategia
    if (e.aplicacion === 'cola_simple') return Math.max(1, targetsColaServicio(s).length)
    if (e.aplicacion === 'pcq_plan') return Math.max(1, targetsServicio(s).length)
    return 1
}

/** Lo que el servicio pone hoy bajo el padre: elementos fijos (colas estáticas) o su sesión PPPoE. */
function aporte(s: ServicioRed): { fijos: string[]; sesion: SesionHija | null } {
    if (s.estado !== 'activo' && s.estado !== 'limitado') return { fijos: [], sesion: null }
    const e = vigente(s)
    if (e.aplicacion === 'cola_simple') return { fijos: targetsColaServicio(s), sesion: null }
    if (e.aplicacion === 'pcq_plan') return { fijos: targetsServicio(s), sesion: null }
    if (s.tipo_conexion !== 'pppoe' || !s.sesion || !s.user_ppp) return { fijos: [], sesion: null }
    const v4 = s.sesion.ipv4 ? [`${s.sesion.ipv4}/32`] : []
    const v6 = [s.sesion.enlace, s.sesion.delegado].filter((t): t is string => t !== null)
    return {
        fijos: [],
        sesion: {
            interfaces: [`<pppoe-${s.user_ppp}>`],
            v4,
            v6,
            sin_direcciones: v4.length === 0 && v6.length === 0,
        },
    }
}

/** Elementos del `target` de un solo padre con estos miembros (forma que elegiría `targetPadre`). */
export function elementosPadreUnico(miembros: readonly ServicioRed[]): number {
    const fijos: string[] = []
    const sesiones: SesionHija[] = []
    for (const s of miembros) {
        const a = aporte(s)
        fijos.push(...a.fijos)
        if (a.sesion) sesiones.push(a.sesion)
    }
    return targetPadre(fijos, sesiones).length
}

/** IPv4 como número para ordenar (la de la sesión o la fija); sin IPv4, al final. */
function ordenIpv4(s: ServicioRed): number {
    const ip = s.sesion?.ipv4 ?? s.ipv4
    if (!ip) return Number.MAX_SAFE_INTEGER
    const partes = ip.split('.').map(Number)
    if (partes.length !== 4 || partes.some((p) => !Number.isInteger(p))) return Number.MAX_SAFE_INTEGER
    return partes.reduce((t, p) => t * 256 + p, 0)
}

export interface MiembroGrupo {
    servicio_id: number
    peso: number
    /** Para el reparto inicial: direcciones vecinas juntas (`ordenIpv4`), luego por id */
    orden: number
}

/**
 * Asignación de grupos de un plan en un router (pura). `actuales`: el grupo guardado de cada servicio
 * (vacío = un solo padre). `elementos`: el `target` de un solo padre (`elementosPadreUnico`). Devuelve
 * `servicio_id → grupo`, o null para un solo padre. Ver el comentario del módulo.
 */
export function planearGrupos(
    miembros: readonly MiembroGrupo[],
    actuales: ReadonlyMap<number, number>,
    elementos: number,
): Map<number, number> | null {
    const vigentes = new Set(miembros.map((m) => m.servicio_id))
    const conGrupo = [...actuales].filter(([id]) => vigentes.has(id))
    if (conGrupo.length === 0) {
        if (elementos <= MAX_ELEMENTOS_TARGET) return null
        // Reparto inicial: G grupos parejos, llenados en orden de IPv4.
        const total = miembros.reduce((t, m) => t + m.peso, 0)
        const g = Math.max(2, Math.ceil(total / TOPE_GRUPO))
        const cuota = Math.ceil(total / g)
        const salida = new Map<number, number>()
        let grupo = 1
        let carga = 0
        for (const m of [...miembros].sort((a, b) => a.orden - b.orden || a.servicio_id - b.servicio_id)) {
            if (carga > 0 && carga + m.peso > cuota && grupo < g) {
                grupo++
                carga = 0
            }
            // Un peso que no entra en el último grupo abre otro (nunca pasa de TOPE_GRUPO).
            if (carga > 0 && carga + m.peso > TOPE_GRUPO) {
                grupo++
                carga = 0
            }
            salida.set(m.servicio_id, grupo)
            carga += m.peso
        }
        return salida
    }
    if (elementos <= TOPE_GRUPO) return null
    const peso = new Map(miembros.map((m) => [m.servicio_id, m.peso]))
    const salida = new Map<number, number>(conGrupo)
    const cargas = new Map<number, number>()
    for (const [id, g] of salida) cargas.set(g, (cargas.get(g) ?? 0) + peso.get(id)!)
    // Un grupo que creció por encima de 128 suelta a los últimos asignados (id mayor) hasta 120.
    for (const [g, c] of [...cargas]) {
        if (c <= MAX_ELEMENTOS_TARGET) continue
        let carga = c
        const delGrupo = [...salida].filter(([, x]) => x === g).map(([id]) => id)
        for (const id of delGrupo.sort((a, b) => b - a)) {
            if (carga <= TOPE_GRUPO) break
            salida.delete(id)
            carga -= peso.get(id)!
        }
        cargas.set(g, carga)
    }
    // Altas: al grupo con menos peso que tenga lugar; si ninguno, a uno nuevo (el menor número libre).
    const nuevos = miembros
        .filter((m) => !salida.has(m.servicio_id))
        .sort((a, b) => a.orden - b.orden || a.servicio_id - b.servicio_id)
    for (const m of nuevos) {
        let elegido: number | null = null
        for (const [g, c] of [...cargas].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
            if (c + m.peso <= TOPE_GRUPO) {
                elegido = g
                break
            }
        }
        if (elegido === null) {
            elegido = 1
            while (cargas.has(elegido)) elegido++
            cargas.set(elegido, 0)
        }
        salida.set(m.servicio_id, elegido)
        cargas.set(elegido, cargas.get(elegido)! + m.peso)
    }
    return salida
}

export interface CambioGrupo {
    servicio_id: number
    plan_id: number
    /** Grupo anterior (null = un solo padre) */
    de: number | null
    /** Grupo nuevo (null = un solo padre) */
    a: number | null
}

export interface PlanPartido {
    plan_id: number
    grupos: number[]
    /** Elementos que tendría el `target` de un solo padre */
    elementos: number
}

export interface ResultadoGrupos {
    cambios: CambioGrupo[]
    /** Planes con el padre partido después de sincronizar */
    partidos: PlanPartido[]
    avisos: string[]
}

interface FilaGrupo {
    servicio_id: number
    router_id: number
    plan_id: number
    grupo: number
    peso: number
}

/**
 * Asignación de grupos de todos los planes de un router (pura): con los servicios vigentes y lo guardado
 * (`actuales`: grupo de cada servicio en ese router y plan), qué grupo debe tener cada uno.
 */
export function asignarGruposRouter(
    servicios: readonly ServicioRed[],
    actuales: ReadonlyMap<number, number>,
): { grupos: Map<number, { plan_id: number; grupo: number; peso: number }>; partidos: PlanPartido[] } {
    const porPlan = new Map<number, ServicioRed[]>()
    for (const s of servicios) {
        if (!cuelgaDelPadrePlan(s)) continue
        const lista = porPlan.get(s.plan_id) ?? []
        lista.push(s)
        porPlan.set(s.plan_id, lista)
    }
    const grupos = new Map<number, { plan_id: number; grupo: number; peso: number }>()
    const partidos: PlanPartido[] = []
    for (const [planId, miembros] of [...porPlan].sort((a, b) => a[0] - b[0])) {
        const elementos = elementosPadreUnico(miembros)
        const datos = miembros.map((s) => ({
            servicio_id: s.servicio_id,
            peso: pesoServicio(s),
            orden: ordenIpv4(s),
        }))
        const plan = planearGrupos(datos, actuales, elementos)
        if (!plan) continue
        const peso = new Map(datos.map((m) => [m.servicio_id, m.peso]))
        for (const [id, grupo] of plan) grupos.set(id, { plan_id: planId, grupo, peso: peso.get(id)! })
        partidos.push({
            plan_id: planId,
            grupos: [...new Set(plan.values())].sort((a, b) => a - b),
            elementos,
        })
    }
    return { grupos, partidos }
}

/** Grupo guardado de cada servicio de la lista, solo si vale para su router y plan actuales. */
async function leerActuales(
    routerId: number,
    servicios: readonly ServicioRed[],
    cliente: QueryClientContract,
): Promise<FilaGrupo[]> {
    const ids = servicios.map((s) => s.servicio_id)
    const filas = (await cliente
        .from('network.grupos_padre')
        .where((q) => {
            q.where('router_id', routerId)
            if (ids.length > 0) q.orWhereIn('servicio_id', ids)
        })
        .select('servicio_id', 'router_id', 'plan_id', 'grupo', 'peso')) as FilaGrupo[]
    return filas.map((f) => ({
        servicio_id: Number(f.servicio_id),
        router_id: Number(f.router_id),
        plan_id: Number(f.plan_id),
        grupo: Number(f.grupo),
        peso: Number(f.peso),
    }))
}

/** `argosisp-plan-<id>-g1…gG` para los avisos. */
function nombresGrupos(planId: number, grupos: number[]): string {
    if (grupos.length === 0) return nombrePadrePlan(planId)
    if (grupos.length === 1) return nombrePadreGrupo(planId, grupos[0]!)
    return `${nombrePadreGrupo(planId, grupos[0]!)} … ${nombrePadreGrupo(planId, grupos.at(-1)!)}`
}

/** Aviso legible de un plan partido (reconciliación y vista previa). */
export function mensajePlanPartido(p: PlanPartido): string {
    return (
        `plan ${p.plan_id}: un solo padre tendría ${p.elementos} elementos en el target y RouterOS acepta hasta ` +
        `${MAX_ELEMENTOS_TARGET}; el padre se parte en ${p.grupos.length} grupos (${nombresGrupos(p.plan_id, p.grupos)}) ` +
        `de hasta ${TOPE_GRUPO} elementos, cada uno con su parte de la velocidad del plan. Las sesiones PPPoE ya ` +
        'conectadas pasan a su grupo al reconectar (nadie se desconecta por esto)'
    )
}

/**
 * Sincroniza `network.grupos_padre` de un router con sus servicios vigentes (los de
 * `serviciosVigentesDeRouter`) y deja `grupo_padre` en cada `ServicioRed` de la lista. Debe correr dentro
 * del lock del router. Los PPPoE que cambian de grupo reescriben su `aaa:user:*` al confirmar.
 */
export async function sincronizarGruposPadre(
    t: Transaccion,
    routerId: number,
    servicios: ServicioRed[],
): Promise<ResultadoGrupos> {
    const filas = await leerActuales(routerId, servicios, t.trx)
    const porServicio = new Map(servicios.map((s) => [s.servicio_id, s]))
    // Un grupo guardado vale solo para el router y plan actuales del servicio.
    const actuales = new Map<number, number>()
    for (const f of filas) {
        const s = porServicio.get(f.servicio_id)
        if (s && f.router_id === routerId && f.plan_id === s.plan_id) actuales.set(f.servicio_id, f.grupo)
    }
    const { grupos, partidos } = asignarGruposRouter(servicios, actuales)
    const cambios: CambioGrupo[] = []
    for (const s of servicios) {
        const de = actuales.get(s.servicio_id) ?? null
        const a = grupos.get(s.servicio_id)?.grupo ?? null
        if (de !== a) cambios.push({ servicio_id: s.servicio_id, plan_id: s.plan_id, de, a })
        s.grupo_padre = a
    }
    // Filas que sobran: de servicios de este router sin grupo, o que ya no son de este router o plan.
    const borrar = filas
        .filter((f) => {
            const deseado = grupos.get(f.servicio_id)
            if (deseado) return false
            return f.router_id === routerId || porServicio.has(f.servicio_id)
        })
        .map((f) => f.servicio_id)
    if (borrar.length > 0) await t.trx.from('network.grupos_padre').whereIn('servicio_id', borrar).delete()
    const guardadas = new Map(filas.map((f) => [f.servicio_id, f]))
    const escribir = [...grupos]
        .filter(([id, g]) => {
            const f = guardadas.get(id)
            return (
                !f ||
                f.router_id !== routerId ||
                f.plan_id !== g.plan_id ||
                f.grupo !== g.grupo ||
                f.peso !== g.peso
            )
        })
        .map(([id, g]) => ({
            servicio_id: id,
            router_id: routerId,
            plan_id: g.plan_id,
            grupo: g.grupo,
            peso: g.peso,
        }))
    for (let i = 0; i < escribir.length; i += 500) {
        await t.trx
            .insertQuery()
            .table('network.grupos_padre')
            .multiInsert(escribir.slice(i, i + 500).map((f) => ({ ...f, asignado_en: new Date() })))
            .knexQuery.onConflict('servicio_id')
            .merge(['router_id', 'plan_id', 'grupo', 'peso', 'asignado_en'])
    }
    // `aaa:user:*` de los PPPoE que cambian de grupo: el `Mikrotik-Group` de su próxima conexión.
    const aaa = cambios.filter((c) => porServicio.get(c.servicio_id)?.tipo_conexion === 'pppoe')
    if (aaa.length > 0) refrescarAaaAlConfirmar(t, ...aaa.map((c) => ({ servicioId: c.servicio_id })))
    const avisos: string[] = []
    const antes = new Set([...actuales].map(([id]) => porServicio.get(id)!.plan_id))
    for (const p of partidos) avisos.push(mensajePlanPartido(p))
    for (const planId of antes) {
        if (!partidos.some((p) => p.plan_id === planId)) {
            avisos.push(
                `plan ${planId}: el padre vuelve a ser uno solo (${nombrePadrePlan(planId)}); los grupos se borran ` +
                    'cuando no les cuelga ninguna sesión',
            )
        }
    }
    return { cambios, partidos, avisos }
}

/** Planes partidos de un router según lo guardado (para la vista previa, sin escribir). */
export async function gruposGuardados(
    routerId: number,
    cliente: QueryClientContract,
): Promise<Map<number, number>> {
    const filas = (await cliente
        .from('network.grupos_padre')
        .where('router_id', routerId)
        .select('servicio_id', 'grupo')) as Array<{ servicio_id: number; grupo: number }>
    return new Map(filas.map((f) => [Number(f.servicio_id), Number(f.grupo)]))
}
