import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * TR-069 de SmartOLT, segunda tanda (respuestas del PM a §10.8, 3 dic 2026):
 *
 * - `smartolt_instancias.tr069_bloqueado`: la marca `tr069` se apagó a mano y la detección automática
 *   ya no la vuelve a encender (Q1). Encenderla a mano la quita.
 * - `smartolt_instancias.tr069_perfil` y `tr069_interfaz`: el perfil TR-069 de la cuenta (nombre en
 *   SmartOLT) y la interfaz (`wan`, `mgmt`, `dhcp`; null = la de la OLT) con que Argos llama a
 *   `enable_tr069` al aprovisionar una ONT (Q2).
 * - `smartolt_instancias.pppoe_por_tr069`: poner usuario y clave PPPoE en la ONU por el TR-069 de
 *   SmartOLT al aprovisionar, para empresas sin ACS (Q3).
 * - `integraciones.smartolt_tipos_onu`: el catálogo de tipos de ONU de cada cuenta (`get_onu_types`),
 *   leído al probar la cuenta o a pedido, con lo que puede cada modelo (CATV, Wi-Fi, puertos, VoIP,
 *   ruteo) y si es genérico (PM, 3 dic 2026). `equipos_servicio.smartolt_onu_tipo`: el tipo de la ONU
 *   del servicio según SmartOLT (`onu_type_name`); `smartolt_instancias.tipos_onu_sincronizados_en`.
 * - Permiso `smartolt.sincronizar_tipos_onu` (admin).
 * - Permisos `servicios.cambiar_clave_web_equipo` (admin, técnico; Q4) y `servicios.resincronizar_equipo`
 *   (admin, soporte, técnico; Q5), con su diff en `audit.cambios`.
 */

const REQUEST_ID = 'migracion:1796313756809_smartolt_tr069_auto'

const PERMISOS: Record<string, { descripcion: string; roles: string[] }> = {
    'smartolt.sincronizar_tipos_onu': {
        descripcion: 'Leer de SmartOLT los tipos de ONU de una cuenta (modelos y lo que puede cada uno)',
        roles: ['admin'],
    },
    'servicios.cambiar_clave_web_equipo': {
        descripcion:
            'Cambiar el usuario y la clave de la página web de la ONU del cliente por SmartOLT (solo personal)',
        roles: ['admin', 'tecnico'],
    },
    'servicios.resincronizar_equipo': {
        descripcion: 'Volver a aplicar la configuración de SmartOLT en la ONU del cliente (resync)',
        roles: ['admin', 'soporte', 'tecnico'],
    },
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE integraciones.smartolt_instancias
                    ADD COLUMN IF NOT EXISTS tr069_bloqueado boolean NOT NULL DEFAULT false,
                    ADD COLUMN IF NOT EXISTS tr069_perfil text NULL,
                    ADD COLUMN IF NOT EXISTS tr069_interfaz text NULL
                        CHECK (tr069_interfaz IN ('wan', 'mgmt', 'dhcp')),
                    ADD COLUMN IF NOT EXISTS pppoe_por_tr069 boolean NOT NULL DEFAULT false,
                    ADD COLUMN IF NOT EXISTS tipos_onu_sincronizados_en timestamptz NULL;
                ALTER TABLE integraciones.equipos_servicio
                    ADD COLUMN IF NOT EXISTS smartolt_onu_tipo text NULL;

                CREATE TABLE IF NOT EXISTS integraciones.smartolt_tipos_onu (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    instancia_id bigint NOT NULL
                        REFERENCES integraciones.smartolt_instancias (id) ON DELETE CASCADE,
                    smartolt_id text NOT NULL,
                    nombre text NOT NULL,
                    pon_type text NULL,
                    capacidad text NULL,
                    puertos_ethernet integer NOT NULL DEFAULT 0,
                    ssids_wifi integer NOT NULL DEFAULT 0,
                    puertos_voip integer NOT NULL DEFAULT 0,
                    catv boolean NOT NULL DEFAULT false,
                    perfiles_propios boolean NOT NULL DEFAULT false,
                    wifi_radios integer NULL,
                    generica boolean NOT NULL DEFAULT false,
                    presente boolean NOT NULL DEFAULT true,
                    sincronizado_en timestamptz NOT NULL DEFAULT now(),
                    UNIQUE (instancia_id, smartolt_id)
                );
                CREATE INDEX IF NOT EXISTS smartolt_tipos_onu_nombre
                    ON integraciones.smartolt_tipos_onu (instancia_id, lower(nombre));

                DO $do$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                        GRANT SELECT, INSERT, UPDATE, DELETE ON integraciones.smartolt_tipos_onu TO argosisp_app;
                        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA integraciones TO argosisp_app;
                    END IF;
                END
                $do$;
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
                DROP TABLE IF EXISTS integraciones.smartolt_tipos_onu;
                ALTER TABLE integraciones.equipos_servicio DROP COLUMN IF EXISTS smartolt_onu_tipo;
                ALTER TABLE integraciones.smartolt_instancias
                    DROP COLUMN IF EXISTS tipos_onu_sincronizados_en,
                    DROP COLUMN IF EXISTS tr069_bloqueado,
                    DROP COLUMN IF EXISTS tr069_perfil,
                    DROP COLUMN IF EXISTS tr069_interfaz,
                    DROP COLUMN IF EXISTS pppoe_por_tr069;
            `)
        })
    }
}
