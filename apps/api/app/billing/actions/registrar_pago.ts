import { extrasIrisPago } from '#billing/iris_eventos'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Problema, ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { exigirAccesoEmpresa, EmpresaRequerida, tieneAccesoEmpresa } from '#shared/empresa_activa'
import type { MetodoPago } from '#shared/eventos'
import { permite, type Alcance } from '#core/acl'
import { unicaEmpresaActiva } from '#core/empresas'
import { CERO, aTexto, dec, tieneCentavosExactos, type Dec } from '#ledger/dinero'
import { CUENTAS } from '#ledger/plan_cuentas'
import RegistrarAsiento, { type LineaAsiento } from '#ledger/actions/registrar_asiento'
import {
    aplicarAFacturas,
    aplicarAnticipos,
    bloquearClientes,
    clientesDelPago,
    duenosDeFacturas,
    facturasPendientes,
    serviciosDe,
    type Aplicacion,
    type FacturaPendiente,
} from '#billing/cobros'
import { pendienteDe } from '#billing/facturas'
import {
    alcanceParaElegir,
    decidirCertificacion,
    type DecisionCertificacion,
    type MotivoNoCertificar,
} from '#billing/certificacion_caja'
import { cajaPrincipalId, verPago, type PagoVista } from '#billing/pagos'
import { cajaDelCajero, cajaVisiblePara } from '#ledger/cajas'
import { emitirRecibo, exigirSinPagoMixto, sacarDeLaSat, sqlNoFiscalVigente } from '#billing/recibos'
import EvaluarEstadoServicio, { type ResultadoEvaluarEstado } from '#billing/actions/evaluar_estado_servicio'
import {
    ComprobanteNoPermitidoMetodo,
    METODOS_CON_COMPROBANTE,
    bloquearPago,
    ligarAdjunto,
} from '#billing/pagos_comprobantes'
import { exigirReferenciaLibre, validarDatosBancarios, type DatosBancarios } from '#billing/datos_bancarios'
import { resumenEmpresas } from '#billing/empresa'
import { proveedorParaPago } from '#ledger/cobros_liquidar'
import { guardarRecuperacion, movimientosRecuperacion, repartirRecuperacion } from '#ledger/cartera'
import { hoyGuatemala } from '#ledger/fechas'
import {
    exigirDocumentoDeRetencionIva,
    insertarConstanciasRecibidas,
    insertarPorRecibir,
    leerRetencionesRecibidas,
    validarRetencionesPorRecibir,
    validarRetencionesRecibidas,
    type ConstanciaRecibida,
    type PedidoConstancia,
    type PedidoPorRecibir,
} from '#ledger/retenciones'

export { DATOS_POR_METODO } from '#billing/datos_bancarios'

/**
 * `pagos.registrar` (`POST /pagos`, cobro rápido del panel): registra un cobro y lo aplica.
 *
 * - `Idempotency-Key` lo resuelve el middleware de la ruta (misma clave → misma respuesta). Además
 *   la `referencia` (boleta, transacción) es única por empresa y método: repetirla responde 409.
 * - Aplica a las facturas pendientes del cliente: primero las `facturas` pedidas (en ese orden),
 *   luego la más antigua (vencimiento, periodo, id). El excedente queda en Anticipos (de la
 *   empresa) y se aplica solo a las facturas que se emitan después.
 * - **Multiempresa** (`contratos/multiempresa.md`): un pago es de UNA empresa y solo aplica a
 *   facturas de esa empresa.
 *   - Efectivo (`caja`) que cubre facturas de varias empresas: se divide en un pago por empresa
 *     agrupados por un cobro (`billing.cobros`, `cobro_id`), en la misma transacción. Cada pago va
 *     a la caja abierta del cajero en su empresa (422 `caja_no_abierta` con la empresa si no
 *     tiene) y lleva su asiento en el libro de su empresa.
 *   - Métodos bancarios: la cuenta de destino es de una empresa; facturas pedidas de otra → 422
 *     `cuenta_de_otra_empresa`. Pasarela, agente y débito: una sola empresa (422
 *     `pago_de_varias_empresas` si las facturas pedidas son de varias).
 *   - Solo facturas de empresas del alcance del actor (403 `empresa_no_permitida` si se pide una
 *     ajena; las ajenas nunca se toman solas).
 * - Asiento por pago: `Caja (o Bancos) / CxC (aplicado) + Anticipos (excedente)`. `caja` sin
 *   `caja_id` va a la caja del turno abierto del cajero en esa empresa (`cajaDelCajero`) o, en un
 *   cobro de una sola empresa, a su caja principal. Los métodos bancarios (`deposito`,
 *   `transferencia`, `ach`, `remesa`) exigen sus datos (`DATOS_POR_METODO`, 422 por campo) y van a
 *   la subcuenta de la cuenta bancaria de destino; pasarela, agente y débito, al banco principal o,
 *   con un proveedor de cobro configurado (`ledger.proveedores_cobro`, desde su fecha de corte), a
 *   su `1.1.10.NN Cobros por liquidar` por el bruto, sin comisión: la comisión la trae la
 *   liquidación (`cobros.liquidar`, contrato de localización fiscal §10.3).
 * - **Retenciones recibidas** (contrato de localización fiscal §3.5, fase 5): `retenciones[]` son
 *   las constancias de IVA o ISR que el cliente (agente de retención o el Estado) entrega con el
 *   pago. `monto` es lo que entra a caja o banco; el pago aplica `monto + Σ constancias` a la deuda
 *   (`billing.pagos.monto`, con la parte retenida en `retenido`) y su asiento lleva `1.1.05 IVA
 *   retenido por clientes` o `1.1.06 ISR retenido por clientes` en el debe por cada constancia, con
 *   su etiqueta (`+RET_IVA_REC`, `+RET_ISR_REC`). Un pago con constancias es de una sola empresa
 *   (422 `retencion_en_cobro_repartido`); con proveedor de cobro (H61) el puente 1.1.10.NN recibe
 *   `monto − retenido` y la liquidación lo cuenta así; número de constancia repetido entre pagos vigentes: 409
 *   `constancia_duplicada`. Una constancia de IVA en un pago que recupera (total o parcialmente)
 *   un aviso castigado sin DTE: 422 `retencion_sin_documento_fiscal` (H19; no hay DTE que la
 *   respalde).
 * - **Retenciones sin constancia** (B10, decisión N6 del PM): `retenciones_por_recibir[]` (impuesto y
 *   monto, sin número). La factura queda pagada completa; la retención va a 1.1.05 o 1.1.06 **sin**
 *   etiqueta de cuadrícula y queda en `ledger.constancias_por_recibir` (evento `constancia.por_recibir`).
 *   Al llegar la constancia, `constancias.marcar_recibida` pasa la etiqueta al mes en que llegó.
 * - **Certificación al cobrar** (`contratos/certificacion-en-caja.md`): cada pago guarda su decisión en
 *   `billing.pagos_certificacion` (`automatica`, `solicitada` u `omitida`, con la caja y el motivo) y la
 *   lleva en `pago.registrado.certificacion`. Con `omitida` y FEL opcional, la factura cubierta no entra
 *   sola a la cola FEL: queda en «Por certificar» hasta `facturas.certificar` o `POST /fel/lotes`.
 *   Cada omisión queda en la auditoría de la acción (`entrada.auditoria.certificacion`: pago, caja,
 *   motivo; el actor es quien cobró).
 * - Evento `pago.registrado` por pago (con `empresa_id` y `cobro_id`) y, **en la misma
 *   transacción**, `evaluarEstadoServicio` de cada servicio cuyas facturas tocó: la reactivación
 *   sale con el pago (evento `servicio.estado_cambiado`), sin esperar al cron.
 */

