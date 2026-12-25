import { expect, test, type Locator, type Page } from '@playwright/test'
import { entrar, llenarFecha } from './ayudas'

/**
 * Seguridad, segunda ronda (auditoría dic-2026), en la computadora y en el teléfono, claro y oscuro:
 * - Tokens de API (NUC-3): «Vence» al crear, columnas Vence y Último uso, estado «Vencido» y el aviso
 *   de los que llevan más de 90 días sin usarse; el texto junto a la contraseña del usuario.
 * - Respaldos (INF-7): con `localStorage.argos_fixtures_respaldos = 'sin_clave'`, el aviso de que no se
 *   copian al almacenamiento externo y el motivo en cada respaldo `solo_local`.
 * - Routers (RADIUS-9): la tarjeta «Clientes que entran por otro router» y la casilla en la edición.
 *
 * Capturas en `CAPTURAS_DIR` (por defecto `test-results/capturas-seguridad-2`).
 */
const CAPTURAS = process.env.CAPTURAS_DIR ?? 'test-results/capturas-seguridad-2'

function campo(contenedor: Locator, prueba: string): Locator {
    return contenedor.locator(`[data-prueba="${prueba}"] input, input[data-prueba="${prueba}"]`).first()
}

async function sinDesborde(page: Page): Promise<void> {
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(ancho).toBeLessThanOrEqual(0)
}

async function capturar(page: Page, nombre: string, proyecto: string, tema: string): Promise<void> {
    await page.screenshot({ path: `${CAPTURAS}/${nombre}-${proyecto}-${tema}.png`, fullPage: false })
}

/** Mañana + 30 días en Guatemala (`YYYY-MM-DD`). */
function fechaFutura(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 31 * 86_400_000))
}

