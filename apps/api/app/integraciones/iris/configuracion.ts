import db from '@adonisjs/lucid/services/db'
import { capacidadesIris, type CapacidadesIris } from '#integraciones/equipos/equipos'
import logger from '@adonisjs/core/services/logger'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { Transaccion } from '#shared/domain_action'
import { descifrar } from '#shared/cifrado'
import { MASCARA } from '#shared/enmascarar'
import { ConflictoVersion } from '#shared/errores'
import { urlPublicaApi } from '#integraciones/horus/panel'
import { versionInstalada } from '#monitoreo/version'

/**
 * Configuración del conector Iris (`integraciones.iris_conector`, una sola fila), editable desde el
 * panel (`iris.configurar`). Contrato `contratos/iris.md` §1 (mismo patrón que Horus §1).
 *
 * - **Apagado por defecto.** Sin fila, o con `activo = false`, Argos no llama a Iris, no le envía
 *   webhooks y no acepta tickets de autologin de un conector preparado con enlace.
 * - **Sin caché.** Se lee de la base en cada uso (pocas llamadas: "Ver en Iris", envíos de
 *   webhooks), así no hay nada que invalidar (regla 5).
 * - Los secretos en claro nunca salen del proceso: la vista del panel los muestra como `***`.
 */

export const TABLA_CONECTOR_IRIS = 'integraciones.iris_conector'
/** Receptor de webhooks Iris → Argos (reservado: el contrato 0.2.0 aún no define eventos de Iris). */
export const RUTA_RECEPTOR_IRIS = '/api/v1/integraciones/iris/webhook'
/** Formato del token de Iris para Argos (§1.2): `iris_pat_<32B base62>`. */
export const FORMATO_TOKEN_IRIS = /^iris_pat_[A-Za-z0-9]{16,}$/

/**
 * Versión del contrato `contratos/iris.md` que habla este Argos. Sale en el canje y en
 * `GET /integraciones/iris/estado` como `contrato` (0.5.0, «Versión y compatibilidad»).
 */
