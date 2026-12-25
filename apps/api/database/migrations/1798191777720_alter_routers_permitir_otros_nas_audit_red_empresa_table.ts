import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Auditoría de seguridad dic-2026, segunda ronda (A2):
 * - `network.routers.permitir_otros_nas` (RADIUS-9): por defecto un NAS solo autoriza y reporta
 *   accounting de los `user_ppp` de sus propios servicios. Con true, los clientes de este router
 *   pueden entrar también por otro NAS registrado (redes con varios concentradores que comparten
 *   clientes).
 * - `audit.red.empresa_id` (resto de INF-12): empresa de las filas sin servicio (SmartOLT y ACS de una
 *   instancia, rechazos de un NAS). `GET /red/eventos` filtra por ella. Las filas anteriores quedan con
 *   null (`audit.*` es inmutable): sin servicio ni router, solo las ve quien tiene alcance global.
 * - `audit.red.tipo` admite `radius` (Access-Reject y accounting ignorado por `nas_distinto`).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE network.routers
                ADD COLUMN permitir_otros_nas boolean NOT NULL DEFAULT false;
            ALTER TABLE audit.red ADD COLUMN IF NOT EXISTS empresa_id bigint;
            ALTER TABLE audit.red DROP CONSTRAINT red_tipo_check;
            ALTER TABLE audit.red ADD CONSTRAINT red_tipo_check
                CHECK (tipo IN ('coa', 'disconnect', 'routeros', 'smartolt', 'genieacs', 'radius'));
        `)
    }

    async down() {
        // audit.red es inmutable: la columna y el tipo `radius` se quedan (puede haber filas con ellos).
        this.schema.raw(`
            ALTER TABLE network.routers DROP COLUMN permitir_otros_nas;
        `)
    }
}
