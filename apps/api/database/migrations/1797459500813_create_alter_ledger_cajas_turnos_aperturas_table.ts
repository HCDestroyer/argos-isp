import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A3 · «Abrir y cerrar caja» (aprobado por el PM el 16 dic 2026): el conteo de apertura.
 *
 * - `denominaciones_apertura`: conteo por billete y moneda al abrir (mismo formato que el cierre).
 * - `motivo_apertura` (de una lista) y `nota_apertura`: por qué lo contado al abrir no es
 *   `fondo_esperado`. Van juntos (los dos o ninguno). La acción los exige cuando hay diferencia.
 * - La diferencia de apertura no es columna: es `fondo_inicial − fondo_esperado` (lo contado menos
 *   lo que debía haber). No se le carga a nadie (recomendación 2 del PM). Con motivo deja su asiento
 *   (decisión del líder, 16 dic): origen nuevo `apertura_caja` en `asientos_origen_tipo_check`.
 * - El trigger `cajas_turnos_inmutable` protege también estas columnas: el cierre no cambia los
 *   datos de apertura. `argosisp_app` solo las escribe al insertar (no tiene UPDATE sobre ellas).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            DO $$
            DECLARE
                valores text[];
            BEGIN
                SELECT array_agg(DISTINCT m[1]) INTO valores
                  FROM pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
                 WHERE c.conname = 'asientos_origen_tipo_check' AND c.conrelid = 'ledger.asientos'::regclass;
                IF NOT 'apertura_caja' = ANY (valores) THEN
                    valores := valores || 'apertura_caja'::text;
                END IF;
                ALTER TABLE ledger.asientos DROP CONSTRAINT asientos_origen_tipo_check;
                EXECUTE format('ALTER TABLE ledger.asientos ADD CONSTRAINT asientos_origen_tipo_check CHECK (origen_tipo = ANY (%L::text[]))', valores);
            END $$;

            ALTER TABLE ledger.cajas_turnos
                ADD COLUMN denominaciones_apertura jsonb,
                ADD COLUMN motivo_apertura text
                    CONSTRAINT cajas_turnos_motivo_apertura CHECK (
                        motivo_apertura IS NULL
                        OR motivo_apertura IN ('falto_al_cerrar', 'se_tomo_cambio', 'error_al_contar', 'otro')),
                ADD COLUMN nota_apertura text,
                ADD CONSTRAINT cajas_turnos_nota_apertura CHECK (
                    (motivo_apertura IS NULL AND nota_apertura IS NULL)
                    OR (motivo_apertura IS NOT NULL AND length(btrim(coalesce(nota_apertura, ''))) >= 3));

            CREATE OR REPLACE FUNCTION ledger.proteger_turno_caja() RETURNS trigger
            LANGUAGE plpgsql AS $fn$
            BEGIN
                IF TG_OP = 'DELETE' THEN
                    RAISE EXCEPTION 'El turno de caja % no se puede borrar', OLD.id
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
                IF OLD.cerrado_en IS NOT NULL THEN
                    RAISE EXCEPTION 'El turno de caja % ya está cerrado: no se puede modificar', OLD.id
                        USING ERRCODE = 'insufficient_privilege',
                              HINT = 'Una diferencia se corrige con un asiento, nunca editando el cierre.';
                END IF;
                IF NEW.cerrado_en IS NULL THEN
                    RAISE EXCEPTION 'El turno de caja % solo admite su cierre', OLD.id
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
                IF NEW.id IS DISTINCT FROM OLD.id
                   OR NEW.caja_id IS DISTINCT FROM OLD.caja_id
                   OR NEW.abierto_en IS DISTINCT FROM OLD.abierto_en
                   OR NEW.abierto_por IS DISTINCT FROM OLD.abierto_por
                   OR NEW.fondo_inicial IS DISTINCT FROM OLD.fondo_inicial
                   OR NEW.fondo_esperado IS DISTINCT FROM OLD.fondo_esperado
                   OR NEW.denominaciones_apertura IS DISTINCT FROM OLD.denominaciones_apertura
                   OR NEW.motivo_apertura IS DISTINCT FROM OLD.motivo_apertura
                   OR NEW.nota_apertura IS DISTINCT FROM OLD.nota_apertura
                   OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                    RAISE EXCEPTION 'El cierre del turno de caja % no puede cambiar los datos de apertura', OLD.id
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
                RETURN NEW;
            END
            $fn$;
        `)
    }

    async down() {
        this.schema.raw(`
            CREATE OR REPLACE FUNCTION ledger.proteger_turno_caja() RETURNS trigger
            LANGUAGE plpgsql AS $fn$
            BEGIN
                IF TG_OP = 'DELETE' THEN
                    RAISE EXCEPTION 'El turno de caja % no se puede borrar', OLD.id
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
                IF OLD.cerrado_en IS NOT NULL THEN
                    RAISE EXCEPTION 'El turno de caja % ya está cerrado: no se puede modificar', OLD.id
                        USING ERRCODE = 'insufficient_privilege',
                              HINT = 'Una diferencia se corrige con un asiento, nunca editando el cierre.';
                END IF;
                IF NEW.cerrado_en IS NULL THEN
                    RAISE EXCEPTION 'El turno de caja % solo admite su cierre', OLD.id
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
                IF NEW.id IS DISTINCT FROM OLD.id
                   OR NEW.caja_id IS DISTINCT FROM OLD.caja_id
                   OR NEW.abierto_en IS DISTINCT FROM OLD.abierto_en
                   OR NEW.abierto_por IS DISTINCT FROM OLD.abierto_por
                   OR NEW.fondo_inicial IS DISTINCT FROM OLD.fondo_inicial
                   OR NEW.fondo_esperado IS DISTINCT FROM OLD.fondo_esperado
                   OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                    RAISE EXCEPTION 'El cierre del turno de caja % no puede cambiar los datos de apertura', OLD.id
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
                RETURN NEW;
            END
            $fn$;

            ALTER TABLE ledger.cajas_turnos
                DROP CONSTRAINT IF EXISTS cajas_turnos_nota_apertura,
                DROP COLUMN IF EXISTS nota_apertura,
                DROP COLUMN IF EXISTS motivo_apertura,
                DROP COLUMN IF EXISTS denominaciones_apertura;
        `)
    }
}
