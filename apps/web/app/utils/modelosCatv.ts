import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import { z } from 'zod'

/**
 * «Cable por modelo» en el ACS (tablero `TvCatvModelos`, aprobado el 18 dic 2026): textos de la lista,
 * de la última prueba y el esquema espejo del validador de A6 (`POST/PUT /integraciones/acs/modelos-catv`).
 */
type Modelo = Schema<'ModeloCatvAcs'>
type Prueba = Schema<'PruebaRutaCatv'>
type TipoValor = Modelo['tipo_valor']

export const TIPOS_VALOR_CATV: Record<TipoValor, string> = {
    'xsd:boolean': 'Sí / no',
    'xsd:unsignedInt': 'Número',
    'xsd:int': 'Número con signo',
    'xsd:string': 'Texto',
}

/** Valores de fábrica al elegir el tipo (el técnico los cambia si su modelo usa otros). */
export const VALORES_TIPO_CATV: Record<TipoValor, { encendido: string, apagado: string }> = {
    'xsd:boolean': { encendido: 'true', apagado: 'false' },
    'xsd:unsignedInt': { encendido: '1', apagado: '0' },
    'xsd:int': { encendido: '1', apagado: '0' },
    'xsd:string': { encendido: '', apagado: '' },
}

/** La última prueba guardada: «Probada», «Falló» o «Sin probar». */
export function estadoPruebaCatv(m: Pick<Modelo, 'probado_en' | 'prueba_ok'>): { etiqueta: string, color: NonNullable<BadgeProps['color']>, icono: string } {
    if (!m.probado_en || m.prueba_ok === null) {
        return { etiqueta: 'Sin probar', color: 'neutral', icono: 'i-lucide-info' }
    }
    return m.prueba_ok
        ? { etiqueta: 'Probada', color: 'success', icono: 'i-lucide-check' }
        : { etiqueta: 'Falló', color: 'error', icono: 'i-lucide-circle-x' }
}

/** «hoy 09:12 · leyó «true»» o «… · «el parámetro no existe»». */
export function detallePruebaCatv(m: Pick<Modelo, 'probado_en' | 'prueba_ok' | 'prueba_error' | 'prueba_valor'>): string {
    if (!m.probado_en) {
        return 'Todavía no se ha probado'
    }
    const cuando = formatearFechaHora(m.probado_en)
    if (m.prueba_ok === false) {
        return `${cuando} · «${m.prueba_error ?? 'falló'}»`
    }
    return m.prueba_valor === null ? cuando : `${cuando} · leyó «${m.prueba_valor}»`
}

/** «4 modelos · 2 probados · 1 falló · 1 sin probar». */
export function resumenModelosCatv(lista: Pick<Modelo, 'probado_en' | 'prueba_ok'>[]): string {
    const probados = lista.filter(m => m.probado_en && m.prueba_ok === true).length
    const fallaron = lista.filter(m => m.probado_en && m.prueba_ok === false).length
    const sinProbar = lista.length - probados - fallaron
    return [
        `${lista.length} ${lista.length === 1 ? 'modelo' : 'modelos'}`,
        probados ? `${probados} ${probados === 1 ? 'probado' : 'probados'}` : null,
        fallaron ? `${fallaron} falló` : null,
        sinProbar ? `${sinProbar} sin probar` : null,
    ].filter(Boolean).join(' · ')
}

/** Resultado de «Probar»: qué leyó y si se puede escribir; nunca cambia nada en el equipo. */
export function resultadoPruebaCatv(p: Pick<Prueba, 'ok' | 'valor' | 'estado' | 'escribible' | 'en_vivo' | 'error' | 'dispositivo'>): { titulo: string, texto: string, color: 'success' | 'warning' | 'error' } {
    if (!p.ok) {
        return { titulo: 'La ruta no funcionó', texto: p.error ?? 'El ACS no devolvió el valor.', color: 'error' }
    }
    const estado = p.estado === 'encendido' ? 'el cable está encendido' : p.estado === 'apagado' ? 'el cable está apagado' : 'el valor no coincide con encendido ni apagado'
    const origen = p.en_vivo ? 'La ONU respondió' : 'El ACS tenía guardado'
    const escribir = p.escribible === false ? ' Ojo: el ACS dice que no se puede escribir.' : ''
    return {
        titulo: p.estado === 'otro' || p.escribible === false ? 'Leyó algo inesperado' : 'La ruta funciona',
        texto: `${origen} «${p.valor ?? '—'}»: ${estado}.${escribir}`,
        color: p.estado === 'otro' || p.escribible === false ? 'warning' : 'success',
    }
}

/** Espejo del validador y de `GuardarModeloCatvAcs` de A6: modelo, ruta TR-069, valores distintos y tipo. */
export const esquemaModeloCatv = z.object({
    modelo: z.string().trim().min(1, 'Escribe el modelo').max(120, 'Máximo 120 caracteres'),
    // `RUTA_TR069` de A6: TR-098 o TR-181, sin comodines.
    ruta: z.string().trim().min(3, 'Escribe la ruta TR-069').max(256, 'Máximo 256 caracteres')
        .refine(v => /^(InternetGatewayDevice|Device)(\.[A-Za-z0-9_-]+)+$/.test(v), 'Debe ser un parámetro que empiece con InternetGatewayDevice. o Device., sin comodines'),
    valor_encendido: z.string().trim().min(1, 'Escribe el valor de encendido').max(64, 'Máximo 64 caracteres'),
    valor_apagado: z.string().trim().min(1, 'Escribe el valor de apagado').max(64, 'Máximo 64 caracteres'),
    tipo_valor: z.enum(['xsd:boolean', 'xsd:unsignedInt', 'xsd:int', 'xsd:string']),
    nota: z.string().trim().max(500, 'Máximo 500 caracteres'),
}).refine(d => d.valor_encendido !== d.valor_apagado, { path: ['valor_apagado'], message: 'El valor de apagado debe ser distinto del de encendido' })
export type EntradaModeloCatv = z.input<typeof esquemaModeloCatv>
export type SalidaModeloCatv = z.output<typeof esquemaModeloCatv>

export function estadoModeloCatv(m: Modelo | null, modelo = ''): EntradaModeloCatv {
    return {
        modelo: m?.modelo ?? modelo,
        ruta: m?.ruta ?? '',
        valor_encendido: m?.valor_encendido ?? 'true',
        valor_apagado: m?.valor_apagado ?? 'false',
        tipo_valor: m?.tipo_valor ?? 'xsd:boolean',
        nota: m?.nota ?? '',
    }
}
