import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Rediseño de Redes (decisión del PM, 17 dic 2026):
 * - `network.redes_ipv4.gestion`: red de gestión (antenas y equipos propios). No se entrega a
 *   servicios de clientes ni suma en sus cifras. Una red es de clientes, pública o de gestión
 *   (`uso` en la API): nunca pública y de gestión a la vez.
 * - `network.routers.ipv6_desactivado`: «No usar IPv6 en este router»; apaga los avisos de IPv6
 *   del direccionamiento.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE network.redes_ipv4
                ADD COLUMN gestion boolean NOT NULL DEFAULT false,
                ADD CONSTRAINT redes_ipv4_uso_unico CHECK (NOT (gestion AND publica));
            ALTER TABLE network.routers
                ADD COLUMN ipv6_desactivado boolean NOT NULL DEFAULT false;
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE network.routers DROP COLUMN ipv6_desactivado;
            ALTER TABLE network.redes_ipv4
                DROP CONSTRAINT redes_ipv4_uso_unico,
                DROP COLUMN gestion;
        `)
    }
}
