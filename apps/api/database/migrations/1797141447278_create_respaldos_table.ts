import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Respaldos desde el panel (fase E de `contratos/respaldos-y-migracion.md`, A6).
 *
 * `core.respaldos` es el registro de los respaldos que hace el servicio `backup`: los pedidos desde el
 * panel (`respaldos.crear`, origen `manual`) y los diarios (`programado`) que el cron
 * `respaldos.sincronizar` encuentra en el agente del servicio (`infra/backups/agente.mjs`). La verdad de
 * los archivos es la carpeta de respaldos (la API no la ve: los pide al agente por URL); esta tabla da a
 * cada respaldo su id, quién lo pidió, su estado y la causa si falló, y la sincroniza el cron.
 *
 * - Un solo respaldo manual activo a la vez (`solicitado` o `en_curso`): índice único parcial; el segundo
 *   pedido responde 409 `respaldo_en_curso` aunque llegue a otra instancia de la API (regla 14).
 * - `trabajo_id` (`m-<id>` manual, `p-<marca>` programado) y `clave` (`argosisp-<marca>[-manual]`) son
 *   únicos: sincronizar dos veces no duplica nada.
 * - No es `audit.*`: la fila cambia de estado. Cada cambio lo hace una acción que audita.
 *
 * Permisos (§6 del contrato; solo `admin` al inicio): `respaldos.ver`, `respaldos.crear`,
 * `respaldos.descargar`, `respaldos.borrar`.
 */

const REQUEST_ID = 'migracion:1797141447278_create_respaldos_table'

const PERMISOS: Record<string, string> = {
    'respaldos.ver':
        'Ver los respaldos de la base: fecha, tamaño, cifrado, verificación y dónde están; solo admin',
    'respaldos.crear': 'Pedir un respaldo de la base ahora (lo hace el servicio de respaldos); solo admin',
    'respaldos.descargar':
        'Descargar un respaldo cifrado con age (cada descarga queda auditada con quién y desde dónde); solo admin',
    'respaldos.borrar': 'Borrar un respaldo manual (los automáticos los borra la retención); solo admin',
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE core.respaldos (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                origen text NOT NULL CHECK (origen IN ('manual', 'programado')),
                estado text NOT NULL
                    CHECK (estado IN ('solicitado', 'en_curso', 'listo', 'fallido', 'borrado', 'expirado')),
                trabajo_id text UNIQUE CHECK (trabajo_id ~ '^[a-z0-9-]{1,64}$'),
                clave text UNIQUE CHECK (clave ~ '^[a-z0-9_]+-[0-9]{8}T[0-9]{6}Z(-manual){0,1}$'),
                solicitado_por bigint REFERENCES core.usuarios (id),
                solicitado_en timestamptz NOT NULL DEFAULT now(),
                iniciado_en timestamptz,
                terminado_en timestamptz,
                fecha timestamptz,
                archivo text,
                tamano_bytes bigint CHECK (tamano_bytes >= 0),
                cifrado boolean,
                sha256 text,
                verificado boolean,
                ubicacion text CHECK (ubicacion IN ('local', 'local_y_remoto', 'solo_local')),
                version_argosisp text,
                ultima_migracion text,
                filas_total bigint,
                comprobantes jsonb,
                causa text,
                aviso text,
                intentos_despacho integer NOT NULL DEFAULT 0,
                borrado_por bigint REFERENCES core.usuarios (id),
                borrado_en timestamptz,
                actualizado_en timestamptz NOT NULL DEFAULT now(),
                CHECK (estado NOT IN ('listo', 'borrado', 'expirado') OR clave IS NOT NULL)
            );
            CREATE UNIQUE INDEX respaldos_manual_activo ON core.respaldos ((true))
                WHERE origen = 'manual' AND estado IN ('solicitado', 'en_curso');
            CREATE INDEX respaldos_estado ON core.respaldos (estado, id DESC);

            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT, UPDATE ON core.respaldos TO argosisp_app;
                END IF;
            END
            $$;
        `)

        this.defer(async (db) => {
            for (const [nombre, descripcion] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, descripcion],
                )
            }
            const roles = (await db.from('core.roles').where('nombre', 'admin').select('id')) as Array<{
                id: number
            }>
            for (const rol of roles) {
                const antes = await this.permisosDeRol(db, Number(rol.id))
                for (const nombre of Object.keys(PERMISOS)) {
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
        this.schema.raw('DROP TABLE IF EXISTS core.respaldos')
    }
}
