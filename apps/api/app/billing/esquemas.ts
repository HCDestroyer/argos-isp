import { CERTIFICACIONES_PAGO, MOTIVOS_NO_CERTIFICAR } from '#billing/certificacion_caja'
import { ACCIONES_FEL, MODOS_FEL } from '#fiscal/fel/accion'
import { ACCIONES_FACTURA, GRUPOS_ACCION } from '#billing/factura_acciones'
import { PESTANAS_FACTURAS } from '#billing/facturas_filtros'
import {
    Dinero,
    auditable,
    booleano,
    definirEsquema,
    entero,
    enumerado,
    fecha,
    id,
    instante,
    jsonLibre,
    lista,
    nulable,
    objeto,
    texto,
} from '#shared/openapi/esquemas'
import { ESTADOS_SERVICIO, METODOS_PAGO } from '#shared/eventos'
import { NOMBRES_REGLA, REGLAS_CUMPLIMIENTO } from '#billing/promesas'
import { ORIGENES_EXTERNOS } from '#inventario/origen_externo'
import { ESTADOS_PERIODO, MOTIVOS_NO_EMITIBLE } from '#billing/periodos_facturables'
import { TIPOS_IMPUESTO } from '#billing/perfil_fiscal'
import { ESTADOS_SAT_PAGO, TIPOS_PROCEDENCIA } from '#billing/pagos'
import { ACCIONES_PAGO, GRUPOS_ACCION_PAGO } from '#billing/pago_acciones'

/** Enumerado que también admite null (null dentro de `enum`, como `regla` de EvaluacionPromesa). */
function enumeradoNulable(valores: readonly string[]) {
    return { type: ['string', 'null'], enum: [...valores, null] } as const
}

/**
 * Schemas de respuesta del módulo billing. Dinero siempre como string decimal (`Dinero`).
 */

const limitesCanal = objeto({
    permitido: booleano,
    requiere_aprobacion: { ...booleano, description: 'true → la promesa queda pendiente_aprobacion' },
    plazo_max_dias: nulable(entero),
    max_por_periodo: nulable(entero),
    deuda_maxima: nulable(Dinero),
})

export const ReglasPromesa = definirEsquema(
    'ReglasPromesa',
    objeto(
        {
            habilitadas: booleano,
            max_por_periodo: { ...entero, description: 'Promesas por periodo de facturación' },
            max_por_periodo_buen_historial: {
                ...entero,
                description: 'Máximo si el cumplimiento reciente es >= buen_historial_pct',
            },
            buen_historial_pct: entero,
            historial_ventana: { ...entero, description: 'Últimas N promesas para medir el cumplimiento' },
            plazo_max_dias: entero,
            no_exceder_siguiente_facturacion: booleano,
            deuda_maxima: nulable(Dinero),
            abono_inicial_pct: {
                ...entero,
                description: 'Porcentaje de la deuda a pagar antes de la promesa',
            },
            antiguedad_minima_dias: entero,
            cumplimiento_minimo_pct: nulable(entero),
            bloqueo_tras_incumplida_dias: entero,
            mismas_reglas_ia_operador: {
                ...booleano,
                description:
                    'Mismas reglas para IA y operador: true → el canal ia usa exactamente los límites efectivos de operador (se ignora canales.ia). Por defecto false. Siempre viene en la respuesta',
            },
            canales: objeto({
                portal: limitesCanal,
                ia: limitesCanal,
                operador: limitesCanal,
                supervisor: limitesCanal,
            }),
            reconexion_temporal: {
                ...objeto({
                    permitida: {
                        ...booleano,
                        description: 'Apagada por defecto: cada empresa la activa (contrato Iris 0.6.0 §7.3)',
                    },
                    max_por_periodo: {
                        ...entero,
                        description:
                            'Reconexiones temporales por periodo de facturación y servicio, aparte del cupo de promesas (cuentan en cualquier estado)',
                    },
                    horas_max: {
                        ...entero,
                        description: 'Duración desde que se crea (por defecto 24). Solo con vigencia horas',
                    },
                    vigencia: {
                        ...enumerado(['horas', 'medianoche']),
                        description:
                            'horas (por defecto): vence a horas_max de creada. medianoche: vence la siguiente medianoche de Guatemala (00:00 America/Guatemala, guardada en UTC); si faltan menos de 60 minutos, la del día siguiente. Siempre viene en la respuesta',
                    },
                }),
                description:
                    'Reconexión temporal mientras caja revisa un comprobante pendiente que cubre todo lo vencido. Siempre viene en la respuesta',
            },
        },
        ['reconexion_temporal'],
    ),
)

export const PlantillaFacturacion = definirEsquema(
    'PlantillaFacturacion',
    objeto(
        {
            id,
            nombre: texto,
            ciclo: enumerado(['dia_fijo', 'aniversario']),
            dia: nulable(entero),
            prorrateo: booleano,
            dias_gracia: entero,
            facturas_para_limitar: entero,
            facturas_para_cortar: entero,
            mora_tipo: enumerado(['ninguna', 'fija', 'porcentaje']),
            mora_valor: Dinero,
            mora_recurrente: booleano,
            rechazar_monto_distinto: {
                ...booleano,
                description:
                    'Decisión del PM 14: true = un comprobante cuyo monto no coincide con lo que debe cubrir no se aprueba (422 monto_distinto); false (fábrica) = se aplica como abono y se informa cuánto falta',
            },
            hora_corte: {
                type: 'string',
                pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
                description: 'HH:MM hora de Guatemala',
            },
            certificar_al: enumerado(['emitir', 'pagar', 'nunca']),
            reglas_promesa: ReglasPromesa,
            por_defecto: {
                ...booleano,
                description:
                    'Plantilla de los servicios creados sin plantilla_facturacion_id (a lo sumo una)',
            },
            retirada_en: {
                ...nulable(instante),
                description:
                    'Retirada (POST /plantillas-facturacion/:id/retirar): sigue facturando a sus servicios y no se asigna a nuevos; null si vigente',
            },
            retirada_por: nulable(id),
            motivo_retiro: nulable(texto),
            ...auditable,
        },
        // siempre viene; opcional en el esquema para no romper clientes tipados (decisión del PM 14)
        ['por_defecto', 'rechazar_monto_distinto'],
    ),
)

const porEstadoSinPlantilla = objeto({ activo: entero, limitado: entero, suspendido: entero })

export const ServicioSinPlantilla = definirEsquema(
    'ServicioSinPlantilla',
    objeto({
        servicio_id: id,
        cliente_id: id,
        cliente_nombre: texto,
        empresa_id: id,
        estado: enumerado(['activo', 'limitado', 'suspendido']),
        user_ppp: nulable(texto),
        plan_nombre: texto,
        facturar_desde: {
            ...fecha,
            description:
                'Primer periodo que se le facturaría con esta plantilla si se asigna hoy: el primer inicio de ciclo de hoy en adelante (hoy mismo si hoy empieza un ciclo; nada hacia atrás)',
        },
    }),
)

export const VistaPreviaSinPlantilla = definirEsquema(
    'VistaPreviaSinPlantilla',
    objeto({
        plantilla: objeto({
            id,
            nombre: texto,
            ciclo: enumerado(['dia_fijo', 'aniversario']),
            dia: nulable(entero),
        }),
        total: {
            ...entero,
            description:
                'Servicios activo/limitado/suspendido sin plantilla de la empresa activa y el alcance; va como total_esperado al asignar',
        },
        por_estado: porEstadoSinPlantilla,
        facturar_desde: {
            ...nulable(fecha),
            description:
                'Primer periodo a facturar con la plantilla sin excepciones (dia_fijo); null en aniversario (ver muestra[].facturar_desde)',
        },
        muestra: { ...lista(ServicioSinPlantilla), description: 'Hasta 20 servicios, por id' },
    }),
)

export const AsignacionSinPlantilla = definirEsquema(
    'AsignacionSinPlantilla',
    objeto({
        plantilla_id: id,
        asignados: entero,
        por_estado: porEstadoSinPlantilla,
        facturar_desde: {
            ...lista(fecha),
            description: 'Primeros periodos que se facturarán (distintos, ascendentes)',
        },
    }),
)

export const EstadoFactura = definirEsquema(
    'EstadoFactura',
    enumerado([
        'por_certificar',
        'emitida',
        'parcial',
        'pagada',
        'vencida',
        'anulada',
        'castigada',
        'acreditada',
    ]),
)

export const FacturaLinea = definirEsquema(
    'FacturaLinea',
    objeto(
        {
            id,
            concepto: texto,
            tipo: enumerado(['servicio', 'producto', 'mora', 'otro', 'descuento']),
            cantidad: { type: 'string', description: 'Decimal con hasta 3 decimales' },
            precio_unitario: Dinero,
            gravable: booleano,
            iva: {
                ...Dinero,
                description: 'En una línea descuento, negativo: el IVA de la factura es el del neto',
            },
            total: { ...Dinero, description: 'En una línea descuento, negativo' },
            linea_id: {
                ...nulable(id),
                description: 'Solo en tipo descuento: la línea que descuenta (de la misma factura)',
            },
            descuento: { ...Dinero, description: 'Suma de los descuentos de esta línea (0.00 si no tiene)' },
            cuenta_codigo: {
                ...nulable(texto),
                description:
                    'Cuenta de ingreso de la línea (concepto de un cargo único); null = la de su tipo',
            },
        },
        ['linea_id', 'descuento', 'cuenta_codigo'],
    ),
)

/*
|--------------------------------------------------------------------------
| Perfil fiscal del cliente (lote B4 del plan de contabilidad)
|--------------------------------------------------------------------------
*/

const MOTIVOS_SIN_RETENCION = [
    'cliente_no_retiene',
    'regimen_pequeno_contribuyente',
    'regimen_utilidades',
    'sin_iva',
    'bajo_minimo',
    'sin_localizacion',
] as const

const TipoImpuesto = {
    ...enumerado(TIPOS_IMPUESTO),
    description:
        'normal = se le cobra IVA; agente_retenedor_iva = paga menos y entrega constancia por el 15 % del IVA; exento = por ley no paga IVA (apagado: la factura sale con IVA hasta tener la frase de exención)',
}

export const PerfilFiscalCliente = definirEsquema(
    'PerfilFiscalCliente',
    objeto({
        cliente_id: id,
        tipo_impuesto: TipoImpuesto,
        retiene_isr: {
            ...booleano,
            description: 'Casilla «me retiene ISR»: al cobrar se espera su constancia',
        },
        resolucion_exencion: {
            ...nulable(objeto({ numero: texto, fecha })),
            description: 'Resolución de la SAT que respalda la exención (obligatoria con exento)',
        },
        nota: nulable(texto),
        version: {
            ...entero,
            minimum: 0,
            description: 'Control optimista: envíala al asignar (0 = nunca se guardó: Normal)',
        },
        actualizado_por: nulable(id),
        actualizado_en: nulable(instante),
        exencion: {
            ...objeto({
                disponible: booleano,
                motivo: nulable(enumerado(['exencion_sin_frase'])),
            }),
            description:
                'Si la exención se aplica hoy en las facturas: apagada (exencion_sin_frase) hasta que la empresa tenga la frase de exención del contador',
        },
    }),
)

export const RetencionEsperada = definirEsquema(
    'RetencionEsperada',
    objeto({
        impuesto: enumerado(['iva', 'isr']),
        codigo: {
            ...texto,
            description: 'Retención recibida del catálogo fiscal (RET_IVA_ESP, RET_ISR_OPC)',
        },
        base: { ...Dinero, description: 'IVA de la factura (iva) o lo facturado sin IVA (isr)' },
        tasa: { ...texto, description: 'Porcentaje aplicado (en ISR, el del tramo)' },
        monto: Dinero,
    }),
)

export const PerfilFiscalFactura = definirEsquema(
    'PerfilFiscalFactura',
    objeto({
        tipo_impuesto: TipoImpuesto,
        retiene_isr: booleano,
        exento_aplicado: {
            ...booleano,
            description: 'La factura salió sin IVA por la exención (hoy siempre false: exención apagada)',
        },
        motivo_exento: nulable(enumerado(['exencion_sin_frase'])),
        regimen: { ...nulable(texto), description: 'Régimen de la empresa en la fecha de la factura' },
        retenciones: lista(RetencionEsperada),
        sin_retencion: {
            ...lista(
                objeto({ impuesto: enumerado(['iva', 'isr']), motivo: enumerado(MOTIVOS_SIN_RETENCION) }),
            ),
            description: 'Por qué no se espera retención de cada impuesto',
        },
        total_retenciones: Dinero,
        a_recibir: { ...Dinero, description: 'Total − retenciones: lo que debe llegar en dinero' },
    }),
)

