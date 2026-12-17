import type { Schema } from '@argosisp/contracts'
import { ipv4ANumero } from './red'
import { numeroAIpv4, textoTraslape } from './calculadoraIpv4'
import { UMBRAL_RED_LLENA, formatearEntero } from './redPanel'

/*
| Presentación de «Red e IPs» (tableros `Redes1216*`, aprobados por el PM el 17 dic): tipo y estado
| de cada red, el resumen de cuatro cifras, el aviso de IPv6 agrupado por lo que falta, la alerta de
| red agotada y el texto de una red que choca con otra. Todo sale de lo que da la API; nada se inventa.
*/

type Red = Schema<'RedIpv4'>
type Ocupacion = Schema<'OcupacionPool'>
type PlanDireccionamiento = Schema<'DireccionamientoRouter'>['planes'][number]
type Traslape = Schema<'TraslapeRedIpv4'>

/** Redes de un router en la lista agrupada de Direcciones IP (en la ficha, un solo grupo sin cabecera). */
export interface GrupoRedes {
    id: number
    nombre: string
    redes: Red[]
}

/** Para qué es una red: la chapa «Tipo» de la lista. */
export type TipoRed = 'clientes' | 'publica' | 'gestion'

export const TIPOS_RED: Record<TipoRed, { etiqueta: string, icono: string, color: 'info' | 'secondary' | 'neutral' }> = {
    clientes: { etiqueta: 'Clientes', icono: 'i-lucide-users', color: 'info' },
    publica: { etiqueta: 'Pública', icono: 'i-lucide-globe', color: 'secondary' },
    gestion: { etiqueta: 'Gestión', icono: 'i-lucide-cog', color: 'neutral' },
}

/** ¿Pública? Todo lo que no es privado (RFC 1918), CGNAT (100.64/10), enlace local ni loopback. */
export function esCidrPublico(cidr: string): boolean {
    const [a = 0, b = 0] = (cidr.split('/')[0] ?? '').split('.').map(Number)
    return !(a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || a === 127)
}

/** Tipo de la red: su `uso` (decisión del PM, 17 dic) o, sin él, la marca `publica` o la dirección. */
export function tipoRed(red: Pick<Red, 'cidr' | 'publica' | 'uso'>): TipoRed {
    if (red.uso) {
        return red.uso
    }
    return (red.publica ?? esCidrPublico(red.cidr)) ? 'publica' : 'clientes'
}

/** Cómo se entrega: «Pool» (se asigna sola) o «Estático» (IP fija por servicio). */
export function entregaRed(red: Pick<Red, 'tipo'>): string {
    return red.tipo === 'pool' ? 'Pool' : 'Estático'
}

/** Estado de uso de una red, con ícono y texto (el color solo acompaña). */
export type EstadoRed = 'con_espacio' | 'casi_llena' | 'agotada' | 'sin_usar'

export const ESTADOS_RED: Record<EstadoRed, { etiqueta: string, icono: string, color: 'success' | 'warning' | 'error' | 'neutral', barra: 'primary' | 'warning' | 'error' | 'neutral' }> = {
    con_espacio: { etiqueta: 'Con espacio', icono: 'i-lucide-check', color: 'success', barra: 'primary' },
    casi_llena: { etiqueta: 'Casi llena', icono: 'i-lucide-triangle-alert', color: 'warning', barra: 'warning' },
    agotada: { etiqueta: 'Agotada', icono: 'i-lucide-circle-x', color: 'error', barra: 'error' },
    sin_usar: { etiqueta: 'Sin usar', icono: 'i-lucide-info', color: 'neutral', barra: 'neutral' },
}

/** Agotada: ninguna libre; sin usar: ninguna asignada; casi llena: desde 85 %. */
export function estadoRed(ocupacion: Ocupacion): EstadoRed {
    if (ocupacion.libres === 0 && ocupacion.asignadas > 0) {
        return 'agotada'
    }
    if (ocupacion.asignadas === 0) {
        return 'sin_usar'
    }
    return ocupacion.porcentaje >= UMBRAL_RED_LLENA ? 'casi_llena' : 'con_espacio'
}

