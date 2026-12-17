import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Búsqueda avanzada de clientes (diseño aprobado por el PM el 16 dic 2026, «◆» de A1).
 *
 * - Extensiones `unaccent` y `pg_trgm` (contrib de PostgreSQL 16; las dos son «trusted»: las crea
 *   el dueño de la base sin superusuario; la imagen `postgres:16.15-alpine` de CI y producción las
 *   trae).
 * - `core.texto_busqueda(text)`: función **inmutable** que deja un texto listo para comparar por
 *   partes: sin tildes, en minúsculas, ordinales sin sufijo («5ta.», «5a», «1ra» → «5», «1») y todo lo
 *   que no es letra o dígito como un espacio. «5a calle zona 1» y «5ta. Calle 0-41, Zona 1» quedan
 *   «5 calle zona 1» y «5 calle 0 41 zona 1»: cada palabra de la búsqueda está en la dirección.
 *   `unaccent(text)` es STABLE (depende del diccionario por defecto); con el diccionario explícito y
 *   el esquema escrito se puede declarar IMMUTABLE y usarse en índices.
 * - Columna generada `direccion_busqueda` (STORED) = `texto_busqueda(direccion || ' ' || referencia)`
 *   en `core.clientes` y `core.servicios`, con índice GIN de trigramas. Nadie la escribe: la calcula
 *   Postgres en cada INSERT/UPDATE.
 * - Índices para encontrar una factura por su número (transversal, anotado en `a1.md` para A3): el
 *   número del DTE sin ceros a la izquierda y la autorización en mayúsculas (`fiscal.dte`, donde
 *   viven serie, número y UUID desde §12.4), el id del sistema de origen de una factura importada
 *   (`billing.facturas.clave_externa` = `<sistema>:factura:<id>`) y el número de recibo.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE EXTENSION IF NOT EXISTS unaccent;
            CREATE EXTENSION IF NOT EXISTS pg_trgm;

            DO $do$
            DECLARE
                esquema_unaccent text;
                esquema_trgm text;
            BEGIN
                SELECT n.nspname INTO esquema_unaccent
                  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
                 WHERE e.extname = 'unaccent';
                SELECT n.nspname INTO esquema_trgm
                  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
                 WHERE e.extname = 'pg_trgm';

                EXECUTE format($f$
                    CREATE OR REPLACE FUNCTION core.texto_busqueda(valor text) RETURNS text
                    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $cuerpo$
                        SELECT btrim(regexp_replace(
                            regexp_replace(
                                lower(%1$I.unaccent('%1$I.unaccent'::regdictionary, valor)),
                                '([0-9]+)(ta|to|ra|ro|da|do|va|vo|na|no|ma|mo|a|o)\\M\\.{0,1}', '\\1', 'g'),
                            '[^a-z0-9]+', ' ', 'g'))
                    $cuerpo$
                $f$, esquema_unaccent);

                -- columnas generadas (STORED): la comparación por fila es un LIKE sobre texto ya normalizado,
                -- sin volver a quitar tildes en cada fila (con 6,000 clientes, de ~200 ms a ~20 ms)
                ALTER TABLE core.clientes ADD COLUMN direccion_busqueda text GENERATED ALWAYS AS
                    (core.texto_busqueda(coalesce(direccion, '') || ' ' || coalesce(referencia, ''))) STORED;
                ALTER TABLE core.servicios ADD COLUMN direccion_busqueda text GENERATED ALWAYS AS
                    (core.texto_busqueda(coalesce(direccion, '') || ' ' || coalesce(referencia::text, ''))) STORED;
                EXECUTE format('CREATE INDEX clientes_direccion_trgm ON core.clientes USING gin (direccion_busqueda %I.gin_trgm_ops)', esquema_trgm);
                EXECUTE format('CREATE INDEX servicios_direccion_trgm ON core.servicios USING gin (direccion_busqueda %I.gin_trgm_ops)', esquema_trgm);
            END
            $do$;

            CREATE INDEX dte_numero_busqueda ON fiscal.dte (ltrim(numero, '0'))
                WHERE numero IS NOT NULL AND documento_tipo IN ('factura', 'nota_debito');
            CREATE INDEX dte_autorizacion_mayusculas ON fiscal.dte (upper(autorizacion))
                WHERE autorizacion IS NOT NULL;
            CREATE INDEX facturas_id_externo ON billing.facturas
                (substr(clave_externa, strpos(clave_externa, ':factura:') + 9))
                WHERE strpos(clave_externa, ':factura:') > 0;
            CREATE INDEX recibos_numero_busqueda ON billing.recibos (numero);
        `)
    }

    async down() {
        this.schema.raw(`
            DROP INDEX IF EXISTS billing.recibos_numero_busqueda;
            DROP INDEX IF EXISTS billing.facturas_id_externo;
            DROP INDEX IF EXISTS fiscal.dte_autorizacion_mayusculas;
            DROP INDEX IF EXISTS fiscal.dte_numero_busqueda;
            DROP INDEX IF EXISTS core.servicios_direccion_trgm;
            DROP INDEX IF EXISTS core.clientes_direccion_trgm;
            ALTER TABLE core.servicios DROP COLUMN IF EXISTS direccion_busqueda;
            ALTER TABLE core.clientes DROP COLUMN IF EXISTS direccion_busqueda;
            DROP FUNCTION IF EXISTS core.texto_busqueda(text);
        `)
    }
}
