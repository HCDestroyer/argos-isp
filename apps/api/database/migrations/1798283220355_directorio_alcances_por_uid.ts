import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Directorio de clientes (contrato Iris 0.20.1 §16.3): el alcance por rol y por usuario queda ligado al
 * `servidor_uid` del servidor, no solo al id de la conexión. Dar de baja un servidor y volver a conectarlo
 * con el mismo uid devuelve sus alcances solos; con otro uid es otro servidor y no hereda nada.
 *
 * - `servidor_uid` en `core.directorio_alcances`: el de la conexión de `servidor_id` (null en el servidor
 *   propio, que no tiene uid de conexión ni se da de baja). Se llena con los datos actuales y un trigger lo
 *   copia en cada alta o cambio de `servidor_id`; el uid de una conexión nunca cambia (§16.9).
 * - `servidor_id` se conserva: es la conexión con la que se dio el par (y la del propio).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE core.directorio_alcances ADD COLUMN servidor_uid uuid;

            UPDATE core.directorio_alcances a
               SET servidor_uid = s.servidor_uid
              FROM core.directorio_servidores s
             WHERE s.id = a.servidor_id;

            CREATE FUNCTION core.directorio_alcances_uid() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                SELECT s.servidor_uid INTO NEW.servidor_uid
                  FROM core.directorio_servidores s
                 WHERE s.id = NEW.servidor_id;
                RETURN NEW;
            END;
            $$;

            CREATE TRIGGER directorio_alcances_uid
                BEFORE INSERT OR UPDATE OF servidor_id ON core.directorio_alcances
                FOR EACH ROW EXECUTE FUNCTION core.directorio_alcances_uid();

            CREATE INDEX directorio_alcances_uid ON core.directorio_alcances (servidor_uid)
                WHERE servidor_uid IS NOT NULL;
        `)
    }

    async down() {
        this.schema.raw(`
            DROP TRIGGER IF EXISTS directorio_alcances_uid ON core.directorio_alcances;
            DROP FUNCTION IF EXISTS core.directorio_alcances_uid();
            DROP INDEX IF EXISTS core.directorio_alcances_uid;
            ALTER TABLE core.directorio_alcances DROP COLUMN IF EXISTS servidor_uid;
        `)
    }
}
