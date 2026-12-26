import { crearFetchSeguro } from '#integraciones/destino_seguro'
import { createHmac } from 'node:crypto'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { configIris, conectorAdmite, permiteHttpIris } from '#integraciones/iris/configuracion'
import { REINTENTOS_S } from '#integraciones/webhooks_salientes'
import { estadoConectorWhatsapp, type EstadoWhatsapp } from '#notify/whatsapp'
import { configPara } from '#notify/configuracion'
import { esTransitorioIris } from '#notify/idempotencia_iris'
import { enmascararTelefono } from '#notify/contactos'
import { NoEncontrado } from '#shared/errores'

/**
 * Permisos de contacto por WhatsApp hacia Iris (contrato Iris 0.6.0 §6.4). La acción
 * `RegistrarConsentimientoWhatsapp` deja la marca en `notify.consentimientos_iris`; aquí se entrega
 * (`iris:worker`) y se lee (ficha del cliente).
 *
 * - `POST <iris>/api/v1/mensajeria/consentimientos` con `{ empresa_id, cliente_id, canal, estado,
 *   origen, ocurrido_en }` (forma de Iris 0.6.1), el token del conector e `Idempotency-Key =
 *   argos:consentimiento:<empresa_id>:<cliente_id>:<canal>:<ocurrido_en>` (con la empresa: el mismo cliente en dos empresas son dos permisos). Mismos bytes en cada reintento.
 * - `201`/`200 { consentimiento_id, estado_vigente }`: se guardan. `estado_vigente` puede diferir de lo
 *   que se mandó (una baja dada en el chat manda): Argos lo adopta como último estado de contacto
 *   (`notify.contacto_iris`) para no pedir avisos a quien quedó de baja.
 * - Con el conector apagado, sin URL o token, o con contrato < 0.6.0: sigue `pendiente` sin gastar
 *   intentos (sale al activarse, §6.4).
 * - `2xx` → `enviado`. Red, timeout, `429`, `5xx` y el `409` de idempotencia en curso (con cualquiera
 *   de sus dos nombres, `idempotencia_en_curso` o `idempotencia_en_proceso`) se reintentan a 1 min,
 *   5 min, 30 min, 2 h y 12 h (como los webhooks); después, `fallido`. `422` y otro `4xx`, también
 *   otro `409`, → `fallido` sin reintento.
 */

/**
 * `Idempotency-Key` del permiso de contacto (§6.4). Con número (0.10.0, A42; forma del contrato
 * 0.12.1) lleva `huella` = `huellaTelefono(telefono, secreto)`, nunca el número: dos números a la vez
 * son dos permisos. La clave cuenta como dato personal: no va a logs ni a eventos.
 */
export function claveConsentimiento(
    empresaId: number,
    clienteId: number,
    canal: string,
    ocurridoEn: string,
    huella: string | null = null,
): string {
    return huella
        ? `argos:consentimiento:${empresaId}:${clienteId}:${canal}:${huella}:${ocurridoEn}`
        : `argos:consentimiento:${empresaId}:${clienteId}:${canal}:${ocurridoEn}`
}

/**
 * Huella del número en la clave (contrato Iris 0.12.1 §6.4): los 16 primeros caracteres hex del
 * HMAC-SHA256 de `"consentimiento:" + número E.164`, con el secreto del receptor de webhooks de Iris
 * del conector (el mismo con que Argos firma los webhooks). Se calcula **una vez**, al registrar: la
 * clave queda guardada y cada reintento manda esos bytes, aunque el secreto rote después.
 */
export function huellaTelefono(telefono: string, secreto: string): string {
    return createHmac('sha256', secreto)
        .update(`consentimiento:${telefono}`, 'utf8')
        .digest('hex')
        .slice(0, 16)
}

/** Contrato desde el que Iris acepta `telefono` en el permiso de contacto (§6.4, A42). */
export const CONTRATO_CONSENTIMIENTO_POR_NUMERO = '0.10.0'