// 0.12.0 (A6, 21 nov): con la 0.9.0 completa del lado de Argos (bienvenida con seguimiento, avisos de
// soporte, `capacidades`, y A32, A33 y A35 con su error de «sin capacidad» porque Argos no tiene SmartOLT
// ni ACS: `capacidades.aprovisionamiento` en false) y 0.10.0 a 0.12.0 ya en main (A38–A48, `X-Iris-Contacto`).
// Entonces no 0.12.1: la clave del consentimiento por número todavía usaba sha256 (0.12.1 pide HMAC con el secreto
// del receptor) y el portal no mandaba `X-Iris-Contacto` en §11.
// 0.14.3 (A6, 23 nov): verificado contra el contrato pieza por pieza (README, «Contrato 0.14.3 anunciado»).
// 0.12.1: huella HMAC del número (#285) y `X-Iris-Contacto` del portal (#283). 0.13.0: caídas 3 en 60 min
// por empresa, `red.falla_general_*` a Iris (`EVENTOS_DESDE_0130`), `GET /incidentes-red/:id/servicios`
// auditada y gestiones de cobro. 0.14.0: inventario y vínculos de técnicos (#306), sin retroceso y
// `contrato_no_soportado`. 0.14.1: titular empresa (#309). 0.14.2: actor `sistema`, capacidades de Iris
// y adjuntos del portal sin HEIC ni WebP (#311, #310). 0.14.3: bloque E, cobro de instalación y
// `GET /facturas/origen-iris` (#313), `numero` null en `factura.*` sin DTE. Queda fuera A52 (Argos lee
// las plantillas de WhatsApp de Iris para mostrarlas): es una lectura de Argos que Iris no espera.
// 0.15.0 (A6, 29 nov): bloques A, B y C (§4.6 y §13), cada uno solo con un Iris ≥ 0.15.0 **y** su marca
// en `capacidades` (`capacidades_iris.ts`, leídas solo de `GET …/argosisp/capacidades`): A, `tipo_servicio`
// y `componentes[]` en los webhooks (`envios.ts`); B, corte manual de respaldo (`#integraciones/equipos/
// cortes_manuales`); C, entrega por Iris con `auto` (`#notify/entrega_iris`). Con un Iris 0.14.3 todo sigue
// como antes. No incluye la 0.15.1 (cambiar el tipo, `aviso.bloqueado`, `contactos_registrados`) ni A52.
// 0.18.0 (A6, 24 dic): con la 0.15.1 completa (`aviso.bloqueado`, motivo `baja`, `contactos_registrados`,
// `cambiar-plan` entre tipos y `cambiar-tipo` con red y CATV; sin prorrateo por decisión del contrato y con el
// código de confirmación de A57 movido a otra versión) y lo que ya estaba en main de la 0.16.0 (claves de
// los equipos), 0.16.1 (`ruta` y destino `plantilla_whatsapp`), 0.16.2 (causas del ACS), 0.17.0 (paso Nodo y
// `capacidades.iptv`) y 0.18.0 (`es_demo` y `GET /integraciones/iris/empresas`). Iris puede informar
// cualquier versión hasta 0.18.0; una mayor sigue en `422 contrato_no_soportado`.
// 0.19.0 (A6, 26 dic): firma v2 de los webhooks (`contratos/propuesta-firma-v2.md`, INF-5). Argos acepta `v2`
// de Iris, Horus y Nodo (`verificarFirma`: con alguna `v2`, las `v1` ya no cuentan), declara
// `capacidades.firma_v2` y manda `v1=…,v2=…` a un Iris que declara `firma_v2` (`modoFirmaIris`). Todavía no
// deja `v1`. Iris puede informar cualquier versión hasta 0.19.0 (0.18.0 incluida).
// 0.20.0 (A1, 26 dic): directorio de clientes entre varios Argos, fase F1 (§16): `capacidades.directorio_clientes`,
// `POST /directorio/buscar`, `POST /directorio/clientes/leer` y `GET /directorio/servidores` con el permiso
// `directorio.buscar` (migración de los tokens vigentes) y `X-Iris-Actor` resuelto al usuario vinculado. Aditiva:
// Iris puede informar cualquier versión hasta 0.20.0 (0.19.0 incluida).
// 0.20.1 (A1, 26 dic): parche aditivo pedido por Iris tras probar la F1: `leer` responde `404
// cliente_fuera_de_empresa` cuando el cliente existe pero ya no tiene presencia en esa empresa, y
// `cliente_no_encontrado` queda solo para el que no existe en ese servidor. Iris puede informar cualquier
// versión hasta 0.20.1 (0.20.0 incluida).
export const CONTRATO_IRIS = '0.20.1'

/**
 * Contrato que habla este Argos ahora: `CONTRATO_IRIS`, salvo en las pruebas, que pueden hablar otro
 * (`fijarContratoArgosParaPruebas`) para ejercitar lo que se activa con una versión mayor (0.14.0 §4.5)
 * sin publicarla antes de tiempo. Nunca se fija fuera de las pruebas: no hay estado entre peticiones.
 */
let contratoArgosDePrueba: string | null = null

export function fijarContratoArgosParaPruebas(contrato?: string | null): void {
    contratoArgosDePrueba = contrato ?? null
}

export function contratoArgos(): string {
    return contratoArgosDePrueba ?? CONTRATO_IRIS
}

/** Semver `x.y.z` con prerelease opcional (`0.5.0`, `0.6.0-rc.1`). Sin `v` ni metadatos `+`. */
export const FORMATO_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/

/**
 * Compara dos versiones semver (`FORMATO_SEMVER`): negativo si `a < b`, 0 si son iguales, positivo
 * si `a > b`. Una prerelease es menor que su versión (`0.5.0-rc.1 < 0.5.0`). null si alguna no es
 * semver.
 */
