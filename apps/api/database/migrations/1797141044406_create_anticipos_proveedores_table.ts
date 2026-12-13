import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import { instalarPaquete, instalacionVigente, paqueteDePais } from '#fiscal/instalador'

/**
 * B8 del plan de contabilidad (decisión 8 del PM: «anticipo a proveedor, aprobado como se propuso»):
 *
 * - `ledger.anticipos_proveedores` (+ `_anulaciones`): lo que se le paga a un proveedor antes de su
 *   factura, desde una caja (su turno abierto), un banco del libro o una cuenta bancaria propia.
 *   Asiento `anticipo_proveedor`: `1.1.16 Anticipos a proveedores (auxiliar) / Caja | Banco`. Se
 *   anula solo sin aplicaciones vigentes.
 * - `ledger.anticipos_proveedores_aplicaciones` (+ `_anulaciones`): un anticipo que cubre (total o
 *   parcialmente) compras al crédito del mismo proveedor y empresa. Asiento `aplicacion_anticipo`:
 *   `2.1.03 Proveedores / 1.1.16 Anticipos a proveedores`, los dos con el proveedor. El saldo de la
 *   compra resta las aplicaciones vigentes (igual que los pagos).
 * - gt-2026.8: la cuenta `1.1.16` en cada empresa instalada; orígenes de asiento nuevos y los permisos
 *   `compras.registrar_anticipo`, `compras.aplicar_anticipo`, `compras.anular_anticipo` y
 *   `compras.anular_aplicacion_anticipo` (admin y contabilidad, con su diff en `audit.cambios`).
 *
 * Todo de solo inserción (trigger y REVOKE), como el resto del libro.
 */

const REQUEST_ID = 'migracion:1797141044406_create_anticipos_proveedores_table'

const PERMISOS: Record<string, string> = {
    'compras.registrar_anticipo':
        'Registrar un anticipo a un proveedor (sale de caja o banco antes de su factura)',
    'compras.aplicar_anticipo': 'Aplicar el anticipo de un proveedor a sus compras al crédito',
    'compras.anular_anticipo': 'Anular un anticipo a proveedor sin aplicaciones, con asiento de reverso',
    'compras.anular_aplicacion_anticipo':
        'Deshacer la aplicación de un anticipo a una compra, con asiento de reverso',
}

const INMUTABLES = [
    'ledger.anticipos_proveedores',
    'ledger.anticipos_proveedores_anulaciones',
    'ledger.anticipos_proveedores_aplicaciones',
    'ledger.anticipos_proveedores_aplicaciones_anulaciones',
]

