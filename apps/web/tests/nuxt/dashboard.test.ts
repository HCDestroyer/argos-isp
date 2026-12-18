import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'
import { meContabilidad, meLectura, meSoporte } from '~~/fixtures/auth/roles'
import { meAdmin, meCajero } from '~~/fixtures/auth/sesiones'
import { resumenDashboard } from '~~/fixtures/reportes/datos'
import PaginaInicio from '~/pages/index.vue'
import { esperar } from '../ayudas/esperar'

/** Inicio aprobado por el PM el 16 dic 2026 (tableros `Dashboard1216Final` y `Dashboard1216FinalMovil`). */
describe('inicio · utilidades', () => {
    it('series de 12 meses con el mes corto en el eje y el largo en el tooltip', () => {
        const series = seriesDashboard(resumenDashboard)
        expect(series.categorias).toHaveLength(12)
        expect(series.categorias.at(-1)).toBe('oct')
        expect(series.categoriasLargas.at(0)).toBe('noviembre 2025')
        expect(series.montos.map(s => s.id)).toEqual(['facturado', 'cobrado'])
        expect(series.montos[1]?.valores.at(-1)).toBe('61230.75')
        expect(series.conteos[0]?.valores.at(-1)).toBe(520)
    })

    it('pendiente del mes con decimal.js, nunca negativo, y porcentaje para la barra', () => {
        expect(pendienteMes({ facturado: '98450.00', cobrado: '61230.75' }).toFixed(2)).toBe('37219.25')
        expect(pendienteMes({ facturado: '100.10', cobrado: '120.00' }).toFixed(2)).toBe('0.00')
        expect(porcentajeCobranza(62.19)).toEqual({ texto: '62.19 %', barra: 62.19 })
        expect(porcentajeCobranza(130)).toEqual({ texto: '130 %', barra: 100 })
    })

    it('la actualización es la de la vista más vieja; null si ninguna se refrescó', () => {
        expect(actualizacionDashboard(resumenDashboard)).toBe('2026-10-16T17:31:45.000Z')
        expect(actualizacionDashboard({ actualizado_en: { resumen_mensual: null, resumen_cobros_diarios: null, resumen_servicios: null, resumen_cartera: null, resumen_promesas: null } })).toBeNull()
        expect(haySerie({ series: resumenDashboard.series.slice(0, 1) })).toBe(false)
        expect(haySerie(resumenDashboard)).toBe(true)
    })

    it('saludo y fecha en hora de Guatemala', () => {
        // 16 dic 2026, 11:31 en Guatemala (UTC−6).
        const momento = new Date('2026-12-16T17:31:00Z')
        expect(saludoInicio('Angel Castillo', momento)).toBe('Buenos días, Angel')
        expect(saludoInicio(null, new Date('2026-12-17T02:00:00Z'))).toBe('Buenas noches')
        expect(fechaInicio(momento)).toBe('Miércoles 16 de diciembre')
        expect(fechaInicio(momento, true)).toBe('mié 16 dic')
    })

    it('Cobro compara con el mismo tramo del mes anterior; sin base no hay tendencia', () => {
        expect(tramoMesAnterior('2026-12-16')).toEqual({ desde: '2026-11-01', hasta: '2026-11-16', etiqueta: '16 nov' })
        expect(tramoMesAnterior('2026-03-31')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28', etiqueta: '28 feb' })
        expect(tramoMesAnterior('2026-01-10').desde).toBe('2025-12-01')
        expect(variacionMonto('185010.00', '180664.00')).toEqual({ texto: '+2.4 %', direccion: 'sube' })
        expect(variacionMonto('90.00', '100.00')).toEqual({ texto: '−10.0 %', direccion: 'baja' })
        expect(variacionMonto('100.00', '100.00')).toEqual({ texto: '0 %', direccion: 'igual' })
        expect(variacionMonto('100.00', '0.00')).toBeNull()
        expect(variacionMonto('100.00', null)).toBeNull()
    })

    it('altas y bajas del mes, línea de neto acumulado y lo vencido hace más de 60 días', () => {
        const filas = [
            { periodo: '2026-11', altas: 10, bajas: 2, neto: 8 },
            { periodo: '2026-12', altas: 21, bajas: 8, neto: 13 },
        ]
        expect(altasBajasDelMes(filas, '2026-12')).toEqual({ altas: 21, bajas: 8, neto: 13 })
        expect(altasBajasDelMes(filas, '2026-10')).toBeNull()
        expect(netoAcumulado(filas)).toEqual([8, 21])
        expect(vencidoMas60({ dias_61_90: '15000.00', dias_mas_90: '9270.00' })?.toFixed(2)).toBe('24270.00')
        expect(vencidoMas60({ dias_61_90: null, dias_mas_90: '1.00' })).toBeNull()
        expect(partesServicios({ activos: 0, limitados: 0, suspendidos: 0 })).toBeNull()
        expect(resumenVacio({ servicios: { activos: 0, limitados: 0, suspendidos: 0, retirados: 0 }, series: resumenDashboard.series.slice(0, 1) })).toBe(true)
        expect(resumenVacio(resumenDashboard)).toBe(false)
    })

    it('routers: primero el que falla, luego los sin medir y los en línea; sin inactivos ni unidos', () => {
        const base = { activo: true, unido_a_id: null }
        const c = contactoRouters([
            { ...base, id: 1, nombre: 'MK Centro', en_linea: true, ultimo_contacto: '2026-12-16T17:30:00Z' },
            { ...base, id: 2, nombre: 'MK Sur', en_linea: null, ultimo_contacto: null },
            { ...base, id: 3, nombre: 'MK Norte', en_linea: false, ultimo_contacto: '2026-12-16T15:14:00Z' },
            { ...base, id: 4, nombre: 'Viejo', activo: false, en_linea: false, ultimo_contacto: null },
            { ...base, id: 5, nombre: 'Duplicado', unido_a_id: 1, en_linea: false, ultimo_contacto: null },
        ])
        expect(c.ordenados.map(r => r.nombre)).toEqual(['MK Norte', 'MK Sur', 'MK Centro'])
        expect({ total: c.total, enLinea: c.enLinea, caidos: c.caidos.length, sinMedir: c.sinMedir }).toEqual({ total: 3, enLinea: 1, caidos: 1, sinMedir: 1 })
        const ahora = Date.parse('2026-12-16T17:31:00Z')
        expect(duracionDesde('2026-12-16T15:14:00Z', ahora)).toBe('2 h 17 min')
        expect(duracionDesde('2026-12-13T13:31:00Z', ahora)).toBe('3 d 4 h')
        expect(detalleRouterInicio(c.ordenados[0]!, ahora)).toBe('Desde las 09:14 (hace 2 h 17 min)')
        expect(detalleRouterInicio(c.ordenados[1]!, ahora)).toBe('Sin RADIUS ni sondeo todavía')
        expect(detalleRouterInicio(c.ordenados[2]!, ahora)).toBe('Último contacto hace 1 min')
        expect(detalleRouterInicio({ ...c.ordenados[0]!, servicios_activos: 96 }, ahora)).toBe('Desde las 09:14 (hace 2 h 17 min) · 96 servicios')
        expect(detalleRouterInicio({ ...c.ordenados[2]!, servicios_activos: 1 }, ahora)).toBe('Último contacto hace 1 min · 1 servicio')
    })

    it('servicios de la red: sin navegar por los routers caídos, conectados y % en línea (A1)', () => {
        const r = (en_linea: boolean | null, activos: number, pppoe: number, conectados: number) => ({ en_linea, servicios_activos: activos, servicios_pppoe_activos: pppoe, servicios_conectados: conectados })
        expect(serviciosRed([r(false, 96, 90, 0), r(true, 312, 300, 291), r(null, 41, 0, 0)])).toEqual({ sinNavegar: 96, conectados: 291, pctEnLinea: 74 })
        expect(serviciosRed([r(true, 5, 0, 0)])).toEqual({ sinNavegar: 0, conectados: 0, pctEnLinea: null })
        // API anterior, sin los campos: «—», nunca un cero inventado.
        expect(serviciosRed([{ en_linea: false }])).toEqual({ sinNavegar: null, conectados: null, pctEnLinea: null })
        expect(periodoAnterior('2026-01')).toBe('2025-12')
        expect(periodoAnterior('2026-12')).toBe('2026-11')
    })

    it('«Para hoy» va en rojo primero, luego ámbar e informativo', () => {
        const p = (clave: string, tono: TonoPendiente): PendienteHoy => ({ clave, tono, icono: '', titulo: clave, detalle: '', accion: 'Ver', to: '/', permiso: 'promesas.ver' })
        expect(ordenarPendientes([p('a', 'info'), p('b', 'aviso'), p('c', 'error'), p('d', 'aviso')]).map(x => x.clave)).toEqual(['c', 'b', 'd', 'a'])
        expect(fallosColas({ componentes: bd.sistema.salud.componentes })).toEqual({ fallidos: 2, colas: ['notify-envios'] })
        expect(fallosColas(null)).toBeNull()
    })
})

describe('inicio · pantalla', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
    })

    it('admin: franja, los 4 contadores arriba, «Para hoy», pagos, gráficas y las dos saludes', async () => {
        const vista = await mountSuspended(PaginaInicio, { route: '/' })
        await esperar(() => expect(vista.find('[data-prueba="contador-cobro"]').attributes('data-estado')).toBe('datos'))
        await esperar(() => expect(vista.find('[data-prueba="contador-red"]').attributes('data-estado')).toBe('datos'))
        expect(vista.find('[data-orden]').attributes('data-orden')).toBe('contadores')
        // Franja compacta: sin Cobrar ni accesos.
        const franja = vista.find('[data-prueba="bienvenida"]')
        expect(franja.text()).toContain('Ana')
        expect(franja.text()).not.toContain('Cobrar')
        expect(vista.find('[data-prueba="accesos-rapidos-tarjeta"]').exists()).toBe(false)

        const cobro = vista.find('[data-prueba="contador-cobro"]')
        expect(cobro.text()).toContain('Q 61,230.75')
        expect(cobro.text()).toContain('octubre')
        expect(cobro.text()).toContain('Cobrado el 62.19 % de Q 98,450.00 facturado · faltan Q 37,219.25')
        expect(cobro.find('[data-prueba="cobro-hoy"]').text()).toContain('Q 4,380.00 · 19 pagos')
        expect(cobro.find('[data-prueba="cobro-facturas"]').text()).toContain('520 emitidas')

        const cartera = vista.find('[data-prueba="contador-cartera"]')
        expect(cartera.text()).toContain('Q 15,840.50')
        expect(cartera.text()).toContain('64 facturas de 41 clientes · por cobrar en total Q 52,059.75')
        expect(cartera.find('[data-prueba="cartera-promesas"]').text()).toContain('7 · Q 2,135.00')
        // Tendencia contra el cierre del mes anterior (A1): que suba es malo.
        expect(cartera.find('[data-prueba="contador-tendencia"]').text()).toContain('+6.4 % vs. fin de sep.')
        expect(cartera.find('[data-prueba="contador-tendencia"]').classes().join(' ')).toContain('error')
        expect(cartera.find('[data-prueba="linea-tendencia"]').exists()).toBe(true)

        const servicios = vista.find('[data-prueba="contador-servicios"]')
        expect(servicios.find('[data-prueba="contador-valor"]').text()).toBe('412')
        expect(servicios.find('[data-prueba="contador-valor"]').attributes('href')).toBe('/servicios?estado=activo')
        expect(servicios.find('[data-prueba="servicios-limitado"]').text()).toContain('18')
        expect(servicios.find('[data-prueba="servicios-limitado"]').attributes('href')).toBe('/servicios?estado=limitado')
        expect(servicios.find('[data-prueba="servicios-suspendido"]').text()).toContain('37')
        expect(servicios.find('[data-prueba="servicios-retirado"]').text()).toContain('9')
        await esperar(() => expect(servicios.find('[data-prueba="servicios-altas"]').text()).toContain('2 · 4'))
        expect(servicios.find('[data-prueba="contador-tendencia"]').text()).toContain('−2 en el mes')

        // Red: solo el contador (qué router falla va abajo), con los servicios por router de A1.
        const red = vista.find('[data-prueba="contador-red"]')
        expect(red.find('[data-prueba="contador-valor"]').text()).toBe('1 de 3')
        expect(red.find('[data-prueba="contador-tendencia"]').text()).toContain('1 sin respuesta')
        expect(red.text()).not.toContain('CCR-Mixco')
        const enMixco = bd.servicios.filter(s => s.router_id === 2 && (s.estado === 'activo' || s.estado === 'limitado')).length
        expect(red.find('[data-prueba="contador-detalle"]').text()).toContain(`${enMixco} ${enMixco === 1 ? 'servicio' : 'servicios'} sin navegar`)
        expect(red.find('[data-prueba="red-conectados"]').text()).toMatch(/\d/)
        expect(red.classes()).toContain('contador-acento')

        // «Para hoy»: el router y la cola en rojo primero.
        const hoy = vista.find('[data-prueba="para-hoy"]')
        await esperar(() => expect(hoy.find('[data-prueba="pendiente-routers"]').exists()).toBe(true))
        await esperar(() => expect(hoy.find('[data-prueba="pendiente-colas"]').exists()).toBe(true))
        const claves = hoy.findAll('li').map(li => li.attributes('data-tono'))
        expect(claves.indexOf('aviso') === -1 || claves.lastIndexOf('error') < claves.indexOf('aviso')).toBe(true)
        expect(hoy.find('[data-prueba="pendiente-routers"]').text()).toContain('1 router sin respuesta')
        expect(hoy.find('[data-prueba="pendiente-routers"]').text()).toContain('CCR-Mixco')
        expect(hoy.find('[data-prueba="pendiente-routers"]').text()).toContain('Abrir')
        expect(hoy.find('[data-prueba="pendiente-colas"]').text()).toContain('2 trabajos fallaron en la cola')

        expect(vista.find('[data-prueba="ultimos-pagos"]').exists()).toBe(true)
        expect(vista.find('[data-prueba="grafica-montos"]').exists()).toBe(true)
        expect(vista.find('[data-prueba="grafica-conteos"]').exists()).toBe(true)

        // Salud de los routers: primero el que falla, con «Abrir».
        const routers = vista.find('[data-prueba="salud-routers"]')
        expect(routers.findAll('li')[0]?.attributes('data-estado')).toBe('caido')
        expect(routers.findAll('li')[0]?.text()).toContain('CCR-Mixco')
        expect(routers.findAll('li')[0]?.text()).toContain('Sin respuesta')
        expect(routers.findAll('li')[0]?.text()).toMatch(/· \d+ servicios?/)
        expect(routers.find('[data-prueba="salud-routers-chip"]').text()).toContain('1 de 3 sin respuesta')
        expect(routers.find('[data-prueba="salud-routers-todos"]').text()).toContain('Ver los 3 routers')
        // Salud del sistema: RADIUS, CoA y cortes, sin el renglón de routers.
        const sistema = vista.find('[data-prueba="salud-sistema"]')
        await esperar(() => expect(sistema.text()).toContain('RADIUS, CoA y cortes'))
        expect(sistema.text()).not.toContain('Red, RADIUS y CoA')
    })

    it('con error del resumen: alerta con Reintentar en lugar de contadores y gráficas, sin ningún total', async () => {
        simularFalla('GET /api/v1/dashboard/resumen', 503)
        const vista = await mountSuspended(PaginaInicio, { route: '/' })
        await esperar(() => expect(vista.find('[data-prueba="tablero-error"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="tablero-error"]').text()).toContain('No se pudieron leer los indicadores')
        expect(vista.find('[data-prueba="tablero-error"]').text()).toContain('Reintentar')
        expect(vista.find('[data-prueba="fila-contadores"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="graficas-inicio"]').exists()).toBe(false)
        // «Para hoy», los pagos y las saludes siguen: vienen de otras lecturas.
        expect(vista.find('[data-prueba="para-hoy"]').exists()).toBe(true)
        expect(vista.find('[data-prueba="salud-routers"]').exists()).toBe(true)
        const sinPagos = vista.text().replace(vista.find('[data-prueba="ultimos-pagos"]').text(), '')
        expect(sinPagos).not.toContain('Q ')
    })

    it('empresa nueva: qué va a aparecer en lugar de los contadores y las gráficas, sin ceros', async () => {
        const original = structuredClone(resumenDashboard)
        resumenDashboard.servicios = { activos: 0, limitados: 0, suspendidos: 0, retirados: 0 }
        resumenDashboard.series = resumenDashboard.series.map(m => ({ ...m, facturado: '0.00', cobrado: '0.00', facturas: 0, pagos: 0, vencido: '0.00' }))
        try {
            const vista = await mountSuspended(PaginaInicio, { route: '/' })
            await esperar(() => expect(vista.find('[data-prueba="tablero-vacio"]').exists()).toBe(true))
            expect(vista.find('[data-prueba="tablero-vacio"]').text()).toContain('Aquí verás cobro, cartera, servicios y red')
            expect(vista.find('[data-prueba="contador-cobro"]').exists()).toBe(false)
            expect(vista.find('[data-prueba="graficas-inicio"]').exists()).toBe(false)
        }
        finally {
            Object.assign(resumenDashboard, original)
        }
    })

    it('soporte: si falla el conteo por estado, Servicios dice el error con Reintentar y no inventa números', async () => {
        useUsuarioActual().value = meSoporte
        simularFalla('GET /api/v1/servicios/por-estado', 500)
        const vista = await mountSuspended(PaginaInicio, { route: '/' })
        const servicios = vista.find('[data-prueba="contador-servicios"]')
        await esperar(() => expect(servicios.attributes('data-estado')).toBe('error'))
        expect(servicios.text()).toContain('No se pudieron leer los servicios')
        expect(servicios.text()).toContain('Reintentar')
        expect(servicios.find('[data-prueba="contador-valor"]').exists()).toBe(false)
    })

    it('si falla la lectura de routers, Red y Salud de los routers lo dicen con Reintentar; lo demás sigue', async () => {
        simularFalla('GET /api/v1/routers', 500)
        const vista = await mountSuspended(PaginaInicio, { route: '/' })
        await esperar(() => expect(vista.find('[data-prueba="contador-red"]').attributes('data-estado')).toBe('error'))
        expect(vista.find('[data-prueba="contador-red"] [data-prueba="contador-error"]').text()).toContain('Reintentar')
        expect(vista.find('[data-prueba="contador-red"] [data-prueba="contador-valor"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="salud-routers-error"]').text()).toContain('No se pudo leer el estado de los routers')
        await esperar(() => expect(vista.find('[data-prueba="contador-cobro"]').attributes('data-estado')).toBe('datos'))
        expect(vista.find('[data-prueba="pendiente-routers"]').exists()).toBe(false)
    })

    it('contabilidad: «Para hoy» primero; Cobro, Cartera y Servicios sin Red ni salud de routers', async () => {
        useUsuarioActual().value = meContabilidad
        const vista = await mountSuspended(PaginaInicio, { route: '/' })
        await esperar(() => expect(vista.find('[data-prueba="contador-cobro"]').attributes('data-estado')).toBe('datos'))
        expect(vista.find('[data-orden]').attributes('data-orden')).toBe('para-hoy')
        expect(vista.find('[data-prueba="contador-cartera"]').exists()).toBe(true)
        expect(vista.find('[data-prueba="contador-servicios"]').exists()).toBe(true)
        expect(vista.find('[data-prueba="contador-red"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="salud-routers"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="salud-sistema"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="fila-salud"]').exists()).toBe(false)
    })

    it('soporte: Red y Salud de los routers (a lo ancho) sin Cobro ni Cartera', async () => {
        useUsuarioActual().value = meSoporte
        const vista = await mountSuspended(PaginaInicio, { route: '/' })
        await esperar(() => expect(vista.find('[data-prueba="contador-red"]').attributes('data-estado')).toBe('datos'))
        expect(vista.find('[data-prueba="contador-cobro"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="contador-cartera"]').exists()).toBe(false)
        // Sin `reportes.ver`, Servicios sale de `GET /servicios/por-estado` (A1).
        const servicios = vista.find('[data-prueba="contador-servicios"]')
        await esperar(() => expect(servicios.attributes('data-estado')).toBe('datos'))
        expect(servicios.text()).toContain('Servicios')
        const activos = bd.servicios.filter(s => s.estado === 'activo').length
        expect(servicios.find('[data-prueba="contador-valor"]').text()).toBe(String(activos))
        expect(servicios.find('[data-prueba="servicios-instalaciones"]').exists()).toBe(true)
        expect(vista.find('[data-prueba="graficas-inicio"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="salud-sistema"]').exists()).toBe(false)
        // Con un solo permiso de salud, esa tarjeta ocupa la fila entera.
        expect(vista.find('[data-prueba="fila-salud"]').classes().join(' ')).not.toContain('grid-cols')
        await esperar(() => expect(vista.find('[data-prueba="pendiente-routers"]').text()).toContain('Abrir'))
    })

    it('lectura: «Para hoy» sin botones que cambien algo (solo la flecha para ver)', async () => {
        useUsuarioActual().value = meLectura
        const vista = await mountSuspended(PaginaInicio, { route: '/' })
        await esperar(() => expect(vista.find('[data-prueba="pendiente-routers"]').exists()).toBe(true))
        const router = vista.find('[data-prueba="pendiente-routers"]')
        expect(router.text()).not.toContain('Abrir')
        expect(router.find('a[aria-label^="Ver:"]').exists()).toBe(true)
        // Sin `sistema.ver_salud`, ni la tarjeta ni la falla de la cola.
        expect(vista.find('[data-prueba="pendiente-colas"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="salud-sistema"]').exists()).toBe(false)
    })

    it('el cajero no ve montos: sin reportes.ver no pide el resumen (Servicios sale del conteo por estado)', async () => {
        sesionFixture('fixture-cajero')
        useUsuarioActual().value = meCajero
        const vista = await mountSuspended(PaginaInicio, { route: '/' })
        await esperar(() => expect(vista.find('[data-prueba="para-hoy"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="contador-cobro"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="contador-cartera"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="graficas-inicio"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="tablero-error"]').exists()).toBe(false)
    })
})
