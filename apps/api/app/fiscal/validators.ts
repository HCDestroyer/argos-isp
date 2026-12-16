import vine from '@vinejs/vine'
import { empresasConsulta, fechaIso, idEntidad, motivo, versionEsperada } from '#shared/validadores'
import { reglasPaginacion } from '#shared/paginacion'

/**
 * Validadores VineJS del módulo fiscal (de aquí sale el OpenAPI). Las reglas de negocio (rango del
 * parámetro, régimen, signo del impuesto) las valida cada acción con 422 por campo.
 */

const empresaOpcional = () =>
    idEntidad().nullable().optional().meta({ description: 'Empresa; por defecto la activa (X-Empresa-Id)' })

const ambito = () =>
    vine
        .enum(['empresa', 'global'] as const)
        .optional()
        .meta({
            description:
                'empresa (por defecto): de la empresa activa o empresa_id. global: de toda la instalación (alcance global; no en parámetros de alcance E)',
        })

export const consultaFechaValidator = vine.compile(
    vine.object({
        fecha: fechaIso()
            .optional()
            .meta({ description: 'Fecha de vigencia (YYYY-MM-DD); por defecto hoy en Guatemala' }),
        empresa_id: empresaOpcional(),
    }),
)

export const actualizarLocalizacionValidator = vine.compile(
    vine.object({
        codigo: vine
            .string()
            .trim()
            .regex(/^[a-z]{2}-\d{4}\.\d+$/)
            .optional()
            .meta({ description: 'Versión del paquete (gt-2026.1); por defecto la más reciente del país' }),
    }),
)

export const editarParametroValidator = vine.compile(
    vine.object({
        valor: vine.any().meta({
            // `object` sin más queda `Record<string, never>` en los tipos generados (pedido de A4)
            anyOf: [
                { type: 'string' },
                { type: 'number' },
                { type: 'boolean' },
                { type: 'array', items: {} },
                { type: 'object', additionalProperties: true },
            ],
            description:
                'Valor según el tipo del parámetro: porcentaje y monto como string decimal ("12.00", "2500.00"), entero, bool, fecha YYYY-MM-DD, texto, una de las opciones (enum) u objeto/lista con la forma del valor del paquete (json)',
        }),
        vigente_desde: fechaIso(),
        motivo: motivo(),
        ambito: ambito(),
        empresa_id: empresaOpcional(),
    }),
)

export const editarImpuestoValidator = vine.compile(
    vine.object({
        tasa: vine
            .string()
            .trim()
            .regex(/^\d{1,3}(\.\d{1,6})?$/)
            .meta({ description: 'Por ciento positivo ("15.00"); el signo de la retención es del impuesto' }),
        vigente_desde: fechaIso(),
        motivo: motivo(),
        activo: vine
            .boolean()
            .optional()
            .meta({ description: 'false = el impuesto deja de aplicar desde vigente_desde' }),
        ambito: ambito(),
        empresa_id: empresaOpcional(),
    }),
)

export const cambiarRegimenValidator = vine.compile(
    vine.object({
        regimen: vine.enum(['utilidades', 'opcional_simplificado', 'pequeno_contribuyente'] as const),
        vigente_desde: fechaIso(),

        aviso_sat: vine
            .object({
                numero: vine.string().trim().minLength(1).maxLength(60),
                fecha: fechaIso(),
            })
            .nullable()
            .optional()
            .meta({ description: 'Aviso a la SAT (LAT, art. 51); obligatorio en un cambio' }),
        motivo: vine.string().trim().maxLength(500).nullable().optional(),
        empresa_id: empresaOpcional(),
    }),
)

export const marcarAgenteRetenedorValidator = vine.compile(
    vine.object({
        activo: vine.boolean().optional().meta({
            description: 'true (por defecto) marca; false termina la designación desde vigente_desde',
        }),
        vigente_desde: fechaIso(),
        resolucion: vine
            .object({
                numero: vine.string().trim().maxLength(60).nullable().optional(),
                fecha: fechaIso().nullable().optional(),
            })
            .nullable()
            .optional()
            .meta({
                description: 'Resolución de la SAT que designa a la empresa (número y fecha opcionales)',
            }),
        motivo: vine.string().trim().maxLength(500).nullable().optional(),
        empresa_id: empresaOpcional(),
    }),
)

