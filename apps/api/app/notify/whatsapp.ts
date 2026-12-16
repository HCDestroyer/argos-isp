import { Decimal } from 'decimal.js'
import { DateTime } from 'luxon'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { configIris, conectorAdmite } from '#integraciones/iris/configuracion'
import { ZONA, monto } from '#notify/formato'
import { leerPrecioEfectivo } from '#billing/configuracion'
import type { Variables } from '#notify/variables'

/**
 * Reglas del canal `whatsapp` de notify por la mensajería de Iris (contrato Iris 0.6.0 §6, A21).
 * El transporte está en `canales/whatsapp.ts`; aquí, qué se pide y cuándo no.
 *
 * - **Disponibilidad** (`estadoWhatsappIris`): interruptor `whatsapp_activo` de la configuración de
 *   canales (global o de la empresa) **y** conector Iris activo con URL y token **y** contrato
 *   ≥ 0.6.0 (`conectorAdmite`, A1). Si el interruptor está encendido pero falta el conector o el
 *   contrato, el envío queda `omitido` con el motivo: se ve en el panel y nada se inventa.
 * - **Plantillas** (§6.3): la plantilla `whatsapp` de `notify.plantillas` guarda el **código** de
 *   Iris (Mustache que se renderiza a un código: `servicio.estado_cambiado` elige entre
 *   `corte_por_falta_de_pago` y `servicio_reactivado`). Render vacío = ese evento no va por
 *   WhatsApp. Las variables que se mandan son solo las declaradas para el código
 *   (`VARIABLES_IRIS`), armadas al programar y guardadas en el envío: un reintento manda los mismos
 *   bytes.
 * - **Baja** (§6.4): con `contacto.baja` de Iris para el canal `whatsapp`, notify no programa avisos
 *   por WhatsApp a ese cliente (`notify.contacto_iris`). Correo y Telegram no cambian.
 * - **Lo que nace en Iris** (§7, decisión del PM 9.2.2): comprobantes con `canal = iris`, el pago
 *   que nace de ellos, promesas creadas por Iris y la reactivación que traen no se avisan por
 *   ningún canal: Iris ya lo contestó en la conversación (`nacioEnIris`).
 */

/** Versión del contrato Iris desde la que existe la mensajería (§6). */
export const CONTRATO_MENSAJERIA = '0.6.0'

/** Códigos de plantilla de Iris que usa Argos y sus variables (§6.3). Sin `corte_programado`. */
export const VARIABLES_IRIS = {
    factura_por_vencer: ['monto', 'moneda', 'vence_en'],
    factura_vencida: ['monto', 'moneda', 'vence_en'],
    pago_recibido: ['monto', 'moneda', 'fecha'],
    corte_por_falta_de_pago: ['monto', 'moneda'],
    servicio_reactivado: [],
    bienvenida: ['plan'],
    // 0.9.0 §6.3 y §12.5 (A37): con un Iris ≥ 0.9.0 en lugar de `bienvenida`. Las cuentas las pone Iris
    bienvenida_servicio: ['nombre', 'plan', 'precio_mensual', 'moneda', 'codigo_cliente'],
    // 0.15.0 §6.3 y §13.3 (bloque C, A55): solo a un Iris ≥ 0.15.0 que los declare para el canal
    corte_proximo: ['monto', 'moneda', 'fecha_corte'],
    promesa_por_vencer: ['monto', 'moneda', 'vence_en'],
    debito_fallido: ['monto', 'moneda', 'reintenta_el'],
    debito_desactivado: [],
    suscripcion_suspendida: ['concepto'],
    suscripcion_reactivada: ['concepto'],
} as const satisfies Record<string, readonly string[]>

/**
 * Variables que se omiten cuando no hay valor (0.15.0, C6 y C7): nunca se mandan vacías (Meta rechaza
 * parámetros vacíos). `concepto` en las facturas es solo de las de suscripción.
 */
export const VARIABLES_OPCIONALES_IRIS: Partial<Record<CodigoIrisBase, readonly string[]>> = {
    debito_fallido: ['reintenta_el'],
    factura_por_vencer: ['concepto'],
    factura_vencida: ['concepto'],
}

/** Códigos de §6.3 que nacieron con el contrato 0.15.0: nunca a un Iris anterior. */
export const CODIGOS_DESDE_0150 = [
    'corte_proximo',
    'promesa_por_vencer',
    'debito_fallido',
    'debito_desactivado',
    'suscripcion_suspendida',
    'suscripcion_reactivada',
] as const satisfies readonly CodigoIrisBase[]

type CodigoIrisBase = keyof typeof VARIABLES_IRIS

/**
 * `concepto` (C7): nombre del producto de una suscripción, del catálogo de Argos. Hasta 60 caracteres,
 * sin saltos de línea ni URL; si no cumple, no se manda (Iris respondería `422 variable_invalida`).
 */
