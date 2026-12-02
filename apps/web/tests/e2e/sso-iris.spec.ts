import { expect, test, type Page } from '@playwright/test'

/**
 * Autologin Iris → Argos (contrato Iris §1.3, 0.7.0 A23 y 0.7.1 A24) en una pestaña nueva y sin
 * sesión, como la abre Iris (`location.replace(url)` sin opener). Bug del PM (1 dic 2026): la
 * página iba al inicio sin decir nada, con el vínculo recién creado o con uno que ya existía.
 * Ahora siempre avisa con qué usuario de ArgosIsp quedó la sesión, y los errores se ven en pantalla.
 */

const TICKET_SIN_VINCULAR_IRIS = 'tkt_fixture_sin_vincular_iris_00001'
const TICKET_VINCULADO = 'tkt_fixture_vinculado_000000000001'

/** El aviso visible (el texto también va en la región oculta que lo anuncia al lector de pantalla). */
const aviso = (page: Page, titulo: string) => page.locator('li').filter({ hasText: titulo }).last()

test('Iris sin vínculo: confirmación, formulario, vincular y aviso con el usuario de ArgosIsp', async ({ page }) => {
    // Como Iris: una pestaña en blanco que hace `location.replace(url)` con la URL absoluta.
    await page.goto('about:blank')
    const url = new URL(`/sso/entrar#${TICKET_SIN_VINCULAR_IRIS}`, test.info().project.use.baseURL).toString()
    await page.evaluate(destino => window.location.replace(destino), url)
    const confirmacion = page.locator('[data-prueba="sso-vincular"]')
    await expect(confirmacion).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-prueba="sso-titulo"]')).toHaveText('Vincula tu cuenta de Iris')
    await expect(page.locator('[data-prueba="sso-dato-nombre"]')).toHaveText('Marta Gómez (Iris)')
    await expect(page.locator('[data-prueba="sso-dato-instalacion"]')).toHaveText('instalación no informada')
    await expect(page.locator('[data-prueba="sso-aviso"]')).toContainText('Si no eres tú, no continúes.')
    await expect(page).toHaveURL(/\/sso\/entrar$/)

    await page.getByLabel('Correo de ArgosIsp').fill('admin@argos.test')
    await page.getByLabel('Contraseña').fill('clave-de-prueba')
    await page.getByRole('button', { name: 'Entrar y vincular' }).click()
    await expect(page).not.toHaveURL(/\/sso\/entrar/)
    const toast = aviso(page, 'Cuenta vinculada')
    await expect(toast).toBeVisible()
    await expect(toast).toContainText('Tu usuario de Iris quedó vinculado con')
    await expect(toast).toContainText('admin@argos.test')
})

test('ya vinculado: entra y avisa con qué usuario, sin pedir la contraseña', async ({ page }) => {
    await page.goto(`/sso/entrar#${TICKET_VINCULADO}`)
    await expect(page).toHaveURL(/\/servicios\/1$/, { timeout: 30_000 })
    const toast = aviso(page, 'Entraste desde Horus')
    await expect(toast).toBeVisible()
    await expect(toast).toContainText('ya está vinculado con')
})

test('ticket usado o desconocido: error claro en pantalla, nunca el inicio', async ({ page }) => {
    await page.goto('/sso/entrar#tkt_desconocido_000000000000000001')
    await expect(page.locator('[data-prueba="sso-error"]')).toContainText('El enlace venció', { timeout: 30_000 })
    await expect(page).toHaveURL(/\/sso\/entrar$/)
    await page.goto('/sso/entrar')
    await expect(page.locator('[data-prueba="sso-error"]')).toContainText('Enlace incompleto')
})
