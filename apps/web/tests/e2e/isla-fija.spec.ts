import { expect, test, type Locator, type Page } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * La isla dinámica con cambios sin guardar flota abajo, sobre la pantalla (PM, 17 dic 2026): al
 * desplazarse por una edición larga se queda a la vista, nunca al final del contenido. Tableros
 * `IslaDinamica*`: abajo y al centro del contenido en escritorio, encima de la navegación en el
 * teléfono y, dentro de un panel lateral, pegada al final del panel.
 *
 * Guardián: en escritorio y teléfono, en pantallas con la isla del layout y con la de un panel, se
 * baja al principio, a la mitad y al final del contenido y la isla tiene que caber en la ventana.
 * Falla si un envoltorio (`overflow: hidden`, `transform`, `filter`, `contain`…) vuelve a romper su
 * `position: fixed` o su `sticky`.
 */

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024

/**
 * El contenedor que se desplaza: el que más desborda dentro del panel lateral abierto o, sin panel,
 * en la página (el cuerpo del panel o el de un marco con su propio desplazamiento, como Ajustes).
 */
async function contenedor(page: Page): Promise<Locator> {
    await page.evaluate(() => {
        const dialogos = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter(d => d.offsetParent !== null || d.getClientRects().length)
        const raiz: ParentNode = dialogos.at(-1) ?? document
        let mejor: HTMLElement | null = null
        for (const el of raiz.querySelectorAll<HTMLElement>('*')) {
            el.removeAttribute('data-prueba-desplazable')
            const { overflowY } = getComputedStyle(el)
            if ((overflowY === 'auto' || overflowY === 'scroll') && el.getClientRects().length) {
                const sobra = el.scrollHeight - el.clientHeight
                if (sobra > 0 && (!mejor || sobra > mejor.scrollHeight - mejor.clientHeight)) {
                    mejor = el
                }
            }
        }
        mejor?.setAttribute('data-prueba-desplazable', '')
    })
    return page.locator('[data-prueba-desplazable]')
}

async function islaEnVentana(page: Page, donde: string): Promise<void> {
    const laIsla = page.locator('[data-prueba="isla-dinamica"]').filter({ visible: true }).last()
    await expect(laIsla).toHaveAttribute('data-estado', 'cambios')
    const desplazable = await contenedor(page)
    await expect(desplazable, `${donde}: sin contenido que se desplace`).toHaveCount(1)
    const { alto, visible } = await desplazable.evaluate(el => ({ alto: el.scrollHeight, visible: el.clientHeight }))
    // Si no hubiera desplazamiento la prueba no probaría nada.
    expect(alto, `${donde}: el contenido tiene que desbordar`).toBeGreaterThan(visible + 200)
    const ventana = page.viewportSize()!
    for (const fraccion of [0, 0.5, 1]) {
        await desplazable.evaluate((el, f) => {
            el.scrollTop = (el.scrollHeight - el.clientHeight) * f
        }, fraccion)
        await expect.poll(async () => {
            const caja = await laIsla.boundingBox()
            return caja !== null && caja.y >= 0 && caja.y + caja.height <= ventana.height
        }, { message: `${donde}: la isla a la vista con el contenido al ${fraccion * 100} %` }).toBe(true)
    }
    if (esTelefono(page) && !(await page.getByRole('dialog').filter({ visible: true }).count())) {
        // En el teléfono, encima de la navegación de abajo.
        const nav = (await page.locator('[data-prueba="isla-movil"]').boundingBox())!
        const caja = (await laIsla.boundingBox())!
        expect(caja.y + caja.height).toBeLessThanOrEqual(nav.y)
    }
}

async function descartar(page: Page): Promise<void> {
    await page.locator('[data-prueba="isla-dinamica"]').filter({ visible: true }).last().locator('[data-prueba="isla-descartar"]').click()
    await expect(page.locator('[data-prueba="isla-dinamica"]').filter({ visible: true })).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
    await entrar(page, 'admin@argos.test')
})

test('Clientes › Editar (página): la isla queda a la vista al desplazarse', async ({ page }) => {
    await page.goto('/clientes/1/editar')
    // Con el servidor de desarrollo, la primera visita compila la pantalla (varios segundos).
    const nombre = page.getByLabel('Nombre', { exact: true }).first()
    await expect(nombre).toBeVisible({ timeout: 30_000 })
    await nombre.fill('María José Pérez López (editado)')
    await islaEnVentana(page, '/clientes/1/editar')
    await descartar(page)
})

test('Clientes › ficha › Editar (panel lateral): la isla queda a la vista al desplazarse', async ({ page }) => {
    await page.goto('/clientes/1?tab=datos')
    const editar = page.locator('[data-prueba="editar-cliente"]').filter({ visible: true }).first()
    await expect(editar).toBeVisible({ timeout: 30_000 })
    await editar.click()
    const panel = page.getByRole('dialog', { name: /^Editar / })
    const nombre = panel.getByLabel('Nombre', { exact: true }).first()
    await expect(nombre).toBeVisible()
    await nombre.fill('María José Pérez López (editado)')
    await islaEnVentana(page, 'ficha del cliente › Editar')
    // La isla sigue dentro del panel (no la del layout, que queda detrás).
    await expect(panel.locator('[data-prueba="isla-dinamica"]')).toBeVisible()
    await descartar(page)
})

test('Servicios › Editar (panel lateral): la isla queda a la vista al desplazarse', async ({ page }) => {
    await page.goto('/servicios/1')
    const editar = page.locator('[data-prueba="editar-servicio"]')
    await expect(editar).toBeVisible({ timeout: 30_000 })
    await editar.click()
    const panel = page.getByRole('dialog', { name: /^Editar / })
    const mac = panel.getByLabel('MAC del equipo')
    await expect(mac).toBeVisible()
    await mac.fill('AA:BB:CC:DD:EE:01')
    await islaEnVentana(page, 'servicio › Editar')
    await expect(panel.locator('[data-prueba="isla-dinamica"]')).toBeVisible()
    await descartar(page)
})

test('Ajustes › Datos de la empresa: la isla queda a la vista al desplazarse', async ({ page }) => {
    // Una ventana baja (laptop pequeña) para que el formulario desborde también en escritorio.
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 })
    await page.goto('/configuracion/empresa')
    const horario = page.getByLabel('Horario').first()
    await expect(horario).toBeVisible({ timeout: 30_000 })
    await horario.fill('Lunes a sábado, 8:00 a 18:00')
    await islaEnVentana(page, '/configuracion/empresa')
    await descartar(page)
})
