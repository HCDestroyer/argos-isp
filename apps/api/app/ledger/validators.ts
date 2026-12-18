import { CERTIFICACIONES_CAJA } from '#billing/certificacion_caja'
import { DENOMINACIONES } from '#ledger/resumen_turno'
import vine from '@vinejs/vine'
import { reglasPaginacion } from '#shared/paginacion'
import { dinero, empresasConsulta, fechaIso, idEntidad, motivo, versionEsperada } from '#shared/validadores'
import {
    CLAVES_CATEGORIA_EGRESO,
    CLAVES_CATEGORIA_EGRESO_CONSULTA,
    TIPOS_COMPROBANTE_EGRESO,
} from '#ledger/plan_cuentas'
import { METODOS_EGRESO } from '#ledger/egresos'
import { TIPOS_CAJA } from '#ledger/custodia'
import { MOTIVOS_APERTURA } from '#ledger/cajas'
import { DESDE_CIERRE } from '#ledger/apertura_caja'

const denominacionesConteo = () =>
    vine
        .array(
            vine.object({
                valor: vine.enum(DENOMINACIONES),
                cantidad: vine.number().withoutDecimals().min(0).max(1000000),
            }),
        )
        .maxLength(DENOMINACIONES.length)
        .nullable()
        .optional()

export const abrirCajaValidator = vine.compile(
    vine.object({
        fondo_inicial: dinero().nullable().optional().meta({
            description:
                'Ya no se escribe a mano (B1): sin él ni `denominaciones`, el turno abre con lo que quedó al cerrar el anterior o con el fondo fijo de la caja. Con `denominaciones`, debe ser su suma (422 rule denominaciones)',
        }),
        denominaciones: denominacionesConteo().meta({
            description:
                'Conteo de apertura por billete y moneda (Q200 … 1¢), el mismo formato del cierre. Lo contado es su suma',
        }),
        motivo: vine.enum(MOTIVOS_APERTURA).nullable().optional().meta({
            description:
                'Motivo de la diferencia al abrir (obligatorio con `nota` si lo contado por denominaciones no es lo esperado: 422 motivo_apertura_requerido)',
        }),
        nota: vine.string().trim().maxLength(500).nullable().optional().meta({
            description: 'Explicación de la diferencia al abrir (mínimo 3 caracteres; va con `motivo`)',
        }),
    }),
)

export const cerrarCajaValidator = vine.compile(
    vine.object({
        contado: dinero()
            .nullable()
            .optional()
            .meta({ description: 'Total contado; sin él, la suma de `denominaciones`' }),
        denominaciones: denominacionesConteo().meta({
            description: 'Conteo por billete y moneda (Q200 … 1¢)',
        }),
        fondo_siguiente: dinero()
            .nullable()
            .optional()
            .meta({ description: 'Efectivo que queda en la caja para el turno siguiente (≤ contado)' }),
        entregado_a: idEntidad().nullable().optional().meta({
            description: 'Usuario que recibe el resto (obligatorio si contado − fondo_siguiente > 0)',
        }),
        motivo: vine
            .string()
            .trim()
            .minLength(3)
            .maxLength(500)
            .nullable()
            .optional()
            .meta({ description: 'Obligatorio si hay diferencia entre esperado y contado' }),
        desde: vine.enum(DESDE_CIERRE).nullable().optional().meta({
            description:
                'Pantalla del panel desde la que se cierra: cajas, cajas_y_efectivo o barra_superior. Queda en el turno y la dice el 409 sin_turno_abierto a quien llegue tarde',
        }),
    }),
)

export const resumenTurnoValidator = vine.compile(
    vine.object({
        caja_id: idEntidad()
            .optional()
            .meta({ description: 'Caja; sin ella, la del turno abierto del usuario (su caja)' }),
    }),
)

export const listarTurnosValidator = vine.compile(vine.object({ ...reglasPaginacion }))

export const listarCajasValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

