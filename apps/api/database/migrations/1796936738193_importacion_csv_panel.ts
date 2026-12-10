import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A6 · importar desde «Otro sistema · Excel o CSV» en el panel (tableros `Pend1210ImportarCsv*`,
 * aprobados por el PM el 10 dic 2026; `contratos/importar-otros.md` §7.2).
 *
 * - `importacion.archivos`: tipo `csv` (un archivo por entidad del formato canónico, .csv o .xlsx)
 *   con su `entidad`, el `formato` y la `hoja` leída de un Excel, el encabezado (`columnas`) y las
 *   `filas` de datos. Con el encabezado guardado, la corrida sabe sin releer el archivo si falta una
 *   columna obligatoria.
 * - `importacion.corridas`: origen `csv` con `sistema` (la clave de idempotencia, `[a-z0-9_]`; en los
 *   demás orígenes es el mismo origen), `sistema_nombre` (como lo escribió la persona, para mostrar),
 *   `archivos` (entidad → archivo) y `decimales` (general y por archivo, como `--decimal`).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE importacion.archivos DROP CONSTRAINT archivos_tipo_check;
            ALTER TABLE importacion.archivos
                ADD CONSTRAINT archivos_tipo_check CHECK (tipo IN ('volcado', 'saldos_a_favor', 'csv')),
                ADD COLUMN entidad text NULL CHECK (entidad IN
                    ('routers', 'redes', 'planes', 'clientes', 'servicios', 'facturas', 'saldos', 'pagos', 'promesas')),
                ADD COLUMN formato text NULL CHECK (formato IN ('csv', 'xlsx')),
                ADD COLUMN hoja text NULL,
                ADD COLUMN columnas text[] NULL,
                ADD COLUMN filas integer NULL CHECK (filas >= 0),
                ADD CONSTRAINT archivos_csv_entidad CHECK ((tipo = 'csv') = (entidad IS NOT NULL)),
                ADD CONSTRAINT archivos_csv_formato CHECK ((tipo = 'csv') = (formato IS NOT NULL));

            ALTER TABLE importacion.corridas DROP CONSTRAINT corridas_origen_check;
            ALTER TABLE importacion.corridas DROP CONSTRAINT corridas_check;
            ALTER TABLE importacion.corridas
                ADD COLUMN sistema text NULL,
                ADD COLUMN sistema_nombre text NULL,
                ADD COLUMN archivos jsonb NULL CHECK (archivos IS NULL OR jsonb_typeof(archivos) = 'object'),
                ADD COLUMN decimales jsonb NULL CHECK (decimales IS NULL OR jsonb_typeof(decimales) = 'object');
            UPDATE importacion.corridas SET sistema = origen;
            ALTER TABLE importacion.corridas
                ALTER COLUMN sistema SET NOT NULL,
                ADD CONSTRAINT corridas_sistema_check CHECK (sistema ~ '^[a-z0-9_]{1,40}$'),
                ADD CONSTRAINT corridas_origen_check CHECK (origen IN ('mikrowisp', 'smartisp', 'wisphub', 'csv')),
                ADD CONSTRAINT corridas_volcado CHECK ((origen IN ('mikrowisp', 'smartisp')) = (volcado_id IS NOT NULL)),
                ADD CONSTRAINT corridas_csv_archivos CHECK ((origen = 'csv') = (archivos IS NOT NULL)),
                ADD CONSTRAINT corridas_sistema_origen CHECK (origen = 'csv' OR sistema = origen);
            CREATE INDEX corridas_empresa_sistema ON importacion.corridas (empresa_id, sistema);
        `)
    }

    async down() {
        this.schema.raw(`
            DELETE FROM importacion.corridas WHERE origen = 'csv';
            DROP INDEX IF EXISTS importacion.corridas_empresa_sistema;
            ALTER TABLE importacion.corridas
                DROP CONSTRAINT corridas_sistema_origen,
                DROP CONSTRAINT corridas_csv_archivos,
                DROP CONSTRAINT corridas_volcado,
                DROP CONSTRAINT corridas_origen_check,
                DROP CONSTRAINT corridas_sistema_check,
                DROP COLUMN decimales,
                DROP COLUMN archivos,
                DROP COLUMN sistema_nombre,
                DROP COLUMN sistema;
            ALTER TABLE importacion.corridas
                ADD CONSTRAINT corridas_origen_check CHECK (origen IN ('mikrowisp', 'smartisp', 'wisphub')),
                ADD CONSTRAINT corridas_check CHECK ((origen = 'wisphub') = (volcado_id IS NULL));

            DELETE FROM importacion.archivos a WHERE a.tipo = 'csv';
            ALTER TABLE importacion.archivos
                DROP CONSTRAINT archivos_csv_formato,
                DROP CONSTRAINT archivos_csv_entidad,
                DROP COLUMN filas,
                DROP COLUMN columnas,
                DROP COLUMN hoja,
                DROP COLUMN formato,
                DROP COLUMN entidad,
                DROP CONSTRAINT archivos_tipo_check;
            ALTER TABLE importacion.archivos
                ADD CONSTRAINT archivos_tipo_check CHECK (tipo IN ('volcado', 'saldos_a_favor'));
        `)
    }
}
