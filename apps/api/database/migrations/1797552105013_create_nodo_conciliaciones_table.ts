import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Conciliación Argos → Nodo (`contratos/nodo-iptv.md` 0.4.5 §8).
 *
 * - `integraciones.nodo_conciliaciones`: una fila por corrida y empresa (el cron nocturno o «Conciliar
 *   ahora»), con sus contadores y hasta 20 ejemplos. Se crea `en_curso` al empezar, cada lote suma sus
 *   contadores en su propia transacción y al final queda `completa`, `con_fallos` o `interrumpida`. Es la bitácora de la conciliación: la corrida solo
 *   deja fila en `audit.acciones` si reenvió algo o falló (como `routeros.reconciliar`).
 * - Permiso `nodo.conciliar` para `admin` y `soporte` (el seed de ACL lo sincroniza igual).
 */

const REQUEST_ID = 'migracion:1797552105013_create_nodo_conciliaciones_table'

const PERMISOS: Record<string, { descripcion: string; roles: string[] }> = {
    'nodo.conciliar': {
        descripcion:
            'Conciliar ahora los servicios con IPTV con Nodo: compara cada abonado y reenvía el estado donde difiere',
        roles: ['admin', 'soporte'],
    },
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                CREATE TABLE IF NOT EXISTS integraciones.nodo_conciliaciones (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                    origen text NOT NULL CHECK (origen IN ('programado', 'manual')),
                    estado text NOT NULL DEFAULT 'en_curso'
                        CHECK (estado IN ('en_curso', 'completa', 'con_fallos', 'interrumpida')),
                    revisados integer NOT NULL DEFAULT 0,
                    iguales integer NOT NULL DEFAULT 0,
                    reenviados integer NOT NULL DEFAULT 0,
                    creados integer NOT NULL DEFAULT 0,
                    en_cola integer NOT NULL DEFAULT 0,
                    contrasena_en_nodo integer NOT NULL DEFAULT 0,
                    fallidos integer NOT NULL DEFAULT 0,
                    solo_en_nodo integer NOT NULL DEFAULT 0,
                    ejemplos jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(ejemplos) = 'array'),
                    usuario_id bigint NULL,
                    request_id text NULL,
                    lotes integer NOT NULL DEFAULT 0,
                    error text NULL,
                    iniciada_en timestamptz NOT NULL DEFAULT now(),
                    terminada_en timestamptz NULL,
                    updated_at timestamptz NOT NULL DEFAULT now(),
                    created_at timestamptz NOT NULL DEFAULT now()
                );
                CREATE INDEX IF NOT EXISTS nodo_conciliaciones_empresa
                    ON integraciones.nodo_conciliaciones (empresa_id, id DESC);

                DO $do$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                        GRANT SELECT, INSERT, UPDATE ON integraciones.nodo_conciliaciones TO argosisp_app;
                        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA integraciones TO argosisp_app;
                    END IF;
                END
                $do$;
            `)

            for (const [nombre, { descripcion, roles }] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, descripcion],
                )
                const filas = (await db.from('core.roles').whereIn('nombre', roles).select('id')) as Array<{
                    id: number
                }>
                for (const rol of filas) {
                    const antes = await this.permisosDeRol(db, Number(rol.id))
                    await db.rawQuery(
                        `INSERT INTO core.roles_permisos (role_id, permiso_id)
                         SELECT ?, id FROM core.permisos WHERE nombre = ? ON CONFLICT DO NOTHING`,
                        [rol.id, nombre],
                    )
                    const despues = await this.permisosDeRol(db, Number(rol.id))
                    if (despues.join() !== antes.join()) {
                        await db.rawQuery(
                            `INSERT INTO audit.cambios (entidad_tipo, entidad_id, campo, antes, despues, actor_tipo, request_id)
                             VALUES ('rol', ?, 'permisos', ?::jsonb, ?::jsonb, 'sistema', ?)`,
                            [rol.id, JSON.stringify(antes), JSON.stringify(despues), REQUEST_ID],
                        )
                    }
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
            await db.rawQuery(`DROP TABLE IF EXISTS integraciones.nodo_conciliaciones`)
            // el permiso queda (el seed lo sincroniza con `core/permisos.ts`)
        })
    }
}
