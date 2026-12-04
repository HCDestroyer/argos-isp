import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Límites de la señal del equipo del cliente por empresa y tecnología (sección «Señal» de la tarjeta
 * «Equipo»; PM, 4 dic 2026; contrato `equipos-olt-acs.md` §10.14).
 *
 * - `integraciones.limites_senal`: una fila por empresa y tecnología (`fibra`, `inalambrico`); la de
 *   `empresa_id` null son los valores de fábrica globales (se siembran aquí: fibra clase B+ de ITU-T
 *   G.984.2 con temperatura y CATV del tablero; inalámbrico, los umbrales de uso común). `version` (409).
 * - Permisos `limites_senal.cambiar` y `limites_senal.restablecer` (admin).
 */

const REQUEST_ID = 'migracion:1796347600817_create_limites_senal_table'

const FIBRA = {
    rx_onu: { min: -27, max: -8, aviso_margen: 2 },
    rx_olt: { min: -28, max: -8, aviso_margen: 2 },
    tx: { min: 0.5, max: 5 },
    temperatura: { aviso: 60, critico: 70 },
    catv_rx: { min: -10, max: 2, aviso_margen: 2 },
}
const INALAMBRICO = {
    rssi: { bien: -65, mal: -75 },
    snr: { bien: 25, mal: 15 },
    ccq: { bien: 80, mal: 60 },
}

const PERMISOS: Record<string, string> = {
    'limites_senal.cambiar':
        'Cambiar los límites de la señal del equipo del cliente (fibra o inalámbrico) en la empresa; solo admin',
    'limites_senal.restablecer':
        'Volver a los límites de fábrica (el estándar) de la señal del equipo en la empresa; solo admin',
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE integraciones.limites_senal (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NULL REFERENCES core.empresas (id),
                tecnologia text NOT NULL CHECK (tecnologia IN ('fibra', 'inalambrico')),
                perfil text NOT NULL CHECK (
                    (tecnologia = 'fibra' AND perfil IN ('clase_b_plus', 'clase_c_plus', 'personalizado'))
                    OR (tecnologia = 'inalambrico' AND perfil IN ('estandar', 'personalizado'))
                ),
                valores jsonb NOT NULL,
                version integer NOT NULL DEFAULT 1,
                actualizado_por bigint NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            );
            CREATE UNIQUE INDEX limites_senal_empresa ON integraciones.limites_senal (empresa_id, tecnologia)
                WHERE empresa_id IS NOT NULL;
            CREATE UNIQUE INDEX limites_senal_global ON integraciones.limites_senal (tecnologia)
                WHERE empresa_id IS NULL;

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT, UPDATE ON integraciones.limites_senal TO argosisp_app;
                    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA integraciones TO argosisp_app;
                END IF;
            END
            $do$;
        `)
        this.defer(async (db) => {
            await db.rawQuery(
                `INSERT INTO integraciones.limites_senal (empresa_id, tecnologia, perfil, valores)
                 VALUES (NULL, 'fibra', 'clase_b_plus', ?::jsonb), (NULL, 'inalambrico', 'estandar', ?::jsonb)`,
                [JSON.stringify(FIBRA), JSON.stringify(INALAMBRICO)],
            )
            for (const [nombre, descripcion] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, descripcion],
                )
            }
            const admin = (await db.from('core.roles').where('nombre', 'admin').select('id').first()) as {
                id: number
            } | null
            if (!admin) return
            const antes = (
                (await db
                    .from('core.roles_permisos as rp')
                    .join('core.permisos as p', 'p.id', 'rp.permiso_id')
                    .where('rp.role_id', admin.id)
                    .select('p.nombre')) as Array<{ nombre: string }>
            )
                .map((f) => f.nombre)
                .toSorted()
            for (const nombre of Object.keys(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.roles_permisos (role_id, permiso_id)
                     SELECT ?, id FROM core.permisos WHERE nombre = ? ON CONFLICT DO NOTHING`,
                    [admin.id, nombre],
                )
            }
            const despues = [...new Set([...antes, ...Object.keys(PERMISOS)])].toSorted()
            if (despues.join() !== antes.join()) {
                await db.rawQuery(
                    `INSERT INTO audit.cambios (entidad_tipo, entidad_id, campo, antes, despues, actor_tipo, request_id)
                     VALUES ('rol', ?, 'permisos', ?::jsonb, ?::jsonb, 'sistema', ?)`,
                    [admin.id, JSON.stringify(antes), JSON.stringify(despues), REQUEST_ID],
                )
            }
        })
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS integraciones.limites_senal;`)
    }
}