export function compararSemver(a: string, b: string): number | null {
    const pa = FORMATO_SEMVER.exec(a)
    const pb = FORMATO_SEMVER.exec(b)
    if (!pa || !pb) return null
    for (let i = 1; i <= 3; i++) {
        const d = Number(pa[i]) - Number(pb[i])
        if (d !== 0) return d
    }
    const ra = pa[4]
    const rb = pb[4]
    if (ra === undefined && rb === undefined) return 0
    if (ra === undefined) return 1
    if (rb === undefined) return -1
    const sa = ra.split('.')
    const sb = rb.split('.')
    for (let i = 0; i < Math.max(sa.length, sb.length); i++) {
        const x = sa[i]
        const y = sb[i]
        if (x === undefined) return -1
        if (y === undefined) return 1
        const nx = /^\d+$/.test(x)
        const ny = /^\d+$/.test(y)
        if (nx && ny) {
            const d = Number(x) - Number(y)
            if (d !== 0) return d
        } else if (nx !== ny) {
            return nx ? -1 : 1
        } else if (x !== y) {
            return x < y ? -1 : 1
        }
    }
    return 0
}

/**
 * ¿Un conector que habla el contrato `contrato` admite lo que nació en `minima`? Sin contrato
 * (null: un Iris anterior a 0.5.0 que nunca lo informó) o con uno que no es semver: no.
 */
export function contratoAdmite(contrato: string | null | undefined, minima: string): boolean {
    if (!contrato) return false
    const comparacion = compararSemver(contrato, minima)
    return comparacion !== null && comparacion >= 0
}

/**
 * Interfaz para A6 (contrato Iris 0.5.0, «Versión y compatibilidad»): si el Iris conectado habla un
 * contrato ≥ `version`. Los webhooks nuevos de 0.5.0 (`servicio.datos_cambiados`,
 * `catalogo.cambiado`, `inventario.traslado_*`) solo se envían si `conectorAdmite('0.5.0')`; así un
 * Iris anterior no los recibe como desconocidos. Sin fila de conector, o sin `contrato`: false. Se
 * lee de la base en cada llamada (sin caché, regla 5).
 */
export async function conectorAdmite(
    version: string,
    cliente: QueryClientContract = db.connection(),
): Promise<boolean> {
    const fila = await leerFilaIris(cliente)
    return contratoAdmite(fila?.contrato, version)
}

/**
 * Webhooks que nacieron con el contrato Iris 0.6.0 (§7.2 y §7.4): solo a conectores con contrato
 * ≥ `CONTRATO_EVENTOS_060` (`conectorAdmite(CONTRATO_EVENTOS_060)`), igual que los de 0.5.0. Un Iris
 * anterior nunca los recibe como desconocidos. `promesa.cancelada` es nuevo en el catálogo (A3).
 */
export const EVENTOS_IRIS_DESDE_060 = [
    'comprobante.aprobado',
    'comprobante.rechazado',
    'promesa.creada',
    'promesa.cumplida',
    'promesa.incumplida',
    'promesa.cancelada',
] as const

/** Versión mínima del contrato para `EVENTOS_IRIS_DESDE_060`. */
export const CONTRATO_EVENTOS_060 = '0.6.0'

/**
 * Versión mínima del contrato que necesita un webhook (`null`: lo recibe cualquier conector). Para
 * los de 0.5.0 manda la lista `EVENTOS_DESDE_050` de `envios.ts`.
 */
export function contratoMinimoEventoIris(evento: string): string | null {
    return (EVENTOS_IRIS_DESDE_060 as readonly string[]).includes(evento) ? CONTRATO_EVENTOS_060 : null
}

