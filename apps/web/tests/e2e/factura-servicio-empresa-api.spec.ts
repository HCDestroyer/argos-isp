import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

/**
 * Los tableros «Factura, servicio y empresa» contra la API real (A3, #369) con `pnpm demo:datos`.
 * Solo corre con `PW_BASE_URL` (el panel con `NUXT_PUBLIC_API_BASE`) y `PW_API_URL` (la API):
 *
 *   PW_BASE_URL=http://127.0.0.1:3165 PW_API_URL=http://127.0.0.1:3444 pnpm test:e2e factura-servicio-empresa-api
 *
 * (la API con `CORS_ORIGINS` que incluya el origen del panel).
 *
 * Entra con el admin de desarrollo (`PW_EMAIL`, `PW_CLAVE`), lee por la API una factura pagada con
 * su pago y anula desde el panel dejando el pago como saldo a favor; revisa la lista con conteos, la
 * mensualidad del servicio y la empresa con sus 8 secciones. Cada corrida consume una factura
 * pagada de los datos de demostración.
 */
const API = process.env.PW_API_URL ?? ''
const EMAIL = process.env.PW_EMAIL ?? 'admin@argosisp.local'
const CLAVE = process.env.PW_CLAVE ?? 'admin12345'

test.skip(!process.env.PW_BASE_URL || !API, 'Solo contra la API real (PW_BASE_URL y PW_API_URL)')

interface FacturaApi { id: number, estado: string, pagado: string, servicio_id: number | null, empresa_id: number }

async function token(request: APIRequestContext): Promise<string> {
    const respuesta = await request.post(`${API}/api/v1/auth/login`, { data: { email: EMAIL, password: CLAVE } })
    expect(respuesta.ok()).toBe(true)
    return ((await respuesta.json()) as { token: string }).token
}

async function facturas(request: APIRequestContext, consulta: string): Promise<FacturaApi[]> {
    const respuesta = await request.get(`${API}/api/v1/facturas?${consulta}`, { headers: { authorization: `Bearer ${await token(request)}` } })
    expect(respuesta.ok()).toBe(true)
    return ((await respuesta.json()) as { data: FacturaApi[] }).data
}

async function entrar(page: Page): Promise<void> {
    await page.goto('/login')
    await page.getByLabel('Correo').fill(EMAIL)
    await page.getByLabel('Contraseña').fill(CLAVE)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page).not.toHaveURL(/\/login/)
}

test.beforeEach(async ({ page }) => {
    await entrar(page)
})

test('lista con conteos por pestaña y las columnas Cobro y SAT', async ({ page }) => {
    await page.goto('/facturas')
    await expect(page.locator('[data-cobro]:visible').first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('tab', { name: /Pagadas/ })).toBeVisible()
    await expect(page.locator('[data-prueba="filtro-sat"]')).toBeVisible()
})

test('anular una factura pagada deja el pago como saldo a favor', async ({ page, request }) => {
    const pagada = (await facturas(request, 'pestana=pagadas&limit=50')).find(f => f.estado === 'pagada' && Number(f.pagado) > 0)
    test.skip(!pagada, 'Sin facturas pagadas en los datos de demostración')
    await page.goto(`/facturas/${pagada!.id}`)
    await expect(page.locator('[data-prueba="franja-factura"] [data-cobro]')).toHaveText('Pagada', { timeout: 30_000 })
    await expect(page.locator('[data-prueba="que-se-puede"] [data-accion="cobrar"]')).toContainText('Ya está pagada')
    await page.locator('[data-prueba="hacer-anular"]').click()
    const panel = page.getByRole('dialog')
    await panel.locator('[data-prueba="anular-explicacion"]').fill('Prueba de la PR: se facturó el plan equivocado')
    await panel.locator('[data-prueba="anular-siguiente"]').click()
    await expect(panel.getByRole('radio', { name: /Dejarlo como saldo a favor/ })).toBeChecked()
    await panel.locator('[data-prueba="anular-siguiente"]').click()
    await expect(panel.locator('[data-prueba="anular-resumen"]')).toContainText('saldo a favor')
    await panel.locator('[data-prueba="anular-confirmar"]').click()
    await expect(panel.locator('[data-prueba="anular-hecho"]')).toBeVisible()
    await panel.locator('[data-prueba="anular-volver"]').click()
    await expect(page.locator('[data-prueba="franja-factura"] [data-cobro]')).toHaveText('Anulada')
})

test('servicio: la mensualidad lee sus periodos de la API', async ({ page, request }) => {
    const conServicio = (await facturas(request, 'limit=50')).find(f => f.servicio_id !== null)
    test.skip(!conServicio, 'Sin servicios con facturas')
    await page.goto(`/servicios/${conServicio!.servicio_id}`)
    const nueva = page.locator('[data-prueba="nueva-factura-servicio"]:visible, [data-prueba="nueva-factura-telefono"]:visible').first()
    await expect(nueva).toBeVisible({ timeout: 30_000 })
    await nueva.click()
    await expect(page.getByRole('dialog').locator('[data-prueba="periodos-mensualidad"]')).toBeVisible()
})

test('Ajustes › Empresas con las 8 secciones de la API', async ({ page }) => {
    await page.goto('/configuracion/empresas/resumen?empresa=1')
    await expect(page.locator('[data-prueba="empresa-secciones"] li')).toHaveCount(8, { timeout: 30_000 })
    await expect(page.locator('[data-prueba="empresa-completas"]')).toHaveText(/^\d de 8$/)
})