const camposEstablecimiento = {
    nombre: vine.string().trim().minLength(1).maxLength(150),
    direccion: vine.string().trim().maxLength(300).nullable().optional(),
    municipio: vine.string().trim().maxLength(100).nullable().optional(),
    departamento: vine.string().trim().maxLength(100).nullable().optional(),
    codigo_postal: vine
        .string()
        .trim()
        .regex(/^\d{5}$/)
        .nullable()
        .optional()
        .meta({ description: 'Código postal (5 dígitos) del RTU; sin él el DTE sale con 01001' }),
    cajas: vine.array(vine.number().withoutDecimals().min(1)).maxLength(200).optional().meta({
        description:
            'Cajas cuyos cobros certifican con este establecimiento (reemplaza el conjunto; una caja asignada a otro se mueve). P1: la factura sale de la sucursal de la caja que la cobra; lo que no pasa por caja, del por defecto',
    }),
    por_defecto: vine
        .boolean()
        .optional()
        .meta({ description: 'Establecimiento con el que se emite (uno por empresa)' }),
}

export const crearEstablecimientoValidator = vine.compile(
    vine.object({
        codigo: vine
            .number()
            .withoutDecimals()
            .min(1)
            .meta({ description: 'Código de establecimiento asignado por la SAT' }),
        ...camposEstablecimiento,
        empresa_id: empresaOpcional(),
    }),
)

export const editarEstablecimientoValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: camposEstablecimiento.nombre.optional(),
        direccion: camposEstablecimiento.direccion,
        municipio: camposEstablecimiento.municipio,
        departamento: camposEstablecimiento.departamento,
        codigo_postal: camposEstablecimiento.codigo_postal,
        cajas: camposEstablecimiento.cajas,
        activo: vine.boolean().optional(),
        por_defecto: camposEstablecimiento.por_defecto,
    }),
)

export const listarEstablecimientosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
    }),
)

export const agregarFraseValidator = vine.compile(
    vine.object({
        tipo_frase: vine.number().withoutDecimals().min(1),
        escenario: vine.number().withoutDecimals().min(1),
        texto: vine.string().trim().maxLength(500).nullable().optional().meta({
            description: 'Obligatorio al agregar; al retirar (activa = false) se toma el vigente',
        }),
        tipos_dte: vine.array(vine.string().trim().toUpperCase()).nullable().optional(),
        vigente_desde: fechaIso(),
        activa: vine
            .boolean()
            .optional()
            .meta({ description: 'false = la frase deja de aplicar desde vigente_desde' }),
        resolucion: vine
            .object({ numero: vine.string().trim().minLength(1).maxLength(60), fecha: fechaIso() })
            .nullable()
            .optional()
            .meta({ description: 'Resolución de la SAT (pago directo)' }),
        motivo: motivo(),
        empresa_id: empresaOpcional(),
    }),
)

/*
| FEL (fase 3, contrato §8 y §11.1)
*/

export const consultaEmpresaValidator = vine.compile(vine.object({ empresa_id: empresaOpcional() }))

/** `POST /fel/credenciales/:ambiente/probar`: `proveedor` opcional (por defecto el guardado). */
export const probarCredencialesFelValidator = vine.compile(
    vine.object({
        empresa_id: empresaOpcional(),
        proveedor: vine
            .enum(['infile', 'falso'] as const)
            .optional()
            .meta({ description: 'Certificador cuyas credenciales se prueban; por defecto el guardado' }),
    }),
)

export const configurarFelValidator = vine.compile(
    vine.object({
        empresa_id: empresaOpcional(),
        proveedor: vine
            .enum(['infile', 'falso'] as const)
            .nullable()
            .meta({
                description: 'Certificador; falso solo en pruebas. Obligatorio salvo con modo desactivada',
            }),
        ambiente: vine.enum(['pruebas', 'produccion'] as const),
        modo: vine.enum(['obligatoria', 'opcional', 'desactivada'] as const),
        version: vine.number().withoutDecimals().min(0).meta({
            description: 'version leída (0 si la empresa nunca se configuró); si cambió responde 409',
        }),
    }),
)

export const credencialesFelValidator = vine.compile(
    vine.object({
        empresa_id: empresaOpcional(),
        proveedor: vine.enum(['infile', 'falso'] as const).optional(),
        credenciales: vine.record(vine.string().trim().maxLength(500)).meta({
            description:
                'Campos del certificador (infile: usuario_firma, llave_firma, usuario_api, llave_api, correo_copia; falso: usuario, llave). Nunca se devuelven ni se auditan',
        }),
    }),
)

export const contingenciaFelValidator = vine.compile(
    vine.object({ empresa_id: empresaOpcional(), motivo: motivo() }),
)

