import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import { configuracionFel } from '#fiscal/fel/configuracion'
import { smtpDeLaboratorio } from '#notify/destinos_demo'

/**
 * Revisión de integraciones reales antes de cargar la demo (pedido del PM, 16 dic 2026).
 *
 * La demo crea miles de clientes, facturas y pagos inventados por las acciones de dominio. Lo que
 * esas acciones disparan por outbox y por los crons de los workers (certificar facturas, avisar al
 * cliente, avisar a Iris…) corre igual que con datos reales. Si la instalación tiene una
 * integración configurada contra un sistema real, los datos inventados salen de Argos: el 16 dic
 * la demo mandó más de 4 800 facturas al certificador INFILE de pruebas; con credenciales de
 * producción habrían sido facturas ante la SAT.
 *
 * Por eso la demo, **antes de crear o tocar nada**, revisa lo que hace efectos fuera de Argos y se
 * detiene si algo es real. Qué se revisa y por qué está en `app/operacion/README.md` («Demo e
 * integraciones reales»). Lo único que deja seguir es aceptar a propósito
 * (`--acepto-integraciones-reales`) escribiendo el nombre de la instalación; aun así la demo nunca
 * factura en una empresa cuyo certificador FEL sea real (`exigirFelDeLaboratorio`).
 */

export type TipoIntegracionReal =
    'fel' | 'correo' | 'telegram' | 'iris' | 'horus' | 'nodo' | 'smartolt' | 'acs' | 'routers'

export interface IntegracionReal {
    tipo: TipoIntegracionReal
    /** empresa afectada; null = toda la instalación */
    empresa_id: number | null
    /** qué se encontró, en lenguaje llano */
    titulo: string
    /** qué pasaría con los datos de la demo */
    riesgo: string
}

/**
 * Qué demo se va a cargar (cambia qué se revisa: ver `revisarIntegracionesReales`).
 * `datos` = `pnpm demo:datos` (`scripts/demo/datos.mjs`), que la pide por la API
 * (`GET /demo/integraciones-reales`, `revisarParaDemoDatos`).
 */
export type ModoRevision = 'operacion' | 'router' | 'datos'

export interface AceptacionIntegracionesReales {
    /** lo que escribió la persona; debe ser el nombre de la instalación (`nombreInstalacion`) */
    confirmacion: string
}

/** La demo se detuvo porque hay integraciones reales y no se aceptó (o el nombre no coincide). */
export class IntegracionesReales extends Error {
    constructor(
        message: string,
        readonly hallazgos: IntegracionReal[],
        readonly nombre: string,
        /** se pasó la opción pero el nombre escrito no coincide */
        readonly confirmacionErronea: boolean,
    ) {
        super(message)
    }
}

/** La demo iba a facturar en una empresa con un certificador FEL real: nunca, ni aceptando. */
export class FelRealEnEmpresaDemo extends Error {}

/** Opción de la consola para seguir con integraciones reales (fea a propósito). */
export const OPCION_ACEPTAR = '--acepto-integraciones-reales'
export const OPCION_CONFIRMAR = '--confirmar-instalacion'

/** Rango de gestión de los routers inventados de `demo:operacion` (`plan.ts`: `10.255.<n>.1`). */
export const RANGO_ROUTERS_DEMO = '10.255.0.0/16'

/** Host de un servidor de correo de laboratorio (vive en notify: también lo usa el envío). */
export { smtpDeLaboratorio }

/** `TELEGRAM_API_ROOT` apunta a un simulador local (laboratorio): los mensajes no salen. */
function telegramDeLaboratorio(): boolean {
    const raiz = process.env.TELEGRAM_API_ROOT?.trim()
    if (!raiz) return false
    try {
        return smtpDeLaboratorio(new URL(raiz).hostname)
    } catch {
        return false
    }
}

const NOMBRE_PROVEEDOR: Record<string, string> = { infile: 'INFILE' }

function normalizar(texto: string): string {
    return texto
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
}

/**
 * Nombre que hay que escribir para aceptar: el nombre comercial (o la razón social) de la primera
 * empresa activa; sin empresas, el nombre de la base.
 */
export async function nombreInstalacion(): Promise<string> {
    const fila = (await db
        .from('core.empresas')
        .where('activa', true)
        .orderBy('id', 'asc')
        .select('nombre_comercial', 'razon_social')
        .first()) as { nombre_comercial: string | null; razon_social: string | null } | null
    const nombre = fila?.nombre_comercial?.trim() || fila?.razon_social?.trim()
    return nombre || String(env.get('DB_DATABASE'))
}

