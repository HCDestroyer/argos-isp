import { assert } from '@japa/assert'
import { apiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import type { Config } from '@japa/runner/types'
import { pluginAdonisJS } from '@japa/plugin-adonisjs'
import testUtils from '@adonisjs/core/services/test_utils'
import { rastrearRechazos } from '#tests/rechazos'
import { vigilarSalida } from '#tests/salida'

/**
 * Las pruebas corren contra Postgres real (BD de `.env.test` o variables del entorno).
 * Al iniciar: rollback completo + migraciones + seed, para partir de un esquema limpio.
 * Las tablas de ledger y audit son inmutables, así que no se truncan: cada prueba usa datos únicos.
 *
 * `rastrearRechazos` escribe en stderr la pila completa y la prueba en curso de cada promesa
 * rechazada o excepción sin manejar (`tests/rechazos.ts`); la corrida falla igual que sin él.
 */
export const plugins: Config['plugins'] = [assert(), apiClient(), pluginAdonisJS(app), rastrearRechazos()]

export const runnerHooks: Required<Pick<Config, 'setup' | 'teardown'>> = {
    setup: [
        async () => {
            const ace = await app.container.make('ace')
            const rollback = await ace.exec('migration:rollback', ['--batch=0', '--force'])
            if (rollback.exitCode) throw rollback.error ?? new Error('Falló migration:rollback')
            const migrate = await ace.exec('migration:run', ['--force'])
            if (migrate.exitCode) throw migrate.error ?? new Error('Falló migration:run')
            const seed = await ace.exec('db:seed', [])
            if (seed.exitCode) throw seed.error ?? new Error('Falló db:seed')
        },
    ],
    // Va antes de `app.terminate()` (bin/test.ts): si la app ya cerró y algo sigue vivo, sale igual.
    teardown: [() => vigilarSalida()],
}

export const configureSuite: Config['configureSuite'] = (suite) => {
    suite.setup(() => testUtils.httpServer().start())
}
