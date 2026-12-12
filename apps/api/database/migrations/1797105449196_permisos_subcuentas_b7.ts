import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * B7 del plan de contabilidad (decisión 11 del PM): crear, desactivar y reactivar subcuentas de gasto
 * e ingreso desde el panel. Permisos para `admin` y `contabilidad`, con su diff en `audit.cambios`
 * (el seed de ACL los sincroniza igual en desarrollo).
 */

const REQUEST_ID = 'migracion:1797105449196_permisos_subcuentas_b7'

const PERMISOS: Record<string, string> = {
    'libro.crear_cuenta': 'Crear subcuentas de gasto o de ingreso de la empresa dentro de un grupo del plan',
    'libro.desactivar_cuenta':
        'Desactivar una subcuenta de la empresa sin saldo (no se borra; no recibe asientos)',
    'libro.reactivar_cuenta': 'Volver a activar una subcuenta de la empresa desactivada',
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            for (const [nombre, descripcion] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, descripcion],
                )
            }
            const roles = (await db
                .from('core.roles')
                .whereIn('nombre', ['admin', 'contabilidad'])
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
    }
}
