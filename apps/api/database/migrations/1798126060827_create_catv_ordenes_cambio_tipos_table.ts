import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Contrato Iris 0.15.1 §13.4: `cambiar-tipo` enciende o apaga el CATV con una orden explícita del motor
 * de CATV (`integraciones.catv_ordenes`), con origen nuevo `cambio_tipo`. Solo amplía la lista del CHECK.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE integraciones.catv_ordenes DROP CONSTRAINT IF EXISTS catv_ordenes_origen_check;
                ALTER TABLE integraciones.catv_ordenes ADD CONSTRAINT catv_ordenes_origen_check
                    CHECK (origen IN ('estado_cambiado', 'reintento', 'cambio_via', 'cambio_tipo'));
            `)
        })
    }

    async down() {
        this.defer(async (db) => {
            await db.rawQuery(`
                DELETE FROM integraciones.catv_ordenes WHERE origen = 'cambio_tipo';
                ALTER TABLE integraciones.catv_ordenes DROP CONSTRAINT IF EXISTS catv_ordenes_origen_check;
                ALTER TABLE integraciones.catv_ordenes ADD CONSTRAINT catv_ordenes_origen_check
                    CHECK (origen IN ('estado_cambiado', 'reintento', 'cambio_via'));
            `)
        })
    }
}
