import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { Conflicto, NoEncontrado, Problema } from '#shared/errores'
import type { Transaccion } from '#shared/domain_action'
import { LimiteExcedido, claveLimite, contarEnVentana } from '#core/limite_ventana'
import {
    evaluarFibra,
    limitesDeEmpresa,
    type EstadosFibra,
    type LimitesEfectivos,
    type LimitesFibra,
    type OrigenLimites,
    type PerfilSenal,
} from '#integraciones/equipos/limites_senal'
import { ErrorEquipos } from '#integraciones/equipos/http'
import { acsDeEmpresa, type AcsEmpresa } from '#integraciones/equipos/acs'
import {
    instanciaParaServicio,
    instanciasDeEmpresa,
    leerInstancia,
    type InstanciaSmartOlt,
} from '#integraciones/equipos/smartolt_instancias'
import * as smartolt from '#integraciones/equipos/smartolt'
import { contextoSistema } from '#shared/contexto'
import DetectarTr069SmartOlt from '#integraciones/equipos/actions/detectar_tr069_smartolt'
import { equipoDelCatalogo, guardarTipoOnu, type CapacidadesTarjeta } from '#integraciones/equipos/tipos_onu'
import {
    EquipoSinGestion,
    EquipoSinRespuesta,
    WifiInvalido,
    descubrirEquipo,
    equipoGestionado,
    type EquipoGestionado,
} from '#integraciones/equipos/equipos'

/**
 * TR-069 de SmartOLT junto al ACS de la empresa (`contratos/equipos-olt-acs.md` §10; decisiones del PM
 * del 3 dic 2026: P3 cambia y «pueden coexistir ambos»).
 *
 * La fuente se elige **por servicio y equipo**, nunca por empresa:
 *
 * | Equipo | Fuente |
 * | --- | --- |
 * | ONU en SmartOLT, cuenta con `tr069` y la ONU con TR-069 activo | `smartolt_tr069` |
 * | ONU en SmartOLT sin TR-069 de SmartOLT, la empresa con ACS operativo y el equipo en el ACS | `acs` (respaldo) |
 * | ONU en SmartOLT sin lo anterior | `smartolt_omci` (estado, señal, reinicio; sin Wi-Fi) |
 * | `cpe_wireless` o `router_tr069` (o cualquier equipo solo en el ACS) | `acs` |
 *
 * Cada lectura de SmartOLT va a `audit.red` (`smartolt.ts`) y cuenta en el presupuesto de su cuenta.
 */

export type FuenteEquipo = 'smartolt_tr069' | 'acs' | 'smartolt_omci'

/**
 * ¿La cuenta trabaja con su TR-069 integrado? Operativa y con la marca `tr069` (detectada o puesta a
 * mano), o con un perfil TR-069 configurado y sin apagado a mano: entonces Argos lo activa en cada ONT
 * que aprovisiona (§10.3).
 */
export function usaTr069(i: InstanciaSmartOlt | null | undefined): boolean {
    return Boolean(i?.operativa && (i.tr069 || (i.tr069Perfil && !i.tr069Bloqueado)))
}

