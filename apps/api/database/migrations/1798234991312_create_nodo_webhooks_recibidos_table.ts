import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Auditoría de seguridad 2026-12, INF-6: llamadas firmadas de Nodo vistas (`integraciones/nodo/firma_entrante.ts`).
 *
 * Una fila por contenido firmado (método, ruta, `X-Webhook-Timestamp` y cuerpo) de cada empresa, con el
 * `X-Webhook-Id` y la clave efectiva con que llegó (`Idempotency-Key` o, sin ella, el id). La misma firma
 * con otra clave es una repetición (409 `firma_repetida`): Nodo vuelve a firmar en cada reintento, con otra
 * hora. La repetición de la misma clave la resuelve la reserva de `core.idempotency_keys` (contrato §3). Pasada la ventana de ±5 min la firma ya
 * no vale, así que el middleware borra las filas de más de una hora: no es una caché con vencimiento, la
 * ventana de la firma es la que decide.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                CREATE TABLE IF NOT EXISTS integraciones.nodo_webhooks_recibidos (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                    firma_sha256 char(64) NOT NULL,
                    webhook_id text NOT NULL CHECK (char_length(webhook_id) BETWEEN 1 AND 200),
                    -- Idempotency-Key con que llegó (o el id, si no vino)
                    clave text NOT NULL CHECK (char_length(clave) BETWEEN 1 AND 255),
                    recibido_en timestamptz NOT NULL DEFAULT now(),
                    CONSTRAINT nodo_webhooks_recibidos_firma UNIQUE (empresa_id, firma_sha256)
                );
                CREATE INDEX IF NOT EXISTS nodo_webhooks_recibidos_recibido
                    ON integraciones.nodo_webhooks_recibidos (recibido_en);

                DO $do$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                        GRANT SELECT, INSERT, DELETE ON integraciones.nodo_webhooks_recibidos TO argosisp_app;
                        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA integraciones TO argosisp_app;
                    END IF;
                END
                $do$;
            `)
        })
    }

    async down() {
        this.defer(async (db) => {
            await db.rawQuery(`DROP TABLE IF EXISTS integraciones.nodo_webhooks_recibidos`)
        })
    }
}
