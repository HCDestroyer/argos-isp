import { BaseSchema } from '@adonisjs/lucid/schema'
import { uuidV7 } from '#shared/uuid_v7'

/**
 * Directorio de clientes entre varios Argos, fase F1 (contrato Iris 0.20.0 §16 y
 * `contratos/directorio-de-clientes.md` §10).
 *
 * - `core.instalacion`: una fila con el `servidor_uid` de esta instalación (UUID v7 generado aquí, una
 *   sola vez; §16.9). Solo lo cambia `node ace directorio:servidor_uid --regenerar`.
 * - `core.directorio_ajustes`: una fila. `activo` es el rol de directorio (la capacidad
 *   `directorio_clientes` hacia Iris), `expone` el interruptor del servidor dueño (apagado:
 *   `403 directorio_no_expuesto`), el nombre de este servidor y los topes de §16.8.
 * - Servidor dueño: `core.directorio_codigos` (código de conexión de un solo uso, solo su SHA-256) y
 *   `core.directorio_credenciales` (una por directorio que canjeó: usuario técnico, token y secreto de
 *   firma cifrado, empresas, nivel máximo y tope por minuto).
 * - Argos directorio: `core.directorio_servidores` (las conexiones; la fila `propio` es este servidor,
 *   consultado en proceso; el id no se reutiliza) y el alcance por rol y por usuario
 *   (`core.directorio_alcances` y `core.directorio_alcance_opciones`).
 * - `core.zonas.municipio` (Q9): opcional, lo llena el operador; el resultado lleva el de la zona.
 * - Índice de trigramas sobre `core.texto_busqueda(nombre)` para el «nombre contiene» del directorio.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE core.instalacion (
                id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
                servidor_uid uuid NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE core.directorio_ajustes (
                id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
                activo boolean NOT NULL DEFAULT false,
                expone boolean NOT NULL DEFAULT false,
                nombre_servidor text NOT NULL DEFAULT 'Este servidor'
                    CHECK (char_length(nombre_servidor) BETWEEN 1 AND 80),
                busquedas_persona_minuto integer NOT NULL DEFAULT 30 CHECK (busquedas_persona_minuto BETWEEN 1 AND 10000),
                busquedas_persona_dia integer NOT NULL DEFAULT 300 CHECK (busquedas_persona_dia BETWEEN 1 AND 100000),
                lecturas_persona_minuto integer NOT NULL DEFAULT 60 CHECK (lecturas_persona_minuto BETWEEN 1 AND 10000),
                busquedas_conector_minuto integer NOT NULL DEFAULT 300 CHECK (busquedas_conector_minuto BETWEEN 1 AND 100000),
                version integer NOT NULL DEFAULT 1,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            );
            INSERT INTO core.directorio_ajustes (id) VALUES (1);

            CREATE TABLE core.directorio_codigos (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                codigo_sha256 text NOT NULL UNIQUE,
                empresas bigint[] NOT NULL CHECK (cardinality(empresas) > 0),
                nivel_maximo text NOT NULL CHECK (nivel_maximo IN ('resultado', 'basica', 'servicios')),
                limite_por_minuto integer NOT NULL CHECK (limite_por_minuto BETWEEN 1 AND 100000),
                vence_en timestamptz NOT NULL,
                usado_en timestamptz,
                anulado_en timestamptz,
                creado_por bigint REFERENCES core.usuarios (id),
                created_at timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE core.directorio_credenciales (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                codigo_id bigint NOT NULL UNIQUE REFERENCES core.directorio_codigos (id),
                usuario_id bigint NOT NULL REFERENCES core.usuarios (id),
                token_api_id bigint NOT NULL UNIQUE REFERENCES core.tokens_api (id),
                secreto_firma_cifrado text NOT NULL,
                directorio_nombre text NOT NULL,
                directorio_url_base text NOT NULL,
                directorio_version_argos text,
                directorio_contrato text,
                empresas bigint[] NOT NULL CHECK (cardinality(empresas) > 0),
                nivel_maximo text NOT NULL CHECK (nivel_maximo IN ('resultado', 'basica', 'servicios')),
                limite_por_minuto integer NOT NULL CHECK (limite_por_minuto BETWEEN 1 AND 100000),
                revocada_en timestamptz,
                motivo_revocacion text CHECK (motivo_revocacion IN ('dueno', 'directorio', 'uid_regenerado')),
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE core.directorio_servidores (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                propio boolean NOT NULL DEFAULT false,
                nombre text NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 80),
                url_base text,
                servidor_uid uuid,
                credencial_cifrada text,
                secreto_firma_cifrado text,
                conexion_remota_id bigint,
                version_argos text,
                contrato_directorio text,
                empresas jsonb NOT NULL DEFAULT '[]'::jsonb,
                nivel_maximo text NOT NULL DEFAULT 'servicios'
                    CHECK (nivel_maximo IN ('resultado', 'basica', 'servicios')),
                limite_por_minuto integer,
                sin_acceso_motivo text CHECK (sin_acceso_motivo IN ('credencial_revocada', 'no_expuesto', 'uid_cambiado')),
                sin_acceso_desde timestamptz,
                uid_rechazado text,
                conectado_por bigint REFERENCES core.usuarios (id),
                dado_de_baja_en timestamptz,
                dado_de_baja_por bigint REFERENCES core.usuarios (id),
                version integer NOT NULL DEFAULT 1,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT directorio_servidores_remoto_completo CHECK (
                    propio OR (url_base IS NOT NULL AND servidor_uid IS NOT NULL
                        AND credencial_cifrada IS NOT NULL AND secreto_firma_cifrado IS NOT NULL)
                ),
                CONSTRAINT directorio_servidores_propio_vacio CHECK (
                    NOT propio OR (url_base IS NULL AND servidor_uid IS NULL AND credencial_cifrada IS NULL
                        AND dado_de_baja_en IS NULL)
                )
            );
            CREATE UNIQUE INDEX directorio_servidores_uid_vivo ON core.directorio_servidores (servidor_uid)
                WHERE dado_de_baja_en IS NULL AND NOT propio;
            CREATE UNIQUE INDEX directorio_servidores_un_propio ON core.directorio_servidores (propio) WHERE propio;
            INSERT INTO core.directorio_servidores (propio, nombre) VALUES (true, 'Este servidor');

            CREATE TABLE core.directorio_alcances (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                sujeto_tipo text NOT NULL CHECK (sujeto_tipo IN ('rol', 'usuario')),
                sujeto_id bigint NOT NULL,
                servidor_id bigint NOT NULL REFERENCES core.directorio_servidores (id),
                empresa_id bigint NOT NULL CHECK (empresa_id > 0),
                nivel text NOT NULL CHECK (nivel IN ('resultado', 'basica', 'servicios', 'ninguno')),
                created_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT directorio_alcances_unico UNIQUE (sujeto_tipo, sujeto_id, servidor_id, empresa_id),
                CONSTRAINT directorio_alcances_ninguno_usuario CHECK (nivel <> 'ninguno' OR sujeto_tipo = 'usuario')
            );
            CREATE INDEX directorio_alcances_sujeto ON core.directorio_alcances (sujeto_tipo, sujeto_id);

            CREATE TABLE core.directorio_alcance_opciones (
                sujeto_tipo text NOT NULL CHECK (sujeto_tipo IN ('rol', 'usuario')),
                sujeto_id bigint NOT NULL,
                excluir_propio boolean,
                version integer NOT NULL DEFAULT 1,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (sujeto_tipo, sujeto_id)
            );

            ALTER TABLE core.zonas ADD COLUMN municipio text
                CHECK (municipio IS NULL OR char_length(municipio) BETWEEN 1 AND 100);

            DO $do$
            DECLARE
                esquema_trgm text;
            BEGIN
                SELECT n.nspname INTO esquema_trgm
                  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
                 WHERE e.extname = 'pg_trgm';
                IF esquema_trgm IS NOT NULL THEN
                    EXECUTE format(
                        'CREATE INDEX clientes_nombre_busqueda_trgm ON core.clientes USING gin (core.texto_busqueda(nombre) %I.gin_trgm_ops)',
                        esquema_trgm);
                END IF;
            END
            $do$;
        `)
        this.defer(async (db) => {
            await db.rawQuery(`INSERT INTO core.instalacion (id, servidor_uid) VALUES (1, ?::uuid)`, [
                uuidV7(),
            ])
        })
    }

    async down() {
        this.schema.raw(`
            DROP INDEX IF EXISTS core.clientes_nombre_busqueda_trgm;
            ALTER TABLE core.zonas DROP COLUMN IF EXISTS municipio;
            DROP TABLE IF EXISTS core.directorio_alcance_opciones;
            DROP TABLE IF EXISTS core.directorio_alcances;
            DROP TABLE IF EXISTS core.directorio_servidores;
            DROP TABLE IF EXISTS core.directorio_credenciales;
            DROP TABLE IF EXISTS core.directorio_codigos;
            DROP TABLE IF EXISTS core.directorio_ajustes;
            DROP TABLE IF EXISTS core.instalacion;
        `)
    }
}
