import type { Schema } from '@argosisp/contracts'

export type PlantillasWhatsappIris = Schema<'PlantillasWhatsappIris'>
export type PlantillaWhatsappIris = Schema<'PlantillaWhatsappIris'>

/**
 * Plantillas de WhatsApp de Iris (contrato Iris 0.13.0 §6.7, A52): solo lectura. Se leen de Iris
 * en cada petición, sin caché (la API no guarda nada), para la empresa activa (`X-Empresa-Id`).
 */
export function usePlantillasWhatsappIris() {
    const api = useApi()

    /**
     * `GET /integraciones/iris/plantillas-whatsapp` (`notificaciones.ver_plantillas_iris`). Errores:
     * 422 `iris_apagado`, `iris_contrato_anterior`, `iris_empresa_no_permitida`; 504
     * `iris_sin_respuesta`; 502 `iris_error`.
     */
    function listar(): Promise<Resultado<PlantillasWhatsappIris>> {
        return resolver(api.GET('/api/v1/integraciones/iris/plantillas-whatsapp'))
    }

    return { listar }
}
