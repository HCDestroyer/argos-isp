import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * `origen_contrasena = 'iris'` (contrato Iris 0.17.0, paso Nodo): la contraseña de TV la escribió el
 * técnico en Iris. Argos la conoce (cifrada) igual que una suya; el aviso «Datos de tu TV» lo usa para
 * decidir quién la entrega con `iptv.entrega_credenciales = iris` (sin contraseña de Iris, la manda
 * Argos como si fuera `argos`).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE core.servicios_iptv
                DROP CONSTRAINT IF EXISTS servicios_iptv_origen_contrasena_check,
                DROP CONSTRAINT IF EXISTS servicios_iptv_check,
                ADD CONSTRAINT servicios_iptv_origen_contrasena_check
                    CHECK (origen_contrasena IN ('argos', 'nodo', 'iris')),
                ADD CONSTRAINT servicios_iptv_check
                    CHECK ((origen_contrasena IN ('argos', 'iris')) = (contrasena_cifrada IS NOT NULL))
        `)
    }

    async down() {
        this.schema.raw(`
            UPDATE core.servicios_iptv SET origen_contrasena = 'argos' WHERE origen_contrasena = 'iris';
            ALTER TABLE core.servicios_iptv
                DROP CONSTRAINT IF EXISTS servicios_iptv_origen_contrasena_check,
                DROP CONSTRAINT IF EXISTS servicios_iptv_check,
                ADD CONSTRAINT servicios_iptv_origen_contrasena_check
                    CHECK (origen_contrasena IN ('argos', 'nodo')),
                ADD CONSTRAINT servicios_iptv_check
                    CHECK ((origen_contrasena = 'argos') = (contrasena_cifrada IS NOT NULL))
        `)
    }
}
