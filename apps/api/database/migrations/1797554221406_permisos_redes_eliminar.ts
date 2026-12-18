import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Eliminar una red IPv4 (diseño de Redes del 17 dic 2026): permiso `redes.eliminar` para `admin` y
 * `tecnico`, con su diff en `audit.cambios` (el seed de ACL lo sincroniza igual en desarrollo).
 *
 * El historial de IPs de la red (`network.ipv4_asignaciones` con `fin`) se conserva al eliminarla:
 * `red_id` pasa a admitir null (la IP de cada fila queda; solo se pierde el enlace a la red borrada).
 * Las asignaciones vigentes siguen exigiendo red (CHECK).
 */

const REQUEST_ID = 'migracion:1797554221406_permisos_redes_eliminar'

const PERMISOS: Record<string, string> = {
    'redes.eliminar':
        'Eliminar redes IPv4 sin IPs asignadas vigentes ni servidores PPPoE (el historial se conserva)',
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE network.ipv4_asignaciones ALTER COLUMN red_id DROP NOT NULL;
            ALTER TABLE network.ipv4_asignaciones
                ADD CONSTRAINT ipv4_asignaciones_vigente_con_red CHECK (fin IS NOT NULL OR red_id IS NOT NULL);
        `)
        this.defer(async (db) => {
            for (const [nombre, descripcion] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, descripcion],
                )
            }
            const roles = (await db
                .from('core.roles')
                .whereIn('nombre', ['admin', 'tecnico'])
                .select('id')) as Array<{ id: number }>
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
        // los permisos quedan (el seed los sincroniza con `core/permisos.ts`)
        this.schema.raw(`
            ALTER TABLE network.ipv4_asignaciones DROP CONSTRAINT IF EXISTS ipv4_asignaciones_vigente_con_red;
            DELETE FROM network.ipv4_asignaciones WHERE red_id IS NULL;
            -- las FK diferidas dejan eventos pendientes que impiden el ALTER
            SET CONSTRAINTS ALL IMMEDIATE;
            ALTER TABLE network.ipv4_asignaciones ALTER COLUMN red_id SET NOT NULL;
        `)
    }
}