export const crearCajaValidator = vine.compile(
    vine.object({
        nombre: vine.string().trim().minLength(2).maxLength(80),
        cajero_id: idEntidad().nullable().optional().meta({
            description:
                'Caja de cobros: cajero asignado (opcional). Caja chica (tipo gastos): su encargado, obligatorio (422 en cajero_id)',
        }),
        empresa_id: idEntidad().nullable().optional().meta({
            description: 'Empresa de la caja; por defecto la activa (X-Empresa-Id)',
        }),
        tipo: vine.enum(TIPOS_CAJA).optional().meta({
            description: 'cobros (de fábrica) o gastos (caja chica, B9: fondo fijo, sin turnos ni cobros)',
        }),
        fondo_fijo: dinero().nullable().optional().meta({
            description:
                'Fondo fijo propio; sin él, el de la empresa (GET /cajas/ajustes): fondo_cobros o fondo_caja_chica',
        }),
        fiscal: vine.boolean().optional().meta({
            description:
                'B11: false = caja sin factura (recibo de pago, cuentas internas; aviso con FEL obligatoria)',
        }),
        usuarios: vine.array(idEntidad()).maxLength(200).optional().meta({
            description: 'B11: quiénes ven y usan la caja (vacío = todos los que la alcanzan por el ACL)',
        }),
        certificacion: vine.enum(CERTIFICACIONES_CAJA).optional().meta({
            description:
                'Certificación al cobrar: automatica (de fábrica), elige_operador o manual («Después»). Solo en una caja de cobros con factura (422 en certificacion); con FEL obligatoria solo automatica (422 certificacion_incompatible)',
        }),
        certificar_por_defecto: vine.boolean().nullable().optional().meta({
            description:
                'Cómo viene el interruptor (solo con elige_operador; 422 rule solo_elige_operador en las demás). Sin él, encendido',
        }),
    }),
)

/** B11: `PUT /cajas/:id` (caja sin factura, visibilidad y cajero o encargado). */
export const editarCajaValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(1).meta({ description: 'La de GET /cajas' }),
        fiscal: vine
            .boolean()
            .optional()
            .meta({ description: 'false = caja sin factura; con un turno abierto, 409 caja_turno_abierto' }),
        usuarios: vine
            .array(idEntidad())
            .maxLength(200)
            .optional()
            .meta({ description: 'Quiénes ven y usan la caja; [] = todos los del ACL' }),
        cajero_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Cajero (en una caja chica, su encargado: no se puede quitar, 422)' }),
        certificacion: vine.enum(CERTIFICACIONES_CAJA).optional().meta({
            description:
                'Certificación al cobrar: automatica (de fábrica), elige_operador o manual («Después»). Solo en una caja de cobros con factura (422 en certificacion); con FEL obligatoria solo automatica (422 certificacion_incompatible)',
        }),
        certificar_por_defecto: vine.boolean().nullable().optional().meta({
            description:
                'Cómo viene el interruptor (solo con elige_operador; 422 rule solo_elige_operador en las demás). Sin él, encendido',
        }),
    }),
)

/*
| B1 del plan de contabilidad (§5.7): entregas, custodia y ajustes
*/

export const entregarCajaValidator = vine.compile(
    vine.object({
        entregado_a: idEntidad().meta({
            description: 'Quien recibe (con cajas.recibir_entrega); tu propio usuario = «Lo deposito yo»',
        }),
    }),
)

export const recibirEntregaValidator = vine.compile(
    vine.object({
        contado: dinero()
            .nullable()
            .optional()
            .meta({ description: 'Lo que contaste; por defecto, lo entregado' }),
        motivo: motivo().nullable().optional().meta({
            description: 'Obligatorio si lo contado no es lo entregado (queda a cargo de quien entregó)',
        }),
    }),
)

export const rechazarEntregaValidator = vine.compile(vine.object({ motivo: motivo() }))

export const listarEntregasValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        empresas: empresasConsulta(),
        estado: vine.enum(['por_recibir', 'recibida', 'rechazada'] as const).optional(),
        caja_id: idEntidad().optional(),
        recibe_id: idEntidad().optional(),
    }),
)

export const receptoresValidator = vine.compile(
    vine.object({
        caja_id: idEntidad().meta({ description: 'Caja que cierra el turno y entrega' }),
    }),
)

export const custodiaValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().optional().meta({ description: 'Por defecto la empresa activa' }),
    }),
)

export const configurarCajasValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad().nullable().optional().meta({ description: 'Por defecto la empresa activa' }),
        version: vine
            .number()
            .withoutDecimals()
            .min(0)
            .meta({ description: 'La de GET /cajas/ajustes (0 = valores de fábrica)' }),
        fondo_cobros: dinero().optional().meta({ description: 'Fondo de cambio de cada caja de cobros' }),
        custodia_plazo_dias: vine
            .number()
            .withoutDecimals()
            .min(0)
            .max(30)
            .optional()
            .meta({ description: 'Días hábiles para depositar lo que se tiene en custodia' }),
        custodia_tope: dinero().optional().meta({ description: 'Efectivo máximo en custodia por persona' }),
        autoentrega: vine.boolean().optional().meta({ description: '«Lo deposito yo» permitido' }),
        fondo_caja_chica: dinero()
            .optional()
            .meta({ description: 'B9: fondo fijo de cada caja chica (sin tope por gasto)' }),
    }),
)