export interface FilaConectorIris {
    id: number
    activo: boolean
    url_base: string | null
    token_cifrado: string | null
    /** `token_portal` de Iris (0.9.0 §1.2), cifrado v1; solo lo lee el servidor del portal (A5) */
    token_portal_cifrado: string | null
    webhook_salida_url: string | null
    webhook_salida_secreto_cifrado: string | null
    webhook_entrada_secreto_cifrado: string | null
    conector_id: string
    token_argos_id: number | null
    conectado_por_enlace_en: Date | null
    /** versión del contrato que habla el Iris conectado (semver); null = anterior a 0.5.0 */
    contrato: string | null
    /** lo último que informó Iris del receptor de Argos (0.6.2): true guardado, false no, null nunca */
    receptor_argos: boolean | null
    /** primer uso autenticado del `atk_` del último canje (0.6.3); null = pendiente de confirmar */
    canje_confirmado_en: Date | null
    /** el conector quedó sin credenciales (0.6.3); null si no */
    desconectado_en: Date | null
    motivo_desconexion: MotivoDesconexionIris | null
    /** reconexión (0.6.3): `atk_` del canje pendiente de confirmar sobre un conector en uso */
    pendiente_token_argos_id: number | null
    pendiente_canjeado_en: Date | null
    /** `JuegoPendienteIris` cifrado */
    pendiente_secreto_cifrado: string | null
    /** 0.8.0: el canje directo nació del botón (§1.4) y se enciende al confirmarlo */
    encender_al_confirmar: boolean
    /** 0.8.0: lo último que informó Iris de su sincronización (`PUT /integraciones/iris/sincronizacion`) */
    sincronizacion: SincronizacionIris | null
    /** 0.14.0 §6.6: vínculos de técnicos que Iris dijo haber enviado al cerrar su carga inicial */
    vinculos_cargados: number | null
    /** 0.14.0 §6.6: cierre de la carga inicial de vínculos; null con contrato ≥ 0.14.0 = en carga */
    vinculos_cargados_en: Date | null
    version: number
    created_at: Date
    updated_at: Date
}

/**
 * Primera sincronización de Iris (contrato 0.8.0, §2.5): lo último que informó con
 * `PUT /integraciones/iris/sincronizacion`, tal cual (instantes en ISO UTC) más `recibida_en`.
 */
export interface SincronizacionIris {
    sincronizacion_id: string
    estado: 'en_curso' | 'completa' | 'con_errores'
    iniciada_en: string
    actualizada_en: string
    etapas: Array<{
        recurso: string
        estado: 'pendiente' | 'en_curso' | 'completa' | 'con_errores'
        procesados: number
        total: number | null
        error: string | null
        terminada_en: string | null
    }>
    /** cuándo lo recibió Argos */
    recibida_en: string
}

/** Configuración efectiva con los secretos en claro. Nunca sale del proceso (ni al log). */
export interface ConfigIris {
    activo: boolean
    /** origen de la API de Iris, sin `/` final ni `/api/v1` */
    urlBase: string | null
    token: string | null
    webhookSalidaUrl: string | null
    webhookSalidaSecreto: string | null
    conectorId: string | null
}

export async function leerFilaIris(
    cliente: QueryClientContract = db.connection(),
): Promise<FilaConectorIris | null> {
    return (
        ((await cliente.from(TABLA_CONECTOR_IRIS).where('id', 1).first()) as FilaConectorIris | null) ?? null
    )
}

function descifrarCampo(valor: string | null, campo: string): string | null {
    if (valor === null) return null
    try {
        return descifrar(valor)
    } catch {
        logger.error({ campo }, 'iris: no se pudo descifrar un secreto del conector (¿cambió AAA_PPP_KEY?)')
        return null
    }
}

/** Configuración vigente leída de la base (sin caché). */
export async function configIris(cliente: QueryClientContract = db.connection()): Promise<ConfigIris> {
    const fila = await leerFilaIris(cliente)
    return {
        activo: fila?.activo ?? false,
        urlBase: fila?.url_base ?? null,
        token: fila ? descifrarCampo(fila.token_cifrado, 'token') : null,
        webhookSalidaUrl: fila?.webhook_salida_url ?? null,
        webhookSalidaSecreto: fila
            ? descifrarCampo(fila.webhook_salida_secreto_cifrado, 'webhook_salida_secreto')
            : null,
        conectorId: fila?.conector_id ?? null,
    }
}