export interface EntradaRegistrarPago {
    cliente_id: number
    metodo: MetodoPago
    monto: string
    /**
     * solo efectivo (`caja`): lo que entregó el cliente (≥ monto). El vuelto se guarda en el cobro
     * para el recibo y la auditoría; a la caja entra `monto` y el vuelto no tiene asiento.
     */
    recibido?: string | null
    referencia?: string | null
    caja_id?: number | null
    /** cuenta bancaria propia de destino (deposito, transferencia, ach, remesa) */
    cuenta_bancaria_id?: number | null
    /** banco de origen del catálogo (transferencia, ach) */
    banco_origen_id?: number | null
    nota?: string | null
    facturas?: number[]
    /** solo `pasarela`: comisión que retuvo el proveedor (va a Comisiones de pasarelas) */
    comision?: string | null
    /** solo `pasarela`: nombre del proveedor */
    pasarela?: string | null
    /**
     * empresa del pago: aplica solo a facturas de esa empresa (sin dividir). Sin ella se deduce
     * de la cuenta bancaria, de las facturas pedidas o de la deuda del cliente.
     */
    empresa_id?: number | null
    /** constancias de retención que entrega el cliente (fase 5): se suman al monto que se aplica */
    retenciones?: PedidoConstancia[] | null
    /**
     * B10 (N6 del PM): retenciones que el cliente hizo sin entregar todavía la constancia. Se suman al
     * monto que se aplica como `retenciones`; van a 1.1.05 o 1.1.06 sin etiqueta (fuera de la
     * declaración) y quedan en «Constancias por recibir» hasta `constancias.marcar_recibida`.
     */
    retenciones_por_recibir?: PedidoPorRecibir[] | null
    /** interno (ruta): alcance ACL del cajero para elegir y validar la caja de cada empresa */
    alcance?: Alcance
    /**
     * interno (webhook): pago de reemplazo tras un reembolso parcial de la pasarela (H65). La
     * comisión original se conserva aunque supere lo que queda; el banco recibe entonces un neto
     * negativo (la pasarela lo descuenta de la liquidación). No llega desde la API.
     */
    reemplazo_de_reembolso?: boolean
    /**
     * interno (`AprobarComprobante`): el pago nace de un comprobante que llegó por Iris (contrato
     * Iris 0.6.0 §7.2). Solo viaja en `pago.registrado` (`origen: 'iris'`) para que notify no
     * avise al pagador; no cambia el pago, su asiento ni la aplicación. No llega desde la API.
     */
    origen?: 'iris'
    /**
     * Comprobante (foto o PDF) subido antes con `POST /pagos/adjuntos` (diseño «Adjuntar comprobante al
     * cobrar», 16 dic 2026). Opcional; solo con transferencia, ach, deposito, agente y remesa (422
     * `comprobante_no_permitido_metodo`). Queda con origen `cobro`.
     */
    comprobante_adjunto_id?: number | null
    /**
     * Certificación al cobrar (`contratos/certificacion-en-caja.md` §2): solo cuenta en una caja
     * `elige_operador` de una empresa con FEL `opcional` y con `pagos.elegir_certificacion`; si no, se
     * ignora y manda la caja. La caja es la del efectivo o, con otro método, `caja_id` si se envía.
     */
    certificar?: boolean | null
    /** motivo opcional al no certificar (lista fija); solo queda si el operador omitió */
    motivo_no_certificar?: MotivoNoCertificar | null
}

export type ServicioCobrado = Pick<
    ResultadoEvaluarEstado,
    'servicio_id' | 'estado' | 'de' | 'cambiado' | 'motivo'
>

export interface ResultadoRegistrarPago extends PagoVista {
    /** cómo quedó cada servicio afectado (para el recibo y la pantalla de cobro) */
    servicios: ServicioCobrado[]
    /**
     * todos los pagos del cobro, uno por empresa (la raíz es el primero). Con una sola empresa,
     * un solo elemento igual a la raíz.
     */
    pagos: PagoVista[]
}

