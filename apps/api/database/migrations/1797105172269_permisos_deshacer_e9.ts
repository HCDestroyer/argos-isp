import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * B8 del plan de contabilidad (E9, regla 2: permiso = acción): las rutas que deshacen o ejecutan un
 * proceso dejan de pedir el permiso de otra acción y piden el suyo. Nadie pierde acceso: cada rol y
 * cada token de API que tenía el permiso de antes recibe también el nuevo (diff en `audit.cambios`).
 * El permiso de antes se queda (sigue sirviendo a su propia acción).
 */

const REQUEST_ID = 'migracion:1797105172269_permisos_deshacer_e9'

/** permiso nuevo → [permiso que la ruta pedía antes, descripción] */
const NUEVOS: Record<string, [string, string]> = {
    'bancos.anular_conciliacion': [
        'bancos.conciliar',
        'Anular una conciliación del extracto: deshace la llegada al banco y la diferencia aceptada',
    ],
    'bancos.crear_regla': ['bancos.conciliar', 'Crear reglas de conciliación automática del extracto'],
    'bancos.editar_regla': [
        'bancos.conciliar',
        'Editar, activar o desactivar reglas de conciliación automática',
    ],
    'compras.anular_pago': ['compras.pagar', 'Anular un pago a proveedor con asiento de reverso'],
    'libro.registrar_diferimiento': [
        'libro.registrar_asiento',
        'Registrar un gasto pagado por adelantado (diferimiento) y su calendario',
    ],
    'libro.amortizar_diferidos': [
        'libro.registrar_asiento',
        'Amortizar las cuotas vencidas de los gastos pagados por adelantado',
    ],
    'activos.depreciar': ['activos.registrar', 'Registrar la depreciación pendiente de los activos fijos'],
    'facturas.vencer_pendientes': [
        'facturas.generar',
        'Vencer a mano las facturas pasadas de gracia (lo hace el cron)',
    ],
    'servicios.corte': [
        'facturas.generar',
        'Ejecutar a mano el corte por mora de los servicios (lo hace el cron)',
    ],
    'pasarela.conciliar': [
        'facturas.generar',
        'Conciliar los cobros de la pasarela en línea con los pagos registrados',
    ],
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            for (const [nombre, [, descripcion]] of Object.entries(NUEVOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, descripcion],
                )
            }
            const viejos = [...new Set(Object.values(NUEVOS).map(([viejo]) => viejo))]
            const agregar = (lista: string[]) => [
                ...new Set([
                    ...lista,
                    ...Object.entries(NUEVOS)
                        .filter(([, [viejo]]) => lista.includes(viejo))
                        .map(([nuevo]) => nuevo),
                ]),
            ]

            const roles = (await db
                .from('core.roles_permisos as rp')
                .join('core.permisos as p', 'p.id', 'rp.permiso_id')
                .whereIn('p.nombre', viejos)
                .distinct('rp.role_id')) as Array<{ role_id: number }>
            for (const { role_id: rolId } of roles) {
                const antes = await this.permisosDeRol(db, Number(rolId))
                const despues = agregar(antes).toSorted()
                for (const nombre of despues.filter((p) => !antes.includes(p))) {
                    await db.rawQuery(
                        `INSERT INTO core.roles_permisos (role_id, permiso_id)
                         SELECT ?, id FROM core.permisos WHERE nombre = ? ON CONFLICT DO NOTHING`,
                        [rolId, nombre],
                    )
                }
                if (despues.join() !== antes.join()) {
                    await this.cambio(db, 'rol', Number(rolId), 'permisos', antes, despues)
                }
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
                const despues = agregar(token.alcances.permisos)
                if (despues.length === token.alcances.permisos.length) continue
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

    async down() {
        // los permisos quedan (el seed los sincroniza con `core/permisos.ts`); las rutas viejas no se restauran
    }
}