/** Las que se pueden entregar: en uso más libres (sin gateway ni las de fuera del rango). */
export function entregables(ocupacion: Ocupacion): number {
    return ocupacion.asignadas + ocupacion.libres
}

/** «796 de 1,021 · 225 libres» (lo que va junto al porcentaje grande). */
export function textoUso(ocupacion: Ocupacion): { usadas: string, total: string, libres: string } {
    return { usadas: formatearEntero(ocupacion.asignadas), total: formatearEntero(entregables(ocupacion)), libres: formatearEntero(ocupacion.libres) }
}

/** Filtro de la lista: Todas · Llenas (agotadas y casi llenas) · Públicas · Gestión. */
export type FiltroRedes = 'todas' | 'llenas' | 'publicas' | 'gestion'

export function pasaFiltro(red: Red, filtro: FiltroRedes): boolean {
    if (filtro === 'llenas') {
        const estado = estadoRed(red.ocupacion)
        return estado === 'agotada' || estado === 'casi_llena'
    }
    if (filtro === 'publicas') {
        return tipoRed(red) === 'publica'
    }
    if (filtro === 'gestion') {
        return tipoRed(red) === 'gestion'
    }
    return true
}

/** Más llenas primero (agotadas arriba); a igual uso, por dirección. */
export function ordenarRedes(redes: readonly Red[]): Red[] {
    return [...redes].sort((a, b) => b.ocupacion.porcentaje - a.ocupacion.porcentaje || (ipv4ANumero(a.cidr.split('/')[0] ?? '') ?? 0) - (ipv4ANumero(b.cidr.split('/')[0] ?? '') ?? 0))
}

/** Las redes que cuentan en las cifras de clientes: las de gestión (equipos propios) no. */
export function redesDeClientes(redes: readonly Red[]): Red[] {
    return redes.filter(r => tipoRed(r) !== 'gestion')
}

/** Resumen IPv4 de un grupo de redes: usadas de las que se pueden entregar, agotadas y casi llenas. */
export function resumenIpv4(redes: readonly Red[]) {
    const usadas = redes.reduce((t, r) => t + r.ocupacion.asignadas, 0)
    const total = redes.reduce((t, r) => t + entregables(r.ocupacion), 0)
    const estados = redes.map(r => estadoRed(r.ocupacion))
    return {
        usadas,
        total,
        porcentaje: total ? Math.round((usadas / total) * 1000) / 10 : 0,
        agotadas: estados.filter(e => e === 'agotada').length,
        casiLlenas: estados.filter(e => e === 'casi_llena').length,
        redes: redes.length,
    }
}

const CODIGOS_IPV6 = ['sin_pool_enlace', 'sin_pool_delegacion', 'sin_prefijos_enlace_libres', 'sin_prefijos_delegados_libres'] as const

/** Un grupo del aviso de IPv6: los planes que piden lo mismo y les falta lo mismo. */
export interface GrupoAvisoIpv6 {
    clave: string
    /** Falta (o se llenó) el pool de enlace /64. */
    enlace: boolean
    /** Tamaño de la delegación que falta (o se llenó), o null si la delegación está bien. */
    delegacion: number | null
    /** true: los pools existen pero se llenaron; false: faltan. */
    llenos: boolean
    planes: string[]
}

export interface AvisoIpv6 {
    grupos: GrupoAvisoIpv6[]
    /** Planes con algo de IPv6 pendiente. */
    planes: number
    /** Planes que piden IPv6. */
    planesIpv6: number
    /** El grupo con más planes: el que nombra el título. */
    principal: GrupoAvisoIpv6
}

function nombrePools(grupo: Pick<GrupoAvisoIpv6, 'enlace' | 'delegacion'>): string[] {
    return [grupo.enlace ? 'enlace /64' : null, grupo.delegacion !== null ? `delegación /${grupo.delegacion}` : null].filter((p): p is string => p !== null)
}

