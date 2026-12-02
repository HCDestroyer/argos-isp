import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A3 · desaplicar y reasignar pagos (tableros «Factura, servicio y empresa», aprobados por el PM el
 * 30 nov 2026, pedidos 2 y 3 a la API).
 *
 * - `billing.pagos_reasignaciones` (solo inserción): cada vez que una parte de un pago deja una
 *   factura y pasa al saldo a favor del cliente (Anticipos) o a otra factura del mismo cliente y
 *   empresa. `origen` = `manual` (`pagos.desaplicar`, `pagos.reasignar`) o `anulacion_factura`
 *   (`facturas.anular` con `pagos.modo`).
 * - `billing.pagos_aplicaciones` admite filas negativas, siempre con su `reasignacion_id`: la parte
 *   que sale de la factura se registra con una fila espejo (nunca UPDATE). Σ monto por pago y factura
 *   sigue siendo lo aplicado neto y nunca queda bajo cero (trigger). La fila positiva de la factura
 *   destino también lleva `reasignacion_id`.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE billing.pagos_reasignaciones (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                pago_id bigint NOT NULL REFERENCES billing.pagos (id),
                cliente_id bigint NOT NULL REFERENCES core.clientes (id),
                factura_origen_id bigint NOT NULL REFERENCES billing.facturas (id),
                destino text NOT NULL CHECK (destino IN ('saldo_a_favor', 'factura')),
                factura_destino_id bigint REFERENCES billing.facturas (id),
                monto numeric(14, 2) NOT NULL CHECK (monto > 0),
                motivo text NOT NULL CHECK (char_length(motivo) BETWEEN 3 AND 500),
                origen text NOT NULL CHECK (origen IN ('manual', 'anulacion_factura')),
                anulacion_factura_id bigint REFERENCES billing.facturas (id),
                creado_por bigint REFERENCES core.usuarios (id),
                created_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT pagos_reasignaciones_destino CHECK (
                    (destino = 'saldo_a_favor' AND factura_destino_id IS NULL)
                    OR (destino = 'factura' AND factura_destino_id IS NOT NULL AND factura_destino_id <> factura_origen_id)
                ),
                CONSTRAINT pagos_reasignaciones_origen CHECK (
                    (origen = 'anulacion_factura') = (anulacion_factura_id IS NOT NULL)
                )
            );
            CREATE INDEX pagos_reasignaciones_pago ON billing.pagos_reasignaciones (pago_id);
            CREATE INDEX pagos_reasignaciones_factura_origen ON billing.pagos_reasignaciones (factura_origen_id);
            CREATE INDEX pagos_reasignaciones_factura_destino ON billing.pagos_reasignaciones (factura_destino_id)
                WHERE factura_destino_id IS NOT NULL;
            COMMENT ON TABLE billing.pagos_reasignaciones IS
                'Parte de un pago que dejó una factura: al saldo a favor (Anticipos) o a otra factura del mismo cliente y empresa';

            CREATE TRIGGER pagos_reasignaciones_inmutable BEFORE UPDATE OR DELETE ON billing.pagos_reasignaciones
                FOR EACH ROW EXECUTE FUNCTION audit.rechazar_modificacion();
            CREATE TRIGGER pagos_reasignaciones_sin_truncate BEFORE TRUNCATE ON billing.pagos_reasignaciones
                FOR EACH STATEMENT EXECUTE FUNCTION audit.rechazar_modificacion();

            ALTER TABLE billing.pagos_aplicaciones
                ADD COLUMN reasignacion_id bigint REFERENCES billing.pagos_reasignaciones (id),
                DROP CONSTRAINT pagos_aplicaciones_monto_check,
                ADD CONSTRAINT pagos_aplicaciones_monto
                    CHECK (monto > 0 OR (monto < 0 AND reasignacion_id IS NOT NULL));
            COMMENT ON COLUMN billing.pagos_aplicaciones.reasignacion_id IS
                'Reasignación que movió esta parte del pago (fila negativa en la factura de origen, positiva en la destino)';

            -- la fila negativa sale de lo aplicado neto del mismo pago a la misma factura, sin dejarlo bajo cero;
            -- las dos filas de una reasignación son de su pago y de sus facturas
            CREATE FUNCTION billing.validar_reasignacion_aplicacion() RETURNS trigger LANGUAGE plpgsql AS $$
            DECLARE
                r billing.pagos_reasignaciones%ROWTYPE;
                neto numeric;
            BEGIN
                IF NEW.reasignacion_id IS NULL THEN
                    RETURN NEW;
                END IF;
                SELECT * INTO r FROM billing.pagos_reasignaciones WHERE id = NEW.reasignacion_id;
                IF r.pago_id <> NEW.pago_id THEN
                    RAISE EXCEPTION 'La reasignación % es de otro pago', r.id USING ERRCODE = '23514';
                END IF;
                IF NEW.monto < 0 THEN
                    IF NEW.factura_id <> r.factura_origen_id OR NEW.monto <> -r.monto THEN
                        RAISE EXCEPTION 'La salida de la reasignación % no es su espejo', r.id USING ERRCODE = '23514';
                    END IF;
                    PERFORM pg_advisory_xact_lock(5107, (NEW.pago_id % 2147483647)::int);
                    SELECT coalesce(sum(monto), 0) INTO neto FROM billing.pagos_aplicaciones
                     WHERE pago_id = NEW.pago_id AND factura_id = NEW.factura_id;
                    IF neto + NEW.monto < 0 THEN
                        RAISE EXCEPTION 'El pago % no tiene aplicado % en la factura %', NEW.pago_id, -NEW.monto, NEW.factura_id
                            USING ERRCODE = '23514';
                    END IF;
                ELSIF r.destino <> 'factura' OR NEW.factura_id <> r.factura_destino_id OR NEW.monto > r.monto THEN
                    RAISE EXCEPTION 'La entrada de la reasignación % no es su destino', r.id USING ERRCODE = '23514';
                END IF;
                RETURN NEW;
            END $$;
            CREATE TRIGGER pagos_aplicaciones_reasignacion BEFORE INSERT ON billing.pagos_aplicaciones
                FOR EACH ROW EXECUTE FUNCTION billing.validar_reasignacion_aplicacion();

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT ON billing.pagos_reasignaciones TO argosisp_app;
                    REVOKE UPDATE, DELETE, TRUNCATE ON billing.pagos_reasignaciones FROM argosisp_app;
                END IF;
            END
            $do$;
        `)
    }

    async down() {
        this.schema.raw(`
            DROP TRIGGER IF EXISTS pagos_aplicaciones_reasignacion ON billing.pagos_aplicaciones;
            DROP FUNCTION IF EXISTS billing.validar_reasignacion_aplicacion();
            ALTER TABLE billing.pagos_aplicaciones DROP CONSTRAINT IF EXISTS pagos_aplicaciones_monto;
            -- las filas de reasignaciones no pueden quedar: sin su columna la historia sería ilegible
            ALTER TABLE billing.pagos_aplicaciones DISABLE TRIGGER pagos_aplicaciones_inmutable;
            DELETE FROM billing.pagos_aplicaciones WHERE reasignacion_id IS NOT NULL;
            ALTER TABLE billing.pagos_aplicaciones ENABLE TRIGGER pagos_aplicaciones_inmutable;
            ALTER TABLE billing.pagos_aplicaciones
                DROP COLUMN IF EXISTS reasignacion_id,
                ADD CONSTRAINT pagos_aplicaciones_monto_check CHECK (monto > 0);
            DROP TABLE IF EXISTS billing.pagos_reasignaciones;
        `)
    }
}
