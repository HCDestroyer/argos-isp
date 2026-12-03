import type { Problem } from '@argosisp/contracts'
import type {
    ConfiguracionSmartOlt,
    ElementoSmartOlt,
    ElementoTraer,
    ResumenCategoriaSmartOlt,
    SimulacionTraida,
    TraidaSmartOlt,
} from '~/composables/useSmartoltTraida'

/**
 * Reglas de pantalla del asistente «Traer configuración de SmartOLT» (tableros
 * `PlanSmartoltImportar*`, v2 aprobada por el PM el 1 dic 2026). Lo que decide Argos (qué se
 * recomienda, qué se crea o se liga, qué fallaría) lo dice la API (lectura y simulación); aquí solo
 * se arman las elecciones de la persona, se cuentan y se les pone texto.
 */

export type TipoLectura = ElementoSmartOlt['tipo']
export type TipoTraida = ElementoTraer['tipo']
export type AccionTraida = ElementoTraer['accion']
export type Elecciones = Record<string, ElementoTraer>
export type PasoTraida = 1 | 2 | 3 | 4 | 5
export type PasoBorrador = 'comparar' | 'red' | 'planes' | 'revisar'

export const PASOS_TRAIDA: ReadonlyArray<{ paso: PasoTraida, titulo: string, detalle: string }> = [
    { paso: 1, titulo: 'Comparar', detalle: 'SmartOLT frente a Argos' },
    { paso: 2, titulo: 'Red', detalle: 'OLT, puertos, VLAN y zonas' },
    { paso: 3, titulo: 'Planes', detalle: 'Velocidades ↔ planes' },
    { paso: 4, titulo: 'Revisar', detalle: 'Qué cambia y cómo queda' },
    { paso: 5, titulo: 'Resultado', detalle: 'Hecho, deshacer y etapa 2' },
]

const PASO_BORRADOR: Record<PasoBorrador, PasoTraida> = { comparar: 1, red: 2, planes: 3, revisar: 4 }

export function pasoDeBorrador(paso: PasoBorrador): PasoTraida {
    return PASO_BORRADOR[paso]
}

export function borradorDePaso(paso: PasoTraida): PasoBorrador {
    return paso === 2 ? 'red' : paso === 3 ? 'planes' : paso >= 4 ? 'revisar' : 'comparar'
}

/** Las categorías de la comparación, en el orden del tablero. */
export const CATEGORIAS: ReadonlyArray<{ tipo: TipoLectura, titulo: string, icono: string, lista: keyof Pick<ConfiguracionSmartOlt, 'olts' | 'puertos_pon' | 'vlans' | 'zonas' | 'planes'> }> = [
    { tipo: 'olt', titulo: 'OLT', icono: 'i-lucide-server', lista: 'olts' },
    { tipo: 'puerto_pon', titulo: 'Puertos PON', icono: 'i-lucide-git-fork', lista: 'puertos_pon' },
    { tipo: 'vlan', titulo: 'VLAN', icono: 'i-lucide-sliders-horizontal', lista: 'vlans' },
    { tipo: 'zona', titulo: 'Zonas', icono: 'i-lucide-map', lista: 'zonas' },
    { tipo: 'plan', titulo: 'Planes', icono: 'i-lucide-gauge', lista: 'planes' },
]

export const ICONO_TIPO: Record<TipoLectura | TipoTraida, string> = {
    olt: 'i-lucide-server',
    puerto_pon: 'i-lucide-git-fork',
    vlan: 'i-lucide-sliders-horizontal',
    zona: 'i-lucide-map',
    plan: 'i-lucide-gauge',
    plan_perfil: 'i-lucide-gauge',
    plan_nuevo: 'i-lucide-gauge',
}

/** El tipo de la lectura de un elemento de la traída (los dos de plan son el mismo par de perfiles). */
export function tipoLecturaDe(tipo: TipoTraida | string): TipoLectura {
    return tipo === 'plan_perfil' || tipo === 'plan_nuevo' ? 'plan' : tipo as TipoLectura
}

