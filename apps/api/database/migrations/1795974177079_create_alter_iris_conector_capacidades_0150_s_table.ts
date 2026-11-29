import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Contrato Iris 0.15.0 §4.6 y §13 (G1 a G3): las marcas que Iris declara en sus `capacidades`
 * (`tipo_servicio`, `corte_manual`, `mensajeria[]`), leídas **solo** de
 * `GET <iris>/api/v1/integraciones/argosisp/capacidades`.
 *
 * - `capacidades_iris` (jsonb o null): `{ contrato_iris, capacidades }` tal como quedaron normalizadas
 *   en la última lectura que cambió algo (`#integraciones/iris/capacidades_iris`). null = nunca leídas:
 *   Argos actúa como con un Iris < 0.15.0 (todas las marcas en false).
 * - `capacidades_iris_en`: cuándo se guardó esa lectura (solo cambia con el contenido, con su diff en
 *   `audit.cambios`).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE integraciones.iris_conector
                ADD COLUMN capacidades_iris jsonb,
                ADD COLUMN capacidades_iris_en timestamptz
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE integraciones.iris_conector
                DROP COLUMN IF EXISTS capacidades_iris,
                DROP COLUMN IF EXISTS capacidades_iris_en
        `)
    }
}