async function nombresEmpresas(): Promise<Map<number, string>> {
    const filas = (await db.from('core.empresas').select('id', 'nombre_comercial', 'razon_social')) as Array<{
        id: number
        nombre_comercial: string | null
        razon_social: string | null
    }>
    return new Map(
        filas.map((f) => [Number(f.id), f.nombre_comercial || f.razon_social || `empresa ${f.id}`]),
    )
}

/**
 * Lo real que encuentra, en este orden: FEL, correo, Telegram, Iris, Horus, Nodo, SmartOLT, ACS y (solo en
 * `operacion`) routers registrados dentro del rango de los routers inventados de la demo. Solo lee.
 *
 * - `operacion`: crea sus propios routers inventados (`10.255.<n>.1`); un router real en ese rango
 *   recibiría los comandos de RouterOS y los CoA de los servicios de la demo.
 *   Una corrida aislada (`aislar`, pruebas) usa rangos libres de la base y no revisa esto
 *   (`op.routers = false`).
 * - `router`: carga sobre un router que la persona eligió para eso (`argosisp demo`), así que
 *   RouterOS y CoA hacia ese router son el objetivo de la demo, no un efecto no deseado.
 * - `datos` (`pnpm demo:datos`): sus dos routers van en 10.20.0.1 y 10.30.0.1, fuera del rango de los
 *   inventados de `demo:operacion`; lo demás se revisa igual.
 */
