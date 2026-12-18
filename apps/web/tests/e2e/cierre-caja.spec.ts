import { expect, test } from '@playwright/test'
import { elegirClienteCobro, entrar, ir, cobrarYConfirmar } from './ayudas'

/**
 * Prueba obligatoria 5 del brief de A4: "Cierre de caja con diferencia". El cajero cobra
 * Q 300.00 en efectivo en su Caja Central (turno abierto con fondo Q 500.00) y cierra en 3 pasos
 * (tableros NuevoCierreCaja y PlanCajas): cuenta Q 795.00 por denominaciones contra Q 800.00 que
 * debe haber (resumen del turno), explica el faltante (obligatorio) y entrega lo que no queda de
 * fondo fijo (Q 200.00) con «Lo deposito yo» (`GET /cajas/receptores` también ofrece a quienes
 * reciben efectivo). La API cierra con su diferencia y la entrega pasa a su custodia. Después
 * abre la caja otra vez con la misma ventana (diseño «Abrir y cerrar caja», 16 dic): cuenta
 * Q 180.00 contra los Q 200.00 que dejó el cierre, explica el faltante y empieza a cobrar.
 */
test('cierre de caja con faltante y motivo obligatorio', async ({ page }) => {
    await entrar(page, 'cajero@argos.test')

    await ir(page, 'Cobrar', /\/cobro/)
    const cobrar = await elegirClienteCobro(page, 'Juan Carlos', /Juan Carlos Ramírez/)
    await expect(cobrar).toHaveText('Cobrar Q 300.00')
    await cobrarYConfirmar(page, 'Exacto')
    await expect(page.locator('article[aria-label="Comprobante de cobro"]')).toContainText('Caja Central')
    await page.locator('[data-prueba="siguiente-cliente"]').click()

    await ir(page, 'Caja', /\/caja/)
    await page.locator('[data-prueba="cerrar-caja"]').click()
    const modal = page.getByRole('dialog')
    await expect(modal).toContainText('Cerrar Caja Central')

    // Paso 1: contar por billete y moneda (Q 795.00 = 3 × Q200 + Q100 + Q50 + 2 × Q20 + Q5).
    for (const [etiqueta, cantidad] of [['Q 200', '3'], ['Q 100', '1'], ['Q 50', '1'], ['Q 20', '2'], ['Q 5', '1']] as const) {
        await modal.getByLabel(`Cantidad de ${etiqueta} (billete)`).fill(cantidad)
    }
    await expect(modal).toContainText('Q 795.00')
    // «Efectivo en caja» (también arriba en el teléfono) y el chip del pie, como al abrir.
    await expect(modal.locator('[data-prueba="cierre-esperado"]')).toContainText('Q 800.00')
    await expect(modal.locator('[data-prueba="cierre-chip"]')).toContainText('Falta Q 5.00')
    await modal.locator('[data-prueba="cierre-revisar"]').click()

    // Paso 2: con diferencia, el motivo es obligatorio.
    await expect(modal.locator('[data-prueba="cierre-motivo"]')).toContainText('Hay una diferencia de − Q 5.00')
    await expect(modal.locator('[data-prueba="cierre-a-entregar-paso"]')).toBeDisabled()
    await modal.getByRole('button', { name: 'Faltó cambio' }).click()
    await modal.getByLabel('Nota del motivo de la diferencia').fill('Vuelto mal entregado')
    await modal.locator('[data-prueba="cierre-a-entregar-paso"]').click()

    // Paso 3: entregar (tablero PlanCajas). Queda el fondo fijo; el resto se entrega.
    await expect(modal.locator('[data-prueba="cierre-paso-entregar"]')).toBeVisible()
    await expect(modal).toContainText('Cerrar Caja Central')
    await expect(modal.locator('[data-prueba="cierre-contaste"]')).toHaveText('Q 795.00')
    await expect(modal.locator('[data-prueba="cierre-fondo"]')).toHaveText('Q 200.00')
    await expect(modal.locator('[data-prueba="cierre-entregas"]')).toHaveText('Q 595.00')
    await modal.locator('[data-prueba="cierre-entrega"]').click()
    await page.getByRole('option', { name: 'Lo deposito yo' }).click()
    await expect(modal.locator('[data-prueba="cierre-aviso-entrega"]')).toContainText('pasan a tu custodia')
    await modal.getByRole('button', { name: 'Cerrar y entregar Q 595.00' }).click()

    // Cerrada, con la diferencia oficial de la API y la entrega.
    const resultado = modal.locator('[data-prueba="resultado-cierre"]')
    await expect(resultado).toContainText('Caja cerrada')
    await expect(resultado.locator('[data-prueba="resultado-cierre-diferencia"]')).toContainText('− Q 5.00')
    await expect(resultado).toContainText('Debía haber')
    await expect(resultado.locator('[data-prueba="cierre-a-entregar"]')).toHaveText('Q 595.00')
    await expect(resultado.locator('[data-prueba="cierre-entregado-a"]')).toContainText('Lo deposito yo')
    await resultado.locator('[data-prueba="cierre-listo"]').click()
    // Cerrada: la acción principal pasa a «Abrir caja».
    await expect(page.locator('[data-prueba="abrir-caja-barra"]')).toBeVisible()

    // Abrir otra vez (diseño «Abrir y cerrar caja», 16 dic): la misma ventana que el cierre; «Debe
    // haber» es lo que dejó el turno que se acaba de cerrar (el fondo fijo, Q 200.00).
    await page.locator('[data-prueba="abrir-caja-barra"]').click()
    const abrir = page.getByRole('dialog')
    await expect(abrir).toContainText('Abrir Caja Central')
    await expect(abrir.locator('[data-prueba="apertura-esperado"]')).toHaveText('Q 200.00')
    await expect(abrir.locator('[data-prueba="apertura-efectivo"]')).toContainText('Quedó al cerrar el turno anterior')
    // Q 180.00 = Q100 + Q50 + 3 × Q10: falta Q 20.00 y se pide el motivo.
    for (const [etiqueta, cantidad] of [['Q 100', '1'], ['Q 50', '1'], ['Q 10', '3']] as const) {
        await abrir.getByLabel(`Cantidad de ${etiqueta} (billete)`).fill(cantidad)
    }
    await expect(abrir.locator('[data-prueba="apertura-chip"]')).toContainText('Falta Q 20.00')
    await expect(abrir.locator('[data-prueba="apertura-motivo"]')).toContainText('Hay una diferencia de − Q 20.00')
    await expect(abrir.locator('[data-prueba="confirmar-apertura"]')).toBeDisabled()
    await abrir.getByRole('button', { name: 'Se tomó cambio' }).click()
    await abrir.getByLabel('Nota del motivo de la diferencia').fill('Se dio cambio a la caja de Zona 4')
    await expect(abrir.locator('[data-prueba="confirmar-apertura"]')).toHaveText('Abrir caja con Q 180.00')
    await abrir.locator('[data-prueba="confirmar-apertura"]').click()

    // Abierta con las mismas tres cifras que el cierre.
    const abierta = abrir.locator('[data-prueba="resultado-apertura"]')
    await expect(abierta).toContainText('Caja abierta')
    await expect(abierta.locator('[data-prueba="resultado-apertura-diferencia"]')).toHaveText('− Q 20.00')
    await expect(abierta).toContainText('Se tomó cambio')
    await abierta.locator('[data-prueba="apertura-empezar"]').click()
    await expect(page).toHaveURL(/\/cobro/)
})
