import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * B5 del plan de contabilidad (§5.6 punto 5, corrige E3 y E7):
 *
 * - `ledger.depositos_anulaciones`: anular un depósito que el banco aún no muestra (el efectivo
 *   vuelve a la custodia o al turno). La boleta deja de ser única por restricción y pasa a serlo
 *   entre los depósitos vigentes (trigger), para registrar el depósito correcto con la misma boleta.
 * - `billing.devoluciones_saldo` (+ `_fuentes` y `_anulaciones`): devolver el saldo a favor del
 *   cliente por transferencia o cheque; cada fuente (pago, saldo inicial o nota de crédito) queda
 *   anotada para que el anticipo no se aplique ni se anule dos veces.
 * - Origen de asiento `devolucion_saldo` y permisos `cajas.anular_deposito`,
 *   `pagos.devolver_saldo` y `pagos.anular_devolucion` (admin y contabilidad).
 *
 * Todo de solo inserción (trigger y REVOKE), como el resto del libro.
 */

const REQUEST_ID = 'migracion:1797104277195_create_depositos_anulaciones_table'

const PERMISOS: Record<string, string> = {
    'cajas.anular_deposito':
        'Anular un depósito que el banco aún no muestra: el efectivo vuelve a la custodia o al turno de donde salió',
    'pagos.devolver_saldo':
        'Devolver al cliente su saldo a favor por transferencia o cheque desde una cuenta bancaria de la empresa',
    'pagos.anular_devolucion': 'Anular una devolución de saldo a favor que el banco aún no muestra',
}

const INMUTABLES = [
    'ledger.depositos_anulaciones',
    'billing.devoluciones_saldo',
    'billing.devoluciones_saldo_fuentes',
    'billing.devoluciones_saldo_anulaciones',
]

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE ledger.depositos_anulaciones (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                deposito_id bigint NOT NULL UNIQUE REFERENCES ledger.depositos(id),
                empresa_id bigint NOT NULL REFERENCES core.empresas(id),
                asiento_id bigint NOT NULL REFERENCES ledger.asientos(id),
                motivo text NOT NULL CHECK (length(btrim(motivo)) > 0),
                anulado_por bigint REFERENCES core.usuarios(id),
                anulado_en timestamptz NOT NULL DEFAULT now()
            );

            ALTER TABLE ledger.depositos DROP CONSTRAINT depositos_boleta;
            CREATE INDEX depositos_boleta ON ledger.depositos (empresa_id, cuenta_id, boleta);

            -- la boleta es única entre los depósitos vigentes de la cuenta (uno anulado la libera)
            CREATE FUNCTION ledger.validar_boleta_deposito() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                PERFORM pg_advisory_xact_lock(3102, hashtext(NEW.empresa_id || ':' || NEW.cuenta_id || ':' || NEW.boleta));
                IF EXISTS (
                    SELECT 1 FROM ledger.depositos d
                     WHERE d.empresa_id = NEW.empresa_id AND d.cuenta_id = NEW.cuenta_id AND d.boleta = NEW.boleta
                       AND NOT EXISTS (SELECT 1 FROM ledger.depositos_anulaciones x WHERE x.deposito_id = d.id)
                ) THEN
                    RAISE EXCEPTION 'La boleta % ya está registrada en la cuenta %', NEW.boleta, NEW.cuenta_id
                        USING ERRCODE = 'unique_violation', CONSTRAINT = 'depositos_boleta';
                END IF;
                RETURN NEW;
            END $$;
            CREATE TRIGGER depositos_boleta_vigente BEFORE INSERT ON ledger.depositos
                FOR EACH ROW EXECUTE FUNCTION ledger.validar_boleta_deposito();

            CREATE TABLE billing.devoluciones_saldo (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas(id),
                cliente_id bigint NOT NULL REFERENCES core.clientes(id),
                monto numeric(14,2) NOT NULL CHECK (monto > 0),
                metodo text NOT NULL CHECK (metodo IN ('transferencia', 'cheque')),
                cuenta_bancaria_id bigint NOT NULL REFERENCES billing.cuentas_bancarias(id),
                cuenta_id bigint NOT NULL REFERENCES ledger.cuentas(id),
                referencia text NOT NULL CHECK (length(btrim(referencia)) > 0),
                motivo text NOT NULL CHECK (length(btrim(motivo)) > 0),
                fecha date NOT NULL,
                registrado_por bigint REFERENCES core.usuarios(id),
                created_at timestamptz NOT NULL DEFAULT now()
            );
            CREATE INDEX devoluciones_saldo_cliente ON billing.devoluciones_saldo (empresa_id, cliente_id);
            CREATE INDEX devoluciones_saldo_referencia ON billing.devoluciones_saldo (cuenta_id, metodo, referencia);

            CREATE TABLE billing.devoluciones_saldo_fuentes (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                devolucion_id bigint NOT NULL REFERENCES billing.devoluciones_saldo(id),
                pago_id bigint REFERENCES billing.pagos(id),
                saldo_inicial_id bigint REFERENCES billing.saldos_iniciales(id),
                nota_credito_id bigint REFERENCES billing.notas_credito(id),
                monto numeric(14,2) NOT NULL CHECK (monto > 0),
                CONSTRAINT devoluciones_saldo_fuentes_una CHECK (
                    num_nonnulls(pago_id, saldo_inicial_id, nota_credito_id) = 1
                )
            );
            CREATE INDEX devoluciones_saldo_fuentes_devolucion ON billing.devoluciones_saldo_fuentes (devolucion_id);
            CREATE INDEX devoluciones_saldo_fuentes_pago ON billing.devoluciones_saldo_fuentes (pago_id) WHERE pago_id IS NOT NULL;
            CREATE INDEX devoluciones_saldo_fuentes_saldo ON billing.devoluciones_saldo_fuentes (saldo_inicial_id) WHERE saldo_inicial_id IS NOT NULL;
            CREATE INDEX devoluciones_saldo_fuentes_nota ON billing.devoluciones_saldo_fuentes (nota_credito_id) WHERE nota_credito_id IS NOT NULL;

            CREATE TABLE billing.devoluciones_saldo_anulaciones (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                devolucion_id bigint NOT NULL UNIQUE REFERENCES billing.devoluciones_saldo(id),
                asiento_id bigint NOT NULL REFERENCES ledger.asientos(id),
                motivo text NOT NULL CHECK (length(btrim(motivo)) > 0),
                anulado_por bigint REFERENCES core.usuarios(id),
                anulado_en timestamptz NOT NULL DEFAULT now()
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
                IF NOT 'devolucion_saldo' = ANY (valores) THEN
                    valores := valores || 'devolucion_saldo'::text;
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
        this.schema.raw(`
            DROP TABLE billing.devoluciones_saldo_anulaciones;
            DROP TABLE billing.devoluciones_saldo_fuentes;
            DROP TABLE billing.devoluciones_saldo;
            DROP TRIGGER depositos_boleta_vigente ON ledger.depositos;
            DROP FUNCTION ledger.validar_boleta_deposito();
            DROP TABLE ledger.depositos_anulaciones;
            -- la boleta vuelve a ser única solo si no hay repetidas (un anulado y su correcto)
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM ledger.depositos GROUP BY empresa_id, cuenta_id, boleta HAVING count(*) > 1) THEN
                    DROP INDEX ledger.depositos_boleta;
                    ALTER TABLE ledger.depositos ADD CONSTRAINT depositos_boleta UNIQUE (empresa_id, cuenta_id, boleta);
                END IF;
            END $$;
        `)
    }
}