export async function revisarIntegracionesReales(
    modo: ModoRevision = 'operacion',
    op: { routers?: boolean } = {},
): Promise<IntegracionReal[]> {
    const hallazgos: IntegracionReal[] = []
    const empresas = await nombresEmpresas()
    const nombreEmpresa = (id: number) => `«${empresas.get(id) ?? `empresa ${id}`}» (id ${id})`

    // FEL: cualquier certificador que no sea el falso, en pruebas o producción y en cualquier modo
    const fel = (await db
        .from('fiscal.fel_configuracion')
        .whereNotNull('proveedor')
        .whereNot('proveedor', 'falso')
        .orderBy('empresa_id')
        .select('empresa_id', 'proveedor', 'ambiente', 'modo')) as Array<{
        empresa_id: number
        proveedor: string
        ambiente: string
        modo: string
    }>
    for (const f of fel) {
        const proveedor = NOMBRE_PROVEEDOR[f.proveedor] ?? f.proveedor
        const produccion = f.ambiente === 'produccion'
        hallazgos.push({
            tipo: 'fel',
            empresa_id: Number(f.empresa_id),
            titulo: `Facturación electrónica (FEL) con ${proveedor} en ${produccion ? 'PRODUCCIÓN' : 'pruebas'} (modo ${f.modo}) en la empresa ${nombreEmpresa(Number(f.empresa_id))}`,
            riesgo: produccion
                ? 'las facturas inventadas se certificarían ante la SAT como facturas reales.'
                : `las facturas inventadas se mandarían a certificar a ${proveedor}; si alguien cambia esas credenciales a producción, serían facturas reales ante la SAT.`,
        })
    }

    // Correo y Telegram: la configuración que rige (global o, sin ella, el entorno) y cada empresa propia
    const filas = (await db
        .from('notify.configuracion_canales')
        .orderByRaw('empresa_id NULLS FIRST')
        .select(
            'empresa_id',
            'hereda',
            'correo_activo',
            'smtp_host',
            'telegram_clientes_activo',
            'telegram_alertas_activo',
            'telegram_token_cifrado',
        )) as Array<{
        empresa_id: number | null
        hereda: boolean
        correo_activo: boolean
        smtp_host: string | null
        telegram_clientes_activo: boolean
        telegram_alertas_activo: boolean
        telegram_token_cifrado: string | null
    }>
    const vigentes = filas.filter((f) => f.empresa_id === null || !f.hereda)
    if (!filas.some((f) => f.empresa_id === null)) {
        // sin fila global rige el entorno (`desdeEntorno` de notify: correo y Telegram encendidos)
        vigentes.unshift({
            empresa_id: null,
            hereda: false,
            correo_activo: true,
            smtp_host: process.env.SMTP_HOST || null,
            telegram_clientes_activo: true,
            telegram_alertas_activo: true,
            telegram_token_cifrado: process.env.TELEGRAM_BOT_TOKEN || null,
        })
    }
    for (const f of vigentes) {
        const donde =
            f.empresa_id === null
                ? 'para toda la instalación'
                : `de la empresa ${nombreEmpresa(Number(f.empresa_id))}`
        if (f.correo_activo && !smtpDeLaboratorio(f.smtp_host)) {
            hallazgos.push({
                tipo: 'correo',
                empresa_id: f.empresa_id === null ? null : Number(f.empresa_id),
                titulo: `Correo real (servidor ${f.smtp_host}) ${donde}`,
                riesgo: 'saldrían correos de facturas, cortes y pagos inventados, y avisos a contabilidad.',
            })
        }
        if (
            f.telegram_token_cifrado &&
            (f.telegram_clientes_activo || f.telegram_alertas_activo) &&
            !telegramDeLaboratorio()
        ) {
            hallazgos.push({
                tipo: 'telegram',
                empresa_id: f.empresa_id === null ? null : Number(f.empresa_id),
                titulo: `Bot de Telegram encendido ${donde}`,
                riesgo: 'el chat del equipo recibiría alertas de cajas y cortes inventados (y los clientes vinculados, avisos).',
            })
        }
    }

    // Iris: recibe los webhooks de cada evento y manda WhatsApp a los teléfonos de los clientes
    const iris = (await db
        .from('integraciones.iris_conector')
        .where('id', 1)
        .select('activo', 'url_base', 'webhook_salida_url', 'desconectado_en')
        .first()) as {
        activo: boolean
        url_base: string | null
        webhook_salida_url: string | null
        desconectado_en: Date | null
    } | null
    if (iris?.activo && !iris.desconectado_en && (iris.url_base || iris.webhook_salida_url)) {
        hallazgos.push({
            tipo: 'iris',
            empresa_id: null,
            titulo: `Conexión con Iris encendida (${iris.webhook_salida_url ?? iris.url_base})`,
            riesgo: 'Iris recibiría miles de facturas, pagos y cortes inventados y podría mandar WhatsApp a números de teléfono que existen (los de la demo son al azar).',
        })
    }

    // Horus: recibe los webhooks de servicios e IPs
    const horus = (await db
        .from('integraciones.horus_conector')
        .where('id', 1)
        .select('activo', 'url_base', 'webhook_salida_url')
        .first()) as { activo: boolean; url_base: string | null; webhook_salida_url: string | null } | null
    if (horus?.activo && (horus.url_base || horus.webhook_salida_url)) {
        hallazgos.push({
            tipo: 'horus',
            empresa_id: null,
            titulo: `Conexión con Horus encendida (${horus.webhook_salida_url ?? horus.url_base})`,
            riesgo: 'Horus recibiría miles de servicios e IPs inventados mezclados con los reales.',
        })
    }

    // Nodo (IPTV), SmartOLT y GenieACS (ACS): reciben abonados, estados y órdenes a equipos reales
    const nodos = (await db
        .from('integraciones.nodo_conectores')
        .where('activo', true)
        .whereNotNull('url_base')
        .orderBy('empresa_id')
        .select('empresa_id', 'url_base')) as Array<{ empresa_id: number; url_base: string }>
    for (const n of nodos) {
        hallazgos.push({
            tipo: 'nodo',
            empresa_id: Number(n.empresa_id),
            titulo: `Conexión con Nodo (IPTV, ${n.url_base}) encendida en la empresa ${nombreEmpresa(Number(n.empresa_id))}`,
            riesgo: 'Nodo recibiría abonados, credenciales de TV y cortes inventados.',
        })
    }
    const smartolt = (await db
        .from('integraciones.smartolt_instancias')
        .where('activo', true)
        .orderBy('id')
        .select('id', 'nombre', 'url', 'empresa_id')) as Array<{
        id: number
        nombre: string
        url: string
        empresa_id: number | null
    }>
    for (const s of smartolt) {
        hallazgos.push({
            tipo: 'smartolt',
            empresa_id: s.empresa_id === null ? null : Number(s.empresa_id),
            titulo: `SmartOLT «${s.nombre}» (${s.url}) encendido`,
            riesgo: 'las ONU y el cable de los servicios inventados se aprovisionarían o cortarían en OLT reales.',
        })
    }
    const acs = (await db
        .from('integraciones.acs_config')
        .where('activo', true)
        .whereNotNull('url')
        .orderBy('empresa_id')
        .select('empresa_id', 'url')) as Array<{ empresa_id: number; url: string }>
    for (const a of acs) {
        hallazgos.push({
            tipo: 'acs',
            empresa_id: Number(a.empresa_id),
            titulo: `ACS (GenieACS, ${a.url}) encendido en la empresa ${nombreEmpresa(Number(a.empresa_id))}`,
            riesgo: 'los equipos reales del ACS recibirían cambios de Wi-Fi, reinicios y cortes de los servicios inventados.',
        })
    }

    if (modo === 'operacion' && op.routers !== false) {
        // routers que no creó la demo con su gestión dentro del rango de los routers inventados
        const routers = (await db
            .from('network.routers as r')
            .where((q) =>
                q
                    // host puede ser un nombre: se compara como texto
                    .whereRaw(`r.host ~ '^10\\.255\\.'`)
                    .orWhereRaw(`r.nas_ip::text ~ '^10\\.255\\.'`),
            )
            .whereNotExists((q) =>
                q
                    .from('core.ids_externos as x')
                    .whereRaw('x.entidad_id = r.id')
                    .where('x.entidad_tipo', 'router')
                    .where('x.sistema', 'demo'),
            )
            .orderBy('r.id')
            .select('r.id', 'r.nombre', 'r.host')) as Array<{ id: number; nombre: string; host: string }>
        for (const r of routers) {
            hallazgos.push({
                tipo: 'routers',
                empresa_id: null,
                titulo: `Router «${r.nombre}» (id ${r.id}, ${r.host}) dentro de la red que usa la demo (${RANGO_ROUTERS_DEMO})`,
                riesgo: 'ese equipo recibiría comandos de RouterOS y desconexiones (CoA) de los servicios inventados.',
            })
        }
    }
    return hallazgos
}

