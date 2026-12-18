import { expect, test, type Page } from '@playwright/test'
import { elegirClienteCobro, entrar, ir } from './ayudas'

/**
 * Atajos de teclado del panel (falla del 3 dic 2026: «las combinaciones de teclas no hacen nada»).
 * Se pulsa cada atajo que el panel anuncia (en el botón Buscar, en los `title` de los accesos, en
 * los `UKbd` de «Más» y del inicio, en «Ayuda y atajos» y en el cobro) y se revisa su efecto.
 *
 * Causa: el buscador lo registra Nuxt UI con `meta_k` (⌘K en Mac, Ctrl+K en Windows y Linux) y el
 * panel escribía «Ctrl K» fijo: en Mac, Ctrl+K no hacía nada. Y Alt+1…9 se ignoraba con el foco en
 * cualquier campo. Las pruebas corren con el agente de Windows de «Desktop Chrome», por eso nunca se
 * vio: aquí también se prueba con el de una Mac.
 *
 * Solo escritorio: en el teléfono no hay teclado físico (la isla y el menú se prueban en
 * `menu.spec.ts` y `marco-movil.spec.ts`).
 */

const AGENTE_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

test.skip(({ isMobile }) => isMobile, 'Atajos de teclado: solo en la computadora')

/** El buscador de secciones (`UDashboardSearch`). */
function buscador(page: Page) {
    return page.getByRole('dialog').getByPlaceholder('Ir a una sección…')
}

/** Pulsa el atajo y espera el buscador (el layout registra los atajos al hidratar). */
async function abrirBuscador(page: Page, teclas: string): Promise<void> {
    await expect(async () => {
        await page.keyboard.press(teclas)
        await expect(buscador(page)).toBeVisible({ timeout: 1000 })
    }).toPass()
}

async function cerrarBuscador(page: Page): Promise<void> {
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
}

test.describe('Windows y Linux', () => {
    test('Ctrl+K abre el buscador, también desde un campo, y el botón dice «Ctrl K»', async ({ page }) => {
        await entrar(page, 'admin@argos.test')
        await ir(page, 'Clientes', /\/clientes$/)
        await expect(page.locator('[data-prueba="buscar-atajo"]')).toHaveText('Ctrl K')
        await expect(page.locator('[data-prueba="buscar"]')).toHaveAttribute('aria-label', 'Buscar sección (Ctrl+K)')
        await abrirBuscador(page, 'Control+k')
        await buscador(page).fill('Promesas')
        await page.getByRole('dialog').getByRole('option', { name: /^Promesas/ }).click()
        await expect(page).toHaveURL(/\/promesas$/)
        await expect(page.getByRole('dialog')).toHaveCount(0)
        // Con el foco en un campo (el buscador de la lista) también abre.
        await ir(page, 'Clientes', /\/clientes$/)
        const campo = page.getByPlaceholder(/Nombre, NIT/).first()
        await campo.click()
        await abrirBuscador(page, 'Control+k')
        await cerrarBuscador(page)
    })

    test('Alt+1 y Alt+2 abren los accesos rápidos, también con el foco en un campo', async ({ page }) => {
        await entrar(page, 'admin@argos.test')
        const barra = page.locator('[data-prueba="accesos-rapidos"]')
        // De fábrica (admin): 1 Clientes, 2 Servicios; el title anuncia el atajo.
        await expect(barra.locator('[data-acceso="clientes"]')).toHaveAttribute('title', 'Clientes (Alt+1)')
        await expect(barra.locator('[data-acceso="servicios"]')).toHaveAttribute('title', 'Servicios (Alt+2)')
        await expect(async () => {
            await page.keyboard.press('Alt+Digit2')
            await expect(page).toHaveURL(/\/servicios$/, { timeout: 1000 })
        }).toPass()
        await page.keyboard.press('Alt+Digit1')
        await expect(page).toHaveURL(/\/clientes$/)
        // Dentro del buscador de la lista: antes no hacía nada.
        await page.getByPlaceholder(/Nombre, NIT/).first().click()
        await page.keyboard.press('Alt+Digit2')
        await expect(page).toHaveURL(/\/servicios$/)
        // Alt+3 abre el tercero (Cobrar), que va en «Más».
        await page.keyboard.press('Alt+Digit3')
        await expect(page).toHaveURL(/\/cobro$/)
        // En «Más» los números se ven con su tecla (`UKbd`): «Alt».
        await barra.locator('[data-prueba="mas-accesos"]').click()
        const mas = page.locator('[data-prueba="menu-accesos-rapidos"]')
        await expect(mas.getByRole('link', { name: /Cobrar/ })).toContainText('Alt')
        await page.keyboard.press('Escape')
    })

    test('Alt + teclado numérico abre los mismos accesos, también desde un campo y sin escribir', async ({ page }) => {
        // Falla del 16 dic 2026: solo reaccionaban los números de arriba (`Digit1`), no `Numpad1`.
        await entrar(page, 'admin@argos.test')
        await expect(async () => {
            await page.keyboard.press('Alt+Numpad2')
            await expect(page).toHaveURL(/\/servicios$/, { timeout: 1000 })
        }).toPass()
        await page.keyboard.press('Alt+Numpad1')
        await expect(page).toHaveURL(/\/clientes$/)
        // Con el foco en el buscador de la lista: abre y no escribe nada en el campo.
        const campo = page.getByPlaceholder(/Nombre, NIT/).first()
        await campo.click()
        await page.keyboard.press('Alt+Numpad1')
        await expect(campo).toHaveValue('')
        await page.keyboard.press('Alt+Numpad3')
        await expect(page).toHaveURL(/\/cobro$/)
    })

    test('«Ayuda y atajos» lista los atajos con la tecla del sistema', async ({ page }) => {
        await entrar(page, 'admin@argos.test')
        await page.locator('[data-prueba="menu-usuario"]').click()
        await page.getByRole('menuitem', { name: 'Ayuda y atajos' }).click()
        const ventana = page.getByRole('dialog', { name: 'Ayuda y atajos' })
        await expect(ventana).toContainText('Buscar una sección')
        await expect(ventana).toContainText('Ctrl')
        await expect(ventana).toContainText('Alt')
        await expect(ventana).toContainText('F2')
    })
})

