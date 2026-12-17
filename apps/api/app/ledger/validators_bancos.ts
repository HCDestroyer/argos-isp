import vine from '@vinejs/vine'
import { reglasPaginacion } from '#shared/paginacion'
import { dinero, empresasConsulta, fechaIso, idEntidad, motivo, versionEsperada } from '#shared/validadores'

/**
 * Validadores de cobros y bancos (contrato de localización fiscal §10.3 y §10.9, fase 4).
 */

/** Monto con signo (líneas del extracto: + entra al banco, − sale). */
const montoConSigno = () =>
    vine
        .string()
        .trim()
        .regex(/^-?\d{1,12}(\.\d{1,2})?$/)
        .meta({
            description: 'Monto con signo y hasta 2 decimales: + entra a la cuenta, − sale',
            examples: ['-15.00'],
        })

/** Cuenta bancaria del libro: una de las tres formas (`#ledger/cuentas_banco`). */
const cuentaBanco = (quien: string) => ({
    cuenta_bancaria_id: idEntidad()
        .nullable()
        .optional()
        .meta({ description: `${quien}: cuenta bancaria propia (GET /cuentas-bancarias)` }),
    banco_id: idEntidad()
        .nullable()
        .optional()
        .meta({ description: `${quien}: banco del libro (GET /libro/bancos)` }),
    cuenta_id: idEntidad()
        .nullable()
        .optional()
        .meta({ description: `${quien}: subcuenta 1.1.02.NN del libro (una sola de las tres formas)` }),
})

const texto = (max: number) => vine.string().trim().maxLength(max)

/*
| Cobros por liquidar
*/

export const crearProveedorCobroValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional().meta({ description: 'Por defecto la empresa activa' }),
        metodo: vine.enum(['pasarela', 'agente', 'debito'] as const),
        pasarela: texto(60)
            .nullable()
            .optional()
            .meta({ description: 'Solo pasarela: el nombre que trae el pago (falsa, recurrente…)' }),
        nombre: vine.string().trim().minLength(2).maxLength(80),
        desde: fechaIso()
            .nullable()
            .optional()
            .meta({ description: 'Fecha de corte (por defecto hoy; no anterior a hoy)' }),
        ...cuentaBanco('Banco que recibe las liquidaciones'),
    }),
)

export const editarProveedorCobroValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: vine.string().trim().minLength(2).maxLength(80).nullable().optional(),
        activo: vine.boolean().nullable().optional(),
        desde: fechaIso().nullable().optional().meta({ description: 'No se edita (422 campo_solo_lectura)' }),
        ...cuentaBanco('Banco que recibe las liquidaciones'),
    }),
)

export const liquidarCobrosValidator = vine.compile(
    vine.object({
        proveedor_cobro_id: idEntidad(),
        fecha: fechaIso().nullable().optional().meta({ description: 'Fecha del depósito; por defecto hoy' }),
        referencia: vine.string().trim().minLength(1).maxLength(120),
        bruto: montoConSigno(),
        comision: dinero(),
        neto: montoConSigno().nullable().optional(),
        pagos: vine.array(idEntidad()).maxLength(5000),
        contracargos: vine
            .array(idEntidad())
            .maxLength(5000)
            .nullable()
            .optional()
            .meta({ description: 'Pagos ya liquidados y después anulados que el proveedor descuenta' }),
        archivo: texto(200).nullable().optional(),
        sha256: vine
            .string()
            .trim()
            .regex(/^[0-9a-fA-F]{64}$/)
            .nullable()
            .optional()
            .meta({ description: 'sha256 del archivo original (lo calcula quien lo leyó)' }),
        nota: texto(500).nullable().optional(),
        ...cuentaBanco('Banco donde se depositó el neto (por defecto el del proveedor)'),
    }),
)

export const listarLiquidacionesValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        proveedor_cobro_id: idEntidad().optional(),
        desde: fechaIso().optional(),
        hasta: fechaIso().optional(),
    }),
)

export const empresasBancosValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

/*
| Depósitos y traslados
*/

