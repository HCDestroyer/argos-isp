import { mountSuspended } from '@nuxt/test-utils/runtime'
import Decimal from 'decimal.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin, meCajero } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import CajaCierreModal from '~/components/CajaCierreModal.vue'
import { esperar } from '../ayudas/esperar'

/** Rol con `cajas.recibir_entrega` y una supervisora de la empresa 1 que lo tiene (como Marta en PlanCajas). */
function agregarSupervisora(): number {
    const rolId = Math.max(...bd.roles.map(r => r.id)) + 1
    bd.roles.push({ id: rolId, nombre: 'supervisora', descripcion: null, base: false, permisos: ['cajas.ver', 'cajas.recibir_entrega'], version: 1, created_at: '2026-09-01T15:00:00.000Z', updated_at: '2026-09-01T15:00:00.000Z' })
    const id = Math.max(...bd.usuarios.map(u => u.id)) + 1
    bd.usuarios.push({ id, nombre: 'Marta Gómez', email: 'marta@argos.test', activo: true, roles: [{ role_id: rolId, rol: 'supervisora', alcance_tipo: null, alcance_id: null }], alcance_global: false, empresas: [1], version: 1, created_at: '2026-09-01T15:00:00.000Z', updated_at: '2026-09-01T15:00:00.000Z' })
    return id
}

function boton(prueba: string): HTMLButtonElement {
    const el = document.body.querySelector<HTMLButtonElement>(`[data-prueba="${prueba}"]`)
    if (!el) {
        throw new Error(`Falta ${prueba}`)
    }
    return el
}

/**
 * Cierre del turno con el paso «Entregar» (decisión del PM del 29 nov, tablero PlanCajas): fondo
 * fijo que queda, lo que se entrega, solo a quien puede recibir efectivo o «Lo deposito yo».
 */
