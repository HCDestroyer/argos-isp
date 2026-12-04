import type { Problem, Schema, paths } from '@argosisp/contracts'
import type { BadgeProps, FormError } from '@nuxt/ui'
import { z } from 'zod'

/**
 * Puntos de acceso (tableros `Pend1203PuntosAcceso`, `AntenaForm`, `AntenaMover` y
 * `AntenaMovimiento`, aprobados por el PM el 3 dic 2026; `contratos/antenas.md`): textos, colores y
 * el esquema del formulario de la antena, espejo del validador de A1.
 */
type Punto = Schema<'PuntoAcceso'>
type Ocupacion = Schema<'OcupacionPool'>
type TipoAntena = Schema<'DatosAntena'>['tipo_antena']
type Movimiento = Schema<'MovimientoPuntoAcceso'>

export const TIPOS_ANTENA: { value: TipoAntena, label: string, corto: string }[] = [
    { value: 'sectorial', label: 'Sectorial', corto: 'Sectorial' },
    { value: 'ptmp', label: 'Punto a multipunto', corto: 'PtMP' },
    { value: 'ptp', label: 'Punto a punto', corto: 'PtP' },
    { value: 'omni', label: 'Omni', corto: 'Omni' },
]

export const ICONO_PON = 'i-lucide-git-fork'
export const ICONO_ANTENA = 'i-lucide-radio-tower'

export function iconoPunto(punto: Pick<Punto, 'tipo'>): string {
    return punto.tipo === 'pon' ? ICONO_PON : ICONO_ANTENA
}

/** Chip del tipo: «Puerto PON» o el tipo de antena corto («Sectorial», «PtMP»). */
export function tipoPunto(punto: Pick<Punto, 'tipo' | 'antena'>): string {
    if (punto.tipo === 'pon') {
        return 'Puerto PON'
    }
    return TIPOS_ANTENA.find(t => t.value === punto.antena?.tipo_antena)?.corto ?? 'Antena'
}

/** Segunda línea de la fila: marca y modelo con la frecuencia, o la OLT con sus VLAN. */
export function subtituloPunto(punto: Punto): string {
    if (punto.tipo === 'pon') {
        const vlans = punto.vlans.map(v => v.vlan_id)
        const textoVlans = vlans.length ? `VLAN ${vlans.length > 1 ? `${vlans.slice(0, -1).join(', ')} y ${vlans.at(-1)}` : vlans[0]}` : 'Sin VLAN'
        return [punto.olt_nombre, textoVlans].filter(Boolean).join(' · ')
    }
    const a = punto.antena
    const equipo = [a?.marca, a?.modelo].filter(Boolean).join(' ')
    const frecuencia = a?.frecuencia_mhz ? `${formatearEntero(a.frecuencia_mhz)} MHz` : ''
    return [equipo, frecuencia].filter(Boolean).join(' · ') || 'Sin datos del equipo'
}

/** «Activa» en antenas, «Activo» en puertos; inactivo en gris con pausa. */
export function estadoPunto(punto: Pick<Punto, 'tipo' | 'activo' | 'movimiento_en_curso_id'>): { label: string, color: BadgeProps['color'], icon: string } {
    if (punto.movimiento_en_curso_id) {
        return { label: 'Moviendo', color: 'info', icon: 'i-lucide-arrow-left-right' }
    }
    const femenino = punto.tipo === 'antena'
    return punto.activo
        ? { label: femenino ? 'Activa' : 'Activo', color: 'success', icon: 'i-lucide-check' }
        : { label: femenino ? 'Inactiva' : 'Inactivo', color: 'neutral', icon: 'i-lucide-circle-pause' }
}

/**
 * Color de la barra de ocupación del rango (respuesta del PM): verde, ámbar desde 80 % y rojo desde
 * 90 %.
 */
export function colorOcupacionRango(porcentaje: number): 'success' | 'warning' | 'error' {
    if (porcentaje >= 90) {
        return 'error'
    }
    return porcentaje >= 80 ? 'warning' : 'success'
}

