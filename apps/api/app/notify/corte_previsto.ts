import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { HORA_CORTE_EFECTIVA } from '#billing/cortes'
import { venceEfectivoSql } from '#billing/vencimiento'
import { ESTADOS_PENDIENTES } from '#billing/facturas'
import { ZONA } from '#notify/formato'

/**
 * Fecha de corte prevista de un servicio (R2, `contratos/recordatorios.md` §5): el día y la hora en
 * que el cron de corte (`EjecutarCorte` → `evaluarEstadoServicio`) lo suspendería si nada cambia.
 *
 * **Provisional en notify** hasta que A3 exponga `fechaCortePrevista` en `billing` (anotado en
 * `.claude/integration/a6.md`): solo compone las reglas que billing exporta, sin copiar ninguna:
 *
 * - Solo servicios `activo` o `limitado`, sin suspensión manual, con plantilla de facturación y sin
 *   promesa activa (la promesa no corta).
 * - Cuentan las facturas de `tipo = servicio` en `emitida`, `parcial` o `vencida` (las mismas que
 *   `evaluarEstadoServicio` cuenta una vez vencidas). Cada una empieza a contar el día siguiente a su
 *   vencimiento efectivo (`venceEfectivoSql`: `VencerFacturas` la vence cuando `vence < hoy`), o el
 *   día de `corte_desde` si es posterior.
 * - El corte cae el día en que cuenta la factura número `facturas_para_cortar` (con la excepción del
 *   servicio), a la `hora_corte` efectiva (`HORA_CORTE_EFECTIVA`), en hora de Guatemala.
 *
 * `factura_id` es esa factura: la clave del aviso (`recordatorio:corte:<orden>:factura:<id>`) cambia
 * si se paga y el corte pasa a depender de otra. `monto` es el saldo cobrable del servicio que vence
 * antes del corte (mismas reglas que el resto de recordatorios: `ESTADOS_PENDIENTES`, `total >
 * pagado`, sin sustituidas).
 */

/**
 * CTE `prevista` (servicio_id, empresa_id, cliente_id, plantilla_id?, factura_id, emitida_en,
 * fecha_corte, momento_corte). `filtro` agrega condiciones sobre `s` (`core.servicios`) y
 * `extraCfg` columnas a `cfg`.
 */
export function cteCortePrevisto(opciones: { filtro?: string; extraCfg?: string } = {}): string {
    const efectivo = venceEfectivoSql('f')
    return `
        cfg AS (
            SELECT
                s.id AS servicio_id,
                s.empresa_id,
                s.cliente_id,
                coalesce((ec.valor #>> '{}')::int, p.facturas_para_cortar) AS cortar,
                ${HORA_CORTE_EFECTIVA} AS hora_corte
                ${opciones.extraCfg ? `, ${opciones.extraCfg}` : ''}
            FROM core.servicios s
            JOIN billing.plantillas_facturacion p ON p.id = s.plantilla_facturacion_id
            LEFT JOIN core.servicios_excepciones e ON e.servicio_id = s.id AND e.campo = 'hora_corte'
            LEFT JOIN core.servicios_excepciones ec
                ON ec.servicio_id = s.id AND ec.campo = 'facturas_para_cortar'
            WHERE s.estado IN ('activo', 'limitado')
                AND NOT s.suspension_manual
                AND NOT EXISTS (
                    SELECT 1 FROM billing.promesas pr WHERE pr.servicio_id = s.id AND pr.estado = 'activa'
                )
                ${opciones.filtro ? `AND ${opciones.filtro}` : ''}
        ),
        cuentan AS (
            SELECT
                f.servicio_id,
                f.id AS factura_id,
                f.emitida_en,
                greatest(${efectivo} + 1, coalesce(f.corte_desde, ${efectivo} + 1)) AS desde
            FROM billing.facturas f
            JOIN cfg ON cfg.servicio_id = f.servicio_id
            WHERE f.tipo = 'servicio' AND f.estado IN ('emitida', 'parcial', 'vencida')
        ),
        ordenadas AS (
            SELECT cuentan.*, row_number() OVER (PARTITION BY servicio_id ORDER BY desde, factura_id) AS n
            FROM cuentan
        ),
        prevista AS (
            SELECT
                cfg.*,
                o.factura_id,
                o.emitida_en,
                o.desde AS fecha_corte,
                ((o.desde + cfg.hora_corte::time) AT TIME ZONE '${ZONA}') AS momento_corte
            FROM cfg
            JOIN ordenadas o ON o.servicio_id = cfg.servicio_id AND o.n = cfg.cortar
        )`
}

/** Saldo cobrable del servicio `servicio` (expresión SQL) que vence antes de `fecha` (expresión SQL). */
export function saldoAntesDelCorteSql(servicio: string, fecha: string): string {
    return `(
        SELECT coalesce(sum(fs.total - fs.pagado), 0)::numeric(14, 2)::text
        FROM billing.facturas fs
        WHERE fs.servicio_id = ${servicio}
            AND fs.estado IN (${ESTADOS_PENDIENTES.map((e) => `'${e}'`).join(', ')})
            AND fs.total > fs.pagado
            AND fs.vence_en < ${fecha}
            AND NOT EXISTS (SELECT 1 FROM billing.sustituciones su WHERE su.original_id = fs.id)
    )`
}

export interface CortePrevisto {
    servicio_id: number
    /** factura con la que se completa `facturas_para_cortar` */
    factura_id: number
    /** YYYY-MM-DD (Guatemala) */
    fecha_corte: string
    /** instante UTC del corte (fecha + hora de corte en Guatemala) */
    momento_corte: string
    monto: string
}

/**
 * Corte previsto de un servicio, o null si no se cortaría (sin facturas suficientes, con promesa
 * activa, ya suspendido, sin plantilla…). Solo lectura. Un corte cuyo momento ya pasó también se
 * devuelve (el cron de corte lo aplicará en su siguiente corrida).
 */
export async function fechaCortePrevista(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<CortePrevisto | null> {
    const { rows } = (await cliente.rawQuery(
        `WITH ${cteCortePrevisto({ filtro: 's.id = ?' })}
        SELECT
            servicio_id,
            factura_id,
            to_char(fecha_corte, 'YYYY-MM-DD') AS fecha_corte,
            momento_corte,
            ${saldoAntesDelCorteSql('prevista.servicio_id', 'prevista.fecha_corte')} AS monto
        FROM prevista`,
        [servicioId],
    )) as {
        rows: Array<{
            servicio_id: number
            factura_id: number
            fecha_corte: string
            momento_corte: Date
            monto: string
        }>
    }
    const fila = rows[0]
    if (!fila) return null
    return {
        servicio_id: Number(fila.servicio_id),
        factura_id: Number(fila.factura_id),
        fecha_corte: fila.fecha_corte,
        momento_corte: new Date(fila.momento_corte).toISOString(),
        monto: fila.monto,
    }
}
