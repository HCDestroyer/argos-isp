import { defineConfig, devices } from '@playwright/test'

/**
 * CSP del portal en el navegador (PORTAL-5, auditoría de dic. 2026). La CSP solo se manda en el
 * servidor de producción (en `nuxt dev` Vite inyecta scripts), así que esta configuración compila
 * el portal con fixtures y lo levanta con `node .output/server/index.mjs`. Teléfono (390 px) y
 * escritorio (1280 px), como `playwright.config.ts`.
 *
 * `pnpm --filter @argosisp/portal test:e2e:csp` (puerto `PW_PUERTO_CSP`, 3152 por defecto).
 */
const PUERTO = Number(process.env.PW_PUERTO_CSP ?? 3152)
const BASE_URL = `http://127.0.0.1:${PUERTO}`

export default defineConfig({
    testDir: './tests/e2e',
    testMatch: '**/csp.spec.ts',
    fullyParallel: false,
    workers: 1,
    retries: process.env.CI ? 1 : 0,
    timeout: 120_000,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    use: {
        baseURL: BASE_URL,
        locale: 'es-GT',
        timezoneId: 'America/Guatemala',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [
        { name: 'telefono', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
        { name: 'escritorio', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } },
    ],
    webServer: {
        command: 'pnpm exec nuxt build && node .output/server/index.mjs',
        url: BASE_URL,
        env: { NUXT_PUBLIC_USE_FIXTURES: 'true', PORT: String(PUERTO), HOST: '127.0.0.1' },
        reuseExistingServer: false,
        timeout: 300_000,
    },
})
