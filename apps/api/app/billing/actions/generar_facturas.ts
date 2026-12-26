import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { ContextoAccion } from '#shared/contexto'
import { fechaValida, hoyGuatemala } from '#ledger/fechas'
import { configuracionDeServicio, inicioFacturacionSql } from '#billing/configuracion'
import type { Plantilla } from '#billing/plantillas'
import { claveFactura, periodosDesde, periodosHasta } from '#billing/periodos'
import EmitirFactura from '#billing/actions/emitir_factura'
import RegistrarCorrida from '#billing/actions/registrar_corrida'
import { empresasDelProceso } from '#billing/empresa'
import { BloqueosDeCorrida, ContadoresPorEmpresa, type BloqueoCorrida } from '#billing/bloqueos_corrida'

import { enPausa, rangosSinCobro } from '#billing/pausas'
/**
 * `facturas.generar` (cron y `POST /facturas/generar`): emite **todo lo pendiente hasta `hasta`**
 * (por defecto hoy en Guatemala), nunca "lo de hoy".
 *
 * Recorre por lotes de 500 (keyset por id) los servicios `activo`/`limitado`/`suspendido` con
 * plantilla **a los que les falta algún periodo** (filtro en SQL, `FALTA_ALGUN_PERIODO`; las plantillas
 * se leen una vez por corrida) (un `pendiente_instalacion` no se factura por periodo: `contratos/instalacion.md` §3),
 * calcula sus periodos desde el primer día facturable (`inicioFacturacionSql`: el día de
 * `instalado_en` si se activó desde pendiente; si no, la instalación o el alta) y llama `EmitirFactura` (una transacción
 * auditada por factura) para cada periodo ya iniciado que no tenga factura con su `clave_unica`.
 * Un servicio que recibió plantilla por `plantillas.asignar_sin_plantilla` solo factura desde su
 * `facturar_desde` (`billing.servicios_facturar_desde`): nada hacia atrás.
 * Correrla dos veces no duplica nada. Un servicio que falla no detiene la corrida: se cuenta en
 * `errores` y se registra en el log.
 *
 * Bloqueos del libro (fase 6): un servicio cuya factura cae bajo un bloqueo (422/409) no se
 * factura; se cuenta en `bloqueados` (no en `errores`), la corrida lo detalla en `bloqueos` y
 * avisa con `libro.proceso_bloqueado`. Sigue pendiente: la siguiente corrida lo vuelve a intentar.
 *
 * Multiempresa: pedido por un usuario (`POST /facturas/generar`) recorre solo su empresa activa o,
 * sin ella, las de su alcance (`empresasDelProceso`); el cron (sistema) recorre todas.
 */

export const TAMANO_LOTE = 500

export interface EntradaGenerarFacturas {
    hasta?: string
    servicio_id?: number
}

export interface ResultadoGeneracion {
    generadas: number
    /**
     * periodos que ya tenían factura, de los servicios que la corrida eligió (a los que les faltaba
     * algún periodo); un servicio al día ni se recorre
     */
    omitidas: number
    facturas: number[]
    /**
     * decisión del PM (19 oct): periodos que quedaron en cero (mes gratis, descuento del 100 %) se
     * registran como bonificación, nunca como factura de Q0
     */
    bonificadas: number
    bonificaciones: number[]
    errores: number
    /** servicios que no se facturaron por un bloqueo del libro (se reintentan) */
    bloqueados: number
    bloqueos: BloqueoCorrida[]
}

interface FilaCandidato {
    id: number
    empresa_id: number
    plantilla_facturacion_id: number
    /** primer día facturable (`inicioFacturacionSql`) */
    inicio: string
    /**
     * primer periodo que se puede facturar si recibió plantilla por `plantillas.asignar_sin_plantilla`
     * (`billing.servicios_facturar_desde`); null = desde `inicio`, como siempre
     */
    facturar_desde: string | null
}

export default class GenerarFacturas {
    readonly nombre = 'facturas.generar'