/** «enlace /64 y delegación /56». */
export function textoPoolsGrupo(grupo: Pick<GrupoAvisoIpv6, 'enlace' | 'delegacion'>): string {
    return nombrePools(grupo).join(' y ')
}

/**
 * Un solo aviso de IPv6 agrupado por lo que falta (pregunta 1 del PM, 17 dic), en lugar de uno por
 * plan: los avisos de cada plan (`DireccionamientoRouter.planes[].avisos`) se juntan por qué pool
 * falta o se llenó. null si ningún plan tiene pendiente IPv6.
 */
export function agruparAvisoIpv6(planes: readonly PlanDireccionamiento[]): AvisoIpv6 | null {
    const grupos = new Map<string, GrupoAvisoIpv6>()
    for (const plan of planes) {
        const codigos = new Set(plan.avisos.map(a => a.codigo).filter(c => (CODIGOS_IPV6 as readonly string[]).includes(c)))
        if (!codigos.size || !plan.ipv6) {
            continue
        }
        const faltaEnlace = codigos.has('sin_pool_enlace')
        const faltaDelegacion = codigos.has('sin_pool_delegacion')
        const llenos = !faltaEnlace && !faltaDelegacion
        const enlace = faltaEnlace || (llenos && codigos.has('sin_prefijos_enlace_libres'))
        const delegacion = faltaDelegacion || (llenos && codigos.has('sin_prefijos_delegados_libres')) ? plan.ipv6.prefijo_delegado : null
        const clave = `${llenos ? 'lleno' : 'falta'}-${enlace ? 'e' : ''}-${delegacion ?? ''}`
        const grupo = grupos.get(clave) ?? { clave, enlace, delegacion, llenos, planes: [] }
        grupo.planes.push(plan.nombre)
        grupos.set(clave, grupo)
    }
    if (!grupos.size) {
        return null
    }
    const lista = [...grupos.values()].sort((a, b) => b.planes.length - a.planes.length || Number(a.llenos) - Number(b.llenos))
    return {
        grupos: lista,
        planes: lista.reduce((t, g) => t + g.planes.length, 0),
        planesIpv6: planes.filter(p => p.ipv6 !== null).length,
        principal: lista[0]!,
    }
}

/** «Faltan 2 pools IPv6 para 15 planes: enlace /64 y delegación /56.» */
export function tituloAvisoIpv6(aviso: AvisoIpv6): string {
    const { principal } = aviso
    const pools = nombrePools(principal)
    const planes = `${aviso.planes} ${aviso.planes === 1 ? 'plan' : 'planes'}`
    if (principal.llenos) {
        return `${pools.length === 1 ? 'Se llenó el pool' : `Se llenaron ${pools.length} pools`} IPv6 de ${planes}: ${textoPoolsGrupo(principal)}.`
    }
    return `${pools.length === 1 ? 'Falta 1 pool' : `Faltan ${pools.length} pools`} IPv6 para ${planes}: ${textoPoolsGrupo(principal)}.`
}

/** El texto bajo el título de cada grupo desplegado («Enlace /64 y delegación /56 · 13 planes»). */
export function tituloGrupoIpv6(grupo: GrupoAvisoIpv6): string {
    const texto = textoPoolsGrupo(grupo)
    return `${texto.charAt(0).toUpperCase()}${texto.slice(1)}${grupo.llenos ? ' llenos' : ''} · ${grupo.planes.length} ${grupo.planes.length === 1 ? 'plan' : 'planes'}`
}

/**
 * La alerta roja de red agotada: los planes que ya no pueden dar IPv4 a un servicio nuevo
 * (`sin_ipv4_libres`) y las redes que se llenaron. null si ninguno.
 */
