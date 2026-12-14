import type { Schema, paths } from '@argosisp/contracts'

export type Cuenta = Schema<'Cuenta'>
export type Asiento = Schema<'Asiento'>
export type MovimientoAsiento = Schema<'Movimiento'>
export type Mayor = Schema<'Mayor'>
export type LineaMayor = Schema<'LineaMayor'>
export type OrigenAsiento = Asiento['origen_tipo']
export type FiltrosDiario = Omit<NonNullable<paths['/api/v1/libro/diario']['get']['parameters']['query']>, 'cursor'>
export type FiltrosMayor = Omit<paths['/api/v1/libro/mayor']['get']['parameters']['query'], 'cursor'>
export type CierrePeriodo = Schema<'CierrePeriodo'>
export type BancoLibro = Schema<'BancoLibro'>
export type BalanceSaldos = Schema<'BalanceSaldos'>
export type EstadoResultados = Schema<'EstadoResultados'>
export type IntegridadLibro = Schema<'IntegridadLibro'>
export type Diario = Schema<'Diario'>
export type BorradorAsiento = Schema<'BorradorAsiento'>
export type AsientoManual = Schema<'AsientoManual'>
export type DatosAsientoManual = paths['/api/v1/libro/asientos']['post']['requestBody']['content']['application/json']
export type EstadoBorrador = BorradorAsiento['estado']
export type BalanceComprobacion = Schema<'BalanceComprobacion'>
export type DatosCrearCuenta = paths['/api/v1/libro/cuentas']['post']['requestBody']['content']['application/json']
export type CategoriaFiscalCuenta = NonNullable<DatosCrearCuenta['categoria_fiscal']>
export type FiltrosIntegridad = Omit<NonNullable<paths['/api/v1/libro/integridad']['get']['parameters']['query']>, 'empresas'>

