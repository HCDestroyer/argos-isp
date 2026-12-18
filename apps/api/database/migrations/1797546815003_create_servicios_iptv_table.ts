import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * IPTV con Nodo, lado de A1 (`contratos/nodo-iptv.md` 0.4.4 §4.2, §5, §7; pedidos N-A2, N-A3, N-A4, N-A5).
 *
 * - `core.servicios_iptv`: credenciales de TV de cada servicio con IPTV (`iptv` o `mixto` con IPTV). El
 *   usuario (§7: `^[a-z0-9._-]{4,32}$`, único por Nodo: lo revisa la acción entre las empresas que
 *   comparten el Nodo) y la contraseña cifrada (`v1.`), o null cuando se ligó un abonado de Nodo y la
 *   contraseña se puso allí (`origen_contrasena = 'nodo'`). Guarda además el `abonado_id` de Nodo, el
 *   primer ingreso, lo último calculado para Nodo (`datos_nodo`: nombre, contacto, zona y plan;
 *   `estado_nodo` y `aviso_mora`), si el alta con credenciales ya se encoló y `actualizado_en` (la
 *   conciliación de Nodo filtra por él).
 * - `network.planes`: `pantallas`, `equipos_max` (null = Nodo usa `pantallas + 2`) y `grupos` (ids de
 *   grupos de canales de Nodo) de los planes con IPTV (§5).
 * - `integraciones.equipos_cliente`: rol `decodificador` (N-A5). Varios por servicio, con el `equipo_id`
 *   de Nodo como llave (`nodo_equipo_id`), `modo`, `tipo_dispositivo`, `habilitado_en`,
 *   `ultima_conexion`, `estado_nodo` y `revocado_en`. Los demás roles siguen siendo uno por servicio.
 * - `core.servicios_sin_pppoe_exigir_ipv4` deja fuera los servicios de cable (sin router ni IP, T2 de
 *   `contratos/tipos-servicio.md`).
 * - Permisos `iptv.*`, `planes.sincronizar_nodo`, `nodo.generar_token` y `nodo.revocar_token` (el seed
 *   de ACL los sincroniza igual).
 */

const REQUEST_ID = 'migracion:1797546815003_create_servicios_iptv_table'