/**
 * Interfaz para A6 (webhooks salientes Argos → Iris, contrato Iris §2.3): URL del receptor de Iris,
 * secreto con que se firma (HMAC `v1=`, `cabecerasFirmadas` de `#integraciones/horus/firma`) y el
 * id del conector. null si el conector está apagado o le falta el receptor: no se envía nada.
 */
export interface DestinoWebhooksIris {
    url: string
    secreto: string
    conector_id: string
}

export async function destinoWebhooksIris(
    cliente: QueryClientContract = db.connection(),
): Promise<DestinoWebhooksIris | null> {
    const config = await configIris(cliente)
    if (!config.activo || !config.webhookSalidaUrl || !config.webhookSalidaSecreto || !config.conectorId) {
        return null
    }
    return {
        url: config.webhookSalidaUrl,
        secreto: config.webhookSalidaSecreto,
        conector_id: config.conectorId,
    }
}

/**
 * `http://` solo con `IRIS_PERMITIR_HTTP=true` (laboratorio; se lee en cada llamada para que las
 * pruebas lo cambien sin reiniciar). En producción, solo `https://`.
 */
export function permiteHttpIris(): boolean {
    const valor = process.env.IRIS_PERMITIR_HTTP
    return valor === 'true' || valor === '1'
}

/** Mensaje de error si la URL no sirve para hablar con Iris; null si está bien. */
export function errorUrlIris(valor: string): string | null {
    let url: URL
    try {
        url = new URL(valor)
    } catch {
        return 'No es una URL válida'
    }
    if (url.protocol === 'https:') return null
    if (url.protocol === 'http:' && permiteHttpIris()) return null
    if (url.protocol === 'http:') return 'Solo https:// (http:// solo en laboratorio con IRIS_PERMITIR_HTTP)'
    return 'Solo https://'
}

/**
 * Origen de la API de Iris (`https://host[:puerto]`), sin ruta, consulta, fragmento ni credenciales.
 * Se tolera que venga con `/api/v1` (o una `/` final), que se quita.
 */
export function origenIris(valor: string): { origen: string; error: null } | { origen: null; error: string } {
    const error = errorUrlIris(valor)
    if (error) return { origen: null, error }
    const url = new URL(valor)
    if (url.username || url.password) return { origen: null, error: 'La URL no lleva usuario ni contraseña' }
    if (url.search || url.hash) return { origen: null, error: 'La URL no lleva consulta ni fragmento' }
    const ruta = url.pathname.replace(/\/+$/, '')
    if (ruta !== '' && ruta !== '/api/v1') {
        return { origen: null, error: 'Se espera el origen de Iris (https://host[:puerto]), sin ruta' }
    }
    return { origen: url.origin, error: null }
}

/**
 * Contrato Iris 0.6.3: por qué un conector canjeado quedó desconectado.
 * - `revocado_por_iris`: Iris rechazó el canje y revocó su `atk_` (`POST /integraciones/iris/conexion/revocar`).
 * - `canje_sin_uso`: nadie usó el `atk_` del canje en `PLAZO_CONFIRMAR_CANJE_IRIS_MS` (cron `iris_canjes_sin_uso`).
 */
export type MotivoDesconexionIris = 'revocado_por_iris' | 'canje_sin_uso'

/**
 * Plazo para el primer uso autenticado del `atk_` de un canje (0.6.3): 24 h. Un Iris que acepta el
 * canje lo usa enseguida (al activar su conector, que debe hacerse antes de que venza su propio
 * `iris_pat_`, y con el PUT del contrato y la primera carga de catálogos).
 */
