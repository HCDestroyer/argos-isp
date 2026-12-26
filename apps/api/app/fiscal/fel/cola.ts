import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import db from '@adonisjs/lucid/services/db'
import type { ContextoAccion } from '#shared/contexto'
import SolicitarCertificacion from '#fiscal/actions/solicitar_certificacion'
import CertificarDte from '#fiscal/actions/certificar_dte'
import AnularDte from '#fiscal/actions/anular_dte'
import { ERROR_AVISO_SIN_CUBRIR } from '#fiscal/fel/dte'
import { sqlNoFiscalVigente } from '#billing/recibos'
import { sqlCertificacionOmitida } from '#billing/certificacion_caja'
import { conLock } from '#billing/jobs'

/**
 * Cola `fel` (contrato §8.3): lo que el worker `fiscal:worker` procesa cada minuto, "todo lo
 * pendiente hasta ahora" (regla 6):
 *
 * 1. Avisos de cobro ya cubiertos sin DTE (y moras con IVA cuya factura ya está certificada) →
 *    `fel.certificar` automático, salvo los que el cobro dejó sin certificar con FEL opcional
 *    (`contratos/certificacion-en-caja.md`). `pago.registrado` hace lo mismo al momento (`ConsumidorFel`).
 * 2. DTE `pendiente` o `error_temporal` vencidos, `enviando` con el plazo vencido (un envío que se
 *    cortó: se retoma consultando primero) y `contingencia` de empresas que ya salieron de ella →
 *    `fel.certificar_dte`.
 * 3. DTE `anulacion_pendiente` vencidos → `fel.anular_dte`.
 *
 * Cada documento va en su propia transacción; un error en uno no detiene la corrida. Las lecturas
 * de aquí solo eligen candidatos: toda decisión está en las acciones.
 *
 * Sin candado global (regla 14): el paso 1 lo pide solo un trabajador a la vez (`fel:solicitar`), y
 * los DTE se envían en paralelo, hasta `FEL_ENVIOS_POR_EMPRESA` por empresa y `FEL_ENVIOS_SIMULTANEOS`
 * en total. Dos corridas (o dos copias del worker) que eligen el mismo DTE no lo envían dos veces:
 * `FOR NO KEY UPDATE SKIP LOCKED` por DTE y el plazo de `enviando` (`CertificarDte`).
 */

export async function avisosPorCertificar(limite = 500, facturas?: number[]): Promise<number[]> {
    const filas = (await db
        .from('billing.facturas as f')
        .join('fiscal.fel_configuracion as c', 'c.empresa_id', 'f.empresa_id')
        .whereNot('c.modo', 'desactivada')
        .where('f.aviso_cobro', true)
        .where('f.estado', 'pagada')
        .if(facturas !== undefined, (q) => q.whereIn('f.id', facturas!))
        // castigo de cartera (§10.9): cubierta por el castigo, no por un cobro; no genera DTE
        .whereNotExists((q) => q.from('ledger.castigos_facturas as cf').whereRaw('cf.factura_id = f.id'))
        // B11: cargo no facturable o cobrada solo en cajas sin factura: tiene recibo, no DTE
        .whereRaw(`NOT ${sqlNoFiscalVigente('f')}`)
        // certificación opcional al cobrar: con FEL opcional, un cobro que omitió la certificación deja
        // la factura en «Por certificar» (se certifica a mano o en lote, nunca sola)
        .whereRaw(`NOT (c.modo = 'opcional' AND ${sqlCertificacionOmitida('f')})`)
        .whereNotExists((q) =>
            q
                .from('fiscal.dte as d')
                .whereRaw(`d.documento_id = f.id`)
                .whereRaw(
                    `d.documento_tipo = CASE WHEN f.tipo = 'mora' THEN 'nota_debito' ELSE 'factura' END`,
                )
                .where((w) =>
                    w.whereNot('d.estado', 'rechazado').orWhereNot('d.ultimo_error', ERROR_AVISO_SIN_CUBRIR),
                ),
        )
        .where((q) =>
            q.where('f.tipo', 'servicio').orWhere((m) =>
                m
                    .where('f.tipo', 'mora')
                    .where('f.iva', '>', 0)
                    .whereExists((e) =>
                        e
                            .from('fiscal.dte as o')
                            .whereRaw('o.documento_id = f.factura_origen_id')
                            .where('o.documento_tipo', 'factura')
                            .where('o.estado', 'certificado'),
                    ),
            ),
        )
        .orderBy('f.id')
        .limit(limite)
        .select('f.id')) as Array<{ id: number }>
    return filas.map((f) => Number(f.id))
}

