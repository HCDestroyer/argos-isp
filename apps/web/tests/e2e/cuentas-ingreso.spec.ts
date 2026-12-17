import { expect, test, type Page } from '@playwright/test'
import { abrirAjustes, elegirEmpresa, entrar } from './ayudas'

/**
 * Cuentas de ingreso (tableros `CuentasIngreso` y `CuentasIngresoMovil`, aprobados por el PM el
 * 16 dic 2026), en modo fixtures, a 1280 y 390 px, en claro y oscuro:
 * 1. Con «Todas las empresas» pide elegir una; en ArgosNet, la de siempre con cable e IPTV sin la
 *    cuenta del contador y las fijas del sistema con candado.
 * 2. Planes: «Hogar 20 Mbps» pasa a 4.1.07 sin confirmar y «Deshacer» lo regresa.
 * 3. Adicionales: crear la subcuenta en la misma ventana y usarla.
 * Las capturas quedan en `test-results/capturas-cuentas-ingreso/`.
 */
async function capturar(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(150)
        await page.screenshot({ path: `test-results/capturas-cuentas-ingreso/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png` })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

async function sinScrollHorizontal(page: Page): Promise<void> {
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(desborde).toBeLessThanOrEqual(1)
}

async function abrirCuentasIngreso(page: Page): Promise<void> {
    await abrirAjustes(page)
    await page.locator('[data-prueba="indice-ajustes"]').getByRole('link', { name: /^Cuentas de ingreso/ }).click()
    await expect(page).toHaveURL(/\/configuracion\/cuentas-ingreso/, { timeout: 20_000 })
}

async function pestana(page: Page, nombre: RegExp): Promise<void> {
    await page.locator('[data-prueba="pestanas-cuentas-ingreso"]').getByRole('tab', { name: nombre }).click()
}

test('la de siempre, cambiar un plan con «Deshacer» y crear la subcuenta ahí mismo', async ({ page }) => {
    // Tres pantallas, dos ventanas y ocho capturas (claro y oscuro): más que el plazo general.
    test.setTimeout(240_000)
    await entrar(page, 'admin@argos.test')
    await abrirCuentasIngreso(page)
    await expect(page.locator('[data-prueba="cuentas-ingreso-elige-empresa"]')).toBeVisible()
    await elegirEmpresa(page, /ArgosNet/)

    await expect(page.locator('[data-prueba="aviso-ya-facturado"]')).toContainText('Solo cambia lo que se facture desde ahora.')
    await expect(page.locator('[data-defecto="internet"]')).toContainText('4.1.01')
    await expect(page.locator('[data-defecto="cable"]')).toContainText('Falta la cuenta del contador')
    await expect(page.locator('[data-fija="mora"]')).toContainText('4.1.02')
    await capturar(page, 'la-de-siempre')
    await sinScrollHorizontal(page)

    // Planes: el Pyme ya tiene su propia cuenta; «Hogar 20 Mbps» pasa a la de instalación.
    await pestana(page, /Planes/)
    await expect(page.locator('[data-plan="3"]')).toContainText('4.1.09')
    await expect(page.locator('[data-plan="3"]')).toContainText('Propia')
    await capturar(page, 'planes')
    await sinScrollHorizontal(page)

    await page.locator('[data-cambiar="plan-2"]').click()
    const dialogo = page.getByRole('dialog', { name: '¿A qué cuenta va «Hogar 20 Mbps»?' })
    await expect(dialogo).toContainText('Lo ya facturado')
    await dialogo.getByText('Otra cuenta', { exact: true }).click()
    await dialogo.getByRole('option', { name: /4\.1\.07/ }).click()
    await capturar(page, 'cambiar')
    await dialogo.locator('[data-prueba="guardar-cuenta-ingreso"]').click()
    await expect(dialogo).toBeHidden()
    await expect(page.locator('[data-prueba="isla-texto"]')).toContainText('Hogar 20 Mbps va a 4.1.07 desde la próxima factura')
    await expect(page.locator('[data-plan="2"]')).toContainText('4.1.07')
    await page.locator('[data-prueba="isla-deshacer"]').click()
    await expect(page.locator('[data-plan="2"]')).toContainText('La de siempre')

    // Adicionales: la subcuenta nueva se crea en 4.1 y se usa en el mismo paso.
    await pestana(page, /Adicionales/)
    await page.locator('[data-cambiar="adicional-1"]').click()
    const adicional = page.getByRole('dialog', { name: '¿A qué cuenta va «Cuenta de streaming»?' })
    await adicional.getByText('Otra cuenta', { exact: true }).click()
    await adicional.locator('[data-prueba="abrir-crear-subcuenta"]').click()
    await adicional.locator('[data-prueba="nombre-subcuenta"] input, input[data-prueba="nombre-subcuenta"]').first().fill('Ingresos por video')
    await capturar(page, 'crear-subcuenta')
    await adicional.getByRole('button', { name: 'Crear y usar' }).click()
    await expect(adicional).toBeHidden()
    await expect(page.locator('[data-adicional="1"]')).toContainText('Ingresos por video')
    await expect(page.locator('[data-adicional="1"]')).toContainText('Propia')
})

test('el cajero no ve «Cuentas de ingreso»', async ({ page }) => {
    await entrar(page, 'cajero@argos.test')
    await page.goto('/configuracion/cuentas-ingreso')
    await expect(page.locator('[data-prueba="aviso-ya-facturado"]')).toHaveCount(0)
    await expect(page.locator('[data-defecto]')).toHaveCount(0)
})