export const PLAZO_CONFIRMAR_CANJE_IRIS_MS = 24 * 60 * 60 * 1000

/**
 * Reconexión (0.6.3): lo que un canje sobre un conector en uso deja pendiente y se aplica al
 * confirmarlo (primera llamada autenticada de su `atk_`). Se guarda cifrado entero.
 */
export interface JuegoPendienteIris {
    url_base: string
    /** `iris_pat_` del canje nuevo */
    token: string
    webhook_salida_url: string
    webhook_salida_secreto: string
    /** secreto del receptor de Argos entregado en el canje nuevo */
    webhook_entrada_secreto: string
    contrato: string | null
    receptor_argos: boolean | null
    /** `token_portal` del canje nuevo (0.9.0 §1.2); null si Iris no lo mandó */
    token_portal?: string | null
}

/**
 * ¿El conector está en uso, de modo que un canje nuevo debe quedar pendiente en vez de
 * reemplazarlo? Sí si tiene credenciales de Iris, no está desconectado y, si se preparó con un
 * enlace, ese canje ya se confirmó. Un conector configurado a mano cuenta como en uso.
 */
export function conectorIrisEnUso(fila: FilaConectorIris | null): boolean {
    if (!fila || fila.desconectado_en || !fila.token_cifrado) return false
    return !fila.conectado_por_enlace_en || fila.canje_confirmado_en !== null
}

// ── Escritura ────────────────────────────────────────────────────────────────────────────────

/** Bloquea la fila del conector (candado + FOR UPDATE) para configurar o canjear. */
export async function bloquearConectorIris(t: Transaccion): Promise<FilaConectorIris | null> {
    await t.trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?))', ['integraciones:iris:conector'])
    return (
        ((await t.trx
            .from(TABLA_CONECTOR_IRIS)
            .where('id', 1)
            .forUpdate()
            .first()) as FilaConectorIris | null) ?? null
    )
}

/**
 * Guarda cambios en la fila (la crea si no existe), con control de `version` si se pide y diff en
 * `audit.cambios` (secretos como `***`). La configuración es de la instalación, no de una empresa.
 */
/** Versión desde la que Argos conoce el vínculo de cada técnico (§6.6). */
export const CONTRATO_CARGA_VINCULOS = '0.14.0'

export async function guardarConectorIris(
    t: Transaccion,
    antes: FilaConectorIris | null,
    cambios: Record<string, unknown>,
    opciones: { version?: number } = {},
): Promise<FilaConectorIris> {
    if (opciones.version !== undefined && (antes?.version ?? 0) !== opciones.version) {
        throw new ConflictoVersion(TABLA_CONECTOR_IRIS, 1)
    }
    // 0.14.0 §6.6 (N-1): al pasar a ≥ 0.14.0 (PUT del contrato o canje) se abre la carga inicial de
    // vínculos de técnicos; la cierra Iris con `vinculos_cargados`
    if (
        typeof cambios.contrato === 'string' &&
        contratoAdmite(cambios.contrato, CONTRATO_CARGA_VINCULOS) &&
        !contratoAdmite(antes?.contrato, CONTRATO_CARGA_VINCULOS) &&
        !('vinculos_cargados_en' in cambios)
    ) {
        cambios = { ...cambios, vinculos_cargados: null, vinculos_cargados_en: null }
    }
    let despues: FilaConectorIris
    if (antes) {
        const [fila] = (await t.trx
            .from(TABLA_CONECTOR_IRIS)
            .where('id', 1)
            .update(
                {
                    ...cambios,
                    version: t.trx.knexRawQuery('version + 1'),
                    updated_at: t.trx.knexRawQuery('now()'),
                },
                ['*'],
            )) as FilaConectorIris[]
        despues = fila!
    } else {
        const [fila] = (await t.trx
            .table(TABLA_CONECTOR_IRIS)
            .insert({ id: 1, ...cambios })
            .returning('*')) as FilaConectorIris[]
        despues = fila!
    }
    t.fijarEntidad('conector_iris', 1)
    t.fijarEmpresa(null)
    await t.registrarCambios({ tipo: 'conector_iris', id: 1 }, antes, despues)
    return despues
}