/** ¿Alguna instancia que ve la empresa usa el TR-069 de SmartOLT? (marca `equipos.wifi`) */
export async function smartoltTr069DeEmpresa(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<boolean> {
    const instancias = await instanciasDeEmpresa(empresaId, cliente)
    return instancias.some((i) => usaTr069(i))
}

/**
 * Una ONU de la cuenta respondió por el TR-069 integrado: enciende la marca `tr069` si no está ni se
 * apagó a mano (`smartolt.detectar_tr069`, en su propia transacción: es un hecho observado aunque quien
 * llama se revierta). Devuelve true si la cuenta quedó con la marca.
 */
export async function detectarTr069(
    instancia: InstanciaSmartOlt,
    servicioId: number,
    evidencia: string,
): Promise<boolean> {
    if (instancia.tr069) return true
    if (instancia.tr069Bloqueado) return false
    await new DetectarTr069SmartOlt().execute(
        { instancia_id: instancia.id, servicio_id: servicioId, evidencia },
        contextoSistema('worker'),
    )
    instancia.tr069 = true
    return true
}

/** La instancia del equipo (la guardada o la de §4.2 sin buscar). */
export async function instanciaDeEquipo(
    equipo: EquipoGestionado,
    cliente: QueryClientContract = db.connection(),
): Promise<InstanciaSmartOlt | null> {
    if (!equipo.smartolt_external_id) return null
    if (equipo.smartolt_instancia_id !== null) return leerInstancia(equipo.smartolt_instancia_id, cliente)
    const eleccion = await instanciaParaServicio(
        { id: equipo.servicio_id, empresa_id: equipo.empresa_id },
        null,
        { cliente },
    )
    return eleccion.instancia
}

export interface ResolucionFuente {
    fuente: FuenteEquipo | null
    equipo: EquipoGestionado | null
    instancia: InstanciaSmartOlt | null
    acs: AcsEmpresa
    /** lo que dijo SmartOLT del TR-069 de la ONU (leído ahora o lo último guardado) */
    estado_tr069: smartolt.EstadoTr069 | null
    detalle: smartolt.DetalleOnu | null
}

/** Guarda lo que SmartOLT dijo del TR-069 de la ONU (lo observado; no decide nada sin volver a leer). */
export async function guardarEstadoTr069(
    servicioId: number,
    estado: smartolt.EstadoTr069,
    cliente: QueryClientContract = db.connection(),
): Promise<void> {
    await cliente
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicioId)
        .update({ smartolt_tr069: estado, smartolt_tr069_leido_en: new Date() })
}

/**
 * La fuente del equipo de un servicio (§10.2). Con `leer`, pregunta a SmartOLT (`get_onu_details`, una
 * llamada) si la ONU tiene TR-069 activo y lo guarda; sin `leer`, usa lo último guardado (la ficha
 * del servicio no llama a nadie). Con `descubrir`, busca una vez el equipo de un servicio viejo.
 */
export async function resolverFuente(
    servicioId: number,
    empresaId: number,
    opciones: { leer: boolean; descubrir?: boolean; cliente?: QueryClientContract } = { leer: false },
): Promise<ResolucionFuente> {
    const cliente = opciones.cliente ?? db.connection()
    const acs = await acsDeEmpresa(empresaId, cliente)
    let equipo = await equipoGestionado(servicioId, empresaId, cliente)
    if (!equipo && opciones.descubrir) equipo = await descubrirEquipo(servicioId, empresaId, cliente)
    const base = { equipo, acs, instancia: null, estado_tr069: null, detalle: null }
    if (!equipo) return { ...base, fuente: null }
    const enAcs = Boolean(equipo.acs_device_id && acs.operativo)
    if (!equipo.smartolt_external_id) return { ...base, fuente: enAcs ? 'acs' : null }

    const instancia = await instanciaDeEquipo(equipo, cliente)
    let estado: smartolt.EstadoTr069 | null = null
    let detalle: smartolt.DetalleOnu | null = null
    if (instancia?.operativa && instancia.config && instancia.tr069) {
        if (opciones.leer) {
            detalle = await smartolt.detalles(instancia.config, equipo.smartolt_external_id, servicioId)
            if (detalle) {
                estado = smartolt.estadoTr069(detalle)
                await guardarEstadoTr069(servicioId, estado, cliente)
            }
        } else {
            const fila = (await cliente
                .from('integraciones.equipos_servicio')
                .where('servicio_id', servicioId)
                .select('smartolt_tr069')
                .first()) as { smartolt_tr069: smartolt.EstadoTr069 | null } | null
            estado = fila?.smartolt_tr069 ?? null
        }
    } else if (instancia?.operativa && instancia.config && opciones.leer) {
        detalle = await smartolt.detalles(instancia.config, equipo.smartolt_external_id, servicioId)
        // detección (§10.3): la ONU dice TR-069 activo y su Wi-Fi responde por el TR-069 integrado
        if (detalle && !instancia.tr069Bloqueado && smartolt.estadoTr069(detalle) === 'activo') {
            try {
                await smartolt.ajustesWifi(instancia.config, equipo.smartolt_external_id, servicioId)
                await detectarTr069(instancia, servicioId, 'get_wifi_settings')
                estado = 'activo'
            } catch (error) {
                if (!(error instanceof smartolt.ErrorSmartOlt)) throw error
                if (smartolt.CODIGOS_NO_INTEGRADO.includes(error.codigo ?? '')) estado = 'no_integrado'
            }
            if (estado) await guardarEstadoTr069(servicioId, estado, cliente)
        }
    }
    if (detalle?.onu_type_name) await guardarTipoOnu(servicioId, detalle.onu_type_name, cliente)
    const conTr069 = Boolean(instancia?.operativa && instancia.tr069)
    // sin lectura guardada en una cuenta con TR-069: se espera SmartOLT (la siguiente lectura lo confirma)
    const tr069Usable = conTr069 && (estado === null || estado === 'activo' || estado === 'sin_conexion')
    const fuente: FuenteEquipo | null = tr069Usable
        ? 'smartolt_tr069'
        : enAcs
          ? 'acs'
          : instancia?.operativa
            ? 'smartolt_omci'
            : null
    return { equipo, acs, instancia, estado_tr069: estado, detalle, fuente }
}

