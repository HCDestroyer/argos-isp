import { expect, test, type Locator } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * La X de cerrar de los modales y paneles laterales no se monta sobre el título ni la descripción
 * (bug del 24 dic en el teléfono: «Control de velocidad · RB-Centro» a 390 px). Nuxt UI pone el botón
 * `absolute top-4 end-4`; `app.config.ts` le reserva su lugar en el encabezado. Con `CAPTURAS_DIR`
 * guarda la captura del modal.
 */

type Caja = { x: number, y: number, width: number, height: number }

function seCruzan(a: Caja, b: Caja): boolean {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** Título y descripción del diálogo (`data-slot`) contra su botón de cerrar. */
async function revisarEncabezado(dialogo: Locator): Promise<void> {
    const cerrar = await dialogo.locator('[data-slot="header"] > [data-slot="close"]').boundingBox()
    expect(cerrar).not.toBeNull()
    for (const slot of ['title', 'description']) {
        const texto = dialogo.locator(`[data-slot="header"] [data-slot="${slot}"]`)
        if (await texto.count() === 0 || !await texto.isVisible()) {
            continue
        }
        // Cada línea del texto, no solo su caja: la caja del bloque puede tocar la X sin que una letra lo haga.
        const lineas = await texto.evaluate((el) => {
            const rango = document.createRange()
            rango.selectNodeContents(el)
            return [...rango.getClientRects()].map(r => ({ x: r.x, y: r.y, width: r.width, height: r.height }))
        })
        expect(lineas.length).toBeGreaterThan(0)
        for (const linea of lineas) {
            expect(seCruzan(linea, cerrar!), `${slot} pasa por debajo de la X`).toBe(false)
        }
    }
}

test('la X de cerrar no se cruza con el título ni la descripción (Control de velocidad y su panel)', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/routers')
    await page.locator('[data-prueba="acciones-router-1"]').click({ timeout: 30_000 })
    await page.getByRole('menuitem', { name: /Control de velocidad/ }).click()
    const panel = page.getByRole('dialog', { name: /Velocidad · RB-Centro/ })
    await expect(panel).toBeVisible()
    await revisarEncabezado(panel)

    await panel.locator('[data-prueba="abrir-cambio-control"]').click()
    const modal = page.getByRole('dialog', { name: /Control de velocidad · RB-Centro/ })
    await expect(modal.locator('[data-prueba="editor-estrategia"]')).toBeVisible()
    await revisarEncabezado(modal)

    await modal.locator('[data-prueba="capa-tipo-cola"]').getByRole('radio', { name: 'CAKE' }).click()
    await modal.locator('[data-prueba="revisar-estrategia"]').click()
    await expect(modal.locator('[data-prueba="vista-previa-estrategia"]')).toBeVisible()
    await revisarEncabezado(modal)
    const carpeta = process.env.CAPTURAS_DIR
    if (carpeta) {
        await page.screenshot({ path: `${carpeta}/modal-cerrar-${test.info().project.name}.png` })
    }
})
