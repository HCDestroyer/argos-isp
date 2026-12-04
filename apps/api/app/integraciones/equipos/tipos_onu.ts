import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { ConfigSmartOlt } from '#integraciones/equipos/configuracion'
import * as smartolt from '#integraciones/equipos/smartolt'
import { Problema, type ProblemaJson } from '#shared/errores'
import { paginar } from '#shared/paginacion'

/**
 * Tipos de ONU de cada cuenta de SmartOLT y lo que puede cada modelo (PM, 3 dic 2026; contrato
 * equipos-olt-acs §10.10).
 *
 * - Se leen con `get_onu_types` (una llamada) al probar la cuenta y a pedido
 *   (`smartolt.sincronizar_tipos_onu`); nunca por sondeo. Se guardan en `integraciones.smartolt_tipos_onu`.
 * - El tipo de la ONU de un servicio es su `onu_type_name` en SmartOLT (`equipos_servicio.smartolt_onu_tipo`,
 *   o el modelo guardado); se liga al catálogo de **su** cuenta por nombre (sin mayúsculas).
 * - Lo que la especificación no da se deduce y queda marcado: `generica` (el nombre dice «generic»),
 *   `tr069` y `pppoe` (tipo con ruteo, `Bridging/Routing`, y no genérico).
 * - Tipo desconocido (sin catálogo o sin ese nombre): todas las capacidades en `null` y Argos no bloquea
 *   nada (queda el respaldo reactivo de SmartOLT, como `catv_no_soportado`).
 */

export const TABLA_TIPOS_ONU = 'integraciones.smartolt_tipos_onu'

/** Sin confirmar en la API: SmartOLT no marca los tipos genéricos; se reconocen por el nombre. */
export function esGenerica(nombre: string): boolean {
    return /generic|gen[eé]rica?/i.test(nombre)
}

export interface CapacidadesOnu {
    /** el tipo está en el catálogo de su cuenta */
    conocido: boolean
    modelo: string | null
    generica: boolean | null
    catv: boolean | null
    wifi: boolean | null
    /** TR-069 integrado (Wi-Fi, clave web, PPPoE por TR-069): deducido, ruteo y no genérico */
    tr069: boolean | null
    /** WAN PPPoE en la ONU: deducido, igual que `tr069` */
    pppoe: boolean | null
    voip: boolean | null
    puertos_ethernet: number | null
    ssids_wifi: number | null
    puertos_voip: number | null
    /** `Bridging` o `Bridging/Routing` */
    capacidad: string | null
}

interface FilaTipo {
    nombre: string
    capacidad: string | null
    puertos_ethernet: number
    ssids_wifi: number
    puertos_voip: number
    catv: boolean
    generica: boolean
    wifi_radios?: number | null
}

export function capacidadesDeTipo(fila: FilaTipo | null, modelo: string | null): CapacidadesOnu {
    if (!fila) {
        return {
            conocido: false,
            modelo,
            generica: modelo ? esGenerica(modelo) || null : null,
            catv: null,
            wifi: null,
            tr069: null,
            pppoe: null,
            voip: null,
            puertos_ethernet: null,
            ssids_wifi: null,
            puertos_voip: null,
            capacidad: null,
        }
    }
    const rutea = /routing/i.test(fila.capacidad ?? '')
    return {
        conocido: true,
        modelo: fila.nombre,
        generica: fila.generica,
        catv: fila.catv,
        wifi: fila.ssids_wifi > 0 && !fila.generica,
        tr069: rutea && !fila.generica,
        pppoe: rutea && !fila.generica,
        voip: fila.puertos_voip > 0,
        puertos_ethernet: fila.puertos_ethernet,
        ssids_wifi: fila.ssids_wifi,
        puertos_voip: fila.puertos_voip,
        capacidad: fila.capacidad,
    }
}

/** La fila del catálogo del modelo `nombre` en la cuenta `instanciaId` (null si no se sabe). */
async function filaDeModelo(
    instanciaId: number | null,
    nombre: string,
    cliente: QueryClientContract,
): Promise<FilaTipo | null> {
    const q = cliente.from(TABLA_TIPOS_ONU).whereRaw('lower(nombre) = lower(?)', [nombre.trim()])
    if (instanciaId !== null) q.where('instancia_id', instanciaId)
    const filas = (await q.orderBy('presente', 'desc').select('*')) as FilaTipo[]
    // sin instancia (al aceptar, antes de saberla): solo si todas las cuentas dicen lo mismo
    const iguales = filas.every(
        (f) =>
            JSON.stringify(capacidadesDeTipo(f, null)) === JSON.stringify(capacidadesDeTipo(filas[0]!, null)),
    )
    return filas.length > 0 && iguales ? filas[0]! : null
}

