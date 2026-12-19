import { expect, test, type Locator, type Page } from '@playwright/test'
import { entrar, esperarGuardado, guardarEnIsla, ir, verDatosCliente } from './ayudas'

/**
 * Pedidos del PM del 16 dic en Clientes:
 * 1. «Dejar los filtros y búsqueda como fixed o sticky así la lista es la que estaría teniendo
 *    scroll» (patrón `Aud1216Listas`): encabezado, búsqueda, filtros y cabecera de columnas quietos;
 *    solo las filas se desplazan; en el teléfono los filtros se pliegan en «Filtros (n)»; «Ver 25 /
 *    50 / 100» recordado.
 * 2. «La ficha del cliente está desbordada»: con datos largos nada se sale ni queda cortado (franja,
 *    migas, vista rápida, Resumen y Datos), en escritorio y teléfono.
 */

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640

const NOMBRE_LARGO = 'Cooperativa Integral de Ahorro y Crédito Agrícola San Juan Bautista de Sacatepéquez, Responsabilidad Limitada'
const CORREO_LARGO = 'administracion.contabilidad.facturacion@cooperativasanjuanbautistasacatepequez.org.gt'
const DIRECCION_LARGA = 'Kilómetro 32.5 carretera Interamericana, aldea San Juan Bautista, entrada a la finca Los Encuentros, frente a la gasolinera, casa de dos niveles portón negro, Sacatepéquez'

async function sinScrollHorizontal(page: Page): Promise<void> {
    const anchos = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, visible: document.documentElement.clientWidth }))
    expect(anchos.scroll).toBeLessThanOrEqual(anchos.visible)
}

/** La caja de `hijo` queda dentro de la de `padre` (con 1 px de holgura por el redondeo). */
async function dentroDe(hijo: Locator, padre: Locator, nombre: string): Promise<void> {
    const h = (await hijo.boundingBox())!
    const p = (await padre.boundingBox())!
    expect(h.x, `${nombre}: borde izquierdo`).toBeGreaterThanOrEqual(p.x - 1)
    expect(h.x + h.width, `${nombre}: borde derecho`).toBeLessThanOrEqual(p.x + p.width + 1)
}

/** El texto de `elemento` cabe en su caja (nada cortado a la derecha sin «…»). */
async function sinRecorte(elemento: Locator, nombre: string): Promise<void> {
    const medidas = await elemento.evaluate(el => ({ contenido: el.scrollWidth, caja: el.clientWidth }))
    expect(medidas.contenido, nombre).toBeLessThanOrEqual(medidas.caja + 1)
}

test('lista: búsqueda, filtros y cabecera quietos; solo las filas se desplazan', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes')
    const filas = page.locator('[data-prueba="lista-fija-filas"]')
    await expect(filas.locator('tbody tr')).toHaveCount(29)
    const buscar = page.getByLabel(/Buscar clientes/)
    const cabecera = filas.locator('thead')
    const titulo = page.getByRole('heading', { level: 1, name: 'Clientes' })
    const antes = { buscar: (await buscar.boundingBox())!, cabecera: (await cabecera.boundingBox())!, titulo: (await titulo.boundingBox())! }

    // La tabla es quien desplaza: la rueda sobre las filas mueve sus filas, no la página.
    const desplazable = filas.locator('> div').first()
    await expect.poll(() => desplazable.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
    const caja = (await desplazable.boundingBox())!
    await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height - 60)
    await page.mouse.wheel(0, 1200)
    await expect.poll(() => desplazable.evaluate(el => el.scrollTop)).toBeGreaterThan(0)

    await expect(buscar).toBeInViewport()
    await expect(cabecera).toBeInViewport()
    expect((await buscar.boundingBox())!.y).toBeCloseTo(antes.buscar.y, 0)
    expect((await cabecera.boundingBox())!.y).toBeCloseTo(antes.cabecera.y, 0)
    expect((await titulo.boundingBox())!.y).toBeCloseTo(antes.titulo.y, 0)
    // La paginación queda fija al pie, a la vista.
    await expect(page.locator('[data-prueba="ver-limite"]')).toBeInViewport()
    await sinScrollHorizontal(page)
})

test('lista: «Ver 25 / 50 / 100» pide otra página y queda recordado', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes')
    const filas = page.locator('[data-prueba="lista-fija-filas"] tbody tr')
    await expect(filas).toHaveCount(29)
    const ver = page.locator('[data-prueba="ver-limite"]')
    await expect(ver.getByRole('button', { name: 'Ver 50 por página' })).toHaveAttribute('aria-pressed', 'true')

    await ver.getByRole('button', { name: 'Ver 25 por página' }).click()
    await expect(filas).toHaveCount(25)
    await expect(page.locator('[data-prueba="paginacion-texto"]')).toContainText('hay más')
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(filas).toHaveCount(4)

    // Recordado para este usuario y esta lista.
    await page.reload()
    await expect(page.locator('[data-prueba="ver-limite"]').getByRole('button', { name: 'Ver 25 por página' })).toHaveAttribute('aria-pressed', 'true')
    await expect(filas).toHaveCount(25)
})

