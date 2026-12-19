import { expect, test, type Locator, type Page } from '@playwright/test'
import { HOY_FIXTURES } from '../../fixtures/facturacion/datos'
import { SECCIONES_CONFIGURACION } from '../../app/utils/configuracionSecciones'

/**
 * Piezas comunes de las pruebas de flujo. En modo fixtures los datos viven en memoria: después
 * de entrar se navega por la SPA (menú, enlaces), nunca con `page.goto`, que los reiniciaría.
 */

/**
 * Fija la fecha del navegador en el "hoy" de los fixtures (`HOY_FIXTURES`, mediodía en Guatemala),
 * como `fijarHoyFixtures()` de Vitest: las pantallas comparan contra el reloj real y, sin esto, una
 * factura de los fixtures pasa a vencida cuando el calendario la alcanza. Pone `Date` en esa fecha y
 * lo deja correr desde ahí (`setSystemTime`, no `setFixedTime`): con `Date.now()` congelado, el
 * `USelect` de un modal no llega a abrir sus opciones (bloqueos del libro). Los temporizadores siguen
 * reales. Va antes de `entrar`.
 */
export async function fijarHoyFixtures(page: Page): Promise<void> {
    await page.clock.setSystemTime(new Date(`${HOY_FIXTURES}T18:00:00.000Z`))
}

export async function entrar(page: Page, email: string): Promise<void> {
    await page.goto('/login')
    await page.getByLabel('Correo').fill(email)
    await page.getByLabel('Contraseña').fill('clave-de-prueba')
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page).not.toHaveURL(/\/login/)
}

/** «Más» de la isla de navegación del teléfono: abre el menú completo a pantalla completa. */
export function botonMasIsla(page: Page): Locator {
    return page.locator('[data-prueba="isla-mas"]')
}

/**
 * Abre el menú si está plegado (teléfono: «Más» de la isla de abajo) y devuelve su contenedor. En
 * escritorio el menú arranca compacto (rail de iconos): se pasa a expandido (con nombres), que queda
 * recordado.
 */
export async function menu(page: Page) {
    const lateral = page.locator('#dashboard-sidebar-principal')
    const abrir = botonMasIsla(page)
    // Esperar a que el layout pinte el menú (escritorio) o la isla que lo abre (teléfono).
    await expect(lateral.getByRole('link', { name: 'Inicio' }).or(abrir).first()).toBeVisible()
    const yaAbierto = page.getByRole('dialog').filter({ has: page.getByRole('link', { name: 'Inicio' }) })
    if (!(await lateral.isVisible()) && !(await yaAbierto.isVisible())) {
        await abrir.click()
    }
    else if (await lateral.locator('[data-prueba="menu-rail"]').isVisible()) {
        await lateral.locator('[data-prueba="alternar-menu"]').click()
        await expect(lateral.locator('[data-prueba="menu-principal"]')).toBeVisible()
    }
    // En teléfono el menú se abre a pantalla completa con los mismos enlaces.
    const abierto = page.getByRole('dialog').filter({ has: page.getByRole('link', { name: 'Inicio' }) })
    const contenedor = (await lateral.isVisible()) ? lateral : abierto
    await expandirGrupos(contenedor)
    return contenedor
}

/**
 * El menú va en grupos plegables (solo el de la página actual abierto): abre todos para que las
 * pruebas vean cada enlace permitido. Un grupo sin secciones permitidas no existe.
 */
export async function expandirGrupos(contenedor: Locator): Promise<void> {
    const cerrados = contenedor.locator('[data-prueba="menu-principal"] button[aria-expanded="false"]')
    while (await cerrados.count()) {
        await cerrados.first().click()
    }
}

/** Espera a que `elemento` deje de moverse (misma caja en dos lecturas seguidas). */
async function esperarQuieto(elemento: Locator): Promise<void> {
    let anterior = ''
    await expect.poll(async () => {
        const caja = JSON.stringify(await elemento.boundingBox())
        const quieto = caja === anterior && caja !== 'null'
        anterior = caja
        return quieto
    }, { intervals: [100] }).toBe(true)
}

