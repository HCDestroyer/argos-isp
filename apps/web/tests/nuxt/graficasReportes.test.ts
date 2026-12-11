import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import PaginaReporte from '~/pages/reportes/[reporte].vue'
import PaginaResultados from '~/pages/reportes/resultados.vue'
import PaginaBalance from '~/pages/reportes/balance.vue'
import PaginaLealtad from '~/pages/reportes/lealtad.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Gráficas de los reportes (tableros Graficas*, aprobados por el PM el 11 dic 2026): una gráfica
 * arriba de la tabla de siempre, con la frase de lo importante sacada de las filas de la API.
 */
function reporte<C extends ClaveReporte>(clave: C, filas: RespuestaReporte<C>['filas'], filtros: Record<string, unknown> = {}): ReporteCualquiera {
    return { reporte: clave, titulo: clave, filtros, columnas: [], filas, totales: {}, generado_en: '2026-12-11T12:00:00Z' } as unknown as ReporteCualquiera
}

describe('gráficas de los reportes', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
        useEmpresaActiva().elegir(1)
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
        localStorage.clear()
    })

    it('facturado vs cobrado: columnas por mes y el % cobrado aparte, en su propia gráfica', () => {
        const g = graficasReporte('facturado-vs-cobrado', reporte('facturado-vs-cobrado', [
            { periodo: '2026-10', facturas: 2, facturado: '1000.00', cobrado: '950.00', pendiente: '50.00', cobranza_pct: 95 },
            { periodo: '2026-11', facturas: 2, facturado: '2000.00', cobrado: '1560.00', pendiente: '440.00', cobranza_pct: 78 },
        ]))!
        expect(g.tarjetas.map(t => t.tipo)).toEqual(['columnas', 'lineas'])
        expect(g.tarjetas[0]!.titulo).toBe('En noviembre va cobrado el 78 % de lo facturado; faltan Q 440.00')
        expect(g.tarjetas[1]!.titulo).toBe('Hasta octubre se cobra el 95 % de cada mes')
    })

    it('altas y bajas: bajas hacia abajo y el neto encima', () => {
        const g = graficasReporte('altas-bajas', reporte('altas-bajas', [
            { periodo: '2026-10', altas: 10, bajas: 4, suspensiones: 1, limitaciones: 0, reactivaciones: 1, neto: 6 },
            { periodo: '2026-11', altas: 3, bajas: 5, suspensiones: 1, limitaciones: 0, reactivaciones: 1, neto: -2 },
        ]))!
        const t = g.tarjetas[0]!
        expect(t.tipo === 'columnas' && t.negativa?.valores).toEqual([4, 5])
        expect(t.tipo === 'columnas' && t.etiquetas).toEqual(['+6', '−2'])
        expect(t.titulo).toBe('Se ganan 2 servicios netos al mes en promedio; noviembre cerró con −2')
    })

    it('cierres de caja: cuántos cuadraron y lo que faltó', () => {
        const base = { caja_id: 1, abierto_en: '2026-12-02T14:00:00Z', abierto_por: null, cerrado_por: null, fondo_inicial: '0.00', egresos: '0.00', esperado: '0.00', contado: '0.00', motivo: null }
        const g = graficasReporte('cierres-caja', reporte('cierres-caja', [
            { ...base, turno_id: 1, caja: 'Caja central', cerrado_en: '2026-12-03T00:00:00Z', cobrado: '700.00', diferencia: '0.00' },
            { ...base, turno_id: 2, caja: 'Caja Norte', cerrado_en: '2026-12-04T00:00:00Z', cobrado: '300.00', diferencia: '-150.00' },
        ]))!
        expect(g.tarjetas[0]!.titulo).toBe('1 de 2 cierres cuadraron; faltaron Q 150.00 en total')
        expect(g.tarjetas[1]!.titulo).toBe('Caja central recibe el 70 % de lo cobrado')
    })

    it('IVA: débito frente a crédito de compras cuando la API lo trae (A3 #413)', () => {
        const fila = { facturas: 1, base: '100.00', iva_facturado: '1200.00', facturas_anuladas: 0, base_anulada: '0.00', iva_anulado: '0.00', iva_acreditado: '0.00', iva_neto: '1200.00', iva_libro: '1200.00' }
        const solo = graficasReporte('iva', reporte('iva', [{ ...fila, periodo: '2026-11' }]))!.tarjetas[0]!
        expect(solo.tipo === 'columnas' && solo.series.map(s => s.id)).toEqual(['iva_facturado'])
        expect(solo.nota).toBe('Solo el IVA de las ventas')
        const con = graficasReporte('iva', reporte('iva', [{ ...fila, periodo: '2026-11', compras: 2, iva_credito: '1500.00', iva_saldo: '-300.00' }]))!.tarjetas[0]!
        expect(con.tipo === 'columnas' && con.series.map(s => s.id)).toEqual(['iva_facturado', 'iva_credito'])
        expect(con.titulo).toBe('En noviembre queda IVA a favor: Q 300.00')
    })

    it('sin filas no hay gráfica (nada dibujado sobre datos vacíos)', () => {
        for (const clave of CLAVES_REPORTE) {
            expect(graficasReporte(clave, reporte(clave, []))).toBeNull()
        }
    })

    it('cada reporte de los fixtures pinta su gráfica arriba de la tabla', async () => {
        for (const clave of CLAVES_REPORTE) {
            const vista = await mountSuspended(PaginaReporte, { route: `/reportes/${clave}` })
            await esperar(() => expect(vista.find('[data-prueba="tabla-reporte"]').exists()).toBe(true))
            const html = vista.html()
            expect(html.indexOf('data-prueba="graficas-reporte"'), clave).toBeGreaterThan(-1)
            expect(html.indexOf('data-prueba="graficas-reporte"')).toBeLessThan(html.indexOf('data-prueba="tabla-reporte"'))
            vista.unmount()
        }
    })

    it('con error del reporte no hay gráfica, solo el aviso', async () => {
        simularFalla('GET /api/v1/reportes/ingresos', 502)
        const vista = await mountSuspended(PaginaReporte, { route: '/reportes/ingresos' })
        await esperar(() => expect(vista.find('[data-prueba="reporte-error"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="graficas-reporte"]').exists()).toBe(false)
    })

    it('estado de resultados, balance y lealtad llevan su gráfica', async () => {
        const resultados = await mountSuspended(PaginaResultados, { route: '/reportes/resultados' })
        await esperar(() => expect(resultados.find('[data-prueba="libro-graficas"]').exists()).toBe(true))
        await esperar(() => expect(resultados.find('[data-prueba="grafica-res-mes"]').exists()).toBe(true))
        const balance = await mountSuspended(PaginaBalance, { route: '/reportes/balance' })
        await esperar(() => expect(balance.find('[data-prueba="grafica-bal"]').exists()).toBe(true))
        expect(balance.get('[data-prueba="grafica-bal"]').text()).toContain('Pasivo + capital')
        const lealtad = await mountSuspended(PaginaLealtad, { route: '/reportes/lealtad' })
        await esperar(() => expect(lealtad.find('[data-prueba="graficas-reporte"]').exists()).toBe(true))
    })
})