// ── Errores de SmartOLT para la persona ──────────────────────────────────────────────────────

/** 409 `equipo_fuera_de_linea`: SmartOLT tiene la ONU fuera de línea o sin sesión en su ACS. */
export class EquipoFueraDeLinea extends Conflicto {
    constructor(detalle: string) {
        super(detalle, 'equipo_fuera_de_linea', 'El equipo no está en línea')
    }
}

/** 409 `equipo_ocupado`: otra operación está cambiando la ONU o leyendo sus equipos conectados. */
export class EquipoOcupado extends Conflicto {
    constructor() {
        super(
            'SmartOLT está haciendo otra operación en esta ONU: vuelve a intentarlo en unos segundos',
            'equipo_ocupado',
            'Equipo ocupado',
        )
    }
}

/** Traduce un error de SmartOLT de una operación TR-069 u OMCI a un problema para la persona. */
export function problemaDeSmartOlt(error: unknown): Problema {
    if (error instanceof Problema) return error
    if (error instanceof smartolt.ErrorSmartOlt) {
        const c = error.codigo ?? ''
        if (smartolt.CODIGOS_NO_INTEGRADO.includes(c)) {
            return new EquipoSinGestion(
                null,
                'La ONU no tiene activo el TR-069 de SmartOLT (perfil integrado): actívalo en SmartOLT',
            )
        }
        if (c === 'onu_offline') return new EquipoFueraDeLinea('SmartOLT tiene la ONU fuera de línea')
        if (c === 'tr069_device_not_connected' || c === 'tr069_unable_to_process_command') {
            return new EquipoFueraDeLinea('La ONU no responde al TR-069 de SmartOLT')
        }
        if (c === 'onu_busy' || c === 'already_a_request_in_progress') return new EquipoOcupado()
        if (c === 'wifi_settings_onu_limit') {
            return new LimiteExcedido(
                'demasiados_cambios_wifi',
                'Demasiados cambios de Wi-Fi',
                'SmartOLT acepta 5 cambios de Wi-Fi por ONU en una hora: vuelve a intentarlo más tarde',
                3600,
            )
        }
        if (
            [
                'invalid_ssid',
                'invalid_password',
                'ssid_required',
                'password_required',
                'duplicate_ssid_same_radio',
                'wifi_band_not_found',
                'wifi_mesh_backhaul_managed_by_cpe',
            ].includes(c)
        ) {
            return new WifiInvalido([
                {
                    field: c.includes('password') ? 'clave' : c.includes('band') ? 'banda' : 'ssid',
                    rule: c,
                    message: error.message,
                },
            ])
        }
        if (error.status === 429) {
            return new LimiteExcedido(
                'smartolt_limite',
                'Límite de SmartOLT',
                error.message,
                error.retryAfter ?? 600,
            )
        }
        if (error.status === 403) {
            return new Problema(403, 'smartolt_acceso_negado', 'SmartOLT negó el acceso', error.message)
        }
        return new Problema(502, 'smartolt_no_responde', 'SmartOLT no respondió bien', error.message)
    }
    if (error instanceof ErrorEquipos) return new EquipoSinRespuesta(error.message)
    throw error
}

// ── Diagnóstico (lectura para el panel) ──────────────────────────────────────────────────────

export interface ProblemaEquipo {
    codigo: string
    severidad: 'critico' | 'aviso' | 'info'
    mensaje: string
}