/** Lo que le toca a una empresa en el cobro. */
interface PlanEmpresa {
    empresaId: number
    monto: Dec
    facturas: FacturaPendiente[]
}

export class CajaNoAbierta extends Problema {
    constructor(empresaId: number, nombre: string | null) {
        const empresa = nombre ? `${nombre} (empresa ${empresaId})` : `la empresa ${empresaId}`
        super(422, 'caja_no_abierta', 'Caja no abierta', `No tienes una caja abierta en ${empresa}`, [
            {
                field: 'empresa_id',
                message: `Abre una caja de ${empresa} para cobrar sus facturas en efectivo`,
                rule: String(empresaId),
            },
        ])
    }
}

/**
 * Efectivo recibido y vuelto (pedido de A4). Solo con `metodo = caja`; `recibido` < monto es 422 en el
 * campo (`recibido_insuficiente`). El vuelto es lo que el cajero devuelve del billete del cliente:
 * nunca entra a la caja, así que no tiene asiento; se guarda en `billing.cobros` para el recibo.
 */
export function calcularVuelto(
    input: Pick<EntradaRegistrarPago, 'metodo' | 'recibido'>,
    efectivo: Dec,
): { recibido: Dec; vuelto: Dec } | null {
    if (input.recibido === undefined || input.recibido === null) return null
    if (input.metodo !== 'caja') {
        throw new Problema(
            422,
            'recibido_no_aplica',
            'Datos inválidos',
            'El efectivo recibido solo aplica a cobros en efectivo',
            [
                {
                    field: 'recibido',
                    message: 'El efectivo recibido solo aplica a cobros en efectivo (caja)',
                    rule: 'recibido_no_aplica',
                },
            ],
        )
    }
    const recibido = dec(input.recibido)
    if (!tieneCentavosExactos(recibido) || recibido.lte(0)) {
        throw new ValidacionFallida([
            {
                field: 'recibido',
                message: 'El efectivo recibido debe ser mayor que 0 con hasta 2 decimales',
                rule: 'monto',
            },
        ])
    }
    if (recibido.lt(efectivo)) {
        const falta = efectivo.minus(recibido)
        throw new Problema(
            422,
            'recibido_insuficiente',
            'El efectivo no alcanza',
            `El cliente entregó Q ${aTexto(recibido)} y el cobro es de Q ${aTexto(efectivo)}: faltan Q ${aTexto(falta)}`,
            [
                {
                    field: 'recibido',
                    message: `El efectivo recibido no alcanza: faltan Q ${aTexto(falta)}`,
                    rule: 'recibido_insuficiente',
                },
            ],
        )
    }
    return { recibido, vuelto: recibido.minus(efectivo) }
}

export default class RegistrarPago extends DomainAction<EntradaRegistrarPago, ResultadoRegistrarPago> {
    readonly nombre = 'pagos.registrar'

