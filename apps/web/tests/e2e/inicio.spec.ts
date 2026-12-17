import { expect, test, type Locator, type Page } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * Inicio aprobado por el PM el 16 dic 2026 (tableros `Dashboard1216Final` y `Dashboard1216FinalMovil`).
 * Lo que el PM más criticó: tarjetas de una misma fila con distinto alto. Aquí se mide con
 * `boundingBox` en cada fila, con datos, cargando y con una parte que falla.
 */
const FILAS = ['fila-contadores', 'fila-hoy', 'fila-salud', 'graficas-inicio'] as const

async function altosDeFila(fila: Locator): Promise<number[]> {
    const hijos = fila.locator(':scope > *')
    const altos: number[] = []
    for (let i = 0; i < await hijos.count(); i++) {
        const caja = await hijos.nth(i).boundingBox()
        if (caja) {
            altos.push(Math.round(caja.height))
        }
    }
    return altos
}

async function filasParejas(page: Page) {
    for (const nombre of FILAS) {
        const fila = page.locator(`[data-prueba="${nombre}"]`)
        if (!(await fila.isVisible())) {
            continue
        }
        const altos = await altosDeFila(fila)
        expect(altos.length, `${nombre}: tarjetas en la fila`).toBeGreaterThan(1)
        expect(Math.max(...altos) - Math.min(...altos), `${nombre}: ${altos.join(', ')} px`).toBeLessThanOrEqual(1)
    }
}

test.afterEach(async ({ page }) => {
    await page.evaluate(() => localStorage.removeItem('argos_fixtures_fallas')).catch(() => undefined)
})

test('Inicio: franja compacta, contadores, «Para hoy», pagos, gráficas y salud; mismo alto en cada fila', async ({ page, isMobile }) => {
    await entrar(page, 'admin@argos.test')
    await expect(page.locator('[data-prueba="contador-cobro"][data-estado="datos"]')).toBeVisible()
    await expect(page.locator('[data-prueba="contador-red"][data-estado="datos"]')).toBeVisible()
    await expect(page.locator('[data-prueba="salud-estado-general"]')).toBeAttached()

    const franja = page.locator('[data-prueba="bienvenida"]')
    const caja = await franja.boundingBox()
    expect(caja?.height).toBe(isMobile ? 52 : 80)
    await expect(franja.getByRole('link', { name: 'Cobrar' })).toHaveCount(0)

    // Limitados, cortados y retirados abren su lista filtrada.
    await expect(page.locator('[data-prueba="servicios-suspendido"]')).toHaveAttribute('href', '/servicios?estado=suspendido')
    // Red solo cuenta: qué router falla va en «Salud de los routers».
    await expect(page.locator('[data-prueba="contador-red"]')).not.toContainText('CCR-Mixco')
    await expect(page.locator('[data-prueba="salud-routers"] li').first()).toHaveAttribute('data-estado', 'caido')
    // Salen de Inicio los accesos rápidos y el registro del sistema.
    await expect(page.getByRole('heading', { name: 'Registro del sistema' })).toHaveCount(0)

    if (isMobile) {
        // Teléfono: una columna con «Para hoy» primero, 3 renglones y «Ver N más».
        const hoy = await page.locator('[data-prueba="para-hoy"]').boundingBox()
        const cobro = await page.locator('[data-prueba="contador-cobro"]').boundingBox()
        expect(hoy && cobro && hoy.y < cobro.y).toBe(true)
        await expect(page.locator('[data-prueba="para-hoy"] li:visible')).toHaveCount(3)
        await page.locator('[data-prueba="para-hoy-mas"]').click()
        await expect(page.locator('[data-prueba="para-hoy"] li:visible')).toHaveCount(4)
        await expect(page.locator('[data-prueba="grafica-inicio-movil"]')).toBeVisible()
        return
    }
    // Escritorio (admin): contadores arriba, en una fila de 4.
    const contadores = page.locator('[data-prueba="fila-contadores"]')
    const [a, d] = [await contadores.locator(':scope > *').first().boundingBox(), await contadores.locator(':scope > *').nth(3).boundingBox()]
    expect(a && d && Math.abs(a.y - d.y)).toBe(0)
    const hoy = await page.locator('[data-prueba="para-hoy"]').boundingBox()
    expect(a && hoy && a.y < hoy.y).toBe(true)
    await filasParejas(page)

    // «Ver» de Red baja hasta «Salud de los routers».
    await page.locator('[data-prueba="contador-red"] [data-prueba="contador-ver"]').click()
    await expect(page.locator('[data-prueba="salud-routers"]')).toBeInViewport()
})

test('Inicio: si falla la lectura de routers, Red y Salud de los routers lo dicen con Reintentar y la fila sigue pareja', async ({ page, isMobile }) => {
    await entrar(page, 'admin@argos.test')
    await page.evaluate(() => localStorage.setItem('argos_fixtures_fallas', JSON.stringify({ 'GET /api/v1/routers': 500 })))
    await page.reload()
    const red = page.locator('[data-prueba="contador-red"]')
    await expect(red).toHaveAttribute('data-estado', 'error')
    await expect(red.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await expect(page.locator('[data-prueba="salud-routers-error"]')).toBeVisible()
    await expect(page.locator('[data-prueba="contador-cobro"]')).toHaveAttribute('data-estado', 'datos')
    if (!isMobile) {
        await expect(page.locator('[data-prueba="salud-estado-general"]')).toBeAttached()
        await filasParejas(page)
    }
})

test('Inicio: con error del resumen, la alerta con Reintentar en lugar de los contadores, sin totales', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.evaluate(() => localStorage.setItem('argos_fixtures_fallas', JSON.stringify({ 'GET /api/v1/dashboard/resumen': 503 })))
    await page.reload()
    const alerta = page.locator('[data-prueba="tablero-error"]')
    await expect(alerta).toContainText('No se pudieron leer los indicadores')
    await expect(alerta.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await expect(page.locator('[data-prueba="fila-contadores"]')).toHaveCount(0)
    await expect(page.locator('[data-prueba="graficas-inicio"]')).toHaveCount(0)
    await expect(page.locator('[data-prueba="para-hoy"]')).toBeVisible()
})
