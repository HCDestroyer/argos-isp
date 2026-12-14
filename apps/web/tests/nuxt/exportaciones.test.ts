import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import UApp from '@nuxt/ui/components/App.vue'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'
import { meAdmin, meCajero } from '~~/fixtures/auth/sesiones'
import PaginaRespaldos from '~/pages/configuracion/respaldos/index.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Pestaña Exportar de Respaldos e importación (API de A6, fase X de
 * `contratos/respaldos-y-migracion.md` §5.2), con el patrón de la lista de Respaldos: lista de la
 * empresa activa con estado, fecha, filas y tamaño; «Exportar datos de esta empresa» (nivel 0) y su
 * seguimiento hasta «Lista»; descargar (nivel 1); fallida con «Reintentar»; «Elige una empresa» sin
 * empresa activa; error visible con «Reintentar» y ninguna fila.
 */
function enApp(componente: Component) {
    return defineComponent({ render: () => h(UApp, null, { default: () => h(componente) }) })
}

const montadas: { unmount: () => void }[] = []
const RUTA = '/configuracion/respaldos?pestana=exportar'

async function montar() {
    const vista = await mountSuspended(enApp(PaginaRespaldos), { route: RUTA, attachTo: document.body })
    montadas.push(vista)
    await flushPromises()
    return vista
}

function enBody(prueba: string): HTMLElement | null {
    return document.body.querySelector<HTMLElement>(`[data-prueba="${prueba}"]`)
}

function boton(texto: string): HTMLButtonElement | undefined {
    return [...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === texto)
}

function fila(id: number): string {
    return document.body.querySelector(`[data-exportacion="${id}"]`)?.closest('tr')?.textContent ?? ''
}

beforeEach(async () => {
    reiniciarFixtures()
    sesionFixture('fixture-admin')
    useUsuarioActual().value = meAdmin
    await flushPromises()
    useEmpresaActiva().eleccion.value = 1
})

afterEach(() => {
    sesionFixture(null)
    useUsuarioActual().value = null
    useEmpresaActiva().eleccion.value = null
    localStorage.clear()
    vi.restoreAllMocks()
    for (const vista of montadas.splice(0)) {
        vista.unmount()
    }
    document.body.innerHTML = ''
})