const ORIGENES = ['anticipo_proveedor', 'aplicacion_anticipo']

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE ledger.anticipos_proveedores (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                proveedor_id bigint NOT NULL REFERENCES ledger.proveedores (id),
                fecha date NOT NULL,
                metodo text NOT NULL CHECK (metodo IN ('caja', 'banco', 'cuenta_bancaria')),
                caja_id bigint REFERENCES ledger.cajas (id),
                turno_id bigint REFERENCES ledger.cajas_turnos (id),
                banco_id bigint REFERENCES ledger.bancos (id),
                cuenta_bancaria_id bigint REFERENCES billing.cuentas_bancarias (id),
                cuenta_id bigint NOT NULL REFERENCES ledger.cuentas (id),
                monto numeric(14,2) NOT NULL CHECK (monto > 0),
                referencia text,
                descripcion text,
                registrado_por bigint REFERENCES core.usuarios (id),
                created_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT anticipos_proveedores_origen CHECK (
                    (metodo = 'caja' AND caja_id IS NOT NULL AND banco_id IS NULL AND cuenta_bancaria_id IS NULL)
                    OR (metodo = 'banco' AND banco_id IS NOT NULL AND caja_id IS NULL AND cuenta_bancaria_id IS NULL)
                    OR (metodo = 'cuenta_bancaria' AND cuenta_bancaria_id IS NOT NULL AND caja_id IS NULL AND banco_id IS NULL))
            );
            CREATE INDEX anticipos_proveedores_proveedor ON ledger.anticipos_proveedores (proveedor_id, fecha);
            CREATE INDEX anticipos_proveedores_turno ON ledger.anticipos_proveedores (turno_id) WHERE turno_id IS NOT NULL;

            CREATE TABLE ledger.anticipos_proveedores_anulaciones (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                anticipo_id bigint NOT NULL UNIQUE REFERENCES ledger.anticipos_proveedores (id),
                asiento_id bigint NOT NULL REFERENCES ledger.asientos (id),
                motivo text NOT NULL CHECK (length(btrim(motivo)) >= 3),
                anulado_por bigint REFERENCES core.usuarios (id),
                anulado_en timestamptz NOT NULL DEFAULT now()
            );

            CREATE TABLE ledger.anticipos_proveedores_aplicaciones (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                anticipo_id bigint NOT NULL REFERENCES ledger.anticipos_proveedores (id),
                compra_id bigint NOT NULL REFERENCES ledger.compras (id),
                fecha date NOT NULL,
                monto numeric(14,2) NOT NULL CHECK (monto > 0),
                registrado_por bigint REFERENCES core.usuarios (id),
                created_at timestamptz NOT NULL DEFAULT now()
            );
            CREATE INDEX anticipos_proveedores_aplicaciones_anticipo ON ledger.anticipos_proveedores_aplicaciones (anticipo_id);
            CREATE INDEX anticipos_proveedores_aplicaciones_compra ON ledger.anticipos_proveedores_aplicaciones (compra_id);

            -- la compra es del mismo proveedor y empresa del anticipo
            CREATE FUNCTION ledger.validar_aplicacion_anticipo() RETURNS trigger
            LANGUAGE plpgsql AS $fn$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM ledger.anticipos_proveedores a JOIN ledger.compras c ON c.id = NEW.compra_id
                                WHERE a.id = NEW.anticipo_id AND c.empresa_id = a.empresa_id AND c.proveedor_id = a.proveedor_id) THEN
                    RAISE EXCEPTION 'La compra % no es del proveedor ni de la empresa del anticipo %', NEW.compra_id, NEW.anticipo_id
                        USING ERRCODE = 'check_violation', CONSTRAINT = 'aplicacion_anticipo_de_otro_proveedor';
                END IF;
                RETURN NEW;
            END
            $fn$;
            CREATE TRIGGER anticipos_proveedores_aplicaciones_validar BEFORE INSERT ON ledger.anticipos_proveedores_aplicaciones
                FOR EACH ROW EXECUTE FUNCTION ledger.validar_aplicacion_anticipo();

            CREATE TABLE ledger.anticipos_proveedores_aplicaciones_anulaciones (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                aplicacion_id bigint NOT NULL UNIQUE REFERENCES ledger.anticipos_proveedores_aplicaciones (id),
                asiento_id bigint NOT NULL REFERENCES ledger.asientos (id),
                motivo text NOT NULL CHECK (length(btrim(motivo)) >= 3),
                anulado_por bigint REFERENCES core.usuarios (id),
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
                nuevo text;
            BEGIN
                SELECT array_agg(DISTINCT m[1]) INTO valores
                  FROM pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
                 WHERE c.conname = 'asientos_origen_tipo_check' AND c.conrelid = 'ledger.asientos'::regclass;
                FOREACH nuevo IN ARRAY ARRAY[${ORIGENES.map((o) => `'${o}'`).join(', ')}] LOOP
                    IF NOT nuevo = ANY (valores) THEN
                        valores := valores || nuevo;
                    END IF;
                END LOOP;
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

        // gt-2026.8: 1.1.16 Anticipos a proveedores en cada empresa instalada (aditivo e idempotente)
        this.defer(async (cliente) => {
            const hoy = DateTime.now().setZone('America/Guatemala').toISODate()!
            const empresas = (await cliente
                .from('core.empresas')
                .orderBy('id')
                .select('id', 'pais')) as Array<{ id: number; pais: string }>
            for (const empresa of empresas) {
                const vigente = await instalacionVigente(cliente, Number(empresa.id))
                if (!vigente) continue
                await instalarPaquete(cliente, paqueteDePais(empresa.pais.trim()), Number(empresa.id), {
                    instaladaPor: null,
                    hoy,
                })
            }
        })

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
        // los anticipos son del libro (solo inserción): el reverso solo existe para una base sin
        // anticipos; la versión 2026.8 del catálogo y los permisos se quedan
        this.schema.raw(`
            DROP TABLE IF EXISTS ledger.anticipos_proveedores_aplicaciones_anulaciones;
            DROP TABLE IF EXISTS ledger.anticipos_proveedores_aplicaciones;
            DROP FUNCTION IF EXISTS ledger.validar_aplicacion_anticipo();
            DROP TABLE IF EXISTS ledger.anticipos_proveedores_anulaciones;
            DROP TABLE IF EXISTS ledger.anticipos_proveedores;
        `)
    }
}
