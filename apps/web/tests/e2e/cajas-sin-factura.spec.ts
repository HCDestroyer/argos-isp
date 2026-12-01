import { expect, test, type Page } from '@playwright/test'
import { entrar, fijarHoyFixtures, ir } from './ayudas'

/**
 * Caja sin factura y recibo de pago (tableros B11*, aprobados por el PM el 30 nov 2026), en 1280 y
 * 390, claro y oscuro: marcar una caja sin factura (sugerencia de «Solo estas personas» y
 * confirmación), «Nueva caja» con la caja chica sin encargado, el reporte «Cobros en cajas sin
 * factura» con el recibo anulado y su sello, «Pagada · Recibo #N» en la factura, Ajustes › Cajas y
 * efectivo y «¿Se factura?» en los conceptos.
 */
function esTelefono(page: Page): boolean {
    return (page.viewportSize()?.width ?? 1280) < 1024
}

async function pestana(page: Page, nombre: RegExp) {
    await page.locator('[data-prueba="pestanas-conta"]').getByRole('tab', { name: nombre }).click()
}

test('marcar una caja sin factura y crear una caja chica con encargado', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Cajas y efectivo', /\/caja\/efectivo/)
    await pestana(page, /Cajas/)
    const lista = page.locator('[data-prueba="vista-cajas"]')
    await expect(lista).toContainText('Ventanilla interna')
    const fila = (id: number) => lista.locator(`tr:has([data-caja="${id}"]), li[data-caja="${id}"]`).filter({ visible: true })
    await expect(fila(6)).toContainText('Sin factura')

    // Configurar la Caja Mixco: sin factura, con la sugerencia y la confirmación.
    if (esTelefono(page)) {
        await page.getByRole('button', { name: 'Configurar Caja Mixco' }).click()
    }
    else {
        await lista.locator('[data-caja="3"]').first().click()
    }
    const panel = page.getByRole('dialog', { name: 'Caja Mixco' })
    await expect(panel).toContainText('¿Esta caja da factura?')
    await panel.getByRole('radio', { name: /^Sin factura/ }).click()
    await expect(panel.locator('[data-prueba="aviso-fel"]')).toContainText('tiene la factura electrónica obligatoria')
    // Decisión 3: ArgosNet certifica al emitir (plantilla de empresas), así que solo cobra lo que no se factura.
    await expect(panel.locator('[data-prueba="aviso-al-emitir"]')).toHaveText('Esta empresa certifica sus facturas al emitirlas, así que esta caja solo cobra cargos que no se facturan.')
    await expect(panel.locator('[data-prueba="como-funciona"]')).toContainText('nunca repartida')
    await expect(panel.getByRole('radio', { name: /^Solo estas personas/ })).toBeChecked()
    // Mixco no tiene cajera: la lista empieza vacía y se agrega a alguien.
    await panel.locator('[data-prueba="caja-agregar-persona"]').click()
    await page.getByRole('option', { name: /Carlos Cajero/ }).click()
    await expect(panel.locator('[data-prueba="caja-personas"]')).toContainText('Carlos Cajero')
    await page.emulateMedia({ colorScheme: 'dark' })
    await panel.locator('[data-prueba="caja-config-guardar"]').click()
    const confirmar = page.getByRole('dialog', { name: '¿Guardar Caja Mixco como caja sin factura?' })
    await expect(confirmar).toContainText('no se podrá cobrar aquí')
    await confirmar.locator('[data-prueba="confirmar-sin-factura-si"]').click()
    await expect(panel).toBeHidden()
    await expect(fila(3)).toContainText('Sin factura')
    await page.emulateMedia({ colorScheme: 'light' })

    // Nueva caja chica: el encargado es obligatorio (decisión 6).
    await page.locator(esTelefono(page) ? '[data-prueba="movil-nueva-caja"]' : '[data-prueba="nueva-caja"]').click()
    const nueva = page.getByRole('dialog', { name: 'Nueva caja' })
    await nueva.locator('[data-prueba="nueva-caja-nombre"]').fill('Caja chica Zona 4')
    await nueva.locator('[data-prueba="nueva-caja-empresa"]').click()
    await page.getByRole('option', { name: 'ArgosNet' }).click()
    await nueva.getByRole('radio', { name: /^Caja chica/ }).click()
    await expect(nueva).toContainText('Encargado')
    await nueva.locator('[data-prueba="crear-caja"]').click()
    await expect(nueva).toContainText('La caja chica siempre tiene encargado')
    await nueva.locator('[data-prueba="nueva-caja-cajero"]').click()
    await page.getByRole('option', { name: /Ana Administradora/ }).click()
    await nueva.locator('[data-prueba="crear-caja"]').click()
    await expect(nueva).toBeHidden()
    await expect(lista).toContainText('Caja chica Zona 4')
})