export function claveDe(tipo: TipoLectura | TipoTraida, smartoltId: string): string {
    return `${tipoLecturaDe(tipo)}:${smartoltId}`
}

export function todosLosElementos(config: ConfiguracionSmartOlt): ElementoSmartOlt[] {
    return [...config.olts, ...config.puertos_pon, ...config.vlans, ...config.zonas, ...config.planes]
}

/** Algo que decidir: lo que ya está ligado («nada que hacer») no entra en la traída. */
export function esDecidible(e: ElementoSmartOlt): boolean {
    return e.recomendado.accion !== 'nada'
}

/** Lo de IPTV y gestión: Argos no lo guarda; se omite siempre. */
export function noAplica(e: ElementoSmartOlt): boolean {
    return e.argos.estado === 'no_aplica'
}

/** La elección que hace «Usar lo recomendado» con un elemento (`null` si no hay nada que hacer). */
export function eleccionRecomendada(e: ElementoSmartOlt): ElementoTraer | null {
    const r = e.recomendado
    if (r.accion === 'nada') {
        return null
    }
    if (e.tipo === 'plan') {
        if (r.accion === 'ligar') {
            return { tipo: 'plan_perfil', smartolt_id: e.smartolt_id, accion: 'ligar', destino_id: r.destino_id }
        }
        return { tipo: e.plan?.plan_sugerido ? 'plan_nuevo' : 'plan_perfil', smartolt_id: e.smartolt_id, accion: 'omitir' }
    }
    if (r.accion === 'ligar') {
        return { tipo: e.tipo, smartolt_id: e.smartolt_id, accion: 'ligar', destino_id: r.destino_id }
    }
    return { tipo: e.tipo, smartolt_id: e.smartolt_id, accion: r.accion }
}

export function eleccionesRecomendadas(config: ConfiguracionSmartOlt): Elecciones {
    const elecciones: Elecciones = {}
    for (const e of todosLosElementos(config)) {
        const eleccion = eleccionRecomendada(e)
        if (eleccion) {
            elecciones[claveDe(e.tipo, e.smartolt_id)] = eleccion
        }
    }
    return elecciones
}

const TIPOS_TRAIDA: readonly TipoTraida[] = ['olt', 'puerto_pon', 'vlan', 'zona', 'plan_perfil', 'plan_nuevo']
const ACCIONES: readonly AccionTraida[] = ['ligar', 'crear', 'adoptar', 'omitir']

/** Una elección guardada en el borrador (objeto libre en el contrato) leída con cuidado. */
export function eleccionDeBorrador(valor: Record<string, unknown>): ElementoTraer | null {
    const tipo = valor.tipo
    const accion = valor.accion
    const smartoltId = valor.smartolt_id
    if (typeof tipo !== 'string' || !TIPOS_TRAIDA.includes(tipo as TipoTraida) || typeof accion !== 'string' || !ACCIONES.includes(accion as AccionTraida) || typeof smartoltId !== 'string') {
        return null
    }
    const numero = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null)
    const textoONull = (v: unknown) => (typeof v === 'string' ? v : null)
    const eleccion: ElementoTraer = { tipo: tipo as TipoTraida, smartolt_id: smartoltId, accion: accion as AccionTraida }
    if (numero(valor.destino_id)) {
        eleccion.destino_id = numero(valor.destino_id)
    }
    if (numero(valor.router_id)) {
        eleccion.router_id = numero(valor.router_id)
    }
    if (textoONull(valor.interfaz_padre)) {
        eleccion.interfaz_padre = textoONull(valor.interfaz_padre)
    }
    if (textoONull(valor.nombre)) {
        eleccion.nombre = textoONull(valor.nombre)
    }
    const plan = valor.plan
    if (plan && typeof plan === 'object') {
        const p = plan as Record<string, unknown>
        eleccion.plan = {
            nombre: textoONull(p.nombre) ?? '',
            precio: textoONull(p.precio) ?? '',
            bajada_limitada_kbps: numero(p.bajada_limitada_kbps),
            subida_limitada_kbps: numero(p.subida_limitada_kbps),
        }
    }
    return eleccion
}

