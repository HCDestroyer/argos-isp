import { expect, test } from '@playwright/test'
import { entrar, ir } from './ayudas'

/**
 * Fase 4 · cobros y bancos (A3, §10.3 y §10.9) en modo fixtures, en escritorio y teléfono:
 *
 * 1. Cobros por liquidar: la pasarela tiene la anomalía de 12 días y un contracargo; se registra la
 *    liquidación (bruto propuesto = Σ pagos − contracargos, comisión, neto) y queda en la lista.
 * 2. Depósito de caja y conciliación: se deposita desde el turno abierto, el depósito queda en
 *    tránsito y se concilia con su línea del extracto (pasa a acreditado); las reglas concilian la
 *    comisión y la transferencia; deshacer pide motivo.
 * 3. Cartera: el castigo pide la frase escrita y muestra el estado de la factura que dice la API
 *    (`castigada`, decisión g).
 */
test('registrar la liquidación de la pasarela', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Cobros por liquidar', /\/cobros\/por-liquidar/)

    const pasarela = page.locator('[data-proveedor="1"]')
    await expect(pasarela.locator('[data-prueba="saldo-puente"]')).toContainText('Q 218.33')
    await expect(pasarela.locator('[data-prueba="anomalias"]')).toHaveText('1 con más de 7 días')
    await expect(pasarela.locator('[data-anomalia="si"]')).toHaveText('12 días')

    await pasarela.getByRole('button', { name: 'Registrar liquidación' }).click()
    const modal = page.getByRole('dialog')
    await expect(modal.getByLabel('Bruto')).toHaveValue('218.33')
    await modal.getByLabel('Comisión').fill('6.55')
    await expect(modal.locator('[data-prueba="liquidacion-neto"]')).toHaveText('Q 211.78')
    await modal.getByLabel('Referencia').fill('LIQ-2026-10-15')
    await modal.getByRole('button', { name: 'Registrar liquidación' }).click()

    await expect(page.locator('[data-prueba="tabla-liquidaciones"]')).toContainText('LIQ-2026-10-15')
    await expect(pasarela.locator('[data-prueba="saldo-puente"]')).toContainText('Q 0.00')
    await page.getByRole('link', { name: 'LIQ-2026-10-15' }).click()
    await expect(page).toHaveURL(/\/cobros\/liquidaciones\/2$/)
    // El neto en la ficha; el mismo monto sale también en su asiento (origen liquidacion_cobro).
    await expect(page.getByText('Q 211.78', { exact: true }).first()).toBeVisible()
})

