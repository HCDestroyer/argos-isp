import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { extrasIrisFactura } from '#billing/iris_eventos'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado, ReglaNegocio } from '#shared/errores'
import { aTexto, dec } from '#ledger/dinero'
import { CUENTAS } from '#ledger/plan_cuentas'
import RevertirAsiento from '#ledger/actions/revertir_asiento'
import { revertirVentasDeFactura } from '#inventario/ventas'
import {
    aplicarAnticipos,
    bloquearCliente,
    revertirAplicacionesDeNotas,
    saldoAnticipos,
} from '#billing/cobros'
import { columnasFactura, pendienteDe, type FacturaFila } from '#billing/facturas'
import { pagosAplicadosA, reasignarAplicacion } from '#billing/reasignaciones'
import { plazosSat } from '#billing/plazos_sat'
import EvaluarEstadoServicio from '#billing/actions/evaluar_estado_servicio'
import AnularPago from '#billing/actions/anular_pago'
import EmitirNotaCredito from '#billing/actions/emitir_nota_credito'
import { hoyGuatemala } from '#ledger/fechas'
import { valorParametro } from '#fiscal/parametros'
import { ERROR_DOCUMENTO_ANULADO, dteVigente, huboEnvio, type DteFila } from '#fiscal/fel/dte'
import { DteEnProceso, NotaFueraDePlazo } from '#fiscal/fel/errores'
import { diferimientoDeFactura } from '#ledger/diferidos'
import { aperturaCerradaPara, asientoDeApertura } from '#ledger/apertura'

/**
 * H50 / H64 (decisiones del líder): si el saldo de una importada (`CxC / 2.9.01`) ya entró en un
 * cierre de apertura (cierre vigente con fecha ≥ la de su asiento), anularla lo devolvería a 2.9.01 y
 * reabriría el saldo trasladado a patrimonio: se acredita con una nota de crédito (rebaja de ventas
 * del periodo). 409 `importada_con_apertura_cerrada`. Una importada posterior al último cierre se
 * anula normal contra 2.9.01 (corrige la importación).
 */
async function exigirAnulableImportada(t: Transaccion, facturaId: number, empresaId: number) {
    // el asiento de la importada lleva el saldo al haber de 2.9.01 (H66: decide su registro, no su fecha)
    const importada = await asientoDeApertura(t.trx, ['factura', 'mora'], facturaId)
    if (!importada) return
    if (!(await aperturaCerradaPara(t.trx, empresaId, importada))) return
    throw new Conflicto(
        `La factura ${facturaId} es importada y su saldo ya entró en el cierre de apertura: acredítala con una nota de crédito (rebaja de ventas del periodo)`,
        'importada_con_apertura_cerrada',
        'Importada con la apertura cerrada',
    )
}

/** DTE en cola que todavía no se certificó (se descartan al anular si nunca se enviaron). */
const DTE_SIN_CERTIFICAR: string[] = ['pendiente', 'error_temporal', 'contingencia']

/**
 * El DTE vigente del documento, bloqueado sin esperar (`FOR UPDATE NOWAIT`) y leído después del
 * bloqueo: el estado que se revisa es el actual. Si la cola FEL lo tiene tomado, 409 `dte_en_proceso`.
 */
async function dteVigenteBloqueado(
    t: Transaccion,
    documentoTipo: 'factura' | 'nota_debito',
    documentoId: number,
): Promise<DteFila | null> {
    let filas: Array<{ id: number }>
    try {
        const r = (await t.trx.rawQuery(
            `SELECT id FROM fiscal.dte WHERE documento_tipo = ? AND documento_id = ? AND estado <> 'rechazado'
               FOR UPDATE NOWAIT`,
            [documentoTipo, documentoId],
        )) as { rows: Array<{ id: number }> }
        filas = r.rows
    } catch {
        const tomado = await dteVigente(db.connection(), documentoTipo, documentoId)
        throw new DteEnProceso(tomado?.id ?? documentoId, tomado?.estado ?? 'enviando')
    }
    if (filas.length === 0) return null
    return dteVigente(t.trx, documentoTipo, documentoId)
}

/** Bloquea el DTE sin esperar: si el worker lo está enviando, 409 `dte_en_proceso`. */
async function bloquearDte(t: Transaccion, dteId: number): Promise<void> {
    try {
        await t.trx.rawQuery('SELECT id FROM fiscal.dte WHERE id = ? FOR UPDATE NOWAIT', [dteId])
    } catch {
        throw new DteEnProceso(dteId)
    }
}

