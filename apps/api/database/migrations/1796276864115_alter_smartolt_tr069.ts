import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * TR-069 de SmartOLT (decisión del PM, 3 dic 2026: cambia P3 de `contratos/equipos-olt-acs.md`, §10).
 *
 * - `smartolt_instancias.tr069`: la cuenta usa el servidor TR-069 integrado de SmartOLT (lo marca quien
 *   administra la instancia). Sin él, Argos nunca pide a SmartOLT Wi-Fi ni diagnóstico TR-069.
 * - `equipos_servicio.smartolt_tr069` y `smartolt_tr069_leido_en`: lo último que dijo SmartOLT del TR-069
 *   de esa ONU (`activo`, `sin_conexion`, `apagado`, `no_integrado`). Es lo que se observó, no una caché
 *   que decida: cada operación vuelve a leer `get_onu_details` antes de escribir en la ONU.
 * - `equipos_perfiles.authorization_preset_nombre`: el nombre del preset en SmartOLT (P4, PM 3 dic 2026),
 *   guardado junto al número cuando el perfil se eligió por nombre.
 * - Permisos `servicios.cambiar_wifi_equipo`, `servicios.reiniciar_equipo` y `servicios.restaurar_equipo`
 *   para `admin`, `soporte` y `tecnico` (restaurar: `admin` y `tecnico`), con su diff en `audit.cambios`.
 */

const REQUEST_ID = 'migracion:1796276864115_smartolt_tr069'

const PERMISOS: Record<string, { descripcion: string; roles: string[] }> = {
    'servicios.cambiar_wifi_equipo': {
        descripcion:
            'Cambiar desde el panel el nombre o la clave del Wi-Fi del equipo del cliente (TR-069 de SmartOLT o ACS)',
        roles: ['admin', 'soporte', 'tecnico'],
    },
    'servicios.reiniciar_equipo': {
        descripcion: 'Reiniciar la ONU del cliente por SmartOLT',
        roles: ['admin', 'soporte', 'tecnico'],
    },
    'servicios.restaurar_equipo': {
        descripcion:
            'Restaurar la ONU del cliente a valores de fábrica por SmartOLT (borra su configuración)',
        roles: ['admin', 'tecnico'],
    },
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE integraciones.smartolt_instancias
                    ADD COLUMN IF NOT EXISTS tr069 boolean NOT NULL DEFAULT false;
                ALTER TABLE integraciones.equipos_servicio
                    ADD COLUMN IF NOT EXISTS smartolt_tr069 text NULL
                        CHECK (smartolt_tr069 IN ('activo', 'sin_conexion', 'apagado', 'no_integrado')),
                    ADD COLUMN IF NOT EXISTS smartolt_tr069_leido_en timestamptz NULL;
                ALTER TABLE integraciones.equipos_perfiles
                    ADD COLUMN IF NOT EXISTS authorization_preset_nombre text NULL;
            `)
            for (const [nombre, p] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, p.descripcion],
                )
            }
            const roles = (await db
                .from('core.roles')
                .whereIn('nombre', ['admin', 'soporte', 'tecnico'])
                .select('id', 'nombre')) as Array<{ id: number; nombre: string }>
            for (const rol of roles) {
                const antes = await this.permisosDeRol(db, Number(rol.id))
                for (const [nombre, p] of Object.entries(PERMISOS)) {
                    if (!p.roles.includes(rol.nombre)) continue
                    await db.rawQuery(
                        `INSERT INTO core.roles_permisos (role_id, permiso_id)
                         SELECT ?, id FROM core.permisos WHERE nombre = ? ON CONFLICT DO NOTHING`,
                        [rol.id, nombre],
                    )
                }
                const despues = await this.permisosDeRol(db, Number(rol.id))
                if (despues.join() !== antes.join()) {
                    await db.rawQuery(
                        `INSERT INTO audit.cambios (entidad_tipo, entidad_id, campo, antes, despues, actor_tipo, request_id)
                         VALUES ('rol', ?, 'permisos', ?::jsonb, ?::jsonb, 'sistema', ?)`,
                        [rol.id, JSON.stringify(antes), JSON.stringify(despues), REQUEST_ID],
                    )
                }
            }
        })
    }

    private async permisosDeRol(db: QueryClientContract, rolId: number): Promise<string[]> {
        const filas = (await db
            .from('core.roles_permisos as rp')
            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
            .where('rp.role_id', rolId)
            .select('p.nombre')) as Array<{ nombre: string }>
        return filas.map((f) => f.nombre).toSorted()
    }

    async down() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE integraciones.equipos_servicio
                    DROP COLUMN IF EXISTS smartolt_tr069,
                    DROP COLUMN IF EXISTS smartolt_tr069_leido_en;
                ALTER TABLE integraciones.smartolt_instancias DROP COLUMN IF EXISTS tr069;
                ALTER TABLE integraciones.equipos_perfiles DROP COLUMN IF EXISTS authorization_preset_nombre;
            `)
        })
    }
}
