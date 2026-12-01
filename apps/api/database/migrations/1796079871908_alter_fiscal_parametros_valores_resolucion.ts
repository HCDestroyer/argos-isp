import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Resolución de la SAT de un valor de parámetro (`fiscal.marcar_agente_retenedor`, caso del PM del
 * 30 nov 2026): número y fecha de la designación como agente de retención del IVA, ambos opcionales.
 * Solo se llena en `agente_retencion_iva`; la tabla sigue siendo de solo inserción.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE fiscal.parametros_valores
                ADD COLUMN resolucion jsonb,
                ADD CONSTRAINT parametros_valores_resolucion CHECK (
                    resolucion IS NULL OR (
                        jsonb_typeof(resolucion) = 'object'
                        AND resolucion -> 'numero' IS NOT NULL AND resolucion -> 'fecha' IS NOT NULL
                        AND (resolucion->>'numero' IS NOT NULL OR resolucion->>'fecha' IS NOT NULL)
                    )
                );
            COMMENT ON COLUMN fiscal.parametros_valores.resolucion IS
                'Resolución de la SAT { numero, fecha } (cada uno o null); hoy solo en agente_retencion_iva';
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE fiscal.parametros_valores
                DROP CONSTRAINT IF EXISTS parametros_valores_resolucion,
                DROP COLUMN IF EXISTS resolucion;
        `)
    }
}
