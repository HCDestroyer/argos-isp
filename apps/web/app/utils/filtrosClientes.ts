import type { LocationQuery } from 'vue-router'

/**
 * Filtros de `/clientes` y su forma en la URL (búsqueda avanzada, aprobada por el PM el 16 dic).
 * La URL usa nombres cortos (`?estado=suspendido&deuda=1&zona=1&zona=3`) para poder compartir el
 * enlace y que «Atrás» vuelva a la misma búsqueda; a la API se mandan los parámetros del contrato
 * (`estados_servicio`, `con_deuda_vencida`…). Todos los criterios se cumplen a la vez (Y); dentro de
 * uno de varios valores, cada valor vale como «o».
 */

export type TipoServicioFiltro = NonNullable<FiltrosClientes['tipos_servicio']>[number]
export type MetodoPagoFiltro = NonNullable<FiltrosClientes['metodos_pago']>[number]
export type LugarDireccion = NonNullable<FiltrosClientes['direccion_en']>

export interface EstadoFiltrosClientes {
    q: string
    /** Dirección o referencia contiene (sin tildes, por partes). */
    direccion: string
    /** Dónde busca la dirección; `ambas` es lo de fábrica y no va en la URL. */
    direccionEn: LugarDireccion
    zonas: number[]
    routerId: number | null
    estados: EstadoServicio[]
    tipos: TipoServicioFiltro[]
    planId: number | null
    altaDesde: string
    altaHasta: string
    /** Saldo pendiente en quetzales, como texto (`300` o `300.50`); vacío = sin límite. */
    saldoMin: string
    saldoMax: string
    /** Antigüedad de la deuda vencida más vieja, en días. */
    deudaDiasMin: number | null
    deudaDiasMax: number | null
    conDeuda: boolean
    /** Sin ninguna factura vencida (`con_deuda_vencida=false`): la pestaña «Al día». */
    alDia: boolean
    /** Promesa activa: `true` con, `false` sin, `null` da igual. */
    promesa: boolean | null
    /** «Paga con»: el método que más usó en los últimos 12 meses. */
    metodos: MetodoPagoFiltro[]
    correo: boolean | null
    telefono: boolean | null
    clienteDesde: string
    clienteHasta: string
    /** Dato propio del cliente (clave del campo personalizado) y, opcional, su valor. */
    campo: string
    campoValor: string
    /** NIT/CUI marcado inválido al migrar a la localización fiscal (A1). */
    nitInvalido: boolean
    /** Grupos con el mismo DPI o NIT (respuesta 4 del PM, 3 dic 2026); la API solo lee, nunca une. */
    posiblesDuplicados: boolean
    /** Clientes con servicios en estas empresas (dentro de las que puede ver). */
    empresas: number[]
}

export const FILTROS_CLIENTES_VACIOS: Readonly<EstadoFiltrosClientes> = Object.freeze({
    q: '',
    direccion: '',
    direccionEn: 'ambas',
    zonas: [],
    routerId: null,
    estados: [],
    tipos: [],
    planId: null,
    altaDesde: '',
    altaHasta: '',
    saldoMin: '',
    saldoMax: '',
    deudaDiasMin: null,
    deudaDiasMax: null,
    conDeuda: false,
    alDia: false,
    promesa: null,
    metodos: [],
    correo: null,
    telefono: null,
    clienteDesde: '',
    clienteHasta: '',
    campo: '',
    campoValor: '',
    nitInvalido: false,
    posiblesDuplicados: false,
    empresas: [],
})

/** Copia sin compartir los arreglos (los filtros vacíos están congelados). */
export function filtrosClientesVacios(): EstadoFiltrosClientes {
    return clonarFiltrosClientes(FILTROS_CLIENTES_VACIOS)
}

export function clonarFiltrosClientes(filtros: Readonly<EstadoFiltrosClientes>): EstadoFiltrosClientes {
    return {
        ...filtros,
        zonas: [...filtros.zonas],
        estados: [...filtros.estados],
        tipos: [...filtros.tipos],
        metodos: [...filtros.metodos],
        empresas: [...filtros.empresas],
    }
}