/** Si la cuenta se abre como panel desde abajo (teléfono, bajo 1024 px) o como menú (computadora). */
function cuentaEnPanel(page: Page): boolean {
    return (page.viewportSize()?.width ?? 1280) < 1024
}

/** Abre la cuenta desde el círculo: el menú en la computadora, el panel desde abajo en el teléfono. */
export async function abrirCuenta(page: Page): Promise<void> {
    await page.locator('[data-prueba="menu-usuario"]').click()
    if (cuentaEnPanel(page)) {
        await expect(page.locator('[data-prueba="cerrar-cuenta"]')).toBeVisible()
    }
}

/** Una acción de la cuenta («Mi cuenta», «Qué cambió»…): opción del menú o fila del panel. */
export function opcionCuenta(page: Page, nombre: string | RegExp): Locator {
    return cuentaEnPanel(page)
        ? page.getByRole('dialog', { name: 'Tu cuenta' }).getByRole('button', { name: nombre })
        : page.getByRole('menuitem', { name: nombre })
}

/** Las empresas para elegir en la cuenta: casillas del menú o la lista del panel. */
export function opcionesEmpresaCuenta(page: Page, nombre: string | RegExp): Locator {
    return cuentaEnPanel(page)
        ? page.locator('[data-prueba="cuenta-empresas"]').getByRole('radio', { name: nombre })
        : page.getByRole('menuitemcheckbox', { name: nombre })
}

/** Elige la empresa activa desde la cuenta (menú en la computadora, panel desde abajo en el teléfono). */
export async function elegirEmpresa(page: Page, nombre: string | RegExp): Promise<void> {
    await abrirCuenta(page)
    const opcion = opcionesEmpresaCuenta(page, nombre)
    if (cuentaEnPanel(page) && (await opcion.getAttribute('aria-checked')) === 'true') {
        // Ya es la activa: en el panel no hay nada que elegir, se cierra.
        await page.locator('[data-prueba="cerrar-cuenta"]').click()
    }
    else {
        await opcion.click()
    }
    if (cuentaEnPanel(page)) {
        await expect(page.locator('[data-prueba="cerrar-cuenta"]')).toHaveCount(0)
    }
    await expect(empresaActiva(page)).toContainText(nombre)
}

/** La empresa activa que muestra el botón del usuario. */
export function empresaActiva(page: Page): Locator {
    return page.locator('[data-prueba="empresa-activa"]').first()
}

/**
 * Los ajustes no están en el menú: se llega por la página de Ajustes. Un nombre puede estar en los
 * dos («Cajas y efectivo» es la pantalla de Finanzas y también un ajuste): manda la URL esperada.
 */
const AJUSTES = SECCIONES_CONFIGURACION.flatMap(grupo => grupo.paginas)

function esAjuste(seccion: string, url: RegExp): boolean {
    return AJUSTES.some(pagina => pagina.etiqueta === seccion && url.test(pagina.ruta))
}

/** Va a una sección por el menú lateral (a un ajuste, por la página de Ajustes: `irAjuste`). */
export async function ir(page: Page, seccion: string, url: RegExp): Promise<void> {
    if (esAjuste(seccion, url)) {
        return irAjuste(page, seccion, url)
    }
    const contenedor = await menu(page)
    const enlace = contenedor.getByRole('link', { name: seccion, exact: true })
    // Los grupos se abren con animación: con el menú largo, un enlace del final (Integraciones)
    // seguía bajando mientras Playwright lo llevaba a la vista y el clic caía en otro lado.
    await esperarQuieto(enlace)
    await enlace.scrollIntoViewIfNeeded()
    await esperarQuieto(enlace)
    const antes = await enlace.boundingBox()
    await enlace.click()
    try {
        // Con el servidor de desarrollo, la primera visita a una página la compila (varios segundos).
        await expect(page).toHaveURL(url, { timeout: 20_000 })
    }
    catch (error) {
        // Sin reintento: si el clic no navegó, la falla dice qué había en pantalla (menú del
        // teléfono abierto o cerrado, grupos plegados, si el enlace se movió) para hallar la causa.
        const diagnostico = {
            url: page.url(),
            dialogos: await page.getByRole('dialog').count(),
            lateralVisible: await page.locator('#dashboard-sidebar-principal').isVisible(),
            gruposPlegados: await contenedor.locator('[data-prueba="menu-principal"] button[aria-expanded="false"]').count().catch(() => -1),
            enlaceAntes: antes,
            enlaceDespues: await enlace.boundingBox({ timeout: 1000 }).catch(() => null),
        }
        await test.info().attach('diagnostico-ir', { body: JSON.stringify(diagnostico, null, 2), contentType: 'application/json' })
        throw error
    }
}

