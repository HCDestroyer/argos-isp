/*
|--------------------------------------------------------------------------
| Rutas de facturación (A3): plantillas, facturas, pagos, promesas, estado de cuenta
|--------------------------------------------------------------------------
*/
import { exigeCapacidades, exigirCobroEquipo, exigirServicioIris } from '#integraciones/equipos/capacidades'
import { exigirBodega } from '#inventario/acceso_http'
import { definirRuta, redirigir, type Ruta } from '#shared/rutas'
import { lista, pagina } from '#shared/openapi/esquemas'
import DevolverSaldoFavor from '#billing/actions/devolver_saldo_favor'
import AnularDevolucionSaldo from '#billing/actions/anular_devolucion_saldo'
import { listarDevolucionesSaldo, verDevolucionSaldo } from '#billing/devoluciones_saldo'
import * as v from '#billing/validators'
import { listarPlantillas, obtenerPlantilla, serializarPlantilla } from '#billing/plantillas'
import CrearPlantilla from '#billing/actions/crear_plantilla'
import EditarPlantilla from '#billing/actions/editar_plantilla'
import RetirarPlantilla from '#billing/actions/retirar_plantilla'
import AsignarPlantillaSinPlantilla from '#billing/actions/asignar_plantilla_sin_plantilla'
import { vistaPreviaSinPlantilla } from '#billing/asignacion_plantilla'
import GenerarFacturas from '#billing/actions/generar_facturas'
import VencerFacturas from '#billing/actions/vencer_facturas'
import EjecutarCorte from '#billing/actions/ejecutar_corte'
import RegistrarPago from '#billing/actions/registrar_pago'
import AnularPago from '#billing/actions/anular_pago'
import AnularFactura, {
    MODOS_PAGOS_ANULACION,
    type ModoPagosAnulacion,
} from '#billing/actions/anular_factura'
import DesaplicarPago from '#billing/actions/desaplicar_pago'
import ReasignarPago from '#billing/actions/reasignar_pago'
import EnviarFactura from '#billing/actions/enviar_factura'
import { pagosAplicadosA } from '#billing/reasignaciones'
import { plazosSat } from '#billing/plazos_sat'
import { accionesDeFactura } from '#billing/factura_acciones'
import { pdfDeFactura } from '#billing/factura_pdf'
import { simularEnTransaccion } from '#shared/domain_action'
import { hoyGuatemala } from '#ledger/fechas'
import { permisosDeUsuario } from '#core/acl'
import type { Permiso } from '#core/permisos'
import EmitirNotaCredito from '#billing/actions/emitir_nota_credito'
import { listarNotasCredito, verNotaCredito } from '#billing/notas_credito'
import { dimensionesDePago, listarPagos, verPago, versionEsperada } from '#billing/pagos'
import { accionesDePago } from '#billing/pago_acciones'
import { certificacionDePago } from '#billing/certificacion_caja'
import { historialDePago } from '#billing/pago_historial'
import ReimprimirRecibo from '#billing/actions/reimprimir_recibo'
import { reimpresionDePeticion } from '#billing/reimpresiones'
import { listarRecibos, reciboDePago, verRecibo } from '#billing/recibos'
import { existeCaja } from '#ledger/cajas'
import { dimensionesDeCliente } from '#core/consultas/clientes'
import { ValidacionFallida } from '#shared/errores'
import type { HttpContext } from '@adonisjs/core/http'
import { estadoCuenta as leerEstadoCuenta } from '#billing/estado_cuenta'
import AsignarPerfilFiscal from '#billing/actions/asignar_perfil_fiscal'
import { simularRetenciones, vistaPerfilFiscal } from '#billing/perfil_fiscal'
import { exigirContactoIris } from '#billing/contacto_iris'
import cobranza from '#start/routes/cobranza'
import iptvEstadoCuenta from '#start/routes/iptv_estado_cuenta'
import pagosComprobantes from '#start/routes/pagos_comprobantes'
import { ComprobanteAprobado } from '#billing/esquemas_cobro'

import { dimensionesDeBonificacion, listarBonificaciones, verBonificacion } from '#billing/bonificaciones'
import { dimensionesDeFactura, listarFacturas, verFactura } from '#billing/facturas'
import { alcanceDePermiso, exigirAlcance } from '#core/acl'
import { exigirCliente, exigirServicio } from '#core/acceso_empresa'
import { empresasDeLaLista } from '#shared/empresa_activa'
import { exigirAcceso, exigirEmpresaPeticion } from '#billing/empresa'
import { verCobro } from '#billing/cobros_vista'
import type { EmpresasReporte } from '#billing/reportes/reportes'
import { alcancesDelToken } from '#middleware/autorizar_middleware'
import { NoEncontrado, Prohibido } from '#shared/errores'
import SustituirFactura from '#billing/actions/sustituir_factura'
import AnularNotaCredito from '#billing/actions/anular_nota_credito'
import db from '@adonisjs/lucid/services/db'
import {
    dimensionesDePromesa,
    dimensionesDeServicio as dimensionesDeServicioPromesa,
    listarPromesas,
    verPromesa,
} from '#billing/promesas'
import { ultimasCorridas } from '#billing/corridas'
import type { CanalPromesa } from '#billing/reglas_promesa'
import CrearPromesaPago from '#billing/actions/crear_promesa_pago'
import { simularPromesa } from '#billing/simulador_promesas'
import CrearCuentaBancaria from '#billing/actions/crear_cuenta_bancaria'
import EditarCuentaBancaria from '#billing/actions/editar_cuenta_bancaria'
import EmitirCargoUnico from '#billing/actions/emitir_cargo_unico'
import EmitirFacturasPeriodo from '#billing/actions/emitir_facturas_periodo'
import { vistaPreviaPeriodos } from '#billing/periodos_facturables'
import CrearConceptoCargo from '#billing/actions/crear_concepto_cargo'
import EditarConceptoCargo from '#billing/actions/editar_concepto_cargo'
import CrearMotivoSinCosto from '#billing/actions/crear_motivo_sin_costo'
import EditarMotivoSinCosto from '#billing/actions/editar_motivo_sin_costo'
import {
    listarConceptosCargo,
    listarMotivosSinCosto,
    verConceptoCargo,
    verMotivoSinCosto,
} from '#billing/cargos_unicos'
import { listarBancos, listarCuentasBancarias, verCuentaBancaria } from '#billing/cuentas_bancarias'
import AprobarPromesa from '#billing/actions/aprobar_promesa'
import RechazarPromesa from '#billing/actions/rechazar_promesa'
import CancelarPromesa from '#billing/actions/cancelar_promesa'
import AprobarComprobante from '#billing/actions/aprobar_comprobante'
import RechazarComprobante from '#billing/actions/rechazar_comprobante'
import {
    archivoDeComprobante,
    dimensionesDeComprobante,
    listarComprobantes,
    resumenComprobantes,
    verComprobante,
} from '#billing/comprobantes'
import {
    TAMANO_MAXIMO_COMPROBANTE,
    leerArchivoComprobante,
    extensionComprobante,
} from '#billing/comprobantes_archivos'
import RegistrarComprobante, {
    type ArchivoComprobante as ArchivoSubido,
} from '#billing/actions/registrar_comprobante'
import RegistrarReconexionTemporal from '#billing/actions/registrar_reconexion_temporal'
import { canalPromesaIris, exigirEmpresaActuacion, exigirIdempotenciaIris } from '#billing/iris'
import { readFile } from 'node:fs/promises'
import CrearCobroPasarela from '#billing/actions/crear_cobro_pasarela'
import ProcesarWebhookPasarela from '#billing/actions/procesar_webhook_pasarela'
import ConciliarPasarela from '#billing/actions/conciliar_pasarela'
import {
    descriptorPasarela,
    exigirPasarelaFalsaPermitida,
    nombresProveedores,
    proveedorConfigurado,
} from '#billing/pasarelas/pasarela'
import {
    configDeCuenta,
    empresaDeCuentaPasarela,
    listarCuentasPasarela,
    verCuentaPasarela,
    type FilaCuentaPasarela,
} from '#billing/pasarelas/cuentas'
import CrearCuentaPasarela from '#billing/actions/crear_cuenta_pasarela'
import EditarCuentaPasarela from '#billing/actions/editar_cuenta_pasarela'
import ProbarCuentaPasarela from '#billing/actions/probar_cuenta_pasarela'
import ActivarCuentaPasarela from '#billing/actions/activar_cuenta_pasarela'
import DesactivarCuentaPasarela from '#billing/actions/desactivar_cuenta_pasarela'
import {
    dimensionesDeCobroPasarela,
    listarCobrosPasarela,
    listarConciliaciones,
    verCobroPasarela,
} from '#billing/pasarelas/cobros'
import { DESCRIPCION_EXPORTACION, responderReporte } from '#billing/reportes/http'
import panelFinanciero from '#start/routes/panel_financiero'
import { resumenDashboard } from '#billing/reportes/resumenes'
import {
    altasBajas,
    carteraVencida,
    cierresCaja,
    cobranzaDiaria,
    egresosPorCategoria,
    facturadoVsCobrado,
    ingresos,
    ivaDelPeriodo,
    promesas as reportePromesas,
    bonificacionesPorMotivo,
} from '#billing/reportes/reportes'
import {
    ReporteAltasBajas,
    ReporteCarteraVencida,
    ReporteCierresCaja,
    ReporteCobranzaDiaria,
    ReporteEgresos,
    ReporteFacturadoCobrado,
    ReporteBonificaciones,
    ReporteIngresos,
    ReporteIva,
    ReportePromesas,
    ResumenDashboard,
} from '#billing/reportes/esquemas'
import {
    SimulacionPromesa,
    CobroPasarela,
    CuentaPasarela,
    ProveedorPasarela,
    ResultadoProbarCuentaPasarela,
    ConciliacionPasarela,
    ResultadoWebhookPasarela,
    ArchivoComprobante,
    Comprobante,
    PaginaComprobantes,
    ReconexionTemporal,
    EstadoCuenta,
    PerfilFiscalCliente,
    PerfilFiscalFactura,
    Banco,
    CuentaBancaria,
    ConceptoCargo,
    MotivoSinCosto,
    FacturaDetalle,
    PaginaFacturas,
    FacturaAnulada,
    SimulacionAnulacion,
    MovimientoPago,
    EnvioFactura,
    Bonificacion,
    CargoUnicoEmitido,
    NotaCredito,
    NotaCreditoEmitida,
    SustitucionFactura,
    Pago,
    PaginaPagos,
    PagoDetalle,
    HistorialPago,
    ReimpresionRecibo,
    DevolucionSaldo,
    Cobro,
    PlantillaFacturacion,
    VistaPreviaSinPlantilla,
    AsignacionSinPlantilla,
    PeriodosFacturables,
    FacturasPeriodoEmitidas,
    Promesa,
    ResultadoGeneracion,
    CorridasFacturacion,
    ResultadoCorte,
    ResultadoVencimiento,
    Recibo,
    PaginaRecibos,
} from '#billing/esquemas'

/** Empresas de un reporte: la activa o el consolidado (`?empresas=todas`, columna de empresa). */
function empresasReporte(ctx: HttpContext, consulta?: 'todas' | null): EmpresasReporte {
    const empresas = empresasDeLaLista(ctx.empresa, consulta)
    return { empresas, consolidado: consulta === 'todas' || empresas === null || empresas.length > 1 }
}

/** Estado de cuenta: las empresas del alcance (null = todas) o solo la pedida. */
function empresasEstadoCuenta(ctx: HttpContext, empresaId?: number): number[] | null {
    if (empresaId) {
        exigirEmpresaPeticion(ctx.empresa, empresaId)
        return [empresaId]
    }
    return ctx.empresa?.permitidas ?? null
}

/** Empresas de una lista (null = todas las de la instalación). */
async function empresasDeConsulta(ids: number[] | null): Promise<number[]> {
    if (ids !== null) return ids
    const filas = (await db.from('core.empresas').orderBy('id').select('id')) as Array<{ id: number }>
    return filas.map((f) => Number(f.id))
}

/** Cliente dueño de un servicio (404 si no existe: ya lo revisó `exigirServicio`). */
async function clienteDelServicio(servicioId: number): Promise<number> {
    const fila = await db.from('core.servicios').where('id', servicioId).select('cliente_id').firstOrFail()
    return Number(fila.cliente_id)
}

/** ¿El usuario de la petición tiene el permiso? (permisos extra que dependen del caso) */
async function tienePermiso(ctx: HttpContext, permiso: Permiso): Promise<boolean> {
    if (!ctx.auth.user) return false
    return Boolean(await alcanceDePermiso(ctx.auth.user.id, permiso, alcancesDelToken(ctx)))
}

/** Cuentas de ingreso: elegir la cuenta del concepto exige `libro.asignar_cuentas` (decisión 5). */
function puedeAsignarCuentas(ctx: HttpContext): Promise<boolean> {
    return tienePermiso(ctx, 'libro.asignar_cuentas')
}

const PERMISO_MODO: Record<ModoPagosAnulacion, Permiso> = {
    saldo_a_favor: 'pagos.desaplicar',
    otra_factura: 'pagos.reasignar',
    anular_pago: 'pagos.anular',
}

/** Las tres salidas del pago al anular y si el usuario tiene el permiso de cada una. */
async function modosPagos(ctx: HttpContext) {
    const modos = []
    for (const modo of MODOS_PAGOS_ANULACION) {
        const permitido = await tienePermiso(ctx, PERMISO_MODO[modo])
        modos.push({
            modo,
            permitido,
            motivo: permitido ? null : `Requiere el permiso ${PERMISO_MODO[modo]}`,
        })
    }
    return modos
}

/** La factura y sus moras. */
async function grupoDeFactura(id: number): Promise<number[]> {
    const filas = (await db
        .from('billing.facturas')
        .where((q) => q.where('id', id).orWhere('factura_origen_id', id))
        .select('id')) as Array<{ id: number }>
    return filas.map((f) => Number(f.id))
}

/**
 * Permisos que dependen del caso al anular (403): con DTE certificado, fel.anular dentro del plazo de
 * la SAT o facturas.nota_credito fuera de él; y el de la salida elegida para los pagos.
 */
