import type { Schema, paths } from '@argosisp/contracts'

/**
 * Importar desde otro sistema (Mikrowisp, SmartISP, WispHub; `contratos/importar-otros.md`, A6): la
 * conexión de WispHub (guardar y probar), subir el volcado o el CSV de saldos al almacenamiento
 * compartido, correr la vista previa en seco o la importación (202, la corrida avanza en el servidor)
 * y leer las corridas con su fase, su avance y su resultado.
 */
export type ConexionOrigen = Schema<'ConexionOrigen'>
export type PruebaConexionOrigen = Schema<'PruebaConexionOrigen'>
export type DatosConexionOrigen = paths['/api/v1/importacion/conexiones/{sistema}']['put']['requestBody']['content']['application/json']
export type SistemaConexion = ConexionOrigen['sistema']
export type CorridaImportacion = Schema<'CorridaImportacion'>
export type ResultadoImportacion = Schema<'ResultadoImportacion'>
export type ArchivoImportacion = Schema<'ArchivoImportacion'>
/**
 * El pedido de una corrida, sin `desde`: el contrato lo publica como `null` (sin fecha); hasta que A6
 * lo tipe como fecha, la importación trae las facturas desde la instalación más antigua.
 */
export type PedidoCorrida = Omit<paths['/api/v1/importacion/corridas']['post']['requestBody']['content']['application/json'], 'desde'>
export type CorridaEncolada = Schema<'CorridaEncolada'>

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

    return { conexiones, guardarConexion, probarConexion, subirArchivo, correr, corrida, corridas }
}
