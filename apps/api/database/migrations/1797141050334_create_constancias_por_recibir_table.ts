import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * B10 del plan de contabilidad (§5.8 y decisión N6 del PM): retención del cliente sin constancia.
 *
 * - `ledger.constancias_por_recibir`: la parte de un pago que el cliente cubrió con una retención de
 *   IVA o ISR cuya constancia aún no entrega. La factura queda pagada completa; la retención va a
 *   `1.1.05` o `1.1.06` **sin** etiqueta de cuadrícula (no entra a la declaración).
 * - `ledger.constancias_por_recibir_recepciones`: llegó la constancia. Enlaza la fila de
 *   `ledger.constancias_retencion` (con su número) y el asiento `constancia_recibida` que pasa la
 *   etiqueta de la retención (`+RET_IVA_REC` / `+RET_ISR_REC`) al mes en que se recibió. Una por
 *   constancia por recibir.
 * - Origen de asiento `constancia_recibida`; permisos `bancos.conciliar_con_retencion` y
 *   `constancias.marcar_recibida` (admin y contabilidad, con su diff en `audit.cambios`).
 *
 * Todo de solo inserción (trigger y REVOKE), como el resto del libro.
 */

const REQUEST_ID = 'migracion:1797141050334_create_constancias_por_recibir_table'

const PERMISOS: Record<string, string> = {
    'bancos.conciliar_con_retencion':
        'Aceptar una «pareja con retención» del extracto: registra el pago del cliente con su retención y concilia la línea',
    'constancias.marcar_recibida':
        'Marcar recibida la constancia de retención de un cliente que quedó «por recibir» (número y fecha)',
}

const INMUTABLES = ['ledger.constancias_por_recibir', 'ledger.constancias_por_recibir_recepciones']

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE ledger.constancias_por_recibir (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                pago_id bigint NOT NULL REFERENCES billing.pagos (id),
                cliente_id bigint NOT NULL REFERENCES core.clientes (id),
                factura_id bigint REFERENCES billing.facturas (id),
                impuesto text NOT NULL CHECK (impuesto IN ('iva', 'isr')),
                impuesto_codigo text NOT NULL,
                monto numeric(14,2) NOT NULL CHECK (monto > 0),
                registrado_por bigint REFERENCES core.usuarios (id),
                created_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT constancias_por_recibir_unica UNIQUE (pago_id, impuesto)
            );
            CREATE INDEX constancias_por_recibir_empresa ON ledger.constancias_por_recibir (empresa_id, created_at);
            CREATE INDEX constancias_por_recibir_cliente ON ledger.constancias_por_recibir (cliente_id);

            CREATE TABLE ledger.constancias_por_recibir_recepciones (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                por_recibir_id bigint NOT NULL UNIQUE REFERENCES ledger.constancias_por_recibir (id),
                constancia_id bigint NOT NULL UNIQUE REFERENCES ledger.constancias_retencion (id),
                asiento_id bigint NOT NULL REFERENCES ledger.asientos (id),
                fecha date NOT NULL,
                recibido_por bigint REFERENCES core.usuarios (id),
                created_at timestamptz NOT NULL DEFAULT now()
            );
        `)
        for (const tabla of INMUTABLES) {
            const nombre = tabla.split('.')[1]
            this.schema.raw(`
                CREATE TRIGGER ${nombre}_inmutable BEFORE UPDATE OR DELETE ON ${tabla}
                    FOR EACH ROW EXECUTE FUNCTION audit.rechazar_modificacion();
                CREATE TRIGGER ${nombre}_sin_truncate BEFORE TRUNCATE ON ${tabla}
                    FOR EACH STATEMENT EXECUTE FUNCTION audit.rechazar_modificacion();
            `)
        }
        this.schema.raw(`
            DO $$
            DECLARE
                valores text[];
            BEGIN
                SELECT array_agg(DISTINCT m[1]) INTO valores
                  FROM pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
                 WHERE c.conname = 'asientos_origen_tipo_check' AND c.conrelid = 'ledger.asientos'::regclass;
                IF NOT 'constancia_recibida' = ANY (valores) THEN
                    valores := valores || 'constancia_recibida'::text;
                END IF;
                ALTER TABLE ledger.asientos DROP CONSTRAINT asientos_origen_tipo_check;
                EXECUTE format('ALTER TABLE ledger.asientos ADD CONSTRAINT asientos_origen_tipo_check CHECK (origen_tipo = ANY (%L::text[]))', valores);
            END $$;

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT ON ${INMUTABLES.join(', ')} TO argosisp_app;
                    REVOKE UPDATE, DELETE, TRUNCATE ON ${INMUTABLES.join(', ')} FROM argosisp_app;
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
        // del libro (solo inserción): el reverso solo existe para una base sin constancias por recibir
        this.schema.raw(`
            DROP TABLE IF EXISTS ledger.constancias_por_recibir_recepciones;
            DROP TABLE IF EXISTS ledger.constancias_por_recibir;
        `)
    }
}
