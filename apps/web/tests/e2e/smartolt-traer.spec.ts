import { expect, test, type Page } from '@playwright/test'
import { elegirEmpresa, entrar } from './ayudas'

/**
 * «Traer configuración de SmartOLT» (v2 aprobada por el PM el 1 dic 2026, tableros
 * `PlanSmartoltImportar*`), en escritorio (1280) y teléfono (390), claro y oscuro.
 *
 * - Modo fixtures (por defecto): la cuenta se crea y se prueba desde el panel; los fixtures simulan
 *   SmartOLT con las reglas de la API (la zona «Parramos» choca por nombre, un nombre con «429»
 *   responde el límite).
 * - Contra la API real (`PW_BASE_URL`): hace falta un SmartOLT simulado que la API alcance
 *   (`PW_SMARTOLT_URL`, con `EQUIPOS_PERMITIR_HTTP=true` en la API); sin él, la prueba se salta.
 *   Los datos de la red salen de `pnpm demo:datos`.
 */
const API_REAL = Boolean(process.env.PW_BASE_URL)
const SMARTOLT_SIMULADO = process.env.PW_SMARTOLT_URL ?? null

async function capturar(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(150)
        await page.screenshot({ path: `test-results/capturas-smartolt-traer/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png`, fullPage: true })
        const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(ancho, `${nombre} en ${tema} no se desborda`).toBeLessThanOrEqual(0)
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

function aviso(page: Page, texto: string | RegExp) {
    return page.getByRole('listitem').getByText(texto).first()
}

const visible = (page: Page, prueba: string) => page.locator(`[data-prueba="${prueba}"]`).locator('visible=true').first()

/** Crea una cuenta de SmartOLT y la prueba (trae sus OLT); queda en su detalle. */
async function cuentaProbada(page: Page, nombre: string, subdominio: string): Promise<void> {
    await page.goto('/configuracion/integraciones?ver=smartolt')
    await page.getByRole('link', { name: 'Agregar instancia' }).locator('visible=true').first().click()
    await expect(page).toHaveURL(/\/smartolt\/nueva$/)
    await page.locator('[data-prueba="instancia-nombre"]').fill(nombre)
    await page.locator('[data-prueba="instancia-subdominio"]').fill(subdominio)
    await page.locator('[data-prueba="instancia-token"]').fill('token-de-prueba-123')
    await page.locator('[data-prueba="instancia-guardar"]').click()
    await expect(page).toHaveURL(/\/smartolt\/\d+$/)
    await page.locator('[data-prueba="instancia-probar"]').locator('visible=true').first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Entendido' }).click()
    await expect(page.locator('[data-prueba="instancia-estado"]')).toContainText('Probada')
}

test.beforeEach(() => {
    test.skip(API_REAL && !SMARTOLT_SIMULADO, 'Contra la API real hace falta un SmartOLT simulado (PW_SMARTOLT_URL)')
})

test('traer de SmartOLT: comparar, revisar uno por uno, crear un plan, traer, cambiar nombre y deshacer', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await elegirEmpresa(page, 'ArgosNet')
    await cuentaProbada(page, 'Principal', `principal${test.info().project.name}`)

    // Entrada desde la cuenta.
    await expect(page.locator('[data-prueba="traer-entrada"]')).toContainText('no está ligada a Argos')
    await capturar(page, 'entrada-cuenta')
    await page.locator('[data-prueba="traer-entrada"]').getByRole('link', { name: 'Traer configuración' }).click()
    await expect(page).toHaveURL(/\/traer$/)

    // 1 · Comparar.
    await expect(page.locator('[data-prueba="traer-categorias"]')).toBeVisible()
    await expect(page.locator('[data-categoria="olt"]')).toContainText('1 nueva')
    await expect(page.locator('[data-categoria="vlan"]')).toContainText('no aplica')
    await capturar(page, '1-comparar')

    // 2 · Red, uno por uno.
    await visible(page, 'traer-uno-por-uno').click()
    await expect(page.locator('[data-prueba="traer-red-tabla"]')).toBeVisible()
    await expect(page.locator('[data-elemento="olt:1"]')).toContainText('Nada que hacer')
    await expect(page.locator('[data-elemento="olt:2"]')).toContainText('Nueva')
    await capturar(page, '2-red-olt')
    await page.getByRole('tab', { name: /VLAN/ }).click()
    await expect(page.locator('[data-elemento="vlan:2:1"]')).toContainText('Apagada por defecto')
    await expect(page.locator('[data-elemento="vlan:2:2"]')).toContainText('No aplica')
    await capturar(page, '2-red-vlan')
    await visible(page, 'traer-siguiente').click()

    // 3 · Planes: la velocidad sin pareja pide precio (el sugerido va en un botón).
    await expect(page.locator('[data-prueba="traer-planes-tabla"]')).toBeVisible()
    const sinPareja = page.locator('[data-plan="13:14"]')
    await expect(sinPareja).toContainText('Sin pareja')
    await sinPareja.getByRole('button', { name: 'Crear plan' }).click()
    await expect(sinPareja).toContainText('Falta precio')
    await expect(page.locator('[data-prueba="traer-plan-precio"]')).toHaveValue('')
    await page.locator('[data-prueba="traer-plan-usar-sugerido"]').click()
    await expect(page.locator('[data-prueba="traer-plan-precio"]')).toHaveValue('450.00')
    await expect(sinPareja).toContainText('Q 450.00')
    await capturar(page, '3-planes')
    await visible(page, 'traer-siguiente').click()

    // 4 · Revisar: el resumen es la confirmación (nivel 1); el botón dice el verbo y el número.
    await expect(page.locator('[data-prueba="traer-que-cambia"]')).toBeVisible()
    await expect(page.locator('[data-columna="crea"]')).toContainText('Fibra 300')
    await expect(page.locator('[data-prueba="traer-falta-decidir"]')).toContainText('VLAN 120')
    await capturar(page, '4-revisar')
    await page.getByRole('tab', { name: /Cómo queda cada OLT/ }).click()
    await expect(page.locator('[data-prueba="traer-por-olt"]')).toContainText('ONU esperan la etapa 2')
    await capturar(page, '4-revisar-por-olt')
    const traer = visible(page, 'traer-confirmar')
    await expect(traer).toHaveText(/Traer \d+ cambios/)
    await traer.click()

    // 5 · Resultado: la zona choca por nombre; lo demás sí quedó.
    await expect(page).toHaveURL(/traida=\d+/)
    await expect(page.locator('[data-prueba="traer-fallidos"]')).toContainText('Parramos', { timeout: 15_000 })
    await expect(page.locator('[data-prueba="traer-deshacer"]')).toContainText('Se deshace')
    await capturar(page, '5-resultado')
    await page.locator('[data-prueba="traer-cambiar-nombre"]').click()
    await page.locator('[data-prueba="traer-nombre-nuevo"]').fill('Parramos Sur')
    await page.locator('[data-prueba="traer-guardar-nombre"]').click()
    await expect(page.locator('[data-prueba="traer-todo-bien"]')).toBeVisible({ timeout: 15_000 })

    // Deshacer: nivel 1 con resumen, botón rojo con el número.
    await page.locator('[data-prueba="traer-deshacer-abrir"]').click()
    const dialogo = page.getByRole('dialog')
    await expect(dialogo).toContainText('Se quitan')
    await capturar(page, '5-deshacer-confirmar')
    await dialogo.getByRole('button', { name: /^Deshacer \d+ cambios$/ }).click()
    await expect(aviso(page, 'Traída deshecha')).toBeVisible()
    await expect(page.locator('[data-prueba="traer-deshecha"]')).toContainText('Argos quedó como antes de traer')
    await capturar(page, '5-deshecha')

    // La cuenta guarda la traída y dice que ya se deshizo.
    await page.getByRole('link', { name: 'Volver a la cuenta' }).click()
    await expect(page.locator('[data-prueba="traidas-cuenta"]')).toContainText('Deshecha')
    await capturar(page, 'entrada-traidas')
})