/** «120 de 254 · 47 %», o «Casi lleno · 3 libres» desde 90 %. */
export function textoOcupacion(ocupacion: Ocupacion): string {
    const disponibles = ocupacion.asignadas + ocupacion.libres
    if (ocupacion.porcentaje >= 90 && disponibles > 0) {
        return `Casi lleno · ${formatearEntero(ocupacion.libres)} libres`
    }
    const pct = disponibles > 0 ? ` · ${Math.round(ocupacion.porcentaje)} %` : ''
    return `${formatearEntero(ocupacion.asignadas)} de ${formatearEntero(disponibles)}${pct}`
}

/** El rango del punto en una línea: «10.30.8.0/24» o «10.30.8.0/24 y 1 más». */
export function textoRango(punto: Pick<Punto, 'redes_ipv4'>): string | null {
    const [primera, ...resto] = punto.redes_ipv4
    if (!primera) {
        return null
    }
    return resto.length ? `${primera.cidr} y ${resto.length} más` : primera.cidr
}

/** «MK Norte · Chimaltenango · compartida». */
export function ubicacionPunto(punto: Punto, empresa: string | null): string {
    return [punto.router_nombre ?? 'Sin router', punto.zona_nombre, punto.empresa_id === null ? 'compartida' : empresa].filter(Boolean).join(' · ')
}

/**
 * Por qué una red del router no se puede elegir para el rango de la antena (tablero AntenaForm): la
 * de otro punto queda reservada (409 `red_de_otro_punto`) y la pública no aplica (el rango solo da IP
 * privadas).
 */
export function motivoRedNoElegible(red: Pick<Schema<'RedIpv4'>, 'id' | 'publica'>, puntoId: number | null, puntos: readonly Punto[]): string | null {
    const duenio = puntos.find(p => p.id !== puntoId && p.redes_ipv4.some(r => r.id === red.id))
    if (duenio) {
        return `Es el rango de ${duenio.etiqueta}`
    }
    if (red.publica) {
        return 'Pública: el rango solo da IP privadas; las públicas siguen su plan'
    }
    return null
}

/* ---------------------------------------------------------------- formulario de la antena */

/** Número entero opcional escrito en un campo de texto: vacío o dígitos dentro del rango. */
const entero = (minimo: number, maximo: number, mensaje: string) => z.string().trim().refine(v => v === '' || (/^\d+$/.test(v) && Number(v) >= minimo && Number(v) <= maximo), mensaje)
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const COORDENADAS = /^\s*-?\d{1,2}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?\s*$/

/** Espejo del validador de `POST /antenas` y `PUT /antenas/:id` (A1). Los numéricos vacíos van como null. */
export const esquemaAntena = z.object({
    router_id: z.number({ message: 'Elige el router' }).int().positive('Elige el router'),
    nombre: z.string().trim().min(1, 'Escribe el nombre').max(120, 'Hasta 120 caracteres'),
    tipo_antena: z.enum(['sectorial', 'ptmp', 'ptp', 'omni']),
    zona_id: z.number().int().nullable(),
    empresa_id: z.number().int().nullable(),
    marca: z.string().trim().max(80, 'Hasta 80 caracteres'),
    modelo: z.string().trim().max(80, 'Hasta 80 caracteres'),
    ip_gestion: z.string().trim().refine(v => v === '' || IPV4.test(v), 'Una IPv4, por ejemplo 10.90.0.21'),
    puerto_gestion: entero(1, 65_535, 'De 1 a 65535'),
    usuario_gestion: z.string().trim().max(64, 'Hasta 64 caracteres'),
    frecuencia_mhz: entero(1, 100_000, 'Un número entero de MHz'),
    ancho_canal_mhz: entero(1, 1_000, 'Un número entero de MHz'),
    ssid: z.string().trim().max(32, 'Hasta 32 caracteres'),
    coordenadas: z.string().trim().refine(v => v === '' || coordenadasValidas(v), 'Latitud y longitud: 14.6612, -90.8198'),
    azimut_grados: entero(0, 359, 'De 0 a 359'),
    altura_m: entero(0, 1_000, 'Metros enteros'),
    con_rango: z.boolean(),
    redes_ipv4_ids: z.array(z.number().int()),
    descripcion: z.string().trim().max(500, 'Hasta 500 caracteres'),
}).superRefine((datos, ctx) => {
    if (datos.con_rango && !datos.redes_ipv4_ids.length) {
        ctx.addIssue({ code: 'custom', path: ['redes_ipv4_ids'], message: 'Elige al menos una red, o usa «Sin rango (bridge)»' })
    }
})

