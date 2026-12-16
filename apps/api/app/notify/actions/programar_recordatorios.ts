import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import ProgramarNotificacion, { type EntradaProgramar } from '#notify/actions/programar_notificacion'
import { ZONA } from '#notify/formato'
import { ESTADOS_PENDIENTES } from '#billing/facturas'
import type { CanalNotificacion } from '#shared/eventos'
import { plantillaEfectivaSql } from '#notify/plantillas_recordatorio'
import { cteCortePrevisto, saldoAntesDelCorteSql } from '#notify/corte_previsto'

export interface EntradaRecordatorios {
    /** instante ISO de referencia (por defecto, ahora) */
    ahora?: string
    /** facturas por ejecución (lote) */
    limite?: number
    /** no se envían recordatorios cuyo momento quedó más atrás que esto (días) */
    ventanaDias?: number
}

export interface ResultadoRecordatorios {
    /** candidatos de este lote (facturas, cortes previstos y promesas) */
    procesadas: number
    /** algún disparador llenó su lote: queda trabajo para el siguiente */
    pendientes: boolean
    /** envíos nuevos por disparador */
    por_disparador: { vencimiento: number; corte_proximo: number; promesa_por_vencer: number }
    /** envíos nuevos registrados */
    nuevos: number
    errores: number
    /** ids a poner en la cola de envíos */
    encolar: number[]
}

interface Candidato {
    factura_id: number
    cliente_id: number
    servicio_id: number | null
    total: string
    vence: string
    orden: number
    dias: number
}

/** Paso de plantilla que toca (corte próximo o promesa por vencer). */
interface CandidatoPaso {
    cliente_id: number
    servicio_id: number
    orden: number
    dias: number
    canales: string[] | null
}

interface CandidatoCorte extends CandidatoPaso {
    factura_id: number
    fecha_corte: string
    monto: string
}

interface CandidatoPromesa extends CandidatoPaso {
    promesa_id: number
    monto: string
    vence: Date
}

export const LIMITE_LOTE = 200
export const VENTANA_DIAS = 7

/**
 * Programa los recordatorios de pago pendientes hasta `ahora` (no "los de hoy").
 *
 * Solo recuerda deuda cobrable, con la misma regla que el saldo pendiente de A3
 * (`ESTADOS_PENDIENTES` y `pendienteDe` de `#billing/facturas`): estado `emitida`, `parcial` o
 * `vencida` y `total > pagado` (`pagado` ya incluye lo acreditado por notas). Quedan fuera
 * `por_certificar` (aún no es un documento cobrable), `pagada`, `anulada`, `castigada` (su `pagado`
 * es solo lo cobrado: el resto se dio por incobrable), `acreditada` (cubierta por notas internas) y
 * cualquier factura sustituida (`billing.sustituciones`), aunque su fila siguiera viva. Tampoco
 * las de un servicio `pendiente_instalacion` (el cargo único anticipado de la instalación): corte,
 * mora y recordatorios no aplican mientras está pendiente (`contratos/instalacion.md` §3).
 *
 * Para cada factura así toma el recordatorio activo más reciente cuyo momento ya pasó: `(vence_en + dias) a la hora del recordatorio` en America/Guatemala.
 * Así, si el cron se detuvo, al volver no manda tres avisos atrasados: manda el último que toca.
 * Solo cuentan momentos posteriores a la emisión de la factura y dentro de `ventanaDias` (evita
 * avisar facturas viejas importadas o después de una caída larga).
 *
 * Cada recordatorio es un envío con origen `recordatorio:<orden>:factura:<id>` (único): correr
 * el cron dos veces no duplica. La notificación pasa por `ProgramarNotificacion` (todos
 * los canales disponibles del cliente) con el evento de plantilla `recordatorio.<orden>`.
 *
 * **R2 (`contratos/recordatorios.md` §4 y §5):** en la misma corrida programa los pasos
 * `corte_proximo` y `promesa_por_vencer` de la plantilla de recordatorio efectiva de cada servicio
 * (`plantillaEfectivaSql`: personalizada > asignada > por defecto de la empresa; se resuelve en cada
 * corrida, así que un `recordatorios.asignacion_cambiada` rige desde la siguiente sin caché que
 * invalidar). Orígenes únicos `recordatorio:corte:<orden>:factura:<id>` (la factura que completa el
 * corte) y `recordatorio:promesa:<orden>:promesa:<id>`: no dependen de la plantilla, así que cambiar
 * de plantilla no reenvía un paso ya enviado. Los canales del paso (`canales`, vacío = todos)
 * acotan el envío. Variables: `corte.*` y `promesa.*` (`variables.ts`).
 *
 * Los pasos de `vencimiento` siguen saliendo de `notify.recordatorios` (los tres globales): el panel
 * aún edita esa tabla (`PUT /notificaciones/recordatorios/:id`) y la plantilla «Estándar» se migró
 * con los mismos valores. Pasarlos a la plantilla queda para cuando el panel edite plantillas.
 */
