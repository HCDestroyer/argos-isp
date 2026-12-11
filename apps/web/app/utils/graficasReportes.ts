import Decimal from 'decimal.js'

/**
 * Gráficas de los reportes (tableros `GraficasCobranza`, `GraficasIngresos` y `GraficasConta`,
 * aprobados por el PM el 11 dic 2026): cada reporte lleva una o dos tarjetas arriba de su tabla de
 * siempre. Todo sale de las filas que el reporte ya devuelve; aquí se agrupan por mes, día, método
 * o canal y se arma la frase con lo importante. Montos con `decimal.js`; solo los píxeles son
 * `number`. Si el reporte no trae filas, no hay gráfica: la tarjeta dice «sin datos».
 */

export interface FilaGrupoAntiguedad {
    nombre: string
    tramos: TramoAntiguedad[]
    /** Ancho de la barra (% del grupo más grande): todos los grupos en la misma escala. */
    escala: number
    valor: string
}

interface TarjetaBase {
    id: string
    titulo: string
    subtitulo?: string
    leyenda?: ItemLeyenda[]
    escalaLeyenda?: EscalaColor
    tabla?: DatosTablaGrafica
    /** Texto a la derecha de la leyenda («Anulados: 3 pagos · Q 650 (en la tabla)»). */
    nota?: string
    /** Insignia bajo la gráfica («Ganancia Q 128,400.00», «Cuadra con el libro»). */
    insignia?: { texto: string, color: 'success' | 'error', icono: string }
}

export type TarjetaGrafica = TarjetaBase & (
    | {
        tipo: 'columnas'
        categorias: string[]
        categoriasLargas: string[]
        series: SerieGrafica[]
        apilada?: boolean
        negativa?: SerieGrafica
        etiquetas?: (string | null)[]
        extras?: SerieGrafica[]
        formato: FormatoGrafica
        alto: number
    }
    | {
        tipo: 'lineas'
        categorias: string[]
        categoriasLargas: string[]
        series: SerieGrafica[]
        formato: FormatoGrafica
        alto: number
        desdeCero: boolean
        area: boolean
    }
    | {
        tipo: 'barras'
        filas: { nombre: string, valor: string | number }[]
        formato: FormatoGrafica
        tinte: TinteGrafica
        anchoNombre: string
    }
    | {
        tipo: 'partes'
        partes: (TinteGrafica & { id: string, nombre: string, valor: string })[]
        formato: FormatoGrafica
        /** Filas con monto y parte bajo la barra (ingresos del mes). */
        detalle?: { nombre: string, valor: string, parte: string, tinte: TinteGrafica }[]
    }
    | {
        tipo: 'antiguedad'
        grupos: FilaGrupoAntiguedad[]
    }
    | {
        tipo: 'divergente'
        filas: { clave: string, nombre: string, valor: string }[]
    }
    | {
        /** Balance: activo frente a pasivo + capital, dos barras de partes que miden lo mismo. */
        tipo: 'balance'
        filas: { nombre: string, total: string, partes: (TinteGrafica & { id: string, nombre: string, valor: string })[] }[]
    }
)

export interface GraficasReporte {
    /** Clases de la rejilla de tarjetas (una o dos columnas en escritorio). */
    rejilla: string
    tarjetas: TarjetaGrafica[]
}

/* ---------------------------------------------------------------- utilidades */

const CERO = new Decimal(0)
const UNA = 'grid gap-2.5'

function d(valor: string | number | null | undefined): Decimal {
    return aDecimal(valor) ?? CERO
}

function q(valor: Decimal | string): string {
    return formatearQuetzales(valor instanceof Decimal ? valor.toFixed(2) : valor)
}

function miles(n: number | Decimal): string {
    return (n instanceof Decimal ? n.toNumber() : n).toLocaleString('es-GT')
}

/** Parte entera redondeada (`null` sin total: nunca un 0 % inventado). */
function pct(parte: Decimal, total: Decimal): number | null {
    return total.gt(0) ? parte.div(total).times(100).round().toNumber() : null
}

/** `2026-11` → `noviembre`; `2026-11-05` → `5 nov`. */
function mesNombre(periodo: string): string {
    return etiquetaPeriodo(periodo.slice(0, 7)).split(' ')[0] ?? periodo
}

function mayuscula(texto: string): string {
    return texto.charAt(0).toUpperCase() + texto.slice(1)
}

