import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'

/**
 * Avisos › Avisos y textos (tablero `Avisos`, estado `t: tex`): por tipo de aviso su interruptor «Se
 * envía» (el de `avisos` de la configuración) y, debajo, cada aviso con su estado por canal (correo y
 * Telegram: Activa o Apagada; WhatsApp: el estado de la plantilla de Iris) y «Editar».
 */

type PlantillaArgos = Schema<'PlantillaNotificacion'>
type Evento = Schema<'EventoNotificacion'>
type RespuestaIris = Schema<'PlantillasWhatsappIris'>
type TipoAviso = keyof Schema<'ConfiguracionNotificaciones'>['avisos']

/** Cabecera de cada tipo de aviso (los interruptores de `avisos`). */
export const TIPOS_TEXTOS: Record<TipoAviso, { titulo: string, descripcion: string }> = {
    factura: { titulo: 'Facturas', descripcion: 'Factura emitida o anulada y periodos sin costo' },
    vencimiento: { titulo: 'Vencimiento', descripcion: 'Factura vencida' },
    recordatorio: { titulo: 'Recordatorios de pago', descripcion: 'Antes y después del vencimiento' },
    corte: { titulo: 'Corte y reactivación', descripcion: 'Servicio limitado, suspendido o reactivado, y bienvenida al instalar' },
    pago: { titulo: 'Pagos', descripcion: 'Pago registrado, también a los dueños de facturas pagadas por otro' },
    promesa: { titulo: 'Promesas', descripcion: 'Promesa de pago creada, cumplida o incumplida' },
    comprobante: { titulo: 'Comprobantes', descripcion: 'Comprobante de depósito recibido, aprobado o rechazado' },
    lealtad: { titulo: 'Lealtad', descripcion: 'Puntos, referidos, canjes y premios de sorteos' },
}

export type CanalFiltro = 'todos' | PlantillaArgos['canal']

export interface EstadoCanalTexto {
    etiqueta: string
    color: NonNullable<BadgeProps['color']>
    icono: string
}

export interface FilaTexto {
    evento: string
    nombre: string
    grupo: Evento['grupo']
    plantillas: Partial<Record<PlantillaArgos['canal'], PlantillaArgos>>
    correo: EstadoCanalTexto | null
    telegram: EstadoCanalTexto | null
    /** WhatsApp: el estado de la plantilla de Iris; `null` sin plantilla de WhatsApp en Argos. */
    whatsapp: EstadoCanalTexto | null
}

export interface GrupoTexto {
    /** Tipo de aviso con interruptor, o `alerta`/`otros` sin él. */
    id: TipoAviso | 'alerta' | 'otros'
    titulo: string
    descripcion: string
    /** Tiene «Se envía». */
    interruptor: boolean
    filas: FilaTexto[]
}

const ACTIVA: EstadoCanalTexto = { etiqueta: 'Activa', color: 'success', icono: 'i-lucide-check' }
const APAGADA: EstadoCanalTexto = { etiqueta: 'Apagada', color: 'neutral', icono: 'i-lucide-ban' }

function estadoCanal(plantilla: PlantillaArgos | undefined): EstadoCanalTexto | null {
    if (!plantilla) {
        return null
    }
    return plantilla.activa ? ACTIVA : APAGADA
}

/**
 * WhatsApp de un evento: apagada si la plantilla de Argos lo está; si no, el estado de la plantilla
 * de Iris del primer código que pide (`FLAGGED` = «Por revisar»); sin lectura de Iris, «Sin leer».
 */
export function estadoWhatsappTexto(plantilla: PlantillaArgos | undefined, iris: RespuestaIris | null): EstadoCanalTexto | null {
    if (!plantilla) {
        return null
    }
    if (!plantilla.activa) {
        return APAGADA
    }
    if (!iris) {
        return { etiqueta: 'Sin leer de Iris', color: 'neutral', icono: 'i-lucide-circle-help' }
    }
    const codigos = AVISOS_WHATSAPP.map(a => a.codigo).filter(codigo => plantillasArgosDeCodigo(codigo, [plantilla]).length)
    for (const codigo of codigos) {
        const aviso = iris.avisos.find(a => a.codigo === codigo)
        const nombre = aviso?.plantillas[0]?.nombre
        const deIris = iris.plantillas.find(p => p.nombre === nombre && p.codigos_aviso.includes(codigo))
            ?? iris.plantillas.find(p => p.codigos_aviso.includes(codigo))
        if (deIris) {
            const estado = estadoMeta(deIris.estado)
            return {
                etiqueta: estado.codigo === 'FLAGGED' ? 'Por revisar' : estado.etiqueta.replace(/ (por|de) Meta$/, ''),
                color: estado.color,
                icono: 'i-lucide-message-circle',
            }
        }
    }
    return { etiqueta: 'Sin plantilla en Iris', color: 'neutral', icono: 'i-lucide-message-circle' }
}

