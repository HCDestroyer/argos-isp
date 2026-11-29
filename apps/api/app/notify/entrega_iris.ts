import type { TransactionClientContract, QueryClientContract } from '@adonisjs/lucid/types/database'
import type { CanalNotificacion } from '#shared/eventos'
import { conectorAdmite } from '#integraciones/iris/configuracion'
import { CONTRATO_MARCAS_0150, mensajeriaIrisDe } from '#integraciones/iris/capacidades_iris'
import { CODIGOS_DESDE_0150, bajaIris } from '#notify/whatsapp'
import { crearEnvio, plantillasActivas } from '#notify/envios'
import { cargarDestinatario, type Variables } from '#notify/variables'
import { configPara, disponibilidad } from '#notify/configuracion'
import { chatTelegramPara } from '#notify/telegram/vinculos'

/**
 * Entrega de avisos por Iris con `canal_preferido: "auto"` (contrato Iris 0.15.0 §6.1, §6.2 y §13.3,
 * bloque C, A55). Argos decide **qué y cuándo**; Iris **entrega** por los canales que declara para la
 * empresa (`capacidades.mensajeria[]`, `#integraciones/iris/capacidades_iris`).
 *
 * - **Auto** (C1, C2, C12): Iris ≥ 0.15.0 con `entrega_auto` en la empresa y la intersección del paso
 *   (los canales por los que saldría el aviso) con los canales que Iris declara **para ese código** no
 *   vacía → un solo envío a Iris con `canales_permitidos` = esa intersección, y Argos **no** manda ese
 *   aviso por los canales de la lista. Los que Iris no declara los sigue enviando Argos.
 * - **WhatsApp** como hoy: sin auto (intersección vacía o `entrega_auto: false`), si Iris declara el
 *   código para WhatsApp o si es un Iris sin la marca para la empresa (y el código no es de 0.15.0).
 * - **No se pide** (el paso cae al texto local de Argos, sin intentar el `422`): un código de 0.15.0 a un
 *   Iris anterior o sin declararlo, o un código que Iris no declara para WhatsApp.
 */

export type DecisionEntregaIris =
    | { modo: 'auto'; canales_permitidos: CanalNotificacion[] }
    | { modo: 'whatsapp' }
    | { modo: 'no'; motivo: string }

/** Desde esta versión existe `canal_preferido: "auto"`. */
export const CONTRATO_ENTREGA_AUTO = CONTRATO_MARCAS_0150

export async function decidirEntregaIris(
    trx: QueryClientContract,
    empresaId: number | null,
    codigo: string,
    paso: CanalNotificacion[],
): Promise<DecisionEntregaIris> {
    const nuevo = (CODIGOS_DESDE_0150 as readonly string[]).includes(codigo)
    if (!(await conectorAdmite(CONTRATO_ENTREGA_AUTO, trx))) {
        return nuevo
            ? {
                  modo: 'no',
                  motivo: `WhatsApp: el Iris conectado habla un contrato anterior a 0.15.0 (${codigo})`,
              }
            : { modo: 'whatsapp' }
    }
    const mensajeria = await mensajeriaIrisDe(empresaId, trx)
    if (!mensajeria.declarada) {
        return nuevo
            ? { modo: 'no', motivo: `WhatsApp: Iris no declara la mensajería de la empresa (${codigo})` }
            : { modo: 'whatsapp' }
    }
    const conCodigo = mensajeria.canales.filter((c) => c.codigos.includes(codigo)).map((c) => c.canal)
    if (mensajeria.entrega_auto) {
        // en el orden de la empresa (el de Iris, C2)
        const permitidos = conCodigo.filter((c) => paso.includes(c))
        if (permitidos.length > 0) return { modo: 'auto', canales_permitidos: permitidos }
    }
    if (conCodigo.includes('whatsapp') && paso.includes('whatsapp')) return { modo: 'whatsapp' }
    return {
        modo: 'no',
        motivo: `WhatsApp: Iris no declara el código ${codigo} para WhatsApp en esta empresa`,
    }
}

/** Lo de Iris que queda fijo en el envío (`variables.iris`): mismos bytes en cada reintento. */
export interface AvisoIrisGuardado {
    plantilla: string
    variables: Record<string, string>
    origen?: { tipo: 'iris_orden'; id: string }
    /** 0.15.0: `auto` con su lista; sin la clave, `whatsapp` (lo de siempre) */
    canal_preferido?: 'auto' | 'whatsapp'
    canales_permitidos?: CanalNotificacion[]
    suscripcion_id?: number
    recordatorio?: { disparador: string; orden: number }
}

/** ¿El envío se pidió a Iris con `auto`? */
export function esEnvioAuto(variables: Variables | null | undefined): boolean {
    const iris = (variables?.iris ?? null) as AvisoIrisGuardado | null
    return iris?.canal_preferido === 'auto'
}

/**
 * Respaldo de C12: un aviso `auto` que Iris dejó `bloqueado` con `canal_no_disponible` sale por los
 * canales propios de Argos (correo y Telegram), cada uno con su envío nuevo (otro `envio_id`), con los
 * mismos datos del aviso. Respeta la configuración, el destino y las bajas (C3). Idempotente: un canal
 * que ya tiene envío en ese origen no se repite. Devuelve los ids nuevos a encolar.
 */
export async function respaldoDeAuto(
    trx: TransactionClientContract,
    envio: {
        id: number
        origen: string
        evento: string
        cliente_id: number | null
        empresa_id: number | null
        variables: Variables
    },
    requestId: string,
): Promise<number[]> {
    if (envio.cliente_id === null) return []
    const destinatario = await cargarDestinatario(trx, Number(envio.cliente_id))
    if (!destinatario) return []
    const config = await configPara(envio.empresa_id)
    destinatario.telegramChatId = await chatTelegramPara(trx, Number(envio.cliente_id), config)
    const plantillas = await plantillasActivas(trx, envio.evento)
    const variables = { ...envio.variables }
    delete variables.iris
    const ids: number[] = []
    for (const canal of ['correo', 'telegram'] as const) {
        const plantilla = plantillas.get(canal)
        const destino = canal === 'correo' ? destinatario.email : destinatario.telegramChatId
        if (!plantilla || !destino) continue
        if (!disponibilidad(config, canal, 'clientes').canal) continue
        if (await bajaIris(trx, Number(envio.cliente_id), canal)) continue
        const nuevo = await crearEnvio(trx, {
            origen: envio.origen,
            evento: envio.evento,
            clienteId: Number(envio.cliente_id),
            canal,
            destino,
            variables,
            plantilla,
            requestId,
            fallbackDe: envio.id,
            empresaId: envio.empresa_id,
        })
        if (nuevo.nuevo && nuevo.estado === 'encolado') ids.push(nuevo.id)
    }
    return ids
}