async function exigirPermisosAnulacion(
    ctx: HttpContext,
    id: number,
    cuerpo: { pagos?: { modo: ModoPagosAnulacion } | null; nota_credito?: boolean | null },
) {
    const fila = await db
        .from('billing.facturas')
        .where('id', id)
        .select('id', 'tipo', 'empresa_id', 'emitida_en')
        .first()
    if (!fila) throw new NoEncontrado(`La factura ${id} no existe`)
    const plazos = await plazosSat(db.connection(), fila)
    if (plazos.dte?.estado === 'certificado') {
        const fuera = plazos.anulable_hasta !== null && hoyGuatemala() > plazos.anulable_hasta
        if (fuera && cuerpo.nota_credito === true && !(await tienePermiso(ctx, 'facturas.nota_credito'))) {
            throw new Prohibido('Anular con nota de crédito requiere además el permiso facturas.nota_credito')
        }
        if (!fuera && !(await tienePermiso(ctx, 'fel.anular'))) {
            throw new Prohibido('Anular una factura certificada requiere además el permiso fel.anular')
        }
    }
    if (cuerpo.pagos && !(await tienePermiso(ctx, PERMISO_MODO[cuerpo.pagos.modo]))) {
        throw new Prohibido(
            `Esa salida para el pago requiere además el permiso ${PERMISO_MODO[cuerpo.pagos.modo]}`,
        )
    }
}

const plantillas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/plantillas-facturacion',
        operacion: 'plantillasListar',
        resumen: 'Listar plantillas de facturación',
        etiqueta: 'facturacion',
        permiso: 'plantillas.ver',
        respuesta: { status: 200, descripcion: 'Plantillas', esquema: lista(PlantillaFacturacion) },
        handler: () => listarPlantillas(),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/plantillas-facturacion',
        operacion: 'plantillasCrear',
        resumen: 'Crear plantilla de facturación',
        etiqueta: 'facturacion',
        permiso: 'plantillas.crear',
        cuerpo: v.crearPlantillaValidator,
        respuesta: { status: 201, descripcion: 'Plantilla creada', esquema: PlantillaFacturacion },
        handler: (ctx, { cuerpo }) => new CrearPlantilla().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/plantillas-facturacion/:id',
        operacion: 'plantillasVer',
        resumen: 'Ver plantilla de facturación',
        etiqueta: 'facturacion',
        permiso: 'plantillas.ver',
        respuesta: { status: 200, descripcion: 'Plantilla', esquema: PlantillaFacturacion },
        handler: async (_ctx, { params }) => serializarPlantilla(await obtenerPlantilla(Number(params.id))),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/plantillas-facturacion/:id',
        operacion: 'plantillasEditar',
        resumen: 'Editar plantilla de facturación',
        etiqueta: 'facturacion',
        permiso: 'plantillas.editar',
        cuerpo: v.editarPlantillaValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Plantilla actualizada', esquema: PlantillaFacturacion },
        handler: (ctx, { cuerpo, params }) =>
            new EditarPlantilla().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/plantillas-facturacion/:id/retirar',
        operacion: 'plantillasRetirar',
        resumen: 'Retirar una plantilla de facturación (con motivo)',
        etiqueta: 'facturacion',
        permiso: 'plantillas.retirar',
        cuerpo: v.retirarPlantillaValidator,
        idempotente: true,
        descripcion:
            'La plantilla sigue facturando a los servicios que ya la tienen y no se asigna a servicios nuevos (422 restriccion al crear o cambiar un servicio a ella). 409 plantilla_por_defecto (marca otra primero), 409 plantilla_retirada, 409 por version.',
        respuesta: { status: 200, descripcion: 'Plantilla retirada', esquema: PlantillaFacturacion },
        handler: (ctx, { cuerpo, params }) =>
            new RetirarPlantilla().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/plantillas-facturacion/:id/servicios-sin-plantilla',
        operacion: 'plantillasServiciosSinPlantilla',
        resumen: 'Vista previa: servicios vigentes sin plantilla que recibirían esta plantilla',
        etiqueta: 'facturacion',
        permiso: 'plantillas.asignar_sin_plantilla',
        descripcion:
            'Solo lectura. Servicios activo, limitado y suspendido sin plantilla_facturacion_id (nunca retirados ni pendientes de instalación) de la empresa activa (X-Empresa-Id, o las del alcance del usuario) y del alcance router/zona del permiso. total va como total_esperado a POST asignar-servicios-sin-plantilla. facturar_desde: el primer periodo que se facturaría (primer inicio de ciclo de hoy en adelante, hoy mismo si hoy empieza un ciclo; nada hacia atrás). 404 si no existe, 409 plantilla_retirada.',
        respuesta: { status: 200, descripcion: 'Vista previa', esquema: VistaPreviaSinPlantilla },
        handler: (ctx, { params }) =>
            vistaPreviaSinPlantilla(Number(params.id), {
                empresas: empresasDeLaLista(ctx.empresa),
                alcance: ctx.alcance,
            }),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/plantillas-facturacion/:id/asignar-servicios-sin-plantilla',
        operacion: 'plantillasAsignarServiciosSinPlantilla',
        resumen: 'Asignar esta plantilla a los servicios vigentes sin plantilla (sin facturar hacia atrás)',
        etiqueta: 'facturacion',
        permiso: 'plantillas.asignar_sin_plantilla',
        cuerpo: v.asignarSinPlantillaValidator,
        idempotente: true,
        descripcion:
            'Asigna la plantilla al mismo conjunto de la vista previa (GET servicios-sin-plantilla). total_esperado = el total de la vista previa: si cambió, 409 total_cambiado y no asigna nada (vuelve a pedir la vista previa). El primer periodo facturado de cada servicio es el primer inicio de ciclo de hoy en adelante (hoy mismo si hoy empieza un ciclo), completo, sin prorrateo ni periodos anteriores. Cada servicio deja su diff en audit.cambios; sin evento. 404 si no existe, 409 plantilla_retirada.',
        respuesta: { status: 200, descripcion: 'Plantilla asignada', esquema: AsignacionSinPlantilla },
        handler: (ctx, { cuerpo, params }) =>
            new AsignarPlantillaSinPlantilla().execute(
                {
                    plantilla_id: Number(params.id),
                    total_esperado: cuerpo.total_esperado,
                    empresas: empresasDeLaLista(ctx.empresa),
                    alcance: ctx.alcance,
                },
                ctx.contextoAccion(),
            ),
    }),
]