export const RetencionFacturaPendiente = definirEsquema(
    'RetencionFacturaPendiente',
    objeto({
        factura_id: id,
        empresa_id: id,
        total: Dinero,
        pendiente: Dinero,
        fuente: {
            ...enumerado(['factura', 'perfil_actual']),
            description:
                'factura = instantánea guardada al emitir; perfil_actual = factura anterior al perfil fiscal, calculada con el perfil de hoy',
        },
        retencion_iva: Dinero,
        retencion_isr: Dinero,
        total_retenciones: Dinero,
        a_recibir: { ...Dinero, description: 'Pendiente − retenciones (nunca negativo)' },
    }),
)

/** B11: un abono vigente de la factura («abonó Q 100.00 el 12 oct en Caja Central»). */
export const AbonoFactura = definirEsquema(
    'AbonoFactura',
    objeto({
        pago_id: id,
        monto: { ...Dinero, description: 'Lo que este pago le aplicó a la factura' },
        fecha: { ...instante, description: 'Cuándo se registró el pago (UTC)' },
        caja_id: nulable(id),
        caja_nombre: { ...nulable(texto), description: 'Caja donde se cobró (null si no fue en caja)' },
    }),
)

export const Factura = definirEsquema(
    'Factura',
    objeto(
        {
            id,
            empresa_id: {
                ...id,
                description: 'Empresa (NIT) del documento (multiempresa)',
            },
            empresa_nombre: { ...texto, description: 'Nombre comercial de la empresa que emite' },
            cliente_id: id,
            cliente_nombre: texto,
            servicio_id: nulable(id),
            periodo: fecha,
            clave_unica: texto,
            emitida_en: instante,
            vence_en: fecha,
            estado: EstadoFactura,
            subtotal: Dinero,
            iva: Dinero,
            total: Dinero,
            pagado: {
                ...Dinero,
                description: 'Lo cubierto de la factura: pagos, saldos a favor y notas de crédito',
            },
            acreditado: {
                ...Dinero,
                description: 'Parte de pagado que viene de notas de crédito (saldo = total − pagado)',
            },
            fel_uuid: { ...nulable(texto), description: 'Autorización (UUID SAT) del DTE vigente' },
            fel_serie: nulable(texto),
            fel_numero: nulable(texto),
            fel_estado: {
                ...nulable(texto),
                description:
                    'Estado del DTE vigente (o del último rechazado): pendiente, certificado, error_temporal, rechazado, contingencia, anulacion_pendiente, anulado',
            },
            dte_id: { ...nulable(id), description: 'DTE vigente (GET /dte/:id)' },
            fel_error: { ...nulable(texto), description: 'Error visible del DTE (SAT, receptor_requerido…)' },
            fel_modo: {
                ...enumerado([...MODOS_FEL]),
                description: 'Modo FEL de la empresa de la factura (desactivada sin configuración)',
            },
            fel_accion: {
                ...enumerado([...ACCIONES_FEL]),
                description:
                    'Qué le toca en la FEL (primero se cobra y después se certifica): ninguna (desactivada, anulada, ' +
                    'en cero o ya certificada), automatica (DTE en curso, o cubierta con FEL obligatoria), al_cobrar ' +
                    '(aviso sin cubrir: se certifica al cobrarla), certificar_opcional (FEL opcional, cubierta y sin DTE)',
            },
            aviso_cobro: {
                ...booleano,
                description:
                    'Aviso de cobro (certificar_al = pagar): su IVA está en 2.1.11 hasta certificarse',
            },
            no_fiscal: {
                ...nulable(enumerado(['caja_sin_factura', 'cargo_no_facturable'])),
                description:
                    'B11: fuera de la SAT (cobrada solo en cajas sin factura, o cargo no facturable): no se certifica; el panel la muestra «Pagada · Recibo #N»',
            },
            recibo_numero: {
                ...nulable(entero),
                description:
                    'B11: número del recibo de pago vigente de un pago aplicado (o null; el panel dice «Pagada · Recibo #N»)',
            },
            recibo_anulado_numero: {
                ...nulable(entero),
                description:
                    'B11: número del último recibo de pago anulado de un pago que tocó la factura (o null); el panel dice «Pendiente · Recibo #122 anulado»',
            },
            abonos: {
                ...lista(AbonoFactura),
                description:
                    'B11: abonos vigentes (pagos no anulados aplicados), del más antiguo al más reciente: monto, fecha UTC y caja',
            },
            certificar_al: nulable(enumerado(['emitir', 'pagar', 'nunca'])),
            tipo_dte: { ...nulable(texto), description: 'FACT, FPEQ… (null sin FEL)' },
            tipo: {
                ...enumerado(['servicio', 'mora']),
                description: 'servicio = factura del periodo; mora = recargo por vencimiento de otra factura',
            },
            factura_origen_id: { ...nulable(id), description: 'Factura que originó la mora' },
            vencida_en: { ...nulable(instante), description: 'Cuándo se marcó vencida' },
            anulada_en: { ...nulable(instante), description: 'Cuándo se anuló' },
            motivo_anulacion: nulable(texto),
            cargo_unico: {
                ...booleano,
                description: 'Cargo único manual (POST /facturas/cargo-unico, clave_unica cargo-<uuid>)',
            },
            motivo_sin_costo_id: {
                ...nulable(id),
                description: 'Cargo en Q0: motivo del catálogo (GET /motivos-sin-costo)',
            },
            motivo_sin_costo_nombre: nulable(texto),
            motivo_sin_costo_texto: { ...nulable(texto), description: 'Explicación del cargo en Q0' },
            origen: {
                ...nulable(texto),
                description:
                    'Sistema de origen de una factura importada (mikrowisp, smartisp…); null si la emitió ArgosIsp',
            },
            id_externo: { ...nulable(texto), description: 'Id de la factura en su sistema de origen' },
            origen_externo_tipo: {
                ...nulable(enumerado(ORIGENES_EXTERNOS)),
                description:
                    'Sistema externo que originó el cargo: iris_orden = orden de trabajo de Iris (POST /facturas/cargo-unico con origen_tipo)',
            },
            origen_externo_id: {
                ...nulable(texto),
                description: 'Id en el sistema externo (UUID de la orden de Iris)',
            },
            sustituida_por: {
                ...nulable(id),
                description:
                    'Factura nueva que sustituyó a esta (POST /facturas/:id/sustituir); null si no fue sustituida',
            },
            sustituye_a: {
                ...nulable(id),
                description: 'Factura original que esta sustituye; null si no es una sustituta',
            },
            dias_gracia_corte: {
                ...nulable(entero),
                description:
                    'Decisión del PM 21: días de gracia antes del corte que escribió quien emitió este mes pasado; null si no se escribieron',
            },
            corte_desde: {
                ...nulable(fecha),
                description:
                    'Desde este día la factura cuenta para limitar o cortar (emisión + dias_gracia_corte); null = desde que vence',
            },
            perfil_fiscal: {
                ...nulable(PerfilFiscalFactura),
                description:
                    'Perfil fiscal del cliente al emitir (tipo de impuesto, ISR, exención y retenciones esperadas); null en las facturas anteriores',
            },
            ...auditable,
        },
        [
            'perfil_fiscal',
            'dias_gracia_corte',
            'corte_desde',
            'sustituida_por',
            'sustituye_a',
            'origen_externo_tipo',
            'origen_externo_id',
            'tipo',
            'factura_origen_id',
            'vencida_en',
            'anulada_en',
            'motivo_anulacion',
            'cargo_unico',
            'motivo_sin_costo_id',
            'motivo_sin_costo_nombre',
            'motivo_sin_costo_texto',
            'cliente_nombre',
            'acreditado',
            'origen',
            'id_externo',
            'empresa_nombre',
            'dte_id',
            'fel_error',
            'aviso_cobro',
            'certificar_al',
            'tipo_dte',
            'no_fiscal',
            'recibo_numero',
            'recibo_anulado_numero',
            'abonos',
        ],
    ),
)

export const ConceptoCargo = definirEsquema(
    'ConceptoCargo',
    objeto(
        {
            id,
            empresa_id: id,
            nombre: texto,
            tipo: {
                ...enumerado(['producto', 'otro']),
                description: 'producto = bien, otro = servicio (DTE)',
            },
            cuenta_codigo: {
                ...texto,
                description:
                    'Cuenta de ingreso que usa hoy: la propia o, si sigue la de siempre, la de siempre de los conceptos de su empresa',
            },
            cuenta_nombre: nulable(texto),
            cuenta_propia: {
                ...booleano,
                description: 'Cuentas de ingreso: true = cuenta propia; false = sigue la de siempre',
            },
            gravable: { ...booleano, description: 'Lleva IVA (incluido en el precio)' },
            facturable: {
                ...booleano,
                description:
                    'B11: false = cargo no facturable: cobro de control sin DTE ni IVA, a la cuenta interna 4.3.01; se cubre con un recibo de pago',
            },
            activo: {
                ...booleano,
                description: 'Uno inactivo no se usa en cargos nuevos (el de sistema no se desactiva)',
            },
            codigo_sistema: {
                ...nulable(enumerado(['instalacion'])),
                description:
                    'Código fijo de un concepto que el sistema reconoce (instalacion = el sembrado de instalación de la empresa, uno por empresa); null en los demás. No se cambia, no se quita ni se asigna a otro concepto',
            },
            ...auditable,
        },
        // B11 y cuentas de ingreso: siempre vienen; opcionales para no romper clientes tipados
        ['facturable', 'cuenta_propia'],
    ),
)

export const MotivoSinCosto = definirEsquema(
    'MotivoSinCosto',
    objeto({
        id,
        empresa_id: id,
        nombre: texto,
        activo: { ...booleano, description: 'Uno inactivo no se usa en cargos nuevos' },
        ...auditable,
    }),
)

export const NotaCredito = definirEsquema(
    'NotaCredito',
    objeto(
        {
            id,
            empresa_id: { ...id, description: 'Empresa de la factura (multiempresa)' },
            factura_id: id,
            cliente_id: id,
            cliente_nombre: texto,
            servicio_id: nulable(id),
            fecha: { ...fecha, description: 'Fecha contable (Guatemala)' },
            subtotal: Dinero,
            iva: { ...Dinero, description: 'IVA acreditado, proporcional al de la factura' },
            monto: { ...Dinero, description: 'subtotal + iva' },
            motivo: texto,
            asiento_id: {
                ...nulable(id),
                description: 'Asiento nota_credito (Debe ingresos/IVA, Haber CxC)',
            },
            created_by: nulable(id),
            created_by_nombre: nulable(texto),
            created_at: instante,
            anulada_en: {
                ...nulable(instante),
                description:
                    'Anulada porque la SAT rechazó su NCRE en definitivo (fase 3); null si sigue vigente',
            },
            dte_id: {
                ...nulable(id),
                description:
                    'Su NCRE (GET /dte/:id): la vigente o la última rechazada; null en una nota interna',
            },
            fel_estado: {
                ...nulable(texto),
                description:
                    'Estado de su NCRE: pendiente, enviando, certificado, error_temporal, rechazado, contingencia, anulacion_pendiente, anulado',
            },
            fel_uuid: { ...nulable(texto), description: 'Autorización (UUID SAT) de su NCRE' },
            fel_serie: nulable(texto),
            fel_numero: nulable(texto),
            fel_error: { ...nulable(texto), description: 'Error visible de su NCRE (SAT…)' },
        },
        [
            'empresa_id',
            'anulada_en',
            'dte_id',
            'fel_estado',
            'fel_uuid',
            'fel_serie',
            'fel_numero',
            'fel_error',
        ],
    ),
)

