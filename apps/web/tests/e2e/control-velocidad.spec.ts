import { expect, test } from '@playwright/test'
import { entrar } from './ayudas'

/**
 * Control de velocidad por capas y «Sincronizar plan» (`contratos/control-velocidad.md`), en
 * escritorio y teléfono: el editor deshabilita lo que no combina con el porqué, la vista previa sale
 * antes de aplicar, «Reconectar ahora» pide confirmación y el plan se sincroniza con su resumen.
 */
test('router: editar por capas, revisar la vista previa y aplicar con «Reconectar ahora» confirmado', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/routers')
    await page.locator('[data-prueba="acciones-router-1"]').click({ timeout: 30_000 })
    await page.getByRole('menuitem', { name: /Control de velocidad/ }).click()
    const panel = page.getByRole('dialog', { name: /Velocidad · RB-Centro/ })
    await expect(panel.locator('[data-prueba="control-actual"] [data-tipo="pppoe"]')).toContainText('RADIUS por sesión · Por plan · Por defecto')
    await panel.locator('[data-prueba="abrir-cambio-control"]').click()

    const modal = page.getByRole('dialog', { name: /Control de velocidad · RB-Centro/ })
    const tipoCola = modal.locator('[data-prueba="capa-tipo-cola"]')
    // PCQ no sirve en la cola de un solo cliente: se ve deshabilitado con el porqué.
    await expect(tipoCola.getByRole('radio', { name: 'PCQ' })).toBeDisabled()
    // Tablero RedRouterFicha: cada tipo de cola es una ficha con su «?»; el porqué sale en la
    // explicación de abajo (y en el título de la ficha tachada).
    await expect(tipoCola.getByRole('radio', { name: 'PCQ' })).toHaveAttribute('title', /^No disponible: PCQ reparte entre varios clientes/)
    await tipoCola.getByRole('button', { name: 'Cómo funciona PCQ' }).click()
    const explicacion = modal.locator('[data-prueba="explicacion-cola"]')
    await expect(explicacion).toContainText('No disponible aquí')
    await expect(explicacion).toContainText('Por qué no: PCQ reparte entre varios clientes')
    await expect(modal.locator('[data-prueba="revisar-estrategia"]')).toBeDisabled()
    await tipoCola.getByRole('radio', { name: 'CAKE' }).click()
    await modal.locator('[data-prueba="revisar-estrategia"]').click()

    await expect(modal.locator('[data-prueba="vista-previa-estrategia"]')).toBeVisible()
    await expect(modal.locator('[data-prueba="previa-crear"]')).toContainText('argosisp-cake')
    await modal.locator('[data-prueba="abrir-avanzadas"]').click()
    await modal.getByRole('checkbox', { name: 'Reconectar ahora' }).click()
    await expect(modal.locator('[data-prueba="aviso-reconectar"]')).toContainText('Se desconectarán')
    await expect(modal.locator('[data-prueba="aplicar-estrategia"]')).toBeDisabled()
    await modal.getByRole('checkbox', { name: /Entiendo que esos clientes/ }).click()
    await modal.locator('[data-prueba="aplicar-estrategia"]').click()
    await expect(modal).toBeHidden()
    await expect(page.getByText('RB-Centro: control de velocidad cambiado', { exact: true })).toBeVisible()
    await expect(panel.locator('[data-prueba="control-actual"] [data-tipo="pppoe"]')).toContainText('CAKE')
})

test('router con RouterOS 6: CAKE y fq_codel deshabilitados con el porqué', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/routers')
    await page.locator('[data-prueba="acciones-router-2"]').click({ timeout: 30_000 })
    await page.getByRole('menuitem', { name: /Control de velocidad/ }).click()
    await page.getByRole('dialog', { name: /Velocidad · CCR-Mixco/ }).locator('[data-prueba="abrir-cambio-control"]').click()
    const modal = page.getByRole('dialog', { name: /Control de velocidad · CCR-Mixco/ })
    // CCR-Mixco usa árbol con PCQ (solo PCQ); con RADIUS por sesión queda la regla de la versión.
    await modal.locator('[data-prueba="capa-aplicacion"]').getByRole('radio', { name: 'RADIUS por sesión' }).click()
    const tipoCola = modal.locator('[data-prueba="capa-tipo-cola"]')
    await expect(tipoCola.getByRole('radio', { name: 'SFQ' })).toBeEnabled()
    await expect(tipoCola.getByRole('radio', { name: 'CAKE' })).toBeDisabled()
    await expect(tipoCola.getByRole('radio', { name: 'fq_codel' })).toBeDisabled()
    await tipoCola.getByRole('button', { name: 'Cómo funciona CAKE' }).click()
    const explicacion = modal.locator('[data-prueba="explicacion-cola"]')
    await expect(explicacion).toContainText('No disponible aquí')
    await expect(explicacion).toContainText('Por qué no: Requiere RouterOS 7; este router tiene 6.49.10 (long-term).')
    await tipoCola.getByRole('button', { name: 'Cómo funciona fq_codel' }).click()
    await expect(explicacion).toContainText('Por qué no: Requiere RouterOS 7; este router tiene 6.49.10 (long-term).')
})

