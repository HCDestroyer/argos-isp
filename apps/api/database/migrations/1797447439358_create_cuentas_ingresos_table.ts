import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Cuentas de ingreso (diseño aprobado por el PM el 16 dic 2026, `contratos/cuentas-ingreso.md`): a qué
 * cuenta de ingreso va lo que se cobra, por empresa.
 *
 * - `billing.cuentas_ingreso`: la de siempre de cada tipo de cobro (`ambito = defecto`, `clave` =
 *   `internet` | `cable` | `iptv` | `adicional` | `concepto`) y la propia de cada plan (por componente)
 *   y de cada adicional. `cuenta_id` null = la de siempre (o, en `defecto`, la de fábrica). Sin fila es
 *   lo mismo que con `cuenta_id` null: al instalar nada cambia. Las filas no se borran: «usar la de
 *   siempre» deja `cuenta_id` null y sube `version`.
 * - `billing.conceptos_cargo.cuenta_codigo` pasa a nullable (null = la de siempre de los conceptos,
 *   decisión 2 del PM): los que tenían `4.1.03` (la de fábrica) quedan en null, con su diff en
 *   `audit.cambios` y `version + 1`; la siembra de empresas nuevas los crea en null.
 *   `cuenta_actualizada_por` / `cuenta_actualizada_en`: quién y cuándo cambió la cuenta del concepto.
 * - Permiso `libro.asignar_cuentas` para `admin` y `contabilidad` (diff del rol en `audit.cambios`).
 */

const REQUEST_ID = 'migracion:1797447439358_create_cuentas_ingresos_table'

const PERMISOS: Record<string, string> = {
    'libro.asignar_cuentas':
        'Elegir a qué cuenta de ingreso va lo que se cobra: la de siempre y la de cada plan, concepto o adicional',
}