/**
 * Al retomar: lo recomendado de la lectura nueva y, encima, lo que la persona había elegido donde
 * siga valiendo (el elemento sigue en SmartOLT y sigue habiendo algo que decidir).
 */
export function combinarConBorrador(config: ConfiguracionSmartOlt, guardadas: ReadonlyArray<Record<string, unknown>>): Elecciones {
    const elecciones = eleccionesRecomendadas(config)
    for (const valor of guardadas) {
        const eleccion = eleccionDeBorrador(valor)
        if (!eleccion) {
            continue
        }
        const clave = claveDe(eleccion.tipo, eleccion.smartolt_id)
        if (clave in elecciones) {
            elecciones[clave] = eleccion
        }
    }
    return elecciones
}

export const PRECIO_VALIDO = /^\d{1,12}(\.\d{1,2})?$/

/** Lo que pide un dato tuyo y no lo tiene todavía (se omite si no lo decides). */
export function faltaDato(eleccion: ElementoTraer): 'router' | 'interfaz' | 'precio' | 'nombre' | 'destino' | null {
    if (eleccion.accion === 'omitir') {
        return null
    }
    if (eleccion.accion === 'ligar' && !eleccion.destino_id) {
        return 'destino'
    }
    if (eleccion.tipo === 'vlan' && (eleccion.accion === 'crear' || eleccion.accion === 'adoptar')) {
        if (!eleccion.router_id) {
            return 'router'
        }
        if (eleccion.accion === 'crear' && !eleccion.interfaz_padre?.trim()) {
            return 'interfaz'
        }
    }
    if (eleccion.tipo === 'plan_nuevo') {
        if (!eleccion.plan?.nombre?.trim()) {
            return 'nombre'
        }
        if (!eleccion.plan.precio || !PRECIO_VALIDO.test(eleccion.plan.precio)) {
            return 'precio'
        }
    }
    return null
}

/**
 * El cuerpo de simular y traer: una línea por elemento con algo que decidir. Lo que pide un dato
 * que no se dio (router de la VLAN, precio del plan) se manda como «omitir»: con lo recomendado no
 * se inventa nada y la simulación lo lista en «Te falta decidir».
 */
export function elementosParaTraer(config: ConfiguracionSmartOlt, elecciones: Elecciones): ElementoTraer[] {
    const lista: ElementoTraer[] = []
    for (const e of todosLosElementos(config)) {
        const eleccion = elecciones[claveDe(e.tipo, e.smartolt_id)]
        if (!eleccion || !esDecidible(e)) {
            continue
        }
        if (noAplica(e) || faltaDato(eleccion) !== null || eleccion.accion === 'omitir') {
            lista.push({ tipo: eleccion.tipo, smartolt_id: e.smartolt_id, accion: 'omitir' })
            continue
        }
        const limpio: ElementoTraer = { tipo: eleccion.tipo, smartolt_id: e.smartolt_id, accion: eleccion.accion }
        if (eleccion.accion === 'ligar') {
            limpio.destino_id = eleccion.destino_id
        }
        if (eleccion.tipo === 'vlan' && eleccion.accion !== 'ligar') {
            limpio.router_id = eleccion.router_id
            if (eleccion.accion === 'crear') {
                limpio.interfaz_padre = eleccion.interfaz_padre?.trim()
            }
        }
        if (eleccion.accion === 'crear' && eleccion.nombre?.trim()) {
            limpio.nombre = eleccion.nombre.trim()
        }
        if (eleccion.tipo === 'plan_nuevo' && eleccion.plan) {
            limpio.plan = {
                nombre: eleccion.plan.nombre.trim(),
                precio: eleccion.plan.precio,
                bajada_limitada_kbps: eleccion.plan.bajada_limitada_kbps ?? null,
                subida_limitada_kbps: eleccion.plan.subida_limitada_kbps ?? null,
            }
        }
        lista.push(limpio)
    }
    return lista
}

