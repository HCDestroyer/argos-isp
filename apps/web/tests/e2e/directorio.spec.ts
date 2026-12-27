import { expect, test, type Page } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * Directorio de clientes (tableros `Dir*`, aprobados por el PM el 26 dic 2026), en modo fixtures, a
 * 1280 y 390 px, claro y oscuro: el buscador (solo al pulsar, un «Buscando…», agrupado por servidor,
 * vista rápida) y las tres pestañas de Ajustes › Directorio de clientes. Las capturas quedan en
 * `test-results/capturas-directorio/` para compararlas con `.claude/diseno/capturas/directorio-1226/`.
 */
const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024

async function enAmbosTemas(page: Page, nombre: string): Promise<void> {
    const ancho = page.viewportSize()?.width ?? 1280
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(200)
        await page.screenshot({ path: `test-results/capturas-directorio/${nombre}-${ancho}-${tema === 'light' ? 'claro' : 'oscuro'}.png` })
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

async function sinScrollHorizontal(page: Page): Promise<void> {
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(desborde).toBeLessThanOrEqual(1)
}

function botonBuscar(page: Page) {
    return page.locator(esTelefono(page) ? '[data-prueba="buscar-directorio-movil"]' : '[data-prueba="buscar-directorio"]')
}

test.beforeEach(async ({ page }) => {
    await entrar(page, 'admin@argos.test')
})

test('buscador: busca solo al pulsar, agrupa por servidor y abre la vista rápida', async ({ page }) => {
    await page.goto('/directorio')
    await expect(page.locator('[data-prueba="inicio-directorio"]')).toContainText('Busca en Norte, Sur, Oriente y Altiplano a la vez')
    await expect(page.locator('[data-prueba="nunca-nit"]')).toContainText('Nunca por NIT ni DPI')
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'buscador-inicio')

    const campo = page.locator('[data-prueba="texto-directorio"] input, input[data-prueba="texto-directorio"]').first()
    await campo.pressSequentially('juan pérez', { delay: 20 })
    await page.waitForTimeout(400)
    // Mientras escribe no busca: la pantalla sigue en su estado inicial.
    await expect(page.locator('[data-prueba="inicio-directorio"]')).toBeVisible()
    await expect(page.locator('[data-prueba="resumen-busqueda"]')).toHaveCount(0)

    await campo.press('Enter')
    const resumen = page.locator('[data-prueba="resumen-busqueda"]')
    await expect(resumen).toContainText('Faltan servidores: Oriente y Altiplano.')
    // El texto buscado nunca va en la URL.
    expect(page.url()).not.toContain('juan')
    await expect(page.locator('[data-grupo="Norte"]')).toContainText('2 resultados')
    await expect(page.locator('[data-prueba="rotulo-grupo"]').first()).toContainText('Mismo cliente en otra empresa')
    await expect(page.getByText('Oriente no respondió a tiempo (más de 2 segundos).')).toBeVisible()
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'buscador-parcial')

    await page.locator('[data-fila="Juan Pérez López"]').first().click()
    const vista = page.locator('[data-prueba="vista-rapida-directorio"]')
    await expect(vista.locator('[data-prueba="ficha-basica"]')).toContainText('+502 5512-3344')
    await expect(vista.locator('[data-prueba="sin-saldos"]')).toContainText('Sin saldos ni documentos')
    await expect(vista.locator('[data-prueba="abrir-ficha"]')).toBeVisible()
    if (esTelefono(page)) {
        // A pantalla completa: la lista se oculta.
        await expect(page.locator('[data-prueba="buscador-directorio"]')).toBeHidden()
    }
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'buscador-vista-rapida')
    await vista.getByRole('tab', { name: 'Servicios' }).click()
    await expect(vista.locator('[data-prueba="ficha-servicios"]')).toContainText('S-001203 · Hogar 20 Mbps')
    await enAmbosTemas(page, 'buscador-servicios')
})

test('buscador: «Reintentar los que faltan» y el botón apagado mientras busca', async ({ page }) => {
    await page.goto('/directorio')
    const campo = page.locator('[data-prueba="texto-directorio"] input, input[data-prueba="texto-directorio"]').first()
    await campo.fill('pé')
    await expect(botonBuscar(page)).toBeDisabled()
    await campo.fill('pérez')
    await botonBuscar(page).click()
    await expect(page.locator('[data-prueba="resumen-busqueda"]')).toContainText('Faltan servidores')
    await page.getByRole('button', { name: 'Reintentar los que faltan' }).click()
    await expect(page.locator('[data-fila="Juana Pérez Morales"]')).toBeVisible()
    await expect(page.locator('[data-prueba="resumen-busqueda"]')).toContainText('Altiplano')
})

test('Ctrl K ofrece «Buscar en todos los servidores»', async ({ page }) => {
    test.skip(esTelefono(page), 'Ctrl K es del escritorio')
    await page.goto('/')
    const paleta = page.getByRole('dialog').getByPlaceholder('Ir a una sección…')
    await expect(async () => {
        await page.keyboard.press('Control+k')
        await expect(paleta).toBeVisible({ timeout: 1000 })
    }).toPass()
    await paleta.fill('ferretería')
    await page.getByText('Buscar «ferretería» en todos los servidores').click()
    await expect(page).toHaveURL(/\/directorio$/)
    await expect(page.locator('[data-fila="Ferretería Juan Pérez"]')).toBeVisible()
})