/** Lo que puede el modelo `nombre` en la cuenta `instanciaId` (desconocido: todo en null). */
export async function capacidadesDeModelo(
    instanciaId: number | null,
    nombre: string | null,
    cliente: QueryClientContract = db.connection(),
): Promise<CapacidadesOnu> {
    if (!nombre) return capacidadesDeTipo(null, null)
    return capacidadesDeTipo(await filaDeModelo(instanciaId, nombre, cliente), nombre.trim())
}

/**
 * Capacidades de la tira de la tarjeta «Equipo» (tableros `Pend1203Equipo`, PM 3 dic 2026, Q7). `null`
 * = no se sabe (modelo desconocido o genérico: nunca un Wi-Fi inventado); `bandas` vacía = no se sabe
 * o sin Wi-Fi.
 */
export interface CapacidadesTarjeta {
    wifi: boolean | null
    bandas: Array<'2.4' | '5'>
    puertos_lan: number | null
    catv: boolean | null
    telefono: boolean | null
}

export interface EquipoDelCatalogo {
    capacidades: CapacidadesOnu
    tarjeta: CapacidadesTarjeta
}

/** Bandas de un tipo por su distribución en SmartOLT (`wifi_radios`: 1 = 2.4 GHz, 2 = doble banda). */
export function bandasDeRadios(radios: number | null | undefined): Array<'2.4' | '5'> {
    if (radios === null || radios === undefined || radios < 1) return []
    return radios >= 2 ? ['2.4', '5'] : ['2.4']
}

/**
 * Lo que la tarjeta «Equipo» dice del modelo de la ONU del servicio: del catálogo de su cuenta
 * (`get_onu_types`). Una genérica o un modelo que la cuenta no conoce: todo `null` (Q7).
 */
export async function equipoDelCatalogo(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<EquipoDelCatalogo> {
    const capacidades = await capacidadesDelServicio(servicioId, cliente)
    const nada: CapacidadesTarjeta = { wifi: null, bandas: [], puertos_lan: null, catv: null, telefono: null }
    if (!capacidades.conocido || capacidades.generica !== false || !capacidades.modelo) {
        return { capacidades, tarjeta: nada }
    }
    const fila = (await cliente
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicioId)
        .select('smartolt_instancia_id')
        .first()) as { smartolt_instancia_id: number | null } | null
    const tipo = await filaDeModelo(
        fila?.smartolt_instancia_id === null || fila?.smartolt_instancia_id === undefined
            ? null
            : Number(fila.smartolt_instancia_id),
        capacidades.modelo,
        cliente,
    )
    return {
        capacidades,
        tarjeta: {
            wifi: capacidades.wifi,
            bandas: capacidades.wifi ? bandasDeRadios(tipo?.wifi_radios) : [],
            puertos_lan: capacidades.puertos_ethernet,
            catv: capacidades.catv,
            telefono: capacidades.voip,
        },
    }
}

/** El modelo de la ONU de un servicio: lo que dijo SmartOLT o, si no, el modelo guardado. */
export async function capacidadesDelServicio(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<CapacidadesOnu> {
    const fila = (await cliente
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicioId)
        .select('smartolt_onu_tipo', 'modelo', 'smartolt_instancia_id', 'smartolt_external_id')
        .first()) as {
        smartolt_onu_tipo: string | null
        modelo: string | null
        smartolt_instancia_id: number | null
        smartolt_external_id: string | null
    } | null
    if (!fila?.smartolt_external_id) return capacidadesDeTipo(null, fila?.modelo ?? null)
    return capacidadesDeModelo(
        fila.smartolt_instancia_id === null ? null : Number(fila.smartolt_instancia_id),
        fila.smartolt_onu_tipo ?? fila.modelo,
        cliente,
    )
}

/** Guarda el tipo de la ONU del servicio que dijo SmartOLT (`onu_type_name`). */
export async function guardarTipoOnu(
    servicioId: number,
    tipo: string | null,
    cliente: QueryClientContract = db.connection(),
): Promise<void> {
    if (!tipo) return
    await cliente
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicioId)
        .whereRaw('smartolt_onu_tipo IS DISTINCT FROM ?', [tipo])
        .update({ smartolt_onu_tipo: tipo })
}

/**
 * Lee el catálogo de la cuenta (`get_onu_types`, una llamada en el presupuesto) y lo guarda: agrega,
 * actualiza y marca `presente = false` lo que ya no vino (no se borra). Devuelve cuántos tipos leyó.
 */