/** Consultas del libro: la empresa activa o el consolidado. */
export const libroEmpresasValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

export const balanceValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        hasta: fechaIso().optional().meta({ description: 'Saldos al día (por defecto hoy, Guatemala)' }),
    }),
)

export const estadoResultadosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        desde: fechaIso().optional().meta({
            description:
                'Por defecto el día 1 del mes de hasta (con agrupar=mes, el día 1 del mes de hace 11 meses: 12 meses)',
        }),
        hasta: fechaIso().optional().meta({ description: 'Por defecto hoy (Guatemala)' }),
        agrupar: vine
            .enum(['mes'] as const)
            .optional()
            .meta({
                description:
                    'mes: agrega `meses` (ingresos, gastos y resultado de cada mes del rango, también los meses sin movimiento) a cada empresa y al total, para la gráfica',
            }),
    }),
)

export const integridadValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        desde: fechaIso().optional().meta({
            description: 'Recalcula el hash de los asientos con fecha desde este día (sin rango, todos)',
        }),
        hasta: fechaIso().optional().meta({ description: 'Hasta este día (inclusive)' }),
        desde_sello: vine
            .number()
            .withoutDecimals()
            .min(1)
            .optional()
            .meta({ description: 'Recalcula el hash de los sellos desde este número (inclusive)' }),
        hasta_sello: vine
            .number()
            .withoutDecimals()
            .min(1)
            .optional()
            .meta({ description: 'Hasta este sello' }),
    }),
)

export const diarioValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        desde: fechaIso().optional(),
        hasta: fechaIso().optional(),
        origen_tipo: vine
            .enum([
                'factura',
                'pago',
                'mora',
                'nota_credito',
                'egreso',
                'cierre_caja',
                'apertura_caja',
                'entrega_caja',
                'reposicion_caja',
                'conteo_caja',
                'recibo_interno',
                'ajuste',
                'reclasificacion',
                'liquidacion_cobro',
                'deposito',
                'traslado',
                'banco',
                'provision',
                'castigo',
                'diferencia_cobro',
                'compra',
                'pago_proveedor',
                'depreciacion',
                'baja_activo',
                'diferido',
                'alta_activo',
                'lealtad',
                'sorteo',
                'bonificacion',
                'diferencia_conciliacion',
                'cierre_anual',
                'liquidacion_impuesto',
                'pago_impuesto',
                'inventario',
                'devolucion_saldo',
                'anticipo_proveedor',
                'aplicacion_anticipo',
                'constancia_recibida',
            ] as const)
            .optional(),
        origen_id: idEntidad()
            .optional()
            .meta({ description: 'Asientos de este origen (con origen_tipo: la factura, el pago…)' }),
    }),
)

export const mayorValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        cuenta_id: idEntidad(),
        cliente_id: idEntidad().optional().meta({ description: 'Auxiliar de un cliente' }),
        desde: fechaIso().optional(),
        hasta: fechaIso().optional(),
    }),
)

/*
|--------------------------------------------------------------------------
| Egresos
|--------------------------------------------------------------------------
*/

export const registrarEgresoValidator = vine.compile(
    vine.object({
        categoria: vine
            .enum(CLAVES_CATEGORIA_EGRESO)
            .meta({ description: 'Categoría (GET /egresos/categorias)' }),
        monto: dinero(),
        metodo: vine.enum(METODOS_EGRESO).meta({
            description:
                'De dónde sale el dinero: caja (efectivo), banco (del libro) o cuenta_bancaria propia',
        }),
        fecha: fechaIso().optional().meta({ description: 'Fecha contable (por defecto hoy; no futura)' }),
        caja_id: idEntidad().nullable().optional().meta({
            description: 'Con caja; sin ella, la del turno abierto del usuario o la principal',
        }),
        banco_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Con banco; por defecto el banco principal' }),
        cuenta_bancaria_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Obligatoria con cuenta_bancaria (GET /cuentas-bancarias)' }),
        proveedor: vine.string().trim().maxLength(150).nullable().optional(),
        descripcion: vine.string().trim().maxLength(500).nullable().optional(),
        comprobante: vine
            .string()
            .trim()
            .maxLength(100)
            .nullable()
            .optional()
            .meta({ description: 'Número o serie del documento del proveedor (opcional)' }),
        comprobante_tipo: vine.enum(TIPOS_COMPROBANTE_EGRESO).nullable().optional().meta({
            description:
                'ticket, factura o recibo. Obligatorio cuando el gasto lleva comprobante: con `comprobante` sin él, 422 en `comprobante_tipo`',
        }),
    }),
)

