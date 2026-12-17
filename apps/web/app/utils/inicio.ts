import type { Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'

/**
 * Página de inicio de cada usuario. El rol `cajero` (sin `admin`) entra directo a su caja: es donde
 * abre el turno, ve sus cobros y cierra con arqueo. El resto, al tablero.
 */
export function rutaInicio(usuario: { roles: string[], permisos: string[] } | null): string {
    if (usuario && usuario.roles.includes('cajero') && !usuario.roles.includes('admin') && usuario.permisos.includes('cajas.ver')) {
        return '/caja'
    }
    return '/'
}

/*
| Inicio del panel (tableros `Dashboard1216Final` y `Dashboard1216FinalMovil`, aprobados por el PM
| el 16 dic 2026). Solo arma textos, tonos y órdenes a partir de lo que dio la API: nunca inventa un
| número que no llegó. Lo que la API todavía no da (◆ en el diseño) queda en `null` y la pantalla
| lo oculta o muestra «—».
*/

type Resumen = Schema<'ResumenDashboard'>
type RouterInicio = Pick<Schema<'Router'>, 'id' | 'nombre' | 'activo' | 'en_linea' | 'ultimo_contacto' | 'unido_a_id'>
type FilaAltasBajas = Pick<Schema<'ReporteAltasBajas'>['filas'][number], 'periodo' | 'altas' | 'bajas' | 'neto'>
type TotalesCartera = Pick<Schema<'ReporteCarteraVencida'>['totales'], 'dias_61_90' | 'dias_mas_90'>
type SaludInicio = Pick<Schema<'SaludSistema'>, 'componentes'>

const ZONA = 'America/Guatemala'
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** `2026-12` → `diciembre`. */
export function nombreMesPeriodo(periodo: string): string {
    return MESES[Number(periodo.slice(5, 7)) - 1] ?? periodo
}

/** `2026-01` → `2025-12`. */
export function periodoAnterior(periodo: string): string {
    const anio = Number(periodo.slice(0, 4))
    const mes = Number(periodo.slice(5, 7))
    return mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, '0')}`
}

/** Hora de Guatemala (0–23). */
function horaGuatemala(fecha: Date): number {
    return Number(new Intl.DateTimeFormat('es-GT', { hour: 'numeric', hourCycle: 'h23', timeZone: ZONA }).format(fecha))
}

/** «Buenos días, Angel» según la hora de Guatemala y el primer nombre. */
export function saludoInicio(nombre: string | null | undefined, ahora: Date = new Date()): string {
    const hora = horaGuatemala(ahora)
    const parte = hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches'
    const primero = nombre?.trim().split(/\s+/)[0]
    return primero ? `${parte}, ${primero}` : parte
}

/** «Miércoles 16 de diciembre» (escritorio) o «mié 16 dic» (teléfono), en Guatemala. */
export function fechaInicio(ahora: Date = new Date(), corta = false): string {
    const partes = new Intl.DateTimeFormat('es-GT', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: ZONA }).formatToParts(ahora)
    const dia = partes.find(p => p.type === 'day')?.value ?? ''
    const mes = Number(partes.find(p => p.type === 'month')?.value ?? 1) - 1
    const semana = (partes.find(p => p.type === 'weekday')?.value ?? '').toLowerCase()
    if (corta) {
        return `${semana.slice(0, 3)} ${dia} ${MESES_CORTOS[mes]}`
    }
    return `${semana.charAt(0).toUpperCase()}${semana.slice(1)} ${dia} de ${MESES[mes]}`
}

/**
 * Cobro: el mismo tramo del mes anterior para comparar lo cobrado en el mes (del 1 al mismo día;
 * si el mes anterior es más corto, hasta su último día). `hoy` en `AAAA-MM-DD` (Guatemala).
 */
export function tramoMesAnterior(hoy: string): { desde: string, hasta: string, etiqueta: string } {
    const anio = Number(hoy.slice(0, 4))
    const mes = Number(hoy.slice(5, 7))
    const dia = Number(hoy.slice(8, 10))
    const anioAnt = mes === 1 ? anio - 1 : anio
    const mesAnt = mes === 1 ? 12 : mes - 1
    const ultimo = new Date(Date.UTC(anioAnt, mesAnt, 0)).getUTCDate()
    const diaAnt = Math.min(dia, ultimo)
    const dos = (n: number) => String(n).padStart(2, '0')
    return {
        desde: `${anioAnt}-${dos(mesAnt)}-01`,
        hasta: `${anioAnt}-${dos(mesAnt)}-${dos(diaAnt)}`,
        etiqueta: `${diaAnt} ${MESES_CORTOS[mesAnt - 1]}`,
    }
}

/** Cápsula de tendencia de un contador («+2.4 % vs. 16 nov», «1 sin respuesta»). */
export interface TendenciaContador {
    texto: string
    /** Texto corto en el teléfono; sin él, el mismo `texto`. */
    textoMovil?: string
    color: 'success' | 'error' | 'neutral' | 'warning'
    icono?: string
}

export interface Variacion {
    /** «+2.4 %», «−3.1 %» o «0 %». */
    texto: string
    direccion: 'sube' | 'baja' | 'igual'
}

/** Variación porcentual de `actual` contra `anterior` (dinero en string); `null` sin base para comparar. */
export function variacionMonto(actual: string, anterior: string | null | undefined): Variacion | null {
    if (anterior === null || anterior === undefined) {
        return null
    }
    const base = new Decimal(anterior)
    if (!base.gt(0)) {
        return null
    }
    const pct = new Decimal(actual).minus(base).div(base).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP)
    if (pct.isZero()) {
        return { texto: '0 %', direccion: 'igual' }
    }
    return { texto: `${pct.isPositive() ? '+' : '−'}${pct.abs().toFixed(1)} %`, direccion: pct.isPositive() ? 'sube' : 'baja' }
}

/** Altas, bajas y neto del mes `periodo` (`AAAA-MM`) en el reporte de altas y bajas; `null` si no viene. */
export function altasBajasDelMes(filas: readonly FilaAltasBajas[], periodo: string): { altas: number, bajas: number, neto: number } | null {
    const fila = filas.find(f => f.periodo.slice(0, 7) === periodo)
    return fila ? { altas: fila.altas, bajas: fila.bajas, neto: fila.neto } : null
}

/**
 * Forma de la línea de «Clientes y servicios»: el neto (altas − bajas) acumulado mes a mes. Solo da
 * la forma de la tendencia; la cifra de activos sale del resumen.
 */
export function netoAcumulado(filas: readonly FilaAltasBajas[]): number[] {
    let suma = 0
    return [...filas].sort((a, b) => a.periodo.localeCompare(b.periodo)).map((fila) => {
        suma += fila.neto
        return suma
    })
}

/** Lo vencido hace más de 60 días (61–90 y más de 90) del reporte de cartera; `null` si no viene. */
export function vencidoMas60(totales: TotalesCartera | null | undefined): Decimal | null {
    if (!totales || totales.dias_61_90 === null || totales.dias_mas_90 === null) {
        return null
    }
    return new Decimal(totales.dias_61_90).plus(totales.dias_mas_90)
}

/** Partes de la barra de servicios (activos, limitados, cortados) en porcentaje del total de los tres. */
export function partesServicios(servicios: Pick<Resumen['servicios'], 'activos' | 'limitados' | 'suspendidos'>): { activo: number, limitado: number, suspendido: number } | null {
    const total = servicios.activos + servicios.limitados + servicios.suspendidos
    if (!total) {
        return null
    }
    const pct = (n: number) => Math.round((n / total) * 1000) / 10
    return { activo: pct(servicios.activos), limitado: pct(servicios.limitados), suspendido: pct(servicios.suspendidos) }
}

/** ¿Empresa nueva? Sin servicios en ningún estado ni movimientos en 12 meses. */
export function resumenVacio(resumen: Pick<Resumen, 'servicios' | 'series'>): boolean {
    const s = resumen.servicios
    return s.activos + s.limitados + s.suspendidos + s.retirados === 0 && !haySerie(resumen)
}

export interface ContactoRouters<R extends RouterInicio = RouterInicio> {
    /** Routers activos (sin los inactivos ni los unidos a otro). */
    total: number
    enLinea: number
    caidos: R[]
    sinMedir: number
    /** Primero los que fallan (el más antiguo primero), luego los sin medir y los en línea. */
    ordenados: R[]
}

const ORDEN_CONTACTO: Record<EstadoListaRouter, number> = { caido: 0, por_conectar: 1, desconocido: 1, en_linea: 2, inactivo: 3 }

/** Cuántos routers responden (de `GET /routers`: `en_linea`, `ultimo_contacto`). */
export function contactoRouters<R extends RouterInicio>(routers: readonly R[]): ContactoRouters<R> {
    const activos = routers.filter(r => r.activo && (r.unido_a_id ?? null) === null)
    const ordenados = [...activos].sort((a, b) => {
        const orden = ORDEN_CONTACTO[estadoListaRouter(a)] - ORDEN_CONTACTO[estadoListaRouter(b)]
        if (orden !== 0) {
            return orden
        }
        if (a.en_linea === false && b.en_linea === false) {
            return (a.ultimo_contacto ?? '').localeCompare(b.ultimo_contacto ?? '')
        }
        return a.nombre.localeCompare(b.nombre, 'es')
    })
    return {
        total: activos.length,
        enLinea: activos.filter(r => r.en_linea === true).length,
        caidos: ordenados.filter(r => r.en_linea === false),
        sinMedir: activos.filter(r => r.en_linea === null).length,
        ordenados,
    }
}

type ServiciosRouter = Pick<Schema<'RouterListado'>, 'en_linea'> & Partial<Pick<Schema<'RouterListado'>, 'servicios_activos' | 'servicios_pppoe_activos' | 'servicios_conectados'>>

/**
 * Servicios de la red (`GET /routers`, A1): sin navegar = Σ `servicios_activos` de los routers que no
 * responden; conectados = Σ `servicios_conectados`; % en línea = conectados / Σ `servicios_pppoe_activos`
 * (`null` sin PPPoE). Cada dato es `null` si algún router no lo trae (API anterior).
 */
export function serviciosRed(routers: readonly ServiciosRouter[]): { sinNavegar: number | null, conectados: number | null, pctEnLinea: number | null } {
    const suma = (campo: 'servicios_activos' | 'servicios_pppoe_activos' | 'servicios_conectados', lista: readonly ServiciosRouter[]) =>
        lista.every(r => typeof r[campo] === 'number') ? lista.reduce((t, r) => t + (r[campo] ?? 0), 0) : null
    const conectados = suma('servicios_conectados', routers)
    const pppoe = suma('servicios_pppoe_activos', routers)
    return {
        sinNavegar: suma('servicios_activos', routers.filter(r => r.en_linea === false)),
        conectados,
        pctEnLinea: conectados !== null && pppoe ? Math.floor((conectados / pppoe) * 100) : null,
    }
}

/** Tiempo transcurrido corto: «17 min», «2 h 17 min», «3 d 4 h». */
export function duracionDesde(iso: string, ahora: number = Date.now()): string {
    const minutos = Math.max(0, Math.floor((ahora - new Date(iso).getTime()) / 60_000))
    if (minutos < 1) {
        return 'menos de un minuto'
    }
    if (minutos < 60) {
        return `${minutos} min`
    }
    const horas = Math.floor(minutos / 60)
    if (horas < 48) {
        const resto = minutos % 60
        return resto ? `${horas} h ${resto} min` : `${horas} h`
    }
    const dias = Math.floor(horas / 24)
    const restoH = horas % 24
    return restoH ? `${dias} d ${restoH} h` : `${dias} d`
}

/**
 * Detalle de un router en «Salud de los routers»: «Desde las 09:14 (hace 2 h 17 min)», «Sin RADIUS
 * ni sondeo todavía» o «Último contacto hace 1 min», más « · 96 servicios» si la API lo trae.
 */
export function detalleRouterInicio(router: RouterInicio & Partial<Pick<Schema<'RouterListado'>, 'servicios_activos'>>, ahora: number = Date.now()): string {
    const texto = detalleContacto(router, ahora)
    return typeof router.servicios_activos === 'number' ? `${texto} · ${cantidad(router.servicios_activos, 'servicio', 'servicios')}` : texto
}

function detalleContacto(router: RouterInicio, ahora: number): string {
    if (router.en_linea === false) {
        if (!router.ultimo_contacto) {
            return 'Nunca respondió'
        }
        const mismoDia = fechaGuatemala(router.ultimo_contacto) === hoyGuatemala(new Date(ahora))
        const desde = mismoDia ? `Desde las ${formatearHora(router.ultimo_contacto)}` : `Desde el ${formatearFechaHora(router.ultimo_contacto)}`
        return `${desde} (hace ${duracionDesde(router.ultimo_contacto, ahora)})`
    }
    if (router.en_linea === null) {
        return router.ultimo_contacto ? `Sin medir · último contacto ${haceCuanto(router.ultimo_contacto, ahora)}` : 'Sin RADIUS ni sondeo todavía'
    }
    return router.ultimo_contacto ? `Último contacto ${haceCuanto(router.ultimo_contacto, ahora)}` : 'En línea'
}

/** Trabajos que fallaron en la última hora en las colas (`GET /sistema/salud`); `null` si ninguno. */
export function fallosColas(salud: SaludInicio | null): { fallidos: number, colas: string[] } | null {
    const conFallo = (salud?.componentes ?? []).filter(c => c.grupo === 'colas' && c.estado !== 'ok')
    if (!conFallo.length) {
        return null
    }
    const fallidos = conFallo.reduce((suma, c) => suma + (typeof c.metricas.fallidos_1h === 'number' ? c.metricas.fallidos_1h : 0), 0)
    return { fallidos, colas: conFallo.map(c => c.id.replace(/^cola\./, '')) }
}

export type TonoPendiente = 'error' | 'aviso' | 'info'

/** Un renglón de «Para hoy». */
export interface PendienteHoy {
    clave: string
    tono: TonoPendiente
    icono: string
    titulo: string
    detalle: string
    /** Texto del botón («Abrir», «Ver», «Revisar»); sin permiso para actuar, solo la flecha. */
    accion: string
    to: string
    /** Con este permiso va el botón con texto; sin él, la flecha para ver (rol lectura). */
    permiso: string
    /** La lectura de esta parte falló: el renglón dice el error y ofrece «Reintentar». */
    error?: boolean
}

const ORDEN_TONO: Record<TonoPendiente, number> = { error: 0, aviso: 1, info: 2 }

/** Rojo primero, luego ámbar e informativo (cada grupo en el orden en que llegó). */
export function ordenarPendientes(lista: readonly PendienteHoy[]): PendienteHoy[] {
    return [...lista].sort((a, b) => ORDEN_TONO[a.tono] - ORDEN_TONO[b.tono])
}

/** «1 router», «12 promesas»… */
export function cantidad(n: number, singular: string, plural: string): string {
    return `${n.toLocaleString('es-GT')} ${n === 1 ? singular : plural}`
}