export const listarDteValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        estado: vine
            .array(
                vine.enum([
                    'pendiente',
                    'enviando',
                    'certificado',
                    'error_temporal',
                    'rechazado',
                    'contingencia',
                    'anulacion_pendiente',
                    'anulado',
                ] as const),
            )
            // `?estado=x` (uno) o `?estado=x&estado=y` / `?estado[]=x&estado[]=y` (varios)
            .parse((valor) =>
                valor === undefined || valor === null || Array.isArray(valor) ? valor : [valor],
            )
            .optional()
            .meta({ description: 'Uno o varios estados (se repite el parámetro): cualquiera de ellos' }),
        desde: fechaIso()
            .optional()
            .meta({ description: 'Fecha de emisión desde (inclusive, en Guatemala)' }),
        hasta: fechaIso()
            .optional()
            .meta({ description: 'Fecha de emisión hasta (inclusive, en Guatemala)' }),
        documento_tipo: vine.enum(['factura', 'nota_credito', 'nota_debito'] as const).optional(),
        documento_id: idEntidad().optional(),
    }),
)

export const loteFelValidator = vine.compile(
    vine.object({
        empresa_id: empresaOpcional(),
        facturas: vine
            .array(idEntidad())
            .minLength(1)
            .maxLength(500)
            .optional()
            .meta({ description: 'Facturas a certificar; o desde/hasta (fecha de emisión, Guatemala)' }),
        desde: fechaIso().optional(),
        hasta: fechaIso().optional(),
    }),
)

// ---------------------------------------------------------------------------------------------
// Calendario fiscal (fase 7 PR A)
// ---------------------------------------------------------------------------------------------

/** `?x=a` (uno) o `?x=a&x=b` (varios) → lista. */
const repetible = (valor: unknown) =>
    valor === undefined || valor === null || Array.isArray(valor) ? valor : [valor]

export const listarObligacionesValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        impuesto: vine
            .array(
                vine.enum([
                    'iva_mensual',
                    'pc_mensual',
                    'isr_opcional_mensual',
                    'isr_trimestral',
                    'iso_trimestral',
                    'isr_anual',
                    'retenciones_iva',
                    'retenciones_isr',
                ] as const),
            )
            .parse(repetible)
            .optional()
            .meta({ description: 'Uno o varios impuestos (se repite el parámetro)' }),
        estado: vine
            .array(vine.enum(['pendiente', 'borrador', 'presentada', 'no_aplica'] as const))
            .parse(repetible)
            .optional()
            .meta({ description: 'Uno o varios estados (se repite el parámetro); por defecto todos' }),
        vencida: vine.boolean().optional().meta({
            description:
                'true = solo las vencidas sin presentar (pendiente o borrador con vence_en antes de hoy en Guatemala); false = las demás',
        }),
        desde: fechaIso().optional().meta({ description: 'Vence desde (inclusive)' }),
        hasta: fechaIso().optional().meta({ description: 'Vence hasta (inclusive)' }),
    }),
)

export const consultaFeriadosValidator = vine.compile(
    vine.object({
        anio: vine
            .number()
            .withoutDecimals()
            .range([2000, 2100])
            .optional()
            .meta({ description: 'Año; por defecto el año en curso (Guatemala)' }),
    }),
)

export const agregarFeriadoValidator = vine.compile(
    vine.object({
        fecha: fechaIso(),
        nombre: vine.string().trim().maxLength(120).nullable().optional().meta({
            description: 'Obligatorio al agregar; al retirar (activo = false) se toma el vigente',
        }),
        activo: vine
            .boolean()
            .optional()
            .meta({ description: 'false = la fecha deja de ser feriado (fila nueva; nada se borra)' }),
        motivo: motivo(),
    }),
)

// ---------------------------------------------------------------------------------------------
// Declaraciones (fase 7 PR B)
// ---------------------------------------------------------------------------------------------

const IMPUESTOS_DECLARACION = [
    'iva_mensual',
    'pc_mensual',
    'isr_opcional_mensual',
    'isr_trimestral',
    'iso_trimestral',
    'isr_anual',
    'retenciones_iva',
    'retenciones_isr',
] as const

/** AAAA-MM (mensuales), AAAA-Tn (trimestrales) o AAAA (anual) */
const PERIODO_DECLARACION = /^\d{4}(-(0[1-9]|1[0-2])|-T[1-4])?$/

export const calcularDeclaracionValidator = vine.compile(
    vine.object({
        impuesto: vine.enum(IMPUESTOS_DECLARACION).meta({
            description:
                'iva_mensual (SAT-2237), pc_mensual (SAT-2046), isr_opcional_mensual (SAT-1311), isr_trimestral (SAT-1361), iso_trimestral (SAT-1608), isr_anual (SAT-1411), retenciones_iva (SAT-2340), retenciones_isr',
        }),
        periodo: vine.string().trim().regex(PERIODO_DECLARACION).meta({
            description:
                'AAAA-MM en las mensuales, AAAA-Tn (T1 a T4) en isr_trimestral e iso_trimestral, AAAA en isr_anual; otro formato para el impuesto: 422 periodo',
        }),
        sustitutiva: vine.boolean().optional().meta({
            description: 'true para recalcular un periodo ya revisado o presentado (versión sustitutiva)',
        }),
        empresa_id: empresaOpcional(),
    }),
)

