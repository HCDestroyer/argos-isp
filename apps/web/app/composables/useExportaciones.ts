import type { Schema } from '@argosisp/contracts'

export type Exportacion = Schema<'Exportacion'>
export type ExportacionesPagina = Schema<'ExportacionesPagina'>

/**
 * Exportación portable de la empresa activa (A6, fase X de `contratos/respaldos-y-migracion.md`
 * §5.2; `apps/api/start/routes/exportaciones.ts`). Todo con `exportar.datos` y por la empresa activa
 * (`X-Empresa-Id`, que pone `plugins/empresa.ts`); sin empresa activa la API responde 422
 * `empresa_requerida`.
 */
export function useExportaciones() {
    const api = useApi()

    /** `GET /exportaciones`: de la más nueva a la más vieja. */
    function listar(cursor?: string): Promise<Resultado<ExportacionesPagina>> {
        const query: { limit: number, cursor?: string } = { limit: 20 }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/exportaciones', { params: { query } }))
    }

    /** `POST /exportaciones`: 202 `en_cola`; 409 `exportacion_en_curso` si ya hay una de la empresa. */
    function solicitar(claveIdempotencia: string): Promise<Resultado<Exportacion>> {
        return resolver(api.POST('/api/v1/exportaciones', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: { formato: 'csv' },
        }))
    }

    /** `GET /exportaciones/:id`: para seguir una pedida. */
    function ver(id: number): Promise<Resultado<Exportacion>> {
        return resolver(api.GET('/api/v1/exportaciones/{id}', { params: { path: { id } } }))
    }

    /**
     * `GET /exportaciones/:id/descarga`: el .zip con la sesión y la cabecera de la empresa activa
     * (un enlace directo no la lleva). 409 `exportacion_no_disponible` si no está lista.
     */
    async function descargar(id: number): Promise<Resultado<Blob>> {
        const r = await resolver(api.GET('/api/v1/exportaciones/{id}/descarga', { params: { path: { id } }, parseAs: 'blob' }))
        if (!r.ok) {
            return r
        }
        const datos: unknown = r.data
        return esBlob(datos) ? { ok: true, data: datos } : { ok: false, problema: { type: 'about:blank', title: 'La exportación no llegó como archivo', status: 500 } }
    }

    return { listar, solicitar, ver, descargar }
}
