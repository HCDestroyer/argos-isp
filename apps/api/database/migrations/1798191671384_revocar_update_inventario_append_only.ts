import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * INF-16 de la auditoría de seguridad 2026-12: las tablas de inventario que son de solo agregar (tienen
 * el trigger `BEFORE DELETE OR UPDATE` → `rechazar_modificacion`) conservaban el UPDATE que el
 * `ALTER DEFAULT PRIVILEGES IN SCHEMA inventario` (`1795110394155`) le da a `argosisp_app`. El trigger
 * ya impedía modificarlas y la aplicación no es dueña (no puede quitarlo); esto quita además el
 * privilegio, para que el GRANT diga lo mismo que el trigger (como el libro y `audit.*`).
 *
 * Ningún camino de la API las actualiza: solo INSERT (los `ON CONFLICT DO NOTHING` no piden UPDATE) y
 * SELECT sin `FOR UPDATE`. Lo vigila `tests/operacion/roles_base_datos.spec.ts`.
 *
 * Sin el rol (instalación sin privilegio para crearlo) no hace nada, como `1760900000011`.
 */
const TABLAS = [
    'inventario.alertas_tecnico',
    'inventario.avisos_recuperacion',
    'inventario.cambios_equipo',
    'inventario.contactos_recuperacion',
    'inventario.intentos_recuperacion',
    'inventario.unidades_historial',
].join(', ')

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    REVOKE UPDATE ON ${TABLAS} FROM argosisp_app;
                END IF;
            END $$;
        `)
    }

    async down() {
        this.schema.raw(`
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT UPDATE ON ${TABLAS} TO argosisp_app;
                END IF;
            END $$;
        `)
    }
}
