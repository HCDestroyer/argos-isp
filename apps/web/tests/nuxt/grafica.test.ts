import { mountSuspended } from '@nuxt/test-utils/runtime'
import Decimal from 'decimal.js'
import { describe, expect, it } from 'vitest'
import GraficaTarjeta from '~/components/GraficaTarjeta.vue'

describe('gráficas del panel', () => {
    const series: SerieGrafica[] = [
        { id: 'facturado', nombre: 'Facturado', valores: ['1200.50', '980.00', null] },
        { id: 'cobrado', nombre: 'Cobrado', valores: ['1000.25', '1100.10', '0.00'] },
    ]

    it('el eje va de 0 a un tope redondo que cubre el máximo', () => {
        expect(marcasEje(new Decimal('1200.50')).map(m => m.toNumber())).toEqual([0, 500, 1000, 1500])
        expect(marcasEje(new Decimal(7), 4, true).map(m => m.toNumber())).toEqual([0, 2, 4, 6, 8])
        expect(marcasEje(new Decimal(3), 4, true).map(m => m.toNumber())).toEqual([0, 1, 2, 3])
        expect(marcasEje(new Decimal(0)).map(m => m.toNumber())).toEqual([0, 1])
    })

    it('máximo y totales con decimal.js: agrupada por valor, apilada por suma', () => {
        expect(maximoGrafica(series, 3, false).toFixed(2)).toBe('1200.50')
        expect(maximoGrafica(series, 3, true).toFixed(2)).toBe('2200.75')
        expect(totalesPorCategoria(series, 3).map(t => t.toFixed(2))).toEqual(['2200.75', '2080.10', '0.00'])
    })

    it('etiquetas compactas del eje y valores completos del tooltip', () => {
        expect(etiquetaCompacta(new Decimal(0), 'quetzales')).toBe('Q 0')
        expect(etiquetaCompacta(new Decimal(2500), 'quetzales')).toBe('Q 2.5K')
        expect(etiquetaCompacta(new Decimal(1_200_000), 'quetzales')).toBe('Q 1.2M')
        expect(etiquetaCompacta(new Decimal(250), 'quetzales')).toBe('Q 250')
        expect(etiquetaCompacta(new Decimal(12), 'entero')).toBe('12')
        expect(etiquetaValor('1234.5', 'quetzales')).toBe('Q 1,234.50')
        expect(etiquetaValor(1234, 'entero')).toBe('1,234')
        expect(etiquetaValor(null, 'quetzales')).toBe('—')
    })

    it('columna con extremo redondeado y base recta; vacía si no tiene alto', () => {
        expect(trayectoColumna(10, 20, 24, 100)).toBe('M10,120V24Q10,20 14,20H30Q34,20 34,24V120Z')
        expect(trayectoColumna(10, 20, 24, 100, false)).toBe('M10,120V20Q10,20 10,20H34Q34,20 34,20V120Z')
        expect(trayectoColumna(10, 20, 24, 0)).toBe('')
    })

    it('colores por rol: categórica en orden fijo y antigüedad para datos ordenados', () => {
        expect(colorSerie('categorica', 0)).toBe(CATEGORICAL.light[0])
        expect(colorSerie('categorica', 1, 'dark')).toBe(CATEGORICAL.dark[1])
        expect(colorSerie('categorica', 9)).toBe(CATEGORICAL.light[4])
        expect(colorSerie('antiguedad', 3)).toBe(ANTIGUEDAD.light[3])
        expect(colorSerie('secuencial', 0, 'dark')).toBe(ANTIGUEDAD.dark[0])
        expect(colorTinte({ otros: true }, 0, 'dark')).toBe(OTROS.dark)
        expect(colorTinte({ ranura: 2 }, 0)).toBe(CATEGORICAL.light[2])
    })

    it('más de 5 series: quedan las 4 mayores y el resto en «Otros» gris', () => {
        const muchas: SerieGrafica[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, nombre: id, valores: [String(i + 1), '1'] }))
        const agrupadas = agruparOtros(muchas)
        expect(agrupadas.map(s => s.id)).toEqual(['c', 'd', 'e', 'f', 'otros'])
        expect(agrupadas.at(-1)).toMatchObject({ nombre: 'Otros', otros: true, valores: ['3.00', '2.00'] })
        expect(agruparOtros(muchas.slice(0, 5))).toHaveLength(5)
    })

    it('«Tabla» repite cada valor (con total en la apilada) y la leyenda nombra las series', async () => {
        const vista = await mountSuspended(GraficaTarjeta, {
            props: {
                titulo: 'Facturado y cobrado',
                leyenda: series,
                tabla: { encabezado: 'Mes', categorias: ['agosto 2026', 'septiembre 2026', 'octubre 2026'], series, total: true },
            },
        })
        expect(vista.get('[data-prueba="leyenda-grafica"]').text()).toContain('Cobrado')
        expect(vista.find('[data-prueba="tabla-grafica"]').exists()).toBe(false)
        await vista.get('[data-prueba="ver-tabla"]').trigger('click')
        const tabla = vista.get('[data-prueba="tabla-grafica"]').text()
        expect(tabla).toContain('septiembre 2026')
        expect(tabla).toContain('Q 2,200.75')
        expect(tabla).toContain('—')
    })

    it('con error: el aviso con «Reintentar» y nada de gráfica ni leyenda', async () => {
        let reintentos = 0
        const vista = await mountSuspended(GraficaTarjeta, {
            props: {
                titulo: 'Facturado y cobrado',
                leyenda: series,
                tabla: { encabezado: 'Mes', categorias: ['a', 'b', 'c'], series },
                problema: { type: 'about:blank', title: 'Bad Gateway', status: 502, detail: 'El servidor no respondió' },
                reintentar: () => {
                    reintentos++
                },
            },
            slots: { default: () => 'GRAFICA' },
        })
        expect(vista.get('[data-prueba="grafica-error"]').text()).toContain('El servidor no respondió (502)')
        expect(vista.text()).not.toContain('GRAFICA')
        expect(vista.find('[data-prueba="leyenda-grafica"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="ver-tabla"]').exists()).toBe(false)
        await vista.get('[data-prueba="grafica-error"] button').trigger('click')
        expect(reintentos).toBe(1)
    })

    it('vacío y cargando no dibujan la gráfica', async () => {
        const vacia = await mountSuspended(GraficaTarjeta, { props: { titulo: 'Cobros', vacio: 'Sin cobros en este periodo' }, slots: { default: () => 'GRAFICA' } })
        expect(vacia.get('[data-prueba="grafica-vacia"]').text()).toContain('Sin cobros en este periodo')
        expect(vacia.text()).not.toContain('GRAFICA')
        const cargando = await mountSuspended(GraficaTarjeta, { props: { titulo: 'Cobros', cargando: true }, slots: { default: () => 'GRAFICA' } })
        expect(cargando.find('[data-prueba="grafica-cargando"]').exists()).toBe(true)
        expect(cargando.text()).not.toContain('GRAFICA')
    })
})