/** «Se crean 11 · se ligan 5 · se omiten 3» del pie de los pasos 2 y 3 (lo que se mandaría). */
export function conteoElecciones(elementos: readonly ElementoTraer[]): { crear: number, ligar: number, omitir: number } {
    return {
        crear: elementos.filter(e => e.accion === 'crear').length,
        ligar: elementos.filter(e => e.accion === 'ligar' || e.accion === 'adoptar').length,
        omitir: elementos.filter(e => e.accion === 'omitir').length,
    }
}

/** Etiqueta, icono y color del estado de un elemento («Ya en Argos / Nueva / Distinta»). */
export function estadoElemento(e: ElementoSmartOlt): { etiqueta: string, icono: string, color: 'success' | 'info' | 'warning' | 'neutral' } {
    switch (e.argos.estado) {
        case 'coincide': return { etiqueta: 'Ya en Argos', icono: 'i-lucide-check', color: 'success' }
        case 'solo_smartolt': return { etiqueta: e.cambio_desde_borrador === 'nuevo' ? 'Nuevo' : 'Nueva', icono: 'i-lucide-plus', color: 'info' }
        case 'distinto': return { etiqueta: 'Distinta', icono: 'i-lucide-refresh-ccw-dot', color: 'warning' }
        default: return { etiqueta: 'No aplica', icono: 'i-lucide-circle-slash', color: 'neutral' }
    }
}

export interface SegmentoBarra {
    clave: 'ya' | 'nuevas' | 'distintas' | 'no_aplica'
    pct: number
    etiqueta: string
}

/** La barra de colores de una categoría (ya en Argos, nuevo, distinto, no aplica). */
export function segmentosBarra(c: ResumenCategoriaSmartOlt): SegmentoBarra[] {
    const total = c.ya + c.nuevas + c.distintas + c.no_aplica
    if (total <= 0) {
        return []
    }
    const segmentos: SegmentoBarra[] = [
        { clave: 'ya', pct: (c.ya / total) * 100, etiqueta: `${c.ya} ya en Argos` },
        { clave: 'nuevas', pct: (c.nuevas / total) * 100, etiqueta: `${c.nuevas} nuevas` },
        { clave: 'distintas', pct: (c.distintas / total) * 100, etiqueta: `${c.distintas} distintas` },
        { clave: 'no_aplica', pct: (c.no_aplica / total) * 100, etiqueta: `${c.no_aplica} no aplican` },
    ]
    return segmentos.filter(s => s.pct > 0)
}

export type ClaseProblemaLectura = 'acceso' | 'limite' | 'red' | 'otro'

/** Hora de Guatemala (`10:00`) en que SmartOLT deja leer otra vez. */
export function horaReintento(segundos: number, ahora: Date = new Date()): string {
    return new Date(ahora.getTime() + segundos * 1000).toLocaleTimeString('es-GT', {
        timeZone: ZONA_HORARIA,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    })
}

function retryAfter(problema: Problem): number | null {
    const valor = (problema as Problem & { retry_after?: unknown }).retry_after
    return typeof valor === 'number' && valor > 0 ? valor : null
}

/**
 * Cómo se muestra un error al leer SmartOLT (paso 1): 403 (token), 429 (límite, con la hora en que
 * se puede leer otra vez) y red o SmartOLT caído. Nunca hay números ni comparaciones a medias.
 */
export function problemaLectura(problema: Problem, ahora: Date = new Date()): { clase: ClaseProblemaLectura, titulo: string, texto: string, hora: string | null } {
    if (problema.status === 403) {
        const deSmartOlt = codigoProblema(problema) === 'smartolt_acceso_negado'
        return {
            clase: 'acceso',
            titulo: 'No se pudo leer SmartOLT',
            texto: deSmartOlt
                ? `SmartOLT rechazó el token (403). ${problema.detail ? `${problema.detail}. ` : ''}No mostramos números ni comparaciones hasta poder leerla. No se cambió nada.`
                : `${problema.detail ?? 'No tienes permiso para leer esta cuenta.'} No se cambió nada.`,
            hora: null,
        }
    }
    if (problema.status === 429) {
        const espera = retryAfter(problema)
        const hora = espera !== null ? horaReintento(espera, ahora) : null
        return {
            clase: 'limite',
            titulo: 'SmartOLT pidió esperar',
            texto: hora
                ? `Esta cuenta ya usó sus llamadas de esta hora (1,000 por hora). Se puede leer otra vez a las ${hora}. Tu avance guardado no se pierde.`
                : `${problema.detail ?? 'Esta cuenta ya usó sus llamadas de esta hora (1,000 por hora).'} Tu avance guardado no se pierde.`,
            hora,
        }
    }
    if (problema.status === 0 || problema.status === 502 || problema.status === 503 || problema.status === 504) {
        return {
            clase: 'red',
            titulo: problema.status === 0 ? 'Sin conexión con Argos' : 'SmartOLT no respondió',
            texto: `${problema.detail ?? problema.title}. No mostramos números ni comparaciones hasta poder leerla. No se cambió nada.`,
            hora: null,
        }
    }
    return { clase: 'otro', titulo: problema.title, texto: problema.detail ?? 'No se pudo leer la configuración. No se cambió nada.', hora: null }
}

