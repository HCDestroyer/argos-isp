import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { Redis } from 'ioredis'
import logger from '@adonisjs/core/services/logger'
import { EjecutorGrupo, type ConsumidorEventos, type EventoEntrante } from '#shared/eventos_bus'
import { aTexto, dec } from '#ledger/dinero'
import { ZONA_NEGOCIO, hoyGuatemala } from '#ledger/fechas'
import { fuenteCarteraHistorica } from '#billing/reportes/reportes'

/**
 * Resúmenes del dashboard (`GET /dashboard/resumen`): vistas materializadas de
 * `billing.resumen_*` que se refrescan **por evento** (nunca por intervalo ni TTL).
 *
 * `ConsumidorResumenes` (grupo propio `resumenes`, `EjecutorResumenes` en `node ace billing:worker`)
 * no refresca: marca como pendientes las vistas que el evento puede cambiar. Después de cada lote del
 * stream, el ejecutor refresca **una vez** cada vista marcada (`refrescarPendientes`): el día de
 * facturación son decenas de miles de eventos y antes cada uno rehacía 2 o 3 vistas en serie,
 * delante de `ConsumidorFel` y los demás consumidores del grupo `billing`.
 *
 * Refrescar recalcula desde las tablas fuente: repetir un evento (entrega al menos una vez) deja el
 * mismo resultado, así que es idempotente por construcción. No es lógica de negocio (no decide nada
 * ni cambia datos de negocio): es la invalidación de un dato derivado, como las cachés de RADIUS; por
 * eso no pasa por una acción ni deja auditoría.
 *
 * Varias copias del worker (regla 14): cada vista se refresca con su candado consultivo
 * (`pg_try_advisory_xact_lock`), así dos copias no encolan dos `REFRESH ... CONCURRENTLY` de la misma
 * vista. La marca se borra antes de refrescar y, al soltar el candado, se vuelve a mirar: una marca
 * que llegó mientras otra copia refrescaba no se pierde.
 */

export const VISTAS_RESUMEN = [
    'resumen_mensual',
    'resumen_cobros_diarios',
    'resumen_servicios',
    'resumen_cartera',
    'resumen_promesas',
] as const
export type VistaResumen = (typeof VISTAS_RESUMEN)[number]

/** Qué vistas cambia cada evento. */
export function vistasDeEvento(evento: string): VistaResumen[] {
    if (evento.startsWith('factura.')) return ['resumen_mensual', 'resumen_cartera']
    if (evento.startsWith('pago.')) return ['resumen_mensual', 'resumen_cobros_diarios', 'resumen_cartera']
    if (evento === 'servicio.estado_cambiado' || evento === 'servicio.creado') return ['resumen_servicios']
    if (evento.startsWith('promesa.')) return ['resumen_promesas']
    return []
}

/** Refresca ya las vistas (CONCURRENTLY, vía la función SECURITY DEFINER) y anota el evento. */
export async function refrescarResumenes(
    vistas: readonly VistaResumen[] = VISTAS_RESUMEN,
    eventoId: number | null = null,
): Promise<void> {
    // el primer evento de un mes deja calculado el cierre del anterior (y los invalidados)
    if (vistas.includes('resumen_cartera')) await asegurarCierresCartera()
    for (const vista of new Set(vistas)) {
        await db.rawQuery('SELECT billing.refrescar_resumen(?)', [vista])
        await anotarRefresco(vista, eventoId)
    }
}

async function anotarRefresco(vista: VistaResumen, eventoId: number | null): Promise<void> {
    await db.rawQuery(
        `INSERT INTO billing.resumenes_refrescos (vista, refrescado_en, ultimo_evento_id, refrescos)
         VALUES (?, now(), ?, 1)
         ON CONFLICT (vista) DO UPDATE SET
             refrescado_en = now(),
             ultimo_evento_id = greatest(billing.resumenes_refrescos.ultimo_evento_id, excluded.ultimo_evento_id),
             refrescos = billing.resumenes_refrescos.refrescos + 1`,
        [vista, eventoId],
    )
}

