import { expect, test, type Page } from '@playwright/test'
import { elegirClienteCobro, entrar, ir } from './ayudas'

/**
 * Errores de Cobrar que reportó el PM el 16 dic 2026, en 1280 y 390:
 * 1. el indicador de caja se desbordaba con nombres largos;
 * 2. cobraba sin pedir confirmación;
 * 3. no validaba lo recibido en efectivo;
 * 4. con «Recibo POS» apagado y recibido en 0 se quedaba cargando;
 * 5. un 409 decía solo «Conflicto», no se veía y se desbordaba.
 *
 * Los casos raros (409, 500, cobro lento) se simulan con los interruptores de `localStorage` de
 * los fixtures (`argos_fixtures_problemas`, `argos_fixtures_fallas`, `argos_fixtures_demoras`).
 */
const CAPTURAS = '/tmp/claude-0/s/519202288890/scratchpad/pm-cobro'
const CAJA_LARGA = 'Caja Central de Cobros · Mercado Norte de Chimaltenango, local 14'
const CAJERO_LARGO = 'Karla Margarita del Rosario Ruiz Hernández de Castañeda'

function telefono(page: Page): boolean {
    return (page.viewportSize()?.width ?? 1280) < 1024
}

async function guardar(page: Page, nombre: string): Promise<void> {
    await page.screenshot({ path: `${CAPTURAS}/despues-${nombre}-${telefono(page) ? '390' : '1280'}.png` })
}

async function fijarLocal(page: Page, clave: string, valor: unknown): Promise<void> {
    await page.evaluate(([c, v]) => {
        if (v === null) {
            localStorage.removeItem(c as string)
        }
        else {
            localStorage.setItem(c as string, JSON.stringify(v))
        }
    }, [clave, valor] as const)
}

async function sinDesbordePagina(page: Page): Promise<void> {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}

/** Un elemento no se sale de su caja (texto recortado o partido, nunca encima de otro). */
async function sinDesborde(page: Page, selector: string): Promise<void> {
    const desborde = await page.locator(selector).first().evaluate((elemento) => {
        const caja = elemento.getBoundingClientRect()
        return { derecha: caja.right - window.innerWidth, ancho: elemento.scrollWidth - elemento.clientWidth }
    })
    expect(desborde.derecha, selector).toBeLessThanOrEqual(0)
    expect(desborde.ancho, selector).toBeLessThanOrEqual(1)
}

async function abrirCobro(page: Page) {
    await entrar(page, 'cajero@argos.test')
    await fijarLocal(page, 'argos_fixtures_parche_cajas', Object.fromEntries([1, 2, 3, 4, 5, 6].map(id => [id, { nombre: CAJA_LARGA, turno_abierto_por_nombre: CAJERO_LARGO, cajero_nombre: CAJERO_LARGO }])))
    await ir(page, 'Cobrar', /\/cobro/)
    const cobrar = await elegirClienteCobro(page, 'Juan Carlos', /Juan Carlos Ramírez/)
    // Las facturas ya cargaron: «Exacto» toma el total.
    await expect(page.locator('[data-prueba="a-cobrar"]')).toHaveText('Q 300.00')
    return cobrar
}

test.afterEach(async ({ page }) => {
    await page.evaluate(() => {
        for (const clave of ['argos_fixtures_parche_cajas', 'argos_fixtures_problemas', 'argos_fixtures_fallas', 'argos_fixtures_demoras']) {
            localStorage.removeItem(clave)
        }
    }).catch(() => {})
})