export interface VistaConsentimiento {
    id: number
    empresa_id: number
    cliente_id: number
    canal: 'whatsapp'
    estado: 'acepta' | 'baja'
    origen: 'argos_panel' | 'argos_portal'
    ocurrido_en: string
    /** número de un contacto (E.164) o null = el permiso del cliente */
    telefono: string | null
    idempotency_key: string
    /** `pendiente` (en la cola hacia Iris), `enviado` o `fallido` */
    entrega: 'pendiente' | 'enviado' | 'fallido'
    intentos: number
    ultimo_error: string | null
    enviado_en: string | null
    /** id del registro en Iris (null hasta que Iris responde) */
    consentimiento_id: string | null
    /** estado que quedó vigente en Iris; puede diferir de `estado` */
    estado_vigente: 'acepta' | 'baja' | null
}

interface FilaConsentimiento {
    id: number
    empresa_id: number
    cliente_id: number
    canal: 'whatsapp'
    estado: 'acepta' | 'baja'
    origen: 'argos_panel' | 'argos_portal'
    ocurrido_en: Date
    telefono: string | null
    idempotency_key: string
    entrega: 'pendiente' | 'enviado' | 'fallido'
    intentos: number
    ultimo_error: string | null
    enviado_en: Date | null
    consentimiento_id: string | null
    estado_vigente: 'acepta' | 'baja' | null
}

const COLUMNAS = [
    'id',
    'empresa_id',
    'cliente_id',
    'canal',
    'estado',
    'origen',
    'ocurrido_en',
    'telefono',
    'idempotency_key',
    'entrega',
    'intentos',
    'ultimo_error',
    'enviado_en',
    'consentimiento_id',
    'estado_vigente',
]

function vista(f: FilaConsentimiento): VistaConsentimiento {
    return {
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        cliente_id: Number(f.cliente_id),
        canal: f.canal,
        estado: f.estado,
        origen: f.origen,
        ocurrido_en: new Date(f.ocurrido_en).toISOString(),
        telefono: f.telefono ?? null,
        idempotency_key: f.idempotency_key,
        entrega: f.entrega,
        intentos: Number(f.intentos),
        ultimo_error: f.ultimo_error,
        enviado_en: f.enviado_en ? new Date(f.enviado_en).toISOString() : null,
        consentimiento_id: f.consentimiento_id,
        estado_vigente: f.estado_vigente,
    }
}

export async function verConsentimiento(
    cliente: QueryClientContract,
    clave: string,
): Promise<VistaConsentimiento> {
    const fila = (await cliente
        .from('notify.consentimientos_iris')
        .where('idempotency_key', clave)
        .select(COLUMNAS)
        .firstOrFail()) as FilaConsentimiento
    return vista(fila)
}

/** Cuerpo exacto de `POST /mensajeria/consentimientos` (§6.4, forma de Iris 0.6.1). */
export function cuerpoConsentimiento(
    f: Pick<
        VistaConsentimiento,
        'empresa_id' | 'cliente_id' | 'canal' | 'estado' | 'origen' | 'ocurrido_en'
    > & {
        telefono?: string | null
    },
) {
    return JSON.stringify({
        empresa_id: f.empresa_id,
        cliente_id: f.cliente_id,
        canal: f.canal,
        estado: f.estado,
        origen: f.origen,
        ocurrido_en: f.ocurrido_en,
        // 0.10.0 (A42, §6.4): el permiso de un número de contacto
        ...(f.telefono ? { telefono: f.telefono } : {}),
    })
}

// ── Entrega ──────────────────────────────────────────────────────────────────────────────────

/** destino validado con DNS y conexión fijada (INF-16, `#integraciones/destino_seguro`) */
const fetchConsentimientosSeguro = crearFetchSeguro(permiteHttpIris)
let fetchConsentimientos: typeof fetch = fetchConsentimientosSeguro

/** `fetch` de la entrega (las pruebas lo reemplazan). */
export function fijarFetchConsentimientosIris(fn?: typeof fetch) {
    fetchConsentimientos = fn ?? fetchConsentimientosSeguro
}