    async execute(input: EntradaGenerarFacturas, ctx: ContextoAccion): Promise<ResultadoGeneracion> {
        const hasta = input.hasta ? fechaValida(input.hasta, 'hasta') : hoyGuatemala()
        const resultado: ResultadoGeneracion = {
            generadas: 0,
            omitidas: 0,
            facturas: [],
            bonificadas: 0,
            bonificaciones: [],
            errores: 0,
            bloqueados: 0,
            bloqueos: [],
        }
        const bloqueos = new BloqueosDeCorrida()
        const porEmpresa = new ContadoresPorEmpresa([
            'generadas',
            'omitidas',
            'bonificadas',
            'errores',
        ] as const)

        const empresas = empresasDelProceso(ctx)
        // plantillas leídas una vez por corrida (no una consulta por servicio)
        const plantillas = new Map<number, Plantilla>()
        let cursor = 0
        for (;;) {
            const lote = (await db
                .from('core.servicios as s')
                .join('billing.plantillas_facturacion as p', 'p.id', 's.plantilla_facturacion_id')
                .joinRaw(CICLO_DEL_SERVICIO)
                .whereIn('s.estado', ['activo', 'limitado', 'suspendido'])
                .if(empresas !== null, (q) => q.whereIn('s.empresa_id', empresas!))
                .where('s.id', '>', cursor)
                .if(input.servicio_id, (q) => q.where('s.id', input.servicio_id!))
                .whereRaw(FALTA_ALGUN_PERIODO, [hasta, hasta])
                .orderBy('s.id', 'asc')
                .limit(TAMANO_LOTE)
                .select(
                    's.id',
                    's.empresa_id',
                    's.plantilla_facturacion_id',
                    db.raw(`to_char(ci.inicio, 'YYYY-MM-DD') as inicio`),
                    db.raw(`to_char(ci.desde, 'YYYY-MM-DD') as facturar_desde`),
                )) as FilaCandidato[]
            if (lote.length === 0) break
            cursor = lote.at(-1)!.id

            const existentes = await clavesExistentes(lote.map((s) => s.id))
            for (const servicio of lote) {
                const antes = { g: resultado.generadas, o: resultado.omitidas, b: resultado.bonificadas }
                const empresaId = Number(servicio.empresa_id)
                try {
                    await this.generarServicio(servicio, hasta, existentes, resultado, ctx, plantillas)
                } catch (error) {
                    // los periodos que alcanzó a emitir antes del error cuentan igual
                    porEmpresa.sumar(empresaId, 'generadas', resultado.generadas - antes.g)
                    porEmpresa.sumar(empresaId, 'omitidas', resultado.omitidas - antes.o)
                    porEmpresa.sumar(empresaId, 'bonificadas', resultado.bonificadas - antes.b)
                    if (bloqueos.registrarError(error, servicio.id)) {
                        logger.warn(
                            { err: error, servicioId: servicio.id, requestId: ctx.requestId },
                            'Factura bajo un bloqueo del libro: queda pendiente',
                        )
                        continue
                    }
                    resultado.errores += 1
                    porEmpresa.sumar(empresaId, 'errores')
                    logger.error(
                        { err: error, servicioId: servicio.id, requestId: ctx.requestId },
                        'No se pudo facturar el servicio',
                    )
                    continue
                }
                porEmpresa.sumar(empresaId, 'generadas', resultado.generadas - antes.g)
                porEmpresa.sumar(empresaId, 'omitidas', resultado.omitidas - antes.o)
                porEmpresa.sumar(empresaId, 'bonificadas', resultado.bonificadas - antes.b)
            }
            if (lote.length < TAMANO_LOTE) break
        }

        resultado.bloqueados = bloqueos.total
        resultado.bloqueos = bloqueos.lista()
        await new RegistrarCorrida(this.nombre).execute(
            {
                parametros: { hasta, servicio_id: input.servicio_id ?? null, empresas },
                resultado: { ...resultado, por_empresa: porEmpresa.json(resultado.bloqueos) },
                bloqueos: resultado.bloqueos,
            },
            ctx,
        )
        return resultado
    }

    private async generarServicio(
        servicio: FilaCandidato,
        hasta: string,
        existentes: Set<string>,
        resultado: ResultadoGeneracion,
        ctx: ContextoAccion,
        plantillas: Map<number, Plantilla>,
    ) {
        const config = await configuracionDeServicio(
            db.connection(),
            { id: servicio.id, plantilla_id: servicio.plantilla_facturacion_id },
            plantillas,
        )
        if (!config) return
        // sin facturar hacia atrás: lo anterior a `facturar_desde` nunca se emite
        const pausas = await rangosSinCobro(db.connection(), servicio.id)
        // ni los periodos que empiezan en una pausa sin cobro (decisión del PM 16): nunca se emiten
        const periodos = periodosDesde(
            periodosHasta(config, servicio.inicio, hasta),
            servicio.facturar_desde,
        ).filter((p) => !enPausa(pausas, p.periodo))
        for (const periodo of periodos) {
            if (existentes.has(claveFactura(servicio.id, periodo.periodo))) {
                resultado.omitidas += 1
                continue
            }
            const emitida = await new EmitirFactura().execute({ servicio_id: servicio.id, periodo }, ctx)
            if (emitida.creada && emitida.factura_id) {
                resultado.generadas += 1
                resultado.facturas.push(emitida.factura_id)
            } else if (emitida.creada && emitida.bonificacion_id) {
                resultado.bonificadas += 1
                resultado.bonificaciones.push(emitida.bonificacion_id)
            } else if (emitida.motivo === 'ya_existe') {
                resultado.omitidas += 1
            }
        }
    }
}