/** Datos fiscales del emisor de una factura (su empresa): lo que FEL necesita (semana 5). */
export const EmisorFactura = definirEsquema(
    'EmisorFactura',
    objeto({
        empresa_id: id,
        nit: nulable(texto),
        razon_social: nulable(texto),
        nombre_comercial: texto,
        direccion_fiscal: nulable(texto),
        municipio: nulable(texto),
        departamento: nulable(texto),
        correo: nulable(texto),
        regimen_isr: {
            ...nulable(
                enumerado(['sujeto_pagos_trimestrales', 'retencion_definitiva', 'pequeno_contribuyente']),
            ),
            description: 'Régimen ISR del emisor (frases de FEL)',
        },
        codigo_establecimiento: nulable(entero),
    }),
)

export const FacturaPagoAplicado = definirEsquema(
    'FacturaPagoAplicado',
    objeto({
        aplicacion_id: id,
        pago_id: id,
        cobro_id: { ...nulable(id), description: 'Cobro repartido del pago (multiempresa); null si no' },
        monto: { ...Dinero, description: 'Lo aplicado de ese pago a esta factura' },
        pago_monto: { ...Dinero, description: 'Monto total del pago' },
        metodo: texto,
        referencia: nulable(texto),
        estado: {
            ...texto,
            description:
                'Estado del pago (registrado, anulado…): una aplicación de un pago anulado ya no cuenta',
        },
        historico: { ...booleano, description: 'Pago histórico importado (sin caja ni banco)' },
        aplicado_en: instante,
    }),
)

export const FacturaAsiento = definirEsquema(
    'FacturaAsiento',
    objeto({
        id,
        fecha,
        origen_tipo: enumerado(['factura', 'mora']),
        descripcion: texto,
        diario: { ...nulable(texto), description: 'Código del diario (VEN…)' },
        numero: { ...nulable(entero), description: 'Número en su diario y año' },
        total: { ...Dinero, description: 'Σ debe del asiento' },
        reversa_de: { ...nulable(id), description: 'Asiento que este revierte' },
        revertido_por: { ...nulable(id), description: 'Reverso de este asiento, si lo hay' },
    }),
)

const DocumentoFactura = enumerado(['factura_sat', 'aviso_cobro', 'recibo', 'factura'])

export const AccionFactura = definirEsquema(
    'AccionFactura',
    objeto({
        accion: enumerado([...ACCIONES_FACTURA]),
        grupo: {
            ...enumerado([...GRUPOS_ACCION]),
            description: 'principal (barra), corregir, documento y cuidado (menú «Más»)',
        },
        permiso: { ...texto, description: 'Permiso que la habilita (el usuario lo tiene)' },
        permitida: booleano,
        motivo: {
            ...nulable(objeto({ codigo: texto, texto })),
            description: 'Por qué no se puede (null si se puede): codigo estable y texto para la persona',
        },
        detalle: { ...nulable(texto), description: 'Si se puede: aclaración («hasta el 31 ene 2027»)' },
    }),
)

export const FacturaDetalle = definirEsquema('FacturaDetalle', {
    allOf: [
        Factura,
        objeto(
            {
                lineas: lista(FacturaLinea),
                reglas_snapshot: jsonLibre,
                notas_credito: { ...lista(NotaCredito), description: 'Notas de crédito de la factura' },
                emisor: {
                    ...EmisorFactura,
                    description: 'Empresa que emite la factura con sus datos fiscales (FEL)',
                },
                pagos: {
                    ...lista(FacturaPagoAplicado),
                    description: 'Pagos aplicados a la factura, en orden (también los de pagos anulados)',
                },
                asientos: {
                    ...lista(FacturaAsiento),
                    description:
                        'Asientos de la factura (origen factura o mora), los reversos incluidos; vacío en una importada sin asiento o por certificar',
                },
                diferencia_cobro_tope: {
                    ...nulable(Dinero),
                    description:
                        'Tope vigente de la empresa para POST /pagos/:id/cerrar-diferencia (diferencia_cobro_tope); null sin localización',
                },
                acciones: {
                    ...lista(AccionFactura),
                    description:
                        'Solo en GET /facturas/:id: qué puede hacer quien la ve y por qué no (tablero PlanFacturaAcciones). Lo que su rol no permite no aparece',
                },
                anulable_hasta: {
                    ...nulable(fecha),
                    description:
                        'Solo en GET /facturas/:id: último día para anular el DTE en la SAT (null sin DTE certificado)',
                },
                nota_hasta: {
                    ...nulable(fecha),
                    description:
                        'Solo en GET /facturas/:id: último día de la ventana de notas de crédito (null sin DTE certificado)',
                },
                documento: {
                    ...DocumentoFactura,
                    description:
                        'Solo en GET /facturas/:id: lo que sale al imprimir o enviar (GET /facturas/:id/pdf): factura_sat, aviso_cobro, recibo o factura',
                },
            },
            ['notas_credito', 'emisor', 'acciones', 'anulable_hasta', 'nota_hasta', 'documento'],
        ),
    ],
})

const BloqueoCorrida = objeto({
    empresa_id: id,
    tipo: enumerado(['global', 'ventas', 'compras', 'impuestos', 'duro']),
    hasta: { ...nulable(fecha), description: 'Bloqueo vigente de ese tipo' },
    fecha: { ...fecha, description: 'Fecha contable que quedó bajo el bloqueo' },
    documentos: { type: 'integer', description: 'Servicios o facturas que no se contabilizaron' },
    ejemplos: { ...lista(id), description: 'Los primeros 20 ids' },
})

const camposBloqueo = {
    bloqueados: {
        type: 'integer',
        description:
            'Documentos que no se contabilizaron por un bloqueo del libro; se reintentan en la siguiente corrida',
    },
    bloqueos: {
        ...lista(BloqueoCorrida),
        description: 'Detalle por empresa y tipo de bloqueo (también va en libro.proceso_bloqueado)',
    },
}

/**
 * Decisión del PM (19 oct): lo que antes era una factura de Q0 (mes gratis, descuento del 100 %, cargo
 * único sin costo, canje). Registro interno: sin CxC, IVA, DTE, folio ni documento para el cliente.
 */
export const Bonificacion = definirEsquema(
    'Bonificacion',
    objeto(
        {
            id,
            empresa_id: id,
            cliente_id: id,
            servicio_id: nulable(id),
            periodo: fecha,
            clave_unica: {
                ...texto,
                description:
                    'servicio_id-periodo (ocupa el periodo: el cron no lo vuelve a facturar) o cargo-<uuid>',
            },
            concepto: texto,
            origen: enumerado(['mes_gratis', 'descuento_100', 'cargo_sin_costo', 'canje']),
            bruto: { ...Dinero, description: 'Valor con IVA de lo entregado sin cobrar' },
            base: { ...Dinero, description: 'Sin IVA: monto del asiento 5.1.01 / ingreso' },
            lineas: lista(
                objeto(
                    {
                        concepto: texto,
                        tipo: texto,
                        cantidad: texto,
                        precio_unitario: Dinero,
                        gravable: booleano,
                        iva: Dinero,
                        total: Dinero,
                        cuenta_codigo: texto,
                    },
                    ['cuenta_codigo'],
                ),
            ),
            motivo_id: id,
            motivo_nombre: texto,
            motivo_texto: texto,
            canje_id: nulable(id),
            asiento_id: id,
            origen_externo_tipo: {
                ...nulable(enumerado(ORIGENES_EXTERNOS)),
                description:
                    'Sistema externo que originó el cargo: iris_orden = orden de trabajo de Iris (POST /facturas/cargo-unico con origen_tipo)',
            },
            origen_externo_id: {
                ...nulable(texto),
                description: 'Id en el sistema externo (UUID de la orden de Iris)',
            },
            created_at: instante,
        },
        ['origen_externo_tipo', 'origen_externo_id'],
    ),
)

export const CargoUnicoEmitido = definirEsquema(
    'CargoUnicoEmitido',
    objeto({
        documento: {
            ...enumerado(['factura', 'bonificacion']),
            description: 'bonificacion si el total quedó en Q0 (decisión del PM: nunca una factura de Q0)',
        },
        factura: nulable(FacturaDetalle),
        bonificacion: nulable(Bonificacion),
    }),
)

export const CorridasFacturacion = definirEsquema(
    'CorridasFacturacion',
    objeto({
        empresa_id: id,
        procesos: lista(
            objeto({
                proceso: enumerado(['facturas.generar', 'facturas.vencer_pendientes']),
                corrida_en: { ...nulable(instante), description: 'null = aún no corrió para la empresa' },
                actor_tipo: nulable(texto),
                canal: nulable(texto),
                hasta: nulable(fecha),
                bloqueados: {
                    type: 'integer',
                    description:
                        'Documentos de la empresa que la corrida no contabilizó por un bloqueo del libro',
                },
                bloqueos: { ...lista(BloqueoCorrida), description: 'Solo los de la empresa' },
                resultado: {
                    ...nulable(jsonLibre),
                    description:
                        'Solo de la empresa: facturas.generar → generadas, omitidas, bonificadas, errores, bloqueados, bloqueos; facturas.vencer_pendientes → vencidas, moras, errores, bloqueados, bloqueos. null si una corrida anterior de varias empresas no lo separaba',
                },
            }),
        ),
    }),
)

export const ResultadoGeneracion = definirEsquema(
    'ResultadoGeneracion',
    objeto(
        {
            generadas: entero,
            omitidas: { type: 'integer', description: 'Ya tenían factura del periodo' },
            facturas: lista(id),
            bonificadas: {
                type: 'integer',
                description: 'Periodos en cero registrados como bonificación (nunca una factura de Q0)',
            },
            bonificaciones: lista(id),
            errores: { type: 'integer', description: 'Servicios que no se pudieron facturar (ver log)' },
            ...camposBloqueo,
        },
        ['errores', 'bonificadas', 'bonificaciones', 'bloqueados', 'bloqueos'],
    ),
)

export const ResultadoVencimiento = definirEsquema(
    'ResultadoVencimiento',
    objeto({
        vencidas: { type: 'integer', description: 'Facturas que pasaron a vencida' },
        moras: { type: 'integer', description: 'Recargos de mora creados' },
        errores: { type: 'integer', description: 'Facturas que no se pudieron procesar (ver log)' },
        ...camposBloqueo,
    }),
)

export const ResultadoCorte = definirEsquema(
    'ResultadoCorte',
    objeto({
        horas: { ...lista(texto), description: 'Horas de corte procesadas (HH:MM; * = corte manual)' },
        evaluados: { type: 'integer', description: 'Servicios evaluados' },
        cambiados: { type: 'integer', description: 'Servicios que cambiaron de estado' },
        errores: { type: 'integer', description: 'Servicios que no se pudieron evaluar (ver log)' },
        vencimiento: nulable(ResultadoVencimiento),
    }),
)

export const AplicacionPago = definirEsquema(
    'AplicacionPago',
    objeto(
        {
            factura_id: id,
            monto: Dinero,
            cliente_id: {
                ...id,
                description: 'Dueño de la factura (pago de terceros: puede no ser el pagador)',
            },
            cliente_nombre: texto,
        },
        ['cliente_id', 'cliente_nombre'],
    ),
)

export const ServicioEvaluado = definirEsquema(
    'ServicioEvaluado',
    objeto({
        servicio_id: id,
        // un pendiente de instalación sale tal cual (p. ej. al pagar su cargo único anticipado)
        de: enumerado([...ESTADOS_SERVICIO]),
        estado: enumerado([...ESTADOS_SERVICIO]),
        cambiado: booleano,
        motivo: texto,
    }),
)

export const NotaCreditoEmitida = definirEsquema('NotaCreditoEmitida', {
    allOf: [
        NotaCredito,
        objeto({
            factura: { ...FacturaDetalle, description: 'La factura con su nuevo saldo y estado' },
            servicios: {
                ...lista(ServicioEvaluado),
                description: 'Cómo quedó el servicio de la factura (reactivación inmediata)',
            },
        }),
    ],
})

export const SustitucionFactura = definirEsquema(
    'SustitucionFactura',
    objeto({
        original: {
            ...FacturaDetalle,
            description: 'La factura sustituida (anulada o acreditada por completo)',
        },
        nueva: { ...FacturaDetalle, description: 'La factura nueva del mismo periodo' },
        tipo: enumerado(['anulacion', 'nota_credito']),
        nota_credito_id: { ...nulable(id), description: 'La nota (NCRE) que acreditó la original' },
    }),
)

const TIPOS_ARCHIVO_COMPROBANTE = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const

