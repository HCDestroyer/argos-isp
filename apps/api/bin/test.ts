/*
|--------------------------------------------------------------------------
| Pruebas (Japa)
|--------------------------------------------------------------------------
|
| Se ejecuta con `node ace test`. Las pruebas corren contra Postgres real
| (ver `.env.test` y `tests/bootstrap.ts`).
|
*/
process.env.NODE_ENV = 'test'

import 'reflect-metadata'
import { Ignitor, prettyPrintError } from '@adonisjs/core'
import { configure, processCLIArgs, run } from '@japa/runner'
import { readdir } from 'node:fs/promises'

const APP_ROOT = new URL('../', import.meta.url)

/**
 * Archivos de prueba en orden alfabético fijo. Japa los busca con fast-glob, que recorre las carpetas
 * en paralelo y no ordena: el orden cambiaba entre corridas (en CI `integraciones/` corría a veces
 * antes que `core/`) y una prueba que dependía de lo que dejó otro archivo fallaba solo a veces y no
 * se podía repetir. Con el orden fijo, la corrida de CI se repite igual en local. Reemplaza el glob
 * de `adonisrc.ts`, que busca los mismos archivos (todo `.spec.ts` bajo `tests/`).
 */
const ARCHIVOS_PRUEBA = /\.spec\.(ts|js)$/

async function archivosDePrueba(): Promise<URL[]> {
    const raiz = new URL('tests/', APP_ROOT)
    const archivos = await readdir(raiz, { recursive: true })
    return archivos
        .map((archivo) => archivo.split('\\').join('/'))
        .filter((archivo) => ARCHIVOS_PRUEBA.test(archivo))
        .sort()
        .map((archivo) => new URL(archivo, raiz))
}

const IMPORTER = (filePath: string) => {
    if (filePath.startsWith('./') || filePath.startsWith('../')) {
        return import(new URL(filePath, APP_ROOT).href)
    }
    return import(filePath)
}

new Ignitor(APP_ROOT, { importer: IMPORTER })
    .tap((app) => {
        app.booting(async () => {
            await import('#start/env')
        })
        app.listen('SIGTERM', () => app.terminate())
        app.listenIf(app.managedByPm2, 'SIGINT', () => app.terminate())
    })
    .testRunner()
    .configure(async (app) => {
        const { runnerHooks, ...config } = await import('../tests/bootstrap.js')

        processCLIArgs(process.argv.splice(2))
        configure({
            ...app.rcFile.tests,
            suites: app.rcFile.tests.suites.map((suite) => ({ ...suite, files: archivosDePrueba })),
            ...config,
            ...{
                setup: runnerHooks.setup,
                teardown: runnerHooks.teardown.concat([() => app.terminate()]),
            },
        })
    })
    .run(() => run())
    .catch((error) => {
        process.exitCode = 1
        prettyPrintError(error)
    })
