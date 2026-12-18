import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import CajaAperturaModal from '~/components/CajaAperturaModal.vue'
import CajaCierreModal from '~/components/CajaCierreModal.vue'
import { esperar } from '../ayudas/esperar'

/** Caja Mixco (id 3): sin turnos, así «debe haber» es el fondo fijo de la empresa (Q 200.00). */
const MIXCO = 3

function boton(prueba: string): HTMLButtonElement {
    const el = document.body.querySelector<HTMLButtonElement>(`[data-prueba="${prueba}"]`)
    if (!el) {
        throw new Error(`Falta ${prueba}`)
    }
    return el
}

function texto(prueba: string): string {
    return document.body.querySelector(`[data-prueba="${prueba}"]`)?.textContent ?? ''
}

const montadas: VueWrapper[] = []

async function montar(...args: Parameters<typeof mountSuspended>) {
    const vista = await mountSuspended(...args)
    montadas.push(vista)
    return vista
}

async function contar(etiqueta: string, cantidad: number) {
    const campo = document.body.querySelector<HTMLInputElement>(`input[aria-label="Cantidad de ${etiqueta}"]`)
    if (!campo) {
        throw new Error(`Falta el campo ${etiqueta}`)
    }
    campo.value = String(cantidad)
    campo.dispatchEvent(new Event('input'))
    await flushPromises()
}

function explicar(motivo: string, nota: string) {
    ;[...document.body.querySelectorAll<HTMLButtonElement>('[data-prueba="apertura-motivo"] button')].find(b => b.textContent?.includes(motivo))?.click()
    const campo = document.body.querySelector<HTMLTextAreaElement>('textarea[aria-label="Nota del motivo de la diferencia"]')
    campo!.value = nota
    campo!.dispatchEvent(new Event('input'))
}

/**
 * Diseño «Abrir y cerrar caja» (aprobado por el PM el 16 dic): abrir es la misma ventana que el
 * cierre, se cuenta billete por billete, «Debe haber» sale de `GET /cajas/:id/apertura` y la
 * diferencia pide motivo y nota.
 */
