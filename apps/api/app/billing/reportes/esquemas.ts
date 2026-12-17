import {
    Dinero,
    definirEsquema,
    entero,
    instante,
    lista,
    nulable,
    objeto,
    texto,
} from '#shared/openapi/esquemas'
import { esquemaReporte } from '#billing/reportes/definicion'
import {
    COLUMNAS_ALTAS,
    COLUMNAS_CARTERA,
    COLUMNAS_CIERRES,
    COLUMNAS_COBRANZA,
    COLUMNAS_EGRESOS,
    COLUMNAS_FACTURADO,
    COLUMNAS_INGRESOS,
    COLUMNAS_IVA,
    COLUMNAS_PROMESAS,
    COLUMNAS_BONIFICACIONES,
} from '#billing/reportes/reportes'

/** Schemas de los reportes (filas tipadas por sus columnas) y del dashboard. */

export const ReporteCarteraVencida = esquemaReporte('ReporteCarteraVencida', COLUMNAS_CARTERA)
export const ReporteIngresos = esquemaReporte('ReporteIngresos', COLUMNAS_INGRESOS)
export const ReporteFacturadoCobrado = esquemaReporte('ReporteFacturadoCobrado', COLUMNAS_FACTURADO)
export const ReporteCobranzaDiaria = esquemaReporte('ReporteCobranzaDiaria', COLUMNAS_COBRANZA)
export const ReporteCierresCaja = esquemaReporte('ReporteCierresCaja', COLUMNAS_CIERRES)
export const ReporteIva = esquemaReporte('ReporteIva', COLUMNAS_IVA)
export const ReportePromesas = esquemaReporte('ReportePromesas', COLUMNAS_PROMESAS)
export const ReporteAltasBajas = esquemaReporte('ReporteAltasBajas', COLUMNAS_ALTAS)
export const ReporteEgresos = esquemaReporte('ReporteEgresos', COLUMNAS_EGRESOS)
export const ReporteBonificaciones = esquemaReporte('ReporteBonificaciones', COLUMNAS_BONIFICACIONES)

const porcentaje = { type: 'number', description: 'Porcentaje 0–100 con 2 decimales' }

export const ResumenDashboard = definirEsquema(
    'ResumenDashboard',
    objeto({
        servicios: objeto({ activos: entero, limitados: entero, suspendidos: entero, retirados: entero }),
        clientes: {
            ...objeto({ activos: entero, limitados: entero, cortados: entero }),
            description: 'Clientes con al menos un servicio en ese estado',
        },
        mes: objeto({ periodo: texto, facturado: Dinero, cobrado: Dinero, cobranza_pct: porcentaje }),
        cartera_vencida: objeto(
            {
                monto: Dinero,
                facturas: entero,
                clientes: entero,
                pendiente_total: Dinero,
                mes_anterior: {
                    ...Dinero,
                    description:
                        'Vencido al cierre del mes anterior (último día, desde el auxiliar CxC del libro con la regla del ' +
                        'reporte de cartera a un corte pasado); igual a series[10].vencido. Para la flecha de Cartera. ' +
                        'La API siempre lo envía; opcional en el esquema hasta que las fixtures del panel lo traigan',
                },
            },
            ['mes_anterior'],
        ),
        hoy: objeto({ fecha: { type: 'string', format: 'date' }, cobrado: Dinero, pagos: entero }),
        promesas_activas: objeto({ cantidad: entero, monto: Dinero }),
        series: {
            ...lista(
                objeto(
                    {
                        periodo: texto,
                        facturado: Dinero,
                        cobrado: Dinero,
                        facturas: entero,
                        pagos: entero,
                        vencido: {
                            ...Dinero,
                            description:
                                'Cartera vencida al cierre del mes (desde el libro, días de atraso > 0; lo que no ' +
                                'explica ninguna factura no cuenta). En el mes en curso, la de hoy (cartera_vencida.monto). ' +
                                'La API siempre lo envía; opcional en el esquema hasta que las fixtures del panel lo traigan',
                        },
                    },
                    ['vencido'],
                ),
            ),
            description: 'Últimos 12 meses (YYYY-MM), el actual al final',
        },
        actualizado_en: {
            ...objeto({
                resumen_mensual: nulable(instante),
                resumen_cobros_diarios: nulable(instante),
                resumen_servicios: nulable(instante),
                resumen_cartera: nulable(instante),
                resumen_promesas: nulable(instante),
            }),
            description: 'Último refresco de cada vista (por evento)',
        },
    }),
)
