import { expect, test } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * Gráficas aprobadas por el PM el 11 dic 2026 (tableros Graficas*): Inicio compacto (dos gráficas
 * de 150 px en una fila; en el teléfono una sola con Montos/Conteos) y una gráfica arriba de la
 * tabla de cada reporte, con «Gráfica / Tabla» en escritorio.
 */
test('Inicio compacto: dos gráficas en una fila en escritorio, una con Montos/Conteos en el teléfono', async ({ page, isMobile }) => {
    await entrar(page, 'admin@argos.test')
    if (isMobile) {
        const tarjeta = page.locator('[data-prueba="grafica-inicio-movil"]')
        await expect(tarjeta).toBeVisible()
        await expect(tarjeta.locator('[data-prueba="hallazgo"]')).toHaveText(/cobrado el \d+ %/)
        await expect(page.locator('[data-prueba="graficas-inicio"]')).toBeHidden()
        await tarjeta.locator('[data-prueba="grafica-movil-conteos"]').click()
        await expect(tarjeta.locator('[data-prueba="hallazgo"]')).toHaveText(/\d+ facturas? y \d+ pagos?/)
        // 6 meses a lo ancho.
        await expect(tarjeta.locator('[data-categoria]')).toHaveCount(6)
        return
    }
    const fila = page.locator('[data-prueba="graficas-inicio"]')
    await expect(fila).toBeVisible()
    const montos = fila.locator('[data-prueba="grafica-montos"]')
    const conteos = fila.locator('[data-prueba="grafica-conteos"]')
    await expect(conteos).toBeVisible()
    // Las dos tarjetas se miden en el mismo instante: Inicio sigue cargando otras tarjetas y la fila
    // puede bajar unos píxeles entre dos `boundingBox()` seguidos (en CI, 4 px entre una y otra).
    const desfase = await fila.evaluate((el) => {
        const [a, b] = ['grafica-montos', 'grafica-conteos'].map(p => el.querySelector(`[data-prueba="${p}"]`)?.getBoundingClientRect())
        return a && b ? Math.abs(a.top - b.top) : null
    })
    expect(desfase).toBe(0)
    // 150 px de gráfica, sin espacio vacío debajo.
    const grafica = await montos.locator('[data-prueba="grafica-columnas"]').boundingBox()
    expect(grafica?.height).toBe(150)
    // La frase no se corta con «…».
    const titulo = montos.locator('[data-prueba="hallazgo"]')
    expect(await titulo.evaluate(e => getComputedStyle(e).textOverflow)).not.toBe('ellipsis')
    // Al pasar el mouse, el recuadro con todas las series del mes.
    await montos.locator('[data-categoria]').last().hover()
    await expect(montos.locator('[data-prueba="recuadro-grafica"]')).toContainText('Pendiente')
    // «Tabla» muestra los mismos números.
    await montos.locator('[data-prueba="ver-tabla"]').click()
    await expect(montos.locator('[data-prueba="tabla-grafica"]')).toContainText('Facturado')
})

test('cada reporte lleva su gráfica arriba de la tabla de siempre', async ({ page, isMobile }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/reportes/facturado-vs-cobrado')
    const graficas = page.locator('[data-prueba="graficas-reporte"]')
    await expect(graficas).toBeVisible()
    await expect(graficas.locator('[data-prueba="grafica-fvc"] [data-prueba="hallazgo"]')).toHaveText(/va cobrado el \d+ %/)
    // El % cobrado va aparte: un solo eje por gráfica.
    await expect(graficas.locator('[data-prueba="grafica-fvc-pct"] [data-prueba="grafica-lineas"]')).toBeAttached()
    const tabla = page.locator('[data-prueba="tabla-reporte"]')
    await expect(tabla).toBeAttached()
    const [g, t] = [await graficas.boundingBox(), await tabla.boundingBox()]
    expect(g && t && g.y < t.y).toBe(true)
    if (!isMobile) {
        await graficas.locator('[data-prueba="grafica-fvc"] [data-prueba="ver-tabla"]').click()
        await expect(graficas.locator('[data-prueba="tabla-grafica"]')).toContainText('% cobrado')
    }

    await page.goto('/reportes/cartera-vencida')
    await expect(page.locator('[data-prueba="grafica-car"] [data-prueba="hallazgo"]')).toHaveText(/concentra el \d+ % de lo vencido/)
    await expect(page.locator('[data-prueba="grafica-car"] [data-prueba="antiguedad"]').first()).toBeVisible()
})