/**
 * Pestañas de la lista (Todos, Al día, Con deuda, Suspendidos) y el atajo «Con promesa». Son
 * excluyentes entre sí y solo tocan estado, deuda y promesa.
 */
export type AccesoRapidoClientes = 'todos' | 'al_dia' | 'deuda' | 'cortados' | 'promesa'

export const TIPOS_SERVICIO_FILTRO: { tipo: TipoServicioFiltro, etiqueta: string }[] = [
    { tipo: 'internet', etiqueta: 'Internet' },
    { tipo: 'cable', etiqueta: 'Cable' },
    { tipo: 'iptv', etiqueta: 'IPTV' },
    { tipo: 'mixto', etiqueta: 'Mixto' },
]

/** «Paga con» (recomendación 4 del PM): los métodos del contrato con su nombre corto. */
export const METODOS_PAGO_FILTRO: { metodo: MetodoPagoFiltro, etiqueta: string }[] = [
    { metodo: 'caja', etiqueta: 'Efectivo' },
    { metodo: 'deposito', etiqueta: 'Depósito' },
    { metodo: 'transferencia', etiqueta: 'Transferencia' },
    { metodo: 'debito', etiqueta: 'Tarjeta' },
    { metodo: 'pasarela', etiqueta: 'En línea' },
    { metodo: 'ach', etiqueta: 'ACH' },
    { metodo: 'remesa', etiqueta: 'Remesa' },
    { metodo: 'agente', etiqueta: 'Agente bancario' },
]

/** Antigüedad de la deuda vencida en tramos (tablero `Busqueda1216Avanzada`). */
export const TRAMOS_DEUDA: { clave: string, etiqueta: string, min: number, max: number | null }[] = [
    { clave: '1-30', etiqueta: '1–30 días', min: 1, max: 30 },
    { clave: '31-60', etiqueta: '31–60', min: 31, max: 60 },
    { clave: '61-90', etiqueta: '61–90', min: 61, max: 90 },
    { clave: '90+', etiqueta: 'Más de 90', min: 91, max: null },
]

/** Tramos que caben en el rango puesto (para marcarlos en el panel). */
export function tramosDeudaElegidos(filtros: Pick<EstadoFiltrosClientes, 'deudaDiasMin' | 'deudaDiasMax'>): string[] {
    if (filtros.deudaDiasMin === null && filtros.deudaDiasMax === null) {
        return []
    }
    const min = filtros.deudaDiasMin ?? 0
    const max = filtros.deudaDiasMax ?? Number.POSITIVE_INFINITY
    return TRAMOS_DEUDA.filter(t => t.min >= min && (t.max ?? Number.POSITIVE_INFINITY) <= max).map(t => t.clave)
}

/** Rango de días que cubre un conjunto de tramos (de punta a punta; sin tramos, sin límite). */
export function rangoDeTramos(claves: readonly string[]): { min: number | null, max: number | null } {
    const elegidos = TRAMOS_DEUDA.filter(t => claves.includes(t.clave))
    if (!elegidos.length) {
        return { min: null, max: null }
    }
    const ultimo = elegidos.at(-1)
    return { min: elegidos[0]?.min ?? null, max: ultimo?.max ?? null }
}

function textos(valor: LocationQuery[string] | undefined): string[] {
    const lista = Array.isArray(valor) ? valor : [valor]
    return lista.filter((v): v is string => typeof v === 'string')
}

function texto(valor: LocationQuery[string] | undefined): string {
    return textos(valor)[0] ?? ''
}

function idDeTexto(crudo: string): number | null {
    if (!/^\d+$/.test(crudo)) {
        return null
    }
    const id = Number(crudo)
    return id > 0 ? id : null
}

function idPositivo(valor: LocationQuery[string] | undefined): number | null {
    return idDeTexto(texto(valor))
}

function ids(valor: LocationQuery[string] | undefined): number[] {
    return [...new Set(textos(valor).map(idDeTexto).filter((id): id is number => id !== null))]
}

