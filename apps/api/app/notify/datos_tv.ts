import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { descifrar } from '#shared/cifrado'
import { filaIptv } from '#core/iptv'
import { entregaCredencialesIptv } from '#core/iptv_ajustes'
import { renderizar } from '#notify/plantillas'
import type { Variables } from '#notify/variables'

/**
 * Aviso «Datos de tu TV» (diseño «Configuración de TV», ◆1, parte de envío; `contratos/nodo-iptv.md`
 * §7). Cuando la empresa entrega la clave de TV **por Argos** (`iptv.entrega_credenciales = 'argos'`),
 * cada alta o cambio de la contraseña de TV (`servicio.config_cambiada` con `credenciales_iptv`) avisa
 * al titular con su usuario y contraseña.
 *
 * - **El ajuste es de A1** (`core.iptv_ajustes`, `GET|PUT /empresas/:id/iptv`). Se lee con
 *   `LECTOR_AJUSTE_NUCLEO` (adaptador de `entregaCredencialesIptv`), conectado de fábrica en todos los
 *   procesos; sin fila vale `ninguno` y **no sale nada**. La decisión es `debeAvisarDatosTv(ajuste, origen)`: `argos` siempre; `iris` si la contraseña no
 *   la escribió el técnico en Iris (`origen_contrasena` ≠ `iris`).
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

/**
 * El lector conectado: el ajuste de A1 (`entregaCredencialesIptv` de `#core/iptv_ajustes`, sin fila =
 * `ninguno`), con el orden de argumentos de notify. Va como valor del módulo y no en un arranque: así lo
 * tienen todos los procesos que avisan (API, `notify:worker`, pruebas) sin depender del orden de arranque.
 */
export const LECTOR_AJUSTE_NUCLEO: LectorEntregaIptv = (empresaId, cliente) =>
    entregaCredencialesIptv(cliente, empresaId)

let lector: LectorEntregaIptv = LECTOR_AJUSTE_NUCLEO

/** Cambia el lector del ajuste (pruebas); `null` vuelve al de A1. */
export function fijarLectorEntregaIptv(nuevo: LectorEntregaIptv | null): void {
    lector = nuevo ?? LECTOR_AJUSTE_NUCLEO
}

export function leerEntregaIptv(empresaId: number, cliente: QueryClientContract) {
    return lector(empresaId, cliente)
}

/** ¿Este ajuste manda la clave por Argos? Solo `argos`; cualquier otro valor (o ninguno), no. */
export function entregaPorArgos(ajuste: unknown): boolean {
    return ajuste === 'argos'
}

/**
 * ¿Con este ajuste puede salir el aviso? `argos` siempre; `iris` solo si la contraseña no la escribió el
 * técnico en Iris (lo decide `debeAvisarDatosTv` con el origen). Filtro barato antes de leer el servicio.
 */
export function entregaPuedeAvisar(ajuste: unknown): boolean {
    return ajuste === 'argos' || ajuste === 'iris'
}

/**
 * Decisión del aviso (pedido de Iris, 18 dic): con `argos`, se manda; con `iris`, se manda salvo que la
 * contraseña la haya escrito el técnico en Iris (`origen_contrasena = iris`): si la generó Argos, Iris no
 * la tiene y el cliente se quedaría sin ella. Con `ninguno` (o sin ajuste), no.
 */
export function debeAvisarDatosTv(ajuste: unknown, origenContrasena: string | null): boolean {
    if (ajuste === 'argos') return true
    if (ajuste === 'iris') return origenContrasena !== 'iris'
    return false
}

/**
 * `origen_contrasena` del servicio, leído directo de `core.servicios_iptv` (tolerante: cualquier valor o
 * null). Adaptador mientras llega `origenContrasenaIptv` de A1 (#480, que suma el origen `iris`); antes
 * de #480 nunca vale `iris`, así que con el ajuste `iris` Argos manda el aviso.
 */
export async function origenContrasenaTv(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<string | null> {
    const fila = (await cliente
        .from('core.servicios_iptv')
        .where('servicio_id', servicioId)
        .select('origen_contrasena')
        .first()) as { origen_contrasena: unknown } | null
    return typeof fila?.origen_contrasena === 'string' ? fila.origen_contrasena : null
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

/** La contraseña de TV vigente del servicio si Argos la tiene (null: no hay o la puso Nodo). */
export async function contrasenaTv(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<{ usuario: string; contrasena: string } | null> {
    const fila = await filaIptv(servicioId, cliente)
    if (!fila || (fila.origen_contrasena as string) === 'nodo' || !fila.contrasena_cifrada) return null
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
