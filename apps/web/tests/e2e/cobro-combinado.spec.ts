import { expect, test, type Page } from '@playwright/test'
import { elegirClienteCobro, entrar, ir } from './ayudas'

/**
 * Cobrar combinado (diseños aprobados por el PM el 16 dic 2026: `AdjCobro`, `CertCajaCobrar` y
 * `Pagos1216*`), en 1280 y 390:
 * 1. el comprobante (foto) se sube al elegirlo, su miniatura sale en la confirmación y queda en el pago;
 * 2. con FEL opcional y caja «El cajero elige», quien tiene el permiso apaga «Certificar factura
 *    (FEL)», elige el motivo y el recibo ofrece «Certificar ahora»;
 * 3. Pagos: el clip de la fila, la vista rápida con el comprobante y la ficha con su historial.
 */
const CAPTURAS = '/tmp/claude-0/s/519202288890/scratchpad/cobro-combinado'

/** JPEG mínimo válido (la API y los fixtures revisan la firma, no la extensión). */
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')

function telefono(page: Page): boolean {
    return (page.viewportSize()?.width ?? 1280) < 1024
}

async function captura(page: Page, nombre: string): Promise<void> {
    await page.screenshot({ path: `${CAPTURAS}/${nombre}-${telefono(page) ? '390' : '1280'}.png` })
}

async function depositoConBoleta(page: Page, boleta: string): Promise<void> {
    await page.locator('[data-prueba="metodos-cobro"]').getByRole('tab', { name: /Depósito/ }).click()
    await page.getByLabel('Número de boleta').fill(boleta)
    // Con varias cuentas no hay una de fábrica: se elige la primera.
    const cuenta = page.getByRole('combobox', { name: 'Cuenta de destino' })
    if (await cuenta.isVisible() && (await cuenta.textContent())?.includes('Elegir')) {
        await cuenta.click()
        await page.getByRole('option').first().click()
    }
}

async function adjuntar(page: Page): Promise<void> {
    const campo = page.locator('[data-prueba="campo-comprobante"]')
    await campo.locator('input[type="file"]').first().setInputFiles({ name: 'boleta-88213490.jpg', mimeType: 'image/jpeg', buffer: JPEG })
    await expect(campo).toHaveAttribute('data-estado', 'listo')
    await expect(campo).toContainText('boleta-88213490.jpg')
}

// Cobro, Pagos y ficha en un mismo flujo: más que los 90 s por defecto con la máquina cargada.
test.describe.configure({ timeout: 180_000 })

test.afterEach(async ({ page }) => {
    await page.evaluate(() => localStorage.removeItem('argos_fixtures_parche_cajas')).catch(() => {})
})

test('comprobante al cobrar: se sube, se ve en la confirmación y queda en el pago', async ({ page }) => {
    await entrar(page, 'cajero@argos.test')
    await ir(page, 'Cobrar', /\/cobro/)
    await elegirClienteCobro(page, 'Juan Carlos', /Juan Carlos Ramírez/)
    await expect(page.locator('[data-prueba="cobrar"]')).toHaveText(/^Cobrar Q /)
    await depositoConBoleta(page, '77001234')
    await adjuntar(page)
    await captura(page, 'cobrar-con-comprobante')

    await page.locator('[data-prueba="cobrar"]').click()
    await expect(page.locator('[data-prueba="confirmacion-adjunto"]')).toContainText('boleta-88213490.jpg')
    // FEL obligatoria en ArgosNet: sin interruptor, la línea fija.
    await expect(page.locator('[data-prueba="cobro-certificacion"]')).toContainText('La factura se certifica al cobrar')
    await expect(page.locator('[data-prueba="interruptor-certificar"]')).toHaveCount(0)
    await captura(page, 'confirmar-con-comprobante')
    await page.locator('[data-prueba="confirmar-cobro"]').click()

    await expect(page.locator('[data-prueba="cobro-listo"]')).toContainText('¡Cobro listo!')
    await expect(page.locator('[data-prueba="cobro-listo-comprobante"]')).toContainText('boleta-88213490.jpg')
    await page.locator('[data-prueba="siguiente-cliente"]').click()

    // Pagos: el clip en la fila y la vista rápida con el comprobante.
    await ir(page, 'Pagos', /\/pagos/)
    const fila = page.locator('[data-prueba="tabla-pagos"] tbody tr').first()
    await expect(fila.locator('[data-prueba="clip-comprobante"]')).toBeVisible()
    await fila.locator('td').nth(2).click()
    // La vista rápida se teletransporta a `body`: su sección Comprobante es la única de la página.
    const comprobante = page.locator('[data-prueba="pago-comprobante"]')
    await expect(comprobante).toHaveAttribute('data-estado', 'con', { timeout: 15_000 })
    await expect(comprobante).toContainText('boleta-88213490.jpg')
    await captura(page, 'pagos-vista-rapida')

    // La ficha: Resumen con el comprobante e Historial con el cobro.
    await page.locator('[data-prueba="abrir-pago"]').click()
    await expect(page).toHaveURL(/\/pagos\/\d+$/)
    await expect(page.locator('[data-prueba="franja-pago"]')).toBeVisible()
    await expect(page.locator('[data-prueba="pago-comprobante"]')).toContainText('lo subió Carlos Cajero al cobrar')
    await page.getByRole('tab', { name: /Historial/ }).click()
    await expect(page.locator('[data-prueba="historial-pago"]')).toContainText('Registró el cobro')
    await captura(page, 'pago-ficha-historial')
})

test('certificación opcional: el cajero con permiso apaga «Certificar factura (FEL)» y luego certifica', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    // Caja Oficina (la del admin) en «El cajero elige» y la empresa con la FEL opcional.
    await page.evaluate(() => localStorage.setItem('argos_fixtures_parche_cajas', JSON.stringify({ 2: { certificacion: 'elige_operador', fel_modo: 'opcional', certificar_por_defecto: true } })))
    await ir(page, 'Cobrar', /\/cobro/)
    await elegirClienteCobro(page, 'Juan Carlos', /Juan Carlos Ramírez/)
    await expect(page.locator('[data-prueba="cobrar"]')).toHaveText(/^Cobrar Q /)
    await depositoConBoleta(page, '77005678')
    await page.locator('[data-prueba="cobrar"]').click()

    const interruptor = page.locator('[data-prueba="interruptor-certificar"]')
    await expect(interruptor).toBeVisible()
    await expect(interruptor).toHaveAttribute('aria-checked', 'true')
    await interruptor.click()
    await expect(page.locator('[data-prueba="confirmar-cobro"]')).toHaveText('Confirmar cobro sin certificar')
    await page.locator('[data-prueba="motivo-no-certificar"]').getByRole('button', { name: 'No la pidió' }).click()
    await captura(page, 'confirmar-sin-certificar')
    await page.locator('[data-prueba="confirmar-cobro"]').click()

    const listo = page.locator('[data-prueba="cobro-listo"]')
    await expect(listo).toContainText('¡Cobro listo!')
    const fel = listo.locator('[data-prueba="pago-fel"]')
    await expect(fel).toContainText('Sin certificar')
    await captura(page, 'recibo-sin-certificar')
    await fel.locator('[data-prueba="certificar-ahora"]').click()
    await expect(fel).not.toContainText('Sin certificar')
})