test('depositar desde la caja y conciliarlo con el extracto', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Caja', /\/caja/)
    // Cajas (tablero NuevoCajas) › Depósitos › «Registrar depósito» (panel lateral).
    await page.getByRole('tab', { name: /Depósitos/ }).click()
    await page.locator('[data-prueba="abrir-deposito"]').click()
    const deposito = page.getByRole('dialog', { name: 'Registrar depósito' })
    await deposito.locator('[data-deposito-caja="2"]').click()
    await deposito.getByLabel('Monto de la boleta').fill('100.00')
    await deposito.getByLabel('Número de boleta').fill('B-9001')
    await deposito.getByLabel('Cuenta bancaria').click()
    await page.getByRole('option', { name: /Banco Industrial · Monetaria/ }).click()
    await deposito.getByRole('button', { name: 'Registrar depósito' }).click()
    await expect(page.locator('[data-prueba="tabla-depositos"]')).toContainText('B-9001')

    await ir(page, 'Conciliación bancaria', /\/bancos\/extractos/)
    await page.getByRole('link', { name: /Banco Industrial/ }).first().click()
    await expect(page.locator('[data-prueba="avance-conciliacion"]')).toHaveText('1 de 6')

    // «Automático» aplica las reglas (tablero NuevoConciliacion).
    await page.locator('[data-prueba="aplicar-reglas"]').click()
    // Concilia en lote: confirma con cuántas líneas y cuánto (C8 de la auditoría visual).
    await page.getByRole('dialog', { name: '¿Conciliar en automático?' }).locator('[data-prueba="confirmar-accion"]').click()
    await expect(page.locator('[data-prueba="resultado-reglas"]')).toContainText('2 líneas conciliadas')
    await expect(page.locator('[data-prueba="avance-conciliacion"]')).toHaveText('3 de 6')

    // La línea del depósito en efectivo de B-4471 (del día anterior): Argos propone su depósito.
    const fila = page.locator('[data-linea]').filter({ hasText: 'DEPOSITO EN EFECTIVO' })
    await fila.locator('[data-elegir-linea]').click()
    await expect(page.locator('[data-partida="d1"]')).toHaveAttribute('aria-pressed', 'true')
    await page.locator('[data-prueba="conciliar"]').click()
    await expect(page.locator('[data-prueba="avance-conciliacion"]')).toHaveText('4 de 6')

    await fila.locator('[data-deshacer]').click()
    await page.getByRole('menuitem', { name: 'Deshacer conciliación' }).click()
    const deshacer = page.getByRole('dialog', { name: 'Deshacer conciliación' })
    await deshacer.getByRole('button', { name: 'Deshacer conciliación' }).click()
    await expect(deshacer).toContainText('Escribe el motivo')
    await deshacer.getByLabel('Motivo').fill('Fecha equivocada')
    await deshacer.getByRole('button', { name: 'Deshacer conciliación' }).click()
    await expect(page.locator('[data-prueba="avance-conciliacion"]')).toHaveText('3 de 6')

    await ir(page, 'Fondos en tránsito', /\/bancos\/transito/)
    await expect(page.locator('[data-prueba="tabla-depositos"]')).toContainText('B-9001')
})

test('castigar una factura con la frase escrita', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Cartera', /\/cartera/)
    // Tablero ContaCartera: «Castigar…» va al pie de la lista en escritorio; en el teléfono, en el
    // menú de cada cliente (decisión 9: el teléfono de finanzas también castiga, con confirmación).
    const abrirCastigo = page.locator('[data-prueba="abrir-castigo"]:visible')
    const menuCliente = page.locator('[data-prueba="menu-fila"]').first()
    await expect(abrirCastigo.or(menuCliente).first()).toBeVisible()
    if (await abrirCastigo.isVisible()) {
        await abrirCastigo.click()
    }
    else {
        await menuCliente.click()
        await page.getByRole('menuitem', { name: 'Castigar…' }).click()
        // El menú devuelve el foco a su botón al cerrarse: se escribe cuando ya cerró, para que ese
        // foco no borre la búsqueda del cliente.
        await expect(page.getByRole('menu')).toHaveCount(0)
    }
    const modal = page.getByRole('dialog', { name: 'Castigar cartera' })
    await expect(modal).toBeVisible()
    await modal.getByPlaceholder('Nombre, NIT, teléfono, usuario PPP o IP').fill('Juan Carlos')
    await page.getByRole('option', { name: /Juan Carlos Ramírez/ }).click()
    const facturas = modal.locator('[data-prueba="castigo-facturas"]')
    await expect(facturas).toBeVisible()
    await facturas.getByRole('checkbox').first().check()
    await modal.getByLabel('Motivo').fill('Cliente se mudó del país')
    await modal.getByLabel('Evidencia de la gestión de cobro').fill('Llamadas del 02, 09 y 16 de octubre; carta certificada sin respuesta')
    await modal.getByRole('button', { name: 'Castigar facturas' }).click()
    await expect(modal).toContainText('Escribe CASTIGAR para confirmar')
    await modal.getByLabel('Confirmación').fill('CASTIGAR')
    await modal.getByRole('button', { name: 'Castigar facturas' }).click()

    const resultado = page.locator('[data-prueba="resultado-castigo"]')
    await expect(resultado).toContainText('Juan Carlos Ramírez')
    await expect(resultado.locator('[data-estado-factura]').first()).toHaveText('Castigada')
    // Tablero ContaCartera: los castigos registrados van en su pestaña.
    await page.getByRole('tab', { name: /^Castigos/ }).click()
    await expect(page.locator('[data-prueba="tabla-castigos"]')).toContainText('Cliente se mudó del país')
})
