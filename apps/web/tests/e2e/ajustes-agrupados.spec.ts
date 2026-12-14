import { expect, test, type Page } from '@playwright/test'
import { abrirAjustes, entrar, irAjuste } from './ayudas'

/**
 * Ajustes agrupados (tableros AjustesAgrupados, Bancos, PortalCliente y Respaldos; PM 13 dic 2026),
 * en modo fixtures, a 1280 y 390 px, claro y oscuro: el buscador lleva a la pestaña, las rutas
 * viejas redirigen, Bancos y Portal del cliente con sus pestañas y Respaldos e importación con
 * «Hacer respaldo ahora», el detalle y borrar (motivo y clave). Exportar tiene su prueba en
 * `exportar.spec.ts`. Las capturas quedan en
 * `test-results/capturas-ajustes-agrupados/` para compararlas con `.claude/diseno/capturas/ajustes-agrupados/`.
 */
const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024

async function enAmbosTemas(page: Page, nombre: string): Promise<void> {
    const ancho = page.viewportSize()?.width ?? 1280
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(200)
        await page.screenshot({ path: `test-results/capturas-ajustes-agrupados/${nombre}-${ancho}-${tema === 'light' ? 'claro' : 'oscuro'}.png` })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

async function sinScrollHorizontal(page: Page): Promise<void> {
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(desborde).toBeLessThanOrEqual(1)
}

function buscador(page: Page) {
    return page.locator('input[data-prueba="buscar-ajuste"], [data-prueba="buscar-ajuste"] input').first()
}

test.beforeEach(async ({ page }) => {
    await entrar(page, 'admin@argos.test')
})

test('Ajustes: las entradas «Todo junto» y las palabras de antes llevan a su pestaña', async ({ page }) => {
    await abrirAjustes(page)
    const indice = page.locator('[data-prueba="indice-ajustes"]')
    await expect(indice.locator('[data-ajuste="bancos"]')).toContainText('Todo junto')
    await expect(indice.locator('[data-ajuste="importar"]')).toHaveCount(0)
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'ajustes')

    await buscador(page).fill('origen')
    await expect(indice.locator('[data-prueba="resultado-pestana"]')).toContainText('pestaña «Bancos de origen»')
    await enAmbosTemas(page, 'ajustes-buscar-origen')
    await buscador(page).press('Enter')
    await expect(page).toHaveURL(/\/configuracion\/bancos\?pestana=origen$/)
    await expect(page.locator('[data-prueba="bancos-origen"]')).toBeVisible()
})

test('Bancos: dos pestañas, la ruta vieja y la llegada desde Empresas', async ({ page }) => {
    await page.goto('/configuracion/cuentas-bancarias')
    await expect(page).toHaveURL(/\/configuracion\/bancos\?pestana=cuentas$/)
    await expect(page.locator('[data-cuenta]').first()).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Bancos', level: 1 })).toBeVisible()
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'bancos-cuentas')

    await page.locator('[data-prueba="pestanas-ajuste"]').getByRole('tab', { name: 'Bancos de origen' }).click()
    await expect(page).toHaveURL(/pestana=origen/)
    await expect(page.locator('[data-prueba="leyenda-bancos"]')).toBeVisible()
    await enAmbosTemas(page, 'bancos-origen')
    // «Atrás» vuelve a la pestaña anterior.
    await page.goBack()
    await expect(page).toHaveURL(/pestana=cuentas/)

    await page.goto('/configuracion/bancos?pestana=cuentas&empresa=1')
    await expect(page.locator('[data-prueba="vienes-de-empresas"]')).toContainText('Vienes de Empresas')
    await enAmbosTemas(page, 'bancos-desde-empresas')
})

test('Portal del cliente: contraseña y nodos en pestañas', async ({ page }) => {
    await irAjuste(page, 'Portal del cliente', /\/configuracion\/portal-cliente$/)
    await expect(page.locator('[data-prueba="pestanas-ajuste"]')).toContainText('Nodos del portal')
    await page.locator('[data-prueba="empresa-ajuste"]').waitFor()
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'portal-contrasena')
    await page.goto('/configuracion/nodos-portal')
    await expect(page).toHaveURL(/\/configuracion\/portal-cliente\?pestana=nodos$/)
    await expect(page.locator('[data-nodo="portal-mixco"]')).toBeVisible()
    await enAmbosTemas(page, 'portal-nodos')
})

test('Respaldos: lista, hacer uno ahora, detalle, borrar con motivo y clave; Importar y Exportar', async ({ page }) => {
    await page.goto('/configuracion/respaldos')
    await expect(page.locator('[data-prueba="tabla-respaldos"]')).toBeVisible()
    await expect(page.locator('[data-prueba="servicio-respaldos"]')).toContainText('Cifrado con age')
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'respaldos')

    // Detalle (panel lateral) del manual de Ana y borrar (nivel 3).
    await page.locator('[data-respaldo="7"]').click()
    await expect(page.locator('[data-prueba="detalle-respaldo"]')).toContainText('argosisp-')
    await enAmbosTemas(page, 'respaldos-detalle')
    await page.locator('[data-prueba="detalle-borrar"]').click()
    const dialogo = page.getByRole('dialog', { name: /Borrar el respaldo manual/ })
    await expect(dialogo).toBeVisible()
    await dialogo.getByRole('textbox').first().fill('Ya no hace falta: era antes de importar')
    await dialogo.locator('[data-prueba="escribir-confirmar"]').locator('input').or(dialogo.locator('input[data-prueba="escribir-confirmar"]')).fill('argosisp-20261213T151502Z-manual')
    await enAmbosTemas(page, 'respaldos-borrar')
    await dialogo.getByRole('button', { name: 'Borrar respaldo' }).click()
    await expect(page.getByText('Respaldo borrado', { exact: true })).toBeVisible()
    await expect(page.locator('[data-respaldo="7"]')).toHaveCount(0)

    // «Hacer respaldo ahora»: sin confirmar; termina solo.
    await page.locator(esTelefono(page) ? '[data-prueba="respaldar-ahora-movil"]' : '[data-prueba="respaldar-ahora"]').click()
    await expect(page.getByText('Respaldo pedido', { exact: true })).toBeVisible()
    await expect(page.locator('[data-estado="en_curso"]')).toBeVisible()
    await enAmbosTemas(page, 'respaldos-en-curso')
    await expect(page.locator('[data-estado="en_curso"]')).toHaveCount(0, { timeout: 20_000 })

    await page.locator('[data-prueba="pestanas-ajuste"]').getByRole('tab', { name: 'Importar' }).click()
    await expect(page.locator('[data-prueba="pestana-importar"]')).toBeVisible()
    await enAmbosTemas(page, 'respaldos-importar')
    await page.locator('[data-prueba="pestanas-ajuste"]').getByRole('tab', { name: /Exportar/ }).click()
    await expect(page.locator('[data-prueba="pestana-exportar"]')).toBeVisible()
    await expect(page.locator('[data-prueba="exportar-incluye"]')).toContainText('Qué no lleva')
    await enAmbosTemas(page, 'respaldos-exportar')

    // La ruta vieja de Importar con una corrida va al asistente.
    await page.goto('/configuracion/importar?corrida=1')
    await expect(page).toHaveURL(/\/configuracion\/respaldos\/importar\?corrida=1$/)
})