export const depositarCajaValidator = vine.compile(
    vine.object({
        monto: dinero(),
        boleta: vine.string().trim().minLength(1).maxLength(80).meta({ description: 'Número de la boleta' }),
        fecha: fechaIso().nullable().optional().meta({ description: 'Por defecto hoy; no futura' }),
        desde: vine
            .enum(['custodia', 'turno'] as const)
            .nullable()
            .optional()
            .meta({
                description:
                    'custodia (lo que recibiste con «Recibí») o turno (efectivo del turno abierto de la caja). Sin él: la custodia si alcanza; si no, el turno',
            }),
        ...cuentaBanco('Cuenta que recibe el depósito'),
    }),
)

/** B1: depósito desde la custodia de quien deposita, sin caja ni turno. */
export const depositarCustodiaValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional().meta({ description: 'Por defecto la empresa activa' }),
        monto: dinero(),
        boleta: vine.string().trim().minLength(1).maxLength(80).meta({ description: 'Número de la boleta' }),
        fecha: fechaIso().nullable().optional().meta({ description: 'Por defecto hoy; no futura' }),
        ...cuentaBanco('Cuenta que recibe el depósito'),
    }),
)

export const trasladarValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional(),
        monto: dinero(),
        fecha: fechaIso().nullable().optional().meta({ description: 'Por defecto hoy; no futura' }),
        referencia: vine.string().trim().minLength(1).maxLength(120),
        origen: vine.object(cuentaBanco('Cuenta de la que sale')),
        destino: vine.object(cuentaBanco('Cuenta a la que llega')),
    }),
)

export const listarDepositosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        estado: vine.enum(['en_transito', 'acreditado'] as const).optional(),
        anulados: vine
            .enum(['incluir', 'solo'] as const)
            .optional()
            .meta({
                description:
                    'B5: sin el filtro solo los vigentes; incluir = también los anulados (anulado = true); solo = únicamente los anulados',
            }),
        caja_id: vine.number().withoutDecimals().positive().optional().meta({
            description: 'Solo los de esta caja (obligatoria sin bancos.ver: el cajero ve su caja)',
        }),
        turno_id: vine
            .number()
            .withoutDecimals()
            .positive()
            .optional()
            .meta({ description: 'Solo los de este turno' }),
    }),
)

export const listarTransitosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        estado: vine.enum(['en_transito', 'acreditado'] as const).optional(),
    }),
)

/*
| Extractos y conciliación
*/

export const importarExtractoValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional(),
        ...cuentaBanco('Cuenta del extracto'),
        desde: fechaIso(),
        hasta: fechaIso(),
        saldo_inicial: montoConSigno(),
        saldo_final: montoConSigno(),
        archivo: texto(200).nullable().optional(),
        sha256: vine
            .string()
            .trim()
            .regex(/^[0-9a-fA-F]{64}$/)
            .nullable()
            .optional()
            .meta({ description: 'sha256 del archivo original (lo calcula quien lo leyó)' }),
        motivo_no_encadena: motivo()
            .nullable()
            .optional()
            .meta({ description: 'Fuerza un saldo inicial distinto del final del extracto anterior' }),
        lineas: vine
            .array(
                vine.object({
                    fecha: fechaIso(),
                    descripcion: vine.string().trim().minLength(1).maxLength(300),
                    referencia: texto(120).nullable().optional(),
                    monto: montoConSigno(),
                    saldo: montoConSigno().nullable().optional(),
                }),
            )
            .minLength(1)
            .maxLength(20000),
    }),
)

export const listarExtractosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        cuenta_id: idEntidad().optional(),
    }),
)

/** Partes de la diferencia al conciliar (plan de contabilidad §5.8, B3). */
const diferenciasConciliacion = () =>
    vine
        .array(
            vine.object({
                motivo_id: idEntidad().meta({
                    description: 'Motivo de diferencia (GET /bancos/motivos-diferencia)',
                }),
                monto: dinero(),
                nota: texto(300).nullable().optional(),
                cuenta: vine.string().trim().maxLength(40).nullable().optional().meta({
                    description: 'Código de la cuenta, solo para un motivo sin cuenta propia («otra razón»)',
                }),
            }),
        )
        .maxLength(10)
        .nullable()
        .optional()
        .meta({
            description:
                'Lo que explica que la línea no sea igual a lo emparejado: Σ montos = |línea − emparejado|, todos en el sentido de la diferencia',
        })

