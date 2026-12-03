import type { Schema, paths } from '@argosisp/contracts'

export type ConfiguracionSmartOlt = Schema<'ConfiguracionSmartOlt'>
export type ElementoSmartOlt = Schema<'ElementoConfiguracionSmartOlt'>
export type ResumenCategoriaSmartOlt = Schema<'ResumenCategoriaSmartOlt'>
export type SimulacionTraida = Schema<'SimulacionTraidaSmartOlt'>
export type TraidaSmartOlt = Schema<'TraidaSmartOlt'>
export type ResumenTraida = Schema<'ResumenTraidaSmartOlt'>
export type DeshacerTraida = Schema<'DeshacerTraidaSmartOlt'>
export type BorradorSmartOlt = Schema<'BorradorSmartOlt'>
export type OmitidoSmartOlt = Schema<'OmitidoSmartOlt'>
export type CuerpoTraer = paths['/api/v1/integraciones/smartolt/instancias/{id}/traer']['post']['requestBody']['content']['application/json']
export type ElementoTraer = CuerpoTraer['elementos'][number]
export type CuerpoBorrador = paths['/api/v1/integraciones/smartolt/instancias/{id}/borrador']['put']['requestBody']['content']['application/json']
export type CambioReintento = NonNullable<paths['/api/v1/integraciones/smartolt/traidas/{id}/reintentar']['post']['requestBody']>['content']['application/json']['cambios']
export type CuerpoReintento = NonNullable<paths['/api/v1/integraciones/smartolt/traidas/{id}/reintentar']['post']['requestBody']>['content']['application/json']
export type ReintentoAceptado = paths['/api/v1/integraciones/smartolt/traidas/{id}/reintentar']['post']['responses']['202']['content']['application/json']

/**
 * «Traer configuración de SmartOLT» (v2 aprobada por el PM el 1 dic 2026): lectura comparada,
 * simular, traer (202 + seguimiento), reintentar, historial, deshacer (con simulación), borrador
 * compartido con `version` y «Omitir siempre». Todo con el permiso `smartolt.traer_configuracion`,
 * salvo deshacer (`smartolt.deshacer_traida`). La lectura llama a SmartOLT (3 + 3 por OLT): solo a
 * pedido, nunca en un sondeo.
 */
