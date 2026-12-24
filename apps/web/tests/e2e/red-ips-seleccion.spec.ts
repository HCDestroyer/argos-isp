import { expect, test, type Page } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * Ficha del router › «Red e IPs» (tableros `Redes1216RouterRed` y `Redes1216RouterRedMovil`): al
 * tocar una IP del mapa aparece su detalle debajo. Bug del PM (24 dic 2026): con una IP elegida el
 * diseño se desbordaba a lo ancho. En escritorio y teléfono, el detalle de 1 IP no saca la página
 * ni la vista rápida de su tarjeta. Con `CAPTURAS_DIR` guarda capturas en claro y oscuro.
 */

const CAPTURAS = process.env.CAPTURAS_DIR

async function capturar(page: Page, nombre: string, proyecto: string) {
    if (!CAPTURAS) {
        return
    }
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${CAPTURAS}/${nombre}-${proyecto}-${tema === 'light' ? 'claro' : 'oscuro'}.png` })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

/**
 * Ningún desborde horizontal: ni la página ni el cuerpo del panel (tiene su propio scroll), ni la
 * vista rápida. La lista sangra a los bordes de su tarjeta con margen negativo: eso no cuenta.
 */
async function sinDesborde(page: Page) {
    const medidas = await page.evaluate(() => {
        const raiz = document.documentElement
        let cuerpo: HTMLElement | null = document.querySelector<HTMLElement>('[data-prueba="router-red-ips"], [data-prueba="lista-redes"]')
        while (cuerpo && !['auto', 'scroll'].includes(getComputedStyle(cuerpo).overflowY)) {
            cuerpo = cuerpo.parentElement
        }
        const cajas = [cuerpo, ...document.querySelectorAll<HTMLElement>('[data-prueba="vista-rapida-red"]')]
            .filter((el): el is HTMLElement => el !== null && el.clientWidth > 0)
            .map(el => ({ scroll: el.scrollWidth, cliente: el.clientWidth }))
        return { scroll: raiz.scrollWidth, cliente: raiz.clientWidth, cajas, conCuerpo: cuerpo !== null }
    })
    expect(medidas.scroll).toBeLessThanOrEqual(medidas.cliente)
    expect(medidas.conCuerpo).toBe(true)
    for (const caja of medidas.cajas) {
        expect(caja.scroll).toBeLessThanOrEqual(caja.cliente + 1)
    }
}

/** La caja `hija` no se sale de `madre` a lo ancho. */
async function dentroDe(page: Page, hija: string, madre: string) {
    const a = await page.locator(hija).first().boundingBox()
    const b = await page.locator(madre).first().boundingBox()
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(a!.x).toBeGreaterThanOrEqual(b!.x - 1)
    expect(a!.x + a!.width).toBeLessThanOrEqual(b!.x + b!.width + 1)
}

test('Red e IPs: elegir 1 IP del mapa muestra su detalle sin desbordar la página ni la vista rápida', async ({ page }, info) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/routers/1?pestana=red')
    await expect(page.locator('[data-prueba="router-red-ips"]')).toBeVisible()
    const escritorio = info.project.name === 'escritorio'
    if (!escritorio) {
        // En el teléfono la vista rápida se abre al tocar la red, a pantalla completa.
        await page.locator('[data-prueba="router-red-ips"] [data-red]').first().click()
    }
    const rapida = escritorio ? '[data-prueba="router-red-ips"] aside' : '[role="dialog"]'
    const mapa = page.locator(`${rapida} [data-prueba="mapa-celdas"]`)
    await expect(mapa).toBeVisible()
    await sinDesborde(page)

    // Una asignada (detalle más largo: cliente, user PPP, plan y fecha).
    await mapa.locator('[data-estado="asignada"]').first().click()
    const detalle = page.locator(`${rapida} [data-prueba="mapa-detalle"]`)
    await expect(detalle).toBeVisible()
    await capturar(page, 'red-ips-1-ip', info.project.name)
    await sinDesborde(page)
    await dentroDe(page, `${rapida} [data-prueba="mapa-detalle"]`, rapida)
    await dentroDe(page, `${rapida} [data-prueba="mapa-celdas"]`, rapida)

    // Otra IP (libre) reemplaza el detalle sin cambiar el ancho.
    await mapa.locator('[data-estado="libre"]').first().click()
    await expect(detalle).toContainText('Libre')
    await sinDesborde(page)
    await dentroDe(page, `${rapida} [data-prueba="mapa-detalle"]`, rapida)
})

test('Red › Direcciones IP: la misma vista rápida con 1 IP elegida no desborda', async ({ page }, info) => {
    test.skip(info.project.name !== 'escritorio', 'En el teléfono la vista rápida es la misma de la ficha del router (prueba anterior)')
    await entrar(page, 'admin@argos.test')
    await page.goto('/red/ips')
    const rapida = '[data-prueba="detalle-red"]'
    const mapa = page.locator(`${rapida} [data-prueba="mapa-celdas"]`)
    await expect(mapa).toBeVisible({ timeout: 30_000 })
    await mapa.locator('[data-estado="asignada"]').first().click()
    await expect(page.locator(`${rapida} [data-prueba="mapa-detalle"]`)).toBeVisible()
    await sinDesborde(page)
    await dentroDe(page, `${rapida} [data-prueba="mapa-detalle"]`, rapida)
})
