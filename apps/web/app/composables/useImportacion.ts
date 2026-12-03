import type { Schema, paths } from '@argosisp/contracts'

/**
 * Importar desde otro sistema (Mikrowisp, SmartISP, WispHub; `contratos/importar-otros.md`, A6).
 * Hoy la API da la conexión de WispHub (guardar y probar). Las corridas (vista previa en seco,
 * importar con su avance, resultado y la lista de corridas, §7 del contrato) y subir el volcado o el
 * CSV de saldos al almacenamiento compartido todavía no existen (◆ en los tableros `Pend1203Importar*`):
 * responden como una ruta sin implementar, así la pantalla muestra el error con «Reintentar».
 */
export type ConexionOrigen = Schema<'ConexionOrigen'>
export type PruebaConexionOrigen = Schema<'PruebaConexionOrigen'>
export type DatosConexionOrigen = paths['/api/v1/importacion/conexiones/{sistema}']['put']['requestBody']['content']['application/json']
export type SistemaConexion = ConexionOrigen['sistema']

/** Lo que el panel manda para correr la vista previa o la importación (§7, propuesta de A6). */
export interface PedidoCorrida {
    origen: 'mikrowisp' | 'smartisp' | 'wisphub'
    en_seco: boolean
    desde: string | null
    inferir_redes: boolean
    aceptar_claves_nuevas: boolean
}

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

    /** ◆ A6: `POST /importacion/corridas` (vista previa en seco o importar). */
    function correr(_pedido: PedidoCorrida): Promise<Resultado<never>> {
        return apiPendiente('Correr la importación desde el panel')
    }

    /** ◆ A6: subir el volcado (.sql) o el CSV de saldos al almacenamiento compartido. */
    function subirArchivo(_archivo: File): Promise<Resultado<never>> {
        return apiPendiente('Subir el archivo de la importación')
    }

    /** ◆ A6: `GET /importacion/corridas` (corridas anteriores). */
    function corridas(): Promise<Resultado<never>> {
        return apiPendiente('La lista de corridas de importación')
    }

    return { conexiones, guardarConexion, probarConexion, correr, subirArchivo, corridas }
}