// ── Vista del panel ──────────────────────────────────────────────────────────────────────────

export interface VistaConectorIris {
    activo: boolean
    url_base: string | null
    token: '***' | null
    /** `***` si Iris entregó el `token_portal` (0.9.0 §1.2); nunca el valor */
    token_portal: '***' | null
    webhook_salida_url: string | null
    webhook_salida_secreto: '***' | null
    webhook_entrada_url: string | null
    webhook_entrada_secreto: '***' | null
    conector_id: string | null
    conectado_por_enlace_en: string | null
    token_argos_id: number | null
    /** versión del contrato que informó Iris (canje o `PUT /integraciones/iris/contrato`); null si nunca */
    contrato: string | null
    /** true solo si el último `receptor_argos` que informó Iris es false (contrato 0.6.2) */
    requiere_reconectar: boolean
    /** por qué hay que volver a conectar; null si no hace falta */
    motivo_reconectar: string | null
    /**
     * 0.6.3: estado del último canje. `pendiente`: nadie usó aún su `atk_` (vence en `canje_vence_en`);
     * `confirmado`: Iris ya lo usó; `desconectado`: Iris lo revocó o venció sin uso; null: el
     * conector no se preparó con un enlace
     */
    estado_canje: 'pendiente' | 'confirmado' | 'desconectado' | null
    /** cuándo vence un canje `pendiente` sin uso; null en otro estado */
    canje_vence_en: string | null
    desconectado_en: string | null
    motivo_desconexion: MotivoDesconexionIris | null
    /**
     * reconexión (0.6.3): cuándo se canjeó un enlace nuevo que espera su primera llamada (el
     * conector sigue con el canje anterior hasta entonces); null si no hay
     */
    reconexion_pendiente_desde: string | null
    /** cuándo se descarta esa reconexión si nadie la usa (24 h); null si no hay */
    reconexion_vence_en: string | null
    /** 0.8.0: la sincronización que informó Iris; null si nunca (el panel muestra «no informado») */
    sincronizacion: SincronizacionIris | null
    version: number
}

function iso(valor: Date | null | undefined): string | null {
    return valor ? new Date(valor).toISOString() : null
}

/** Estado del último canje (0.6.3) y cuándo vence si sigue pendiente. */
export function estadoCanjeIris(
    fila: Pick<
        FilaConectorIris,
        'conectado_por_enlace_en' | 'canje_confirmado_en' | 'desconectado_en'
    > | null,
): { estado_canje: VistaConectorIris['estado_canje']; canje_vence_en: string | null } {
    if (fila?.desconectado_en) return { estado_canje: 'desconectado', canje_vence_en: null }
    if (!fila?.conectado_por_enlace_en) return { estado_canje: null, canje_vence_en: null }
    if (fila.canje_confirmado_en) return { estado_canje: 'confirmado', canje_vence_en: null }
    const vence = new Date(fila.conectado_por_enlace_en).getTime() + PLAZO_CONFIRMAR_CANJE_IRIS_MS
    return { estado_canje: 'pendiente', canje_vence_en: new Date(vence).toISOString() }
}

/** Motivo de `requiere_reconectar` (contrato Iris 0.6.2). */
export const MOTIVO_RECONECTAR_RECEPTOR =
    'Iris informó que no tiene guardado el receptor de webhooks de Argos (conector canjeado antes de ' +
    'B1): vuelve a conectar Iris con un enlace o con «Conectar con Argos» para que Iris reciba la URL ' +
    'y el secreto del receptor'

/**
 * Contrato Iris 0.6.2: hay que volver a conectar solo cuando el último `receptor_argos` informado
 * es false. null (nunca informado, un Iris anterior) o true: no.
 */