/** Libro contable: plan de cuentas, diario, mayor y cierre mensual. */
export function useLibro() {
    const api = useApi()

    function cuentas(): Promise<Resultado<Cuenta[]>> {
        return resolver(api.GET('/api/v1/libro/cuentas'))
    }

    function diario(filtros: FiltrosDiario = {}, cursor?: string): Promise<Resultado<Pagina<Asiento>>> {
        const query: FiltrosDiario & { cursor?: string } = { limit: 50, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/libro/diario', { params: { query } }))
    }

    function mayor(filtros: FiltrosMayor, cursor?: string): Promise<Resultado<Mayor>> {
        const query: FiltrosMayor & { cursor?: string } = { limit: 100, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/libro/mayor', { params: { query } }))
    }

    /**
     * Asientos de un origen (`factura 12`, `pago 30`), reversos incluidos. El diario no filtra
     * por `origen_id` (pedido a A3), así que se pide ese tipo de origen entre `desde` y `hasta`
     * y se filtra por id.
     */
    async function asientosDe(origen: OrigenAsiento, origenId: number, desde: string, hasta?: string): Promise<Resultado<Asiento[]>> {
        const encontrados: Asiento[] = []
        let cursor: string | undefined
        // Un día de facturación masiva puede tener cientos de asientos: hasta 5 páginas de 200.
        for (let pagina = 0; pagina < 5; pagina++) {
            const filtros: FiltrosDiario = { origen_tipo: origen, desde, limit: 200 }
            if (hasta) {
                filtros.hasta = hasta
            }
            const resultado = await diario(filtros, cursor)
            if (!resultado.ok) {
                return resultado
            }
            encontrados.push(...resultado.data.data.filter(a => a.origen_id === origenId))
            if (!resultado.data.nextCursor) {
                break
            }
            cursor = resultado.data.nextCursor
        }
        return { ok: true, data: encontrados.sort((a, b) => a.id - b.id) }
    }

    /** `GET /libro/periodos`: meses cerrados y reabiertos, el más reciente primero. */
    function periodos(cursor?: string): Promise<Resultado<Pagina<CierrePeriodo>>> {
        const query: { limit: number, cursor?: string } = { limit: 24 }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/libro/periodos', { params: { query } }))
    }

    /**
     * `POST /libro/periodos/cerrar` (`libro.cerrar_periodo`): ningún asiento podrá tener fecha en
     * ese mes. 422 `periodo_en_curso` para el mes actual; 409 `periodo_cerrado`.
     */
    function cerrarPeriodo(periodo: string, claveIdempotencia: string): Promise<Resultado<CierrePeriodo>> {
        return resolver(api.POST('/api/v1/libro/periodos/cerrar', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: anioMes(periodo),
        }))
    }

    /** `POST /libro/periodos/reabrir` (`libro.reabrir_periodo`) con motivo; 409 `periodo_abierto`. */
    function reabrirPeriodo(periodo: string, motivo: string, claveIdempotencia: string): Promise<Resultado<CierrePeriodo>> {
        return resolver(api.POST('/api/v1/libro/periodos/reabrir', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: { ...anioMes(periodo), motivo },
        }))
    }

    /**
     * `GET /libro/bancos` (`egresos.ver`): cuentas bancarias contables de `ledger.bancos`; su `id`
     * es el `banco_id` de un egreso con método `banco`. El número viene enmascarado.
     */
    /** Balance de saldos al `hasta` (por defecto hoy), por empresa y total del grupo (A3). */
    function balance(hasta?: string): Promise<Resultado<BalanceSaldos>> {
        return resolver(api.GET('/api/v1/libro/balance', { params: { query: hasta ? { hasta } : {} } }))
    }

    /**
     * Estado de resultados del rango (por defecto el mes de `hasta`), por empresa y total (A3). Con
     * `agrupar: 'mes'` trae además `meses` (sin `desde`, los 12 meses hasta `hasta`; A3 #413).
     */
    function estadoResultados(desde?: string, hasta?: string, agrupar?: 'mes'): Promise<Resultado<EstadoResultados>> {
        return resolver(api.GET('/api/v1/libro/estado-resultados', {
            params: { query: { ...(desde ? { desde } : {}), ...(hasta ? { hasta } : {}), ...(agrupar ? { agrupar } : {}) } },
        }))
    }

    function bancos(): Promise<Resultado<BancoLibro[]>> {
        return resolver(api.GET('/api/v1/libro/bancos'))
    }

    function asiento(id: number): Promise<Resultado<Asiento>> {
        return resolver(api.GET('/api/v1/libro/asientos/{id}', { params: { path: { id } } }))
    }

    /**
     * `POST /libro/asientos/:id/revertir` (`libro.revertir_asiento`): asiento espejo con motivo, con
     * fecha de hoy. Solo asientos sin documento (`Asiento.revertible`); los de factura, pago, egreso…
     * se corrigen anulando el documento (422 `reverso_por_documento`).
     */
    function revertir(id: number, motivo: string, claveIdempotencia: string): Promise<Resultado<Asiento>> {
        return resolver(api.POST('/api/v1/libro/asientos/{id}/revertir', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: { motivo },
        }))
    }

    /**
     * `GET /libro/integridad` (`libro.ver`): recalcula la cadena de hash de cada empresa (una
     * sección por empresa; consolidable). `desde`/`hasta` y `desde_sello`/`hasta_sello` limitan
     * qué asientos se recalculan; el encadenamiento se revisa siempre completo. Es una lectura.
     */
    function integridad(filtros: FiltrosIntegridad = {}): Promise<Resultado<IntegridadLibro[]>> {
        return resolver(api.GET('/api/v1/libro/integridad', { params: { query: filtros } })).then(r => (r.ok ? { ok: true, data: r.data.data } : r))
    }

    /** `GET /libro/diarios` (`libro.ver`, consolidable): diarios con su numeración por año. */
    function diarios(): Promise<Resultado<Diario[]>> {
        return resolver(api.GET('/api/v1/libro/diarios'))
    }

    /** `GET /libro/diarios/:id` (`libro.ver`): un diario con `secuencias[] { anio, ultimo }`. */
    function verDiario(id: number): Promise<Resultado<Diario>> {
        return resolver(api.GET('/api/v1/libro/diarios/{id}', { params: { path: { id } } }))
    }

    /**
     * `POST /libro/asientos` (`libro.registrar_asiento`, decisión 10 del PM): asiento manual de
     * ajuste con `Idempotency-Key`. Responde `registrado` (ya en el libro) o `pendiente_aprobacion`
     * (borrador, cuando la empresa pide que otra persona apruebe).
     */
    function registrarAsiento(datos: DatosAsientoManual, claveIdempotencia: string): Promise<Resultado<AsientoManual>> {
        return resolver(api.POST('/api/v1/libro/asientos', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `GET /libro/borradores` (`libro.ver`): los asientos por aprobar de la empresa; sin `estado`, todos. */
    function borradores(estado?: EstadoBorrador, cursor?: string): Promise<Resultado<Pagina<BorradorAsiento>>> {
        const query: { limit: number, estado?: EstadoBorrador, cursor?: string } = { limit: 25 }
        if (estado) {
            query.estado = estado
        }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/libro/borradores', { params: { query } }))
    }

    /** `POST /libro/borradores/:id/aprobar` (`libro.aprobar_asiento`): 403 `autoaprobacion`, 409 `borrador_decidido`. */
    function aprobarBorrador(id: number, claveIdempotencia: string): Promise<Resultado<BorradorAsiento>> {
        return resolver(api.POST('/api/v1/libro/borradores/{id}/aprobar', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
        }))
    }

    /** `POST /libro/borradores/:id/rechazar` (`libro.rechazar_asiento`) con motivo de 3 a 500 caracteres. */
    function rechazarBorrador(id: number, motivo: string, claveIdempotencia: string): Promise<Resultado<BorradorAsiento>> {
        return resolver(api.POST('/api/v1/libro/borradores/{id}/rechazar', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: { motivo },
        }))
    }

    /**
     * `POST /libro/cuentas` (`libro.crear_cuenta`): subcuenta de gasto o ingreso de la empresa, con el
     * siguiente código libre del grupo. 422 `padre_no_admite_subcuentas`, `sin_numeros_libres`; 409
     * `cuenta_duplicada`.
     */
    function crearCuenta(datos: DatosCrearCuenta, claveIdempotencia: string): Promise<Resultado<Cuenta>> {
        return resolver(api.POST('/api/v1/libro/cuentas', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `POST /libro/cuentas/:id/desactivar` (`libro.desactivar_cuenta`). 409 `cuenta_con_saldo`, `conflicto_version`. */
    function desactivarCuenta(id: number, datos: { version: number, motivo?: string | null }, claveIdempotencia: string): Promise<Resultado<Cuenta>> {
        return resolver(api.POST('/api/v1/libro/cuentas/{id}/desactivar', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `POST /libro/cuentas/:id/reactivar` (`libro.reactivar_cuenta`). 409 `conflicto_version`. */
    function reactivarCuenta(id: number, datos: { version: number, motivo?: string | null }, claveIdempotencia: string): Promise<Resultado<Cuenta>> {
        return resolver(api.POST('/api/v1/libro/cuentas/{id}/reactivar', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `GET /libro/comprobacion` (`libro.ver`): saldos por cuenta entre dos fechas (el «saldo del año»). */
    function comprobacion(desde: string, hasta: string): Promise<Resultado<BalanceComprobacion>> {
        return resolver(api.GET('/api/v1/libro/comprobacion', { params: { query: { desde, hasta, sin_cierre_anual: true } } }))
    }

    return { crearCuenta, desactivarCuenta, reactivarCuenta, comprobacion, registrarAsiento, borradores, aprobarBorrador, rechazarBorrador, integridad, diarios, verDiario, cuentas, diario, mayor, asientosDe, periodos, cerrarPeriodo, reabrirPeriodo, bancos, asiento, revertir, balance, estadoResultados }
}
