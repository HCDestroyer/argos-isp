import Decimal from 'decimal.js'

/**
 * Gráficas del estado de resultados y del balance general (tablero `GraficasConta`, aprobado por el
 * PM el 11 dic 2026). Usan el total del grupo que ya da la API (`total.totales`, `total.cuentas` y,
 * con `agrupar=mes`, `total.meses`, A3 #413); la pantalla no suma montos que la API no dio.
 */

const CERO = new Decimal(0)

function d(valor: string | null | undefined): Decimal {
    return aDecimal(valor) ?? CERO
}

/** Ingresos, gastos y resultado del periodo elegido, con «Ganancia» o «Pérdida». */
export function graficaResultados(datos: EstadoResultados): TarjetaGrafica | null {
    const t = datos.total.totales
    const ingresos = d(t.ingresos)
    const gastos = d(t.gastos)
    const resultado = d(t.resultado)
    if (ingresos.isZero() && gastos.isZero()) {
        return null
    }
    const gana = !resultado.isNegative()
    const parte = ingresos.gt(0) ? ` (${resultado.abs().div(ingresos).times(100).round().toString()} % de los ingresos)` : ''
    return {
        id: 'res', tipo: 'barras',
        titulo: `${gana ? 'Ganancia' : 'Pérdida'} del periodo: ${formatearQuetzales(resultado.abs())}${parte}`,
        subtitulo: 'Ingresos, gastos y resultado del periodo elegido',
        filas: [{ nombre: 'Ingresos', valor: ingresos.toFixed(2) }, { nombre: 'Gastos', valor: gastos.toFixed(2) }],
        formato: 'quetzales', tinte: { ranura: 0 }, anchoNombre: '6rem',
        insignia: { texto: `${gana ? 'Ganancia' : 'Pérdida'} ${formatearQuetzales(resultado.abs())}`, color: gana ? 'success' : 'error', icono: gana ? 'i-lucide-circle-check' : 'i-lucide-circle-alert' },
    }
}

/** Ingresos y gastos por mes (`agrupar=mes`): dos líneas en el mismo eje. */
export function graficaResultadosPorMes(datos: EstadoResultados): TarjetaGrafica | null {
    const meses = datos.total.meses ?? []
    if (!meses.length) {
        return null
    }
    const ingresos = meses.map(m => d(m.ingresos))
    const gastos = meses.map(m => d(m.gastos))
    const conGanancia = meses.filter(m => d(m.resultado).gt(0)).length
    const titulo = ingresos.every(v => v.isZero()) && gastos.every(v => v.isZero())
        ? 'Sin ingresos ni gastos en los últimos 12 meses'
        : `${conGanancia} de ${meses.length} meses con ganancia`
    const categorias = meses.map(m => mesCorto(m.periodo))
    const largas = meses.map(m => etiquetaPeriodo(m.periodo))
    const series: SerieGrafica[] = [
        { id: 'ingresos', nombre: 'Ingresos', ranura: 0, valores: ingresos.map(v => v.toFixed(2)) },
        { id: 'gastos', nombre: 'Gastos', ranura: 1, valores: gastos.map(v => v.toFixed(2)) },
    ]
    return {
        id: 'res-mes', tipo: 'lineas', titulo, subtitulo: 'Ingresos y gastos por mes · últimos 12 meses',
        leyenda: series.map(s => ({ nombre: s.nombre, ranura: s.ranura, linea: true })),
        tabla: { encabezado: 'Mes', categorias: largas, series: [...series, { id: 'resultado', nombre: 'Resultado', valores: meses.map(m => m.resultado) }] },
        categorias, categoriasLargas: largas, series, formato: 'quetzales', alto: 210, desdeCero: true, area: true,
    }
}

/**
 * Balance: activo (las 3 cuentas de activo más grandes y el resto en «Otros activos», gris)
 * frente a pasivo + capital (capital = activo − pasivo, que incluye el resultado del periodo).
 */
export function graficaBalance(datos: BalanceSaldos): TarjetaGrafica | null {
    const t = datos.total.totales
    const activo = d(t.activo)
    const pasivo = d(t.pasivo)
    if (activo.lte(0)) {
        return null
    }
    const cuentas = datos.total.cuentas
        .filter(c => c.tipo === 'activo' && d(c.saldo).gt(0))
        .sort((a, b) => d(b.saldo).comparedTo(d(a.saldo)))
    const principales = cuentas.slice(0, 3)
    const resto = activo.minus(principales.reduce((s, c) => s.plus(d(c.saldo)), CERO))
    const partesActivo = [
        ...principales.map((c, i) => ({ id: `a${c.cuenta_id}`, nombre: c.nombre, valor: c.saldo, ranura: i })),
        ...(resto.gt(0) ? [{ id: 'otros', nombre: 'Otros activos', valor: resto.toFixed(2), otros: true }] : []),
    ]
    const capital = activo.minus(pasivo)
    const partesPasivo = [
        { id: 'pasivo', nombre: 'Pasivo', valor: Decimal.max(0, pasivo).toFixed(2), ranura: 3 },
        { id: 'capital', nombre: 'Capital', valor: Decimal.max(0, capital).toFixed(2), ranura: 4 },
    ]
    const titulo = pasivo.gt(0)
        ? `Por cada Q 1 que se debe hay Q ${activo.div(pasivo).toFixed(2)} en activos`
        : 'Sin deudas: todo el activo es capital'
    return {
        id: 'bal', tipo: 'balance', titulo,
        subtitulo: `Activo frente a pasivo + capital al ${formatearFecha(datos.hasta)} · las dos barras miden lo mismo`,
        leyenda: [...partesActivo, ...partesPasivo].map(p => ({ nombre: p.nombre, ranura: 'ranura' in p ? p.ranura : undefined, otros: 'otros' in p ? p.otros : undefined })),
        insignia: t.cuadra
            ? { texto: 'Cuadra', color: 'success', icono: 'i-lucide-circle-check' }
            : { texto: 'No cuadra', color: 'error', icono: 'i-lucide-octagon-alert' },
        filas: [
            { nombre: 'Activo', total: activo.toFixed(2), partes: partesActivo },
            { nombre: 'Pasivo + capital', total: activo.toFixed(2), partes: partesPasivo },
        ],
    }
}
