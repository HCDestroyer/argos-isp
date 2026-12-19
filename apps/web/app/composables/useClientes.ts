import type { Schema, paths } from '@argosisp/contracts'

export type Cliente = Schema<'Cliente'>
export type EstadoCuenta = Schema<'EstadoCuenta'>
export type DependientePago = Schema<'DependientePago'>
export type FiltrosClientes = Omit<NonNullable<paths['/api/v1/clientes']['get']['parameters']['query']>, 'cursor'>
export type DatosCliente = paths['/api/v1/clientes']['post']['requestBody']['content']['application/json']
export type CambiosCliente = paths['/api/v1/clientes/{id}']['put']['requestBody']['content']['application/json']
export type DatosVerificarNit = paths['/api/v1/clientes/{id}/verificar-nit']['post']['requestBody']['content']['application/json']
export type NitVerificado = Schema<'NitVerificado'>
export type PaginaClientes = Schema<'PaginaClientes'>
export type CoincidenciaCliente = Schema<'CoincidenciaCliente'>
export type FacturaExactaCliente = Schema<'FacturaExactaCliente'>
type ConsultaExportar = NonNullable<paths['/api/v1/clientes/exportar']['get']['parameters']['query']>
export type FormatoExportarClientes = NonNullable<ConsultaExportar['formato']>
export type ColumnaExportarClientes = NonNullable<ConsultaExportar['columnas']>[number]

/** Tamaño de página de la lista de clientes. */
export const LIMITE_CLIENTES = 20

/** Clientes: búsqueda, ficha, alta, edición y estado de cuenta. */
export function useClientes() {
    const api = useApi()

    function listar(filtros: FiltrosClientes = {}, cursor?: string): Promise<Resultado<PaginaClientes>> {
        const query: FiltrosClientes & { cursor?: string } = { limit: LIMITE_CLIENTES, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        if (!query.q) {
            delete query.q
        }
        return resolver(api.GET('/api/v1/clientes', { params: { query } }))
    }

    /**
     * `GET /clientes/contar` (búsqueda avanzada): cuántos clientes cumplen los filtros sin traer
     * filas («Ver 37 clientes»). Saldo y días de deuda piden `clientes.estado_cuenta` (403 sin él).
     */
    async function contar(filtros: FiltrosClientes = {}): Promise<Resultado<number>> {
        const query: FiltrosClientes = { ...filtros }
        delete query.limit
        const resultado = await resolver(api.GET('/api/v1/clientes/contar', { params: { query } }))
        return resultado.ok ? { ok: true, data: resultado.data.total } : resultado
    }

    /**
     * `GET /clientes/exportar` (`clientes.exportar`): el archivo con los mismos filtros de la lista.
     * Más de 20,000 filas responde 422 `exportacion_muy_grande` (afinar los criterios).
     */
    function exportar(filtros: FiltrosClientes, formato: FormatoExportarClientes, columnas: ColumnaExportarClientes[]): Promise<Resultado<Blob>> {
        const query: ConsultaExportar = { ...filtros, formato, columnas }
        delete (query as FiltrosClientes).limit
        return resolver(api.GET('/api/v1/clientes/exportar', { params: { query }, parseAs: 'blob' }))
    }

    function ver(id: number): Promise<Resultado<Cliente>> {
        return resolver(api.GET('/api/v1/clientes/{id}', { params: { path: { id } } }))
    }

    /** `POST /clientes` con `Idempotency-Key`: reintentar con la misma clave no duplica el cliente. */
    function crear(datos: DatosCliente, claveIdempotencia: string): Promise<Resultado<Cliente>> {
        return resolver(api.POST('/api/v1/clientes', {
            body: datos,
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
        }))
    }

    /** `PUT /clientes/:id` con la `version` leída; si alguien más editó, la API responde 409. */
    function editar(id: number, cambios: CambiosCliente): Promise<Resultado<Cliente>> {
        return resolver(api.PUT('/api/v1/clientes/{id}', { params: { path: { id } }, body: cambios }))
    }

    function estadoCuenta(id: number): Promise<Resultado<EstadoCuenta>> {
        return resolver(api.GET('/api/v1/clientes/{id}/estado-cuenta', { params: { path: { id } } }))
    }

    /** `GET /clientes/:id/dependientes`: clientes de los que este es responsable de pago (cursor). */
    function dependientes(id: number, cursor?: string): Promise<Resultado<Pagina<DependientePago>>> {
        const query: { limit: number, cursor?: string } = { limit: 200 }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/clientes/{id}/dependientes', { params: { path: { id }, query } }))
    }

    /**
     * `POST /clientes/:id/responsable-pago` (`clientes.asignar_responsable_pago`). 422 en
     * `responsable_id` si es él mismo, no existe o se formaría un ciclo o un segundo nivel.
     */
    function asignarResponsable(id: number, responsableId: number, motivo: string | null, claveIdempotencia: string): Promise<Resultado<Cliente>> {
        return resolver(api.POST('/api/v1/clientes/{id}/responsable-pago', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: motivo ? { responsable_id: responsableId, motivo } : { responsable_id: responsableId },
        }))
    }

    /** `POST /clientes/:id/quitar-responsable-pago` (`clientes.quitar_responsable_pago`). */
    function quitarResponsable(id: number, motivo: string | null, claveIdempotencia: string): Promise<Resultado<Cliente>> {
        return resolver(api.POST('/api/v1/clientes/{id}/quitar-responsable-pago', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: motivo ? { motivo } : {},
        }))
    }

    /**
     * `POST /clientes/:id/vincular-telegram` (`clientes.vincular_telegram`): el chat id que el cliente
     * obtiene al escribirle al bot; 422 si no es un número entero.
     */
    function vincularTelegram(id: number, chatId: string, claveIdempotencia: string): Promise<Resultado<Cliente>> {
        return resolver(api.POST('/api/v1/clientes/{id}/vincular-telegram', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: { chat_id: chatId },
        }))
    }

    /** `POST /clientes/:id/desvincular-telegram` (`clientes.desvincular_telegram`). */
    function desvincularTelegram(id: number, claveIdempotencia: string): Promise<Resultado<Cliente>> {
        return resolver(api.POST('/api/v1/clientes/{id}/desvincular-telegram', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
        }))
    }

    /**
     * `POST /clientes/:id/verificar-nit` (`clientes.verificar_nit`, Iris 0.14.1): una persona del
     * panel confirma el NIT con el documento o la consulta SAT. 409 si el cliente cambió (`version`);
     * 422 `nit_no_verificable` sin un NIT válido. La marca se borra sola al cambiar el NIT.
     */
    function verificarNit(id: number, datos: DatosVerificarNit): Promise<Resultado<NitVerificado>> {
        return resolver(api.POST('/api/v1/clientes/{id}/verificar-nit', { params: { path: { id } }, body: datos }))
    }

    return { listar, contar, exportar, ver, crear, editar, verificarNit, estadoCuenta, dependientes, asignarResponsable, quitarResponsable, vincularTelegram, desvincularTelegram }
}