/** Marca las vistas para el próximo refresco (barato: una fila por vista) y anota el evento. */
export async function marcarResumenesPendientes(
    vistas: readonly VistaResumen[],
    eventoId: number | null = null,
): Promise<void> {
    for (const vista of new Set(vistas)) {
        await db.rawQuery(
            `INSERT INTO billing.resumenes_refrescos (vista, ultimo_evento_id, pendiente, pedido_en)
             VALUES (?, ?, true, now())
             ON CONFLICT (vista) DO UPDATE SET
                 pendiente = true,
                 pedido_en = coalesce(billing.resumenes_refrescos.pedido_en, now()),
                 ultimo_evento_id = greatest(billing.resumenes_refrescos.ultimo_evento_id, excluded.ultimo_evento_id)`,
            [vista, eventoId],
        )
    }
}

/** Vueltas máximas por vista y llamada: con carga sostenida, lo que siga marcado va en el lote siguiente. */
const VUELTAS_REFRESCO = 5

/**
 * Refresca una vez cada vista marcada. Devuelve las vistas que siguen marcadas (otra copia las está
 * refrescando o llegaron más marcas de las que caben en `VUELTAS_REFRESCO`).
 */
export async function refrescarPendientes(): Promise<VistaResumen[]> {
    for (const vista of await vistasPendientes()) await refrescarVista(vista)
    return vistasPendientes()
}

async function vistasPendientes(): Promise<VistaResumen[]> {
    const filas = (await db
        .from('billing.resumenes_refrescos')
        .where('pendiente', true)
        .select('vista')) as Array<{ vista: string }>
    return VISTAS_RESUMEN.filter((v) => filas.some((f) => f.vista === v))
}

async function refrescarVista(vista: VistaResumen): Promise<void> {
    for (let vuelta = 0; vuelta < VUELTAS_REFRESCO; vuelta++) {
        // el candado vive en la conexión de esta transacción; la marca y el REFRESH van en otras
        // conexiones en autocommit (si la marca se borrara dentro de la transacción, quien marca
        // esperaría al REFRESH entero por el candado de la fila)
        const tomado = await db.transaction(async (trx) => {
            const candado = await trx.rawQuery(
                `SELECT pg_try_advisory_xact_lock(hashtext('billing.resumenes'), hashtext(?)) AS ok`,
                [vista],
            )
            if (!candado.rows[0]?.ok) return false
            for (let i = 0; i < VUELTAS_REFRESCO; i++) {
                const tomada = await db.rawQuery(
                    `UPDATE billing.resumenes_refrescos SET pendiente = false, pedido_en = null
                      WHERE vista = ? AND pendiente RETURNING ultimo_evento_id`,
                    [vista],
                )
                if (tomada.rows.length === 0) break
                if (vista === 'resumen_cartera') await asegurarCierresCartera()
                await db.rawQuery('SELECT billing.refrescar_resumen(?)', [vista])
                await anotarRefresco(vista, null)
            }
            return true
        })
        // otra copia la tiene: al soltar el candado ella vuelve a mirar la marca
        if (!tomado) return
        // ya suelto: una marca que llegó mientras refrescábamos (y no pudo tomar el candado) se atiende aquí
        const sigue = await db.from('billing.resumenes_refrescos').where('vista', vista).first()
        if (!sigue?.pendiente) return
    }
}

export class ConsumidorResumenes implements ConsumidorEventos {
    readonly nombre = 'billing.resumenes'

    acepta(evento: string): boolean {
        return vistasDeEvento(evento).length > 0
    }

    async procesar(evento: EventoEntrante): Promise<void> {
        const id = typeof evento.id === 'number' ? evento.id : Number.parseInt(String(evento.id), 10)
        await marcarResumenesPendientes(vistasDeEvento(evento.evento), Number.isFinite(id) ? id : null)
    }
}

