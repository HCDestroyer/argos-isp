import { MOTIVOS_NO_CERTIFICAR } from '#billing/certificacion_caja'
import vine from '@vinejs/vine'
import { FILTROS_SAT, PESTANAS_FACTURAS } from '#billing/facturas_filtros'
import { reglasPaginacion } from '#shared/paginacion'
import {
    dinero,
    empresasConsulta,
    fechaIso,
    idEntidad,
    instanteIso,
    motivo,
    versionEsperada,
} from '#shared/validadores'
import { MOTIVOS_RECONEXION, reglasPromesaSchema } from '#billing/reglas_promesa'
import { TIPOS_CUENTA_BANCARIA } from '#billing/cuentas_bancarias'
import { ORIGENES_BONIFICACION } from '#billing/bonificaciones'
import { METODOS_PAGO } from '#shared/eventos'
import { TIPOS_IMPUESTO } from '#billing/perfil_fiscal'
import { CLAVES_CATEGORIA_EGRESO_CONSULTA } from '#ledger/plan_cuentas'
import { reglasOrigenExterno } from '#inventario/origen_externo'

/*
|--------------------------------------------------------------------------
| Plantillas de facturación
|--------------------------------------------------------------------------
*/

const camposPlantilla = {
    nombre: vine.string().trim().minLength(2).maxLength(100),
    ciclo: vine.enum(['dia_fijo', 'aniversario'] as const),
    dia: vine.number().withoutDecimals().range([1, 28]).nullable().optional(),
    prorrateo: vine.boolean().optional(),
    dias_gracia: vine.number().withoutDecimals().range([0, 90]).optional(),
    facturas_para_limitar: vine.number().withoutDecimals().range([0, 24]).optional(),
    facturas_para_cortar: vine.number().withoutDecimals().range([1, 24]).optional(),
    mora_tipo: vine.enum(['ninguna', 'fija', 'porcentaje'] as const).optional(),
    mora_valor: dinero().optional(),
    mora_recurrente: vine.boolean().optional(),
    rechazar_monto_distinto: vine.boolean().optional().meta({
        description:
            'Decisión del PM 14: no aprobar un comprobante cuyo monto no coincide con lo que debe cubrir (false de fábrica: se aplica como abono)',
    }),
    hora_corte: vine
        .string()
        .trim()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
        .optional()
        .meta({ description: 'HH:MM hora de Guatemala' }),
    certificar_al: vine
        .enum(['emitir', 'pagar', 'nunca'] as const)
        .optional()
        .meta({
            description:
                'Cuándo se certifica con FEL: pagar (por defecto: aviso de cobro, el DTE sale al quedar cubierta) o nunca ' +
                '(a mano; no con FEL obligatoria: 422 certificar_al_incompatible). emitir ya no se usa (primero se cobra ' +
                'y después se certifica): 422 certificar_al_obsoleto',
        }),
    reglas_promesa: reglasPromesaSchema()
        .optional()
        .meta({ description: 'Reglas de promesas; las claves que falten toman su valor por defecto' }),
    por_defecto: vine.boolean().optional().meta({
        description:
            'Plantilla de los servicios creados sin plantilla_facturacion_id. Solo una: marcar esta desmarca la anterior',
    }),
}

export const crearPlantillaValidator = vine.compile(vine.object(camposPlantilla))

export const editarPlantillaValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: camposPlantilla.nombre.optional(),
        ciclo: vine.enum(['dia_fijo', 'aniversario'] as const).optional(),
        dia: vine.number().withoutDecimals().range([1, 28]).nullable().optional(),
        prorrateo: vine.boolean().optional(),
        dias_gracia: vine.number().withoutDecimals().range([0, 90]).optional(),
        facturas_para_limitar: vine.number().withoutDecimals().range([0, 24]).optional(),
        facturas_para_cortar: vine.number().withoutDecimals().range([1, 24]).optional(),
        mora_tipo: vine.enum(['ninguna', 'fija', 'porcentaje'] as const).optional(),
        mora_valor: dinero().optional(),
        mora_recurrente: vine.boolean().optional(),
        rechazar_monto_distinto: vine.boolean().optional(),
        hora_corte: vine
            .string()
            .trim()
            .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
            .optional(),
        certificar_al: vine.enum(['emitir', 'pagar', 'nunca'] as const).optional(),
        reglas_promesa: reglasPromesaSchema().optional().meta({
            description:
                'Si se envía, reemplaza el objeto completo (lo que falte vuelve al valor por defecto)',
        }),
        por_defecto: vine.boolean().optional().meta({
            description: 'true la marca por defecto (desmarca la anterior); false le quita la marca',
        }),
    }),
)

/*
|--------------------------------------------------------------------------
| Facturas
|--------------------------------------------------------------------------
*/

export const listarFacturasValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        cliente_id: idEntidad().optional(),
        servicio_id: idEntidad().optional(),
        estado: vine
            .enum([
                'por_certificar',
                'emitida',
                'parcial',
                'pagada',
                'vencida',
                'anulada',
                'castigada',
                'acreditada',
            ] as const)
            .optional(),
        periodo: fechaIso().optional(),
        tipo: vine
            .enum(['servicio', 'mora'] as const)
            .optional()
            .meta({ description: 'servicio = factura del periodo; mora = recargo por vencimiento' }),
        pestana: vine.enum(PESTANAS_FACTURAS).optional().meta({
            description:
                'Pestaña de la lista (tablero PlanFacturaEstados): todas; pendientes (emitida o parcial); vencidas; pagadas (pagada o acreditada); sat_por_resolver (= sat por_resolver); anuladas',
        }),
        sat: vine.enum(FILTROS_SAT).optional().meta({
            description:
                'Estado en la SAT: por_resolver (la SAT la rechazó y no hay DTE vigente: hay que corregir y reintentar), certificada, en_proceso (en cola, enviando, reintentando sola o en contingencia), anulacion_en_proceso, anulada_sat, al_cobrar (aviso: se certifica al cobrarla), no_fiscal (caja sin factura o cargo no facturable), sin_fel (la empresa no usa factura electrónica)',
        }),
    }),
)

export const generarFacturasValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad()
            .optional()
            .meta({ description: 'Solo este servicio; si falta, todos los pendientes' }),
        hasta: fechaIso()
            .optional()
            .meta({ description: 'Genera todo lo pendiente hasta esta fecha (por defecto hoy)' }),
    }),
)

export const corridasValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

