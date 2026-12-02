import { expect, test, type Page } from '@playwright/test'
import { elegirEmpresa, entrar } from './ayudas'

/**
 * «Traer configuración de SmartOLT» (v2 aprobada por el PM el 1 dic 2026, tableros
 * `PlanSmartoltImportar*`), en escritorio (1280) y teléfono (390), claro y oscuro.
 *
 * - Modo fixtures (por defecto): la cuenta se crea y se prueba desde el panel; los fixtures simulan
 *   SmartOLT con las reglas de la API (la zona «Parramos» choca por nombre; un token con «429»
 *   responde el límite, como `infra/smartolt-simulado`).
 * - Contra la API real (`PW_BASE_URL`): con `infra/smartolt-simulado` corriendo y la API con
 *   `EQUIPOS_PERMITIR_HTTP=true` y su worker `equipos:worker`. En «Subdominio» va la URL completa de una
 *   cuenta del simulador (`PW_SMARTOLT_URL`, por defecto `http://127.0.0.1`, con un puerto por prueba
 *   desde `PW_SMARTOLT_PUERTO`, 4610). Datos de `pnpm demo:datos`; la prueba pone lo que el simulador
 *   espera del lado de Argos (la OLT «OLT Centro») y quita las cuentas del simulador de corridas
 *   anteriores. Usuario: `PW_EMAIL` / `PW_CLAVE` (admin del seed) y empresa `PW_EMPRESA` (ArgosIsp).
 */
const API_REAL = Boolean(process.env.PW_BASE_URL)
const API_URL = process.env.PW_API_URL ?? 'http://127.0.0.1:344'
const SMARTOLT = process.env.PW_SMARTOLT_URL ?? 'http://127.0.0.1'
const PUERTO = Number(process.env.PW_SMARTOLT_PUERTO ?? 4610)
const EMAIL = API_REAL ? process.env.PW_EMAIL ?? 'admin@argosisp.local' : 'admin@argos.test'
const CLAVE = process.env.PW_CLAVE ?? 'admin12345'
const EMPRESA = API_REAL ? process.env.PW_EMPRESA ?? 'ArgosIsp' : 'ArgosNet'

/** La cuenta de cada prueba: un subdominio de fixtures o una URL (un puerto) del simulador. */
function cuenta(n: number): string {
    const proyecto = test.info().project.name === 'escritorio' ? 0 : 3
    return API_REAL ? `${SMARTOLT}:${PUERTO + 1 + proyecto + n}` : `cuenta${n}${test.info().project.name}`
}