export type EntradaAntena = z.input<typeof esquemaAntena>
export type SalidaAntena = z.output<typeof esquemaAntena>

function coordenadasValidas(texto: string): boolean {
    if (!COORDENADAS.test(texto)) {
        return false
    }
    const [lat, lng] = texto.split(',').map(v => Number(v.trim()))
    return lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

function textoONull(valor: string): string | null {
    const limpio = valor.trim()
    return limpio === '' ? null : limpio
}

function numeroONull(valor: string): number | null {
    return valor.trim() === '' ? null : Number(valor)
}

function textoDe(valor: number | null | undefined): string {
    return valor === null || valor === undefined ? '' : String(valor)
}

/** Estado del formulario desde una antena (editar) o vacío (crear). */
export function estadoAntena(punto: Punto | null, routerId: number | null = null): EntradaAntena {
    const a = punto?.antena
    return {
        router_id: punto?.router_id ?? routerId ?? 0,
        nombre: punto?.nombre ?? '',
        tipo_antena: a?.tipo_antena ?? 'sectorial',
        zona_id: punto?.zona_id ?? null,
        empresa_id: punto?.empresa_id ?? null,
        marca: a?.marca ?? '',
        modelo: a?.modelo ?? '',
        ip_gestion: a?.ip_gestion ?? '',
        puerto_gestion: textoDe(a?.puerto_gestion),
        usuario_gestion: a?.usuario_gestion ?? '',
        frecuencia_mhz: textoDe(a?.frecuencia_mhz),
        ancho_canal_mhz: textoDe(a?.ancho_canal_mhz),
        ssid: a?.ssid ?? '',
        coordenadas: a?.coordenadas ?? '',
        azimut_grados: textoDe(a?.azimut_grados),
        altura_m: textoDe(a?.altura_m),
        con_rango: punto ? punto.redes_ipv4.length > 0 : true,
        redes_ipv4_ids: punto?.redes_ipv4.map(r => r.id) ?? [],
        descripcion: punto?.descripcion ?? '',
    }
}

/** Lo común de crear y editar, sin `router_id` (al editar, el router se cambia con «Mover»). */
function comunes(datos: SalidaAntena) {
    return {
        nombre: datos.nombre,
        tipo_antena: datos.tipo_antena,
        zona_id: datos.zona_id,
        empresa_id: datos.empresa_id,
        marca: textoONull(datos.marca),
        modelo: textoONull(datos.modelo),
        ip_gestion: textoONull(datos.ip_gestion),
        puerto_gestion: numeroONull(datos.puerto_gestion),
        usuario_gestion: textoONull(datos.usuario_gestion),
        frecuencia_mhz: numeroONull(datos.frecuencia_mhz),
        ancho_canal_mhz: numeroONull(datos.ancho_canal_mhz),
        ssid: textoONull(datos.ssid),
        coordenadas: datos.coordenadas.trim() ? datos.coordenadas.replace(/\s+/g, '') : null,
        azimut_grados: numeroONull(datos.azimut_grados),
        altura_m: numeroONull(datos.altura_m),
        redes_ipv4_ids: datos.con_rango ? datos.redes_ipv4_ids : [],
        descripcion: textoONull(datos.descripcion),
    }
}

export function cuerpoNuevaAntena(datos: SalidaAntena): paths['/api/v1/antenas']['post']['requestBody']['content']['application/json'] {
    return { router_id: datos.router_id, ...comunes(datos) }
}

export function cuerpoEditarAntena(datos: SalidaAntena, version: number): paths['/api/v1/antenas/{id}']['put']['requestBody']['content']['application/json'] {
    return { version, ...comunes(datos) }
}

/** Mensaje en el campo para los errores de la API que tienen dueño en el formulario. */
export function erroresAntena(problema: Problem): FormError[] {
    switch (codigoProblema(problema)) {
        case 'punto_duplicado':
            return [{ name: 'nombre', message: 'Ya hay una antena con ese nombre en este router.' }]
        case 'red_de_otro_punto':
            return [{ name: 'redes_ipv4_ids', message: 'Una de las redes ya es el rango de otro punto.' }]
        default:
            return problema.status === 422 ? erroresDeFormulario(problema) : []
    }
}

/* ---------------------------------------------------------------- mover a otro router */

export type ModoRango = 'automatico' | 'red' | 'mover_red'

/** Servicios con IPv4 privada que necesitan lugar en el router nuevo (cuentan para «no caben»). */
export interface ConteoMover {
    total: number
    privadas: number
    publicas: number
}

/**
 * La red que tomaría «Automático» (contrato §6.2): la primera red privada del router nuevo, sin
 * punto, donde caben los servicios con IP privada. `null` si ninguna alcanza.
 */
export function redAutomatica(redes: readonly Schema<'RedIpv4'>[], puntos: readonly Punto[], puntoId: number, privadas: number): Schema<'RedIpv4'> | null {
    return redes.find(r => !r.publica && !motivoRedNoElegible(r, puntoId, puntos) && r.ocupacion.libres >= privadas) ?? null
}

/** Mensajes del 422 del mover: «no caben» y «red en uso», con la opción a marcar. */
export function errorMover(problema: Problem): { modo: ModoRango, titulo: string, detalle: string } | null {
    switch (codigoProblema(problema)) {
        case 'rango_insuficiente':
            return { modo: 'red', titulo: 'No caben y no se cambió nada.', detalle: problema.detail ?? 'La red elegida no tiene lugar para los clientes con IP privada. Usa «Automático» o elige otra red.' }
        case 'red_en_uso':
            return { modo: 'mover_red', titulo: 'No se puede llevar esa red y no se cambió nada.', detalle: problema.detail ?? 'Otra cosa del router anterior usa la red. Usa «Automático» o elige una red del router nuevo.' }
        default:
            return null
    }
}

/* ---------------------------------------------------------------- movimiento */

export function estadoMovimiento(movimiento: Pick<Movimiento, 'estado' | 'total' | 'movidos' | 'fallidos'>): { label: string, color: BadgeProps['color'], icon: string } {
    switch (movimiento.estado) {
        case 'en_curso':
            return { label: `En curso · ${formatearEntero(movimiento.movidos + movimiento.fallidos)} de ${formatearEntero(movimiento.total)}`, color: 'info', icon: 'i-lucide-arrow-left-right' }
        case 'con_fallos':
            return { label: 'Terminado con fallos', color: 'warning', icon: 'i-lucide-triangle-alert' }
        default:
            return { label: 'Terminado', color: 'success', icon: 'i-lucide-check' }
    }
}

export function resultadoServicioMovido(servicio: Movimiento['servicios'][number]): { label: string, color: BadgeProps['color'], icon: string } {
    if (servicio.resultado === 'fallido') {
        return { label: 'No se movió', color: 'error', icon: 'i-lucide-x' }
    }
    if (servicio.resultado === 'pendiente') {
        return { label: 'Pendiente', color: 'neutral', icon: 'i-lucide-clock' }
    }
    return servicio.ip_publica_pendiente
        ? { label: 'IP pública pendiente', color: 'warning', icon: 'i-lucide-triangle-alert' }
        : { label: 'Movido', color: 'success', icon: 'i-lucide-check' }
}

/** Texto de la isla: «Moviendo Sector Norte 5G a MK Sur · 37 de 120 clientes». */
export function textoIslaMovimiento(punto: string, router: string | null): string {
    return router ? `Moviendo ${punto} a ${router}` : `Moviendo ${punto}`
}
