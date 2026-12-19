import type { Schema } from '@argosisp/contracts'
import { ipv4ANumero } from './red'

/**
 * Calculadora de una red IPv4 para el formulario de redes (reporte del PM, 16 dic): de un CIDR
 * saca la máscara, el total de IPs, el gateway (la primera utilizable), la primera IP para clientes
 * (la siguiente) y la última utilizable. Mismas reglas que la API (`validarRedIpv4` y
 * `sqlGatewayEfectivo`): en /30 o más grandes la dirección de red y el broadcast no se usan; en /31
 * y /32 se usan todas, y el gateway es la primera.
 */

/** `bits_host`: el CIDR trae bits de host (`192.168.10.5/24`) y la red es `sugerida`. */
export type CalculoRedIpv4 = { estado: 'invalida' } | { estado: 'bits_host', sugerida: string } | {
    estado: 'ok'
    cidr: string
    prefijo: number
    mascara: string
    /** Todas las direcciones del bloque. */
    total: number
    /** Sin la dirección de red ni el broadcast (en /31 y /32, todas). */
    utilizables: number
    gateway: string
    /** null si no queda ninguna IP para clientes (/32). */
    primera: string | null
    ultima: string | null
}

const CIDR = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/

/** Entero sin signo de 32 bits → `a.b.c.d`. */
export function numeroAIpv4(numero: number): string {
    return [24, 16, 8, 0].map(desplazamiento => Math.floor(numero / 2 ** desplazamiento) % 256).join('.')
}

export function calcularRedIpv4(texto: string): CalculoRedIpv4 {
    const partes = CIDR.exec(texto.trim())
    if (!partes) {
        return { estado: 'invalida' }
    }
    const numero = ipv4ANumero(partes[1] ?? '')
    const prefijo = Number(partes[2])
    if (numero === null || !Number.isInteger(prefijo) || prefijo > 32) {
        return { estado: 'invalida' }
    }
    const total = 2 ** (32 - prefijo)
    const base = Math.floor(numero / total) * total
    const cidr = `${numeroAIpv4(base)}/${prefijo}`
    if (base !== numero) {
        return { estado: 'bits_host', sugerida: cidr }
    }
    const conExtremos = prefijo < 31
    const desde = conExtremos ? base + 1 : base
    const hasta = conExtremos ? base + total - 2 : base + total - 1
    const primera = desde + 1 <= hasta ? desde + 1 : null
    return {
        estado: 'ok',
        cidr,
        prefijo,
        mascara: numeroAIpv4((2 ** 32) - total),
        total,
        utilizables: hasta - desde + 1,
        gateway: numeroAIpv4(desde),
        primera: primera === null ? null : numeroAIpv4(primera),
        ultima: primera === null ? null : numeroAIpv4(hasta),
    }
}

/** Campos del formulario que llena la calculadora. */
export type CampoCalculado = 'gateway' | 'rango_inicio' | 'rango_fin'

/**
 * Valores que la calculadora propone para cada campo (`''` si no hay ninguno). `reserva`: «Dejar IPs
 * al inicio para equipos» (decisión del PM, 17 dic): la primera IP del rango se corre esas IPs, sin
 * pasar de la última.
 */
export function valoresCalculados(calculo: CalculoRedIpv4, reserva = 0): Record<CampoCalculado, string> {
    if (calculo.estado !== 'ok') {
        return { gateway: '', rango_inicio: '', rango_fin: '' }
    }
    let primera = calculo.primera
    if (primera !== null && calculo.ultima !== null && reserva > 0) {
        const desde = ipv4ANumero(primera) ?? 0
        const hasta = ipv4ANumero(calculo.ultima) ?? desde
        primera = numeroAIpv4(Math.min(hasta, desde + Math.floor(reserva)))
    }
    return { gateway: calculo.gateway, rango_inicio: primera ?? '', rango_fin: calculo.ultima ?? '' }
}

/**
 * Rellena los campos que siguen vacíos o que aún tienen lo que la calculadora puso antes; lo que la
 * persona cambió a mano no se toca. Devuelve los cambios y lo calculado ahora (para la siguiente vez).
 */
export function rellenarDesdeRed(
    actuales: Record<CampoCalculado, string>,
    anteriores: Record<CampoCalculado, string>,
    calculo: CalculoRedIpv4,
    reserva = 0,
): { cambios: Partial<Record<CampoCalculado, string>>, calculados: Record<CampoCalculado, string> } {
    const calculados = valoresCalculados(calculo, reserva)
    const cambios: Partial<Record<CampoCalculado, string>> = {}
    for (const campo of ['gateway', 'rango_inicio', 'rango_fin'] as const) {
        const actual = actuales[campo].trim()
        if (actual === '' || actual === anteriores[campo]) {
            if (actual !== calculados[campo]) {
                cambios[campo] = calculados[campo]
            }
        }
    }
    return { cambios, calculados }
}

export type TraslapeRedIpv4 = Schema<'TraslapeRedIpv4'>

/** Motivo en palabras simples, igual que el 409 `red_traslapada` de la API. */
export function textoTraslape(traslape: Pick<TraslapeRedIpv4, 'cidr' | 'router_nombre' | 'relacion'>): string {
    if (!traslape.router_nombre) {
        return traslape.relacion === 'igual'
            ? 'Esta red ya está agregada en otro router, fuera de tu alcance'
            : `Se traslapa con ${traslape.cidr} de otro router, fuera de tu alcance`
    }
    return traslape.relacion === 'igual'
        ? `Esta red ya está agregada en el router «${traslape.router_nombre}»`
        : `Se traslapa con ${traslape.cidr} del router «${traslape.router_nombre}»`
}

/** A dónde lleva el enlace del aviso: la red en Direcciones IP. null si queda fuera del alcance. */
export function enlaceTraslape(traslape: Pick<TraslapeRedIpv4, 'red_id'>): string | null {
    return traslape.red_id === null ? null : `/red/ips?red=${traslape.red_id}`
}
