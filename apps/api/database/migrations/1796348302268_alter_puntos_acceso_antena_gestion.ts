import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Gestión de la antena de la torre (decisión del PM, 4 dic 2026): puerto, usuario y contraseña
 * cifrada en reposo (formato `v1`, `AAA_PPP_KEY`, igual que `network.routers.api_password`). La
 * contraseña nunca sale en la vista: solo `tiene_clave`; se lee con `puntos_acceso.ver_clave`.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE network.puntos_acceso_antena
                    ADD COLUMN puerto_gestion integer CHECK (puerto_gestion BETWEEN 1 AND 65535),
                    ADD COLUMN usuario_gestion text
                        CHECK (usuario_gestion IS NULL OR length(usuario_gestion) BETWEEN 1 AND 100),
                    ADD COLUMN contrasena_gestion text CHECK (contrasena_gestion IS NULL OR contrasena_gestion LIKE 'v1.%');
            `)
        })
    }

    async down() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE network.puntos_acceso_antena
                    DROP COLUMN IF EXISTS contrasena_gestion,
                    DROP COLUMN IF EXISTS usuario_gestion,
                    DROP COLUMN IF EXISTS puerto_gestion;
            `)
        })
    }
}