function bandera(valor: LocationQuery[string] | undefined): boolean {
    const crudo = texto(valor)
    return crudo === '1' || crudo === 'true'
}

/** `1`/`true` → sí, `0`/`false` → no, otra cosa → da igual. */
function triEstado(valor: LocationQuery[string] | undefined): boolean | null {
    const crudo = texto(valor)
    if (crudo === '1' || crudo === 'true') {
        return true
    }
    return crudo === '0' || crudo === 'false' ? false : null
}

function fecha(valor: LocationQuery[string] | undefined): string {
    const crudo = texto(valor)
    return /^\d{4}-\d{2}-\d{2}$/.test(crudo) ? crudo : ''
}

function monto(valor: LocationQuery[string] | undefined): string {
    const crudo = texto(valor).trim()
    return /^\d{1,12}(\.\d{1,2})?$/.test(crudo) ? crudo : ''
}

function dias(valor: LocationQuery[string] | undefined): number | null {
    const crudo = texto(valor)
    if (!/^\d{1,5}$/.test(crudo)) {
        return null
    }
    const n = Number(crudo)
    return n <= 36500 ? n : null
}

function deLista<T extends string>(valores: string[], permitidos: readonly T[]): T[] {
    return [...new Set(valores.filter((v): v is T => (permitidos as readonly string[]).includes(v)))]
}

const ESTADOS: readonly EstadoServicio[] = ['pendiente_instalacion', 'activo', 'limitado', 'suspendido', 'retirado']
const TIPOS: readonly TipoServicioFiltro[] = TIPOS_SERVICIO_FILTRO.map(t => t.tipo)
const METODOS: readonly MetodoPagoFiltro[] = METODOS_PAGO_FILTRO.map(m => m.metodo)
const LUGARES: readonly LugarDireccion[] = ['cliente', 'servicio', 'ambas']

/** Lee los filtros de la URL; lo que no se entiende se ignora (enlace viejo o editado a mano). */
export function leerFiltrosClientes(query: LocationQuery): EstadoFiltrosClientes {
    const lugar = texto(query.dir_en)
    const campo = texto(query.dato).trim()
    return {
        q: texto(query.q),
        direccion: texto(query.dir),
        direccionEn: (LUGARES as readonly string[]).includes(lugar) ? (lugar as LugarDireccion) : 'ambas',
        zonas: ids(query.zona),
        routerId: idPositivo(query.router),
        estados: deLista(textos(query.estado), ESTADOS),
        tipos: deLista(textos(query.tipo), TIPOS),
        planId: idPositivo(query.plan),
        altaDesde: fecha(query.alta_desde),
        altaHasta: fecha(query.alta_hasta),
        saldoMin: monto(query.saldo_min),
        saldoMax: monto(query.saldo_max),
        deudaDiasMin: dias(query.deuda_min),
        deudaDiasMax: dias(query.deuda_max),
        conDeuda: bandera(query.deuda) && !bandera(query.al_dia),
        alDia: bandera(query.al_dia),
        promesa: triEstado(query.promesa),
        metodos: deLista(textos(query.paga), METODOS),
        correo: triEstado(query.correo),
        telefono: triEstado(query.tel),
        clienteDesde: fecha(query.desde),
        clienteHasta: fecha(query.hasta),
        campo: /^[a-z0-9_]{1,60}$/.test(campo) ? campo : '',
        campoValor: /^[a-z0-9_]{1,60}$/.test(campo) ? texto(query.dato_valor) : '',
        nitInvalido: bandera(query.nit_invalido),
        posiblesDuplicados: bandera(query.duplicados),
        empresas: ids(query.empresa),
    }
}

