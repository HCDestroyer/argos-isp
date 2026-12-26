import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A2 (rendimiento): `GET /routers/:id/resumen-sesiones` pregunta por cada servicio si tuvo una
 * sesión terminada en o después de `desde` (`servicio_id = ? AND fin >= ?`). Sin este índice esa
 * condición, escrita antes como `fin IS NULL OR fin >= ?`, acababa en una lectura completa de
 * `network.sesiones` (4 M de filas: 140-300 ms por llamada). Las abiertas siguen con
 * `sesiones_servicio_activa`.
 *
 * `CONCURRENTLY` (fuera de transacción): la tabla recibe el accounting de todos los routers y un
 * `CREATE INDEX` normal bloquearía sus escrituras mientras se construye.
 */
export default class extends BaseSchema {
    static disableTransactions = true

    async up() {
        this.schema.raw(
            'CREATE INDEX CONCURRENTLY IF NOT EXISTS sesiones_servicio_fin ON network.sesiones (servicio_id, fin)',
        )
    }

    async down() {
        this.schema.raw('DROP INDEX CONCURRENTLY IF EXISTS network.sesiones_servicio_fin')
    }
}
