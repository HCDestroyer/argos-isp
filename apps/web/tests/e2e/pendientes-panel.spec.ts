import { expect, test, type Locator, type Page } from '@playwright/test'
import { conectarRouter, entrar, ir, irAFichaDesdeAlta, pestanaRouter, seccionRed } from './ayudas'

/**
 * Pantallas pendientes de la prioridad 2 (modo fixtures, escritorio y teléfono): plantillas de
 * avisos, plan temporal en la ficha del servicio, router nuevo con su direccionamiento IPv4/IPv6 y
 * la implementación de un plan en un router.
 */

function campo(contenedor: Locator, prueba: string): Locator {
    return contenedor.locator(`[data-prueba="${prueba}"] input, input[data-prueba="${prueba}"], [data-prueba="${prueba}"] textarea, textarea[data-prueba="${prueba}"]`).first()
}

async function elegir(page: Page, contenedor: Locator, prueba: string, opcion: string | RegExp): Promise<void> {
    await contenedor.locator(`[data-prueba="${prueba}"]`).click()
    await page.getByRole('option', { name: opcion }).first().click()
}

test('plantilla de aviso: insertar una variable y guardar', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    // La ruta vieja lleva a Ajustes › Avisos › Avisos y textos (PM, 13 dic 2026).
    await page.goto('/notificaciones')
    await expect(page).toHaveURL(/\/configuracion\/avisos\?tab=textos/)
    const fila = page.locator('[data-aviso="factura.emitida"]')
    await expect(fila).toBeVisible({ timeout: 15_000 })
    await fila.getByRole('button', { name: 'Editar Factura emitida' }).click()
    const editor = page.getByRole('dialog', { name: 'Factura emitida' })
    const cuerpo = campo(editor, 'aviso-cuerpo')
    await cuerpo.fill('Hola ')
    await editor.getByRole('button', { name: 'Insertar cliente.nombre' }).click()
    await expect(cuerpo).toHaveValue('Hola {{cliente.nombre}}')
    await editor.locator('[data-prueba="aviso-guardar"]').click()
    await expect(editor).toBeHidden()
    await expect(page.getByText('Aviso guardado', { exact: true })).toBeVisible()

    await page.getByRole('tab', { name: 'Recordatorios' }).click()
    await expect(page.locator('[data-recordatorio="1"]')).toContainText('3 días antes del vencimiento')
    await page.getByRole('tab', { name: 'Envíos' }).click()
    await expect(page.locator('[data-envio="3"]')).toBeVisible()
    await page.locator('[data-prueba="ver-envio-3"]').click()
    await expect(page.locator('[data-prueba="detalle-envio"]')).toContainText('bot was blocked by the user')
})

test('plan temporal: programar una mejora y cancelarla', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/servicios/1')
    const seccion = page.locator('[data-prueba="planes-temporales"]')
    await expect(seccion).toBeVisible({ timeout: 15_000 })
    await seccion.locator('[data-prueba="programar-plan-temporal"]').click()
    const modal = page.getByRole('dialog', { name: 'Programar mejora de plan' })
    await elegir(page, modal, 'plan-temporal-plan', /.+/)
    await campo(modal, 'plan-temporal-dias').fill('7')
    await modal.locator('[data-prueba="plan-temporal-guardar"]').click()
    await expect(modal).toBeHidden()
    await expect(seccion.locator('[data-plan-temporal]')).toHaveCount(1)
    await expect(seccion).toContainText('Activo')
    await seccion.getByRole('button', { name: /Cancelar el plan temporal/ }).click()
    const cancelar = page.getByRole('dialog', { name: 'Cancelar plan temporal' })
    await cancelar.getByRole('textbox').fill('El cliente pidió quitarla')
    await cancelar.getByRole('button', { name: 'Cancelar plan temporal' }).click()
    await expect(seccion).toContainText('Cancelado')
})

test('router nuevo con red IPv4, bloque y pool IPv6; plan implementado en él', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    const alta = await conectarRouter(page, { nombre: 'RB-Norte', host: '10.40.0.1', nas: '10.40.0.1', corte: 'ip' })
    await irAFichaDesdeAlta(page, alta)
    const routerId = page.url().split('/').pop()
    await pestanaRouter(page, 'Red e IPs')

    const redIps = page.locator('[data-prueba="router-red-ips"]')
    await redIps.locator('[data-prueba="agregar-red"]:visible').first().click()
    let modal = page.getByRole('dialog', { name: 'Agregar red IPv4' })
    await campo(modal, 'red-cidr').fill('100.64.40.0/24')
    await expect(modal.locator('[data-prueba="red-cidr-libre"]')).toBeVisible()
    await modal.locator('[data-prueba="red-guardar"]').click()
    await expect(redIps.locator('[data-prueba="lista-redes"]')).toContainText('100.64.40.0/24')
    await expect(redIps.locator('[data-prueba="lista-redes"]')).toContainText('Sin usar')

    // El bloque con la división sugerida: dos pools en un paso.
    await seccionRed(page, /^IPv6/)
    await redIps.locator('[data-prueba="agregar-bloque"]').first().click()
    modal = page.getByRole('dialog', { name: 'Agregar bloque IPv6' })
    await campo(modal, 'bloque-prefijo').fill('2001:db8:4000::/40')
    await campo(modal, 'bloque-proveedor').fill('Proveedor Norte')
    await expect(modal.locator('[data-prueba="bloque-clientes"]')).toContainText('Caben 32,768 clientes')
    await modal.locator('[data-prueba="bloque-guardar"]').click()
    const bloque = redIps.locator('[data-bloque]').filter({ hasText: '2001:db8:4000::/40' })
    await expect(bloque).toBeVisible()
    await expect(bloque).toContainText('De Proveedor Norte')
    await expect(bloque).toContainText('un /64 por cliente')
    await expect(bloque).toContainText('un /56 por cliente')

    // Sin `page.goto`: recargar reinicia los fixtures y el router nuevo desaparecería.
    await ir(page, 'Planes', /\/planes$/)
    await page.locator('a[href="/planes/1"]').first().click()
    const implementacion = page.locator('[data-prueba="plan-routers"]')
    await expect(implementacion.locator('[data-implementacion="1"]')).toBeVisible({ timeout: 15_000 })
    await implementacion.locator('[data-prueba="implementar-plan"]').click()
    const formulario = page.getByRole('dialog', { name: /Implementar/ })
    await elegir(page, formulario, 'plan-router-router', 'RB-Norte')
    await campo(formulario, 'plan-router-profile').fill('argos-norte')
    await formulario.locator('[data-prueba="plan-router-guardar"]').click()
    await expect(implementacion.locator(`[data-implementacion="${routerId}"]`)).toContainText('profile argos-norte')
})
