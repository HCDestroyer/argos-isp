import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Índices de la búsqueda de clientes del directorio (`dueno.ts`) y del buscador de contactos, medidos con
 * `EXPLAIN` sobre 10 000 clientes (`tests/core/directorio_rendimiento.spec.ts`):
 *
 * - `upper(codigo)`: el código se compara sin mayúsculas. Con el único de `codigo` el planificador no
 *   podía usar índice, y el `OR` con el nombre (trigramas) obligaba a recorrer toda la tabla. Con este
 *   índice el `OR` queda en `BitmapOr` de los dos.
 * - `core.clave_telefono(text)`: la misma clave de `claveTelefono` (solo dígitos, sin `00`, `502` delante si
 *   quedan 8), inmutable, con índice de expresión en `telefono` y `movil`. `sqlClaveTelefono` la llama, así
 *   que la búsqueda por teléfono deja de recorrer la tabla.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE FUNCTION core.clave_telefono(valor text) RETURNS text
                LANGUAGE sql IMMUTABLE PARALLEL SAFE
            AS $fn$
                SELECT CASE
                    WHEN d LIKE '00%' THEN substr(d, 3)
                    WHEN length(d) = 8 THEN '502' || d
                    ELSE d
                END
                  FROM (SELECT regexp_replace(coalesce(valor, ''), '\\D', '', 'g') AS d) AS x
            $fn$;

            CREATE INDEX clientes_codigo_mayusculas ON core.clientes (upper(codigo));
            CREATE INDEX clientes_telefono_clave ON core.clientes (core.clave_telefono(telefono));
            CREATE INDEX clientes_movil_clave ON core.clientes (core.clave_telefono(movil));
        `)
    }

    async down() {
        this.schema.raw(`
            DROP INDEX IF EXISTS core.clientes_movil_clave;
            DROP INDEX IF EXISTS core.clientes_telefono_clave;
            DROP INDEX IF EXISTS core.clientes_codigo_mayusculas;
            DROP FUNCTION IF EXISTS core.clave_telefono(text);
        `)
    }
}