const camposComprobantePago = {
    id: { ...id, description: 'Comprobante del pago (billing.pagos_comprobantes); se pasa al reemplazar' },
    adjunto_id: { ...id, description: 'Archivo subido con POST /pagos/adjuntos' },
    nombre: { ...nulable(texto), description: 'Nombre original del archivo' },
    tipo: {
        ...enumerado(TIPOS_ARCHIVO_COMPROBANTE),
        description: 'Tipo decidido por el contenido (firma), no por la extensión',
    },
    tamano: { ...entero, description: 'Bytes' },
    sha256: { ...texto, description: 'Huella sha256 del archivo' },
    origen: {
        ...enumerado(['cobro', 'despues', 'reemplazo']),
        description: 'cobro: adjuntado al cobrar; despues: agregado después; reemplazo: reemplazó a otro',
    },
    subido_por: { ...nulable(id), description: 'Usuario que lo adjuntó' },
    subido_por_nombre: { ...nulable(texto), description: 'Nombre de quien lo adjuntó' },
    subido_en: instante,
    reemplaza_id: { ...nulable(id), description: 'Solo en un reemplazo: el comprobante que reemplazó' },
    motivo: { ...nulable(texto), description: 'Solo en un reemplazo: por qué se reemplazó' },
}

export const ComprobantePago = definirEsquema('ComprobantePago', objeto(camposComprobantePago))

export const ComprobantePagoAnterior = definirEsquema(
    'ComprobantePagoAnterior',
    objeto({
        ...camposComprobantePago,
        reemplazado_por_id: { ...id, description: 'El comprobante que lo reemplazó' },
    }),
)

export const AdjuntoPago = definirEsquema(
    'AdjuntoPago',
    objeto({
        adjunto_id: {
            ...id,
            description: 'Se pasa en POST /pagos (comprobante_adjunto_id) o en /pagos/:id/comprobante',
        },
        nombre: nulable(texto),
        tipo: enumerado(TIPOS_ARCHIVO_COMPROBANTE),
        tamano: { ...entero, description: 'Bytes' },
        sha256: texto,
    }),
)

export const Pago = definirEsquema(
    'Pago',
    objeto(
        {
            id,
            empresa_id: {
                ...id,
                description: 'Empresa (NIT) del documento (multiempresa)',
            },
            cobro_id: {
                ...nulable(id),
                description:
                    'Cobro de caja repartido por empresa (GET /cobros/:id); null si no vino de un cobro',
            },
            pagos: {
                type: 'array',
                items: { $ref: '#/components/schemas/Pago' },
                description:
                    'Solo al registrar (POST /pagos): todos los pagos del cobro, uno por empresa; la raíz es el primero',
            },
            cliente_id: id,
            cliente_nombre: { ...texto, description: 'Nombre del pagador' },
            cliente_codigo: { ...texto, description: 'Código estable del pagador (C-000233)' },
            metodo: enumerado([...METODOS_PAGO]),
            monto: {
                ...Dinero,
                description:
                    'Lo que el pago aplica a la deuda (efectivo o depósito + constancias de retención)',
            },
            comision: Dinero,
            retenido: {
                ...Dinero,
                description:
                    'Parte del monto cubierta con constancias de retención del cliente (fase 5): a caja o banco entró monto − comision − retenido',
            },
            constancias: {
                ...lista(
                    objeto({
                        impuesto: enumerado(['iva', 'isr']),
                        impuesto_codigo: texto,
                        numero: texto,
                        fecha,
                        monto: Dinero,
                    }),
                ),
                description: 'Constancias de retención recibidas con el pago (1.1.05 IVA, 1.1.06 ISR)',
            },
            por_recibir: {
                ...lista(
                    objeto({
                        id,
                        impuesto: enumerado(['iva', 'isr']),
                        impuesto_codigo: texto,
                        monto: Dinero,
                    }),
                ),
                description:
                    'B10: retenciones del pago cuya constancia aún no llega (no entran a la declaración); al llegar pasan a constancias',
            },
            referencia: nulable(texto),
            caja_id: nulable(id),
            caja_nombre: { ...nulable(texto), description: 'Nombre de la caja; null sin caja' },
            turno_id: { ...nulable(id), description: 'Turno de la caja abierto al cobrar; null sin turno' },
            cajero_id: {
                ...nulable(id),
                description:
                    'Quién registró el cobro (= registrado_por); null si fue el sistema o el cliente',
            },
            cajero_nombre: nulable(texto),
            procedencia: {
                ...objeto({ tipo: enumerado([...TIPOS_PROCEDENCIA]), texto }),
                description:
                    'De dónde vino el pago (columna «Caja o cajero»): la caja si la hubo; sin caja «En línea · Portal», «Banco · conciliación», «Comprobante aprobado · Portal», «Débito automático», «Importado · mikrowisp»…',
            },
            recibo_numero: {
                ...nulable(entero),
                description:
                    'Número del «Recibo de pago» (caja sin factura o cargo no facturable); null si no tiene',
            },
            comprobante_id: {
                ...nulable(id),
                description:
                    'Comprobante (boleta) aprobado que generó el pago (portal, panel o Iris); null si no hay. El adjunto del cajero va en comprobante',
            },
            tiene_comprobante: {
                ...booleano,
                description:
                    'El pago tiene comprobante: la boleta aprobada (comprobante_id) o el adjunto del cajero (comprobante). Es el clip de la fila y el filtro comprobante=con|sin',
            },
            sat: {
                ...objeto({
                    estado: enumerado([...ESTADOS_SAT_PAGO]),
                    certificadas: { ...entero, description: 'Facturas del pago con DTE certificado' },
                    facturas: { ...entero, description: 'Cuántas facturas del pago van a la SAT' },
                    rechazadas: { ...entero, description: 'Facturas cuyo último DTE rechazó la SAT' },
                }),
                description:
                    'Resumen SAT de las facturas que cubre el pago: certificada, sin_certificar («0 de 2»: certificadas de facturas), rechazada, solo_recibo (caja sin factura), sin_facturas (todo a saldo a favor) o no_aplica (la empresa no usa FEL)',
            },
            pasarela: nulable(texto),
            estado: enumerado(['registrado', 'pendiente_verificacion', 'anulado']),
            nota: nulable(texto),
            registrado_por: nulable(id),
            aplicaciones: lista(AplicacionPago),
            anulado_en: { ...nulable(instante), description: 'Cuándo se anuló' },
            motivo_anulacion: nulable(texto),
            servicios: {
                ...lista(ServicioEvaluado),
                description:
                    'Solo al registrar o anular: cómo quedó cada servicio afectado (reactivación inmediata o nuevo corte)',
            },
            banco_origen_id: { ...nulable(id), description: 'Banco de origen (transferencia, ach)' },
            banco_origen_nombre: nulable(texto),
            cuenta_bancaria_id: {
                ...nulable(id),
                description: 'Cuenta bancaria propia de destino (deposito, transferencia, ach, remesa)',
            },
            cuenta_bancaria_nombre: {
                ...nulable(texto),
                description: 'Banco y alias de la cuenta de destino',
            },
            proveedor_cobro_id: {
                ...nulable(id),
                description:
                    'Proveedor de cobro (pasarela, agente, débito) cuya cuenta puente 1.1.10.NN recibió el pago por el bruto; null = directo al banco',
            },
            proveedor_cobro_nombre: {
                ...nulable(texto),
                description: 'Nombre del proveedor de cobro; null sin proveedor',
            },
            liquidacion_id: {
                ...nulable(id),
                description: 'Liquidación del proveedor que incluyó el pago; null = sin liquidar',
            },
            historico: {
                ...booleano,
                description:
                    'Pago importado de otro sistema con su fecha original (created_at): no pasó por caja ni bancos',
            },
            origen: {
                ...nulable(texto),
                description:
                    'Sistema de origen del pago histórico (mikrowisp, smartisp, csv…); null si es de ArgosIsp',
            },
            id_externo: { ...nulable(texto), description: 'Id del pago en su sistema de origen' },
            comprobante: {
                ...nulable(ComprobantePago),
                description:
                    'Comprobante (foto o PDF) que adjuntó el cajero al cobrar o después; null si no tiene. El archivo: GET /pagos/:id/comprobante (pagos.ver_comprobante). No es la boleta del portal',
            },
            comprobantes_anteriores: {
                ...lista(ComprobantePagoAnterior),
                description: 'Comprobantes reemplazados (nunca se borran), el más reciente primero',
            },
            recibido: {
                ...nulable(Dinero),
                description:
                    'Efectivo que entregó el cliente en el cobro (POST /pagos con recibido); null si no se indicó. Es del cobro: en un cobro repartido entre empresas, cada pago lo repite',
            },
            vuelto: {
                ...nulable(Dinero),
                description:
                    'recibido − efectivo del cobro, para el recibo y la auditoría. No es dinero de la caja (sin asiento); null sin recibido',
            },
            ...auditable,
        },
        [
            'recibido',
            'vuelto',
            'retenido',
            'constancias',
            'por_recibir',
            'proveedor_cobro_id',
            'proveedor_cobro_nombre',
            'liquidacion_id',
            'historico',
            'origen',
            'id_externo',
            'cliente_nombre',
            'anulado_en',
            'motivo_anulacion',
            'servicios',
            'banco_origen_id',
            'banco_origen_nombre',
            'cuenta_bancaria_id',
            'cuenta_bancaria_nombre',
            'pagos',
            // siempre presentes en GET /pagos, GET /pagos/:id, POST /pagos y anular (diseño Pagos 16 dic)
            'cliente_codigo',
            'caja_nombre',
            'turno_id',
            'cajero_id',
            'cajero_nombre',
            'procedencia',
            'recibo_numero',
            'comprobante_id',
            'tiene_comprobante',
            'sat',
            // adjunto del cajero: la API siempre los trae; opcionales hasta que los fixtures del panel los agreguen (A4)
            'comprobante',
            'comprobantes_anteriores',
        ],
    ),
)

const CANALES_PROMESA = ['portal', 'ia', 'operador', 'supervisor'] as const
const valorRegla = { type: ['string', 'number', 'boolean', 'null'] }

export const ReglaEvaluada = definirEsquema(
    'ReglaEvaluada',
    objeto(
        {
            regla: {
                ...enumerado(NOMBRES_REGLA),
                description: 'Nombre estable de la regla (contratos/promesas.md)',
            },
            ok: booleano,
            valor: { ...valorRegla, description: 'Lo medido (días, monto "0.00", cantidad, %)' },
            limite: { ...valorRegla, description: 'Límite aplicado (null = sin límite)' },
            origen: {
                ...enumerado(['general', ...CANALES_PROMESA]),
                description: 'general o el canal cuyo límite reemplazó al general',
            },
            detalle: { ...texto, description: 'Explicación para la pantalla' },
            aplica: {
                ...booleano,
                description: 'Solo en la simulación: false si la configuración no la exige',
            },
        },
        ['aplica'],
    ),
)

export const DeudaEvaluada = definirEsquema(
    'DeudaEvaluada',
    objeto({
        pendiente: Dinero,
        vencida: Dinero,
        pagado_pendientes: Dinero,
        facturas_vencidas: entero,
    }),
)

export const HistorialPromesas = definirEsquema(
    'HistorialPromesas',
    objeto({
        ventana: { ...entero, description: 'Cuántas promesas resueltas se miran' },
        resueltas: entero,
        cumplidas: entero,
        cumplimiento_pct: nulable(entero),
    }),
)

export const AprobacionPromesa = definirEsquema(
    'AprobacionPromesa',
    objeto({
        por: { ...nulable(id), description: 'Supervisor que aprobó' },
        en: instante,
        nota: nulable(texto),
    }),
)

export const CierrePromesa = definirEsquema(
    'CierrePromesa',
    objeto(
        {
            estado: enumerado(['cumplida', 'incumplida', 'cancelada', 'rechazada']),
            en: instante,
            motivo: { ...texto, description: 'Rechazo o cancelación (operador, o "venció sin aprobación")' },
            por: { ...nulable(id), description: 'Quién la rechazó o canceló' },
            pagado: { ...Dinero, description: 'Cumplida o incumplida: lo pagado mientras estuvo activa' },
            deuda_vencida: { ...Dinero, description: 'Cumplida o incumplida: deuda vencida al resolverse' },
            saldo_cubierto: {
                ...Dinero,
                description:
                    'Cumplida o incumplida con regla_cumplimiento=facturas: saldo que les quedaba a las facturas cubiertas',
            },
        },
        ['motivo', 'por', 'pagado', 'deuda_vencida', 'saldo_cubierto'],
    ),
)

