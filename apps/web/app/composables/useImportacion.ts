import type { Schema, paths } from '@argosisp/contracts'

/**
 * Importar desde otro sistema (Mikrowisp, SmartISP, WispHub u otro por Excel o CSV;
 * `contratos/importar-otros.md`, A6): la conexión de WispHub (guardar y probar), subir el volcado, el
 * CSV de saldos o el archivo de cada entidad (con su revisión) al almacenamiento compartido, las
 * plantillas y los sistemas ya usados, correr la vista previa en seco o la importación (202, la corrida avanza en el servidor)
 * y leer las corridas con su fase, su avance y su resultado.
 */
export type ConexionOrigen = Schema<'ConexionOrigen'>
export type PruebaConexionOrigen = Schema<'PruebaConexionOrigen'>
export type DatosConexionOrigen = paths['/api/v1/importacion/conexiones/{sistema}']['put']['requestBody']['content']['application/json']
export type SistemaConexion = ConexionOrigen['sistema']
export type CorridaImportacion = Schema<'CorridaImportacion'>
export type ResultadoImportacion = Schema<'ResultadoImportacion'>
export type ArchivoImportacion = Schema<'ArchivoImportacion'>
/** El pedido de una corrida; `desde` (AAAA-MM-DD, WispHub) en null = desde la instalación más antigua. */
export type PedidoCorrida = paths['/api/v1/importacion/corridas']['post']['requestBody']['content']['application/json']
export type CorridaEncolada = Schema<'CorridaEncolada'>
export type SistemaImportacion = Schema<'SistemaImportacion'>

export function useImportacion() {
    const api = useApi()

    /** `GET /importacion/conexiones` (`importacion.ver_conexiones`). */
    function conexiones(): Promise<Resultado<Pagina<ConexionOrigen>>> {
        return resolver(api.GET('/api/v1/importacion/conexiones'))
    }

    /** `PUT /importacion/conexiones/:sistema` (`importacion.guardar_conexion`): la clave nunca vuelve. */
    function guardarConexion(sistema: SistemaConexion, datos: DatosConexionOrigen): Promise<Resultado<ConexionOrigen>> {
        return resolver(api.PUT('/api/v1/importacion/conexiones/{sistema}', { params: { path: { sistema } }, body: datos }))
    }

    /** `POST /importacion/conexiones/:sistema/probar` (`importacion.probar_conexion`): un fallo del origen es 200 con `ok: false`. */
    function probarConexion(sistema: SistemaConexion): Promise<Resultado<PruebaConexionOrigen>> {
        return resolver(api.POST('/api/v1/importacion/conexiones/{sistema}/probar', { params: { path: { sistema } } }))
    }

    /** `POST /importacion/archivos?tipo=` (`importacion.subir_archivo`): 413 muy grande, 422 CSV mal formado. */
    function subirArchivo(tipo: ArchivoImportacion['tipo'], archivo: File): Promise<Resultado<ArchivoImportacion>> {
        return resolver(api.POST('/api/v1/importacion/archivos', {
            params: { query: { tipo } },
            body: { archivo: archivo.name },
            bodySerializer: () => {
                const formulario = new FormData()
                formulario.append('archivo', archivo, archivo.name)
                return formulario
            },
        }))
    }

    /**
     * «Otro sistema · Excel o CSV»: `POST /importacion/archivos?tipo=csv&entidad=&decimal=`
     * (`importacion.subir_archivo`), .csv o .xlsx hasta 50 MB. Vuelve con su `revision`; 413
     * `archivo_muy_grande` y 422 en `archivo` (ilegible, .xls, sin encabezado o sin filas).
     */
    function subirArchivoCsv(entidad: EntidadCsv, archivo: File, decimal: DecimalCsv): Promise<Resultado<ArchivoCsvRevisado>> {
        return resolver(api.POST('/api/v1/importacion/archivos', {
            params: { query: { tipo: 'csv', entidad, decimal } },
            body: { archivo: archivo.name },
            bodySerializer: () => {
                const formulario = new FormData()
                formulario.append('archivo', archivo, archivo.name)
                return formulario
            },
        }))
    }

    /** `GET /importacion/archivos/:id/revision?decimal=` (`importacion.subir_archivo`): la misma revisión con otro separador. */
    function revisarArchivo(id: number, decimal: DecimalCsv): Promise<Resultado<ArchivoCsvRevisado>> {
        return resolver(api.GET('/api/v1/importacion/archivos/{id}/revision', { params: { path: { id }, query: { decimal } } }))
    }

    /** `GET /importacion/plantillas` (`importacion.subir_archivo`): el .zip con las 9 plantillas y el LEEME. */
    async function plantillas(): Promise<Resultado<Blob>> {
        const r = await resolver(api.GET('/api/v1/importacion/plantillas', { parseAs: 'blob' }))
        if (!r.ok) {
            return r
        }
        const datos: unknown = r.data
        return esBlob(datos) ? { ok: true, data: datos } : { ok: false, problema: { type: 'about:blank', title: 'Las plantillas no llegaron como archivo', status: 500 } }
    }

    /** `GET /importacion/sistemas` (`importacion.ver_corridas`): los sistemas ya usados, para «Ya importaste de…». */
    function sistemas(): Promise<Resultado<Pagina<SistemaImportacion>>> {
        return resolver(api.GET('/api/v1/importacion/sistemas'))
    }

    /**
     * `POST /importacion/corridas` (`importacion.correr`): 202 con la corrida en cola. 409
     * `importacion_en_curso` y `wisphub_sin_conexion`.
     */
    function correr(pedido: PedidoCorrida, clave: string): Promise<Resultado<CorridaEncolada>> {
        return resolver(api.POST('/api/v1/importacion/corridas', { params: { header: { 'Idempotency-Key': clave } }, body: pedido }))
    }

    /** `GET /importacion/corridas/:id` (`importacion.ver_corridas`): fase, hechos, total y resultado. */
    function corrida(id: number): Promise<Resultado<CorridaImportacion>> {
        return resolver(api.GET('/api/v1/importacion/corridas/{id}', { params: { path: { id } } }))
    }

    /** `GET /importacion/corridas` (`importacion.ver_corridas`): la más reciente primero. */
    function corridas(cursor?: string): Promise<Resultado<Pagina<CorridaImportacion>>> {
        return resolver(api.GET('/api/v1/importacion/corridas', { params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } } }))
    }

    return { conexiones, guardarConexion, probarConexion, subirArchivo, subirArchivoCsv, revisarArchivo, plantillas, sistemas, correr, corrida, corridas }
}
