import type { Problem, Schema } from '@argosisp/contracts'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import UApp from '@nuxt/ui/components/App.vue'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import PaginaCuentasIngreso from '~/pages/configuracion/cuentas-ingreso.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Cuentas de ingreso (tablero `CuentasIngreso`, aprobado por el PM el 16 dic 2026; contrato
 * `contratos/cuentas-ingreso.md`): la de siempre con las fijas, planes con su cuenta, cambiar con
 * «Deshacer», crear la subcuenta ahí mismo, varios planes a la vez, conflicto, 422 de cuenta
 * inactiva, error sin cuentas, vacío y solo lectura.
 */
function enApp(componente: Component) {
    return defineComponent({ render: () => h(UApp, null, { default: () => h(componente) }) })
}

const montadas: { unmount: () => void }[] = []

async function montar(pestana = '') {
    const vista = await mountSuspended(enApp(PaginaCuentasIngreso), { route: `/configuracion/cuentas-ingreso${pestana ? `?pestana=${pestana}` : ''}`, attachTo: document.body })
    montadas.push(vista)
    return vista
}

function enBody(selector: string): HTMLElement | null {
    return document.body.querySelector<HTMLElement>(selector)
}

function boton(texto: string, dentro: ParentNode = document.body): HTMLButtonElement | undefined {
    return [...dentro.querySelectorAll('button')].find(b => b.textContent?.trim() === texto)
}

function modal(): HTMLElement {
    const dialogo = document.body.querySelector<HTMLElement>('[role="dialog"]')
    if (!dialogo) {
        throw new Error('Sin ventana')
    }
    return dialogo
}

async function elegirModo(texto: string) {
    const etiqueta = [...modal().querySelectorAll('label')].find(l => l.textContent?.includes(texto))
    etiqueta?.click()
    await flushPromises()
}

async function elegirCuenta(codigo: string) {
    await esperar(() => expect(modal().querySelector('[data-prueba="selector-cuentas"]')).not.toBeNull())
    const opcion = [...modal().querySelectorAll<HTMLElement>('[role="option"]')].find(o => o.textContent?.includes(codigo))
    if (!opcion) {
        throw new Error(`Sin la cuenta ${codigo}`)
    }
    opcion.click()
    await flushPromises()
}

async function guardar() {
    enBody('[data-prueba="guardar-cuenta-ingreso"]')!.click()
    await flushPromises()
}

function asignacionPlan(planId: number) {
    return bd.cuentasIngreso.asignaciones.find(f => f.ambito === 'plan' && f.referencia_id === planId && f.empresa_id === 1)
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
    useIsla().cerrarAviso()
    localStorage.clear()
    for (const vista of montadas.splice(0)) {
        vista.unmount()
    }
})

describe('cuentas de ingreso · textos', () => {
    it('cuántos la siguen, el tipo de plan y los errores de la cuenta', () => {
        expect(textoSiguen('internet', 5)).toBe('Lo siguen 5 planes')
        expect(textoSiguen('adicional', 1)).toBe('Lo sigue 1 adicional')
        expect(tipoPlanIngreso('mixto', ['internet', 'iptv'])).toEqual({ etiqueta: 'Internet + IPTV', icono: 'i-lucide-layers' })
        expect(tipoPlanIngreso('cable', ['cable']).etiqueta).toBe('Cable')
        const inactiva: Problem = { type: 'urn:argosisp:problema:cuenta_inactiva', title: 'Regla de negocio', status: 422 }
        expect(mensajeErrorCuenta(inactiva, '4.1.08')).toBe('La cuenta 4.1.08 está inactiva. Elige otra o vuelve a activarla en el plan de cuentas.')
        expect(errorEnCampoCuenta(inactiva)).toBe(true)
        expect(esConflictoVersion({ type: 'urn:argosisp:problema:conflicto_version', title: 'Conflicto', status: 409 })).toBe(true)
        expect(esConflictoVersion({ type: 'urn:argosisp:problema:idempotencia_en_curso', title: 'En curso', status: 409 })).toBe(false)
    })

    it('la entrada de Ajustes pide libro.ver y va en Facturación y cobro', () => {
        expect(ubicacionConfiguracion('/configuracion/cuentas-ingreso')).toMatchObject({
            seccion: { etiqueta: 'Facturación y cobro' },
            pagina: { etiqueta: 'Cuentas de ingreso', permiso: 'libro.ver', destacada: 'Nuevo' },
        })
    })
})