describe('cerrar el turno · paso 3 de 3: entregar', () => {
    beforeEach(() => {
        reiniciarFixtures()
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
    })

    it('reparte lo contado entre el fondo fijo y la entrega, como CerrarCaja', () => {
        expect(repartoCierre(new Decimal('3050'), new Decimal('200')).entrega.toFixed(2)).toBe('2850.00')
        const corto = repartoCierre(new Decimal('150'), new Decimal('200'))
        expect([corto.fondo.toFixed(2), corto.entrega.toFixed(2)]).toEqual(['150.00', '0.00'])
    })

    it('GET /cajas/receptores: el cajero ve a quienes pueden recibir efectivo de la empresa de la caja', async () => {
        sesionFixture('fixture-cajero')
        const marta = agregarSupervisora()
        const receptores = await useCustodia().receptores(1)
        expect(receptores.ok && receptores.data).toEqual({
            data: [
                { id: meAdmin.id, nombre: meAdmin.nombre, rol: 'admin' },
                { id: marta, nombre: 'Marta Gómez', rol: 'supervisora' },
            ],
            autoentrega: true,
        })
        expect(receptores.ok && receptores.data.data.map(etiquetaReceptor)).toEqual(['Ana Administradora · Admin', 'Marta Gómez · Supervisora'])
        sesionFixture('fixture-admin')
        const sinCaja = await useCustodia().receptores(999)
        expect(!sinCaja.ok && sinCaja.problema.status).toBe(404)
    })

    it('la API (fixture) valida a quién se entrega y deja la entrega por recibir', async () => {
        sesionFixture('fixture-admin')
        const marta = agregarSupervisora()
        const sinPermiso = await useCajas().cerrar(1, { contado: '1000.00', motivo: 'Conteo de prueba', entregado_a: meCajero.id }, 'c-1')
        expect(!sinPermiso.ok && sinPermiso.problema.type).toBe('urn:argosisp:problema:receptor_sin_permiso')
        const cerrado = await useCajas().cerrar(1, { contado: '1000.00', motivo: 'Conteo de prueba', entregado_a: marta }, 'c-2')
        expect(cerrado.ok && cerrado.data).toMatchObject({ fondo_siguiente: '200.00', entregado_monto: '800.00', entregado_a: marta })
        expect(bd.efectivo.entregas.at(-1)).toMatchObject({ caja_id: 1, monto: '800.00', recibe_id: marta, autoentrega: false, estado: 'por_recibir', origen: 'cierre' })
    })

    it('«Lo deposito yo» apagado responde 422 autoentrega_apagada', async () => {
        sesionFixture('fixture-admin')
        bd.efectivo.ajustes.push({ empresa_id: 1, fondo_cobros: '200.00', custodia_plazo_dias: 1, custodia_tope: '5000.00', autoentrega: false, fondo_caja_chica: '2000.00', de_fabrica: false, version: 1, updated_at: '2026-11-01T15:00:00.000Z' })
        const apagada = await useCajas().cerrar(1, { contado: '1000.00', motivo: 'Conteo de prueba', entregado_a: meAdmin.id }, 'c-3')
        expect(!apagada.ok && apagada.problema.type).toBe('urn:argosisp:problema:autoentrega_apagada')
    })

    it('con «Lo deposito yo» como única opción, ya queda elegida y el efectivo pasa a su custodia', async () => {
        sesionFixture('fixture-cajero')
        useUsuarioActual().value = meCajero
        // Nadie más puede recibir: solo queda «Lo deposito yo».
        const admin = bd.usuarios.find(u => u.id === meAdmin.id)
        expect(admin).toBeDefined()
        admin!.activo = false
        const caja = bd.cajas.find(c => c.id === 1)
        expect(caja).toBeDefined()
        await mountSuspended(CajaCierreModal, { props: { caja: caja!, open: true } })
        await esperar(() => expect(document.body.querySelector('[data-prueba="cierre-paso-contar"]')).not.toBeNull())
        const billete = document.body.querySelector<HTMLInputElement>('input[aria-label="Cantidad de Q 200 (billete)"]')
        expect(billete).not.toBeNull()
        billete!.value = '5'
        billete!.dispatchEvent(new Event('input'))
        await esperar(() => expect(document.body.querySelector('[data-prueba="cierre-contado"]')?.textContent).toContain('Q 1,000.00'))
        boton('cierre-revisar').click()
        await esperar(() => expect(document.body.querySelector('[data-prueba="cierre-paso-revisar"]')).not.toBeNull())
        if (document.body.querySelector('[data-prueba="cierre-motivo"]')) {
            ;[...document.body.querySelectorAll<HTMLButtonElement>('[data-prueba="cierre-motivo"] button')].find(b => b.textContent?.includes('Otro'))?.click()
            const nota = document.body.querySelector<HTMLTextAreaElement>('textarea[aria-label="Nota del motivo de la diferencia"]')
            nota!.value = 'Conteo de prueba'
            nota!.dispatchEvent(new Event('input'))
        }
        await esperar(() => expect(boton('cierre-a-entregar-paso').disabled).toBe(false))
        boton('cierre-a-entregar-paso').click()

        await esperar(() => expect(document.body.querySelector('[data-prueba="cierre-entregas"]')?.textContent).toContain('Q 800.00'))
        expect(document.body.querySelector('[data-prueba="cierre-fondo"]')?.textContent).toContain('Q 200.00')
        await esperar(() => expect(document.body.querySelector('[data-prueba="cierre-aviso-entrega"]')?.textContent).toContain('pasan a tu custodia'))
        expect(boton('cierre-confirmar').textContent).toContain('Cerrar y entregar')
        boton('cierre-confirmar').click()

        await esperar(() => expect(document.body.querySelector('[data-prueba="cierre-entregado-a"]')?.textContent).toContain('Lo deposito yo'))
        expect(bd.efectivo.entregas.at(-1)).toMatchObject({ monto: '800.00', recibe_id: meCajero.id, autoentrega: true, estado: 'recibida' })
    })
})
