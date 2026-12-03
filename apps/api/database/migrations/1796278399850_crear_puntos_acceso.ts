import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Puntos de acceso (`contratos/antenas.md`, decisión del líder del 3 dic 2026, opción A): el puerto PON y
 * la antena son el mismo mecanismo de la red de acceso, con `tipo`.
 *
 * - `network.olt_puertos_pon` se renombra a `network.puntos_acceso` (`tipo = 'pon'` por defecto) y deja
 *   una **vista actualizable** `network.olt_puertos_pon` con las columnas de antes (solo `tipo = 'pon'`,
 *   `WITH CHECK OPTION`), para que el código de A6 (SmartOLT) y las acciones de puertos PON sigan igual.
 *   `vlans.puerto_pon_id` sigue apuntando a la tabla (ahora a cualquier punto de acceso).
 * - `network.puntos_acceso_antena`: datos que solo tiene una antena (1:1). Nunca credenciales.
 * - `network.redes_ipv4.punto_acceso_id`: el rango propio del punto (una red es de a lo sumo un punto).
 * - `core.servicios.punto_acceso_id`: de qué puerto PON o antena cuelga el servicio, y
 *   `ip_publica_pendiente_desde`: cambió de router y el nuevo no tenía IP pública libre (decisión del PM).
 * - Historial del router del punto (`puntos_acceso_routers`) y movimientos a otro router
 *   (`puntos_acceso_movimientos`, `puntos_acceso_movimientos_servicios`).
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE network.olt_puertos_pon RENAME TO puntos_acceso;
                ALTER TABLE network.puntos_acceso
                    ADD COLUMN tipo text NOT NULL DEFAULT 'pon' CHECK (tipo IN ('pon', 'antena')),
                    ALTER COLUMN olt_id DROP NOT NULL,
                    ALTER COLUMN identificador DROP NOT NULL,
                    ADD COLUMN router_id bigint REFERENCES network.routers (id),
                    ADD COLUMN nombre text CHECK (nombre IS NULL OR length(nombre) BETWEEN 1 AND 100),
                    ADD COLUMN empresa_id bigint REFERENCES core.empresas (id),
                    ADD COLUMN zona_id bigint REFERENCES core.zonas (id),
                    ADD COLUMN activo boolean NOT NULL DEFAULT true,
                    ADD COLUMN origen text NOT NULL DEFAULT 'argos' CHECK (origen ~ '^[a-z0-9_:-]{1,40}$'),
                    ADD COLUMN id_externo text CHECK (id_externo IS NULL OR length(id_externo) BETWEEN 1 AND 100),
                    ADD CONSTRAINT puntos_acceso_por_tipo CHECK (
                        (tipo = 'pon' AND olt_id IS NOT NULL AND identificador IS NOT NULL)
                        OR (tipo = 'antena' AND olt_id IS NULL AND identificador IS NULL
                            AND router_id IS NOT NULL AND nombre IS NOT NULL)
                    );
                CREATE UNIQUE INDEX puntos_acceso_nombre ON network.puntos_acceso (router_id, lower(nombre))
                    WHERE tipo = 'antena';
                CREATE UNIQUE INDEX puntos_acceso_externo ON network.puntos_acceso (origen, id_externo)
                    WHERE id_externo IS NOT NULL;
                CREATE INDEX puntos_acceso_router ON network.puntos_acceso (router_id) WHERE router_id IS NOT NULL;

                CREATE VIEW network.olt_puertos_pon AS
                    SELECT id, olt_id, identificador, descripcion, version, created_at, updated_at
                      FROM network.puntos_acceso
                     WHERE tipo = 'pon'
                    WITH CASCADED CHECK OPTION;

                CREATE TABLE network.puntos_acceso_antena (
                    punto_acceso_id bigint PRIMARY KEY REFERENCES network.puntos_acceso (id) ON DELETE CASCADE,
                    tipo_antena text NOT NULL CHECK (tipo_antena IN ('sectorial', 'ptmp', 'ptp', 'omni')),
                    marca text,
                    modelo text,
                    ip_gestion inet,
                    frecuencia_mhz integer CHECK (frecuencia_mhz BETWEEN 1 AND 100000),
                    ancho_canal_mhz integer CHECK (ancho_canal_mhz BETWEEN 1 AND 1000),
                    ssid text,
                    -- sin «?»: knex los toma como parámetros (ver 1761000100001_corregir_coordenadas)
                    coordenadas text CHECK (coordenadas ~ '^-{0,1}[0-9]+([.][0-9]+){0,1}, {0,1}-{0,1}[0-9]+([.][0-9]+){0,1}$'),
                    azimut_grados integer CHECK (azimut_grados BETWEEN 0 AND 359),
                    altura_m integer CHECK (altura_m BETWEEN 0 AND 1000)
                );

                ALTER TABLE network.redes_ipv4 ADD COLUMN punto_acceso_id bigint REFERENCES network.puntos_acceso (id);
                CREATE INDEX redes_ipv4_punto_acceso ON network.redes_ipv4 (punto_acceso_id)
                    WHERE punto_acceso_id IS NOT NULL;

                ALTER TABLE core.servicios
                    ADD COLUMN punto_acceso_id bigint REFERENCES network.puntos_acceso (id),
                    -- decisión del PM (3 dic): cambió de router sin IP pública libre en el nuevo; se decide después
                    ADD COLUMN ip_publica_pendiente_desde timestamptz;
                CREATE INDEX servicios_punto_acceso ON core.servicios (punto_acceso_id)
                    WHERE punto_acceso_id IS NOT NULL;

                CREATE TABLE network.puntos_acceso_movimientos (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    punto_acceso_id bigint NOT NULL REFERENCES network.puntos_acceso (id),
                    empresa_id bigint REFERENCES core.empresas (id),
                    de_router_id bigint REFERENCES network.routers (id),
                    a_router_id bigint NOT NULL REFERENCES network.routers (id),
                    rango jsonb NOT NULL,
                    motivo text NOT NULL,
                    estado text NOT NULL DEFAULT 'en_curso'
                        CHECK (estado IN ('en_curso', 'terminado', 'con_fallos')),
                    iniciado_por bigint,
                    actor jsonb NOT NULL,
                    request_id text,
                    empresa_activa_id bigint,
                    created_at timestamptz NOT NULL DEFAULT now(),
                    terminado_en timestamptz,
                    updated_at timestamptz NOT NULL DEFAULT now()
                );
                -- un solo movimiento abierto por punto de acceso
                CREATE UNIQUE INDEX puntos_acceso_movimientos_abierto ON network.puntos_acceso_movimientos (punto_acceso_id)
                    WHERE estado = 'en_curso';

                CREATE TABLE network.puntos_acceso_movimientos_servicios (
                    movimiento_id bigint NOT NULL REFERENCES network.puntos_acceso_movimientos (id),
                    servicio_id bigint NOT NULL REFERENCES core.servicios (id),
                    de_router_id bigint REFERENCES network.routers (id),
                    resultado text NOT NULL DEFAULT 'pendiente'
                        CHECK (resultado IN ('pendiente', 'movido', 'fallido')),
                    motivo text,
                    intentos integer NOT NULL DEFAULT 0,
                    updated_at timestamptz NOT NULL DEFAULT now(),
                    PRIMARY KEY (movimiento_id, servicio_id)
                );

                CREATE TABLE network.puntos_acceso_routers (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    punto_acceso_id bigint NOT NULL REFERENCES network.puntos_acceso (id) ON DELETE CASCADE,
                    router_id bigint REFERENCES network.routers (id),
                    desde timestamptz NOT NULL DEFAULT now(),
                    hasta timestamptz,
                    movido_por bigint,
                    motivo text,
                    movimiento_id bigint REFERENCES network.puntos_acceso_movimientos (id)
                );
                CREATE UNIQUE INDEX puntos_acceso_routers_vigente ON network.puntos_acceso_routers (punto_acceso_id)
                    WHERE hasta IS NULL;
            `)
        })
    }

    async down() {
        this.defer(async (db) => {
            await db.rawQuery(`
                DROP TABLE IF EXISTS network.puntos_acceso_routers;
                DROP TABLE IF EXISTS network.puntos_acceso_movimientos_servicios;
                DROP TABLE IF EXISTS network.puntos_acceso_movimientos;
                ALTER TABLE core.servicios DROP COLUMN IF EXISTS punto_acceso_id,
                    DROP COLUMN IF EXISTS ip_publica_pendiente_desde;
                ALTER TABLE network.redes_ipv4 DROP COLUMN IF EXISTS punto_acceso_id;
                DROP TABLE IF EXISTS network.puntos_acceso_antena;
                DROP VIEW IF EXISTS network.olt_puertos_pon;
                UPDATE network.vlans v SET puerto_pon_id = NULL
                  FROM network.puntos_acceso p WHERE p.id = v.puerto_pon_id AND p.tipo <> 'pon';
                DELETE FROM network.puntos_acceso WHERE tipo <> 'pon';
                DROP INDEX IF EXISTS network.puntos_acceso_router;
                DROP INDEX IF EXISTS network.puntos_acceso_externo;
                DROP INDEX IF EXISTS network.puntos_acceso_nombre;
                ALTER TABLE network.puntos_acceso
                    DROP CONSTRAINT IF EXISTS puntos_acceso_por_tipo,
                    DROP COLUMN id_externo, DROP COLUMN origen, DROP COLUMN activo, DROP COLUMN zona_id,
                    DROP COLUMN empresa_id, DROP COLUMN nombre, DROP COLUMN router_id, DROP COLUMN tipo,
                    ALTER COLUMN olt_id SET NOT NULL,
                    ALTER COLUMN identificador SET NOT NULL;
                ALTER TABLE network.puntos_acceso RENAME TO olt_puertos_pon;
            `)
        })
    }
}