export const vencerFacturasValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad()
            .optional()
            .meta({ description: 'Solo las facturas de este servicio; si falta, todas' }),
        hasta: fechaIso().optional().meta({
            description:
                'Día de referencia: vence lo que venció antes de esta fecha (por defecto hoy). Una fecha futura fuerza el vencimiento en el laboratorio',
        }),
    }),
)

export const corteValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad()
            .optional()
            .meta({ description: 'Solo este servicio; si falta, las horas de corte pendientes de hoy' }),
        ignorar_hora: vine
            .boolean()
            .optional()
            .meta({ description: 'Baja de estado aunque no haya llegado la hora de corte (laboratorio)' }),
    }),
)

const pagosAnulacion = () =>
    vine
        .object({
            modo: vine.enum(['saldo_a_favor', 'otra_factura', 'anular_pago'] as const).meta({
                description:
                    'saldo_a_favor (recomendado: la caja no cambia; exige pagos.desaplicar), otra_factura (a factura_destino_id del mismo cliente y empresa hasta su saldo, lo demás a favor; exige pagos.reasignar) o anular_pago (devuelve el dinero; exige pagos.anular)',
            }),
            factura_destino_id: idEntidad().optional().meta({ description: 'Solo con otra_factura' }),
        })
        .optional()
        .meta({
            description:
                'Qué hacer con los pagos aplicados; obligatorio si los tiene (si no, 409 factura_con_pagos)',
        })

export const anularFacturaValidator = vine.compile(
    vine.object({
        motivo: motivo(),
        pagos: pagosAnulacion(),
        nota_credito: vine.boolean().optional().meta({
            description:
                'Fuera del plazo de anulación de la SAT: anular con una nota de crédito por el total (exige facturas.nota_credito). Sin ella, 422 anulacion_fuera_de_plazo',
        }),
    }),
)

export const simularAnulacionValidator = vine.compile(
    vine.object({
        motivo: motivo().optional().meta({ description: 'Por defecto «simulación»' }),
        pagos: pagosAnulacion(),
        nota_credito: vine.boolean().optional(),
    }),
)

/** `version` opcional del pago en las acciones que lo mueven o lo anulan (control optimista). */
export function versionPago() {
    return vine.number().withoutDecimals().min(1).optional().meta({
        description:
            'Versión del pago que leíste (también por cabecera If-Match): si otra persona lo cambió, 409 pago_cambiado',
    })
}

export const desaplicarPagoValidator = vine.compile(
    vine.object({
        factura_id: idEntidad().meta({ description: 'Factura de la que sale el pago' }),
        monto: dinero().optional().meta({ description: 'Por defecto todo lo que el pago le aplicó' }),
        motivo: motivo(),
        version: versionPago(),
    }),
)

export const reasignarPagoValidator = vine.compile(
    vine.object({
        factura_id: idEntidad().meta({ description: 'Factura de la que sale el pago' }),
        factura_destino_id: idEntidad().meta({
            description: 'Factura del mismo cliente y empresa que recibe el pago',
        }),
        monto: dinero()
            .optional()
            .meta({ description: 'Por defecto lo aplicado o, si es menos, el saldo de la destino' }),
        motivo: motivo(),
        version: versionPago(),
    }),
)

export const enviarFacturaValidator = vine.compile(
    vine.object({
        canales: vine
            .array(vine.enum(['correo', 'whatsapp'] as const))
            .minLength(1)
            .optional()
            .meta({
                description:
                    'Por defecto correo. whatsapp responde no_disponible (Iris aún no manda documentos)',
            }),
        correo: vine
            .string()
            .trim()
            .email()
            .optional()
            .meta({ description: 'Otro correo; por defecto el del cliente' }),
    }),
)

export const notaCreditoValidator = vine.compile(
    vine.object({
        monto: dinero()
            .optional()
            .meta({ description: 'Obligatorio sin lineas; con lineas, si viene debe ser su suma' }),
        motivo: motivo(),
        lineas: vine
            .array(vine.object({ linea_id: idEntidad(), monto: dinero() }))
            .minLength(1)
            .maxLength(100)
            .optional()
            .meta({ description: 'Nota por línea: acredita conceptos concretos de la factura con su IVA' }),
    }),
)

export const anularNotaCreditoValidator = vine.compile(vine.object({ motivo: motivo() }))

export const sustituirFacturaValidator = vine.compile(
    vine.object({
        motivo: motivo(),
        cliente_fiscal: vine
            .object({
                tipo_documento_fiscal: vine.enum(['nit', 'cui', 'pasaporte', 'cf'] as const),
                nit_cui: vine.string().trim().maxLength(20).nullable().optional(),
                nombre_fiscal: vine.string().trim().maxLength(200).nullable().optional(),
                direccion_fiscal: vine.string().trim().maxLength(300).nullable().optional(),
            })
            .nullable()
            .optional()
            .meta({
                description:
                    'Receptor corregido para la factura nueva (el del cliente se corrige aparte en PUT /clientes/:id)',
            }),
    }),
)

export const listarNotasCreditoValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        cliente_id: idEntidad().optional(),
        factura_id: idEntidad().optional(),
        desde: fechaIso().optional().meta({ description: 'Fecha contable desde (inclusive)' }),
        hasta: fechaIso().optional().meta({ description: 'Fecha contable hasta (inclusive)' }),
    }),
)

/*
|--------------------------------------------------------------------------
| Pagos
|--------------------------------------------------------------------------
*/

export const listarPagosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        cliente_id: idEntidad().optional(),
        cobro_id: idEntidad().optional().meta({ description: 'Pagos de un cobro repartido por empresa' }),
        caja_id: idEntidad().optional(),
        cuenta_bancaria_id: idEntidad().optional(),
        metodo: vine.enum(METODOS_PAGO).optional(),
        estado: vine.enum(['registrado', 'pendiente_verificacion', 'anulado'] as const).optional(),
        desde: instanteIso().optional(),
        hasta: instanteIso().optional(),
        factura_id: idEntidad().optional().meta({ description: 'Solo los pagos aplicados a esta factura' }),
        q: vine.string().trim().minLength(1).maxLength(100).optional().meta({
            description:
                'Búsqueda libre: número de pago o de recibo («Recibo #12», «#12», «12»), boleta o referencia (del pago o de su comprobante), nombre o código del cliente',
        }),
        comprobante: vine
            .enum(['con', 'sin'] as const)
            .optional()
            .meta({
                description:
                    'Con o sin comprobante: la boleta aprobada o el adjunto del cajero (igual que tiene_comprobante)',
            }),
        sat: vine
            .enum(['sin_certificar', 'rechazada'] as const)
            .optional()
            .meta({
                description:
                    'Resumen SAT: sin_certificar (alguna factura sin DTE certificado, incluye las rechazadas) o rechazada. Excluye los pagos anulados',
            }),
        cajero_id: idEntidad().optional().meta({ description: 'Quién registró el cobro' }),
        con_cantidad: vine.boolean().optional().meta({
            description:
                '1/true: la respuesta trae cantidad (cuántos pagos cumplen el filtro, no solo la página)',
        }),
    }),
)

