import { expect, test, type Page } from '@playwright/test'
import { entrar, seccionRed } from './ayudas'

/**
 * «Red e IPs» y «Agregar red» (tableros `Redes1216RouterRed`, `Redes1216AgregarRed` y
 * `Redes1216Direcciones`, aprobados por el PM el 17 dic), en escritorio y teléfono:
 *
 * - resumen de cuatro cifras y un solo aviso de IPv6 agrupado por lo que falta;
 * - el panel lateral: la calculadora rellena gateway, primera y última IP con «Rellenado» y «Dejar
 *   IPs al inicio» corre la primera; una red repetida o que se cruza se avisa en el campo con el
 *   router y lo que comparten; el 409 al guardar dice el motivo arriba;
 * - la red agregada se anuncia en la isla con «Ver»;
 * - error al leer con «Reintentar», sin cifras ni avisos;
 * - Direcciones IP agrupada por router, con «Agregar red» arriba y el router como primer campo.
 *
 * Con `CAPTURAS_DIR` guarda capturas en claro y en oscuro.
 */

const CAPTURAS = process.env.CAPTURAS_DIR

async function capturar(page: Page, nombre: string, proyecto: string) {
    if (!CAPTURAS) {
        return
    }
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(300)
        await page.screenshot({ path: `${CAPTURAS}/${nombre}-${proyecto}-${tema === 'light' ? 'claro' : 'osc'}.png`, animations: 'disabled', timeout: 60_000 })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

async function abrirRedIps(page: Page, routerId = 1, conSesion = false) {
    if (!conSesion) {
        await entrar(page, 'admin@argos.test')
    }
    await page.goto(`/routers/${routerId}?pestana=red`)
    await expect(page.locator('[data-prueba="resumen-red"]')).toBeVisible({ timeout: 60_000 })
}

async function abrirAgregarRed(page: Page, conSesion = false) {
    await abrirRedIps(page, 1, conSesion)
    await page.locator('[data-prueba="agregar-red"]:visible').first().click()
    await expect(page.locator('[data-prueba="form-red"]')).toBeVisible()
}

test('Red e IPs: resumen de 4 cifras, un aviso de IPv6 agrupado y la lista con uso y estado', async ({ page }, info) => {
    await abrirRedIps(page, 2)
    const resumen = page.locator('[data-prueba="resumen-red"]')
    await expect(resumen).toContainText('IPv4')
    await expect(resumen.locator('[data-prueba="resumen-ipv6"]')).toContainText('Falta configurar')
    const aviso = page.locator('[data-prueba="aviso-ipv6"]')
    await expect(aviso).toHaveCount(1)
    await expect(aviso).toContainText('Faltan 2 pools IPv6 para 2 planes: enlace /64 y delegación /56.')
    await expect(aviso.locator('[data-prueba="aviso-agregar-pool-enlace"]')).toHaveText('Agregar pool /64')
    await aviso.locator('[data-prueba="aviso-ver-planes"]').click()
    await expect(aviso.locator('[data-prueba="aviso-ipv6-planes"]')).toContainText('Hogar 10 Mbps')
    await expect(aviso.locator('[data-prueba="aviso-ipv6-planes"]')).toContainText('Enlace /64 y delegación /56 · 2 planes')
    const fila = page.locator('[data-prueba="lista-redes"] tr').filter({ hasText: '100.64.20.0/23' })
    await expect(fila).toContainText('Con espacio')
    await expect(fila).toContainText('6 de 509')
    await capturar(page, 'red-ips', info.project.name)

    // En pantalla ancha la vista rápida va al lado; en el teléfono, la fila la abre a pantalla completa.
    await fila.click()
    const rapida = page.locator('[data-prueba="vista-rapida-red"]:visible')
    await expect(rapida).toContainText('Gateway')
    await expect(rapida.locator('[data-prueba="mapa-red"]')).toBeVisible()
    await capturar(page, 'red-ips-rapida', info.project.name)
    await page.keyboard.press('Escape')

    // Sección IPv6 y red de acceso en la misma tarjeta.
    await seccionRed(page, /^IPv6/)
    await expect(page.locator('[data-prueba="seccion-ipv6"]')).toBeVisible()
    await seccionRed(page, /^Red de acceso/)
    await expect(page.locator('[data-prueba="router-red-acceso"] [data-vlan]')).toHaveCount(2)
    await capturar(page, 'red-ips-acceso', info.project.name)
})

test('la calculadora rellena con «Rellenado» y «Dejar IPs al inicio» corre la primera IP', async ({ page }, info) => {
    await abrirAgregarRed(page)
    await page.locator('[data-prueba="red-cidr"]').fill('192.168.10.0/24')
    await expect(page.locator('[data-prueba="red-gateway"]')).toHaveValue('192.168.10.1')
    await expect(page.locator('[data-prueba="red-rango-inicio"]')).toHaveValue('192.168.10.2')
    await expect(page.locator('[data-prueba="red-rango-fin"]')).toHaveValue('192.168.10.254')
    await expect(page.locator('[data-prueba="rellenado-gateway"]')).toHaveText('Rellenado')
    await expect(page.locator('[data-prueba="red-calculadora"]')).toContainText('255.255.255.0')
    await expect(page.locator('[data-prueba="red-cidr-libre"]')).toHaveText('Libre: no se cruza con ninguna red de tus routers.')
    await expect(page.locator('[data-prueba="red-pie"]')).toHaveText('Se entregan 253 IP a los clientes')
    await capturar(page, 'red-agregar-calculadora', info.project.name)

    await page.locator('[data-prueba="red-reserva"]').getByRole('tab', { name: 'Primeras 10' }).click()
    await expect(page.locator('[data-prueba="red-rango-inicio"]')).toHaveValue('192.168.10.12')

    // Con bits de host: «¿Quisiste decir …?» y el botón la corrige.
    await page.locator('[data-prueba="red-cidr"]').fill('192.168.20.5/24')
    await expect(page.locator('[data-prueba="red-cidr-sugerencia"]')).toContainText('¿Quisiste decir 192.168.20.0/24?')
    await page.locator('[data-prueba="red-cidr-sugerencia"]').getByRole('button', { name: 'Usar 192.168.20.0/24' }).click()
    await expect(page.locator('[data-prueba="red-cidr"]')).toHaveValue('192.168.20.0/24')
    await expect(page.locator('[data-prueba="red-gateway"]')).toHaveValue('192.168.20.1')
})

test('una red repetida o que se cruza se avisa en el campo y no deja agregar', async ({ page }, info) => {
    await abrirAgregarRed(page)
    await page.locator('[data-prueba="red-cidr"]').fill('100.64.11.0/24')
    const aviso = page.locator('[data-prueba="red-cidr-traslape"]')
    await expect(aviso).toHaveText('Esta red ya está agregada en este router.')
    await expect(page.locator('[data-prueba="red-sin-rellenar"]')).toContainText('No se rellena nada mientras la red esté repetida')
    await expect(page.locator('[data-prueba="red-guardar"]')).toBeDisabled()
    await expect(page.locator('[data-prueba="red-pie"]')).toHaveText('Corrige la red para seguir')
    await capturar(page, 'red-agregar-repetida', info.project.name)

    await page.locator('[data-prueba="red-cidr"]').fill('100.64.20.128/25')
    await expect(aviso).toHaveText('Está dentro de 100.64.20.0/23 de CCR-Mixco: comparten 100.64.20.128 – 100.64.20.255.')
    await expect(page.locator('[data-prueba="red-siguiente-libre"]')).toContainText('La siguiente red libre del mismo tamaño es 100.64.22.0/25.')
    await capturar(page, 'red-agregar-traslapada', info.project.name)

    // «Abrir» la repetida de este router: la elige en su lista.
    await page.locator('[data-prueba="red-cidr"]').fill('100.64.11.0/24')
    await page.locator('[data-prueba="red-dup-abrir"]').click()
    // La vista rápida de esa red (en el teléfono, a pantalla completa con la red en su título).
    await expect(page.locator('[data-prueba="vista-rapida-red"]:visible')).toContainText('Mapa · 100.64.11.0 –')
})

test('guardar una red que otro agregó al mismo tiempo: el motivo arriba, con «Abrir esa red»', async ({ page }, info) => {
    // La revisión mientras se escribe no alcanza a responder (la otra persona la agregó en ese momento).
    await entrar(page, 'admin@argos.test')
    await page.evaluate(() => localStorage.setItem('argos_fixtures_fallas', JSON.stringify({ 'GET /api/v1/redes-ipv4/traslapes': 503 })))
    await abrirAgregarRed(page, true)
    await page.locator('[data-prueba="red-cidr"]').fill('100.64.30.0/24')
    await page.locator('[data-prueba="red-guardar"]').click()
    const rechazo = page.locator('[data-prueba="red-rechazo"]')
    await expect(rechazo).toContainText('No se guardó: la red se cruza con otra.')
    await expect(rechazo).toContainText('100.64.30.0/24 ya está en RB-Bodega (respaldo). Nada se guardó.')
    await expect(page.locator('[data-prueba="red-pie"]')).toHaveText('Nada se guardó')
    await expect(page.getByText('Alguien más cambió esta red')).toHaveCount(0)
    await capturar(page, 'red-agregar-error-motivo', info.project.name)
    await rechazo.getByRole('button', { name: 'Abrir esa red' }).click()
    await expect(page).toHaveURL(/\/red\/ips\?red=4$/)
    await page.evaluate(() => localStorage.removeItem('argos_fixtures_fallas'))
})

test('agregar una red libre: la isla lo dice con las IP libres y «Ver»', async ({ page }, info) => {
    await abrirAgregarRed(page)
    await page.locator('[data-prueba="red-cidr"]').fill('10.20.12.0/24')
    await page.locator('[data-prueba="red-nombre"]').fill('Clientes Tecpán')
    await expect(page.locator('[data-prueba="red-cidr-libre"]')).toBeVisible()
    await page.locator('[data-prueba="red-guardar"]').click()
    await expect(page.getByText('Red 10.20.12.0/24 agregada a RB-Centro · 253 IP libres')).toBeVisible()
    await page.locator('[data-prueba="isla-ver-red"]').click()
    await expect(page.locator('[data-prueba="vista-rapida-red"]:visible')).toContainText('Mapa · 10.20.12.0 –')
    const fila = page.locator('[data-prueba="lista-redes"] tr').filter({ hasText: '10.20.12.0/24' })
    await expect(fila).toContainText('Clientes Tecpán')
    await expect(fila).toContainText('Sin usar')
    await capturar(page, 'red-agregada', info.project.name)
})

test('si no se pueden leer las redes: error con «Reintentar», sin cifras ni avisos', async ({ page }, info) => {
    await entrar(page, 'admin@argos.test')
    await page.evaluate(() => localStorage.setItem('argos_fixtures_fallas', JSON.stringify({ 'GET /api/v1/routers/:id/direccionamiento': 503 })))
    await page.goto('/routers/2?pestana=red')
    const error = page.locator('[data-prueba="red-error"]')
    await expect(error).toContainText('No se pudieron leer las redes de este router.', { timeout: 60_000 })
    await expect(error).toContainText('No se muestra ningún total ni aviso hasta leerlas.')
    await expect(error.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await expect(page.locator('[data-prueba="resumen-red"]')).toHaveCount(0)
    await expect(page.locator('[data-prueba="aviso-ipv6"]')).toHaveCount(0)
    await capturar(page, 'red-ips-error', info.project.name)
    await page.evaluate(() => localStorage.removeItem('argos_fixtures_fallas'))
})

test('Direcciones IP: redes agrupadas por router, filtros y «Agregar red» con el router como primer campo', async ({ page }, info) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/red/ips')
    await expect(page.locator('[data-grupo-router="1"]')).toContainText('RB-Centro', { timeout: 60_000 })
    await expect(page.locator('[data-grupo-router="2"]')).toContainText('CCR-Mixco')
    await expect(page.locator('[data-prueba="contadores-ips"]')).toContainText('IPv4 privadas')
    await capturar(page, 'direcciones', info.project.name)

    await page.locator('[data-prueba="filtro-redes"]').getByRole('tab', { name: /^Públicas/ }).click()
    await expect(page.locator('[data-grupo-router]')).toHaveCount(0)

    await page.locator('[data-prueba="agregar-red"]').click()
    const panel = page.getByRole('dialog', { name: /Agregar red IPv4/ })
    await expect(panel.locator('[data-prueba="red-router"]')).toBeVisible()
    await expect(panel.locator('[data-prueba="red-guardar"]')).toBeDisabled()
})