/** Filas por evento (una por evento con sus canales) agrupadas por tipo de aviso, con filtros. */
export function gruposTextos(
    plantillas: readonly PlantillaArgos[],
    eventos: readonly Evento[] | null,
    iris: RespuestaIris | null,
    filtros: { grupo: Evento['grupo'], canal: CanalFiltro, buscar: string },
): GrupoTexto[] {
    const porEvento = new Map<string, PlantillaArgos[]>()
    for (const p of plantillas) {
        porEvento.set(p.evento, [...(porEvento.get(p.evento) ?? []), p])
    }
    const texto = filtros.buscar.trim().toLocaleLowerCase('es')
    const grupos = new Map<GrupoTexto['id'], GrupoTexto>()
    for (const [evento, lista] of porEvento) {
        const catalogo = eventos?.find(e => e.evento === evento) ?? null
        const grupo: Evento['grupo'] = catalogo?.grupo ?? (evento.startsWith('alerta.') ? 'alerta' : evento.startsWith('recordatorio.') ? 'recordatorio' : 'cliente')
        if (grupo !== filtros.grupo) {
            continue
        }
        if (filtros.canal !== 'todos' && !lista.some(p => p.canal === filtros.canal)) {
            continue
        }
        const nombre = catalogo?.nombre ?? evento
        if (texto && !`${nombre} ${evento}`.toLocaleLowerCase('es').includes(texto)) {
            continue
        }
        const deCanal = Object.fromEntries(lista.map(p => [p.canal, p])) as FilaTexto['plantillas']
        const fila: FilaTexto = {
            evento,
            nombre,
            grupo,
            plantillas: deCanal,
            correo: estadoCanal(deCanal.correo),
            telegram: estadoCanal(deCanal.telegram),
            whatsapp: estadoWhatsappTexto(deCanal.whatsapp, iris),
        }
        const tipo = (catalogo?.tipo_aviso ?? null) as TipoAviso | null
        const id: GrupoTexto['id'] = tipo && tipo in TIPOS_TEXTOS ? tipo : grupo === 'alerta' ? 'alerta' : 'otros'
        if (!grupos.has(id)) {
            grupos.set(id, id === 'alerta'
                ? { id, titulo: 'Alertas al equipo', descripcion: 'No van a los clientes: avisan a tu equipo', interruptor: false, filas: [] }
                : id === 'otros'
                    ? { id, titulo: 'Otros avisos', descripcion: 'No se apagan por tipo', interruptor: false, filas: [] }
                    : { id, ...TIPOS_TEXTOS[id], interruptor: true, filas: [] })
        }
        grupos.get(id)?.filas.push(fila)
    }
    const orden: GrupoTexto['id'][] = [...(Object.keys(TIPOS_TEXTOS) as TipoAviso[]), 'otros', 'alerta']
    return orden
        .map(id => grupos.get(id))
        .filter((g): g is GrupoTexto => g !== undefined)
        .map(g => ({ ...g, filas: g.filas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) }))
}

/** Cuántos avisos (eventos con plantilla) hay en cada grupo del catálogo, para las pastillas. */
export function contarTextosPorGrupo(plantillas: readonly PlantillaArgos[], eventos: readonly Evento[] | null): Record<Evento['grupo'], number> {
    const cuenta: Record<Evento['grupo'], number> = { cliente: 0, recordatorio: 0, alerta: 0 }
    for (const evento of new Set(plantillas.map(p => p.evento))) {
        const grupo = eventos?.find(e => e.evento === evento)?.grupo ?? (evento.startsWith('alerta.') ? 'alerta' : evento.startsWith('recordatorio.') ? 'recordatorio' : 'cliente')
        cuenta[grupo] += 1
    }
    return cuenta
}