export async function sincronizarTiposOnu(
    instanciaId: number,
    config: ConfigSmartOlt,
    cliente: QueryClientContract,
): Promise<{ tipos: number; cambio: boolean }> {
    const tipos = await smartolt.tiposOnu(config)
    const ahora = new Date()
    const previos = (await cliente
        .from(TABLA_TIPOS_ONU)
        .where('instancia_id', instanciaId)
        .select(
            'smartolt_id',
            'nombre',
            'capacidad',
            'puertos_ethernet',
            'ssids_wifi',
            'puertos_voip',
            'catv',
            'presente',
        )) as Array<Record<string, unknown>>
    const firma = (f: Record<string, unknown>) =>
        [
            f.smartolt_id,
            f.nombre,
            f.capacidad,
            f.puertos_ethernet,
            f.ssids_wifi,
            f.puertos_voip,
            Boolean(f.catv),
        ].join('|')
    const antes = new Set(previos.filter((p) => p.presente).map(firma))
    for (const t of tipos) {
        await cliente
            .knexQuery()
            .table(TABLA_TIPOS_ONU)
            .insert({
                instancia_id: instanciaId,
                smartolt_id: t.id,
                nombre: t.nombre,
                pon_type: t.pon_type,
                capacidad: t.capacidad,
                puertos_ethernet: t.puertos_ethernet,
                ssids_wifi: t.ssids_wifi,
                puertos_voip: t.puertos_voip,
                catv: t.catv,
                perfiles_propios: t.perfiles_propios,
                wifi_radios: t.wifi_radios,
                generica: esGenerica(t.nombre),
                presente: true,
                sincronizado_en: ahora,
            })
            .onConflict(['instancia_id', 'smartolt_id'])
            .merge()
    }
    await cliente
        .from(TABLA_TIPOS_ONU)
        .where('instancia_id', instanciaId)
        .whereNotIn(
            'smartolt_id',
            tipos.map((t) => t.id),
        )
        .update({ presente: false })
    await cliente
        .from('integraciones.smartolt_instancias')
        .where('id', instanciaId)
        .update({ tipos_onu_sincronizados_en: ahora })
    const despues = new Set(
        tipos.map((t) =>
            firma({
                smartolt_id: t.id,
                nombre: t.nombre,
                capacidad: t.capacidad,
                puertos_ethernet: t.puertos_ethernet,
                ssids_wifi: t.ssids_wifi,
                puertos_voip: t.puertos_voip,
                catv: t.catv,
            }),
        ),
    )
    const cambio = antes.size !== despues.size || [...despues].some((x) => !antes.has(x))
    return { tipos: tipos.length, cambio }
}

/** Vista de un tipo de ONU de la cuenta (lista del panel). */
export async function tiposDeInstancia(instanciaId: number, cliente: QueryClientContract = db.connection()) {
    const filas = (await cliente
        .from(TABLA_TIPOS_ONU)
        .where('instancia_id', instanciaId)
        .orderByRaw('lower(nombre)')
        .select('*')) as Array<
        FilaTipo & {
            smartolt_id: string
            pon_type: string | null
            presente: boolean
            perfiles_propios: boolean
        }
    >
    return filas.map((f) => ({
        smartolt_id: f.smartolt_id,
        nombre: f.nombre,
        pon_type: f.pon_type,
        presente: f.presente,
        perfiles_propios: f.perfiles_propios,
        ...capacidadesDeTipo(f, f.nombre),
    }))
}

export type CapacidadOnu = 'catv' | 'wifi' | 'tr069' | 'pppoe'

const NOMBRES: Record<CapacidadOnu, string> = {
    catv: 'CATV (cable)',
    wifi: 'Wi-Fi',
    tr069: 'TR-069',
    pppoe: 'PPPoE en la ONU',
}

/**
 * 422 `onu_sin_capacidad` (o `onu_sin_catv` para el cable): el modelo de la ONU, según el catálogo de su
 * cuenta en SmartOLT, no puede hacer eso. `extensions`: `capacidad`, `modelo`, `generica`.
 */
export class OnuSinCapacidad extends Problema {
    readonly extensions: Record<string, unknown>

    constructor(capacidad: CapacidadOnu, c: CapacidadesOnu) {
        const modelo = c.modelo ?? 'de este servicio'
        super(
            422,
            capacidad === 'catv' ? 'onu_sin_catv' : 'onu_sin_capacidad',
            capacidad === 'catv' ? 'La ONU no tiene CATV' : 'La ONU no lo permite',
            c.generica
                ? `La ONU ${modelo} es genérica en SmartOLT: no admite ${NOMBRES[capacidad]}`
                : `El modelo de ONU ${modelo} no tiene ${NOMBRES[capacidad]} según SmartOLT`,
        )
        this.extensions = { capacidad, modelo: c.modelo, generica: c.generica }
    }

