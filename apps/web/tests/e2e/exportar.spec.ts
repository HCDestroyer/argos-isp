import { expect, test, type Page } from '@playwright/test'
import { elegirEmpresa, entrar } from './ayudas'

/**
 * Ajustes › Respaldos e importación › Exportar (API de A6, fase X de
 * `contratos/respaldos-y-migracion.md` §5.2), en modo fixtures, a 1280 y 390 px, claro y oscuro:
 * «Elige una empresa» con «Todas», la lista de la empresa, «Exportar datos de esta empresa» con su
 * seguimiento hasta «Lista», el detalle y descargar (nivel 1) que baja el .zip. Las capturas quedan
 * en `test-results/capturas-exportar/`.
 */
const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024

async function enAmbosTemas(page: Page, nombre: string): Promise<void> {
    const ancho = page.viewportSize()?.width ?? 1280
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(200)
        await page.screenshot({ path: `test-results/capturas-exportar/${nombre}-${ancho}-${tema === 'light' ? 'claro' : 'oscuro'}.png` })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

async function sinScrollHorizontal(page: Page): Promise<void> {
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(desborde).toBeLessThanOrEqual(1)
}

function botonExportar(page: Page) {
    return page.locator(esTelefono(page) ? '[data-prueba="exportar-ahora-movil"]' : '[data-prueba="exportar-ahora"]')
}

test.beforeEach(async ({ page }) => {
    await entrar(page, 'admin@argos.test')
})

test('Exportar: elegir empresa, pedir, seguirla hasta lista y descargar el .zip', async ({ page }) => {
    await page.goto('/configuracion/respaldos?pestana=exportar')
    await expect(page.locator('[data-prueba="pestana-exportar"]')).toBeVisible()
    await expect(page.locator('[data-prueba="pestanas-ajuste"]')).not.toContainText('Pronto')

    // El admin entra con «Todas»: la exportación es de una empresa a la vez.
    await expect(page.locator('[data-prueba="exportar-sin-empresa"]')).toContainText('Elige una empresa')
    await expect(botonExportar(page)).toBeDisabled()
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'exportar-sin-empresa')

    await elegirEmpresa(page, /ArgosNet/)
    await expect(page.locator('[data-prueba="tabla-exportaciones"]')).toBeVisible()
    await expect(page.locator('[data-exportacion="3"]')).toContainText('13 dic 2026')
    await expect(page.locator('[data-exportacion="2"]').locator('xpath=ancestor::tr')).toContainText('Falló')
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'exportar-lista')

    // Pedirla: sin confirmar; se sigue sola hasta «Lista».
    await expect(botonExportar(page)).toBeEnabled()
    await botonExportar(page).click()
    await expect(page.getByText('Exportación pedida', { exact: true })).toBeVisible()
    await expect(page.locator('[data-exportacion="4"]')).toBeVisible()
    await expect(botonExportar(page)).toBeDisabled()
    await enAmbosTemas(page, 'exportar-en-curso')
    await expect(page.locator('[data-exportacion="4"]')).toHaveAttribute('data-estado', 'lista', { timeout: 20_000 })
    await expect(page.getByText('Exportación lista', { exact: true })).toBeVisible()

    // El detalle con las filas de cada archivo y los totales.
    await page.locator('[data-exportacion="4"]').click()
    await expect(page.locator('[data-prueba="detalle-exportacion"]')).toContainText('Filas de cada archivo')
    await expect(page.locator('[data-prueba="totales-exportacion"]')).toContainText('Q')
    await enAmbosTemas(page, 'exportar-detalle')

    // Descargar: nivel 1 con resumen; baja el .zip con su nombre.
    await page.locator('[data-prueba="detalle-descargar-exportacion"]').click()
    const dialogo = page.getByRole('dialog', { name: /Descargar la exportación/ })
    await expect(dialogo.locator('[data-prueba="resumen-confirmacion"]')).toContainText('SHA-256')
    await enAmbosTemas(page, 'exportar-descargar')
    const descarga = page.waitForEvent('download')
    await dialogo.getByRole('button', { name: /^Descargar/ }).click()
    expect((await descarga).suggestedFilename()).toMatch(/^argosisp-e1-.*-4\.zip$/)
})

test('Exportar: otra empresa sin exportaciones muestra el vacío', async ({ page }) => {
    await page.goto('/configuracion/respaldos?pestana=exportar')
    await elegirEmpresa(page, /Fibra del Sur/)
    await expect(page.locator('[data-prueba="exportaciones-vacio"]')).toContainText('Aún no has exportado Fibra del Sur')
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'exportar-vacio')
})
