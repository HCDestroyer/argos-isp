import { expect, test } from '@playwright/test'
import { entrar, fijarHoyFixtures } from './ayudas'

/**
 * Plan de contabilidad, B10 (tablero `PlanContaConciliar`, «Pareja con retención»): la transferencia
 * del Hotel Posada del Valle (agente retenedor de IVA) llega con Q54.00 menos que su factura; la
 * línea lo dice, la cuenta muestra cómo se llega al monto del banco y «Registrar el pago y
 * conciliar» la deja conciliada. Escritorio y teléfono.
 *
 * Con `PM_CAPTURAS=<carpeta>` guarda la captura de la pantalla en esa carpeta.
 */
test('conciliar la transferencia de un cliente que retiene IVA', async ({ page }, info) => {
    await fijarHoyFixtures(page)
    await entrar(page, 'admin@argos.test')
    await page.goto('/bancos/extractos/2')
    await expect(page.locator('[data-prueba="avance-conciliacion"]')).toHaveText('0 de 2', { timeout: 30_000 })

    await page.locator('[data-elegir-linea="101"]').click()
    const tarjeta = page.locator('[data-prueba="pareja-retencion"]')
    await expect(tarjeta).toBeVisible()
    await expect(tarjeta.getByText('Coincide: el cliente retuvo IVA')).toBeVisible()
    // la factura con qué se facturó y la retención con su tasa (datos de A3, 16 dic)
    await expect(tarjeta.locator('[data-prueba="pareja-facturas"]')).toContainText(/Factura .+ · Hotel Posada del Valle/)
    await expect(tarjeta.locator('[data-prueba="pareja-facturas"]')).toContainText(/Internet|·/)
    await expect(tarjeta.locator('[data-prueba="pareja-cuenta"]')).toContainText('Retención de IVA (15 % del IVA)')
    await expect(tarjeta.locator('[data-prueba="pareja-cuenta"]')).toContainText('Q 3,360.00')
    await expect(tarjeta.locator('[data-prueba="pareja-cuenta"]')).toContainText('− Q 54.00')
    await expect(tarjeta.locator('[data-prueba="pareja-a-recibir"]')).toHaveText('Q 3,306.00 · cuadra')

    const carpeta = process.env.PM_CAPTURAS
    if (carpeta) {
        const telefono = info.project.name === 'telefono'
        await tarjeta.locator(telefono ? '[data-prueba="pareja-registrar"]' : '[data-prueba="pareja-a-recibir"]').scrollIntoViewIfNeeded()
        await page.screenshot({ path: `${carpeta}/conciliar-pareja-con-retencion-${telefono ? '390' : '1280'}.png` })
    }

    await tarjeta.locator('[data-prueba="pareja-registrar"]').click()
    await expect(page.locator('[data-prueba="avance-conciliacion"]')).toHaveText('1 de 2')
    await expect(page.locator('[data-con-retencion="101"]')).toHaveCount(0)
})
