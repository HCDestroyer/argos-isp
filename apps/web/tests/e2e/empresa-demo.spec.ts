import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { abrirCuenta, entrar, opcionesEmpresaCuenta } from './ayudas'

/**
 * Empresa de demostración (`EmpresaGrupo.es_demo`, PR #493 de A6): la etiqueta «Demo» (ícono +
 * texto + color de advertencia) en la lista de empresas, en su ficha y en el selector de la empresa
 * activa, en claro y oscuro, en la computadora y en el teléfono. La marca no se edita en el panel.
 * Con fixtures, la clave `argos_fixtures_empresa_demo` agrega «Conecta Altiplano · Demo» (id 3).
 */
const DEMO = /Conecta Altiplano · Demo/

/** La fila entera de una empresa en la cuenta: la opción del menú o la fila del panel (con su etiqueta). */
function filaEmpresaCuenta(page: Page, nombre: RegExp): Locator {
    const panel = page.locator('[data-prueba="cuenta-empresas"] [data-slot="item"]').filter({ hasText: nombre })
    return panel.or(page.getByRole('menuitemcheckbox', { name: nombre }))
}

for (const tema of ['light', 'dark'] as const) {
    test(`«Demo» en el selector, la lista y la ficha de la empresa (${tema})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: tema })
        await page.addInitScript(() => localStorage.setItem('argos_fixtures_empresa_demo', '1'))
        await entrar(page, 'admin@argos.test')

        // Selector de la empresa activa: solo la demo lleva la etiqueta.
        await abrirCuenta(page)
        const demo = opcionesEmpresaCuenta(page, DEMO)
        await expect(demo).toBeVisible({ timeout: 20_000 })
        await expect(filaEmpresaCuenta(page, DEMO).locator('[data-prueba="empresa-demo"]')).toHaveText('Demo')
        await expect(filaEmpresaCuenta(page, /ArgosNet/).locator('[data-prueba="empresa-demo"]')).toHaveCount(0)
        await expect(filaEmpresaCuenta(page, /Fibra del Sur/).locator('[data-prueba="empresa-demo"]')).toHaveCount(0)
        await page.keyboard.press('Escape')

        // Lista de empresas (pastillas) y ficha: la demo con «Demo»; la ficha de otra, sin ella.
        await page.goto('/configuracion/empresas')
        const pastillas = page.locator('[data-prueba="pastillas-empresa"]')
        // Con el servidor de desarrollo, la primera visita a una página la compila (varios segundos).
        await expect(pastillas.locator('[data-empresa="3"] [data-prueba="empresa-demo"]')).toBeVisible({ timeout: 20_000 })
        await expect(pastillas.locator('[data-prueba="empresa-demo"]')).toHaveCount(1)
        await pastillas.locator('[data-empresa="3"]').click()
        const ficha = page.locator('[data-prueba="empresa-datos"]')
        await expect(ficha.getByLabel('Nombre comercial')).toHaveValue('Conecta Altiplano · Demo')
        await expect(ficha.locator('[data-prueba="empresa-demo"]')).toBeVisible()
        await expect(ficha.locator('[data-prueba="empresa-demo"]')).toHaveAttribute('title', /nada de ella sale a clientes/)
        await pastillas.locator('[data-empresa="1"]').click()
        await expect(ficha.getByLabel('Nombre comercial')).toHaveValue('ArgosNet')
        await expect(ficha.locator('[data-prueba="empresa-demo"]')).toHaveCount(0)

        // Resumen de la empresa demo: la etiqueta junto al nombre.
        await page.goto('/configuracion/empresas/resumen?empresa=3')
        const resumen = page.locator('[data-prueba="empresa-resumen"]')
        await expect(resumen).toContainText('Conecta Altiplano · Demo', { timeout: 20_000 })
        await expect(resumen.locator('[data-prueba="empresa-demo"]').first()).toBeVisible()

        // Sin desbordes a lo ancho (390 px y 1280 px).
        const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(desborde).toBeLessThanOrEqual(0)
    })
}

test('sin la empresa demo no aparece ninguna etiqueta', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/configuracion/empresas')
    await expect(page.locator('[data-prueba="pastillas-empresa"] [data-empresa="1"]')).toBeVisible()
    await expect(page.locator('[data-prueba="empresa-demo"]')).toHaveCount(0)
    await abrirCuenta(page)
    await expect(opcionesEmpresaCuenta(page, /Fibra del Sur/)).toBeVisible()
    await expect(page.locator('[data-prueba="empresa-demo"]')).toHaveCount(0)
})