/** Query de la URL: solo los filtros puestos, para que "sin filtros" sea `/clientes` a secas. */
export function queryFiltrosClientes(filtros: EstadoFiltrosClientes): Record<string, string | string[]> {
    const query: Record<string, string | string[]> = {}
    const poner = (clave: string, valor: string | null | undefined) => {
        if (valor) {
            query[clave] = valor
        }
    }
    const lista = (clave: string, valores: readonly (string | number)[]) => {
        if (valores.length) {
            query[clave] = valores.map(String)
        }
    }
    const tri = (clave: string, valor: boolean | null) => {
        if (valor !== null) {
            query[clave] = valor ? '1' : '0'
        }
    }
    poner('q', filtros.q.trim())
    const direccion = filtros.direccion.trim()
    poner('dir', direccion)
    if (direccion && filtros.direccionEn !== 'ambas') {
        query.dir_en = filtros.direccionEn
    }
    lista('zona', filtros.zonas)
    poner('router', filtros.routerId ? String(filtros.routerId) : null)
    lista('estado', filtros.estados)
    lista('tipo', filtros.tipos)
    poner('plan', filtros.planId ? String(filtros.planId) : null)
    poner('alta_desde', filtros.altaDesde)
    poner('alta_hasta', filtros.altaHasta)
    poner('saldo_min', filtros.saldoMin.trim())
    poner('saldo_max', filtros.saldoMax.trim())
    poner('deuda_min', filtros.deudaDiasMin === null ? null : String(filtros.deudaDiasMin))
    poner('deuda_max', filtros.deudaDiasMax === null ? null : String(filtros.deudaDiasMax))
    if (filtros.conDeuda) {
        query.deuda = '1'
    }
    if (filtros.alDia) {
        query.al_dia = '1'
    }
    tri('promesa', filtros.promesa)
    lista('paga', filtros.metodos)
    tri('correo', filtros.correo)
    tri('tel', filtros.telefono)
    poner('desde', filtros.clienteDesde)
    poner('hasta', filtros.clienteHasta)
    if (filtros.campo) {
        query.dato = filtros.campo
        poner('dato_valor', filtros.campoValor.trim())
    }
    if (filtros.nitInvalido) {
        query.nit_invalido = '1'
    }
    if (filtros.posiblesDuplicados) {
        query.duplicados = '1'
    }
    lista('empresa', filtros.empresas)
    return query
}

/**
 * Parámetros de `GET /clientes` (y de `/clientes/contar` y `/clientes/exportar`). Las banderas
 * apagadas no se mandan: `con_deuda_vencida=false` en la API significa "sin deuda", no "sin filtro".
 */
export function filtrosApiClientes(filtros: EstadoFiltrosClientes): FiltrosClientes {
    const r: FiltrosClientes = {}
    const q = filtros.q.trim()
    if (q) {
        r.q = q
    }
    const direccion = filtros.direccion.trim()
    if (direccion.length >= 2) {
        r.direccion = direccion
        if (filtros.direccionEn !== 'ambas') {
            r.direccion_en = filtros.direccionEn
        }
    }
    if (filtros.zonas.length) {
        r.zonas = [...filtros.zonas]
    }
    if (filtros.routerId) {
        r.router_id = filtros.routerId
    }
    if (filtros.estados.length) {
        r.estados_servicio = [...filtros.estados]
    }
    if (filtros.tipos.length) {
        r.tipos_servicio = [...filtros.tipos]
    }
    if (filtros.planId) {
        r.plan_id = filtros.planId
    }
    if (filtros.altaDesde) {
        r.servicio_alta_desde = filtros.altaDesde
    }
    if (filtros.altaHasta) {
        r.servicio_alta_hasta = filtros.altaHasta
    }
    if (filtros.saldoMin.trim()) {
        r.saldo_min = filtros.saldoMin.trim()
    }
    if (filtros.saldoMax.trim()) {
        r.saldo_max = filtros.saldoMax.trim()
    }
    if (filtros.deudaDiasMin !== null) {
        r.deuda_dias_min = filtros.deudaDiasMin
    }
    if (filtros.deudaDiasMax !== null) {
        r.deuda_dias_max = filtros.deudaDiasMax
    }
    if (filtros.conDeuda) {
        r.con_deuda_vencida = true
    }
    else if (filtros.alDia) {
        r.con_deuda_vencida = false
    }
    if (filtros.promesa !== null) {
        r.con_promesa_activa = filtros.promesa
    }
    if (filtros.metodos.length) {
        r.metodos_pago = [...filtros.metodos]
    }
    if (filtros.correo !== null) {
        r.con_correo = filtros.correo
    }
    if (filtros.telefono !== null) {
        r.con_telefono = filtros.telefono
    }
    if (filtros.clienteDesde) {
        r.cliente_desde = filtros.clienteDesde
    }
    if (filtros.clienteHasta) {
        r.cliente_hasta = filtros.clienteHasta
    }
    if (filtros.campo) {
        r.campo_personalizado = filtros.campo
        if (filtros.campoValor.trim()) {
            r.campo_valor = filtros.campoValor.trim()
        }
    }
    if (filtros.nitInvalido) {
        r.nit_cui_invalido = true
    }
    if (filtros.posiblesDuplicados) {
        r.posibles_duplicados = true
    }
    if (filtros.empresas.length) {
        r.empresa_id = [...filtros.empresas]
    }
    return r
}