export const EvaluacionPromesa = definirEsquema(
    'EvaluacionPromesa',
    objeto(
        {
            resultado: enumerado(['aprobada', 'rechazada', 'pendiente_aprobacion']),
            regla: {
                type: ['string', 'null'],
                enum: [...NOMBRES_REGLA, null],
                description:
                    'La primera que falló (rechazada), requiere_aprobacion (pendiente) o null (aprobada)',
            },
            motivo: texto,
            canal: enumerado(CANALES_PROMESA),
            evaluada_en: instante,
            reglas: {
                ...lista(ReglaEvaluada),
                description: 'Reglas revisadas en orden; termina en la que decidió',
            },
            deuda: DeudaEvaluada,
            historial: HistorialPromesas,
            siguiente_facturacion: nulable(fecha),
            aprobacion: { ...AprobacionPromesa, description: 'Al aprobar una pendiente' },
            cierre: { ...CierrePromesa, description: 'Al cumplirse, incumplirse, rechazarse o cancelarse' },
        },
        ['aprobacion', 'cierre'],
    ),
)

const camposFacturaCubierta = {
    factura_id: id,
    tipo: { ...enumerado(['servicio', 'mora', 'cargo']), description: 'La mora es su propia factura' },
    periodo: fecha,
    vence_en: fecha,
    monto: { ...Dinero, description: 'Saldo de la factura al crear la promesa (lo que cubre)' },
}

export const FacturaCubierta = definirEsquema('FacturaCubierta', objeto(camposFacturaCubierta))

export const FacturaPromesa = definirEsquema(
    'FacturaPromesa',
    objeto({
        ...camposFacturaCubierta,
        saldo: { ...Dinero, description: 'Saldo hoy (0.00 si ya no está pendiente)' },
        estado: { ...texto, description: 'Estado actual de la factura' },
    }),
)

export const Promesa = definirEsquema(
    'Promesa',
    objeto(
        {
            id,
            empresa_id: { ...id, description: 'Empresa del servicio (multiempresa)' },
            servicio_id: id,
            cliente_id: id,
            cliente_nombre: texto,
            vence_en: instante,
            monto: {
                ...Dinero,
                description:
                    'regla_cumplimiento=facturas: total vencido al crearla (mora incluida), calculado por Argos. monto: el prometido (legado)',
            },
            regla_cumplimiento: {
                ...enumerado(REGLAS_CUMPLIMIENTO),
                description:
                    'facturas: se cumple cuando todas las de `facturas` quedan saldadas (promesas nuevas). monto (legado: abiertas al 29 oct e importadas): lo pagado llega al monto o no queda deuda vencida. Siempre presente en la respuesta',
            },
            facturas: {
                ...lista(FacturaPromesa),
                description:
                    'Facturas vencidas que cubre, con su saldo al crearla y hoy (vacía con la regla monto). Siempre presente en la respuesta',
            },
            estado: enumerado([
                'activa',
                'cumplida',
                'incumplida',
                'cancelada',
                'pendiente_aprobacion',
                'rechazada',
            ]),
            canal: enumerado(['portal', 'ia', 'operador', 'supervisor']),
            tipo: {
                ...enumerado(['promesa', 'reconexion_temporal']),
                description:
                    'reconexion_temporal: ligada a un comprobante pendiente (contrato Iris 0.6.0 §7.3). Siempre viene',
            },
            comprobante_id: {
                ...nulable(id),
                description: 'Solo en una reconexión temporal: el comprobante que la respalda',
            },
            sistema_origen: {
                ...enumeradoNulable(['iris']),
                description:
                    'iris: la creó el usuario técnico Iris (Argos no avisa al cliente por su cuenta)',
            },
            motivo_reconexion: {
                ...enumeradoNulable(['fuera_de_horario', 'sin_personal']),
                description:
                    'Solo en una reconexión temporal: fuera_de_horario (caja cerrada) o sin_personal (horario hábil sin nadie de caja); null en las demás. Siempre viene',
            },
            aprobada_por: nulable(id),
            resultado_evaluacion: {
                ...nulable(EvaluacionPromesa),
                description:
                    'Por qué se aprobó, rechazó o quedó pendiente (aprobacion y cierre se agregan después); ver contratos/promesas.md',
            },
            servicio: {
                ...ServicioEvaluado,
                description:
                    'Solo al crear o aprobar una promesa activa: cómo quedó el servicio (reactivación)',
            },
            ...auditable,
        },
        // regla_cumplimiento y facturas siempre vienen; opcionales en el esquema hasta que A4 migre sus fixtures (a3.md)
        [
            'servicio',
            'cliente_nombre',
            'empresa_id',
            'regla_cumplimiento',
            'facturas',
            'tipo',
            'comprobante_id',
            'sistema_origen',
        ],
    ),
)

export const MovimientoEstadoCuenta = definirEsquema(
    'MovimientoEstadoCuenta',
    objeto(
        {
            empresa_id: { ...id, description: 'Empresa (libro) del asiento' },
            fecha: fecha,
            tipo: {
                ...enumerado(['factura', 'pago', 'mora', 'nota_credito', 'diferencia_cobro', 'ajuste']),
                description:
                    'diferencia_cobro = saldo pequeño de un pago cerrado como gasto (abono sin cobro)',
            },
            referencia_id: id,
            descripcion: texto,
            cargo: Dinero,
            abono: Dinero,
            saldo: Dinero,
        },
        ['empresa_id'],
    ),
)

export const SeccionEstadoCuenta = definirEsquema(
    'SeccionEstadoCuenta',
    objeto(
        {
            empresa_id: id,
            nombre_comercial: texto,
            razon_social: nulable(texto),
            nit: nulable(texto),
            logo_url: nulable(texto),
            saldo: { ...Dinero, description: 'Auxiliar CxC del cliente en esta empresa (positivo = debe)' },
            saldo_a_favor: { ...Dinero, description: 'Anticipos del cliente en esta empresa' },
            facturas_pendientes: lista(Factura),
            movimientos: {
                ...lista(MovimientoEstadoCuenta),
                description: 'Saldo acumulado dentro de la empresa',
            },
            retenciones_esperadas: {
                ...lista(RetencionFacturaPendiente),
                description:
                    'Una por factura pendiente: retención de IVA e ISR que se espera del cliente y lo que debe llegar en dinero (perfil fiscal, B4). Siempre viene; opcional en el esquema para no romper fixtures',
            },
        },
        ['retenciones_esperadas'],
    ),
)

export const EstadoCuenta = definirEsquema(
    'EstadoCuenta',
    objeto(
        {
            cliente_id: id,
            servicio_id: {
                ...nulable(id),
                description:
                    'Con `?servicio_id=`: el estado de cuenta es solo de ese servicio (saldo = suma de sus movimientos; saldo a favor 0.00, porque es del cliente); null = todo el cliente',
            },
            saldo: { ...Dinero, description: 'Suma del auxiliar CxC del cliente (positivo = debe)' },
            saldo_a_favor: {
                ...Dinero,
                description: 'Anticipos del cliente sin aplicar (se aplican a las próximas facturas)',
            },
            facturas_pendientes: lista(Factura),
            movimientos: {
                ...lista(MovimientoEstadoCuenta),
                description: 'Auxiliar CxC por asiento, en orden contable; el último saldo es `saldo`',
            },
            empresas: {
                ...lista(SeccionEstadoCuenta),
                description:
                    'Multiempresa: una sección por empresa (cada NIT cobra lo suyo); saldo de la raíz = total informativo',
            },
            perfil_fiscal: {
                ...PerfilFiscalCliente,
                description: 'Perfil fiscal del cliente hoy (tipo de impuesto y «me retiene ISR»)',
            },
        },
        ['saldo_a_favor', 'empresas', 'servicio_id', 'perfil_fiscal'],
    ),
)

export const Banco = definirEsquema('Banco', objeto({ id, nombre: texto, activo: booleano }))

export const CuentaBancaria = definirEsquema(
    'CuentaBancaria',
    objeto(
        {
            id,
            empresa_id: {
                ...id,
                description: 'Empresa dueña de la cuenta: sus depósitos son pagos de esa empresa',
            },
            banco_id: id,
            banco_nombre: texto,
            numero: texto,
            alias: texto,
            titular: {
                type: ['string', 'null'],
                description:
                    'Nombre del titular (2 a 120 caracteres). null en las cuentas anteriores a Argos 1.18.0 hasta que alguien las edite (contrato Iris 0.8.0)',
            },
            tipo: {
                ...enumeradoNulable(['monetaria', 'ahorro']),
                description:
                    'Tipo de cuenta; null en las cuentas anteriores a Argos 1.18.0 (contrato Iris 0.8.0)',
            },
            moneda: enumerado(['GTQ', 'USD']),
            activa: { ...booleano, description: 'Una cuenta inactiva no recibe pagos nuevos' },
            cuenta_id: { ...id, description: 'Subcuenta de 1.1.02 Bancos en el libro' },
            cuenta_codigo: texto,
            ...auditable,
        },
        ['empresa_id'],
    ),
)