test('plan: «Sincronizar plan» con el resumen por router; el router sin API dice «Solo RADIUS»', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/planes/1')
    await page.locator('[data-prueba="sincronizar-plan"]').click()
    const modal = page.getByRole('dialog', { name: /Sincronizar/ })
    await modal.locator('[data-prueba="sincronizar-confirmar"]').click()
    const resumen = modal.locator('[data-prueba="sincronizar-resumen"]')
    await expect(resumen).toContainText('Plan sincronizado')
    await expect(modal.locator('tr', { has: page.locator('[data-router="1"]') })).toContainText('Al día')
    await expect(modal.locator('[data-prueba="sin-api-3"]')).toContainText('Solo RADIUS')
})

test('probar conexión: el chequeo de corte con sus pasos, comandos y «Reconciliar ahora» con vista previa', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await page.goto('/routers')
    await page.locator('[data-prueba="acciones-router-1"]').click({ timeout: 30_000 })
    await page.getByRole('menuitem', { name: /Probar conexión/ }).click()
    const prueba = page.getByRole('dialog', { name: /Probar conexión · RB-Centro/ })
    const corte = prueba.locator('[data-chequeo="corte"]')
    await expect(corte.locator('[data-prueba="corte-resumen"]')).toContainText('no vería la página de corte')
    await expect(corte.locator('[data-corte="reglas"]')).toContainText('Reconciliar ahora» lo deja como debe estar')
    await expect(corte.locator('[data-corte="reglas"] [data-prueba="comandos-routeros"]')).toContainText('/ip firewall nat add')
    await expect(corte.locator('[data-corte="reglas"] [data-prueba="copiar-comandos"]')).toBeVisible()
    await expect(corte.locator('[data-prueba="corte-limites"]')).toContainText('IPv6 no se redirige')
    await corte.locator('[data-prueba="corte-reconciliar"]').click()

    const modal = page.getByRole('dialog', { name: /Reconciliar ahora · RB-Centro/ })
    await expect(modal.locator('[data-prueba="reconciliar-grupo-corte"]')).toContainText('argosisp:top corte')
    await modal.locator('[data-prueba="reconciliar-confirmar"]').click()
    // El modal sigue el trabajo (en cola, aplicando) hasta que termina y dice qué hizo.
    await expect(modal.locator('[data-prueba="reconciliar-resultado"]')).toContainText(/Listo: \d+ cambios? aplicados? en el router|El router ya estaba como debe/, { timeout: 15_000 })
    await modal.getByRole('button', { name: 'Cerrar', exact: true }).last().click()
    await prueba.locator('[data-prueba="probar-de-nuevo"]').click()
    await expect(corte.locator('[data-prueba="corte-resumen"]')).toContainText('ve la página de corte')
    await expect(prueba.locator('[data-prueba="prueba-resumen"]')).toContainText('Todo en orden')
})

test('router con un plan de 570 clientes: la vista previa avisa que el padre se parte en grupos', async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    // Fixtures: RB-Centro con 570 servicios PPPoE más en el plan 1 (`CLAVE_PLAN_MASIVO`). Contra la API
    // real se necesita un router con un plan así (`contratos/control-velocidad.md` §14.3).
    await page.evaluate(() => localStorage.setItem('argos_fixtures_plan_masivo', '1'))
    try {
        await page.goto('/routers')
        await page.locator('[data-prueba="acciones-router-1"]').click({ timeout: 30_000 })
        await page.getByRole('menuitem', { name: /Control de velocidad/ }).click()
        const panel = page.getByRole('dialog', { name: /Velocidad · RB-Centro/ })
        await panel.locator('[data-prueba="abrir-cambio-control"]').click()
        const modal = page.getByRole('dialog', { name: /Control de velocidad · RB-Centro/ })
        await modal.locator('[data-prueba="capa-padre"]').getByRole('radio', { name: 'Router → plan → cliente' }).click()
        // La cola del plan es una para PPPoE e IP estática (`plan_consistente`): el mismo padre en todos.
        const igual = modal.locator('[data-prueba="igual-para-todos"]')
        if (await igual.isVisible()) {
            await igual.click()
        }
        await modal.locator('[data-prueba="revisar-estrategia"]').click()

        await expect(modal.locator('[data-prueba="vista-previa-estrategia"]')).toBeVisible()
        const advertencia = modal.locator('[data-advertencia="padre_en_grupos"]')
        await expect(advertencia).toHaveCount(1)
        await expect(advertencia).toContainText(/^plan 1: un solo padre tendría \d+ elementos en el target y RouterOS acepta hasta 128; el padre se parte en \d+ grupos \(argosisp-plan-1-g1 … argosisp-plan-1-g\d+\)/)
        await expect(advertencia).toContainText('nadie se desconecta por esto')
        // Como las demás advertencias: ícono de alerta y color de advertencia.
        await expect(advertencia.locator('[class*="triangle-alert"]')).toBeVisible()
        // Sin desbordes a 390 px: el texto largo con los nombres de las colas se parte.
        const desborde = await modal.locator('[data-prueba="vista-previa-estrategia"]').evaluate(el => el.scrollWidth - el.clientWidth)
        expect(desborde).toBeLessThanOrEqual(1)
        const carpeta = process.env.CAPTURAS_DIR
        if (carpeta) {
            await advertencia.scrollIntoViewIfNeeded()
            await page.screenshot({ path: `${carpeta}/padre-en-grupos-${test.info().project.name}.png` })
        }
    }
    finally {
        await page.evaluate(() => localStorage.removeItem('argos_fixtures_plan_masivo'))
    }
})