test('indicador de caja: nombres largos recortados con globo, sin desborde', async ({ page }) => {
    await abrirCobro(page)
    if (telefono(page)) {
        const movil = page.locator('[data-prueba="indicador-caja-movil"]')
        await expect(movil).toBeVisible()
        await expect(movil).toHaveAttribute('title', new RegExp(CAJERO_LARGO))
        await sinDesborde(page, '[data-prueba="indicador-caja-movil"]')
    }
    else {
        const nombre = page.locator('[data-prueba="caja-cobro-nombre"]')
        await expect(nombre).toHaveText(CAJA_LARGA)
        await expect(page.locator('[data-prueba="caja-cobro-detalle"]')).toContainText(CAJERO_LARGO)
        await expect(page.locator('[data-prueba="caja-cobro"]')).toHaveAttribute('title', new RegExp(`${CAJA_LARGA} · ${CAJERO_LARGO}`))
        // Recortado con «…»: el texto completo es más ancho que su caja.
        expect(await nombre.evaluate(e => e.scrollWidth > e.clientWidth)).toBe(true)
        await sinDesborde(page, '[data-prueba="indicador-caja"]')
    }
    await sinDesbordePagina(page)
    await guardar(page, 'indicador-caja')
})

test('pide confirmación con el resumen; «Volver» no cobra', async ({ page }) => {
    const cobrar = await abrirCobro(page)
    await page.getByRole('button', { name: 'Q 500', exact: true }).click()
    await cobrar.click()
    const resumen = page.locator('[data-prueba="confirmacion-cobro"]')
    await expect(resumen).toBeVisible()
    await expect(page.locator('[data-prueba="confirmacion-cliente"]')).toContainText('Juan Carlos Ramírez')
    await expect(page.locator('[data-prueba="confirmacion-facturas"]')).toContainText('Septiembre 2026')
    await expect(page.locator('[data-prueba="confirmacion-metodo"]')).toHaveText('Efectivo')
    await expect(page.locator('[data-prueba="confirmacion-recibido"]')).toHaveText('Q 500.00')
    await expect(page.locator('[data-prueba="confirmacion-vuelto"]')).toHaveText('Q 200.00')
    await expect(page.locator('[data-prueba="confirmacion-total"]')).toHaveText('Q 300.00')
    // Enter confirma: el foco empieza en «Confirmar cobro».
    await expect(page.locator('[data-prueba="confirmar-cobro"]')).toBeFocused()
    await sinDesbordePagina(page)
    await guardar(page, 'confirmacion')

    await page.locator('[data-prueba="volver-cobro"]').click()
    await expect(resumen).toBeHidden()
    await expect(page.locator('[data-prueba="cobro-listo"]')).toHaveCount(0)

    await cobrar.click()
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-prueba="cobro-listo"]')).toContainText('¡Cobro listo!')
})

test('efectivo: sin recibido o con menos del total no deja cobrar y dice cuánto falta', async ({ page }) => {
    const cobrar = await abrirCobro(page)
    await expect(cobrar).toBeDisabled()
    await expect(page.locator('[data-prueba="guia-recibido"]')).toHaveText('Escribe cuánto te dio el cliente')
    const recibido = page.getByLabel('Recibido del cliente')
    await recibido.fill('275')
    await expect(page.locator('[data-prueba="error-recibido"]')).toHaveText('Falta Q 25.00')
    await expect(recibido).toHaveAttribute('aria-invalid', 'true')
    await expect(cobrar).toBeDisabled()
    await sinDesbordePagina(page)
    await guardar(page, 'recibido-insuficiente')
    await recibido.fill('300')
    await expect(page.locator('[data-prueba="cambio"]')).toHaveText('Cambio a entregar: Q 0.00')
    await expect(cobrar).toBeEnabled()
})

test('transferencia y depósito: la referencia es obligatoria', async ({ page }) => {
    const cobrar = await abrirCobro(page)
    await page.locator('[data-prueba="metodos-cobro"]').getByRole('tab', { name: /Depósito/ }).click()
    await expect(page.getByText('Número de boleta')).toBeVisible()
    await expect(cobrar).toBeDisabled()
    await page.locator('[data-prueba="metodos-cobro"]').getByRole('tab', { name: /Transfer/ }).click()
    await expect(page.getByText('Número de referencia')).toBeVisible()
    await expect(cobrar).toBeDisabled()
})

