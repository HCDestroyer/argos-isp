import { expect, test, type Page } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * Búsqueda avanzada de clientes, aprobada por el PM el 16 dic (tableros `Busqueda1216Simple`,
 * `Busqueda1216Avanzada`, `Busqueda1216Resultados` y `Busqueda1216Movil`): la caja encuentra por
 * dirección y por número de factura y dice por qué; el panel de criterios cuenta antes de aplicar;
 * chips, contador, Guardar, Guardadas, Compartir y Exportar; sin resultados dice qué quitar; los
 * criterios viven en la URL («Atrás» vuelve a la búsqueda anterior). En escritorio y teléfono.
 */

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640

const filas = (page: Page) => page.locator('[data-prueba="lista-fija-filas"] tbody tr')

/** «Búsqueda avanzada» en escritorio; «Filtros (n)» en el teléfono (la misma hoja). */
async function abrirAvanzada(page: Page) {
    await page.locator(esTelefono(page) ? '[data-prueba="filtros-telefono"]' : '[data-prueba="busqueda-avanzada-abrir"]').click()
    const panel = page.getByRole('dialog', { name: 'Búsqueda avanzada' })
    await expect(panel).toBeVisible()
    return panel
}

async function sinScrollHorizontal(page: Page): Promise<void> {
    const anchos = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, visible: document.documentElement.clientWidth }))
    expect(anchos.scroll).toBeLessThanOrEqual(anchos.visible)
}

test('la caja encuentra por dirección sin tildes ni mayúsculas y cada fila dice por qué', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes')
    await expect(filas(page)).toHaveCount(29)

    // Al enfocar la caja vacía, la ayuda dice qué se puede escribir.
    const caja = page.getByLabel(/Buscar clientes/)
    await caja.focus()
    const ayuda = page.locator('[data-prueba="ayuda-busqueda"]')
    await expect(ayuda).toContainText('Dirección del cliente o de sus servicios')
    await expect(ayuda).toContainText('Número de factura o recibo')

    await caja.fill('SÉCTOR b')
    await expect(ayuda).toBeHidden()
    await expect(filas(page)).toHaveCount(5)
    const porque = filas(page).first().locator('[data-prueba="coincidencia"]:visible')
    await expect(porque).toContainText('Dirección')
    await expect(porque.locator('mark').first()).toHaveText('sector B')
    await expect(page).toHaveURL(/q=S%C3%89CTOR/)
    await sinScrollHorizontal(page)
})

test('número de factura: sale arriba y Enter la abre', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes')
    await page.getByLabel(/Buscar clientes/).fill('2426348482')
    const exacta = page.locator('[data-prueba="factura-exacta"]')
    await expect(exacta).toContainText('Factura A8723B3D 2426348482')
    await expect(filas(page)).toHaveCount(1)
    await expect(filas(page).first().locator('[data-prueba="coincidencia"]:visible')).toContainText('Factura')
    await expect(exacta.getByRole('link', { name: 'Ir al cliente' })).toHaveAttribute('href', '/clientes/12')
    await page.getByLabel(/Buscar clientes/).press('Enter')
    await expect(page).toHaveURL(/\/facturas\/1410$/)
})

test('búsqueda avanzada: cuenta antes de aplicar, chips, quitar y «Atrás» vuelve', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes')
    await expect(filas(page)).toHaveCount(29)

    const panel = await abrirAvanzada(page)
    const ver = panel.locator('[data-prueba="avanzada-ver"]')
    await expect(ver).toHaveText('Ver 29 clientes')
    await panel.locator('[data-prueba="avanzada-estados"]').getByRole('button', { name: 'Suspendido' }).click()
    await expect(ver).toHaveText('Ver 3 clientes')
    await panel.getByRole('radiogroup', { name: 'Correo' }).getByRole('radio', { name: 'Con correo' }).click()
    await expect(panel.locator('[data-prueba="avanzada-chips"]')).toContainText('Estado')
    await expect(ver).toHaveText(/Ver \d+ clientes?/)
    const texto = await ver.textContent()
    await ver.click()
    await expect(panel).toBeHidden()

    await expect(page).toHaveURL(/estado=suspendido/)
    await expect(page).toHaveURL(/correo=1/)
    const cuantos = Number(/Ver (\d+)/.exec(texto ?? '')?.[1])
    await expect(filas(page)).toHaveCount(cuantos)
    const barra = page.locator('[data-prueba="criterios-barra"]')
    await expect(barra.locator('[data-criterio="estados"]')).toContainText('Suspendido')
    if (esTelefono(page)) {
        await expect(page.locator('[data-prueba="filtros-telefono"]')).toHaveText('Filtros (2)')
        await expect(page.locator('[data-prueba="total-telefono"]')).toContainText(`${cuantos} cliente`)
    }
    else {
        await expect(barra.locator('[data-prueba="criterios-total"]')).toContainText(`${cuantos} cliente`)
        await expect(page.locator('[data-prueba="contador-filtros"]')).toHaveText('2')
    }

    // Quitar un chip agrega una entrada al historial: «Atrás» vuelve a la búsqueda con los dos.
    await barra.locator('[data-criterio="correo"]').getByRole('button', { name: /Quitar Correo/ }).click()
    await expect(page).not.toHaveURL(/correo=1/)
    await expect(filas(page)).toHaveCount(3)
    await page.goBack()
    await expect(page).toHaveURL(/correo=1/)
    await expect(filas(page)).toHaveCount(cuantos)
    await expect(barra.locator('[data-criterio="correo"]')).toBeVisible()
    await sinScrollHorizontal(page)
})