    protected async handle(input: EntradaRegistrarPago, t: Transaccion): Promise<ResultadoRegistrarPago> {
        if (
            input.comprobante_adjunto_id &&
            !(METODOS_CON_COMPROBANTE as readonly string[]).includes(input.metodo)
        ) {
            throw new ComprobanteNoPermitidoMetodo(input.metodo)
        }
        const efectivo = dec(input.monto)
        if (efectivo.lte(0) || !tieneCentavosExactos(efectivo)) {
            throw new ValidacionFallida([
                {
                    field: 'monto',
                    message: 'El monto debe ser mayor que 0 con hasta 2 decimales',
                    rule: 'monto',
                },
            ])
        }
        const vuelto = calcularVuelto(input, efectivo)
        const cliente = await t.trx.from('core.clientes').where('id', input.cliente_id).select('id').first()
        if (!cliente) {
            throw new ValidacionFallida([
                { field: 'cliente_id', message: `El cliente ${input.cliente_id} no existe`, rule: 'exists' },
            ])
        }
        // pago de terceros: se bloquean el pagador y los dueños de las facturas pedidas
        await bloquearClientes(t.trx, [
            input.cliente_id,
            ...(await duenosDeFacturas(t.trx, input.facturas ?? [])),
        ])

        // fase 5: las constancias se suman a lo que entra para aplicar a la deuda
        const constancias = leerRetencionesRecibidas(input.retenciones ?? [])
        // B10: las retenciones sin constancia también se aplican a la deuda
        const pedidasPorRecibir = input.retenciones_por_recibir ?? []
        const porRecibirTotal = pedidasPorRecibir.reduce((s, r) => {
            const valor = dec(r.monto)
            return valor.gt(0) ? s.plus(valor) : s
        }, CERO)
        const monto = efectivo.plus(constancias.total).plus(porRecibirTotal)
        const comision = dec(input.comision ?? '0')
        if (
            comision.isNegative() ||
            !tieneCentavosExactos(comision) ||
            (comision.gt(0) && comision.gte(efectivo) && !input.reemplazo_de_reembolso)
        ) {
            throw new ValidacionFallida([
                {
                    field: 'comision',
                    message: 'Comisión inválida (≥ 0, 2 decimales, menor que el monto)',
                    rule: 'comision',
                },
            ])
        }
        if (input.metodo !== 'pasarela' && (comision.gt(0) || input.pasarela)) {
            throw new ValidacionFallida([
                {
                    field: 'comision',
                    message: 'La comisión solo aplica a pagos por pasarela',
                    rule: 'no_aplica',
                },
            ])
        }

        const referencia = input.referencia?.trim() || null
        const bancario = await validarDatosBancarios(t.trx, {
            metodo: input.metodo,
            referencia,
            cuenta_bancaria_id: input.cuenta_bancaria_id,
            banco_origen_id: input.banco_origen_id,
        })

        const preferidas = input.facturas ?? []
        const empresasPedidas = await this.empresasDeFacturas(t, preferidas)
        const fija = await this.empresaFija(t, input, bancario, empresasPedidas)
        // la referencia repetida es 409 antes que cualquier otra validación de las facturas
        if (fija !== null) {
            await exigirReferenciaLibre(t.trx, input.metodo, referencia, bancario.cuentaBancariaId, fija)
        }

        // Anticipos previos primero: no puede quedar saldo a favor mientras haya deuda.
        const candidatas =
            fija !== null ? [fija] : await this.empresasConDeuda(t, input.cliente_id, preferidas)
        const previas: Aplicacion[] = []
        for (const empresaId of candidatas) {
            previas.push(...(await aplicarAnticipos(t, input.cliente_id, empresaId)))
        }

        const plan = await this.planear(t, input, monto, fija, preferidas)
        let recibidas: ConstanciaRecibida[] = []
        if (constancias.pedidos.length > 0 || pedidasPorRecibir.length > 0) {
            if (plan.length > 1) {
                throw new ReglaNegocio(
                    `El cobro se reparte entre las empresas ${plan.map((p) => p.empresaId).join(', ')}: un pago con constancias de retención es de una sola empresa (indica empresa_id o facturas)`,
                    'retencion_en_cobro_repartido',
                )
            }
            recibidas = await validarRetencionesRecibidas(t.trx, plan[0]!.empresaId, constancias.pedidos)
            const porRecibir = await validarRetencionesPorRecibir(
                t.trx,
                plan[0]!.empresaId,
                pedidasPorRecibir,
            )
            const repetida = porRecibir.findIndex((p) => recibidas.some((r) => r.impuesto === p.impuesto))
            if (repetida >= 0) {
                throw new ValidacionFallida([
                    {
                        field: `retenciones_por_recibir.${repetida}.codigo`,
                        message: `La retención de ${porRecibir[repetida]!.impuesto.toUpperCase()} ya viene con su constancia`,
                        rule: 'repetido',
                    },
                ])
            }
            recibidas = [...recibidas, ...porRecibir]
        }
        const cajas = await this.cajasDelCobro(t, input, plan)

        const cobroId = await this.registrarCobro(t, input, monto, vuelto)
        const registrados: number[] = []
        const aplicadas: Aplicacion[] = []
        const alcanceElegir = await alcanceParaElegir(t.ctx)
        const decisiones: Array<DecisionCertificacion & { pago_id: number }> = []
        for (const parte of plan) {
            const { pagoId, aplicaciones } = await this.registrarParte(t, input, {
                parte,
                cobroId,
                referencia,
                comision: plan.length === 1 ? comision : CERO,
                bancario,
                caja: cajas.get(parte.empresaId) ?? null,
                constancias: recibidas,
                alcanceElegir,
                decisiones,
            })
            registrados.push(pagoId)
            aplicadas.push(...aplicaciones)
        }
        // decisión del PM (16 dic 2026): cada omisión queda en la bitácora con la caja y quién cobró
        const anotadas = decisiones.filter((d) => d.aplica)
        if (anotadas.length > 0) {
            t.anotarAuditoria({
                certificacion: anotadas.map((d) => ({
                    pago_id: d.pago_id,
                    caja_id: d.caja_id,
                    certificacion: d.certificacion,
                    motivo: d.motivo,
                    eligio_operador: d.eligio_operador,
                })),
            })
        }
        t.fijarEntidad('pago', registrados[0]!)
        t.fijarEmpresa(plan[0]!.empresaId)
        if (input.comprobante_adjunto_id) {
            // los métodos con comprobante son de una sola empresa: un solo pago en el cobro
            const pago = await bloquearPago(t.trx, registrados[0]!)
            const { id, adjunto } = await ligarAdjunto(t.trx, t.ctx, {
                pago,
                adjunto_id: input.comprobante_adjunto_id,
                campo: 'comprobante_adjunto_id',
                origen: 'cobro',
            })
            t.anotarAuditoria({
                comprobante: {
                    id,
                    origen: 'cobro',
                    tipo: adjunto.tipo,
                    tamano: adjunto.tamano,
                    sha256: adjunto.sha256,
                },
            })
        }

        const servicios: ServicioCobrado[] = []
        for (const servicioId of serviciosDe([...previas, ...aplicadas])) {
            const r = await new EvaluarEstadoServicio().execute(
                { servicio_id: servicioId, ...(input.origen === 'iris' ? { origen: 'iris' as const } : {}) },
                t.ctx,
                {
                    trx: t.trx,
                },
            )
            servicios.push({
                servicio_id: r.servicio_id,
                estado: r.estado,
                de: r.de,
                cambiado: r.cambiado,
                motivo: r.motivo,
            })
        }

        const pagos = await Promise.all(registrados.map((id) => verPago(id, t.trx)))
        return { ...pagos[0]!, servicios, pagos }
    }

    /** Empresa de cada factura pedida (403 si alguna está fuera del alcance del actor). */
    private async empresasDeFacturas(t: Transaccion, ids: number[]): Promise<Map<number, number>> {
        if (ids.length === 0) return new Map()
        const filas = (await t.trx
            .from('billing.facturas')
            .whereIn('id', ids)
            .select('id', 'empresa_id')) as Array<{ id: number; empresa_id: number }>
        const mapa = new Map(filas.map((f) => [Number(f.id), Number(f.empresa_id)]))
        for (const empresaId of new Set(mapa.values())) exigirAccesoEmpresa(t.ctx, empresaId)
        return mapa
    }

