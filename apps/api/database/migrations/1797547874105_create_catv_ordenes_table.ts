import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Corte y reconexión del CATV (lotes T3b y T3c, `contratos/tipos-servicio.md` §5 y §5 bis).
 *
 * - `integraciones.catv_ordenes`: una orden por corte o reconexión del cable de un servicio, por SmartOLT
 *   (`disable_catv` / `enable_catv`, sueltas o en lotes `bulk_*` con `async=1`) o por el ACS de la
 *   empresa (TR-069, `setParameterValues` con la ruta del modelo). `origen_outbox_id` único: el mismo
 *   `servicio.estado_cambiado` nunca crea dos órdenes. Una abierta (`pendiente` o `en_curso`) por
 *   servicio y acción.
 * - `integraciones.equipos_servicio.catv_estado` (`habilitado` | `deshabilitado` | `no_soportado` | null):
 *   lo último que confirmó SmartOLT o el ACS. Un disparador lo borra cuando cambia el equipo del servicio
 *   (otra ONU u otro dispositivo del ACS), sin TTL.
 * - `integraciones.acs_modelos_catv`: por empresa y modelo de ONU (la clase de producto del ACS o el tipo
 *   de SmartOLT), la ruta TR-069 que apaga el RF de CATV y sus valores de encendido y apagado. Depende
 *   del fabricante: nunca hay una ruta fija; un modelo sin fila no se corta por el ACS.
 * - `integraciones.cortes_manuales.causa` suma `acs_sin_parametro` y `acs_fallo` (respaldo a Iris).
 * - Permisos `catv.reintentar` (admin, soporte), `acs.guardar_modelo_catv`, `acs.eliminar_modelo_catv` y
 *   `acs.probar_modelo_catv` (admin).
 */

const REQUEST_ID = 'migracion:1797547874105_catv_ordenes'

