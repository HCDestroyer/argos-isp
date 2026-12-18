import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { Schema } from '@argosisp/contracts'
import { describe, expect, it } from 'vitest'
import GraficaTarjeta from '~/components/GraficaTarjeta.vue'

type Mes = Schema<'ResumenDashboard'>['series'][number]

function mes(periodo: string, facturado: string, cobrado: string, facturas: number, pagos: number, vencido = '0.00'): Mes {
    return { periodo, facturado, cobrado, facturas, pagos, vencido }
}

describe('gráficas con la paleta y el hallazgo de la identidad', () => {
    it('la paleta categórica es la aprobada el 11 dic 2026: cinco ranuras en orden fijo y por tema', () => {
        expect(CATEGORICAL.light).toEqual(['#4F46E5', '#0891B2', '#DB2777', '#EA580C', '#9333EA'])
        expect(CATEGORICAL.dark).toEqual(['#7C83F7', '#05B0CF', '#EC4899', '#EA580C', '#A855F7'])
        expect(MAX_SERIES_CATEGORICAS).toBe(5)
    })

    it('la antigüedad va en naranjas, «por vencer» en gris (claro y oscuro)', () => {
        expect(ANTIGUEDAD.light).toEqual(['#CBD5E1', '#FB923C', '#EA580C', '#C2410C', '#7C2D12'])
        expect(ANTIGUEDAD.dark).toEqual(['#334155', '#9A3412', '#EA580C', '#FB923C', '#FED7AA'])
    })

    it('los colores de estado nunca son series', () => {
        const estados = ['#16a34a', '#22c55e', '#f59e0b', '#d97706', '#dc2626', '#ef4444']
        for (const color of [...CATEGORICAL.light, ...CATEGORICAL.dark]) {
            expect(estados).not.toContain(color.toLowerCase())
        }
    })

    it('hallazgo de montos: cobranza del último mes frente a los anteriores', () => {
        const series = [mes('2026-09', '1000.00', '900.00', 10, 9), mes('2026-10', '1000.00', '625.50', 10, 6)]
        expect(hallazgoMontos({ series })).toBe('En octubre 2026 se ha cobrado el 62 % de lo facturado; en el mes anterior, el 90 %.')
    })

    it('hallazgo de montos sin facturación en el mes: lo dice, sin un 0 % inventado', () => {
        const series = [mes('2026-10', '0.00', '50.00', 0, 1)]
        expect(hallazgoMontos({ series })).toBe('Sin facturación en octubre 2026; cobrado Q 50.00.')
    })

    it('hallazgo de conteos: de la primera factura del periodo al último mes', () => {
        const series = [mes('2026-08', '0.00', '0.00', 0, 0), mes('2026-09', '1.00', '1.00', 400, 380), mes('2026-10', '1.00', '1.00', 520, 1)]
        expect(hallazgoConteos({ series })).toBe('Las facturas emitidas pasaron de 400 en septiembre 2026 a 520 en octubre 2026, con 1 pago registrado en el último mes.')
        expect(hallazgoConteos({ series: [mes('2026-10', '0.00', '0.00', 0, 0)] })).toBe('Sin facturas emitidas en los últimos 12 meses.')
    })

    it('la tarjeta lleva el hallazgo como título y nombra la sección con él', async () => {
        const vista = await mountSuspended(GraficaTarjeta, {
            props: { titulo: 'En octubre se cobró el 62 %.' },
        })
        const hallazgo = vista.get('[data-prueba="hallazgo"]')
        expect(hallazgo.text()).toBe('En octubre se cobró el 62 %.')
        expect(vista.get('section').attributes('aria-labelledby')).toBe(hallazgo.attributes('id'))
    })

    it('frases cortas de Inicio compacto', () => {
        const series = [mes('2026-10', '1000.00', '900.00', 10, 9), mes('2026-11', '296500.00', '231270.00', 905, 702)]
        expect(fraseMontos({ series })).toBe('Noviembre: cobrado el 78 %; faltan Q 65,230.00')
        expect(fraseMontos({ series }, true)).toBe('Noviembre: cobrado el 78 %')
        expect(fraseConteos({ series })).toBe('Noviembre: 905 facturas y 702 pagos')
        expect(fraseConteos({ series }, true)).toBe('905 facturas y 702 pagos')
        expect(fraseMontos({ series: [mes('2026-11', '0.00', '50.00', 0, 1)] })).toBe('Noviembre: sin facturación; cobrado Q 50.00')
    })
})
