import { expect, test, type Page } from '@playwright/test'
import { elegirEmpresa, entrar, fijarHoyFixtures } from './ayudas'

/**
 * Contabilidad B5–B10 (diseño aprobado por el PM el 14 dic 2026), en la computadora (1280) y el
 * teléfono (390): anular depósito, devolver saldo a favor, cartera a una fecha, subcuentas, anticipos,
 * constancias por recibir y cobrar sin la constancia. En el teléfono se consulta, se anula un
 * depósito, se marca una constancia y se devuelve saldo (decisión 8); «Nueva subcuenta», «Pagar por
 * adelantado» y «Aplicar a compras» van solo en la computadora.
 *
 * Con `PW_CAPTURAS=<carpeta>` guarda una captura de cada pantalla (`<pantalla>-<1280|390>.png`).
 */
const CAPTURAS = process.env.PW_CAPTURAS

function telefono(): boolean {
    return test.info().project.name === 'telefono'
}

async function captura(page: Page, nombre: string): Promise<void> {
    if (!CAPTURAS) {
        return
    }
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${CAPTURAS}/${nombre}-${telefono() ? '390' : '1280'}.png` })
}

function isla(page: Page) {
    return page.locator('[data-prueba="isla-dinamica"]')
}

test.beforeEach(async ({ page }) => {
    await fijarHoyFixtures(page)
    await entrar(page, 'admin@argos.test')
    await elegirEmpresa(page, /ArgosNet/)
})

test('B5 · anular depósito: vigentes y anulados aparte, anular con motivo', async ({ page }) => {
    // Un depósito de la custodia que va en camino al banco (en el teléfono, desde «Efectivo»).
    await page.goto(telefono() ? '/caja/efectivo' : '/caja/efectivo?vista=custodia')
    const lista = page.locator('[data-prueba="depositos-lista"]')
    if (telefono()) {
        await page.getByRole('button', { name: 'Depositar', exact: true }).click({ timeout: 30_000 })
    }
    else {
        await expect(lista).toBeVisible({ timeout: 30_000 })
        await page.locator('[data-prueba="abrir-depositar"]').click()
    }
    const depositar = page.getByRole('dialog', { name: 'Depositar lo que tienes en custodia' })
    await depositar.locator('[data-prueba="deposito-custodia-monto"]').fill('1500.00')
    await depositar.locator('[data-prueba="deposito-custodia-boleta"]').fill('88213490')
    await depositar.getByLabel('A qué cuenta').click()
    await page.getByRole('option', { name: /Banco Industrial · Monetaria/ }).click()
    await depositar.locator('input[type="file"]').setInputFiles({ name: 'boleta.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') })
    await depositar.locator('[data-prueba="deposito-custodia-registrar"]').click()
    await expect(depositar).toBeHidden()
    if (telefono()) {
        await page.locator('[data-prueba="pestanas-conta"]').getByRole('tab', { name: /Recibir/ }).click()
    }

    const fila = lista.locator('[data-deposito]', { hasText: '88213490' })
    await expect(fila).toBeVisible()
    await expect(lista.locator('[data-deposito]', { hasText: '55100987' })).toHaveCount(0)
    await fila.scrollIntoViewIfNeeded()
    await captura(page, 'b5-depositos')

    await lista.getByRole('tab', { name: 'Anulados' }).click()
    await expect(lista.locator('[data-deposito="901"]')).toContainText('55100987')
    if (!telefono()) {
        // quién lo anuló (dato de A3, 16 dic)
        await expect(lista.locator('[data-deposito="901"]')).toContainText('Ana Administradora')
    }
    await lista.getByRole('tab', { name: 'Vigentes' }).click()

    if (telefono()) {
        await fila.click()
        await expect(page.locator('[data-prueba="deposito-detalle"]')).toBeVisible()
        await page.locator('[data-prueba="anular-deposito-telefono"]').click()
    }
    else {
        await lista.getByRole('tab', { name: 'Todos' }).click()
        await lista.locator('[data-deposito="902"] [data-prueba="menu-fila"]').click()
        await expect(page.getByRole('menuitem', { name: /Anular depósito/ })).toBeDisabled()
        await page.keyboard.press('Escape')
        await lista.getByRole('tab', { name: 'Vigentes' }).click()
        await fila.locator('[data-prueba="menu-fila"]').click()
        // «Ver el asiento» va directo al asiento del depósito; la boleta dice quién la subió
        await expect(page.getByRole('menuitem', { name: /Ver el asiento en el libro/ })).toHaveAttribute('href', /\/libro\?asiento=\d+/)
        await expect(page.getByRole('menuitem', { name: /Ver la boleta/ })).toContainText('Foto que subió Ana Administradora')
        await page.getByRole('menuitem', { name: /Anular depósito/ }).click()
    }
    const ventana = page.getByRole('dialog', { name: '¿Anular el depósito 88213490?' })
    await expect(ventana).toBeVisible()
    await ventana.getByRole('textbox').fill('La boleta se registró dos veces')
    await ventana.locator('[data-prueba="confirmar-motivo"]').click()
    await expect(isla(page)).toContainText('Depósito 88213490 anulado')
    await expect(fila).toHaveCount(0)
})

test('B5 · devolver saldo a favor desde la ficha y verlo en Devoluciones de saldo', async ({ page }) => {
    await page.goto('/clientes/15')
    const contador = page.locator('[data-prueba="contador-a-favor"]')
    await expect(contador).toContainText('Q 350.00', { timeout: 30_000 })
    await captura(page, 'b5-devolver-ficha')
    await page.locator('[data-prueba="abrir-devolver-saldo"]').click()

    const panel = page.getByRole('dialog', { name: 'Devolver saldo a favor' })
    await expect(panel).toBeVisible()
    await panel.locator('[data-prueba="devolver-cuenta"]').click()
    await page.getByRole('option', { name: /Monetaria/ }).click()
    await panel.locator('[data-prueba="devolver-referencia"]').fill('TRX-77812')
    await panel.locator('[data-prueba="devolver-motivo"]').fill('Retiró el servicio y pidió lo que pagó de más')
    await captura(page, 'b5-devolver-form')
    await panel.locator('[data-prueba="devolver-revisar"]').click()

    const confirmar = page.getByRole('dialog', { name: /¿Devolver Q 350.00 a Ferretería San José\?/ })
    await expect(confirmar.locator('[data-prueba="resumen-confirmacion"]')).toContainText('Q 0.00')
    await confirmar.locator('[data-prueba="confirmar-accion"]').click()
    await expect(isla(page)).toContainText('Devolución registrada')
    await expect(contador).toHaveCount(0)

    await page.goto('/pagos?pestana=devoluciones')
    const devoluciones = page.locator('[data-prueba="devoluciones-lista"]')
    await expect(devoluciones.locator('[data-devolucion="1"]')).toContainText('Ferretería San José', { timeout: 30_000 })
    await expect(devoluciones.locator('[data-devolucion="1"]')).toContainText('C-000015')
    await captura(page, 'b5-devoluciones')
    if (!telefono()) {
        await expect(devoluciones.locator('[data-devolucion="1"]')).toContainText('Ana Administradora')
        await devoluciones.locator('[data-devolucion="1"]').click()
        const vista = page.locator('[data-prueba="devolucion-vista-rapida"]')
        await expect(vista).toContainText('Pago #9101')
        await expect(vista.locator('[data-prueba="devolucion-registro"]')).toContainText('Ana Administradora')
        await vista.locator('[data-prueba="anular-devolucion"]').click()
        const anular = page.getByRole('dialog', { name: /¿Anular la devolución de Q 200.00\?/ })
        await anular.getByRole('textbox').fill('El banco rechazó la transferencia')
        await anular.locator('[data-prueba="confirmar-motivo"]').click()
        await expect(isla(page)).toContainText('Devolución anulada')
    }
})

test('B6 · cartera al fin del mes pasado: sale del libro con «Sin factura»', async ({ page }) => {
    await page.goto('/cartera')
    await expect(page.locator('[data-prueba="cartera-fuente"]')).toContainText('Sale de las facturas de hoy', { timeout: 30_000 })
    await page.locator('[data-prueba="cartera-al-dia"]').click()
    await page.locator('[data-corte="2026-09-30"]').click()
    await expect(page.locator('[data-prueba="cartera-al-dia"]')).toContainText('Al día: 30 sep 2026')
    await expect(page.locator('[data-prueba="cartera-aviso-corte"]')).toContainText('lo que se debía ese día')
    if (!telefono()) {
        await expect(page.locator('[data-prueba="tabla-por-cobrar"]')).toContainText('Sin factura')
    }
    await expect(page.locator('[data-prueba="tabla-por-cobrar"]')).toContainText('Ferretería San José')
    await captura(page, 'b6-cartera')
})

test('B7 · plan de cuentas: nueva subcuenta con «Deducible» ya elegido (solo computadora)', async ({ page }) => {
    await page.goto('/libro?tab=cuentas')
    const plan = page.locator('[data-prueba="plan-cuentas"]')
    await expect(plan.locator('[data-cuenta="5.2.15"]')).toContainText('Combustible de cuadrillas', { timeout: 30_000 })
    await expect(plan.locator('[data-cuenta="5.2.11"]')).toContainText('Del plan')
    if (telefono()) {
        await expect(page.locator('[data-prueba="nueva-subcuenta"]')).toHaveCount(0)
        await captura(page, 'b7-plan')
        return
    }
    await captura(page, 'b7-plan')
    await page.locator('[data-prueba="nueva-subcuenta"]').click()
    const ventana = page.getByRole('dialog', { name: 'Nueva subcuenta' })
    await expect(ventana.locator('[data-prueba="cuenta-isr"]')).toContainText('Deducible')
    await expect(ventana).toContainText('5.2.17')
    await ventana.locator('[data-prueba="cuenta-nombre"]').fill('Alquiler de torres')
    await ventana.locator('[data-prueba="crear-subcuenta"]').click()
    await expect(ventana).toContainText('Ya hay una cuenta con ese nombre')
    await ventana.locator('[data-prueba="cuenta-nombre"]').fill('Mantenimiento de torres')
    await ventana.locator('[data-prueba="cuenta-nombre"]').blur()
    await ventana.locator('[data-prueba="crear-subcuenta"]').click()
    await expect(isla(page)).toContainText('Subcuenta 5.2.17 Mantenimiento de torres creada')
    await expect(plan.locator('[data-cuenta="5.2.17"]')).toBeVisible()

    // Desactivar una subcuenta sin saldo: la confirmación dice cuántos movimientos tiene (dato de A3).
    await plan.getByRole('tab', { name: 'Inactivas', exact: true }).click()
    await plan.locator('[data-cuenta="5.2.16"] [data-prueba="menu-fila"]').click()
    await page.getByRole('menuitem', { name: /Volver a activar/ }).click()
    await expect(isla(page)).toContainText('5.2.16 Publicidad en radio está activa otra vez')
    await plan.getByRole('tab', { name: 'Activas', exact: true }).click()
    await plan.locator('[data-cuenta="5.2.16"] [data-prueba="menu-fila"]').click()
    await page.getByRole('menuitem', { name: /Desactivar/ }).click()
    const confirmar = page.getByRole('dialog', { name: /¿Desactivar 5.2.16 Publicidad en radio\?/ })
    await expect(confirmar).toContainText('14 · el último el 30 jun')
    await captura(page, 'b7-desactivar')
    await confirmar.locator('[data-prueba="confirmar-desactivar"]').click()
    await expect(isla(page)).toContainText('5.2.16 Publicidad en radio quedó inactiva')
})

test('B8 · anticipos: «Caja» apagado y aplicar a compras (solo computadora)', async ({ page }) => {
    await page.goto('/pagos-proveedores?pestana=anticipos')
    const anticipos = page.locator('[data-prueba="anticipos"]')
    await expect(anticipos.locator('[data-anticipo="1"]')).toContainText('Ciclo Sport', { timeout: 30_000 })
    if (telefono()) {
        await expect(page.locator('[data-prueba="pagar-adelantado"]')).toHaveCount(0)
        await captura(page, 'b8-anticipos')
        await anticipos.locator('[data-anticipo="2"]').click()
        await expect(page.locator('[data-prueba="anticipo-detalle"]')).toContainText('FACT B-1201')
        await expect(page.locator('[data-prueba="deshacer-aplicacion"]')).toHaveCount(0)
        return
    }
    await anticipos.locator('[data-anticipo="1"]').click()
    await captura(page, 'b8-anticipos')
    await page.locator('[data-prueba="pagar-adelantado"]').click()
    const nuevo = page.getByRole('dialog', { name: 'Pagar por adelantado' })
    await expect(nuevo.getByRole('radio', { name: /Caja/ })).toBeDisabled()
    await nuevo.getByRole('button', { name: 'Cancelar' }).click()

    await page.locator('[data-prueba="aplicar-anticipo"]').click()
    const aplicar = page.locator('[data-prueba="aplicar-panel"]')
    await expect(aplicar).toContainText('FACT A-88123')
    await page.locator('[data-prueba="aplicar-confirmar"]').click()
    await expect(isla(page)).toContainText('Anticipo aplicado · Q 1,500.00')
})

test('B10 · constancias por recibir: ámbar desde 30 días y marcar recibida', async ({ page }) => {
    await page.goto('/constancias?pestana=por-recibir')
    const lista = page.locator('[data-prueba="constancias-por-recibir"]')
    await expect(lista.locator('[data-por-recibir="3"]')).toContainText('Hotel Posada del Valle', { timeout: 30_000 })
    if (!telefono()) {
        await expect(lista.locator('[data-por-recibir="1"] [data-atrasada="si"]')).toContainText('42 días')
    }
    await captura(page, 'b10-constancias')
    await lista.locator('[data-prueba="marcar-recibida-3"]').click()
    const ventana = page.getByRole('dialog', { name: /¿Marcar recibida la constancia de Hotel Posada del Valle\?/ })
    await ventana.locator('[data-prueba="constancia-numero"]').fill('CR-2026-003318')
    await ventana.locator('[data-prueba="confirmar-recibida"]').click()
    await expect(ventana).toContainText('Ese número ya está registrado')
    await ventana.locator('[data-prueba="constancia-numero"]').fill('CR-2026-004512')
    // Al salir del campo se quita su error y el pie de la ventana sube: se hace antes del clic.
    await ventana.locator('[data-prueba="constancia-numero"]').blur()
    await expect(ventana).not.toContainText('Ese número ya está registrado')
    await ventana.locator('[data-prueba="confirmar-recibida"]').click()
    await expect(isla(page)).toContainText('Constancia CR-2026-004512 recibida')
})

test('B10 · cobrar a un cliente que retiene: el cajero elige siempre si trae la constancia', async ({ page }) => {
    await page.goto('/cobro?cliente=11')
    // Sin caja abierta, la ventana «Abrir caja» aparece sola: «Cancelar» (sin nada contado) la cierra.
    const ahoraNo = page.getByRole('dialog').filter({ hasText: 'Cuenta el efectivo' }).getByRole('button', { name: 'Cancelar', exact: true })
    if (await ahoraNo.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await ahoraNo.click()
    }
    // Marca la factura de octubre (por vencer: no va marcada de fábrica).
    await page.getByRole('checkbox').first().check({ timeout: 30_000 })
    if (telefono()) {
        // En el teléfono el cobro va en su propia pantalla, a pantalla completa.
        await page.locator('[data-prueba="continuar-cobro"]').click()
    }
    const retenciones = page.locator('[data-prueba="cobro-retenciones"]')
    await expect(retenciones).toBeVisible()
    await expect(retenciones.locator('[data-prueba="debe-llegar"]')).toHaveText('Q 430.71')
    await expect(retenciones.locator('[data-prueba="constancia-ahora"]')).toHaveAttribute('aria-pressed', 'false')
    await expect(retenciones.locator('[data-prueba="constancia-despues"]')).toHaveAttribute('aria-pressed', 'false')
    await page.getByRole('button', { name: 'Exacto', exact: true }).click()
    await page.locator('[data-prueba="cobrar"]').click()
    await expect(retenciones.locator('[data-prueba="error-constancia"]')).toContainText('Elige si trae la constancia')
    await retenciones.locator('[data-prueba="constancia-despues"]').click()
    await expect(retenciones.locator('[data-prueba="aviso-por-recibir"]')).toContainText('queda «por recibir»')
    await captura(page, 'b10-cobrar')
})