for (const tema of ['light', 'dark'] as const) {
    test(`tokens de API: vence, último uso, vencido y sin uso (${tema})`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: tema })
        await entrar(page, 'admin@argos.test')
        await page.goto('/usuarios/tokens')
        const tabla = page.locator('[data-prueba="tabla-tokens"]')
        await expect(tabla.locator('[data-token="3"]')).toBeVisible({ timeout: 20_000 })

        // Vencido (ícono, texto y color) y el aviso del que lleva más de 90 días sin usarse.
        await expect(page.locator('[data-prueba="estado-token-3"]')).toHaveText('Vencido')
        await expect(page.locator('[data-prueba="estado-token-2"]')).toHaveText('Revocado')
        await expect(page.locator('[data-prueba="aviso-tokens-sin-uso"]')).toContainText('1 token lleva más de 90 días sin usarse')
        await expect(page.locator('[data-prueba="aviso-tokens-sin-uso"]')).toContainText('«Agente de cobranza»')
        if (info.project.name === 'escritorio') {
            await expect(tabla.locator('thead')).toContainText('Vence')
            await expect(tabla.locator('thead')).toContainText('Último uso')
            await expect(page.locator('[data-prueba="vence-token-1"]')).toHaveText('No vence')
            await expect(page.locator('[data-prueba="sin-uso-token-1"]')).toBeVisible()
        }
        else {
            await expect(tabla.locator('[data-token="1"]')).toContainText('No vence')
            await expect(tabla.locator('[data-token="1"]')).toContainText('Más de 90 días sin usarse')
        }
        await sinDesborde(page)
        await capturar(page, 'tokens-lista', info.project.name, tema)

        // Alta con «Vence»: un día pasado lo marca el esquema; uno futuro se guarda.
        await page.locator('[data-prueba="nuevo-token"]').click()
        const alta = page.getByRole('dialog', { name: 'Nuevo token de API' })
        await alta.locator('[data-prueba="token-usuario"]').click()
        await page.getByRole('option', { name: /Sofía Soporte/ }).first().click()
        await campo(alta, 'token-nombre').fill('Agente con fecha')
        await llenarFecha(alta.locator('[data-prueba="token-vence"]'), '2026-01-10')
        await alta.locator('[data-prueba="token-crear"]').click()
        await expect(alta.getByText('Elige una fecha futura o déjalo vacío')).toBeVisible()
        const vence = fechaFutura()
        await llenarFecha(alta.locator('[data-prueba="token-vence"]'), vence)
        await capturar(page, 'tokens-alta', info.project.name, tema)
        await alta.locator('[data-prueba="token-crear"]').click()
        await expect(page.locator('[data-prueba="valor-Token"]')).toContainText('atk_')
        await page.locator('[data-prueba="cerrar-valor-una-vez"]').click()
        const fila = tabla.locator('tr').filter({ hasText: 'Agente con fecha' })
        const [anio, mes, dia] = vence.split('-')
        await expect(fila).toContainText(`${dia}/${mes}/${anio}`)
        await expect(fila).toContainText('Activo')

        // Formulario del usuario: lo que pasa al cambiar la contraseña.
        await page.goto('/usuarios')
        const filaUsuario = page.locator('[data-prueba="tabla-usuarios"] tr').filter({ hasText: 'Sofía Soporte' }).first()
        await expect(filaUsuario).toBeVisible({ timeout: 20_000 })
        await filaUsuario.getByRole('button', { name: /Más acciones: Sofía Soporte/ }).click()
        await page.getByRole('menuitem', { name: 'Editar' }).click()
        const edicion = page.getByRole('dialog', { name: /Editar Sofía Soporte/ })
        await expect(edicion.locator('[data-prueba="usuario-password-efecto"]')).toHaveText('Al cambiar la contraseña se cierran las demás sesiones y se revocan los tokens de API de este usuario. Las integraciones de Iris, Horus y Nodo no se ven afectadas.')
        await sinDesborde(page)
        await capturar(page, 'usuario-contrasena', info.project.name, tema)
    })

    test(`respaldos sin clave de cifrado: aviso y motivo (${tema})`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: tema })
        await page.addInitScript(() => localStorage.setItem('argos_fixtures_respaldos', 'sin_clave'))
        await entrar(page, 'admin@argos.test')
        await page.goto('/configuracion/respaldos')
        const aviso = page.locator('[data-prueba="respaldos-remoto-sin-cifrar"]')
        await expect(aviso).toBeVisible({ timeout: 20_000 })
        await expect(aviso).toContainText('Los respaldos no se están copiando al almacenamiento externo: falta la clave de cifrado.')
        await expect(aviso).toContainText('sudo argosisp clave-respaldos generar')
        await expect(page.locator('[data-prueba="servicio-respaldos"]')).toContainText('Detenida: falta la clave')
        const sinCifrar = page.locator('[data-respaldo="7"]').locator('xpath=ancestor::tr')
        const pendiente = page.locator('[data-respaldo="5"]').locator('xpath=ancestor::tr')
        await expect(sinCifrar).toContainText('No se copió al almacenamiento externo porque no hay clave de cifrado')
        await expect(pendiente).toContainText('Copia externa pendiente')
        await sinDesborde(page)
        await capturar(page, 'respaldos-sin-clave', info.project.name, tema)

        // El detalle también lo dice.
        await page.locator('[data-respaldo="7"]').click()
        await expect(page.locator('[data-prueba="detalle-motivo-ubicacion"]')).toContainText('No se copió al almacenamiento externo')
        await capturar(page, 'respaldo-detalle', info.project.name, tema)
    })

    test(`routers: clientes por otro router y la casilla de otros NAS (${tema})`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: tema })
        await entrar(page, 'admin@argos.test')
        await page.goto('/routers')
        const tarjeta = page.locator('[data-prueba="nas-distintos"]')
        await expect(tarjeta.locator('[data-prueba="nas-distinto-1"]')).toBeVisible({ timeout: 20_000 })
        await expect(tarjeta.locator('[data-prueba="nas-distintos-modo"]')).toHaveText('Solo se registra')
        await expect(tarjeta).toContainText('1 cliente entra por otro router')
        await expect(tarjeta.getByRole('link', { name: /Ver los servicios de RB-Centro/ })).toHaveAttribute('href', '/servicios?router=1')
        await tarjeta.scrollIntoViewIfNeeded()
        await sinDesborde(page)
        await capturar(page, 'routers-nas-distintos', info.project.name, tema)

        // Ficha del router 1 › Editar: la casilla con su ayuda.
        await page.goto('/routers/1')
        await expect(page.locator('[data-prueba="nas-distinto-1"]')).toBeVisible({ timeout: 20_000 })
        if (info.project.name === 'escritorio') {
            await page.locator('[data-prueba="editar-router"]').first().click()
        }
        else {
            // en el teléfono «Editar» va en el menú de acciones
            await page.locator('[data-prueba="acciones-router-1"]').first().click()
            await page.getByRole('menuitem', { name: 'Editar' }).click()
        }
        const casilla = page.locator('[data-prueba="router-editar-otros-nas"]')
        await casilla.scrollIntoViewIfNeeded()
        await expect(casilla).toContainText('Permitir clientes de otros NAS')
        await expect(casilla).toContainText('Solo si este router comparte clientes con otro concentrador.')
        await capturar(page, 'router-otros-nas', info.project.name, tema)
    })
}
