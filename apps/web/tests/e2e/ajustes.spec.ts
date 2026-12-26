import { expect, test, type Page } from '@playwright/test'
import { abrirAjustes, entrar, irAjuste } from './ayudas'
import { SECCIONES_CONFIGURACION } from '../../app/utils/configuracionSecciones'

/**
 * Ajustes (plan del menú y Ajustes, lotes 2 y 3; respuestas del PM del 26 nov 2026; tableros
 * AjustesEscritorio y AjustesMovil). La página de tarjetas con su buscador, los 8 grupos del admin,
 * buscar «correo» y abrir con Enter, pasar de un ajuste a otro con un clic, un rol con pocos permisos
 * sin grupos vacíos y, en el teléfono, lista → ajuste → «‹ Ajustes» con el pie fijo sin tapar campos.
 */
const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024

function buscador(page: Page) {
    return page.locator('input[data-prueba="buscar-ajuste"], [data-prueba="buscar-ajuste"] input').first()
}

test('el admin ve los 8 grupos, busca «correo» y abre el primero con Enter', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await abrirAjustes(page)
    await expect(page.getByRole('heading', { name: 'Ajustes', level: 1 })).toBeVisible()
    const indice = page.locator('[data-prueba="indice-ajustes"]')
    await expect(indice.locator('[data-grupo-ajustes]')).toHaveCount(8)
    for (const grupo of ['Empresa y fiscal', 'Facturación y cobro', 'Clientes y portal', 'Red y equipos', 'Comunicación e integraciones', 'Usuarios y seguridad', 'Apariencia y reportes', 'Sistema']) {
        await expect(indice.getByRole('heading', { name: grupo })).toHaveCount(1)
    }
    await expect(page.getByText('Configuración', { exact: true })).toHaveCount(0)

    await buscador(page).fill('correo')
    await expect(indice.locator('[data-prueba="resultados-ajustes"]')).toContainText('3 resultados')
    // Avisos (PM, 13 dic 2026): junta «Canales de aviso» y «Plantillas de avisos».
    await expect(indice.locator('[data-activo="true"]')).toContainText('Avisos')
    await buscador(page).press('Enter')
    await expect(page).toHaveURL(/\/configuracion\/avisos$/)
    await expect(page.getByRole('heading', { name: 'Avisos', level: 1 })).toBeVisible()
})

test('de un ajuste a otro con un clic, con la lista a la izquierda o «‹ Ajustes» en el teléfono', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    // PlanEmpresaConfig (PM, 30 nov 2026): las secciones de cada empresa se abren desde «Empresas».
    await irAjuste(page, 'Empresas', /\/configuracion\/empresas\/resumen$/)
    await page.locator('[data-seccion="datos_marca"] button').click()
    await expect(page).toHaveURL(/\/configuracion\/empresas$/)
    await expect(page.getByRole('heading', { name: 'Datos de la empresa', level: 1 })).toBeVisible()
    if (esTelefono(page)) {
        await expect(page.locator('[data-prueba="navegacion-ajustes"]')).toBeHidden()
        await expect(page.locator('[data-prueba="grupo-ajuste"]')).toHaveText('Empresa y fiscal')
        // Sin pie fijo: «Descartar / Guardar» van en la isla dinámica solo con cambios (PM, 3 dic 2026).
        // La tarjeta se puede llevar por encima de la navegación de abajo.
        await expect(page.locator('[data-prueba="pie-configuracion"]')).toHaveCount(0)
        const navegacion = await page.locator('[data-prueba="isla-movil"]').boundingBox()
        await expect.poll(async () => {
            await page.locator('.panel-cuerpo').first().evaluate((cuerpo) => {
                cuerpo.scrollTop = cuerpo.scrollHeight
            })
            const tarjeta = await page.locator('[data-prueba="tarjeta-configuracion"]').boundingBox()
            return tarjeta!.y + tarjeta!.height
        }).toBeLessThanOrEqual(navegacion!.y + 1)
        await page.locator('[data-prueba="volver-ajustes"]').click()
        await expect(page).toHaveURL(/\/configuracion$/)
        await irAjuste(page, 'Plantillas de facturación', /\/plantillas$/)
    }
    else {
        const lateral = page.locator('[data-prueba="navegacion-ajustes"]')
        // Una sección de la empresa resalta «Empresas» en la lista.
        await expect(lateral.locator('[aria-current="page"]')).toContainText('Empresas')
        await expect(page.locator('[data-prueba="migas"]')).toContainText('Empresa y fiscal')
        await lateral.getByRole('link', { name: /Plantillas de facturación/ }).click()
        await expect(page).toHaveURL(/\/plantillas$/)
        // El buscador de la lista sigue encontrando las secciones de la empresa.
        await buscador(page).fill('regimen')
        await buscador(page).press('Enter')
        await expect(page).toHaveURL(/\/configuracion\/fiscal$/)
    }
})

