import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { elegirEmpresa, entrar } from './ayudas'

/**
 * Tableros `Pend1210ImportarCsv*` (aprobados por el PM el 10 dic 2026) contra los fixtures fieles a la
 * API (`contratos/importar-otros.md` §7.2): Importar › «Otro sistema · Excel o CSV» con el sistema de
 * origen y su aviso, un archivo por entidad con su estado y su decimal, los errores 413 y 422 en su
 * fila con «Reintentar», la vista previa con «Problemas de formato» y el resumen por archivo, y la
 * importación real con el nombre del sistema en la isla. Escritorio (1280) y teléfono (390), claro y
 * oscuro, sin desbordarse a lo ancho.
 */

async function capturar(page: Page, nombre: string): Promise<void> {
    const proyecto = test.info().project.name
    for (const tema of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: tema })
        await page.waitForTimeout(150)
        await page.screenshot({ path: `test-results/capturas-pend1210/${proyecto}-${nombre}-${tema === 'light' ? 'claro' : 'oscuro'}.png` })
        const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(ancho, `${nombre} en ${tema} no se desborda`).toBeLessThanOrEqual(0)
    }
    await page.emulateMedia({ colorScheme: 'light' })
}

function escritorio(): boolean {
    return test.info().project.name === 'escritorio'
}

function csv(nombre: string, texto: string) {
    return { name: nombre, mimeType: 'text/csv', buffer: Buffer.from(texto, 'utf8') }
}

