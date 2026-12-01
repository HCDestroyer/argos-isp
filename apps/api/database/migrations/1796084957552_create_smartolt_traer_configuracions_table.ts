import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * «Traer configuración de SmartOLT» (v2 aprobada por el PM el 1 dic 2026, `.claude/diseno/decisiones-pm.md`,
 * pedidos 1 a 12):
 *
 * - `integraciones.smartolt_lecturas`: cada lectura comparada (`GET …/configuracion`) con lo que dijo
 *   SmartOLT normalizado (`datos`) y su huella. De aquí sale `lectura_id`: traer, simular y retomar un
 *   borrador comparan contra la misma lectura sin volver a llamar a SmartOLT.
 * - `integraciones.smartolt_borradores`: la traída a medias, **una por cuenta** (decisión del PM), con
 *   quién la guardó y su `version` (409).
 * - `integraciones.smartolt_omitidos`: «Omitir siempre» por cuenta, tipo y id de SmartOLT.
 * - `integraciones.smartolt_traidas` y `smartolt_traida_elementos`: cada traída (202 + seguimiento) y lo
 *   que se hizo con cada elemento; de ahí salen reintentar, el historial y deshacer.
 * - `integraciones.smartolt_planes_perfiles`: perfiles de velocidad de bajada y subida de SmartOLT por
 *   plan e instancia (pedido 4), para cambiar los de la ONU al cambiar de plan.
 * - `smartolt_olts.subscription_expired` (pedido 5) y `smartolt_instancias.token_restringido` (pedido 11).
 * - `core.ids_externos`: admite `sistema = smartolt:<instancia_id>` y los tipos `olt`, `puerto_pon`,
 *   `vlan` y `zona` (pedido 3).
 * - Permisos `smartolt.traer_configuracion` y `smartolt.deshacer_traida` (solo `admin`).
 */

const REQUEST_ID = 'migracion:1796084957552_smartolt_traer_configuracion'

