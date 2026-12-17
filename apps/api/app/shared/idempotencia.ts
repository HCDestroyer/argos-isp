import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { Conflicto } from '#shared/errores'

/**
 * Piezas de `Idempotency-Key` que comparten el middleware (`#middleware/idempotencia_middleware`)
 * y `DomainAction`: la reserva de la petición, los textos de los 409 y la marca de efecto que la
 * acción escribe en su propia transacción. Diseño en `app/middleware/README.md`.
 */

/** Reserva vigente de la petición: la lleva `contextoAccion()` a las acciones de dominio. */
export interface ReservaIdempotencia {
    id: number
    /** ficha (fencing token): cambia si otra instancia retoma la reserva */
    token: string
}

export type TextosIdempotencia = 'general' | 'cobro'

/**
 * Textos de los 409 en llano (pedido de A4). El `type` es fijo; el panel decide por él, nunca por
 * el texto. `cobro` lo declara `POST /pagos` (`textosIdempotencia` de la ruta).
 */
export const TEXTOS_IDEMPOTENCIA: Record<
    TextosIdempotencia,
    Record<'enCurso' | 'sinRespuesta', { titulo: string; detalle: string }>
> = {
    general: {
        enCurso: {
            titulo: 'Esta operación todavía se está registrando',
            detalle:
                'Esta operación todavía se está registrando. Espera unos segundos y revisa si ya quedó antes de reintentar.',
        },
        sinRespuesta: {
            titulo: 'Revisa antes de reintentar',
            detalle:
                'Esta operación pudo haberse registrado, pero no tenemos su respuesta. Revisa si ya quedó antes de hacerla de nuevo.',
        },
    },
    cobro: {
        enCurso: {
            titulo: 'Este cobro todavía se está registrando',
            detalle:
                'Este cobro todavía se está registrando. Espera unos segundos y revisa los pagos del cliente antes de reintentar.',
        },
        sinRespuesta: {
            titulo: 'Revisa los pagos del cliente antes de reintentar',
            detalle:
                'Este cobro pudo haberse registrado, pero no tenemos su respuesta. Revisa los pagos del cliente antes de cobrar de nuevo; si no aparece, vuelve a cobrar.',
        },
    },
}

/**
 * Marca el efecto de la acción de dominio en su reserva, dentro de la transacción de la acción
 * (`DomainAction`): el mismo COMMIT que el pago confirma la marca. Si otra petición retomó la
 * reserva (la ficha cambió), lanza 409 y la acción se revierte entera: nunca dos efectos con la
 * misma clave. Si la fila ya no existe (la petición terminó con error y la liberó, y algo corre
 * después con su contexto) no hay nada que proteger.
 */
export async function confirmarEfectoIdempotencia(
    trx: TransactionClientContract,
    reserva: ReservaIdempotencia,
): Promise<void> {
    const marcadas = (await trx
        .knexQuery()
        .table('core.idempotency_keys')
        .where('id', reserva.id)
        .where('token', reserva.token)
        .update({
            efecto_confirmado_en: trx.knexRawQuery('coalesce(efecto_confirmado_en, now())'),
        })) as number
    if (marcadas > 0) return
    const existe = await trx.from('core.idempotency_keys').where('id', reserva.id).select('id').first()
    if (existe) {
        throw new Conflicto(
            TEXTOS_IDEMPOTENCIA.general.enCurso.detalle,
            'idempotencia_retomada',
            'Otra petición con la misma Idempotency-Key tomó este registro',
        )
    }
}
