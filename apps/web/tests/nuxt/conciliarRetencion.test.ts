import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import PaginaExtracto from '~/pages/bancos/extractos/[id].vue'
import { esperar } from '../ayudas/esperar'

/**
 * B10 · conciliación con retenciones (tablero `PlanContaConciliar`, «Pareja con retención»): las
 * sugerencias del extracto marcan la línea que cuadra con lo que debe llegar de una factura de un
 * cliente agente retenedor de IVA; aceptar registra el pago con su retención por recibir y concilia.
 */
describe('B10 · pareja con retención', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
    })

    it('las sugerencias dicen con_retencion con la cuenta de la factura', async () => {
        const resultado = await useExtractos().sugerencias(2)
        expect(resultado.ok).toBe(true)
        if (!resultado.ok) {
            return
        }
        const linea = resultado.data.lineas.find(l => l.linea_id === 101)
        expect(linea?.nivel).toBe('con_retencion')
        expect(linea?.con_retencion[0]).toMatchObject({ factura_id: 9601, cliente_nombre: 'Hotel Posada del Valle', pendiente: '3360.00', retencion_iva: '54.00', retencion_isr: '0.00', a_recibir: '3306.00' })
        expect(resultado.data.resumen).toMatchObject({ con_retencion: 1, sin_pareja: 1, en_extracto: 2 })
        const otro = await useExtractos().sugerencias(1)
        expect(otro.ok && otro.data.lineas.every(l => l.nivel !== 'con_retencion')).toBe(true)
    })

    it('aceptar la pareja: pago con retención por recibir, factura pagada y línea conciliada', async () => {
        const ajena = await useExtractos().conciliarConRetencion(102, 9601, nuevaClaveIdempotencia())
        expect(!ajena.ok && ajena.problema.type).toBe('urn:argosisp:problema:sin_pareja_con_retencion')
        const hecha = await useExtractos().conciliarConRetencion(101, 9601, nuevaClaveIdempotencia())
        expect(hecha.ok).toBe(true)
        if (!hecha.ok) {
            return
        }
        expect(hecha.data.por_recibir).toHaveLength(1)
        expect(hecha.data.conciliacion).toMatchObject({ linea_id: 101, monto: '3306.00' })
        expect(bd.facturas.find(f => f.id === 9601)).toMatchObject({ estado: 'pagada', pagado: '3360.00' })
        expect(bd.pagos.find(p => p.id === hecha.data.pago_id)).toMatchObject({ metodo: 'deposito', monto: '3306.00', retenido: '54.00', por_recibir: [{ impuesto: 'iva', impuesto_codigo: 'RET_IVA_ESP', monto: '54.00' }] })
        const otraVez = await useExtractos().conciliarConRetencion(101, 9601, nuevaClaveIdempotencia())
        expect(!otraVez.ok && otraVez.problema.type).toBe('urn:argosisp:problema:linea_conciliada')
    })

    it('la pantalla: «Pareja con retención», la cuenta y «Registrar el pago y conciliar»', async () => {
        const vista = await mountSuspended(PaginaExtracto, { route: '/bancos/extractos/2' })
        await esperar(() => expect(vista.find('[data-con-retencion="101"]').exists()).toBe(true))
        await vista.find('[data-elegir-linea="101"]').trigger('click')
        await esperar(() => expect(vista.find('[data-prueba="pareja-retencion"]').exists()).toBe(true))
        const tarjeta = vista.find('[data-prueba="pareja-retencion"]')
        expect(tarjeta.text()).toContain('Coincide: el cliente retuvo IVA')
        expect(tarjeta.text()).toContain('Hotel Posada del Valle es agente retenedor de IVA')
        expect(vista.find('[data-prueba="pareja-a-recibir"]').text()).toBe('Q 3,306.00 · cuadra')
        expect(tarjeta.text()).toContain('IVA retenido por cobrar a la SAT')
        expect(tarjeta.text()).toContain('No cuenta contra tu tope de diferencias.')
        await vista.find('[data-prueba="pareja-registrar"]').trigger('click')
        await esperar(() => expect(vista.find('[data-prueba="avance-conciliacion"]').text()).toBe('1 de 2'))
        expect(vista.find('[data-con-retencion="101"]').exists()).toBe(false)
    })

    it('«No es esta» vuelve a lo registrado en Argos', async () => {
        const vista = await mountSuspended(PaginaExtracto, { route: '/bancos/extractos/2' })
        await esperar(() => expect(vista.find('[data-con-retencion="101"]').exists()).toBe(true))
        await vista.find('[data-elegir-linea="101"]').trigger('click')
        await esperar(() => expect(vista.find('[data-prueba="pareja-retencion"]').exists()).toBe(true))
        await vista.find('[data-prueba="pareja-descartar"]').trigger('click')
        await esperar(() => expect(vista.find('[data-prueba="pareja-retencion"]').exists()).toBe(false))
        expect(vista.find('[data-prueba="partidas-argos"]').exists()).toBe(true)
    })

    it('si las sugerencias fallan: aviso con «Reintentar», sin parejas inventadas', async () => {
        simularFalla('GET /api/v1/bancos/extractos/:id/sugerencias', 500)
        const vista = await mountSuspended(PaginaExtracto, { route: '/bancos/extractos/2' })
        await esperar(() => expect(vista.find('[data-prueba="problema-sugerencias"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="problema-sugerencias"]').text()).toContain('Reintentar')
        expect(vista.find('[data-con-retencion="101"]').exists()).toBe(false)
    })
})