test('el cajero ve solo lo suyo: 3 grupos de 8, sin grupos vacíos', async ({ page }) => {
    await entrar(page, 'cajero@argos.test')
    await abrirAjustes(page)
    const indice = page.locator('[data-prueba="indice-ajustes"]')
    await expect(indice.locator('[data-grupo-ajustes]')).toHaveCount(3)
    // Con `cajas.ver` también ve Ajustes › Cajas y efectivo (B11), de solo lectura; Cuentas bancarias y Bancos
    // de origen son una sola entrada, «Bancos» (Ajustes agrupados, PM 13 dic 2026). Con el `zonas.ver` de su
    // rol base ve Clientes y portal › Zonas (tabla del diseño «Directorio de clientes», PM 26 dic 2026), de
    // solo lectura: sin `zonas.crear` ni `zonas.editar` no hay «Nueva zona» ni «Editar».
    await expect(indice.locator('[data-ajuste]')).toHaveCount(6)
    await expect(indice.locator('[data-ajuste="zonas"]')).toBeVisible()
    await expect(indice.getByRole('link', { name: 'Usuarios', exact: true })).toHaveCount(0)
    await buscador(page).fill('logo')
    await expect(page.locator('[data-prueba="ajustes-sin-resultados"]')).toContainText('Nada coincide con «logo»')
    await page.getByRole('button', { name: 'Borrar búsqueda' }).click()
    await expect(indice.locator('[data-grupo-ajustes]')).toHaveCount(3)
})

test('las pantallas de la lista de Ajustes mantienen la lista en escritorio y «‹ Ajustes» en el teléfono', async ({ page }) => {
    test.setTimeout(240_000)
    await entrar(page, 'admin@argos.test')
    // Las secciones de cada empresa no están en la lista: se abren desde «Empresas» (PlanEmpresaConfig).
    for (const pagina of SECCIONES_CONFIGURACION.flatMap(seccion => seccion.paginas).filter(p => !p.enEmpresa)) {
        // Por la SPA, como el usuario: la lista de la izquierda o, en el teléfono, «‹ Ajustes» y la lista.
        if (esTelefono(page) && (await page.locator('[data-prueba="volver-ajustes"]').isVisible())) {
            await page.locator('[data-prueba="volver-ajustes"]').click()
        }
        // Algunas pantallas eligen la primera fila al cargar (Roles: `?rol=1`): la consulta no cuenta.
        await irAjuste(page, pagina.etiqueta, new RegExp(`${pagina.ruta.replace(/[/-]/g, '\\$&')}(\\?.*)?$`))
        await expect(page.getByRole('heading', { name: pagina.etiqueta, level: 1 }), pagina.ruta).toBeVisible({ timeout: 20_000 })
        if (esTelefono(page)) {
            await expect(page.locator('[data-prueba="volver-ajustes"]'), pagina.ruta).toHaveText('Ajustes')
            await expect(page.locator('[data-prueba="navegacion-ajustes"]'), pagina.ruta).toBeHidden()
        }
        else {
            await expect(page.locator('[data-prueba="navegacion-ajustes"] [aria-current="page"]'), pagina.ruta).toContainText(pagina.etiqueta)
        }
        // Que la pantalla termine de cargar (y de elegir su fila) antes de pasar a la siguiente.
        await page.waitForLoadState('networkidle')
    }
})
