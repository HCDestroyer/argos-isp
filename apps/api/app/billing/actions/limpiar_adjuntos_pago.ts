import { DomainAction, type Transaccion } from '#shared/domain_action'
import { HORAS_ADJUNTO_HUERFANO, archivosPagos } from '#billing/pagos_comprobantes'

/**
 * `pagos.limpiar_adjuntos` (cron `billing.adjuntos`, diario): borra los adjuntos subidos con
 * `POST /pagos/adjuntos` que nadie ligó a un pago en `HORAS_ADJUNTO_HUERFANO` horas (se canceló el
 * cobro o se subió otro archivo). No es dato contable: la fila de `billing.pagos_adjuntos` se borra y
 * el archivo sale del almacenamiento después del COMMIT. Los ligados nunca se tocan (llave foránea de
 * `billing.pagos_comprobantes`). Todo lo pendiente hasta ahora, por lotes de 500; `FOR UPDATE SKIP
 * LOCKED` deja pasar al adjunto que un cobro está ligando en ese momento.
 */

export interface EntradaLimpiarAdjuntos {
    ahora?: Date
    limite?: number
}

export interface ResultadoLimpiarAdjuntos {
    borrados: number
}

export default class LimpiarAdjuntosPago extends DomainAction<
    EntradaLimpiarAdjuntos,
    ResultadoLimpiarAdjuntos
> {
    readonly nombre = 'pagos.limpiar_adjuntos'

    protected async handle(input: EntradaLimpiarAdjuntos, t: Transaccion): Promise<ResultadoLimpiarAdjuntos> {
        const corte = new Date((input.ahora ?? new Date()).getTime() - HORAS_ADJUNTO_HUERFANO * 3_600_000)
        const limite = input.limite ?? 500
        let borrados = 0
        for (;;) {
            const filas = (await t.trx
                .from('billing.pagos_adjuntos as a')
                .where('a.creado_en', '<', corte)
                .whereNotExists((q) =>
                    q.from('billing.pagos_comprobantes as c').whereRaw('c.adjunto_id = a.id'),
                )
                .orderBy('a.id', 'asc')
                .limit(limite)
                .forUpdate()
                .skipLocked()
                .select('a.id', 'a.ruta')) as Array<{ id: number; ruta: string }>
            if (filas.length === 0) break
            await t.trx
                .from('billing.pagos_adjuntos')
                .whereIn(
                    'id',
                    filas.map((f) => f.id),
                )
                .delete()
            for (const { ruta } of filas) t.alConfirmar(() => archivosPagos.borrar(ruta))
            borrados += filas.length
            if (filas.length < limite) break
        }
        t.anotarAuditoria({ borrados })
        return { borrados }
    }
}
