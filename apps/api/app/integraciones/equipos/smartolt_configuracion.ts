import { createHash } from 'node:crypto'
import { Decimal } from 'decimal.js'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import * as smartolt from '#integraciones/equipos/smartolt'
import { ErrorEquipos } from '#integraciones/equipos/http'
import type { ConfigSmartOlt } from '#integraciones/equipos/configuracion'
import {
    TABLA_OLTS,
    instanciaDesdeFila,
    instanciaVisible,
    leerFilaInstancia,
    type FilaInstancia,
} from '#integraciones/equipos/smartolt_instancias'
import { nombreUsuario } from '#integraciones/equipos/acs'
import type { ContextoAccion } from '#shared/contexto'
import { NoEncontrado, Problema, ReglaNegocio } from '#shared/errores'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'

/**
 * «Traer configuración de SmartOLT» (v2 aprobada por el PM, 1 dic 2026): lectura comparada.
 *
 * `leerConfiguracion` llama a SmartOLT **solo a pedido** (3 + 3 por OLT: `get_olts`, `get_zones`,
 * `get_speed_profiles` y, por OLT, puertos PON, VLAN y presets de autorización), guarda lo leído en
 * `integraciones.smartolt_lecturas` y lo compara con Argos (`compararConArgos`). Traer, simular y
 * retomar un borrador vuelven a comparar la **misma** lectura con Argos sin llamar a SmartOLT: si la
 * huella cambió, 409 `smartolt_cambio`.
 *
 * Reglas (decisiones del PM):
 * - Lo distinto se liga y Argos conserva sus datos: la diferencia se muestra, no se copia.
 * - Lo que pide un dato tuyo (precio del plan nuevo, router de la VLAN nueva) no se inventa: con
 *   «Usar lo recomendado» queda `omitir` con `requiere_dato`.
 * - VLAN de IPTV y gestión, y perfiles de IPTV: `no_aplica` (Argos solo guarda las de internet).
 * - Puertos: el identificador de Argos lleva el marco que ya usa esa OLT (`0/1/3`) cuando SmartOLT lo
 *   da sin él (`1/3`); la comparación ignora el marco 0 (o el único marco de la OLT).
 * - Planes por par de perfiles (bajada · subida) de los presets: *exacto* (misma velocidad),
 *   *parecido* (hasta 5 %) o *sin pareja* (con precio sugerido desde los planes de Argos; SmartOLT no
 *   da precios).
 */

export const TABLA_LECTURAS = 'integraciones.smartolt_lecturas'
export const TABLA_BORRADORES = 'integraciones.smartolt_borradores'
export const TABLA_OMITIDOS = 'integraciones.smartolt_omitidos'
export const TABLA_TRAIDAS = 'integraciones.smartolt_traidas'
export const TABLA_ELEMENTOS = 'integraciones.smartolt_traida_elementos'
export const TABLA_PLANES_PERFILES = 'integraciones.smartolt_planes_perfiles'

/** `core.ids_externos.sistema` de una cuenta de SmartOLT (pedido 3). */
export const sistemaSmartOlt = (instanciaId: number) => `smartolt:${instanciaId}`

/** Hasta cuánto se considera «parecido» un perfil de SmartOLT frente a un plan (5 %). */
export const TOLERANCIA_PARECIDO_PCT = 5
/** Velocidad limitada sugerida del plan nuevo (la de los planes de fibra: 1 Mbps / 512 kbps). */
export const LIMITADA_SUGERIDA = { bajada_limitada_kbps: 1024, subida_limitada_kbps: 512 }

export type TipoElemento = 'olt' | 'puerto_pon' | 'vlan' | 'zona' | 'plan'
export type EstadoArgos = 'coincide' | 'solo_smartolt' | 'distinto' | 'no_aplica'
export type AccionRecomendada = 'ligar' | 'crear' | 'omitir' | 'nada'
export type DatoRequerido = 'precio' | 'router' | 'destino'

// ── Lo que se lee de SmartOLT ────────────────────────────────────────────────────────────────

export interface DatosSmartOlt {
    olts: smartolt.OltSmartOlt[]
    puertos: Array<smartolt.PuertoPonSmartOlt & { olt_id: string }>
    vlans: Array<smartolt.VlanSmartOlt & { olt_id: string }>
    zonas: smartolt.ZonaSmartOlt[]
    perfiles: smartolt.PerfilVelocidadSmartOlt[]
    presets: Array<smartolt.PresetSmartOlt & { olt_id: string }>
    /** OLT cuya cuenta no tiene presets habilitados */
    presets_no_habilitados: string[]
}

/** 403 o 429 de SmartOLT, o SmartOLT sin respuesta: nunca datos a medias. */
export class ErrorLecturaSmartOlt extends Problema {
    constructor(
        status: number,
        codigo: string,
        titulo: string,
        detalle: string,
        /** 429: segundos que pide esperar SmartOLT (cabecera `Retry-After`) */
        readonly reintentarEnS: number | null = null,
    ) {
        super(status, codigo, titulo, detalle)
    }

    override toJSON() {
        const json = super.toJSON() as ReturnType<Problema['toJSON']> & { retry_after?: number }
        if (this.reintentarEnS !== null) json.retry_after = this.reintentarEnS
        return json
    }
}

function horaGuatemala(segundos: number): string {
    return new Date(Date.now() + segundos * 1000).toLocaleTimeString('es-GT', {
        timeZone: 'America/Guatemala',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    })
}

export function errorDeLectura(error: unknown): Problema {
    if (error instanceof Problema) return error
    if (error instanceof smartolt.ErrorSmartOlt) {
        if (error.status === 429) {
            const espera = error.retryAfter ?? 3600
            return new ErrorLecturaSmartOlt(
                429,
                'smartolt_limite',
                'Límite de SmartOLT',
                `SmartOLT llegó a su límite de llamadas de esta cuenta: se puede leer otra vez a las ${horaGuatemala(espera)}`,
                espera,
            )
        }
        if (error.status === 401 || error.status === 403) {
            return new ErrorLecturaSmartOlt(
                403,
                'smartolt_acceso_negado',
                'SmartOLT negó el acceso',
                `${error.message}. Revisa el token de la cuenta (y sus restricciones) en SmartOLT`,
            )
        }
        return new ErrorLecturaSmartOlt(
            502,
            'smartolt_no_responde',
            'SmartOLT no respondió bien',
            error.message,
        )
    }
    if (error instanceof ErrorEquipos) {
        return new ErrorLecturaSmartOlt(502, 'smartolt_no_responde', 'SmartOLT no respondió', error.message)
    }
    throw error
}

/** Lee la configuración de la cuenta (3 + 3 por OLT llamadas). Lanza `Problema` sin datos a medias. */
export async function leerSmartOlt(
    config: ConfigSmartOlt,
): Promise<{ datos: DatosSmartOlt; llamadas: number }> {
    let llamadas = 0
    const contar = async <T>(p: Promise<T>): Promise<T> => {
        llamadas++
        return p
    }
    try {
        const olts = await contar(smartolt.listarOlts(config))
        const zonas = await contar(smartolt.zonas(config))
        const perfiles = await contar(smartolt.perfilesVelocidad(config))
        const datos: DatosSmartOlt = {
            olts,
            puertos: [],
            vlans: [],
            zonas,
            perfiles,
            presets: [],
            presets_no_habilitados: [],
        }
        for (const o of olts) {
            const puertos = await contar(smartolt.puertosPon(config, o.id))
            datos.puertos.push(...puertos.map((p) => ({ ...p, olt_id: o.id })))
            const vlans = await contar(smartolt.vlansOlt(config, o.id))
            datos.vlans.push(...vlans.map((v) => ({ ...v, olt_id: o.id })))
            const presets = await contar(smartolt.presetsAutorizacion(config, o.id))
            if (presets === null) datos.presets_no_habilitados.push(o.id)
            else datos.presets.push(...presets.map((p) => ({ ...p, olt_id: o.id })))
        }
        return { datos, llamadas }
    } catch (error) {
        throw errorDeLectura(error)
    }
}

// ── Lo que hay en Argos ──────────────────────────────────────────────────────────────────────

