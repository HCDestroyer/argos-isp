import { BaseSchema } from '@adonisjs/lucid/schema'
import logger from '@adonisjs/core/services/logger'
import { limpiarErroresGuardados } from '#shared/limpiar_errores_guardados'

/**
 * A1 · Limpia el SQL viejo de las columnas de error (PM, 17 dic 2026). Solo datos, sin DDL.
 *
 * Reescribe con `limpiarTextoError` / `limpiarErroresEnValor` (la misma función de la API) los
 * errores guardados antes de #452 que traían la consulta, sus parámetros o el `detail` de Postgres.
 * Lista de columnas y reglas en `app/shared/limpiar_errores_guardados.ts`: nunca `audit.*` ni
 * `ledger.*`, ni tablas con trigger de inmutabilidad; solo la columna de error, por lotes e
 * idempotente. Registra en el log cuántas filas cambió por columna (sin contenido).
 *
 * `down` no restaura nada: el texto viejo no se guarda en ningún lado (es justo lo que se quita).
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (cliente) => {
            const conteo = await limpiarErroresGuardados(cliente)
            const total = Object.values(conteo).reduce((a, b) => a + b, 0)
            logger.info({ conteo, total }, 'limpieza de errores guardados: filas cambiadas por columna')
        })
    }

    async down() {
        // sin vuelta atrás: el SQL viejo no se conserva
    }
}