describe('Exportar', () => {
    it('la lista de la empresa con estado, fecha, filas y tamaño; qué lleva y qué no', async () => {
        await montar()
        await esperar(() => expect(enBody('tabla-exportaciones')).not.toBeNull())
        expect(enBody('pestanas-ajuste')?.textContent).not.toContain('Pronto')
        expect(document.body.textContent).not.toContain('Próximamente')
        expect(document.body.textContent).toContain('Exportaciones de ArgosNet')
        expect([...document.body.querySelectorAll('[data-exportacion]')].map(e => e.getAttribute('data-exportacion'))).toEqual(['3', '2', '1'])
        expect(fila(3)).toContain('13 dic 2026')
        expect(fila(3)).toContain('09:20')
        expect(fila(3)).toContain('Lista')
        expect(fila(3)).toContain('312 clientes · 340 servicios')
        expect(fila(3)).toContain('8,504')
        expect(fila(3)).toContain('2.4 MB')
        expect(fila(2)).toContain('Falló')
        expect(fila(2)).toContain('Sin espacio libre en el servidor')
        expect(fila(1)).toContain('Expirada')
        const incluye = enBody('exportar-incluye')?.textContent ?? ''
        expect(incluye).toContain('Clientes, servicios, routers')
        expect(incluye).toContain('Facturas, pagos, promesas y el saldo')
        expect(incluye).toContain('El libro contable, cajas, bancos ni la facturación electrónica (FEL)')
        expect(incluye).toContain('Adjuntos')
        expect(incluye).toContain('Contraseñas PPPoE')
        expect(enBody('nota-configuracion')?.textContent).toContain('Solo el admin exporta y descarga.')
        expect(enBody('exportar-ahora')?.hasAttribute('disabled')).toBe(false)
    })

    it('«Exportar datos de esta empresa» sin confirmar: en cola, se sigue sola y avisa al quedar lista', async () => {
        await montar()
        await esperar(() => expect(enBody('exportar-ahora')?.hasAttribute('disabled')).toBe(false))
        enBody('exportar-ahora')?.click()
        await esperar(() => expect(bd.exportaciones.some(e => e.empresa_id === 1 && e.estado === 'en_cola')).toBe(true))
        expect(bd.acciones.at(-1)).toMatchObject({ accion: 'exportar.datos', entidad_tipo: 'exportacion' })
        await esperar(() => expect(document.body.textContent).toContain('Exportación pedida'))
        await esperar(() => expect(enBody('motivo-sin-exportar')?.textContent).toBe('Ya hay una exportación en curso'))
        expect(enBody('exportar-ahora')?.hasAttribute('disabled')).toBe(true)
        expect(document.body.querySelector('[data-exportacion="4"]')).not.toBeNull()
        await esperar(() => expect(document.body.querySelector('[data-exportacion="4"]')?.getAttribute('data-estado')).toBe('lista'), { timeout: 15_000 })
        await esperar(() => expect(document.body.textContent).toContain('Exportación lista'))
        expect(enBody('exportar-ahora')?.hasAttribute('disabled')).toBe(false)
    }, 30_000)

    it('409 `exportacion_en_curso`: el aviso y la lista releída', async () => {
        await montar()
        await esperar(() => expect(enBody('exportar-ahora')?.hasAttribute('disabled')).toBe(false))
        // Otra persona la pidió mientras tanto.
        bd.exportaciones.push({ ...bd.exportaciones[2]!, id: 9, estado: 'generando', solicitada_en: new Date().toISOString(), descargable: false })
        enBody('exportar-ahora')?.click()
        await esperar(() => expect(document.body.textContent).toContain('Ya hay una exportación en curso'))
        await esperar(() => expect(document.body.querySelector('[data-exportacion="9"]')).not.toBeNull())
    })

    it('descargar pide confirmar con resumen y consecuencia (nivel 1) y baja el .zip con la empresa', async () => {
        const crear = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:exportacion')
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
        await montar()
        await esperar(() => expect(enBody('descargar-exportacion')).not.toBeNull())
        enBody('descargar-exportacion')?.click()
        await esperar(() => expect(enBody('resumen-confirmacion')?.textContent).toContain('SHA-256'))
        expect(document.body.textContent).toContain('¿Descargar la exportación del 13 dic 2026 · 09:20?')
        expect(enBody('resumen-confirmacion')?.textContent).toContain('argosisp-e1-')
        expect(enBody('efecto-confirmacion')?.textContent).toContain('No trae contraseñas')
        boton('Descargar 2.4 MB')?.click()
        await esperar(() => expect(crear).toHaveBeenCalled())
        expect(bd.acciones.at(-1)).toMatchObject({ accion: 'exportaciones.descargar', entidad_id: 3 })
    })

    it('el detalle trae las filas de cada archivo, los totales y el SHA-256', async () => {
        await montar()
        await esperar(() => expect(document.body.querySelector('[data-exportacion="3"]')).not.toBeNull())
        ;(document.body.querySelector('[data-exportacion="3"]')?.closest('tr') as HTMLElement | null)?.click()
        await esperar(() => expect(enBody('detalle-exportacion')).not.toBeNull())
        expect(enBody('filas-exportacion')?.textContent).toContain('Facturas')
        expect(enBody('filas-exportacion')?.textContent).toContain('3,904')
        expect(enBody('totales-exportacion')?.textContent).toContain('Q 18,450.00')
        expect(enBody('sha-exportacion')?.textContent).toContain('9c1ea7a7…')
    })

    it('una fallida ofrece «Reintentar», que pide otra', async () => {
        await montar()
        await esperar(() => expect(enBody('reintentar-exportacion')).not.toBeNull())
        enBody('reintentar-exportacion')?.click()
        await esperar(() => expect(bd.exportaciones.filter(e => e.empresa_id === 1)).toHaveLength(4))
    })

    it('otra empresa sin exportaciones: el vacío con su botón', async () => {
        useEmpresaActiva().eleccion.value = 2
        await montar()
        await esperar(() => expect(enBody('exportaciones-vacio')?.textContent).toContain('Aún no has exportado Fibra del Sur'))
        expect(enBody('tabla-exportaciones')).toBeNull()
    })

    it('sin empresa activa («Todas»): «Elige una empresa», nada pedido y el botón apagado', async () => {
        useEmpresaActiva().eleccion.value = 'todas'
        await montar()
        await esperar(() => expect(enBody('exportar-sin-empresa')?.textContent).toContain('Elige una empresa'))
        expect(enBody('tabla-exportaciones')).toBeNull()
        expect(enBody('motivo-sin-exportar')?.textContent).toBe('Elige una empresa')
        expect(enBody('exportar-ahora')?.hasAttribute('disabled')).toBe(true)
        // Al elegir una, la lista se lee sola.
        useEmpresaActiva().eleccion.value = 1
        await esperar(() => expect(enBody('tabla-exportaciones')).not.toBeNull())
    })

    it('si la lista no se puede leer: «Reintentar» y ninguna fila', async () => {
        simularFalla('GET /api/v1/exportaciones', 503)
        await montar()
        await esperar(() => expect(enBody('exportaciones-error')).not.toBeNull())
        expect(boton('Reintentar')).toBeDefined()
        expect(enBody('tabla-exportaciones')).toBeNull()
        expect(enBody('exportar-ahora')?.hasAttribute('disabled')).toBe(true)
    })

    it('sin `exportar.datos` la pestaña no aparece', async () => {
        useUsuarioActual().value = { ...meAdmin, permisos: meAdmin.permisos.filter(p => p !== 'exportar.datos') }
        await montar()
        await esperar(() => expect(enBody('pestanas-ajuste')).not.toBeNull())
        expect(enBody('pestanas-ajuste')?.textContent).not.toContain('Exportar')
        expect(meCajero.permisos).not.toContain('exportar.datos')
    })
})

