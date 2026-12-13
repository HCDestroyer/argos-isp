import { expect, test, type Page } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * Ajustes › Avisos (tableros `Avisos` y `AvisosMovil`, aprobados por el PM el 13 dic 2026), en modo
 * fixtures, a 1280 y 390 px: la ruta vieja de las plantillas de WhatsApp lleva a WhatsApp por Iris,
 * las plantillas por revisar con su alerta, el filtro y el panel de un aviso (estado de Meta en
 * palabras y su código en gris), y los errores de Iris sin números. El conector de los fixtures pasa
 * a uno con contrato 0.15.0 y la empresa activa es la 1.
 */

async function preparar(page: Page, caso: string): Promise<void> {
    await entrar(page, 'admin@argos.test')
    await page.evaluate((c) => {
        localStorage.setItem('argos_fixtures_iris_canje', 'plantillas')
        localStorage.setItem('argos_fixtures_plantillas_iris', c)
        localStorage.setItem('argos_empresa_activa:1', '1')
    }, caso)
}

/** Sin desborde horizontal de la página (390 px). */
async function sinDesborde(page: Page): Promise<void> {
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(ancho).toBeLessThanOrEqual(0)
}

test('WhatsApp por Iris: por revisar, filtro y el panel de un aviso rechazado', async ({ page }) => {
    await preparar(page, 'revisar')
    await page.goto('/configuracion/plantillas-whatsapp')
    await expect(page).toHaveURL(/\/configuracion\/avisos\?tab=canales&canal=whatsapp/)
    const canal = page.locator('[data-prueba="canal-whatsapp-iris"]')
    await expect(canal.locator('[data-prueba="estado-iris"]')).toContainText('Iris conectado', { timeout: 15_000 })
    await expect(canal.locator('[data-prueba="alerta-por-revisar"]')).toContainText('5 plantillas por revisar')
    await expect(canal.locator('[data-numero="por-revisar"]')).toHaveText('5')
    await canal.locator('[data-pastilla="revisar"]').click()
    await expect(canal.locator('[data-aviso-whatsapp]')).toHaveCount(5)
    await canal.locator('[data-aviso-whatsapp="promesa_por_vencer"]').click()
    const panel = page.getByRole('dialog', { name: 'Promesa de pago por vencer' })
    await expect(panel.locator('[data-prueba="codigo-meta"]')).toHaveText('Meta: REJECTED')
    await expect(panel).toContainText('Rechazada por Meta')
    await expect(panel.locator('[data-prueba="vista-previa-whatsapp"]')).toContainText('vence_en')
    await sinDesborde(page)
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await canal.locator('[data-prueba="que-significa"]').click()
    await expect(page.getByRole('dialog', { name: 'Qué significa cada estado de una plantilla' }).locator('[data-estado-meta]')).toHaveCount(8)
})

test('WhatsApp por Iris: Iris no respondió, sin números y con «Reintentar»', async ({ page }) => {
    await preparar(page, '504')
    await page.goto('/configuracion/avisos?tab=canales&canal=whatsapp')
    const error = page.locator('[data-prueba="error-plantillas-iris"]')
    await expect(error).toContainText('Iris no respondió a tiempo', { timeout: 15_000 })
    await expect(error).toContainText('iris_sin_respuesta · 504')
    await expect(page.locator('[data-prueba="numeros-whatsapp"]')).toHaveCount(0)
    await expect(error.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await sinDesborde(page)
})
