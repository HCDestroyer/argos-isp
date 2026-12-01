import { expect, test, type Page } from '@playwright/test'
import { entrar, fijarHoyFixtures } from './ayudas'

/**
 * Tableros «Factura, servicio y empresa» (aprobados por el PM el 30 nov 2026), con los fixtures (hoy:
 * 15 de octubre de 2026). Corre en escritorio (1280 px) y teléfono (390 px), claro y oscuro, sin
 * desborde horizontal:
 *
 * 1. La factura 1410 (vencida y certificada) dice Cobro «Vencida» y SAT «Certificada», con la barra
 *    de `acciones[]` y «Qué se puede hacer y por qué» (anular, gris: tiene nota de crédito); la 2310, rechazada, el aviso de la SAT.
 * 2. La factura 109 (pagada) se anula en un paso: el pago queda como saldo a favor (de fábrica).
 * 3. El pago 5110 se mueve desde su factura con motivo (la página lo resume).
 * 4. El servicio 2: Cobrar, Nueva factura (la mensualidad) y Promesa con atajos y resultado.
 * 5. Ajustes › Empresas: 8 secciones con su avance.
 */

async function sinDesborde(page: Page): Promise<void> {
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(ancho).toBeLessThanOrEqual(0)
}

async function capturas(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(200)
        await sinDesborde(page)
        await page.screenshot({ path: `test-results/capturas-factura-servicio-empresa/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png`, fullPage: true })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

test.beforeEach(async ({ page }) => {
    await fijarHoyFixtures(page)
    await entrar(page, 'admin@argos.test')
})

test('la factura: dos estados, barra de acciones y lo que no se puede con su motivo', async ({ page }) => {
    await page.goto('/facturas/1410')
    const franja = page.locator('[data-prueba="franja-factura"]')
    await expect(franja.locator('[data-cobro]')).toContainText('Vencida')
    await expect(franja.locator('[data-sat]')).toHaveText('Certificada')
    await expect(page.locator('[data-prueba="accion-cobrar"]:visible').or(page.locator('[data-prueba="barra-telefono"]').getByRole('button', { name: /^Cobrar Q/ })).first()).toBeVisible()
    const tarjeta = page.locator('[data-prueba="que-se-puede"]')
    await expect(tarjeta.locator('[data-accion="reintentar_sat"]')).toContainText('Ya está certificada')
    // Tiene una nota de crédito: anular sale gris con el porqué.
    await expect(tarjeta.locator('[data-accion="anular"]')).toHaveAttribute('data-permitida', 'no')
    await expect(tarjeta.locator('[data-accion="anular"]')).toContainText('Tiene notas de crédito')
    await capturas(page, 'factura-vencida')

    await page.goto('/facturas/2310')
    await expect(page.locator('[data-prueba="factura-rechazada"]')).toBeVisible()
    await expect(page.locator('[data-prueba="franja-factura"] [data-sat]')).toHaveText('Rechazada por la SAT')
    await capturas(page, 'factura-rechazada')
})

test('anular una factura pagada: el pago queda como saldo a favor, en un paso', async ({ page }) => {
    await page.goto('/facturas/109')
    await expect(page.locator('[data-prueba="franja-factura"] [data-cobro]')).toHaveText('Pagada')
    await page.locator('[data-prueba="hacer-anular"]').click()
    // El panel lateral se teletransporta al final del documento.
    const panel = page.getByRole('dialog')
    await expect(panel.locator('[data-prueba="anular-pasos"]')).toBeVisible()
    await panel.locator('[data-prueba="anular-explicacion"]').fill('Se le facturó el plan equivocado')
    await panel.locator('[data-prueba="anular-siguiente"]').click()
    await expect(panel.locator('[data-prueba="anular-modo"]')).toBeVisible()
    await expect(panel.getByRole('radio', { name: /Dejarlo como saldo a favor/ })).toBeChecked()
    await capturas(page, 'anular-pago')
    await panel.locator('[data-prueba="anular-siguiente"]').click()
    await expect(panel.locator('[data-prueba="anular-resumen"]')).toContainText('saldo a favor')
    await capturas(page, 'anular-revisar')
    await panel.locator('[data-prueba="anular-confirmar"]').click()
    await expect(panel.locator('[data-prueba="anular-hecho"]')).toHaveText('Factura anulada')
    await panel.locator('[data-prueba="anular-volver"]').click()
    await expect(page.locator('[data-prueba="franja-factura"] [data-cobro]')).toHaveText('Anulada')
})

test('mover un pago: la página resume y pide el motivo', async ({ page }) => {
    await page.goto('/facturas/110')
    await page.locator('[data-prueba="mover-pago-5110"]').click()
    await expect(page).toHaveURL(/\/pagos\/5110\/mover\?factura=110/)
    const formulario = page.locator('[data-prueba="mover-pago"]')
    await expect(formulario.locator('[data-prueba="resumen-confirmacion"]')).toContainText('#5110')
    await expect(page.locator('[data-prueba="mover-confirmar"]')).toHaveText(/^Pasar Q [\d,.]+ a saldo a favor$/)
    await capturas(page, 'mover-pago')
    await page.locator('[data-prueba="mover-confirmar"]').click()
    await expect(formulario).toContainText('Explica por qué')
})

test('servicio: Nueva factura es la mensualidad y la promesa muestra su resultado antes de confirmar', async ({ page }) => {
    await page.goto('/servicios/2')
    const nueva = page.locator('[data-prueba="nueva-factura-servicio"]:visible, [data-prueba="nueva-factura-telefono"]:visible').first()
    await expect(nueva).toBeVisible({ timeout: 30_000 })
    await capturas(page, 'servicio-barra')
    await nueva.click()
    const panel = page.getByRole('dialog')
    await expect(panel.locator('[data-prueba="periodos-mensualidad"]')).toBeVisible()
    await expect(panel.locator('[data-prueba="otro-cargo"]')).toBeVisible()
    await capturas(page, 'servicio-nueva-factura')
    await page.keyboard.press('Escape')

    const promesa = page.locator('[data-prueba="promesa-servicio"]:visible, [data-prueba="promesa-telefono"]:visible').first()
    await promesa.click()
    await page.locator('[data-prueba="promesa-5-dias"]').click()
    await expect(page.locator('[data-prueba="decision-promesa"]')).toBeVisible()
    await expect(page.locator('[data-prueba="crear-promesa"]')).toContainText('Dar promesa hasta el')
    await capturas(page, 'servicio-promesa')
})

test('Ajustes › Empresas: las 8 secciones con su avance', async ({ page }) => {
    await page.goto('/configuracion/empresas/resumen?empresa=1')
    await expect(page.locator('[data-prueba="empresa-secciones"] li')).toHaveCount(8)
    await expect(page.locator('[data-prueba="empresa-completas"]')).toHaveText(/^\d de 8$/)
    await capturas(page, 'empresa')
})