export default class ProgramarRecordatorios extends DomainAction<
    EntradaRecordatorios,
    ResultadoRecordatorios
> {
    readonly nombre = 'notificaciones.recordatorios'

    protected async handle(input: EntradaRecordatorios, t: Transaccion): Promise<ResultadoRecordatorios> {
        const ahora = input.ahora ? DateTime.fromISO(input.ahora, { zone: 'utc' }) : DateTime.utc()
        const ahoraIso = ahora.toISO()!
        const limite = input.limite ?? LIMITE_LOTE
        const ventana = input.ventanaDias ?? VENTANA_DIAS

        const { rows } = (await t.trx.rawQuery(
            `
            WITH candidatos AS (
                SELECT DISTINCT ON (f.id)
                    f.id AS factura_id,
                    f.cliente_id,
                    f.servicio_id,
                    f.total::text AS total,
                    f.vence_en::text AS vence,
                    r.orden,
                    r.dias
                FROM billing.facturas f
                JOIN notify.recordatorios r ON r.activo
                CROSS JOIN LATERAL (
                    SELECT (((f.vence_en + r.dias) + r.hora) AT TIME ZONE '${ZONA}') AS momento
                ) m
                WHERE f.estado IN (${ESTADOS_PENDIENTES.map(() => '?').join(', ')})
                    AND f.total > f.pagado
                    AND NOT EXISTS (
                        SELECT 1 FROM billing.sustituciones su WHERE su.original_id = f.id
                    )
                    -- servicio pendiente de instalación: sin recordatorios (contratos/instalacion.md §3)
                    AND NOT EXISTS (
                        SELECT 1 FROM core.servicios s
                        WHERE s.id = f.servicio_id AND s.estado = 'pendiente_instalacion'
                    )
                    AND m.momento <= ?::timestamptz
                    AND m.momento >= f.emitida_en
                    AND m.momento >= ?::timestamptz - make_interval(days => ?)
                    AND EXISTS (
                        SELECT 1 FROM notify.plantillas p
                        WHERE p.evento = 'recordatorio.' || r.orden AND p.activa
                    )
                ORDER BY f.id, r.dias DESC
            )
            SELECT c.*
            FROM candidatos c
            WHERE NOT EXISTS (
                SELECT 1 FROM notify.envios e
                WHERE e.origen = 'recordatorio:' || c.orden || ':factura:' || c.factura_id
            )
            ORDER BY c.factura_id
            LIMIT ?
            `,
            [...ESTADOS_PENDIENTES, ahoraIso, ahoraIso, ventana, limite],
        )) as { rows: Candidato[] }

        const resultado: ResultadoRecordatorios = {
            procesadas: rows.length,
            pendientes: rows.length >= limite,
            por_disparador: { vencimiento: 0, corte_proximo: 0, promesa_por_vencer: 0 },
            nuevos: 0,
            errores: 0,
            encolar: [],
        }
        for (const c of rows) {
            await this.programar(t, resultado, 'vencimiento', {
                origen: `recordatorio:${c.orden}:factura:${c.factura_id}`,
                evento: `recordatorio.${c.orden}`,
                payload: {
                    factura_id: c.factura_id,
                    cliente_id: c.cliente_id,
                    servicio_id: c.servicio_id,
                    total: c.total,
                    vence: c.vence,
                    orden: c.orden,
                    dias: c.dias,
                },
                ahora: ahoraIso,
            })
        }

        const cortes = await this.cortesProximos(t, ahoraIso, ventana, limite)
        const promesas = await this.promesasPorVencer(t, ahoraIso, ventana, limite)
        resultado.procesadas += cortes.length + promesas.length
        resultado.pendientes ||= cortes.length >= limite || promesas.length >= limite
        for (const c of cortes) {
            await this.programar(t, resultado, 'corte_proximo', {
                origen: `recordatorio:corte:${c.orden}:factura:${c.factura_id}`,
                evento: 'recordatorio.corte_proximo',
                payload: {
                    factura_id: c.factura_id,
                    cliente_id: c.cliente_id,
                    servicio_id: c.servicio_id,
                    fecha_corte: c.fecha_corte,
                    monto: c.monto,
                    disparador: 'corte_proximo',
                    orden: c.orden,
                    dias: c.dias,
                },
                ahora: ahoraIso,
                ...canalesDelPaso(c.canales),
            })
        }
        for (const p of promesas) {
            await this.programar(t, resultado, 'promesa_por_vencer', {
                origen: `recordatorio:promesa:${p.orden}:promesa:${p.promesa_id}`,
                evento: 'recordatorio.promesa_por_vencer',
                payload: {
                    promesa_id: p.promesa_id,
                    cliente_id: p.cliente_id,
                    servicio_id: p.servicio_id,
                    monto: p.monto,
                    vence: new Date(p.vence).toISOString(),
                    disparador: 'promesa_por_vencer',
                    orden: p.orden,
                    dias: p.dias,
                },
                ahora: ahoraIso,
                ...canalesDelPaso(p.canales),
            })
        }
        return resultado
    }

    /** Un recordatorio por `ProgramarNotificacion` (anidada: su error queda auditado y no corta el lote). */
    private async programar(
        t: Transaccion,
        resultado: ResultadoRecordatorios,
        disparador: keyof ResultadoRecordatorios['por_disparador'],
        entrada: EntradaProgramar,
    ): Promise<void> {
        try {
            const programado = await new ProgramarNotificacion().execute(entrada, t.ctx, { trx: t.trx })
            const nuevos = programado.envios.filter((e) => e.nuevo).length
            resultado.nuevos += nuevos
            resultado.por_disparador[disparador] += nuevos
            resultado.encolar.push(...programado.encolar)
        } catch (error) {
            // El savepoint de la acción anidada ya se revirtió y su error quedó auditado.
            resultado.errores++
            logger.error({ err: error, origen: entrada.origen }, 'No se pudo programar el recordatorio')
        }
    }

    /**
     * Pasos `corte_proximo` de la plantilla efectiva de cada servicio (`plantillaEfectivaSql`) con
     * corte previsto (`#notify/corte_previsto`): el más reciente cuyo momento (`fecha_corte + dias` a la
     * `hora` del paso, Guatemala) ya pasó, antes del corte, después de emitida la factura que lo
     * completa y dentro de la ventana; sin envío previo con su origen.
     */
    private async cortesProximos(
        t: Transaccion,
        ahoraIso: string,
        ventana: number,
        limite: number,
    ): Promise<CandidatoCorte[]> {
        const { rows } = (await t.trx.rawQuery(
            `
            WITH ${cteCortePrevisto({
                extraCfg: `${plantillaEfectivaSql('s.empresa_id', 's.id')} AS plantilla_id`,
                filtro: `EXISTS (
                    SELECT 1 FROM notify.plantillas_recordatorio_pasos px
                    WHERE px.plantilla_id = ${plantillaEfectivaSql('s.empresa_id', 's.id')}
                        AND px.disparador = 'corte_proximo' AND px.activo
                )`,
            })},
            candidatos AS (
                SELECT DISTINCT ON (pv.servicio_id)
                    pv.servicio_id,
                    pv.cliente_id,
                    pv.factura_id,
                    pv.fecha_corte,
                    pa.orden,
                    pa.dias,
                    pa.canales
                FROM prevista pv
                JOIN notify.plantillas_recordatorio_pasos pa
                    ON pa.plantilla_id = pv.plantilla_id AND pa.disparador = 'corte_proximo' AND pa.activo
                CROSS JOIN LATERAL (
                    SELECT (((pv.fecha_corte + pa.dias) + pa.hora) AT TIME ZONE '${ZONA}') AS momento
                ) m
                WHERE pv.momento_corte > ?::timestamptz
                    AND m.momento <= ?::timestamptz
                    AND m.momento < pv.momento_corte
                    AND m.momento >= pv.emitida_en
                    AND m.momento >= ?::timestamptz - make_interval(days => ?)
                    AND EXISTS (
                        SELECT 1 FROM notify.plantillas p
                        WHERE p.evento = 'recordatorio.corte_proximo' AND p.activa
                    )
                ORDER BY pv.servicio_id, m.momento DESC
            )
            SELECT
                c.servicio_id,
                c.cliente_id,
                c.factura_id,
                to_char(c.fecha_corte, 'YYYY-MM-DD') AS fecha_corte,
                ${saldoAntesDelCorteSql('c.servicio_id', 'c.fecha_corte')} AS monto,
                c.orden,
                c.dias,
                c.canales
            FROM candidatos c
            WHERE NOT EXISTS (
                SELECT 1 FROM notify.envios e
                WHERE e.origen = 'recordatorio:corte:' || c.orden || ':factura:' || c.factura_id
            )
            ORDER BY c.servicio_id
            LIMIT ?
            `,
            [ahoraIso, ahoraIso, ahoraIso, ventana, limite],
        )) as { rows: CandidatoCorte[] }
        return rows
    }

    /**
     * Pasos `promesa_por_vencer` de la plantilla efectiva del servicio de cada promesa `activa` de
     * tipo `promesa` (una reconexión temporal espera la revisión de su comprobante, no un pago): el más
     * reciente cuyo momento (día del `vence_en` en Guatemala + `dias`, a la `hora` del paso) ya pasó,
     * antes de que venza, después de crearla y dentro de la ventana; sin envío previo con su origen.
     */
    private async promesasPorVencer(
        t: Transaccion,
        ahoraIso: string,
        ventana: number,
        limite: number,
    ): Promise<CandidatoPromesa[]> {
        const { rows } = (await t.trx.rawQuery(
            `
            WITH candidatos AS (
                SELECT DISTINCT ON (pr.id)
                    pr.id AS promesa_id,
                    pr.cliente_id,
                    pr.servicio_id,
                    pr.monto::text AS monto,
                    pr.vence_en AS vence,
                    pa.orden,
                    pa.dias,
                    pa.canales
                FROM billing.promesas pr
                JOIN core.servicios s ON s.id = pr.servicio_id
                JOIN notify.plantillas_recordatorio_pasos pa
                    ON pa.plantilla_id = ${plantillaEfectivaSql('s.empresa_id', 's.id')}
                    AND pa.disparador = 'promesa_por_vencer'
                    AND pa.activo
                CROSS JOIN LATERAL (
                    SELECT ((((pr.vence_en AT TIME ZONE '${ZONA}')::date + pa.dias) + pa.hora)
                        AT TIME ZONE '${ZONA}') AS momento
                ) m
                WHERE pr.estado = 'activa'
                    AND pr.tipo = 'promesa'
                    AND s.estado <> 'pendiente_instalacion'
                    AND m.momento <= ?::timestamptz
                    AND m.momento < pr.vence_en
                    AND m.momento >= pr.created_at
                    AND m.momento >= ?::timestamptz - make_interval(days => ?)
                    AND EXISTS (
                        SELECT 1 FROM notify.plantillas p
                        WHERE p.evento = 'recordatorio.promesa_por_vencer' AND p.activa
                    )
                ORDER BY pr.id, m.momento DESC
            )
            SELECT c.*
            FROM candidatos c
            WHERE NOT EXISTS (
                SELECT 1 FROM notify.envios e
                WHERE e.origen = 'recordatorio:promesa:' || c.orden || ':promesa:' || c.promesa_id
            )
            ORDER BY c.promesa_id
            LIMIT ?
            `,
            [ahoraIso, ahoraIso, ventana, limite],
        )) as { rows: CandidatoPromesa[] }
        return rows
    }
}

/** Canales del paso: vacío = todos los que sirvan (los que Iris declare más los de Argos). */
function canalesDelPaso(canales: string[] | null): { canales?: CanalNotificacion[] } {
    return canales && canales.length > 0 ? { canales: canales as CanalNotificacion[] } : {}
}
