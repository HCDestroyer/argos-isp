import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Paso Nodo del aprovisionamiento (`contratos/nodo-iptv.md` §7, contrato Iris 0.17.0 §12.2; N-A6):
 *
 * - `iptv` (jsonb): el paso de un servicio con IPTV. `{ usuario, envios[], desde }`: el usuario de TV
 *   pedido por Iris (o null), los envíos a Nodo de los que se lee el resultado y cuándo se encolaron.
 *   null = el aprovisionamiento no tiene paso Nodo (servicio sin IPTV o un Iris < 0.17.0).
 * - `iptv_contrasena_cifrada`: la contraseña de TV que escribió el técnico, cifrada como la clave Wi-Fi
 *   y borrada al usarla (al terminar, siempre vacía: CHECK).
 * - `tipo`: `instalacion` (el de siempre) o `iptv` (reintento **solo** del paso Nodo, sin ONU ni
 *   comodato, sobre un servicio ya activo).
 * - `codigo_nodo`: el `code` del problema con que Nodo rechazó el alta (causa `nodo_rechazo`).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE integraciones.aprovisionamientos
                ADD COLUMN tipo text NOT NULL DEFAULT 'instalacion' CHECK (tipo IN ('instalacion', 'iptv')),
                ADD COLUMN iptv jsonb,
                ADD COLUMN iptv_contrasena_cifrada text,
                ADD COLUMN codigo_nodo text,
                ADD CONSTRAINT aprovisionamientos_iptv_contrasena_borrada
                    CHECK (estado = 'en_proceso' OR iptv_contrasena_cifrada IS NULL)
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE integraciones.aprovisionamientos
                DROP CONSTRAINT IF EXISTS aprovisionamientos_iptv_contrasena_borrada,
                DROP COLUMN IF EXISTS codigo_nodo,
                DROP COLUMN IF EXISTS iptv_contrasena_cifrada,
                DROP COLUMN IF EXISTS iptv,
                DROP COLUMN IF EXISTS tipo
        `)
    }
}