export const registrarPagoValidator = vine.compile(
    vine.object({
        cliente_id: idEntidad(),
        metodo: vine.enum(METODOS_PAGO),
        monto: dinero(),
        recibido: dinero().nullable().optional().meta({
            description:
                'Solo efectivo (metodo caja): lo que entregó el cliente, ≥ monto (422 recibido_insuficiente). El vuelto = recibido − monto se guarda para el recibo y la auditoría; no es dinero de la caja (no tiene asiento)',
        }),
        referencia: vine.string().trim().maxLength(100).nullable().optional().meta({
            description:
                'Boleta, número de transferencia/ACH o código de remesa (obligatoria con deposito, transferencia, ach y remesa). Única por método y cuenta bancaria',
        }),
        caja_id: idEntidad().nullable().optional().meta({
            description:
                'Caja del efectivo; sin ella, la del turno abierto del cajero o la principal. Con otro método, la caja desde la que se cobra: decide la certificación al cobrar (certificar)',
        }),
        cuenta_bancaria_id: idEntidad().nullable().optional().meta({
            description:
                'Cuenta bancaria propia de destino (GET /cuentas-bancarias). Obligatoria con deposito, transferencia, ach y remesa',
        }),
        banco_origen_id: idEntidad().nullable().optional().meta({
            description: 'Banco de origen (GET /bancos). Obligatorio con transferencia y ach',
        }),
        nota: vine.string().trim().maxLength(500).nullable().optional(),
        facturas: vine
            .array(idEntidad())
            .optional()
            .meta({ description: 'Facturas a las que aplicar; por defecto la más antigua primero' }),
        empresa_id: idEntidad().nullable().optional().meta({
            description:
                'Empresa del pago: aplica solo a sus facturas, sin dividir. Sin ella, la de la cuenta bancaria o la de las facturas; un cobro en caja de varias empresas se divide en un pago por empresa (cobro_id)',
        }),
        retenciones: vine
            .array(
                vine.object({
                    codigo: vine.string().trim().minLength(3).maxLength(40).meta({
                        description:
                            'Retención recibida (RET_IVA_ESP, RET_IVA_PUB, RET_IVA_EXP, RET_IVA_TAR, RET_IVA_TAR_COMB, RET_IVA_PEQ, RET_ISR_OPC)',
                    }),
                    numero: vine.string().trim().minLength(1).maxLength(60),
                    fecha: fechaIso().nullable().optional(),
                    monto: dinero(),
                }),
            )
            .maxLength(10)
            .nullable()
            .optional()
            .meta({
                description:
                    'Constancias de retención que entrega el cliente: el pago aplica monto + Σ constancias; a caja o banco entra monto (1.1.05/1.1.06 por cada constancia)',
            }),
        retenciones_por_recibir: vine
            .array(
                vine.object({
                    codigo: vine.string().trim().minLength(3).maxLength(40).meta({
                        description: 'Retención recibida (RET_IVA_ESP, RET_ISR_OPC…)',
                    }),
                    monto: dinero(),
                }),
            )
            .maxLength(2)
            .nullable()
            .optional()
            .meta({
                description:
                    'B10 (N6): retenciones que el cliente hizo sin entregar aún la constancia (una por impuesto). Se aplican a la deuda como las constancias; quedan en «Constancias por recibir» y no entran a la declaración hasta marcarlas recibidas',
            }),
        comprobante_adjunto_id: idEntidad().nullable().optional().meta({
            description:
                'Comprobante (foto o PDF) subido antes con POST /pagos/adjuntos. Opcional; solo con transferencia, ach, deposito, agente y remesa (422 comprobante_no_permitido_metodo)',
        }),
        certificar: vine.boolean().nullable().optional().meta({
            description:
                'Interruptor «Certificar factura (FEL)»: solo cuenta en una caja elige_operador de una empresa con FEL opcional y con el permiso pagos.elegir_certificacion (si no, se ignora y manda la caja). La caja es la del efectivo o, con otro método, caja_id. false deja la factura en «Por certificar» (Certificar ahora: POST /facturas/:id/certificar)',
        }),
        motivo_no_certificar: vine.enum(MOTIVOS_NO_CERTIFICAR).nullable().optional().meta({
            description:
                'Motivo opcional al no certificar: no_la_pidio («No la pidió»), certificar_luego («La certifico luego»), falta_nit («Falta el NIT»). Solo queda si el operador apagó el interruptor',
        }),
    }),
)

export const anularPagoValidator = vine.compile(vine.object({ motivo: motivo(), version: versionPago() }))

/** Reimprimir el recibo del pago (nivel 0: sin confirmación). */
export const reimprimirReciboValidator = vine.compile(
    vine.object({
        formato: vine
            .enum(['ticket', 'carta'] as const)
            .nullable()
            .optional()
            .meta({ description: 'Formato elegido (por defecto el de la caja); solo se audita' }),
    }),
)

/*
| Comprobante adjunto al pago (diseño del 16 dic 2026)
*/

export const adjuntarComprobantePagoValidator = vine.compile(
    vine.object({
        adjunto_id: idEntidad().meta({ description: 'Adjunto subido con POST /pagos/adjuntos' }),
    }),
)

export const reemplazarComprobantePagoValidator = vine.compile(
    vine.object({
        adjunto_id: idEntidad().meta({ description: 'Archivo nuevo, subido con POST /pagos/adjuntos' }),
        comprobante_id: idEntidad().meta({
            description: 'Comprobante vigente que se reemplaza (comprobante.id del pago); si ya cambió, 409',
        }),
        motivo: vine.string().trim().minLength(5).maxLength(500),
    }),
)