test('sin resultados dice cuántos saldrían quitando cada criterio, y «Quitar» lo quita', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes?estado=suspendido&correo=0')
    const vacio = page.locator('[data-prueba="sin-resultados"]')
    await expect(vacio).toContainText('Ningún cliente cumple los 2 criterios juntos')
    const opcion = vacio.locator('[data-prueba="sin-resultados-opcion"]', { hasText: 'Sin «Correo: sin correo»' })
    await expect(opcion).toContainText('3 clientes')
    await opcion.getByRole('button', { name: 'Quitar' }).click()
    await expect(filas(page)).toHaveCount(3)
    await expect(page).not.toHaveURL(/correo=/)
})

test('error de la lista: «Reintentar» y ningún contador inventado', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes')
    await page.evaluate(() => localStorage.setItem('argos_fixtures_fallas', JSON.stringify({ 'GET /api/v1/clientes': 500, 'GET /api/v1/clientes/contar': 500 })))
    await page.goto('/clientes?estado=suspendido')
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await expect(page.locator('[data-prueba="criterios-total"]')).not.toContainText(/\d/)
    await expect(page.locator('[data-prueba="total-telefono"]')).toHaveCount(0)
    await page.evaluate(() => localStorage.removeItem('argos_fixtures_fallas'))
})

test('guardar la búsqueda, verla en Guardadas y aplicar una del equipo', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes')
    await expect(filas(page)).toHaveCount(29)
    const panel = await abrirAvanzada(page)
    await panel.locator('[data-prueba="avanzada-estados"]').getByRole('button', { name: 'Suspendido' }).click()
    await panel.locator('[data-prueba="avanzada-guardar"]').click()

    const modal = page.getByRole('dialog', { name: '¿Cómo se llama esta búsqueda?' })
    await modal.locator('[data-prueba="guardar-nombre"]').fill('Para cortar hoy')
    await modal.locator('[data-prueba="guardar-compartir"]').click()
    await modal.locator('[data-prueba="guardar-confirmar"]').click()
    await expect(modal).toBeHidden()
    await expect(page).toHaveURL(/estado=suspendido/)

    await page.locator('[data-prueba="guardadas"]').click()
    await expect(page.getByRole('menuitem', { name: /Para cortar hoy/ })).toContainText('1 criterio')
    await page.getByRole('menuitem', { name: /Para cortar mañana/ }).click()
    // «Para cortar mañana» (de Karla): suspendidos sin promesa.
    await expect(page).toHaveURL(/promesa=0/)
    await expect(page.locator('[data-prueba="criterios-barra"] [data-criterio="promesa"]')).toContainText('sin promesa')
})

test('compartir copia el enlace y exportar descarga el archivo', async ({ page, context }) => {
    test.skip(esTelefono(page), 'Compartir y Exportar van en la barra de escritorio')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes?deuda=1&zona=1')
    const barra = page.locator('[data-prueba="criterios-barra"]')
    await expect(barra.locator('[data-prueba="criterios-total"]')).toContainText('cliente')

    await barra.locator('[data-prueba="criterios-compartir"]').click()
    await expect(page.getByText('Enlace copiado', { exact: true })).toBeVisible()
    const enlace = await page.evaluate(() => navigator.clipboard.readText())
    expect(enlace).toMatch(/\/clientes\?.*zona=1/)
    expect(enlace).toMatch(/deuda=1/)

    await barra.locator('[data-prueba="criterios-exportar"]').click()
    const modal = page.locator('[data-prueba="exportar-clientes"]')
    await expect(modal.getByRole('button', { name: 'NIT o DPI' })).toHaveAttribute('aria-pressed', 'false')
    await modal.getByRole('radio', { name: 'CSV' }).click()
    const descarga = page.waitForEvent('download')
    await page.locator('[data-prueba="exportar-confirmar"]').click()
    expect((await descarga).suggestedFilename()).toMatch(/^clientes-.*\.csv$/)
})
