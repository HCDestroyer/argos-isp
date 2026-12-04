import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * `importacion.corridas`: `hechos` → `fase_hechos` y `total` → `fase_total`. Son conteos del avance de
 * la fase en curso, no dinero: con el nombre `total`, la invariante 10 del auditor
 * (`tests/contabilidad/libro.spec.ts`) los tomaba por un monto guardado como entero.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE importacion.corridas RENAME COLUMN hechos TO fase_hechos;
            ALTER TABLE importacion.corridas RENAME COLUMN total TO fase_total;
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE importacion.corridas RENAME COLUMN fase_hechos TO hechos;
            ALTER TABLE importacion.corridas RENAME COLUMN fase_total TO total;
        `)
    }
}