interface OltArgos {
    id: number
    nombre: string
    marca: string | null
    modelo: string | null
    empresa_id: number | null
}
interface PuertoArgos {
    id: number
    olt_id: number
    identificador: string
}
interface VlanArgos {
    id: number
    router_id: number
    router_nombre: string
    vlan_id: number
    nombre: string
    interfaz_padre: string
    puerto_pon_id: number | null
    olt_id: number | null
    empresa_id: number | null
}
interface ZonaArgos {
    id: number
    nombre: string
}
interface PlanArgos {
    id: number
    nombre: string
    precio: string
    bajada_kbps: number
    subida_kbps: number
}

export interface EstadoArgosCargado {
    empresaId: number
    /** smartolt_olt_id → fila de `smartolt_olts` */
    refs: Map<string, { id: number; olt_id: number | null }>
    /** `${tipo}:${externo_id}` → entidad_id */
    externos: Map<string, number>
    /** `${tipo}:${entidad_id}` → externo_id */
    externosInv: Map<string, string>
    olts: OltArgos[]
    puertos: PuertoArgos[]
    vlans: VlanArgos[]
    zonas: ZonaArgos[]
    planes: PlanArgos[]
    /** plan_id → par ligado en esta cuenta */
    planesPerfiles: Map<number, string>
    omitidos: Map<string, { nombre: string | null; omitido_por_id: number | null; omitido_en: Date }>
}

export async function cargarArgos(
    cliente: QueryClientContract,
    instanciaId: number,
    empresaId: number,
): Promise<EstadoArgosCargado> {
    const refs = (await cliente
        .from(TABLA_OLTS)
        .where('instancia_id', instanciaId)
        .select('id', 'smartolt_olt_id', 'olt_id')) as Array<{
        id: number
        smartolt_olt_id: string
        olt_id: number | null
    }>
    const externos = (await cliente
        .from('core.ids_externos')
        .where('sistema', sistemaSmartOlt(instanciaId))
        .select('entidad_tipo', 'externo_id', 'entidad_id')) as Array<{
        entidad_tipo: string
        externo_id: string
        entidad_id: number
    }>
    const visible = (q: any, col = 'empresa_id') =>
        q.where((w: any) => w.where(col, empresaId).orWhereNull(col))
    const olts = (await visible(cliente.from('network.olts'))
        .orderBy('id')
        .select('id', 'nombre', 'marca', 'modelo', 'empresa_id')) as OltArgos[]
    const puertos = (await cliente
        .from('network.olt_puertos_pon')
        .whereIn(
            'olt_id',
            olts.map((o) => o.id),
        )
        .orderBy('id')
        .select('id', 'olt_id', 'identificador')) as PuertoArgos[]
    const vlans = (await visible(
        cliente
            .from('network.vlans as v')
            .join('network.routers as r', 'r.id', 'v.router_id')
            .leftJoin('network.olt_puertos_pon as p', 'p.id', 'v.puerto_pon_id'),
        'v.empresa_id',
    )
        .orderBy('v.id')
        .select(
            'v.id',
            'v.router_id',
            'r.nombre as router_nombre',
            'v.vlan_id',
            'v.nombre',
            'v.interfaz_padre',
            'v.puerto_pon_id',
            'p.olt_id',
            'v.empresa_id',
        )) as VlanArgos[]
    const zonas = (await cliente.from('core.zonas').orderBy('id').select('id', 'nombre')) as ZonaArgos[]
    const planes = (await cliente
        .from('network.planes')
        .where('activo', true)
        .whereNotNull('bajada_kbps')
        .whereNotNull('subida_kbps')
        .whereRaw(`'internet' = ANY (componentes)`)
        .orderBy('id')
        .select('id', 'nombre', 'precio', 'bajada_kbps', 'subida_kbps')) as PlanArgos[]
    const pp = (await cliente
        .from(TABLA_PLANES_PERFILES)
        .where('instancia_id', instanciaId)
        .select('plan_id', 'perfil_bajada_id', 'perfil_subida_id')) as Array<{
        plan_id: number
        perfil_bajada_id: string
        perfil_subida_id: string
    }>
    const omitidos = (await cliente
        .from(TABLA_OMITIDOS)
        .where('instancia_id', instanciaId)
        .select('tipo', 'smartolt_id', 'nombre', 'omitido_por_id', 'omitido_en')) as Array<{
        tipo: string
        smartolt_id: string
        nombre: string | null
        omitido_por_id: number | null
        omitido_en: Date
    }>
    return {
        empresaId,
        refs: new Map(
            refs.map((r) => [
                r.smartolt_olt_id,
                { id: Number(r.id), olt_id: r.olt_id === null ? null : Number(r.olt_id) },
            ]),
        ),
        externos: new Map(externos.map((e) => [`${e.entidad_tipo}:${e.externo_id}`, Number(e.entidad_id)])),
        externosInv: new Map(externos.map((e) => [`${e.entidad_tipo}:${e.entidad_id}`, e.externo_id])),
        olts: olts.map((o) => ({
            ...o,
            id: Number(o.id),
            empresa_id: o.empresa_id === null ? null : Number(o.empresa_id),
        })),
        puertos: puertos.map((p) => ({ ...p, id: Number(p.id), olt_id: Number(p.olt_id) })),
        vlans: vlans.map((v) => ({
            ...v,
            id: Number(v.id),
            router_id: Number(v.router_id),
            puerto_pon_id: v.puerto_pon_id === null ? null : Number(v.puerto_pon_id),
            olt_id: v.olt_id === null ? null : Number(v.olt_id),
            empresa_id: v.empresa_id === null ? null : Number(v.empresa_id),
        })),
        zonas: zonas.map((z) => ({ ...z, id: Number(z.id) })),
        planes: planes.map((p) => ({
            ...p,
            id: Number(p.id),
            precio: new Decimal(p.precio).toFixed(2),
            bajada_kbps: Number(p.bajada_kbps),
            subida_kbps: Number(p.subida_kbps),
        })),
        planesPerfiles: new Map(
            pp.map((p) => [Number(p.plan_id), `${p.perfil_bajada_id}:${p.perfil_subida_id}`]),
        ),
        omitidos: new Map(
            omitidos.map((o) => [
                `${o.tipo}:${o.smartolt_id}`,
                { nombre: o.nombre, omitido_por_id: o.omitido_por_id, omitido_en: o.omitido_en },
            ]),
        ),
    }
}

// ── Comparación ──────────────────────────────────────────────────────────────────────────────

export interface Diferencia {
    campo: string
    smartolt: string | null
    argos: string | null
}

export interface PrecioSugerido {
    monto: string
    desde_planes: Array<{ id: number; nombre: string; precio: string; bajada_kbps: number }>
}

export interface ElementoComparado {
    tipo: TipoElemento
    smartolt_id: string
    nombre: string
    /** huella de lo de SmartOLT de este elemento (para «qué cambió desde el borrador») */
    huella: string
    smartolt: Record<string, unknown>
    argos: {
        estado: EstadoArgos
        id: number | null
        nombre: string | null
        /** ya ligado a esta cuenta (vínculo de la OLT, `core.ids_externos` o perfiles del plan) */
        ligado: boolean
        diferencias: Diferencia[]
    }
    recomendado: {
        accion: AccionRecomendada
        destino_id: number | null
        motivo: string
        requiere_dato: DatoRequerido | null
    }
    /** solo en planes */
    plan: {
        confianza: 'exacto' | 'parecido' | 'sin_pareja'
        diferencia_pct: number | null
        precio_sugerido: PrecioSugerido | null
        plan_sugerido: {
            nombre: string
            bajada_kbps: number
            subida_kbps: number
            bajada_limitada_kbps: number
            subida_limitada_kbps: number
        } | null
    } | null
    /** al retomar un borrador: nuevo o cambiado en SmartOLT desde la lectura del borrador */
    cambio_desde_borrador: 'nuevo' | 'cambiado' | null
}

export interface ResumenCategoria {
    total: number
    ya: number
    nuevas: number
    distintas: number
    no_aplica: number
    ocultos: number
    frase: string
    recomendado: string
}