/**
 * Primer día facturable (`inicio`, el de `inicioFacturacionSql`), `facturar_desde` (`desde`), día del
 * ciclo (`dia`, como `diaDelCiclo`: el de la plantilla `dia_fijo` o su excepción, si no el de la
 * instalación hasta 28) y el inicio del segundo periodo (`fin0`, como `periodosHasta`) del servicio `s`
 * con plantilla `p`.
 */
const CICLO_DEL_SERVICIO = `CROSS JOIN LATERAL (
    SELECT i.inicio, i.desde, d.dia,
        ((CASE WHEN extract(day FROM i.inicio) >= d.dia
               THEN make_date(extract(year FROM i.inicio)::int, extract(month FROM i.inicio)::int, d.dia)
               ELSE (make_date(extract(year FROM i.inicio)::int, extract(month FROM i.inicio)::int, d.dia)
                     - interval '1 month')::date
          END) + interval '1 month')::date AS fin0
    FROM (SELECT ${inicioFacturacionSql('s')} AS inicio,
                 (SELECT fd.facturar_desde FROM billing.servicios_facturar_desde fd WHERE fd.servicio_id = s.id) AS desde
         ) i
    CROSS JOIN LATERAL (
        SELECT CASE WHEN p.ciclo = 'dia_fijo' AND nullif(coalesce(
                        (SELECT (x.valor #>> '{}')::int FROM core.servicios_excepciones x
                          WHERE x.servicio_id = s.id AND x.campo = 'dia'), p.dia), 0) IS NOT NULL
                    THEN coalesce((SELECT (x.valor #>> '{}')::int FROM core.servicios_excepciones x
                                    WHERE x.servicio_id = s.id AND x.campo = 'dia'), p.dia)
                    ELSE least(extract(day FROM i.inicio)::int, 28) END AS dia
    ) d
) ci`

/**
 * ¿Le falta al servicio la factura (o bonificación) de algún periodo ya iniciado hasta `?` (dos veces
 * el mismo `hasta`)? Los mismos periodos que `periodosHasta` + `periodosDesde`, buscados por su
 * `clave_unica`. Es un filtro amplio: los periodos en pausa sin cobro se descartan después, en
 * memoria (`rangosSinCobro`), como siempre. Así la corrida solo recorre en TypeScript los servicios a
 * los que les falta algo, no todos.
 */
const FALTA_ALGUN_PERIODO = `ci.inicio <= ?::date AND EXISTS (
    SELECT 1 FROM (
        SELECT ci.inicio AS periodo
        UNION ALL
        SELECT g::date FROM generate_series(ci.fin0, ?::date, interval '1 month') g
    ) per
    WHERE (ci.desde IS NULL OR per.periodo >= ci.desde)
      AND NOT EXISTS (SELECT 1 FROM billing.facturas f
                       WHERE f.clave_unica = s.id || '-' || to_char(per.periodo, 'YYYY-MM-DD'))
      AND NOT EXISTS (SELECT 1 FROM billing.bonificaciones b
                       WHERE b.clave_unica = s.id || '-' || to_char(per.periodo, 'YYYY-MM-DD'))
)`

/** Claves ya ocupadas: las facturas del periodo y las bonificaciones (el periodo bonificado no se factura). */
async function clavesExistentes(servicios: number[]): Promise<Set<string>> {
    const filas = (await db
        .from('billing.facturas')
        .whereIn('servicio_id', servicios)
        .where('tipo', 'servicio')
        .select('clave_unica')
        .union((q) =>
            q.from('billing.bonificaciones').whereIn('servicio_id', servicios).select('clave_unica'),
        )) as Array<{ clave_unica: string }>
    return new Set(filas.map((f) => f.clave_unica))
}