/**
 * `facturas.anular` (`POST /facturas/:id/anular`, permiso `facturas.anular`, con motivo).
 *
 * - Saldo a favor de notas de crédito aplicado a la factura (lealtad §15.2): se revierte primero (fila de
 *   reverso en `notas_credito_aplicaciones` y asiento `CxC / Anticipos`), vuelve a Anticipos y, al
 *   final, se aplica a la otra deuda del cliente.
 * - **Pagos** (tablero «Anular factura» aprobado por el PM el 30 nov 2026): si la factura (o una de sus
 *   moras) tiene pagos aplicados, `pagos.modo` dice qué hacer con ellos, todo en la misma transacción:
 *   - `saldo_a_favor`: lo aplicado sale de la factura al saldo a favor del cliente (`pago.reasignado`,
 *     asiento `CxC / Anticipos`); la caja no cambia. Al final se aplica a sus otras facturas con saldo.
 *   - `otra_factura`: pasa a `factura_destino_id` (del mismo cliente y empresa) hasta su saldo; lo que
 *     sobre queda como saldo a favor.
 *   - `anular_pago`: devuelve el dinero; anula cada pago (`pagos.anular`, con sus otras facturas, que
 *     vuelven a deber).
 *   Sin `pagos`: 409 `factura_con_pagos` (como antes).
 * - 409 `factura_con_notas_credito` si tiene notas de crédito (se acredita el resto con otra nota).
 *   409 `factura_anulada` si ya estaba anulada.
 * - Pasa a `anulada` con quién/cuándo/motivo; nunca se borra. Sus recargos de mora pendientes
 *   se anulan con ella (cada uno con su reverso y su evento).
 * - Revierte su asiento (`factura` o `mora`) con `RevertirAsiento`: el saldo del cliente baja.
 * - Lo que la factura vendió del inventario vuelve a su bodega al mismo costo (`reverso_venta`, con
 *   el reverso del asiento de costo; `#inventario/ventas`).
 * - Evento `factura.anulada` y re-evaluación del servicio: si ya no le quedan vencidas, se
 *   reactiva en la misma transacción.
 * - La `clave_unica` del periodo sigue ocupada: `generarFacturas` no vuelve a emitir ese periodo.
 * - FEL (contrato de localización fiscal §8.3): con DTE certificado, dentro de
 *   `dte_anulacion_plazo` el DTE pasa a `anulacion_pendiente` y la factura se anula cuando el
 *   certificador lo confirma (`fel.anular_dte`, en dos pasos). Fuera de plazo: con `nota_credito: true`
 *   se emite en el mismo paso una nota de crédito (NCRE) por todo su saldo y las moras sin DTE se
 *   anulan; sin ella, 422 `anulacion_fuera_de_plazo`. Fuera también de la ventana de notas, 422
 *   `nota_fuera_de_plazo` (pasa a contabilidad). Un DTE aún sin certificar se descarta (`rechazado`
 *   local, `documento_anulado`). La reclasificación del IVA del aviso se revierte con la factura:
 *   `2.1.11` y `2.1.02` quedan como antes de emitirla. Una `por_certificar` (sin asiento) no emite
 *   `factura.anulada`.
 * - Devuelve la factura con `anulacion`: el resumen de lo que pasó con cada pago, cada factura, la SAT,
 *   el libro, el servicio y el cliente (`POST /facturas/:id/anular/simular` lo da sin cambiar nada).
 */

export const MODOS_PAGOS_ANULACION = ['saldo_a_favor', 'otra_factura', 'anular_pago'] as const
export type ModoPagosAnulacion = (typeof MODOS_PAGOS_ANULACION)[number]

export interface EntradaAnularFactura {
    factura_id: number
    motivo: string
    /** qué hacer con los pagos aplicados (obligatorio si los tiene) */
    pagos?: { modo: ModoPagosAnulacion; factura_destino_id?: number | null } | null
    /** fuera del plazo de anulación de la SAT: anular con una nota de crédito por el total */
    nota_credito?: boolean | null
    /**
     * interno: el certificador ya confirmó la anulación del DTE (`fel.anular_dte`); se completa la
     * anulación de la factura
     */
    tras_anular_dte?: boolean
}

export type CaminoSat = 'sin_dte' | 'descartar_dte' | 'anulacion_sat' | 'nota_credito'