export const verComprobantePagoValidator = vine.compile(
    vine.object({
        comprobante_id: idEntidad().optional().meta({
            description: 'Un comprobante anterior (reemplazado) del pago; sin él, el vigente',
        }),
        descargar: vine.boolean().optional().meta({
            description: 'true: Content-Disposition attachment (descargar) en lugar de inline (ver)',
        }),
    }),
)

/*
|--------------------------------------------------------------------------
| Promesas
|--------------------------------------------------------------------------
*/

export const listarPromesasValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        servicio_id: idEntidad().optional(),
        cliente_id: idEntidad().optional(),
        estado: vine
            .enum([
                'activa',
                'cumplida',
                'incumplida',
                'cancelada',
                'pendiente_aprobacion',
                'rechazada',
            ] as const)
            .optional(),
        tipo: vine
            .enum(['promesa', 'reconexion_temporal'] as const)
            .optional()
            .meta({
                description: 'reconexion_temporal: las ligadas a un comprobante (contrato Iris 0.6.0 §7.3)',
            }),
        motivo_reconexion: vine.enum(MOTIVOS_RECONEXION).optional().meta({
            description:
                'Solo reconexiones temporales con ese motivo (contrato Iris 0.8.0): implica tipo=reconexion_temporal; con tipo=promesa la lista sale vacía',
        }),
    }),
)

export const crearPromesaValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad(),
        vence_en: instanteIso(),
        monto: dinero().optional().meta({
            deprecated: true,
            description:
                'Obsoleto: se ignora. La promesa cubre todo lo vencido y Argos calcula el monto (respuesta: monto y facturas)',
        }),
        canal: vine
            .enum(['portal', 'ia', 'operador', 'supervisor'] as const)
            .optional()
            .meta({
                description:
                    'Con el token de Iris se ignora: el canal sale de X-Iris-Actor (ia u operador, contrato Iris 0.6.0 §7.4)',
            }),
        empresa_id: idEntidad()
            .optional()
            .meta({ description: 'Si viene, debe ser la empresa del servicio (422 empresa_no_coincide)' }),
    }),
)

export const aprobarPromesaValidator = vine.compile(
    vine.object({ nota: vine.string().trim().maxLength(500).nullable().optional() }),
)

/*
|--------------------------------------------------------------------------
| Cuentas bancarias propias
|--------------------------------------------------------------------------
*/

/** Opcionales en la API por compatibilidad (contrato Iris 0.8.0); el panel los exige. */
const titularCuentaBancaria = () =>
    vine
        .string()
        .trim()
        .minLength(2)
        .maxLength(120)
        .nullable()
        .optional()
        .meta({ description: 'Nombre del titular de la cuenta (2 a 120); null = sin dato' })
const tipoCuentaBancaria = () =>
    vine
        .enum(TIPOS_CUENTA_BANCARIA)
        .nullable()
        .optional()
        .meta({ description: 'Tipo de cuenta; null = sin dato' })

const camposCuentaBancaria = {
    banco_id: idEntidad().meta({ description: 'Banco (GET /bancos)' }),
    numero: vine.string().trim().minLength(3).maxLength(40),
    alias: vine.string().trim().minLength(2).maxLength(80),
    titular: titularCuentaBancaria(),
    tipo: tipoCuentaBancaria(),
    moneda: vine.enum(['GTQ', 'USD'] as const).optional(),
    activa: vine.boolean().optional(),
}

export const crearCuentaBancariaValidator = vine.compile(
    vine.object({
        ...camposCuentaBancaria,
        empresa_id: idEntidad().nullable().optional().meta({
            description: 'Empresa dueña de la cuenta; por defecto la activa (X-Empresa-Id)',
        }),
    }),
)

export const editarCuentaBancariaValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        banco_id: camposCuentaBancaria.banco_id.optional(),
        numero: vine.string().trim().minLength(3).maxLength(40).optional(),
        alias: vine.string().trim().minLength(2).maxLength(80).optional(),
        titular: titularCuentaBancaria(),
        tipo: tipoCuentaBancaria(),
        moneda: vine.enum(['GTQ', 'USD'] as const).optional(),
        activa: vine.boolean().optional(),
    }),
)

export const listarCuentasBancariasValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        activa: vine.boolean().optional().meta({ description: 'Solo activas (true) o inactivas' }),
    }),
)

/*
|--------------------------------------------------------------------------
| Comprobantes de depósito
|--------------------------------------------------------------------------
*/

export const listarComprobantesValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        estado: vine.enum(['pendiente', 'aprobado', 'rechazado'] as const).optional(),
        cliente_id: idEntidad().optional(),
        metodo: vine.enum(['deposito', 'transferencia', 'ach', 'remesa'] as const).optional(),
        cuenta_bancaria_id: idEntidad().optional().meta({ description: 'Cuenta bancaria propia de destino' }),
        canal: vine
            .enum(['portal', 'panel', 'iris'] as const)
            .optional()
            .meta({ description: 'iris: boletas que llegaron por Iris (contrato Iris 0.6.0 §7.2)' }),
        desde: fechaIso().optional().meta({ description: 'Fecha de depósito desde (inclusive)' }),
        hasta: fechaIso().optional().meta({ description: 'Fecha de depósito hasta (inclusive)' }),
    }),
)

export const aprobarComprobanteValidator = vine.compile(
    vine.object({
        facturas: vine.array(idEntidad()).optional().meta({
            description:
                'Facturas a las que aplicar el pago; por defecto las del servicio del comprobante y luego la más antigua',
        }),
        nota: vine.string().trim().maxLength(400).nullable().optional(),
    }),
)

export const rechazarComprobanteValidator = vine.compile(
    vine.object({
        motivo: motivo(),
        causa: vine
            .enum(['no_aparece', 'monto_distinto', 'ilegible', 'falta_dato', 'duplicado', 'otro'] as const)
            .optional()
            .meta({
                description:
                    'Por defecto otro. falta_dato: el cliente lo vuelve a mandar completo (la referencia queda libre)',
            }),
    }),
)

/**
 * `POST /comprobantes` (multipart, contrato Iris 0.6.0 §7.2): los campos de texto; el archivo va
 * en `archivo`. `canal_contacto` y `leido_por` son obligatorios con el token de Iris.
 */