test('traer de SmartOLT: guardar y salir deja la traída a medias; el límite (429) se muestra con su hora', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await elegirEmpresa(page, 'ArgosNet')
    await cuentaProbada(page, 'Respaldo', `respaldo${test.info().project.name}`)
    await page.locator('[data-prueba="traer-entrada"]').getByRole('link', { name: 'Traer configuración' }).click()
    await visible(page, 'traer-uno-por-uno').click()
    await expect(page.locator('[data-prueba="traer-red-tabla"]')).toBeVisible()

    // «⋯» Omitir siempre (nivel 0, con «Deshacer» en el aviso).
    await page.locator('[data-elemento="olt:2"]').getByRole('button', { name: /Más de/ }).click()
    await page.getByRole('menuitem', { name: /Omitir siempre/ }).click()
    await expect(aviso(page, /omitido siempre/)).toBeVisible()
    await expect(page.locator('[data-elemento="olt:2"]')).toHaveCount(0)

    if (test.info().project.name === 'escritorio') {
        await page.locator('[data-prueba="traer-guardar-salir"]').click()
    }
    else {
        await page.getByRole('button', { name: 'Guardar y salir' }).locator('visible=true').first().click()
    }
    await expect(aviso(page, 'Traída guardada')).toBeVisible()
    await expect(page.locator('[data-prueba="traer-a-medias"]')).toContainText('iba en «Red»')
    await expect(page.locator('[data-prueba="traidas-cuenta"]')).toContainText('Omitidos siempre (1)')
    await capturar(page, 'entrada-a-medias')

    // Retomar: las elecciones se conservan.
    await page.locator('[data-prueba="traer-a-medias"]').getByRole('link', { name: 'Retomar' }).click()
    await expect(page.locator('[data-prueba="traer-retomado"]')).toContainText('Retomas la traída guardada')
    await capturar(page, '1-comparar-retomar')

    // Otra cuenta, con el límite de SmartOLT agotado: error visible, sin números.
    if (!API_REAL) {
        await cuentaProbada(page, 'Cuenta 429', `limite${test.info().project.name}`)
        await page.locator('[data-prueba="traer-entrada"]').getByRole('link', { name: 'Traer configuración' }).click()
        await expect(page.locator('[data-prueba="traer-error-limite"]')).toContainText('SmartOLT pidió esperar')
        await expect(page.locator('[data-prueba="traer-reintentar-lectura"]')).toHaveText(/Reintentar a las \d\d:\d\d/)
        await expect(page.locator('[data-prueba="traer-categorias"]')).toHaveCount(0)
        await capturar(page, '1-comparar-limite-429')
    }
})
