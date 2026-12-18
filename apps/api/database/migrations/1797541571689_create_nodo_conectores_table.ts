import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Conector Nodo (plataforma IPTV) por empresa y su cola de llamadas salientes (N-A1,
 * `contratos/nodo-iptv.md` 0.4.1 §3 y §4.1).
 *
 * - `integraciones.nodo_conectores`: uno por empresa (regla 14: nunca un global implícito). URL base,
 *   token de sistema, secreto con el que Nodo valida las firmas de Argos y secreto con el que Argos
 *   valida las de Nodo, los tres cifrados (`app/shared/cifrado.ts`). Varias empresas pueden apuntar
 *   al mismo Nodo (misma URL): por eso la URL no es única.
 * - `integraciones.nodo_envios`: cada llamada de §4.1 que cambia algo (PUT/POST/DELETE), con su
 *   `X-Webhook-Id` (= `Idempotency-Key`), su orden por servicio o plan (`clave_orden`), sus reintentos y
 *   la respuesta de Nodo. La contraseña de TV va aparte y cifrada (`contrasena_cifrada`); el `cuerpo`
 *   guardado la lleva como `***`.
 * - `integraciones.nodo_versiones`: la `version` monótona por servicio y por plan que Argos manda a Nodo.
 * - Permisos `nodo.ver`, `nodo.configurar`, `nodo.probar` y `nodo.reintentar_envio` para `admin` (el
 *   seed de ACL los sincroniza igual; `lectura` recibe `nodo.ver` por ser `.ver`).
 */

const REQUEST_ID = 'migracion:1797541571689_create_nodo_conectores_table'

const PERMISOS: Record<string, string> = {
    'nodo.ver':
        'Ver el conector con Nodo (IPTV) de la empresa (sin secretos), sus llamadas a Nodo y el catálogo de grupos de canales',
    'nodo.configurar':
        'Configurar el conector con Nodo (IPTV) de la empresa: URL, token, secretos de las firmas y encendido; solo admin',
    'nodo.probar': 'Probar la conexión con Nodo (IPTV) con la configuración guardada de la empresa',
    'nodo.reintentar_envio': 'Volver a mandar a Nodo (IPTV) una llamada rechazada o fallida',
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
                CREATE TABLE IF NOT EXISTS integraciones.nodo_conectores (
                    empresa_id bigint PRIMARY KEY REFERENCES core.empresas (id),
                    activo boolean NOT NULL DEFAULT false,
                    url_base text,
                    token_cifrado text,
                    secreto_salida_cifrado text,
                    secreto_entrada_cifrado text,
                    probado_en timestamptz,
                    prueba_ok boolean,
                    prueba_error text,
                    prueba_latencia_ms integer,
                    probado_por_id bigint,
                    version integer NOT NULL DEFAULT 1,
                    created_at timestamptz NOT NULL DEFAULT now(),
                    updated_at timestamptz NOT NULL DEFAULT now()
                );
                CREATE INDEX IF NOT EXISTS nodo_conectores_url
                    ON integraciones.nodo_conectores (lower(url_base)) WHERE url_base IS NOT NULL;

                CREATE TABLE IF NOT EXISTS integraciones.nodo_versiones (
                    tipo text NOT NULL CHECK (tipo IN ('servicio', 'plan')),
                    entidad_id bigint NOT NULL,
                    version bigint NOT NULL CHECK (version > 0),
                    updated_at timestamptz NOT NULL DEFAULT now(),
                    PRIMARY KEY (tipo, entidad_id)
                );

                CREATE TABLE IF NOT EXISTS integraciones.nodo_envios (
                    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                    operacion text NOT NULL CHECK (operacion IN (
                        'abonado_guardar', 'abonado_estado', 'abonado_credenciales', 'abonado_eliminar',
                        'paquete_guardar'
                    )),
                    metodo text NOT NULL CHECK (metodo IN ('PUT', 'POST', 'DELETE')),
                    ruta text NOT NULL,
                    clave_orden text NOT NULL,
                    servicio_id bigint,
                    plan_id bigint,
                    version bigint,
                    webhook_id text NOT NULL UNIQUE,
                    cuerpo text,
                    contrasena_cifrada text,
                    estado text NOT NULL DEFAULT 'pendiente'
                        CHECK (estado IN ('pendiente', 'enviado', 'rechazado', 'fallido', 'descartado')),
                    intentos integer NOT NULL DEFAULT 0,
                    proximo_intento_en timestamptz DEFAULT now(),
                    ultimo_status integer,
                    ultimo_codigo text,
                    ultimo_error text,
                    enviado_en timestamptz,
                    reintentos_manuales integer NOT NULL DEFAULT 0,
                    request_id text,
                    created_at timestamptz NOT NULL DEFAULT now(),
                    updated_at timestamptz NOT NULL DEFAULT now()
                );
                CREATE INDEX IF NOT EXISTS nodo_envios_orden
                    ON integraciones.nodo_envios (empresa_id, clave_orden, id) WHERE estado = 'pendiente';
                CREATE INDEX IF NOT EXISTS nodo_envios_pendientes
                    ON integraciones.nodo_envios (proximo_intento_en) WHERE estado = 'pendiente';
                CREATE INDEX IF NOT EXISTS nodo_envios_empresa
                    ON integraciones.nodo_envios (empresa_id, id DESC);
                CREATE INDEX IF NOT EXISTS nodo_envios_servicio
                    ON integraciones.nodo_envios (servicio_id, id DESC) WHERE servicio_id IS NOT NULL;

                DO $do$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                        GRANT SELECT, INSERT, UPDATE ON integraciones.nodo_conectores,
                            integraciones.nodo_versiones, integraciones.nodo_envios TO argosisp_app;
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
            const roles = (await db.from('core.roles').where('nombre', 'admin').select('id')) as Array<{
                id: number
            }>
            for (const rol of roles) {
                const antes = await this.permisosDeRol(db, Number(rol.id))
                for (const nombre of Object.keys(PERMISOS)) {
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
                DROP TABLE IF EXISTS integraciones.nodo_envios;
                DROP TABLE IF EXISTS integraciones.nodo_versiones;
                DROP TABLE IF EXISTS integraciones.nodo_conectores;
            `)
            // los permisos quedan (el seed los sincroniza con `core/permisos.ts`)
        })
    }
}