export interface Oculto {
    tipo: TipoElemento
    smartolt_id: string
    nombre: string | null
    omitido_por_id: number | null
    omitido_en: Date
}

export interface Comparacion {
    elementos: ElementoComparado[]
    ocultos: Oculto[]
    solo_argos: {
        olts: Array<{ id: number; nombre: string }>
        puertos_pon: Array<{ id: number; nombre: string; olt_id: number }>
        planes: Array<{ id: number; nombre: string }>
    }
    onus: { total: number; por_olt: Array<{ smartolt_olt_id: string; nombre: string; onus: number }> }
    huella_smartolt: string
    huella: string
}

/** JSON con las llaves ordenadas: la misma entrada da siempre la misma huella. */
export function jsonEstable(v: unknown): string {
    if (Array.isArray(v)) return `[${v.map(jsonEstable).join(',')}]`
    if (v && typeof v === 'object') {
        return `{${Object.keys(v as object)
            .sort()
            .map((k) => `${JSON.stringify(k)}:${jsonEstable((v as Record<string, unknown>)[k])}`)
            .join(',')}}`
    }
    return JSON.stringify(v ?? null)
}

const sha = (texto: string) => createHash('sha256').update(texto).digest('hex')
const minus = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** Marco que usa la OLT en Argos (`0` en `0/1/3`), o null si sus puertos no llevan marco. */
export function marcoDeOlt(identificadores: string[]): string | null {
    const cuenta = new Map<string, number>()
    for (const i of identificadores) {
        const partes = i.split('/')
        if (partes.length === 3) cuenta.set(partes[0]!, (cuenta.get(partes[0]!) ?? 0) + 1)
    }
    let mejor: string | null = null
    for (const [marco, n] of cuenta) if (mejor === null || n > (cuenta.get(mejor) ?? 0)) mejor = marco
    return mejor
}

/** Clave de comparación de un puerto: sin el marco 0 (ni el único marco de su OLT). */
export function clavePuerto(identificador: string, marco: string | null): string {
    const partes = identificador.split('/')
    if (partes.length === 3 && (partes[0] === '0' || partes[0] === marco)) return `${partes[1]}/${partes[2]}`
    return identificador
}

/** Identificador de Argos para un puerto de SmartOLT (`board/port`): con el marco de la OLT si lo usa. */
export function identificadorArgos(board: string, port: string, marco: string | null): string {
    return marco === null ? `${board}/${port}` : `${marco}/${board}/${port}`
}

/** `Huawei-MA5800-X2` → marca `Huawei`, modelo `MA5800-X2`. */
export function marcaModelo(hardware: string | null): { marca: string | null; modelo: string | null } {
    if (!hardware) return { marca: null, modelo: null }
    const i = hardware.indexOf('-')
    if (i <= 0) return { marca: null, modelo: hardware }
    return { marca: hardware.slice(0, i), modelo: hardware.slice(i + 1) || null }
}

export const clavePuertoSmartOlt = (oltId: string, board: string, port: string) => `${oltId}:${board}/${port}`
export const claveVlanSmartOlt = (oltId: string, id: string) => `${oltId}:${id}`

interface Par {
    clave: string
    bajada: smartolt.PerfilVelocidadSmartOlt
    subida: smartolt.PerfilVelocidadSmartOlt
    presets: Array<{
        olt_id: string
        olt_nombre: string
        preset_id: number
        preset_nombre: string
        pon_type: 'gpon' | 'epon'
    }>
}

/** Pares bajada · subida de los presets (con sus perfiles de velocidad), por clave `bajadaId:subidaId`. */
export function paresDePerfiles(
    datos: DatosSmartOlt,
    planes: Array<{ bajada_kbps: number; subida_kbps: number }> = [],
): Par[] {
    const porNombre = new Map<string, smartolt.PerfilVelocidadSmartOlt>()
    const norm = (n: string) => n.trim().toLowerCase()
    for (const p of datos.perfiles) porNombre.set(`${p.direccion}:${norm(p.nombre)}`, p)
    // Si SmartOLT no distingue la dirección del perfil, se acepta por nombre en cualquiera de las dos.
    const buscar = (dir: 'download' | 'upload', nombre: string) =>
        porNombre.get(`${dir}:${norm(nombre)}`) ?? datos.perfiles.find((p) => norm(p.nombre) === norm(nombre))
    const nombresOlt = new Map(datos.olts.map((o) => [o.id, o.name]))
    const pares = new Map<string, Par>()
    for (const preset of datos.presets) {
        if (!preset.bajada || !preset.subida) continue
        const bajada = buscar('download', preset.bajada)
        const subida = buscar('upload', preset.subida)
        if (!bajada || !subida) continue
        const clave = `${bajada.id}:${subida.id}`
        const par = pares.get(clave) ?? { clave, bajada, subida, presets: [] }
        par.presets.push({
            olt_id: preset.olt_id,
            olt_nombre: nombresOlt.get(preset.olt_id) ?? preset.olt_id,
            preset_id: preset.id,
            preset_nombre: preset.nombre,
            pon_type: preset.pon_type,
        })
        pares.set(clave, par)
    }
    // Perfiles de internet que ningún preset empareja (o cuentas sin presets): SmartOLT no los empareja,
    // así que se juntan por velocidad (misma bajada y subida en kbps); con varios, el de igual nombre.
    const usados = new Set([...pares.values()].flatMap((par) => [par.bajada.id, par.subida.id]))
    const sueltos = datos.perfiles.filter((p) => p.tipo !== 'iptv' && !usados.has(p.id))
    for (const bajada of sueltos.filter((p) => p.direccion === 'download')) {
        const subidas = sueltos.filter((p) => p.direccion === 'upload' && p.kbps === bajada.kbps)
        const subida = subidas.find((p) => norm(p.nombre) === norm(bajada.nombre)) ?? subidas[0]
        if (!subida) continue
        const clave = `${bajada.id}:${subida.id}`
        if (!pares.has(clave)) pares.set(clave, { clave, bajada, subida, presets: [] })
    }
    // Planes asimétricos (por ejemplo 100M de bajada y 50M de subida): ningún preset ni la misma velocidad
    // los junta. Se buscan los perfiles que más se parecen (hasta 5 %) a la bajada y a la subida de cada
    // plan de Argos, que es quien sabe qué pareja quiere.
    const internet = datos.perfiles.filter((p) => p.tipo !== 'iptv')
    const parecido = (dir: 'download' | 'upload', kbps: number) =>
        internet
            .filter((p) => p.direccion === dir && kbps > 0 && Math.abs(p.kbps - kbps) / kbps <= 0.05)
            .sort(
                (a, b) =>
                    Math.abs(a.kbps - kbps) - Math.abs(b.kbps - kbps) || a.nombre.localeCompare(b.nombre),
            )[0]
    for (const plan of planes) {
        const bajada = parecido('download', plan.bajada_kbps)
        const subida = parecido('upload', plan.subida_kbps)
        if (!bajada || !subida) continue
        const clave = `${bajada.id}:${subida.id}`
        if (!pares.has(clave)) pares.set(clave, { clave, bajada, subida, presets: [] })
    }
    return [...pares.values()].sort((a, b) => a.bajada.kbps - b.bajada.kbps || a.clave.localeCompare(b.clave))
}

const pct = (smartoltKbps: number, argosKbps: number) =>
    Math.round((Math.abs(smartoltKbps - argosKbps) / argosKbps) * 1000) / 10

const mbps = (kbps: number) => {
    const m = kbps / 1024
    return Number.isInteger(m) ? String(m) : (Math.round(m * 10) / 10).toString()
}

/**
 * Precio sugerido para un plan nuevo: interpolado por velocidad de bajada entre el plan de Argos más
 * cercano por debajo y por encima (o proporcional al único que haya), redondeado a Q 5.00.
 */
