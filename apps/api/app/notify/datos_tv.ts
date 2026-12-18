import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { descifrar } from '#shared/cifrado'
import { filaIptv } from '#core/iptv'
import { renderizar } from '#notify/plantillas'
import type { Variables } from '#notify/variables'

/**
 * Aviso «Datos de tu TV» (diseño «Configuración de TV», ◆1, parte de envío; `contratos/nodo-iptv.md`
 * §7). Cuando la empresa entrega la clave de TV **por Argos** (`iptv.entrega_credenciales = 'argos'`),
 * cada alta o cambio de la contraseña de TV (`servicio.config_cambiada` con `credenciales_iptv`) avisa
 * al titular con su usuario y contraseña.
 *
 * - **El ajuste es de A1** (N-A6, otra rama). Aquí se lee con un lector intercambiable
 *   (`fijarLectorEntregaIptv`): de fábrica no hay lector y vale `ninguno`, así que **no sale nada**
 *   hasta que A1 lo conecte. La decisión es `entregaPorArgos(ajuste)`.
 * - **La contraseña nunca se guarda**: el envío (`notify.envios`) guarda el texto con `***` y, en
 *   `variables.datos_tv`, la plantilla sin renderizar; `EnviarNotificacion` descifra la contraseña de
 *   `core.servicios_iptv` al entregar y renderiza en memoria (`cuerpoDatosTv`). La auditoría de las
 *   dos acciones solo lleva ids.
 * - **Solo al cliente y por correo**. WhatsApp va por Iris, que no tiene plantilla para esto y cuya
 *   regla es mandar claves por enlace y nunca por el chat: queda como pregunta en `a6.md`. Una
 *   contraseña puesta en Nodo (`origen_contrasena = nodo`) no está en Argos: no se avisa.
 */

/** Plantilla (evento de `notify.plantillas`) del aviso. */
export const EVENTO_DATOS_TV = 'iptv.datos_tv'

/** Canales por los que puede salir (la contraseña va solo directo al cliente). */
export const CANALES_DATOS_TV = ['correo'] as const

export type EntregaCredencialesIptv = 'ninguno' | 'iris' | 'argos'

/** Lee el ajuste `iptv.entrega_credenciales` de una empresa (null = sin ajuste, como `ninguno`). */
export type LectorEntregaIptv = (
    empresaId: number,
    cliente: QueryClientContract,
) => Promise<EntregaCredencialesIptv | string | null>

const SIN_AJUSTE: LectorEntregaIptv = async () => null

let lector: LectorEntregaIptv = SIN_AJUSTE

/** Conecta el lector del ajuste (A1, cuando exista); `null` vuelve al de fábrica (apagado). */
export function fijarLectorEntregaIptv(nuevo: LectorEntregaIptv | null): void {
    lector = nuevo ?? SIN_AJUSTE
}

export function leerEntregaIptv(empresaId: number, cliente: QueryClientContract) {
    return lector(empresaId, cliente)
}

/** ¿Este ajuste manda la clave por Argos? Solo `argos`; cualquier otro valor (o ninguno), no. */
export function entregaPorArgos(ajuste: unknown): boolean {
    return ajuste === 'argos'
}

/** El evento cambió el usuario o la contraseña de TV. */
export function esCambioCredencialesTv(evento: string, payload: Record<string, unknown>): boolean {
    return (
        evento === 'servicio.config_cambiada' &&
        Array.isArray(payload.campos) &&
        payload.campos.includes('credenciales_iptv')
    )
}

/** Lo que guarda el envío en `variables.datos_tv`: la plantilla sin renderizar (sin la contraseña). */
export interface PlantillaDatosTv {
    servicio_id: number
    asunto: string | null
    cuerpo: string
}

/** La contraseña de TV vigente del servicio si es de Argos (null: no hay o la puso Nodo). */
export async function contrasenaTv(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<{ usuario: string; contrasena: string } | null> {
    const fila = await filaIptv(servicioId, cliente)
    if (!fila || fila.origen_contrasena !== 'argos' || !fila.contrasena_cifrada) return null
    return { usuario: fila.usuario, contrasena: descifrar(fila.contrasena_cifrada) }
}

/**
 * Texto para entregar un envío de «Datos de tu TV»: la plantilla guardada en el envío renderizada con
 * la contraseña vigente, en memoria. null si ya no hay una contraseña de Argos (no se envía).
 */
export async function cuerpoDatosTv(
    cliente: QueryClientContract,
    variables: Variables,
): Promise<{ asunto: string | null; cuerpo: string } | null> {
    const plantilla = variables.datos_tv as PlantillaDatosTv | undefined
    if (!plantilla?.servicio_id || !plantilla.cuerpo) return null
    const credenciales = await contrasenaTv(cliente, Number(plantilla.servicio_id))
    if (!credenciales) return null
    const conClave = { ...variables, iptv: { ...credenciales } }
    return {
        asunto: plantilla.asunto ? renderizar(plantilla.asunto, conClave).trim() : null,
        cuerpo: renderizar(plantilla.cuerpo, conClave).trim(),
    }
}