export interface VistaTr069 {
    servicio_id: number
    fuente: FuenteEquipo | null
    instancia: { id: number; nombre: string; tr069: boolean } | null
    onu: {
        onu_external_id: string
        /** tipo de ONU según SmartOLT (`onu_type_name`) */
        modelo: string | null
        /** SmartOLT no reconoce el modelo (tipo genérico); null si no se sabe */
        generica: boolean | null
        estado: string | null
        senal: string | null
        tr069: smartolt.EstadoTr069 | null
        perfil_tr069: string | null
        wan: string | null
    } | null
    /** lo que puede el modelo (catálogo `get_onu_types`); null = no se sabe (Q7) */
    capacidades: CapacidadesTarjeta
    /** la ONU en la web de su cuenta de SmartOLT (Q7); nunca lleva el token */
    url_smartolt: string | null
    /** niveles ópticos de la ONU (PM, 4 dic 2026); null sin ONU en SmartOLT */
    senal: VistaSenal | null
    wifi: smartolt.AjustesWifi | null
    historial: smartolt.HistorialEstado | null
    problemas: ProblemaEquipo[]
    leido_en: string
}

/**
 * Niveles de la ONU por servicio. `guardada`: lo que SmartOLT guardó en `get_onu_details` (recepción
 * en la ONU y en la OLT; sin llamada extra). `vivo` («Leer ahora», `vivo=true`): además
 * `get_onu_full_status_info` desde la OLT (transmisión, temperatura y potencia óptica de CATV), una vez
 * por servicio y minuto; SmartOLT lo pide solo a pedido, nunca en sondeo. Lo que SmartOLT no da va en
 * null: el voltaje y el nivel de RF de CATV no existen en su API para una ONU.
 */
export interface VistaSenal {
    /** `Very good`, `Warning`, `Critical` (SmartOLT) */
    calidad: string | null
    /** recepción en la ONU (1490 nm) */
    rx_onu_dbm: number | null
    /** recepción en la OLT de lo que manda la ONU (1310 nm) */
    rx_olt_dbm: number | null
    /** transmisión de la ONU (solo en vivo y si la OLT lo informa) */
    tx_dbm: number | null
    temperatura_c: number | null
    /** potencia óptica de CATV que recibe la ONU (solo en vivo y si la OLT lo informa) */
    catv_rx_dbm: number | null
    /** cada nivel evaluado con los límites de fibra de la empresa (§10.14); null sin valor */
    estados: EstadosFibra
    /** los límites con que se evaluó: el panel no lleva límites propios */
    limites: { tecnologia: 'fibra'; perfil: PerfilSenal; origen: OrigenLimites; valores: LimitesFibra }
    lectura: 'guardada' | 'vivo'
    leido_en: string
    /** por qué no hay lectura en vivo (límite de una por minuto o SmartOLT no respondió) */
    aviso: string | null
}

/** Segundos entre dos lecturas de niveles en vivo de un servicio. */
export const NIVELES_CADA_S = 60

async function senalDe(
    servicioId: number,
    detalle: smartolt.DetalleOnu,
    inst: InstanciaSmartOlt | null,
    externo: string,
    vivo: boolean,
    limites: LimitesEfectivos<'fibra'>,
): Promise<VistaSenal> {
    const senal = await lecturaSenal(servicioId, detalle, inst, externo, vivo, limites)
    senal.estados = evaluarFibra(senal, limites.valores)
    return senal
}

