import type { Transaccion } from '#shared/domain_action'
import { EVENTO_BIENVENIDA } from '#notify/instalacion'
import { seguirBienvenida } from '#notify/bienvenida'
import { esEnvioAuto, respaldoDeAuto } from '#notify/entrega_iris'
import type { Variables } from '#notify/variables'

const CANALES_REALES = ['whatsapp', 'correo', 'telegram'] as const

/**
 * Acuse de un aviso de WhatsApp que Iris tenía en cola (contrato Iris 0.6.0 §6.6): lo aplican el
 * receptor de webhooks (`aviso.entregado`, `aviso.fallido`) y la conciliación de los envíos que
 * esperan hace más de 24 h (`ConciliarAvisosIris`). Solo se llama dentro de una acción.
 *
 * - Solo mueve un envío `whatsapp` que sigue `encolado`: `entregado` → `enviado` (con
 *   `entregado_en` y `leido_en`), `fallido` → `fallido` con el motivo de Iris (las dos emiten
 *   `notificacion.enviada`), `bloqueado` (solo por `GET /mensajeria/avisos/:id`, Iris 0.6.1) →
 *   `omitido` con el motivo, sin evento (como un `202 bloqueado`).
 * - Idempotente: un acuse repetido o atrasado no cambia nada (`cambio: false`). Un `leido_en` que
 *   llega después de la entrega solo completa esa columna.
 * - Sin respaldo por correo: el aviso ya salió por todos los canales del cliente al programarse.
 * - **0.15.0 (§13.3, C5 y C12):** en un envío `auto`, `canal` (el real de Iris) reemplaza al de la fila
 *   (`whatsapp` hasta el acuse), salvo que ese origen ya tenga un envío propio por ese canal; un
 *   `bloqueado` con `canal_no_disponible` crea el respaldo por los canales de Argos (`respaldo`, ids a
 *   encolar).
 * - **0.15.1 (§6.6, §13.3):** el `bloqueado` también llega por el webhook `aviso.bloqueado` (un aviso
 *   `auto` cuyo canal dejó de servir antes del primer envío), con el mismo respaldo; `aviso.fallido` admite
 *   el motivo `baja`, que se guarda como cualquier otro motivo de Iris.
 */

export interface Acuse {
    envioId: number
    tipo: 'entregado' | 'fallido' | 'bloqueado'
    avisoId: string | null
    entregadoEn?: string | null
    leidoEn?: string | null
    /**
     * `vencido`, `numero_invalido`, `destino_invalido`, `rechazado_por_canal`, `agotado` y, desde 0.15.1,
     * `baja` (el cliente dio de baja el canal después del encolado); en `bloqueado`, el motivo del bloqueo
     */
    motivo?: string | null
    detalle?: string | null
    /** 0.15.0: el canal real con el que Iris entregó o falló un aviso `auto` */
    canal?: string | null
    /**
     * 0.15.1 (webhook `aviso.bloqueado`, §6.6): solo se aplica a un envío pedido con `auto`; uno con canal
     * explícito no cambia (`no_auto`), porque Iris termina esos con `aviso.fallido`.
     */
    soloAuto?: boolean
}

export interface ResultadoAcuse {
    encontrado: boolean
    cambio: boolean
    cliente_id: number | null
    empresa_id: number | null
    estado: string | null
    /** 0.15.0 (C12): envíos de respaldo creados (hay que encolarlos) */
    respaldo?: number[]
    /** 0.15.1: el acuse pedía un envío `auto` (`soloAuto`) y este no lo es; no cambió nada */
    no_auto?: boolean
}

function instante(valor: string | null | undefined): string | null {
    return valor && !Number.isNaN(Date.parse(valor)) ? new Date(valor).toISOString() : null
}

