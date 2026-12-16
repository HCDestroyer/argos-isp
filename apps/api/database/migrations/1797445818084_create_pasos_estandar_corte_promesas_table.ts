import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * R2 (`contratos/recordatorios.md` §4; aprobado por el PM el 16 dic 2026): la plantilla «Estándar» de
 * cada empresa suma dos pasos por defecto, además de sus tres de `vencimiento`:
 *
 * - `corte_proximo`: 2 días antes del corte previsto, a las 09:00 de Guatemala;
 * - `promesa_por_vencer`: 1 día antes de que venza la promesa, a las 09:00.
 *
 * - **Idempotente:** solo agrega el paso si la plantilla no tiene ya uno con ese disparador (aunque lo
 *   hayan editado) y le queda lugar (hasta 8); toma el siguiente `orden` libre. Correrla dos veces no
 *   duplica.
 * - **Solo «Estándar»:** plantillas con ese nombre que no son personalizadas (`servicio_id IS NULL`);
 *   las personalizadas y las demás plantillas no se tocan. Sube su `version` (una edición abierta en
 *   el panel recibe 409 en vez de pisar los pasos nuevos).
 * - **Empresas nuevas:** `notify.sembrar_recordatorios_estandar` siembra los cinco pasos.
 */
const PASOS_NUEVOS = `
    (VALUES
        ('corte_proximo', -2, time '09:00', 'corte_proximo', 'recordatorio.corte_proximo'),
        ('promesa_por_vencer', -1, time '09:00', 'promesa_por_vencer', 'recordatorio.promesa_por_vencer')
    ) AS n (disparador, dias, hora, aviso, evento_plantilla)`

/** Agrega los pasos nuevos que falten a la plantilla `plantilla` (expresión SQL del id). */
function agregarPasos(plantilla: string): string {
    return `
        INSERT INTO notify.plantillas_recordatorio_pasos
            (plantilla_id, orden, disparador, dias, hora, aviso, evento_plantilla, canales, activo)
        SELECT ${plantilla},
               (SELECT coalesce(max(x.orden), 0) FROM notify.plantillas_recordatorio_pasos x
                 WHERE x.plantilla_id = ${plantilla}) + row_number() OVER (ORDER BY n.dias),
               n.disparador, n.dias, n.hora, n.aviso, n.evento_plantilla, '{}', true
          FROM ${PASOS_NUEVOS}
         WHERE NOT EXISTS (
                SELECT 1 FROM notify.plantillas_recordatorio_pasos x
                 WHERE x.plantilla_id = ${plantilla} AND x.disparador = n.disparador
               )`
}

const FUNCION_SEMBRAR = (conPasosNuevos: boolean) => `
    CREATE OR REPLACE FUNCTION notify.sembrar_recordatorios_estandar(p_empresa bigint) RETURNS bigint
    LANGUAGE plpgsql AS $fn$
    DECLARE
        v_id bigint;
    BEGIN
        IF EXISTS (
            SELECT 1 FROM notify.plantillas_recordatorio WHERE empresa_id = p_empresa AND por_defecto
        ) THEN
            RETURN NULL;
        END IF;
        INSERT INTO notify.plantillas_recordatorio (empresa_id, nombre, descripcion, por_defecto)
        VALUES (
            p_empresa,
            'Estándar',
            'Recordatorios de pago antes, el día y después del vencimiento',
            true
        )
        RETURNING id INTO v_id;
        INSERT INTO notify.plantillas_recordatorio_pasos
            (plantilla_id, orden, disparador, dias, hora, aviso, evento_plantilla, canales, activo)
        SELECT v_id,
               b.orden,
               'vencimiento',
               coalesce(r.dias, b.dias),
               coalesce(r.hora, b.hora),
               CASE WHEN coalesce(r.dias, b.dias) <= 0 THEN 'factura_por_vencer' ELSE 'factura_vencida' END,
               'recordatorio.' || b.orden,
               '{}',
               coalesce(r.activo, true)
          FROM (VALUES (1, -3, time '09:00'), (2, 0, time '09:00'), (3, 3, time '09:00'))
               AS b (orden, dias, hora)
          LEFT JOIN notify.recordatorios r ON r.orden = b.orden
         ORDER BY b.orden;
        ${conPasosNuevos ? `${agregarPasos('v_id')};` : ''}
        RETURN v_id;
    END
    $fn$;`

export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ${FUNCION_SEMBRAR(true)}

            WITH estandar AS (
                SELECT p.id FROM notify.plantillas_recordatorio p
                 WHERE p.nombre = 'Estándar' AND p.servicio_id IS NULL
            ),
            faltan AS (
                SELECT e.id AS plantilla_id,
                       (SELECT coalesce(max(x.orden), 0) FROM notify.plantillas_recordatorio_pasos x
                         WHERE x.plantilla_id = e.id)
                           + row_number() OVER (PARTITION BY e.id ORDER BY n.dias) AS orden,
                       n.disparador, n.dias, n.hora, n.aviso, n.evento_plantilla
                  FROM estandar e
                 CROSS JOIN ${PASOS_NUEVOS}
                 WHERE NOT EXISTS (
                        SELECT 1 FROM notify.plantillas_recordatorio_pasos x
                         WHERE x.plantilla_id = e.id AND x.disparador = n.disparador
                       )
            ),
            agregados AS (
                INSERT INTO notify.plantillas_recordatorio_pasos
                    (plantilla_id, orden, disparador, dias, hora, aviso, evento_plantilla, canales, activo)
                SELECT plantilla_id, orden, disparador, dias, hora, aviso, evento_plantilla, '{}', true
                  FROM faltan
                 WHERE orden <= 8
                RETURNING plantilla_id
            )
            UPDATE notify.plantillas_recordatorio p
               SET version = p.version + 1, updated_at = now()
             WHERE p.id IN (SELECT DISTINCT plantilla_id FROM agregados);
        `)
    }

    async down() {
        this.schema.raw(`
            ${FUNCION_SEMBRAR(false)}

            DELETE FROM notify.plantillas_recordatorio_pasos x
             USING notify.plantillas_recordatorio p
             WHERE x.plantilla_id = p.id
               AND p.nombre = 'Estándar' AND p.servicio_id IS NULL
               AND (x.disparador, x.dias, x.hora) IN (
                    ('corte_proximo', -2, time '09:00'), ('promesa_por_vencer', -1, time '09:00')
               );
        `)
    }
}