export interface ResultadoEntregaConsentimientos {
    enviados: number
    reintentar: number
    fallidos: number
    /** el conector no permite enviar: quedan pendientes */
    en_espera: number
}

/** Entrega los consentimientos pendientes que tocan ahora (bucle de `node ace iris:worker`). */
export async function entregarConsentimientosIris(
    opciones: { limite?: number; ahora?: Date } = {},
): Promise<ResultadoEntregaConsentimientos> {
    const resultado: ResultadoEntregaConsentimientos = {
        enviados: 0,
        reintentar: 0,
        fallidos: 0,
        en_espera: 0,
    }
    const ahora = opciones.ahora ?? new Date()
    const pendientes = (await db
        .from('notify.consentimientos_iris')
        .where('entrega', 'pendiente')
        .where('proximo_intento_en', '<=', ahora)
        .orderBy('id')
        .limit(opciones.limite ?? 50)
        .select(COLUMNAS)) as FilaConsentimiento[]
    if (pendientes.length === 0) return resultado

    const conector = await estadoConectorWhatsapp()
    const config = await configIris()
    if (!conector.disponible || !config.urlBase || !config.token) {
        resultado.en_espera = pendientes.length
        return resultado
    }
    // El permiso por número solo sale a un Iris que lo entiende (≥ 0.10.0); si no, espera
    const porNumero = await conectorAdmite(CONTRATO_CONSENTIMIENTO_POR_NUMERO)
    const url = `${config.urlBase.replace(/\/+$/, '')}/api/v1/mensajeria/consentimientos`

    for (const fila of pendientes) {
        const datos = vista(fila)
        if (datos.telefono && !porNumero) {
            resultado.en_espera++
            continue
        }
        // Toma la fila: otra réplica del worker no la manda a la vez
        const tomada = await db
            .from('notify.consentimientos_iris')
            .where('id', datos.id)
            .where('entrega', 'pendiente')
            .where('intentos', datos.intentos)
            .update({ intentos: datos.intentos + 1, updated_at: db.knexRawQuery('now()') })
        if (Number(tomada) === 0) continue
        const intento = datos.intentos + 1
        let status: number | null = null
        let error: string | null = null
        let reintentable = true
        let respuestaIris: { consentimiento_id: string | null; estado_vigente: 'acepta' | 'baja' | null } = {
            consentimiento_id: null,
            estado_vigente: null,
        }
        try {
            const respuesta = await fetchConsentimientos(url, {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${config.token}`,
                    'content-type': 'application/json',
                    accept: 'application/json',
                    'idempotency-key': datos.idempotency_key,
                },
                body: cuerpoConsentimiento(datos),
                signal: AbortSignal.timeout(10_000),
            })
            status = respuesta.status
            const crudo = await respuesta.text()
            if (!respuesta.ok) {
                error = `Iris ${status} ${crudo.slice(0, 500)}`
                reintentable = esTransitorioIris(status, crudo)
            } else {
                respuestaIris = leerRespuesta(crudo)
            }
        } catch (e) {
            error = `Iris no respondió: ${mensajeErrorSeguro(e)}`
        }

        if (!error) {
            await db.transaction(async (trx) => {
                await trx
                    .from('notify.consentimientos_iris')
                    .where('id', datos.id)
                    .update({
                        entrega: 'enviado',
                        ultimo_status: status,
                        ultimo_error: null,
                        consentimiento_id: respuestaIris.consentimiento_id,
                        estado_vigente: respuestaIris.estado_vigente,
                        enviado_en: trx.knexRawQuery('now()'),
                        updated_at: trx.knexRawQuery('now()'),
                    })
                if (respuestaIris.estado_vigente && respuestaIris.estado_vigente !== datos.estado) {
                    await adoptarEstadoVigente(trx, datos, respuestaIris.estado_vigente)
                }
            })
            resultado.enviados++
            continue
        }
        // Si Iris repite el número en su error, no queda en claro ni en la fila ni en el log
        // Si Iris repite el número o la clave (dato personal) en su error, no quedan en la fila ni en el log
        if (datos.telefono) {
            error = error
                .replaceAll(datos.telefono, enmascararTelefono(datos.telefono))
                .replaceAll(datos.idempotency_key, 'argos:consentimiento:***')
        }
        const espera = REINTENTOS_S[intento - 1]
        const definitivo = !reintentable || espera === undefined
        await db
            .from('notify.consentimientos_iris')
            .where('id', datos.id)
            .update({
                entrega: definitivo ? 'fallido' : 'pendiente',
                ultimo_status: status,
                ultimo_error: error.slice(0, 2000),
                proximo_intento_en: definitivo
                    ? db.knexRawQuery('now()')
                    : new Date(ahora.getTime() + espera * 1000),
                updated_at: db.knexRawQuery('now()'),
            })
        if (definitivo) {
            resultado.fallidos++
            logger.warn({ consentimiento: datos.id, error }, 'iris: consentimiento no entregado')
        } else {
            resultado.reintentar++
        }
    }
    return resultado
}

function leerRespuesta(crudo: string): {
    consentimiento_id: string | null
    estado_vigente: 'acepta' | 'baja' | null
} {
    try {
        const json = JSON.parse(crudo) as Record<string, unknown>
        const id = json.consentimiento_id
        const vigente = json.estado_vigente
        return {
            consentimiento_id:
                typeof id === 'string' || typeof id === 'number' ? String(id).slice(0, 200) : null,
            estado_vigente: vigente === 'acepta' || vigente === 'baja' ? vigente : null,
        }
    } catch {
        return { consentimiento_id: null, estado_vigente: null }
    }
}

/**
 * Iris dejó vigente otro estado (p. ej. el cliente dio de baja en el chat): Argos lo adopta como
 * último estado de contacto, salvo que ya tenga uno más nuevo.
 */
async function adoptarEstadoVigente(
    trx: TransactionClientContract,
    datos: VistaConsentimiento,
    vigente: 'acepta' | 'baja',
) {
    await trx.rawQuery(
        `INSERT INTO notify.contacto_iris (cliente_id, canal, estado, ocurrido_en, origen, empresa_id)
         VALUES (?, ?, ?, ?, 'iris_vigente', ?)
         ON CONFLICT (cliente_id, canal) DO UPDATE SET
            estado = EXCLUDED.estado, origen = EXCLUDED.origen, empresa_id = EXCLUDED.empresa_id,
            webhook_id = NULL, updated_at = now()
         WHERE notify.contacto_iris.ocurrido_en <= EXCLUDED.ocurrido_en`,
        [datos.cliente_id, datos.canal, vigente, datos.ocurrido_en, datos.empresa_id] as any[],
    )
}

// ── Lectura (ficha del cliente) ──────────────────────────────────────────────────────────────

export interface VistaWhatsappCliente {
    cliente_id: number
    /** el canal está encendido en la configuración que aplica y el conector lo permite */
    canal: { activo: boolean; disponible: boolean; motivo: string | null }
    /** último estado de contacto conocido en Argos: una baja de Iris o lo último que marcó Argos */
    contacto: { estado: 'acepta' | 'baja'; ocurrido_en: string; origen: string } | null
    /** última marca enviada (o por enviar) a Iris */
    ultimo_consentimiento: VistaConsentimiento | null
}

/** `GET /notificaciones/whatsapp/clientes/:id`. `empresaId`: la empresa activa (su configuración). */
export async function verWhatsappCliente(
    clienteId: number,
    empresaId: number | null,
): Promise<VistaWhatsappCliente> {
    const config = await configPara(empresaId)
    const conector: EstadoWhatsapp = await estadoConectorWhatsapp()
    const contacto = (await db
        .from('notify.contacto_iris')
        .where('cliente_id', clienteId)
        .where('canal', 'whatsapp')
        .select('estado', 'ocurrido_en', 'origen')
        .first()) as { estado: 'acepta' | 'baja'; ocurrido_en: Date; origen: string } | null
    const ultimo = (await db
        .from('notify.consentimientos_iris')
        .where('cliente_id', clienteId)
        .orderBy('id', 'desc')
        .select(COLUMNAS)
        .first()) as FilaConsentimiento | null
    return {
        cliente_id: clienteId,
        canal: {
            activo: config.whatsapp.activo,
            disponible: config.whatsapp.activo && conector.disponible,
            motivo: !config.whatsapp.activo
                ? 'WhatsApp apagado en la configuración de notificaciones'
                : conector.motivo,
        },
        contacto: contacto
            ? {
                  estado: contacto.estado,
                  ocurrido_en: new Date(contacto.ocurrido_en).toISOString(),
                  origen: contacto.origen,
              }
            : null,
        ultimo_consentimiento: ultimo ? vista(ultimo) : null,
    }
}

// ── Aviso de un pago (pantalla de éxito del cobro) ───────────────────────────────────────────

export interface VistaAvisoPagoWhatsapp {
    pago_id: number
    cliente_id: number
    empresa_id: number
    canal: { activo: boolean; disponible: boolean; motivo: string | null }
    /** la plantilla `whatsapp` de `pago.registrado` (`pago_recibido`) está activa */
    plantilla_activa: boolean
    envio: {
        id: number
        evento: string
        estado: 'encolado' | 'enviado' | 'fallido' | 'omitido'
        error: string | null
        motivo: string | null
        enviado_en: string | null
        entregado_en: string | null
        leido_en: string | null
        created_at: string
    } | null
}

function iso(valor: unknown): string | null {
    return valor ? new Date(valor as string | Date).toISOString() : null
}

/**
 * `GET /notificaciones/pagos/:id/whatsapp`: si el comprobante del pago sale por WhatsApp (Iris) y en
 * qué estado va el último envío de ese pago. Solo lee; el envío lo programa el consumidor de
 * `pago.registrado`. `null` en `envio` = aún no se programa (o no corresponde).
 */
export async function verAvisoPagoWhatsapp(pagoId: number): Promise<VistaAvisoPagoWhatsapp> {
    const pago = (await db
        .from('billing.pagos')
        .where('id', pagoId)
        .select('cliente_id', 'empresa_id')
        .first()) as { cliente_id: number; empresa_id: number } | null
    if (!pago) throw new NoEncontrado('pago')
    const config = await configPara(pago.empresa_id)
    const conector: EstadoWhatsapp = await estadoConectorWhatsapp()
    const plantilla = await db
        .from('notify.plantillas')
        .where('canal', 'whatsapp')
        .whereIn('evento', ['pago.registrado', 'comprobante.aprobado'])
        .where('activa', true)
        .select('id')
        .first()
    const envio = (await db
        .from('notify.envios')
        .where('cliente_id', pago.cliente_id)
        .where('canal', 'whatsapp')
        .whereIn('evento', ['pago.registrado', 'comprobante.aprobado'])
        .whereRaw(`variables->'pago'->>'id' = ?`, [String(pagoId)])
        .orderBy('id', 'desc')
        .select(
            'id',
            'evento',
            'estado',
            'error',
            'motivo',
            'enviado_en',
            'entregado_en',
            'leido_en',
            'created_at',
        )
        .first()) as Record<string, unknown> | null
    return {
        pago_id: pagoId,
        cliente_id: pago.cliente_id,
        empresa_id: pago.empresa_id,
        canal: {
            activo: config.whatsapp.activo,
            disponible: config.whatsapp.activo && conector.disponible,
            motivo: !config.whatsapp.activo
                ? 'WhatsApp apagado en la configuración de notificaciones'
                : conector.motivo,
        },
        plantilla_activa: Boolean(plantilla),
        envio: envio
            ? {
                  id: Number(envio.id),
                  evento: String(envio.evento),
                  estado: envio.estado as 'encolado' | 'enviado' | 'fallido' | 'omitido',
                  error: (envio.error as string | null) ?? null,
                  motivo: (envio.motivo as string | null) ?? null,
                  enviado_en: iso(envio.enviado_en),
                  entregado_en: iso(envio.entregado_en),
                  leido_en: iso(envio.leido_en),
                  created_at: iso(envio.created_at)!,
              }
            : null,
    }
}
