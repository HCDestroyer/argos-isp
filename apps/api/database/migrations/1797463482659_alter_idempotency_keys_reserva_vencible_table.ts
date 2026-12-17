import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Reserva de `Idempotency-Key` que vence (pedido de A4, cobro «cargando» y luego «Conflicto»):
 * una petición que muere antes de responder (reinicio de la API, conexión cortada) dejaba la
 * fila sin respuesta para siempre y cada reintento respondía 409 `idempotencia_en_curso`.
 *
 * - `token`: ficha de la reserva vigente. Retomar la reserva la cambia; la petición anterior ya no
 *   puede confirmar su efecto ni guardar su respuesta (fencing token).
 * - `vigente_hasta`: la instancia dueña la renueva cada pocos segundos mientras la petición vive.
 *   Vencida, otra instancia puede retomarla con un UPDATE atómico.
 * - `efecto_confirmado_en`: lo escribe la acción de dominio dentro de SU transacción (mismo COMMIT
 *   que el pago). Con efecto confirmado la reserva nunca se retoma: si no hay respuesta guardada,
 *   el reintento recibe 409 `idempotencia_sin_respuesta` (revisar antes de repetir).
 * - `instancia`: qué proceso la tiene (diagnóstico), `retomas`: cuántas veces se retomó.
 *
 * Filas viejas sin respuesta: no sabemos si su acción llegó a confirmar (el código anterior no lo
 * marcaba), así que se marcan con efecto confirmado. Nunca se re-ejecutan: responden
 * `idempotencia_sin_respuesta` y el panel reintenta con una clave nueva tras revisar los pagos.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE core.idempotency_keys
                ADD COLUMN token uuid NOT NULL DEFAULT gen_random_uuid(),
                ADD COLUMN reservada_en timestamptz NOT NULL DEFAULT now(),
                ADD COLUMN vigente_hasta timestamptz NOT NULL DEFAULT now() + interval '60 seconds',
                ADD COLUMN efecto_confirmado_en timestamptz,
                ADD COLUMN instancia text CHECK (length(instancia) <= 200),
                ADD COLUMN retomas integer NOT NULL DEFAULT 0 CHECK (retomas >= 0);
            UPDATE core.idempotency_keys
                SET reservada_en = created_at,
                    vigente_hasta = created_at,
                    efecto_confirmado_en = CASE WHEN respuesta IS NULL THEN created_at END;
            CREATE INDEX idempotency_keys_en_curso ON core.idempotency_keys (vigente_hasta)
                WHERE respuesta IS NULL;
        `)
    }

    async down() {
        this.schema.raw(`
            DROP INDEX IF EXISTS core.idempotency_keys_en_curso;
            ALTER TABLE core.idempotency_keys
                DROP COLUMN token,
                DROP COLUMN reservada_en,
                DROP COLUMN vigente_hasta,
                DROP COLUMN efecto_confirmado_en,
                DROP COLUMN instancia,
                DROP COLUMN retomas;
        `)
    }
}