function comoTexto(valor: unknown): string {
    if (typeof valor === 'string') {
        return valor
    }
    return typeof valor === 'number' && Number.isFinite(valor) ? String(valor) : ''
}

function comoLista(valor: unknown): string[] {
    if (Array.isArray(valor)) {
        return valor.map(comoTexto).filter(Boolean)
    }
    const uno = comoTexto(valor)
    return uno ? [uno] : []
}

function comoBool(valor: unknown): boolean | null {
    if (valor === true || valor === 'true' || valor === 1 || valor === '1') {
        return true
    }
    return valor === false || valor === 'false' || valor === 0 || valor === '0' ? false : null
}

/**
 * Criterios de una búsqueda guardada (los parámetros de la API, ya validados por `POST
 * /busquedas-guardadas`) de vuelta a los filtros de la pantalla. Pasa por la forma de la URL para
 * aplicar las mismas reglas: lo que no se entiende se descarta.
 */
export function filtrosDesdeCriterios(criterios: Record<string, unknown>): EstadoFiltrosClientes {
    const deuda = comoBool(criterios.con_deuda_vencida)
    const zonas = [...comoLista(criterios.zonas), ...comoLista(criterios.zona_id)]
    const estados = [...comoLista(criterios.estados_servicio), ...comoLista(criterios.estado_servicio)]
    const promesa = comoBool(criterios.con_promesa_activa)
    const correo = comoBool(criterios.con_correo)
    const telefono = comoBool(criterios.con_telefono)
    const query: LocationQuery = {
        q: comoTexto(criterios.q),
        dir: comoTexto(criterios.direccion),
        dir_en: comoTexto(criterios.direccion_en),
        zona: zonas,
        router: comoTexto(criterios.router_id),
        estado: estados,
        tipo: comoLista(criterios.tipos_servicio),
        plan: comoTexto(criterios.plan_id),
        alta_desde: comoTexto(criterios.servicio_alta_desde),
        alta_hasta: comoTexto(criterios.servicio_alta_hasta),
        saldo_min: comoTexto(criterios.saldo_min),
        saldo_max: comoTexto(criterios.saldo_max),
        deuda_min: comoTexto(criterios.deuda_dias_min),
        deuda_max: comoTexto(criterios.deuda_dias_max),
        deuda: deuda === true ? '1' : '',
        al_dia: deuda === false ? '1' : '',
        promesa: promesa === null ? '' : (promesa ? '1' : '0'),
        paga: comoLista(criterios.metodos_pago),
        correo: correo === null ? '' : (correo ? '1' : '0'),
        tel: telefono === null ? '' : (telefono ? '1' : '0'),
        desde: comoTexto(criterios.cliente_desde),
        hasta: comoTexto(criterios.cliente_hasta),
        dato: comoTexto(criterios.campo_personalizado),
        dato_valor: comoTexto(criterios.campo_valor),
        nit_invalido: comoBool(criterios.nit_cui_invalido) ? '1' : '',
        duplicados: comoBool(criterios.posibles_duplicados) ? '1' : '',
        empresa: comoLista(criterios.empresa_id),
    }
    return leerFiltrosClientes(query)
}