export function avisoAgotada(planes: readonly PlanDireccionamiento[], redes: readonly Red[]): { titulo: string, detalle: string } | null {
    const sin = planes.filter(p => p.avisos.some(a => a.codigo === 'sin_ipv4_libres')).map(p => p.nombre)
    if (!sin.length) {
        return null
    }
    const agotadas = redes.filter(r => estadoRed(r.ocupacion) === 'agotada').map(r => r.cidr)
    const titulo = sin.length === 1
        ? `${sin[0]} ya no puede dar IP a servicios nuevos.`
        : `${sin.length} planes ya no pueden dar IP a servicios nuevos.`
    const detalle = agotadas.length
        ? `${agotadas.length === 1 ? `Su red ${agotadas[0]} se llenó` : `Sus redes ${unirY(agotadas)} se llenaron`}. Agrega otra red o amplía una de ellas.`
        : 'Las redes del router se llenaron. Agrega otra red o amplía una de ellas.'
    return { titulo, detalle }
}

/** «a, b y c». */
export function unirY(lista: readonly string[]): string {
    if (lista.length <= 1) {
        return lista[0] ?? ''
    }
    return `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}`
}

function rangoCidr(cidr: string): { inicio: number, fin: number } | null {
    const [ip = '', largoTexto = ''] = cidr.split('/')
    const numero = ipv4ANumero(ip)
    const largo = Number(largoTexto)
    if (numero === null || !Number.isInteger(largo) || largo < 0 || largo > 32) {
        return null
    }
    const tamano = 2 ** (32 - largo)
    const inicio = Math.floor(numero / tamano) * tamano
    return { inicio, fin: inicio + tamano - 1 }
}

/** Lo que comparten dos redes: «10.20.6.0 – 10.20.6.255», o null si no se cruzan. */
export function rangoComun(a: string, b: string): string | null {
    const x = rangoCidr(a)
    const y = rangoCidr(b)
    if (!x || !y) {
        return null
    }
    const inicio = Math.max(x.inicio, y.inicio)
    const fin = Math.min(x.fin, y.fin)
    return inicio <= fin ? `${numeroAIpv4(inicio)} – ${numeroAIpv4(fin)}` : null
}

/**
 * El aviso del campo «Red» cuando la red escrita choca con otra (pregunta 5 del PM): con el router y
 * el nombre de la otra red y lo que comparten.
 *
 * - igual, mismo router: «Esta red ya está agregada en este router como «Clientes fibra».»
 * - igual, otro router: «Esta red ya está agregada en MK Sur como «Clientes Patzún».»
 * - contiene (la escrita cabe dentro): «Está dentro de 10.20.4.0/22 «Clientes fibra» de MK Centro: comparten 10.20.6.0 – 10.20.6.255.»
 * - dentro (la otra cabe en la escrita): «Contiene a 10.20.6.0/24 «…» de MK Centro: comparten …»
 */
export function avisoTraslape(traslape: Traslape & { nombre?: string | null }, cidr: string, routerId: number | null): string {
    if (traslape.fuera_de_alcance || traslape.router_nombre === null) {
        return `${textoTraslape(traslape)}.`
    }
    const nombre = traslape.nombre ? ` «${traslape.nombre}»` : ''
    if (traslape.relacion === 'igual') {
        const donde = traslape.router_id === routerId ? 'este router' : traslape.router_nombre
        return nombre ? `Esta red ya está agregada en ${donde} como${nombre}.` : `Esta red ya está agregada en ${donde}.`
    }
    const comun = rangoComun(cidr, traslape.cidr)
    const sujeto = traslape.relacion === 'contiene' ? 'Está dentro de' : 'Contiene a'
    return `${sujeto} ${traslape.cidr}${nombre} de ${traslape.router_nombre}${comun ? `: comparten ${comun}` : ''}.`
}

/** Opciones de «Dejar IPs al inicio para equipos» (pregunta 4 del PM). */
export const RESERVAS_INICIO = [
    { valor: 0, etiqueta: 'Ninguna' },
    { valor: 10, etiqueta: 'Primeras 10' },
    { valor: 20, etiqueta: 'Primeras 20' },
] as const

/** Cuántas IPs se entregan en el rango `inicio`–`fin` (null si no se puede calcular). */
export function ipsEnRango(inicio: string, fin: string): number | null {
    const a = ipv4ANumero(inicio)
    const b = ipv4ANumero(fin)
    return a === null || b === null || b < a ? null : b - a + 1
}