test('reporte de cobros sin factura, el recibo anulado y la factura pagada con recibo', async ({ page }) => {
    // «Hoy» de los fixtures (15 oct 2026): el periodo de fábrica es octubre, con los recibos #2 y #3.
    await fijarHoyFixtures(page)
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Reportes', /\/reportes$/)
    await page.getByRole('link', { name: /Cobros en cajas sin factura/ }).first().click()
    await expect(page).toHaveURL(/\/reportes\/recibos/)
    await expect(page.locator('[data-prueba="aviso-cuentas-internas"]')).toContainText('Solo lo ven quienes tienen permiso')
    await expect(page.locator('[data-prueba="rango-recibos"]')).toContainText('del #2 al #3, sin saltos')
    // El anulado se tacha y no suma.
    await expect(page.locator('[data-prueba="suma-recibos"]')).toContainText('Total del periodo, sin anulados: Q 200.00')
    await expect(page.locator('[data-prueba="suma-recibos"]')).toContainText('1 anulado (Q 200.00)')

    await page.locator('[data-recibo="3"]').filter({ visible: true }).first().click()
    const anulado = page.getByRole('dialog', { name: 'Recibo #3' })
    await expect(anulado).toContainText('Anulado')
    await anulado.getByRole('link', { name: '80 mm' }).click()
    await expect(page).toHaveURL(/\/recibos\/pago\/5611/)
    await expect(page.locator('[data-prueba="sello-anulado"]')).toBeVisible()
    await expect(page.locator('[data-prueba="recibo-no-fiscal"]')).toContainText('RECIBO DE PAGO N.º 3')
    await expect(page.locator('[data-prueba="recibo-titulo"]')).toHaveText('Recibo #3 · su pago se anuló')
    // Bajo cada línea, el servicio y su plan («S-000412 · Fibra 50»).
    await expect(page.locator('[data-prueba="recibo-no-fiscal"]')).toContainText(/S-\d{6} · \S/)
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(page.locator('[data-prueba="recibo-no-fiscal"]')).toBeVisible()
    await page.emulateMedia({ colorScheme: 'light' })

    // El recibo vigente #2 lleva a su factura: «Pagada · Recibo #2» y no va a la SAT.
    await page.goBack()
    await expect(page).toHaveURL(/\/reportes\/recibos/)
    await page.locator('[data-recibo="2"]').filter({ visible: true }).first().click()
    const vigente = page.getByRole('dialog', { name: 'Recibo #2' })
    await expect(vigente).toContainText('Vigente')
    await vigente.getByRole('link', { name: /Mensualidad octubre/ }).click()
    await expect(page).toHaveURL(/\/facturas\/810/)
    // PlanFacturaEstados: Cobro «Pagada · Recibo #2» y SAT «No va a la SAT»; se imprime el recibo.
    await expect(page.locator('[data-prueba="franja-factura"] [data-cobro]')).toHaveText('Pagada · Recibo #2')
    await expect(page.locator('[data-prueba="franja-factura"] [data-sat]')).toHaveText('No va a la SAT')
    await expect(page.locator('[data-prueba="que-se-puede"] [data-accion="imprimir"]')).toContainText('Recibo de pago #2')

    // La factura del recibo anulado vuelve a deberse y lo dice en la lista.
    await page.goto('/facturas?cliente=5')
    await expect(page.locator('[data-cobro]').filter({ visible: true, hasText: 'Recibo #3 anulado' }).first()).toHaveText(/^(Pendiente|Vencida)( · \d+ días?)? · Recibo #3 anulado$/)
})

test('ajustes de cajas y conceptos que no se facturan', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Cajas y efectivo', /\/configuracion\/cajas/)
    const pantalla = page.locator('body')
    // Con «Todas las empresas» pide elegir una; con una empresa se ven los ajustes.
    if (await page.locator('[data-prueba="ajustes-cajas-elige-empresa"]').isVisible()) {
        await page.getByRole('button', { name: 'ArgosNet', exact: true }).first().click()
    }
    await expect(page.locator('[data-prueba="ajuste-fondo-cobros"]')).toHaveValue('200.00')
    await expect(pantalla).toContainText('No hay tope por gasto')
    await page.locator('[data-prueba="ajuste-fondo-cobros"]').fill('250.00')
    await page.locator('[data-prueba="ajustes-cajas-guardar"]').click()
    await expect(page.getByText('Ajustes de cajas guardados').first()).toBeVisible()

    await ir(page, 'Conceptos y adicionales', /\/configuracion\/plantillas-conceptos/)
    const conceptos = page.locator('[data-prueba="tabla-conceptos"]')
    await expect(conceptos.locator('[data-facturable="no"]')).toHaveText('No se factura')
    await conceptos.locator('[data-concepto="6"]').click()
    const panel = page.getByRole('dialog', { name: 'Editar concepto' })
    await expect(panel.locator('[data-prueba="concepto-no-se-factura"]')).toContainText('Este cargo no se factura.')
    await expect(panel.getByLabel('Cuenta de ingreso')).toHaveValue('4.3.01 Ingresos sin factura')
})
