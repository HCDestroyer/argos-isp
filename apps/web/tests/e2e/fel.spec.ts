import { expect, test, type Page } from '@playwright/test'
import { elegirEmpresa, entrar, fijarHoyFixtures, ir } from './ayudas'

/**
 * Abre la factura de un DTE rechazado desde la cola. La lista sin filtro ya trae un NCRE rechazado
 * y su primera factura está certificada: la fila se elige por su propio estado, no la primera de
 * la tabla (antes de que llegara la lista filtrada, `toContainText('Rechazado')` pasaba y el clic
 * abría la factura certificada).
 */
async function abrirFacturaRechazada(page: Page): Promise<void> {
    const atajo = page.locator('[data-prueba="atajo-rechazado"]')
    await atajo.click()
    await expect(atajo).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/estado=rechazado/)
    const factura = page.getByRole('link', { name: /^Factura #\d+$/ })
    const fila = page.locator('[data-prueba="tabla-dte"] tbody tr').filter({ hasText: 'Rechazado' }).filter({ has: factura }).first()
    await fila.getByRole('link', { name: /^Factura #\d+$/ }).click()
    await expect(page).toHaveURL(/\/facturas\/\d+$/)
}

test('Ajustes → Factura electrónica (FEL): credenciales sin secretos, desactivar con avisos vivos muestra la cuenta y el aviso global', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    // PlanEmpresaConfig: se entra desde «Empresas», que abre la sección con su empresa ya elegida.
    await ir(page, 'Factura electrónica (FEL)', /\/configuracion\/fel/)
    await elegirEmpresa(page, /ArgosNet/)

    await expect(page.locator('[data-prueba="fel-modo"]')).toHaveText('Obligatoria')
    const pruebas = page.locator('[data-credenciales="pruebas"]')
    await expect(pruebas.locator('[data-prueba="credenciales-estado"]')).toHaveText('Configuradas')
    await pruebas.getByRole('button', { name: 'Probar' }).click()
    await expect(page.getByText('Credenciales válidas').first()).toBeVisible()
    // Los avisos emergentes van abajo a la derecha, encima de «Guardar»; con el puntero encima no
    // se cierran solos. Se aparta el puntero y se espera a que se vayan, como haría una persona.
    await page.mouse.move(0, 0)
    await expect(page.getByRole('region', { name: /Notifications/ }).locator('li')).toHaveCount(0, { timeout: 20_000 })

    await page.locator('[data-prueba="fel-modos"]').getByText('Desactivada').click()
    await page.locator('[data-prueba="fel-guardar"]').click()
    await expect(page.locator('[data-prueba="fel-avisos-por-certificar"]')).toContainText(/\d+ avisos de cobro sin certificar/)

    // La FEL de Fibra del Sur está desactivada: su alerta se ve en todo el panel.
    await elegirEmpresa(page, /Fibra del Sur/)
    await expect(page.locator('[data-prueba="fel-desactivada"]')).toBeVisible()
    await ir(page, 'Facturas', /\/facturas$/)
    await expect(page.locator('[data-prueba="aviso-fel-desactivada"]')).toBeVisible()
})

test('cola de DTE: un rechazado se reintenta y se certifica; la factura muestra autorización, serie y número', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Facturación electrónica', /\/dte/)
    await abrirFacturaRechazada(page)

    // Rediseño (OperFacturaDetalle): la factura electrónica va en su pestaña.
    await page.getByRole('tab', { name: 'Factura electrónica' }).click()
    const fel = page.locator('[data-prueba="factura-fel"]')
    await expect(fel.locator('[data-prueba="dte-estado"]')).toHaveText('Rechazado')
    await expect(fel.locator('[data-prueba="dte-error"]')).toContainText('SAT')
    await fel.locator('[data-prueba="dte-reintentar"]').click()
    await expect(fel.locator('[data-prueba="dte-estado"]')).toHaveText('Certificado', { timeout: 15_000 })
    await expect(fel.locator('[data-prueba="dte-autorizacion"]')).toContainText(/[0-9A-F]{8}-/)
    await expect(fel.locator('[data-prueba="dte-serie-numero"]')).toContainText(' · ')

    await fel.locator('[data-prueba="dte-xml"]').click()
    await expect(page.locator('[data-prueba="dte-xml-contenido"]')).toContainText('GTDocumento')
})

test('anular una factura certificada en dos pasos: anulación pendiente y luego anulada', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Facturación electrónica', /\/dte/)
    await abrirFacturaRechazada(page)
    // Rediseño (OperFacturaDetalle): la factura electrónica va en su pestaña.
    await page.getByRole('tab', { name: 'Factura electrónica' }).click()
    const fel = page.locator('[data-prueba="factura-fel"]')
    await expect(fel.locator('[data-prueba="dte-estado"]')).toHaveText('Rechazado')
    await fel.locator('[data-prueba="dte-reintentar"]').click()
    await expect(fel.locator('[data-prueba="dte-estado"]')).toHaveText('Certificado', { timeout: 15_000 })

    // PlanFacturaAnular: el panel guiado; sin pagos, del motivo pasa a «Revisar».
    await page.locator('[data-prueba="hacer-anular"]').click()
    const panel = page.getByRole('dialog')
    await panel.locator('[data-prueba="anular-explicacion"]').fill('El servicio se dio de baja antes del periodo')
    await panel.locator('[data-prueba="anular-siguiente"]').click()
    await expect(panel.locator('[data-prueba="anular-resumen"]')).toContainText('Anulación en proceso')
    await panel.locator('[data-prueba="anular-confirmar"]').click()
    await expect(panel.locator('[data-prueba="anular-hecho"]')).toHaveText('Anulación pedida a la SAT')
    await panel.locator('[data-prueba="anular-volver"]').click()
    await expect(page.locator('[data-prueba="franja-factura"] [data-cobro]')).toHaveText('Anulada', { timeout: 15_000 })
    await expect(fel.locator('[data-prueba="dte-estado"]')).toHaveText('Anulado')
})

