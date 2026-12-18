import { expect, test, type Page } from '@playwright/test'
import { elegirEmpresa, entrar } from './ayudas'

/**
 * «Configuración de TV» (tableros `TvNodo`, `TvNodoMovil`, `TvNodoPlan`, `TvNodoPlanMovil`,
 * `TvCatvModelos` y `TvCatvModelosMovil`, aprobados el 18 dic 2026) contra los fixtures fieles a la
 * API. Escritorio (1280) y teléfono (390), claro y oscuro, sin desbordes.
 */
function aviso(page: Page, texto: string) {
    return page.getByRole('listitem').getByText(texto).first()
}

async function capturar(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(150)
        await page.screenshot({ path: `test-results/capturas-tv-config/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png`, fullPage: true })
        const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(ancho, `${nombre} en ${tema} no se desborda`).toBeLessThanOrEqual(0)
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

test('Nodo: conexión, envíos por revisar con «Reintentar», conciliar, revocar con motivo y entrega de la clave', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await elegirEmpresa(page, 'ArgosNet')
    await page.goto('/configuracion/integraciones/nodo')
    await expect(page.locator('[data-prueba="nodo-estado"]')).toContainText('Conectado')
    await expect(page.locator('[data-prueba="nodo-cola"]')).toContainText('2')
    await capturar(page, 'nodo-conexion')

    // Regenerar el secreto de entrada: confirmación roja y el nuevo una sola vez.
    await page.locator('[data-prueba="nodo-regenerar"]').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Regenerar' }).click()
    await expect(page.getByRole('dialog')).toContainText('Secreto de entrada nuevo')
    await page.getByRole('dialog').getByRole('button', { name: 'Ya lo copié, cerrar' }).click()

    await page.getByRole('tab', { name: /Envíos/ }).click()
    // Escritorio: el cuadro; teléfono: una tarjeta por envío.
    await expect(page.locator('[data-prueba="nodo-tabla-envios"], [data-prueba="nodo-lista-envios"]')).toContainText('iptv_usuario_ocupado')
    await capturar(page, 'nodo-envios')
    await page.locator('[data-prueba="nodo-reintentar-envio"]').first().click()
    await expect(aviso(page, 'Se mandó otra vez a Nodo')).toBeVisible()
    await expect(page.locator('[data-prueba="nodo-reintentar-envio"]')).toHaveCount(1)

    await page.getByRole('tab', { name: /Conciliación/ }).click()
    await expect(page.locator('[data-prueba="nodo-contadores"]')).toContainText('412')
    await capturar(page, 'nodo-conciliacion')
    await page.locator('[data-prueba="nodo-conciliar"]').click()
    await expect(aviso(page, 'Conciliación lista')).toBeVisible()

    await page.getByRole('tab', { name: /Acceso de Nodo/ }).click()
    await page.locator('[data-prueba="nodo-revocar-token"]').click()
    await page.locator('[data-prueba="nodo-confirmar-revocar"]').click()
    await expect(page.locator('[data-prueba="nodo-form-revocar"]')).toContainText('Escribe el motivo')
    await page.locator('[data-prueba="nodo-motivo-revocar"]').fill('Nodo cambió de servidor')
    await page.locator('[data-prueba="nodo-confirmar-revocar"]').click()
    await expect(aviso(page, 'Nodo IPTV revocado')).toBeVisible()
    await capturar(page, 'nodo-acceso')

    await page.getByRole('tab', { name: /Entrega de la clave/ }).click()
    await page.locator('[data-prueba="nodo-entrega-opciones"]').getByText('Por Argos').click()
    await page.locator('[data-prueba="nodo-entrega-guardar"]').click()
    await expect(aviso(page, 'Entrega de la clave guardada')).toBeVisible()
    await capturar(page, 'nodo-entrega')
})

test('Plan con IPTV: grupos de canales, equipos «Lo de Nodo» y «En Nodo»; aviso en la lista', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await elegirEmpresa(page, 'ArgosNet')
    await page.goto('/planes')
    await expect(page.locator('[data-prueba="plan-sin-nodo"]').first()).toContainText('Nodo lo rechazó')
    await page.goto('/planes/40/editar')
    await expect(page.locator('[data-prueba="plan-television"]')).toContainText('Nacionales')
    await expect(page.locator('[data-prueba="plan-tv-resumen"]')).toContainText('4 (Nodo)')
    await expect(page.locator('[data-prueba="plan-nodo-estado"]')).toContainText('En Nodo · al día')
    await capturar(page, 'plan-tv')
    await page.locator('[data-grupo="5"]').click()
    await page.locator('[data-prueba="guardar-plan"]').click()
    await expect(page).not.toHaveURL(/\/editar$/)
})

test('Cable por modelo: lista, agregar con 422 en la ruta y quitar con el número de servicios', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await elegirEmpresa(page, 'ArgosNet')
    await page.goto('/configuracion/integraciones/acs/cable-por-modelo')
    await expect(page.locator('[data-prueba="catv-resumen"]')).toHaveText('4 modelos · 2 probados · 1 falló · 1 sin probar')
    await expect(page.locator('[data-prueba="catv-acs-no-operativo"]')).toBeVisible()
    await capturar(page, 'catv-lista')

    await page.locator('[data-prueba="catv-agregar"]').click()
    await page.locator('[data-prueba="catv-modelo"]').fill('HG8145V5')
    await page.locator('[data-prueba="catv-ruta"]').fill('X_HW.CATV')
    await page.locator('[data-prueba="catv-guardar"]').click()
    await expect(page.locator('[data-prueba="catv-form"]')).toContainText('Debe ser un parámetro que empiece con InternetGatewayDevice.')
    await page.locator('[data-prueba="catv-ruta"]').fill('InternetGatewayDevice.X_HW_CATV.Enable')
    await capturar(page, 'catv-form')
    await page.locator('[data-prueba="catv-guardar"]').click()
    await expect(aviso(page, 'HG8145V5 agregado')).toBeVisible()
    await expect(page.locator('[data-prueba="catv-resumen"]')).toHaveText('5 modelos · 2 probados · 1 falló · 2 sin probar')

    await page.locator('[data-prueba="catv-acciones"]').first().click()
    await page.getByRole('menuitem', { name: 'Quitar' }).click()
    await expect(page.getByRole('dialog')).toContainText('2 servicios de cable lo usan')
    await page.getByRole('dialog').getByRole('button', { name: 'Quitar' }).click()
    await expect(aviso(page, 'HG8247H quitado')).toBeVisible()
})
