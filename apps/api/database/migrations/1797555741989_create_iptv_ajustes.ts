import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Ajustes de la TV por empresa (diseño «Configuración de TV» del 18 dic, ◆1; `contratos/nodo-iptv.md` §7):
 * `entrega_credenciales` = cómo recibe el cliente su usuario y contraseña de TV (`ninguno`: en persona;
 * `iris`: por la mensajería de Iris; `argos`: notify de Argos). Sin fila = `ninguno` (de fábrica) y
 * `version` 0. Permiso `empresas.configurar_iptv` para `admin`.
 */

const REQUEST_ID = 'migracion:1797555741989_create_iptv_ajustes'

const PERMISOS: Record<string, string> = {
    'empresas.configurar_iptv':
        'Elegir cómo recibe el cliente su usuario y contraseña de TV en la empresa (en persona, por Iris o por Argos)',
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE core.iptv_ajustes (
                empresa_id bigint PRIMARY KEY REFERENCES core.empresas (id),
                entrega_credenciales text NOT NULL DEFAULT 'ninguno'
                    CHECK (entrega_credenciales IN ('ninguno', 'iris', 'argos')),
                version integer NOT NULL DEFAULT 1 CHECK (version > 0),
                actualizado_por bigint,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            );
            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT, UPDATE ON core.iptv_ajustes TO argosisp_app;
                END IF;
            END
            $do$;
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
        this.schema.raw('DROP TABLE IF EXISTS core.iptv_ajustes')
    }
}