describe('abrir y cerrar caja como un par', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
        montadas.splice(0).forEach(v => v.unmount())
    })

    it('GET /cajas/:id/apertura: el fondo fijo en el primer turno y lo que dejó el turno anterior después', async () => {
        const primero = await useCajas().apertura(MIXCO)
        expect(primero.ok && primero.data).toMatchObject({ origen: 'fondo_fijo', fondo_esperado: '200.00', turno_anterior: null, turno_abierto: null })
        expect(primero.ok && primero.data.motivos.map(m => m.codigo)).toEqual(['falto_al_cerrar', 'se_tomo_cambio', 'error_al_contar', 'otro'])
        const central = await useCajas().apertura(1)
        expect(central.ok && central.data.turno_abierto?.id).toBe(41)
    })

    it('cuadra: «Efectivo en caja» con el fondo fijo, el pie con el monto y el resultado con las tres cifras', async () => {
        const caja = bd.cajas.find(c => c.id === MIXCO)!
        await montar(CajaAperturaModal, { props: { caja, open: true } })
        await esperar(() => expect(texto('apertura-esperado')).toContain('Q 200.00'))
        expect(texto('apertura-efectivo')).toContain('Fondo fijo de la caja')
        expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain('Abrir Caja Mixco')
        await contar('Q 100 (billete)', 2)
        await esperar(() => expect(texto('apertura-diferencia')).toContain('Cuadra'))
        expect(boton('confirmar-apertura').textContent).toContain('Abrir caja con Q 200.00')
        expect(document.body.querySelector('[data-prueba="apertura-motivo"]')).toBeNull()
        boton('confirmar-apertura').click()
        await esperar(() => expect(texto('resultado-apertura')).toContain('Caja abierta'))
        expect(texto('resultado-apertura-diferencia')).toBe('Cuadra')
        expect(texto('resultado-apertura')).toContain('Empezar a cobrar')
        const turno = bd.turnos.at(-1)!
        expect(turno).toMatchObject({ caja_id: MIXCO, fondo_inicial: '200.00', fondo_esperado: '200.00', diferencia_apertura: '0.00', motivo_apertura: null })
        expect(turno.denominaciones_apertura).toEqual([{ valor: '100', cantidad: 2 }])
    })

    it('falta: pide motivo y nota para abrir; queda en el turno sin cargarlo a nadie', async () => {
        const caja = bd.cajas.find(c => c.id === MIXCO)!
        await montar(CajaAperturaModal, { props: { caja, open: true } })
        await esperar(() => expect(texto('apertura-esperado')).toContain('Q 200.00'))
        await contar('Q 100 (billete)', 1)
        await contar('Q 50 (billete)', 1)
        await contar('Q 10 (billete)', 3)
        await esperar(() => expect(texto('apertura-diferencia')).toContain('Falta'))
        expect(texto('apertura-diferencia')).toContain('− Q 20.00')
        expect(texto('apertura-motivo')).toContain('Hay una diferencia de − Q 20.00: explica por qué')
        expect(texto('apertura-motivo')).toContain('Faltó al cerrar el turno anterior')
        expect(boton('confirmar-apertura').disabled).toBe(true)
        expect(texto('apertura-falta')).toContain('elige el motivo')
        explicar('Faltó al cerrar', 'José dio Q 20 de cambio a la caja de Zona 4')
        await esperar(() => expect(boton('confirmar-apertura').disabled).toBe(false))
        expect(boton('confirmar-apertura').textContent).toContain('Abrir caja con Q 180.00')
        boton('confirmar-apertura').click()
        await esperar(() => expect(texto('resultado-apertura-diferencia')).toBe('− Q 20.00'))
        expect(texto('resultado-apertura')).toContain('Faltó al cerrar el turno anterior')
        expect(bd.turnos.at(-1)).toMatchObject({ fondo_inicial: '180.00', diferencia_apertura: '-20.00', motivo_apertura: 'falto_al_cerrar', nota_apertura: 'José dio Q 20 de cambio a la caja de Zona 4' })
    })

    it('ya abierta: dice quién la abrió y no deja contar', async () => {
        const caja = bd.cajas.find(c => c.id === 1)!
        await montar(CajaAperturaModal, { props: { caja, open: true } })
        await esperar(() => expect(texto('apertura-conflicto')).toContain('Esta caja ya está abierta'))
        expect(texto('apertura-conflicto')).toContain('No se abrió otro turno')
        expect(document.body.querySelector('[data-prueba="apertura-contar"]')).toBeNull()
    })

    it('sin poder leer lo que debe haber: «Reintentar», sin «Debe haber» ni diferencia inventados', async () => {
        simularFalla('GET /api/v1/cajas/:id/apertura', 500)
        const caja = bd.cajas.find(c => c.id === MIXCO)!
        await montar(CajaAperturaModal, { props: { caja, open: true } })
        await esperar(() => expect(texto('apertura-efectivo')).toContain('Reintentar'))
        await contar('Q 100 (billete)', 2)
        await esperar(() => expect(texto('apertura-pie')).toContain('sin «debe haber»'))
        expect(document.body.querySelector('[data-prueba="apertura-esperado"]')).toBeNull()
        expect(document.body.querySelector('[data-prueba="apertura-diferencia"]')).toBeNull()
        expect(document.body.querySelector('[data-prueba="apertura-chip"]')).toBeNull()
    })

    it('con algo contado, «Cancelar» pide confirmar antes de perder el conteo', async () => {
        const caja = bd.cajas.find(c => c.id === MIXCO)!
        await montar(CajaAperturaModal, { props: { caja, open: true } })
        await esperar(() => expect(texto('apertura-esperado')).toContain('Q 200.00'))
        await contar('Q 5 (billete)', 1)
        await esperar(() => expect(texto('apertura-pie')).toContain('Q 5.00'))
        ;[...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] footer button, [role="dialog"] [data-slot="footer"] button')].find(b => b.textContent?.trim() === 'Cancelar')?.click()
        await esperar(() => expect(document.body.querySelector('[data-prueba="apertura-salir"]')).not.toBeNull())
        expect(texto('apertura-pie')).toContain('se pierde lo que contaste')
    })

    it('cierre: «Fondo inicial» dice cómo abrió y el 409 dice quién cerró el turno', async () => {
        const caja = bd.cajas.find(c => c.id === MIXCO)!
        const abierto = await useCajas().abrir(MIXCO, { fondo_inicial: '180.00', denominaciones: [{ valor: '100', cantidad: 1 }, { valor: '50', cantidad: 1 }, { valor: '10', cantidad: 3 }], motivo: 'se_tomo_cambio', nota: 'Cambio para Zona 4' }, nuevaClaveIdempotencia())
        expect(abierto.ok).toBe(true)
        await montar(CajaCierreModal, { props: { caja, open: true } })
        await esperar(() => expect(texto('cierre-efectivo')).toContain('abriste con − Q 20.00 · Se tomó cambio'))
        // Otra persona cierra el turno mientras se cuenta.
        const cerrado = await useCajas().cerrar(MIXCO, { contado: '180.00' }, nuevaClaveIdempotencia())
        expect(cerrado.ok).toBe(true)
        await contar('Q 100 (billete)', 1)
        boton('cierre-revisar').click()
        await esperar(() => expect(document.body.querySelector('[data-prueba="cierre-paso-revisar"]')).not.toBeNull())
        ;[...document.body.querySelectorAll<HTMLButtonElement>('[data-prueba="cierre-motivo"] button')].find(b => b.textContent?.includes('Otro'))?.click()
        const nota = document.body.querySelector<HTMLTextAreaElement>('textarea[aria-label="Nota del motivo de la diferencia"]')
        nota!.value = 'Conteo de prueba'
        nota!.dispatchEvent(new Event('input'))
        await esperar(() => expect(boton('cierre-a-entregar-paso').disabled).toBe(false))
        boton('cierre-a-entregar-paso').click()
        await esperar(() => expect(boton('cierre-confirmar').disabled).toBe(false))
        boton('cierre-confirmar').click()
        await esperar(() => expect(texto('cierre-conflicto')).toContain('Este turno ya está cerrado'))
        expect(texto('cierre-conflicto')).toContain('No se guardó')
    })
})
