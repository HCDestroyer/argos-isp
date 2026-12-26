import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Rendimiento del dashboard: los eventos ya no refrescan las vistas `billing.resumen_*` una por una.
 * `ConsumidorResumenes` solo marca la vista como `pendiente` y el ejecutor del grupo `resumenes`
 * refresca una vez por lote lo que quedó marcado (`refrescarPendientes`). Sin TTL: la marca es la
 * invalidación explícita; `pedido_en` dice desde cuándo espera.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE billing.resumenes_refrescos
                ADD COLUMN pendiente boolean NOT NULL DEFAULT false,
                ADD COLUMN pedido_en timestamptz;
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE billing.resumenes_refrescos
                DROP COLUMN IF EXISTS pedido_en,
                DROP COLUMN IF EXISTS pendiente;
        `)
    }
}
