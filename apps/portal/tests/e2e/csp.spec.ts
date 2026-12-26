import { expect, test, type Page } from '@playwright/test'

/**
 * PORTAL-5 (auditoría de dic. 2026): la CSP del portal lleva el nonce de la petición y solo los
 * scripts que emite Nuxt lo traen. En las cuatro páginas (entrada, código, corte y cuenta), claro y
 * oscuro, teléfono y escritorio: ninguna violación de CSP (evento `securitypolicyviolation` ni
 * mensaje de consola), la página se hidrata y el modo de color se aplica (su script corrió).
 *
 * Corre contra el servidor de producción: `playwright.csp.config.ts`.
 */

interface Violacion {
    directiva: string
    bloqueado: string
    muestra: string
}

declare global {
    interface Window {
        __violacionesCsp?: Violacion[]
    }
}

async function vigilarCsp(page: Page, tema: 'light' | 'dark'): Promise<string[]> {
    const consola: string[] = []
    page.on('console', (mensaje) => {
        if (/content security policy/i.test(mensaje.text())) {
            consola.push(mensaje.text())
        }
    })
    await page.addInitScript((t) => {
        window.__violacionesCsp = []
        document.addEventListener('securitypolicyviolation', (evento) => {
            window.__violacionesCsp?.push({
                directiva: evento.effectiveDirective,
                bloqueado: evento.blockedURI,
                muestra: evento.sample,
            })
        })
        try {
            localStorage.setItem('nuxt-color-mode', t)
        }
        catch {
            // Sin almacenamiento: el tema sale de prefers-color-scheme.
        }
    }, tema)
    return consola
}

async function comprobar(page: Page, consola: string[], tema: 'light' | 'dark', nombre: string): Promise<void> {
    await page.waitForLoadState('networkidle')
    // El script en línea del modo de color corrió: la clase del tema está en <html>.
    await expect(page.locator('html'), `${nombre}: modo de color`).toHaveClass(new RegExp(`\\b${tema}\\b`))
    const violaciones = await page.evaluate(() => window.__violacionesCsp ?? [])
    expect(violaciones, `${nombre}: violaciones de CSP`).toEqual([])
    expect(consola, `${nombre}: consola`).toEqual([])
}

async function abrir(page: Page, ruta: string): Promise<void> {
    const respuesta = await page.goto(ruta)
    const csp = respuesta?.headers()['content-security-policy'] ?? ''
    expect(csp, `${ruta}: CSP con nonce`).toMatch(/script-src 'self' 'nonce-[\w+/=]+';/)
    expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/)
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 90_000 })
}

for (const tema of ['light', 'dark'] as const) {
    const nombreTema = tema === 'light' ? 'claro' : 'oscuro'

    test.describe(`CSP, tema ${nombreTema}`, () => {
        test.use({ colorScheme: tema })

        test('entrada (/entrar)', async ({ page }) => {
            const consola = await vigilarCsp(page, tema)
            await abrir(page, '/entrar')
            await comprobar(page, consola, tema, 'entrar')
        })

        test('código (/entrar?con=codigo)', async ({ page }) => {
            const consola = await vigilarCsp(page, tema)
            await abrir(page, '/entrar?con=codigo')
            await comprobar(page, consola, tema, 'codigo')
        })

        test('corte (/corte)', async ({ page }) => {
            const consola = await vigilarCsp(page, tema)
            await abrir(page, '/corte')
            await expect(page.getByTestId('ver-mi-cuenta')).toBeVisible()
            await comprobar(page, consola, tema, 'corte')
        })

        test('cuenta (/cuenta, entrando con documento y contraseña)', async ({ page }) => {
            const consola = await vigilarCsp(page, tema)
            await abrir(page, '/entrar')
            // Lo escrito antes de la hidratación se pierde: reintenta hasta que la entrada funcione.
            await expect(async () => {
                await page.getByLabel('NIT, CUI o pasaporte').fill('1234567-9')
                await page.getByTestId('campo-contrasena').fill('MiClave2026')
                await page.getByTestId('entrar-contrasena').click()
                await expect(page).toHaveURL(/\/cuenta/, { timeout: 3_000 })
            }).toPass({ timeout: 60_000 })
            await page.getByTestId('cuenta').waitFor()
            await comprobar(page, consola, tema, 'cuenta')
            // Recargar /cuenta también la sirve el servidor con su propio nonce.
            const recarga = await page.reload()
            expect(recarga?.headers()['content-security-policy']).toMatch(/'nonce-[\w+/=]+'/)
            await comprobar(page, consola, tema, 'cuenta (recarga)')
        })
    })
}