async function capturar(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(150)
        await page.screenshot({ path: `test-results/capturas-smartolt-traer/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png`, fullPage: true })
        const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(ancho, `${nombre} en ${tema} no se desborda`).toBeLessThanOrEqual(0)
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

function aviso(page: Page, texto: string | RegExp) {
    return page.getByRole('listitem').getByText(texto).first()
}

const visible = (page: Page, prueba: string) => page.locator(`[data-prueba="${prueba}"]`).locator('visible=true').first()

/**
 * API real: lo que el simulador espera del lado de Argos (una OLT «OLT Centro» para que `olt:1` se ligue
 * sola al probar) y sin cuentas del simulador de corridas anteriores (cada URL se registra una vez).
 */
async function prepararApiReal(page: Page): Promise<void> {
    const login = await page.request.post(`${API_URL}/api/v1/auth/login`, { data: { email: EMAIL, password: CLAVE } })
    expect(login.ok(), 'login en la API real').toBe(true)
    const { token } = await login.json() as { token: string }
    const me = await (await page.request.get(`${API_URL}/api/v1/me`, { headers: { authorization: `Bearer ${token}` } })).json() as { empresas?: Array<{ id: number, nombre_comercial: string }> }
    const empresa = me.empresas?.find(e => e.nombre_comercial === EMPRESA)
    expect(empresa, `empresa ${EMPRESA} en la API real`).toBeTruthy()
    const headers = { 'authorization': `Bearer ${token}`, 'X-Empresa-Id': String(empresa!.id) }
    const olts = await (await page.request.get(`${API_URL}/api/v1/olts?limit=200`, { headers })).json() as { data: Array<{ id: number, nombre: string }> }
    // lo que una corrida anterior dejó en Argos (la OLT nueva del simulador) vuelve a salir «Nueva»
    for (const o of olts.data.filter(x => x.nombre === 'OLT-NORTE-02')) {
        await page.request.delete(`${API_URL}/api/v1/olts/${o.id}`, { headers })
    }
    if (!olts.data.some(o => o.nombre === 'OLT Centro')) {
        expect((await page.request.post(`${API_URL}/api/v1/olts`, { headers, data: { nombre: 'OLT Centro', marca: 'Huawei', modelo: 'MA5800-X7', empresa_id: null } })).ok()).toBe(true)
    }
    const instancias = await (await page.request.get(`${API_URL}/api/v1/integraciones/smartolt/instancias?limit=200`, { headers })).json() as { data: Array<{ id: number, url: string }> }
    for (const i of instancias.data.filter(x => x.url.startsWith(SMARTOLT))) {
        await page.request.delete(`${API_URL}/api/v1/integraciones/smartolt/instancias/${i.id}`, { headers })
    }
}

async function entrarEnModo(page: Page): Promise<void> {
    if (API_REAL) {
        await prepararApiReal(page)
        await page.goto('/login')
        await page.getByLabel('Correo').fill(EMAIL)
        await page.getByLabel('Contraseña').fill(CLAVE)
        await page.getByRole('button', { name: 'Entrar' }).click()
        await expect(page).not.toHaveURL(/\/login/)
    }
    else {
        await entrar(page, EMAIL)
    }
    await elegirEmpresa(page, EMPRESA)
}

/** Crea una cuenta de SmartOLT y la prueba (trae sus OLT); queda en su detalle. */
async function cuentaProbada(page: Page, nombre: string, subdominio: string, token = 'token-de-prueba-123'): Promise<void> {
    await page.goto('/configuracion/integraciones?ver=smartolt')
    await page.getByRole('link', { name: 'Agregar instancia' }).locator('visible=true').first().click()
    await expect(page).toHaveURL(/\/smartolt\/nueva$/)
    await page.locator('[data-prueba="instancia-nombre"]').fill(nombre)
    await page.locator('[data-prueba="instancia-subdominio"]').fill(subdominio)
    await page.locator('[data-prueba="instancia-token"]').fill(token)
    await page.locator('[data-prueba="instancia-guardar"]').click()
    await expect(page).toHaveURL(/\/smartolt\/\d+$/)
    await page.locator('[data-prueba="instancia-probar"]').locator('visible=true').first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Entendido' }).click()
    await expect(page.locator('[data-prueba="instancia-estado"]')).toContainText('Probada')
}

/**
 * Cuántas veces el panel leyó SmartOLT (`GET …/configuracion`). Solo contra la API real: en modo fixtures
 * las llamadas no salen a la red (ahí lo cubre Vitest con `ocultarEnLectura`), y devuelve siempre 1.
 */
function contarLecturas(page: Page): () => number {
    if (!API_REAL) {
        return () => 1
    }
    let n = 0
    page.on('request', (r) => {
        if (r.method() === 'GET' && /\/integraciones\/smartolt\/instancias\/\d+\/configuracion/.test(r.url())) {
            n += 1
        }
    })
    return () => n
}

test('traer de SmartOLT: comparar, revisar uno por uno, crear un plan, traer, cambiar nombre y deshacer', async ({ page }) => {
    await entrarEnModo(page)
    await cuentaProbada(page, 'Principal', cuenta(0))

    // Entrada desde la cuenta.
    await expect(page.locator('[data-prueba="traer-entrada"]')).toContainText('no está ligada a Argos')
    await capturar(page, 'entrada-cuenta')
    await page.locator('[data-prueba="traer-entrada"]').getByRole('link', { name: 'Traer configuración' }).click()
    await expect(page).toHaveURL(/\/traer$/)

    // 1 · Comparar, con quién leyó.
    await expect(page.locator('[data-prueba="traer-categorias"]')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('[data-categoria="olt"]')).toContainText(/nueva/)
    await expect(page.locator('[data-categoria="vlan"]')).toContainText('no aplica')
    if (test.info().project.name === 'escritorio') {
        await expect(page.locator('[data-prueba="traer-leido-por"]')).not.toBeEmpty()
    }
    await capturar(page, '1-comparar')

    // 2 · Red, uno por uno.
    await visible(page, 'traer-uno-por-uno').click()
    await expect(page.locator('[data-prueba="traer-red-tabla"]')).toBeVisible()
    await expect(page.locator('[data-elemento="olt:1"]')).toContainText('Nada que hacer')
    await expect(page.locator('[data-elemento="olt:2"]')).toContainText('Nueva')
    await capturar(page, '2-red-olt')

    // VLAN nueva: el desplegable «Interfaz» sale del router (o, si no responde, el error y escribirla a mano).
    await page.getByRole('tab', { name: /VLAN/ }).click()
    const vlan = page.locator('[data-elemento="vlan:2:1"]')
    await expect(vlan).toContainText('Apagada por defecto')
    await expect(page.locator('[data-elemento="vlan:2:2"]')).toContainText('No aplica')
    await vlan.getByRole('button', { name: 'Crear' }).click()
    await vlan.locator('[data-prueba="traer-vlan-router"]').click()
    await page.getByRole('option').first().click()
    await expect(vlan.locator('[data-prueba="traer-vlan-interfaz"], [data-prueba="traer-interfaces-error"]').first()).toBeVisible({ timeout: 20_000 })
    if (await vlan.locator('[data-prueba="traer-vlan-interfaz"]').isVisible()) {
        await vlan.locator('[data-prueba="traer-vlan-interfaz"]').click()
        await expect(page.getByRole('option', { name: /sfp1/ })).toBeVisible()
        await page.getByRole('option', { name: /sfp1/ }).click()
    }
    else {
        await expect(vlan.locator('[data-prueba="traer-interfaces-error"]')).toContainText('No se pudieron leer las interfaces')
        await vlan.locator('[data-prueba="traer-vlan-interfaz-manual"]').fill('sfp1')
    }
    await capturar(page, '2-red-vlan')
    // Crearla escribiría en el MikroTik: en la prueba se deja apagada.
    await vlan.getByRole('button', { name: 'Omitir' }).click()

    // API real: «Crear» la zona Centro, que ya existe en Argos, provoca el choque de nombre.
    if (API_REAL) {
        await page.getByRole('tab', { name: /Zonas/ }).click()
        await page.locator('[data-elemento="zona:1"]').getByRole('button', { name: 'Crear' }).click()
    }
    await visible(page, 'traer-siguiente').click()

    // 3 · Planes: la velocidad sin pareja pide precio (el sugerido va en un botón; el campo empieza vacío).
    // Contra la API real, una corrida anterior interrumpida pudo dejar «Fibra 300» (no hay cómo borrar un
    // plan por la API): entonces el par sale «Exacto» y el plan nuevo no se pide.
    await expect(page.locator('[data-prueba="traer-planes-tabla"]')).toBeVisible()
    const sinPareja = page.locator('[data-plan="13:14"]')
    const planNuevo = !API_REAL || (await sinPareja.textContent())?.includes('Sin pareja')
    if (planNuevo) {
        await expect(sinPareja).toContainText('Sin pareja')
        await sinPareja.getByRole('button', { name: 'Crear plan' }).click()
        await expect(sinPareja).toContainText('Falta precio')
        await expect(page.locator('[data-prueba="traer-plan-precio"]')).toHaveValue('')
        await page.locator('[data-prueba="traer-plan-usar-sugerido"]').click()
        await expect(page.locator('[data-prueba="traer-plan-precio"]')).toHaveValue(/^\d+\.\d{2}$/)
    }
    await capturar(page, '3-planes')
    await visible(page, 'traer-siguiente').click()

    // 4 · Revisar: el resumen es la confirmación (nivel 1); el botón dice el verbo y el número.
    await expect(page.locator('[data-prueba="traer-que-cambia"]')).toBeVisible()
    if (planNuevo) {
        await expect(page.locator('[data-columna="crea"]')).toContainText('Fibra 300')
    }
    await expect(page.locator('[data-prueba="traer-falta-decidir"]')).toContainText('VLAN 120')
    await capturar(page, '4-revisar')
    await page.getByRole('tab', { name: /Cómo queda cada OLT/ }).click()
    await expect(page.locator('[data-prueba="traer-por-olt"]')).toContainText('ONU esperan la etapa 2')
    await capturar(page, '4-revisar-por-olt')
    const traer = visible(page, 'traer-confirmar')
    await expect(traer).toHaveText(/Traer \d+ cambios/)
    await traer.click()

    // 5 · Resultado: una zona choca por nombre; lo demás sí quedó.
    await expect(page).toHaveURL(/traida=\d+/)
    await expect(page.locator('[data-prueba="traer-fallidos"]')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('[data-prueba="traer-deshacer"]')).toContainText('Se deshace', { timeout: 20_000 })
    await capturar(page, '5-resultado')
    // «Cambiar nombre» reintenta solo esa fila (`elementos: [id]`).
    const reintentos: string[] = []
    await page.route('**/reintentar', async (ruta) => {
        reintentos.push(ruta.request().postData() ?? '')
        await ruta.continue()
    })
    await page.locator('[data-prueba="traer-cambiar-nombre"]').first().click()
    await page.locator('[data-prueba="traer-nombre-nuevo"]').fill(`Zona SmartOLT ${test.info().project.name} ${Date.now()}`)
    await page.locator('[data-prueba="traer-guardar-nombre"]').click()
    await expect(page.locator('[data-prueba="traer-todo-bien"]')).toBeVisible({ timeout: 60_000 })
    // en modo fixtures las llamadas no salen a la red: el cuerpo solo se ve contra la API real
    if (API_REAL) {
        expect(reintentos[0]).toMatch(/"elementos":\[\d+\]/)
    }

    // Deshacer: nivel 1 con resumen, botón rojo con el número.
    await page.locator('[data-prueba="traer-deshacer-abrir"]').click()
    const dialogo = page.getByRole('dialog')
    await expect(dialogo).toContainText('Se quitan')
    await capturar(page, '5-deshacer-confirmar')
    await dialogo.getByRole('button', { name: /^Deshacer \d+ cambios?$/ }).click()
    await expect(aviso(page, 'Traída deshecha')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-prueba="traer-deshecha"]')).toContainText('Argos quedó como antes de traer')
    await capturar(page, '5-deshecha')

    // La cuenta guarda la traída y dice que ya se deshizo.
    await page.getByRole('link', { name: 'Volver a la cuenta' }).click()
    await expect(page.locator('[data-prueba="traidas-cuenta"]')).toContainText('Deshecha')
    await capturar(page, 'entrada-traidas')
})

test('traer de SmartOLT: omitir siempre sin leer otra vez, guardar y salir, retomar y el límite (429)', async ({ page }) => {
    await entrarEnModo(page)
    await cuentaProbada(page, 'Respaldo', cuenta(1))
    const lecturas = contarLecturas(page)
    await page.locator('[data-prueba="traer-entrada"]').getByRole('link', { name: 'Traer configuración' }).click()
    await visible(page, 'traer-uno-por-uno').click()
    await expect(page.locator('[data-prueba="traer-red-tabla"]')).toBeVisible()
    expect(lecturas()).toBe(1)

    // «⋯» Omitir siempre (nivel 0, con «Deshacer» en el aviso): no vuelve a leer SmartOLT.
    await page.locator('[data-elemento="olt:2"]').getByRole('button', { name: /Más de/ }).click()
    await page.getByRole('menuitem', { name: /Omitir siempre/ }).click()
    await expect(aviso(page, /omitido siempre/)).toBeVisible()
    await expect(page.locator('[data-elemento="olt:2"]')).toHaveCount(0)
    expect(lecturas()).toBe(1)

    // La misma lectura sigue sirviendo: el resumen se simula sin 409.
    await visible(page, 'traer-siguiente').click()
    await visible(page, 'traer-siguiente').click()
    await expect(page.locator('[data-prueba="traer-que-cambia"]')).toBeVisible()
    expect(lecturas()).toBe(1)

    if (test.info().project.name === 'escritorio') {
        await page.locator('[data-prueba="traer-guardar-salir"]').click()
    }
    else {
        await page.getByRole('button', { name: 'Guardar y salir' }).locator('visible=true').first().click()
    }
    await expect(aviso(page, 'Traída guardada')).toBeVisible()
    await expect(page.locator('[data-prueba="traer-a-medias"]')).toContainText('iba en «Revisar»')
    await expect(page.locator('[data-prueba="traidas-cuenta"]')).toContainText('Omitidos siempre (1)')
    await capturar(page, 'entrada-a-medias')

    // Retomar: las elecciones se conservan.
    await page.locator('[data-prueba="traer-a-medias"]').getByRole('link', { name: 'Retomar' }).click()
    await expect(page.locator('[data-prueba="traer-retomado"]')).toContainText('Retomas la traída guardada')
    await capturar(page, '1-comparar-retomar')

    // Otra cuenta con el límite de SmartOLT agotado (token con «429»): error visible, sin números.
    await cuentaProbadaConLimite(page)
    await expect(page.locator('[data-prueba="traer-error-limite"]')).toContainText('SmartOLT pidió esperar')
    await expect(page.locator('[data-prueba="traer-reintentar-lectura"]')).toHaveText(/Reintentar a las \d\d:\d\d/)
    await expect(page.locator('[data-prueba="traer-categorias"]')).toHaveCount(0)
    await capturar(page, '1-comparar-limite-429')
})

/**
 * Una cuenta cuya lectura responde el límite de SmartOLT. Fixtures: el nombre con «429» (la prueba de
 * conexión pasa y se entra por el aviso de la cuenta, sin recargar los datos en memoria). API real: el
 * simulador responde el límite a un token con «429» (también al probar), así que se abre el asistente
 * por su ruta.
 */
async function cuentaProbadaConLimite(page: Page): Promise<void> {
    if (!API_REAL) {
        await cuentaProbada(page, 'Cuenta 429', cuenta(2))
        await page.locator('[data-prueba="traer-entrada"]').getByRole('link', { name: 'Traer configuración' }).click()
        return
    }
    await page.goto('/configuracion/integraciones?ver=smartolt')
    await page.getByRole('link', { name: 'Agregar instancia' }).locator('visible=true').first().click()
    await page.locator('[data-prueba="instancia-nombre"]').fill('Cuenta límite')
    await page.locator('[data-prueba="instancia-subdominio"]').fill(cuenta(2))
    await page.locator('[data-prueba="instancia-token"]').fill('token-429-limite')
    await page.locator('[data-prueba="instancia-guardar"]').click()
    await expect(page).toHaveURL(/\/smartolt\/\d+$/)
    await page.goto(`${page.url()}/traer`)
}
