import { expect, test, type Locator, type Page } from '@playwright/test'
import { entrar, ir, isla, llenarFecha } from './ayudas'

/**
 * Marco del teléfono (tablero MarcoMovil): la acción principal de cada pantalla va en la isla fija
 * justo encima de la isla de navegación, con su texto, y el contenido se puede desplazar hasta el
 * final sin que nada quede debajo de las islas. En escritorio la acción va en el encabezado. Se
 * revisa una lista (Servicios), una ficha (perfil de QoS) y un formulario de Configuración (empresa,
 * con «Descartar / Guardar»), más el campo de fecha en dd/mm/aaaa.
 */

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024

/** La caja de un elemento visible (falla con su nombre si no la tiene). */
async function caja(elemento: Locator) {
    const rect = await elemento.boundingBox()
    expect(rect, 'el elemento debe estar en pantalla').not.toBeNull()
    return rect!
}

/** En el teléfono, la barra queda entera encima de la isla de navegación, sin tocarla. */
async function encimaDeLaIsla(page: Page, barra: Locator): Promise<void> {
    const isla = await caja(page.locator('[data-prueba="isla-movil"]'))
    const rect = await caja(barra)
    expect(rect.y + rect.height).toBeLessThanOrEqual(isla.y)
    expect(rect.y).toBeGreaterThan(page.viewportSize()!.height / 2)
}

/** Desplaza el cuerpo de la página hasta el final. */
async function alFinal(page: Page): Promise<void> {
    await page.locator('.panel-cuerpo').first().evaluate((cuerpo) => {
        cuerpo.scrollTop = cuerpo.scrollHeight
    })
}

test('lista: «Nuevo servicio» con su texto, en la isla fija del teléfono o en el encabezado', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Servicios', /\/servicios$/)
    const principal = page.locator('[data-prueba="accion-principal"]')
    const boton = principal.getByRole('link', { name: 'Nuevo servicio' })
    await expect(boton).toBeVisible()
    await expect(boton).toContainText('Nuevo servicio')
    if (esTelefono(page)) {
        await encimaDeLaIsla(page, principal)
        // La última fila de la lista se puede llevar por encima de la barra. Llegar al fondo puede
        // cargar más filas (la lista crece): se baja de nuevo en cada intento hasta que quede encima.
        const ultima = page.locator('.panel-cuerpo').first().locator(':scope > *').last()
        const rectBarra = await caja(principal)
        await expect.poll(async () => {
            await alFinal(page)
            const rectUltima = await caja(ultima)
            return rectUltima.y + rectUltima.height
        }).toBeLessThanOrEqual(rectBarra.y + 1)
    }
    else {
        const encabezado = await caja(page.locator('[data-prueba="encabezado-pagina"], [data-prueba="encabezado-ficha"]').first())
        const rect = await caja(boton)
        expect(rect.y).toBeLessThan(encabezado.y + encabezado.height)
    }
    await boton.click()
    await expect(page).toHaveURL(/\/servicios\/nuevo$/)
})

test('ficha: «Copiar perfil» de QoS es la acción principal y abre su ventana', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Prioridad (QoS)', /\/red\/qos$/)
    // La lista también lleva su acción principal con texto.
    await expect(page.locator('[data-prueba="accion-principal"]').getByRole('button', { name: 'Nuevo perfil' })).toBeVisible()
    await page.locator('[data-prueba="perfil-qos-1"]').click()
    await expect(page).toHaveURL(/\/red\/qos\/1$/)
    const principal = page.locator('[data-prueba="accion-principal"]')
    const copiar = principal.getByRole('button', { name: 'Copiar perfil' })
    await expect(copiar).toBeVisible()
    if (esTelefono(page)) {
        await encimaDeLaIsla(page, principal)
    }
    await copiar.click()
    await expect(page.getByRole('dialog')).toBeVisible()
})