/**
 * Grupo `resumenes` del bus: lee un lote (hasta `lote` eventos), marca las vistas y refresca una sola
 * vez lo marcado. Grupo propio para no retrasar a los consumidores del grupo `billing` (FEL,
 * promesas, calendario fiscal) con los refrescos.
 */
export class EjecutorResumenes {
    readonly grupo = 'resumenes'
    readonly #ejecutor: EjecutorGrupo
    #activo = false
    #bucle: Promise<void> | null = null

    constructor(opciones: { lote?: number; conexion?: Redis } = {}) {
        this.#ejecutor = new EjecutorGrupo({
            grupo: this.grupo,
            consumidores: [new ConsumidorResumenes()],
            lote: opciones.lote ?? 500,
            conexion: opciones.conexion,
        })
    }

    get stream(): string {
        return this.#ejecutor.stream
    }

    /** Una pasada: un lote del stream y el refresco de lo marcado. Devuelve cuántos eventos confirmó. */
    async procesarLote(opciones: { bloqueoMs?: number } = {}): Promise<number> {
        const confirmados = await this.#ejecutor.procesarLote(opciones)
        await refrescarPendientes()
        return confirmados
    }

    iniciar(): void {
        if (this.#activo) return
        this.#activo = true
        this.#bucle = (async () => {
            while (this.#activo) {
                try {
                    await this.procesarLote()
                } catch (error) {
                    if (!this.#activo) break
                    logger.error({ err: error, grupo: this.grupo }, 'Error refrescando los resúmenes')
                    await new Promise((r) => setTimeout(r, 1000))
                }
            }
        })()
    }

    async detener(): Promise<void> {
        this.#activo = false
        await this.#ejecutor.detener()
        await this.#bucle
        this.#bucle = null
    }
}

/*
|--------------------------------------------------------------------------
| Lectura del dashboard
|--------------------------------------------------------------------------
*/

export interface SerieMensual {
    periodo: string
    facturado: string
    cobrado: string
    facturas: number
    pagos: number
    /**
     * Cartera vencida al cierre del mes (último día, desde el auxiliar CxC del libro, B6). En el mes
     * en curso es la de hoy: `cartera_vencida.monto`.
     */
    vencido: string
}

export interface ResumenDashboard {
    servicios: { activos: number; limitados: number; suspendidos: number; retirados: number }
    clientes: { activos: number; limitados: number; cortados: number }
    mes: { periodo: string; facturado: string; cobrado: string; cobranza_pct: number }
    cartera_vencida: {
        monto: string
        facturas: number
        clientes: number
        pendiente_total: string
        /** vencido al cierre del mes anterior (= `series[10].vencido`), para la flecha de Cartera */
        mes_anterior: string
    }
    hoy: { fecha: string; cobrado: string; pagos: number }
    promesas_activas: { cantidad: number; monto: string }
    series: SerieMensual[]
    actualizado_en: Record<VistaResumen, string | null>
}

/** Candado consultivo de `billing.cartera_cierres` (compartido al invalidar, exclusivo al recalcular). */
const CANDADO_CIERRES = "hashtext('billing.cartera_cierres')"

type Consultor = QueryClientContract

/**
 * Vencido al último día de `mes` por empresa (todas las empresas de una vez), con la misma regla que
 * el reporte de cartera a un corte pasado (B6, `fuenteCarteraHistorica`): el saldo CxC del auxiliar a
 * esa fecha repartido entre las facturas vigentes; vencido = días de atraso > 0. Lo que ninguna
 * factura explica (sin factura) no tiene antigüedad y no cuenta como vencido.
 */
