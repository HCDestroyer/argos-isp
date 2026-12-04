import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Tarjeta «Equipo» (tableros `Pend1203Equipo*`, aprobados por el PM el 3 dic 2026, Q4 y Q5): los
 * permisos de la tanda anterior toman el nombre de su acción y su ruta.
 *
 * - `servicios.resincronizar_equipo` → `servicios.reaplicar_equipo` (`POST /servicios/:id/equipo/reaplicar`).
 * - `servicios.cambiar_clave_web_equipo` → `servicios.cambiar_clave_onu` (solo admin y técnico).
 *
 * Cada rol y token que tenía el nombre viejo recibe el nuevo, con su diff en `audit.cambios`; el viejo
 * se borra. Idempotente: en una base nueva la migración anterior ya deja los nombres viejos y esta los
 * cambia; si no están, no hace nada.
 */

const REQUEST_ID = 'migracion:1796337052218_renombrar_permisos_equipo_onu'

const RENOMBRES: Record<string, { nuevo: string; descripcion: string }> = {
    'servicios.resincronizar_equipo': {
        nuevo: 'servicios.reaplicar_equipo',
        descripcion: 'Volver a aplicar la configuración de SmartOLT en la ONU del cliente (resync)',
    },
    'servicios.cambiar_clave_web_equipo': {
        nuevo: 'servicios.cambiar_clave_onu',
        descripcion:
            'Cambiar el usuario y la clave de la página web de la ONU del cliente por SmartOLT (solo admin y técnico; Argos no la guarda)',
    },
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await this.renombrar(db, RENOMBRES)
        })
    }

    async down() {
        this.defer(async (db) => {
            const inverso = Object.fromEntries(
                Object.entries(RENOMBRES).map(([viejo, r]) => [
                    r.nuevo,
                    { nuevo: viejo, descripcion: r.descripcion },
                ]),
            )
            await this.renombrar(db, inverso)
        })
    }

    private async renombrar(db: QueryClientContract, renombres: typeof RENOMBRES) {
        const viejos = Object.keys(renombres)
        const presentes = (await db
            .from('core.permisos')
            .whereIn('nombre', viejos)
            .select('nombre')) as Array<{
            nombre: string
        }>
        if (presentes.length === 0) return
        for (const { nombre } of presentes) {
            await db.rawQuery(
                `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                [renombres[nombre]!.nuevo, renombres[nombre]!.descripcion],
            )
        }
        const cambiar = (lista: string[]) => [
            ...new Set(lista.map((p) => (p in renombres ? renombres[p]!.nuevo : p))),
        ]

        const roles = (await db
            .from('core.roles_permisos as rp')
            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
            .whereIn('p.nombre', viejos)
            .distinct('rp.role_id')) as Array<{ role_id: number }>
        for (const { role_id: roleId } of roles) {
            const antes = await this.permisosDeRol(db, Number(roleId))
            for (const viejo of antes.filter((p) => p in renombres)) {
                await db.rawQuery(
                    `INSERT INTO core.roles_permisos (role_id, permiso_id)
                     SELECT ?, id FROM core.permisos WHERE nombre = ? ON CONFLICT DO NOTHING`,
                    [roleId, renombres[viejo]!.nuevo],
                )
            }
            await this.cambio(db, 'rol', Number(roleId), 'permisos', antes, cambiar(antes).toSorted())
        }

        const tokens = (await db
            .from('core.tokens_api')
            .whereRaw(`jsonb_typeof(alcances -> 'permisos') = 'array'`)
            .whereRaw(`jsonb_exists_any(alcances -> 'permisos', ?::text[])`, [viejos])
            .orderBy('id')
            .select('id', 'alcances')) as Array<{
            id: number
            alcances: { permisos: string[] } & Record<string, unknown>
        }>
        for (const token of tokens) {
            const despues = cambiar(token.alcances.permisos)
            await db.rawQuery(
                `UPDATE core.tokens_api
                    SET alcances = jsonb_set(alcances, '{permisos}', ?::jsonb), updated_at = now()
                  WHERE id = ?`,
                [JSON.stringify(despues), token.id],
            )
            await this.cambio(db, 'token_api', Number(token.id), 'alcances', token.alcances, {
                ...token.alcances,
                permisos: despues,
            })
        }

        await db.rawQuery(
            `DELETE FROM core.roles_permisos
              WHERE permiso_id IN (SELECT id FROM core.permisos WHERE nombre = ANY(?::text[]))`,
            [viejos],
        )
        await db.rawQuery(`DELETE FROM core.permisos WHERE nombre = ANY(?::text[])`, [viejos])
    }

    private async permisosDeRol(db: QueryClientContract, rolId: number): Promise<string[]> {
        const filas = (await db
            .from('core.roles_permisos as rp')
            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
            .where('rp.role_id', rolId)
            .select('p.nombre')) as Array<{ nombre: string }>
        return filas.map((f) => f.nombre).toSorted()
    }

    private async cambio(
        db: QueryClientContract,
        entidadTipo: string,
        entidadId: number,
        campo: string,
        antes: unknown,
        despues: unknown,
    ) {
        await db.rawQuery(
            `INSERT INTO audit.cambios (entidad_tipo, entidad_id, campo, antes, despues, actor_tipo, request_id)
             VALUES (?, ?, ?, ?::jsonb, ?::jsonb, 'sistema', ?)`,
            [entidadTipo, entidadId, campo, JSON.stringify(antes), JSON.stringify(despues), REQUEST_ID],
        )
    }
}