export interface DtePorProcesar {
    id: number
    empresa_id: number
    anular: boolean
}

export async function dtePorProcesar(limite = 500): Promise<DtePorProcesar[]> {
    const filas = (await db
        .from('fiscal.dte as d')
        .leftJoin('fiscal.fel_configuracion as c', 'c.empresa_id', 'd.empresa_id')
        .where((q) =>
            q
                .where((p) =>
                    p
                        .whereIn('d.estado', [
                            'pendiente',
                            'error_temporal',
                            'anulacion_pendiente',
                            'enviando',
                        ])
                        .whereNotNull('d.proximo_intento')
                        .where('d.proximo_intento', '<=', db.raw('now()')),
                )
                .orWhere((p) => p.where('d.estado', 'contingencia').where('c.contingencia_activa', false)),
        )
        .orderBy('d.id')
        .limit(limite)
        .select('d.id', 'd.empresa_id', 'd.estado')) as Array<{
        id: number
        empresa_id: number
        estado: string
    }>
    return filas.map((f) => ({
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        anular: f.estado === 'anulacion_pendiente',
    }))
}

export interface CorridaFel {
    solicitados: number
    enviados: number
    anulados: number
    errores: number
}

/**
 * Corre `trabajo` sobre `elementos` en paralelo: como mucho `porGrupo` a la vez del mismo grupo y
 * `total` en conjunto, en el orden dado dentro de cada grupo.
 */
export async function enParaleloPorGrupo<T>(
    elementos: T[],
    grupoDe: (elemento: T) => number | string,
    trabajo: (elemento: T) => Promise<void>,
    limites: { porGrupo: number; total: number },
): Promise<void> {
    const colas = new Map<number | string, T[]>()
    for (const e of elementos) {
        const grupo = grupoDe(e)
        colas.set(grupo, [...(colas.get(grupo) ?? []), e])
    }
    const enCurso = new Map<number | string, number>()
    let activos = 0
    await new Promise<void>((resolver) => {
        const siguiente = () => {
            if (activos === 0 && [...colas.values()].every((c) => c.length === 0)) return resolver()
            for (const [grupo, cola] of colas) {
                while (
                    cola.length > 0 &&
                    activos < limites.total &&
                    (enCurso.get(grupo) ?? 0) < limites.porGrupo
                ) {
                    const elemento = cola.shift()!
                    activos += 1
                    enCurso.set(grupo, (enCurso.get(grupo) ?? 0) + 1)
                    void trabajo(elemento)
                        .catch(() => {})
                        .finally(() => {
                            activos -= 1
                            enCurso.set(grupo, (enCurso.get(grupo) ?? 1) - 1)
                            siguiente()
                        })
                }
            }
        }
        siguiente()
    })
}

function limitesEnvio() {
    const porGrupo = Math.max(1, env.get('FEL_ENVIOS_POR_EMPRESA') ?? 4)
    return { porGrupo, total: Math.max(porGrupo, env.get('FEL_ENVIOS_SIMULTANEOS') ?? 8) }
}

/** Una corrida de la cola (la usan el worker y las pruebas). */
export async function procesarColaFel(
    ctx: ContextoAccion,
    opciones: { limites?: { porGrupo: number; total: number } } = {},
): Promise<CorridaFel> {
    const corrida: CorridaFel = { solicitados: 0, enviados: 0, anulados: 0, errores: 0 }
    // pedir la certificación: rápido y sin certificador, una copia a la vez (dos crearían el mismo DTE)
    await conLock('fel:solicitar', async () => {
        for (const facturaId of await avisosPorCertificar()) {
            try {
                const r = await new SolicitarCertificacion().execute(
                    { factura_id: facturaId, automatico: true },
                    ctx,
                )
                if (r.creado) corrida.solicitados += 1
            } catch (error) {
                corrida.errores += 1
                logger.error({ err: error, factura_id: facturaId }, 'fel: no se pudo pedir la certificación')
            }
        }
    })
    await enParaleloPorGrupo(
        await dtePorProcesar(),
        (dte) => dte.empresa_id,
        async (dte) => {
            try {
                if (dte.anular) {
                    const r = await new AnularDte().execute({ dte_id: dte.id }, ctx)
                    if (!r.omitido) corrida.anulados += 1
                } else {
                    const r = await new CertificarDte().execute({ dte_id: dte.id }, ctx)
                    if (!r.omitido) corrida.enviados += 1
                }
            } catch (error) {
                corrida.errores += 1
                logger.error({ err: error, dte_id: dte.id }, 'fel: falló el envío del DTE')
            }
        },
        opciones.limites ?? limitesEnvio(),
    )
    return corrida
}
