import { expect, test, type Page } from '@playwright/test'
import { accionCliente, elegirRouter, entrar, ir, pestanaRouter, seccionRed } from './ayudas'

/**
 * Ficha del router (núcleo de routers, pedido del PM), en escritorio y teléfono: abre en «Control de
 * velocidad» con el modo único del router en tarjetas y la salud arriba; «Cambiar modo» lleva a la
 * vista previa; un router con excepciones heredadas por plan muestra «Unificar» con su vista previa.
 * Con `CAPTURAS_DIR` guarda capturas en claro y oscuro de cada proyecto (390 y 1280 px).
 */

const CAPTURAS = process.env.CAPTURAS_DIR

async function capturar(page: Page, nombre: string, proyecto: string) {
    if (!CAPTURAS) {
        return
    }
    // El cuerpo del panel tiene su propio scroll: para la página completa se alarga la ventana.
    const tamano = page.viewportSize()
    if (tamano) {
        await page.setViewportSize({ width: tamano.width, height: 2400 })
    }
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${CAPTURAS}/${nombre}-${proyecto}-${tema === 'light' ? 'claro' : 'oscuro'}.png` })
    }
    await page.emulateMedia({ colorScheme: 'light' })
    if (tamano) {
        await page.setViewportSize(tamano)
    }
}

test('abre en «Resumen» (tablero RedRouterFicha); «Velocidad» edita en línea con 3 opciones, «Ver las otras» y el «?» de cada cola', async ({ page }, info) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Routers', /\/routers$/)
    await expect(page.locator('[data-prueba="contadores-routers"]')).toBeVisible()
    await capturar(page, 'routers-lista', info.project.name)
    await page.locator('[data-prueba="tabla-routers"]').getByRole('link', { name: 'RB-Centro', exact: true }).click()
    await expect(page).toHaveURL(/\/routers\/1$/)

    const pestanas = page.locator('[data-prueba="pestanas-router"]')
    await expect(pestanas.getByRole('tab', { name: 'Resumen' })).toHaveAttribute('aria-selected', 'true')
    const resumen = page.locator('[data-prueba="router-resumen"]')
    await expect(resumen).toContainText('Túnel y API')
    await expect(resumen).toContainText('lo mide Horus')
    await expect(resumen.locator('[data-prueba="router-sesiones-abiertas"]')).toBeVisible()
    await capturar(page, 'router-ficha-resumen', info.project.name)

    // Velocidad: 3 a la vista y «Ver las otras (2)»; el tipo de cola con su «?».
    await pestanaRouter(page, 'Velocidad')
    await expect(page).toHaveURL(/pestana=velocidad/)
    const panel = page.locator('[data-prueba="router-velocidad-panel"]')
    const aplicacion = panel.locator('[data-prueba="capa-aplicacion"]')
    await expect(aplicacion.getByRole('radio')).toHaveCount(3)
    await panel.locator('[data-prueba="ver-otras-aplicaciones"]').click()
    await expect(aplicacion.getByRole('radio')).toHaveCount(5)
    await panel.getByRole('button', { name: 'Cómo funciona CAKE' }).click()
    await expect(panel.locator('[data-prueba="explicacion-cola"]')).toContainText('CAKE')
    await expect(panel.locator('[data-prueba="ver-vista-previa-velocidad"]')).toBeDisabled()
    await panel.locator('[data-prueba="capa-tipo-cola"]').getByRole('radio', { name: 'CAKE' }).click()
    await capturar(page, 'router-ficha-velocidad', info.project.name)
    await panel.locator('[data-prueba="ver-vista-previa-velocidad"]').click()
    const modal = page.getByRole('dialog', { name: /Control de velocidad · RB-Centro/ })
    await expect(modal.locator('[data-prueba="vista-previa-estrategia"]')).toBeVisible()
    await expect(modal.locator('[data-prueba="previa-conservan"]')).toBeVisible()
    await modal.getByRole('button', { name: 'Volver a editar' }).click()
    await modal.getByRole('button', { name: 'Cancelar' }).click()
    await expect(modal).toBeHidden()

    // Los nombres de pestaña anteriores llevan a la nueva («Red e IPs»).
    await page.goto('/routers/1?pestana=red-acceso')
    await expect(page.locator('[data-prueba="router-red-ips"]')).toBeVisible()
    await expect(page.locator('[data-prueba="router-red-acceso"]')).toBeVisible()
})

test('excepción heredada por plan: «Unificar» muestra qué planes cambian y aplica', async ({ page }, info) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Routers', /\/routers$/)
    await page.locator('[data-prueba="tabla-routers"]').getByRole('link', { name: /CCR-Mixco/ }).click()
    await pestanaRouter(page, 'Velocidad')
    const aviso = page.locator('[data-prueba="excepciones-heredadas"]')
    await expect(aviso).toContainText('1 plan tiene su propia velocidad en este router')
    await expect(aviso).toContainText('Fibra Mixco 100 Mbps')
    await capturar(page, 'router-ficha-excepciones', info.project.name)
    await aviso.getByRole('button', { name: 'Unificar' }).click()
    const modal = page.getByRole('dialog', { name: /Unificar el control de velocidad · CCR-Mixco/ })
    await expect(modal.locator('[data-prueba="unificar-planes"] [data-plan="4"]')).toContainText('Fibra Mixco 100 Mbps')
    await expect(modal.locator('[data-prueba="vista-previa-estrategia"]')).toBeVisible()
    await capturar(page, 'router-unificar', info.project.name)
    await modal.locator('[data-prueba="unificar-confirmar"]').click()
    await expect(modal).toBeHidden()
    await expect(page.getByText('CCR-Mixco: un solo modo de velocidad', { exact: true })).toBeVisible()
    await expect(aviso).toBeHidden()
})

test('red de acceso: árbol con local-address, deriva y conflictos, detectar e importar; router sin API = 502', async ({ page }, info) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Routers', /\/routers$/)
    await page.locator('[data-prueba="tabla-routers"]').getByRole('link', { name: /CCR-Mixco/ }).click()
    await pestanaRouter(page, 'Red e IPs')
    await seccionRed(page, /^Red de acceso/)
    const red = page.locator('[data-prueba="router-red-acceso"]')
    await expect(red.locator('[data-vlan]')).toHaveCount(2)
    await expect(red.locator('[data-prueba="local-address-2"]')).toContainText('local-address 100.64.20.1')
    await capturar(page, 'router-red-acceso', info.project.name)

    // Tomar control del servidor adoptado: diff por propiedad, sesiones y confirmar.
    await red.locator('tr').filter({ has: page.locator('[data-servidor="2"]') }).getByRole('button', { name: /^Más acciones/ }).click()
    await page.getByRole('menuitem', { name: /Tomar control de fibra-201/ }).click()
    const control = page.getByRole('dialog', { name: /Tomar control · fibra-201/ })
    await expect(control.locator('[data-prueba="tomar-control-cambios"]')).toContainText('default-profile')
    await expect(control.locator('[data-prueba="tomar-control-sesiones"]')).toContainText('nadie se desconecta')
    await capturar(page, 'router-tomar-control', info.project.name)
    await control.locator('[data-prueba="tomar-control-confirmar"]').click()
    await expect(control).toBeHidden()
    await expect(page.getByText('fibra-201: ahora lo administra Argos', { exact: true })).toBeVisible()
    await expect(red.locator('[data-servidor="2"] [aria-label="Adoptado: Argos no lo toca"]')).toHaveCount(0)

    // Deriva y conflictos: la vista previa de «Reconciliar».
    await red.locator('[data-prueba="abrir-deriva"]').click()
    const deriva = page.getByRole('dialog', { name: /Reconciliar ahora · CCR-Mixco/ })
    await expect(deriva.locator('[data-conflicto="arbol_y_simples"]')).toContainText('Argos nunca borra')
    await capturar(page, 'router-reconciliar-conflictos', info.project.name)
    await deriva.getByRole('button', { name: 'Cancelar' }).click()

    // Lo que el router tiene ya está adoptado: nada para importar.
    await page.locator('[data-prueba="abrir-descubrir"]').click()
    const descubrir = page.getByRole('dialog', { name: /Detectar en el router · CCR-Mixco/ })
    await expect(descubrir.locator('[data-descubierta]')).toHaveCount(2)
    await expect(descubrir.locator('[data-descubierta]').first()).toContainText('Adoptado')
    await expect(descubrir.locator('[data-prueba="descubrir-importar"]')).toBeDisabled()
    await descubrir.getByRole('button', { name: 'Cerrar' }).first().click()

    await ir(page, 'Routers', /\/routers$/)
    await page.locator('[data-prueba="tabla-routers"]').getByRole('link', { name: 'RB-Centro', exact: true }).click()
    await pestanaRouter(page, 'Red e IPs')
    await seccionRed(page, /^Red de acceso/)
    await page.locator('[data-prueba="abrir-descubrir"]').click()
    const leido = page.getByRole('dialog', { name: /Detectar en el router · RB-Centro/ })
    const nuevo = leido.locator('[data-descubierto="*C"]')
    await expect(nuevo).toContainText('Nuevo')
    await nuevo.getByRole('checkbox').click()
    await capturar(page, 'router-descubrir', info.project.name)
    await leido.locator('[data-prueba="descubrir-importar"]').click()
    await expect(leido).toBeHidden()
    await expect(red.locator('[data-servidor]')).toHaveCount(2)
    await expect(red).toContainText('edificio-150')

    // RB-Bodega no tiene credenciales de la API: 502 `router_no_responde` con «Reintentar».
    await ir(page, 'Routers', /\/routers$/)
    await page.locator('[data-prueba="vista-routers"]').getByRole('tab', { name: 'Inactivos' }).click()
    await page.locator('[data-prueba="tabla-routers"]').getByRole('link', { name: /RB-Bodega/ }).click()
    await pestanaRouter(page, 'Red e IPs')
    await seccionRed(page, /^Red de acceso/)
    await page.locator('[data-prueba="abrir-descubrir"]').click()
    const caido = page.getByRole('dialog', { name: /Detectar en el router · RB-Bodega/ })
    await expect(caido.locator('[data-prueba="descubrir-error-lectura"]')).toContainText('El router no responde')
    await expect(caido.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await capturar(page, 'router-descubrir-502', info.project.name)
})

test('alta de servicio en un router con varios servidores PPPoE: se elige y se ve el gateway', async ({ page }, info) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Clientes', /\/clientes$/)
    await page.locator('table a[href^="/clientes/"]').first().click()
    await accionCliente(page, 'Nuevo servicio')
    const alta = page.getByRole('dialog', { name: /^Nuevo servicio/ })
    await elegirRouter(page, 'CCR-Mixco')
    await alta.getByRole('radio', { name: /Hogar 10 Mbps/ }).click()
    await alta.getByRole('button', { name: 'Siguiente' }).click()
    const seccion = alta.locator('[data-prueba="alta-servidor-pppoe"]')
    await expect(seccion).toBeVisible()
    await seccion.locator('[data-prueba="selector-servidor-pppoe"]').click()
    await page.getByRole('option', { name: /fibra-202/ }).click()
    await expect(seccion.locator('[data-prueba="gateway-servicio"]')).toContainText('100.64.20.1')
    await capturar(page, 'servicio-selector-servidor', info.project.name)
})

test('red sin gateway: Pools muestra el derivado y tomar control sin el diff (501) dice «Todavía no disponible»', async ({ page }, info) => {
    await entrar(page, 'admin@argos.test')
    await page.evaluate(() => localStorage.setItem('argos_fixtures_fallas', JSON.stringify({ 'GET /api/v1/vlans/:id/vista-previa-tomar-control': 501 })))
    await ir(page, 'Routers', /\/routers$/)
    await page.locator('[data-prueba="tabla-routers"]').getByRole('link', { name: 'RB-Centro', exact: true }).click()
    await pestanaRouter(page, 'Red e IPs')
    await page.locator('[data-prueba="lista-redes"] tr').filter({ hasText: '100.64.11.0/24' }).click()
    await expect(page.locator('[data-prueba="vista-rapida-red"]:visible')).toContainText('100.64.11.1 (derivado)')
    await page.keyboard.press('Escape')
    await capturar(page, 'router-pools-gateway-derivado', info.project.name)

    await ir(page, 'Routers', /\/routers$/)
    await page.locator('[data-prueba="tabla-routers"]').getByRole('link', { name: /CCR-Mixco/ }).click()
    await pestanaRouter(page, 'Red e IPs')
    await seccionRed(page, /^Red de acceso/)
    await page.locator('[data-prueba="router-red-acceso"] tr').filter({ has: page.locator('[data-vlan="2"]') }).getByRole('button', { name: /^Más acciones/ }).click()
    await page.getByRole('menuitem', { name: /Tomar control de la VLAN 201/ }).click()
    const control = page.getByRole('dialog', { name: /Tomar control · VLAN 201/ })
    await expect(control.locator('[data-prueba="tomar-control-no-disponible"]')).toContainText('Todavía no disponible')
    await expect(control.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await capturar(page, 'router-tomar-control-501', info.project.name)
    await page.evaluate(() => localStorage.removeItem('argos_fixtures_fallas'))
})