export function precioSugerido(bajadaKbps: number, planes: PlanArgos[]): PrecioSugerido | null {
    const debajo = planes
        .filter((p) => p.bajada_kbps <= bajadaKbps)
        .sort((a, b) => b.bajada_kbps - a.bajada_kbps)[0]
    const encima = planes
        .filter((p) => p.bajada_kbps > bajadaKbps)
        .sort((a, b) => a.bajada_kbps - b.bajada_kbps)[0]
    let monto: Decimal
    if (debajo && encima) {
        const f = new Decimal(bajadaKbps - debajo.bajada_kbps).div(encima.bajada_kbps - debajo.bajada_kbps)
        monto = new Decimal(debajo.precio).plus(new Decimal(encima.precio).minus(debajo.precio).mul(f))
    } else if (debajo || encima) {
        const p = (debajo ?? encima)!
        monto = new Decimal(p.precio).mul(bajadaKbps).div(p.bajada_kbps)
    } else {
        return null
    }
    const redondeado = monto.div(5).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).mul(5)
    const desde = [debajo, encima]
        .filter((p): p is PlanArgos => Boolean(p))
        .map((p) => ({ id: p.id, nombre: p.nombre, precio: p.precio, bajada_kbps: p.bajada_kbps }))
    return { monto: redondeado.toFixed(2), desde_planes: desde }
}

function huellaDe(v: unknown) {
    return sha(jsonEstable(v)).slice(0, 16)
}

/**
 * Compara lo leído de SmartOLT con Argos: estado por elemento, recomendado, ocultos (omitidos siempre),
 * lo que solo está en Argos y las ONU (de `onus_count`). Sin efectos.
 */