const ROUTERS = { name: 'routers.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('PK') }
const PLANES = csv('planes.csv', 'id,nombre,precio,bajada,subida,iva\n1,Hogar 10,150.00,10M,5M,12\n2,Hogar 20,"1,250.00",20M,10M,12\n')
const CLIENTES_MAL = csv('clientes.csv', 'id,nombre_cliente,email\n1,Rosa Méndez,rosa@correo.gt\n')
const CLIENTES = csv('clientes.csv', 'id,nombre,email\n1,Rosa Méndez,rosa@correo.gt\n2,,pedro@correo.gt\n3,Ana López,ana@\n4,Carlos Ajú,carlos@correo.gt\n')
const SERVICIOS = csv('servicios.csv', 'id,cliente_id,router_id,plan_id,user_ppp,mac\n1,1,1,1,rosa,AA:BB:CC:DD:EE:FF\n2,3,1,2,ana,AA:BB\n3,4,2,1,carlos,\n')
const FACTURAS = csv('facturas.csv', 'id,cliente_id,total,pagado,vence\n10,1,"1,250",0,2026-01-31\n11,1,150.00,150.00,31/02/2025\n12,3,Q1 250,0,2026-02-28\n13,4,300.00,0,2026-03-31\n')
const PAGOS_XLS = { name: 'pagos.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('xls') }

/** Las filas que se ven: la tabla si la tarjeta es ancha; si no (teléfono, o junto a Ajustes), la lista. */
function filas(page: Page): Locator {
    return page.locator('[data-prueba="csv-tabla"], [data-prueba="csv-lista-movil"]').filter({ visible: true })
}

function estado(page: Page, entidad: string): Locator {
    return filas(page).locator(`[data-prueba="csv-estado-${entidad}"]`)
}

function botonVistaPrevia(page: Page): Locator {
    return page.locator(escritorio() ? '[data-prueba="importar-vista-previa"]' : '[data-prueba="importar-vista-previa-movil"]')
}

test.beforeEach(async ({ page }) => {
    await entrar(page, 'admin@argos.test')
    await elegirEmpresa(page, 'ArgosNet')
})

test('Importar por Excel o CSV: sistema, archivos con su estado y decimal, 413 y 422 en su fila, vista previa con problemas de formato e importar', async ({ page }) => {
    // Precalentar: la primera carga puede recargar la página mientras el servidor de desarrollo
    // optimiza sus módulos; antes de tocar nada se espera a que todo cargue (vista previa, avance y
    // resultado vienen en el mismo módulo), así la corrida real de más abajo no se pierde.
    await page.goto('/configuracion/respaldos/importar')
    await expect(page.locator('[data-prueba="importar-conexion"]')).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(page.locator('[data-prueba="importar-conexion"]')).toBeVisible()

    // 1 · Origen: la cuarta tarjeta.
    await page.locator('[data-prueba="importar-origen"]').getByText('Otro sistema · Excel o CSV').click()
    if (!escritorio()) {
        await capturar(page, 'csv-1-origen')
        await page.locator('[data-prueba="importar-seguir"]').click()
    }

    // 2 · Conexión: el sistema con su nombre y el aviso de que ya se importó por consola.
    const conexion = page.locator('[data-prueba="importar-conexion"]')
    await expect(botonVistaPrevia(page)).toBeDisabled()
    if (escritorio()) {
        await expect(page.locator('[data-prueba="importar-csv-motivo"]')).toHaveText('Sube al menos routers, planes, clientes y servicios.')
    }
    await conexion.getByRole('textbox', { name: 'Nombre del sistema' }).fill('Gestión Pro')
    await expect(conexion).toContainText('gestion_pro')
    await expect(conexion.locator('[data-prueba="csv-ya-importado"]')).toContainText('Ya importaste de «Gestión Pro» por consola.')
    await expect(estado(page, 'clientes')).toHaveAttribute('data-estado', 'falta')
    await expect(estado(page, 'redes')).toHaveAttribute('data-estado', 'sin_subir')
    if (escritorio()) {
        await capturar(page, 'csv-2-sin-subir')
    }

    // Soltar varios a la vez: se reconocen por su nombre. A clientes.csv le falta «nombre».
    await conexion.locator('[data-prueba="csv-soltar"]').setInputFiles([ROUTERS, PLANES, CLIENTES_MAL, SERVICIOS, FACTURAS])
    await expect(estado(page, 'routers')).toHaveAttribute('data-estado', 'listo')
    await expect(estado(page, 'planes')).toHaveAttribute('data-estado', 'aviso')
    await expect(estado(page, 'clientes')).toHaveAttribute('data-estado', 'faltan_columnas')
    await expect(estado(page, 'servicios')).toHaveAttribute('data-estado', 'aviso')
    await expect(estado(page, 'facturas')).toHaveAttribute('data-estado', 'filas_problemas')
    await expect(botonVistaPrevia(page)).toBeDisabled()
    const motivo = page.locator(escritorio() ? '[data-prueba="importar-csv-motivo"]' : '[data-prueba="importar-csv-motivo-movil"]')
    await expect(motivo).toContainText('Falta la columna «nombre» en clientes.csv. Las filas con problemas no detienen')

    // 422: un .xls de Excel 97 no se lee; queda en su fila con «Reintentar».
    await conexion.locator('[data-prueba="csv-soltar"]').setInputFiles(PAGOS_XLS)
    await expect(estado(page, 'pagos')).toHaveAttribute('data-estado', 'error')
    await expect(filas(page).locator('[data-prueba="csv-accion-pagos"]').getByRole('button', { name: /Reintentar/ })).toBeVisible()
    await expect(filas(page)).toContainText('Es un Excel 97 (.xls)')

    // 413: más de 50 MB (se reconoce por su nombre y la API lo rechaza).
    const carpeta = mkdtempSync(join(tmpdir(), 'argos-csv-'))
    const grande = join(carpeta, 'promesas.csv')
    writeFileSync(grande, Buffer.alloc(50 * 1024 * 1024 + 1, 'a'))
    await conexion.locator('[data-prueba="csv-soltar"]').setInputFiles(grande)
    await expect(estado(page, 'promesas')).toHaveAttribute('data-estado', 'error', { timeout: 30_000 })
    await expect(filas(page)).toContainText('El archivo pasa del máximo de 50 MB')

    // clientes.csv corregido en su fila: ya se puede ver la vista previa; las filas con problemas no la detienen.
    await filas(page).locator('[data-prueba="csv-subir-clientes"]').setInputFiles(CLIENTES)
    await expect(estado(page, 'clientes')).toHaveAttribute('data-estado', 'filas_problemas')
    await expect(botonVistaPrevia(page)).toBeEnabled()

    // Decimal por archivo: con coma, facturas.csv se revisa otra vez.
    const decimalFacturas = filas(page).locator('[data-prueba="csv-decimal-facturas"]')
    await decimalFacturas.locator('[data-decimal="coma"]').click()
    await expect(decimalFacturas.locator('[data-decimal="coma"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(filas(page).locator('[data-prueba="csv-estado-facturas"]')).toHaveAttribute('data-estado', 'filas_problemas')
    await page.locator('#csv-archivos-titulo').scrollIntoViewIfNeeded()
    await capturar(page, 'csv-2-archivos')

    // 3 · Vista previa: resumen por archivo y «Problemas de formato».
    await botonVistaPrevia(page).click()
    const revisar = page.locator('[data-prueba="importar-revisar"]')
    await expect(revisar).toBeVisible({ timeout: 40_000 })
    await expect(revisar).toContainText('Archivos de «Gestión Pro»')
    if (escritorio()) {
        await capturar(page, 'csv-3-resumen')
    }
    await expect(revisar).toContainText('routers.xlsx')
    await expect(revisar).toContainText('No subiste redes.csv')
    await revisar.getByRole('tab', { name: escritorio() ? /Problemas de formato/ : /Formato/ }).click()
    const formato = revisar.locator('[data-prueba="vista-formato"]')
    await expect(formato.locator('[data-prueba="formato-aviso"]')).toContainText('filas no entran')
    await expect(formato).toContainText('facturas.csv')
    await expect(formato).toContainText('«Q1 250»')
    await formato.locator('[data-filtro="no_entran"]').click()
    await expect(formato).not.toContainText('Entra sin el dato')
    await capturar(page, 'csv-3-problemas-formato')

    // Importar: un router del archivo no está en Argos; «Importar igual» y confirmar (nivel 1).
    const importar = page.locator(escritorio() ? '[data-prueba="importar-confirmar-abrir"]' : '[data-prueba="importar-confirmar-abrir-movil"]')
    await expect(importar).toBeDisabled()
    await page.locator('[data-prueba="importar-igual"]').click()
    await importar.click()
    const dialogo = page.getByRole('dialog')
    await expect(dialogo).toContainText('«Gestión Pro»')
    await expect(dialogo).toContainText('Gestión Pro (gestion_pro)')
    if (escritorio()) {
        await capturar(page, 'csv-3-confirmar')
    }
    await dialogo.getByRole('button', { name: /^Importar \d+ servicios$/ }).click()

    // 4 · Importando y 5 · Resultado: la isla dice el nombre del sistema.
    await expect(page.locator('[data-prueba="isla-texto"]')).toContainText('Gestión Pro', { timeout: 30_000 })
    await capturar(page, 'csv-4-importando')
    await expect(page.locator('[data-prueba="importar-resultado"]')).toBeVisible({ timeout: 60_000 })
})