test('integridad del libro: con la cadena rota, el cierre del mes lo explica y lleva a la integridad', async ({ page }) => {
    // El mes que se ofrece cerrar sale de «hoy»: con el reloj real, en noviembre se ofrecía 2026-10
    // (aún sin terminar en los fixtures) y el cierre fallaba por otra razón. Hoy = el de los fixtures.
    await fijarHoyFixtures(page)
    await entrar(page, 'admin@argos.test')
    await page.evaluate(() => localStorage.setItem('argos_fixtures_cadena_rota', JSON.stringify({ 1: 'hash_distinto' })))
    await ir(page, 'Periodos y cierres', /\/libro\/cierres/)
    await elegirEmpresa(page, /ArgosNet/)
    await page.locator('[data-prueba="abrir-cerrar-periodo"]').click()
    const modal = page.getByRole('dialog')
    await modal.locator('[data-prueba="confirmar-cierre"]').click()
    await expect(modal.locator('[data-prueba="cierre-error"]')).toContainText('La cadena del libro no verifica')
    await modal.locator('[data-prueba="cierre-a-integridad"]').click()
    await expect(page.locator('[data-prueba="integridad-ruptura"]')).toContainText('Ruptura en el sello 5')
    await page.evaluate(() => localStorage.removeItem('argos_fixtures_cadena_rota'))
})

test('Ajustes → Factura electrónica (FEL): cambiar de empresa recarga el certificador, el modo y las credenciales de la otra', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Factura electrónica (FEL)', /\/configuracion\/fel/)
    await elegirEmpresa(page, /ArgosNet/)
    await expect(page.locator('[data-prueba="fel-modo"]')).toHaveText('Obligatoria')
    await expect(page.locator('[data-credenciales="pruebas"]')).toContainText('argosnet')
    await expect(page.getByText('ArgosNet · NIT').first()).toBeVisible()

    await elegirEmpresa(page, /Fibra del Sur/)
    await expect(page.locator('[data-prueba="fel-modo"]')).toHaveText('Desactivada')
    await expect(page.getByText('Fibra del Sur · NIT').first()).toBeVisible()
    await expect(page.locator('[data-credenciales="pruebas"]')).not.toContainText('argosnet')
})