/** Nombres de las zonas, routers, planes, empresas y campos para escribir los chips. */
export interface NombresCriterios {
    zona: (id: number) => string
    router: (id: number) => string
    plan: (id: number) => string
    empresa: (id: number) => string
    campo: (clave: string) => string
}

/** Un criterio puesto: lo que dice su chip y cómo quitarlo. */
export interface CriterioCliente {
    clave: string
    etiqueta: string
    valor: string
    quitar: (filtros: EstadoFiltrosClientes) => void
}

function unirO(valores: string[]): string {
    if (valores.length <= 1) {
        return valores[0] ?? ''
    }
    return `${valores.slice(0, -1).join(', ')} o ${valores.at(-1)}`
}

function fechaCorta(valor: string): string {
    const [anio, mes, dia] = valor.split('-')
    return `${dia}/${mes}/${anio}`
}

function rango(desde: string, hasta: string, formato: (v: string) => string): string {
    if (desde && hasta) {
        return `${formato(desde)} a ${formato(hasta)}`
    }
    return desde ? `desde ${formato(desde)}` : `hasta ${formato(hasta)}`
}

function quetzales(valor: string): string {
    return formatearQuetzales(valor).replace(/\.00$/, '')
}

const ETIQUETA_LUGAR: Record<LugarDireccion, string> = { cliente: ' (cliente)', servicio: ' (servicio)', ambas: '' }

/**
 * Criterios puestos, en el orden del panel (Dónde, Servicio, Cuenta, Contacto y datos, Empresa).
 * La caja de búsqueda no es un criterio: se ve en su propia caja.
 */