export function compararConArgos(datos: DatosSmartOlt, argos: EstadoArgosCargado): Comparacion {
    const elementos: ElementoComparado[] = []
    const ocultos: Oculto[] = []
    // todos los elementos, ocultos incluidos: la huella no depende de qué se omitió siempre
    const todos: ElementoComparado[] = []
    const agregar = (e: Omit<ElementoComparado, 'huella' | 'cambio_desde_borrador'>) => {
        // `olts_total` es de la cuenta, no del elemento: no cuenta como cambio
        const huella = huellaDe({ ...e.smartolt, olts_total: null })
        todos.push({ ...e, huella, cambio_desde_borrador: null })
        const omitido = argos.omitidos.get(`${e.tipo}:${e.smartolt_id}`)
        if (omitido) {
            ocultos.push({
                tipo: e.tipo,
                smartolt_id: e.smartolt_id,
                nombre: omitido.nombre ?? e.nombre,
                omitido_por_id: omitido.omitido_por_id,
                omitido_en: omitido.omitido_en,
            })
            return
        }
        elementos.push({ ...e, huella, cambio_desde_borrador: null })
    }
    const sinPlan = null
    const nada = (motivo: string) => ({
        accion: 'nada' as const,
        destino_id: null,
        motivo,
        requiere_dato: null,
    })

    // OLT
    const oltsLigadasA = new Map<string, OltArgos | null>()
    const usadasPorOtra = new Set<number>()
    for (const r of argos.refs.values()) if (r.olt_id !== null) usadasPorOtra.add(r.olt_id)
    const recomendacionOlt = new Map<string, AccionRecomendada>()
    for (const o of datos.olts) {
        const ref = argos.refs.get(o.id)
        let destino: OltArgos | null = null
        let ligado = false
        const idLigado = ref?.olt_id ?? argos.externos.get(`olt:${o.id}`) ?? null
        if (idLigado !== null) {
            destino = argos.olts.find((a) => a.id === idLigado) ?? null
            ligado = destino !== null && ref?.olt_id === destino.id
        }
        if (!destino) {
            const iguales = argos.olts.filter(
                (a) => minus(a.nombre) === minus(o.name) && !usadasPorOtra.has(a.id),
            )
            if (iguales.length === 1) destino = iguales[0]!
        }
        oltsLigadasA.set(o.id, destino)
        const diferencias: Diferencia[] = []
        const { marca, modelo } = marcaModelo(o.hardware)
        if (destino) {
            if (minus(destino.nombre) !== minus(o.name)) {
                diferencias.push({ campo: 'nombre', smartolt: o.name, argos: destino.nombre })
            }
            const modeloArgos = [destino.marca, destino.modelo].filter(Boolean).join(' ')
            if (
                destino.modelo &&
                o.hardware &&
                !minus(o.hardware).replace(/[\s-]/g, '').includes(minus(destino.modelo).replace(/[\s-]/g, ''))
            ) {
                diferencias.push({ campo: 'modelo', smartolt: o.hardware, argos: modeloArgos || null })
            }
        }
        const recomendado = destino
            ? ligado
                ? nada(diferencias.length ? 'Ya ligada; Argos conserva sus datos' : 'Ya ligada')
                : {
                      accion: 'ligar' as const,
                      destino_id: destino.id,
                      motivo: `Mismo nombre que «${destino.nombre}» en Argos`,
                      requiere_dato: null,
                  }
            : { accion: 'crear' as const, destino_id: null, motivo: 'No está en Argos', requiere_dato: null }
        recomendacionOlt.set(o.id, recomendado.accion)
        const onus = datos.puertos.filter((p) => p.olt_id === o.id).reduce((s, p) => s + p.onus, 0)
        agregar({
            tipo: 'olt',
            smartolt_id: o.id,
            nombre: o.name,
            smartolt: {
                nombre: o.name,
                hardware: o.hardware,
                marca,
                modelo,
                ip: o.ip,
                subscription_expired: o.subscription_expired,
                onus,
            },
            argos: {
                estado: destino ? (diferencias.length ? 'distinto' : 'coincide') : 'solo_smartolt',
                id: destino?.id ?? null,
                nombre: destino?.nombre ?? null,
                ligado,
                diferencias,
            },
            recomendado,
            plan: sinPlan,
        })
    }

    // Puertos PON
    const puertosTocados = new Set<number>()
    for (const p of datos.puertos) {
        const id = clavePuertoSmartOlt(p.olt_id, p.board, p.port)
        const oltArgos = oltsLigadasA.get(p.olt_id) ?? null
        const propios = oltArgos ? argos.puertos.filter((x) => x.olt_id === oltArgos.id) : []
        const marco = marcoDeOlt(propios.map((x) => x.identificador))
        const identificador = identificadorArgos(p.board, p.port, marco)
        const idExterno = argos.externos.get(`puerto_pon:${id}`)
        let destino = idExterno ? (propios.find((x) => x.id === idExterno) ?? null) : null
        const ligado = destino !== null
        if (!destino) {
            destino =
                propios.find((x) => clavePuerto(x.identificador, marco) === `${p.board}/${p.port}`) ?? null
        }
        if (destino) puertosTocados.add(destino.id)
        const accionOlt = recomendacionOlt.get(p.olt_id)
        const recomendado = destino
            ? ligado
                ? nada('Ya ligado')
                : {
                      accion: 'ligar' as const,
                      destino_id: destino.id,
                      motivo: `Es el ${destino.identificador} de la OLT en Argos`,
                      requiere_dato: null,
                  }
            : accionOlt === 'omitir'
              ? {
                    accion: 'omitir' as const,
                    destino_id: null,
                    motivo: 'Su OLT no se trae',
                    requiere_dato: null,
                }
              : {
                    accion: 'crear' as const,
                    destino_id: null,
                    motivo: `Se crea como ${identificador}`,
                    requiere_dato: null,
                }
        agregar({
            tipo: 'puerto_pon',
            smartolt_id: id,
            nombre: `${p.board}/${p.port}`,
            smartolt: {
                olt_id: p.olt_id,
                board: p.board,
                port: p.port,
                pon_type: p.pon_type,
                descripcion: p.descripcion,
                onus: p.onus,
                identificador_argos: destino?.identificador ?? identificador,
            },
            argos: {
                estado: destino ? 'coincide' : 'solo_smartolt',
                id: destino?.id ?? null,
                nombre: destino?.identificador ?? null,
                ligado,
                diferencias: [],
            },
            recomendado,
            plan: sinPlan,
        })
    }

    // VLAN
    for (const v of datos.vlans) {
        const id = claveVlanSmartOlt(v.olt_id, v.id)
        const internet = v.scope === null || v.scope === 'internet'
        const base = {
            tipo: 'vlan' as const,
            smartolt_id: id,
            nombre: `VLAN ${v.vlan}`,
            smartolt: { olt_id: v.olt_id, vlan: v.vlan, descripcion: v.descripcion, scope: v.scope },
            plan: sinPlan,
        }
        if (!internet) {
            agregar({
                ...base,
                argos: { estado: 'no_aplica', id: null, nombre: null, ligado: false, diferencias: [] },
                recomendado: {
                    accion: 'omitir',
                    destino_id: null,
                    motivo: 'Argos solo guarda las VLAN de internet',
                    requiere_dato: null,
                },
            })
            continue
        }
        const oltArgos = oltsLigadasA.get(v.olt_id) ?? null
        const idExterno = argos.externos.get(`vlan:${id}`)
        let destino = idExterno ? (argos.vlans.find((x) => x.id === idExterno) ?? null) : null
        const ligado = destino !== null
        let candidatas: VlanArgos[] = []
        if (!destino) {
            candidatas = argos.vlans.filter(
                (x) => x.vlan_id === v.vlan && !argos.externosInv.has(`vlan:${x.id}`),
            )
            const deLaOlt = oltArgos ? candidatas.filter((x) => x.olt_id === oltArgos.id) : []
            if (deLaOlt.length === 1) destino = deLaOlt[0]!
            else if (candidatas.length === 1) destino = candidatas[0]!
        }
        const nombreArgos = (x: VlanArgos) => `${x.nombre} en ${x.router_nombre} (${x.interfaz_padre})`
        const recomendado = destino
            ? ligado
                ? nada('Ya ligada')
                : {
                      accion: 'ligar' as const,
                      destino_id: destino.id,
                      motivo: `Es ${nombreArgos(destino)}`,
                      requiere_dato: null,
                  }
            : candidatas.length > 1
              ? {
                    accion: 'omitir' as const,
                    destino_id: null,
                    motivo: `Hay ${candidatas.length} VLAN ${v.vlan} en Argos: elige a cuál ligarla`,
                    requiere_dato: 'destino' as const,
                }
              : {
                    accion: 'omitir' as const,
                    destino_id: null,
                    motivo: 'Para crearla elige el router y la interfaz (se escribe en el MikroTik)',
                    requiere_dato: 'router' as const,
                }
        agregar({
            ...base,
            argos: {
                estado: destino ? 'coincide' : 'solo_smartolt',
                id: destino?.id ?? null,
                nombre: destino ? nombreArgos(destino) : null,
                ligado,
                diferencias: [],
            },
            recomendado,
        })
    }

    // Zonas
    const zonasLigadas = new Set<number>()
    for (const z of datos.zonas) {
        const idExterno = argos.externos.get(`zona:${z.id}`)
        let destino = idExterno ? (argos.zonas.find((x) => x.id === idExterno) ?? null) : null
        const ligado = destino !== null
        if (!destino) {
            destino =
                argos.zonas.find(
                    (x) => minus(x.nombre) === minus(z.nombre) && !argos.externosInv.has(`zona:${x.id}`),
                ) ?? null
        }
        if (destino) zonasLigadas.add(destino.id)
        agregar({
            tipo: 'zona',
            smartolt_id: z.id,
            nombre: z.nombre,
            smartolt: { nombre: z.nombre },
            argos: {
                estado: destino ? 'coincide' : 'solo_smartolt',
                id: destino?.id ?? null,
                nombre: destino?.nombre ?? null,
                ligado,
                diferencias: [],
            },
            recomendado: destino
                ? ligado
                    ? nada('Ya ligada')
                    : {
                          accion: 'ligar',
                          destino_id: destino.id,
                          motivo: 'Mismo nombre en Argos',
                          requiere_dato: null,
                      }
                : { accion: 'crear', destino_id: null, motivo: 'No está en Argos', requiere_dato: null },
            plan: sinPlan,
        })
    }

    // Planes (pares de perfiles de los presets)
    const pares = paresDePerfiles(datos, argos.planes)
    const planesUsados = new Set<number>()
    const ligadosAPar = new Map<string, number[]>()
    for (const [planId, clave] of argos.planesPerfiles) {
        ligadosAPar.set(clave, [...(ligadosAPar.get(clave) ?? []), planId])
    }
    for (const par of pares) {
        const smartoltDatos = {
            bajada: { id: par.bajada.id, nombre: par.bajada.nombre, kbps: par.bajada.kbps },
            subida: { id: par.subida.id, nombre: par.subida.nombre, kbps: par.subida.kbps },
            presets: par.presets,
            olts_con_preset: new Set(par.presets.map((p) => p.olt_id)).size,
            olts_total: datos.olts.length,
        }
        const base = {
            tipo: 'plan' as const,
            smartolt_id: par.clave,
            nombre: `${par.bajada.nombre} · ${par.subida.nombre}`,
            smartolt: smartoltDatos,
        }
        if (par.bajada.tipo === 'iptv' || par.subida.tipo === 'iptv') {
            agregar({
                ...base,
                argos: { estado: 'no_aplica', id: null, nombre: null, ligado: false, diferencias: [] },
                recomendado: {
                    accion: 'omitir',
                    destino_id: null,
                    motivo: 'Los perfiles de IPTV no se ofrecen',
                    requiere_dato: null,
                },
                plan: null,
            })
            continue
        }
        const dif = (pl: PlanArgos) =>
            Math.max(pct(par.bajada.kbps, pl.bajada_kbps), pct(par.subida.kbps, pl.subida_kbps))
        const confianzaDe = (d: number) =>
            (d === 0 ? 'exacto' : d <= TOLERANCIA_PARECIDO_PCT ? 'parecido' : 'sin_pareja') as
                'exacto' | 'parecido' | 'sin_pareja'
        const ligadoId = ligadosAPar.get(par.clave)?.[0] ?? argos.externos.get(`plan:${par.clave}`) ?? null
        const ligado = ligadoId !== null ? (argos.planes.find((p) => p.id === ligadoId) ?? null) : null
        if (ligado) {
            planesUsados.add(ligado.id)
            const d = dif(ligado)
            const diferencias: Diferencia[] =
                d > TOLERANCIA_PARECIDO_PCT
                    ? [
                          {
                              campo: 'velocidad',
                              smartolt: `${mbps(par.bajada.kbps)} / ${mbps(par.subida.kbps)} Mbps`,
                              argos: `${mbps(ligado.bajada_kbps)} / ${mbps(ligado.subida_kbps)} Mbps`,
                          },
                      ]
                    : []
            agregar({
                ...base,
                argos: {
                    estado: diferencias.length ? 'distinto' : 'coincide',
                    id: ligado.id,
                    nombre: ligado.nombre,
                    ligado: true,
                    diferencias,
                },
                recomendado: nada('Ya ligado'),
                plan: {
                    confianza: confianzaDe(d),
                    diferencia_pct: d,
                    precio_sugerido: null,
                    plan_sugerido: null,
                },
            })
            continue
        }
        const libres = argos.planes.filter((p) => !argos.planesPerfiles.has(p.id))
        const mejor = libres.map((p) => ({ p, d: dif(p) })).sort((a, b) => a.d - b.d || a.p.id - b.p.id)[0]
        const confianza = mejor ? confianzaDe(mejor.d) : 'sin_pareja'
        if (mejor && confianza !== 'sin_pareja') {
            planesUsados.add(mejor.p.id)
            const diferencias: Diferencia[] =
                confianza === 'parecido'
                    ? [
                          {
                              campo: 'velocidad',
                              smartolt: `${mbps(par.bajada.kbps)} / ${mbps(par.subida.kbps)} Mbps`,
                              argos: `${mbps(mejor.p.bajada_kbps)} / ${mbps(mejor.p.subida_kbps)} Mbps`,
                          },
                      ]
                    : []
            agregar({
                ...base,
                argos: {
                    estado: diferencias.length ? 'distinto' : 'coincide',
                    id: mejor.p.id,
                    nombre: mejor.p.nombre,
                    ligado: false,
                    diferencias,
                },
                recomendado: {
                    accion: 'ligar',
                    destino_id: mejor.p.id,
                    motivo:
                        confianza === 'exacto'
                            ? `Misma velocidad que ${mejor.p.nombre}`
                            : `${mbps(par.bajada.kbps)} Mbps en SmartOLT · ${mbps(mejor.p.bajada_kbps)} en Argos`,
                    requiere_dato: null,
                },
                plan: { confianza, diferencia_pct: mejor.d, precio_sugerido: null, plan_sugerido: null },
            })
            continue
        }
        agregar({
            ...base,
            argos: { estado: 'solo_smartolt', id: null, nombre: null, ligado: false, diferencias: [] },
            recomendado: {
                accion: 'omitir',
                destino_id: null,
                motivo: 'Sin plan parecido: para crearlo pon su precio',
                requiere_dato: 'precio',
            },
            plan: {
                confianza: 'sin_pareja',
                diferencia_pct: mejor?.d ?? null,
                precio_sugerido: precioSugerido(par.bajada.kbps, argos.planes),
                plan_sugerido: {
                    nombre: `Fibra ${mbps(par.bajada.kbps)}`,
                    bajada_kbps: par.bajada.kbps,
                    subida_kbps: par.subida.kbps,
                    ...LIMITADA_SUGERIDA,
                },
            },
        })
    }

    const oltsArgosLigadas = new Set(
        [...oltsLigadasA.values()].filter((o): o is OltArgos => o !== null).map((o) => o.id),
    )
    const soloArgos = {
        olts: argos.olts
            .filter((o) => !oltsArgosLigadas.has(o.id))
            .map((o) => ({ id: o.id, nombre: o.nombre })),
        puertos_pon: argos.puertos
            .filter((p) => oltsArgosLigadas.has(p.olt_id) && !puertosTocados.has(p.id))
            .map((p) => ({ id: p.id, nombre: p.identificador, olt_id: p.olt_id })),
        planes: argos.planes
            .filter((p) => !planesUsados.has(p.id))
            .map((p) => ({ id: p.id, nombre: p.nombre })),
    }
    const onus = {
        total: datos.puertos.reduce((s, p) => s + p.onus, 0),
        por_olt: datos.olts.map((o) => ({
            smartolt_olt_id: o.id,
            nombre: o.name,
            onus: datos.puertos.filter((p) => p.olt_id === o.id).reduce((s, p) => s + p.onus, 0),
        })),
    }
    // La huella no cuenta los ocultos: «Omitir siempre» y «Volver a sugerir» no la cambian, así que
    // una traída a medias sigue valiendo sin leer SmartOLT otra vez (pedido de A4, 1 dic 2026). Se
    // calcula sobre todos los elementos, ocultos o no; lo que sí cambia la huella es SmartOLT o Argos.
    const huellasSmartOlt = todos.map((e) => `${e.tipo}:${e.smartolt_id}:${e.huella}`)
    const huellaSmartOlt = sha(
        jsonEstable({ e: huellaSmartOltDe(datos), np: datos.presets_no_habilitados.toSorted() }),
    )
    const huella = sha(
        jsonEstable({
            s: huellaSmartOlt,
            empresa: argos.empresaId,
            e: todos.map((e) => [
                e.tipo,
                e.smartolt_id,
                e.argos,
                e.recomendado.accion,
                e.recomendado.destino_id,
            ]),
            o: huellasSmartOlt.toSorted(),
        }),
    )
    return { elementos, ocultos, solo_argos: soloArgos, onus, huella_smartolt: huellaSmartOlt, huella }
}