test('doble clic y Enter no cobran dos veces', async ({ page }) => {
    const cobrar = await abrirCobro(page)
    await fijarLocal(page, 'argos_fixtures_demoras', { 'POST /api/v1/pagos': 1500 })
    await page.getByRole('button', { name: 'Exacto', exact: true }).click()
    await cobrar.click()
    const confirmar = page.locator('[data-prueba="confirmar-cobro"]')
    await confirmar.dblclick()
    await expect(confirmar).toBeDisabled()
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-prueba="cobro-listo"]')).toContainText('¡Cobro listo!')
    // Un solo pago: un aviso «Pago registrado» y la cuenta queda en cero (otro pago dejaría saldo a favor).
    await expect(page.getByText('Pago registrado', { exact: true })).toHaveCount(1)
    await page.locator('[data-prueba="siguiente-cliente"]').click()
    await page.getByPlaceholder(/Buscar cliente: nombre/).fill('Juan Carlos')
    await page.getByRole('option', { name: /Juan Carlos Ramírez/ }).click()
    await expect(page.locator('[data-prueba="pendiente"]')).toHaveText('Q 0.00')
    await expect(page.getByText(/saldo a favor/i)).toHaveCount(0)
})

test('recibo POS apagado y recibido en 0: no se cuelga; un error se puede reintentar', async ({ page }) => {
    const cobrar = await abrirCobro(page)
    await page.locator('[data-prueba="chip-recibo"]').click()
    await expect(page.locator('[data-prueba="chip-recibo"]')).toHaveAttribute('aria-pressed', 'false')
    await page.getByLabel('Recibido del cliente').fill('0')
    await expect(page.locator('[data-prueba="error-recibido"]')).toHaveText('Falta Q 300.00')
    await expect(cobrar).toBeDisabled()
    await expect(cobrar).not.toHaveAttribute('aria-busy', 'true')

    // El servidor falla: el botón deja de cargar y la tarjeta dice qué pasó con «Reintentar».
    await fijarLocal(page, 'argos_fixtures_fallas', { 'POST /api/v1/pagos': 500 })
    await page.getByRole('button', { name: 'Exacto', exact: true }).click()
    await cobrar.click()
    await page.locator('[data-prueba="confirmar-cobro"]').click()
    const alerta = page.locator('[data-prueba="error-cobro"]')
    await expect(alerta).toContainText('El servidor tuvo un error')
    await expect(cobrar).toBeEnabled()
    await fijarLocal(page, 'argos_fixtures_fallas', null)
    await alerta.getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.locator('[data-prueba="cobro-listo"]')).toContainText('¡Cobro listo!')
})

test('impresión fallida: el pago se registra igual y se avisa', async ({ page }) => {
    await page.addInitScript(() => {
        window.print = () => {
            throw new Error('La impresora POS no respondió')
        }
    })
    const cobrar = await abrirCobro(page)
    await expect(page.locator('[data-prueba="chip-recibo"]')).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Exacto', exact: true }).click()
    await cobrar.click()
    await page.locator('[data-prueba="confirmar-cobro"]').click()
    await expect(page.locator('[data-prueba="cobro-listo"]')).toContainText('¡Cobro listo!')
    const aviso = page.locator('.aviso-vidrio', { hasText: 'Se cobró, pero no se imprimió el recibo' })
    await expect(aviso).toBeVisible()
    await expect(aviso).toContainText('La impresora POS no respondió')
    // Con «¡Cobro listo!» abierta el aviso queda detrás de la ventana: «Imprimir otra vez» se ve.
    await expect(aviso).toContainText('Imprimir otra vez')
    await guardar(page, 'impresion-fallida')
})

