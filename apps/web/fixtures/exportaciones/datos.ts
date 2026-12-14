import type { Schema } from '@argosisp/contracts'

type Exportacion = Schema<'Exportacion'>

const ANA = { id: 1, nombre: 'Ana Castillo' }

/** Una exportación como la devuelve `GET /exportaciones` (A6), con los valores por defecto de la API. */
export function exportacion(datos: Partial<Exportacion> & Pick<Exportacion, 'id' | 'empresa_id' | 'estado' | 'solicitada_en'>): Exportacion {
    return {
        formato: 'csv',
        archivo: null,
        tamano_bytes: null,
        sha256: null,
        filas: null,
        totales: null,
        error_codigo: null,
        error: null,
        solicitada_por: null,
        iniciada_en: null,
        terminada_en: null,
        expirada_en: null,
        descargable: false,
        ...datos,
    }
}

/** Lo que deja `TerminarExportacion` al quedar lista: archivo, tamaño, SHA-256, filas y totales. */
export function datosLista(id: number, empresaId: number, inicio: string): Partial<Exportacion> {
    const sello = inicio.replace(/[-:]/g, '').replace(/\.\d+/, '')
    return {
        estado: 'lista',
        archivo: `argosisp-e${empresaId}-${sello}-${id}.zip`,
        tamano_bytes: 2_412_000,
        sha256: `9c1e${'a7'.repeat(30)}`,
        filas: { routers: 4, redes: 9, planes: 7, clientes: 312, servicios: 340, facturas: 3_904, saldos: 312, pagos: 3_610, promesas: 6 },
        totales: { saldo_total: '18450.00', facturado: '1204550.00', pagado_en_facturas: '1186100.00', pagos: '1189325.50', promesas: '1450.00' },
        iniciada_en: inicio,
        terminada_en: new Date(new Date(inicio).getTime() + 40_000).toISOString(),
        descargable: true,
    }
}

/**
 * Exportaciones de la empresa 1 (ArgosNet): una lista, una que falló y una expirada. La empresa 2
 * no tiene ninguna (para ver el vacío).
 */
export function exportacionesIniciales(): Exportacion[] {
    return [
        exportacion({ id: 1, empresa_id: 1, estado: 'expirada', solicitada_en: '2026-11-02T16:10:00Z', solicitada_por: ANA, iniciada_en: '2026-11-02T16:10:02Z', terminada_en: '2026-11-02T16:10:40Z', expirada_en: '2026-12-10T15:00:00Z', archivo: 'argosisp-e1-20261102T161002Z-1.zip', tamano_bytes: 2_301_000 }),
        exportacion({ id: 2, empresa_id: 1, estado: 'fallida', solicitada_en: '2026-12-12T20:05:00Z', solicitada_por: ANA, iniciada_en: '2026-12-12T20:05:01Z', terminada_en: '2026-12-12T20:05:09Z', error_codigo: 'sin_espacio', error: 'Sin espacio libre en el servidor' }),
        exportacion({ id: 3, empresa_id: 1, solicitada_en: '2026-12-13T15:20:00Z', solicitada_por: ANA, ...datosLista(3, 1, '2026-12-13T15:20:02Z'), estado: 'lista' }),
    ]
}
