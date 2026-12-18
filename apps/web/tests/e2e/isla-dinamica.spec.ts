import { expect, test, type Page } from '@playwright/test'
import { entrar, esperarGuardado, guardarEnIsla, ir, isla } from './ayudas'

/**
 * Isla dinámica (PM, 3 dic 2026; tableros `IslaDinamica*`): una cápsula oscura abajo y al centro que
 * aparece solo con algo pendiente. Se prueba cada estado en escritorio y teléfono:
 * cambios sin guardar → guardando → guardado con «Deshacer», salir con cambios (se sacude y no
 * sale), error con «Reintentar», selección en una lista, cobro y proceso largo.
 */

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024

/** Editar cliente: la página de edición (la ficha abre el mismo formulario en un panel lateral). */
async function editarCliente(page: Page, id: number) {
    await page.goto(`/clientes/${id}/editar`)
    const nombre = page.getByLabel('Nombre', { exact: true }).first()
    await expect(nombre).toBeVisible()
    return nombre
}

test('editar cliente: cambios, salir sin guardar, guardar y deshacer', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    const nombre = await editarCliente(page, 1)
    const original = await nombre.inputValue()
    // Sin cambios no hay isla.
    await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
    await nombre.fill(`${original} Editado`)
    const laIsla = isla(page)
    await expect(laIsla).toHaveAttribute('data-estado', 'cambios')
    await expect(laIsla).toContainText('1 cambio sin guardar')
    await expect(page.locator('.isla-dinamica-region[role="status"][aria-live="polite"]').first()).toBeAttached()
    // Botones de 36 px en escritorio y 44 px en el teléfono (se mide cuando terminó de entrar).
    await expect.poll(async () => Math.round((await laIsla.locator('[data-prueba="isla-guardar"]').boundingBox())!.height)).toBe(esTelefono(page) ? 44 : 36)

    // Salir con cambios: no sale, la isla se sacude y lo dice.
    await page.getByRole('link', { name: 'Inicio', exact: true }).filter({ visible: true }).first().click()
    await expect(page.locator('[data-prueba="isla-aviso-salir"]')).toContainText('Tienes cambios sin guardar')
    await expect(page).toHaveURL(/\/clientes\/1\/editar$/)

    await guardarEnIsla(page)
    await esperarGuardado(page)
    await expect(isla(page).locator('[data-prueba="isla-deshacer"]')).toBeVisible()
    await expect(nombre).toHaveValue(`${original} Editado`)
    // «Deshacer» vuelve a mandar lo de antes.
    await isla(page).locator('[data-prueba="isla-deshacer"]').click()
    await esperarGuardado(page, 'Se deshizo el cambio')
    await expect(nombre).toHaveValue(original)
    // Luego se va sola.
    await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0, { timeout: 6_000 })
})

/**
 * Un formulario solo tiene cambios después de que la persona toca algo: abrirlo y salir sin tocar
 * nada no muestra la isla ni detiene la navegación (lo que la pantalla cambia sola al cargar no
 * cuenta; CI de la PR #375).
 */
test('abrir un formulario sin tocarlo y salir: sin isla y la navegación no se detiene', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    const formularios = [
        '/clientes/1/editar',
        '/configuracion/empresa',
        '/configuracion/empresas',
        '/configuracion/cajas',
        '/configuracion/reglas-cobro',
        '/configuracion/fel',
        '/usuarios/roles',
    ]
    for (const ruta of formularios) {
        await test.step(ruta, async () => {
            await page.goto(ruta)
            await page.locator('main, [id^="dashboard-panel"]').first().waitFor({ timeout: 15_000 })
            await page.waitForLoadState('networkidle', { timeout: 15_000 })
            await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
            await page.getByRole('link', { name: 'Inicio', exact: true }).filter({ visible: true }).first().click()
            await expect(page).toHaveURL(/\/$/)
            await expect(page.locator('[data-prueba="isla-aviso-salir"]')).toHaveCount(0)
        })
    }
    // El panel de editar servicio: abrirlo y cerrarlo sin tocar nada.
    await page.goto('/servicios/1')
    await page.locator('[data-prueba="editar-servicio"]').click({ timeout: 20_000 })
    const panel = page.getByRole('dialog', { name: /^Editar / })
    await expect(panel).toBeVisible()
    await page.waitForLoadState('networkidle', { timeout: 15_000 })
    await expect(panel.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
})