export function useSmartoltTraida() {
    const api = useApi()

    /** `GET …/configuracion`: lee SmartOLT y compara; 403, 429 (`retry_after`) y 502 sin datos a medias. */
    function leer(instanciaId: number): Promise<Resultado<ConfiguracionSmartOlt>> {
        return resolver(api.GET('/api/v1/integraciones/smartolt/instancias/{id}/configuracion', { params: { path: { id: instanciaId } } }))
    }

    /** `POST …/traer/simular`: mismo cuerpo que traer, no guarda nada. */
    function simular(instanciaId: number, cuerpo: CuerpoTraer): Promise<Resultado<SimulacionTraida>> {
        return resolver(api.POST('/api/v1/integraciones/smartolt/instancias/{id}/traer/simular', { params: { path: { id: instanciaId } }, body: cuerpo }))
    }

    /** `POST …/traer` (`Idempotency-Key`): 202 `{ traida_id }`; 409 `smartolt_cambio` o `traida_en_curso`. */
    function traer(instanciaId: number, cuerpo: CuerpoTraer, clave: string): Promise<Resultado<Schema<'TraidaSmartOltAceptada'>>> {
        return resolver(api.POST('/api/v1/integraciones/smartolt/instancias/{id}/traer', {
            params: { path: { id: instanciaId }, header: { 'Idempotency-Key': clave } },
            body: cuerpo,
        }))
    }

    /** `GET /integraciones/smartolt/traidas/:id`: hecho, fallido (con causa) y omitido. */
    function verTraida(traidaId: number): Promise<Resultado<TraidaSmartOlt>> {
        return resolver(api.GET('/api/v1/integraciones/smartolt/traidas/{id}', { params: { path: { id: traidaId } } }))
    }

    /**
     * `POST …/reintentar` (202): lo fallido vuelve a la cola. Sin `elementos`, todo («Reintentar lo que
     * falló»); con `elementos`, solo esos (el «Reintentar» de una fila). `cambios[]` le pone otro nombre.
     */
    function reintentar(traidaId: number, opciones: { elementos?: number[], cambios?: CambioReintento }, clave: string): Promise<Resultado<ReintentoAceptado>> {
        const body: CuerpoReintento = {}
        if (opciones.elementos?.length) {
            body.elementos = opciones.elementos
        }
        if (opciones.cambios?.length) {
            body.cambios = opciones.cambios
        }
        return resolver(api.POST('/api/v1/integraciones/smartolt/traidas/{id}/reintentar', {
            params: { path: { id: traidaId }, header: { 'Idempotency-Key': clave } },
            body,
        }))
    }

    /** `GET …/instancias/:id/traidas`: historial; solo la última se puede deshacer y dice por qué no. */
    async function listarTraidas(instanciaId: number): Promise<Resultado<ResumenTraida[]>> {
        const r = await resolver(api.GET('/api/v1/integraciones/smartolt/instancias/{id}/traidas', { params: { path: { id: instanciaId }, query: { limit: 20 } } }))
        return r.ok ? { ok: true, data: r.data.data } : r
    }

    /** `POST …/deshacer/simular`: qué se desharía y qué se queda (con su motivo). */
    function simularDeshacer(traidaId: number): Promise<Resultado<DeshacerTraida>> {
        return resolver(api.POST('/api/v1/integraciones/smartolt/traidas/{id}/deshacer/simular', { params: { path: { id: traidaId } } }))
    }

    /** `POST …/deshacer` (`smartolt.deshacer_traida`, `Idempotency-Key`). */
    function deshacer(traidaId: number, clave: string): Promise<Resultado<DeshacerTraida>> {
        return resolver(api.POST('/api/v1/integraciones/smartolt/traidas/{id}/deshacer', {
            params: { path: { id: traidaId }, header: { 'Idempotency-Key': clave } },
        }))
    }

    /** `GET …/borrador`: la traída a medias de la cuenta, o `null` si no hay (404). */
    async function verBorrador(instanciaId: number): Promise<Resultado<BorradorSmartOlt | null>> {
        const r = await resolver(api.GET('/api/v1/integraciones/smartolt/instancias/{id}/borrador', { params: { path: { id: instanciaId } } }))
        if (!r.ok && r.problema.status === 404) {
            return { ok: true, data: null }
        }
        return r
    }

    /** `PUT …/borrador` («Guardar y salir»): `version` 0 la primera vez; 409 si otra persona la guardó. */
    function guardarBorrador(instanciaId: number, cuerpo: CuerpoBorrador): Promise<Resultado<BorradorSmartOlt>> {
        return resolver(api.PUT('/api/v1/integraciones/smartolt/instancias/{id}/borrador', { params: { path: { id: instanciaId } }, body: cuerpo }))
    }

    /** `DELETE …/borrador`: descartar la traída a medias. */
    function descartarBorrador(instanciaId: number): Promise<Resultado<null>> {
        return resolverSinCuerpo(api.DELETE('/api/v1/integraciones/smartolt/instancias/{id}/borrador', { params: { path: { id: instanciaId } } }))
    }

    function listarOmitidos(instanciaId: number): Promise<Resultado<OmitidoSmartOlt[]>> {
        return resolver(api.GET('/api/v1/integraciones/smartolt/instancias/{id}/omitidos', { params: { path: { id: instanciaId } } }))
    }

    /** «Omitir siempre» (idempotente): no se vuelve a sugerir. */
    function omitirSiempre(instanciaId: number, tipo: OmitidoSmartOlt['tipo'], smartoltId: string, nombre: string | null): Promise<Resultado<{ creado: boolean }>> {
        return resolver(api.POST('/api/v1/integraciones/smartolt/instancias/{id}/omitidos', {
            params: { path: { id: instanciaId } },
            body: { tipo, smartolt_id: smartoltId, nombre },
        }))
    }

    /** «Volver a sugerir». */
    function volverASugerir(instanciaId: number, tipo: OmitidoSmartOlt['tipo'], smartoltId: string): Promise<Resultado<{ quitado: boolean }>> {
        return resolver(api.DELETE('/api/v1/integraciones/smartolt/instancias/{id}/omitidos', {
            params: { path: { id: instanciaId }, query: { tipo, smartolt_id: smartoltId } },
        }))
    }

    return {
        leer,
        simular,
        traer,
        verTraida,
        reintentar,
        listarTraidas,
        simularDeshacer,
        deshacer,
        verBorrador,
        guardarBorrador,
        descartarBorrador,
        listarOmitidos,
        omitirSiempre,
        volverASugerir,
    }
}
