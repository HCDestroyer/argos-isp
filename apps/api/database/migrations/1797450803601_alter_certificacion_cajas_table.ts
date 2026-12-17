import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Certificación opcional al cobrar, fase C1 (`contratos/certificacion-en-caja.md`, aprobado por el PM
 * el 16 dic 2026).
 *
 * - `ledger.cajas.certificacion`: `automatica` (de fábrica: certifica al cobrar, como siempre),
 *   `elige_operador` (quien tiene `pagos.elegir_certificacion` decide en el cobro) o `manual` (no
 *   certifica al cobrar; se certifica después, a mano o en lote). Una caja sin factura (`fiscal =
 *   false`) y una caja chica solo pueden ser `automatica` (nunca certifican de todos modos).
 * - `ledger.cajas.certificar_por_defecto`: cómo viene el interruptor; solo con `elige_operador` (null
 *   en las demás).
 * - `billing.pagos_certificacion`: la decisión de cada pago de `pagos.registrar` (`automatica`,
 *   `solicitada` u `omitida`), con la caja que la dio, el motivo opcional de la lista fija y si la
 *   eligió el operador. Solo de inserción (trigger y REVOKE): una corrección es certificar después.
 *   Un pago sin fila (anterior a esta migración u otro origen) cuenta como `automatica`.
 * - Permiso `pagos.elegir_certificacion` (admin y contabilidad).
 */

const REQUEST_ID = 'migracion:1797450803601_alter_certificacion_cajas_table'

const PERMISOS: Record<string, string> = {
    'pagos.elegir_certificacion':
        'Elegir si se certifica la factura (FEL) al cobrar, en una caja «El cajero elige» con FEL opcional; también «Certificar ahora» de las facturas que el cobro dejó sin certificar',
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE ledger.cajas
                ADD COLUMN certificacion text NOT NULL DEFAULT 'automatica'
                    CHECK (certificacion IN ('automatica', 'elige_operador', 'manual')),
                ADD COLUMN certificar_por_defecto boolean,
                ADD CONSTRAINT cajas_certificar_por_defecto_check
                    CHECK ((certificacion = 'elige_operador') = (certificar_por_defecto IS NOT NULL)),
                ADD CONSTRAINT cajas_certificacion_fiscal_check
                    CHECK (certificacion = 'automatica' OR (fiscal AND tipo = 'cobros'));

            CREATE TABLE billing.pagos_certificacion (
                pago_id bigint PRIMARY KEY REFERENCES billing.pagos (id),
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                caja_id bigint REFERENCES ledger.cajas (id),
                certificacion text NOT NULL CHECK (certificacion IN ('automatica', 'solicitada', 'omitida')),
                motivo text CHECK (motivo IN ('no_la_pidio', 'certificar_luego', 'falta_nit')),
                eligio_operador boolean NOT NULL DEFAULT false,
                created_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT pagos_certificacion_motivo_solo_omitida CHECK (motivo IS NULL OR certificacion = 'omitida')
            );
            CREATE INDEX pagos_certificacion_empresa ON billing.pagos_certificacion (empresa_id, certificacion);
            CREATE INDEX pagos_certificacion_caja ON billing.pagos_certificacion (caja_id);

            CREATE TRIGGER pagos_certificacion_inmutable BEFORE UPDATE OR DELETE ON billing.pagos_certificacion
                FOR EACH ROW EXECUTE FUNCTION audit.rechazar_modificacion();
            CREATE TRIGGER pagos_certificacion_sin_truncate BEFORE TRUNCATE ON billing.pagos_certificacion
                FOR EACH STATEMENT EXECUTE FUNCTION audit.rechazar_modificacion();

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT ON billing.pagos_certificacion TO argosisp_app;
                    REVOKE UPDATE, DELETE, TRUNCATE ON billing.pagos_certificacion FROM argosisp_app;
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
        // solo para una base sin decisiones guardadas (la tabla es de solo inserción)
        this.schema.raw(`
            DROP TABLE IF EXISTS billing.pagos_certificacion;
            ALTER TABLE ledger.cajas
                DROP CONSTRAINT IF EXISTS cajas_certificacion_fiscal_check,
                DROP CONSTRAINT IF EXISTS cajas_certificar_por_defecto_check,
                DROP COLUMN IF EXISTS certificar_por_defecto,
                DROP COLUMN IF EXISTS certificacion;
        `)
    }
}