async function lecturaSenal(
    servicioId: number,
    detalle: smartolt.DetalleOnu,
    inst: InstanciaSmartOlt | null,
    externo: string,
    vivo: boolean,
    limites: LimitesEfectivos<'fibra'>,
): Promise<VistaSenal> {
    const senal: VistaSenal = {
        calidad: detalle.signal,
        rx_onu_dbm: detalle.senal_1490_dbm,
        rx_olt_dbm: detalle.senal_1310_dbm,
        tx_dbm: null,
        temperatura_c: null,
        catv_rx_dbm: null,
        estados: { rx_onu: null, rx_olt: null, tx: null, temperatura: null, catv_rx: null },
        limites: {
            tecnologia: 'fibra',
            perfil: limites.perfil,
            origen: limites.origen,
            valores: limites.valores,
        },
        lectura: 'guardada',
        leido_en: new Date().toISOString(),
        aviso: null,
    }
    if (!vivo || !inst?.operativa || !inst.config) return senal
    try {
        const limite = await contarEnVentana(claveLimite('equipo_niveles', servicioId), NIVELES_CADA_S)
        if (limite.cuenta > 1) {
            senal.aviso = `Los niveles en vivo se leen una vez por minuto: otra vez en ${limite.reiniciaEnS} s`
            return senal
        }
    } catch {
        // sin Redis se lee igual (SmartOLT tiene su propio límite)
    }
    try {
        const n = await smartolt.nivelesEnVivo(inst.config, externo, servicioId)
        senal.rx_onu_dbm = n.rx_onu_dbm ?? senal.rx_onu_dbm
        senal.rx_olt_dbm = n.rx_olt_dbm ?? senal.rx_olt_dbm
        senal.tx_dbm = n.tx_dbm
        senal.temperatura_c = n.temperatura_c
        senal.catv_rx_dbm = n.catv_rx_dbm
        senal.lectura = 'vivo'
        senal.leido_en = new Date().toISOString()
    } catch (error) {
        if (!(error instanceof smartolt.ErrorSmartOlt || error instanceof ErrorEquipos)) throw error
        senal.aviso = `SmartOLT no dio los niveles en vivo: ${error.message}`
    }
    return senal
}

const NOMBRE_RX = { rx_onu: 'en la ONU', rx_olt: 'en la OLT' } as const

/**
 * Problemas de señal (§10.14): con los niveles en dBm, los límites de fibra de la empresa (la peor
 * recepción manda); sin ningún nivel de recepción, la calidad que da SmartOLT. Además transmisión,
 * temperatura y CATV óptico cuando se leyeron en vivo.
 */
export function problemasDeSenal(detalle: smartolt.DetalleOnu, senal: VistaSenal | null): ProblemaEquipo[] {
    const p: ProblemaEquipo[] = []
    const e = senal?.estados
    const conDbm = Boolean(senal && (senal.rx_onu_dbm !== null || senal.rx_olt_dbm !== null))
    if (e && conDbm) {
        const donde = (ks: Array<'rx_onu' | 'rx_olt'>) => ks.map((k) => NOMBRE_RX[k]).join(' y ')
        const con = (estado: string) => (['rx_onu', 'rx_olt'] as const).filter((k) => e[k] === estado)
        const mal = con('mal')
        const aviso = con('aviso')
        const saturada = con('saturada')
        if (mal.length > 0) {
            p.push({
                codigo: 'senal_critica',
                severidad: 'critico',
                mensaje: `Señal óptica crítica ${donde(mal)}`,
            })
        } else if (aviso.length > 0) {
            p.push({ codigo: 'senal_baja', severidad: 'aviso', mensaje: `Señal óptica baja ${donde(aviso)}` })
        }
        if (saturada.length > 0) {
            p.push({
                codigo: 'senal_saturada',
                severidad: 'aviso',
                mensaje: `Señal óptica demasiado fuerte ${donde(saturada)}: falta atenuación`,
            })
        }
    } else {
        const calidad = (detalle.signal ?? '').toLowerCase()
        if (calidad === 'critical') {
            p.push({ codigo: 'senal_critica', severidad: 'critico', mensaje: 'Señal óptica crítica' })
        } else if (calidad === 'warning') {
            p.push({ codigo: 'senal_baja', severidad: 'aviso', mensaje: 'Señal óptica baja' })
        }
    }
    if (e?.tx === 'aviso') {
        p.push({
            codigo: 'tx_fuera_de_rango',
            severidad: 'aviso',
            mensaje: 'La potencia de transmisión de la ONU está fuera de rango',
        })
    }
    if (e?.temperatura === 'mal') {
        p.push({
            codigo: 'temperatura_critica',
            severidad: 'critico',
            mensaje: 'La ONU está demasiado caliente',
        })
    } else if (e?.temperatura === 'aviso') {
        p.push({
            codigo: 'temperatura_alta',
            severidad: 'aviso',
            mensaje: 'La temperatura de la ONU está alta',
        })
    }
    if (e?.catv_rx === 'mal') {
        p.push({ codigo: 'catv_baja', severidad: 'critico', mensaje: 'La señal óptica de CATV es muy baja' })
    } else if (e?.catv_rx === 'aviso') {
        p.push({ codigo: 'catv_baja', severidad: 'aviso', mensaje: 'La señal óptica de CATV está baja' })
    } else if (e?.catv_rx === 'saturada') {
        p.push({
            codigo: 'catv_alta',
            severidad: 'aviso',
            mensaje: 'La señal óptica de CATV está demasiado alta',
        })
    }
    return p
}

