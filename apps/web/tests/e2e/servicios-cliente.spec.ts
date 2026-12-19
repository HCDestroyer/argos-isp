import { expect, test, type Page } from '@playwright/test'
import { elegirRouter, elegirTipoYPlan, entrar } from './ayudas'

/**
 * Servicios del cliente (tableros `ServCliente*` y `ServAlta*`, aprobados el 17 dic 2026), en
 * modo fixtures a 1280 y 390 px: «Agregar servicio» siempre a la vista (fijo abajo en el teléfono),
 * cada fila con su tipo, plan, precio y adicionales, «Agregar adicional» desde el menú ⋯, el vacío
 * de un cliente sin servicios (también con varias empresas) y el alta que empieza por el tipo.
 * Capturas (claro y oscuro) en `test-results/capturas-servicios-cliente/` (no se suben).
 */

async function capturar(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(150)
        await page.screenshot({ path: `test-results/capturas-servicios-cliente/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png` })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

async function sinDesborde(page: Page): Promise<void> {
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(ancho).toBeLessThanOrEqual(0)
}

function botonAgregar(page: Page, telefono: boolean) {
    return page.locator(telefono ? '[data-prueba="agregar-servicio-telefono"]' : '[data-prueba="agregar-servicio"]')
}

test('pestaña Servicios: botón visible, tipo, plan, adicionales y «Agregar adicional»', async ({ page }) => {
    const telefono = test.info().project.name === 'telefono'
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes/1?tab=servicios')
    const lista = page.locator('[data-prueba="cliente-servicios"]')
    // Con `nuxt dev` en frío la ficha tarda en compilarse la primera vez.
    await expect(lista.locator('[data-tipo-servicio="internet"]:visible').first()).toBeVisible({ timeout: 60_000 })
    await expect(botonAgregar(page, telefono)).toBeVisible()
    await expect(lista.locator('[data-prueba="servicios-resumen"]')).toContainText('activo')
    const adicionales = lista.locator('[data-prueba="adicionales-servicio-1"]:visible')
    await expect(adicionales).toContainText('cobrado Q 35.00')
    await sinDesborde(page)
    await capturar(page, 'pestana')

    await adicionales.locator('[data-prueba="agregar-adicional-1"]').click()
    const modal = page.getByRole('dialog', { name: 'Agregar adicional' })
    await expect(modal).toBeVisible()
    await capturar(page, 'agregar-adicional')
    await page.keyboard.press('Escape')
    await expect(modal).toBeHidden()

    // Menú ⋯ de la fila: abrir, agregar adicional, cambiar de plan, facturas y, aparte, retirar.
    await lista.getByRole('button', { name: 'Más acciones del servicio' }).locator('visible=true').first().click()
    await expect(page.getByRole('menuitem', { name: /Agregar adicional/ })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /Cambiar de plan/ })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /Retirar servicio/ })).toBeVisible()
    await capturar(page, 'menu-fila')
    await page.getByRole('menuitem', { name: /Cambiar de plan/ }).click()
    await expect(page).toHaveURL(/\/servicios\/1(\?.*)?$/)
    await expect(page).not.toHaveURL(/accion=/)
})

test('cliente sin servicios con varias empresas: el vacío y el botón', async ({ page }) => {
    const telefono = test.info().project.name === 'telefono'
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes/14?tab=servicios')
    const vacio = page.locator('[data-prueba="servicios-vacio"]')
    await expect(vacio).toContainText('Este cliente no tiene servicios', { timeout: 60_000 })
    await expect(vacio.getByRole('button', { name: 'Agregar servicio' })).toBeVisible()
    await expect(botonAgregar(page, telefono)).toBeVisible()
    await sinDesborde(page)
    await capturar(page, 'vacio')
})

test('alta por tipo: cable sin router y mixto con lo que incluye', async ({ page }) => {
    const telefono = test.info().project.name === 'telefono'
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes/14?tab=servicios')
    await botonAgregar(page, telefono).click({ timeout: 60_000 })
    const alta = page.getByRole('dialog', { name: /^Nuevo servicio/ })
    await expect(alta.locator('[data-prueba="plan-sin-tipo"]')).toContainText('Elige primero el tipo')
    await capturar(page, 'alta-tipo')

    await elegirTipoYPlan(page, /Cable 90 canales/, 'Cable')
    await expect(alta.locator('[data-prueba="alta-cable"]')).toContainText('Sin router ni IP')
    await expect(alta.locator('[data-prueba="selector-router-menu"]')).toHaveCount(0)
    await capturar(page, 'alta-cable')

    await elegirTipoYPlan(page, /Triple 50/, 'Mixto')
    await expect(alta.locator('[data-prueba="alta-planes"]')).toContainText('Internet Q 225.00 · Cable Q 80.00 · IPTV Q 75.00')
    await expect(alta.locator('[data-prueba="alta-paquete"] [data-tipo-servicio]')).toHaveCount(3)
    await sinDesborde(page)
    await capturar(page, 'alta-mixto')
})

test('IPTV con Nodo: alta con el acceso a la TV y la vista rápida con «Ver contraseña»', async ({ page }) => {
    const telefono = test.info().project.name === 'telefono'
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes/14?tab=servicios')
    await botonAgregar(page, telefono).click({ timeout: 60_000 })
    const alta = page.getByRole('dialog', { name: /^Nuevo servicio/ })
    await elegirTipoYPlan(page, /TV Básica/, 'IPTV')
    await expect(alta.locator('[data-prueba="plan-sin-nodo"]').filter({ hasText: 'Aún no está en Nodo' }).first()).toBeVisible()
    const usuario = alta.locator('[data-prueba="alta-iptv-usuario"] input, input[data-prueba="alta-iptv-usuario"]').first()
    await expect(usuario).not.toHaveValue('')
    await capturar(page, 'alta-iptv')
    await usuario.fill('cmbarrios.sala')
    await elegirRouter(page, 'RB-Centro')
    for (let i = 0; i < 3; i++) {
        await alta.getByRole('button', { name: 'Siguiente' }).click()
    }
    await alta.getByRole('button', { name: 'Crear servicio' }).click()
    await expect(alta).toBeHidden()

    const lista = page.locator('[data-prueba="cliente-servicios"]')
    await expect(lista.locator('[data-tipo-servicio="iptv"]:visible').first()).toBeVisible()
    await expect(lista).toContainText('Usuario de TV cmbarrios.sala')
    // La fila del IPTV abre la vista rápida sin salir de la lista.
    await lista.locator(telefono ? '[data-prueba^="abrir-iptv-"]:visible' : 'tr:has([data-tipo-servicio="iptv"])').first().click()
    const vista = page.getByRole('dialog', { name: /S-0000/ })
    await expect(vista.locator('[data-prueba="iptv-nodo"]')).toContainText('En Nodo · al día')
    await vista.locator('[data-prueba="iptv-ver"]').click()
    await expect(vista.locator('[data-prueba="iptv-contrasena"]')).not.toContainText('••••')
    await sinDesborde(page)
    await capturar(page, 'iptv-ver')
})