    /**
     * Empresa única del pago, o null si un cobro en efectivo puede repartirse entre empresas.
     */
    private async empresaFija(
        t: Transaccion,
        input: EntradaRegistrarPago,
        bancario: DatosBancarios,
        pedidas: Map<number, number>,
    ): Promise<number | null> {
        const distintas = [...new Set(pedidas.values())]
        let fija: number | null = input.empresa_id ?? bancario.empresaCuenta
        if (fija !== null) {
            const ajena = [...pedidas].find(([, empresaId]) => empresaId !== fija)
            if (ajena) {
                const codigo =
                    bancario.empresaCuenta !== null ? 'cuenta_de_otra_empresa' : 'factura_de_otra_empresa'
                throw new Problema(
                    422,
                    codigo,
                    'Empresa distinta',
                    bancario.empresaCuenta !== null
                        ? `La cuenta bancaria ${bancario.cuentaBancariaId} es de la empresa ${fija} y la factura ${ajena[0]} es de la empresa ${ajena[1]}: no se cruzan dineros entre NIT`
                        : `La factura ${ajena[0]} es de la empresa ${ajena[1]}, no de la ${fija}`,
                    [
                        {
                            field: `facturas.${input.facturas!.indexOf(ajena[0])}`,
                            message: `La factura ${ajena[0]} es de otra empresa`,
                            rule: codigo,
                        },
                    ],
                )
            }
            exigirAccesoEmpresa(t.ctx, fija)
            return fija
        }
        if (input.metodo === 'caja') return null
        // pasarela, agente, débito: el dinero llega a un solo NIT
        if (distintas.length > 1) {
            throw new ReglaNegocio(
                `Las facturas pedidas son de varias empresas (${distintas.join(', ')}): un pago por ${input.metodo} es de una sola empresa`,
                'pago_de_varias_empresas',
            )
        }
        fija = distintas[0] ?? null
        if (fija === null) {
            const conDeuda = await this.empresasConDeuda(t, input.cliente_id, [])
            if (t.ctx.empresaId && tieneAccesoEmpresa(t.ctx, t.ctx.empresaId)) fija = t.ctx.empresaId
            else if (conDeuda.length === 1) fija = conDeuda[0]!
            else fija = await this.empresaDelCliente(t, input.cliente_id)
        }
        if (fija === null) throw new EmpresaRequerida()
        exigirAccesoEmpresa(t.ctx, fija)
        return fija
    }

    /** Empresas (del alcance del actor) con facturas pendientes del cliente o pedidas. */
    private async empresasConDeuda(
        t: Transaccion,
        clienteId: number,
        preferidas: number[],
    ): Promise<number[]> {
        const filas = (await t.trx
            .from('billing.facturas')
            .where((q) => {
                q.where('cliente_id', clienteId)
                if (preferidas.length > 0) q.orWhereIn('id', preferidas)
            })
            .whereIn('estado', ['emitida', 'parcial', 'vencida'])
            .distinct('empresa_id')) as Array<{ empresa_id: number }>
        return filas
            .map((f) => Number(f.empresa_id))
            .filter((id) => tieneAccesoEmpresa(t.ctx, id))
            .sort((a, b) => a - b)
    }

    /** Sin deuda: la empresa activa, la única de los servicios del cliente o la única activa. */
    private async empresaDelCliente(t: Transaccion, clienteId: number): Promise<number | null> {
        if (t.ctx.empresaId) return t.ctx.empresaId
        const filas = (await t.trx
            .from('core.servicios')
            .where('cliente_id', clienteId)
            .distinct('empresa_id')) as Array<{ empresa_id: number }>
        const propias = filas.map((f) => Number(f.empresa_id)).filter((id) => tieneAccesoEmpresa(t.ctx, id))
        if (propias.length === 1) return propias[0]!
        const unica = await unicaEmpresaActiva(t.trx)
        return unica !== null && tieneAccesoEmpresa(t.ctx, unica) ? unica : null
    }

    /**
     * Reparte el monto: recorre las facturas en el orden de aplicación (pedidas, luego la más
     * antigua) y suma a cada empresa lo que cubre; el excedente queda en la empresa activa, la de
     * la última factura cubierta o la del cliente.
     */
    private async planear(
        t: Transaccion,
        input: EntradaRegistrarPago,
        monto: Dec,
        fija: number | null,
        preferidas: number[],
    ): Promise<PlanEmpresa[]> {
        const permitidas = t.ctx.empresasPermitidas ?? null
        const facturas = await facturasPendientes(
            t.trx,
            input.cliente_id,
            preferidas,
            fija !== null ? [fija] : permitidas,
        )
        const plan = new Map<number, PlanEmpresa>()
        const parte = (empresaId: number) => {
            const actual = plan.get(empresaId) ?? { empresaId, monto: CERO, facturas: [] }
            plan.set(empresaId, actual)
            return actual
        }
        let restante = monto
        let ultima: number | null = null
        for (const factura of facturas) {
            if (restante.lte(0)) break
            const pendiente = pendienteDe(factura)
            if (pendiente.lte(0)) continue
            const usar = pendiente.lt(restante) ? pendiente : restante
            const destino = parte(Number(factura.empresa_id))
            destino.monto = destino.monto.plus(usar)
            destino.facturas.push(factura)
            restante = restante.minus(usar)
            ultima = Number(factura.empresa_id)
        }
        if (restante.gt(0)) {
            const activa =
                t.ctx.empresaId && tieneAccesoEmpresa(t.ctx, t.ctx.empresaId) ? t.ctx.empresaId : null
            const excedente = fija ?? activa ?? ultima ?? (await this.empresaDelCliente(t, input.cliente_id))
            if (excedente === null) throw new EmpresaRequerida()
            exigirAccesoEmpresa(t.ctx, excedente)
            const destino = parte(excedente)
            destino.monto = destino.monto.plus(restante)
        }
        return [...plan.values()].sort((a, b) => a.empresaId - b.empresaId)
    }