export const anularEgresoValidator = vine.compile(vine.object({ motivo: motivo() }))

export const revertirAsientoValidator = vine.compile(
    vine.object({
        motivo: motivo(),
        fecha: fechaIso().optional().meta({
            description:
                'Fecha contable del reverso (por defecto hoy). No anterior al original ni en un mes cerrado',
        }),
    }),
)

export const listarEgresosValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        ...reglasPaginacion,
        desde: fechaIso().optional(),
        hasta: fechaIso().optional(),
        categoria: vine.enum(CLAVES_CATEGORIA_EGRESO_CONSULTA).optional(),
        metodo: vine.enum(METODOS_EGRESO).optional(),
        estado: vine.enum(['registrado', 'anulado'] as const).optional(),
        caja_id: idEntidad().optional().meta({
            description: 'Solo los de esta caja (obligatoria sin egresos.ver: el cajero ve su caja)',
        }),
        turno_id: idEntidad()
            .optional()
            .meta({ description: 'Solo los de este turno de caja (alternativa a caja_id sin egresos.ver)' }),
        cuenta_bancaria_id: idEntidad().optional(),
    }),
)

/*
|--------------------------------------------------------------------------
| Cierre mensual
|--------------------------------------------------------------------------
*/

const periodo = {
    empresa_id: idEntidad().nullable().optional().meta({
        description: 'Empresa cuyo libro se cierra o reabre; por defecto la activa (X-Empresa-Id)',
    }),
    anio: vine.number().withoutDecimals().range([2000, 2100]),
    mes: vine.number().withoutDecimals().range([1, 12]),
}

export const cerrarPeriodoValidator = vine.compile(vine.object(periodo))

export const reabrirPeriodoValidator = vine.compile(vine.object({ ...periodo, motivo: motivo() }))

export const listarCierresValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        empresas: empresasConsulta(),
        estado: vine.enum(['cerrado', 'reabierto'] as const).optional(),
    }),
)

export const inicioContabilidadValidator = vine.compile(
    vine.object({
        empresas: empresasConsulta(),
        periodo: vine
            .string()
            .trim()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
            .optional()
            .meta({
                description:
                    'Mes YYYY-MM de los pasos del mes (por defecto el mes en curso de Guatemala; uno futuro = el actual)',
            }),
    }),
)

/*
| B9 del plan de contabilidad (§5.7): caja chica
*/

/** Multipart sin campos (solo el archivo): `POST /egresos/:id/comprobante`. */
export const sinCampos = vine.compile(vine.object({}))

/** Campos del multipart de `POST /cajas/:id/gastos` (el archivo va aparte, en `archivo`). */
export const gastoCajaChicaValidator = vine.compile(
    vine.object({
        categoria: vine
            .enum(CLAVES_CATEGORIA_EGRESO)
            .meta({ description: 'Tipo de gasto (GET /egresos/categorias)' }),
        monto: dinero(),
        descripcion: vine
            .string()
            .trim()
            .minLength(2)
            .maxLength(500)
            .meta({ description: 'En qué se gastó' }),
        fecha: fechaIso().optional().meta({ description: 'Por defecto hoy; no futura' }),
        proveedor: vine.string().trim().maxLength(150).nullable().optional(),
        comprobante: vine
            .string()
            .trim()
            .maxLength(100)
            .nullable()
            .optional()
            .meta({ description: 'Número o serie del ticket, recibo o factura (opcional)' }),
        comprobante_tipo: vine.enum(TIPOS_COMPROBANTE_EGRESO).meta({
            description: 'Qué es el comprobante adjunto: ticket, factura o recibo (obligatorio)',
        }),
        con_factura: vine.boolean().optional().meta({
            description:
                'Trae factura a nombre de la empresa: la respuesta pide seguir con POST /compras/desde-egreso/:egreso_id (IVA)',
        }),
    }),
)

export const reponerCajaChicaValidator = vine.compile(
    vine.object({
        desde: vine.enum(['custodia', 'banco'] as const).meta({
            description: 'custodia (la tuya, 1.1.15) o banco (banco_id, cuenta_bancaria_id o el principal)',
        }),
        banco_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Banco del libro (GET /bancos-libro)' }),
        cuenta_bancaria_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Cuenta bancaria propia (GET /cuentas-bancarias)' }),
        referencia: vine
            .string()
            .trim()
            .maxLength(120)
            .nullable()
            .optional()
            .meta({ description: 'Cheque o retiro' }),
        monto: dinero().nullable().optional().meta({
            description:
                'Confirmación: lo que muestra GET /cajas/:id/caja-chica en por_reponer (422 monto_distinto)',
        }),
        fecha: fechaIso().optional().meta({ description: 'Por defecto hoy; no futura' }),
    }),
)

