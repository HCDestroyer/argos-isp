import { expect, test, type Locator, type Page } from '@playwright/test'
import { entrar, verDatosCliente } from './ayudas'

/**
 * Contrato Iris 0.6.0 en el panel (§6, §7, §9.2), en modo fixtures, a 1280 y 390 px: la cola de caja
 * con la boleta que llegó por Iris (lectura, conversación, reconexión temporal, rechazo con causa),
 * la reconexión temporal en la plantilla (con su vigencia), las promesas con tipo, canal y motivo, el WhatsApp del cliente y
 * de la configuración, y la bitácora por conversación. Las capturas (claro y oscuro) quedan en
 * `test-results/capturas-iris-060/` (no se suben).
 */

async function capturar(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(200)
        await page.screenshot({ path: `test-results/capturas-iris-060/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png`, fullPage: true })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

/** Sin desborde horizontal de la página (390 px). */
async function sinDesborde(page: Page): Promise<void> {
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(ancho).toBeLessThanOrEqual(0)
}

function campo(contenedor: Locator, prueba: string): Locator {
    return contenedor.locator(`[data-prueba="${prueba}"] input, input[data-prueba="${prueba}"]`).first()
}

/** Con la sesión ya abierta, entra por URL (como `plantillas.spec.ts`): no depende de la compilación del menú. */
async function abrir(page: Page, ruta: string): Promise<void> {
    await page.goto(ruta)
}

test('caja: la boleta que llegó por Iris, su reconexión temporal y el rechazo con causa', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await abrir(page, '/comprobantes?canal=iris')

    const fila = page.locator('[data-prueba="fila-iris"]')
    await expect(fila).toHaveCount(1)
    await expect(fila).toContainText('Leído por IA · 92 % · WhatsApp')
    await sinDesborde(page)
    await capturar(page, 'cola')

    // Decisión 13: en escritorio se abre a la derecha de la cola; en el teléfono, en su pantalla.
    await page.getByRole('link', { name: /^Comprobante #5 / }).click()
    const revision = page.locator('[data-prueba="revision-comprobante"]:visible')
    const lectura = revision.locator('[data-prueba="lectura-iris"]')
    await expect(lectura).toContainText('Asistente de IA de Iris')
    await expect(lectura).toContainText('wa:conv-7731')
    await expect(revision.locator('[data-prueba="ver-conversacion-iris"]')).toBeDisabled()
    await expect(revision.locator('[data-prueba="aviso-reconexion"]')).toContainText('Rechazarlo vuelve a cortar el servicio a la hora de corte')
    await sinDesborde(page)
    await capturar(page, 'detalle')

    await revision.getByRole('button', { name: 'Rechazar', exact: true }).click()
    const modal = page.getByRole('dialog', { name: 'Rechazar comprobante' })
    await expect(modal.locator('[data-prueba="aviso-reconexion-rechazo"]')).toBeVisible()
    await modal.locator('[data-prueba="causa-rechazo"]').click()
    await page.getByRole('option', { name: 'Falta un dato' }).click()
    await modal.locator('[data-prueba="motivo-rechazo"]').fill('Falta el número de boleta en la foto')
    await capturar(page, 'rechazar')
    await modal.locator('[data-prueba="confirmar-rechazo"]').click()
    await expect(modal).toBeHidden()

    await expect(revision.locator('[data-prueba="estado-comprobante"]')).toHaveText('Rechazado')
    await expect(revision.locator('[data-prueba="comprobante-rechazado"]')).toContainText('Falta un dato')
    await expect(revision.locator('[data-prueba="aviso-reconexion"]')).toHaveCount(0)
})

test('plantilla: la reconexión temporal está apagada por defecto y se activa con sus límites', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await abrir(page, '/plantillas')
    // Rediseño: la plantilla se abre a la derecha; la reconexión va en «Promesas y reconexión».
    await page.locator('[data-prueba="tabla-plantillas"] [data-plantilla="1"]').getByRole('button').click()
    await page.locator('[data-prueba="plantilla-abierta"]').getByRole('tab', { name: 'Promesas y reconexión' }).click()
    const resumen = page.locator('[data-prueba="plantilla-abierta"] [data-prueba="resumen-reconexion"]')
    await expect(resumen).toContainText('Reconexión temporal apagada')

    await page.locator('[data-prueba="editar-plantilla-1"]').click()
    const panel = page.getByRole('dialog', { name: 'Editar Mensual día 1' })
    const seccion = panel.locator('[data-prueba="plantilla-reconexion-temporal"]')
    await seccion.scrollIntoViewIfNeeded()
    await expect(seccion.getByRole('switch', { name: /Permitir reconexión temporal/ })).not.toBeChecked()
    await seccion.getByRole('switch', { name: /Permitir reconexión temporal/ }).click()
    await expect(campo(seccion, 'plantilla-reconexion-max')).toHaveValue('1')
    await campo(seccion, 'plantilla-reconexion-horas').fill('12')
    await capturar(page, 'plantilla')
    await panel.locator('[data-prueba="plantilla-guardar"]').click()
    await expect(panel).toBeHidden()
    await expect(resumen).toContainText('Reconexión temporal: hasta 1 por periodo · 12 h')

    // Vigencia (A3, 17 nov 2026): «Hasta la medianoche» oculta las horas y explica cuándo vence.
    await page.locator('[data-prueba="editar-plantilla-1"]').click()
    await seccion.scrollIntoViewIfNeeded()
    const vigencia = seccion.locator('[data-prueba="plantilla-reconexion-vigencia"]')
    await expect(vigencia.getByRole('radio', { name: 'Por horas' })).toBeChecked()
    await expect(campo(seccion, 'plantilla-reconexion-horas')).toBeVisible()
    await vigencia.getByRole('radio', { name: 'Hasta la medianoche' }).click()
    await expect(seccion.locator('[data-prueba="plantilla-reconexion-horas"]')).toHaveCount(0)
    await expect(seccion).toContainText('Dura hasta la siguiente medianoche (hora de Guatemala); si falta menos de una hora, hasta la del día siguiente')
    await sinDesborde(page)
    await capturar(page, 'plantilla-medianoche')
    await panel.locator('[data-prueba="plantilla-guardar"]').click()
    await expect(panel).toBeHidden()
    await expect(resumen).toContainText('Reconexión temporal: hasta 1 por periodo · hasta la medianoche')
})

test('promesas: tipo, canal, comprobante y la cancelada con su motivo', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await abrir(page, '/promesas?tipo=reconexion_temporal')
    await expect(page.locator('[data-prueba="tipo-promesa"]').first()).toBeVisible()
    await expect(page.locator('[data-prueba="tipo-promesa"]')).toHaveCount(2)
    await expect(page.locator('[data-prueba="promesa-comprobante"]').filter({ hasText: 'Comprobante #5' })).toBeVisible()
    // Motivo de la reconexión (A3, 17 nov 2026).
    const motivos = page.locator('[data-prueba="promesa-motivo-reconexion"]').filter({ visible: true })
    await expect(motivos.filter({ hasText: 'Fuera de horario' })).toBeVisible()
    await expect(motivos.filter({ hasText: 'Sin personal de caja' })).toBeVisible()
    await sinDesborde(page)
    await capturar(page, 'promesas')

    // El motivo de la cancelada: en escritorio, en la columna de estado; en el teléfono esa columna
    // no se ve y el cierre está en la promesa abierta (a pantalla completa).
    const cierre = 'la reconexión temporal venció con el comprobante sin revisar'
    if ((page.viewportSize()?.width ?? 0) >= 640) {
        await expect(page.getByText(cierre).filter({ visible: true }).first()).toBeVisible()
    }
    else {
        const fila = page.locator('tr').filter({ has: page.locator('[data-prueba="promesa-comprobante"]', { hasText: 'Comprobante #1' }) })
        await fila.getByText(/^Servicio \d+$/).click()
        await expect(page.getByRole('dialog').getByText(cierre, { exact: false }).first()).toBeVisible()
    }
})