export async function aplicarAcuseIris(t: Transaccion, acuse: Acuse): Promise<ResultadoAcuse> {
    const envio = (await t.trx
        .from('notify.envios')
        .where('id', acuse.envioId)
        .where('canal', 'whatsapp')
        .forUpdate()
        .select(
            'id',
            'origen',
            'cliente_id',
            'empresa_id',
            'evento',
            'estado',
            'proveedor_id',
            'leido_en',
            'variables',
        )
        .first()) as {
        id: number
        origen: string
        cliente_id: number | null
        empresa_id: number | null
        evento: string
        estado: string
        proveedor_id: string | null
        leido_en: Date | null
        variables: Variables
    } | null
    if (!envio) return { encontrado: false, cambio: false, cliente_id: null, empresa_id: null, estado: null }
    const base = {
        encontrado: true,
        cliente_id: envio.cliente_id === null ? null : Number(envio.cliente_id),
        empresa_id: envio.empresa_id === null ? null : Number(envio.empresa_id),
    }
    const leido = instante(acuse.leidoEn)

    if (acuse.soloAuto && !esEnvioAuto(envio.variables)) {
        return { ...base, cambio: false, estado: envio.estado, no_auto: true }
    }
    if (envio.estado !== 'encolado') {
        if (acuse.tipo === 'entregado' && envio.estado === 'enviado' && leido && !envio.leido_en) {
            await t.trx.from('notify.envios').where('id', envio.id).update({ leido_en: leido })
            return { ...base, cambio: true, estado: envio.estado }
        }
        return { ...base, cambio: false, estado: envio.estado }
    }

    const comun = {
        proveedor_id: envio.proveedor_id ?? acuse.avisoId,
        updated_at: t.trx.knexRawQuery('now()'),
    }
    if (acuse.tipo === 'bloqueado') {
        await t.trx
            .from('notify.envios')
            .where('id', envio.id)
            .update({
                ...comun,
                estado: 'omitido',
                motivo: `Iris: ${acuse.motivo ?? 'bloqueado'}`.slice(0, 500),
            })
        if (envio.evento === EVENTO_BIENVENIDA) await seguirBienvenida(t, envio.origen)
        const respaldo =
            acuse.motivo === 'canal_no_disponible' && esEnvioAuto(envio.variables)
                ? await respaldoDeAuto(t.trx, envio, t.ctx.requestId)
                : []
        return { ...base, cambio: true, estado: 'omitido', respaldo }
    }
    // 0.15.0 (C5): con `auto`, el envío queda con el canal real
    let canal: (typeof CANALES_REALES)[number] = 'whatsapp'
    const real = CANALES_REALES.find((c) => c === acuse.canal)
    if (real && real !== 'whatsapp' && esEnvioAuto(envio.variables)) {
        const consulta = t.trx.from('notify.envios').where('origen', envio.origen).where('canal', real)
        if (envio.cliente_id === null) consulta.whereNull('cliente_id')
        else consulta.where('cliente_id', envio.cliente_id)
        const ocupado = await consulta.select('id').first()
        if (!ocupado) canal = real
    }
    if (canal !== 'whatsapp') {
        await t.trx.from('notify.envios').where('id', envio.id).update({ canal })
    }
    if (acuse.tipo === 'entregado') {
        const entregado = instante(acuse.entregadoEn)
        await t.trx
            .from('notify.envios')
            .where('id', envio.id)
            .update({
                ...comun,
                estado: 'enviado',
                error: null,
                enviado_en: entregado ?? t.trx.knexRawQuery('now()'),
                entregado_en: entregado ?? t.trx.knexRawQuery('now()'),
                leido_en: leido,
            })
    } else {
        const motivo = acuse.motivo ?? 'desconocido'
        await t.trx
            .from('notify.envios')
            .where('id', envio.id)
            .update({
                ...comun,
                estado: 'fallido',
                error: `Iris: ${motivo}${acuse.detalle ? ` (${acuse.detalle})` : ''}`.slice(0, 2000),
            })
    }
    const estado = acuse.tipo === 'entregado' ? 'enviado' : 'fallido'
    // 0.9.0 §12.5: el WhatsApp de la bienvenida reenvía a Iris lo que Iris informó
    if (envio.evento === EVENTO_BIENVENIDA) await seguirBienvenida(t, envio.origen)
    if (base.cliente_id !== null) {
        await t.emit('notificacion.enviada', {
            cliente_id: base.cliente_id,
            canal,
            evento_origen: envio.evento,
            estado,
        })
    }
    return { ...base, cambio: true, estado }
}

/** Lo mínimo de una cola de envíos (`ColaEnvios` de `#notify/cola`). */
interface ColaRespaldo {
    encolar(envioIds: number[]): Promise<void>
}

let colaRespaldoDePrueba: ColaRespaldo | null = null

/** Solo pruebas: la cola donde `seguirRespaldoIris` deja los envíos de respaldo (null = BullMQ). */
export function fijarColaRespaldoParaPruebas(cola: ColaRespaldo | null): void {
    colaRespaldoDePrueba = cola
}

/**
 * Después del COMMIT de un `bloqueado` con respaldo (0.15.0 C12; desde 0.15.1 también por el webhook
 * `aviso.bloqueado`): encola los envíos de respaldo y relee las capacidades de Iris. Nunca lanza (el
 * envío ya quedó registrado; si la cola falla, el respaldo queda `encolado` y se ve en el panel).
 */
export async function seguirRespaldoIris(envioIds: number[]): Promise<void> {
    try {
        if (envioIds.length > 0) {
            if (colaRespaldoDePrueba) {
                await colaRespaldoDePrueba.encolar(envioIds)
            } else {
                const { ColaEnviosBullmq } = await import('#notify/cola')
                const cola = new ColaEnviosBullmq()
                try {
                    await cola.encolar(envioIds)
                } finally {
                    await cola.cerrar()
                }
            }
        }
        const { releerCapacidadesIris } = await import('#integraciones/iris/capacidades_iris')
        await releerCapacidadesIris('canal_no_disponible')
    } catch (error) {
        const { default: logger } = await import('@adonisjs/core/services/logger')
        logger.warn(
            { err: error, envios: envioIds },
            'iris: no se pudo encolar el respaldo de un aviso bloqueado',
        )
    }
}
