import { expect, test, type Page } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * Agregar una red IPv4 (reporte del PM, 16 dic), en escritorio y teléfono: al escribir el CIDR la
 * calculadora rellena gateway, primera y última IP; una red ya agregada se avisa en el mismo campo
 * con enlace a esa red; y al guardar una red repetida el motivo sale junto al campo y en la alerta roja junto al botón.
 * Con `CAPTURAS_DIR` guarda capturas en claro.
 */

const CAPTURAS = process.env.CAPTURAS_DIR

async function capturar(page: Page, nombre: string, proyecto: string) {
    if (!CAPTURAS) {
        return
    }
    await page.emulateMedia({ colorScheme: 'light' })
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${CAPTURAS}/${nombre}-${proyecto}.png`, animations: 'disabled', timeout: 60_000 })
}

async function abrirAgregarRed(page: Page) {
    await entrar(page, 'admin@argos.test')
    await page.goto('/routers/4?pestana=red')
    await page.locator('[data-prueba="agregar-red"]').click()
    await expect(page.locator('[data-prueba="form-red"]')).toBeVisible()
}

test('escribir el CIDR rellena gateway, primera y última IP', async ({ page }, info) => {
    await abrirAgregarRed(page)
    await page.locator('[data-prueba="red-cidr"]').fill('192.168.10.0/24')
    await expect(page.locator('[data-prueba="red-gateway"]')).toHaveValue('192.168.10.1')
    await expect(page.locator('[data-prueba="red-rango-inicio"]')).toHaveValue('192.168.10.2')
    await expect(page.locator('[data-prueba="red-rango-fin"]')).toHaveValue('192.168.10.254')
    await expect(page.locator('[data-prueba="red-calculado"]')).toHaveText(/Calculado de la red; puedes cambiarlo/)
    await expect(page.getByText('Máscara 255.255.255.0 · 256 IPs · 254 utilizables.')).toBeVisible()
    await capturar(page, 'red-rellenado', info.project.name)

    // Con bits de host: «¿Quisiste decir …?» y el botón la corrige.
    await page.locator('[data-prueba="red-cidr"]').fill('192.168.20.5/24')
    await expect(page.locator('[data-prueba="red-cidr-sugerencia"]')).toContainText('¿Quisiste decir 192.168.20.0/24?')
    await page.locator('[data-prueba="red-cidr-sugerencia"]').getByRole('button', { name: 'Usar 192.168.20.0/24' }).click()
    await expect(page.locator('[data-prueba="red-cidr"]')).toHaveValue('192.168.20.0/24')
    await expect(page.locator('[data-prueba="red-gateway"]')).toHaveValue('192.168.20.1')
})

test('una red ya agregada se avisa en el campo, con enlace a esa red', async ({ page }, info) => {
    await abrirAgregarRed(page)
    await page.locator('[data-prueba="red-cidr"]').fill('100.64.11.0/24')
    const aviso = page.locator('[data-prueba="red-cidr-traslape"]')
    await expect(aviso).toContainText('Esta red ya está agregada en el router «RB-Centro»')
    await capturar(page, 'red-duplicada', info.project.name)

    await page.locator('[data-prueba="red-cidr"]').fill('100.64.20.128/25')
    await expect(aviso).toContainText('Se traslapa con 100.64.20.0/23 del router')

    await aviso.getByRole('link', { name: 'Ver 100.64.20.0/23' }).click()
    await expect(page).toHaveURL(/\/red\/ips\?red=3$/)
})

test('guardar la misma red: el motivo junto al campo, no un error genérico', async ({ page }, info) => {
    await abrirAgregarRed(page)
    await page.locator('[data-prueba="red-cidr"]').fill('100.64.30.0/24')
    await page.locator('[data-prueba="red-guardar"]').click()
    await expect(page.locator('[data-prueba="red-cidr-traslape"]')).toContainText('Esta red ya está agregada en el router')
    await expect(page.getByText('Alguien más cambió esta red')).toHaveCount(0)
    // Bloquea el guardado: alerta roja junto al botón, con el motivo y el enlace a la red.
    const rechazo = page.locator('[data-prueba="red-rechazo"]')
    await expect(rechazo).toContainText('No se guardó la red')
    await expect(rechazo).toContainText('Esta red ya está agregada en el router')
    await expect(rechazo.getByRole('link', { name: /Ver 100\.64\.30\.0\/24/ })).toBeVisible()
    await expect(page.locator('[data-prueba="form-red"]')).toBeVisible()
    await rechazo.scrollIntoViewIfNeeded()
    await capturar(page, 'red-error-guardar', info.project.name)
})