export interface ResumenAnulacion {
    factura_id: number
    motivo: string
    pagos: Array<{
        pago_id: number
        metodo: string
        monto_pago: string
        /** lo que el pago tenía aplicado a la factura y sus moras */
        aplicado: string
        modo: ModoPagosAnulacion
        a_factura: { factura_id: number; monto: string } | null
        a_saldo_a_favor: string
        pago_anulado: boolean
    }>
    /** facturas del cliente que cambiaron de estado o de saldo */
    facturas: Array<{
        factura_id: number
        estado_antes: string
        estado_despues: string
        saldo_antes: string
        saldo_despues: string
    }>
    sat: {
        camino: CaminoSat
        /** `anulada`, `esperando_confirmacion` (dos pasos) o `acreditada` (nota de crédito) */
        resultado: 'anulada' | 'esperando_confirmacion' | 'acreditada'
        dte_id: number | null
        anulable_hasta: string | null
        nota_hasta: string | null
        nota_credito: { id: number; monto: string } | null
    }
    servicio: { servicio_id: number; de: string; a: string; cambiado: boolean } | null
    cliente: {
        cliente_id: number
        saldo_antes: string
        saldo_despues: string
        saldo_a_favor_antes: string
        saldo_a_favor_despues: string
    }
    asientos: Array<{ id: number; origen_tipo: string; descripcion: string }>
}

export type ResultadoAnularFactura = FacturaFila & { anulacion: ResumenAnulacion }

interface FacturaGrupo {
    id: number
    empresa_id: number
    cliente_id: number
    servicio_id: number | null
    tipo: 'servicio' | 'mora'
    estado: string
    total: string
    pagado: string
    vencida_en: Date | null
    vence_en: string
    emitida_en: Date
}

/** Estado y saldo de las facturas del cliente en la empresa (para el resumen). */
async function fotoFacturas(cliente: QueryClientContract, clienteId: number, empresaId: number) {
    const filas = (await cliente
        .from('billing.facturas')
        .where({ cliente_id: clienteId, empresa_id: empresaId })
        .select('id', 'estado', cliente.raw('(total - pagado)::text as saldo'))) as Array<{
        id: number
        estado: string
        saldo: string
    }>
    return new Map(filas.map((f) => [Number(f.id), { estado: f.estado, saldo: aTexto(f.saldo) }]))
}

/** Saldo del auxiliar CxC del cliente en la empresa. */
async function saldoCxc(cliente: QueryClientContract, clienteId: number, empresaId: number) {
    const fila = (await cliente
        .from('ledger.movimientos as m')
        .join('ledger.cuentas as c', 'c.id', 'm.cuenta_id')
        .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
        .where('c.codigo', CUENTAS.CXC_CLIENTES)
        .where('m.cliente_id', clienteId)
        .where('a.empresa_id', empresaId)
        .select(cliente.raw('coalesce(sum(m.debe - m.haber), 0)::text as saldo'))
        .first()) as { saldo: string }
    return aTexto(fila.saldo)
}

export default class AnularFactura extends DomainAction<EntradaAnularFactura, ResultadoAnularFactura> {
    readonly nombre = 'facturas.anular'