/** Caídas en 24 h desde las que se avisa. */
export const CAIDAS_AVISO = 3

/**
 * Problemas que Argos deriva de lo que da la API de SmartOLT (la API no tiene una lista de
 * «problemas» propia: sin confirmar). Reglas en el contrato §10.6.
 */
export function problemasDe(
    detalle: smartolt.DetalleOnu | null,
    estado: smartolt.EstadoTr069 | null,
    cuentaTr069: boolean,
    wifi: smartolt.AjustesWifi | null,
    historial: smartolt.HistorialEstado | null,
    senal: VistaSenal | null = null,
): ProblemaEquipo[] {
    const p: ProblemaEquipo[] = []
    if (detalle) {
        const st = (detalle.status ?? '').toLowerCase()
        if (st === 'los') {
            p.push({
                codigo: 'onu_los',
                severidad: 'critico',
                mensaje: 'La ONU no recibe luz (LOS): revisa la fibra',
            })
        } else if (st === 'power fail') {
            p.push({
                codigo: 'onu_sin_energia',
                severidad: 'critico',
                mensaje: 'La ONU se quedó sin energía',
            })
        } else if (st && st !== 'online') {
            p.push({
                codigo: 'onu_fuera_de_linea',
                severidad: 'critico',
                mensaje: 'La ONU está fuera de línea',
            })
        }
        if ((detalle.administrative_status ?? '').toLowerCase() === 'disabled') {
            p.push({
                codigo: 'onu_deshabilitada',
                severidad: 'aviso',
                mensaje: 'La ONU está deshabilitada en SmartOLT',
            })
        }
        p.push(...problemasDeSenal(detalle, senal))
        if (detalle.resync_fallido) {
            p.push({
                codigo: 'resync_fallido',
                severidad: 'aviso',
                mensaje: 'La última resincronización de la configuración de la ONU falló en SmartOLT',
            })
        }
    }
    if (cuentaTr069) {
        if (estado === 'apagado') {
            p.push({
                codigo: 'tr069_apagado',
                severidad: 'aviso',
                mensaje: 'La ONU no tiene TR-069 activo en SmartOLT',
            })
        } else if (estado === 'no_integrado') {
            p.push({
                codigo: 'tr069_no_integrado',
                severidad: 'aviso',
                mensaje: 'El perfil TR-069 de la ONU no es el integrado de SmartOLT',
            })
        } else if (estado === 'sin_conexion') {
            p.push({
                codigo: 'tr069_sin_conexion',
                severidad: 'aviso',
                mensaje: 'La ONU tiene TR-069 activo pero todavía no se conectó al ACS de SmartOLT',
            })
        }
    }
    if (wifi) {
        if (wifi.pendiente) {
            p.push({
                codigo: 'wifi_cambio_pendiente',
                severidad: 'info',
                mensaje: 'Un cambio de Wi-Fi aún no llega a la ONU',
            })
        }
        if (wifi.aviso) p.push({ codigo: 'wifi_sin_lectura_en_vivo', severidad: 'info', mensaje: wifi.aviso })
        for (const r of wifi.redes.filter((x) => x.principal && !x.habilitada)) {
            p.push({
                codigo: 'wifi_red_apagada',
                severidad: 'aviso',
                mensaje: `La red de ${r.banda} GHz está apagada`,
            })
        }
        for (const r of wifi.redes.filter((x) => x.principal && x.seguridad === 'Open-system')) {
            p.push({
                codigo: 'wifi_sin_clave',
                severidad: 'aviso',
                mensaje: `La red de ${r.banda} GHz no tiene clave`,
            })
        }
    }
    if (historial && historial.interrupciones >= CAIDAS_AVISO) {
        p.push({
            codigo: 'caidas_24h',
            severidad: 'aviso',
            mensaje: `La ONU se cayó ${historial.interrupciones} veces en las últimas 24 h`,
        })
    }
    return p
}