/** Texto para la persona: qué se encontró, por qué se detuvo y qué hacer. */
export function mensajeIntegracionesReales(
    hallazgos: IntegracionReal[],
    nombre: string,
    op: { modo: ModoRevision; confirmacionErronea?: boolean } = { modo: 'operacion' },
): string {
    const datos = op.modo === 'datos'
    const lineas = [
        'La demo NO se cargó: esta instalación tiene conexiones reales configuradas.',
        '',
        `La demo crea ${datos ? '' : 'miles de '}clientes, facturas y pagos inventados. Con estas conexiones encendidas, esos datos falsos saldrían de Argos:`,
        '',
        ...hallazgos.map((h) => `  • ${h.titulo}: ${h.riesgo}`),
        '',
        'Qué hacer:',
        '  1. Lo recomendado: cargue la demo en una instalación de pruebas, separada de la que usa con sus clientes.',
        '  2. O quite esas conexiones antes de cargar la demo:',
    ]
    const tipos = new Set(hallazgos.map((h) => h.tipo))
    if (tipos.has('fel')) {
        lineas.push(
            '     - Configuración → FEL: quite el certificador o use «Certificador de laboratorio (falso)».',
        )
    }
    if (tipos.has('correo') || tipos.has('telegram')) {
        lineas.push(
            '     - Configuración → Notificaciones: un servidor de correo de prueba (Mailpit) y Telegram apagado.',
        )
    }
    if (tipos.has('iris') || tipos.has('horus')) {
        lineas.push('     - Configuración → Integraciones: desactive Iris y Horus.')
    }
    if (tipos.has('nodo') || tipos.has('smartolt') || tipos.has('acs')) {
        lineas.push('     - Configuración → Integraciones: apague Nodo (IPTV), SmartOLT y el ACS.')
    }
    if (tipos.has('routers')) {
        lineas.push(
            `     - Red → Routers: la demo inventa routers en ${RANGO_ROUTERS_DEMO}; use una instalación sin routers en esa red.`,
        )
    }
    if (datos && tipos.has('fel')) {
        // `demo:datos` carga en las empresas que ya existen: no hay empresa propia con el certificador falso
        lineas.push(
            '  La FEL real no se puede saltar: pnpm demo:datos carga en las empresas que ya existen y sus facturas irían a ese certificador.',
        )
        if (op.confirmacionErronea) {
            lineas.push('', `El nombre escrito no coincide con «${nombre}»: no se cargó nada.`)
        }
        return lineas.join('\n')
    }
    lineas.push(
        `  3. Solo si está seguro de que nada de lo anterior llega a clientes, a la SAT ni a equipos reales: repita con ${OPCION_ACEPTAR} y escriba el nombre de la instalación («${nombre}») cuando se le pida (sin terminal: ${OPCION_CONFIRMAR} "${nombre}").`,
    )
    if (tipos.has('fel')) {
        lineas.push(
            op.modo === 'operacion'
                ? '     Aun así, la demo nunca factura con un certificador real: crea su propia empresa con el certificador de laboratorio.'
                : '     Aun así, la demo nunca factura en una empresa con certificador real: si es la del router, se detiene igual.',
        )
    }
    if (op.confirmacionErronea) {
        lineas.push('', `El nombre escrito no coincide con «${nombre}»: no se cargó nada.`)
    }
    return lineas.join('\n')
}