test('formulario de Ajustes: «Descartar / Guardar» en la isla dinámica y el último campo alcanzable', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/configuracion/empresa')
    const campos = page.locator('[data-prueba="tarjeta-configuracion"] :is(input, textarea)')
    await expect(campos.first()).toBeVisible()
    // Sin cambios no hay isla ni pie con botones (PM, 3 dic 2026).
    await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
    await expect(page.locator('[data-prueba="pie-configuracion"]')).toHaveCount(0)
    const original = await campos.first().inputValue()
    await campos.first().fill(`${original} Centro`)
    const laIsla = isla(page)
    await expect(laIsla).toHaveAttribute('data-estado', 'cambios')
    await expect(laIsla).toContainText('1 cambio sin guardar')
    if (esTelefono(page)) {
        await encimaDeLaIsla(page, laIsla)
    }
    // El último campo se puede llevar por encima de la isla.
    await alFinal(page)
    const ultimo = campos.last()
    await ultimo.scrollIntoViewIfNeeded()
    expect((await caja(ultimo)).y + (await caja(ultimo)).height).toBeLessThanOrEqual((await caja(laIsla)).y)
    await laIsla.locator('[data-prueba="isla-descartar"]').click()
    await expect(campos.first()).toHaveValue(original)
    await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
})

test('campo de fecha en dd/mm/aaaa: barras solas, y el calendario escribe la fecha', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Bloqueos del libro', /\/libro\/bloqueos/)
    await page.locator('[data-prueba="bloqueos-empresa"]').first().locator('[data-prueba="abrir-bloquear"]').click()
    const ventana = page.getByRole('dialog', { name: 'Bloquear el libro' })
    const fecha = ventana.locator('input[data-prueba="bloqueo-hasta"]')
    await expect(fecha).toHaveAttribute('placeholder', 'dd/mm/aaaa')
    // Solo números: las barras se ponen solas.
    await fecha.pressSequentially('31082026')
    await expect(fecha).toHaveValue('31/08/2026')
    await llenarFecha(fecha, '2026-07-31')
    // El calendario abre en el mes escrito y al elegir un día lo escribe en dd/mm/aaaa.
    await ventana.locator('[data-prueba="campo-fecha-calendario"]').click()
    const dia = page.getByRole('button', { name: /15 de julio de 2026/ })
    await expect(dia).toBeVisible()
    await dia.click()
    await expect(fecha).toHaveValue('15/07/2026')
})

test.describe('cuenta en el teléfono: panel desde abajo (tablero PerfilDrawer)', () => {
    test.skip(({ isMobile }) => !isMobile, 'En la computadora la cuenta es el menú desplegable del círculo')

    test('desde el círculo: empresa, tema y Esc lo cierra', async ({ page }) => {
        await entrar(page, 'admin@argos.test')
        await page.locator('[data-prueba="menu-usuario"]').click()
        const panel = page.getByRole('dialog', { name: 'Tu cuenta' })
        await expect(panel).toBeVisible()
        // Arriba la empresa activa con su NIT; el tema a la vista; filas de 48 px o más.
        await expect(panel.locator('[data-prueba="cuenta-empresas"]')).toContainText('NIT 1234567-8')
        for (const fila of ['cuenta-mi-cuenta', 'cuenta-que-cambio', 'cuenta-cerrar-sesion']) {
            expect((await panel.locator(`[data-prueba="${fila}"]`).boundingBox())!.height).toBeGreaterThanOrEqual(48)
        }
        // El panel termina en el borde de abajo, a la altura del pulgar (se espera a que termine de subir:
        // con la máquina cargada, la caja se medía a mitad de la animación).
        await expect.poll(async () => {
            const caja = (await panel.boundingBox())!
            return Math.abs(caja.y + caja.height - page.viewportSize()!.height)
        }).toBeLessThanOrEqual(1)

        await panel.locator('[data-tema="dark"]').click()
        await expect(page.locator('html')).toHaveClass(/dark/)
        await panel.locator('[data-tema="light"]').click()
        await expect(page.locator('html')).not.toHaveClass(/dark/)

        await panel.locator('[data-prueba="cuenta-empresas"]').getByRole('radio', { name: /Fibra del Sur/ }).click()
        await expect(panel).toBeHidden()
        await expect(page.getByRole('listitem').getByText('Empresa activa: Fibra del Sur')).toBeVisible()
        await expect(page.locator('[data-prueba="empresa-activa"]').first()).toContainText('Fibra del Sur')

        await page.locator('[data-prueba="menu-usuario"]').click()
        await expect(panel).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(panel).toBeHidden()
    })

    test('desde la fila de la cuenta arriba de «Más»: primero se cierra «Más»', async ({ page }) => {
        await entrar(page, 'admin@argos.test')
        await page.locator('[data-prueba="isla-mas"]').click()
        const fila = page.getByRole('dialog').locator('[data-prueba="mas-cuenta"]')
        await expect(fila).toContainText('Ana Administradora')
        // «Ayuda» ya no va suelta en «Más»: vive en el panel de la cuenta.
        await expect(page.getByRole('dialog').getByRole('button', { name: 'Ayuda de esta pantalla' })).toHaveCount(0)
        await fila.click()
        const panel = page.getByRole('dialog', { name: 'Tu cuenta' })
        await expect(panel).toBeVisible()
        // Nunca dos paneles a la vez.
        await expect(page.getByRole('dialog')).toHaveCount(1)
        await expect(panel.locator('[data-prueba="cuenta-ayuda"]')).toBeVisible()
        await panel.locator('[data-prueba="cuenta-ayuda"]').click()
        await expect(panel).toBeHidden()
        await expect(page.locator('[data-prueba="ayuda-resumen"]')).toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(1)
    })
})