    protected async handle(input: EntradaAnularFactura, t: Transaccion): Promise<ResultadoAnularFactura> {
        t.fijarEntidad('factura', input.factura_id)
        const previa = await t.trx
            .from('billing.facturas')
            .where('id', input.factura_id)
            .select('cliente_id')
            .first()
        if (!previa) throw new NoEncontrado(`La factura ${input.factura_id} no existe`)
        // fase 5 (§10.10): el ingreso de una factura diferida está en 2.1.12; anularla o acreditarla
        // dejaría el diferimiento sin ingreso que devolver (confirmar con contador cómo revertirlo)
        const diferida = await diferimientoDeFactura(t.trx, input.factura_id)
        if (diferida) {
            throw new Conflicto(
                `La factura ${input.factura_id} tiene su ingreso diferido (diferimiento ${diferida.id})`,
                'factura_diferida',
                'Factura diferida',
            )
        }
        await bloquearCliente(t.trx, previa.cliente_id)

        const leerGrupo = async () =>
            (await t.trx
                .from('billing.facturas')
                .where((q) => q.where('id', input.factura_id).orWhere('factura_origen_id', input.factura_id))
                .orderBy('id', 'asc')
                .forUpdate()
                .select(
                    'id',
                    'empresa_id',
                    'cliente_id',
                    'servicio_id',
                    'tipo',
                    'estado',
                    'total',
                    'pagado',
                    'vencida_en',
                    'emitida_en',
                    t.trx.raw(`to_char(vence_en, 'YYYY-MM-DD') as vence_en`),
                )) as FacturaGrupo[]
        let facturas = await leerGrupo()
        const factura = facturas.find((f) => f.id === input.factura_id)!
        const empresaId = Number(factura.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        if (factura.estado === 'anulada') {
            throw new Conflicto(
                `La factura ${factura.id} ya está anulada`,
                'factura_anulada',
                'Factura anulada',
            )
        }
        // desvío (g) de la fase 4: el castigo cerró su saldo en el libro; anularla lo dejaría colgado
        const castigadas = facturas.filter((f) => f.estado === 'castigada')
        if (castigadas.length > 0) {
            throw new Conflicto(
                `La factura ${factura.id} está castigada (${castigadas.map((f) => `factura ${f.id}`).join(', ')}); se corrige con un ajuste`,
                'factura_castigada',
                'Factura castigada',
            )
        }
        const conNotas = await t.trx
            .from('billing.notas_credito as n')
            .whereIn(
                'n.factura_id',
                facturas.map((f) => f.id),
            )
            .whereNotExists((q) =>
                q.from('billing.notas_credito_anulaciones as x').whereRaw('x.nota_id = n.id'),
            )
            .orderBy('id', 'asc')
            .select('id', 'factura_id')
        if (conNotas.length > 0) {
            throw new Conflicto(
                `La factura ${factura.id} tiene notas de crédito (${conNotas
                    .map((n) => `nota ${n.id} de la factura ${n.factura_id}`)
                    .join(', ')}); acredita el resto con otra nota en lugar de anularla`,
                'factura_con_notas_credito',
                'Factura con notas de crédito',
            )
        }

        // foto para el resumen
        const clienteId = Number(factura.cliente_id)
        const fotoAntes = await fotoFacturas(t.trx, clienteId, empresaId)
        const saldoAntes = await saldoCxc(t.trx, clienteId, empresaId)
        const aFavorAntes = aTexto(await saldoAnticipos(t.trx, clienteId, empresaId))
        const servicioAntes = factura.servicio_id
            ? ((await t.trx
                  .from('core.servicios')
                  .where('id', factura.servicio_id)
                  .select('estado')
                  .first()) as {
                  estado: string
              } | null)
            : null
        const ultimoAsiento = (await t.trx
            .from('ledger.asientos')
            .select(t.trx.raw('coalesce(max(id), 0) as id'))
            .first()) as { id: string | number }

        const motivo = input.motivo.trim()
        const grupoIds = facturas.map((f) => f.id)

        // decisión del líder: el saldo a favor de notas que recibió vuelve a Anticipos (fila de reverso y
        // asiento CxC / Anticipos)
        const revertidas = await revertirAplicacionesDeNotas(
            t,
            facturas.filter((f) => f.estado !== 'anulada'),
            `anulación de la factura ${factura.id}: ${motivo}`,
        )

        // FEL: el DTE de cada documento del grupo (la factura y sus moras con NDEB) y el camino en la SAT
        const anular = facturas.filter((f) => f.estado !== 'anulada')
        const dtes: DteFila[] = []
        for (const f of anular) {
            // bloqueado al leerlo (NOWAIT): la cola FEL no puede pasarlo a `enviando` entre esta lectura
            // y el libro; si la cola lo tiene tomado en este momento, 409
            const dte = await dteVigenteBloqueado(t, f.tipo === 'mora' ? 'nota_debito' : 'factura', f.id)
            if (dte) dtes.push(dte)
        }
        // el worker lo está enviando (sin transacción abierta mientras habla con el certificador):
        // anular ahora dejaría certificada una factura anulada. También tras anular el DTE principal en
        // la SAT (`tras_anular_dte`): una NDEB de mora en `enviando` no se ignora; `fel.anular_dte`
        // falla y se reintenta cuando la NDEB ya tenga respuesta
        const enviando = dtes.find((d) => d.estado === 'enviando')
        if (enviando) throw new DteEnProceso(enviando.id, 'enviando')
        // un DTE en cola que ya se envió alguna vez (p. ej. un error temporal por tiempo agotado) puede
        // estar certificado en la SAT: no se descarta; la cola lo concilia primero con el certificador
        for (const d of dtes.filter((x) => DTE_SIN_CERTIFICAR.includes(x.estado))) {
            if (await huboEnvio(t.trx, d.id, 'certificar')) throw new DteEnProceso(d.id, d.estado)
        }
        const certificados = dtes.filter(
            (d) => d.estado === 'certificado' || d.estado === 'anulacion_pendiente',
        )
        const plazos = await plazosSat(t.trx, factura)
        let camino: CaminoSat = input.tras_anular_dte
            ? 'anulacion_sat'
            : dtes.some((d) => DTE_SIN_CERTIFICAR.includes(d.estado))
              ? 'descartar_dte'
              : 'sin_dte'
        let principal: DteFila | undefined
        if (!input.tras_anular_dte && certificados.length > 0) {
            principal = certificados.find((d) => d.documento_id === factura.id)
            if (!principal || certificados.length > 1) {
                throw new Conflicto(
                    `La factura ${factura.id} tiene recargos de mora certificados como nota de débito: anúlalos primero`,
                    'factura_con_ndeb',
                    'Factura con nota de débito',
                )
            }
            if (principal.estado === 'anulacion_pendiente') {
                throw new Conflicto(
                    `La anulación del DTE de la factura ${factura.id} ya se envió al certificador`,
                    'anulacion_en_proceso',
                    'Anulación en proceso',
                )
            }
            // el plazo corre desde la emisión del documento (decisión del líder; días hábiles en la fase 6)
            const hoy = hoyGuatemala()
            if (plazos.anulable_hasta && hoy > plazos.anulable_hasta) {
                if (plazos.nota_hasta === null || hoy > plazos.nota_hasta) {
                    throw new NotaFueraDePlazo(await this.mesesVentana(t, empresaId))
                }
                if (input.nota_credito !== true) {
                    throw new ReglaNegocio(
                        `El plazo para anular el DTE venció el ${plazos.anulable_hasta}: anula con una nota de crédito por el total (nota_credito: true), hasta el ${plazos.nota_hasta}`,
                        'anulacion_fuera_de_plazo',
                        [
                            {
                                field: 'nota_credito',
                                message: `El plazo de anulación en la SAT venció el ${plazos.anulable_hasta}`,
                                rule: 'anulacion_fuera_de_plazo',
                            },
                        ],
                    )
                }
                camino = 'nota_credito'
            } else {
                camino = 'anulacion_sat'
            }
        }

        // pagos: se resuelven antes de tocar la factura, en la misma transacción
        const resumenPagos: ResumenAnulacion['pagos'] = []
        const aplicados = await pagosAplicadosA(t.trx, grupoIds)
        if (aplicados.length > 0) {
            if (!input.pagos) {
                const porFactura = new Map<number, string>()
                for (const a of aplicados) {
                    porFactura.set(
                        a.factura_id,
                        aTexto(dec(porFactura.get(a.factura_id) ?? '0').plus(a.monto)),
                    )
                }
                throw new Conflicto(
                    `La factura ${factura.id} tiene pagos aplicados (${[...porFactura]
                        .map(([id, monto]) => `factura ${id}: Q${monto}`)
                        .join(', ')}); anula primero el pago o elige qué hacer con él (pagos.modo)`,
                    'factura_con_pagos',
                    'Factura con pagos',
                )
            }
            await this.resolverPagos(t, input, factura, grupoIds, aplicados, motivo, resumenPagos)
        }
        facturas = await leerGrupo()
        const conCobros = facturas.filter((f) => f.estado !== 'anulada' && dec(f.pagado).gt(0))
        if (conCobros.length > 0) {
            // lo que queda no es de pagos (saldos a favor importados): no se mueve aquí
            throw new Conflicto(
                `La factura ${factura.id} tiene saldos a favor importados aplicados (${conCobros
                    .map((f) => `factura ${f.id}: Q${f.pagado}`)
                    .join(', ')}); anula primero el saldo inicial`,
                'factura_con_pagos',
                'Factura con pagos',
            )
        }

        let notaCredito: ResumenAnulacion['sat']['nota_credito'] = null
        let resultadoSat: ResumenAnulacion['sat']['resultado'] = 'anulada'
        if (camino === 'anulacion_sat' && principal) {
            await bloquearDte(t, principal.id)
            await t.trx
                .from('fiscal.dte')
                .where('id', principal.id)
                .update({
                    estado: 'anulacion_pendiente',
                    motivo_anulacion: motivo,
                    proximo_intento: t.trx.knexRawQuery('now()'),
                    intentos: 0,
                    version: t.trx.knexRawQuery('version + 1'),
                    updated_at: t.trx.knexRawQuery('now()'),
                } as Record<string, unknown>)
            await t.registrarCambios(
                { tipo: 'dte', id: principal.id },
                { estado: 'certificado' },
                { estado: 'anulacion_pendiente' },
            )
            resultadoSat = 'esperando_confirmacion'
        } else if (camino === 'nota_credito') {
            // las moras (sin DTE certificado: si no, ya respondió factura_con_ndeb) se anulan; la factura
            // queda acreditada por una NCRE de todo su saldo
            for (const mora of facturas.filter((f) => f.id !== factura.id && f.estado !== 'anulada')) {
                await new AnularFactura().execute(
                    { factura_id: mora.id, motivo: `anulación de la factura ${factura.id}: ${motivo}` },
                    t.ctx,
                    { trx: t.trx },
                )
            }
            const actual = facturas.find((f) => f.id === factura.id)!
            const saldo = pendienteDe(actual)
            const nota = await new EmitirNotaCredito().execute(
                { factura_id: factura.id, monto: aTexto(saldo), motivo: `Anulación: ${motivo}` },
                t.ctx,
                { trx: t.trx },
            )
            notaCredito = { id: Number(nota.id), monto: aTexto(nota.monto) }
            resultadoSat = 'acreditada'
        } else {
            await this.anularEnElLibro(t, factura, facturas, dtes, motivo)
        }
        t.fijarEntidad('factura', factura.id)

        // el saldo a favor que volvió a Anticipos se aplica a la otra deuda del cliente (nunca a estas)
        if (revertidas.size > 0 || resumenPagos.length > 0) {
            await aplicarAnticipos(t, clienteId, empresaId, grupoIds)
        }
        let servicio: ResumenAnulacion['servicio'] = null
        if (factura.servicio_id) {
            await new EvaluarEstadoServicio().execute({ servicio_id: factura.servicio_id }, t.ctx, {
                trx: t.trx,
            })
            const despues = (await t.trx
                .from('core.servicios')
                .where('id', factura.servicio_id)
                .select('estado')
                .firstOrFail()) as { estado: string }
            servicio = {
                servicio_id: Number(factura.servicio_id),
                de: servicioAntes?.estado ?? despues.estado,
                a: despues.estado,
                cambiado: (servicioAntes?.estado ?? despues.estado) !== despues.estado,
            }
        }

        const fotoDespues = await fotoFacturas(t.trx, clienteId, empresaId)
        const cambios: ResumenAnulacion['facturas'] = []
        for (const [id, despues] of fotoDespues) {
            const antes = fotoAntes.get(id)
            if (!antes || antes.estado !== despues.estado || antes.saldo !== despues.saldo) {
                cambios.push({
                    factura_id: id,
                    estado_antes: antes?.estado ?? despues.estado,
                    estado_despues: despues.estado,
                    saldo_antes: antes?.saldo ?? despues.saldo,
                    saldo_despues: despues.saldo,
                })
            }
        }
        cambios.sort((a, b) => a.factura_id - b.factura_id)
        const asientos = (await t.trx
            .from('ledger.asientos')
            .where('id', '>', Number(ultimoAsiento.id))
            .where('empresa_id', empresaId)
            .orderBy('id', 'asc')
            .select('id', 'origen_tipo', 'descripcion')) as Array<{
            id: number
            origen_tipo: string
            descripcion: string
        }>

        const fila = (await t.trx
            .from('billing.facturas as f')
            .where('f.id', factura.id)
            .select(...columnasFactura(t.trx))
            .firstOrFail()) as FacturaFila
        return {
            ...fila,
            anulacion: {
                factura_id: factura.id,
                motivo,
                pagos: resumenPagos,
                facturas: cambios,
                sat: {
                    camino,
                    resultado: resultadoSat,
                    dte_id: principal?.id ?? dtes[0]?.id ?? null,
                    anulable_hasta: plazos.anulable_hasta,
                    nota_hasta: plazos.nota_hasta,
                    nota_credito: notaCredito,
                },
                servicio,
                cliente: {
                    cliente_id: clienteId,
                    saldo_antes: saldoAntes,
                    saldo_despues: await saldoCxc(t.trx, clienteId, empresaId),
                    saldo_a_favor_antes: aFavorAntes,
                    saldo_a_favor_despues: aTexto(await saldoAnticipos(t.trx, clienteId, empresaId)),
                },
                asientos: asientos.map((a) => ({ ...a, id: Number(a.id) })),
            },
        }
    }

    private async mesesVentana(t: Transaccion, empresaId: number): Promise<number> {
        return Number(
            await valorParametro<number>(empresaId, 'nota_ventana_meses', hoyGuatemala(), t.trx).catch(
                () => 0,
            ),
        )
    }

    /** Resuelve los pagos aplicados al grupo según `pagos.modo` (llena `resumen`). */
    private async resolverPagos(
        t: Transaccion,
        input: EntradaAnularFactura,
        factura: FacturaGrupo,
        grupoIds: number[],
        aplicados: Awaited<ReturnType<typeof pagosAplicadosA>>,
        motivo: string,
        resumen: ResumenAnulacion['pagos'],
    ): Promise<void> {
        const modo = input.pagos!.modo
        const porPago = new Map<number, typeof aplicados>()
        for (const a of aplicados) porPago.set(a.pago_id, [...(porPago.get(a.pago_id) ?? []), a])
        const motivoPago = `anulación de la factura ${factura.id}: ${motivo}`

        if (modo === 'anular_pago') {
            for (const [pagoId, filas] of porPago) {
                await new AnularPago().execute(
                    { pago_id: pagoId, motivo: motivoPago, excluir_facturas: grupoIds },
                    t.ctx,
                    { trx: t.trx },
                )
                resumen.push({
                    pago_id: pagoId,
                    metodo: filas[0]!.metodo,
                    monto_pago: filas[0]!.pago_monto,
                    aplicado: aTexto(filas.reduce((s, f) => s.plus(f.monto), dec('0'))),
                    modo,
                    a_factura: null,
                    a_saldo_a_favor: '0.00',
                    pago_anulado: true,
                })
            }
            return
        }

        const destinoId = modo === 'otra_factura' ? (input.pagos!.factura_destino_id ?? null) : null
        if (modo === 'otra_factura') {
            if (!destinoId) {
                throw new ReglaNegocio(
                    'Falta la factura a la que pasa el pago',
                    'factura_destino_requerida',
                    [
                        {
                            field: 'pagos.factura_destino_id',
                            message: 'Elige la factura a la que pasa el pago',
                            rule: 'required',
                        },
                    ],
                )
            }
            if (grupoIds.includes(destinoId)) {
                throw new ReglaNegocio(
                    'La factura destino es la misma que se anula (o una de sus moras)',
                    'factura_destino_invalida',
                    [
                        {
                            field: 'pagos.factura_destino_id',
                            message: 'Elige otra factura',
                            rule: 'factura_destino_invalida',
                        },
                    ],
                )
            }
        }
        for (const [pagoId, filas] of porPago) {
            let aFactura = dec('0')
            let aFavor = dec('0')
            for (const fila of filas) {
                let restante = dec(fila.monto)
                if (destinoId) {
                    const destino = (await t.trx
                        .from('billing.facturas')
                        .where('id', destinoId)
                        .select('total', 'pagado', 'estado')
                        .first()) as { total: string; pagado: string; estado: string } | null
                    const saldoDestino =
                        destino && ['emitida', 'parcial', 'vencida'].includes(destino.estado)
                            ? pendienteDe(destino)
                            : dec('0')
                    // sin saldo en la destino, reasignarAplicacion responde la razón exacta
                    const mover = saldoDestino.gt(0) && saldoDestino.lt(restante) ? saldoDestino : restante
                    await reasignarAplicacion(t, {
                        pago_id: pagoId,
                        factura_id: fila.factura_id,
                        monto: mover,
                        destino: 'factura',
                        factura_destino_id: destinoId,
                        motivo: motivoPago,
                        origen: 'anulacion_factura',
                        anulacion_factura_id: factura.id,
                    })
                    aFactura = aFactura.plus(mover)
                    restante = restante.minus(mover)
                }
                if (restante.gt(0)) {
                    await reasignarAplicacion(t, {
                        pago_id: pagoId,
                        factura_id: fila.factura_id,
                        monto: restante,
                        destino: 'saldo_a_favor',
                        motivo: motivoPago,
                        origen: 'anulacion_factura',
                        anulacion_factura_id: factura.id,
                    })
                    aFavor = aFavor.plus(restante)
                }
            }
            resumen.push({
                pago_id: pagoId,
                metodo: filas[0]!.metodo,
                monto_pago: filas[0]!.pago_monto,
                aplicado: aTexto(filas.reduce((s, f) => s.plus(f.monto), dec('0'))),
                modo,
                a_factura:
                    destinoId && aFactura.gt(0) ? { factura_id: destinoId, monto: aTexto(aFactura) } : null,
                a_saldo_a_favor: aTexto(aFavor),
                pago_anulado: false,
            })
        }
    }

    /** Anulación directa (sin DTE certificado, o tras la confirmación del certificador). */
    private async anularEnElLibro(
        t: Transaccion,
        factura: FacturaGrupo,
        facturas: FacturaGrupo[],
        dtes: DteFila[],
        motivo: string,
    ): Promise<void> {
        const anular = facturas.filter((f) => f.estado !== 'anulada')
        // DTE que aún no se enviaron: se descartan sin enviar
        for (const dte of dtes.filter((d) => DTE_SIN_CERTIFICAR.includes(d.estado))) {
            await bloquearDte(t, dte.id)
            // solo si sigue sin enviarse: con otro estado (la cola lo tomó) no se descarta
            const descartados = await t.trx
                .from('fiscal.dte')
                .where('id', dte.id)
                .whereIn('estado', DTE_SIN_CERTIFICAR)
                .update({
                    estado: 'rechazado',
                    ultimo_error: ERROR_DOCUMENTO_ANULADO,
                    definitivo: true,
                    proximo_intento: null,
                    version: t.trx.knexRawQuery('version + 1'),
                    updated_at: t.trx.knexRawQuery('now()'),
                } as Record<string, unknown>)
            if (Number(Array.isArray(descartados) ? descartados[0] : descartados) === 0) {
                throw new DteEnProceso(dte.id)
            }
            await t.emit('dte.rechazado', {
                dte_id: dte.id,
                empresa_id: dte.empresa_id,
                documento_tipo: dte.documento_tipo,
                documento_id: dte.documento_id,
                error: `${ERROR_DOCUMENTO_ANULADO}: la factura se anuló antes de certificarse`,
                definitivo: true,
            })
        }
        const reclasificaciones = (await t.trx
            .from('ledger.asientos as a')
            .where('a.origen_tipo', 'reclasificacion')
            .whereIn(
                'a.origen_id',
                dtes.map((d) => d.id),
            )
            .whereNull('a.reversa_de')
            .whereNotExists((q) => q.from('ledger.asientos as r').whereRaw('r.reversa_de = a.id'))
            .orderBy('a.id', 'asc')
            .select('a.id')) as Array<{ id: number }>
        for (const asiento of reclasificaciones) {
            await new RevertirAsiento().execute(
                {
                    asiento_id: asiento.id,
                    motivo: `anulación del DTE de la factura ${factura.id}: ${motivo}`,
                    por_anulacion: true,
                },
                t.ctx,
                { trx: t.trx },
            )
        }
        for (const f of anular) await exigirAnulableImportada(t, f.id, Number(f.empresa_id))
        for (const f of anular) {
            const asientos = (await t.trx
                .from('ledger.asientos as a')
                .where('a.origen_tipo', f.tipo === 'mora' ? 'mora' : 'factura')
                .where('a.origen_id', f.id)
                .whereNull('a.reversa_de')
                .whereNotExists((q) => q.from('ledger.asientos as r').whereRaw('r.reversa_de = a.id'))
                .orderBy('a.id', 'asc')
                .select('a.id')) as Array<{ id: number }>
            for (const asiento of asientos) {
                await new RevertirAsiento().execute(
                    {
                        asiento_id: asiento.id,
                        motivo: `anulación de la factura ${f.id}: ${motivo}`,
                        por_anulacion: true,
                    },
                    t.ctx,
                    { trx: t.trx },
                )
            }
            // inventario (fase C): lo vendido en la factura vuelve a su bodega al mismo costo
            await revertirVentasDeFactura(t, f.id, motivo)
            await t.trx
                .from('billing.facturas')
                .where('id', f.id)
                .update({
                    estado: 'anulada',
                    anulada_en: t.trx.knexRawQuery('now()'),
                    anulada_por: usuarioDelActor(t.ctx.actor),
                    motivo_anulacion:
                        f.id === factura.id ? motivo : `anulación de la factura ${factura.id}: ${motivo}`,
                    version: t.trx.knexRawQuery('version + 1'),
                    updated_at: t.trx.knexRawQuery('now()'),
                } as Record<string, unknown>)
            await t.registrarCambios(
                { tipo: 'factura', id: f.id },
                { estado: f.estado },
                { estado: 'anulada' },
            )
            if (f.estado === 'por_certificar') continue
            await t.emit('factura.anulada', {
                factura_id: f.id,
                empresa_id: Number(f.empresa_id),
                servicio_id: f.servicio_id,
                cliente_id: f.cliente_id,
                total: f.total,
                vence: f.vence_en,
                ...(await extrasIrisFactura(t.trx, f.id)),
            })
        }
    }
}