describe('cuentas de ingreso · pantalla con los fixtures', () => {
    it('la de siempre: cada tipo con su cuenta, cable e IPTV sin la del contador y las fijas con candado', async () => {
        await montar()
        await esperar(() => expect(enBody('[data-defecto="internet"]')).not.toBeNull())
        expect(enBody('[data-prueba="aviso-ya-facturado"]')?.textContent).toContain('Solo cambia lo que se facture desde ahora.')
        expect(enBody('[data-defecto="internet"]')?.textContent).toContain('4.1.01')
        expect(enBody('[data-defecto="cable"]')?.textContent).toContain('Falta la cuenta del contador')
        expect(enBody('[data-defecto="adicional"]')?.textContent).toContain('4.1.03')
        expect(enBody('[data-fija="mora"]')?.textContent).toContain('4.1.02')
        expect(enBody('[data-fija="promocion_velocidad"]')?.textContent).toContain('La de la mensualidad de su plan')
        expect(enBody('[data-fija="mora"] button')).toBeNull()
    })

    it('cambiar un plan a otra cuenta: se guarda sin confirmar y «Deshacer» lo regresa', async () => {
        await montar('planes')
        await esperar(() => expect(enBody('[data-plan="3"]')?.textContent).toContain('4.1.09'))
        expect(enBody('[data-plan="3"] [data-propia="si"]')?.textContent).toContain('Propia')
        expect(enBody('[data-plan="2"] [data-propia="no"]')?.textContent).toContain('La de siempre')

        enBody('[data-cambiar="plan-2"]')!.click()
        await esperar(() => expect(modal().textContent).toContain('¿A qué cuenta va «Hogar 20 Mbps»?'))
        expect(modal().textContent).toContain('Lo ya facturado')
        await elegirModo('Otra cuenta')
        await elegirCuenta('4.1.07')
        await guardar()
        await esperar(() => expect(asignacionPlan(2)?.cuenta_id).toBe(921))
        const { estado } = useIsla()
        await esperar(() => expect(estado.aviso?.texto).toBe('Hogar 20 Mbps va a 4.1.07 desde la próxima factura'))
        expect(bd.acciones.at(-1)?.accion).toBe('libro.asignar_cuentas')

        await estado.aviso!.deshacer!()
        await esperar(() => expect(asignacionPlan(2)?.cuenta_id).toBeNull())
        expect(asignacionPlan(2)?.version).toBe(2)
    })

    it('crear la subcuenta ahí mismo: «Crear y usar» la crea en 4.1 y la asigna', async () => {
        await montar('adicionales')
        await esperar(() => expect(enBody('[data-cambiar="adicional-1"]')).not.toBeNull())
        enBody('[data-cambiar="adicional-1"]')!.click()
        await esperar(() => expect(modal().textContent).toContain('Cuenta de streaming'))
        await elegirModo('Otra cuenta')
        await esperar(() => expect(modal().querySelector('[data-prueba="abrir-crear-subcuenta"]')).not.toBeNull())
        modal().querySelector<HTMLElement>('[data-prueba="abrir-crear-subcuenta"]')!.click()
        await flushPromises()
        const nombre = modal().querySelector<HTMLInputElement>('[data-prueba="nombre-subcuenta"] input, input[data-prueba="nombre-subcuenta"]')!
        nombre.value = 'Ingresos por video'
        nombre.dispatchEvent(new Event('input'))
        await flushPromises()
        expect(boton('Crear y usar', modal())).toBeDefined()
        await guardar()
        await esperar(() => expect(bd.cuentas.some(c => c.nombre === 'Ingresos por video' && c.empresa_id === 1)).toBe(true))
        const nueva = bd.cuentas.find(c => c.nombre === 'Ingresos por video')!
        expect(nueva.codigo.startsWith('4.1.')).toBe(true)
        await esperar(() => expect(bd.cuentasIngreso.asignaciones.find(f => f.ambito === 'adicional' && f.referencia_id === 1)?.cuenta_id).toBe(nueva.id))
    })

    it('cuenta inactiva: no se guarda y lo dice arriba y en el campo', async () => {
        await montar('planes')
        await esperar(() => expect(enBody('[data-cambiar="plan-1"]')).not.toBeNull())
        enBody('[data-cambiar="plan-1"]')!.click()
        await esperar(() => expect(modal()).toBeTruthy())
        await elegirModo('Otra cuenta')
        await elegirCuenta('4.1.08')
        // Mientras la ventana está abierta, alguien la desactiva en el plan de cuentas.
        bd.cuentas.find(c => c.id === 922)!.activa = false
        await guardar()
        await esperar(() => expect(modal().querySelector('[data-prueba="error-cuenta-ingreso"]')?.textContent).toContain('No se guardó. La cuenta 4.1.08 está inactiva'))
        expect(modal().querySelector('[data-prueba="error-campo-cuenta"]')).not.toBeNull()
        expect(asignacionPlan(1)).toBeUndefined()
    })

    it('conflicto de versión: no se guarda y la isla ofrece «Volver a cargar»', async () => {
        await montar('planes')
        await esperar(() => expect(enBody('[data-cambiar="plan-3"]')).not.toBeNull())
        enBody('[data-cambiar="plan-3"]')!.click()
        await esperar(() => expect(modal()).toBeTruthy())
        await elegirModo('Usar la de siempre')
        asignacionPlan(3)!.version = 5
        await guardar()
        const { estado } = useIsla()
        await esperar(() => expect(estado.aviso?.tipo).toBe('error'))
        expect(estado.aviso?.texto).toContain('otra persona cambió esta cuenta')
        expect(estado.aviso?.accion?.etiqueta).toBe('Volver a cargar')
        expect(asignacionPlan(3)?.cuenta_id).toBe(923)
    })

    it('varios planes a la vez: la isla «N planes elegidos» con «Usar la de siempre»', async () => {
        bd.cuentasIngreso.asignaciones.push({ empresa_id: 1, ambito: 'plan', clave: null, referencia_id: 2, componente: 'internet', cuenta_id: 921, version: 1, actualizado_por: null, actualizado_en: null })
        await montar('planes')
        await esperar(() => expect(enBody('[data-elegir="2"]')).not.toBeNull())
        enBody('[data-elegir="2"] button, [data-elegir="2"]')!.click()
        enBody('[data-elegir="3"] button, [data-elegir="3"]')!.click()
        await flushPromises()
        const { estado } = useIsla()
        await esperar(() => expect(estado.selecciones.at(-1)?.datos.texto).toBe('2 planes elegidos'))
        estado.selecciones.at(-1)!.datos.acciones.find(a => a.etiqueta === 'Usar la de siempre')!.alElegir!()
        await esperar(() => expect(asignacionPlan(2)?.cuenta_id).toBeNull())
        expect(asignacionPlan(3)?.cuenta_id).toBeNull()
        await esperar(() => expect(estado.aviso?.texto).toBe('Los 2 planes usan la de siempre desde la próxima factura'))
    })

    it('un combo tiene una cuenta por parte y el concepto que no se factura no se cambia', async () => {
        const base = bd.planes[0]!
        const combo: Schema<'Plan'> = { ...base, id: 90, nombre: 'Combo Hogar 50 + TV', tipo_servicio: 'mixto', componentes: ['internet', 'iptv'] }
        bd.planes.push(combo)
        await montar('planes')
        await esperar(() => expect(enBody('[data-plan="90"]')).not.toBeNull())
        expect(enBody('[data-plan="90"]')?.textContent).toContain('Internet + IPTV')
        expect(enBody('[data-plan="90"]')?.querySelectorAll('[data-cuenta]')).toHaveLength(2)
        expect(enBody('[data-plan="90"]')?.textContent).toContain('Falta la de IPTV: va con internet')
    })

    it('conceptos: el que no se factura va a 4.3.01 con candado y sin «Cambiar»', async () => {
        await montar('conceptos')
        await esperar(() => expect(enBody('[data-concepto="6"]')).not.toBeNull())
        expect(enBody('[data-concepto="6"] [data-prueba="concepto-no-facturable"]')?.textContent).toContain('4.3.01')
        expect(enBody('[data-cambiar="concepto-6"]')).toBeNull()
        expect(enBody('[data-cambiar="concepto-1"]')).not.toBeNull()
    })

    it('vacío: con «Con cuenta propia» y ningún concepto propio lo dice', async () => {
        await montar('conceptos')
        await esperar(() => expect(enBody('[data-prueba="lista-conceptos"]')).not.toBeNull())
        const pastilla = [...document.body.querySelectorAll<HTMLElement>('[data-prueba="filtro-propia"] button')].find(b => b.textContent?.includes('Con cuenta propia'))!
        pastilla.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
        pastilla.click()
        await esperar(() => expect(enBody('[data-prueba="vacio-cuentas-ingreso"]')?.textContent).toContain('Ningún concepto tiene su propia cuenta'))
    })

    it('si la API falla no se ve ninguna cuenta, solo el error con «Reintentar»', async () => {
        simularFalla('GET /api/v1/libro/cuentas-ingreso', 500)
        await montar()
        await esperar(() => expect(enBody('[data-prueba="error-cuentas-ingreso"]')).not.toBeNull())
        expect(enBody('[data-prueba="error-cuentas-ingreso"]')?.textContent).toContain('No se pudieron leer las cuentas de ingreso.')
        expect(document.body.textContent).not.toContain('4.1.01')
        expect(enBody('[data-defecto]')).toBeNull()
        bd.fallas = {}
        boton('Reintentar')!.click()
        await esperar(() => expect(enBody('[data-defecto="internet"]')).not.toBeNull())
    })

    it('solo lectura con libro.ver: sin «Cambiar» ni casillas', async () => {
        useUsuarioActual().value = { ...meAdmin, permisos: meAdmin.permisos.filter(p => p !== 'libro.asignar_cuentas') }
        await montar('planes')
        await esperar(() => expect(enBody('[data-plan="3"]')).not.toBeNull())
        expect(enBody('[data-prueba="solo-lectura"]')?.textContent).toContain('Solo puedes ver.')
        expect(enBody('[data-cambiar]')).toBeNull()
        expect(enBody('[data-elegir]')).toBeNull()
    })
})
