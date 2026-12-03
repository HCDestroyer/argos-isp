import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A6 · conexión a la API de otro sistema de gestión para importar (`contratos/importar-otros.md` §6).
 *
 * `importacion.conexiones_origen`: una por empresa y sistema (hoy solo `wisphub`). La clave de API
 * se guarda cifrada con `cifrar()` de `#shared/cifrado` y nunca vuelve por la API. La escriben
 * `importacion.guardar_conexion` y `importacion.probar_conexion`; el comando `importar` la lee.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE SCHEMA IF NOT EXISTS importacion;

            CREATE TABLE importacion.conexiones_origen (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                sistema text NOT NULL CHECK (sistema IN ('wisphub')),
                url text NOT NULL CHECK (url LIKE 'https://%' OR url LIKE 'http://%'),
                api_key_cifrada text NOT NULL CHECK (api_key_cifrada LIKE 'v1.%'),
                version integer NOT NULL DEFAULT 1,
                probado_en timestamptz,
                prueba_ok boolean,
                prueba_error text,
                prueba_servicios integer,
                prueba_latencia_ms integer,
                actualizado_por bigint,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                UNIQUE (empresa_id, sistema)
            );

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT USAGE ON SCHEMA importacion TO argosisp_app;
                    GRANT SELECT, INSERT, UPDATE ON importacion.conexiones_origen TO argosisp_app;
                    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA importacion TO argosisp_app;
                END IF;
            END
            $do$;
        `)
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS importacion.conexiones_origen;`)
    }
}
