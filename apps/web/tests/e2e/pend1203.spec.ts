import { expect, test, type Page } from '@playwright/test'
import { elegirEmpresa, entrar } from './ayudas'

/**
 * Tableros `Pend1203*` (aprobados por el PM el 3 dic 2026) contra los fixtures fieles a la API:
 * antenas en Red de acceso con «Mover a otro router» y su movimiento, la tarjeta Equipo de la ficha
 * del servicio e Importar desde otro sistema. Escritorio (1280) y teléfono (390), claro y oscuro, sin
 * desbordarse a lo ancho.
 */

async function capturar(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(150)
        await page.screenshot({ path: `test-results/capturas-pend1203/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png`, fullPage: true })
        const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(ancho, `${nombre} en ${tema} no se desborda`).toBeLessThanOrEqual(0)
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

/** ¿La URL de la página ya es `ruta` (misma ruta y, al menos, los mismos parámetros)? */
function enRuta(url: URL, ruta: string): boolean {
    const destino = new URL(ruta, url)
    if (url.pathname !== destino.pathname) {
        return false
    }
    return [...destino.searchParams].every(([clave, valor]) => url.searchParams.getAll(clave).includes(valor))
}

/**
 * Navega dentro de la app (sin recargar, los fixtures conservan lo guardado).
 *
 * El `push` del router se lanza sin esperarlo dentro de `page.evaluate`: si la evaluación se queda
 * esperando la promesa mientras el router carga los módulos de la página destino, en `nuxt dev` el
 * contexto de ejecución puede invalidarse aunque la página no recargue («Execution context was
 * destroyed», PR #490), y la navegación igual ocurre. Lo que se espera es la URL destino, desde
 * Playwright. Si aun así el contexto se pierde antes de lanzar el `push`, se reintenta solo cuando la
 * página no llegó al destino.
 */
async function navegar(page: Page, ruta: string): Promise<void> {
    await page.waitForLoadState()
    for (let intento = 1; ; intento++) {
        try {
            await page.evaluate((destino) => {
                const raiz = document.querySelector('#__nuxt') as (Element & { __vue_app__?: { config: { globalProperties: { $router: { push: (r: string) => Promise<unknown> } } } } }) | null
                const router = raiz?.__vue_app__?.config.globalProperties.$router
                if (!router) {
                    throw new Error('La app de Nuxt todavía no está montada')
                }
                void router.push(destino)
            }, ruta)
            break
        }
        catch (error) {
            if (intento >= 3 || !String(error).includes('Execution context was destroyed')) {
                throw error
            }
            await page.waitForLoadState()
            if (enRuta(new URL(page.url()), ruta)) {
                break
            }
        }
    }
    await page.waitForURL(url => enRuta(url, ruta))
}

function escritorio(): boolean {
    return test.info().project.name === 'escritorio'
}

test.beforeEach(async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await elegirEmpresa(page, 'ArgosNet')
})