/** Huella de todo lo leído de SmartOLT (sin Argos). */
function huellaSmartOltDe(datos: DatosSmartOlt): string {
    return sha(jsonEstable(datos))
}

const GENERO: Record<TipoElemento, { f: boolean; uno: string; varios: string }> = {
    olt: { f: true, uno: 'OLT', varios: 'OLT' },
    puerto_pon: { f: false, uno: 'puerto', varios: 'puertos' },
    vlan: { f: true, uno: 'VLAN', varios: 'VLAN' },
    zona: { f: true, uno: 'zona', varios: 'zonas' },
    plan: { f: false, uno: 'perfil', varios: 'perfiles' },
}

/** Resumen por categoría: «2 nuevas, 1 ya en Argos, 1 distinta» y lo que hará lo recomendado. */
export function resumir(comparacion: Comparacion): Record<TipoElemento, ResumenCategoria> {
    const salida = {} as Record<TipoElemento, ResumenCategoria>
    for (const tipo of Object.keys(GENERO) as TipoElemento[]) {
        const g = GENERO[tipo]
        const es = comparacion.elementos.filter((e) => e.tipo === tipo)
        const n = (estado: EstadoArgos) => es.filter((e) => e.argos.estado === estado).length
        const r = {
            total: es.length,
            ya: n('coincide'),
            nuevas: n('solo_smartolt'),
            distintas: n('distinto'),
            no_aplica: n('no_aplica'),
            ocultos: comparacion.ocultos.filter((o) => o.tipo === tipo).length,
        }
        const a = (m: string, f: string) => (g.f ? f : m)
        const partes: string[] = []
        if (r.nuevas) {
            partes.push(`${r.nuevas} ${r.nuevas === 1 ? a('nuevo', 'nueva') : a('nuevos', 'nuevas')}`)
        }
        if (r.ya) partes.push(`${r.ya} ya en Argos`)
        if (r.distintas) {
            partes.push(
                `${r.distintas} ${r.distintas === 1 ? a('distinto', 'distinta') : a('distintos', 'distintas')}`,
            )
        }
        if (r.no_aplica) partes.push(`${r.no_aplica} no ${r.no_aplica === 1 ? 'aplica' : 'aplican'}`)
        const acciones = (accion: AccionRecomendada) =>
            es.filter((e) => e.recomendado.accion === accion).length
        const rec: string[] = []
        if (acciones('crear')) rec.push(`crear ${acciones('crear')}`)
        if (acciones('ligar')) rec.push(`ligar ${acciones('ligar')}`)
        const faltan = es.filter((e) => e.recomendado.requiere_dato !== null).length
        if (faltan) rec.push(`${faltan} ${faltan === 1 ? 'pide' : 'piden'} un dato tuyo`)
        salida[tipo] = {
            ...r,
            frase: partes.length ? partes.join(', ') : `Sin ${g.varios} en SmartOLT`,
            recomendado: rec.length ? rec.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'Nada que hacer',
        }
    }
    return salida
}

// ── Lectura guardada y vista ─────────────────────────────────────────────────────────────────

export interface FilaLectura {
    id: number
    instancia_id: number
    empresa_id: number | null
    leido_por_id: number | null
    leido_en: Date
    huella_smartolt: string
    datos: DatosSmartOlt
    llamadas: number
}

/** La instancia que ve la empresa activa (404 si no), con su token legible (422 si no). */
export async function instanciaParaTraer(
    ctx: ContextoAccion,
    id: number,
    cliente: QueryClientContract = db.connection(),
    opciones: { bloquear?: boolean } = {},
): Promise<{ fila: FilaInstancia; config: ConfigSmartOlt; empresaId: number }> {
    const empresaId = exigirEmpresaActivaDelContexto(ctx)
    const fila = await leerFilaInstancia(id, cliente, opciones)
    if (!fila || !instanciaVisible(fila, empresaId)) {
        throw new NoEncontrado(`La instancia ${id} de SmartOLT no existe`)
    }
    const instancia = instanciaDesdeFila(fila)
    if (!instancia.config) {
        throw new ReglaNegocio(
            'No se pudo leer el token guardado de esta cuenta: vuelve a escribirlo',
            'token_ilegible',
        )
    }
    return { fila, config: instancia.config, empresaId }
}

