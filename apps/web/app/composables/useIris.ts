import type { Schema, paths } from '@argosisp/contracts'

export type CambiosConectorIris = paths['/api/v1/integraciones/iris']['put']['requestBody']['content']['application/json']
export type DatosTokenIris = paths['/api/v1/integraciones/iris/tokens']['post']['requestBody']['content']['application/json']
export type FiltrosEnviosIris = NonNullable<paths['/api/v1/integraciones/iris/envios']['get']['parameters']['query']>
export type PaginaEnviosIris = paths['/api/v1/integraciones/iris/envios']['get']['responses'][200]['content']['application/json']

/**
 * Conector con Iris (A1 + A6, `contratos/iris.md`): configuración, enlace de conexión para pegar
 * en Iris, tokens `atk_` del usuario técnico Iris y los webhooks Argos → Iris. El navegador nunca
 * ve secretos: solo lo que la API muestra una sola vez.
 */
export function useIris() {
    const api = useApi()

    /** `GET /integraciones/iris` (`iris.ver`): secretos como `***`, `version: 0` si nunca se guardó. */
    function conector(): Promise<Resultado<ConectorIris>> {
        return resolver(api.GET('/api/v1/integraciones/iris'))
    }

    /**
     * `GET /integraciones/iris/estado` (`iris.abrir`): si «Ver en Iris» funciona, la versión de
     * Argos y el contrato Iris ↔ Argos que habla este Argos. Sin secretos.
     */
    function estado(): Promise<Resultado<EstadoConectorIrisPublico>> {
        return resolver(api.GET('/api/v1/integraciones/iris/estado'))
    }

    /** `PUT /integraciones/iris` (`iris.configurar`) con la `version` leída (409 si cambió). */
    function guardar(cambios: CambiosConectorIris): Promise<Resultado<ConectorIris>> {
        return resolver(api.PUT('/api/v1/integraciones/iris', { body: cambios }))
    }

    /** `POST /integraciones/iris/enlace` (`iris.configurar`): 15 min, un uso, se muestra una vez. */
    function generarEnlace(): Promise<Resultado<EnlaceConexionIris>> {
        return resolver(api.POST('/api/v1/integraciones/iris/enlace'))
    }

    /** `GET /integraciones/iris/tokens` (`iris.ver`): sin su valor, los más nuevos primero. */
    function tokens(): Promise<Resultado<TokenApi[]>> {
        return resolver(api.GET('/api/v1/integraciones/iris/tokens'))
    }

    /** `POST /integraciones/iris/tokens` (`iris.generar_token`): el `atk_` se muestra una sola vez. */
    function generarToken(datos: DatosTokenIris): Promise<Resultado<TokenIrisCreado>> {
        return resolver(api.POST('/api/v1/integraciones/iris/tokens', { body: datos }))
    }

    /** `POST /integraciones/iris/tokens/:id/revocar` (`iris.revocar_token`). */
    function revocarToken(id: number): Promise<Resultado<TokenApi>> {
        return resolver(api.POST('/api/v1/integraciones/iris/tokens/{id}/revocar', { params: { path: { id } } }))
    }

    /** `GET /integraciones/iris/envios` (`iris.ver`): webhooks a Iris, los más nuevos primero. */
    function envios(filtros: FiltrosEnviosIris = {}): Promise<Resultado<PaginaEnviosIris>> {
        return resolver(api.GET('/api/v1/integraciones/iris/envios', { params: { query: filtros } }))
    }

    /** `GET /integraciones/iris/envios/resumen` (`iris.ver`): destino, alcance, pendientes y fallidos. */
    function resumenEnvios(): Promise<Resultado<ResumenEnviosIris>> {
        return resolver(api.GET('/api/v1/integraciones/iris/envios/resumen'))
    }

    /**
     * `GET /integraciones/iris/autorizar/vista-previa?iris=` (`iris.configurar`): origen normalizado,
     * si es conocido y las empresas que verá Iris. Sin auditoría. 422 `iris_origen_invalido`.
     */
    function vistaPreviaAutorizacion(iris: string): Promise<Resultado<VistaPreviaAutorizacionIris>> {
        return resolver(api.GET('/api/v1/integraciones/iris/autorizar/vista-previa', { params: { query: { iris } } }))
    }

    /**
     * `POST /integraciones/iris/autorizar` (`iris.configurar`, auditada como `iris.autorizar`): crea
     * el código de conexión ligado al `code_challenge` y devuelve `redirigir_a` (todo en el fragmento).
     */
    function autorizar(datos: DatosAutorizarIris): Promise<Resultado<AutorizacionIris>> {
        return resolver(api.POST('/api/v1/integraciones/iris/autorizar', { body: datos }))
    }

    /**
     * `POST /integraciones/iris/abrir` (`iris.abrir`): URL de autologin a una orden, ticket o
     * prospecto de Iris (un uso, 60 s). 422 `iris_apagado`; 502 `iris_error`.
     */
    function abrir(tipo: 'ticket' | 'orden' | 'prospecto', idExterno: string): Promise<Resultado<Schema<'TicketIris'>>> {
        return resolver(api.POST('/api/v1/integraciones/iris/abrir', { body: { destino: { tipo, id_externo: idExterno } } }))
    }

    /**
     * `POST /integraciones/iris/abrir` (`iris.abrir`) con destino `plantilla_whatsapp` (contrato Iris
     * 0.16.1): URL de autologin a la ficha de la plantilla. `ruta` va tal cual la dio Iris en
     * `GET /integraciones/iris/plantillas-whatsapp`; nunca se arma aquí.
     */
    function abrirPlantillaWhatsapp(ruta: string): Promise<Resultado<Schema<'TicketIris'>>> {
        return resolver(api.POST('/api/v1/integraciones/iris/abrir', { body: { destino: { tipo: 'plantilla_whatsapp', ruta } } }))
    }

    return { conector, estado, guardar, generarEnlace, abrir, abrirPlantillaWhatsapp, tokens, generarToken, revocarToken, envios, resumenEnvios, vistaPreviaAutorizacion, autorizar }
}
