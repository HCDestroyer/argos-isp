import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Equipos del cliente por servicio y sus claves (decisión del PM del 4 dic 2026, «Claves de los equipos
 * del cliente»; contrato `equipos-olt-acs.md` §10.15).
 *
 * - `integraciones.equipos_cliente`: los equipos en casa del cliente, uno por rol y servicio
 *   (`antena_cliente`, `router_cliente`, `onu`): marca, modelo, serie, MAC, IP de gestión, puerto,
 *   usuario y la **clave cifrada en reposo** (`cifrar()`, como las credenciales de routers y SmartOLT),
 *   con quién y cuándo se cambió; `unidad_id` del comodato. `version` (409).
 * - Permisos (nombre = acción): `equipos_cliente.agregar`, `equipos_cliente.editar`,
 *   `equipos_cliente.fijar_clave` y `equipos_cliente.ver_clave` (admin y técnico); `equipos_cliente.ver`
 *   (admin, soporte y técnico).
 */

const REQUEST_ID = 'migracion:1796348274990_create_equipos_cliente_table'

const PERMISOS: Record<string, { descripcion: string; roles: string[] }> = {
    'equipos_cliente.ver': {
        descripcion: 'Ver los equipos en casa del cliente (antena, router, ONU) sin sus claves',
        roles: ['admin', 'soporte', 'tecnico'],
    },
    'equipos_cliente.agregar': {
        descripcion: 'Agregar un equipo en casa del cliente a un servicio (antena, router u ONU)',
        roles: ['admin', 'tecnico'],
    },
    'equipos_cliente.editar': {
        descripcion: 'Editar los datos de un equipo en casa del cliente (sin la clave)',
        roles: ['admin', 'tecnico'],
    },
    'equipos_cliente.fijar_clave': {
        descripcion: 'Anotar o cambiar el usuario y la clave de un equipo en casa del cliente (sin verla)',
        roles: ['admin', 'tecnico'],
    },
    'equipos_cliente.ver_clave': {
        descripcion: 'Ver y copiar la clave de un equipo en casa del cliente (queda en la auditoría)',
        roles: ['admin', 'tecnico'],
    },
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE integraciones.equipos_cliente (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                servicio_id bigint NOT NULL REFERENCES core.servicios (id) ON DELETE CASCADE,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                rol text NOT NULL CHECK (rol IN ('antena_cliente', 'router_cliente', 'onu')),
                marca text NULL,
                modelo text NULL,
                serie text NULL,
                mac text NULL,
                ip_gestion text NULL,
                puerto integer NULL CHECK (puerto BETWEEN 1 AND 65535),
                usuario text NULL,
                clave_cifrada text NULL CHECK (clave_cifrada IS NULL OR clave_cifrada LIKE 'v1.%'),
                clave_cambiada_en timestamptz NULL,
                clave_cambiada_por bigint NULL,
                unidad_id bigint NULL,
                version integer NOT NULL DEFAULT 1,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                UNIQUE (servicio_id, rol)
            );
            CREATE INDEX equipos_cliente_serie ON integraciones.equipos_cliente (upper(serie)) WHERE serie IS NOT NULL;
            CREATE INDEX equipos_cliente_mac ON integraciones.equipos_cliente (mac) WHERE mac IS NOT NULL;

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT, UPDATE ON integraciones.equipos_cliente TO argosisp_app;
                    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA integraciones TO argosisp_app;
                END IF;
            END
            $do$;
        `)
        this.defer(async (db) => {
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
                const nombres = async () =>
                    (
                        (await db
                            .from('core.roles_permisos as rp')
                            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
                            .where('rp.role_id', rol.id)
                            .select('p.nombre')) as Array<{ nombre: string }>
                    )
                        .map((f) => f.nombre)
                        .toSorted()
                const antes = await nombres()
                for (const [nombre, p] of Object.entries(PERMISOS)) {
                    if (!p.roles.includes(rol.nombre)) continue
                    await db.rawQuery(
                        `INSERT INTO core.roles_permisos (role_id, permiso_id)
                         SELECT ?, id FROM core.permisos WHERE nombre = ? ON CONFLICT DO NOTHING`,
                        [rol.id, nombre],
                    )
                }
                const despues = await nombres()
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

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS integraciones.equipos_cliente;`)
    }
}