/**
 * `GET /servicios/:id/equipo/tr069` (§10.5): fuente del equipo, Wi-Fi y problemas. Llama a SmartOLT
 * solo si el equipo es una ONU de una instancia operativa: `get_onu_details` siempre, y con TR-069
 * activo `get_wifi_settings` (lo guardado; `vivo` pide `live=1`) y `get_onu_status_history` (24 h).
 * Con fuente `acs`, no llama a SmartOLT ni al ACS (el estado del ACS sale de `GET /servicios/:id/equipo`).
 */
export async function diagnosticoTr069(
    servicioId: number,
    empresaId: number,
    opciones: { vivo: boolean },
): Promise<VistaTr069> {
    let r: ResolucionFuente
    try {
        r = await resolverFuente(servicioId, empresaId, { leer: true, descubrir: true })
    } catch (error) {
        throw problemaDeSmartOlt(error)
    }
    if (!r.equipo || r.fuente === null) {
        throw new EquipoSinGestion(
            null,
            'Argos no gestiona el equipo de este servicio por SmartOLT ni por el ACS',
        )
    }
    const inst = r.instancia
    let wifi: smartolt.AjustesWifi | null = null
    let historial: smartolt.HistorialEstado | null = null
    let estado = r.estado_tr069
    const externo = r.equipo.smartolt_external_id
    const catalogo = await equipoDelCatalogo(servicioId)
    if (externo && inst?.operativa && inst.config) {
        const caps = catalogo.capacidades
        if (inst.tr069 && estado === 'activo' && caps.wifi !== false) {
            try {
                wifi = await smartolt.ajustesWifi(inst.config, externo, servicioId, opciones.vivo)
            } catch (error) {
                if (
                    error instanceof smartolt.ErrorSmartOlt &&
                    smartolt.CODIGOS_NO_INTEGRADO.includes(error.codigo ?? '')
                ) {
                    estado = 'no_integrado'
                    await guardarEstadoTr069(servicioId, estado)
                } else if (!(error instanceof smartolt.ErrorSmartOlt || error instanceof ErrorEquipos)) {
                    throw error
                }
            }
        }
        historial = await smartolt.historialEstado(inst.config, externo, servicioId).catch(() => null)
    }
    const fuente: FuenteEquipo | null =
        estado === 'no_integrado'
            ? r.equipo.acs_device_id && r.acs.operativo
                ? 'acs'
                : 'smartolt_omci'
            : r.fuente
    const tarjeta = { ...catalogo.tarjeta, bandas: [...catalogo.tarjeta.bandas] }
    // lo leído de la ONU manda sobre el catálogo (nunca en una genérica: no se lee su Wi-Fi)
    const leidas = [...new Set((wifi?.redes ?? []).filter((x) => x.principal).map((x) => x.banda))]
    if (leidas.length > 0 && catalogo.capacidades.generica !== true) {
        tarjeta.wifi = true
        tarjeta.bandas = (['2.4', '5'] as const).filter(
            (b) => leidas.includes(b) || tarjeta.bandas.includes(b),
        )
    }
    const modelo = r.detalle?.onu_type_name ?? catalogo.capacidades.modelo
    const vistaSenal =
        externo && r.detalle
            ? await senalDe(
                  servicioId,
                  r.detalle,
                  inst,
                  externo,
                  opciones.vivo,
                  await limitesDeEmpresa(empresaId, 'fibra'),
              )
            : null
    return {
        servicio_id: servicioId,
        fuente,
        instancia: inst ? { id: inst.id, nombre: inst.nombre, tr069: inst.tr069 } : null,
        onu:
            externo && r.detalle
                ? {
                      onu_external_id: externo,
                      modelo,
                      generica: catalogo.capacidades.generica,
                      estado: r.detalle.status,
                      senal: r.detalle.signal,
                      tr069: estado,
                      perfil_tr069: r.detalle.tr069_profile,
                      wan: r.detalle.wan_mode,
                  }
                : null,
        capacidades: tarjeta,
        url_smartolt: externo && inst?.config ? smartolt.enlaceOnu(inst.config, externo) : null,
        senal: vistaSenal,
        wifi,
        historial,
        problemas: problemasDe(r.detalle, estado, Boolean(inst?.tr069), wifi, historial, vistaSenal),
        leido_en: new Date().toISOString(),
    }
}