export function criteriosClientes(filtros: EstadoFiltrosClientes, nombres: NombresCriterios): CriterioCliente[] {
    const lista: CriterioCliente[] = []
    const direccion = filtros.direccion.trim()
    if (direccion) {
        lista.push({ clave: 'direccion', etiqueta: 'Dirección', valor: `«${direccion}»${ETIQUETA_LUGAR[filtros.direccionEn]}`, quitar: (f) => {
            f.direccion = ''
            f.direccionEn = 'ambas'
        } })
    }
    if (filtros.zonas.length) {
        lista.push({ clave: 'zonas', etiqueta: 'Zona', valor: unirO(filtros.zonas.map(nombres.zona)), quitar: (f) => {
            f.zonas = []
        } })
    }
    if (filtros.routerId) {
        lista.push({ clave: 'router', etiqueta: 'Router', valor: nombres.router(filtros.routerId), quitar: (f) => {
            f.routerId = null
        } })
    }
    if (filtros.estados.length) {
        lista.push({ clave: 'estados', etiqueta: 'Estado', valor: unirO(filtros.estados.map(e => ESTADOS_SERVICIO[e].etiqueta)), quitar: (f) => {
            f.estados = []
        } })
    }
    if (filtros.tipos.length) {
        const etiquetas = filtros.tipos.map(t => TIPOS_SERVICIO_FILTRO.find(x => x.tipo === t)?.etiqueta ?? t)
        lista.push({ clave: 'tipos', etiqueta: 'Tipo', valor: unirO(etiquetas), quitar: (f) => {
            f.tipos = []
        } })
    }
    if (filtros.planId) {
        lista.push({ clave: 'plan', etiqueta: 'Plan', valor: nombres.plan(filtros.planId), quitar: (f) => {
            f.planId = null
        } })
    }
    if (filtros.altaDesde || filtros.altaHasta) {
        lista.push({ clave: 'alta', etiqueta: 'Alta del servicio', valor: rango(filtros.altaDesde, filtros.altaHasta, fechaCorta), quitar: (f) => {
            f.altaDesde = ''
            f.altaHasta = ''
        } })
    }
    const saldoMin = filtros.saldoMin.trim()
    const saldoMax = filtros.saldoMax.trim()
    if (saldoMin || saldoMax) {
        const valor = saldoMin && !saldoMax ? `≥ ${quetzales(saldoMin)}` : rango(saldoMin, saldoMax, quetzales)
        lista.push({ clave: 'saldo', etiqueta: 'Saldo', valor, quitar: (f) => {
            f.saldoMin = ''
            f.saldoMax = ''
        } })
    }
    if (filtros.deudaDiasMin !== null || filtros.deudaDiasMax !== null) {
        const { deudaDiasMin: min, deudaDiasMax: max } = filtros
        let valor: string
        if (min !== null && max === null) {
            valor = `+${Math.max(min - 1, 0)} días`
        }
        else if (min === null) {
            valor = `hasta ${max} días`
        }
        else {
            valor = `${min}–${max} días`
        }
        lista.push({ clave: 'deuda_dias', etiqueta: 'Deuda', valor, quitar: (f) => {
            f.deudaDiasMin = null
            f.deudaDiasMax = null
        } })
    }
    if (filtros.conDeuda || filtros.alDia) {
        lista.push({ clave: 'deuda', etiqueta: 'Deuda vencida', valor: filtros.conDeuda ? 'con deuda' : 'al día', quitar: (f) => {
            f.conDeuda = false
            f.alDia = false
        } })
    }
    if (filtros.promesa !== null) {
        lista.push({ clave: 'promesa', etiqueta: 'Promesa', valor: filtros.promesa ? 'con promesa' : 'sin promesa', quitar: (f) => {
            f.promesa = null
        } })
    }
    if (filtros.metodos.length) {
        const etiquetas = filtros.metodos.map(m => METODOS_PAGO_FILTRO.find(x => x.metodo === m)?.etiqueta ?? m)
        lista.push({ clave: 'metodos', etiqueta: 'Paga con', valor: unirO(etiquetas), quitar: (f) => {
            f.metodos = []
        } })
    }
    if (filtros.correo !== null) {
        lista.push({ clave: 'correo', etiqueta: 'Correo', valor: filtros.correo ? 'con correo' : 'sin correo', quitar: (f) => {
            f.correo = null
        } })
    }
    if (filtros.telefono !== null) {
        lista.push({ clave: 'telefono', etiqueta: 'Teléfono', valor: filtros.telefono ? 'con teléfono' : 'sin teléfono', quitar: (f) => {
            f.telefono = null
        } })
    }
    if (filtros.clienteDesde || filtros.clienteHasta) {
        lista.push({ clave: 'cliente_desde', etiqueta: 'Cliente', valor: rango(filtros.clienteDesde, filtros.clienteHasta, fechaCorta), quitar: (f) => {
            f.clienteDesde = ''
            f.clienteHasta = ''
        } })
    }
    if (filtros.campo) {
        const valor = filtros.campoValor.trim()
        lista.push({ clave: 'campo', etiqueta: nombres.campo(filtros.campo), valor: valor ? `«${valor}»` : 'lo tiene', quitar: (f) => {
            f.campo = ''
            f.campoValor = ''
        } })
    }
    if (filtros.nitInvalido) {
        lista.push({ clave: 'nit_invalido', etiqueta: 'NIT o CUI', valor: 'por corregir', quitar: (f) => {
            f.nitInvalido = false
        } })
    }
    if (filtros.posiblesDuplicados) {
        lista.push({ clave: 'duplicados', etiqueta: 'Duplicados', valor: 'mismo DPI o NIT', quitar: (f) => {
            f.posiblesDuplicados = false
        } })
    }
    if (filtros.empresas.length) {
        lista.push({ clave: 'empresas', etiqueta: 'Empresa', valor: unirO(filtros.empresas.map(nombres.empresa)), quitar: (f) => {
            f.empresas = []
        } })
    }
    return lista
}

/** Criterios puestos (la caja de búsqueda no cuenta: se ve en su propia caja). */
export function contarFiltrosClientes(filtros: EstadoFiltrosClientes): number {
    return criteriosClientes(filtros, NOMBRES_VACIOS).length
}

const NOMBRES_VACIOS: NombresCriterios = {
    zona: String,
    router: String,
    plan: String,
    empresa: String,
    campo: clave => clave,
}

export function hayFiltrosClientes(filtros: EstadoFiltrosClientes): boolean {
    return filtros.q.trim() !== '' || contarFiltrosClientes(filtros) > 0
}

