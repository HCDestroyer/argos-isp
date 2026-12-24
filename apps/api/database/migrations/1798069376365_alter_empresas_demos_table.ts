import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Empresa de demostración dentro de una instalación real (decisión del PM vía Iris, 23 dic 2026;
 * `app/operacion/README.md`, «Empresa demo»).
 *
 * - `es_demo`: solo se fija al crear la empresa por `demo:operacion --empresa-demo` y nunca cambia
 *   (el disparador rechaza cualquier UPDATE que la toque, también desde SQL). Con ella, nada sale a
 *   personas ni a equipos reales (`#shared/empresa_demo`).
 * - `demo_cargada_en`: fin de la carga de la demo. Los webhooks a Iris y Horus descartan los eventos
 *   de la empresa ocurridos antes (la historia inventada); lo de después sí sale. Solo en una
 *   empresa demo (CHECK).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE core.empresas
                ADD COLUMN es_demo boolean NOT NULL DEFAULT false,
                ADD COLUMN demo_cargada_en timestamptz,
                ADD CONSTRAINT empresas_demo_cargada_check CHECK (es_demo OR demo_cargada_en IS NULL);

            CREATE INDEX empresas_es_demo ON core.empresas (id) WHERE es_demo;

            CREATE FUNCTION core.empresas_es_demo_inmutable() RETURNS trigger
                LANGUAGE plpgsql AS $$
            BEGIN
                IF NEW.es_demo IS DISTINCT FROM OLD.es_demo THEN
                    RAISE EXCEPTION 'core.empresas.es_demo no cambia después de crear la empresa (empresa %)', OLD.id
                        USING ERRCODE = 'check_violation';
                END IF;
                RETURN NEW;
            END
            $$;

            CREATE TRIGGER empresas_es_demo_inmutable
                BEFORE UPDATE OF es_demo ON core.empresas
                FOR EACH ROW EXECUTE FUNCTION core.empresas_es_demo_inmutable();
        `)
    }

    async down() {
        this.schema.raw(`
            DROP TRIGGER IF EXISTS empresas_es_demo_inmutable ON core.empresas;
            DROP FUNCTION IF EXISTS core.empresas_es_demo_inmutable();
            DROP INDEX IF EXISTS core.empresas_es_demo;
            ALTER TABLE core.empresas
                DROP CONSTRAINT IF EXISTS empresas_demo_cargada_check,
                DROP COLUMN IF EXISTS demo_cargada_en,
                DROP COLUMN IF EXISTS es_demo;
        `)
    }
}