export const contarCajaValidator = vine.compile(
    vine.object({
        contado: dinero(),
        motivo: vine
            .string()
            .trim()
            .maxLength(500)
            .nullable()
            .optional()
            .meta({ description: 'Obligatorio si no cuadra (mínimo 3 letras)' }),
    }),
)

/*
|--------------------------------------------------------------------------
| Subcuentas de gasto e ingreso (B7 del plan de contabilidad)
|--------------------------------------------------------------------------
*/

export const crearCuentaValidator = vine.compile(
    vine.object({
        padre_id: idEntidad().meta({
            description: 'Grupo del plan (no imputable) de gastos o ingresos, p. ej. 5.2',
        }),
        nombre: vine.string().trim().minLength(3).maxLength(120),
        empresa_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Empresa dueña (por defecto la activa)' }),
        categoria_fiscal: vine
            .enum([
                'deducible',
                'no_deducible',
                'limite_parientes',
                'limite_exterior',
                'limite_viaticos',
                'donacion_ong',
                'publicidad',
                'depreciacion',
            ] as const)
            .nullable()
            .optional()
            .meta({ description: 'Solo en gastos: cómo cuenta para el ISR' }),
    }),
)

export const cambiarActivaCuentaValidator = vine.compile(
    vine.object({
        motivo: vine.string().trim().maxLength(500).nullable().optional(),
        version: versionEsperada(),
    }),
)

/*
|--------------------------------------------------------------------------
| Cuentas de ingreso (aprobado 16 dic; `contratos/cuentas-ingreso.md`)
|--------------------------------------------------------------------------
*/

const empresaCuentasIngreso = () =>
    idEntidad().optional().meta({ description: 'Empresa (por defecto la activa, X-Empresa-Id)' })

export const verCuentasIngresoValidator = vine.compile(vine.object({ empresa_id: empresaCuentasIngreso() }))

export const listarCuentasIngresoValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        empresa_id: empresaCuentasIngreso(),
        q: vine
            .string()
            .trim()
            .maxLength(100)
            .optional()
            .meta({ description: 'Busca por nombre (y código)' }),
        propia: vine.boolean().optional().meta({
            description: 'true = solo con cuenta propia; false = solo los que siguen la de siempre',
        }),
    }),
)

export const siguienteCodigoIngresoValidator = vine.compile(
    vine.object({
        empresa_id: empresaCuentasIngreso(),
    }),
)

export const cuentasAsignablesValidator = vine.compile(
    vine.object({
        empresa_id: empresaCuentasIngreso(),
        q: vine.string().trim().maxLength(100).optional().meta({ description: 'Busca por código o nombre' }),
    }),
)

const cuentaIngresoElegida = () =>
    idEntidad().nullable().meta({
        description:
            'Cuenta de 4.1 (o subcuenta) común o de la empresa, activa y no del sistema; null = usar la de siempre (en la de siempre: la de fábrica)',
    })

const versionLeida = () =>
    vine.number().withoutDecimals().min(0).meta({
        description:
            'version leída en GET /libro/cuentas-ingreso* (0 = nunca se asignó); si cambió responde 409',
    })

export const fijarCuentaDefectoValidator = vine.compile(
    vine.object({
        empresa_id: empresaCuentasIngreso(),
        cuenta_id: cuentaIngresoElegida(),
        version: versionLeida(),
    }),
)

export const asignarCuentasIngresoValidator = vine.compile(
    vine.object({
        empresa_id: empresaCuentasIngreso(),
        ambito: vine.enum(['plan', 'concepto', 'adicional'] as const),
        referencias: vine
            .array(
                vine.object({
                    id: idEntidad().meta({ description: 'plan_id, concepto_id o adicional_id' }),
                    componente: vine
                        .enum(['internet', 'cable', 'iptv'] as const)
                        .nullable()
                        .optional()
                        .meta({
                            description:
                                'Solo en planes: el componente (sin él, internet o el único que trae el plan)',
                        }),
                    version: versionLeida(),
                }),
            )
            .minLength(1)
            .maxLength(200),
        cuenta_id: cuentaIngresoElegida(),
    }),
)