async function calcularVencidoAlCierre(
    consultor: Consultor,
    mes: string,
    empresas: number[] | null,
): Promise<Array<{ empresa_id: number; vencido: string }>> {
    const corte = DateTime.fromISO(mes, { zone: ZONA_NEGOCIO }).endOf('month').toISODate()!
    return (
        (await consultor
            // knex acepta una subconsulta cruda con alias; el tipo de Lucid solo declara el nombre
            .from(fuenteCarteraHistorica(corte, { empresas, consolidado: false }) as unknown as string)
            .groupBy('f.empresa_id')
            .select(
                'f.empresa_id',
                db.raw(
                    'coalesce(sum(f.pendiente) filter (where ?::date - f.vence_en > 0), 0)::text as vencido',
                    [corte],
                ),
            )) as Array<{ empresa_id: number; vencido: string }>
    )
}

/**
 * Recalcula y guarda los cierres de `meses` (ya terminados) que no estén vigentes en
 * `billing.cartera_cierres`. Cada mes en su propia transacción con el candado exclusivo
 * `CANDADO_CIERRES`, tomado sin esperar: si un asiento con fecha atrasada (que toma el compartido al
 * invalidar) está en curso, o si otra copia ya está recalculando, no se guarda nada y quien lee
 * calcula en vivo. Con el candado, la foto del cálculo ya incluye todo asiento que invalidó ese mes.
 *
 * Lo llaman el dashboard (lectura) y el refresco de resúmenes por evento (`refrescarResumenes`), que
 * así deja calculado el mes recién cerrado con el primer evento del mes siguiente.
 */
export async function asegurarCierresCartera(meses?: string[]): Promise<void> {
    const limite = await inicioMesEnCurso()
    const cerrados = (meses ?? ultimosMesesCerrados(limite, 11)).filter((m) => m < limite)
    if (cerrados.length === 0) return
    const vigentes = new Set(
        (
            (await db
                .from('billing.cartera_cierres_meses')
                .whereIn('mes', cerrados)
                .where('vigente', true)
                .select(db.raw(`to_char(mes, 'YYYY-MM-DD') as mes`))) as Array<{ mes: string }>
        ).map((f) => f.mes),
    )
    for (const mes of cerrados.filter((m) => !vigentes.has(m))) {
        const guardado = await db.transaction(async (trx) => {
            const candado = await trx.rawQuery(`SELECT pg_try_advisory_xact_lock(${CANDADO_CIERRES}) AS ok`)
            if (!candado.rows[0]?.ok) return false
            const fila = await trx.from('billing.cartera_cierres_meses').where('mes', mes).first()
            if (fila?.vigente) return true
            const porEmpresa = await calcularVencidoAlCierre(trx, mes, null)
            await trx.rawQuery(
                `INSERT INTO billing.cartera_cierres_meses (mes, vigente, calculado_en) VALUES (?, true, now())
                 ON CONFLICT (mes) DO UPDATE SET vigente = true, calculado_en = now()`,
                [mes],
            )
            await trx.from('billing.cartera_cierres').where('mes', mes).delete()
            if (porEmpresa.length > 0) {
                await trx
                    .table('billing.cartera_cierres')
                    .multiInsert(
                        porEmpresa.map((f) => ({ mes, empresa_id: f.empresa_id, vencido: f.vencido })),
                    )
            }
            return true
        })
        if (!guardado) return
    }
}

/** Primer día del mes en curso de Guatemala según la base (el mismo reloj que los disparadores). */
async function inicioMesEnCurso(): Promise<string> {
    const r = await db.rawQuery(
        `SELECT to_char(date_trunc('month', now() AT TIME ZONE '${ZONA_NEGOCIO}'), 'YYYY-MM-DD') AS mes`,
    )
    return r.rows[0].mes as string
}

function ultimosMesesCerrados(inicioMes: string, cantidad: number): string[] {
    const base = DateTime.fromISO(inicioMes, { zone: ZONA_NEGOCIO })
    return Array.from({ length: cantidad }, (_, i) => base.minus({ months: cantidad - i }).toISODate()!)
}

