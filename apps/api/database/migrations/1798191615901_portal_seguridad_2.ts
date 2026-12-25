import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Segunda ronda de seguridad del portal (auditoría dic. 2026, `docs/seguridad/auditoria-2026-12/portal.md`).
 *
 * - `core.portal_codigos.proposito` (PORTAL-4): `acceso` es el código de siempre (`POST /portal/codigo`);
 *   `contrasena_defecto` lo envía `POST /portal/entrar` cuando el cliente entra con la contraseña que la
 *   empresa da a todos. Al verificarlo, la sesión queda obligada a fijar una contraseña propia. Las filas
 *   existentes quedan `acceso` (una instalación existente se actualiza sin cambiar nada).
 * - `core.codigos_corte.entregado_sin_sesion_en` (PORTAL-2): cuándo `GET /portal/destino-corte` entregó el
 *   código a una IP que no estaba en una sesión PPPoE vigente del servicio (router `ip_estatica` o
 *   `dhcp_fija`). Con la marca, «Ver mi cuenta» con ese código exige lo mismo que por IP. Los códigos
 *   existentes quedan sin marca.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE core.portal_codigos
                ADD COLUMN proposito text NOT NULL DEFAULT 'acceso'
                    CHECK (proposito IN ('acceso', 'contrasena_defecto'));
            ALTER TABLE core.codigos_corte ADD COLUMN entregado_sin_sesion_en timestamptz;
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE core.codigos_corte DROP COLUMN IF EXISTS entregado_sin_sesion_en;
            ALTER TABLE core.portal_codigos DROP COLUMN IF EXISTS proposito;
        `)
    }
}