test('teléfono: la búsqueda queda a la vista y «Filtros (n)» abre la hoja de criterios', async ({ page }) => {
    test.skip(!esTelefono(page), 'Solo en el teléfono')
    await entrar(page, 'admin@argos.test')
    await page.goto('/clientes')
    await expect(page.locator('[data-prueba="lista-fija-filas"] tbody tr')).toHaveCount(29)
    const boton = page.locator('[data-prueba="filtros-telefono"]')
    await expect(boton).toHaveText('Filtros')
    // Las pestañas de escritorio no se ven: van dentro de la hoja (tablero `Busqueda1216Movil`).
    await expect(page.locator('[data-prueba="pestanas-clientes"]')).toBeHidden()

    await boton.click()
    const hoja = page.getByRole('dialog', { name: 'Búsqueda avanzada' })
    await hoja.getByRole('radiogroup', { name: 'Facturas vencidas' }).getByRole('radio', { name: 'Con deuda' }).click()
    await hoja.locator('[data-prueba="avanzada-ver"]').click()
    await expect(hoja).toBeHidden()
    await expect(page).toHaveURL(/deuda=1/)
    await expect(boton).toHaveText('Filtros (1)')
    await expect(page.getByLabel(/Buscar clientes/)).toBeInViewport()
    await sinScrollHorizontal(page)
})

test('ficha y vista rápida con datos largos: nada se desborda', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    // Comercial El Progreso (3): dos servicios, saldo y facturas.
    await page.goto('/clientes/3/editar')
    await page.getByLabel('Nombre', { exact: true }).first().fill(NOMBRE_LARGO)
    await page.getByLabel('Correo').first().fill(CORREO_LARGO)
    await page.getByLabel('Dirección', { exact: true }).first().fill(DIRECCION_LARGA)
    await guardarEnIsla(page)
    await esperarGuardado(page)

    // Lista: el nombre largo ocupa dos líneas y no ensancha la tabla.
    await ir(page, 'Clientes', /\/clientes$/)
    await page.getByLabel(/Buscar clientes/).fill('Cooperativa')
    const filas = page.locator('[data-prueba="lista-fija-filas"]')
    const fila = filas.locator('tbody tr', { hasText: 'Cooperativa Integral' })
    await expect(filas.locator('tbody tr')).toHaveCount(1)
    await expect(fila).toBeVisible()
    const desplazable = filas.locator('> div').first()
    await sinRecorte(desplazable, 'tabla sin scroll horizontal')

    // Vista rápida: el nombre en dos líneas dentro de la tarjeta.
    await fila.locator('td:visible').last().click({ position: { x: 4, y: 4 } })
    const vista = page.getByRole('dialog', { name: /Cooperativa Integral/ })
    // Espera a que termine de entrar (se desliza desde la derecha).
    await expect(vista).toBeInViewport({ ratio: 1 })
    await dentroDe(vista.getByText(NOMBRE_LARGO), vista, 'nombre en la vista rápida')
    await expect(vista.locator('[data-prueba="vista-saldo"]')).toBeVisible()
    await sinScrollHorizontal(page)
    await page.keyboard.press('Escape')
    await expect(vista).toBeHidden()

    // Ficha: la franja no corta los contadores ni manda las acciones abajo de ellos.
    await filas.getByRole('link', { name: NOMBRE_LARGO, exact: true }).click()
    await expect(page).toHaveURL(/\/clientes\/3$/)
    const franja = page.locator('[data-prueba="franja-cliente"]')
    await expect(franja.getByRole('heading', { level: 1 })).toHaveText(NOMBRE_LARGO)
    const contadores = franja.locator('[data-prueba="contadores-cliente"] > div:visible')
    await expect(contadores.first()).toBeVisible()
    for (const contador of await contadores.all()) {
        await dentroDe(contador, franja, 'contador dentro de la franja')
        await sinRecorte(contador, `contador «${await contador.innerText()}» sin cortar`)
    }
    if (!esTelefono(page)) {
        await expect(franja.locator('[data-prueba="franja-saldo"]')).toHaveText('Q 1,350.00')
        const nombre = (await franja.getByRole('heading', { level: 1 }).boundingBox())!
        const cobrar = (await franja.locator('[data-prueba="franja-cobrar"]').boundingBox())!
        expect(Math.abs((cobrar.y + cobrar.height / 2) - (nombre.y + nombre.height / 2))).toBeLessThan(40)
        // Migas: el nombre largo se corta con «…» dentro del ancho.
        await sinRecorte(page.locator('[data-prueba="migas"] ol'), 'migas')
    }
    // Resumen: las tarjetas de Servicios y Actividad no se salen de su tarjeta.
    const resumen = page.locator('[data-prueba="cliente-resumen"]')
    await expect(resumen.getByText('comercial.el3-b')).toBeVisible()
    for (const seccion of await resumen.locator('section').all()) {
        await dentroDe(seccion, resumen, 'sección del Resumen')
    }
    await sinScrollHorizontal(page)

    // Datos: correo y dirección largos se parten dentro de su columna.
    await verDatosCliente(page)
    const datos = page.locator('[data-prueba="datos-cliente"]')
    await expect(datos).toBeVisible()
    for (const dato of await datos.locator('dd').all()) {
        await dentroDe(dato, datos, 'dato del cliente')
    }
    await sinScrollHorizontal(page)
})