/**
 * Pestaña que corresponde a los filtros, o `null` si hay otra combinación.
 * "Todos" es sin estado, deuda ni promesa (la búsqueda y los demás filtros se respetan).
 */
export function accesoRapidoClientes(filtros: EstadoFiltrosClientes): AccesoRapidoClientes | null {
    const marcas = [filtros.estados.length > 0, filtros.conDeuda, filtros.alDia, filtros.promesa !== null].filter(Boolean).length
    if (marcas === 0) {
        return 'todos'
    }
    if (marcas > 1) {
        return null
    }
    if (filtros.estados.length === 1 && filtros.estados[0] === 'suspendido') {
        return 'cortados'
    }
    if (filtros.conDeuda) {
        return 'deuda'
    }
    if (filtros.alDia) {
        return 'al_dia'
    }
    if (filtros.promesa === true) {
        return 'promesa'
    }
    return null
}

/** Aplica una pestaña: solo toca estado, deuda y promesa; el resto de criterios sigue igual. */
export function aplicarAccesoRapidoClientes(filtros: EstadoFiltrosClientes, acceso: AccesoRapidoClientes): EstadoFiltrosClientes {
    return {
        ...clonarFiltrosClientes(filtros),
        estados: acceso === 'cortados' ? ['suspendido'] : [],
        conDeuda: acceso === 'deuda',
        alDia: acceso === 'al_dia',
        promesa: acceso === 'promesa' ? true : null,
    }
}

/**
 * Por qué coincidió un cliente con la caja: partes del texto a resaltar. Sin tildes ni mayúsculas y
 * por palabras (como `palabrasDireccion` de la API: «5a calle» resalta «5ta. Calle»); los números
 * de factura resaltan sus dígitos.
 */
export function partesResaltadas(textoCompleto: string, busqueda: string): { texto: string, resaltado: boolean }[] {
    const limpio = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const palabras = [...new Set(limpio(busqueda)
        .replace(/(\d+)(ta|to|ra|ro|da|do|va|vo|na|no|ma|mo|a|o)\b\.?/g, '$1')
        .split(/[^a-z0-9]+/)
        .filter(Boolean))]
    if (!palabras.length || !textoCompleto) {
        return [{ texto: textoCompleto, resaltado: false }]
    }
    // Un carácter del original puede ser varios al normalizar (á → a + tilde): se mapea por posición.
    const base = [...textoCompleto].map(c => limpio(c))
    const plano = base.join('')
    const marcas = Array.from({ length: base.length }, () => false)
    const indice: number[] = []
    base.forEach((c, i) => {
        for (let k = 0; k < c.length; k++) {
            indice.push(i)
        }
    })
    for (const palabra of palabras) {
        let desde = plano.indexOf(palabra)
        while (desde !== -1) {
            // Una sola letra («sector b») solo cuenta como palabra suelta, no dentro de otra.
            const suelta = !/[a-z0-9]/.test(plano[desde - 1] ?? '') && !/[a-z0-9]/.test(plano[desde + palabra.length] ?? '')
            if (palabra.length > 1 || /\d/.test(palabra) || suelta) {
                for (let k = desde; k < desde + palabra.length; k++) {
                    const i = indice[k]
                    if (i !== undefined) {
                        marcas[i] = true
                    }
                }
            }
            desde = plano.indexOf(palabra, desde + palabra.length)
        }
    }
    const caracteres = [...textoCompleto]
    // Palabras seguidas se resaltan juntas («Aldea El Rosario»), con el espacio entre ellas.
    caracteres.forEach((c, i) => {
        if (/\s/.test(c) && marcas[i - 1] && marcas[i + 1]) {
            marcas[i] = true
        }
    })
    const partes: { texto: string, resaltado: boolean }[] = []
    caracteres.forEach((c, i) => {
        const resaltado = marcas[i] ?? false
        const ultima = partes.at(-1)
        if (ultima && ultima.resaltado === resaltado) {
            ultima.texto += c
        }
        else {
            partes.push({ texto: c, resaltado })
        }
    })
    return partes
}