export const registrarComprobanteValidator = vine.compile(
    vine.object({
        cliente_id: idEntidad().meta({ description: 'El cliente verificado' }),
        servicio_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Del mismo cliente; si viene, el pago se aplica primero a sus facturas' }),
        metodo: vine.enum(['deposito', 'transferencia', 'ach', 'remesa'] as const),
        cuenta_bancaria_id: idEntidad().meta({
            description:
                'Cuenta propia de destino (GET /cuentas-bancarias?activa=true); de ella sale la empresa',
        }),
        banco_origen_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Con transferencia y ach (GET /bancos)' }),
        referencia: vine.string().trim().minLength(1).maxLength(100),
        monto: dinero(),
        fecha_deposito: fechaIso(),
        canal_contacto: vine
            .enum(['whatsapp', 'telegram', 'correo', 'llamada'] as const)
            .optional()
            .meta({ description: 'Obligatorio con el token de Iris: por dónde llegó la boleta' }),
        leido_por: vine
            .enum(['ia', 'persona', 'cliente_dictado'] as const)
            .optional()
            .meta({ description: 'Obligatorio con el token de Iris: quién leyó los datos de la foto' }),
        confianza: vine
            .string()
            .trim()
            .regex(/^(0(\.\d{1,3})?|1(\.0{1,3})?)?$/)
            .nullable()
            .optional()
            .meta({
                description: '0–1 (hasta 3 decimales) o vacío: qué tan seguro está Iris de lo que leyó',
            }),
        empresa_id: idEntidad()
            .optional()
            .meta({ description: 'Si viene, debe ser la de la cuenta bancaria (422 empresa_no_coincide)' }),
        nota: vine.string().trim().maxLength(500).nullable().optional().meta({ description: 'Caja la ve' }),
    }),
)

/** `POST /comprobantes/:id/reconexion-temporal` (contrato Iris 0.6.0 §7.3). */
export const reconexionTemporalValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Obligatorio solo si el comprobante no tiene servicio' }),
        motivo: vine.enum(MOTIVOS_RECONEXION).meta({
            description:
                'fuera_de_horario: caja cerrada. sin_personal: horario hábil, pero nadie de caja disponible. Mismas reglas; el comprobante queda pendiente en la cola de caja',
        }),
    }),
)

/*
|--------------------------------------------------------------------------
| Rechazar y cancelar promesas
|--------------------------------------------------------------------------
*/

export const rechazarPromesaValidator = vine.compile(vine.object({ motivo: motivo() }))
export const cancelarPromesaValidator = vine.compile(vine.object({ motivo: motivo() }))

/*
|--------------------------------------------------------------------------
| Reportes
|--------------------------------------------------------------------------
*/

const formato = vine
    .enum(['json', 'csv', 'xlsx', 'pdf'] as const)
    .optional()
    .meta({
        description:
            'json (por defecto), csv, xlsx o pdf (descarga con Content-Disposition; el PDF lleva logo, empresa, filtros y fecha)',
    })
const rango = {
    desde: fechaIso().optional().meta({ description: 'Por defecto: el día 1 del mes de hace 11 meses' }),
    hasta: fechaIso().optional().meta({ description: 'Por defecto: hoy (Guatemala)' }),
}
const dimensiones = {
    cliente_id: idEntidad().optional(),
    zona_id: idEntidad().optional(),
    router_id: idEntidad().optional(),
    plan_id: idEntidad().optional(),
}

export const reporteCarteraValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        formato,
        ...dimensiones,
        corte: fechaIso().optional().meta({
            description:
                'Día de corte (hoy por defecto). Antes de hoy, la cartera es lo que se debía a esa fecha: saldo del auxiliar CxC al corte repartido de la factura más nueva a la más vieja (filtros.fuente = libro)',
        }),
        agrupar: vine.enum(['cliente', 'zona', 'router', 'plan'] as const).optional(),
        saldo: vine
            .enum(['al_corte', 'actual'] as const)
            .optional()
            .meta({
                description:
                    'al_corte (por defecto): con corte pasado, lo que se debía a esa fecha. actual: el saldo de hoy con la antigüedad vista desde el corte',
            }),
    }),
)

const origenReporte = vine
    .enum(['sistema', 'importado'] as const)
    .optional()
    .meta({
        description:
            'sistema = registrado en ArgosIsp; importado = carga histórica de otro sistema (en su mes de origen). Sin filtro: ambos',
    })

export const reporteIngresosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        formato,
        ...rango,
        cliente_id: idEntidad().optional(),
        zona_id: idEntidad().optional(),
        metodo: vine.enum(METODOS_PAGO).optional(),
        agrupar: vine.enum(['mes', 'dia'] as const).optional(),
        origen: origenReporte,
    }),
)

export const reporteFacturadoValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        formato,
        ...rango,
        ...dimensiones,
        tipo: vine.enum(['servicio', 'mora'] as const).optional(),
        origen: origenReporte,
    }),
)

export const reporteCobranzaValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        formato,
        desde: fechaIso().optional().meta({ description: 'Por defecto: el día 1 del mes de hasta' }),
        hasta: fechaIso().optional(),
        caja_id: idEntidad().optional(),
        metodo: vine.enum(METODOS_PAGO).optional(),
    }),
)

export const reporteIvaValidator = vine.compile(
    vine.object({ formato, ...rango, empresas: empresasConsulta() }),
)

/** `GET /dashboard/resumen`: la empresa activa o el consolidado. */
export const dashboardValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

/** `GET /clientes/:id/estado-cuenta`: todas sus empresas del alcance, o una. */
export const estadoCuentaValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().optional().meta({
            description: 'Solo la sección de esa empresa; sin ella, una sección por cada empresa del alcance',
        }),
        servicio_id: idEntidad().optional().meta({
            description:
                'Solo el saldo, las facturas y la parte de cada movimiento de ese servicio del cliente (sin el desglose de los otros); 404 si el servicio no es del cliente',
        }),
    }),
)

export const reportePromesasValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        formato,
        ...rango,
        ...dimensiones,
        canal: vine.enum(['portal', 'ia', 'operador', 'supervisor'] as const).optional(),
    }),
)

export const reporteAltasValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        formato,
        ...rango,
        zona_id: idEntidad().optional(),
        router_id: idEntidad().optional(),
        plan_id: idEntidad().optional(),
    }),
)

export const reporteEgresosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        formato,
        ...rango,
        categoria: vine.enum(CLAVES_CATEGORIA_EGRESO_CONSULTA).optional(),
        metodo: vine.enum(['caja', 'banco', 'cuenta_bancaria'] as const).optional(),
    }),
)