export function esCambioDesdeLectura(problema: Problem | null): boolean {
    return problema !== null && problema.status === 409 && codigoProblema(problema) === 'smartolt_cambio'
}

type LineaSimulada = SimulacionTraida['se_crea'][number]

const NOMBRE_TIPO: Record<TipoTraida, [string, string]> = {
    olt: ['OLT', 'OLT'],
    puerto_pon: ['puerto PON', 'puertos PON'],
    vlan: ['VLAN', 'VLAN'],
    zona: ['zona', 'zonas'],
    plan_perfil: ['plan con su perfil', 'planes con sus perfiles'],
    plan_nuevo: ['plan nuevo', 'planes nuevos'],
}

export function nombreTipo(tipo: TipoTraida, n: number): string {
    return NOMBRE_TIPO[tipo][n === 1 ? 0 : 1]
}

export interface GrupoResumen {
    clave: string
    tipo: TipoTraida
    titulo: string
    detalle: string
}

/**
 * Las líneas de una columna del resumen («Se crea», «Se liga», «Se omite»): una por elemento cuando
 * son pocas y, si hay más de dos del mismo tipo, una sola («8 puertos PON» con sus nombres).
 */
export function agruparLineas(lineas: readonly LineaSimulada[]): GrupoResumen[] {
    const porTipo = new Map<TipoTraida, LineaSimulada[]>()
    for (const l of lineas) {
        porTipo.set(l.tipo, [...(porTipo.get(l.tipo) ?? []), l])
    }
    const grupos: GrupoResumen[] = []
    for (const [tipo, delTipo] of porTipo) {
        if (delTipo.length > 2) {
            grupos.push({
                clave: `${tipo}:grupo`,
                tipo,
                titulo: `${delTipo.length} ${nombreTipo(tipo, delTipo.length)}`,
                detalle: delTipo.map(l => l.nombre).join(' · '),
            })
            continue
        }
        for (const l of delTipo) {
            grupos.push({
                clave: `${tipo}:${l.smartolt_id}`,
                tipo,
                titulo: l.destino?.nombre ? `${l.nombre} → ${l.destino.nombre}` : l.nombre,
                detalle: l.motivo,
            })
        }
    }
    return grupos
}

/** Avance de una traída en curso: «12 de 20». */
export function avanceTraida(t: Pick<TraidaSmartOlt, 'totales'>): { hechos: number, total: number, pct: number } {
    const { pendiente, hecho, fallido } = t.totales
    const elegidos = pendiente + hecho + fallido
    const hechos = hecho + fallido
    return { hechos, total: elegidos, pct: elegidos > 0 ? Math.round((hechos / elegidos) * 100) : 0 }
}

/** El primer elemento pendiente de una traída en curso, para «creando los puertos de OLT-SUR-04». */
export function textoAvance(t: TraidaSmartOlt): string {
    const pendiente = t.pendiente[0]
    if (!pendiente) {
        return 'terminando'
    }
    const verbo = pendiente.accion === 'crear' ? 'creando' : pendiente.accion === 'omitir' ? 'omitiendo' : 'ligando'
    return `${verbo} ${pendiente.nombre ?? pendiente.smartolt_id}`
}