export function reconexionIris(fila: Pick<FilaConectorIris, 'receptor_argos'> | null): {
    requiere_reconectar: boolean
    motivo_reconectar: string | null
} {
    const requiere = fila?.receptor_argos === false
    return { requiere_reconectar: requiere, motivo_reconectar: requiere ? MOTIVO_RECONECTAR_RECEPTOR : null }
}

function mascara(valor: string | null | undefined): '***' | null {
    return valor ? (MASCARA as '***') : null
}

export function vistaConectorIris(fila: FilaConectorIris | null): VistaConectorIris {
    const base = urlPublicaApi()
    return {
        activo: fila?.activo ?? false,
        url_base: fila?.url_base ?? null,
        token: mascara(fila?.token_cifrado),
        token_portal: mascara(fila?.token_portal_cifrado),
        webhook_salida_url: fila?.webhook_salida_url ?? null,
        webhook_salida_secreto: mascara(fila?.webhook_salida_secreto_cifrado),
        webhook_entrada_url: base ? `${base}${RUTA_RECEPTOR_IRIS}` : null,
        webhook_entrada_secreto: mascara(fila?.webhook_entrada_secreto_cifrado),
        conector_id: fila?.conector_id ?? null,
        conectado_por_enlace_en: fila?.conectado_por_enlace_en
            ? new Date(fila.conectado_por_enlace_en).toISOString()
            : null,
        token_argos_id:
            fila?.token_argos_id === null || fila?.token_argos_id === undefined
                ? null
                : Number(fila.token_argos_id),
        contrato: fila?.contrato ?? null,
        ...reconexionIris(fila),
        ...estadoCanjeIris(fila),
        desconectado_en: iso(fila?.desconectado_en),
        motivo_desconexion: fila?.motivo_desconexion ?? null,
        reconexion_pendiente_desde: iso(fila?.pendiente_canjeado_en),
        reconexion_vence_en: fila?.pendiente_canjeado_en
            ? new Date(
                  new Date(fila.pendiente_canjeado_en).getTime() + PLAZO_CONFIRMAR_CANJE_IRIS_MS,
              ).toISOString()
            : null,
        sincronizacion: fila?.sincronizacion ?? null,
        version: fila?.version ?? 0,
    }
}

export async function verConectorIris(): Promise<VistaConectorIris> {
    return vistaConectorIris(await leerFilaIris())
}

export interface EstadoConectorIris {
    /** si "Ver en Iris" puede funcionar (conector encendido con URL y token) */
    activo: boolean
    /** versión instalada de Argos (`ARGOSISP_VERSION` de la imagen; `desarrollo` fuera de una imagen) */
    version_argos: string
    /** versión del contrato Iris que habla este Argos (`CONTRATO_IRIS`) */
    contrato: string
    /** 0.9.0 §4.3: qué puede aprovisionar Argos por empresa y tecnología (hoy todo en false) */
    capacidades: CapacidadesIris
}

/** `version_argos` y `contrato` del canje y de `PUT /integraciones/iris/contrato`. */
export type VersionesIris = Omit<EstadoConectorIris, 'activo' | 'capacidades'>

/**
 * Para quien solo tiene `iris.abrir` (botón "Ver en Iris") y para el token de Iris (contrato 0.5.0,
 * «Versión y compatibilidad»): si el conector puede funcionar, la versión de Argos y la del
 * contrato. Sin URL ni secretos.
 */
export async function estadoConectorIris(): Promise<EstadoConectorIris> {
    const config = await configIris()
    return {
        activo: config.activo && Boolean(config.urlBase && config.token),
        ...(await versionesIris()),
        capacidades: await capacidadesIris(),
    }
}

/** `version_argos` y `contrato` (canje, estado y `PUT /integraciones/iris/contrato`). */
export async function versionesIris(): Promise<VersionesIris> {
    const { version } = await versionInstalada()
    return { version_argos: version, contrato: contratoArgos() }
}
