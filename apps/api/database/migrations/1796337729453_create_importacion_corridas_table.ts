import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A6 · importar desde el panel (`contratos/importar-otros.md` §7; tableros `Pend1203Importar*`,
 * aprobados por el PM el 3 dic 2026).
 *
 * - `importacion.archivos`: el volcado SQL (Mikrowisp, SmartISP) y el CSV de saldos a favor (WispHub)
 *   que sube el panel. El contenido vive en el almacenamiento compartido (`COMPROBANTES_DIR`,
 *   subcarpeta `importacion/`, CLAUDE.md §14), nunca en la base; la fila guarda la ruta relativa,
 *   el tamaño y el sha256. Un archivo sirve para la vista previa y para la importación real.
 * - `importacion.corridas`: cada corrida pedida desde el panel (`importacion.correr`), con su avance
 *   (`fase`, `hechos`, `total`) y el reporte JSON. Una sola corrida en cola o corriendo por empresa
 *   (índice único parcial): el job de BullMQ además toma un lock por corrida.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE SCHEMA IF NOT EXISTS importacion;

            CREATE TABLE importacion.archivos (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                tipo text NOT NULL CHECK (tipo IN ('volcado', 'saldos_a_favor')),
                nombre text NOT NULL,
                ruta text NOT NULL UNIQUE,
                tamano bigint NOT NULL CHECK (tamano > 0),
                sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
                subido_por bigint NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            );
            CREATE INDEX archivos_empresa ON importacion.archivos (empresa_id, id DESC);

            CREATE TABLE importacion.corridas (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                origen text NOT NULL CHECK (origen IN ('mikrowisp', 'smartisp', 'wisphub')),
                en_seco boolean NOT NULL,
                desde date NULL,
                inferir_redes smallint NULL CHECK (inferir_redes BETWEEN 16 AND 30),
                aceptar_claves_nuevas boolean NOT NULL DEFAULT false,
                volcado_id bigint NULL REFERENCES importacion.archivos (id),
                saldos_a_favor_id bigint NULL REFERENCES importacion.archivos (id),
                estado text NOT NULL DEFAULT 'en_cola'
                    CHECK (estado IN ('en_cola', 'corriendo', 'terminada', 'fallida')),
                fase text NULL,
                fase_detalle text NULL,
                hechos integer NULL,
                total integer NULL,
                avance_en timestamptz NULL,
                reporte jsonb NULL,
                error_codigo text NULL,
                error text NULL,
                creada_por bigint NULL,
                request_id text NULL,
                iniciada_en timestamptz NULL,
                terminada_en timestamptz NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                CHECK ((origen = 'wisphub') = (volcado_id IS NULL)),
                CHECK (saldos_a_favor_id IS NULL OR origen = 'wisphub')
            );
            CREATE UNIQUE INDEX corridas_una_activa_por_empresa
                ON importacion.corridas (empresa_id) WHERE estado IN ('en_cola', 'corriendo');
            CREATE INDEX corridas_empresa ON importacion.corridas (empresa_id, id DESC);
            CREATE INDEX corridas_pendientes ON importacion.corridas (estado) WHERE estado IN ('en_cola', 'corriendo');

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT USAGE ON SCHEMA importacion TO argosisp_app;
                    GRANT SELECT, INSERT ON importacion.archivos TO argosisp_app;
                    GRANT SELECT, INSERT, UPDATE ON importacion.corridas TO argosisp_app;
                    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA importacion TO argosisp_app;
                END IF;
            END
            $do$;
        `)
    }

    async down() {
        this.schema.raw(`
            DROP TABLE IF EXISTS importacion.corridas;
            DROP TABLE IF EXISTS importacion.archivos;
        `)
    }
}