/** Abre la página de Ajustes desde el menú (una sola entrada «Ajustes»). */
export async function abrirAjustes(page: Page): Promise<void> {
    await ir(page, 'Ajustes', /\/configuracion$/)
    await expect(page.locator('[data-prueba="indice-ajustes"]')).toBeVisible()
}

/**
 * Va a un ajuste: desde la página de Ajustes (tarjetas en la computadora, lista en el teléfono) o,
 * si ya está dentro de un ajuste en la computadora, desde la lista de la izquierda. Un clic.
 */
/**
 * Secciones de cada empresa (tablero PlanEmpresaConfig, PM 30 nov 2026): no están en la lista de
 * Ajustes; se abren desde «Empresas» con su tarjeta.
 */
const SECCIONES_DE_EMPRESA: Record<string, string> = {
    'Datos de la empresa': 'datos_marca',
    'Contacto y pagos': 'contacto_pago',
    'Régimen e impuestos': 'regimen_impuestos',
    'Factura electrónica (FEL)': 'factura_electronica',
    'Cuentas bancarias': 'cuentas_bancarias',
    'Cajas y efectivo': 'cajas',
}

export async function irAjuste(page: Page, nombre: string, url: RegExp): Promise<void> {
    const lateral = page.locator('[data-prueba="navegacion-ajustes"]')
    const indice = page.locator('[data-prueba="indice-ajustes"]')
    if (!(await lateral.isVisible()) && !(await indice.isVisible())) {
        await abrirAjustes(page)
    }
    const contenedor = (await lateral.isVisible()) ? lateral : indice
    const seccion = SECCIONES_DE_EMPRESA[nombre]
    if (seccion && !(await contenedor.getByRole('link', { name: nombre, exact: true }).count())) {
        await contenedor.getByRole('link', { name: /^Empresas/ }).click()
        await page.locator(`[data-seccion="${seccion}"] button`).click()
        await expect(page).toHaveURL(url, { timeout: 20_000 })
        return
    }
    await contenedor.getByRole('link', { name: nombre, exact: true }).click()
    await expect(page).toHaveURL(url, { timeout: 20_000 })
}

/** Abre una pestaña de la ficha del router («Resumen», «Conexión», «Red e IPs», «Velocidad»…). */
export async function pestanaRouter(page: Page, nombre: string): Promise<void> {
    await page.locator('[data-prueba="pestanas-router"]').getByRole('tab', { name: nombre }).click()
}

/**
 * Pestaña Servicios del cliente (tablero ServCliente): el enlace del primer servicio, por su nombre o
 * código (la fila ya no se nombra por el usuario PPP). En el teléfono, el de la tarjeta.
 */
export function enlaceServicioCliente(page: Page): Locator {
    return page.locator('[data-prueba^="servicio-fila-"]:visible a, [data-prueba^="servicio-tarjeta-"]:visible a[href^="/servicios/"]').first()
}

/**
 * Alta de servicio (tablero ServAlta, 17 dic 2026): primero el tipo y luego el plan de ese tipo; el
 * router sale después (solo los routers donde está el plan).
 */
export async function elegirTipoYPlan(page: Page, plan: RegExp = /Hogar 10 Mbps/, tipo = 'Internet'): Promise<void> {
    // La tarjeta entera es la opción (`indicator="hidden"`): se pulsa su nombre.
    await page.locator('[data-prueba="alta-tipo-servicio"]:visible').getByText(tipo, { exact: true }).click()
    await page.locator('[data-prueba="alta-planes"]:visible').getByRole('radio', { name: plan }).click()
}

/**
 * Alta de servicio: elige el router en el buscador (lista desplegable en escritorio, hoja a
 * pantalla completa en el teléfono). `nombre` es el nombre exacto del router.
 */