export const reporteBonificacionesValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        formato,
        ...rango,
        motivo_id: idEntidad().optional().meta({ description: 'Solo un motivo (GET /motivos-sin-costo)' }),
        cliente_id: idEntidad().optional(),
        origen: vine
            .enum(ORIGENES_BONIFICACION)
            .optional()
            .meta({ description: 'mes_gratis, descuento_100, cargo_sin_costo o canje' }),
    }),
)

export const listarBonificacionesValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        cliente_id: idEntidad().optional(),
        servicio_id: idEntidad().optional(),
        origen: vine.enum(ORIGENES_BONIFICACION).optional(),
        desde: fechaIso().optional().meta({ description: 'Periodo desde (YYYY-MM-DD)' }),
        hasta: fechaIso().optional().meta({ description: 'Periodo hasta (YYYY-MM-DD)' }),
    }),
)

/*
|--------------------------------------------------------------------------
| Pasarela en línea
|--------------------------------------------------------------------------
*/

export const crearCobroPasarelaValidator = vine.compile(
    vine.object({
        cliente_id: idEntidad(),
        monto: dinero().nullable().optional().meta({
            description: 'Por defecto lo pendiente de las facturas pedidas o de todo el cliente',
        }),
        facturas: vine.array(idEntidad()).optional().meta({ description: 'Facturas a pagar (primero)' }),
        servicio_id: idEntidad().nullable().optional(),
        url_retorno: vine.string().trim().maxLength(2000).nullable().optional().meta({
            description:
                'Adonde el proveedor devuelve al cliente al terminar. Solo orígenes de PASARELA_RETORNO_ORIGENES (422); {cobro_id} se reemplaza por el id del cobro',
        }),
    }),
)

export const listarCobrosPasarelaValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        cliente_id: idEntidad().optional(),
        estado: vine.enum(['pendiente', 'pagado', 'fallido', 'expirado'] as const).optional(),
    }),
)

export const conciliarPasarelaValidator = vine.compile(
    vine.object({
        fecha: fechaIso().optional().meta({ description: 'Día (Guatemala) a conciliar; por defecto ayer' }),
        cuenta_id: idEntidad().nullable().optional().meta({
            description:
                'Cuenta de pasarela a conciliar. Obligatoria si hay varias cuentas activas (422 cuenta_requerida); el cron las recorre todas',
        }),
    }),
)

/*
|--------------------------------------------------------------------------
| Cuentas de pasarela por empresa y proveedor (D0)
|--------------------------------------------------------------------------
*/

const usosPasarela = () => vine.array(vine.enum(['pago_en_linea', 'debito'] as const)).minLength(1)

const camposConfiguracionPasarela = {
    credenciales: vine.record(vine.string().trim().minLength(1).maxLength(500)).nullable().optional().meta({
        description:
            'Claves que declara el adaptador (`GET /pasarelas/proveedores`), p. ej. secret_key. Se guardan cifradas y nunca vuelven en una respuesta',
    }),
    webhook_secreto: vine.string().trim().minLength(1).maxLength(500).nullable().optional().meta({
        description: 'Secreto con el que el proveedor firma sus webhooks (cifrado; nunca vuelve)',
    }),
    opciones: vine
        .record(vine.any())
        .nullable()
        .optional()
        .meta({ description: 'Opciones no secretas que declara el adaptador (api_url, expira_horas…)' }),
}

export const listarCuentasPasarelaValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

export const crearCuentaPasarelaValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional().meta({ description: 'Por defecto la empresa activa' }),
        proveedor: vine.string().trim().minLength(2).maxLength(40).meta({
            description: 'Nombre del adaptador (`GET /pasarelas/proveedores`): recurrente, falsa…',
        }),
        alias: vine.string().trim().minLength(2).maxLength(80),
        proveedor_cobro_id: idEntidad().nullable().optional().meta({
            description: 'Proveedor de cobro (cuenta puente 1.1.10.NN) de la misma empresa',
        }),
        modo: vine
            .enum(['pruebas', 'produccion'] as const)
            .nullable()
            .optional(),
        usos: usosPasarela().nullable().optional().meta({
            description:
                'pago_en_linea (por defecto) y debito (solo si el adaptador lo permite; 422 debito_no_soportado)',
        }),
        ...camposConfiguracionPasarela,
    }),
)

export const editarCuentaPasarelaValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        alias: vine.string().trim().minLength(2).maxLength(80).nullable().optional(),
        proveedor_cobro_id: idEntidad().nullable().optional(),
        modo: vine
            .enum(['pruebas', 'produccion'] as const)
            .nullable()
            .optional(),
        usos: usosPasarela().nullable().optional(),
        predeterminada_para: vine
            .array(vine.enum(['pago_en_linea', 'debito'] as const))
            .nullable()
            .optional()
            .meta({
                description: 'Usos para los que esta cuenta (activa) es la predeterminada de la empresa',
            }),
        ...camposConfiguracionPasarela,
    }),
)

export const listarConciliacionesValidator = vine.compile(
    vine.object({ ...reglasPaginacion, fecha: fechaIso().optional() }),
)

export const simularPagoFalsaValidator = vine.compile(
    vine.object({
        estado: vine.enum(['pagado', 'fallido'] as const).optional(),
        monto: dinero().optional().meta({ description: 'Simular un pago por otro monto' }),
        notificar: vine.boolean().optional().meta({ description: 'false simula un webhook perdido' }),
    }),
)

export const retirarPlantillaValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(1),
        motivo: motivo(),
    }),
)

export const asignarSinPlantillaValidator = vine.compile(
    vine.object({
        /** el `total` de la vista previa; si cambió, 409 `total_cambiado` */
        total_esperado: vine.number().withoutDecimals().min(0),
    }),
)

export const simularPromesaValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad(),
        canal: vine
            .enum(['portal', 'ia', 'operador', 'supervisor'] as const)
            .optional()
            .meta({ description: 'Por defecto el de la petición (portal/ia por X-Canal) u operador' }),
        vence_en: instanteIso().optional().meta({ description: 'Por defecto: el fin de mañana (Guatemala)' }),
        monto: dinero().optional().meta({
            deprecated: true,
            description:
                'Obsoleto: se ignora. La simulación responde el total vencido que cubriría (monto y facturas)',
        }),
        evaluar_en: instanteIso()
            .optional()
            .meta({ description: 'Simular como si fuera este instante (por defecto ahora)' }),
        reglas_promesa: reglasPromesaSchema().optional().meta({
            description:
                'Reglas a probar sin guardarlas (simulador de la plantilla): se aplican sobre las efectivas del servicio; las claves que falten quedan como están',
        }),
    }),
)

