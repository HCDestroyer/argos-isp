import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Respaldo del corte de cable avisado a Iris (lote T3a, `contratos/tipos-servicio.md` §6; contrato Iris
 * 0.15.0 §13.2, bloque B). Un registro de estado por solicitud, sin cola de cortes en Argos.
 *
 * - `version`: contador de Argos por solicitud (1 al solicitar, +1 al cancelar); va en
 *   `servicio.corte_manual_*`. `version_iris`: la última `version` de Iris aplicada
 *   (`corte_manual.estado_cambiado`); solo se aplica una mayor. Son contadores independientes.
 * - `estado`: lo que dijo Iris (`solicitada` hasta su primer aviso) o `sin_iris` (no había un Iris
 *   ≥ 0.15.0 con la marca `corte_manual`). `sin_respuesta` no se guarda: la vista lo calcula a las 24 h
 *   de `solicitada_en` sin `en_curso` (no es terminal).
 * - `cancelada_en`: Argos pidió cancelarla (el servicio se reactivó). El estado sigue siendo el de Iris
 *   hasta que Iris conteste `cancelada` o, si ya cortó, `resuelta`.
 * - Una sola abierta por servicio y acción (índice único parcial).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE integraciones.cortes_manuales (
                id bigserial PRIMARY KEY,
                empresa_id bigint NOT NULL REFERENCES core.empresas (id),
                servicio_id bigint NOT NULL REFERENCES core.servicios (id) ON DELETE CASCADE,
                cliente_id bigint REFERENCES core.clientes (id) ON DELETE SET NULL,
                catv_orden_id bigint,
                componente text NOT NULL DEFAULT 'cable' CHECK (componente IN ('cable')),
                accion text NOT NULL CHECK (accion IN ('corte', 'reconexion')),
                causa text NOT NULL
                    CHECK (causa IN ('sin_onu', 'instancia_no_operativa', 'smartolt_fallo', 'catv_no_soportado')),
                estado text NOT NULL DEFAULT 'solicitada'
                    CHECK (estado IN ('solicitada', 'en_curso', 'resuelta', 'cancelada', 'no_realizada', 'sin_iris')),
                motivo_codigo text CHECK (motivo_codigo IN ('sin_acceso', 'equipo_no_encontrado', 'otro')),
                referencia text CHECK (char_length(referencia) <= 100),
                referencia_tipo text CHECK (referencia_tipo IN ('orden', 'ticket')),
                solicitada_en timestamptz NOT NULL DEFAULT now(),
                cancelada_en timestamptz,
                resuelta_en timestamptz,
                version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
                version_iris integer NOT NULL DEFAULT 0 CHECK (version_iris >= 0),
                estado_iris_en timestamptz,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT cortes_manuales_motivo_solo_no_realizada
                    CHECK (motivo_codigo IS NULL OR estado = 'no_realizada')
            );
            CREATE UNIQUE INDEX cortes_manuales_una_abierta
                ON integraciones.cortes_manuales (servicio_id, accion)
                WHERE estado IN ('solicitada', 'en_curso', 'sin_iris') AND cancelada_en IS NULL;
            CREATE INDEX cortes_manuales_servicio ON integraciones.cortes_manuales (servicio_id, id DESC);

            DO $do$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'argosisp_app') THEN
                    GRANT SELECT, INSERT, UPDATE ON integraciones.cortes_manuales TO argosisp_app;
                    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA integraciones TO argosisp_app;
                END IF;
            END
            $do$;
        `)
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS integraciones.cortes_manuales`)
    }
}