test('editar cliente: el error de la API queda en la isla con «Reintentar» y los cambios se conservan', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    const nombre = await editarCliente(page, 1)
    await nombre.fill('X')
    await guardarEnIsla(page)
    const laIsla = isla(page)
    await expect(laIsla).toHaveAttribute('data-estado', 'error')
    await expect(laIsla).toContainText('No se guardó: revisa los campos marcados')
    await expect(laIsla.locator('[data-prueba="isla-reintentar"]')).toBeVisible()
    await expect(nombre).toHaveValue('X')
    // Al corregir, vuelve a «Guardar».
    await nombre.fill('Cliente corregido')
    await expect(laIsla).toHaveAttribute('data-estado', 'cambios')
    await laIsla.locator('[data-prueba="isla-descartar"]').click()
    await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
})

test('selección en una lista: cartera con «Registrar gestión» y quitar la selección', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Cartera', /\/cartera/)
    const tabla = page.locator('[data-prueba="tabla-por-cobrar"]')
    await expect(tabla).toBeVisible()
    await tabla.getByRole('checkbox').nth(1).check()
    await tabla.getByRole('checkbox').nth(2).check()
    const laIsla = isla(page)
    await expect(laIsla).toHaveAttribute('data-estado', 'seleccion')
    await expect(laIsla).toContainText('2 clientes elegidos')
    await expect(laIsla.locator('[data-prueba="registrar-gestion"]')).toBeVisible()
    await laIsla.locator('[data-prueba="isla-quitar-seleccion"]').click()
    await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
    await expect(tabla.getByRole('checkbox').nth(1)).not.toBeChecked()
})

test('proceso largo: generar las del mes sigue en la isla al cambiar de pantalla', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Facturas', /\/facturas$/)
    await page.locator('[data-prueba="generar-del-mes"]').click()
    await page.getByRole('dialog').locator('[data-prueba="confirmar-accion"]').click()
    const laIsla = isla(page)
    await expect(laIsla).toHaveAttribute('data-estado', /proceso-(corriendo|listo)/)
    await expect(laIsla).toHaveAttribute('data-estado', 'proceso-listo')
    await expect(laIsla).toContainText(/Listo · \d+ facturas? emitidas?/)
    // Sigue visible en otra pantalla y lleva a las facturas.
    await ir(page, 'Clientes', /\/clientes$/)
    await expect(isla(page)).toHaveAttribute('data-estado', 'proceso-listo')
    await isla(page).locator('[data-prueba="isla-ver"]').click()
    await expect(page).toHaveURL(/\/facturas$/)
    await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
})

test('cobro en el teléfono: facturas marcadas y «Cobrar Q …» en la isla', async ({ page }) => {
    test.skip(!esTelefono(page), 'En escritorio el cobro ya está a la vista: la isla no lo repite')
    await entrar(page, 'cajero@argos.test')
    await ir(page, 'Cobrar', /\/cobro/)
    // A mano (sin `elegirClienteCobro`, que ya pulsa «Cobrar» de la isla para seguir).
    const ahoraNo = page.getByRole('dialog').filter({ hasText: 'Cuenta el efectivo' }).getByRole('button', { name: 'Cancelar', exact: true })
    if (await ahoraNo.isVisible().catch(() => false)) {
        await ahoraNo.click()
    }
    await page.getByPlaceholder(/Buscar cliente: nombre/).fill('Juan Carlos')
    await page.getByRole('option', { name: /Juan Carlos Ramírez/ }).click()
    const laIsla = isla(page)
    await expect(laIsla).toHaveAttribute('data-estado', 'cobro')
    await expect(laIsla).toContainText(/\d+ facturas? · Q 300\.00/)
    await expect(laIsla.locator('[data-prueba="continuar-cobro"]')).toHaveText('Cobrar Q 300.00')
    // Va justo encima de la navegación de abajo.
    const nav = (await page.locator('[data-prueba="isla-movil"]').boundingBox())!
    const caja = (await laIsla.boundingBox())!
    expect(caja.y + caja.height).toBeLessThanOrEqual(nav.y)
    await laIsla.locator('[data-prueba="continuar-cobro"]').click()
    await expect(page.locator('[data-prueba="cobrar"]')).toBeVisible()
})