test.describe('Mac', () => {
    test.use({ userAgent: AGENTE_MAC })

    test('⌘K y también Ctrl+K abren el buscador; el panel anuncia ⌘ y ⌥', async ({ page }) => {
        await entrar(page, 'admin@argos.test')
        await expect(page.locator('[data-prueba="buscar-atajo"]')).toHaveText('⌘ K')
        await expect(page.locator('[data-prueba="buscar"]')).toHaveAttribute('aria-label', 'Buscar sección (⌘K)')
        await abrirBuscador(page, 'Meta+k')
        await cerrarBuscador(page)
        // Ctrl+K: lo que el panel anunciaba y en Mac no hacía nada.
        await abrirBuscador(page, 'Control+k')
        await cerrarBuscador(page)
        const barra = page.locator('[data-prueba="accesos-rapidos"]')
        await expect(barra.locator('[data-acceso="clientes"]')).toHaveAttribute('title', 'Clientes (⌥1)')
        // Opción+número por la tecla física.
        await page.keyboard.press('Alt+Digit2')
        await expect(page).toHaveURL(/\/servicios$/)
        // Opción + teclado numérico.
        await page.keyboard.press('Alt+Numpad1')
        await expect(page).toHaveURL(/\/clientes$/)
    })
})

test('cobro: F2, números, punto, Retroceso, Enter y Esc', async ({ page }) => {
    await entrar(page, 'cajero@argos.test')
    await ir(page, 'Cobrar', /\/cobro/)
    const ahoraNo = page.getByRole('dialog').filter({ hasText: 'Cuenta el efectivo' }).getByRole('button', { name: 'Cancelar', exact: true })
    if (await ahoraNo.isVisible().catch(() => false)) {
        await ahoraNo.click()
    }
    // F2 lleva al buscador de clientes.
    await page.keyboard.press('F2')
    await expect(page.getByPlaceholder(/Buscar cliente: nombre/)).toBeFocused()
    await elegirClienteCobro(page, 'Juan Carlos', /Juan Carlos Ramírez/)
    await expect(page.locator('[data-prueba="a-cobrar"]')).toHaveText('Q 300.00')
    // Con el foco fuera de un campo, el teclado escribe en «Recibido».
    await page.locator('[data-prueba="a-cobrar"]').click()
    for (const tecla of ['3', '5', '0', '.', '5', 'Backspace', '0']) {
        await page.keyboard.press(tecla)
    }
    await expect(page.locator('[data-prueba="cambio"]')).toHaveText('Cambio a entregar: Q 50.00')
    // Enter abre la confirmación del cobro y Enter otra vez la confirma (el foco está en «Confirmar cobro»).
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-prueba="confirmar-cobro"]')).toBeFocused()
    await page.keyboard.press('Enter')
    const listo = page.locator('[data-prueba="cobro-listo"]')
    await expect(listo).toContainText('¡Cobro listo!')
    // Esc empieza el siguiente cobro.
    await page.keyboard.press('Escape')
    await expect(listo).toBeHidden()
})

test('accesos del encabezado navegan con un clic', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    const encabezado = page.locator('[data-prueba="capsula-haces"]')
    await encabezado.locator('[data-acceso="servicios"]').click()
    await expect(page).toHaveURL(/\/servicios$/)
    await encabezado.locator('[data-acceso="clientes"]').click()
    await expect(page).toHaveURL(/\/clientes$/)
    await encabezado.locator('[data-prueba="mas-accesos"]').click()
    await page.locator('[data-prueba="menu-accesos-rapidos"]').getByRole('link', { name: /Facturas/ }).click()
    await expect(page).toHaveURL(/\/facturas$/)
})