    /** Caja (y turno) de cada empresa de un cobro en efectivo. */
    private async cajasDelCobro(
        t: Transaccion,
        input: EntradaRegistrarPago,
        plan: PlanEmpresa[],
    ): Promise<Map<number, { cajaId: number; cuentaId: number; turnoId: number | null }>> {
        const cajas = new Map<number, { cajaId: number; cuentaId: number; turnoId: number | null }>()
        if (input.metodo !== 'caja') return cajas
        const usuario = usuarioDelActor(t.ctx.actor)
        type CajaPedida = { id: number; empresa_id: number; cuenta_id: number; activa: boolean; tipo: string }
        let pedida: CajaPedida | null = null
        if (input.caja_id) {
            pedida = (await t.trx
                .from('ledger.cajas')
                .where('id', input.caja_id)
                .select('id', 'empresa_id', 'cuenta_id', 'activa', 'tipo')
                .first()) as CajaPedida | null
            // DINERO-1 (auditoría 2026-12): una caja con lista de usuarios solo la usan los de la lista;
            // fuera de ella responde igual que una caja que no existe (no revela cuáles hay)
            if (!pedida || !pedida.activa || !(await cajaVisiblePara(Number(pedida.id), usuario, t.trx))) {
                throw new ValidacionFallida([
                    {
                        field: 'caja_id',
                        message: `La caja ${input.caja_id} no existe o está inactiva`,
                        rule: 'caja',
                    },
                ])
            }
            // B9: en la caja chica no se cobra (solo gastos con fondo fijo)
            if (pedida.tipo === 'gastos') {
                throw new ValidacionFallida([
                    {
                        field: 'caja_id',
                        message: `La caja ${input.caja_id} es una caja chica: no recibe cobros`,
                        rule: 'caja_chica_no_cobra',
                    },
                ])
            }
            if (!plan.some((p) => p.empresaId === Number(pedida!.empresa_id))) {
                throw new ValidacionFallida([
                    {
                        field: 'caja_id',
                        message: `La caja ${input.caja_id} es de la empresa ${pedida.empresa_id}, que no cobra en este pago`,
                        rule: 'cuenta_de_otra_empresa',
                    },
                ])
            }
        }
        const nombres = await resumenEmpresas(
            plan.map((p) => p.empresaId),
            t.trx,
        )
        for (const { empresaId } of plan) {
            let cajaId: number | null =
                pedida && Number(pedida.empresa_id) === empresaId ? Number(pedida.id) : null
            cajaId ??= await cajaDelCajero(usuario, input.alcance, t.trx, empresaId)
            if (cajaId === null && plan.length === 1) {
                const principal = await cajaPrincipalId(t.trx, empresaId)
                // la caja principal de respaldo también respeta su lista de usuarios (DINERO-1)
                if (principal !== null && (await cajaVisiblePara(principal, usuario, t.trx))) {
                    cajaId = principal
                }
            }
            if (cajaId === null) {
                throw new CajaNoAbierta(empresaId, nombres.get(empresaId)?.nombre_comercial ?? null)
            }
            if (!permite(input.alcance, { caja: [cajaId] })) {
                throw new Problema(
                    403,
                    'prohibido',
                    'Permiso insuficiente',
                    `La caja ${cajaId} está fuera del alcance de tus permisos`,
                )
            }
            const caja = await t.trx
                .from('ledger.cajas')
                .where('id', cajaId)
                .select('cuenta_id', 'activa')
                .first()
            if (!caja || !caja.activa) {
                throw new ValidacionFallida([
                    {
                        field: 'caja_id',
                        message: `La caja ${cajaId} no existe o está inactiva`,
                        rule: 'caja',
                    },
                ])
            }
            // FOR SHARE: si el turno se está cerrando, este cobro espera y luego ya no entra en él.
            const turno = await t.trx
                .from('ledger.cajas_turnos')
                .where('caja_id', cajaId)
                .whereNull('cerrado_en')
                .forShare()
                .select('id')
                .first()
            cajas.set(empresaId, {
                cajaId,
                cuentaId: Number(caja.cuenta_id),
                turnoId: (turno?.id as number) ?? null,
            })
        }
        return cajas
    }

    /**
     * B11: recibo no fiscal del pago si se cobró en una caja sin factura (y las facturas que quedan
     * cubiertas solo con dinero sin factura salen de la SAT) o si cubre un cargo no facturable.
     */
    private async reciboNoFiscal(
        t: Transaccion,
        datos: {
            empresaId: number
            pagoId: number
            cajaId: number | null
            clienteId: number
            monto: Dec
            facturas: number[]
        },
    ) {
        const caja =
            datos.cajaId === null
                ? null
                : ((await t.trx
                      .from('ledger.cajas')
                      .where('id', datos.cajaId)
                      .select('fiscal')
                      .firstOrFail()) as {
                      fiscal: boolean
                  })
        const sinFactura = caja !== null && !caja.fiscal
        const cargoControl =
            datos.facturas.length > 0 &&
            Boolean(
                await t.trx
                    .from('billing.facturas as f')
                    .whereIn('f.id', datos.facturas)
                    .whereRaw(sqlNoFiscalVigente('f'))
                    .select('f.id')
                    .first(),
            )
        if (!sinFactura && !cargoControl) return
        const motivo = sinFactura ? 'caja_sin_factura' : 'cargo_no_facturable'
        const recibo = await emitirRecibo(t, {
            empresa_id: datos.empresaId,
            pago_id: datos.pagoId,
            caja_id: datos.cajaId,
            cliente_id: datos.clienteId,
            monto: datos.monto,
            motivo,
        })
        const fuera = sinFactura
            ? await sacarDeLaSat(t, {
                  empresa_id: datos.empresaId,
                  pago_id: datos.pagoId,
                  recibo_id: recibo.id,
                  facturas: datos.facturas,
              })
            : []
        await t.emit('recibo.emitido', {
            recibo_id: recibo.id,
            empresa_id: datos.empresaId,
            numero: recibo.numero,
            pago_id: datos.pagoId,
            caja_id: datos.cajaId,
            cliente_id: datos.clienteId,
            monto: aTexto(datos.monto),
            motivo,
            facturas_no_fiscales: fuera,
        })
    }

