import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Rendimiento del dashboard: cartera vencida al cierre de cada mes ya terminado, guardada en vez de
 * recalcularse en cada carga (11 cortes de `fuenteCarteraHistorica` por petición saturaban el pool).
 *
 *  - `billing.cartera_cierres_meses`: un mes calculado (`vigente`) o por recalcular.
 *  - `billing.cartera_cierres`: el vencido de ese mes por empresa.
 *
 * Invalidación explícita, sin TTL (regla 5): el vencido al cierre del mes M solo cambia con un asiento
 * de fecha ≤ fin de M o con una factura emitida (o anulada) en un día ≤ fin de M. Los disparadores de
 * `ledger.asientos` y `billing.facturas` marcan por recalcular todos los meses desde el de esa fecha
 * (solo si es de un mes ya terminado: lo del mes en curso no toca ningún cierre guardado). El libro
 * no se modifica (regla 4): solo se lee.
 *
 * Concurrencia (regla 14): quien invalida toma el candado consultivo compartido
 * `hashtext('billing.cartera_cierres')` hasta su commit; quien recalcula toma el exclusivo (sin
 * esperar: si no puede, calcula en vivo y no guarda). Así el recálculo nunca guarda una foto tomada
 * antes del commit de un asiento atrasado que ya lo había invalidado.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE billing.cartera_cierres_meses (
                mes date PRIMARY KEY CHECK (extract(day FROM mes) = 1),
                vigente boolean NOT NULL DEFAULT false,
                calculado_en timestamptz,
                invalidado_en timestamptz,
                invalidaciones integer NOT NULL DEFAULT 0
            );
            CREATE TABLE billing.cartera_cierres (
                mes date NOT NULL REFERENCES billing.cartera_cierres_meses (mes) ON DELETE CASCADE,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                vencido numeric(14, 2) NOT NULL,
                PRIMARY KEY (mes, empresa_id)
            );

            CREATE FUNCTION billing.invalidar_cartera_cierres(p_dia date) RETURNS void
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
            BEGIN
                IF p_dia IS NULL
                   OR p_dia >= date_trunc('month', now() AT TIME ZONE 'America/Guatemala')::date THEN
                    RETURN;
                END IF;
                PERFORM pg_advisory_xact_lock_shared(hashtext('billing.cartera_cierres'));
                UPDATE billing.cartera_cierres_meses
                   SET vigente = false, invalidado_en = now(), invalidaciones = invalidaciones + 1
                 WHERE mes >= date_trunc('month', p_dia)::date AND vigente;
            END
            $fn$;
            REVOKE EXECUTE ON FUNCTION billing.invalidar_cartera_cierres(date) FROM PUBLIC;

            CREATE FUNCTION billing.cartera_cierres_por_asientos() RETURNS trigger
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
            BEGIN
                PERFORM billing.invalidar_cartera_cierres((SELECT min(fecha) FROM nuevos));
                RETURN NULL;
            END
            $fn$;
            CREATE TRIGGER asientos_cartera_cierres
                AFTER INSERT ON ledger.asientos
                REFERENCING NEW TABLE AS nuevos
                FOR EACH STATEMENT EXECUTE FUNCTION billing.cartera_cierres_por_asientos();

            CREATE FUNCTION billing.cartera_cierres_por_facturas_nuevas() RETURNS trigger
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
            BEGIN
                PERFORM billing.invalidar_cartera_cierres(
                    (SELECT min((emitida_en AT TIME ZONE 'America/Guatemala')::date) FROM nuevas));
                RETURN NULL;
            END
            $fn$;
            CREATE TRIGGER facturas_cartera_cierres_insert
                AFTER INSERT ON billing.facturas
                REFERENCING NEW TABLE AS nuevas
                FOR EACH STATEMENT EXECUTE FUNCTION billing.cartera_cierres_por_facturas_nuevas();

            CREATE TRIGGER facturas_cartera_cierres_delete
                AFTER DELETE ON billing.facturas
                REFERENCING OLD TABLE AS nuevas
                FOR EACH STATEMENT EXECUTE FUNCTION billing.cartera_cierres_por_facturas_nuevas();

            CREATE FUNCTION billing.cartera_cierres_por_factura_cambiada() RETURNS trigger
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
            BEGIN
                PERFORM billing.invalidar_cartera_cierres(least(
                    (OLD.emitida_en AT TIME ZONE 'America/Guatemala')::date,
                    (NEW.emitida_en AT TIME ZONE 'America/Guatemala')::date,
                    (OLD.anulada_en AT TIME ZONE 'America/Guatemala')::date,
                    (NEW.anulada_en AT TIME ZONE 'America/Guatemala')::date));
                RETURN NULL;
            END
            $fn$;
            CREATE TRIGGER facturas_cartera_cierres_update
                AFTER UPDATE OF emitida_en, anulada_en, total ON billing.facturas
                FOR EACH ROW
                WHEN (OLD.emitida_en IS DISTINCT FROM NEW.emitida_en
                      OR OLD.anulada_en IS DISTINCT FROM NEW.anulada_en
                      OR OLD.total IS DISTINCT FROM NEW.total)
                EXECUTE FUNCTION billing.cartera_cierres_por_factura_cambiada();

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT, UPDATE, DELETE
                        ON billing.cartera_cierres_meses, billing.cartera_cierres TO argosisp_app;
                END IF;
            END
            $do$;
        `)
    }

    async down() {
        this.schema.raw(`
            DROP TRIGGER IF EXISTS facturas_cartera_cierres_update ON billing.facturas;
            DROP TRIGGER IF EXISTS facturas_cartera_cierres_delete ON billing.facturas;
            DROP TRIGGER IF EXISTS facturas_cartera_cierres_insert ON billing.facturas;
            DROP TRIGGER IF EXISTS asientos_cartera_cierres ON ledger.asientos;
            DROP FUNCTION IF EXISTS billing.cartera_cierres_por_factura_cambiada();
            DROP FUNCTION IF EXISTS billing.cartera_cierres_por_facturas_nuevas();
            DROP FUNCTION IF EXISTS billing.cartera_cierres_por_asientos();
            DROP FUNCTION IF EXISTS billing.invalidar_cartera_cierres(date);
            DROP TABLE IF EXISTS billing.cartera_cierres;
            DROP TABLE IF EXISTS billing.cartera_cierres_meses;
        `)
    }
}