test('Red de acceso: PON y antenas lado a lado; mover una antena con la isla y ver su movimiento', async ({ page }) => {
    await page.goto('/red/acceso')
    const lista = page.locator(escritorio() ? '[data-prueba="tabla-puntos"]' : '[data-prueba="lista-puntos-movil"]')
    await expect(lista.getByText('Sector Norte 5G')).toBeVisible()
    await expect(lista.getByText('OLT Centro · 0/1/1')).toBeVisible()
    await capturar(page, 'red-acceso-lista')

    await lista.locator('[data-punto="101"]').first().click()
    const detalle = page.locator('[data-prueba="detalle-punto"]')
    await expect(detalle.locator('[data-prueba="detalle-rango"]')).toContainText('100.64.10.0/24')
    await expect(detalle.locator('[data-prueba="detalle-equipo"]')).toContainText('Ubiquiti LiteAP AC')
    await capturar(page, 'red-acceso-detalle')

    // Mover: llevar la red que usa un servidor PPPoE es 422 y no cambia nada.
    await detalle.locator('[data-prueba="mover-punto"]').click()
    const panel = page.locator('[data-prueba="form-mover-punto"]')
    await panel.locator('[data-prueba="mover-router"]').click()
    await page.getByRole('option', { name: 'CCR-Mixco' }).click()
    await panel.getByText('Llevar las redes de la antena').click()
    await panel.locator('[data-prueba="mover-motivo"]').fill('Cambio de torre')
    await page.locator('[data-prueba="mover-confirmar"]').click()
    await expect(panel.locator('[data-prueba="mover-422"]')).toContainText('no se cambió nada')
    await capturar(page, 'antena-mover-422')

    // Automático: el panel se cierra y la isla sigue el movimiento.
    await panel.getByText('Automático').click()
    await page.locator('[data-prueba="mover-confirmar"]').click()
    await expect(panel).toBeHidden()
    const isla = page.locator('[data-prueba="isla-texto"]')
    await expect(isla).toContainText('Sector Norte 5G')
    await expect(isla).toContainText(/movidos|sin mover/, { timeout: 30_000 })
    await page.locator('[data-prueba="isla-ver"]').click()

    const movimiento = page.locator('[data-prueba="movimiento"]')
    await expect(movimiento).toHaveAttribute('data-estado', 'con_fallos')
    await expect(movimiento.locator('[data-prueba="kpi-fallidos"]')).toHaveText('1')
    await expect(movimiento.locator('[data-prueba="ip-publica-pendiente"]')).toBeVisible()
    await capturar(page, 'antena-movimiento')

    // Respuesta 11: el contador de IP pública pendiente en Direcciones IP, con su filtro (navegación
    // dentro del panel: recargar la página reinicia los fixtures).
    await page.evaluate(() => {
        history.pushState({}, '', '/red/ips')
        dispatchEvent(new PopStateEvent('popstate'))
    })
    const contador = page.locator('[data-prueba="contador-ip-publica-pendiente"]')
    await expect(contador).toContainText('1')
    await contador.locator('[data-prueba="ver-ip-publica-pendiente"]').click()
    await expect(page.locator('[data-prueba="filtro-ip-publica-pendiente"]')).toBeVisible()
})

test('Red de acceso: nueva antena con 409 por nombre repetido', async ({ page }) => {
    await page.goto('/red/acceso')
    await page.locator('[data-prueba="agregar-antena"]').first().click()
    const form = page.locator('[data-prueba="form-antena"]')
    await form.locator('[data-prueba="antena-router"]').click()
    await page.getByRole('option', { name: 'RB-Centro', exact: true }).click()
    await form.locator('[data-prueba="antena-nombre"]').fill('Sector Norte 5G')
    await form.getByText('Sin rango (bridge)').click()
    await capturar(page, 'antena-form')
    await page.locator('[data-prueba="crear-antena"]').click()
    await expect(form).toContainText('Ya hay una antena con ese nombre en este router.')
    await form.locator('[data-prueba="antena-nombre"]').fill('Sector Sur')
    await page.locator('[data-prueba="crear-antena"]').click()
    await expect(form).toBeHidden()
    await expect(page.locator('[data-prueba="detalle-punto"]')).toContainText('Sector Sur')
})

