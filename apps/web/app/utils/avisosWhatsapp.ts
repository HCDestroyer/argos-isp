import type { Problem, Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'

/**
 * Avisos › Canales › WhatsApp por Iris (tableros `Avisos` y `AvisosMovil`, aprobados por el PM el
 * 13 dic 2026; contrato Iris §6.3 y §6.7, A52): las plantillas de WhatsApp de Iris con su estado de
 * Meta en palabras, cómo sale cada aviso que Argos le pide a Iris y el interruptor de WhatsApp de
 * cada aviso (el `activa` de las plantillas evento × WhatsApp de Argos cuyo cuerpo es ese código).
 *
 * Errores visibles, nunca números sobre datos que no se leyeron: sin respuesta de Iris no hay
 * conteos ni lista (`estadoErrorIris`).
 */

type RespuestaIris = Schema<'PlantillasWhatsappIris'>
type PlantillaIris = Schema<'PlantillaWhatsappIris'>
type PlantillaArgos = Schema<'PlantillaNotificacion'>

/** Lista cerrada de estados de Meta que da Iris (§6.7, acordada el 12 dic 2026). */
export const ESTADOS_META_CONOCIDOS = ['APPROVED', 'FLAGGED', 'PENDING', 'REJECTED', 'PAUSED', 'DISABLED', 'IN_APPEAL', 'LIMIT_EXCEEDED'] as const
export type EstadoMetaConocido = typeof ESTADOS_META_CONOCIDOS[number]

export interface EstadoMeta {
    /** El código tal como lo da Iris (se muestra pequeño, en gris, debajo). */
    codigo: string
    etiqueta: string
    /** Qué significa, en palabras del operador. */
    descripcion: string
    color: NonNullable<BadgeProps['color']>
    icono: string
    /** Se puede usar para pedir avisos (solo `APPROVED` y `FLAGGED`, comparación exacta). */
    utilizable: boolean
    conocido: boolean
}

const ESTADOS_META: Record<EstadoMetaConocido, Omit<EstadoMeta, 'codigo' | 'conocido'>> = {
    APPROVED: { etiqueta: 'Aprobada', descripcion: 'Meta la aprobó. Los avisos salen por WhatsApp con este texto.', color: 'success', icono: 'i-lucide-check', utilizable: true },
    // FLAGGED cuenta como «por revisar», en ámbar (PM, 13 dic): sigue saliendo por WhatsApp.
    FLAGGED: { etiqueta: 'Aprobada, con aviso de calidad', descripcion: 'Sigue saliendo, pero muchos clientes la bloquearon o la marcaron. Si empeora, Meta la pausa. Cuenta como «por revisar»: conviene corregirla en Iris.', color: 'warning', icono: 'i-lucide-triangle-alert', utilizable: true },
    PENDING: { etiqueta: 'En revisión de Meta', descripcion: 'Meta la está revisando (suele tardar de minutos a un día). Mientras tanto, el aviso sale con el texto de Argos.', color: 'info', icono: 'i-lucide-clock', utilizable: false },
    REJECTED: { etiqueta: 'Rechazada por Meta', descripcion: 'Meta no la aceptó. Hay que corregirla en Iris, donde está el motivo, y enviarla otra vez.', color: 'error', icono: 'i-lucide-x', utilizable: false },
    PAUSED: { etiqueta: 'Pausada por Meta', descripcion: 'Meta la detuvo por quejas de los clientes. Puede volver sola en unas horas o días, o corregirse en Iris.', color: 'warning', icono: 'i-lucide-pause', utilizable: false },
    DISABLED: { etiqueta: 'Desactivada por Meta', descripcion: 'Meta la apagó por quejas repetidas. Hay que hacer una nueva en Iris.', color: 'error', icono: 'i-lucide-ban', utilizable: false },
    IN_APPEAL: { etiqueta: 'En apelación', descripcion: 'Se le pidió a Meta que revise el rechazo. Mientras decide, el aviso sale con el texto de Argos.', color: 'info', icono: 'i-lucide-scale', utilizable: false },
    LIMIT_EXCEEDED: { etiqueta: 'Sin cupo en Meta', descripcion: 'La cuenta de WhatsApp llegó al máximo de plantillas que permite Meta. Hay que borrar alguna en Iris.', color: 'neutral', icono: 'i-lucide-circle-minus', utilizable: false },
}

const DESCONOCIDO: Omit<EstadoMeta, 'codigo' | 'conocido'> = {
    etiqueta: 'Estado desconocido',
    descripcion: 'Iris mandó un estado que Argos no conoce. Por seguridad no se usa.',
    color: 'neutral',
    icono: 'i-lucide-info',
    utilizable: false,
}

function esConocido(estado: string): estado is EstadoMetaConocido {
    return (ESTADOS_META_CONOCIDOS as readonly string[]).includes(estado)
}

/** El estado de Meta en palabras. Comparación exacta: en minúsculas o fuera de la lista, desconocido y no utilizable. */
export function estadoMeta(estado: string): EstadoMeta {
    return esConocido(estado)
        ? { codigo: estado, conocido: true, ...ESTADOS_META[estado] }
        : { codigo: estado, conocido: false, ...DESCONOCIDO }
}

/** Para «¿Qué significa cada estado?»: los de la lista, en orden. */
export function estadosMetaParaLeyenda(): EstadoMeta[] {
    return ESTADOS_META_CONOCIDOS.map(estadoMeta)
}

/** «Por revisar»: cualquier estado que no sea `APPROVED` (FLAGGED incluido). */
export function porRevisar(estado: string): boolean {
    return estado !== 'APPROVED'
}

export const CATEGORIAS_PLANTILLA: Record<string, string> = {
    UTILITY: 'De servicio',
    MARKETING: 'Publicidad',
    AUTHENTICATION: 'Código de acceso',
}

export const IDIOMAS_PLANTILLA: Record<string, string> = {
    es: 'Español',
    es_MX: 'Español (México)',
    es_ES: 'Español (España)',
    en: 'Inglés',
    en_US: 'Inglés (EE. UU.)',
}

export type GrupoAvisoWhatsapp = 'cobro' | 'inst' | 'deb' | 'otros'

export const GRUPOS_AVISO_WHATSAPP: { id: GrupoAvisoWhatsapp, etiqueta: string }[] = [
    { id: 'cobro', etiqueta: 'Cobro y corte' },
    { id: 'inst', etiqueta: 'Instalación' },
    { id: 'deb', etiqueta: 'Débito automático y suscripciones' },
    { id: 'otros', etiqueta: 'Otros avisos' },
]

/** Lo que llena Argos en cada variable de §6.3. */
export const VARIABLES_AVISO_WHATSAPP: Record<string, string> = {
    monto: 'el monto a pagar',
    moneda: 'la moneda (Q)',
    vence_en: 'la fecha en que vence',
    fecha: 'la fecha del pago',
    fecha_corte: 'la fecha del corte',
    plan: 'el plan del servicio',
    nombre: 'el nombre del cliente',
    precio_mensual: 'el precio al mes',
    codigo_cliente: 'el código del cliente',
    reintenta_el: 'cuándo se vuelve a intentar (si hay)',
    concepto: 'el nombre de la suscripción',
}

export interface AvisoWhatsappCatalogo {
    codigo: string
    nombre: string
    cuando: string
    grupo: GrupoAvisoWhatsapp
    variables: string[]
}

/** Los códigos de §6.3 que pide Argos (`VARIABLES_IRIS` de A6), con su nombre para el operador. */
export const AVISOS_WHATSAPP: AvisoWhatsappCatalogo[] = [
    { codigo: 'factura_por_vencer', nombre: 'Factura por vencer', cuando: 'Recordatorio antes de que venza', grupo: 'cobro', variables: ['monto', 'moneda', 'vence_en'] },
    { codigo: 'factura_vencida', nombre: 'Factura vencida', cuando: 'El día que vence sin pagar', grupo: 'cobro', variables: ['monto', 'moneda', 'vence_en'] },
    { codigo: 'corte_proximo', nombre: 'Corte próximo', cuando: 'Unos días antes del corte', grupo: 'cobro', variables: ['monto', 'moneda', 'fecha_corte'] },
    { codigo: 'corte_por_falta_de_pago', nombre: 'Servicio cortado por falta de pago', cuando: 'Al suspender o limitar por mora', grupo: 'cobro', variables: ['monto', 'moneda'] },
    { codigo: 'servicio_reactivado', nombre: 'Servicio reactivado', cuando: 'Cuando vuelve a funcionar', grupo: 'cobro', variables: [] },
    { codigo: 'pago_recibido', nombre: 'Pago recibido', cuando: 'Al registrar un pago', grupo: 'cobro', variables: ['monto', 'moneda', 'fecha'] },
    { codigo: 'promesa_por_vencer', nombre: 'Promesa de pago por vencer', cuando: 'Antes de que venza la promesa', grupo: 'cobro', variables: ['monto', 'moneda', 'vence_en'] },
    { codigo: 'bienvenida_servicio', nombre: 'Bienvenida con los datos del servicio', cuando: 'Al activar la instalación', grupo: 'inst', variables: ['nombre', 'plan', 'precio_mensual', 'moneda', 'codigo_cliente'] },
    { codigo: 'bienvenida', nombre: 'Bienvenida corta', cuando: 'Si Iris no tiene la anterior', grupo: 'inst', variables: ['plan'] },
    { codigo: 'debito_fallido', nombre: 'Cobro automático rechazado', cuando: 'Cuando el banco rechaza el débito', grupo: 'deb', variables: ['monto', 'moneda', 'reintenta_el'] },
    { codigo: 'debito_desactivado', nombre: 'Débito automático desactivado', cuando: 'Tras varios rechazos o la tarjeta vencida', grupo: 'deb', variables: [] },
    { codigo: 'suscripcion_suspendida', nombre: 'Suscripción suspendida', cuando: 'Al suspenderla por mora', grupo: 'deb', variables: ['concepto'] },
    { codigo: 'suscripcion_reactivada', nombre: 'Suscripción reactivada', cuando: 'Cuando vuelve a estar activa', grupo: 'deb', variables: ['concepto'] },
]

/**
 * Códigos que Argos pide en lugar de otro (sin plantilla propia): con un Iris ≥ 0.9.0 la bienvenida
 * sale como `bienvenida_servicio` desde la misma plantilla `bienvenida` (A6, `programar_notificacion`).
 */
const CODIGO_DE_PLANTILLA: Record<string, string> = {
    bienvenida_servicio: 'bienvenida',
}

/** Las plantillas evento × WhatsApp de Argos que piden ese código (su cuerpo es el código, a veces dentro de Mustache). */
export function plantillasArgosDeCodigo(codigo: string, plantillas: readonly PlantillaArgos[]): PlantillaArgos[] {
    const patron = new RegExp(`(^|[^\\w])${CODIGO_DE_PLANTILLA[codigo] ?? codigo}([^\\w]|$)`)
    return plantillas.filter(p => p.canal === 'whatsapp' && patron.test(p.cuerpo))
}

export type ComoSale = 'whatsapp' | 'apagado' | 'argos'

export interface FilaAvisoWhatsapp extends AvisoWhatsappCatalogo {
    /** La plantilla de Iris que lo atiende (la aprobada si hay), o `null` si Iris no tiene. */
    plantilla: PlantillaIris | null
    estado: EstadoMeta | null
    /** Ids de las plantillas evento × WhatsApp de Argos (el interruptor del aviso); vacío = sin interruptor propio. */
    plantillasArgos: number[]
    /** Interruptor «WhatsApp» del aviso (con los cambios sin guardar); `null` sin interruptor propio. */
    whatsapp: boolean | null
    comoSale: ComoSale
    /** Debajo de «cómo sale». */
    detalle: string
    revisar: boolean
}

export interface ResumenAvisosWhatsapp {
    filas: FilaAvisoWhatsapp[]
    total: number
    salenWhatsapp: number
    conTextoArgos: number
    /** Plantillas distintas por revisar (no `APPROVED`). */
    plantillasPorRevisar: number
    /** Avisos con su plantilla por revisar. */
    avisosPorRevisar: number
    /** Avisos por revisar que hoy salen sin WhatsApp. */
    avisosSinWhatsapp: number
}

/**
 * Junta la lectura de Iris, las plantillas de Argos y los interruptores. `activas` tiene el
 * `activa` de cada plantilla de Argos con los cambios sin guardar; `canalActivo` es «Avisos a
 * clientes por WhatsApp».
 */
export function resumenAvisosWhatsapp(
    iris: RespuestaIris,
    plantillasArgos: readonly PlantillaArgos[],
    activas: Readonly<Record<number, boolean>>,
    canalActivo: boolean,
): ResumenAvisosWhatsapp {
    const catalogo = [...AVISOS_WHATSAPP]
    for (const aviso of iris.avisos) {
        if (!catalogo.some(c => c.codigo === aviso.codigo)) {
            catalogo.push({ codigo: aviso.codigo, nombre: aviso.codigo, cuando: 'Aviso que pide Argos', grupo: 'otros', variables: [] })
        }
    }
    const filas = catalogo.map((aviso): FilaAvisoWhatsapp => {
        const deIris = iris.avisos.find(a => a.codigo === aviso.codigo) ?? null
        const aprobada = deIris?.plantillas[0]?.nombre
        const plantilla = iris.plantillas.find(p => p.nombre === aprobada && p.codigos_aviso.includes(aviso.codigo))
            ?? iris.plantillas.find(p => p.codigos_aviso.includes(aviso.codigo))
            ?? null
        const estado = plantilla ? estadoMeta(plantilla.estado) : null
        const propias = plantillasArgosDeCodigo(aviso.codigo, plantillasArgos)
        const whatsapp = propias.length ? propias.every(p => activas[p.id] ?? p.activa) : null
        // Iris elige el canal: con mensajería declarada (0.15.0), solo los códigos que declara para WhatsApp.
        const declarado = !iris.mensajeria.declarada || (deIris?.canales.includes('whatsapp') ?? false)
        const usable = (deIris?.plantilla_aprobada ?? false) && (estado?.utilizable ?? false) && declarado
        let comoSale: ComoSale
        let detalle: string
        if (!canalActivo || whatsapp === false) {
            comoSale = 'apagado'
            detalle = 'Sale por correo y Telegram'
        }
        else if (usable) {
            comoSale = 'whatsapp'
            detalle = estado?.codigo === 'APPROVED' ? 'Con plantilla aprobada' : 'Meta la vigila'
        }
        else {
            comoSale = 'argos'
            detalle = 'Por correo y Telegram'
        }
        return {
            ...aviso,
            plantilla,
            estado,
            plantillasArgos: propias.map(p => p.id),
            whatsapp,
            comoSale,
            detalle,
            revisar: plantilla !== null && porRevisar(plantilla.estado),
        }
    })
    const salenWhatsapp = filas.filter(f => f.comoSale === 'whatsapp').length
    const porRevisarFilas = filas.filter(f => f.revisar)
    return {
        filas,
        total: filas.length,
        salenWhatsapp,
        conTextoArgos: filas.length - salenWhatsapp,
        plantillasPorRevisar: new Set(porRevisarFilas.map(f => f.plantilla?.nombre)).size,
        avisosPorRevisar: porRevisarFilas.length,
        avisosSinWhatsapp: porRevisarFilas.filter(f => f.comoSale !== 'whatsapp').length,
    }
}

export type FiltroAvisosWhatsapp = 'todos' | 'whatsapp' | 'argos' | 'revisar'

export function filtrarAvisosWhatsapp(filas: readonly FilaAvisoWhatsapp[], filtro: FiltroAvisosWhatsapp): FilaAvisoWhatsapp[] {
    switch (filtro) {
        case 'whatsapp':
            return filas.filter(f => f.comoSale === 'whatsapp')
        case 'argos':
            return filas.filter(f => f.comoSale !== 'whatsapp')
        case 'revisar':
            return filas.filter(f => f.revisar)
        default:
            return [...filas]
    }
}

/** «5 plantillas por revisar y 5 avisos salen hoy sin WhatsApp.» */
export function textoPorRevisar(resumen: Pick<ResumenAvisosWhatsapp, 'plantillasPorRevisar' | 'avisosSinWhatsapp'>): string {
    const p = resumen.plantillasPorRevisar
    const a = resumen.avisosSinWhatsapp
    const plantillas = `${p} ${p === 1 ? 'plantilla' : 'plantillas'} por revisar`
    if (!a) {
        return `${plantillas}.`
    }
    return `${plantillas} y ${a} ${a === 1 ? 'aviso sale' : 'avisos salen'} hoy sin WhatsApp.`
}

/** La vista previa de Iris partida en texto y variables (`{{monto}}`), para resaltar lo que llena Argos. */
export function partesVistaPrevia(texto: string): { texto: string, variable: boolean }[] {
    const partes: { texto: string, variable: boolean }[] = []
    let ultimo = 0
    for (const m of texto.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) {
        if (m.index > ultimo) {
            partes.push({ texto: texto.slice(ultimo, m.index), variable: false })
        }
        partes.push({ texto: m[1] ?? '', variable: true })
        ultimo = m.index + m[0].length
    }
    if (ultimo < texto.length) {
        partes.push({ texto: texto.slice(ultimo), variable: false })
    }
    return partes
}

export type ErrorIris = 'apagado' | 'sin_respuesta' | 'error' | 'version' | 'empresa' | 'sin_empresa' | 'otro'

/** Qué estado vacío pinta un error de la lectura de plantillas (los códigos de `irisPlantillasWhatsapp`). */
export function estadoErrorIris(problema: Problem): ErrorIris {
    const codigo = problema.type.startsWith('urn:argosisp:problema:') ? problema.type.slice('urn:argosisp:problema:'.length) : null
    switch (codigo) {
        case 'iris_apagado':
            return 'apagado'
        case 'iris_sin_respuesta':
            return 'sin_respuesta'
        case 'iris_error':
            return 'error'
        case 'iris_contrato_anterior':
            return 'version'
        case 'iris_empresa_no_permitida':
            return 'empresa'
        case 'empresa_requerida':
            return 'sin_empresa'
        default:
            return 'otro'
    }
}

export const ERRORES_IRIS: Record<Exclude<ErrorIris, 'apagado' | 'otro'>, { titulo: string, texto: string, icono: string, color: 'error' | 'warning', codigo: string }> = {
    sin_respuesta: {
        titulo: 'Iris no respondió a tiempo',
        texto: 'Le pedimos las plantillas a Iris y no contestó en 5 segundos. Suele ser pasajero: vuelve a intentar en un momento. Los avisos siguen saliendo como siempre.',
        icono: 'i-lucide-cloud-off',
        color: 'error',
        codigo: 'iris_sin_respuesta · 504',
    },
    error: {
        titulo: 'No se pudieron leer las plantillas',
        texto: 'Iris respondió con un error. Vuelve a intentar; si se repite, avisa a quien administra Iris. Los avisos siguen saliendo como siempre.',
        icono: 'i-lucide-circle-x',
        color: 'error',
        codigo: 'iris_error · 502',
    },
    version: {
        titulo: 'Iris necesita actualizarse',
        texto: 'La versión de Iris conectada todavía no comparte sus plantillas con Argos. Cuando Iris se actualice, aparecerán aquí sin hacer nada más.',
        icono: 'i-lucide-download',
        color: 'warning',
        codigo: 'iris_contrato_anterior · 422',
    },
    empresa: {
        titulo: 'Iris no tiene permiso para esta empresa',
        texto: 'El usuario de Argos en Iris no incluye a esta empresa. Agrégala en Iris o elige otra empresa.',
        icono: 'i-lucide-building-2',
        color: 'warning',
        codigo: 'iris_empresa_no_permitida · 422',
    },
    sin_empresa: {
        titulo: 'Elige una empresa',
        texto: 'Las plantillas de WhatsApp son de cada empresa. Elige con qué empresa trabajas para ver las suyas.',
        icono: 'i-lucide-building-2',
        color: 'warning',
        codigo: 'empresa_requerida · 422',
    },
}

/**
 * Qué dice el aviso de error de «Abrir en Iris» de una plantilla (ticket de autologin, contrato Iris
 * 0.16.1): el motivo en palabras y el código de la API entre paréntesis.
 */
export function errorAbrirPlantillaIris(problema: Problem): { titulo: string, texto: string } {
    const codigo = problema.type.startsWith('urn:argosisp:problema:') ? problema.type.slice('urn:argosisp:problema:'.length) : null
    const detalle = problema.detail ? ` ${problema.detail.replace(/\.?$/, '.')}` : ''
    switch (codigo) {
        case 'iris_destino_rechazado':
            return { titulo: 'Iris no encontró la plantilla', texto: `Puede que la hayan borrado o pasado a otra empresa. Pulsa «Leer otra vez» y vuelve a intentar.${detalle} (iris_destino_rechazado · 422)` }
        case 'iris_apagado':
            return { titulo: 'Iris no está conectado', texto: `No se pudo abrir Iris porque la conexión está apagada.${detalle} (iris_apagado · 422)` }
        case 'iris_error':
            return { titulo: 'No se pudo abrir Iris', texto: `Iris respondió con un error. Vuelve a intentar en un momento.${detalle} (iris_error · 502)` }
        default:
            return { titulo: problema.title || 'No se pudo abrir Iris', texto: `${problema.detail ?? 'Vuelve a intentar en un momento.'} (${codigo ?? 'error'} · ${problema.status})` }
    }
}

/** «hoy 10:42» o «12 dic, 10:42» (hora de Guatemala), para «Leído de Iris …». */
export function textoLeidoIris(leidoEn: string, hoy: Date = new Date()): string {
    const fecha = formatearFechaCorta(leidoEn, hoy)
    const hora = formatearHora(leidoEn)
    return fecha === formatearFechaCorta(hoy, hoy) ? `hoy ${hora}` : `${fecha}, ${hora}`
}