describe('exportaciones · textos', () => {
    it('estados, filas y el motivo del botón', () => {
        const [expirada, fallida, lista] = bd.exportaciones
        expect(lista && estadoExportacion(lista)).toMatchObject({ etiqueta: 'Lista', color: 'success', nota: '312 clientes · 340 servicios' })
        expect(fallida && estadoExportacion(fallida)).toMatchObject({ etiqueta: 'Falló', color: 'error' })
        expect(expirada && estadoExportacion(expirada)).toMatchObject({ etiqueta: 'Expirada', color: 'neutral' })
        expect(lista && filasExportacion(lista)).toBe(8504)
        expect(fallida && filasExportacion(fallida)).toBeNull()
        expect(formatearTamanoExportacion(2_412_000)).toBe('2.4 MB')
        expect(formatearTamanoExportacion(31_200_000)).toBe('31 MB')
        expect(formatearTamanoExportacion(1_840_000_000)).toBe('1.84 GB')
        expect(causaFalloExportacion('exportacion_muy_grande')).toBe('El archivo pasaría de 4 GB')
        expect(motivoSinExportarDe(null, [])).toBe('Elige una empresa')
        expect(motivoSinExportarDe(1, [{ estado: 'generando' }])).toBe('Ya hay una exportación en curso')
        expect(motivoSinExportarDe(1, bd.exportaciones)).toBeNull()
    })

    it('la bitácora nombra las acciones de la exportación', () => {
        for (const accion of ['exportar.datos', 'exportaciones.solicitar', 'exportaciones.iniciar', 'exportaciones.terminar', 'exportaciones.descargar']) {
            expect(ACCIONES_TRADUCIDAS.has(accion)).toBe(true)
        }
        expect(ENTIDADES_BITACORA.exportacion?.etiqueta).toBe('Exportación de datos')
    })
})
