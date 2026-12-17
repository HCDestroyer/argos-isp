import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Búsquedas guardadas y permisos nuevos de la búsqueda avanzada (diseño aprobado por el PM el 16 dic
 * 2026, recomendaciones 2 y 3).
 *
 * `core.busquedas_guardadas`: los **criterios** de una búsqueda de una lista (nunca los resultados:
 * al abrirla trae lo de ese día). Es de su dueño; `compartida` la muestra al equipo de la misma
 * empresa (pide `busquedas.compartir`). `lista` es genérica: hoy solo `clientes`; Facturas, Pagos y
 * Servicios la amplían cuando lleguen. No es `audit.*`: se renombra, se comparte y se borra con
 * acciones auditadas y `version` (409).
 *
 * Permisos nuevos:
 * - `clientes.exportar`: de fábrica `admin` y `contabilidad` (recomendación 3 del PM).
 * - `busquedas.compartir`: de fábrica `admin`, `soporte` y `contabilidad` (los equipos que trabajan
 *   listas: «Para cortar mañana», cobranza).
 * - `busquedas.guardar`, `busquedas.renombrar`, `busquedas.cambiar_criterios` y `busquedas.eliminar`
 *   (las propias): todos los roles base; se pueden quitar por rol (regla 2: un permiso por acción).
 */

const REQUEST_ID = 'migracion:1797461319498_create_busquedas_guardadas_table'

const PERMISOS: Record<string, string> = {
    'clientes.exportar':
        'Exportar la lista de clientes con sus criterios (XLSX o CSV, columnas a elegir; nunca contraseñas PPPoE); queda en la bitácora',
    'busquedas.compartir': 'Compartir con el equipo una búsqueda guardada (o dejar de compartirla)',
    'busquedas.guardar': 'Guardar una búsqueda propia (criterios con nombre de una lista que puede ver)',
    'busquedas.renombrar': 'Renombrar una búsqueda guardada propia',
    'busquedas.cambiar_criterios': 'Guardar criterios nuevos en una búsqueda guardada propia',
    'busquedas.eliminar': 'Borrar una búsqueda guardada propia',
}

/** Búsquedas propias: todos los roles base (recomendación 2 del PM; se pueden quitar por rol). */
const PROPIAS = [
    'busquedas.guardar',
    'busquedas.renombrar',
    'busquedas.cambiar_criterios',
    'busquedas.eliminar',
]

const ROLES: Record<string, string[]> = {
    admin: [...PROPIAS, 'clientes.exportar', 'busquedas.compartir'],
    contabilidad: [...PROPIAS, 'clientes.exportar', 'busquedas.compartir'],
    soporte: [...PROPIAS, 'busquedas.compartir'],
    cajero: PROPIAS,
    tecnico: PROPIAS,
    lectura: PROPIAS,
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE core.busquedas_guardadas (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                usuario_id bigint NOT NULL REFERENCES core.usuarios (id),
                empresa_id bigint NULL REFERENCES core.empresas (id),
                lista text NOT NULL CHECK (lista IN ('clientes')),
                nombre varchar(80) NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 80),
                criterios jsonb NOT NULL CHECK (jsonb_typeof(criterios) = 'object'),
                compartida boolean NOT NULL DEFAULT false,
                version integer NOT NULL DEFAULT 1,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            );
            CREATE UNIQUE INDEX busquedas_guardadas_nombre_unico
                ON core.busquedas_guardadas (usuario_id, lista, coalesce(empresa_id, 0), lower(btrim(nombre)));
            CREATE INDEX busquedas_guardadas_compartidas
                ON core.busquedas_guardadas (lista, empresa_id) WHERE compartida;

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT, UPDATE, DELETE ON core.busquedas_guardadas TO argosisp_app;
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
            for (const [rolNombre, permisos] of Object.entries(ROLES)) {
                const roles = (await db.from('core.roles').where('nombre', rolNombre).select('id')) as Array<{
                    id: number
                }>
                for (const rol of roles) {
                    const antes = await this.permisosDeRol(db, Number(rol.id))
                    for (const nombre of permisos) {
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
        this.schema.raw('DROP TABLE IF EXISTS core.busquedas_guardadas')
    }
}