const lineaYEmparejado = () => ({
    linea_id: idEntidad(),
    movimientos: vine.array(idEntidad()).maxLength(500).nullable().optional().meta({
        description:
            'Movimientos del libro en la cuenta del extracto (GET /bancos/movimientos-sin-conciliar)',
    }),
    depositos: vine.array(idEntidad()).maxLength(500).nullable().optional().meta({
        description: 'Depósitos de caja en tránsito que llegan con esta línea (asiento Banco / 1.1.11)',
    }),
    traslados: vine
        .array(idEntidad())
        .maxLength(500)
        .nullable()
        .optional()
        .meta({ description: 'Traslados en tránsito que llegan a esta cuenta con esta línea' }),
    diferencias: diferenciasConciliacion(),
})

export const conciliarValidator = vine.compile(vine.object({ ...lineaYEmparejado() }))

export const pedirAprobacionDiferenciaValidator = vine.compile(
    vine.object({
        ...lineaYEmparejado(),
        explicacion: vine.string().trim().minLength(5).maxLength(500).meta({
            description: 'Qué pasó con la diferencia (la lee quien aprueba)',
        }),
    }),
)

export const rechazarDiferenciaValidator = vine.compile(vine.object({ motivo: motivo() }))

export const listarDiferenciasValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        empresas: empresasConsulta(),
        estado: vine.enum(['aplicada', 'pendiente', 'aprobada', 'rechazada', 'anulada'] as const).optional(),
        extracto_id: idEntidad().optional(),
        desde: fechaIso().optional(),
        hasta: fechaIso().optional(),
    }),
)

export const diferenciasPendientesValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        empresas: empresasConsulta(),
        extracto_id: idEntidad().optional(),
    }),
)

export const configurarDiferenciasValidator = vine.compile(
    vine.object({
        version: vine
            .number()
            .withoutDecimals()
            .min(0)
            .meta({ description: 'version leída (0 si nunca se guardó); si cambió responde 409' }),
        tope_linea: dinero().optional().meta({
            description: 'Diferencia que quien concilia acepta solo por línea (Q 10.00 de fábrica)',
        }),
        tope_dia: dinero().optional().meta({
            description: 'Diferencia que quien concilia acepta solo en el día (Q 50.00 de fábrica)',
        }),
    }),
)

const camposMotivo = {
    sentido: vine
        .enum(['menos', 'mas', 'ambos'] as const)
        .optional()
        .meta({ description: 'menos: el banco muestra de menos; mas: de más' }),
    se_ofrece_en: vine
        .enum(['cualquiera', 'depositos', 'cobros'] as const)
        .optional()
        .meta({
            description: 'depositos: con un depósito de efectivo; cobros: con un pago o una liquidación',
        }),
    cuenta_banco_id: idEntidad()
        .nullable()
        .optional()
        .meta({ description: 'Solo en esta cuenta bancaria (1.1.02.NN); null = todas' }),
    texto: texto(80).nullable().optional().meta({ description: 'Solo si el texto del banco lo contiene' }),
    limite_tipo: vine.enum(['fijo', 'porcentaje', 'sin_limite'] as const).optional(),
    limite_valor: dinero()
        .nullable()
        .optional()
        .meta({ description: 'Q por línea (fijo) o % de lo emparejado (porcentaje)' }),
    cuenta_codigo: vine.string().trim().maxLength(40).nullable().optional().meta({
        description:
            'Cuenta a la que va; null = la elige quien concilia (y entonces siempre pide aprobación)',
    }),
    cuenta_contra_tope: vine.boolean().optional(),
    siempre_aprobacion: vine.boolean().optional(),
    activo: vine.boolean().optional(),
    orden: vine.number().withoutDecimals().min(0).max(10000).optional(),
}

export const crearMotivoDiferenciaValidator = vine.compile(
    vine.object({
        nombre: vine.string().trim().minLength(3).maxLength(80),
        ...camposMotivo,
    }),
)

export const editarMotivoDiferenciaValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: vine.string().trim().minLength(3).maxLength(80).optional(),
        ...camposMotivo,
    }),
)

export const aceptarSugerenciasValidator = vine.compile(
    vine.object({
        lineas: vine
            .array(idEntidad())
            .maxLength(1000)
            .nullable()
            .optional()
            .meta({ description: 'Solo estas líneas; sin él, todas las seguras del extracto' }),
    }),
)

export const marcarPorIdentificarValidator = vine.compile(
    vine.object({
        nota: vine
            .string()
            .trim()
            .minLength(3)
            .maxLength(500)
            .meta({ description: 'Qué se sabe de la línea' }),
    }),
)