test('WhatsApp: la baja de Iris en la ficha, la casilla al editar y el interruptor', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await abrir(page, '/clientes/8')
    await verDatosCliente(page)
    const tarjeta = page.locator('[data-prueba="cliente-whatsapp"]')
    await expect(tarjeta.locator('[data-prueba="whatsapp-baja-iris"]')).toBeVisible()
    await expect(tarjeta.locator('[data-prueba="whatsapp-contacto"]')).toHaveText('Baja dada en Iris')
    await sinDesborde(page)
    await capturar(page, 'ficha-whatsapp')

    // Marcar la casilla al editar otro cliente.
    await abrir(page, '/clientes/1')
    await verDatosCliente(page)
    await expect(tarjeta.locator('[data-prueba="whatsapp-contacto"]')).toHaveText('Sin permiso registrado')
    await page.getByRole('button', { name: 'Editar', exact: true }).first().click()
    const casilla = page.getByRole('checkbox', { name: 'Acepta avisos por WhatsApp' })
    await expect(casilla).toBeEnabled()
    await expect(casilla).not.toBeChecked()
    await casilla.check()
    await capturar(page, 'editar-whatsapp')
    // Los NIT de los fixtures son de ejemplo y no pasan el dígito verificador: se guarda como CF.
    await page.getByRole('dialog').getByRole('button', { name: 'Consumidor final', exact: true }).click()
    // Isla dinámica (PM, 3 dic 2026): guardar va en la isla, al final del panel.
    await page.getByRole('dialog').locator('[data-prueba="isla-guardar"]').click()
    await expect(page.locator('[data-prueba="isla-dinamica"][data-estado="aviso"]')).toContainText('Guardado')
    await expect(tarjeta.locator('[data-prueba="whatsapp-contacto"]')).toHaveText('Acepta avisos por WhatsApp')
    await expect(tarjeta.locator('[data-prueba="whatsapp-entrega"]')).toHaveText('En cola hacia Iris')

    // Ajustes › Avisos › Canales › WhatsApp por Iris (PM, 13 dic 2026). Sin Iris conectado el
    // interruptor no se enciende: el conector de los fixtures pasa a uno con contrato 0.15.0.
    await page.evaluate(() => localStorage.setItem('argos_fixtures_iris_canje', 'plantillas'))
    await abrir(page, '/configuracion/notificaciones?canal=whatsapp')
    await expect(page).toHaveURL(/\/configuracion\/avisos\?tab=canales&canal=whatsapp/)
    const interruptor = page.locator('[data-prueba="canal-whatsapp-iris"]').getByRole('switch', { name: /Avisos a clientes por WhatsApp/ })
    await expect(interruptor).not.toBeChecked()
    await interruptor.click()
    await sinDesborde(page)
    await capturar(page, 'config-whatsapp')
    // Sin pie fijo: se guarda con la isla dinámica.
    await page.locator('[data-prueba="isla-guardar"]').click()
    await expect(page.locator('[data-prueba="isla-dinamica"][data-estado="aviso"]')).toContainText('Guardado')
    await expect(interruptor).toBeChecked()
})

test('bitácora: las acciones de una conversación de Iris', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await abrir(page, '/bitacora')
    // Tablero OperBitacora: la conversación de Iris es de «Más filtros».
    await page.getByRole('button', { name: 'Más filtros' }).click()
    await page.locator('[data-prueba="filtro-conversacion-iris"] input, input[data-prueba="filtro-conversacion-iris"]').first().fill('wa:conv-7731')
    await expect(page).toHaveURL(/conversacion=wa%3Aconv-7731|conversacion=wa:conv-7731/)
    // Tablero OperBitacora: en escritorio la entrada elegida se abre al lado de la lista, con el
    // mismo título; basta con que se vea en la lista.
    await expect(page.getByText('Reconexión temporal mientras se revisa el comprobante').first()).toBeVisible()
    await expect(page.getByText('Identidad del cliente verificada por Iris').first()).toBeVisible()
    await sinDesborde(page)
    await capturar(page, 'bitacora')
})
