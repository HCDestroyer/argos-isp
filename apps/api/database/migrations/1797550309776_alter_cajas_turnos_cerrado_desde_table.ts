import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A3 · Pedido de A4 del 17 dic (diseño «Abrir y cerrar caja», 409 `sin_turno_abierto`: «Marta Gómez
 * (supervisora) lo cerró hoy a las 16:40 desde Cajas y efectivo»). Desde dónde se cerró un turno:
 *
 * - `cerrado_canal`: el canal de la petición que lo cerró (`panel`, `api`, `ia`…).
 * - `cerrado_desde`: la pantalla del panel que lo cerró (`desde` de `POST /cajas/:id/cerrar`):
 *   `cajas`, `cajas_y_efectivo` o `barra_superior`. Opcional.
 *
 * Los dos se escriben en el UPDATE del cierre (el trigger `cajas_turnos_inmutable` ya impide tocarlos
 * después) y quedan null en los turnos cerrados antes. `argosisp_app` recibe UPDATE solo sobre estas
 * dos columnas, como las demás del cierre.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE ledger.cajas_turnos
                ADD COLUMN cerrado_canal text,
                ADD COLUMN cerrado_desde text
                    CONSTRAINT cajas_turnos_cerrado_desde CHECK (
                        cerrado_desde IS NULL
                        OR cerrado_desde IN ('cajas', 'cajas_y_efectivo', 'barra_superior'));

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT UPDATE (cerrado_canal, cerrado_desde) ON ledger.cajas_turnos TO argosisp_app;
                END IF;
            END
            $do$;
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE ledger.cajas_turnos
                DROP CONSTRAINT IF EXISTS cajas_turnos_cerrado_desde,
                DROP COLUMN IF EXISTS cerrado_desde,
                DROP COLUMN IF EXISTS cerrado_canal;
        `)
    }
}