export function conceptoValido(valor: unknown): string | null {
    if (typeof valor !== 'string') return null
    const t = valor.trim()
    if (t === '' || t.length > 60 || /[\r\n]/.test(t) || /(https?:\/\/|www\.)/i.test(t)) return null
    return t
}

export type CodigoIris = keyof typeof VARIABLES_IRIS

export function esCodigoIris(valor: string): valor is CodigoIris {
    return Object.hasOwn(VARIABLES_IRIS, valor)
}

/** Moneda de los avisos (las facturas y los pagos de Argos son en quetzales). */
const MONEDA = 'GTQ'

/** Destino que se guarda en `notify.envios` para WhatsApp: Iris resuelve el número (§6.2). */
export function destinoWhatsapp(clienteId: number): string {
    return `iris:cliente:${clienteId}`
}

export interface EstadoWhatsapp {
    disponible: boolean
    /** por qué no (envío `omitido`); null si está disponible */
    motivo: string | null
}

/**
 * ¿Puede salir un aviso por WhatsApp ahora? Lee el conector de la base en cada llamada (sin caché,
 * regla 5). No mira el interruptor de notify: eso lo hace `disponibilidad` de `configuracion.ts`.
 */
export async function estadoConectorWhatsapp(cliente?: QueryClientContract): Promise<EstadoWhatsapp> {
    const config = await configIris(cliente)
    if (!config.activo) return { disponible: false, motivo: 'WhatsApp: el conector Iris está apagado' }
    if (!config.urlBase || !config.token) {
        return { disponible: false, motivo: 'WhatsApp: al conector Iris le falta la URL o el token' }
    }
    if (!(await conectorAdmite(CONTRATO_MENSAJERIA, cliente))) {
        return {
            disponible: false,
            motivo: `WhatsApp: el Iris conectado habla un contrato anterior a ${CONTRATO_MENSAJERIA}`,
        }
    }
    return { disponible: true, motivo: null }
}

/** ¿Iris informó baja de avisos por WhatsApp de este cliente (y no hubo un alta después)? */
export async function bajaWhatsapp(cliente: QueryClientContract, clienteId: number): Promise<boolean> {
    return bajaIris(cliente, clienteId, 'whatsapp')
}

/**
 * ¿Iris informó baja de ese canal (`contacto.baja`)? Desde 0.15.0 (C3) también `correo` y `telegram`, y
 * Argos la respeta cuando envía él: los avisos de cobro por correo y Telegram son transaccionales (no
 * piden alta) pero respetan la baja.
 */
export async function bajaIris(
    cliente: QueryClientContract,
    clienteId: number,
    canal: 'whatsapp' | 'correo' | 'telegram',
): Promise<boolean> {
    const fila = (await cliente
        .from('notify.contacto_iris')
        .where('cliente_id', clienteId)
        .where('canal', canal)
        .select('estado')
        .first()) as { estado: string } | null
    return fila?.estado === 'baja'
}

function grupo(variables: Variables, nombre: string): Record<string, unknown> {
    const valor = variables[nombre]
    return valor && typeof valor === 'object' ? (valor as Record<string, unknown>) : {}
}

function texto(valor: unknown): string | null {
    return typeof valor === 'string' && valor !== '' ? valor : null
}

function entero(valor: unknown): number | null {
    const n = Number(valor)
    return valor !== null && valor !== undefined && valor !== '' && Number.isInteger(n) && n > 0 ? n : null
}

/**
 * Texto de una variable de `bienvenida_servicio` (§12.5): una sola línea, sin espacios repetidos y
 * hasta `max` caracteres. Iris valida además URLs y secuencias de dígitos (responde 422 y el envío
 * queda `fallido`): Argos no reescribe el nombre del cliente.
 */
function limpio(valor: unknown, max: number): string | null {
    const t = texto(valor)?.replace(/\s+/g, ' ').trim()
    return t ? t.slice(0, max) : null
}

/** `dd/MM/yyyy HH:mm` (Guatemala, `formato.fechaHora`) → `YYYY-MM-DD`. */
function fechaIso(valor: unknown): string | null {
    const t = texto(valor)
    if (!t) return null
    const dt = DateTime.fromFormat(t, 'dd/MM/yyyy HH:mm', { zone: ZONA })
    return dt.isValid ? dt.toISODate() : null
}

/** `YYYY-MM-DD` de una fecha o un instante ISO (las fechas de §6.3 van sin hora). */
function fechaIsoDe(valor: unknown): string | null {
    const t = texto(valor)
    if (!t) return null
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
    const dt = DateTime.fromISO(t, { zone: 'utc' })
    return dt.isValid ? dt.setZone(ZONA).toISODate() : null
}