const facturas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/facturas',
        operacion: 'facturasListar',
        resumen: 'Listar facturas',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        query: v.listarFacturasValidator,
        descripcion:
            'Filtros pestana (todas, pendientes, vencidas, pagadas, sat_por_resolver, anuladas) y sat (por_resolver, certificada, en_proceso, anulacion_en_proceso, anulada_sat, al_cobrar, no_fiscal, sin_fel). conteos: facturas por pestaña con los demás filtros, solo en la primera página.',
        respuesta: { status: 200, descripcion: 'Página de facturas con conteos', esquema: PaginaFacturas },
        handler: (ctx, { query }) =>
            listarFacturas(query, ctx.alcance, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/facturas/:id',
        operacion: 'facturasVer',
        resumen: 'Ver factura con sus líneas',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        descripcion:
            'Con acciones[] (qué puede hacer quien la ve: permitida y, si no, motivo con codigo y texto; lo que su rol no permite no aparece), anulable_hasta (plazo de anulación en la SAT), nota_hasta (ventana de notas de crédito) y documento (lo que sale al imprimir o enviar).',
        respuesta: { status: 200, descripcion: 'Factura', esquema: FacturaDetalle },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeFactura(id))
            const factura = await verFactura(id)
            const permisos = new Set(
                ctx.auth.user ? await permisosDeUsuario(ctx.auth.user.id, alcancesDelToken(ctx)) : [],
            )
            return { ...factura, ...(await accionesDeFactura(db.connection(), factura, permisos)) }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/facturas/:id/pdf',
        operacion: 'facturasPdf',
        resumen: 'PDF de la factura: el de la SAT, el aviso de cobro o el recibo de pago',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        descripcion:
            'Un solo PDF para imprimir y enviar (tablero PlanFacturaAcciones). Certificada: el PDF del certificador (o una representación con serie, número y autorización si no lo devolvió). Cobrada en caja sin factura: «Recibo de pago #N · No es factura». Aviso sin DTE: «Aviso de cobro». Anulada: con el sello «ANULADA». La cabecera X-Documento dice cuál (factura_sat, recibo, aviso_cobro, factura).',
        respuesta: { status: 200, descripcion: 'PDF', contenido: 'application/pdf' },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeFactura(id))
            const pdf = await pdfDeFactura(id)
            ctx.response.header('Content-Type', 'application/pdf')
            ctx.response.header('Content-Disposition', `inline; filename="${pdf.nombre}"`)
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.header('X-Documento', pdf.documento)
            ctx.response.header('X-Content-Type-Options', 'nosniff')
            ctx.response.send(pdf.contenido)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/:id/enviar',
        operacion: 'facturasEnviar',
        resumen: 'Enviar al cliente la factura, el aviso de cobro o el recibo (correo)',
        etiqueta: 'facturacion',
        permiso: 'facturas.enviar',
        cuerpo: v.enviarFacturaValidator,
        idempotente: true,
        descripcion:
            'Manda el PDF de GET /facturas/:id/pdf al correo del cliente (o al correo pedido) por el SMTP de notificaciones de la empresa. whatsapp responde no_disponible: la mensajería de Iris aún no manda documentos, y el correo sale igual. 409 no aplica: 422 factura_anulada (solo se imprime), factura_rechazada_sat y factura_certificando (hasta que se certifique), envio_fallido si ningún canal salió (errors[] por canal).',
        respuesta: { status: 200, descripcion: 'Resultado por canal', esquema: EnvioFactura },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeFactura(id))
            return new EnviarFactura().execute({ ...cuerpo, factura_id: id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/cargo-unico',
        operacion: 'facturasCargoUnico',
        resumen: 'Emitir un cargo único manual (instalación, equipo, visita técnica…)',
        etiqueta: 'facturacion',
        permiso: 'facturas.emitir_cargo_unico',
        cuerpo: v.cargoUnicoValidator,
        idempotente: true,
        descripcion:
            'Factura manual con clave_unica cargo-<uuid> (no ocupa ningún periodo). Cada línea sale de un concepto del catálogo de la empresa (GET /conceptos-cargo: cuenta de ingreso e IVA) con su precio bruto y descuentos opcionales (IVA del neto, 5.1.01). Con servicio_id es del servicio (y vencida cuenta para el corte); sin él, del cliente_id en la empresa activa. Sin mora. Total > 0: asiento CxC / ingresos + IVA, factura.emitida y certificación según el modo FEL. Total Q0: exige motivo_sin_costo_id + motivo_sin_costo_texto y el permiso facturas.cargo_sin_costo (403); no hay factura (decisión del PM: nunca una factura de Q0): responde documento = bonificacion con la bonificación (asiento interno 5.1.01 / ingreso, sin CxC, IVA ni DTE). 422 concepto inactivo o de otra empresa, descuentos mayores que el bruto, motivo con total > 0, concepto_exento_con_fel.',
        respuesta: {
            status: 201,
            descripcion: 'Factura emitida o, en Q0, bonificación registrada',
            esquema: CargoUnicoEmitido,
        },
        handler: async (ctx, { cuerpo }) => {
            // inventario: la bodega de la que sale cada venta (alcance y tope por técnico)
            for (const linea of cuerpo.lineas) {
                if (linea.bodega_id) await exigirBodega(ctx, linea.bodega_id)
            }
            // contrato Iris 0.14.3 §4.3 (A6): con el token de Iris ≥ 0.14.3, un servicio fuera de su
            // alcance responde 404 y, después del alcance, las líneas del concepto de instalación exigen
            // la marca `cobro_equipo` (422 capacidad_no_disponible); los demás conceptos, nunca
            const reglasIris = await exigeCapacidades(ctx)
            if (cuerpo.servicio_id) await exigirServicioIris(ctx, cuerpo.servicio_id, reglasIris)
            else if (cuerpo.cliente_id) {
                const dimensiones = await dimensionesDeCliente(cuerpo.cliente_id).catch(() => {
                    throw new ValidacionFallida([
                        {
                            field: 'cliente_id',
                            message: `El cliente ${cuerpo.cliente_id} no existe`,
                            rule: 'exists',
                        },
                    ])
                })
                exigirAlcance(ctx.alcance, dimensiones)
            }
            if (reglasIris) await exigirCobroEquipo(cuerpo.lineas.map((l) => l.concepto_id))
            // B11: cambiar lo facturable de los conceptos de un cargo exige su permiso
            if (cuerpo.facturable !== undefined && cuerpo.facturable !== null && ctx.auth.user) {
                const alcance = await alcanceDePermiso(
                    ctx.auth.user.id,
                    'facturas.cargo_no_facturable',
                    alcancesDelToken(ctx),
                )
                if (!alcance) {
                    throw new Prohibido(
                        'Decidir si un cargo se factura requiere el permiso facturas.cargo_no_facturable',
                    )
                }
            }
            if (cuerpo.motivo_sin_costo_id && ctx.auth.user) {
                const alcance = await alcanceDePermiso(
                    ctx.auth.user.id,
                    'facturas.cargo_sin_costo',
                    alcancesDelToken(ctx),
                )
                if (!alcance) {
                    throw new Prohibido('Un cargo en Q0 requiere además el permiso facturas.cargo_sin_costo')
                }
            }
            const { documento, ...resultado } = await new EmitirCargoUnico().execute(
                cuerpo,
                ctx.contextoAccion(),
            )
            return documento === 'factura'
                ? { documento, factura: resultado, bonificacion: null }
                : { documento, factura: null, bonificacion: resultado }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/periodos-facturables',
        operacion: 'serviciosPeriodosFacturables',
        resumen: 'Vista previa: periodos del servicio (emitidos, pendientes, futuros) con su monto',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        query: v.periodosFacturablesValidator,
        descripcion:
            'Solo lectura. Los 24 periodos completos del ciclo anteriores al inicio del servicio (antes_del_inicio) y todos los del servicio desde su primer día facturable hasta el 12.º periodo futuro (o hasta ?hasta=), ascendentes, con estado: emitida (factura_id), bonificada, pendiente (empieza hoy o antes y el cron la emitiría), futuro (pago adelantado), antes_de_facturar_desde o antes_del_inicio. monto: el total de la factura emitida o el que tendría emitida hoy, sin prorrateo (se emiten todas las no emitidas en orden, las anteriores al inicio al final, en una transacción que se revierte: precio efectivo completo, conceptos recurrentes, adicionales y descuentos de lealtad); pagado: lo que el saldo a favor cubriría. vence_en: el real que tendrá la factura (lo anterior al inicio o a facturar_desde vence desde hoy: hoy + dias_gracia si su vencimiento normal ya pasó). Retirado, pendiente de instalación o sin plantilla: emitible false, motivo y periodos []. 404 si no existe; 422 maximo_periodos_futuros si hasta va más allá del último futuro permitido.',
        respuesta: { status: 200, descripcion: 'Periodos del servicio', esquema: PeriodosFacturables },
        handler: async (ctx, { params, query }) => {
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return vistaPreviaPeriodos(db.connection(), id, ctx.contextoAccion(), { hasta: query.hasta })
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/facturas-periodo',
        operacion: 'serviciosEmitirFacturasPeriodo',
        resumen: 'Emitir a mano facturas de periodos del servicio (pago adelantado o periodos no emitidos)',
        etiqueta: 'facturacion',
        permiso: 'facturas.emitir_periodos',
        cuerpo: v.emitirFacturasPeriodoValidator,
        idempotente: true,
        descripcion:
            'Emite en una transacción y en orden las facturas de periodos (inicios exactos de GET periodos-facturables) o de todo lo no emitido hasta hasta (uno de los dos; 422 periodos_o_hasta), con la misma emisión del cron: líneas, asiento, factura.emitida, FEL según el modo y clave_unica servicio_id-periodo. Aplica el saldo a favor (Anticipos) del cliente de la más antigua a la más nueva. Un periodo ya emitido o bonificado no se duplica: va en omitidas con su motivo. Sin prorrateo: cada periodo cobra el precio efectivo completo. Futuros hasta 12 (422 maximo_periodos_futuros), con su vencimiento normal. Un periodo anterior al inicio del servicio (hasta 24; más atrás 422 maximo_periodos_anteriores) o a facturar_desde solo por periodos, con el permiso facturas.emitir_periodo_anterior (si no, 422 antes_del_inicio o antes_de_facturar_desde) y motivo (422 motivo_requerido); vence desde hoy (hoy + dias_gracia si su vencimiento normal ya pasó). montos: total editado por periodo, con facturas.editar_monto_periodo (422 editar_monto_sin_permiso) y motivo; más que el calculado agrega una línea de ajuste del servicio, menos un descuento sobre la línea del plan (422 monto_editado_invalido si no alcanza); calculado y cobrado quedan en la factura y en la bitácora. Todo periodo emitido aquí vence en max(periodo, hoy) + dias_gracia. tramo_inicial (días entre el inicio del ciclo y la instalación), con facturas.emitir_periodo_anterior y motivo: primera_factura (la factura del primer periodo cubre desde el inicio del ciclo, misma clave) o cargo_unico (cargo-tramo-<servicio>-<desde>, monto o el proporcional); 422 sin_tramo_inicial, tramo_ya_cobrado, tramo_inicial_sin_permiso, tramo_sin_primer_periodo. 422 servicio_retirado, servicio_pendiente_instalacion, sin_plantilla y periodo_invalido; 404 si no existe.',
        respuesta: {
            status: 200,
            descripcion: 'Facturas creadas y omitidas',
            esquema: FacturasPeriodoEmitidas,
        },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            const tiene = async (permiso: Parameters<typeof alcanceDePermiso>[1]) =>
                ctx.auth.user
                    ? Boolean(await alcanceDePermiso(ctx.auth.user.id, permiso, alcancesDelToken(ctx)))
                    : false
            return new EmitirFacturasPeriodo().execute(
                {
                    ...cuerpo,
                    servicio_id: id,
                    puede_emitir_anterior: await tiene('facturas.emitir_periodo_anterior'),
                    puede_editar_monto: await tiene('facturas.editar_monto_periodo'),
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/bonificaciones',
        operacion: 'bonificacionesListar',
        resumen: 'Listar bonificaciones (lo que antes era una factura de Q0)',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        query: v.listarBonificacionesValidator,
        descripcion:
            'Decisión del PM (19 oct): una factura de valor 0 nunca se genera. Mes gratis, descuento del 100 %, cargo único sin costo y canjes que dejan el periodo en cero quedan como bonificación: registro interno con su motivo y su asiento 5.1.01 / ingreso, sin CxC, IVA, DTE ni documento para el cliente. Una bonificación de periodo (clave servicio_id-periodo) ocupa el periodo.',
        respuesta: { status: 200, descripcion: 'Página de bonificaciones', esquema: pagina(Bonificacion) },
        handler: (ctx, { query }) =>
            listarBonificaciones(query, ctx.alcance, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/bonificaciones/:id',
        operacion: 'bonificacionesVer',
        resumen: 'Ver una bonificación',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        respuesta: { status: 200, descripcion: 'Bonificación', esquema: Bonificacion },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeBonificacion(id))
            return verBonificacion(id)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/facturas/corridas',
        operacion: 'facturasCorridas',
        resumen: 'Última corrida de facturación y de mora de cada empresa, con lo pendiente por bloqueo',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        query: v.corridasValidator,
        descripcion:
            'Por empresa (la activa, o todas las del alcance; empresas=todas con alcance global): la última corrida de facturas.generar y de facturas.vencer_pendientes que la incluyó, con bloqueados y bloqueos[] de esa empresa (documentos que no se contabilizaron por un bloqueo del libro y se reintentan en la siguiente corrida). No corre nada.',
        respuesta: { status: 200, descripcion: 'Corridas por empresa', esquema: lista(CorridasFacturacion) },
        handler: async (ctx, { query }) =>
            ultimasCorridas(await empresasDeConsulta(empresasDeLaLista(ctx.empresa, query.empresas))),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/generar',
        operacion: 'facturasGenerar',
        resumen: 'Generar facturas pendientes (todo lo pendiente hasta la fecha)',
        etiqueta: 'facturacion',
        permiso: 'facturas.generar',
        cuerpo: v.generarFacturasValidator,
        idempotente: true,
        descripcion:
            'Recorre solo la empresa activa (X-Empresa-Id) o, sin ella, las empresas del alcance del usuario; con alcance global y sin empresa activa, todas (como el cron).',
        respuesta: { status: 200, descripcion: 'Resultado de la generación', esquema: ResultadoGeneracion },
        handler: (ctx, { cuerpo }) => new GenerarFacturas().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/vencer',
        operacion: 'facturasVencer',
        resumen: 'Vencer facturas pendientes y aplicar mora (todo lo pendiente hasta la fecha)',
        etiqueta: 'facturacion',
        permiso: 'facturas.vencer_pendientes',
        cuerpo: v.vencerFacturasValidator,
        idempotente: true,
        descripcion:
            'Recorre solo la empresa activa (X-Empresa-Id) o, sin ella, las empresas del alcance del usuario; con alcance global y sin empresa activa, todas (como el cron).',
        respuesta: { status: 200, descripcion: 'Resultado del vencimiento', esquema: ResultadoVencimiento },
        handler: (ctx, { cuerpo }) => new VencerFacturas().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/corte',
        operacion: 'facturasCorte',
        resumen: 'Ejecutar el corte ahora: vence lo pendiente y evalúa el estado de los servicios',
        etiqueta: 'facturacion',
        permiso: 'servicios.corte',
        cuerpo: v.corteValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Resultado del corte', esquema: ResultadoCorte },
        handler: (ctx, { cuerpo }) => new EjecutarCorte().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/:id/anular',
        operacion: 'facturasAnular',
        resumen: 'Anular factura (asiento de reverso), resolviendo sus pagos en el mismo paso',
        etiqueta: 'facturacion',
        permiso: 'facturas.anular',
        cuerpo: v.anularFacturaValidator,
        idempotente: true,
        descripcion:
            'Revierte su asiento (y el de sus moras pendientes), emite factura.anulada y re-evalúa el servicio, todo en una transacción. Pagos aplicados (tablero PlanFacturaAnular): pagos.modo = saldo_a_favor (exige pagos.desaplicar), otra_factura con factura_destino_id (exige pagos.reasignar; hasta su saldo, lo demás a favor) o anular_pago (exige pagos.anular; sus otras facturas vuelven a deber); cada movimiento emite pago.reasignado o pago.anulado. Sin pagos.modo y con pagos: 409 factura_con_pagos. 409 factura_con_notas_credito, factura_anulada, factura_castigada, factura_con_ndeb, anulacion_en_proceso, dte_en_proceso; 422 factura_destino_invalida, factura_destino_requerida, monto_mayor_al_saldo_destino, pago_de_tercero, pago_con_retencion, pago_caja_sin_factura. FEL: con DTE certificado dentro del plazo exige fel.anular y el DTE queda anulacion_pendiente (la factura se anula cuando el certificador confirma); fuera de plazo, nota_credito: true (exige facturas.nota_credito) emite una nota de crédito por todo su saldo; sin ella 422 anulacion_fuera_de_plazo; fuera de la ventana de notas 422 nota_fuera_de_plazo. La respuesta trae anulacion: el resumen (pagos, facturas, SAT, servicio, cliente y asientos).',
        respuesta: {
            status: 200,
            descripcion: 'Factura anulada (o con su DTE en anulación, o acreditada) y el resumen',
            esquema: FacturaAnulada,
        },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeFactura(id))
            await exigirPermisosAnulacion(ctx, id, cuerpo)
            return new AnularFactura().execute(
                {
                    factura_id: id,
                    motivo: cuerpo.motivo,
                    pagos: cuerpo.pagos ?? null,
                    nota_credito: cuerpo.nota_credito ?? null,
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/:id/anular/simular',
        operacion: 'facturasAnularSimular',
        resumen: 'Simular la anulación: el resumen del paso «Revisar» sin cambiar nada',
        etiqueta: 'facturacion',
        permiso: 'facturas.anular',
        cuerpo: v.simularAnulacionValidator,
        descripcion:
            'Corre la anulación real en una transacción que se revierte: mismo resumen (anulacion) que POST /facturas/:id/anular, la factura como quedaría, los pagos aplicados y los modos con su permiso. Sin pagos.modo y con pagos, simula el primero permitido (saldo_a_favor primero). Responde los mismos 403, 409 y 422 que la anulación (con su type).',
        respuesta: { status: 200, descripcion: 'Simulación', esquema: SimulacionAnulacion },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeFactura(id))
            const aplicados = await pagosAplicadosA(db.connection(), await grupoDeFactura(id))
            const modos = await modosPagos(ctx)
            const pagos =
                cuerpo.pagos ??
                (aplicados.length > 0
                    ? { modo: modos.find((m) => m.permitido)?.modo ?? ('saldo_a_favor' as const) }
                    : null)
            const entrada = {
                motivo: cuerpo.motivo ?? 'simulación',
                pagos,
                nota_credito: cuerpo.nota_credito,
            }
            await exigirPermisosAnulacion(ctx, id, entrada)
            const resultado = await simularEnTransaccion(ctx.contextoAccion(), (t) =>
                new AnularFactura().execute(
                    {
                        factura_id: id,
                        motivo: entrada.motivo,
                        pagos,
                        nota_credito: cuerpo.nota_credito ?? null,
                    },
                    t.ctx,
                    { trx: t.trx },
                ),
            )
            const { anulacion, ...factura } = resultado
            return { simulacion: true, factura, anulacion, pagos_aplicados: aplicados, modos }
        },
    }),
]

const notasCredito: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/:id/notas-credito',
        operacion: 'facturasNotaCredito',
        resumen: 'Emitir nota de crédito interna (parcial o total)',
        etiqueta: 'facturacion',
        permiso: 'facturas.nota_credito',
        cuerpo: v.notaCreditoValidator,
        idempotente: true,
        descripcion:
            'B11 (H72): 409 factura_no_fiscal si la factura se cobró solo en cajas sin factura (salió de la SAT). Reduce el saldo de la factura y la CxC del cliente con un asiento nota_credito (Debe ingresos, IVA, recargos… en proporción a la factura, o por línea con lineas[]; Haber CxC). Suma a pagado (la factura puede quedar pagada), emite nota_credito.emitida y re-evalúa el servicio (puede reactivar: servicios[]). FEL: sobre una factura certificada es una NCRE (IVA a 2.1.02, su DTE en cola; 422 nota_fuera_de_plazo); sobre un aviso sin DTE, nota interna (IVA de 2.1.11). 422 monto si excede el saldo; 409 factura_anulada, factura_sin_saldo, dte_en_proceso, nota_por_linea_no_disponible.',
        respuesta: { status: 201, descripcion: 'Nota de crédito emitida', esquema: NotaCreditoEmitida },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeFactura(id))
            return new EmitirNotaCredito().execute(
                { factura_id: id, monto: cuerpo.monto, motivo: cuerpo.motivo, lineas: cuerpo.lineas },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/notas-credito/:id/anular',
        operacion: 'notasCreditoAnular',
        resumen: 'Anular una nota de crédito cuya NCRE rechazó la SAT en definitivo',
        etiqueta: 'facturacion',
        permiso: 'facturas.anular_nota_credito',
        cuerpo: v.anularNotaCreditoValidator,
        idempotente: true,
        descripcion:
            'Reverso espejo del asiento de la nota; el monto vuelve al saldo de la factura y el servicio se reevalúa. Emite nota_credito.anulada. 409 nota_anulada, ncre_certificada, dte_en_proceso (la NCRE sigue en cola), nota_sin_ncre_rechazada.',
        respuesta: { status: 200, descripcion: 'Nota anulada', esquema: NotaCredito },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            const nota = await verNotaCredito(id)
            exigirAcceso(ctx, await dimensionesDeFactura(nota.factura_id))
            return new AnularNotaCredito().execute(
                { nota_id: id, motivo: cuerpo.motivo },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/facturas/:id/sustituir',
        operacion: 'facturasSustituir',
        resumen: 'Sustituir una factura mal emitida (mismo periodo)',
        etiqueta: 'facturacion',
        permiso: 'facturas.sustituir',
        cuerpo: v.sustituirFacturaValidator,
        idempotente: true,
        descripcion:
            'Anula la original (sin DTE certificado) o la acredita con una NCRE por todo su saldo (con DTE certificado) y emite una nueva con las mismas líneas, periodo y vencimiento y el receptor corregido (cliente_fiscal). Emite factura.sustituida. 409 sustitucion_no_permitida (pagos, mora, ya sustituida), factura_anulada; 422 nota_fuera_de_plazo.',
        respuesta: { status: 201, descripcion: 'Original y nueva', esquema: SustitucionFactura },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeFactura(id))
            return new SustituirFactura().execute(
                { factura_id: id, motivo: cuerpo.motivo, cliente_fiscal: cuerpo.cliente_fiscal },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notas-credito',
        operacion: 'notasCreditoListar',
        resumen: 'Listar notas de crédito',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        query: v.listarNotasCreditoValidator,
        respuesta: { status: 200, descripcion: 'Página de notas de crédito', esquema: pagina(NotaCredito) },
        handler: (ctx, { query }) =>
            listarNotasCredito(query, ctx.alcance, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notas-credito/:id',
        operacion: 'notasCreditoVer',
        resumen: 'Ver nota de crédito',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        respuesta: { status: 200, descripcion: 'Nota de crédito', esquema: NotaCredito },
        handler: async (ctx, { params }) => {
            const nota = await verNotaCredito(Number(params.id))
            exigirAcceso(ctx, await dimensionesDeFactura(nota.factura_id))
            return nota
        },
    }),
]

const pagos: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/pagos',
        operacion: 'pagosListar',
        resumen: 'Listar pagos',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        query: v.listarPagosValidator,
        descripcion:
            'Diseño Pagos 16 dic: cada pago trae cliente (nombre y código), caja y cajero o, sin caja, su procedencia («En línea · Portal», «Banco · conciliación», «Comprobante aprobado · Portal»…), si tiene comprobante y el resumen SAT (sat: estado, certificadas de facturas). Filtros: q (número de pago o recibo, boleta o referencia, cliente), comprobante con/sin, sat sin_certificar/rechazada (sin anulados), cajero_id, más cliente, caja, método, estado y fechas. Empresa activa y alcance por caja. Paginación por cursor (limit 25/50/100); con_cantidad=1 agrega cantidad (cuántos pagos cumplen el filtro).',
        respuesta: { status: 200, descripcion: 'Página de pagos', esquema: PaginaPagos },
        handler: (ctx, { query }) =>
            listarPagos(query, ctx.alcance, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pagos/:id',
        operacion: 'pagosVer',
        resumen: 'Ver pago con sus aplicaciones y lo que se puede hacer con él',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        descripcion:
            'Además del pago (con caja, cajero, procedencia, comprobante y resumen SAT), acciones[]: lo que el rol no permite no aparece; lo que el estado no permite sale con permitida false y motivo (el mismo type que respondería la acción). fel_facturas[] con la FEL de cada factura y documento (lo que sale al imprimir). certificacion_cobro: qué decidió el cobro con la factura (automatica, solicitada u omitida), el motivo y quién lo eligió (null en pagos sin esa decisión: cuentan como automatica). diferencia: el saldo pequeño que el pago dejó en sus facturas y el tope (null si no dejó saldo). version sirve para If-Match en anular, desaplicar, reasignar y cerrar diferencia.',
        respuesta: { status: 200, descripcion: 'Pago', esquema: PagoDetalle },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            const pago = await verPago(id)
            const permisos = new Set(
                ctx.auth.user ? await permisosDeUsuario(ctx.auth.user.id, alcancesDelToken(ctx)) : [],
            )
            return {
                ...pago,
                ...(await accionesDePago(db.connection(), pago, permisos)),
                certificacion_cobro: await certificacionDePago(id),
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pagos/:id/historial',
        operacion: 'pagosHistorial',
        resumen: 'Historial del pago: qué pasó, quién, desde qué caja y turno y cuándo',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        descripcion:
            'Pestaña Historial de la ficha (con pagos.ver; la bitácora completa pide bitacora.ver). El cobro sale del propio pago (caja, turno y quién lo registró); después, las acciones auditadas con éxito sobre el pago (anular, mover, cerrar diferencia, reimprimir), la aprobación de su comprobante y los movimientos hechos al anular una factura. Sin datos sensibles: de la entrada solo motivo, monto y facturas; canal y request_id aparte en tecnico.',
        respuesta: { status: 200, descripcion: 'Historial', esquema: HistorialPago },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            return { pago_id: id, data: await historialDePago(id) }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pagos/:id/recibo/reimpresion',
        operacion: 'pagosReimprimirRecibo',
        resumen: 'Reimprimir el recibo del pago (queda en el historial y sale marcado «REIMPRESIÓN»)',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        cuerpo: v.reimprimirReciboValidator,
        descripcion:
            'Recomendación 5 del diseño Pagos 16 dic: sin confirmación (no cambia nada). Audita pagos.reimprimir_recibo (sale en GET /pagos/:id/historial) y devuelve el documento a imprimir (recibo, comprobante de cobro o el pago) con reimpresion.marca: «REIMPRESIÓN · fecha y hora de Guatemala · usuario» y reimpresion.id (la fila del historial, para pedir el PDF marcado: GET /documentos/recibo-cobro/:cobroId?reimpresion_id=). No emite evento.',
        respuesta: { status: 200, descripcion: 'Documento a reimprimir', esquema: ReimpresionRecibo },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            const contexto = ctx.contextoAccion()
            const r = await new ReimprimirRecibo().execute(
                { pago_id: id, formato: cuerpo.formato ?? null },
                contexto,
            )
            // id de la reimpresión que quedó en el historial: el PDF del cobro la estampa (?reimpresion_id=)
            const registrada = await reimpresionDePeticion(contexto.requestId, id)
            return {
                ...r,
                reimpresion: { ...r.reimpresion, id: registrada?.id ?? null },
                recibo: r.documento === 'recibo' ? await reciboDePago(id) : null,
                cobro:
                    r.documento === 'comprobante_cobro' && r.cobro_id !== null
                        ? await verCobro(r.cobro_id, ctx.empresa?.permitidas ?? null, ctx.alcance)
                        : null,
                pago: await verPago(id),
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pagos/:id/recibo',
        operacion: 'pagosRecibo',
        resumen: 'Recibo de pago del pago («No es factura»: caja sin factura o cargo no facturable)',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        descripcion:
            'B11: el «Recibo de pago» («No es factura»; en el panel «Recibo #N») que se entrega al cobrar en una caja sin factura o al cubrir un cargo no facturable. Sin DTE, serie ni número de la SAT; numeración propia por empresa. `facturas[]` trae número, descripción y lo que este pago aplicó a cada factura. No es el «Comprobante de cobro» de un pago con factura (GET /cobros/:id). 404 si el pago no tiene recibo de pago.',
        respuesta: { status: 200, descripcion: 'Recibo', esquema: Recibo },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            const recibo = await reciboDePago(id)
            if (!recibo) throw new NoEncontrado(`El pago ${id} no tiene recibo de pago`)
            return recibo
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/recibos',
        operacion: 'recibosListar',
        resumen: 'Cobros en cajas sin factura (recibos de pago)',
        etiqueta: 'pagos',
        permiso: 'contabilidad.ver_cuentas_internas',
        query: v.listarRecibosValidator,
        descripcion:
            'B11: el reporte «Cobros en cajas sin factura» (con los cargos no facturables): número, caja, cliente, monto, qué pagó (`facturas[]`), si el pago se anuló y las facturas que quedaron fuera de la SAT. Filtros desde/hasta (fecha de Guatemala), caja_id, cliente_id, motivo; por empresa activa o `empresas=todas`. `resumen` cuenta todo el filtro, no solo la página: `total_vigente` (sin anulados), `anulados` (suma aparte), `cantidad` y `cantidad_anulados`.',
        respuesta: {
            status: 200,
            descripcion: 'Página de recibos de pago con su resumen',
            esquema: PaginaRecibos,
        },
        handler: (ctx, { query }) => listarRecibos(query, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/recibos/:id',
        operacion: 'recibosVer',
        resumen: 'Ver un recibo de pago («No es factura»)',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        respuesta: { status: 200, descripcion: 'Recibo', esquema: Recibo },
        handler: async (ctx, { params }) => {
            const recibo = await verRecibo(Number(params.id))
            exigirAcceso(ctx, await dimensionesDePago(recibo.pago_id))
            return recibo
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pagos',
        operacion: 'pagosRegistrar',
        resumen: 'Registrar pago (aplica a la factura más antigua, reactiva si corresponde)',
        etiqueta: 'pagos',
        permiso: 'pagos.registrar',
        cuerpo: v.registrarPagoValidator,
        idempotente: true,
        textosIdempotencia: 'cobro',
        descripcion:
            'Con Idempotency-Key: el mismo cobro repetido devuelve la respuesta guardada; mientras sigue en curso, 409 idempotencia_en_curso con Retry-After; si se registró pero su respuesta se perdió, 409 idempotencia_sin_respuesta (revisar los pagos del cliente). Con recibido (solo efectivo), la respuesta trae recibido y vuelto. Types de los 409 y 422 en app/billing/README.md',
        respuesta: { status: 201, descripcion: 'Pago registrado', esquema: Pago },
        handler: async (ctx, { cuerpo }) => {
            const dimensiones = await dimensionesDeCliente(cuerpo.cliente_id).catch(() => {
                throw new ValidacionFallida([
                    {
                        field: 'cliente_id',
                        message: `El cliente ${cuerpo.cliente_id} no existe`,
                        rule: 'exists',
                    },
                ])
            })
            exigirAlcance(ctx.alcance, {
                ...dimensiones,
                ...(cuerpo.caja_id ? { caja: [cuerpo.caja_id] } : {}),
            })
            if (cuerpo.caja_id) {
                const caja = await existeCaja(cuerpo.caja_id).catch(() => null)
                if (caja) exigirEmpresaPeticion(ctx.empresa, caja.empresa_id)
            }
            // pago de terceros: cada factura pedida también debe estar en su alcance (y su empresa)
            for (const facturaId of new Set(cuerpo.facturas ?? [])) {
                const deFactura = await dimensionesDeFactura(facturaId).catch(() => null)
                if (deFactura) exigirAcceso(ctx, deFactura)
            }
            // la caja de cada empresa (efectivo sin caja_id) la elige la acción con el alcance
            return new RegistrarPago().execute({ ...cuerpo, alcance: ctx.alcance }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/cobros/:id',
        operacion: 'cobrosVer',
        resumen: 'Ver cobro repartido por empresa (comprobante de cobro con una sección por empresa)',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        descripcion:
            'Un cobro de POST /pagos: sus pagos (uno por empresa) con la marca de cada empresa (nombre, razón social, NIT, dirección, logo) para el «Comprobante de cobro» (antes «recibo de cobro»; no es el «Recibo de pago» de una caja sin factura). Solo las secciones de las empresas del alcance del usuario; 403 si ninguna lo está.',
        respuesta: { status: 200, descripcion: 'Cobro', esquema: Cobro },
        handler: (ctx, { params }) =>
            verCobro(Number(params.id), ctx.empresa?.permitidas ?? null, ctx.alcance),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pagos/:id/anular',
        operacion: 'pagosAnular',
        resumen: 'Anular pago (asiento de reverso y re-evaluación)',
        etiqueta: 'pagos',
        permiso: 'pagos.anular',
        cuerpo: v.anularPagoValidator,
        idempotente: true,
        descripcion:
            'Revierte los asientos del pago, descuenta lo aplicado de cada factura y re-evalúa los servicios de todos los dueños. La respuesta siempre trae servicios[] (ServicioEvaluado: de, estado final, cambiado, motivo); vacío si el pago no tocó facturas. 422 pago_anulado si ya lo estaba; 409 con_devolucion (el saldo a favor ya se devolvió), factura_castigada; con version (o If-Match) distinta de la actual, 409 pago_cambiado.',
        respuesta: { status: 200, descripcion: 'Pago anulado', esquema: Pago },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            return new AnularPago().execute(
                {
                    pago_id: id,
                    motivo: cuerpo.motivo,
                    version: versionEsperada(cuerpo.version, ctx.request.header('if-match')),
                },
                ctx.contextoAccion(),
            )
        },
    }),
    // B5 del plan de contabilidad: devolver el saldo a favor al cliente (y deshacerlo)
    definirRuta({
        metodo: 'post',
        ruta: '/clientes/:id/devolver-saldo',
        operacion: 'clientesDevolverSaldo',
        resumen: 'Devolver al cliente su saldo a favor por transferencia o cheque (Anticipos / Banco)',
        etiqueta: 'pagos',
        permiso: 'pagos.devolver_saldo',
        cuerpo: v.devolverSaldoValidator,
        idempotente: true,
        descripcion:
            'B5: sale de los remanentes de sus pagos con excedente, saldos iniciales a favor y notas de crédito (en ese orden, el más antiguo primero), que quedan en fuentes[]: no se vuelven a aplicar ni se anulan sin anular antes la devolución (409 con_devolucion). 422 devolucion_excede_saldo si pasa del saldo a favor en la empresa; 422 saldo_sin_documento si parte del saldo no sale de ningún documento; 409 devolucion_duplicada si la referencia ya se usó en esa cuenta y método. Emite pago.saldo_devuelto.',
        respuesta: { status: 201, descripcion: 'Devolución registrada', esquema: DevolucionSaldo },
        handler: async (ctx, { cuerpo, params }) => {
            const clienteId = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeCliente(clienteId))
            return new DevolverSaldoFavor().execute(
                { ...cuerpo, cliente_id: clienteId },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/devoluciones-saldo',
        operacion: 'devolucionesSaldoListar',
        resumen: 'Devoluciones de saldo a favor (la más reciente primero)',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        query: v.listarDevolucionesValidator,
        respuesta: { status: 200, descripcion: 'Página de devoluciones', esquema: pagina(DevolucionSaldo) },
        handler: (ctx, { query }) =>
            listarDevolucionesSaldo(query, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/devoluciones-saldo/:id',
        operacion: 'devolucionesSaldoVer',
        resumen: 'Una devolución de saldo a favor con sus fuentes',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        respuesta: { status: 200, descripcion: 'Devolución', esquema: DevolucionSaldo },
        handler: async (ctx, { params }) => {
            const devolucion = await verDevolucionSaldo(Number(params.id))
            exigirAcceso(ctx, {
                ...(await dimensionesDeCliente(devolucion.cliente_id)),
                empresa_id: devolucion.empresa_id,
            })
            return devolucion
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/devoluciones-saldo/:id/anular',
        operacion: 'devolucionesSaldoAnular',
        resumen: 'Anular una devolución de saldo a favor (asiento de reverso)',
        etiqueta: 'pagos',
        permiso: 'pagos.anular_devolucion',
        cuerpo: v.anularDevolucionValidator,
        idempotente: true,
        descripcion:
            'B5: revierte Anticipos / Banco con fecha de hoy; el saldo vuelve al cliente y se aplica a sus facturas pendientes (re-evalúa sus servicios). 409 devolucion_anulada si ya lo estaba; 409 devolucion_conciliada si su movimiento del banco ya está conciliado (anula antes la conciliación). Emite pago.devolucion_anulada.',
        respuesta: { status: 200, descripcion: 'Devolución anulada', esquema: DevolucionSaldo },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            const devolucion = await verDevolucionSaldo(id)
            exigirAcceso(ctx, {
                ...(await dimensionesDeCliente(devolucion.cliente_id)),
                empresa_id: devolucion.empresa_id,
            })
            return new AnularDevolucionSaldo().execute(
                { devolucion_id: id, motivo: cuerpo.motivo },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pagos/:id/desaplicar',
        operacion: 'pagosDesaplicar',
        resumen: 'Sacar una parte de un pago de una factura al saldo a favor del cliente',
        etiqueta: 'pagos',
        permiso: 'pagos.desaplicar',
        cuerpo: v.desaplicarPagoValidator,
        idempotente: true,
        descripcion:
            'Fila negativa en las aplicaciones del pago (nunca UPDATE), asiento CxC / Anticipos con origen en el pago y evento pago.reasignado. El saldo a favor se aplica enseguida a las otras facturas con saldo del cliente en la empresa (nunca a la misma). Un saldo a favor no puede quedar mientras la factura sigue debiendo: 409 saldo_a_favor_con_deuda (usa POST /pagos/:id/reasignar, o anula la factura con pagos.modo = saldo_a_favor). Re-evalúa los servicios. 422 pago_no_registrado, pago_de_tercero, pago_con_retencion, monto_mayor_al_aplicado; 409 factura_castigada; con version (o If-Match) distinta de la actual, 409 pago_cambiado. Sube la version del pago.',
        respuesta: { status: 200, descripcion: 'Movimiento del pago', esquema: MovimientoPago },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            return new DesaplicarPago().execute(
                {
                    ...cuerpo,
                    pago_id: id,
                    version: versionEsperada(cuerpo.version, ctx.request.header('if-match')),
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pagos/:id/reasignar',
        operacion: 'pagosReasignar',
        resumen: 'Pasar una parte de un pago a otra factura del mismo cliente y empresa',
        etiqueta: 'pagos',
        permiso: 'pagos.reasignar',
        cuerpo: v.reasignarPagoValidator,
        idempotente: true,
        descripcion:
            'Sale de factura_id (fila negativa) y entra a factura_destino_id: asientos CxC / Anticipos y Anticipos / CxC con origen en el pago, evento pago.reasignado (el aviso destino cubierto se certifica) y re-evaluación de los dos servicios. Por defecto mueve lo aplicado o, si es menos, el saldo de la destino. 422 factura_destino_invalida, monto_mayor_al_saldo_destino, monto_mayor_al_aplicado, pago_de_tercero, pago_con_retencion, pago_caja_sin_factura, pago_mixto_fiscal; 409 anulacion_en_proceso, factura_castigada; con version (o If-Match) distinta de la actual, 409 pago_cambiado. Sube la version del pago.',
        respuesta: { status: 200, descripcion: 'Movimiento del pago', esquema: MovimientoPago },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            return new ReasignarPago().execute(
                {
                    ...cuerpo,
                    pago_id: id,
                    version: versionEsperada(cuerpo.version, ctx.request.header('if-match')),
                },
                ctx.contextoAccion(),
            )
        },
    }),
]

const promesas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/promesas',
        operacion: 'promesasListar',
        resumen: 'Listar promesas de pago',
        etiqueta: 'promesas',
        permiso: 'promesas.ver',
        query: v.listarPromesasValidator,
        respuesta: { status: 200, descripcion: 'Página de promesas', esquema: pagina(Promesa) },
        handler: (ctx, { query }) =>
            listarPromesas(query, ctx.alcance, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/promesas',
        operacion: 'promesasCrear',
        resumen: 'Crear promesa de pago (aprobada, rechazada o pendiente de aprobación)',
        etiqueta: 'promesas',
        permiso: 'promesas.crear',
        cuerpo: v.crearPromesaValidator,
        idempotente: true,
        cabecerasIris: true,
        antes: exigirIdempotenciaIris,
        descripcion:
            'Contrato Iris 0.6.0 §7.4: con el token de Iris exige X-Iris-Actor, X-Iris-Conversacion (400 cabecera_iris_requerida) e Idempotency-Key (400 idempotency_key_requerida); el canal sale de X-Iris-Actor (asistente_ia → ia, usuario:<id> → operador) y `canal` del cuerpo se ignora; la promesa queda con sistema_origen = iris. `empresa_id`, si viene, debe ser la del servicio (422 empresa_no_coincide). ' +
            'Una promesa cubre todo lo vencido: Argos calcula `monto` (total vencido del servicio, mora incluida) y guarda las facturas que cubre en `facturas[]` (`regla_cumplimiento = facturas`: se cumple cuando todas quedan saldadas; una factura que vence después no entra). `monto` en el cuerpo es obsoleto y se ignora. Siempre guarda la promesa con su evaluación: `estado` activa (aprobada), rechazada (ver `resultado_evaluacion.regla`; `sin_deuda` si no hay nada vencido) o pendiente_aprobacion. Canal por defecto: `portal`/`ia` según `X-Canal`, si no `operador`; `supervisor` exige el permiso promesas.aprobar. 409 si el servicio ya tiene una promesa activa o pendiente.',
        respuesta: { status: 201, descripcion: 'Promesa evaluada', esquema: Promesa },
        handler: async (ctx, { cuerpo }) => {
            await exigirServicio(ctx, cuerpo.servicio_id)
            // Iris 0.10.1 §7.1 y §7.4: una promesa pedida por un contacto (permiso `pagar`)
            await exigirContactoIris(ctx, {
                cliente_id: await clienteDelServicio(cuerpo.servicio_id),
                servicio_id: cuerpo.servicio_id,
                permiso: 'pagar',
            })
            const canal = canalPromesaIris(ctx) ?? (await canalPromesa(ctx, cuerpo.canal))
            return new CrearPromesaPago().execute(
                // `monto` es obsoleto: se ignora (la promesa cubre todo lo vencido)
                {
                    servicio_id: cuerpo.servicio_id,
                    vence_en: cuerpo.vence_en,
                    canal,
                    empresa_id: cuerpo.empresa_id ?? null,
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/promesas/simular',
        operacion: 'promesasSimular',
        resumen: 'Simular una promesa: evalúa todas las reglas sin crear nada',
        etiqueta: 'promesas',
        permiso: 'promesas.ver',
        cuerpo: v.simularPromesaValidator,
        cabecerasIris: true,
        descripcion:
            'Con el token de Iris exige X-Iris-Actor y X-Iris-Conversacion y el canal sale de X-Iris-Actor (contrato Iris 0.6.0 §7.4). ' +
            'Misma evaluación que POST /promesas, pero revisa todas las reglas (aplica=false si la configuración no la exige) y no guarda nada. Con reglas_promesa prueba esas reglas (sobre las efectivas del servicio) sin guardarlas: el simulador dentro de la plantilla. resultado/regla son los que daría crear con estos datos; validaciones, los 422/409 previos; limites, el plazo y la fecha máxima del canal.',
        respuesta: { status: 200, descripcion: 'Simulación', esquema: SimulacionPromesa },
        handler: async (ctx, { cuerpo }) => {
            await exigirServicio(ctx, cuerpo.servicio_id)
            const canalPeticion = ctx.contextoAccion().canal
            return simularPromesa({
                servicio_id: cuerpo.servicio_id,
                canal:
                    canalPromesaIris(ctx) ??
                    cuerpo.canal ??
                    (canalPeticion === 'portal' || canalPeticion === 'ia' ? canalPeticion : 'operador'),
                vence_en: cuerpo.vence_en,
                ahora: cuerpo.evaluar_en,
                reglas_promesa: cuerpo.reglas_promesa,
            })
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/promesas/:id/aprobar',
        operacion: 'promesasAprobar',
        resumen: 'Aprobar promesa pendiente',
        etiqueta: 'promesas',
        permiso: 'promesas.aprobar',
        cuerpo: v.aprobarPromesaValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Promesa aprobada', esquema: Promesa },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePromesa(id))
            return new AprobarPromesa().execute({ promesa_id: id, nota: cuerpo.nota }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/promesas/:id/rechazar',
        operacion: 'promesasRechazar',
        resumen: 'Rechazar promesa pendiente de aprobación',
        etiqueta: 'promesas',
        permiso: 'promesas.rechazar',
        cuerpo: v.rechazarPromesaValidator,
        idempotente: true,
        descripcion:
            'Solo una pendiente_aprobacion: queda rechazada con el motivo en `resultado_evaluacion.cierre`. 409 promesa_no_pendiente en otro estado.',
        respuesta: { status: 200, descripcion: 'Promesa rechazada', esquema: Promesa },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePromesa(id))
            await new RechazarPromesa().execute(
                { promesa_id: id, motivo: cuerpo.motivo },
                ctx.contextoAccion(),
            )
            return verPromesa(id)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/promesas/:id/cancelar',
        operacion: 'promesasCancelar',
        resumen: 'Cancelar promesa activa o pendiente (el servicio se re-evalúa)',
        etiqueta: 'promesas',
        permiso: 'promesas.cancelar',
        cuerpo: v.cancelarPromesaValidator,
        idempotente: true,
        descripcion:
            'Una activa o pendiente_aprobacion queda cancelada con el motivo en `resultado_evaluacion.cierre`. Si estaba activa, el servicio se re-evalúa en la misma transacción (puede limitarse o cortarse, respetando la hora de corte). 409 promesa_no_pendiente si ya estaba cerrada.',
        respuesta: { status: 200, descripcion: 'Promesa cancelada', esquema: Promesa },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePromesa(id))
            await new CancelarPromesa().execute(
                { promesa_id: id, motivo: cuerpo.motivo },
                ctx.contextoAccion(),
            )
            return verPromesa(id)
        },
    }),
]

/** Aprobar y rechazar desde la conversación de Iris (contrato Iris 0.7.0 §7.7, A23). */
const DESCRIPCION_IRIS_070 =
    'Contrato Iris 0.7.0 §7.7: también con el token de Iris, a nombre del usuario de Argos vinculado a X-Iris-Actor: usuario:<id> (auditoría con via_token_id; el pago y el comprobante quedan con ese usuario). Con ese token exige X-Iris-Actor, X-Iris-Conversacion (400 cabecera_iris_requerida) e Idempotency-Key (400 idempotency_key_requerida; la huella incluye X-Iris-Actor: otra clave igual con otro actor es 422 idempotency_key_reutilizada). 403 actor_ia_no_permitido, actor_sin_vinculo, actor_inactivo, actor_sin_permiso o actor_sin_empresa; 409 iris_apagado; 409 comprobante_no_es_de_iris si el comprobante no llegó por Iris (canal ≠ iris). Desde el panel no cambia nada. '

const comprobantes: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/comprobantes',
        operacion: 'comprobantesRegistrar',
        resumen: 'Registrar un comprobante de depósito (boleta) para la cola de caja',
        etiqueta: 'pagos',
        permiso: 'comprobantes.registrar',
        cuerpo: v.registrarComprobanteValidator,
        multipart: {
            archivos: {
                archivo:
                    'Foto (JPG, PNG o WebP) o PDF de la boleta, hasta 5 MB; Argos decide el tipo por el contenido y guarda su copia',
            },
        },
        idempotente: 'obligatoria',
        cabecerasIris: true,
        descripcion:
            'Contrato Iris 0.6.0 §7.2 (pedido A16). Queda `pendiente` en la cola de caja (no mueve dinero ni el estado del servicio). Con el token de Iris: canal `iris`, X-Iris-Actor y X-Iris-Conversacion obligatorias (400 cabecera_iris_requerida), `canal_contacto` y `leido_por` obligatorios (422), y `leido_por`, `confianza`, `canal_contacto` y la conversación se muestran a caja. Con otro usuario: canal `panel` (los campos de Iris no se aceptan). La empresa es la de `cuenta_bancaria_id`: `empresa_id` distinto → 422 empresa_no_coincide; fuera del alcance → 403 empresa_no_permitida. 409 referencia_duplicada si la referencia (mismo método y cuenta) ya es un pago o está en otro comprobante pendiente; 422 por campo (`archivo` con rule required, tipo o tamano; `fecha_deposito` futura; `monto`); 422 cuenta_de_otra_empresa si la cuenta es de otra empresa que el servicio.',
        respuesta: { status: 201, descripcion: 'Comprobante pendiente', esquema: Comprobante },
        handler: async (ctx, { cuerpo }) => {
            const iris = ctx.iris ?? null
            const dimensiones = await dimensionesDeCliente(cuerpo.cliente_id).catch(() => null)
            if (dimensiones) exigirAlcance(ctx.alcance, dimensiones)
            if (cuerpo.servicio_id) {
                const deServicio = await dimensionesDeServicioPromesa(cuerpo.servicio_id).catch(() => null)
                if (deServicio) exigirAcceso(ctx, deServicio)
            }
            if (!iris && (cuerpo.leido_por || cuerpo.canal_contacto || cuerpo.confianza)) {
                throw new ValidacionFallida([
                    {
                        field: cuerpo.leido_por
                            ? 'leido_por'
                            : cuerpo.canal_contacto
                              ? 'canal_contacto'
                              : 'confianza',
                        message: 'Solo para comprobantes que llegan por Iris',
                        rule: 'no_aplica',
                    },
                ])
            }
            if (iris && (!cuerpo.leido_por || !cuerpo.canal_contacto)) {
                throw new ValidacionFallida(
                    [
                        !cuerpo.leido_por && {
                            field: 'leido_por',
                            message: 'Falta quién leyó la boleta (ia, persona o cliente_dictado)',
                            rule: 'required',
                        },
                        !cuerpo.canal_contacto && {
                            field: 'canal_contacto',
                            message: 'Falta por dónde llegó (whatsapp, telegram, correo o llamada)',
                            rule: 'required',
                        },
                    ].filter((e) => e !== false),
                )
            }
            // Iris 0.10.1 §7.1 y §7.2: un comprobante pedido por un contacto (permiso `pagar`)
            await exigirContactoIris(ctx, {
                cliente_id: cuerpo.cliente_id,
                servicio_id: cuerpo.servicio_id ?? null,
                permiso: 'pagar',
            })
            const archivo = await archivoComprobante(ctx)
            return new RegistrarComprobante().execute(
                {
                    cliente_id: cuerpo.cliente_id,
                    servicio_id: cuerpo.servicio_id ?? null,
                    metodo: cuerpo.metodo,
                    cuenta_bancaria_id: cuerpo.cuenta_bancaria_id,
                    banco_origen_id: cuerpo.banco_origen_id ?? null,
                    referencia: cuerpo.referencia,
                    monto: cuerpo.monto,
                    fecha_deposito: cuerpo.fecha_deposito,
                    nota: cuerpo.nota ?? null,
                    empresa_id: cuerpo.empresa_id ?? null,
                    canal: iris ? 'iris' : 'panel',
                    archivo,
                    iris: iris
                        ? {
                              leido_por: cuerpo.leido_por!,
                              canal_contacto: cuerpo.canal_contacto!,
                              confianza: cuerpo.confianza ?? null,
                          }
                        : null,
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/comprobantes/:id/reconexion-temporal',
        operacion: 'comprobantesReconexionTemporal',
        resumen: 'Reconectar temporalmente mientras caja revisa el comprobante (promesa reconexion_temporal)',
        etiqueta: 'pagos',
        permiso: 'comprobantes.reconexion_temporal',
        cuerpo: v.reconexionTemporalValidator,
        idempotente: 'obligatoria',
        cabecerasIris: true,
        descripcion:
            'Contrato Iris 0.6.0 §7.3 (pedido A17). Crea una promesa de tipo reconexion_temporal ligada al comprobante; evaluarEstadoServicio reactiva el servicio en la misma transacción. motivo: fuera_de_horario (caja cerrada) o sin_personal (horario hábil sin nadie de caja); mismas reglas, queda en promesas.motivo_reconexion y en promesa.*; el comprobante sigue pendiente en la cola de caja. Política en reglas_promesa.reconexion_temporal de la plantilla (apagada por defecto); hasta según vigencia: horas (ahora + horas_max) o medianoche (la siguiente medianoche de Guatemala; si faltan menos de 60 min, la del día siguiente). 422 reconexion_no_permitida con la razón en errors[0].rule: servicio_de_otro_cliente, comprobante_no_pendiente, no_habilitada, suspension_manual, servicio_no_cortado, promesa_abierta, cupo_agotado, comprobante_no_cubre. Termina como promesa.cumplida (caja aprueba y el pago salda lo vencido), promesa.cancelada (comprobante_rechazado o vencida_sin_revisar) o promesa.incumplida (aprobado sin saldar). Canal ia u operador según X-Iris-Actor (operador con otro usuario).',
        respuesta: { status: 201, descripcion: 'Reconexión temporal', esquema: ReconexionTemporal },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeComprobante(id))
            if (cuerpo.servicio_id) {
                const deServicio = await dimensionesDeServicioPromesa(cuerpo.servicio_id).catch(() => null)
                if (deServicio) exigirAcceso(ctx, deServicio)
            }
            return new RegistrarReconexionTemporal().execute(
                {
                    comprobante_id: id,
                    servicio_id: cuerpo.servicio_id ?? null,
                    motivo: cuerpo.motivo,
                    canal: canalPromesaIris(ctx) ?? 'operador',
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/comprobantes',
        operacion: 'comprobantesListar',
        resumen: 'Cola de comprobantes de depósito (portal, panel e Iris)',
        etiqueta: 'pagos',
        permiso: 'comprobantes.ver',
        query: v.listarComprobantesValidator,
        descripcion:
            'Filtros por estado, cliente, método, cuenta bancaria de destino y fecha de depósito (desde/hasta, inclusive). resumen trae el total y el monto de lo filtrado (todas las páginas) y los pendientes con los demás filtros sin importar estado: el contador del menú sale de GET /comprobantes?limit=1.',
        respuesta: { status: 200, descripcion: 'Página de comprobantes', esquema: PaginaComprobantes },
        handler: async (ctx, { query }) => {
            const empresas = empresasDeLaLista(ctx.empresa, query.empresas)
            return {
                ...(await listarComprobantes(query, ctx.alcance, empresas)),
                resumen: await resumenComprobantes(query, ctx.alcance, empresas),
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/comprobantes/:id',
        operacion: 'comprobantesVer',
        resumen: 'Ver comprobante de depósito',
        etiqueta: 'pagos',
        permiso: 'comprobantes.ver',
        cabecerasIris: true,
        respuesta: { status: 200, descripcion: 'Comprobante', esquema: Comprobante },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeComprobante(id))
            return verComprobante(id)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/comprobantes/:id/archivo',
        operacion: 'comprobantesArchivo',
        resumen: 'Foto o PDF del comprobante',
        etiqueta: 'pagos',
        permiso: 'comprobantes.ver',
        descripcion:
            'Responde el archivo con su Content-Type (image/jpeg, image/png, image/webp o application/pdf) y `Content-Disposition: inline`. 404 si el archivo ya no está en el almacenamiento.',
        respuesta: { status: 200, descripcion: 'Archivo', esquema: ArchivoComprobante },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeComprobante(id))
            const archivo = await archivoDeComprobante(id)
            const contenido = await leerArchivoComprobante(archivo.archivo)
            ctx.response.header('Content-Type', archivo.archivo_tipo)
            ctx.response.header(
                'Content-Disposition',
                `inline; filename="comprobante-${id}.${extensionComprobante(archivo.archivo_tipo)}"`,
            )
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.header('X-Content-Type-Options', 'nosniff')
            ctx.response.send(contenido)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/comprobantes/:id/aprobar',
        operacion: 'comprobantesAprobar',
        resumen: 'Aprobar comprobante: registra el pago con sus datos y reactiva',
        etiqueta: 'pagos',
        permiso: 'comprobantes.aprobar',
        cuerpo: v.aprobarComprobanteValidator,
        idempotente: true,
        cabecerasIris: true,
        actuarComoVinculado: 'comprobantes.aprobar',
        antes: exigirIdempotenciaIris,
        descripcion:
            DESCRIPCION_IRIS_070 +
            'Registra el pago (como POST /pagos, en la misma transacción) con el método, la cuenta, el banco de origen, la referencia y el monto del comprobante; `facturas[]` opcional. Con menos dinero (decisión del PM 14) se abona a las facturas más viejas y `cobertura` dice cuánto falta; si la plantilla del servicio tiene rechazar_monto_distinto, un monto distinto de lo que se debe responde 422 monto_distinto (rechazarlo con esa causa). Responde el comprobante aprobado con `pago` (aplicaciones y `servicios[]` reactivados). 409 comprobante_revisado si ya se revisó; 409 referencia_duplicada si la referencia ya es un pago.',
        respuesta: { status: 200, descripcion: 'Comprobante aprobado', esquema: ComprobanteAprobado },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            const dimensiones = await dimensionesDeComprobante(id)
            exigirEmpresaActuacion(ctx, id, dimensiones.empresa_id)
            exigirAcceso(ctx, dimensiones)
            for (const facturaId of new Set(cuerpo.facturas ?? [])) {
                const deFactura = await dimensionesDeFactura(facturaId).catch(() => null)
                if (deFactura) exigirAcceso(ctx, deFactura)
            }
            return new AprobarComprobante().execute(
                { comprobante_id: id, facturas: cuerpo.facturas, nota: cuerpo.nota },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/comprobantes/:id/rechazar',
        operacion: 'comprobantesRechazar',
        resumen: 'Rechazar comprobante con motivo (se notifica al cliente)',
        etiqueta: 'pagos',
        permiso: 'comprobantes.rechazar',
        cuerpo: v.rechazarComprobanteValidator,
        idempotente: true,
        cabecerasIris: true,
        actuarComoVinculado: 'comprobantes.rechazar',
        antes: exigirIdempotenciaIris,
        descripcion:
            DESCRIPCION_IRIS_070 +
            'Sin pago ni asiento; la referencia queda libre para subirlo de nuevo. `causa` (por defecto otro) viaja en comprobante.rechazado; falta_dato: el cliente lo vuelve a mandar completo. Si respaldaba una reconexión temporal activa, se cancela (promesa.cancelada, comprobante_rechazado) y el servicio se re-evalúa respetando la hora de corte. 409 comprobante_revisado si ya se revisó.',
        respuesta: { status: 200, descripcion: 'Comprobante rechazado', esquema: Comprobante },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            const dimensiones = await dimensionesDeComprobante(id)
            exigirEmpresaActuacion(ctx, id, dimensiones.empresa_id)
            exigirAcceso(ctx, dimensiones)
            return new RechazarComprobante().execute(
                { comprobante_id: id, motivo: cuerpo.motivo, causa: cuerpo.causa ?? null },
                ctx.contextoAccion(),
            )
        },
    }),
]

/** Archivo `archivo` de un multipart (uno solo, hasta 5 MB); vacío si no vino (la acción responde 422). */
async function archivoComprobante(ctx: HttpContext): Promise<ArchivoSubido> {
    const archivos = ctx.request.files('archivo')
    if (archivos.length > 1) {
        throw new ValidacionFallida([
            {
                field: 'archivo',
                rule: 'unico',
                message: 'Adjunta un solo archivo: la foto o el PDF de la boleta',
            },
        ])
    }
    const archivo = archivos[0]
    if (!archivo?.tmpPath) return { contenido: new Uint8Array(), nombre: null }
    if (archivo.size > TAMANO_MAXIMO_COMPROBANTE) {
        throw new ValidacionFallida([
            {
                field: 'archivo',
                rule: 'tamano',
                message: `El archivo pesa ${(archivo.size / 1024 / 1024).toFixed(1)} MB; el máximo es 5 MB`,
            },
        ])
    }
    return { contenido: await readFile(archivo.tmpPath), nombre: archivo.clientName }
}

/**
 * Canal de la promesa: el pedido, o `portal`/`ia` según el canal de la petición (`X-Canal`), o
 * `operador`. `supervisor` (límites más amplios) solo con el permiso `promesas.aprobar`.
 */
async function canalPromesa(ctx: HttpContext, pedido?: CanalPromesa): Promise<CanalPromesa> {
    const canalPeticion = ctx.contextoAccion().canal
    const canal: CanalPromesa =
        pedido ?? (canalPeticion === 'portal' || canalPeticion === 'ia' ? canalPeticion : 'operador')
    if (canal === 'supervisor') {
        const usuario = ctx.auth.user
        const permiso = usuario
            ? await alcanceDePermiso(usuario.id, 'promesas.aprobar', alcancesDelToken(ctx))
            : null
        if (!permiso) throw new Prohibido('El canal supervisor requiere el permiso promesas.aprobar')
    }
    return canal
}

/*
|--------------------------------------------------------------------------
| Reportes y dashboard
|--------------------------------------------------------------------------
*/

const reportes: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/cartera-vencida',
        operacion: 'reportesCarteraVencida',
        resumen: 'Cartera vencida por antigüedad (0-30, 31-60, 61-90, +90 días)',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteCarteraValidator,
        descripcion:
            'Saldo pendiente de cada factura por días de atraso al corte, agrupado por cliente, zona, router o plan. El total cuadra con el saldo del auxiliar CxC.' +
            DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteCarteraVencida },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await carteraVencida(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/ingresos',
        operacion: 'reportesIngresos',
        resumen: 'Ingresos (pagos vigentes) por periodo y método',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteIngresosValidator,
        descripcion: 'Por mes (o día con agrupar=dia) de Guatemala.' + DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteIngresos },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await ingresos(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/facturado-vs-cobrado',
        operacion: 'reportesFacturadoCobrado',
        resumen: 'Facturado vs cobrado por periodo de factura',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteFacturadoValidator,
        descripcion:
            'Facturas no anuladas por mes de su periodo: facturado, cobrado y pendiente.' +
            DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteFacturadoCobrado },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await facturadoVsCobrado(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/cobranza-diaria',
        operacion: 'reportesCobranzaDiaria',
        resumen: 'Cobranza por día, método y caja',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteCobranzaValidator,
        descripcion: 'Por defecto el mes en curso. Los anulados van aparte.' + DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteCobranzaDiaria },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await cobranzaDiaria(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/cierres-caja',
        operacion: 'reportesCierresCaja',
        resumen: 'Cierres de caja: esperado, contado y diferencia por turno',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteCobranzaValidator,
        descripcion: 'Turnos cerrados en el rango (por defecto el mes en curso).' + DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteCierresCaja },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await cierresCaja(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/iva',
        operacion: 'reportesIva',
        resumen: 'IVA del periodo (débito fiscal) por mes contable',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteIvaValidator,
        descripcion:
            'Desde el libro: IVA facturado, anulado (en el mes del reverso) y neto; iva_libro es el movimiento de la cuenta 2.1.02 del mes y es igual a iva_neto.' +
            DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteIva },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await ivaDelPeriodo(query, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/promesas',
        operacion: 'reportesPromesas',
        resumen: 'Promesas: creadas, cumplidas, incumplidas y tasa de cumplimiento',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reportePromesasValidator,
        descripcion: 'Por mes de creación y canal, con su estado actual.' + DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReportePromesas },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await reportePromesas(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/altas-bajas',
        operacion: 'reportesAltasBajas',
        resumen: 'Altas, bajas, suspensiones y reactivaciones por mes',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteAltasValidator,
        descripcion:
            'Altas por fecha de instalación; el resto por eventos servicio.estado_cambiado.' +
            DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteAltasBajas },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await altasBajas(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/egresos',
        operacion: 'reportesEgresos',
        resumen: 'Egresos por categoría y mes',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteEgresosValidator,
        descripcion: 'Egresos vigentes (sin anular) por mes contable.' + DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteEgresos },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await egresosPorCategoria(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/bonificaciones',
        operacion: 'reportesBonificaciones',
        resumen: 'Bonificaciones por motivo, origen y mes (lo que antes era una factura en Q0)',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        query: v.reporteBonificacionesValidator,
        descripcion:
            'Decisión del PM (19 oct): una factura de valor 0 nunca se genera. Mes gratis, descuento del 100 %, cargo único sin costo y canjes que dejan el periodo en cero son bonificaciones (asiento interno 5.1.01 / ingreso por la base). Por mes del periodo, motivo y origen, con el valor bruto entregado sin cobrar y la base del asiento.' +
            DESCRIPCION_EXPORTACION,
        respuesta: { status: 200, descripcion: 'Reporte', esquema: ReporteBonificaciones },
        handler: async (ctx, { query }) =>
            responderReporte(
                ctx,
                await bonificacionesPorMotivo(query, ctx.alcance, empresasReporte(ctx, query.empresas)),
                query.formato,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/dashboard/resumen',
        operacion: 'dashboardResumen',
        resumen: 'KPIs del dashboard y series de 12 meses (vistas refrescadas por evento)',
        etiqueta: 'reportes',
        permiso: 'reportes.ver',
        descripcion:
            'Lee vistas materializadas que el grupo billing refresca al recibir factura.*, pago.*, promesa.* y servicio.estado_cambiado (nunca por intervalo); actualizado_en dice cuándo se refrescó cada una. La tendencia de cartera (series[].vencido de los meses cerrados y cartera_vencida.mes_anterior) se lee del libro al cierre de cada mes, con la regla del reporte de cartera a un corte pasado.',
        query: v.dashboardValidator,
        respuesta: { status: 200, descripcion: 'Resumen', esquema: ResumenDashboard },
        handler: (ctx, { query }) =>
            resumenDashboard(new Date(), empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
]

/*
|--------------------------------------------------------------------------
| Pasarela de pago en línea
|--------------------------------------------------------------------------
*/

function cabecerasPlanas(ctx: HttpContext): Record<string, string | undefined> {
    return Object.fromEntries(
        Object.entries(ctx.request.headers()).map(([clave, valor]) => [
            clave.toLowerCase(),
            Array.isArray(valor) ? valor[0] : valor,
        ]),
    )
}

/**
 * La pasarela falsa (laboratorio): vale si es la del entorno (`PASARELA_PROVEEDOR=falsa`) o si el
 * cobro es de una cuenta `falsa` (D0). Con cuenta, firma con el secreto de ESA cuenta y entrega el
 * webhook por la ruta de su `clave_publica`. Nunca en producción sin pedirla.
 */
async function pasarelaFalsa(idProveedor?: string) {
    const { PasarelaFalsa, secretoFalsa } = await import('#billing/pasarelas/falsa')
    if (idProveedor) {
        const cuenta = (await db
            .from('billing.pasarela_cobros as pc')
            .join('billing.pasarela_cuentas as c', 'c.id', 'pc.pasarela_cuenta_id')
            .where({ 'pc.proveedor': 'falsa', 'pc.id_proveedor': idProveedor })
            .select('c.*')
            .first()) as FilaCuentaPasarela | null
        if (cuenta) {
            exigirPasarelaFalsaPermitida()
            const secreto = configDeCuenta(cuenta).webhookSecreto ?? secretoFalsa()
            return { falsa: new PasarelaFalsa(secreto), clave: cuenta.clave_publica as string | null }
        }
    }
    if (proveedorConfigurado() !== 'falsa') throw new NoEncontrado('La pasarela falsa no está activa')
    // DINERO-4: en producción, 503 con el motivo si falta el permiso o el secreto propio
    exigirPasarelaFalsaPermitida()
    return { falsa: new PasarelaFalsa(), clave: null as string | null }
}

/** Lado del proveedor + webhook firmado por el mismo camino que uno real. */
async function simularEnFalsa(
    ctx: HttpContext,
    idProveedor: string,
    cuerpo: { estado?: 'pagado' | 'fallido'; monto?: string; notificar?: boolean },
) {
    const { falsa, clave } = await pasarelaFalsa(idProveedor)
    const webhook = await falsa.simularPago(idProveedor, { estado: cuerpo.estado, monto: cuerpo.monto })
    if (cuerpo.notificar === false) {
        return {
            recibido: true,
            duplicado: false,
            id_evento: '',
            cobro_id: null,
            pago_id: null,
            estado: 'sin_notificar',
        }
    }
    return new ProcesarWebhookPasarela().execute(
        { proveedor: 'falsa', clave_publica: clave, cuerpo: webhook.cuerpo, cabeceras: webhook.cabeceras },
        ctx.contextoAccion('webhook'),
    )
}

function escaparHtml(texto: string): string {
    return texto.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

const pasarelaRutas: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/pasarela/cobros',
        operacion: 'pasarelaCrearCobro',
        resumen: 'Crear cobro en línea ("Pagar en línea"): devuelve la url de pago del proveedor',
        etiqueta: 'pagos',
        permiso: 'pagos.registrar',
        cuerpo: v.crearCobroPasarelaValidator,
        idempotente: true,
        descripcion:
            'No mueve dinero: el pago se registra al llegar el webhook firmado del proveedor. monto por defecto = lo pendiente de las facturas pedidas o del cliente (422 sin_deuda). 503 pasarela_no_configurada si no hay proveedor.',
        respuesta: { status: 201, descripcion: 'Cobro creado', esquema: CobroPasarela },
        handler: async (ctx, { cuerpo }) => {
            await exigirCliente(ctx, cuerpo.cliente_id)
            return new CrearCobroPasarela().execute(cuerpo, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pasarela/cobros',
        operacion: 'pasarelaListarCobros',
        resumen: 'Cobros en línea',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        query: v.listarCobrosPasarelaValidator,
        respuesta: { status: 200, descripcion: 'Página de cobros', esquema: pagina(CobroPasarela) },
        handler: (ctx, { query }) =>
            listarCobrosPasarela(query, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pasarela/cobros/:id',
        operacion: 'pasarelaVerCobro',
        resumen: 'Ver cobro en línea (estado y pago)',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        respuesta: { status: 200, descripcion: 'Cobro', esquema: CobroPasarela },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDeCobroPasarela(id))
            return verCobroPasarela(id)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarela/webhook/:proveedor',
        operacion: 'pasarelaWebhook',
        resumen: 'Webhook del proveedor de pago (firmado con HMAC)',
        etiqueta: 'pagos',
        seguridad: 'publico',
        permiso: null,
        parametros: { proveedor: { type: 'string' } },
        descripcion:
            'Ruta anterior a las cuentas de pasarela: vale para la cuenta sembrada del entorno (o el entorno, sin cuentas). Sin login: la autenticidad la da la firma HMAC del proveedor con ventana de 5 minutos (401 firma_invalida). Idempotente por id del evento: un webhook repetido responde duplicado=true y no registra otro pago. Con pago: registra el pago pasarela (Bancos neto + Comisión / CxC) y reactiva el servicio.',
        respuesta: { status: 200, descripcion: 'Webhook procesado', esquema: ResultadoWebhookPasarela },
        handler: (ctx, { params }) =>
            new ProcesarWebhookPasarela().execute(
                {
                    proveedor: String(params.proveedor),
                    cuerpo: ctx.request.raw() ?? '',
                    cabeceras: cabecerasPlanas(ctx),
                },
                ctx.contextoAccion('webhook'),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarela/webhook/:proveedor/:clave_publica',
        operacion: 'pasarelaWebhookCuenta',
        resumen: 'Webhook de una cuenta de pasarela (firmado con el secreto de esa cuenta)',
        etiqueta: 'pagos',
        seguridad: 'publico',
        permiso: null,
        parametros: { proveedor: { type: 'string' }, clave_publica: { type: 'string' } },
        descripcion:
            'La URL lleva la clave_publica de la cuenta: se verifica con el secreto de ESA cuenta (el de otra da 401). Sin login: la autenticidad la da la firma HMAC del proveedor con ventana de 5 minutos (401 firma_invalida). Idempotente por id del evento: un webhook repetido responde duplicado=true y no registra otro pago. Con pago: registra el pago pasarela (Bancos neto + Comisión / CxC) y reactiva el servicio.',
        respuesta: { status: 200, descripcion: 'Webhook procesado', esquema: ResultadoWebhookPasarela },
        handler: (ctx, { params }) =>
            new ProcesarWebhookPasarela().execute(
                {
                    proveedor: String(params.proveedor),
                    clave_publica: String(params.clave_publica),
                    cuerpo: ctx.request.raw() ?? '',
                    cabeceras: cabecerasPlanas(ctx),
                },
                ctx.contextoAccion('webhook'),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarela/conciliar',
        operacion: 'pasarelaConciliar',
        resumen: 'Conciliar los cobros en línea de un día contra el proveedor',
        etiqueta: 'pagos',
        permiso: 'pasarela.conciliar',
        cuerpo: v.conciliarPasarelaValidator,
        idempotente: true,
        descripcion:
            'Lo mismo que el cron diario (06:30 Guatemala, día anterior), que recorre todas las cuentas de pasarela activas; aquí una cuenta (cuenta_id, obligatoria si hay varias activas: 422 cuenta_requerida). Solo reporta diferencias: no registra ni anula pagos.',
        respuesta: { status: 200, descripcion: 'Conciliación', esquema: ConciliacionPasarela },
        handler: (ctx, { cuerpo }) => new ConciliarPasarela().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pasarela/conciliaciones',
        operacion: 'pasarelaConciliaciones',
        resumen: 'Corridas de la conciliación con sus diferencias',
        etiqueta: 'pagos',
        permiso: 'pagos.ver',
        query: v.listarConciliacionesValidator,
        respuesta: {
            status: 200,
            descripcion: 'Página de conciliaciones',
            esquema: pagina(ConciliacionPasarela),
        },
        handler: (_ctx, { query }) => listarConciliaciones(query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pasarela/falsa/:cobro',
        operacion: 'pasarelaFalsaPagina',
        resumen: 'Laboratorio: página de pago de la pasarela falsa',
        etiqueta: 'pagos',
        seguridad: 'publico',
        permiso: null,
        parametros: { cobro: { type: 'string' } },
        descripcion:
            'Solo con PASARELA_PROVEEDOR=falsa (404 si no; en producción además PASARELA_FALSA_PERMITIR_PRODUCCION=si y un secreto propio, 503 si no). HTML con el botón "Pagar (simulado)".',
        respuesta: { status: 200, descripcion: 'Página HTML', esquema: { type: 'string' } },
        handler: async (ctx, { params }) => {
            const { falsa } = await pasarelaFalsa(String(params.cobro))
            const cobro = await falsa.consultar(String(params.cobro))
            const id = escaparHtml(cobro.id_proveedor)
            ctx.response.header('Content-Type', 'text/html; charset=utf-8')
            ctx.response.send(
                `<!doctype html><html lang="es"><meta charset="utf-8"><title>Pasarela de prueba</title>` +
                    `<body style="font-family:sans-serif;max-width:28rem;margin:3rem auto">` +
                    `<h1>Pasarela de prueba</h1><p>Cobro <code>${id}</code>: Q${escaparHtml(cobro.monto)} · ${escaparHtml(cobro.estado)}</p>` +
                    `<form method="post" action="${id}/formulario"><input type="hidden" name="estado" value="pagado">` +
                    `<button type="submit">Pagar (simulado)</button></form>` +
                    `<form method="post" action="${id}/formulario"><input type="hidden" name="estado" value="fallido">` +
                    `<button type="submit">Rechazar tarjeta (simulado)</button></form></body></html>`,
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarela/falsa/:cobro/pagar',
        operacion: 'pasarelaFalsaPagar',
        resumen: 'Laboratorio: simular el pago en la pasarela falsa (envía el webhook firmado)',
        etiqueta: 'pagos',
        seguridad: 'publico',
        permiso: null,
        parametros: { cobro: { type: 'string' } },
        cuerpo: v.simularPagoFalsaValidator,
        descripcion:
            'Solo con PASARELA_PROVEEDOR=falsa (404 si no; en producción además PASARELA_FALSA_PERMITIR_PRODUCCION=si y un secreto propio, 503 si no). Marca el cobro en el lado del proveedor y procesa el webhook firmado por el mismo camino que uno real; notificar=false simula un webhook perdido. Para scripts y pruebas; el navegador usa /formulario (303).',
        respuesta: { status: 200, descripcion: 'Resultado del webhook', esquema: ResultadoWebhookPasarela },
        handler: (ctx, { cuerpo, params }) => simularEnFalsa(ctx, String(params.cobro), cuerpo),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarela/falsa/:cobro/formulario',
        operacion: 'pasarelaFalsaFormulario',
        resumen: 'Laboratorio: botones de la página de la pasarela falsa (pagar o rechazar y volver)',
        etiqueta: 'pagos',
        seguridad: 'publico',
        permiso: null,
        parametros: { cobro: { type: 'string' } },
        cuerpo: v.simularPagoFalsaValidator,
        descripcion:
            'Solo con PASARELA_PROVEEDOR=falsa (404 si no; en producción además PASARELA_FALSA_PERMITIR_PRODUCCION=si y un secreto propio, 503 si no). Igual que /pagar y luego 303 (como el retorno de un proveedor real): a la url_retorno del cobro con ?estado=<pagado|fallido|pendiente> o, si el cobro no la trae, de vuelta a la página de la pasarela.',
        respuesta: { status: 303, descripcion: 'Al retorno del cobro o a la página de la pasarela' },
        handler: async (ctx, { cuerpo, params }) => {
            const idProveedor = String(params.cobro)
            await simularEnFalsa(ctx, idProveedor, cuerpo)
            const { falsa } = await pasarelaFalsa(idProveedor)
            const retorno =
                (await falsa.urlDeRetorno(idProveedor)) ??
                `/api/v1/pasarela/falsa/${encodeURIComponent(idProveedor)}`
            return redirigir(retorno)
        },
    }),
    // --- cuentas de pasarela por empresa y proveedor (D0; contratos/debito-automatico.md §2) ---
    definirRuta({
        metodo: 'get',
        ruta: '/pasarelas/proveedores',
        operacion: 'pasarelasProveedores',
        resumen: 'Adaptadores de pasarela disponibles, con sus capacidades y lo que piden',
        etiqueta: 'pagos',
        permiso: 'pasarelas.ver',
        descripcion:
            'Por cada adaptador: capacidades (el resto del sistema mira esto, nunca el nombre), las credenciales que pide (se guardan cifradas) y sus opciones. La pasarela falsa es solo de laboratorio.',
        respuesta: { status: 200, descripcion: 'Adaptadores', esquema: lista(ProveedorPasarela) },
        handler: async () => {
            const salida = []
            for (const nombre of nombresProveedores()) {
                const d = await descriptorPasarela(nombre)
                salida.push({
                    nombre: d.nombre,
                    titulo: d.titulo,
                    laboratorio: d.laboratorio,
                    capacidades: d.capacidades,
                    credenciales: d.credenciales,
                    requiere_webhook_secreto: d.requiere_webhook_secreto,
                    opciones: d.opciones,
                })
            }
            return salida
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pasarelas/cuentas',
        operacion: 'pasarelasCuentas',
        resumen: 'Cuentas de pasarela por empresa y proveedor',
        etiqueta: 'pagos',
        permiso: 'pasarelas.ver',
        query: v.listarCuentasPasarelaValidator,
        descripcion:
            'Nunca devuelve credenciales ni el secreto del webhook: solo los nombres de las credenciales guardadas y `tiene_webhook_secreto`.',
        respuesta: { status: 200, descripcion: 'Cuentas', esquema: lista(CuentaPasarela) },
        handler: (ctx, { query }) => listarCuentasPasarela(empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarelas/cuentas',
        operacion: 'pasarelasCrearCuenta',
        resumen: 'Crear la cuenta de pasarela de una empresa para un proveedor',
        etiqueta: 'pagos',
        permiso: 'pasarelas.configurar',
        cuerpo: v.crearCuentaPasarelaValidator,
        idempotente: true,
        descripcion:
            'Una por (empresa, proveedor): 409 cuenta_pasarela_duplicada. Nace inactiva y sin probar. Las credenciales y el secreto del webhook se guardan cifrados y no vuelven. 422 debito_no_soportado si el adaptador no permite cargos con token. Emite pasarela.config_cambiada (solo nombres de campos).',
        respuesta: { status: 201, descripcion: 'Cuenta creada', esquema: CuentaPasarela },
        handler: (ctx, { cuerpo }) => new CrearCuentaPasarela().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/pasarelas/cuentas/:id',
        operacion: 'pasarelasEditarCuenta',
        resumen: 'Editar una cuenta de pasarela',
        etiqueta: 'pagos',
        permiso: 'pasarelas.configurar',
        cuerpo: v.editarCuentaPasarelaValidator,
        idempotente: true,
        descripcion:
            'Con version (409 si cambió). Las credenciales enviadas reemplazan a las guardadas; las omitidas se conservan. Cambiar credenciales, secreto, modo u opciones deja prueba_ok = false.',
        respuesta: { status: 200, descripcion: 'Cuenta', esquema: CuentaPasarela },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await empresaDeCuentaPasarela(id))
            return new EditarCuentaPasarela().execute({ ...cuerpo, id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pasarelas/cuentas/:id',
        operacion: 'pasarelasVerCuenta',
        resumen: 'Ver una cuenta de pasarela',
        etiqueta: 'pagos',
        permiso: 'pasarelas.ver',
        respuesta: { status: 200, descripcion: 'Cuenta', esquema: CuentaPasarela },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await empresaDeCuentaPasarela(id))
            return verCuentaPasarela(id)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarelas/cuentas/:id/probar',
        operacion: 'pasarelasProbarCuenta',
        resumen: 'Probar las credenciales de una cuenta con el proveedor',
        etiqueta: 'pagos',
        permiso: 'pasarelas.probar',
        idempotente: true,
        descripcion:
            'Una llave mala no es un error HTTP: responde 200 con ok = false, deja prueba_ok = false y no activa. Una prueba buena tampoco activa (usa /activar).',
        respuesta: { status: 200, descripcion: 'Resultado', esquema: ResultadoProbarCuentaPasarela },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await empresaDeCuentaPasarela(id))
            return new ProbarCuentaPasarela().execute({ id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarelas/cuentas/:id/activar',
        operacion: 'pasarelasActivarCuenta',
        resumen: 'Activar una cuenta de pasarela (exige una prueba buena)',
        etiqueta: 'pagos',
        permiso: 'pasarelas.configurar',
        idempotente: true,
        descripcion:
            '422 cuenta_sin_prueba si la última prueba no salió bien. Si la empresa no tenía cuenta predeterminada para un uso, esta pasa a serlo.',
        respuesta: { status: 200, descripcion: 'Cuenta', esquema: CuentaPasarela },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await empresaDeCuentaPasarela(id))
            return new ActivarCuentaPasarela().execute({ id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pasarelas/cuentas/:id/desactivar',
        operacion: 'pasarelasDesactivarCuenta',
        resumen: 'Desactivar una cuenta de pasarela',
        etiqueta: 'pagos',
        permiso: 'pasarelas.configurar',
        idempotente: true,
        descripcion:
            'Deja de crear cobros; sus webhooks siguen valiendo para los cobros ya hechos. Si era la única de la empresa, la empresa queda sin pago en línea (no vuelve al entorno).',
        respuesta: { status: 200, descripcion: 'Cuenta', esquema: CuentaPasarela },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await empresaDeCuentaPasarela(id))
            return new DesactivarCuentaPasarela().execute({ id }, ctx.contextoAccion())
        },
    }),
]

const bancos: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/bancos',
        operacion: 'bancosListar',
        resumen: 'Catálogo de bancos de Guatemala (banco de origen de transferencias y ACH)',
        etiqueta: 'pagos',
        permiso: null,
        cabecerasIris: 'opcional',
        // Iris 0.14.2 §7.1: lectura sin persona con `X-Iris-Actor: sistema`
        actorSistemaIris: true,
        respuesta: { status: 200, descripcion: 'Bancos activos', esquema: lista(Banco) },
        // decisión del PM 23: sin los que la empresa activa ocultó
        handler: (ctx) => listarBancos(undefined, true, ctx.empresa?.activa ?? null),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/cuentas-bancarias',
        operacion: 'cuentasBancariasListar',
        resumen: 'Cuentas bancarias propias (destino de depósitos, transferencias, ACH y remesas)',
        etiqueta: 'pagos',
        permiso: 'cuentas_bancarias.ver',
        cabecerasIris: 'opcional',
        // Iris 0.14.2 §7.1: lectura sin persona con `X-Iris-Actor: sistema`
        actorSistemaIris: true,
        query: v.listarCuentasBancariasValidator,
        respuesta: { status: 200, descripcion: 'Cuentas bancarias', esquema: lista(CuentaBancaria) },
        handler: (ctx, { query }) =>
            listarCuentasBancarias(query, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/cuentas-bancarias/:id',
        operacion: 'cuentasBancariasVer',
        resumen: 'Ver cuenta bancaria propia',
        etiqueta: 'pagos',
        permiso: 'cuentas_bancarias.ver',
        respuesta: { status: 200, descripcion: 'Cuenta bancaria', esquema: CuentaBancaria },
        handler: async (ctx, { params }) => {
            const cuenta = await verCuentaBancaria(Number(params.id))
            exigirEmpresaPeticion(ctx.empresa, cuenta.empresa_id)
            return cuenta
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/cuentas-bancarias',
        operacion: 'cuentasBancariasCrear',
        resumen: 'Crear cuenta bancaria propia (crea su subcuenta de Bancos en el libro)',
        etiqueta: 'pagos',
        permiso: 'cuentas_bancarias.editar',
        cuerpo: v.crearCuentaBancariaValidator,
        respuesta: { status: 201, descripcion: 'Cuenta bancaria creada', esquema: CuentaBancaria },
        handler: (ctx, { cuerpo }) => new CrearCuentaBancaria().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/cuentas-bancarias/:id',
        operacion: 'cuentasBancariasEditar',
        resumen: 'Editar cuenta bancaria propia',
        etiqueta: 'pagos',
        permiso: 'cuentas_bancarias.editar',
        cuerpo: v.editarCuentaBancariaValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Cuenta bancaria actualizada', esquema: CuentaBancaria },
        handler: (ctx, { cuerpo, params }) =>
            new EditarCuentaBancaria().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion()),
    }),
]

const catalogosCargo: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/conceptos-cargo',
        operacion: 'conceptosCargoListar',
        resumen: 'Catálogo de conceptos de cargo único (cuenta de ingreso e IVA) por empresa',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        query: v.listarCatalogoCargoValidator,
        respuesta: { status: 200, descripcion: 'Conceptos', esquema: lista(ConceptoCargo) },
        handler: (ctx, { query }) =>
            listarConceptosCargo(query, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/conceptos-cargo/:id',
        operacion: 'conceptosCargoVer',
        resumen: 'Ver concepto de cargo único',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        respuesta: { status: 200, descripcion: 'Concepto', esquema: ConceptoCargo },
        handler: async (ctx, { params }) => {
            const concepto = await verConceptoCargo(Number(params.id))
            exigirEmpresaPeticion(ctx.empresa, concepto.empresa_id)
            return concepto
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/conceptos-cargo',
        operacion: 'conceptosCargoCrear',
        resumen: 'Crear concepto de cargo único',
        etiqueta: 'facturacion',
        permiso: 'facturas.configurar_conceptos',
        cuerpo: v.crearConceptoCargoValidator,
        descripcion:
            'Sin cuenta_codigo (o con la de siempre) sigue la de siempre de los conceptos. 422 cuenta_codigo si la cuenta no existe, no es de ingreso, no es imputable o es de otra empresa; 403 si trae una cuenta propia sin libro.asignar_cuentas; 409 concepto_cargo_duplicado.',
        respuesta: { status: 201, descripcion: 'Concepto creado', esquema: ConceptoCargo },
        handler: async (ctx, { cuerpo }) =>
            new CrearConceptoCargo().execute(
                { ...cuerpo, puede_asignar_cuenta: await puedeAsignarCuentas(ctx) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/conceptos-cargo/:id',
        operacion: 'conceptosCargoEditar',
        resumen: 'Editar o desactivar concepto de cargo único',
        etiqueta: 'facturacion',
        permiso: 'facturas.configurar_conceptos',
        cuerpo: v.editarConceptoCargoValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Concepto actualizado', esquema: ConceptoCargo },
        handler: async (ctx, { cuerpo, params }) =>
            new EditarConceptoCargo().execute(
                { ...cuerpo, id: Number(params.id), puede_asignar_cuenta: await puedeAsignarCuentas(ctx) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/motivos-sin-costo',
        operacion: 'motivosSinCostoListar',
        resumen: 'Catálogo de motivos de facturas en Q0 por empresa',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        query: v.listarCatalogoCargoValidator,
        respuesta: { status: 200, descripcion: 'Motivos', esquema: lista(MotivoSinCosto) },
        handler: (ctx, { query }) =>
            listarMotivosSinCosto(query, empresasDeLaLista(ctx.empresa, query.empresas)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/motivos-sin-costo/:id',
        operacion: 'motivosSinCostoVer',
        resumen: 'Ver motivo de factura en Q0',
        etiqueta: 'facturacion',
        permiso: 'facturas.ver',
        respuesta: { status: 200, descripcion: 'Motivo', esquema: MotivoSinCosto },
        handler: async (ctx, { params }) => {
            const motivo = await verMotivoSinCosto(Number(params.id))
            exigirEmpresaPeticion(ctx.empresa, motivo.empresa_id)
            return motivo
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/motivos-sin-costo',
        operacion: 'motivosSinCostoCrear',
        resumen: 'Crear motivo de factura en Q0',
        etiqueta: 'facturacion',
        permiso: 'facturas.configurar_motivos',
        cuerpo: v.crearMotivoSinCostoValidator,
        descripcion: '409 motivo_sin_costo_duplicado.',
        respuesta: { status: 201, descripcion: 'Motivo creado', esquema: MotivoSinCosto },
        handler: (ctx, { cuerpo }) => new CrearMotivoSinCosto().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/motivos-sin-costo/:id',
        operacion: 'motivosSinCostoEditar',
        resumen: 'Renombrar o desactivar motivo de factura en Q0',
        etiqueta: 'facturacion',
        permiso: 'facturas.configurar_motivos',
        cuerpo: v.editarMotivoSinCostoValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Motivo actualizado', esquema: MotivoSinCosto },
        handler: (ctx, { cuerpo, params }) =>
            new EditarMotivoSinCosto().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion()),
    }),
]

const estadoCuenta: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/clientes/:id/estado-cuenta',
        operacion: 'clientesEstadoCuenta',
        resumen: 'Estado de cuenta del cliente (auxiliar CxC)',
        etiqueta: 'clientes',
        permiso: 'clientes.estado_cuenta',
        query: v.estadoCuentaValidator,
        descripcion:
            'Multiempresa: una sección por empresa (`empresas[]`, con su marca, saldo, saldo a favor, facturas y movimientos) dentro del alcance del usuario; `saldo` y `saldo_a_favor` de la raíz son el total, solo informativo. Con `empresa_id`, solo esa empresa (403 si no está en el alcance).',
        respuesta: { status: 200, descripcion: 'Estado de cuenta', esquema: EstadoCuenta },
        handler: async (ctx, { params, query }) => {
            const id = Number(params.id)
            await exigirCliente(ctx, id)
            // Iris 0.10.1 §7.1: lo pide un contacto (permiso `consultar`, solo sus servicios)
            await exigirContactoIris(ctx, {
                cliente_id: id,
                servicio_id: query.servicio_id ?? null,
                permiso: 'consultar',
            })
            return leerEstadoCuenta(
                id,
                empresasEstadoCuenta(ctx, query.empresa_id),
                query.servicio_id ?? null,
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/clientes/:id/perfil-fiscal',
        operacion: 'clientesPerfilFiscal',
        resumen: 'Perfil fiscal del cliente: tipo de impuesto y «me retiene ISR»',
        etiqueta: 'clientes',
        permiso: 'clientes.ver',
        descripcion:
            'Lote B4 del plan de contabilidad. Un cliente que nunca se configuró es normal, sin ISR, con version 0. exencion dice si la exención se aplica hoy en las facturas (apagada: exencion_sin_frase).',
        respuesta: { status: 200, descripcion: 'Perfil fiscal', esquema: PerfilFiscalCliente },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            await exigirCliente(ctx, id)
            return vistaPerfilFiscal(id, ctx.empresa?.activa ?? null)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/clientes/:id/perfil-fiscal/retenciones',
        operacion: 'clientesSimularRetenciones',
        resumen: 'Qué se espera retener de una factura de este total al cliente (antes de emitirla)',
        etiqueta: 'clientes',
        permiso: 'clientes.ver',
        query: v.simularRetencionesValidator,
        descripcion:
            'Lote B4: la cuenta de «Nueva factura» y de Cobrar (te retendrá, recibirás) con el perfil fiscal de hoy y el régimen de la empresa. Sin empresa_id usa la activa; 422 empresa_requerida si no hay. Mismas reglas que la instantánea que guarda la factura al emitirse.',
        respuesta: { status: 200, descripcion: 'Retenciones esperadas', esquema: PerfilFiscalFactura },
        handler: async (ctx, { params, query }) => {
            const id = Number(params.id)
            await exigirCliente(ctx, id)
            const empresaId = query.empresa_id ?? ctx.empresa?.activa ?? null
            if (!empresaId) {
                throw new ValidacionFallida([
                    {
                        field: 'empresa_id',
                        message: 'Indica la empresa que factura',
                        rule: 'empresa_requerida',
                    },
                ])
            }
            exigirEmpresaPeticion(ctx.empresa, empresaId)
            return simularRetenciones(id, empresaId, query.total)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/clientes/:id/perfil-fiscal',
        operacion: 'clientesAsignarPerfilFiscal',
        resumen: 'Asignar el tipo de impuesto del cliente y «me retiene ISR»',
        etiqueta: 'clientes',
        permiso: 'clientes.asignar_perfil_fiscal',
        cuerpo: v.asignarPerfilFiscalValidator,
        idempotente: true,
        versionada: true,
        descripcion:
            'Define cómo salen sus facturas y qué retención se espera al cobrarle; no toca las facturas ya emitidas (cada una guarda su instantánea). exento exige resolucion_exencion y se guarda, pero la factura sale con IVA hasta tener la frase de exención. 409 por version, 422 por resolución. audit.cambios (cliente_perfil_fiscal) y cliente.actualizado con campos tipo_impuesto y retiene_isr.',
        respuesta: { status: 200, descripcion: 'Perfil fiscal guardado', esquema: PerfilFiscalCliente },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            await exigirCliente(ctx, id)
            return new AsignarPerfilFiscal().execute({ ...cuerpo, cliente_id: id }, ctx.contextoAccion())
        },
    }),
]

export default [
    ...reportes,
    ...panelFinanciero,
    ...pasarelaRutas,
    ...plantillas,
    ...facturas,
    ...notasCredito,
    ...pagos,
    ...pagosComprobantes,
    ...promesas,
    ...comprobantes,
    ...bancos,
    ...catalogosCargo,
    ...estadoCuenta,
    ...cobranza,
    ...iptvEstadoCuenta,
]