export async function elegirRouter(page: Page, nombre: string): Promise<void> {
    const hoja = page.locator('[data-prueba="selector-router-hoja"]')
    // Espera a que el selector cargue los routers: en el teléfono es la hoja; en escritorio, la lista.
    await expect(page.locator('[data-prueba="selector-router-hoja"]:visible, [data-prueba="selector-router-menu"]:visible').first()).toBeVisible()
    if (await hoja.isVisible()) {
        await hoja.click()
        const dialogo = page.getByRole('dialog', { name: 'Elegir router' })
        await dialogo.getByPlaceholder('Buscar por nombre, zona o tipo').fill(nombre)
        await dialogo.getByRole('option').filter({ has: page.getByText(nombre, { exact: true }) }).click()
        await expect(dialogo).toBeHidden()
    }
    else {
        await page.locator('[data-prueba="selector-router-menu"]').click()
        await page.getByRole('option').filter({ has: page.getByText(nombre, { exact: true }) }).click()
    }
    await expect(page.locator('[data-prueba="selector-router"]').getByText(nombre, { exact: true }).first()).toBeVisible()
}

/** Ficha del cliente: elige una acción del menú «Más» de la franja («Nuevo servicio», «Ver datos del cliente»…). */
export async function accionCliente(page: Page, nombre: string | RegExp): Promise<void> {
    await page.locator('[data-prueba="mas-cliente"]:visible').first().click()
    await page.getByRole('menuitem', { name: nombre }).click()
}

/** Ficha del cliente: abre «Datos del cliente» (Más › Ver datos del cliente). */
export async function verDatosCliente(page: Page): Promise<void> {
    const datos = page.locator('[data-prueba="datos-cliente"]')
    if (await datos.isVisible()) {
        return
    }
    await accionCliente(page, 'Ver datos del cliente')
    await expect(datos).toBeVisible()
}

/** Datos del alta de un router en «Conectar router» (`/routers/nuevo`, 4 pasos). */
export interface AltaRouter {
    nombre: string
    host: string
    /** Con acceso directo (usuario y clave de la API escritos a mano). */
    apiUsuario?: string
    apiClave?: string
    /** «Sin RADIUS». */
    sinRadius?: boolean
    nas?: string
    corte?: 'codigo' | 'ip'
    /** Por túnel (el script) en vez de acceso directo. */
    tunel?: boolean
}

/**
 * Conectar router (tablero RedRouterNuevo): llena «Equipo» y «Cómo trabaja» y pulsa crear. No
 * espera a la ficha: la prueba decide (un 409 se queda en el paso 2).
 */
export async function conectarRouter(page: Page, datos: AltaRouter): Promise<Locator> {
    await page.goto('/routers/nuevo')
    const pagina = page.locator('[data-prueba="conectar-router"]')
    await expect(pagina).toBeVisible({ timeout: 30_000 })
    await pagina.locator('[data-prueba="router-nombre"] input, input[data-prueba="router-nombre"]').first().fill(datos.nombre)
    if (!datos.tunel) {
        await pagina.locator('[data-prueba="via-conexion"]').getByRole('radio', { name: /Ya tengo acceso directo/ }).click()
    }
    await pagina.locator('[data-prueba="router-host"] input, input[data-prueba="router-host"]').first().fill(datos.host)
    if (datos.apiUsuario) {
        await pagina.getByLabel('Usuario de la API').fill(datos.apiUsuario)
        await pagina.getByLabel('Contraseña de la API').fill(datos.apiClave ?? '')
    }
    await pagina.locator('[data-prueba="seguir-router"]').click()
    await expect(pagina.locator('[data-prueba="paso-como-trabaja"]')).toBeVisible()
    if (datos.sinRadius) {
        await pagina.locator('[data-prueba="modo-seguridad"]').getByRole('radio', { name: /Sin RADIUS/ }).click()
    }
    if (datos.nas) {
        await pagina.locator('[data-prueba="router-nas"] input, input[data-prueba="router-nas"]').first().fill(datos.nas)
    }
    if (datos.corte) {
        await pagina.locator('[data-prueba="corte-identificacion"]').getByRole('radio', { name: datos.corte === 'codigo' ? /^Por código/ : /^Por IP/ }).click()
    }
    await pagina.locator('[data-prueba="seguir-router"]').click()
    return pagina
}

