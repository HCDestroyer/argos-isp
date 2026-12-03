import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * IPv4 de cada servicio de un movimiento de punto de acceso (`contratos/antenas.md` §8, tablero
 * `Pend1203AntenaMovimiento`): la que tenía al crearse el movimiento y la que quedó al moverlo.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE network.puntos_acceso_movimientos_servicios
                    ADD COLUMN ipv4_anterior inet,
                    ADD COLUMN ipv4_nueva inet;
                UPDATE network.puntos_acceso_movimientos_servicios ms
                   SET ipv4_nueva = (SELECT a.ip FROM network.ipv4_asignaciones a
                                      WHERE a.servicio_id = ms.servicio_id AND a.fin IS NULL LIMIT 1)
                 WHERE ms.resultado = 'movido';
            `)
        })
    }

    async down() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE network.puntos_acceso_movimientos_servicios
                    DROP COLUMN IF EXISTS ipv4_anterior,
                    DROP COLUMN IF EXISTS ipv4_nueva;
            `)
        })
    }
}