    private async registrarCobro(
        t: Transaccion,
        input: EntradaRegistrarPago,
        monto: Dec,
        vuelto: { recibido: Dec; vuelto: Dec } | null,
    ): Promise<number> {
        const [fila] = (await t.trx
            .insertQuery()
            .table('billing.cobros')
            .insert({
                cliente_id: input.cliente_id,
                metodo: input.metodo,
                monto: aTexto(monto),
                recibido: vuelto ? aTexto(vuelto.recibido) : null,
                vuelto: vuelto ? aTexto(vuelto.vuelto) : null,
                registrado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        return fila!.id
    }

    /** Un pago de una empresa: fila, aplicaciones, asiento en su libro y evento. */
    private async registrarParte(
        t: Transaccion,
        input: EntradaRegistrarPago,
        datos: {
            parte: PlanEmpresa
            cobroId: number
            referencia: string | null
            comision: Dec
            bancario: DatosBancarios
            caja: { cajaId: number; cuentaId: number; turnoId: number | null } | null
            constancias: ConstanciaRecibida[]
            alcanceElegir: Alcance | null
            decisiones: Array<DecisionCertificacion & { pago_id: number }>
        },
    ): Promise<{ pagoId: number; aplicaciones: Aplicacion[] }> {
        const { parte, referencia, bancario, caja, constancias } = datos
        const retenido = constancias.reduce((s, c) => s.plus(c.monto), CERO)
        // fase 4 (§10.3): pasarela, agente o débito de un proveedor configurado → su 1.1.10.NN por el
        // bruto; la comisión sale después de su liquidación (no se estima aquí)
        const proveedor = await proveedorParaPago(
            t.trx,
            parte.empresaId,
            input.metodo,
            input.pasarela,
            hoyGuatemala(),
        )
        const comision = proveedor ? CERO : datos.comision
        // H61: con proveedor de cobro, la retención de IVA de la emisora (que avisa la pasarela) va a
        // 1.1.05 en el pago y el puente 1.1.10.NN recibe el resto; la liquidación lo cuenta así
        await exigirReferenciaLibre(
            t.trx,
            input.metodo,
            referencia,
            bancario.cuentaBancariaId,
            parte.empresaId,
        )
        const [pago] = (await t.trx
            .insertQuery()
            .table('billing.pagos')
            .insert({
                empresa_id: parte.empresaId,
                cobro_id: datos.cobroId,
                cliente_id: input.cliente_id,
                metodo: input.metodo,
                monto: aTexto(parte.monto),
                comision: aTexto(comision),
                retenido: aTexto(retenido),
                pasarela: input.pasarela?.trim() || null,
                referencia,
                caja_id: caja?.cajaId ?? null,
                turno_id: caja?.turnoId ?? null,
                cuenta_bancaria_id: bancario.cuentaBancariaId,
                banco_origen_id: bancario.bancoOrigenId,
                proveedor_cobro_id: proveedor?.id ?? null,
                estado: 'registrado',
                nota: input.nota?.trim() || null,
                registrado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        const pagoId = pago!.id
        await insertarConstanciasRecibidas(t, pagoId, parte.empresaId, input.cliente_id, constancias)

        const { aplicaciones, restante } = await aplicarAFacturas(t.trx, pagoId, parte.monto, parte.facturas)
        // B11: pago mixto prohibido (una factura no se reparte entre cajas con y sin factura)
        const cajaDelPago =
            caja?.cajaId === undefined
                ? null
                : ((await t.trx.from('ledger.cajas').where('id', caja.cajaId).select('fiscal').first()) as {
                      fiscal: boolean
                  } | null)
        await exigirSinPagoMixto(t.trx, {
            pago_id: pagoId,
            caja_fiscal: cajaDelPago?.fiscal ?? true,
            facturas: aplicaciones.map((a) => a.factura_id),
        })

        // un solo asiento: el débito por el total y el crédito en el auxiliar CxC de cada dueño
        // pasarela: el banco recibe el neto y la comisión es gasto (Bancos + Comisiones / CxC)
        const cuentaDebe =
            caja?.cuentaId ??
            proveedor?.cuenta_id ??
            (input.metodo === 'caja' ? null : (bancario.cuentaLibro ?? CUENTAS.BANCO_PRINCIPAL))
        // H65: en el reemplazo de un reembolso la comisión puede superar lo que queda: el neto va al haber
        const neto = parte.monto.minus(comision).minus(retenido)
        const movimientos: LineaAsiento[] = []
        if (neto.gt(0)) movimientos.push({ cuenta: cuentaDebe!, debe: aTexto(neto) })
        else if (neto.lt(0)) movimientos.push({ cuenta: cuentaDebe!, haber: aTexto(neto.abs()) })
        if (comision.gt(0)) {
            movimientos.push({ cuenta: CUENTAS.COMISIONES_PASARELAS, debe: aTexto(comision) })
        }
        // fase 5: cada constancia de retención recibida, a 1.1.05 o 1.1.06 con su etiqueta; B10: la que
        // está por recibir va a la misma cuenta sin etiqueta (no entra a la declaración hasta tenerla)
        for (const constancia of constancias) {
            movimientos.push(
                constancia.numero === null
                    ? { cuenta: constancia.cuenta, debe: aTexto(constancia.monto) }
                    : {
                          cuenta: constancia.cuenta,
                          debe: aTexto(constancia.monto),
                          impuesto_codigo: constancia.impuesto_codigo,
                          cuadricula: `+${constancia.cuadricula}`,
                      },
            )
        }
        const porCliente = new Map<number, Dec>()
        for (const a of aplicaciones) {
            porCliente.set(a.cliente_id, (porCliente.get(a.cliente_id) ?? CERO).plus(a.monto))
        }
        for (const [clienteId, aplicadoCliente] of [...porCliente].sort(([x], [y]) => x - y)) {
            movimientos.push({
                cuenta: CUENTAS.CXC_CLIENTES,
                haber: aTexto(aplicadoCliente),
                cliente_id: clienteId,
            })
        }
        // decisión (g) del líder: con castigos por recuperar, lo que sobra es recuperación (4.2.03), nunca un
        // anticipo eterno ni una aplicación a la factura castigada
        // H17: la recuperación se parte en base (4.2.03) e IVA (2.1.11) en la proporción de cada castigo
        const recuperacion = await repartirRecuperacion(t.trx, parte.empresaId, input.cliente_id, restante)
        // H19: una constancia de IVA no respalda lo recuperado de un aviso castigado sin DTE
        exigirDocumentoDeRetencionIva(
            constancias,
            recuperacion.reduce((a, r) => a.plus(r.iva), CERO),
        )
        movimientos.push(...movimientosRecuperacion(recuperacion, input.cliente_id))
        const sobrante = recuperacion.reduce((a, r) => a.minus(r.monto), restante)
        if (sobrante.gt(0)) {
            movimientos.push({
                cuenta: CUENTAS.ANTICIPOS_CLIENTES,
                haber: aTexto(sobrante),
                cliente_id: input.cliente_id,
            })
        }
        await new RegistrarAsiento().execute(
            {
                empresa_id: parte.empresaId,
                descripcion:
                    `Pago ${pagoId} · ${input.metodo}` +
                    (referencia ? ` · ref. ${referencia}` : '') +
                    (aplicaciones.length > 0
                        ? ` · facturas ${aplicaciones.map((a) => a.factura_id).join(', ')}`
                        : ' · anticipo'),
                origen_tipo: 'pago',
                origen_id: pagoId,
                movimientos,
            },
            t.ctx,
            { trx: t.trx },
        )
        await guardarRecuperacion(t.trx, parte.empresaId, pagoId, recuperacion)
        // B10: las retenciones sin constancia quedan «por recibir» (con la primera factura del pago)
        const porRecibir = constancias.filter((c) => c.numero === null)
        const idsPorRecibir = await insertarPorRecibir(
            t,
            {
                pago_id: pagoId,
                empresa_id: parte.empresaId,
                cliente_id: input.cliente_id,
                factura_id: aplicaciones[0]?.factura_id ?? null,
            },
            porRecibir,
        )
        for (const [i, c] of porRecibir.entries()) {
            await t.emit('constancia.por_recibir', {
                por_recibir_id: idsPorRecibir[i]!,
                empresa_id: parte.empresaId,
                cliente_id: input.cliente_id,
                pago_id: pagoId,
                factura_id: aplicaciones[0]?.factura_id ?? null,
                impuesto: c.impuesto,
                impuesto_codigo: c.impuesto_codigo,
                monto: aTexto(c.monto),
            })
        }
        await this.reciboNoFiscal(t, {
            empresaId: parte.empresaId,
            pagoId,
            cajaId: caja?.cajaId ?? null,
            clienteId: input.cliente_id,
            monto: parte.monto,
            facturas: aplicaciones.map((a) => a.factura_id),
        })

        const decision = await decidirCertificacion(t.trx, {
            empresaId: parte.empresaId,
            cajaId: caja?.cajaId ?? (await this.cajaDeOtroMetodo(t, input, parte.empresaId)),
            certificar: input.certificar,
            motivo: input.motivo_no_certificar,
            alcanceElegir: datos.alcanceElegir,
        })
        await t.trx.insertQuery().table('billing.pagos_certificacion').insert({
            pago_id: pagoId,
            empresa_id: parte.empresaId,
            caja_id: decision.caja_id,
            certificacion: decision.certificacion,
            motivo: decision.motivo,
            eligio_operador: decision.eligio_operador,
        })
        datos.decisiones.push({ ...decision, pago_id: pagoId })

        await t.emit('pago.registrado', {
            pago_id: pagoId,
            empresa_id: parte.empresaId,
            cobro_id: datos.cobroId,
            cliente_id: input.cliente_id,
            monto: aTexto(parte.monto),
            metodo: input.metodo,
            facturas: aplicaciones.map((a) => a.factura_id),
            clientes: clientesDelPago(input.cliente_id, aplicaciones),
            ...(input.origen === 'iris' ? { origen: 'iris' as const } : {}),
            ...(await extrasIrisPago(t.trx, pagoId)),
            // campo aditivo: solo cuando la regla de la caja entró en juego (sin él = automatica)
            ...(decision.aplica ? { certificacion: decision.certificacion } : {}),
        })
        return { pagoId, aplicaciones }
    }

    /**
     * Caja de la decisión de certificar en un pago que no es en efectivo: solo `caja_id` si se envió y es
     * una caja de cobros activa de la empresa del pago, dentro del alcance del cajero (el cobro rápido la
     * manda). Sin ella, null: manda la regla de siempre.
     */
    private async cajaDeOtroMetodo(
        t: Transaccion,
        input: EntradaRegistrarPago,
        empresaId: number,
    ): Promise<number | null> {
        if (input.metodo === 'caja' || !input.caja_id) return null
        const caja = (await t.trx
            .from('ledger.cajas')
            .where('id', input.caja_id)
            .select('empresa_id', 'activa', 'tipo')
            .first()) as { empresa_id: number; activa: boolean; tipo: string } | null
        if (!caja || !caja.activa || caja.tipo !== 'cobros' || Number(caja.empresa_id) !== empresaId) {
            return null
        }
        return permite(input.alcance, { caja: [input.caja_id] }) ? input.caja_id : null
    }
}