/** Tras crear: «Seguir sin esperar» / «Ir a la ficha del router» lleva a la ficha. */
export async function irAFichaDesdeAlta(page: Page, pagina: Locator): Promise<void> {
    await expect(pagina.locator('[data-prueba="paso-verificar"]')).toBeVisible({ timeout: 20_000 })
    await pagina.locator('[data-prueba="seguir-router"]').click()
    await expect(page).toHaveURL(/\/routers\/\d+$/)
}

/**
 * Ficha del servicio (tablero OperServicioFicha): las acciones van en una fila, la principal a la
 * vista y el resto en «Más». Pulsa la acción por su nombre donde esté.
 */
export async function accionServicio(page: Page, nombre: string | RegExp): Promise<void> {
    const fila = page.locator('[data-prueba="acciones-servicio"]')
    await expect(fila).toBeVisible({ timeout: 30_000 })
    const directo = fila.getByRole('button', { name: nombre, exact: typeof nombre === 'string' })
    if (await directo.count() && await directo.first().isVisible()) {
        await directo.first().click()
        return
    }
    // Teléfono (PlanServicioAccionesMovil): Factura y Promesa van en la barra de abajo.
    const abajo = page.locator('[data-prueba="barra-telefono"]').getByRole('button', { name: nombre, exact: typeof nombre === 'string' })
    if (await abajo.count() && await abajo.first().isVisible()) {
        await abajo.first().click()
        return
    }
    const mas = page.locator('[data-prueba="mas-acciones-servicio"]:visible').or(page.locator('[data-prueba="barra-telefono"]').getByRole('button', { name: 'Más acciones del servicio' }))
    await mas.first().click()
    await page.getByRole('menuitem', { name: nombre }).click()
}

/** ¿La acción está disponible en la ficha del servicio (a la vista o en «Más»)? */
export async function hayAccionServicio(page: Page, nombre: string | RegExp): Promise<boolean> {
    const fila = page.locator('[data-prueba="acciones-servicio"]')
    await expect(fila).toBeVisible({ timeout: 30_000 })
    const directo = fila.getByRole('button', { name: nombre, exact: typeof nombre === 'string' })
    if (await directo.count() && await directo.first().isVisible()) {
        return true
    }
    const abajo = page.locator('[data-prueba="barra-telefono"]').getByRole('button', { name: nombre, exact: typeof nombre === 'string' })
    if (await abajo.count() && await abajo.first().isVisible()) {
        return true
    }
    const mas = page.locator('[data-prueba="mas-acciones-servicio"]:visible').or(page.locator('[data-prueba="barra-telefono"]').getByRole('button', { name: 'Más acciones del servicio' }))
    if (!await mas.count()) {
        return false
    }
    await mas.first().click()
    const hay = await page.getByRole('menuitem', { name: nombre }).count() > 0
    await page.keyboard.press('Escape')
    return hay
}

/** Ficha del servicio: abre una pestaña (Resumen, Red y equipo, Facturas, Contactos, Bitácora, Portal de corte). */
export async function pestanaServicio(page: Page, nombre: string): Promise<void> {
    await page.locator('[data-prueba="pestanas-servicio"]').getByRole('tab', { name: nombre }).click()
}

/**
 * Cobro POS (tablero NuevoCobro): busca al cliente, lo elige y, en el teléfono, pasa a la segunda
 * pantalla con «Continuar». Devuelve el botón «Cobrar Q …» (no lo pulsa).
 */
export async function elegirClienteCobro(page: Page, buscar: string, nombre: RegExp): Promise<Locator> {
    // Sin caja abierta, la ventana «Abrir caja» aparece sola: «Cancelar» (sin nada contado) la cierra.
    const cancelar = page.getByRole('dialog').filter({ hasText: 'Cuenta el efectivo' }).getByRole('button', { name: 'Cancelar', exact: true })
    if (await cancelar.isVisible().catch(() => false)) {
        await cancelar.click()
    }
    await page.getByPlaceholder(/Buscar cliente: nombre/).fill(buscar)
    await page.getByRole('option', { name: nombre }).click()
    const continuar = page.locator('[data-prueba="continuar-cobro"]')
    if (await continuar.isVisible()) {
        await continuar.click()
    }
    return page.locator('[data-prueba="cobrar"]')
}