/** Lo vencido del servicio (facturas `vencida`, saldo), como string con 2 decimales. */
async function deudaVencida(cliente: QueryClientContract, servicioId: number): Promise<string> {
    const filas = (await cliente
        .from('billing.facturas')
        .where('servicio_id', servicioId)
        .where('estado', 'vencida')
        .select('total', 'pagado')) as Array<{ total: string; pagado: string }>
    const suma = filas.reduce(
        (acc, f) => acc.plus(Decimal.max(new Decimal(f.total).minus(f.pagado ?? 0), 0)),
        new Decimal(0),
    )
    return monto(suma)
}

/**
 * Variables cerradas de un código de Iris a partir de las variables Mustache del envío; null si
 * falta un dato obligatorio (el envío queda `omitido`: nunca se inventa un monto o una fecha).
 */
export async function variablesParaIris(
    cliente: QueryClientContract,
    codigo: CodigoIris,
    variables: Variables,
): Promise<Record<string, string> | null> {
    const factura = grupo(variables, 'factura')
    const pago = grupo(variables, 'pago')
    const servicio = grupo(variables, 'servicio')
    let salida: Record<string, string | null>
    switch (codigo) {
        case 'factura_por_vencer':
        case 'factura_vencida':
            salida = {
                monto: texto(factura.saldo) ?? texto(factura.total),
                moneda: MONEDA,
                vence_en: texto(factura.vence_iso),
                // 0.15.0 (C7): solo en las facturas de suscripción; ausente en las de servicio
                concepto: conceptoValido(factura.concepto),
            }
            break
        // 0.15.0 (bloque C): los datos los ponen los disparadores de R2 y R5 en las variables Mustache
        case 'corte_proximo':
            salida = {
                // el saldo que causa el corte (R2), no solo el de la factura que lo completa
                monto: texto(grupo(variables, 'corte').monto) ?? texto(factura.saldo),
                moneda: MONEDA,
                fecha_corte: texto(grupo(variables, 'corte').fecha_iso),
            }
            break
        case 'promesa_por_vencer': {
            const promesa = grupo(variables, 'promesa')
            salida = { monto: texto(promesa.monto), moneda: MONEDA, vence_en: fechaIsoDe(promesa.vence_iso) }
            break
        }
        case 'debito_fallido': {
            const debito = grupo(variables, 'debito')
            salida = {
                monto: texto(debito.monto) ?? texto(factura.saldo),
                moneda: MONEDA,
                reintenta_el: fechaIsoDe(debito.reintenta_el),
            }
            break
        }
        case 'debito_desactivado':
            salida = {}
            break
        case 'suscripcion_suspendida':
        case 'suscripcion_reactivada':
            salida = { concepto: conceptoValido(grupo(variables, 'suscripcion').concepto) }
            break
        case 'pago_recibido':
            salida = { monto: texto(pago.monto), moneda: MONEDA, fecha: fechaIso(pago.fecha) }
            break
        case 'corte_por_falta_de_pago': {
            const servicioId = entero(servicio.id)
            salida = { monto: servicioId ? await deudaVencida(cliente, servicioId) : null, moneda: MONEDA }
            break
        }
        case 'bienvenida':
            salida = { plan: texto(servicio.plan) }
            break
        case 'bienvenida_servicio': {
            const titular = grupo(variables, 'cliente')
            const servicioId = entero(servicio.id)
            const codigoCliente = texto(titular.codigo)
            salida = {
                nombre: limpio(titular.nombre, 60),
                plan: limpio(servicio.plan, 80),
                precio_mensual: servicioId ? await leerPrecioEfectivo(cliente, servicioId) : null,
                moneda: MONEDA,
                // §12.5: `^[A-Za-z0-9-]{1,30}$`; otro código no se manda (el envío queda omitido)
                codigo_cliente:
                    codigoCliente && /^[A-Za-z0-9-]{1,30}$/.test(codigoCliente) ? codigoCliente : null,
            }
            break
        }
        case 'servicio_reactivado':
            salida = {}
            break
    }
    // las opcionales sin valor se omiten; una obligatoria sin valor deja el envío omitido
    const opcionales = (VARIABLES_OPCIONALES_IRIS[codigo] ?? []) as readonly string[]
    for (const clave of opcionales) if (salida[clave] === null) delete salida[clave]
    if (Object.values(salida).some((v) => v === null)) return null
    return salida as Record<string, string>
}

/**
 * ¿El hecho nació en Iris y ya lo contestó Iris en la conversación? (§7.2–§7.4, decisión del PM
 * 9.2.2). Entonces notify no avisa por ningún canal. La marca es `origen: 'iris'` en el payload, que
 * A3 pone en `comprobante.*` (comprobante con `canal = iris`), en el `pago.registrado` que nace de
 * aprobarlo, en `promesa.*` de promesas y reconexiones pedidas por Iris y en el
 * `servicio.estado_cambiado` que provocan (`contratos/eventos.md`).
 */
export function nacioEnIris(payload: Record<string, unknown>): boolean {
    return payload.origen === 'iris'
}