/**
 * Cartera vencida al último día de cada mes de `meses` (primer día de cada mes, ya terminados).
 *
 * Los meses cerrados se leen de `billing.cartera_cierres` (calculados una vez e invalidados por los
 * disparadores de `ledger.asientos` y `billing.facturas` cuando entra algo con fecha de ese mes o
 * anterior; sin TTL). Solo se calcula en vivo un mes que aún no termina según el reloj de la base o
 * uno que no se pudo guardar porque había un asiento atrasado en curso.
 */
async function vencidoAlCierre(meses: string[], empresas: number[] | null): Promise<string[]> {
    if (meses.length === 0) return []
    await asegurarCierresCartera(meses)
    const guardados = (await db
        .from('billing.cartera_cierres_meses as cm')
        .leftJoin('billing.cartera_cierres as c', (j) => {
            j.on('c.mes', 'cm.mes')
            if (empresas !== null) j.onIn('c.empresa_id', empresas)
        })
        .whereIn('cm.mes', meses)
        .where('cm.vigente', true)
        .groupBy('cm.mes')
        .select(
            db.raw(`to_char(cm.mes, 'YYYY-MM-DD') as mes`),
            db.raw('coalesce(sum(c.vencido), 0)::text as vencido'),
        )) as Array<{ mes: string; vencido: string }>
    const resultado: string[] = []
    for (const mes of meses) {
        const fila = guardados.find((g) => g.mes === mes)
        if (fila) {
            resultado.push(aTexto(fila.vencido))
            continue
        }
        const enVivo = await calcularVencidoAlCierre(db.connection(), mes, empresas)
        resultado.push(aTexto(enVivo.reduce((t, f) => t.plus(f.vencido), dec('0'))))
    }
    return resultado
}

/**
 * Lee las vistas materializadas (lo que muestran es lo del último evento); la tendencia de cartera
 * (`series[].vencido` de los meses cerrados y `cartera_vencida.mes_anterior`) se lee de los cierres
 * guardados en `billing.cartera_cierres` (calculados desde el libro, `asegurarCierresCartera`).
 * Multiempresa: las vistas van por empresa; se suman las de `empresas` (null = todas, el
 * consolidado). Un cliente con servicios en dos empresas cuenta en cada una.
 */
