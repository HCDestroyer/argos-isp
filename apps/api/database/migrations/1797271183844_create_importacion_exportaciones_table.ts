import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Exportación portable (fase X de `contratos/respaldos-y-migracion.md` §5.2, A6).
 *
 * `importacion.exportaciones`: cada exportación pedida (`exportar.datos`, panel o `pnpm exportar`) de
 * **una empresa** en el formato canónico del importador (un CSV por entidad + LEEME + manifiesto, en un
 * .zip). El archivo vive en el almacenamiento compartido (`COMPROBANTES_DIR/exportaciones/<empresa>/`,
 * CLAUDE.md §14), nunca en la base; la fila guarda la ruta relativa, el tamaño, el sha256, las filas por
 * entidad y los totales de dinero (los mismos del manifiesto).
 *
 * - Una sola exportación en cola o generándose por empresa (índice único parcial, vale entre instancias):
 *   la segunda responde 409 `exportacion_en_curso` (§9 «el operador lanza varias»).
 * - `expirada`: su archivo se borró (se conservan las 5 más nuevas listas por empresa).
 * - No es `audit.*`: la fila cambia de estado. Cada cambio lo hace una acción que audita.
 *
 * Permiso nuevo (§6 del contrato; solo `admin` al inicio): `exportar.datos`.
 */

const REQUEST_ID = 'migracion:1797271183844_create_importacion_exportaciones_table'

const PERMISOS: Record<string, string> = {
    'exportar.datos':
        'Exportar los datos de la empresa activa en formato portable (CSV del importador, sin contraseñas ni secretos) y descargarlos; solo admin',
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE SCHEMA IF NOT EXISTS importacion;

            CREATE TABLE importacion.exportaciones (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                formato text NOT NULL DEFAULT 'csv' CHECK (formato IN ('csv')),
                estado text NOT NULL DEFAULT 'en_cola'
                    CHECK (estado IN ('en_cola', 'generando', 'lista', 'fallida', 'expirada')),
                archivo text NULL,
                ruta text NULL UNIQUE,
                tamano_bytes bigint NULL CHECK (tamano_bytes >= 0),
                sha256 text NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
                filas jsonb NULL,
                totales jsonb NULL,
                error_codigo text NULL,
                error text NULL,
                solicitada_por bigint NULL REFERENCES core.usuarios (id),
                canal text NULL,
                request_id text NULL,
                solicitada_en timestamptz NOT NULL DEFAULT now(),
                iniciada_en timestamptz NULL,
                terminada_en timestamptz NULL,
                expirada_en timestamptz NULL,
                updated_at timestamptz NOT NULL DEFAULT now(),
                CHECK (estado <> 'lista' OR (ruta IS NOT NULL AND sha256 IS NOT NULL AND tamano_bytes IS NOT NULL))
            );
            CREATE UNIQUE INDEX exportaciones_una_activa_por_empresa
                ON importacion.exportaciones (empresa_id) WHERE estado IN ('en_cola', 'generando');
            CREATE INDEX exportaciones_empresa ON importacion.exportaciones (empresa_id, id DESC);
            CREATE INDEX exportaciones_pendientes ON importacion.exportaciones (estado)
                WHERE estado IN ('en_cola', 'generando');

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT USAGE ON SCHEMA importacion TO argosisp_app;
                    GRANT SELECT, INSERT, UPDATE ON importacion.exportaciones TO argosisp_app;
                    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA importacion TO argosisp_app;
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
        this.schema.raw('DROP TABLE IF EXISTS importacion.exportaciones')
    }
}
