import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Vencimiento opcional de los tokens de API (auditoría de seguridad 2026-12, NUC-3;
 * `docs/seguridad/auditoria-2026-12/nucleo.md`).
 *
 * - `vence_en`: se fija al crear el token y no cambia. null = no vence: los tokens que ya existen
 *   quedan así, sin cortar ninguna integración. Un token vencido responde 401 `token_vencido`.
 * - `ultimo_uso` ya existía (lo actualiza el guard como mucho una vez por minuto, sin auditoría).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE core.tokens_api ADD COLUMN vence_en timestamptz;
            COMMENT ON COLUMN core.tokens_api.vence_en IS
                'Vencimiento opcional fijado al crear el token; null = no vence';
        `)
    }

    async down() {
        this.schema.raw(`ALTER TABLE core.tokens_api DROP COLUMN vence_en`)
    }
}