const CONFLICTOS = [
    { codigo: 'idempotencia_en_curso', detail: 'Una petición con esta Idempotency-Key sigue en curso', texto: 'Este cobro todavía se está registrando', boton: 'Reintentar' },
    { codigo: 'referencia_duplicada', detail: 'La referencia 88213490 ya está registrada en el pago 12 (deposito, cuenta bancaria 1)', texto: 'Esa referencia ya se registró', boton: 'Ver los pagos del cliente' },
    { codigo: 'anulacion_en_proceso', detail: 'La anulación del DTE de las facturas 209 está pendiente con el certificador: no admiten pagos', texto: 'Una factura se está anulando en la SAT', boton: 'Recargar las facturas' },
    { codigo: 'conflicto_version', detail: 'La factura 209 cambió', texto: 'Las facturas cambiaron mientras cobrabas', boton: 'Recargar las facturas' },
    { codigo: 'conflicto', detail: 'Otro motivo con un texto largo que no debe salirse de la tarjeta aunque sea muy largo y no tenga espacios: ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ', texto: 'No se pudo registrar el cobro', boton: 'Recargar las facturas' },
] as const

test('cada 409 muestra su motivo y su salida, sin desborde', async ({ page }) => {
    const cobrar = await abrirCobro(page)
    for (const caso of CONFLICTOS) {
        await fijarLocal(page, 'argos_fixtures_problemas', {
            'POST /api/v1/pagos': { type: `urn:argosisp:problema:${caso.codigo}`, title: 'Conflicto', status: 409, detail: caso.detail },
        })
        await page.getByRole('button', { name: 'Exacto', exact: true }).click()
        await expect(cobrar).toBeEnabled()
        await cobrar.click()
        await page.locator('[data-prueba="confirmar-cobro"]').click()
        const alerta = page.locator('[role="alert"]', { hasText: caso.texto })
        await expect(alerta, caso.codigo).toBeVisible()
        await expect(alerta).not.toHaveText(/^Conflicto$/)
        await expect(alerta.getByRole(caso.boton === 'Ver los pagos del cliente' ? 'link' : 'button', { name: caso.boton })).toBeVisible()
        await expect(cobrar).not.toHaveAttribute('aria-busy', 'true')
        await sinDesborde(page, '[role="alert"]')
        await sinDesbordePagina(page)
        if (caso.codigo === 'idempotencia_en_curso') {
            await guardar(page, 'conflicto')
        }
        // Cambiar lo recibido quita un error que se corrige; uno que se reintenta se queda hasta resolverse.
        await page.getByLabel('Recibido del cliente').fill('')
    }
})

/** Teclas del teclado numérico con Bloq Num apagado (`key` de navegación) y con coma decimal. */
const NUMPAD_SIN_BLOQ = [
    { key: 'PageDown', code: 'Numpad3' },
    { key: 'Clear', code: 'Numpad5' },
    { key: 'Insert', code: 'Numpad0' },
    { key: ',', code: 'NumpadDecimal' },
    { key: 'Clear', code: 'Numpad5' },
] as const

test('teclado numérico con Bloq Num apagado y coma decimal escribe en «Recibido»', async ({ page }) => {
    await abrirCobro(page)
    // Con el foco fuera de un campo (atajo de la pantalla).
    await page.locator('[data-prueba="a-cobrar"]').click()
    await page.evaluate((teclas) => {
        for (const tecla of teclas) {
            window.dispatchEvent(new KeyboardEvent('keydown', { ...tecla, bubbles: true, cancelable: true }))
        }
    }, NUMPAD_SIN_BLOQ)
    const recibido = page.getByLabel('Recibido del cliente')
    await expect(recibido).toHaveValue('350.5')
    await expect(page.locator('[data-prueba="cambio"]')).toHaveText('Cambio a entregar: Q 50.50')

    // Dentro del campo «Recibido».
    await recibido.fill('')
    await recibido.focus()
    await recibido.evaluate((campo, teclas) => {
        for (const tecla of teclas) {
            campo.dispatchEvent(new KeyboardEvent('keydown', { ...tecla, bubbles: true, cancelable: true }))
        }
    }, NUMPAD_SIN_BLOQ)
    await expect(recibido).toHaveValue('350.5')
})