const SQL_SEMBRAR_NULL = `
            CREATE OR REPLACE FUNCTION billing.sembrar_catalogos_cargo(empresa bigint) RETURNS void LANGUAGE plpgsql AS $$
            DECLARE
                nombre_instalacion text := 'Instalación';
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM billing.conceptos_cargo
                                WHERE empresa_id = empresa AND codigo_sistema = 'instalacion') THEN
                    IF EXISTS (SELECT 1 FROM billing.conceptos_cargo
                                WHERE empresa_id = empresa AND nombre = nombre_instalacion) THEN
                        nombre_instalacion := 'Instalación (sistema)';
                    END IF;
                    INSERT INTO billing.conceptos_cargo (empresa_id, nombre, tipo, cuenta_codigo, codigo_sistema)
                    VALUES (empresa, nombre_instalacion, 'otro', NULL, 'instalacion');
                END IF;
                INSERT INTO billing.conceptos_cargo (empresa_id, nombre, tipo, cuenta_codigo)
                VALUES (empresa, 'Equipo', 'producto', NULL), (empresa, 'Visita técnica', 'otro', NULL),
                       (empresa, 'Otro', 'otro', NULL)
                ON CONFLICT (empresa_id, nombre) DO NOTHING;
                INSERT INTO billing.motivos_sin_costo (empresa_id, nombre)
                VALUES (empresa, 'Promoción'), (empresa, 'Cortesía'), (empresa, 'Garantía'),
                       (empresa, 'Compensación por falla'), (empresa, 'Convenio'), (empresa, 'Canje de lealtad')
                ON CONFLICT (empresa_id, nombre) DO NOTHING;
            END $$;
`

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE billing.cuentas_ingreso (
                id bigserial PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                ambito text NOT NULL CHECK (ambito IN ('defecto', 'plan', 'adicional')),
                clave text CHECK (clave IN ('internet', 'cable', 'iptv', 'adicional', 'concepto')),
                referencia_id bigint,
                componente text CHECK (componente IN ('internet', 'cable', 'iptv')),
                cuenta_id bigint REFERENCES ledger.cuentas (id),
                version integer NOT NULL DEFAULT 1,
                actualizado_por bigint REFERENCES core.usuarios (id),
                actualizado_en timestamptz NOT NULL DEFAULT now(),
                created_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT cuentas_ingreso_forma CHECK (
                    (ambito = 'defecto' AND clave IS NOT NULL AND referencia_id IS NULL AND componente IS NULL)
                    OR (ambito = 'plan' AND clave IS NULL AND referencia_id IS NOT NULL AND componente IS NOT NULL)
                    OR (ambito = 'adicional' AND clave IS NULL AND referencia_id IS NOT NULL AND componente IS NULL)
                )
            );
            CREATE UNIQUE INDEX cuentas_ingreso_unica ON billing.cuentas_ingreso
                (empresa_id, ambito, coalesce(clave, ''), coalesce(referencia_id, 0), coalesce(componente, ''));
            CREATE INDEX cuentas_ingreso_cuenta ON billing.cuentas_ingreso (cuenta_id) WHERE cuenta_id IS NOT NULL;

            ALTER TABLE billing.conceptos_cargo
                ALTER COLUMN cuenta_codigo DROP NOT NULL,
                ADD COLUMN cuenta_actualizada_por bigint REFERENCES core.usuarios (id),
                ADD COLUMN cuenta_actualizada_en timestamptz;

            ${SQL_SEMBRAR_NULL}
        `)

        this.defer(async (db) => {
            // decisión 2 del PM: los conceptos en 4.1.03 (la de fábrica) pasan a «la de siempre»
            const conceptos = (await db
                .from('billing.conceptos_cargo')
                .where('cuenta_codigo', '4.1.03')
                .select('id', 'version')) as Array<{ id: number; version: number }>
            for (const c of conceptos) {
                await db
                    .from('billing.conceptos_cargo')
                    .where('id', c.id)
                    .update({ cuenta_codigo: null, version: Number(c.version) + 1, updated_at: new Date() })
                await db.rawQuery(
                    `INSERT INTO audit.cambios (entidad_tipo, entidad_id, campo, antes, despues, actor_tipo, request_id)
                     VALUES ('concepto_cargo', ?, 'cuenta_codigo', '"4.1.03"'::jsonb, 'null'::jsonb, 'sistema', ?)`,
                    [c.id, REQUEST_ID],
                )
            }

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
        this.schema.raw(`
            UPDATE billing.conceptos_cargo SET cuenta_codigo = '4.1.03' WHERE cuenta_codigo IS NULL;
            ALTER TABLE billing.conceptos_cargo
                ALTER COLUMN cuenta_codigo SET NOT NULL,
                DROP COLUMN IF EXISTS cuenta_actualizada_por,
                DROP COLUMN IF EXISTS cuenta_actualizada_en;
            CREATE OR REPLACE FUNCTION billing.sembrar_catalogos_cargo(empresa bigint) RETURNS void LANGUAGE plpgsql AS $$
            DECLARE
                nombre_instalacion text := 'Instalación';
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM billing.conceptos_cargo
                                WHERE empresa_id = empresa AND codigo_sistema = 'instalacion') THEN
                    IF EXISTS (SELECT 1 FROM billing.conceptos_cargo
                                WHERE empresa_id = empresa AND nombre = nombre_instalacion) THEN
                        nombre_instalacion := 'Instalación (sistema)';
                    END IF;
                    INSERT INTO billing.conceptos_cargo (empresa_id, nombre, tipo, cuenta_codigo, codigo_sistema)
                    VALUES (empresa, nombre_instalacion, 'otro', '4.1.03', 'instalacion');
                END IF;
                INSERT INTO billing.conceptos_cargo (empresa_id, nombre, tipo, cuenta_codigo)
                VALUES (empresa, 'Equipo', 'producto', '4.1.03'), (empresa, 'Visita técnica', 'otro', '4.1.03'),
                       (empresa, 'Otro', 'otro', '4.1.03')
                ON CONFLICT (empresa_id, nombre) DO NOTHING;
                INSERT INTO billing.motivos_sin_costo (empresa_id, nombre)
                VALUES (empresa, 'Promoción'), (empresa, 'Cortesía'), (empresa, 'Garantía'),
                       (empresa, 'Compensación por falla'), (empresa, 'Convenio'), (empresa, 'Canje de lealtad')
                ON CONFLICT (empresa_id, nombre) DO NOTHING;
            END $$;
            DROP TABLE IF EXISTS billing.cuentas_ingreso;
        `)
    }
}