test('Tarjeta Equipo: TR-069 con Wi-Fi por banda y 422; ONU genérica sin Wi-Fi inventado; SmartOLT sin responder', async ({ page }) => {
    await page.goto('/servicios/1?pestana=equipo')
    const tarjeta = page.locator('[data-prueba="tarjeta-equipo"]')
    await expect(tarjeta).toHaveAttribute('data-fuente', 'smartolt_tr069')
    await expect(tarjeta.locator('[data-prueba="equipo-fuente"]')).toHaveText('TR-069 de SmartOLT')
    await expect(tarjeta.locator('[data-banda="5"]')).toContainText('CASA_MENDEZ_5G')
    // Señal: guardada solo trae la recepción; «Leer ahora» suma transmisión, temperatura y CATV óptico.
    const senal = tarjeta.locator('[data-prueba="equipo-senal"]')
    await expect(senal).toHaveAttribute('data-lectura', 'guardada')
    await expect(senal.locator('[data-nivel="tx"]')).toContainText('Solo en vivo')
    if (escritorio()) {
        await tarjeta.locator('[data-prueba="equipo-leer"]').click()
    }
    else {
        await page.locator('[data-prueba="equipo-acciones-movil"]').click()
        await page.getByRole('button', { name: 'Leer ahora' }).click()
    }
    await expect(senal).toHaveAttribute('data-lectura', 'vivo')
    await expect(senal.locator('[data-nivel="tx"]')).toContainText('+2.3 dBm')
    await expect(senal.locator('[data-nivel="rx_onu"]')).toContainText('Débil')
    await capturar(page, 'equipo-tr069')

    await tarjeta.locator('[data-banda="5"] [data-prueba="equipo-cambiar-wifi"]').click()
    const wifi = page.locator('[data-prueba="form-wifi-equipo"]')
    await wifi.locator('[data-prueba="wifi-ssid"]').fill('Casa Méndez Ñ')
    await page.locator('[data-prueba="wifi-confirmar"]').click()
    await expect(wifi).toContainText('Sin tildes ni «ñ»')
    await wifi.locator('[data-prueba="wifi-ssid"]').fill('CASA_MENDEZ_NUEVA')
    await page.locator('[data-prueba="wifi-confirmar"]').click()
    await expect(wifi).toBeHidden()

    await page.goto('/servicios/3?pestana=equipo')
    await expect(page.locator('[data-prueba="equipo-generica"]')).toHaveText('Genérica')
    await expect(page.locator('[data-prueba="equipo-wifi-generica"]')).toBeVisible()
    await expect(page.locator('[data-capacidad="wifi"]')).toHaveText('Wi-Fi: no se sabe')
    await capturar(page, 'equipo-generica')

    await page.goto('/servicios/6?pestana=equipo')
    await expect(page.locator('[data-prueba="equipo-error"]')).toContainText('No se pudo leer el equipo')
    await expect(page.locator('[data-prueba="equipo-reintentar"]')).toBeVisible()
})