/**
 * Revisa y se detiene (`IntegracionesReales`) si hay algo real y no se aceptó escribiendo el nombre
 * de la instalación. Devuelve lo encontrado (vacío si no hay nada real). Solo lee: se llama antes
 * de crear o tocar nada.
 */
export async function exigirSinIntegracionesReales(op: {
    modo: ModoRevision
    aceptar?: AceptacionIntegracionesReales | null
    /** revisar routers en la red de la demo (`operacion`); false en una corrida aislada */
    routers?: boolean
}): Promise<IntegracionReal[]> {
    const hallazgos = await revisarIntegracionesReales(op.modo, { routers: op.routers })
    if (hallazgos.length === 0) return hallazgos
    const nombre = await nombreInstalacion()
    const coincide = op.aceptar ? normalizar(op.aceptar.confirmacion) === normalizar(nombre) : false
    if (!coincide) {
        const erronea = Boolean(op.aceptar)
        throw new IntegracionesReales(
            mensajeIntegracionesReales(hallazgos, nombre, { modo: op.modo, confirmacionErronea: erronea }),
            hallazgos,
            nombre,
            erronea,
        )
    }
    return hallazgos
}

/** Respuesta de `GET /demo/integraciones-reales` para `pnpm demo:datos` (`scripts/demo/datos.mjs`). */
export interface RevisionDemoDatos {
    /** nombre que hay que escribir para aceptar (`nombreInstalacion`) */
    nombre: string
    hallazgos: IntegracionReal[]
    /** false si hay FEL real: `demo:datos` carga en las empresas existentes y nunca sigue */
    se_puede_aceptar: boolean
    /** solo si se mandó `confirmacion`: si coincide con `nombre` (sin mayúsculas ni tildes) */
    confirmacion_coincide: boolean | null
    /** el texto para la persona (null si no hay nada real) */
    mensaje: string | null
}

/**
 * La misma revisión de `demo:operacion`, para `pnpm demo:datos`: el script no tiene acceso a la base y
 * la pide por la API, así que los dos leen la misma fuente y no se vuelven a separar. Solo lee.
 */
export async function revisarParaDemoDatos(confirmacion?: string | null): Promise<RevisionDemoDatos> {
    const hallazgos = await revisarIntegracionesReales('datos')
    const nombre = await nombreInstalacion()
    const enviada = typeof confirmacion === 'string'
    const coincide = enviada ? normalizar(confirmacion) === normalizar(nombre) : null
    if (hallazgos.length === 0) {
        return { nombre, hallazgos, se_puede_aceptar: true, confirmacion_coincide: coincide, mensaje: null }
    }
    return {
        nombre,
        hallazgos,
        se_puede_aceptar: !hallazgos.some((h) => h.tipo === 'fel'),
        confirmacion_coincide: coincide,
        mensaje: mensajeIntegracionesReales(hallazgos, nombre, {
            modo: 'datos',
            confirmacionErronea: coincide === false,
        }),
    }
}

/**
 * Última barrera para la FEL, aunque se haya aceptado: la demo solo factura en empresas sin
 * certificador o con el falso (ambiente de pruebas). Se llama con las empresas que la demo va a usar,
 * antes de crear facturas.
 */
export async function exigirFelDeLaboratorio(empresaIds: Iterable<number>): Promise<void> {
    const empresas = await nombresEmpresas()
    for (const id of empresaIds) {
        const fel = await configuracionFel(id)
        if (fel.proveedor && (fel.proveedor !== 'falso' || fel.ambiente !== 'pruebas')) {
            const proveedor = NOMBRE_PROVEEDOR[fel.proveedor] ?? fel.proveedor
            throw new FelRealEnEmpresaDemo(
                [
                    `La demo NO se cargó: la empresa «${empresas.get(id) ?? id}» (id ${id}) factura con ${proveedor} en ${fel.ambiente === 'produccion' ? 'PRODUCCIÓN' : 'pruebas'}.`,
                    'Las facturas inventadas de la demo se mandarían a certificar a ese certificador real (con credenciales de producción, ante la SAT). Esto no se puede saltar.',
                    'Qué hacer: cargue la demo en una instalación de pruebas, o en Configuración → FEL de esa empresa quite el certificador o use «Certificador de laboratorio (falso)».',
                ].join('\n'),
            )
        }
    }
}