const PERMISOS: Record<string, { descripcion: string; roles: string[] }> = {
    'catv.reintentar': {
        descripcion: 'Volver a intentar el corte o la reconexión del CATV de un servicio (SmartOLT o ACS)',
        roles: ['admin', 'soporte'],
    },
    'acs.guardar_modelo_catv': {
        descripcion: 'Guardar la ruta TR-069 que corta el CATV de un modelo de ONU en el ACS de la empresa',
        roles: ['admin'],
    },
    'acs.eliminar_modelo_catv': {
        descripcion: 'Quitar la ruta TR-069 del CATV de un modelo de ONU (deja de cortarse por el ACS)',
        roles: ['admin'],
    },
    'acs.probar_modelo_catv': {
        descripcion: 'Leer en el ACS la ruta TR-069 del CATV de un modelo de ONU en un equipo real',
        roles: ['admin'],
    },
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE integraciones.equipos_servicio
                    ADD COLUMN IF NOT EXISTS catv_estado text NULL
                        CHECK (catv_estado IN ('habilitado', 'deshabilitado', 'no_soportado')),
                    ADD COLUMN IF NOT EXISTS catv_estado_en timestamptz NULL;

                CREATE OR REPLACE FUNCTION integraciones.equipos_servicio_catv_borrar()
                RETURNS trigger LANGUAGE plpgsql AS $f$
                BEGIN
                    IF NEW.smartolt_external_id IS DISTINCT FROM OLD.smartolt_external_id
                        OR NEW.acs_device_id IS DISTINCT FROM OLD.acs_device_id
                        OR NEW.smartolt_instancia_id IS DISTINCT FROM OLD.smartolt_instancia_id THEN
                        NEW.catv_estado := NULL;
                        NEW.catv_estado_en := NULL;
                    END IF;
                    RETURN NEW;
                END
                $f$;
                DROP TRIGGER IF EXISTS equipos_servicio_catv_borrar ON integraciones.equipos_servicio;
                CREATE TRIGGER equipos_servicio_catv_borrar
                    BEFORE UPDATE ON integraciones.equipos_servicio
                    FOR EACH ROW EXECUTE FUNCTION integraciones.equipos_servicio_catv_borrar();

                CREATE TABLE IF NOT EXISTS integraciones.acs_modelos_catv (
                    id bigserial PRIMARY KEY,
                    empresa_id bigint NOT NULL REFERENCES core.empresas (id) ON DELETE CASCADE,
                    modelo text NOT NULL CHECK (char_length(modelo) BETWEEN 1 AND 120),
                    ruta text NOT NULL CHECK (char_length(ruta) BETWEEN 3 AND 256),
                    valor_encendido text NOT NULL CHECK (char_length(valor_encendido) BETWEEN 1 AND 64),
                    valor_apagado text NOT NULL CHECK (char_length(valor_apagado) BETWEEN 1 AND 64),
                    tipo_valor text NOT NULL DEFAULT 'xsd:boolean'
                        CHECK (tipo_valor IN ('xsd:boolean', 'xsd:unsignedInt', 'xsd:int', 'xsd:string')),
                    nota text NULL CHECK (char_length(nota) <= 500),
                    probado_en timestamptz NULL,
                    prueba_ok boolean NULL,
                    prueba_error text NULL,
                    prueba_valor text NULL,
                    prueba_dispositivo text NULL,
                    version integer NOT NULL DEFAULT 1,
                    created_at timestamptz NOT NULL DEFAULT now(),
                    updated_at timestamptz NOT NULL DEFAULT now(),
                    CONSTRAINT acs_modelos_catv_valores_distintos CHECK (valor_encendido <> valor_apagado)
                );
                CREATE UNIQUE INDEX IF NOT EXISTS acs_modelos_catv_modelo
                    ON integraciones.acs_modelos_catv (empresa_id, lower(modelo));

                CREATE TABLE IF NOT EXISTS integraciones.catv_ordenes (
                    id bigserial PRIMARY KEY,
                    empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                    servicio_id bigint NOT NULL REFERENCES core.servicios (id) ON DELETE CASCADE,
                    via text NOT NULL CHECK (via IN ('smartolt', 'acs')),
                    smartolt_instancia_id bigint NULL
                        REFERENCES integraciones.smartolt_instancias (id) ON DELETE SET NULL,
                    onu_external_id text NULL,
                    acs_device_id text NULL,
                    acs_modelo_id bigint NULL REFERENCES integraciones.acs_modelos_catv (id) ON DELETE SET NULL,
                    accion text NOT NULL CHECK (accion IN ('cortar', 'reconectar')),
                    estado text NOT NULL DEFAULT 'pendiente'
                        CHECK (estado IN ('pendiente', 'en_curso', 'aplicado', 'fallido', 'cancelada', 'derivada')),
                    origen text NOT NULL CHECK (origen IN ('estado_cambiado', 'reintento', 'cambio_via')),
                    origen_outbox_id bigint NULL UNIQUE,
                    intentos integer NOT NULL DEFAULT 0 CHECK (intentos >= 0),
                    error text NULL,
                    tarea_smartolt text NULL CHECK (tarea_smartolt IN ('sincrona', 'async', 'lote')),
                    proximo_intento_en timestamptz NOT NULL DEFAULT now(),
                    enviado_en timestamptz NULL,
                    aplicado_en timestamptz NULL,
                    corte_manual_id bigint NULL REFERENCES integraciones.cortes_manuales (id) ON DELETE SET NULL,
                    version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
                    request_id text NULL,
                    created_at timestamptz NOT NULL DEFAULT now(),
                    updated_at timestamptz NOT NULL DEFAULT now(),
                    CONSTRAINT catv_ordenes_destino CHECK (
                        (via = 'smartolt' AND onu_external_id IS NOT NULL)
                        OR (via = 'acs' AND acs_device_id IS NOT NULL)
                    )
                );
                CREATE UNIQUE INDEX IF NOT EXISTS catv_ordenes_una_abierta
                    ON integraciones.catv_ordenes (servicio_id, accion)
                    WHERE estado IN ('pendiente', 'en_curso');
                CREATE INDEX IF NOT EXISTS catv_ordenes_por_hacer
                    ON integraciones.catv_ordenes (proximo_intento_en)
                    WHERE estado IN ('pendiente', 'en_curso');
                CREATE INDEX IF NOT EXISTS catv_ordenes_servicio
                    ON integraciones.catv_ordenes (servicio_id, id DESC);

                ALTER TABLE integraciones.cortes_manuales
                    DROP CONSTRAINT IF EXISTS cortes_manuales_causa_check;
                ALTER TABLE integraciones.cortes_manuales
                    ADD CONSTRAINT cortes_manuales_causa_check CHECK (causa IN (
                        'sin_onu', 'instancia_no_operativa', 'smartolt_fallo', 'catv_no_soportado',
                        'acs_sin_parametro', 'acs_fallo'
                    ));

                DO $do$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                        GRANT SELECT, INSERT, UPDATE ON integraciones.catv_ordenes TO argosisp_app;
                        GRANT SELECT, INSERT, UPDATE, DELETE ON integraciones.acs_modelos_catv TO argosisp_app;
                        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA integraciones TO argosisp_app;
                    END IF;
                END
                $do$;
            `)
            for (const [nombre, p] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, p.descripcion],
                )
            }
            const roles = (await db
                .from('core.roles')
                .whereIn('nombre', ['admin', 'soporte'])
                .select('id', 'nombre')) as Array<{ id: number; nombre: string }>
            for (const rol of roles) {
                const antes = await this.permisosDeRol(db, Number(rol.id))
                for (const [nombre, p] of Object.entries(PERMISOS)) {
                    if (!p.roles.includes(rol.nombre)) continue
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
        this.defer(async (db) => {
            await db.rawQuery(`
                DROP TABLE IF EXISTS integraciones.catv_ordenes;
                DROP TABLE IF EXISTS integraciones.acs_modelos_catv;
                DROP TRIGGER IF EXISTS equipos_servicio_catv_borrar ON integraciones.equipos_servicio;
                DROP FUNCTION IF EXISTS integraciones.equipos_servicio_catv_borrar();
                ALTER TABLE integraciones.equipos_servicio
                    DROP COLUMN IF EXISTS catv_estado,
                    DROP COLUMN IF EXISTS catv_estado_en;
                ALTER TABLE integraciones.cortes_manuales
                    DROP CONSTRAINT IF EXISTS cortes_manuales_causa_check;
                -- las causas de T3c vuelven a su equivalente de Iris 0.15.0 (como salieron a Iris)
                UPDATE integraciones.cortes_manuales SET causa = 'catv_no_soportado'
                    WHERE causa = 'acs_sin_parametro';
                UPDATE integraciones.cortes_manuales SET causa = 'smartolt_fallo' WHERE causa = 'acs_fallo';
                ALTER TABLE integraciones.cortes_manuales
                    ADD CONSTRAINT cortes_manuales_causa_check CHECK (causa IN (
                        'sin_onu', 'instancia_no_operativa', 'smartolt_fallo', 'catv_no_soportado'
                    ));
            `)
        })
    }
}
