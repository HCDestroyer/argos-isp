import type { Schema } from '@argosisp/contracts'

/**
 * Tipo de servicio (`contratos/tipos-servicio.md`, tableros `ServCliente*` y `ServAlta*` aprobados
 * el 17 dic 2026): ícono + texto + color, que no es un estado sino lo que el cliente compró.
 * Internet índigo, Cable celeste, IPTV cian y Mixto violeta.
 */
export type TipoServicio = NonNullable<Schema<'Servicio'>['tipo_servicio']>
export type ComponenteServicio = NonNullable<Schema<'Servicio'>['componentes']>[number]

export interface PresentacionTipoServicio {
    etiqueta: string
    icono: string
    /** Línea del alta («¿Qué servicio?»). */
    descripcion: string
    /** Clases de la cápsula (fondo y texto) en claro y oscuro. */
    clases: string
    /** Clases del cuadro del ícono en las tarjetas del alta. */
    clasesIcono: string
}

export const TIPOS_SERVICIO: Record<TipoServicio, PresentacionTipoServicio> = {
    internet: {
        etiqueta: 'Internet',
        icono: 'i-lucide-wifi',
        descripcion: 'Navegar: router, velocidad e IP',
        clases: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
        clasesIcono: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300',
    },
    cable: {
        etiqueta: 'Cable',
        icono: 'i-lucide-tv',
        descripcion: 'TV por la fibra (ONU), sin router',
        clases: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
        clasesIcono: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
    },
    iptv: {
        etiqueta: 'IPTV',
        icono: 'i-lucide-play',
        descripcion: 'TV por internet con Nodo',
        clases: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300',
        clasesIcono: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-300',
    },
    mixto: {
        etiqueta: 'Mixto',
        icono: 'i-lucide-layers',
        descripcion: 'Paquete de 2 o 3 en uno',
        clases: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
        clasesIcono: 'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300',
    },
}

export const ORDEN_TIPOS_SERVICIO: TipoServicio[] = ['internet', 'cable', 'iptv', 'mixto']

/** El tipo del servicio o del plan; sin él (API vieja) es internet, el valor por defecto de la API. */
export function tipoServicioDe(entidad: { tipo_servicio?: TipoServicio }): TipoServicio {
    return entidad.tipo_servicio ?? 'internet'
}

/** Solo un cable no usa router ni IP: la señal va por la fibra y se corta desde la ONU. */
export function usaRouter(tipo: TipoServicio, componentes: readonly ComponenteServicio[] = []): boolean {
    return tipo !== 'cable' || componentes.some(c => c !== 'cable')
}

/** Lo que incluye un mixto: «Internet + Cable + IPTV». Vacío en los simples. */
export function textoComponentes(entidad: { tipo_servicio?: TipoServicio, componentes?: ComponenteServicio[] }): string {
    if (tipoServicioDe(entidad) !== 'mixto') {
        return ''
    }
    return (entidad.componentes ?? []).map(c => TIPOS_SERVICIO[c].etiqueta).join(' + ')
}

/** «planes de Internet» / «planes de paquete» (cabecera de la lista de planes del alta). */
export function nombreTipoEnPlanes(tipo: TipoServicio): string {
    return tipo === 'mixto' ? 'paquete' : TIPOS_SERVICIO[tipo].etiqueta
}

type EstadoServicioLista = Schema<'Servicio'>['estado']

const PLURALES_ESTADO: Record<EstadoServicioLista, [string, string]> = {
    activo: ['activo', 'activos'],
    limitado: ['limitado', 'limitados'],
    suspendido: ['suspendido', 'suspendidos'],
    pendiente_instalacion: ['pendiente de instalar', 'pendientes de instalar'],
    retirado: ['retirado', 'retirados'],
}

const ORDEN_ESTADOS: EstadoServicioLista[] = ['activo', 'limitado', 'suspendido', 'pendiente_instalacion', 'retirado']

/** «3 activos, 1 suspendido»: solo los estados que hay, en el orden del ciclo del servicio. */
export function resumenEstados(servicios: readonly { estado: EstadoServicioLista }[]): string {
    return ORDEN_ESTADOS
        .map((estado) => {
            const cantidad = servicios.filter(s => s.estado === estado).length
            const [uno, varios] = PLURALES_ESTADO[estado]
            return cantidad ? `${cantidad} ${cantidad === 1 ? uno : varios}` : ''
        })
        .filter(Boolean)
        .join(', ')
}

/*
|--------------------------------------------------------------------------
| Conexión con Nodo (IPTV): el último envío de la cola de A6 (tablero ServClienteIptv)
|--------------------------------------------------------------------------
*/

type NodoServicio = NonNullable<Schema<'Servicio'>['nodo']>

export interface PresentacionNodo {
    etiqueta: string
    icono: string
    color: 'success' | 'warning' | 'error' | 'neutral'
    /** Qué dice la vista rápida debajo de la etiqueta. */
    detalle: string
    /** «Reintentar» (`nodo.reintentar_envio`): solo rechazado o fallido. */
    reintentable: boolean
}

/** El servicio lleva TV por internet: IPTV o un mixto con IPTV. */
export function conIptv(entidad: { tipo_servicio?: TipoServicio, componentes?: ComponenteServicio[] }): boolean {
    const tipo = tipoServicioDe(entidad)
    return tipo === 'iptv' || (tipo === 'mixto' && (entidad.componentes ?? []).includes('iptv'))
}

export function presentacionNodo(nodo: NodoServicio): PresentacionNodo {
    switch (nodo.estado) {
        case 'enviado':
            return { etiqueta: 'En Nodo · al día', icono: 'i-lucide-check', color: 'success', detalle: `Último envío ${formatearFechaHora(nodo.actualizado_en)}. Nodo tiene el plan, el estado y el usuario.`, reintentable: false }
        case 'pendiente':
            return {
                etiqueta: `Enviando a Nodo · reintento ${nodo.intentos}`,
                icono: 'i-lucide-clock',
                color: 'warning',
                detalle: `Nodo no respondió.${nodo.proximo_intento_en ? ` Se vuelve a intentar ${formatearFechaHora(nodo.proximo_intento_en)}.` : ''} El servicio ya existe en Argos y se cobra; la TV conserva su último estado mientras tanto.`,
                reintentable: false,
            }
        case 'rechazado':
            return { etiqueta: 'Nodo lo rechazó', icono: 'i-lucide-circle-x', color: 'error', detalle: `${nodo.detail ?? 'Nodo no aceptó el envío.'}${nodo.code ? ` (${nodo.code})` : ''} No se reintenta solo.`, reintentable: true }
        case 'fallido':
            return { etiqueta: 'Nodo no respondió', icono: 'i-lucide-circle-x', color: 'error', detalle: `${nodo.intentos} intentos sin respuesta. Nodo nunca corta por falta de comunicación.`, reintentable: true }
        default:
            return { etiqueta: 'Nodo apagado: no se envió', icono: 'i-lucide-circle-pause', color: 'neutral', detalle: 'El conector estaba apagado. Al encenderlo, «Conciliar ahora» lo manda.', reintentable: false }
    }
}

/** En la fila solo se ve cuando no está al día (decisión 10 del PM, 17 dic). */
export function nodoEnFila(entidad: { tipo_servicio?: TipoServicio, componentes?: ComponenteServicio[], nodo?: NodoServicio | null }): PresentacionNodo | null {
    return conIptv(entidad) && entidad.nodo && entidad.nodo.estado !== 'enviado' ? presentacionNodo(entidad.nodo) : null
}