const PERMISOS: Record<string, { descripcion: string; roles: string[] }> = {
    'iptv.ver': {
        descripcion:
            'Nodo (IPTV): leer los servicios con IPTV para conciliar (usuario de integración de Nodo)',
        roles: ['admin'],
    },
    'iptv.reportar': {
        descripcion: 'Nodo (IPTV): avisar equipos habilitados, configurados o revocados y el primer ingreso',
        roles: ['admin'],
    },
    'iptv.solicitar': {
        descripcion:
            'Nodo (IPTV): pedir un restablecimiento de credenciales o ligar un abonado de Nodo a un servicio',
        roles: ['admin'],
    },
    'iptv.ver_credenciales': {
        descripcion: 'Ver la contraseña de TV (IPTV) de un servicio (queda auditado)',
        roles: ['admin', 'soporte'],
    },
    'iptv.restablecer_credenciales': {
        descripcion: 'Restablecer la contraseña de TV (IPTV) de un servicio y mandarla a Nodo',
        roles: ['admin', 'soporte'],
    },
    'planes.sincronizar_nodo': {
        descripcion: 'Volver a mandar a Nodo (IPTV) un plan con IPTV («Reintentar» en la pantalla del plan)',
        roles: ['admin', 'tecnico'],
    },
    'nodo.generar_token': {
        descripcion: 'Generar el token atk_ del usuario de integración de Nodo (IPTV); solo admin',
        roles: ['admin'],
    },
    'nodo.revocar_token': {
        descripcion: 'Revocar un token del usuario de integración de Nodo (IPTV)',
        roles: ['admin'],
    },
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                CREATE TABLE IF NOT EXISTS core.servicios_iptv (
                    servicio_id bigint PRIMARY KEY REFERENCES core.servicios (id) ON DELETE CASCADE,
                    usuario text NOT NULL CHECK (usuario ~ '^[a-z0-9._-]{4,32}$'),
                    contrasena_cifrada text NULL CHECK (contrasena_cifrada IS NULL OR contrasena_cifrada LIKE 'v1.%'),
                    origen_contrasena text NOT NULL DEFAULT 'argos' CHECK (origen_contrasena IN ('argos', 'nodo')),
                    abonado_id text NULL,
                    vinculado_en timestamptz NULL,
                    primer_ingreso_en timestamptz NULL,
                    credenciales_cambiadas_en timestamptz NOT NULL DEFAULT now(),
                    datos_nodo jsonb NULL,
                    estado_nodo text NULL CHECK (estado_nodo IN ('pendiente', 'activo', 'corte', 'baja')),
                    aviso_mora boolean NOT NULL DEFAULT false,
                    credenciales_enviadas boolean NOT NULL DEFAULT false,
                    actualizado_en timestamptz NOT NULL DEFAULT now(),
                    created_at timestamptz NOT NULL DEFAULT now(),
                    updated_at timestamptz NOT NULL DEFAULT now(),
                    CHECK ((origen_contrasena = 'argos') = (contrasena_cifrada IS NOT NULL))
                );
                CREATE INDEX IF NOT EXISTS servicios_iptv_usuario ON core.servicios_iptv (usuario);
                CREATE INDEX IF NOT EXISTS servicios_iptv_actualizado ON core.servicios_iptv (actualizado_en, servicio_id);

                ALTER TABLE network.planes
                    ADD COLUMN IF NOT EXISTS pantallas smallint NULL CHECK (pantallas BETWEEN 1 AND 100),
                    ADD COLUMN IF NOT EXISTS equipos_max smallint NULL CHECK (equipos_max BETWEEN 1 AND 200),
                    ADD COLUMN IF NOT EXISTS grupos jsonb NOT NULL DEFAULT '[]'::jsonb
                        CHECK (jsonb_typeof(grupos) = 'array');

                ALTER TABLE integraciones.equipos_cliente
                    DROP CONSTRAINT IF EXISTS equipos_cliente_rol_check,
                    DROP CONSTRAINT IF EXISTS equipos_cliente_servicio_id_rol_key,
                    ADD CONSTRAINT equipos_cliente_rol_check
                        CHECK (rol IN ('antena_cliente', 'router_cliente', 'onu', 'decodificador')),
                    ADD COLUMN IF NOT EXISTS nodo_equipo_id text NULL,
                    ADD COLUMN IF NOT EXISTS modo text NULL CHECK (modo IN ('stb', 'app')),
                    ADD COLUMN IF NOT EXISTS tipo_dispositivo text NULL,
                    ADD COLUMN IF NOT EXISTS habilitado_en timestamptz NULL,
                    ADD COLUMN IF NOT EXISTS ultima_conexion timestamptz NULL,
                    ADD COLUMN IF NOT EXISTS estado_nodo text NULL
                        CHECK (estado_nodo IN ('habilitado', 'configurado', 'revocado')),
                    ADD COLUMN IF NOT EXISTS revocado_en timestamptz NULL,
                    ADD CONSTRAINT equipos_cliente_decodificador_llave
                        CHECK ((rol = 'decodificador') = (nodo_equipo_id IS NOT NULL));
                CREATE UNIQUE INDEX IF NOT EXISTS equipos_cliente_uno_por_rol
                    ON integraciones.equipos_cliente (servicio_id, rol) WHERE rol <> 'decodificador';
                CREATE UNIQUE INDEX IF NOT EXISTS equipos_cliente_decodificador
                    ON integraciones.equipos_cliente (servicio_id, nodo_equipo_id) WHERE rol = 'decodificador';
                CREATE INDEX IF NOT EXISTS equipos_cliente_nodo_equipo
                    ON integraciones.equipos_cliente (nodo_equipo_id) WHERE nodo_equipo_id IS NOT NULL;

                -- cable sin router (T2, \`contratos/tipos-servicio.md\` §2): no tiene IP ni PPPoE
                CREATE OR REPLACE FUNCTION core.servicios_sin_pppoe_exigir_ipv4(p_servicio_id bigint)
                RETURNS void
                LANGUAGE plpgsql
                AS $fn$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM core.servicios s
                         WHERE s.id = p_servicio_id
                           AND s.tipo_conexion <> 'pppoe'
                           AND s.tipo_servicio <> 'cable'
                           AND s.estado NOT IN ('retirado', 'pendiente_instalacion')
                           AND NOT EXISTS (
                               SELECT 1 FROM network.ipv4_asignaciones a
                                WHERE a.servicio_id = s.id AND a.fin IS NULL
                           )
                    ) THEN
                        RAISE EXCEPTION 'El servicio % no es PPPoE y no tiene IPv4 asignada', p_servicio_id
                            USING ERRCODE = 'check_violation', CONSTRAINT = 'servicios_sin_pppoe_ipv4';
                    END IF;
                END;
                $fn$;

                DO $do$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                        GRANT SELECT, INSERT, UPDATE, DELETE ON core.servicios_iptv TO argosisp_app;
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
                DROP TABLE IF EXISTS core.servicios_iptv;
                ALTER TABLE network.planes
                    DROP COLUMN IF EXISTS pantallas,
                    DROP COLUMN IF EXISTS equipos_max,
                    DROP COLUMN IF EXISTS grupos;
                DELETE FROM integraciones.equipos_cliente WHERE rol = 'decodificador';
                DROP INDEX IF EXISTS integraciones.equipos_cliente_uno_por_rol;
                DROP INDEX IF EXISTS integraciones.equipos_cliente_decodificador;
                DROP INDEX IF EXISTS integraciones.equipos_cliente_nodo_equipo;
                ALTER TABLE integraciones.equipos_cliente
                    DROP CONSTRAINT IF EXISTS equipos_cliente_decodificador_llave,
                    DROP CONSTRAINT IF EXISTS equipos_cliente_rol_check,
                    DROP COLUMN IF EXISTS nodo_equipo_id,
                    DROP COLUMN IF EXISTS modo,
                    DROP COLUMN IF EXISTS tipo_dispositivo,
                    DROP COLUMN IF EXISTS habilitado_en,
                    DROP COLUMN IF EXISTS ultima_conexion,
                    DROP COLUMN IF EXISTS estado_nodo,
                    DROP COLUMN IF EXISTS revocado_en,
                    ADD CONSTRAINT equipos_cliente_rol_check
                        CHECK (rol IN ('antena_cliente', 'router_cliente', 'onu')),
                    ADD CONSTRAINT equipos_cliente_servicio_id_rol_key UNIQUE (servicio_id, rol);
                CREATE OR REPLACE FUNCTION core.servicios_sin_pppoe_exigir_ipv4(p_servicio_id bigint)
                RETURNS void
                LANGUAGE plpgsql
                AS $fn$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM core.servicios s
                         WHERE s.id = p_servicio_id
                           AND s.tipo_conexion <> 'pppoe'
                           AND s.estado NOT IN ('retirado', 'pendiente_instalacion')
                           AND NOT EXISTS (
                               SELECT 1 FROM network.ipv4_asignaciones a
                                WHERE a.servicio_id = s.id AND a.fin IS NULL
                           )
                    ) THEN
                        RAISE EXCEPTION 'El servicio % no es PPPoE y no tiene IPv4 asignada', p_servicio_id
                            USING ERRCODE = 'check_violation', CONSTRAINT = 'servicios_sin_pppoe_ipv4';
                    END IF;
                END;
                $fn$;
            `)
            // los permisos quedan (el seed los sincroniza con `core/permisos.ts`)
        })
    }
}