const PERMISOS: Record<string, string> = {
    'smartolt.traer_configuracion':
        'Leer y comparar la configuración de una cuenta de SmartOLT con Argos y traerla (OLT, puertos, VLAN, zonas y planes), con borrador y omitidos',
    'smartolt.deshacer_traida':
        'Deshacer lo creado y ligado en la última traída de configuración de SmartOLT mientras nada se use',
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                ALTER TABLE integraciones.smartolt_olts
                    ADD COLUMN IF NOT EXISTS subscription_expired boolean NOT NULL DEFAULT false;
                ALTER TABLE integraciones.smartolt_instancias
                    ADD COLUMN IF NOT EXISTS token_restringido boolean NOT NULL DEFAULT false;

                ALTER TABLE core.ids_externos DROP CONSTRAINT IF EXISTS ids_externos_sistema_check;
                ALTER TABLE core.ids_externos DROP CONSTRAINT IF EXISTS ids_externos_entidad_tipo_check;
                ALTER TABLE core.ids_externos ADD CONSTRAINT ids_externos_sistema_check
                    CHECK (sistema ~ '^[a-z0-9_]{1,40}(:[0-9]{1,19}){0,1}$');
                ALTER TABLE core.ids_externos ADD CONSTRAINT ids_externos_entidad_tipo_check
                    CHECK (entidad_tipo IN ('cliente', 'router', 'plan', 'servicio', 'olt', 'puerto_pon', 'vlan', 'zona'));

                CREATE TABLE IF NOT EXISTS integraciones.smartolt_lecturas (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    instancia_id bigint NOT NULL
                        REFERENCES integraciones.smartolt_instancias (id) ON DELETE CASCADE,
                    empresa_id bigint REFERENCES core.empresas (id),
                    leido_por_id bigint REFERENCES core.usuarios (id),
                    leido_en timestamptz NOT NULL DEFAULT now(),
                    huella_smartolt text NOT NULL,
                    datos jsonb NOT NULL,
                    llamadas integer NOT NULL DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS smartolt_lecturas_instancia
                    ON integraciones.smartolt_lecturas (instancia_id, id DESC);

                CREATE TABLE IF NOT EXISTS integraciones.smartolt_borradores (
                    instancia_id bigint PRIMARY KEY
                        REFERENCES integraciones.smartolt_instancias (id) ON DELETE CASCADE,
                    paso text NOT NULL CHECK (paso IN ('comparar', 'red', 'planes', 'revisar')),
                    elecciones jsonb NOT NULL DEFAULT '[]'::jsonb,
                    empresa_id bigint REFERENCES core.empresas (id),
                    lectura_id bigint REFERENCES integraciones.smartolt_lecturas (id) ON DELETE SET NULL,
                    huella text,
                    guardado_por_id bigint REFERENCES core.usuarios (id),
                    guardado_en timestamptz NOT NULL DEFAULT now(),
                    version integer NOT NULL DEFAULT 1
                );

                CREATE TABLE IF NOT EXISTS integraciones.smartolt_omitidos (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    instancia_id bigint NOT NULL
                        REFERENCES integraciones.smartolt_instancias (id) ON DELETE CASCADE,
                    tipo text NOT NULL CHECK (tipo IN ('olt', 'puerto_pon', 'vlan', 'zona', 'plan')),
                    smartolt_id text NOT NULL CHECK (length(smartolt_id) BETWEEN 1 AND 100),
                    nombre text,
                    omitido_por_id bigint REFERENCES core.usuarios (id),
                    omitido_en timestamptz NOT NULL DEFAULT now(),
                    UNIQUE (instancia_id, tipo, smartolt_id)
                );

                CREATE TABLE IF NOT EXISTS integraciones.smartolt_traidas (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    instancia_id bigint NOT NULL
                        REFERENCES integraciones.smartolt_instancias (id) ON DELETE CASCADE,
                    -- dónde se crea lo nuevo (null = compartido) y la empresa activa de quien trajo
                    empresa_id bigint REFERENCES core.empresas (id),
                    empresa_activa_id bigint NOT NULL REFERENCES core.empresas (id),
                    lectura_id bigint REFERENCES integraciones.smartolt_lecturas (id) ON DELETE SET NULL,
                    huella text NOT NULL,
                    estado text NOT NULL DEFAULT 'en_proceso'
                        CHECK (estado IN ('en_proceso', 'terminada', 'con_fallos')),
                    creada_por_id bigint REFERENCES core.usuarios (id),
                    creada_en timestamptz NOT NULL DEFAULT now(),
                    terminada_en timestamptz,
                    deshecha_en timestamptz,
                    deshecha_por_id bigint REFERENCES core.usuarios (id),
                    proximo_intento_en timestamptz,
                    request_id text
                );
                CREATE INDEX IF NOT EXISTS smartolt_traidas_instancia
                    ON integraciones.smartolt_traidas (instancia_id, id DESC);
                -- una traída en curso por cuenta
                CREATE UNIQUE INDEX IF NOT EXISTS smartolt_traidas_una_en_curso
                    ON integraciones.smartolt_traidas (instancia_id) WHERE estado = 'en_proceso';

                CREATE TABLE IF NOT EXISTS integraciones.smartolt_traida_elementos (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    traida_id bigint NOT NULL
                        REFERENCES integraciones.smartolt_traidas (id) ON DELETE CASCADE,
                    orden integer NOT NULL,
                    tipo text NOT NULL
                        CHECK (tipo IN ('olt', 'puerto_pon', 'vlan', 'zona', 'plan_perfil', 'plan_nuevo')),
                    smartolt_id text NOT NULL,
                    nombre text,
                    accion text NOT NULL CHECK (accion IN ('ligar', 'crear', 'adoptar', 'omitir')),
                    entrada jsonb NOT NULL DEFAULT '{}'::jsonb,
                    estado text NOT NULL DEFAULT 'pendiente'
                        CHECK (estado IN ('pendiente', 'hecho', 'fallido', 'omitido', 'deshecho')),
                    resultado jsonb,
                    causa text,
                    reintentable boolean,
                    problema jsonb,
                    intentos integer NOT NULL DEFAULT 0,
                    conservado_motivo text,
                    actualizado_en timestamptz NOT NULL DEFAULT now(),
                    UNIQUE (traida_id, tipo, smartolt_id)
                );

                CREATE TABLE IF NOT EXISTS integraciones.smartolt_planes_perfiles (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    instancia_id bigint NOT NULL
                        REFERENCES integraciones.smartolt_instancias (id) ON DELETE CASCADE,
                    plan_id bigint NOT NULL REFERENCES network.planes (id) ON DELETE CASCADE,
                    perfil_bajada_id text NOT NULL,
                    perfil_bajada_nombre text NOT NULL,
                    perfil_bajada_kbps integer NOT NULL CHECK (perfil_bajada_kbps > 0),
                    perfil_subida_id text NOT NULL,
                    perfil_subida_nombre text NOT NULL,
                    perfil_subida_kbps integer NOT NULL CHECK (perfil_subida_kbps > 0),
                    traida_id bigint REFERENCES integraciones.smartolt_traidas (id) ON DELETE SET NULL,
                    actualizado_en timestamptz NOT NULL DEFAULT now(),
                    UNIQUE (instancia_id, plan_id)
                );

                DO $do$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                        GRANT SELECT, INSERT, UPDATE, DELETE ON
                            integraciones.smartolt_lecturas, integraciones.smartolt_borradores,
                            integraciones.smartolt_omitidos, integraciones.smartolt_traidas,
                            integraciones.smartolt_traida_elementos, integraciones.smartolt_planes_perfiles
                            TO argosisp_app;
                        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA integraciones TO argosisp_app;
                    END IF;
                END
                $do$;
            `)

            for (const [nombre, descripcion] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, descripcion],
                )
            }
            const admin = (await db.from('core.roles').where('nombre', 'admin').select('id').first()) as {
                id: number
            } | null
            if (admin) {
                const antes = await this.permisosDeRol(db, Number(admin.id))
                for (const nombre of Object.keys(PERMISOS)) {
                    await db.rawQuery(
                        `INSERT INTO core.roles_permisos (role_id, permiso_id)
                         SELECT ?, id FROM core.permisos WHERE nombre = ? ON CONFLICT DO NOTHING`,
                        [admin.id, nombre],
                    )
                }
                const despues = await this.permisosDeRol(db, Number(admin.id))
                if (despues.join() !== antes.join()) {
                    await db.rawQuery(
                        `INSERT INTO audit.cambios (entidad_tipo, entidad_id, campo, antes, despues, actor_tipo, request_id)
                         VALUES ('rol', ?, 'permisos', ?::jsonb, ?::jsonb, 'sistema', ?)`,
                        [admin.id, JSON.stringify(antes), JSON.stringify(despues), REQUEST_ID],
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
                DROP TABLE IF EXISTS integraciones.smartolt_planes_perfiles;
                DROP TABLE IF EXISTS integraciones.smartolt_traida_elementos;
                DROP TABLE IF EXISTS integraciones.smartolt_traidas;
                DROP TABLE IF EXISTS integraciones.smartolt_omitidos;
                DROP TABLE IF EXISTS integraciones.smartolt_borradores;
                DROP TABLE IF EXISTS integraciones.smartolt_lecturas;
                ALTER TABLE integraciones.smartolt_olts DROP COLUMN IF EXISTS subscription_expired;
                ALTER TABLE integraciones.smartolt_instancias DROP COLUMN IF EXISTS token_restringido;
                DELETE FROM core.ids_externos
                 WHERE sistema LIKE 'smartolt:%' OR entidad_tipo IN ('olt', 'puerto_pon', 'vlan', 'zona');
                ALTER TABLE core.ids_externos DROP CONSTRAINT IF EXISTS ids_externos_sistema_check;
                ALTER TABLE core.ids_externos DROP CONSTRAINT IF EXISTS ids_externos_entidad_tipo_check;
                ALTER TABLE core.ids_externos ADD CONSTRAINT ids_externos_sistema_check
                    CHECK (sistema ~ '^[a-z0-9_]{1,40}$');
                ALTER TABLE core.ids_externos ADD CONSTRAINT ids_externos_entidad_tipo_check
                    CHECK (entidad_tipo IN ('cliente', 'router', 'plan', 'servicio'));
            `)
        })
    }
}