export async function resumenDashboard(
    ahora: Date = new Date(),
    empresas: number[] | null = null,
): Promise<ResumenDashboard> {
    const deEmpresas = <Q extends { whereIn: (c: string, v: number[]) => Q }>(q: Q) =>
        empresas === null ? q : q.whereIn('empresa_id', empresas)
    const hoy = hoyGuatemala(ahora)
    const inicioMes = DateTime.fromISO(hoy, { zone: ZONA_NEGOCIO }).startOf('month')
    const meses = Array.from({ length: 12 }, (_, i) => inicioMes.minus({ months: 11 - i }).toISODate()!)

    const servicios = (await deEmpresas(db.from('billing.resumen_servicios'))
        .groupBy('estado')
        .select(
            'estado',
            db.raw('sum(servicios)::int as servicios'),
            db.raw('sum(clientes)::int as clientes'),
        )) as Array<{
        estado: string
        servicios: number
        clientes: number
    }>
    const porEstado = (estado: string) => servicios.find((s) => s.estado === estado)
    const mensual = (await deEmpresas(db.from('billing.resumen_mensual'))
        .whereIn('mes', meses)
        .groupBy('mes')
        .select(
            db.raw(`to_char(mes, 'YYYY-MM-DD') as mes`),
            db.raw('sum(facturas)::int as facturas'),
            db.raw('sum(facturado)::text as facturado'),
            db.raw('sum(pagos)::int as pagos'),
            db.raw('sum(cobrado)::text as cobrado'),
        )) as Array<{ mes: string; facturas: number; facturado: string; pagos: number; cobrado: string }>
    const cierres = await vencidoAlCierre(meses.slice(0, -1), empresas)
    const cartera = (await deEmpresas(db.from('billing.resumen_cartera'))
        .select(
            db.raw('coalesce(sum(vencida), 0)::text as vencida'),
            db.raw('coalesce(sum(facturas_vencidas), 0)::int as facturas_vencidas'),
            db.raw('coalesce(sum(clientes_morosos), 0)::int as clientes_morosos'),
            db.raw('coalesce(sum(pendiente), 0)::text as pendiente'),
        )
        .first()) as {
        vencida: string
        facturas_vencidas: number
        clientes_morosos: number
        pendiente: string
    } | null
    const vencidaHoy = aTexto(cartera?.vencida ?? '0')
    const series = meses.map((mes, i) => {
        const fila = mensual.find((m) => m.mes === mes)
        return {
            periodo: mes.slice(0, 7),
            facturado: aTexto(fila?.facturado ?? '0'),
            cobrado: aTexto(fila?.cobrado ?? '0'),
            facturas: fila?.facturas ?? 0,
            pagos: fila?.pagos ?? 0,
            vencido: cierres[i] ?? vencidaHoy,
        }
    })
    const actual = series.at(-1)!
    const diario = (await deEmpresas(db.from('billing.resumen_cobros_diarios'))
        .where('dia', hoy)
        .select(
            db.raw('coalesce(sum(pagos), 0)::int as pagos'),
            db.raw('coalesce(sum(cobrado), 0)::text as cobrado'),
        )
        .first()) as { pagos: number; cobrado: string } | null
    const promesa = (await deEmpresas(db.from('billing.resumen_promesas'))
        .where('estado', 'activa')
        .select(
            db.raw('coalesce(sum(promesas), 0)::int as promesas'),
            db.raw('coalesce(sum(monto), 0)::text as monto'),
        )
        .first()) as { promesas: number; monto: string } | null
    const refrescos = (await db
        .from('billing.resumenes_refrescos')
        .select('vista', 'refrescado_en')) as Array<{
        vista: VistaResumen
        refrescado_en: Date
    }>

    const cobrado = dec(actual.cobrado)
    const facturado = dec(actual.facturado)
    return {
        servicios: {
            activos: porEstado('activo')?.servicios ?? 0,
            limitados: porEstado('limitado')?.servicios ?? 0,
            suspendidos: porEstado('suspendido')?.servicios ?? 0,
            retirados: porEstado('retirado')?.servicios ?? 0,
        },
        clientes: {
            activos: porEstado('activo')?.clientes ?? 0,
            limitados: porEstado('limitado')?.clientes ?? 0,
            cortados: porEstado('suspendido')?.clientes ?? 0,
        },
        mes: {
            periodo: actual.periodo,
            facturado: actual.facturado,
            cobrado: actual.cobrado,
            cobranza_pct: facturado.isZero()
                ? 0
                : cobrado.times(100).div(facturado).toDecimalPlaces(2).toNumber(),
        },
        cartera_vencida: {
            monto: vencidaHoy,
            facturas: cartera?.facturas_vencidas ?? 0,
            clientes: cartera?.clientes_morosos ?? 0,
            pendiente_total: aTexto(cartera?.pendiente ?? '0'),
            mes_anterior: series.at(-2)!.vencido,
        },
        hoy: { fecha: hoy, cobrado: aTexto(diario?.cobrado ?? '0'), pagos: diario?.pagos ?? 0 },
        promesas_activas: { cantidad: promesa?.promesas ?? 0, monto: aTexto(promesa?.monto ?? '0') },
        series,
        actualizado_en: Object.fromEntries(
            VISTAS_RESUMEN.map((v) => {
                const fila = refrescos.find((r) => r.vista === v)
                return [v, fila ? new Date(fila.refrescado_en).toISOString() : null]
            }),
        ) as Record<VistaResumen, string | null>,
    }
}