export async function leerLectura(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<FilaLectura | null> {
    const fila = (await cliente.from(TABLA_LECTURAS).where('id', id).first()) as FilaLectura | null
    return fila ? { ...fila, id: Number(fila.id), instancia_id: Number(fila.instancia_id) } : null
}

export interface FilaBorrador {
    instancia_id: number
    paso: 'comparar' | 'red' | 'planes' | 'revisar'
    elecciones: Array<Record<string, unknown>>
    empresa_id: number | null
    lectura_id: number | null
    huella: string | null
    guardado_por_id: number | null
    guardado_en: Date
    version: number
}

export async function leerBorrador(instanciaId: number, cliente: QueryClientContract = db.connection()) {
    return ((await cliente.from(TABLA_BORRADORES).where('instancia_id', instanciaId).first()) ??
        null) as FilaBorrador | null
}

export interface VistaBorrador {
    instancia_id: number
    paso: FilaBorrador['paso']
    elecciones: Array<Record<string, unknown>>
    empresa_id: number | null
    lectura_id: number | null
    huella: string | null
    guardado_por: { id: number; nombre: string | null } | null
    guardado_en: string
    version: number
}

export async function vistaBorrador(
    fila: FilaBorrador,
    cliente: QueryClientContract = db.connection(),
): Promise<VistaBorrador> {
    return {
        instancia_id: Number(fila.instancia_id),
        paso: fila.paso,
        elecciones: fila.elecciones ?? [],
        empresa_id: fila.empresa_id === null ? null : Number(fila.empresa_id),
        lectura_id: fila.lectura_id === null ? null : Number(fila.lectura_id),
        huella: fila.huella,
        guardado_por:
            fila.guardado_por_id === null
                ? null
                : {
                      id: Number(fila.guardado_por_id),
                      nombre: await nombreUsuario(Number(fila.guardado_por_id), cliente),
                  },
        guardado_en: new Date(fila.guardado_en).toISOString(),
        version: fila.version,
    }
}

export interface ConfiguracionSmartOltVista {
    lectura_id: number
    huella: string
    leido_en: string
    /** quién pidió la lectura (null: el sistema o un usuario ya eliminado) */
    leido_por: { id: number; nombre: string | null } | null
    llamadas: number
    instancia: { id: number; nombre: string; compartida: boolean; empresa_id: number | null }
    empresa_id: number
    token_restringido: boolean
    token_restringido_origen: 'cuenta' | 'deteccion' | null
    presets_no_habilitados: string[]
    categorias: Record<TipoElemento, ResumenCategoria>
    olts: ElementoComparado[]
    puertos_pon: ElementoComparado[]
    vlans: ElementoComparado[]
    zonas: ElementoComparado[]
    planes: ElementoComparado[]
    ocultos: Array<
        Omit<Oculto, 'omitido_por_id' | 'omitido_en'> & { omitido_por: string | null; omitido_en: string }
    >
    solo_argos: Comparacion['solo_argos']
    onus: Comparacion['onus']
    borrador:
        | (VistaBorrador & {
              desde_lectura: { nuevos: number; cambiados: number; quitados: number; frase: string | null }
              elecciones_vigentes: number
              elecciones_descartadas: Array<{ tipo: string; smartolt_id: string; motivo: string }>
          })
        | null
}

/**
 * Pedido 11: el token restringido. SmartOLT no lo dice: vale lo marcado en la cuenta y, si no, se
 * sospecha cuando una OLT con VLAN de internet no devuelve ningún preset y otra de la misma cuenta sí
 * (SmartOLT los filtra por zona y VLAN del token). Sin ningún preset en toda la cuenta no se sospecha.
 */
function tokenRestringido(
    fila: FilaInstancia,
    datos: DatosSmartOlt,
): { valor: boolean; origen: 'cuenta' | 'deteccion' | null } {
    if (fila.token_restringido) return { valor: true, origen: 'cuenta' }
    // Una cuenta sin ningún preset (no los usa) no es una cuenta restringida: solo se sospecha si otra
    // OLT sí devuelve presets y esta ninguno.
    const sospecha =
        datos.presets.length > 0 &&
        datos.olts.some(
            (o) =>
                !datos.presets_no_habilitados.includes(o.id) &&
                datos.vlans.some((v) => v.olt_id === o.id && (v.scope === null || v.scope === 'internet')) &&
                !datos.presets.some((p) => p.olt_id === o.id),
        )
    return sospecha ? { valor: true, origen: 'deteccion' } : { valor: false, origen: null }
}

const NOMBRES_TIPO: Record<TipoElemento, [string, string]> = {
    olt: ['OLT', 'OLT'],
    puerto_pon: ['puerto PON', 'puertos PON'],
    vlan: ['VLAN', 'VLAN'],
    zona: ['zona', 'zonas'],
    plan: ['perfil de velocidad', 'perfiles de velocidad'],
}

/** Vista de una lectura (nueva o guardada) comparada con Argos hoy, con el borrador si hay. */
export async function vistaConfiguracion(
    fila: FilaInstancia,
    lectura: FilaLectura,
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ConfiguracionSmartOltVista> {
    const argos = await cargarArgos(cliente, Number(fila.id), empresaId)
    const comparacion = compararConArgos(lectura.datos, argos)
    let borradorVista: ConfiguracionSmartOltVista['borrador'] = null
    const borrador = await leerBorrador(Number(fila.id), cliente)
    if (borrador) {
        const anterior =
            borrador.lectura_id !== null && Number(borrador.lectura_id) !== lectura.id
                ? await leerLectura(Number(borrador.lectura_id), cliente)
                : null
        let nuevos = 0
        let cambiados = 0
        let quitados = 0
        const conteo = new Map<TipoElemento, number>()
        if (anterior) {
            const previa = compararConArgos(anterior.datos, { ...argos, omitidos: new Map() })
            const huellas = new Map(previa.elementos.map((e) => [`${e.tipo}:${e.smartolt_id}`, e.huella]))
            const actuales = new Set<string>()
            for (const e of comparacion.elementos) {
                const k = `${e.tipo}:${e.smartolt_id}`
                actuales.add(k)
                const h = huellas.get(k)
                if (h === undefined) {
                    e.cambio_desde_borrador = 'nuevo'
                    nuevos++
                    conteo.set(e.tipo, (conteo.get(e.tipo) ?? 0) + 1)
                } else if (h !== e.huella) {
                    e.cambio_desde_borrador = 'cambiado'
                    cambiados++
                }
            }
            for (const o of comparacion.ocultos) actuales.add(`${o.tipo}:${o.smartolt_id}`)
            quitados = [...huellas.keys()].filter((k) => !actuales.has(k)).length
        }
        const partes = [...conteo].map(
            ([tipo, n]) =>
                `${n} ${n === 1 ? NOMBRES_TIPO[tipo][0] : NOMBRES_TIPO[tipo][1]} ${n === 1 ? (GENERO[tipo].f ? 'nueva' : 'nuevo') : GENERO[tipo].f ? 'nuevas' : 'nuevos'}`,
        )
        if (cambiados) partes.push(`${cambiados} ${cambiados === 1 ? 'cambio' : 'cambios'}`)
        if (quitados) {
            partes.push(
                `${quitados} ${quitados === 1 ? 'elemento que ya no está' : 'elementos que ya no están'}`,
            )
        }
        const vigentes = new Map(
            comparacion.elementos.map((e) => [`${e.tipo === 'plan' ? 'plan' : e.tipo}:${e.smartolt_id}`, e]),
        )
        const descartadas: Array<{ tipo: string; smartolt_id: string; motivo: string }> = []
        let validas = 0
        for (const el of borrador.elecciones ?? []) {
            const tipo = String(el.tipo ?? '')
            const id = String(el.smartolt_id ?? '')
            const clave = `${tipo === 'plan_perfil' || tipo === 'plan_nuevo' ? 'plan' : tipo}:${id}`
            const actual = vigentes.get(clave)
            if (!actual) {
                descartadas.push({
                    tipo,
                    smartolt_id: id,
                    motivo: 'Ya no está en SmartOLT (o se omitió siempre)',
                })
            } else if (actual.cambio_desde_borrador === 'cambiado') {
                descartadas.push({ tipo, smartolt_id: id, motivo: 'Cambió en SmartOLT: revísala' })
            } else validas++
        }
        borradorVista = {
            ...(await vistaBorrador(borrador, cliente)),
            desde_lectura: {
                nuevos,
                cambiados,
                quitados,
                frase: partes.length ? `Desde entonces SmartOLT tiene ${partes.join(', ')}` : null,
            },
            elecciones_vigentes: validas,
            elecciones_descartadas: descartadas,
        }
    }
    const tr = tokenRestringido(fila, lectura.datos)
    const de = (tipo: TipoElemento) => comparacion.elementos.filter((e) => e.tipo === tipo)
    const ocultos = []
    for (const o of comparacion.ocultos) {
        ocultos.push({
            tipo: o.tipo,
            smartolt_id: o.smartolt_id,
            nombre: o.nombre,
            omitido_por: await nombreUsuario(o.omitido_por_id, cliente),
            omitido_en: new Date(o.omitido_en).toISOString(),
        })
    }
    return {
        lectura_id: lectura.id,
        huella: comparacion.huella,
        leido_en: new Date(lectura.leido_en).toISOString(),
        leido_por:
            lectura.leido_por_id === null
                ? null
                : {
                      id: Number(lectura.leido_por_id),
                      nombre: await nombreUsuario(Number(lectura.leido_por_id), cliente),
                  },
        llamadas: lectura.llamadas,
        instancia: {
            id: Number(fila.id),
            nombre: fila.nombre,
            compartida: fila.empresa_id === null,
            empresa_id: fila.empresa_id === null ? null : Number(fila.empresa_id),
        },
        empresa_id: empresaId,
        token_restringido: tr.valor,
        token_restringido_origen: tr.origen,
        presets_no_habilitados: lectura.datos.presets_no_habilitados,
        categorias: resumir(comparacion),
        olts: de('olt'),
        puertos_pon: de('puerto_pon'),
        vlans: de('vlan'),
        zonas: de('zona'),
        planes: de('plan'),
        ocultos,
        solo_argos: comparacion.solo_argos,
        onus: comparacion.onus,
        borrador: borradorVista,
    }
}

/**
 * `GET /integraciones/smartolt/instancias/:id/configuracion`: lee SmartOLT ahora (solo a pedido),
 * guarda la lectura y la devuelve comparada. Las lecturas de más de 7 días que nadie usa se borran
 * (son una copia de lo que dijo SmartOLT, no auditoría: cada llamada ya está en `audit.red`).
 */
export async function leerConfiguracion(
    ctx: ContextoAccion,
    instanciaId: number,
): Promise<ConfiguracionSmartOltVista> {
    const { fila, config, empresaId } = await instanciaParaTraer(ctx, instanciaId)
    const { datos, llamadas } = await leerSmartOlt(config)
    const [nueva] = (await db
        .table(TABLA_LECTURAS)
        .insert({
            instancia_id: instanciaId,
            empresa_id: empresaId,
            leido_por_id: ctx.actor.tipo === 'sistema' || ctx.actor.tipo === 'cliente' ? null : ctx.actor.id,
            huella_smartolt: huellaSmartOltDe(datos),
            datos: JSON.stringify(datos),
            llamadas,
        })
        .returning('*')) as FilaLectura[]
    await db
        .from(TABLA_LECTURAS)
        .where('instancia_id', instanciaId)
        .where('leido_en', '<', new Date(Date.now() - 7 * 86_400_000))
        .whereNotIn('id', (q) => q.from(TABLA_BORRADORES).whereNotNull('lectura_id').select('lectura_id'))
        .whereNotIn('id', (q) => q.from(TABLA_TRAIDAS).whereNotNull('lectura_id').select('lectura_id'))
        .delete()
    return vistaConfiguracion(
        fila,
        { ...nueva!, id: Number(nueva!.id), instancia_id: instanciaId },
        empresaId,
    )
}

/** Recalcula la huella de una lectura guardada contra Argos hoy (traer y simular). */
export async function compararLectura(
    cliente: QueryClientContract,
    instanciaId: number,
    lectura: FilaLectura,
    empresaId: number,
): Promise<Comparacion> {
    return compararConArgos(lectura.datos, await cargarArgos(cliente, instanciaId, empresaId))
}

export interface VistaOmitido {
    tipo: TipoElemento
    smartolt_id: string
    nombre: string | null
    omitido_por: string | null
    omitido_en: string
}

/** `GET …/instancias/:id/omitidos`: «Omitidos siempre (2) · volver a sugerir». No llama a SmartOLT. */
export async function listarOmitidos(ctx: ContextoAccion, instanciaId: number): Promise<VistaOmitido[]> {
    const empresaId = exigirEmpresaActivaDelContexto(ctx)
    const fila = await leerFilaInstancia(instanciaId)
    if (!fila || !instanciaVisible(fila, empresaId)) {
        throw new NoEncontrado(`La instancia ${instanciaId} de SmartOLT no existe`)
    }
    const filas = (await db.from(TABLA_OMITIDOS).where('instancia_id', instanciaId).orderBy('id')) as Array<{
        tipo: TipoElemento
        smartolt_id: string
        nombre: string | null
        omitido_por_id: number | null
        omitido_en: Date
    }>
    const salida: VistaOmitido[] = []
    for (const f of filas) {
        salida.push({
            tipo: f.tipo,
            smartolt_id: f.smartolt_id,
            nombre: f.nombre,
            omitido_por: await nombreUsuario(
                f.omitido_por_id === null ? null : Number(f.omitido_por_id),
                db.connection(),
            ),
            omitido_en: new Date(f.omitido_en).toISOString(),
        })
    }
    return salida
}

/** `GET …/instancias/:id/borrador`: la traída a medias de la cuenta, o 404 si no hay. */
export async function verBorrador(ctx: ContextoAccion, instanciaId: number): Promise<VistaBorrador> {
    const empresaId = exigirEmpresaActivaDelContexto(ctx)
    const fila = await leerFilaInstancia(instanciaId)
    if (!fila || !instanciaVisible(fila, empresaId)) {
        throw new NoEncontrado(`La instancia ${instanciaId} de SmartOLT no existe`)
    }
    const borrador = await leerBorrador(instanciaId)
    if (!borrador) throw new NoEncontrado('Esta cuenta no tiene una traída a medias')
    return vistaBorrador(borrador)
}

// ── P4: perfiles de autorización por nombre (PM, 3 dic 2026; contrato §10.5) ─────────────────

export interface PresetsDeOlt {
    olt: { id: number; smartolt_olt_id: string; nombre: string | null }
    /** false si la cuenta no tiene perfiles de autorización habilitados en SmartOLT */
    habilitados: boolean
    data: smartolt.PresetSmartOlt[]
}

/**
 * `GET /integraciones/smartolt/instancias/:id/olts/:olt_id/perfiles`: los presets de autorización de una
 * OLT leídos de SmartOLT (`get_authorization_presets?olt_id=`; una llamada en el presupuesto de la
 * cuenta, sin reintentos). `olt_id` es el id de Argos de la OLT de SmartOLT (`OltSmartOlt.id`). 404 si
 * la instancia no se ve o la OLT no es de ella; 409 `instancia_sin_token` si el token no se puede leer.
 */
export async function presetsDeOlt(
    ctx: ContextoAccion,
    instanciaId: number,
    oltRefId: number,
): Promise<PresetsDeOlt> {
    const empresaId = exigirEmpresaActivaDelContexto(ctx)
    const fila = await leerFilaInstancia(instanciaId)
    if (!fila || !instanciaVisible(fila, empresaId)) {
        throw new NoEncontrado(`La instancia ${instanciaId} de SmartOLT no existe`)
    }
    const olt = (await db
        .from(TABLA_OLTS)
        .where({ id: oltRefId, instancia_id: instanciaId })
        .select('id', 'smartolt_olt_id', 'nombre')
        .first()) as { id: number; smartolt_olt_id: string; nombre: string | null } | null
    if (!olt) throw new NoEncontrado(`La OLT ${oltRefId} no es de la instancia ${instanciaId}`)
    const config = instanciaDesdeFila(fila).config
    if (!config) {
        throw new Problema(
            409,
            'instancia_sin_token',
            'Instancia sin token',
            'El token de la instancia no se puede leer: vuelve a guardarlo',
        )
    }
    let presets: smartolt.PresetSmartOlt[] | null
    try {
        presets = await smartolt.presetsAutorizacion(config, olt.smartolt_olt_id)
    } catch (error) {
        throw errorDeLectura(error)
    }
    return {
        olt: { id: Number(olt.id), smartolt_olt_id: olt.smartolt_olt_id, nombre: olt.nombre },
        habilitados: presets !== null,
        data: presets ?? [],
    }
}