/**
 * `GET /servicios/:id/equipo/hosts` (§10.5): los equipos conectados, en vivo por el TR-069 de SmartOLT.
 * Solo con fuente `smartolt_tr069` y la ONU con TR-069 activo; `409 equipo_sin_gestion` si no.
 */
export async function hostsDelEquipo(servicioId: number, empresaId: number): Promise<smartolt.HostLan[]> {
    try {
        const r = await resolverFuente(servicioId, empresaId, { leer: true })
        if (r.fuente !== 'smartolt_tr069' || !r.instancia?.config || !r.equipo?.smartolt_external_id) {
            throw new EquipoSinGestion(
                null,
                'Los equipos conectados solo se leen por el TR-069 de SmartOLT y esta ONU no lo tiene activo',
            )
        }
        if (r.estado_tr069 !== 'activo') {
            throw new EquipoFueraDeLinea('La ONU todavía no se conectó al TR-069 de SmartOLT')
        }
        return await smartolt.hostsRouter(r.instancia.config, r.equipo.smartolt_external_id, servicioId)
    } catch (error) {
        throw problemaDeSmartOlt(error)
    }
}

// ── Acciones sobre la ONU (panel) ─────────────────────────────────────────────────────────────

/** El servicio (bloqueado) de una acción sobre su equipo; fija entidad y empresa de la auditoría. */
export async function servicioDelEquipo(
    t: Transaccion,
    servicioId: number,
): Promise<{ empresa_id: number; cliente_id: number }> {
    t.fijarEntidad('servicio', servicioId)
    const fila = (await t.trx
        .from('core.servicios')
        .where('id', servicioId)
        .forUpdate()
        .select('empresa_id', 'cliente_id')
        .first()) as { empresa_id: number; cliente_id: number } | null
    if (!fila) throw new NoEncontrado(`El servicio ${servicioId} no existe`)
    t.fijarEmpresa(Number(fila.empresa_id))
    return { empresa_id: Number(fila.empresa_id), cliente_id: Number(fila.cliente_id) }
}

export interface SalidaAccionEquipo {
    accion: 'reiniciar' | 'restaurar' | 'reaplicar'
    /** SmartOLT la puso en cola detrás de otras acciones de la ONU: aún no está hecha */
    encolada: boolean
    mensaje: string | null
}

/** Reiniciar, restaurar o volver a aplicar la configuración de la ONU por SmartOLT (por la OLT; no pide TR-069). */
export async function accionOnuDelServicio(
    t: Transaccion,
    servicioId: number,
    accion: 'reiniciar' | 'restaurar' | 'reaplicar',
): Promise<SalidaAccionEquipo> {
    const servicio = await servicioDelEquipo(t, servicioId)
    let r: smartolt.ResultadoAccionOnu
    try {
        const res = await resolverFuente(servicioId, servicio.empresa_id, {
            leer: false,
            descubrir: true,
            cliente: t.trx,
        })
        const externo = res.equipo?.smartolt_external_id
        if (!externo || !res.instancia?.operativa || !res.instancia.config) {
            throw new EquipoSinGestion(
                null,
                'Solo se reinicia, restaura o vuelve a aplicar la configuración de una ONU de una instancia de SmartOLT encendida y probada',
            )
        }
        const hacer = {
            reiniciar: smartolt.reiniciar,
            restaurar: smartolt.restaurarFabrica,
            reaplicar: smartolt.resincronizar,
        }[accion]
        r = await hacer(res.instancia.config, externo, servicioId)
    } catch (error) {
        throw problemaDeSmartOlt(error)
    }
    await t.trx.from('integraciones.equipos_lecturas').where('servicio_id', servicioId).delete()
    if (accion === 'restaurar') {
        await t.trx
            .from('integraciones.equipos_servicio')
            .where('servicio_id', servicioId)
            .update({ smartolt_tr069: null, smartolt_tr069_leido_en: null })
    }
    t.anotarAuditoria({ fuente: 'smartolt_omci', encolada: r.encolada })
    await t.emit('equipo.accion_realizada', {
        servicio_id: servicioId,
        empresa_id: servicio.empresa_id,
        cliente_id: servicio.cliente_id,
        accion,
        fuente: 'smartolt_omci',
        encolada: r.encolada,
    })
    return { accion, encolada: r.encolada, mensaje: r.mensaje }
}