/*
|--------------------------------------------------------------------------
| Cargo único manual y sus catálogos
|--------------------------------------------------------------------------
*/

export const cargoUnicoValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad().nullable().optional().meta({
            description:
                'Servicio del cargo (su empresa, cliente, días de gracia y modo FEL); vencido cuenta para el corte',
        }),
        cliente_id: idEntidad().nullable().optional().meta({
            description:
                'Cliente del cargo: obligatorio sin servicio; con servicio, si viene, debe ser su dueño',
        }),
        empresa_id: idEntidad().nullable().optional().meta({
            description: 'Empresa del cargo sin servicio; por defecto la activa (X-Empresa-Id)',
        }),
        vence_en: fechaIso().nullable().optional().meta({
            description: 'Hoy o después; por defecto hoy + días de gracia del servicio (sin servicio: hoy)',
        }),
        facturable: vine.boolean().nullable().optional().meta({
            description:
                'B11: por defecto lo de sus conceptos; false = cargo no facturable (sin DTE ni IVA, a la cuenta interna 4.3.01; recibo de pago al cobrarlo). Cambiar lo del concepto exige facturas.cargo_no_facturable',
        }),
        lineas: vine
            .array(
                vine.object({
                    concepto_id: idEntidad().meta({
                        description: 'Concepto del catálogo (GET /conceptos-cargo)',
                    }),
                    descripcion: vine.string().trim().maxLength(200).nullable().optional(),
                    cantidad: vine
                        .string()
                        .trim()
                        .regex(/^\d{1,6}(\.\d{1,4})?$/)
                        .optional()
                        .meta({ description: 'Por defecto 1' }),
                    precio_unitario: vine
                        .string()
                        .trim()
                        .regex(/^\d{1,12}(\.\d{1,2})?$/)
                        .meta({
                            description:
                                'Precio bruto con IVA incluido (> 0), hasta 2 decimales; lo regalado va como descuento',
                            examples: ['150.00'],
                        }),
                    producto_id: idEntidad().nullable().optional().meta({
                        description:
                            'Inventario: vende este producto (sale del kardex con su costo de ventas)',
                    }),
                    bodega_id: idEntidad().nullable().optional().meta({
                        description: 'Inventario: bodega de la que sale (obligatoria con producto_id)',
                    }),
                    unidad_id: idEntidad().nullable().optional().meta({
                        description: 'Inventario: la unidad vendida de un producto de serie (cantidad 1)',
                    }),
                    descuentos: vine
                        .array(
                            vine.object({
                                concepto: vine.string().trim().minLength(2).maxLength(200),
                                monto: dinero(),
                            }),
                        )
                        .maxLength(10)
                        .optional()
                        .meta({
                            description: 'Descuentos de la línea (IVA incluido; juntos, hasta su bruto)',
                        }),
                }),
            )
            .minLength(1)
            .maxLength(50),
        motivo_sin_costo_id: idEntidad().nullable().optional().meta({
            description:
                'Solo con total Q0 (obligatorio entonces) y el permiso facturas.cargo_sin_costo (GET /motivos-sin-costo)',
        }),
        motivo_sin_costo_texto: vine.string().trim().maxLength(500).nullable().optional().meta({
            description: 'Explicación del Q0 (obligatoria con motivo_sin_costo_id)',
        }),
        ...reglasOrigenExterno(),
    }),
)

/**
 * `codigo_sistema` de un concepto de cargo: solo lectura. Se acepta en la entrada para responder
 * `422 concepto_de_sistema` si alguien intenta ponerlo, cambiarlo o quitarlo (en vez de ignorarlo en
 * silencio); el mismo valor que ya tiene el concepto pasa.
 */
function codigoSistemaConcepto() {
    return vine.string().trim().maxLength(40).nullable().optional().meta({
        description:
            'Solo lectura: lo fija el sistema (instalacion). Distinto del actual → 422 concepto_de_sistema',
    })
}

export const crearConceptoCargoValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional().meta({
            description: 'Empresa del catálogo; por defecto la activa (X-Empresa-Id)',
        }),
        nombre: vine.string().trim().minLength(2).maxLength(100),
        tipo: vine
            .enum(['producto', 'otro'] as const)
            .optional()
            .meta({ description: 'producto = bien, otro = servicio (DTE); por defecto otro' }),
        cuenta_codigo: vine.string().trim().maxLength(20).nullable().optional().meta({
            description:
                'Cuenta de ingreso imputable del plan (p. ej. 4.1.07); null o ausente = la de siempre de los conceptos. Una propia exige libro.asignar_cuentas (403)',
        }),
        gravable: vine.boolean().optional().meta({ description: 'Lleva IVA (por defecto sí)' }),
        facturable: vine.boolean().optional().meta({
            description:
                'B11: false = cargo no facturable (sin DTE ni IVA, a la cuenta interna); por defecto sí',
        }),
        activo: vine.boolean().optional(),
        codigo_sistema: codigoSistemaConcepto(),
    }),
)

export const editarConceptoCargoValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: vine.string().trim().minLength(2).maxLength(100).optional(),
        tipo: vine.enum(['producto', 'otro'] as const).optional(),
        cuenta_codigo: vine.string().trim().maxLength(20).nullable().optional().meta({
            description:
                'null = la de siempre de los conceptos; ausente = sin cambio. Cambiarla exige libro.asignar_cuentas (403)',
        }),
        gravable: vine.boolean().optional(),
        facturable: vine.boolean().optional(),
        activo: vine.boolean().optional().meta({
            description:
                'false desactiva el concepto; el de sistema no se desactiva (422 concepto_de_sistema)',
        }),
        codigo_sistema: codigoSistemaConcepto(),
    }),
)

export const crearMotivoSinCostoValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional().meta({
            description: 'Empresa del catálogo; por defecto la activa (X-Empresa-Id)',
        }),
        nombre: vine.string().trim().minLength(2).maxLength(100),
        activo: vine.boolean().optional(),
    }),
)

export const editarMotivoSinCostoValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: vine.string().trim().minLength(2).maxLength(100).optional(),
        activo: vine.boolean().optional(),
    }),
)

export const listarCatalogoCargoValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        activo: vine.boolean().optional().meta({ description: 'Solo activos (true) o inactivos' }),
    }),
)