export const anularConciliacionValidator = vine.compile(vine.object({ motivo: motivo() }))

export const reatribuirLlegadaValidator = vine.compile(
    vine.object({
        tipo: vine.enum(['deposito', 'traslado'] as const),
        documento_id: idEntidad().meta({
            description: 'Depósito o traslado al que se atribuyó la llegada por error',
        }),
        nuevo_tipo: vine.enum(['deposito', 'traslado'] as const),
        nuevo_documento_id: idEntidad().meta({
            description: 'Depósito o traslado en tránsito que en verdad llegó',
        }),
        motivo: motivo(),
    }),
)

export const registrarDesdeExtractoValidator = vine.compile(
    vine.object({
        cuenta: vine.string().trim().maxLength(40).nullable().optional().meta({
            description:
                'Código de la contrapartida; por defecto 5.3.07 Gastos y comisiones bancarias en un cargo (obligatoria en un abono)',
        }),
        descripcion: texto(300).nullable().optional(),
    }),
)

/** B10: aceptar la «pareja con retención» de una línea del extracto. */
export const conciliarConRetencionValidator = vine.compile(
    vine.object({
        factura_id: idEntidad().meta({
            description: 'Factura de la sugerencia con_retencion (GET /bancos/extractos/:id/sugerencias)',
        }),
    }),
)

export const movimientosSinConciliarValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        cuenta_id: idEntidad(),
        hasta: fechaIso().optional(),
    }),
)

const condicionRegla = {
    nombre: vine.string().trim().minLength(2).maxLength(80),
    cuenta_id: idEntidad()
        .nullable()
        .optional()
        .meta({ description: 'Solo en esta cuenta bancaria; null = todas' }),
    tipo_condicion: vine.enum(['contiene', 'regex'] as const),
    patron: vine.string().trim().minLength(1).maxLength(200),
    monto_min: montoConSigno().nullable().optional(),
    monto_max: montoConSigno().nullable().optional(),
    accion: vine.enum(['contrapartida', 'cliente'] as const),
    contrapartida: vine
        .string()
        .trim()
        .maxLength(40)
        .nullable()
        .optional()
        .meta({ description: 'Código de la cuenta (acción contrapartida)' }),
    prioridad: vine.number().withoutDecimals().range([0, 1000]).optional(),
    activa: vine.boolean().optional(),
}

export const crearReglaConciliacionValidator = vine.compile(
    vine.object({ empresa_id: idEntidad().nullable().optional(), ...condicionRegla }),
)

export const editarReglaConciliacionValidator = vine.compile(
    vine.object({ version: versionEsperada(), ...condicionRegla }),
)

export const reporteConciliacionValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        cuenta_id: idEntidad().optional(),
        fecha: fechaIso().optional().meta({ description: 'Al día (por defecto hoy, Guatemala)' }),
    }),
)

/*
| Cartera y diferencias de cobro (§10.9)
*/

export const cerrarDiferenciaValidator = vine.compile(
    vine.object({
        motivo: motivo().nullable().optional(),
        version: vine.number().withoutDecimals().min(1).optional().meta({
            description:
                'Versión del pago que leíste (también por cabecera If-Match): si otra persona lo cambió, 409 pago_cambiado',
        }),
    }),
)

export const provisionarCarteraValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional(),
        anio: vine.number().withoutDecimals().range([2000, 2100]),
        fecha: fechaIso().nullable().optional().meta({
            description:
                'Corte de los saldos deudores; por defecto el 31-dic del año (o hoy si es el año en curso)',
        }),
    }),
)

export const castigarCarteraValidator = vine.compile(
    vine.object({
        facturas: vine.array(idEntidad()).minLength(1).maxLength(500),
        motivo: vine.string().trim().maxLength(500),
        evidencia: vine.string().trim().maxLength(4000).optional().meta({
            description:
                'Gestión de cobro documentada (llamadas, cartas, avisos) del art. 21.20 de la LAT. Vacía: el resumen de las gestiones de cobro registradas del cliente (422 castigo_sin_evidencia si no tiene)',
        }),
    }),
)

export const listarCarteraValidator = vine.compile(
    vine.object({ empresas: empresasConsulta(), ...reglasPaginacion }),
)

/** B5: anular un depósito que el banco aún no muestra */
export const anularDepositoValidator = vine.compile(vine.object({ motivo: motivo() }))
