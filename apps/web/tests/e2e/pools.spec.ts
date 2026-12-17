import { expect, test, type Locator } from '@playwright/test'
import { accionRed, entrar, ir, pestanaRouter, seccionRed } from './ayudas'

/**
 * Pools editables y migrables (`contratos/pools.md`) en «Red e IPs» (tablero `Redes1216RouterRed`),
 * en escritorio y teléfono: la lista muestra el uso de cada red, se edita el rango de una red (la
 * vista rápida dice lo que se entrega y lo reservado), un pool nuevo sugiere un prefijo libre con su
 * vista previa y mover la red a otro router se revisa (simulación) antes de confirmar.
 */
function campo(contenedor: Locator, prueba: string): Locator {
    return contenedor.locator(`[data-prueba="${prueba}"] input, input[data-prueba="${prueba}"]`).first()
}

test('editar, sugerir y mover pools del router', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Routers', /\/routers$/)
    await page.locator('[data-prueba="tabla-routers"]').getByRole('link', { name: 'RB-Centro', exact: true }).click()
    await pestanaRouter(page, 'Red e IPs')
    const redIps = page.locator('[data-prueba="router-red-ips"]')
    await expect(redIps.locator('[data-prueba="lista-redes"] tr').filter({ hasText: '100.64.10.0/24' })).toContainText('Con espacio')

    // Editar el rango de la red: lo de fuera queda reservado.
    await accionRed(page, '100.64.11.0/24', /Editar la red/, 'Editar')
    let modal = page.getByRole('dialog', { name: /Editar 100\.64\.11\.0\/24/ })
    await modal.getByLabel('Nombre').fill('Clientes PPPoE')
    await campo(modal, 'red-rango-inicio').fill('100.64.11.10')
    await campo(modal, 'red-rango-fin').fill('100.64.11.100')
    await modal.locator('[data-prueba="red-guardar"]').click()
    await expect(modal).toBeHidden()
    const fila = redIps.locator('[data-prueba="lista-redes"] tr').filter({ hasText: '100.64.11.0/24' })
    await expect(fila).toContainText('Clientes PPPoE')
    await fila.click()
    const rapida = page.locator('[data-prueba="vista-rapida-red"]:visible')
    await expect(rapida).toContainText('100.64.11.10 – 100.64.11.100')
    await expect(rapida).toContainText('reservadas')
    await page.keyboard.press('Escape')

    // Pool nuevo: «Sugerir» toma un prefijo libre y la vista previa dice qué entrega.
    await seccionRed(page, /^IPv6/)
    await expect(redIps.locator('[data-prueba="entrega-pool-2"]')).toContainText('256 redes en su casa')
    await redIps.locator('[data-bloque="1"]').getByRole('button', { name: 'Más acciones: 2001:db8:1000::/40' }).click()
    await page.getByRole('menuitem', { name: /Agregar pool/ }).click()
    modal = page.getByRole('dialog', { name: /Agregar pool en 2001:db8:1000::\/40/ })
    await modal.locator('[data-prueba="pool-sugerir"]').click()
    await expect(campo(modal, 'pool-prefijo')).toHaveValue('2001:db8:1040::/42')
    await expect(modal.locator('[data-prueba="pool-vista-previa"]')).toContainText('Caben 16,384 clientes')
    await modal.locator('[data-prueba="pool-guardar"]').click()
    await expect(modal).toBeHidden()
    await expect(redIps.locator('[data-bloque="1"]')).toContainText('2001:db8:1040::/42')

    // Mover la red a otro router: primero se revisa qué servicios pasan.
    await seccionRed(page, /^IPv4/)
    await accionRed(page, '100.64.11.0/24', /Mover a otro router/, 'Mover')
    modal = page.getByRole('dialog', { name: /Mover la red 100\.64\.11\.0\/24/ })
    await modal.locator('[data-prueba="migrar-destino"]').click()
    await page.getByRole('option', { name: /CCR-Mixco/ }).first().click()
    await modal.locator('[data-prueba="migrar-revisar"]').click()
    await expect(modal.locator('[data-prueba="migrar-simulacion"]')).toContainText('todavía no se guardó nada')
    await modal.locator('[data-prueba="migrar-confirmar"]').click()
    await expect(modal).toBeHidden()
    await expect(redIps.locator('[data-red="2"]')).toHaveCount(0)
})