test('Tarjeta Equipo: Configuración integrada (SmartOLT, ACS y al aprovisionar), desaprovisionar ◆ y aprovisionar un pendiente', async ({ page }) => {
    await page.goto('/servicios/1?pestana=equipo')
    const tarjeta = page.locator('[data-prueba="tarjeta-equipo"]')
    await expect(tarjeta.locator('[data-prueba="equipo-fuente"]')).toBeVisible()
    await tarjeta.locator('[data-prueba="equipo-pestanas"]').getByRole('tab', { name: 'Configuración' }).click()
    const config = tarjeta.locator('[data-prueba="equipo-configuracion"]')
    await expect(config.locator('[data-prueba="equipo-smartolt"]')).toBeVisible()
    await expect(config.locator('[data-prueba="equipo-aprovisionar"]')).toContainText('Wi-Fi inicial')
    await capturar(page, 'equipo-configuracion')

    // Volver a aprovisionar: con la misma ONU, 409 que sugiere «Volver a aplicar»; con otra serie, el aviso
    // de que el comodato no coincide y «Cambiar el equipo en comodato…».
    async function menuAccion(nombre: RegExp, boton: string) {
        if (escritorio()) {
            await tarjeta.locator('[data-prueba="equipo-mas-acciones"]').click()
            await page.getByRole('menuitem', { name: nombre }).click()
        }
        else {
            await page.locator('[data-prueba="equipo-acciones-movil"]').click()
            await page.getByRole('button', { name: boton }).click()
        }
    }
    await menuAccion(/Volver a aprovisionar/, 'Volver a aprovisionar…')
    await page.locator('[data-prueba="reaprovisionar-confirmar"]').click()
    await expect(page.locator('[data-prueba="reaprovisionar-ya-autorizado"]')).toBeVisible()
    await page.locator('[data-prueba="reaprovisionar-serie"]').fill('ZTEGC8A1B2C3')
    await page.locator('[data-prueba="reaprovisionar-confirmar"]').click()
    await expect(page.getByText('no coincide con la ONU').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cambiar el equipo en comodato…' }).first()).toBeVisible()

    // Desaprovisionar: nivel 2 con motivo.
    await menuAccion(/Desaprovisionar/, 'Desaprovisionar…')
    const dialogo = page.getByRole('dialog')
    await dialogo.getByRole('textbox').first().fill('El cliente cambió de casa')
    await dialogo.getByRole('button', { name: 'Desaprovisionar' }).click()
    await expect(dialogo).toBeHidden()
    await expect(page.getByText('ONU desaprovisionada').first()).toBeVisible()

    // Un servicio pendiente de instalación: «Aprovisionar la ONU…» en panel lateral y el avance en la isla.
    await page.evaluate(() => {
        history.pushState({}, '', '/servicios/29?pestana=equipo')
        dispatchEvent(new PopStateEvent('popstate'))
    })
    const pendiente = page.locator('[data-prueba="tarjeta-equipo"]')
    await expect(pendiente.locator('[data-prueba="equipo-pestanas"]')).toBeVisible()
    if (escritorio()) {
        await pendiente.locator('[data-prueba="equipo-mas-acciones"]').click()
        await page.getByRole('menuitem', { name: /Aprovisionar la ONU/ }).click()
    }
    else {
        await page.locator('[data-prueba="equipo-acciones-movil"]').click()
        await page.getByRole('button', { name: 'Aprovisionar la ONU…' }).click()
    }
    const form = page.locator('[data-prueba="form-aprovisionar"]')
    await form.locator('[data-prueba="aprovisionar-serie"]').fill('HWTC8A1B2C3D')
    await capturar(page, 'equipo-aprovisionar')
    await page.locator('[data-prueba="aprovisionar-confirmar"]').click()
    await expect(form).toBeHidden()
    await expect(page.locator('[data-prueba="isla-texto"]')).toContainText(/aprovisionado/, { timeout: 30_000 })
})

test('Importar: WispHub probado, vista previa en seco con routers sin clave e «Importar igual»', async ({ page }) => {
    await page.goto('/configuracion/respaldos/importar')
    if (!escritorio()) {
        await page.getByRole('button', { name: 'Seguir' }).click()
    }
    const conexion = page.locator('[data-prueba="importar-conexion"]')
    await conexion.locator('[data-prueba="wisphub-clave"]').fill('mala-clave')
    await conexion.locator('[data-prueba="wisphub-probar"]').click()
    await expect(conexion.locator('[data-prueba="wisphub-prueba"]')).toHaveText('Clave no válida')
    await conexion.getByRole('button', { name: 'Cambiar' }).click()
    await conexion.locator('[data-prueba="wisphub-clave"]').fill('buena-clave')
    await conexion.locator('[data-prueba="wisphub-probar"]').click()
    await expect(conexion.locator('[data-prueba="wisphub-prueba"]')).toHaveText('Conectado')
    await capturar(page, 'importar-conexion')

    await page.locator('[data-prueba="importar-vista-previa"]').click()
    const revisar = page.locator('[data-prueba="importar-revisar"]')
    await expect(revisar).toBeVisible({ timeout: 40_000 })
    await expect(revisar.locator('[data-prueba="vista-cuadre"]')).toContainText('cuadra')
    const importar = page.locator('[data-prueba="importar-confirmar-abrir"]')
    await expect(importar).toBeDisabled()
    await revisar.getByRole('tab', { name: /Routers y claves/ }).click()
    await expect(revisar.locator('[data-prueba="vista-routers"]')).toContainText('No agregado a Argos')
    await capturar(page, 'importar-vista-previa')
    await page.locator('[data-prueba="importar-igual"]').click()
    await expect(importar).toBeEnabled()
})

test('Límites de señal: B+ de fábrica, «Personalizado» con 422 en el campo, guardar con la isla y restablecer; la tarjeta los usa y la antena sin lectura', async ({ page }) => {
    // Antes de guardar nada se abre la ficha del servicio una vez: si el servidor de desarrollo carga sus
    // módulos por primera vez puede recargar la página, y aquí eso no pierde nada; más abajo se llega a
    // ella sin recargar y con los límites guardados en los fixtures de la página.
    await page.goto('/servicios/1?pestana=equipo')
    await expect(page.locator('[data-prueba="equipo-senal"]')).toBeVisible()
    await page.goto('/configuracion/integraciones/smartolt/limites-senal')
    const limites = page.locator('[data-prueba="limites-senal"]')
    await expect(limites).toHaveAttribute('data-perfil', 'clase_b_plus')
    if (escritorio()) {
        await expect(page.getByRole('navigation', { name: /breadcrumb|migas/i }).first()).toContainText('SmartOLT')
    }
    await expect(limites.locator('[data-prueba="limites-origen"]')).toHaveText('De fábrica')
    // Con B+ los valores del estándar se ven con su fuente y no se editan; temperatura y CATV sí.
    const rxOnu = limites.locator('[data-nivel="rx_onu"]')
    await expect(rxOnu).toContainText('−27 dBm')
    await expect(rxOnu).toContainText('ITU-T G.984.2')
    await expect(rxOnu.getByRole('spinbutton')).toHaveCount(0)
    await expect(limites.locator('[data-nivel="temperatura"]').getByRole('spinbutton')).toHaveCount(2)
    await capturar(page, 'limites-fibra')

    await limites.getByText('Personalizado', { exact: true }).click()
    await expect(limites).toHaveAttribute('data-perfil', 'personalizado')
    const minimo = rxOnu.getByRole('spinbutton').first()
    await minimo.fill('-5')
    await minimo.blur()
    await expect(rxOnu).toContainText('Debe ser menor que «Saturada sobre»')
    await minimo.fill('-25')
    await minimo.blur()
    await expect(rxOnu).not.toContainText('Debe ser menor')
    await page.locator('[data-prueba="isla-guardar"]').click()
    await expect(limites.locator('[data-prueba="limites-origen"]')).toHaveText('De la empresa · versión 1')
    await capturar(page, 'limites-personalizado')

    // La tarjeta Equipo evalúa con los límites guardados: −25.6 dBm queda «Crítica» con mínimo −25.
    // Sin recargar: los fixtures viven en la página.
    await navegar(page, '/servicios/1?pestana=equipo')
    const senal = page.locator('[data-prueba="equipo-senal"]')
    await expect(senal.locator('[data-nivel="rx_onu"]')).toContainText('Crítica')
    await senal.locator('[data-prueba="equipo-senal-ayuda"]').click()
    await expect(page.locator('[data-prueba="equipo-senal-limites"]')).toContainText('Personalizado (de la empresa)')
    await page.locator('[data-prueba="equipo-senal-cambiar-limites"]').click()
    await expect(page).toHaveURL(/limites-senal\?tecnologia=fibra/)

    await page.locator('[data-prueba="limites-restablecer"]').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Restablecer' }).click()
    await expect(limites).toHaveAttribute('data-perfil', 'clase_b_plus')
    await expect(rxOnu).toContainText('−27 dBm')

    await limites.locator('[data-prueba="limites-pestanas"]').getByRole('tab', { name: 'Antenas' }).click()
    await expect(limites).toHaveAttribute('data-tecnologia', 'inalambrico')
    await expect(limites).toContainText('Las antenas todavía no tienen lectura.')
    await expect(limites.locator('[data-nivel="rssi"]')).toContainText('bien desde −65 dBm')

    // Servicio inalámbrico: niveles de la antena en «—» con el aviso, sin números.
    await page.goto('/servicios/7?pestana=equipo')
    const antena = page.locator('[data-prueba="equipo-antena"] [data-prueba="equipo-senal"]')
    await expect(antena).toHaveAttribute('data-tecnologia', 'inalambrico')
    await expect(antena.locator('[data-prueba="equipo-senal-aviso"]')).toContainText('Sin fuente de lectura para esta antena')
    for (const nivel of ['rssi', 'snr', 'ccq', 'ruido']) {
        await expect(antena.locator(`[data-nivel="${nivel}"]`)).toContainText('—')
    }
    await capturar(page, 'equipo-antena')
})

test('Equipos del cliente: antena y router con la clave oculta, «Ver» 30 s auditado, cambiar clave y editar; fibra con ONU y router propio; antena de la torre', async ({ page }) => {
    await page.goto('/servicios/7?pestana=equipo')
    const seccion = page.locator('[data-prueba="equipos-cliente"]')
    const antena = seccion.locator('[data-equipo="antena_cliente"]')
    await expect(antena).toContainText('Antena del cliente', { timeout: 30_000 })
    await expect(antena).toContainText('Ubiquiti LiteBeam 5AC Gen2')
    await expect(antena).toContainText('192.168.1.20')
    await expect(antena).not.toContainText('Lv9#kq2Tz')
    await expect(seccion.locator('[data-equipo="router_cliente"]')).toContainText('Router del cliente')

    await antena.locator('[data-prueba="clave-ver"]').click()
    await expect(antena.locator('[data-prueba="clave-valor"]')).toHaveText('Lv9#kq2Tz')
    await expect(antena).toContainText(/Se oculta en \d+ s/)
    await expect(page.getByText('Quedó registrado en la bitácora').first()).toBeVisible()
    await capturar(page, 'equipos-cliente-clave')

    // Cambiar la clave del router: diálogo de 2 campos.
    const router = seccion.locator('[data-equipo="router_cliente"]')
    await router.locator('[data-prueba="clave-cambiar"]').click()
    const form = page.locator('[data-prueba="form-clave-equipo"]')
    await form.locator('[data-prueba="clave-equipo-clave"]').fill('nueva-clave-2026')
    await page.locator('[data-prueba="clave-equipo-guardar"]').click()
    await expect(form).toBeHidden()
    await expect(page.getByText('Clave anotada', { exact: true }).first()).toBeVisible()

    // Editar en panel lateral.
    await antena.locator('[data-prueba="equipo-cliente-editar"]').click()
    const lateral = page.locator('[data-prueba="form-equipo-cliente"]')
    await lateral.locator('[data-prueba="equipo-cliente-ip"]').fill('192.168.1.21')
    await page.locator('[data-prueba="equipo-cliente-guardar"]').click()
    await expect(lateral).toBeHidden()
    await expect(antena).toContainText('192.168.1.21')

    // Fibra: la ONU en comodato y el router propio sin clave anotada.
    await navegar(page, '/servicios/1?pestana=equipo')
    const fibra = page.locator('[data-prueba="equipos-cliente"]')
    await expect(fibra.locator('[data-equipo="onu"]')).toContainText('ONU')
    await expect(fibra.locator('[data-equipo="router_cliente"]')).toContainText('Router propio del cliente')
    await expect(fibra.locator('[data-equipo="router_cliente"]')).toContainText('Sin clave anotada')

    // La antena de la torre: el mismo patrón en su detalle.
    await navegar(page, '/red/acceso')
    const lista = page.locator(escritorio() ? '[data-prueba="tabla-puntos"]' : '[data-prueba="lista-puntos-movil"]')
    await lista.locator('[data-punto="101"]').first().click()
    const clave = page.locator('[data-prueba="detalle-punto"] [data-prueba="detalle-clave"]')
    await clave.locator('[data-prueba="clave-ver"]').click()
    await expect(clave.locator('[data-prueba="clave-valor"]')).toHaveText('Torre#Norte5G')
})