/**
 * «Cobrar» y luego «Confirmar cobro» en la ventana de confirmación (pedido del PM, 16 dic 2026).
 * Con efectivo, `recibido` (por ejemplo `'Exacto'` o `'Q 500'`) toca ese monto rápido antes.
 */
export async function cobrarYConfirmar(page: Page, recibido?: string): Promise<void> {
    // Las facturas ya cargaron (al cargar se limpia el formulario y «Exacto» toma el total).
    await expect(page.locator('[data-prueba="cobrar"]')).toHaveText(/^Cobrar Q /)
    if (recibido) {
        await page.getByRole('button', { name: recibido, exact: true }).click()
    }
    const cobrar = page.locator('[data-prueba="cobrar"]')
    await expect(cobrar).toBeEnabled()
    await cobrar.click()
    const confirmar = page.locator('[data-prueba="confirmar-cobro"]')
    await expect(confirmar).toBeVisible()
    await confirmar.click()
}

/**
 * Escribe una fecha (`YYYY-MM-DD`, la de la API) en un `CampoFecha`, que se ve y se escribe en
 * dd/mm/aaaa. `campo` es el `<input>` (por su etiqueta o su `data-prueba`) o un elemento que lo
 * contiene.
 */
export async function llenarFecha(campo: Locator, fecha: string): Promise<void> {
    const [anio, mes, dia] = fecha.split('-')
    const esInput = await campo.evaluate(elemento => elemento.tagName === 'INPUT')
    const input = esInput ? campo : campo.locator('input').first()
    await input.fill(`${dia}/${mes}/${anio}`)
    await expect(input).toHaveValue(`${dia}/${mes}/${anio}`)
}

/**
 * Nivel 3 de la regla de confirmación (auditoría visual del 30 nov 2026): escribe en el campo lo
 * que pide, que es su `placeholder` (el nombre o el año), para habilitar el botón.
 */
export async function escribirParaConfirmar(campo: Locator): Promise<void> {
    await campo.fill(await campo.getAttribute('placeholder') ?? '')
}

/** La isla dinámica (PM, 3 dic 2026): aparece solo con algo pendiente. */
export function isla(page: Page): Locator {
    return page.locator('[data-prueba="isla-dinamica"]').filter({ visible: true }).last()
}

/** «Guardar» de la isla (la del layout o la de un panel lateral abierto). */
export async function guardarEnIsla(page: Page): Promise<void> {
    await isla(page).locator('[data-prueba="isla-guardar"]').click()
}

/** La isla dice «Guardado» (con o sin «Deshacer») y luego se va sola. */
export async function esperarGuardado(page: Page, texto: string | RegExp = 'Guardado'): Promise<void> {
    await expect(page.locator('[data-prueba="isla-dinamica"][data-estado="aviso"]')).toContainText(texto)
}

/** Ficha del router › «Red e IPs»: elige la sección (IPv4, IPv6 o Red de acceso). */
export async function seccionRed(page: Page, nombre: RegExp): Promise<void> {
    await page.locator('[data-prueba="secciones-red"]').getByRole('tab', { name: nombre }).click()
}

/**
 * Una acción sobre una red de la lista (tableros `Redes1216*`): en escritorio, en el menú ⋯ de la
 * fila; en el teléfono la fila abre la vista rápida a pantalla completa y la acción va abajo.
 */
export async function accionRed(page: Page, cidr: string, escritorio: RegExp, telefono: string): Promise<void> {
    const fila = page.locator('[data-prueba="lista-redes"] tr').filter({ hasText: cidr })
    const menu = fila.getByRole('button', { name: `Más acciones: ${cidr}` })
    if (await menu.isVisible()) {
        await menu.click()
        await page.getByRole('menuitem', { name: escritorio }).click()
        return
    }
    await fila.click()
    const rapida = page.getByRole('dialog', { name: cidr })
    await rapida.getByRole('button', { name: telefono, exact: true }).click()
}