test('Ajustes › Directorio: Servidores con sus estados, conectar con error y la baja con resumen', async ({ page }) => {
    await page.goto('/configuracion/directorio/servidores')
    await expect(page).toHaveURL(/\/configuracion\/directorio\?pestana=servidores$/)
    await expect(page.locator('[data-prueba="estado-directorio"]')).toContainText('Disponible para Iris')
    await expect(page.locator('[data-servidor="Occidente"]')).toContainText('Identificador cambiado')
    await expect(page.locator('[data-servidor="Oriente"] [data-prueba="conviene-actualizar"]')).toBeVisible()
    await expect(page.locator('[data-servidor="Oriente"] [data-prueba="contacto-servidor"]')).toHaveText('Último contacto hace 3 h')
    await expect(page.locator('[data-servidor="Altiplano"] [data-prueba="estado-servidor"]')).toContainText(/En pausa hasta \d{2}:\d{2}/)
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'servidores')

    await page.locator(esTelefono(page) ? '[data-prueba="conectar-servidor-movil"]' : '[data-prueba="conectar-servidor"]').click()
    await page.locator('[data-prueba="enlace-conexion"] input, input[data-prueba="enlace-conexion"]').first().fill('https://sur.ejemplo.gt/conectar#vencido1')
    await page.locator('[data-prueba="confirmar-conectar"]').click()
    await expect(page.locator('[data-prueba="error-conectar"]')).toContainText('El enlace ya no sirve.')
    await enAmbosTemas(page, 'servidores-conectar-error')
    await page.locator('[data-prueba="enlace-conexion"] input, input[data-prueba="enlace-conexion"]').first().fill('https://valle.ejemplo.gt/conectar#dk_nuevo')
    await page.locator('[data-prueba="confirmar-conectar"]').click()
    // El canje no es una consulta: sin intentos sigue «Sin probar» hasta «Probar» (o la primera búsqueda).
    await expect(page.locator('[data-servidor="Valle"] [data-prueba="estado-servidor"]')).toContainText('Sin probar')
    if (esTelefono(page)) {
        await page.locator('[data-servidor="Valle"] [data-prueba="menu-servidor"]').click()
        await page.getByRole('menuitem', { name: 'Probar ahora' }).click()
    }
    else {
        await page.locator('[data-servidor="Valle"] [data-prueba="probar-servidor"]').click()
    }
    await expect(page.locator('[data-servidor="Valle"] [data-prueba="estado-servidor"]')).toContainText('Responde')
    await expect(page.locator('[data-servidor="Valle"]')).toContainText('Respondió hace menos de un minuto.')

    await page.locator('[data-servidor="Costa"] [data-prueba="menu-servidor"]').click()
    await page.getByRole('menuitem', { name: 'Dar de baja' }).click()
    await expect(page.getByRole('dialog')).toContainText('¿Dar de baja Costa?')
    await enAmbosTemas(page, 'servidores-baja')
    await page.getByRole('dialog').getByRole('button', { name: 'Dar de baja' }).click()
    await expect(page.locator('[data-servidor="Costa"]')).toHaveCount(0)
})

test('Ajustes › Directorio: Quién puede buscar guarda con la isla', async ({ page }) => {
    await page.goto('/configuracion/directorio?pestana=alcances')
    await expect(page.locator('[data-prueba="regla-iris"]')).toContainText('Para buscar desde Iris, además')
    await page.locator('[data-rol="soporte"]').click()
    await expect(page.locator('[data-prueba="matriz-alcance"]')).toBeVisible()
    await expect(page.locator('[data-prueba="nota-excluir-iris"]')).toBeVisible()
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'alcance')
    await page.locator('[data-fila="Norte:Fibra del Sur"]').getByRole('tab', { name: 'Servicios' }).click()
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText(/Guardado · Soporte busca en/)).toBeVisible()
})

test('Ajustes › Directorio: Este servidor comparte genera el código una sola vez', async ({ page }) => {
    await page.goto('/configuracion/directorio?pestana=compartir')
    await expect(page.locator('[data-prueba="estado-compartir"]')).toContainText('Comparte')
    await expect(page.locator('[data-credencial="Prueba de laboratorio"]')).toContainText('Dada de baja allá')
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'compartir')
    await page.locator(esTelefono(page) ? '[data-prueba="generar-codigo-movil"]' : '[data-prueba="generar-codigo"]').click()
    await page.locator('[data-prueba="confirmar-generar"]').click()
    const codigo = page.locator('[data-prueba="codigo-una-vez"]')
    await expect(codigo.locator('[data-prueba="enlace-codigo"]')).toContainText('/conectar#dk_')
    await expect(codigo.locator('[data-prueba="vence-codigo"]')).toContainText('Vence a las')
    await enAmbosTemas(page, 'compartir-codigo')
    await page.locator('[data-prueba="ya-lo-copie"]').click()
    await expect(codigo).toHaveCount(0)
})

test('Zonas: municipio opcional y aviso de las que no lo tienen', async ({ page }) => {
    await page.goto('/configuracion/zonas')
    await expect(page.locator('[data-prueba="zonas-sin-municipio"]')).toContainText('2 zonas sin municipio.')
    await sinScrollHorizontal(page)
    await enAmbosTemas(page, 'zonas')
})