export const periodosFacturablesValidator = vine.compile(
    vine.object({
        hasta: fechaIso().optional().meta({
            description:
                'Solo los periodos que empiezan este día o antes (los 24 anteriores al inicio del servicio siempre van); por defecto todos hasta el 12.º periodo futuro (422 maximo_periodos_futuros si va más allá)',
        }),
    }),
)

export const emitirFacturasPeriodoValidator = vine.compile(
    vine.object({
        periodos: vine.array(fechaIso()).minLength(1).maxLength(60).optional().meta({
            description:
                'Inicios exactos de los periodos a emitir (los de GET periodos-facturables). Uno de periodos o hasta (o ninguno con tramo_inicial cargo_unico). Los anteriores al inicio del servicio o a facturar_desde solo así, con facturas.emitir_periodo_anterior y motivo',
        }),
        hasta: fechaIso().optional().meta({
            description:
                'Emite todos los periodos no emitidos que empiezan este día o antes, desde facturar_desde (nunca los anteriores al inicio ni a facturar_desde). Uno de periodos o hasta',
        }),
        montos: vine
            .array(vine.object({ periodo: fechaIso(), monto: dinero() }))
            .maxLength(60)
            .optional()
            .meta({
                description:
                    'Total a cobrar (con IVA) de periodos elegidos, si difiere del calculado: exige facturas.editar_monto_periodo (422 editar_monto_sin_permiso) y motivo (422 motivo_requerido); mayor que cero (422 monto_positivo). Igual al calculado = sin edición',
            }),
        dias_gracia_corte: vine.number().withoutDecimals().range([0, 90]).nullable().optional().meta({
            description:
                'Decisión del PM 21: días de gracia antes del corte de los periodos pasados (los que empiezan antes de hoy). Quedan en cada factura (dias_gracia_corte y corte_desde = hoy + días) y evaluarEstadoServicio no las cuenta para limitar ni cortar antes de esa fecha. El vencimiento del documento y la mora no cambian. Sin el dato, como siempre',
        }),
        tramo_inicial: vine
            .object({
                modo: vine.enum(['primera_factura', 'cargo_unico'] as const),
                monto: dinero().nullable().optional(),
            })
            .nullable()
            .optional()
            .meta({
                description:
                    'Días entre el inicio del ciclo y la instalación (tramo_inicial de la vista previa): primera_factura (la factura del primer periodo, que debe ir en periodos, cubre desde el inicio del ciclo) o cargo_unico (monto; por defecto monto_proporcional; distinto exige facturas.editar_monto_periodo). Con facturas.emitir_periodo_anterior y motivo',
            }),
        motivo: motivo().nullable().optional().meta({
            description:
                'Por qué se emiten a mano (queda en reglas_snapshot.emision_manual y en la bitácora); obligatorio para un periodo anterior al inicio del servicio o a facturar_desde, y al editar un monto',
        }),
    }),
)

/** `POST /clientes/:id/perfil-fiscal` (B4): tipo de impuesto y «me retiene ISR». */
export const asignarPerfilFiscalValidator = vine.compile(
    vine.object({
        tipo_impuesto: vine.enum(TIPOS_IMPUESTO).meta({
            description:
                'normal, agente_retenedor_iva o exento (exento se guarda, pero la factura sale con IVA hasta tener la frase de exención)',
        }),
        retiene_isr: vine.boolean().meta({ description: 'Casilla «me retiene ISR»' }),
        resolucion_exencion: vine
            .object({
                numero: vine.string().trim().minLength(1).maxLength(60),
                fecha: fechaIso(),
            })
            .nullable()
            .optional()
            .meta({ description: 'Resolución de la SAT: obligatoria con exento; solo va con exento' }),
        nota: vine.string().trim().maxLength(500).nullable().optional(),
        version: vine
            .number()
            .withoutDecimals()
            .min(0)
            .meta({ description: 'version leída (0 si nunca se guardó); si cambió responde 409' }),
    }),
)

/** `GET /clientes/:id/perfil-fiscal/retenciones` (B4): simula lo que se espera retener. */
export const simularRetencionesValidator = vine.compile(
    vine.object({
        total: dinero(),
        empresa_id: idEntidad()
            .optional()
            .meta({ description: 'Empresa que factura; sin ella, la activa (X-Empresa-Id)' }),
    }),
)

/** B11: `GET /recibos` (reporte «Cobros en cajas sin factura»). */
export const listarRecibosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        desde: fechaIso().optional(),
        hasta: fechaIso().optional(),
        caja_id: idEntidad().optional(),
        cliente_id: idEntidad().optional(),
        motivo: vine.enum(['caja_sin_factura', 'cargo_no_facturable'] as const).optional(),
    }),
)

/*
|--------------------------------------------------------------------------
| Devolución de saldo a favor (B5 del plan de contabilidad)
|--------------------------------------------------------------------------
*/

export const devolverSaldoValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional().meta({
            description: 'Empresa del saldo a favor (por defecto la activa); el saldo es por empresa',
        }),
        // hasta el saldo a favor del cliente en la empresa (422 devolucion_excede_saldo)
        monto: dinero(),
        metodo: vine.enum(['transferencia', 'cheque'] as const),
        cuenta_bancaria_id: idEntidad().meta({
            description: 'Cuenta bancaria propia de la empresa de la que sale',
        }),
        referencia: vine.string().trim().minLength(1).maxLength(100).meta({
            description: 'Número de transferencia o de cheque; único por cuenta y método entre las vigentes',
        }),
        motivo: motivo(),
        fecha: fechaIso()
            .nullable()
            .optional()
            .meta({ description: 'Fecha contable (hoy por defecto; no futura)' }),
    }),
)

export const anularDevolucionValidator = vine.compile(vine.object({ motivo: motivo() }))

export const listarDevolucionesValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        cliente_id: idEntidad().optional(),
        estado: vine.enum(['vigente', 'anulada'] as const).optional(),
    }),
)

/** `GET /iptv/abonados/:id/estado-cuenta` (Nodo, `contratos/nodo-iptv.md` §4.2): comprobaciones opcionales. */
export const estadoCuentaIptvValidator = vine.compile(
    vine.object({
        cliente_id: idEntidad().optional().meta({
            description: 'Si viene y no es el cliente del servicio: 422 `servicio_no_coincide`',
        }),
        empresa_id: idEntidad().optional().meta({
            description: 'Si viene y no es la de `X-Empresa-Id`: 422 `servicio_no_coincide`',
        }),
    }),
)