const DIA_LARGO = new Intl.DateTimeFormat('es-GT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const DIA_SEMANA = new Intl.DateTimeFormat('es-GT', { weekday: 'long', day: 'numeric', timeZone: 'UTC' })

/** `2026-12-05` → `viernes 5 de diciembre`. */
export function fechaLarga(fecha: string): string {
    return DIA_LARGO.format(new Date(`${fecha}T12:00:00Z`))
}

/** `2026-12-05` → `viernes 5`. */
function diaSemana(fecha: string): string {
    return DIA_SEMANA.format(new Date(`${fecha}T12:00:00Z`)).replace(',', '')
}

/** Etiqueta corta y larga de un periodo `AAAA-MM` o una fecha `AAAA-MM-DD`. */
function etiquetas(periodo: string): { corta: string, larga: string } {
    if (periodo.length === 10) {
        return { corta: String(Number(periodo.slice(8, 10))), larga: fechaLarga(periodo) }
    }
    return { corta: mesCorto(periodo), larga: etiquetaPeriodo(periodo) }
}

/** Días de `desde` a `hasta` (los dos incluidos), como `AAAA-MM-DD`. */
function dias(desde: string, hasta: string): string[] {
    const salida: string[] = []
    const fin = new Date(`${hasta}T00:00:00Z`).getTime()
    for (let t = new Date(`${desde}T00:00:00Z`).getTime(); t <= fin && salida.length < 400; t += 86_400_000) {
        salida.push(new Date(t).toISOString().slice(0, 10))
    }
    return salida
}

function etiquetaMetodo(metodo: string): string {
    return Object.hasOwn(ETIQUETAS_METODO, metodo) ? ETIQUETAS_METODO[metodo as keyof typeof ETIQUETAS_METODO] : metodo
}

function etiquetaCanal(canal: string): string {
    return Object.hasOwn(CANALES_PROMESA, canal) ? CANALES_PROMESA[canal as keyof typeof CANALES_PROMESA] : canal
}

/** Suma por clave de agrupación, en el orden en que aparecen las claves ordenadas. */
function sumar<F>(filas: readonly F[], clave: (f: F) => string, valor: (f: F) => string | number | null | undefined): Map<string, Decimal> {
    const mapa = new Map<string, Decimal>()
    for (const f of filas) {
        const k = clave(f)
        mapa.set(k, (mapa.get(k) ?? CERO).plus(d(valor(f))))
    }
    return mapa
}

function periodosOrdenados<F>(filas: readonly F[], clave: (f: F) => string): string[] {
    return [...new Set(filas.map(clave))].sort()
}

/**
 * Series apiladas por una dimensión (método, caja, categoría): una serie por valor de la
 * dimensión, de la de mayor total a la menor, y más de 5 juntas en «Otros».
 */
function seriesPorDimension<F>(filas: readonly F[], periodos: string[], periodo: (f: F) => string, dimension: (f: F) => string, nombre: (k: string) => string, valor: (f: F) => string | number): SerieGrafica[] {
    const totales = sumar(filas, dimension, valor)
    const claves = [...totales.keys()].sort((a, b) => totales.get(b)!.comparedTo(totales.get(a)!))
    const series = claves.map((k, i): SerieGrafica => {
        const porPeriodo = sumar(filas.filter(f => dimension(f) === k), periodo, valor)
        return { id: k, nombre: nombre(k), ranura: i, valores: periodos.map(p => (porPeriodo.get(p) ?? CERO).toFixed(2)) }
    })
    return agruparOtros(series)
}

/** Crecimiento promedio por periodo entre el primero y el último (compuesto), en %. */
function crecimientoPromedio(valores: Decimal[]): number | null {
    const primero = valores.find(v => v.gt(0))
    const ultimo = valores.at(-1)
    const n = primero ? valores.length - valores.indexOf(primero) - 1 : 0
    if (!primero || !ultimo || ultimo.lte(0) || n < 1) {
        return null
    }
    return ultimo.div(primero).pow(new Decimal(1).div(n)).minus(1).times(100).toDecimalPlaces(1).toNumber()
}

const LEYENDA_ANTIGUEDAD: ItemLeyenda[] = [
    { nombre: 'Por vencer', ranura: 0 },
    { nombre: '0–30 d', ranura: 1 },
    { nombre: '31–60 d', ranura: 2 },
    { nombre: '61–90 d', ranura: 3 },
    { nombre: '+90 d', ranura: 4 },
]

type Filas<C extends ClaveReporte> = RespuestaReporte<C>['filas']

/* ---------------------------------------------------------------- cobranza */

function facturadoCobrado(filas: Filas<'facturado-vs-cobrado'>): GraficasReporte | null {
    const periodos = periodosOrdenados(filas, f => f.periodo)
    if (!periodos.length) {
        return null
    }
    const facturado = sumar(filas, f => f.periodo, f => f.facturado)
    const cobrado = sumar(filas, f => f.periodo, f => f.cobrado)
    const pendiente = sumar(filas, f => f.periodo, f => f.pendiente)
    const valor = (m: Map<string, Decimal>, p: string) => m.get(p) ?? CERO
    const porcentajes = periodos.map(p => pct(valor(cobrado, p), valor(facturado, p)))
    const { categorias, largas } = { categorias: periodos.map(p => etiquetas(p).corta), largas: periodos.map(p => etiquetas(p).larga) }
    const ultimo = periodos.at(-1)!
    const pctUltimo = porcentajes.at(-1)
    const titulo = pctUltimo === null || pctUltimo === undefined
        ? `Sin facturación en ${mesNombre(ultimo)}`
        : `En ${mesNombre(ultimo)} va cobrado el ${pctUltimo} % de lo facturado${valor(pendiente, ultimo).gt(0) ? `; faltan ${q(valor(pendiente, ultimo))}` : ''}`
    const anteriores = porcentajes.slice(0, -1).filter((p): p is number => p !== null)
    const tituloPct = anteriores.length
        ? (Math.min(...anteriores) === Math.max(...anteriores)
                ? `Hasta ${mesNombre(periodos.at(-2)!)} se cobra el ${anteriores[0]} % de cada mes`
                : `Hasta ${mesNombre(periodos.at(-2)!)} se cobra entre el ${Math.min(...anteriores)} % y el ${Math.max(...anteriores)} % de cada mes`)
        : '% cobrado de lo facturado'
    const series: SerieGrafica[] = [
        { id: 'facturado', nombre: 'Facturado', valores: periodos.map(p => valor(facturado, p).toFixed(2)) },
        { id: 'cobrado', nombre: 'Cobrado', valores: periodos.map(p => valor(cobrado, p).toFixed(2)) },
    ]
    const serPct: SerieGrafica = { id: 'cobrado_pct', nombre: '% cobrado', ranura: 1, formato: 'porcentaje', valores: porcentajes }
    return {
        rejilla: UNA,
        tarjetas: [
            {
                id: 'fvc', tipo: 'columnas', titulo, subtitulo: 'Facturado y cobrado por mes de factura',
                leyenda: series, tabla: { encabezado: 'Mes', categorias: largas, series: [...series, serPct] },
                categorias, categoriasLargas: largas, series, formato: 'quetzales', alto: 190,
                extras: [{ id: 'pendiente', nombre: 'Pendiente', valores: periodos.map(p => valor(pendiente, p).toFixed(2)) }, serPct],
            },
            {
                id: 'fvc-pct', tipo: 'lineas', titulo: tituloPct, subtitulo: '% cobrado de lo facturado · gráfica aparte: un solo eje por gráfica',
                categorias, categoriasLargas: largas, series: [serPct], formato: 'porcentaje', alto: 96, desdeCero: false, area: false,
            },
        ],
    }
}

function cobranzaDiaria(filas: Filas<'cobranza-diaria'>, filtros: Record<string, unknown>): GraficasReporte | null {
    const fechas = periodosOrdenados(filas, f => f.fecha)
    if (!fechas.length) {
        return null
    }
    const desde = typeof filtros.desde === 'string' ? filtros.desde : fechas[0]!
    const hasta = typeof filtros.hasta === 'string' ? filtros.hasta : fechas.at(-1)!
    const rango = desde <= hasta && dias(desde, hasta).length <= 62 ? dias(desde, hasta) : fechas
    const series = seriesPorDimension(filas, rango, f => f.fecha, f => f.metodo, etiquetaMetodo, f => f.monto)
    const totales = sumar(filas, f => f.fecha, f => f.monto)
    const pagos = sumar(filas, f => f.fecha, f => f.pagos)
    const mejor = [...totales.entries()].sort((a, b) => b[1].comparedTo(a[1]))[0]!
    const sinCobro = rango.find(f => f <= fechas.at(-1)! && f >= fechas[0]! && (totales.get(f) ?? CERO).isZero())
    const titulo = `El ${diaSemana(mejor[0])} fue el mejor día: ${q(mejor[1])}${sinCobro ? `; el ${diaSemana(sinCobro)} no hubo cobros` : ''}`
    const anulados = filas.reduce((s, f) => s + f.anulados, 0)
    const montoAnulado = filas.reduce((s, f) => s.plus(d(f.monto_anulado)), CERO)
    const categorias = rango.map(f => etiquetas(f).corta)
    const largas = rango.map(f => etiquetas(f).larga)
    return {
        rejilla: UNA,
        tarjetas: [{
            id: 'dia', tipo: 'columnas', titulo, subtitulo: 'Cobrado por día y método de pago',
            leyenda: series, tabla: { encabezado: 'Día', categorias: largas, series, total: true },
            nota: anulados ? `Anulados: ${miles(anulados)} ${anulados === 1 ? 'pago' : 'pagos'} · ${q(montoAnulado)} (en la tabla)` : undefined,
            categorias, categoriasLargas: largas, series, apilada: true, formato: 'quetzales', alto: 230,
            extras: [{ id: 'pagos', nombre: 'Pagos', formato: 'entero', valores: rango.map(f => (pagos.get(f) ?? CERO).toNumber()) }],
        }],
    }
}

function promesas(filas: Filas<'promesas'>): GraficasReporte | null {
    const periodos = periodosOrdenados(filas, f => f.periodo)
    if (!periodos.length) {
        return null
    }
    const cumplidas = sumar(filas, f => f.periodo, f => f.cumplidas)
    const incumplidas = sumar(filas, f => f.periodo, f => f.incumplidas)
    const canceladas = sumar(filas, f => f.periodo, f => f.canceladas)
    const serie = (id: string, nombre: string, m: Map<string, Decimal>): SerieGrafica => ({ id, nombre, valores: periodos.map(p => (m.get(p) ?? CERO).toNumber()) })
    const series = [serie('cumplidas', 'Cumplidas', cumplidas), serie('incumplidas', 'Incumplidas', incumplidas), serie('canceladas', 'Canceladas', canceladas)]
    const totalC = [...cumplidas.values()].reduce((s, v) => s.plus(v), CERO)
    const totalI = [...incumplidas.values()].reduce((s, v) => s.plus(v), CERO)
    const tasa = pct(totalC, totalC.plus(totalI))
    const tasas = periodos.map(p => ({ p, t: pct(cumplidas.get(p) ?? CERO, (cumplidas.get(p) ?? CERO).plus(incumplidas.get(p) ?? CERO)) })).filter((x): x is { p: string, t: number } => x.t !== null)
    const mejor = tasas.length > 1 ? [...tasas].sort((a, b) => b.t - a.t)[0] : undefined
    const titulo = tasa === null
        ? 'Todavía no vence ninguna promesa del periodo'
        : `Se cumple el ${tasa} % de las promesas${mejor ? `; el mejor mes fue ${mesNombre(mejor.p)}` : ''}`
    const porCanal = sumar(filas, f => f.canal, f => f.creadas)
    const canales = [...porCanal.entries()].sort((a, b) => b[1].comparedTo(a[1]))
    const totalCreadas = canales.reduce((s, [, v]) => s.plus(v), CERO)
    const primero = canales[0]
    const deDiez = primero && totalCreadas.gt(0) ? primero[1].div(totalCreadas).times(10).round().toNumber() : null
    const categorias = periodos.map(p => etiquetas(p).corta)
    const largas = periodos.map(p => etiquetas(p).larga)
    return {
        rejilla: 'grid gap-2.5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]',
        tarjetas: [
            {
                id: 'pro', tipo: 'columnas', titulo, subtitulo: 'Promesas que vencieron por mes, según cómo terminaron',
                leyenda: series, tabla: { encabezado: 'Mes', categorias: largas, series, formato: 'entero', total: true },
                categorias, categoriasLargas: largas, series, apilada: true, formato: 'entero', alto: 220,
            },
            {
                id: 'pro-canal', tipo: 'barras',
                titulo: primero && deDiez !== null ? `${etiquetaCanal(primero[0])} trae ${deDiez} de cada 10 promesas` : 'Promesas creadas por canal',
                subtitulo: 'Promesas creadas por canal en el periodo',
                filas: canales.map(([k, v]) => ({ nombre: etiquetaCanal(k), valor: v.toNumber() })),
                formato: 'entero', tinte: { ranura: 0 }, anchoNombre: '8rem',
            },
        ],
    }
}

/** Antigüedad por grupo (cartera de clientes o cuentas por pagar), de mayor a menor. */
function gruposAntiguedad<F extends Record<ClaveTramo, string> & { vencido: string, total: string }>(filas: readonly F[], nombre: (f: F) => string, valor: (f: F) => string, maximo = 8): FilaGrupoAntiguedad[] {
    const tope = filas.reduce((m, f) => Decimal.max(m, d(f.total)), CERO)
    return [...filas]
        .sort((a, b) => d(valor(b)).comparedTo(d(valor(a))))
        .slice(0, maximo)
        .map(f => ({
            nombre: nombre(f),
            tramos: tramosCartera(f),
            escala: tope.isZero() ? 0 : d(f.total).div(tope).times(100).toNumber(),
            valor: valor(f),
        }))
}

function carteraVencida(filas: Filas<'cartera-vencida'>, grupo: string): GraficasReporte | null {
    if (!filas.length) {
        return null
    }
    const vencido = filas.reduce((s, f) => s.plus(d(f.vencido)), CERO)
    const grupos = gruposAntiguedad(filas, f => f.grupo || 'Sin grupo', f => f.vencido)
    const primero = grupos[0]
    const parte = primero ? pct(d(primero.valor), vencido) : null
    const titulo = primero && parte !== null
        ? `${primero.nombre} concentra el ${parte} % de lo vencido: ${q(primero.valor)}`
        : 'Nada vencido; todo está por vencer'
    return {
        rejilla: UNA,
        tarjetas: [{
            id: 'car', tipo: 'antiguedad', titulo,
            subtitulo: `Por cobrar por ${grupo.toLowerCase()}, de mayor a menor · el número es lo vencido (sin «por vencer»)${filas.length > grupos.length ? ` · los ${grupos.length} de más vencido` : ''}`,
            leyenda: LEYENDA_ANTIGUEDAD, escalaLeyenda: 'antiguedad', grupos,
        }],
    }
}

/* ---------------------------------------------------------------- ingresos y clientes */

function ingresos(filas: Filas<'ingresos'>): GraficasReporte | null {
    const periodos = periodosOrdenados(filas, f => f.periodo)
    if (!periodos.length) {
        return null
    }
    const series = seriesPorDimension(filas, periodos, f => f.periodo, f => f.metodo, etiquetaMetodo, f => f.monto)
    const totales = periodos.map(p => filas.filter(f => f.periodo === p).reduce((s, f) => s.plus(d(f.monto)), CERO))
    const porDia = periodos[0]!.length === 10
    const crece = porDia ? null : crecimientoPromedio(totales)
    const ultimo = periodos.at(-1)!
    const nombreUltimo = porDia ? fechaLarga(ultimo) : mayuscula(mesNombre(ultimo))
    let titulo = `${nombreUltimo}: ${q(totales.at(-1)!)} cobrados`
    if (crece !== null && crece !== 0) {
        titulo = `Los ingresos ${crece > 0 ? 'crecen' : 'bajan'} ${Math.abs(crece).toLocaleString('es-GT')} % al mes en promedio`
    }
    else if (porDia && periodos.length > 1) {
        const mejor = periodos.map((p, i) => ({ p, t: totales[i]! })).sort((a, b) => b.t.comparedTo(a.t))[0]!
        titulo = `El mejor día fue el ${fechaLarga(mejor.p)}: ${q(mejor.t)}`
    }
    const delUltimo = filas.filter(f => f.periodo === ultimo)
    const totalUltimo = totales.at(-1)!
    const comision = delUltimo.reduce((s, f) => s.plus(d(f.comision)), CERO)
    const neto = delUltimo.reduce((s, f) => s.plus(d(f.neto)), CERO)
    const partes = series.map(s => ({ id: s.id, nombre: s.nombre, ranura: s.ranura, otros: s.otros, valor: d(s.valores.at(-1)).toFixed(2) })).filter(p => d(p.valor).gt(0))
    const categorias = periodos.map(p => etiquetas(p).corta)
    const largas = periodos.map(p => etiquetas(p).larga)
    return {
        rejilla: 'grid gap-2.5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]',
        tarjetas: [
            {
                id: 'ing', tipo: 'columnas', titulo, subtitulo: `Cobrado por ${porDia ? 'día' : 'mes'} y método de pago`,
                leyenda: series, tabla: { encabezado: porDia ? 'Día' : 'Mes', categorias: largas, series, total: true },
                categorias, categoriasLargas: largas, series, apilada: true, formato: 'quetzales', alto: 220,
            },
            {
                id: 'ing-partes', tipo: 'partes', titulo: `${nombreUltimo}: ${q(totalUltimo)} cobrados`,
                subtitulo: `Partes por método · comisión ${q(comision)} · neto ${q(neto)}`,
                partes, formato: 'quetzales',
                detalle: partes.map(p => ({ nombre: p.nombre, valor: q(p.valor), parte: `${pct(d(p.valor), totalUltimo) ?? 0} %`, tinte: { ranura: p.ranura, otros: p.otros } })),
            },
        ],
    }
}

function altasBajas(filas: Filas<'altas-bajas'>): GraficasReporte | null {
    const periodos = periodosOrdenados(filas, f => f.periodo)
    if (!periodos.length) {
        return null
    }
    const altas = sumar(filas, f => f.periodo, f => f.altas)
    const bajas = sumar(filas, f => f.periodo, f => f.bajas)
    const netos = periodos.map(p => (altas.get(p) ?? CERO).minus(bajas.get(p) ?? CERO).toNumber())
    const promedio = Math.round(netos.reduce((s, n) => s + n, 0) / netos.length)
    const conSigno = (n: number) => (n > 0 ? `+${miles(n)}` : n < 0 ? `−${miles(-n)}` : '0')
    const titulo = `${promedio >= 0 ? 'Se ganan' : 'Se pierden'} ${miles(Math.abs(promedio))} servicios netos al mes en promedio; ${mesNombre(periodos.at(-1)!)} cerró con ${conSigno(netos.at(-1)!)}`
    const serieAltas: SerieGrafica = { id: 'altas', nombre: 'Altas', ranura: 0, valores: periodos.map(p => (altas.get(p) ?? CERO).toNumber()) }
    const serieBajas: SerieGrafica = { id: 'bajas', nombre: 'Bajas', ranura: 2, valores: periodos.map(p => (bajas.get(p) ?? CERO).toNumber()) }
    const categorias = periodos.map(p => etiquetas(p).corta)
    const largas = periodos.map(p => etiquetas(p).larga)
    return {
        rejilla: UNA,
        tarjetas: [{
            id: 'alt', tipo: 'columnas', titulo, subtitulo: 'Altas hacia arriba (índigo) y bajas hacia abajo (rosa) · el número de arriba es el neto',
            leyenda: [serieAltas, serieBajas], nota: 'Suspensiones y reactivaciones: en la tabla',
            tabla: { encabezado: 'Mes', categorias: largas, series: [serieAltas, serieBajas, { id: 'neto', nombre: 'Neto', valores: netos }], formato: 'entero' },
            categorias, categoriasLargas: largas, series: [serieAltas], negativa: serieBajas, etiquetas: netos.map(conSigno), formato: 'entero', alto: 230,
        }],
    }
}

function bonificaciones(filas: Filas<'bonificaciones'>): GraficasReporte | null {
    const periodos = periodosOrdenados(filas, f => f.periodo)
    if (!periodos.length) {
        return null
    }
    const porMotivo = [...sumar(filas, f => f.motivo, f => f.valor_bruto).entries()].sort((a, b) => b[1].comparedTo(a[1]))
    const total = porMotivo.reduce((s, [, v]) => s.plus(v), CERO)
    const visibles = porMotivo.length > 5 ? [...porMotivo.slice(0, 4), ['Otros', porMotivo.slice(4).reduce((s, [, v]) => s.plus(v), CERO)] as [string, Decimal]] : porMotivo
    const primero = porMotivo[0]!
    const porMes = sumar(filas, f => f.periodo, f => f.valor_bruto)
    const mayor = [...porMes.entries()].sort((a, b) => b[1].comparedTo(a[1]))[0]!
    const serie: SerieGrafica = { id: 'bonificado', nombre: 'Bonificado', valores: periodos.map(p => (porMes.get(p) ?? CERO).toFixed(2)) }
    const categorias = periodos.map(p => etiquetas(p).corta)
    const largas = periodos.map(p => etiquetas(p).larga)
    return {
        rejilla: 'grid gap-2.5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]',
        tarjetas: [
            {
                id: 'bon-motivo', tipo: 'barras',
                titulo: `${primero[0]} es el ${pct(primero[1], total) ?? 0} % de lo bonificado: ${q(primero[1])}`,
                subtitulo: 'Valor bonificado por motivo en el periodo',
                filas: visibles.map(([nombre, v]) => ({ nombre, valor: v.toFixed(2) })), formato: 'quetzales', tinte: { ranura: 0 }, anchoNombre: '9rem',
            },
            {
                id: 'bon-mes', tipo: 'columnas',
                titulo: periodos.length > 1 ? `El mes con más bonificaciones fue ${mesNombre(mayor[0])}: ${q(mayor[1])}` : `${mayuscula(mesNombre(mayor[0]))}: ${q(mayor[1])} bonificados`,
                subtitulo: 'Valor bonificado por mes',
                tabla: { encabezado: 'Mes', categorias: largas, series: [serie] },
                categorias, categoriasLargas: largas, series: [serie], formato: 'quetzales', alto: 220,
            },
        ],
    }
}

/* ---------------------------------------------------------------- caja y contabilidad */

function cierresCaja(filas: Filas<'cierres-caja'>): GraficasReporte | null {
    if (!filas.length) {
        return null
    }
    const orden = [...filas].sort((a, b) => a.cerrado_en.localeCompare(b.cerrado_en))
    const recientes = orden.slice(-8)
    const cuadraron = filas.filter(f => d(f.diferencia).isZero()).length
    const faltante = filas.reduce((s, f) => (d(f.diferencia).isNegative() ? s.plus(d(f.diferencia).abs()) : s), CERO)
    const sobrante = filas.reduce((s, f) => (d(f.diferencia).gt(0) ? s.plus(d(f.diferencia)) : s), CERO)
    const partesTitulo = [`${miles(cuadraron)} de ${miles(filas.length)} ${filas.length === 1 ? 'cierre cuadró' : 'cierres cuadraron'}`]
    if (faltante.gt(0)) {
        partesTitulo.push(`faltaron ${q(faltante)} en total`)
    }
    if (sobrante.gt(0)) {
        partesTitulo.push(`sobraron ${q(sobrante)}`)
    }
    const fecha = (f: { cerrado_en: string }) => fechaGuatemala(f.cerrado_en)
    const fechas = periodosOrdenados(filas, fecha)
    const series = seriesPorDimension(filas, fechas, fecha, f => f.caja, k => k, f => f.cobrado)
    const totalCobrado = filas.reduce((s, f) => s.plus(d(f.cobrado)), CERO)
    const principal = series[0]
    const partePrincipal = principal ? pct(principal.valores.reduce<Decimal>((s, v) => s.plus(d(v)), CERO), totalCobrado) : null
    const categorias = fechas.map(f => etiquetas(f).corta)
    const largas = fechas.map(f => etiquetas(f).larga)
    return {
        rejilla: 'grid gap-2.5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]',
        tarjetas: [
            {
                id: 'caj-dif', tipo: 'divergente', titulo: partesTitulo.join('; '),
                subtitulo: `Diferencia de cada cierre · faltante a la izquierda (rosa), sobrante a la derecha (índigo)${filas.length > recientes.length ? ` · los ${recientes.length} más recientes` : ''}`,
                filas: recientes.map(f => ({ clave: String(f.turno_id), nombre: `${f.caja} · ${formatearFecha(fecha(f))}`, valor: f.diferencia })),
            },
            {
                id: 'caj-cobrado', tipo: 'columnas',
                titulo: principal && partePrincipal !== null && series.length > 1 ? `${principal.nombre} recibe el ${partePrincipal} % de lo cobrado` : `Cobrado en los cierres: ${q(totalCobrado)}`,
                subtitulo: 'Cobrado por caja y día de cierre',
                leyenda: series, tabla: { encabezado: 'Día', categorias: largas, series, total: true },
                categorias, categoriasLargas: largas, series, apilada: true, formato: 'quetzales', alto: 210,
            },
        ],
    }
}

function egresos(filas: Filas<'egresos'>): GraficasReporte | null {
    const periodos = periodosOrdenados(filas, f => f.periodo)
    if (!periodos.length) {
        return null
    }
    const ultimo = periodos.at(-1)!
    const delUltimo = [...sumar(filas.filter(f => f.periodo === ultimo), f => f.categoria_nombre, f => f.monto).entries()].sort((a, b) => b[1].comparedTo(a[1]))
    const totalUltimo = delUltimo.reduce((s, [, v]) => s.plus(v), CERO)
    const primero = delUltimo[0]!
    const porCategoria = [...sumar(filas, f => f.categoria_nombre, f => f.monto).entries()].sort((a, b) => b[1].comparedTo(a[1]))
    const principales = porCategoria.slice(0, 2).map(([k]) => k)
    const serie = (id: string, nombre: string, ranura: number, incluye: (c: string) => boolean): SerieGrafica => {
        const m = sumar(filas.filter(f => incluye(f.categoria_nombre)), f => f.periodo, f => f.monto)
        return { id, nombre, ranura, valores: periodos.map(p => (m.get(p) ?? CERO).toFixed(2)) }
    }
    const series = [
        ...principales.map((c, i) => serie(c, c, i, x => x === c)),
        ...(porCategoria.length > 2 ? [serie('resto', 'Resto', 2, x => !principales.includes(x))] : []),
    ]
    const totales = periodos.map(p => filas.filter(f => f.periodo === p).reduce((s, f) => s.plus(d(f.monto)), CERO))
    const crece = crecimientoPromedio(totales)
    const categorias = periodos.map(p => etiquetas(p).corta)
    const largas = periodos.map(p => etiquetas(p).larga)
    return {
        rejilla: 'grid gap-2.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]',
        tarjetas: [
            {
                id: 'egr-cat', tipo: 'barras',
                titulo: `${primero[0]} es el ${pct(primero[1], totalUltimo) ?? 0} % de los gastos: ${q(primero[1])}`,
                subtitulo: `Egresos por categoría · ${mesNombre(ultimo)}`,
                filas: delUltimo.map(([nombre, v]) => ({ nombre, valor: v.toFixed(2) })), formato: 'quetzales', tinte: { ranura: 0 }, anchoNombre: '9rem',
            },
            {
                id: 'egr-mes', tipo: 'columnas',
                titulo: crece !== null && crece !== 0 ? `Los gastos ${crece > 0 ? 'suben' : 'bajan'} ${Math.abs(crece).toLocaleString('es-GT')} % al mes en promedio` : `${mayuscula(mesNombre(ultimo))}: ${q(totales.at(-1)!)} en gastos`,
                subtitulo: 'Egresos por mes · categorías principales',
                leyenda: series, tabla: { encabezado: 'Mes', categorias: largas, series, total: true },
                categorias, categoriasLargas: largas, series, apilada: true, formato: 'quetzales', alto: 220,
            },
        ],
    }
}

function cuentasPorPagar(filas: Filas<'cuentas-por-pagar'>): GraficasReporte | null {
    if (!filas.length) {
        return null
    }
    const total = filas.reduce((s, f) => s.plus(d(f.total)), CERO)
    const mas30 = filas.reduce((s, f) => s.plus(d(f.dias_31_60)).plus(d(f.dias_61_90)).plus(d(f.dias_mas_90)), CERO)
    const grupos = gruposAntiguedad(filas, f => f.proveedor, f => f.total)
    return {
        rejilla: UNA,
        tarjetas: [{
            id: 'cxp', tipo: 'antiguedad',
            titulo: mas30.gt(0) ? `Se deben ${q(total)}; ${q(mas30)} ya pasaron de 30 días` : `Se deben ${q(total)}; nada pasa de 30 días`,
            subtitulo: `Por pagar a cada proveedor por antigüedad, de mayor a menor${filas.length > grupos.length ? ` · los ${grupos.length} de más saldo` : ''}`,
            leyenda: LEYENDA_ANTIGUEDAD, escalaLeyenda: 'antiguedad', grupos,
        }],
    }
}

/**
 * IVA: el débito (ventas) y el crédito fiscal (compras, `iva_credito`, A3 #413) lado a lado, y lo
 * anulado y acreditado hacia abajo. Si la API no trae el IVA de compras, se dibujan solo las ventas.
 */
function iva(filas: Filas<'iva'>): GraficasReporte | null {
    const periodos = periodosOrdenados(filas, f => f.periodo)
    if (!periodos.length) {
        return null
    }
    const facturado = sumar(filas, f => f.periodo, f => f.iva_facturado)
    const resta = sumar(filas, f => f.periodo, f => d(f.iva_anulado).plus(d(f.iva_acreditado)).toFixed(2))
    const neto = sumar(filas, f => f.periodo, f => f.iva_neto)
    const conCompras = filas.some(f => f.iva_credito !== undefined)
    const credito = sumar(filas, f => f.periodo, f => f.iva_credito)
    const saldo = sumar(filas, f => f.periodo, f => f.iva_saldo ?? d(f.iva_neto).minus(d(f.iva_credito)).toFixed(2))
    const valores = (m: Map<string, Decimal>) => periodos.map(p => (m.get(p) ?? CERO).toFixed(2))
    const series: SerieGrafica[] = [
        { id: 'iva_facturado', nombre: 'IVA facturado', ranura: 0, valores: valores(facturado) },
        ...(conCompras ? [{ id: 'iva_credito', nombre: 'IVA de compras', ranura: 1, valores: valores(credito) }] : []),
    ]
    const negativa: SerieGrafica = { id: 'iva_resta', nombre: 'Anulado y notas de crédito', ranura: 2, valores: valores(resta) }
    const ultimo = periodos.at(-1)!
    const saldoUltimo = saldo.get(ultimo) ?? CERO
    const titulo = conCompras
        ? (saldoUltimo.isNegative()
                ? `En ${mesNombre(ultimo)} queda IVA a favor: ${q(saldoUltimo.abs())}`
                : `El IVA por pagar de ${mesNombre(ultimo)} es ${q(saldoUltimo)}`)
        : `El IVA neto de ${mesNombre(ultimo)} es ${q(neto.get(ultimo) ?? CERO)}`
    const tablaSeries: SerieGrafica[] = [
        ...series,
        negativa,
        { id: 'iva_neto', nombre: 'IVA débito neto', valores: valores(neto) },
        ...(conCompras ? [{ id: 'iva_saldo', nombre: 'Por pagar (− a favor)', valores: valores(saldo) }] : []),
    ]
    const categorias = periodos.map(p => etiquetas(p).corta)
    const largas = periodos.map(p => etiquetas(p).larga)
    return {
        rejilla: UNA,
        tarjetas: [{
            id: 'iva', tipo: 'columnas', titulo,
            subtitulo: conCompras ? 'Débito (ventas) frente a crédito fiscal (compras) por mes · lo anulado y acreditado resta' : 'IVA de las ventas por mes · lo acreditado y anulado resta',
            leyenda: [...series, negativa], nota: conCompras ? undefined : 'Solo el IVA de las ventas',
            tabla: { encabezado: 'Mes', categorias: largas, series: tablaSeries },
            categorias, categoriasLargas: largas, series, negativa, formato: 'quetzales', alto: 220,
            extras: conCompras ? [{ id: 'iva_saldo', nombre: 'Por pagar', valores: valores(saldo) }] : undefined,
        }],
    }
}

/**
 * Gráficas de un reporte de `/reportes/<clave>` (arriba de su tabla). `null` cuando el reporte no
 * trae filas: la página muestra el vacío y la tabla dice «sin datos».
 */
export function graficasReporte(clave: ClaveReporte, reporte: ReporteCualquiera, tituloGrupo = 'Cliente'): GraficasReporte | null {
    const filas = reporte.filas
    switch (clave) {
        case 'facturado-vs-cobrado':
            return facturadoCobrado(filas as Filas<'facturado-vs-cobrado'>)
        case 'cobranza-diaria':
            return cobranzaDiaria(filas as Filas<'cobranza-diaria'>, reporte.filtros)
        case 'promesas':
            return promesas(filas as Filas<'promesas'>)
        case 'cartera-vencida':
            return carteraVencida(filas as Filas<'cartera-vencida'>, tituloGrupo)
        case 'ingresos':
            return ingresos(filas as Filas<'ingresos'>)
        case 'altas-bajas':
            return altasBajas(filas as Filas<'altas-bajas'>)
        case 'bonificaciones':
            return bonificaciones(filas as Filas<'bonificaciones'>)
        case 'cierres-caja':
            return cierresCaja(filas as Filas<'cierres-caja'>)
        case 'egresos':
            return egresos(filas as Filas<'egresos'>)
        case 'cuentas-por-pagar':
            return cuentasPorPagar(filas as Filas<'cuentas-por-pagar'>)
        case 'iva':
            return iva(filas as Filas<'iva'>)
    }
}

/**
 * Lealtad (`GET /reportes/lealtad`, tablero `GraficasIngresos`): qué pasó con los puntos emitidos
 * (partes) y el pasivo en puntos por empresa, con «Cuadra con el libro» de la API.
 */
export function graficasLealtad(reporte: ReporteLealtad, nombreEmpresa: (id: number) => string): GraficasReporte | null {
    const empresas = reporte.empresas
    if (!empresas.length) {
        return null
    }
    const suma = (campo: (e: ReporteLealtad['empresas'][number]) => number) => empresas.reduce((s, e) => s + campo(e), 0)
    const emitidos = suma(e => e.emitidos)
    const partes = [
        { id: 'canjeados', nombre: 'Canjeados', valor: suma(e => e.canjeados) },
        { id: 'vivos', nombre: 'Vivos', valor: suma(e => e.puntos_vivos) },
        { id: 'vencidos', nombre: 'Vencidos', valor: suma(e => e.vencidos) },
        { id: 'revertidos', nombre: 'Revertidos y ajustes', valor: suma(e => e.revertidos + e.ajustes_negativos) },
    ].map((p, i) => ({ ...p, ranura: i, valor: String(p.valor) }))
    const totalPartes = partes.reduce((s, p) => s.plus(d(p.valor)), CERO)
    const canjeados = pct(d(partes[0]!.valor), new Decimal(emitidos))
    const saldo = suma(e => e.saldo_puntos)
    const pasivo = empresas.reduce((s, e) => s.plus(d(e.pasivo_lotes)), CERO)
    const cuadra = empresas.every(e => e.cuadra)
    return {
        rejilla: 'grid gap-2.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]',
        tarjetas: [
            {
                id: 'lea-puntos', tipo: 'partes',
                titulo: canjeados !== null ? `De cada 100 puntos emitidos se canjean ${canjeados}` : 'Todavía no se emiten puntos en el rango',
                subtitulo: 'Qué pasó con los puntos emitidos en el rango elegido',
                leyenda: partes.map(p => ({ nombre: `${p.nombre} ${pct(d(p.valor), totalPartes) ?? 0} %`, ranura: p.ranura })),
                partes, formato: 'entero',
            },
            {
                id: 'lea-pasivo', tipo: 'barras',
                titulo: `Se deben ${miles(saldo)} puntos (${q(pasivo)}) y ${cuadra ? 'cuadra' : 'no cuadra'} con la cuenta 2.1.10`,
                subtitulo: 'Pasivo en puntos por empresa',
                filas: [...empresas].sort((a, b) => d(b.pasivo_lotes).comparedTo(d(a.pasivo_lotes))).map(e => ({ nombre: nombreEmpresa(e.empresa_id), valor: e.pasivo_lotes })),
                formato: 'quetzales', tinte: { ranura: 1 }, anchoNombre: '9rem',
                insignia: cuadra
                    ? { texto: 'Cuadra con el libro', color: 'success', icono: 'i-lucide-circle-check' }
                    : { texto: 'No cuadra con el libro', color: 'error', icono: 'i-lucide-circle-alert' },
            },
        ],
    }
}