export const listarDeclaracionesValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        impuesto: vine.array(vine.enum(IMPUESTOS_DECLARACION)).parse(repetible).optional(),
        estado: vine
            .array(vine.enum(['borrador', 'revisada', 'presentada', 'sustituida'] as const))
            .parse(repetible)
            .optional(),
        periodo: vine.string().trim().regex(PERIODO_DECLARACION).optional().meta({
            description:
                'Periodo que empieza ese mes (AAAA-MM), trimestre (AAAA-Tn) o año (AAAA): compara el primer día',
        }),
    }),
)

export const marcarPresentadaValidator = vine.compile(
    vine.object({
        numero_formulario: vine.string().trim().minLength(3).maxLength(60),
        fecha_presentacion: fechaIso(),
        boleta: vine.string().trim().maxLength(60).nullable().optional(),
    }),
)

export const pagoDeclaracionValidator = vine.compile(
    vine.object({
        metodo: vine.enum(['caja', 'banco', 'cuenta_bancaria'] as const),
        caja_id: idEntidad().nullable().optional(),
        banco_id: idEntidad().nullable().optional(),
        cuenta_bancaria_id: idEntidad().nullable().optional(),
        fecha: fechaIso().nullable().optional().meta({ description: 'Fecha del pago; por defecto hoy' }),
        boleta: vine.string().trim().maxLength(60).nullable().optional(),
    }),
)

export const anularPagoDeclaracionValidator = vine.compile(
    vine.object({
        motivo: motivo(),
        fecha: fechaIso()
            .nullable()
            .optional()
            .meta({ description: 'Fecha del reverso; por defecto hoy (nunca anterior al pago)' }),
    }),
)

export const ajusteFiscalValidator = vine.compile(
    vine.object({
        empresa_id: empresaOpcional(),
        anio: vine.number().withoutDecimals().min(2000).max(2100).nullable().optional().meta({
            description: 'Año del ajuste (obligatorio salvo con anula_a)',
        }),
        trimestre: vine.number().withoutDecimals().min(1).max(4).nullable().optional().meta({
            description: 'Trimestre del cierre parcial (1 a 4); null o ausente = ajuste del ISR anual',
        }),
        efecto: vine
            .enum(['suma', 'resta'] as const)
            .nullable()
            .optional()
            .meta({
                description:
                    'suma (no deducible) o resta (renta exenta) a la renta imponible; obligatorio salvo con anula_a',
            }),
        concepto: vine.string().trim().minLength(3).maxLength(300),
        monto: vine
            .string()
            .trim()
            .regex(/^\d{1,12}(\.\d{1,2})?$/)
            .nullable()
            .optional()
            .meta({ description: 'Monto mayor que cero; obligatorio salvo con anula_a' }),
        anula_a: idEntidad().nullable().optional().meta({
            description: 'Ajuste que esta fila anula (repite su año, trimestre, efecto y monto)',
        }),
    }),
)

export const listarAjustesValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        anio: vine.number().withoutDecimals().min(2000).max(2100),
        trimestre: vine.number().withoutDecimals().min(1).max(4).optional(),
    }),
)

export const tableroValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

export const comparadorValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        crecimiento: vine
            .string()
            .trim()
            .regex(/^-?\d{1,3}(\.\d{1,2})?$/)
            .optional()
            .meta({
                description:
                    'Crecimiento mensual de las ventas para la proyección, en por ciento (p. ej. 1.50); por defecto la tendencia de los meses leídos',
            }),
    }),
)

export const consejosValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

export const ocultarConsejoValidator = vine.compile(
    vine.object({
        empresa_id: empresaOpcional(),
        alcance: vine
            .enum(['empresa', 'usuario'] as const)
            .optional()
            .meta({
                description: 'empresa (por defecto): para todos; usuario: solo para quien lo pide',
            }),
        motivo: vine.string().trim().maxLength(500).nullable().optional(),
    }),
)

/** `GET /fel/pendientes` (certificación opcional al cobrar, C3): lo cobrado sin certificar. */
export const pendientesFelValidator = vine.compile(
    vine.object({
        empresa_id: empresaOpcional(),
        agrupar: vine
            .enum(['caja', 'cajero', 'factura'] as const)
            .optional()
            .meta({ description: 'caja (por defecto), cajero o factura (la más vieja primero, con cursor)' }),
        hasta: fechaIso()
            .optional()
            .meta({ description: 'Solo lo cobrado hasta esta fecha (Guatemala); el cuadre es siempre al día' }),
        cursor: vine.string().trim().regex(/^\d+$/).optional().meta({ description: 'Con agrupar=factura' }),
        limit: vine.number().withoutDecimals().min(1).max(500).optional(),
    }),
)