export const Comprobante = definirEsquema(
    'Comprobante',
    objeto(
        {
            id,
            empresa_id: {
                ...id,
                description:
                    'Empresa (NIT) del documento (multiempresa). Siempre viene; opcional en el esquema para no romper clientes tipados',
            },
            cliente_id: id,
            cliente_nombre: texto,
            servicio_id: nulable(id),
            metodo: enumerado(['deposito', 'transferencia', 'ach', 'remesa']),
            cuenta_bancaria_id: { ...id, description: 'Cuenta bancaria propia de destino' },
            cuenta_bancaria_nombre: { ...texto, description: 'Banco y alias de la cuenta de destino' },
            banco_origen_id: { ...nulable(id), description: 'Banco de origen (transferencia, ach)' },
            banco_origen_nombre: nulable(texto),
            referencia: texto,
            monto: Dinero,
            fecha_deposito: fecha,
            archivo_tipo: enumerado(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
            archivo_tamano: { ...entero, description: 'Bytes (máximo 5 MB)' },
            archivo_nombre: { ...nulable(texto), description: 'Nombre original del archivo subido' },
            canal: {
                ...enumerado(['portal', 'panel', 'iris']),
                description: 'iris: boleta que llegó por chat o llamada (contrato Iris 0.6.0 §7.2)',
            },
            leido_por: {
                ...enumeradoNulable(['ia', 'persona', 'cliente_dictado']),
                description:
                    'Solo Iris: quién leyó los datos de la foto. Caja lo ve; Argos nunca lo aplica solo',
            },
            confianza: {
                ...nulable(texto),
                description:
                    'Solo Iris: 0–1 (decimal como texto), qué tan seguro está Iris de los datos leídos',
            },
            canal_contacto: {
                ...enumeradoNulable(['whatsapp', 'telegram', 'correo', 'llamada']),
                description: 'Solo Iris: por dónde llegó la boleta',
            },
            iris_actor: { ...nulable(texto), description: 'Solo Iris: X-Iris-Actor de la petición' },
            iris_conversacion: {
                ...nulable(texto),
                description: 'Solo Iris: X-Iris-Conversacion (botón «Ver conversación en Iris»)',
            },
            verificado_iris_actor: {
                ...nulable(texto),
                description:
                    'Solo Iris (0.7.1): X-Iris-Actor de quien lo aprobó o rechazó desde Iris; null si se decidió en el panel o sigue pendiente',
            },
            nota: nulable(texto),
            estado: enumerado(['pendiente', 'aprobado', 'rechazado']),
            motivo_rechazo: nulable(texto),
            causa_rechazo: {
                ...enumeradoNulable([
                    'no_aparece',
                    'monto_distinto',
                    'ilegible',
                    'falta_dato',
                    'duplicado',
                    'otro',
                ]),
                description: 'Al rechazar; null en los demás y en los rechazados antes de 0.6.0',
            },
            pago_id: { ...nulable(id), description: 'Pago creado al aprobarlo' },
            registrado_por: nulable(id),
            verificado_por: { ...nulable(id), description: 'Quién lo aprobó o rechazó' },
            verificado_por_nombre: { ...nulable(texto), description: 'Nombre de quien lo aprobó o rechazó' },
            verificado_en: nulable(instante),
            pago: { ...Pago, description: 'Solo al aprobar: el pago registrado (aplicaciones y servicios)' },
            ...auditable,
        },
        [
            'pago',
            'verificado_por_nombre',
            'empresa_id',
            'leido_por',
            'confianza',
            'canal_contacto',
            'iris_actor',
            'iris_conversacion',
            'verificado_iris_actor',
            'causa_rechazo',
        ],
    ),
)

export const ResumenComprobantes = definirEsquema(
    'ResumenComprobantes',
    objeto({
        total: { ...entero, description: 'Comprobantes que cumplen todos los filtros (todas las páginas)' },
        monto: { ...Dinero, description: 'Suma de sus montos' },
        pendientes: {
            ...entero,
            description: 'Pendientes con los demás filtros, sin importar estado (contador del menú)',
        },
        monto_pendiente: { ...Dinero, description: 'Suma de los montos pendientes' },
    }),
)

export const PaginaComprobantes = definirEsquema(
    'PaginaComprobantes',
    objeto({
        data: lista(Comprobante),
        nextCursor: { type: ['string', 'null'] },
        resumen: ResumenComprobantes,
    }),
)

/** Respuesta binaria: la foto o el PDF del comprobante. */
export const ArchivoComprobante = {
    type: 'string',
    format: 'binary',
    description:
        'Foto (image/jpeg, image/png, image/webp) o PDF. La respuesta real lleva el Content-Type del archivo ' +
        '(el generador de OpenAPI declara application/json)',
}

export const CobroPasarela = definirEsquema(
    'CobroPasarela',
    objeto(
        {
            id,
            empresa_id: {
                ...id,
                description:
                    'Empresa (NIT) del documento (multiempresa). Siempre viene; opcional en el esquema para no romper clientes tipados',
            },
            proveedor: texto,
            pasarela_cuenta_id: {
                ...nulable(id),
                description:
                    'Cuenta de pasarela con la que se creó (null: variables de entorno, antes de D0)',
            },
            id_proveedor: { ...nulable(texto), description: 'Id del cobro en el proveedor' },
            cliente_id: id,
            cliente_nombre: texto,
            servicio_id: nulable(id),
            monto: Dinero,
            facturas: lista(id),
            estado: enumerado(['pendiente', 'pagado', 'fallido', 'expirado']),
            url_pago: { ...nulable(texto), description: 'Adonde se manda al cliente para pagar' },
            url_retorno: {
                ...nulable(texto),
                description:
                    'Adonde el proveedor devuelve al cliente al terminar (ya con {cobro_id} resuelto)',
            },
            expira_en: nulable(instante),
            canal: texto,
            pago_id: { ...nulable(id), description: 'Pago registrado al llegar el webhook' },
            monto_pagado: nulable(Dinero),
            comision: Dinero,
            pagado_en: nulable(instante),
            conciliado_en: nulable(instante),
            ...auditable,
        },
        ['url_retorno', 'empresa_id', 'pasarela_cuenta_id'],
    ),
)

export const ResultadoWebhookPasarela = definirEsquema(
    'ResultadoWebhookPasarela',
    objeto(
        {
            recibido: booleano,
            duplicado: {
                ...booleano,
                description: 'El evento ya se había procesado (no se registra otro pago)',
            },
            id_evento: texto,
            cobro_id: nulable(id),
            pago_id: nulable(id),
            estado: texto,
            ignorado: { ...texto, description: 'cobro_desconocido o cobro_ya_pagado' },
        },
        ['ignorado'],
    ),
)

const DiferenciaConciliacion = objeto({
    tipo: enumerado([
        'pago_sin_registrar',
        'pago_sin_cobro_en_proveedor',
        'monto_distinto',
        'pago_anulado',
        'pago_sin_cobro',
        'error_consulta',
        'disputa',
        'reembolso_sin_aplicar',
    ]),
    cobro_id: nulable(id),
    pago_id: nulable(id),
    id_proveedor: nulable(texto),
    nuestro: nulable(Dinero),
    proveedor: nulable(Dinero),
    detalle: texto,
})

export const ConciliacionPasarela = definirEsquema(
    'ConciliacionPasarela',
    objeto(
        {
            id,
            proveedor: texto,
            pasarela_cuenta_id: {
                ...nulable(id),
                description: 'Cuenta de pasarela conciliada (null: entorno)',
            },
            fecha,
            revisados: entero,
            conciliados: entero,
            cobros_conciliados: lista(id),
            diferencias: lista(DiferenciaConciliacion),
            ejecutado_por: nulable(id),
            created_at: instante,
        },
        ['ejecutado_por', 'created_at', 'pasarela_cuenta_id'],
    ),
)

export const CuentaPasarela = definirEsquema(
    'CuentaPasarela',
    objeto({
        id,
        empresa_id: id,
        proveedor: { ...texto, description: 'Adaptador: recurrente, falsa…' },
        alias: texto,
        proveedor_cobro_id: { ...nulable(id), description: 'Proveedor de cobro (cuenta puente 1.1.10.NN)' },
        modo: enumerado(['pruebas', 'produccion']),
        usos: lista(enumerado(['pago_en_linea', 'debito'])),
        predeterminada_para: {
            ...lista(enumerado(['pago_en_linea', 'debito'])),
            description: 'Usos para los que es la cuenta predeterminada de la empresa',
        },
        activa: booleano,
        prueba_ok: {
            ...booleano,
            description: 'La última prueba con el proveedor salió bien (se exige para activar)',
        },
        probada_en: nulable(instante),
        prueba_detalle: nulable(texto),
        credenciales_configuradas: {
            ...lista(texto),
            description: 'Nombres de las credenciales guardadas; nunca sus valores',
        },
        tiene_webhook_secreto: booleano,
        opciones: jsonLibre,
        clave_publica: { ...texto, description: 'Va en la URL del webhook; no es un secreto' },
        webhook_ruta: {
            ...texto,
            description: 'Ruta del webhook de esta cuenta, para registrarla en el proveedor',
        },
        webhook_url: { ...nulable(texto), description: 'URL completa si PASARELA_URL_PUBLICA está definida' },
        sembrada_desde_entorno: booleano,
        ...auditable,
    }),
)

export const ResultadoProbarCuentaPasarela = definirEsquema(
    'ResultadoProbarCuentaPasarela',
    objeto({
        ok: { ...booleano, description: 'false: las credenciales no sirvieron (no es un error HTTP)' },
        detalle: texto,
        cuenta: CuentaPasarela,
    }),
)

export const ProveedorPasarela = definirEsquema(
    'ProveedorPasarela',
    objeto({
        nombre: texto,
        titulo: texto,
        laboratorio: { ...booleano, description: 'Solo laboratorio: no se configura en producción' },
        capacidades: objeto({
            pago_en_linea: booleano,
            tokenizacion: enumerado(['checkout_alojado', 'ninguna']),
            cargo_con_token: booleano,
            revocar_metodo: booleano,
            webhooks: objeto({ tokenizacion: booleano, cargo: booleano }),
            minimo: Dinero,
        }),
        credenciales: lista(objeto({ clave: texto, etiqueta: texto, requerida: booleano })),
        requiere_webhook_secreto: booleano,
        opciones: lista(objeto({ clave: texto, etiqueta: texto, tipo: enumerado(['texto', 'numero']) })),
    }),
)

export const ReglaSimulada = definirEsquema(
    'ReglaSimulada',
    objeto({
        regla: texto,
        ok: booleano,
        aplica: { ...booleano, description: 'false: la configuración no exige esta regla' },
        valor: { ...valorRegla, description: 'Lo medido (días, monto, cantidad, %)' },
        limite: { ...valorRegla, description: 'Límite aplicado (null = sin límite)' },
        origen: { ...texto, description: 'general o el canal cuyo límite reemplazó al general' },
        detalle: { ...texto, description: 'Explicación para la pantalla' },
    }),
)

export const SimulacionPromesa = definirEsquema(
    'SimulacionPromesa',
    objeto(
        {
            servicio_id: id,
            cliente_id: id,
            canal: enumerado(['portal', 'ia', 'operador', 'supervisor']),
            vence_en: instante,
            monto: { ...Dinero, description: 'Total vencido que cubriría la promesa (lo calcula Argos)' },
            facturas: {
                ...lista(FacturaCubierta),
                description: 'Facturas vencidas que cubriría, la más antigua primero',
            },
            evaluada_en: instante,
            resultado: {
                ...enumerado(['aprobada', 'rechazada', 'pendiente_aprobacion']),
                description: 'Lo que deciden las reglas (igual que al crear con estos datos)',
            },
            regla: { ...nulable(texto), description: 'Primera regla que falla o requiere_aprobacion' },
            motivo: texto,
            resultado_creacion: {
                ...enumerado(['aprobada', 'rechazada', 'pendiente_aprobacion', 'error']),
                description: 'error: crear respondería 422/409 por alguna validación',
            },
            reglas: {
                ...lista(ReglaSimulada),
                description: 'Todas las reglas, en el orden en que se evalúan',
            },
            validaciones: lista(
                objeto({
                    campo: enumerado(['monto', 'vence_en', 'servicio_id']),
                    ok: booleano,
                    regla: texto,
                    detalle: texto,
                }),
            ),
            deuda: objeto({
                pendiente: Dinero,
                vencida: Dinero,
                pagado_pendientes: Dinero,
                facturas_vencidas: entero,
            }),
            historial: objeto({
                ventana: entero,
                resueltas: entero,
                cumplidas: entero,
                cumplimiento_pct: nulable(entero),
            }),
            siguiente_facturacion: nulable(fecha),
            limites: objeto(
                {
                    habilitadas: booleano,
                    permitido: booleano,
                    requiere_aprobacion: booleano,
                    plazo_max_dias: entero,
                    fecha_maxima: { ...fecha, description: 'Último día en que puede vencer' },
                    siguiente_facturacion: nulable(fecha),
                    deuda_pendiente: Dinero,
                    deuda_vencida: Dinero,
                    deuda_maxima: nulable(Dinero),
                    abono_requerido: Dinero,
                    abono_pagado: Dinero,
                    max_por_periodo: entero,
                    en_periodo: entero,
                    monto_promesa: {
                        ...Dinero,
                        description: 'Total vencido que cubriría una promesa creada ahora',
                    },
                    facturas: { ...lista(FacturaCubierta), description: 'Facturas vencidas que cubriría' },
                },
                // siempre vienen; opcionales en el esquema hasta que A4 migre sus fixtures (a3.md)
                ['monto_promesa', 'facturas'],
            ),
            suspension_manual: {
                ...booleano,
                description: 'Suspendido a mano: la promesa no lo reactivaría',
            },
        },
        // siempre viene; opcional en el esquema hasta que A4 migre sus fixtures (a3.md)
        ['facturas'],
    ),
)

/** Marca de la empresa en un recibo (multiempresa: el recibo lleva una sección por empresa). */
export const EmpresaRecibo = definirEsquema(
    'EmpresaRecibo',
    objeto({
        id,
        nombre_comercial: texto,
        razon_social: nulable(texto),
        nit: nulable(texto),
        direccion_fiscal: nulable(texto),
        telefono: nulable(texto),
        correo: nulable(texto),
        logo_url: nulable(texto),
    }),
)

export const Cobro = definirEsquema(
    'Cobro',
    objeto(
        {
            id,
            cliente_id: id,
            cliente_nombre: texto,
            metodo: enumerado([...METODOS_PAGO]),
            monto: { ...Dinero, description: 'Total cobrado (suma de los pagos de todas las empresas)' },
            recibido: {
                ...nulable(Dinero),
                description:
                    'Efectivo que entregó el cliente (POST /pagos con recibido); null si no se indicó',
            },
            vuelto: {
                ...nulable(Dinero),
                description: 'recibido − efectivo; no es dinero de la caja (sin asiento). null sin recibido',
            },
            registrado_por: nulable(id),
            created_at: instante,
            secciones: {
                ...lista(
                    objeto({
                        empresa: EmpresaRecibo,
                        pago: Pago,
                    }),
                ),
                description: 'Un pago por empresa con su marca (las del alcance del usuario)',
            },
        },
        // nuevos (pedido de A4): opcionales para no romper clientes tipados
        ['recibido', 'vuelto'],
    ),
)

export const ReconexionTemporal = definirEsquema(
    'ReconexionTemporal',
    objeto({
        promesa_id: { ...id, description: 'La promesa de tipo reconexion_temporal (GET /promesas/:id)' },
        reconexion_id: { ...id, description: 'Alias de promesa_id para Iris' },
        hasta: {
            ...instante,
            description:
                'Vencimiento de la promesa (RFC 3339 en UTC, con milisegundos), según `vigencia` de la plantilla: `horas` = ahora + horas_max; `medianoche` = 00:00 del día siguiente en Guatemala (la siguiente si faltan menos de 60 minutos). No es la hora del corte: al vencer, el corte respeta la hora_corte de la plantilla',
        },
        servicio: objeto({
            id,
            estado: {
                ...enumerado(ESTADOS_SERVICIO),
                description: 'Estado tras re-evaluar (activo, salvo que la hora de corte no aplique)',
            },
        }),
    }),
)

export const PeriodoFacturable = definirEsquema(
    'PeriodoFacturable',
    objeto({
        periodo: {
            ...fecha,
            description: 'Primer día del periodo (identifica la factura: servicio_id-periodo)',
        },
        hasta: { ...fecha, description: 'Último día del periodo' },
        dias: entero,
        dias_ciclo: entero,
        factor: { type: 'string', description: 'dias / dias_ciclo con prorrateo; "1" sin él' },
        prorrateado: booleano,
        estado: {
            ...enumerado(ESTADOS_PERIODO),
            description:
                'emitida (tiene factura), bonificada (quedó en cero), pendiente (el cron la emitiría hoy), futuro (pago adelantado), antes_de_facturar_desde y antes_del_inicio (anterior al primer periodo del servicio, hasta 24); estos dos, solo con facturas.emitir_periodo_anterior y motivo',
        },
        vence_en: {
            ...fecha,
            description:
                'El de la factura emitida, o el que tendrá al emitirla hoy: periodo + dias_gracia; antes_del_inicio y antes_de_facturar_desde, nunca antes de hoy + dias_gracia',
        },
        monto: {
            ...nulable(Dinero),
            description:
                'Total de la factura emitida, o el que tendría emitida hoy a mano (precio efectivo completo, sin prorrateo; conceptos, adicionales y descuentos); null si no se pudo calcular (ver error)',
        },
        pagado: {
            ...nulable(Dinero),
            description:
                'Emitida: lo pagado. No emitida: lo que cubriría el saldo a favor si se emiten todas las anteriores en orden',
        },
        factura_id: nulable(id),
        factura_estado: nulable(texto),
        bonificacion_id: nulable(id),
        sera_bonificacion: { ...booleano, description: 'Quedaría en cero: se registraría como bonificación' },
        error: nulable(texto),
    }),
)

export const PeriodosFacturables = definirEsquema(
    'PeriodosFacturables',
    objeto({
        servicio_id: id,
        cliente_id: id,
        empresa_id: id,
        estado_servicio: enumerado(ESTADOS_SERVICIO),
        emitible: { ...booleano, description: 'false: retirado, pendiente de instalación o sin plantilla' },
        motivo: enumeradoNulable(MOTIVOS_NO_EMITIBLE),
        hoy: { ...fecha, description: 'Día de Guatemala con que se calcularon pendientes y futuros' },
        facturar_desde: {
            ...nulable(fecha),
            description:
                'Primer periodo que factura el cron (asignación de plantilla sin facturar atrás); null = desde el inicio',
        },
        maximo_futuros: { ...entero, description: 'Periodos futuros que se pueden emitir (12)' },
        maximo_anteriores: {
            ...entero,
            description: 'Periodos anteriores al inicio del servicio que se pueden emitir (24)',
        },
        saldo_a_favor: { ...Dinero, description: 'Anticipos del cliente en la empresa del servicio' },
        periodos: lista(PeriodoFacturable),
        tramo_inicial: {
            ...nulable(
                objeto({
                    desde: { ...fecha, description: 'Inicio del ciclo que contiene la instalación' },
                    hasta: { ...fecha, description: 'Día anterior al primer periodo del servicio' },
                    dias: entero,
                    dias_ciclo: entero,
                    primer_periodo: fecha,
                    primer_periodo_libre: {
                        ...booleano,
                        description: 'El primer periodo no tiene factura: se puede incluir el tramo en ella',
                    },
                    monto_proporcional: {
                        ...Dinero,
                        description: 'Sugerencia del cargo único: precio efectivo × dias / dias_ciclo',
                    },
                    vence_cargo: { ...fecha, description: 'Vencimiento del cargo único (hoy + dias_gracia)' },
                    cobrado_como: enumeradoNulable(['primera_factura', 'cargo_unico']),
                    factura_id: nulable(id),
                }),
            ),
            description:
                'Días entre el inicio del ciclo y la instalación (primer periodo a mitad de ciclo); null si el servicio empieza en un inicio de ciclo',
        },
    }),
)

export const FacturasPeriodoEmitidas = definirEsquema(
    'FacturasPeriodoEmitidas',
    objeto({
        servicio_id: id,
        cliente_id: id,
        creadas: lista(
            objeto({
                periodo: fecha,
                factura_id: id,
                estado: {
                    ...texto,
                    description: 'emitida, parcial o pagada (saldo a favor), por_certificar (FEL)',
                },
                total: Dinero,
                monto_calculado: {
                    ...Dinero,
                    description:
                        'Total calculado (precio efectivo completo, conceptos, adicionales y descuentos)',
                },
                monto_editado: {
                    ...booleano,
                    description: 'El total se cambió a mano (distinto del calculado)',
                },
                pagado: { ...Dinero, description: 'Lo que cubrió el saldo a favor al emitirla' },
                vence_en: fecha,
            }),
        ),
        bonificadas: lista(objeto({ periodo: fecha, bonificacion_id: id })),
        omitidas: {
            ...lista(
                objeto({
                    periodo: fecha,
                    motivo: enumerado(['ya_emitida', 'bonificada']),
                    factura_id: nulable(id),
                    bonificacion_id: nulable(id),
                }),
            ),
            description: 'Periodos pedidos que ya estaban ocupados: nunca se duplican',
        },
        tramo_inicial: nulable(
            objeto({
                modo: enumerado(['primera_factura', 'cargo_unico']),
                desde: fecha,
                hasta: fecha,
                factura_id: id,
                total: Dinero,
                monto_calculado: Dinero,
                monto_editado: booleano,
                vence_en: fecha,
            }),
        ),
        saldo_a_favor: { ...Dinero, description: 'Saldo a favor que queda después de emitir' },
    }),
)

/** B11: una factura dentro del recibo de pago (decisión del PM del 30 nov 2026). */
export const ReciboFactura = definirEsquema(
    'ReciboFactura',
    objeto({
        factura_id: id,
        numero: {
            ...texto,
            description: 'Número a la vista: serie y número del DTE («A 004512») o, sin DTE, «#<id>»',
        },
        descripcion: { ...texto, description: 'Conceptos de sus líneas, separados por « · »' },
        monto: { ...Dinero, description: 'Lo que este pago le aplicó (no el total de la factura)' },
        servicio_codigo: {
            ...nulable(texto),
            description: 'Código del servicio de la factura («S-000412»); null en facturas sin servicio',
        },
        servicio_descripcion: {
            ...nulable(texto),
            description: 'Plan del servicio («Fibra 50»); el panel imprime «S-000412 · Fibra 50»',
        },
    }),
)

/**
 * B11: «Recibo de pago» («No es factura»; en el panel «Recibo #N»), de una caja sin factura o de un
 * cargo no facturable. No es el «Comprobante de cobro» de un pago con factura.
 */
export const Recibo = definirEsquema(
    'Recibo',
    objeto(
        {
            id,
            empresa_id: id,
            numero: {
                ...entero,
                description: 'Correlativo propio por empresa, sin huecos (no es número de la SAT)',
            },
            pago_id: id,
            caja_id: nulable(id),
            caja_nombre: nulable(texto),
            cliente_id: id,
            cliente_nombre: nulable(texto),
            cliente_codigo: { ...nulable(texto), description: 'Código del cliente (`C-000123`)' },
            monto: Dinero,
            recibido: {
                ...nulable(Dinero),
                description: 'Efectivo que entregó el cliente en el cobro de este pago; null si no se indicó',
            },
            vuelto: {
                ...nulable(Dinero),
                description: 'recibido − efectivo del cobro (no es dinero de la caja); null sin recibido',
            },
            motivo: {
                ...enumerado(['caja_sin_factura', 'cargo_no_facturable']),
                description: 'Cobro en una caja sin factura, o cobro de un cargo no facturable',
            },
            anulado: { ...booleano, description: 'Su pago se anuló (el recibo queda como historia)' },
            metodo: texto,
            facturas: {
                ...lista(ReciboFactura),
                description:
                    'Lo que pagó: cada factura con su número, su descripción y lo que este pago le aplicó',
            },
            facturas_no_fiscales: {
                ...lista(id),
                description: 'Las que este cobro dejó fuera de la SAT (sin DTE; ingreso a 4.3.01)',
            },
            emitido_por: nulable(id),
            emitido_por_nombre: nulable(texto),
            created_at: instante,
        },
        // nuevos (pedido de A4): opcionales para no romper clientes tipados
        ['recibido', 'vuelto'],
    ),
)

/** B11: resumen de `GET /recibos` sobre todo el filtro (no solo la página). */
export const ResumenRecibos = definirEsquema(
    'ResumenRecibos',
    objeto({
        total_vigente: { ...Dinero, description: 'Suma de los recibos vigentes de todo el filtro' },
        anulados: { ...Dinero, description: 'Suma de los recibos anulados (no entra en total_vigente)' },
        cantidad: { ...entero, description: 'Recibos del filtro (todas las páginas), vigentes y anulados' },
        cantidad_anulados: { ...entero, description: 'De cantidad, los anulados' },
    }),
)

export const PaginaRecibos = definirEsquema(
    'PaginaRecibos',
    objeto({
        data: lista(Recibo),
        nextCursor: { type: ['string', 'null'] },
        resumen: ResumenRecibos,
    }),
)

/*
|--------------------------------------------------------------------------
| Factura: lista con conteos, anular con pagos, enviar (PM, 30 nov 2026)
|--------------------------------------------------------------------------
*/

export const PaginaFacturas = definirEsquema(
    'PaginaFacturas',
    objeto({
        data: lista(Factura),
        nextCursor: { type: ['string', 'null'] },
        conteos: {
            ...nulable(objeto(Object.fromEntries(PESTANAS_FACTURAS.map((p) => [p, entero])))),
            description:
                'Facturas por pestaña con los demás filtros (sin estado, pestana ni sat); solo en la primera página (null con cursor)',
        },
    }),
)

const ResumenAnulacion = objeto({
    factura_id: id,
    motivo: texto,
    pagos: {
        ...lista(
            objeto({
                pago_id: id,
                metodo: texto,
                monto_pago: Dinero,
                aplicado: { ...Dinero, description: 'Lo que tenía aplicado a la factura y sus moras' },
                modo: enumerado(['saldo_a_favor', 'otra_factura', 'anular_pago']),
                a_factura: nulable(objeto({ factura_id: id, monto: Dinero })),
                a_saldo_a_favor: Dinero,
                pago_anulado: booleano,
            }),
        ),
        description: 'Qué pasa con cada pago (vacío si no tenía)',
    },
    facturas: {
        ...lista(
            objeto({
                factura_id: id,
                estado_antes: texto,
                estado_despues: texto,
                saldo_antes: Dinero,
                saldo_despues: Dinero,
            }),
        ),
        description: 'Facturas del cliente en la empresa que cambian de estado o de saldo',
    },
    sat: objeto({
        camino: {
            ...enumerado(['sin_dte', 'descartar_dte', 'anulacion_sat', 'nota_credito']),
            description:
                'sin_dte (no está en la SAT), descartar_dte (DTE en cola que no sale), anulacion_sat (se pide al certificador: dos pasos) o nota_credito (fuera de plazo: NCRE por el total)',
        },
        resultado: enumerado(['anulada', 'esperando_confirmacion', 'acreditada']),
        dte_id: nulable(id),
        anulable_hasta: nulable(fecha),
        nota_hasta: nulable(fecha),
        nota_credito: nulable(objeto({ id, monto: Dinero })),
    }),
    servicio: nulable(objeto({ servicio_id: id, de: texto, a: texto, cambiado: booleano })),
    cliente: objeto({
        cliente_id: id,
        saldo_antes: Dinero,
        saldo_despues: Dinero,
        saldo_a_favor_antes: Dinero,
        saldo_a_favor_despues: Dinero,
    }),
    asientos: {
        ...lista(objeto({ id, origen_tipo: texto, descripcion: texto })),
        description: 'Asientos que deja (en la simulación, los que dejaría; sus ids no existen)',
    },
})

export const FacturaAnulada = definirEsquema('FacturaAnulada', {
    allOf: [Factura, objeto({ anulacion: ResumenAnulacion })],
})

export const SimulacionAnulacion = definirEsquema(
    'SimulacionAnulacion',
    objeto({
        simulacion: { type: 'boolean', const: true },
        factura: { ...Factura, description: 'Cómo quedaría la factura' },
        anulacion: ResumenAnulacion,
        pagos_aplicados: {
            ...lista(
                objeto({
                    pago_id: id,
                    factura_id: id,
                    monto: Dinero,
                    pago_monto: Dinero,
                    metodo: texto,
                    cliente_id: id,
                }),
            ),
            description: 'Pagos vigentes aplicados a la factura y sus moras (paso «El pago»)',
        },
        modos: {
            ...lista(
                objeto({
                    modo: enumerado(['saldo_a_favor', 'otra_factura', 'anular_pago']),
                    permitido: booleano,
                    motivo: nulable(texto),
                }),
            ),
            description: 'Las tres salidas del pago y si quien simula tiene el permiso de cada una',
        },
    }),
)

const Reasignacion = objeto({
    reasignacion_id: id,
    pago_id: id,
    empresa_id: id,
    cliente_id: id,
    factura_origen_id: id,
    destino: enumerado(['saldo_a_favor', 'factura']),
    factura_destino_id: nulable(id),
    monto: Dinero,
    servicios: lista(id),
})

export const MovimientoPago = definirEsquema(
    'MovimientoPago',
    objeto({
        reasignacion: Reasignacion,
        aplicado_a: {
            ...lista(objeto({ factura_id: id, monto: Dinero, estado: texto })),
            description: 'Otras facturas que recibieron el saldo a favor (desaplicar)',
        },
        saldo_a_favor: { ...Dinero, description: 'Saldo a favor que le queda al cliente en la empresa' },
        pago: Pago,
        servicios: lista(
            objeto({ servicio_id: id, estado: texto, de: texto, cambiado: booleano, motivo: texto }),
        ),
    }),
)

export const EnvioFactura = definirEsquema(
    'EnvioFactura',
    objeto({
        factura_id: id,
        documento: DocumentoFactura,
        enviado: booleano,
        canales: lista(
            objeto({
                canal: enumerado(['correo', 'whatsapp']),
                estado: enumerado(['enviado', 'no_disponible', 'sin_destino', 'fallido']),
                destino: nulable(texto),
                detalle: nulable(texto),
            }),
        ),
    }),
)

/** B5: devolución del saldo a favor de un cliente por transferencia o cheque. */
export const DevolucionSaldo = definirEsquema(
    'DevolucionSaldo',
    objeto({
        id,
        empresa_id: id,
        cliente_id: id,
        cliente_nombre: texto,
        cliente_codigo: { ...texto, description: 'Código estable del cliente (C-000233)' },
        monto: Dinero,
        metodo: enumerado(['transferencia', 'cheque']),
        cuenta_bancaria_id: id,
        cuenta_id: { ...id, description: 'Subcuenta 1.1.02.NN de la que salió' },
        cuenta_codigo: texto,
        cuenta_nombre: texto,
        referencia: { ...texto, description: 'Número de transferencia o de cheque' },
        motivo: texto,
        fecha,
        asiento_id: { ...id, description: 'Asiento Anticipos / Banco (origen devolucion_saldo)' },
        estado: enumerado(['vigente', 'anulada']),
        anulada_en: nulable(instante),
        motivo_anulacion: nulable(texto),
        fuentes: {
            ...lista(
                objeto({
                    tipo: enumerado(['pago', 'saldo_inicial', 'nota_credito']),
                    id,
                    monto: Dinero,
                }),
            ),
            description: 'De qué documentos salió el saldo devuelto (pagos con excedente primero)',
        },
        registrado_por: nulable(id),
        registrado_por_nombre: { ...nulable(texto), description: 'Nombre de quien la registró' },
        created_at: instante,
    }),
)

/*
|--------------------------------------------------------------------------
| Pagos: lista, ficha, historial y reimpresión (diseño Pagos 16 dic)
|--------------------------------------------------------------------------
*/

export const PaginaPagos = definirEsquema(
    'PaginaPagos',
    objeto(
        {
            data: lista(Pago),
            nextCursor: { type: ['string', 'null'] },
            cantidad: {
                ...entero,
                description:
                    'Solo con ?con_cantidad=1: cuántos pagos cumplen el filtro («Mostrando 1–50 de 1,284»)',
            },
        },
        ['cantidad'],
    ),
)

export const AccionPago = definirEsquema(
    'AccionPago',
    objeto({
        accion: {
            ...enumerado([...ACCIONES_PAGO]),
            description:
                'reimprimir, historial, certificar (Certificar ahora), reintentar_sat, cobrar_otra_vez, contabilidad (pestaña), cerrar_diferencia, mover_a_favor, mover_a_factura, anular',
        },
        grupo: {
            ...enumerado([...GRUPOS_ACCION_PAGO]),
            description:
                'principal (arriba del menú), cuenta (cliente y cobro), cuidado (separadas al final)',
        },
        permiso: {
            ...texto,
            description: 'Permiso que la habilita (el usuario lo tiene: lo que no, no aparece)',
        },
        permitida: booleano,
        motivo: {
            ...nulable(objeto({ codigo: texto, texto })),
            description:
                'Por qué el estado no lo permite (null si se puede): codigo = el type que respondería la acción (pago_anulado, con_devolucion, factura_castigada, pago_con_retencion, pago_de_tercero, sin_diferencia, diferencia_sobre_tope…) y texto para la persona',
        },
        detalle: {
            ...nulable(texto),
            description: 'Si se puede: aclaración («Quedan Q 0.35 (tope Q 1.00)»)',
        },
    }),
)

export const PagoDetalle = definirEsquema('PagoDetalle', {
    allOf: [
        Pago,
        objeto(
            {
                acciones: {
                    ...lista(AccionPago),
                    description:
                        'Qué puede hacer quien lo ve: lo que su rol no permite no aparece; lo que el estado no permite sale con permitida false y motivo',
                },
                fel_facturas: {
                    ...lista(
                        objeto({
                            factura_id: id,
                            fel_estado: {
                                ...nulable(texto),
                                description: 'Último DTE (null si nunca se pidió)',
                            },
                            fel_accion: enumerado([...ACCIONES_FEL]),
                            no_fiscal: { ...booleano, description: 'Fuera de la SAT (caja sin factura)' },
                        }),
                    ),
                    description:
                        'FEL de cada factura que cubre el pago (Certificar ahora o Reintentar por factura)',
                },
                documento: {
                    ...enumerado(['recibo', 'comprobante_cobro', 'pago']),
                    description:
                        'Lo que sale al imprimir: recibo (GET /pagos/:id/recibo), comprobante_cobro (GET /cobros/:id) o pago',
                },
                certificacion_cobro: {
                    ...nulable(
                        objeto({
                            certificacion: {
                                ...enumerado([...CERTIFICACIONES_PAGO]),
                                description:
                                    'Qué se decidió al cobrar con la factura: automatica (se certifica), solicitada (el cajero pidió certificar) u omitida (no se certificó)',
                            },
                            motivo: {
                                ...nulable(enumerado([...MOTIVOS_NO_CERTIFICAR])),
                                description: 'Solo con omitida y si el cajero lo dijo',
                            },
                            motivo_texto: {
                                ...nulable(texto),
                                description: '«No la pidió», «La certifico luego» o «Falta el NIT»',
                            },
                            decidio: {
                                ...enumerado(['operador', 'caja']),
                                description:
                                    'operador = la eligió quien cobró con el interruptor; caja = la regla de la caja (automática, manual o su valor por defecto)',
                            },
                            elegido_por: {
                                ...nulable(id),
                                description: 'Quien eligió (null si decidió la caja)',
                            },
                            elegido_por_nombre: nulable(texto),
                            caja_id: nulable(id),
                            decidida_en: instante,
                        }),
                    ),
                    description:
                        'Certificación del cobro (contratos/certificacion-en-caja.md): null en pagos sin esa decisión (anteriores o que no entraron por POST /pagos), que cuentan como automatica. Siempre viene; opcional en el esquema hasta que las fixtures lo traigan',
                },
                diferencia: {
                    ...nulable(
                        objeto({
                            pendiente: {
                                ...Dinero,
                                description: 'Σ de lo que quedó pendiente en sus facturas',
                            },
                            tope: { ...Dinero, description: 'diferencia_cobro_tope de la empresa hoy' },
                            cabe: {
                                ...booleano,
                                description:
                                    'pendiente ≤ tope: se puede cerrar como gasto 5.3.05 (si no, 422 diferencia_sobre_tope)',
                            },
                            facturas: lista(objeto({ factura_id: id, pendiente: Dinero })),
                        }),
                    ),
                    description:
                        'Saldo que el pago dejó en sus facturas y que cerraría POST /pagos/:id/cerrar-diferencia (la misma consulta); null si no dejó saldo o el pago no está registrado. La acción cerrar_diferencia de acciones[] usa esta regla: permitida solo si cabe y ninguna factura está en anulación. Siempre viene; opcional en el esquema hasta que las fixtures lo traigan',
                },
            },
            ['acciones', 'fel_facturas', 'documento', 'certificacion_cobro', 'diferencia'],
        ),
    ],
})

export const EntradaHistorialPago = definirEsquema(
    'EntradaHistorialPago',
    objeto({
        accion: texto,
        titulo: {
            ...texto,
            description: 'Para la persona: «Cobro registrado», «Pago anulado», «Recibo reimpreso»…',
        },
        actor: objeto({ tipo: texto, id: nulable(id), nombre: nulable(texto) }),
        caja: {
            ...nulable(objeto({ id, nombre: texto })),
            description:
                'Caja del cobro o, en lo demás, la del turno que quien actuó tenía abierto; null sin caja',
        },
        turno_id: nulable(id),
        detalle: objeto({
            motivo: nulable(texto),
            monto: nulable(Dinero),
            factura_id: nulable(id),
            factura_destino_id: nulable(id),
        }),
        en: instante,
        tecnico: {
            ...objeto({ canal: nulable(texto), request_id: nulable(texto) }),
            description: '«Detalle técnico» plegado',
        },
    }),
)

export const HistorialPago = definirEsquema(
    'HistorialPago',
    objeto({ pago_id: id, data: lista(EntradaHistorialPago) }),
)

export const ReimpresionRecibo = definirEsquema(
    'ReimpresionRecibo',
    objeto({
        pago_id: id,
        documento: enumerado(['recibo', 'comprobante_cobro', 'pago']),
        recibo_numero: nulable(entero),
        cobro_id: nulable(id),
        reimpresion: objeto(
            {
                id: {
                    ...nulable(id),
                    description:
                        'La reimpresión registrada (fila del historial): con ella el PDF del recibo de cobro sale marcado (GET /documentos/recibo-cobro/:cobroId?reimpresion_id=). Siempre viene; opcional en el esquema hasta que las fixtures lo traigan',
                },
                en: instante,
                usuario_id: nulable(id),
                usuario_nombre: nulable(texto),
                marca: {
                    ...texto,
                    description: 'Texto que lleva la copia: «REIMPRESIÓN · 16/12/2026 10:22 · Ana Pérez»',
                },
            },
            ['id'],
        ),
        recibo: { ...nulable(Recibo), description: 'Con documento recibo: el Recibo de pago a imprimir' },
        cobro: { ...nulable(Cobro), description: 'Con documento comprobante_cobro: el cobro a imprimir' },
        pago: { ...Pago, description: 'El pago (con documento pago es lo que se imprime)' },
    }),
)