/** Un fallo que se arregla con otro nombre (409 de nombre repetido). */
export function fallaPorNombre(f: TraidaSmartOlt['fallido'][number]): boolean {
    if (f.accion !== 'crear') {
        return false
    }
    const codigo = f.problema ? codigoProblema(f.problema) : null
    return (f.problema?.status === 409 && codigo !== 'traida_en_curso') || (f.causa ?? '').includes('nombre')
}

/** «Hoy 09:12», «ayer 17:40» o la fecha, en hora de Guatemala. */
export function cuandoFue(valor: string, ahora: Date = new Date()): string {
    const fecha = new Date(valor)
    const dia = (d: Date) => d.toLocaleDateString('es-GT', { timeZone: ZONA_HORARIA })
    const hora = formatearHora(valor)
    if (dia(fecha) === dia(ahora)) {
        return `hoy ${hora}`
    }
    const ayer = new Date(ahora.getTime() - 24 * 3600 * 1000)
    if (dia(fecha) === dia(ayer)) {
        return `ayer ${hora}`
    }
    return `${formatearFechaCorta(valor, ahora)} ${hora}`
}

export function conMayuscula(texto: string): string {
    return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/** Kbps a Mbps legible: `102,400` → `100`, `104,960` → `102.5`. */
export function mbps(kbps: number): string {
    const valor = kbps / 1024
    return Number.isInteger(valor) ? String(valor) : valor.toFixed(1)
}

const CLAVE_ESTADO: Record<ElementoSmartOlt['argos']['estado'], 'ya' | 'nuevas' | 'distintas' | 'no_aplica'> = {
    coincide: 'ya',
    solo_smartolt: 'nuevas',
    distinto: 'distintas',
    no_aplica: 'no_aplica',
}

function listaDe(tipo: TipoLectura): (typeof CATEGORIAS)[number]['lista'] {
    return CATEGORIAS.find(c => c.tipo === tipo)!.lista
}

/**
 * «Omitir siempre» sin leer SmartOLT otra vez: la huella no cuenta los ocultos (A6, PR #370), así que la
 * lectura que ya se tiene sigue valiendo. El elemento pasa a `ocultos` y su categoría lo cuenta aparte.
 * La frase de la categoría («2 nuevas, …») es de la API y se queda como estaba hasta la próxima lectura.
 */
export function ocultarEnLectura(config: ConfiguracionSmartOlt, e: ElementoSmartOlt, omitido: ConfiguracionSmartOlt['ocultos'][number]): ConfiguracionSmartOlt {
    const lista = listaDe(e.tipo)
    const cat = config.categorias[e.tipo]
    const clave = CLAVE_ESTADO[e.argos.estado]
    return {
        ...config,
        [lista]: config[lista].filter(x => x.smartolt_id !== e.smartolt_id),
        ocultos: [...config.ocultos.filter(o => !(o.tipo === e.tipo && o.smartolt_id === e.smartolt_id)), omitido],
        categorias: { ...config.categorias, [e.tipo]: { ...cat, total: Math.max(0, cat.total - 1), [clave]: Math.max(0, cat[clave] - 1), ocultos: cat.ocultos + 1 } },
    }
}

/** «Volver a sugerir» sin leer otra vez: el elemento vuelve con su `recomendado` (no depende de los ocultos). */
export function devolverALectura(config: ConfiguracionSmartOlt, e: ElementoSmartOlt): ConfiguracionSmartOlt {
    const lista = listaDe(e.tipo)
    const cat = config.categorias[e.tipo]
    const clave = CLAVE_ESTADO[e.argos.estado]
    return {
        ...config,
        [lista]: [...config[lista].filter(x => x.smartolt_id !== e.smartolt_id), e],
        ocultos: config.ocultos.filter(o => !(o.tipo === e.tipo && o.smartolt_id === e.smartolt_id)),
        categorias: { ...config.categorias, [e.tipo]: { ...cat, total: cat.total + 1, [clave]: cat[clave] + 1, ocultos: Math.max(0, cat.ocultos - 1) } },
    }
}