/**
 * Navegación del teléfono (PM, 3 dic 2026): una cápsula centrada que se compacta al bajar por el
 * contenido y vuelve a crecer al subir. En escritorio no hay isla de accesos: el encabezado agrupa
 * sus botones en dos cápsulas.
 */
test('navegación del teléfono que se compacta y encabezado en dos cápsulas en escritorio', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await ir(page, 'Servicios', /\/servicios$/)
    if (!esTelefono(page)) {
        await expect(page.locator('[data-prueba="isla-movil"]')).toBeHidden()
        const haces = page.locator('[data-prueba="capsula-haces"]')
        await expect(haces.locator('[data-prueba="buscar"]')).toBeVisible()
        await expect(haces.locator('[data-acceso="clientes"]')).toBeVisible()
        await expect(haces.locator('[data-prueba="mas-accesos"]')).toBeVisible()
        const vigilas = page.locator('[data-prueba="capsula-vigilas"]')
        await expect(vigilas.locator('[data-prueba="acceso-caja"]')).toBeVisible()
        await expect(vigilas.locator('[data-prueba="menu-usuario"]')).toBeVisible()
        // Sin nada pendiente, no hay isla dinámica.
        await expect(page.locator('[data-prueba="isla-dinamica"]')).toHaveCount(0)
        return
    }
    const nav = page.locator('[data-prueba="isla-movil"]')
    await expect(nav).toHaveAttribute('data-compacta', 'no')
    const cuerpo = page.locator('.panel-cuerpo').first()
    const expandida = await caja(nav)
    expect(Math.abs(expandida.x + expandida.width / 2 - page.viewportSize()!.width / 2)).toBeLessThanOrEqual(2)
    const desplazar = (delta: number) => cuerpo.evaluate(async (elemento, paso) => {
        for (let i = 0; i < 6; i++) {
            elemento.scrollTop += paso / 6
            await new Promise(listo => setTimeout(listo, 40))
        }
    }, delta)
    await desplazar(300)
    await expect(nav).toHaveAttribute('data-compacta', 'si')
    await expect.poll(async () => (await caja(nav)).width).toBeLessThan(expandida.width)
    await expect(nav.locator('[data-acceso]').first()).toHaveAttribute('aria-label', /.+/)
    await desplazar(-60)
    await expect(nav).toHaveAttribute('data-compacta', 'no')
})