    // sin heredar de `ProblemaConExtensiones` (`equipos.ts`) para no cerrar un ciclo de módulos
    override toJSON(): ProblemaJson & { extensions?: Record<string, unknown> } {
        return { ...super.toJSON(), extensions: this.extensions }
    }
}

/** Lanza `OnuSinCapacidad` solo si el tipo es conocido y dice que no (desconocido: no bloquea). */
export function exigirCapacidadOnu(c: CapacidadesOnu, capacidad: CapacidadOnu): void {
    if (c[capacidad] === false) throw new OnuSinCapacidad(capacidad, c)
}

// ── Lista de equipos por modelo (panel) ──────────────────────────────────────────────────────

export interface FiltrosEquiposOnu {
    cursor?: string
    limit?: number
    /** contiene, sin mayúsculas */
    modelo?: string
    generica?: boolean
    /** solo los de un modelo conocido sin CATV */
    sin_catv?: boolean
}

/**
 * `GET /integraciones/smartolt/equipos` (§10.10): las ONU gestionadas de la empresa con su modelo y lo
 * que puede cada una, por `servicio_id` descendente. Filtros: `modelo` (contiene), `generica` y
 * `sin_catv`. Solo lee Argos.
 */
export async function listarEquiposOnu(empresaId: number, filtros: FiltrosEquiposOnu) {
    const tipoExpr = 'coalesce(e.smartolt_onu_tipo, e.modelo)'
    const q = db
        .from('integraciones.equipos_servicio as e')
        .join('core.servicios as s', 's.id', 'e.servicio_id')
        .leftJoin(`${TABLA_TIPOS_ONU} as t`, (j) =>
            j
                .on('t.instancia_id', 'e.smartolt_instancia_id')
                .andOn(db.knexRawQuery(`lower(t.nombre) = lower(${tipoExpr})`) as never),
        )
        .leftJoin('integraciones.smartolt_instancias as i', 'i.id', 'e.smartolt_instancia_id')
        .where('s.empresa_id', empresaId)
        .whereNotNull('e.smartolt_external_id')
        .select(
            'e.servicio_id as id',
            's.cliente_id',
            's.estado',
            'e.smartolt_external_id',
            'e.serie',
            db.raw(`${tipoExpr} as tipo`),
            'i.id as instancia_id',
            'i.nombre as instancia_nombre',
            't.nombre as t_nombre',
            't.capacidad',
            't.puertos_ethernet',
            't.ssids_wifi',
            't.puertos_voip',
            't.catv',
            't.generica',
        )
    if (filtros.modelo) q.whereRaw(`${tipoExpr} ilike ?`, [`%${filtros.modelo.replace(/[%_\\]/g, '\\$&')}%`])
    if (filtros.generica !== undefined) {
        if (filtros.generica) q.where('t.generica', true)
        else q.where((w) => w.where('t.generica', false).orWhereNull('t.generica'))
    }
    if (filtros.sin_catv) q.where('t.catv', false)
    const pagina = await paginar(
        q,
        { cursor: filtros.cursor, limit: filtros.limit },
        { columna: 'e.servicio_id' },
    )
    const data = (pagina.data as Array<Record<string, unknown>>).map((f) => ({
        servicio_id: Number(f.id),
        cliente_id: Number(f.cliente_id),
        estado: String(f.estado),
        onu_external_id: String(f.smartolt_external_id),
        serie: (f.serie as string | null) ?? null,
        instancia: f.instancia_id ? { id: Number(f.instancia_id), nombre: String(f.instancia_nombre) } : null,
        capacidades: capacidadesDeTipo(
            f.t_nombre
                ? {
                      nombre: String(f.t_nombre),
                      capacidad: (f.capacidad as string | null) ?? null,
                      puertos_ethernet: Number(f.puertos_ethernet),
                      ssids_wifi: Number(f.ssids_wifi),
                      puertos_voip: Number(f.puertos_voip),
                      catv: Boolean(f.catv),
                      generica: Boolean(f.generica),
                  }
                : null,
            (f.tipo as string | null) ?? null,
        ),
    }))
    return { data, nextCursor: pagina.nextCursor }
}

/**
 * Para quien agrega el componente `cable` a un servicio (A1, `core`): `422 onu_sin_catv` si la ONU del
 * servicio es de un modelo conocido sin CATV. Modelo desconocido o sin ONU: no bloquea (queda el
 * respaldo reactivo `catv_no_soportado`).
 */
export async function exigirCatvDeServicio(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<void> {
    exigirCapacidadOnu(await capacidadesDelServicio(servicioId, cliente), 'catv')
}
