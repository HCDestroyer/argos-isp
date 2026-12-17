import { BaseSchema } from '@adonisjs/lucid/schema'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Comprobante adjunto al pago (diseño «Adjuntar comprobante al cobrar», aprobado por el PM el 16 dic
 * 2026). La foto o el PDF de la boleta, la transferencia o la remesa que el cajero adjunta al cobrar o
 * después. No entra a `billing.comprobantes` (la bandeja de revisión del portal e Iris).
 *
 * - `billing.pagos_adjuntos`: archivos subidos aparte (`POST /pagos/adjuntos`) antes de ligarlos a un
 *   pago, para que la barra de avance y «Reintentar» no toquen el cobro. El archivo vive en el
 *   almacenamiento compartido (`pagos/AAAA/MM/<uuid>.<ext>`, CLAUDE.md §14); la fila guarda la ruta,
 *   el tipo (decidido por la firma), el tamaño y el sha256. Un adjunto sin usar se borra con el cron
 *   `billing.adjuntos` (no es dato contable).
 * - `billing.pagos_comprobantes`: el adjunto ligado a un pago. Solo inserciones (trigger): nada se
 *   edita ni se borra, tampoco al anular el pago. Reemplazar agrega una fila con `reemplaza_id` y
 *   `motivo`; el comprobante vigente es el que nadie reemplaza.
 *
 * Permisos nuevos (respuesta 3 del PM): `pagos.ver_comprobante` (admin, cajero, contabilidad,
 * soporte), `pagos.adjuntar_comprobante` y `pagos.reemplazar_comprobante` (admin, cajero,
 * contabilidad). Cada rol que cambia deja su diff en `audit.cambios`.
 */

const REQUEST_ID = 'migracion:1797473045097_create_billing_pagos_comprobantes_table'

const PERMISOS: Record<string, { descripcion: string; roles: string[] }> = {
    'pagos.ver_comprobante': {
        descripcion: 'Ver y descargar el comprobante (foto o PDF) adjunto a un pago',
        roles: ['admin', 'cajero', 'contabilidad', 'soporte'],
    },
    'pagos.adjuntar_comprobante': {
        descripcion: 'Agregar el comprobante (foto o PDF) a un pago ya registrado',
        roles: ['admin', 'cajero', 'contabilidad'],
    },
    'pagos.reemplazar_comprobante': {
        descripcion: 'Reemplazar con motivo el comprobante de un pago (el anterior queda en el historial)',
        roles: ['admin', 'cajero', 'contabilidad'],
    },
}

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE billing.pagos_adjuntos (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                empresa_id bigint NULL REFERENCES core.empresas (id),
                subido_por bigint NULL REFERENCES core.usuarios (id),
                ruta text NOT NULL UNIQUE,
                tipo text NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
                tamano integer NOT NULL CHECK (tamano > 0 AND tamano <= 5242880),
                sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
                nombre text NULL CHECK (nombre IS NULL OR length(nombre) <= 255),
                creado_en timestamptz NOT NULL DEFAULT now()
            );
            CREATE INDEX pagos_adjuntos_creado ON billing.pagos_adjuntos (creado_en);

            CREATE TABLE billing.pagos_comprobantes (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                pago_id bigint NOT NULL REFERENCES billing.pagos (id),
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                adjunto_id bigint NOT NULL REFERENCES billing.pagos_adjuntos (id),
                origen text NOT NULL CHECK (origen IN ('cobro', 'despues', 'reemplazo')),
                reemplaza_id bigint NULL UNIQUE REFERENCES billing.pagos_comprobantes (id),
                motivo text NULL,
                agregado_por bigint NULL REFERENCES core.usuarios (id),
                creado_en timestamptz NOT NULL DEFAULT now(),
                UNIQUE (adjunto_id, pago_id),
                CHECK ((origen = 'reemplazo') = (reemplaza_id IS NOT NULL)),
                CHECK ((reemplaza_id IS NULL) = (motivo IS NULL)),
                CHECK (motivo IS NULL OR length(btrim(motivo)) BETWEEN 5 AND 500)
            );
            -- un solo comprobante original por pago; los demás lo reemplazan en cadena
            CREATE UNIQUE INDEX pagos_comprobantes_original ON billing.pagos_comprobantes (pago_id)
                WHERE reemplaza_id IS NULL;
            CREATE INDEX pagos_comprobantes_pago ON billing.pagos_comprobantes (pago_id, id DESC);

            -- solo inserciones: ni al anular el pago se borra
            CREATE TRIGGER pagos_comprobantes_inmutable BEFORE UPDATE OR DELETE ON billing.pagos_comprobantes
                FOR EACH ROW EXECUTE FUNCTION audit.rechazar_modificacion();
            CREATE TRIGGER pagos_comprobantes_sin_truncate BEFORE TRUNCATE ON billing.pagos_comprobantes
                FOR EACH STATEMENT EXECUTE FUNCTION audit.rechazar_modificacion();

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    -- UPDATE solo para el bloqueo de la fila (SELECT ... FOR UPDATE); nadie la edita
                    GRANT SELECT, INSERT, UPDATE, DELETE ON billing.pagos_adjuntos TO argosisp_app;
                    GRANT SELECT, INSERT ON billing.pagos_comprobantes TO argosisp_app;
                    REVOKE UPDATE, DELETE, TRUNCATE ON billing.pagos_comprobantes FROM argosisp_app;
                    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA billing TO argosisp_app;
                END IF;
            END
            $do$;
        `)

        this.defer(async (db) => {
            for (const [nombre, { descripcion }] of Object.entries(PERMISOS)) {
                await db.rawQuery(
                    `INSERT INTO core.permisos (nombre, descripcion) VALUES (?, ?) ON CONFLICT (nombre) DO NOTHING`,
                    [nombre, descripcion],
                )
            }
            const nombresRoles = [...new Set(Object.values(PERMISOS).flatMap((p) => p.roles))]
            const roles = (await db
                .from('core.roles')
                .whereIn('nombre', nombresRoles)
                .select('id', 'nombre')) as Array<{
                id: number
                nombre: string
            }>
            for (const rol of roles) {
                const antes = await this.permisosDeRol(db, Number(rol.id))
                for (const [nombre, { roles: deRol }] of Object.entries(PERMISOS)) {
                    if (!deRol.includes(rol.nombre)) continue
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
        this.schema.raw(`
            DROP TABLE IF EXISTS billing.pagos_comprobantes;
            DROP TABLE IF EXISTS billing.pagos_adjuntos;
        `)
    }
}
