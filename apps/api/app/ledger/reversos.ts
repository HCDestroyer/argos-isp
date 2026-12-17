/**
 * Qué asientos se revierten directo (`POST /libro/asientos/:id/revertir`) y cuáles solo por la
 * anulación de su documento.
 *
 * Un asiento que nace de un documento de facturación (factura, mora, pago, nota de crédito, saldo
 * inicial) o de un egreso tiene, además del libro, una fila de negocio (saldo de la factura,
 * aplicaciones del pago, anulación del egreso…). Revertir solo el asiento dejaría el libro y el
 * documento en desacuerdo, así que esos se corrigen con la acción del documento, que revierte el
 * asiento por dentro (`RevertirAsiento` con `por_anulacion: true`).
 *
 * Directo se revierten los asientos sin documento: cierres de caja (contado mal digitado) y
 * ajustes manuales (`ajuste` sin `origen_id`).
 */

export interface BloqueoReverso {
    /** código del problema (422) */
    codigo: 'reverso_por_documento'
    /** acción que corrige el documento */
    accion: string
    mensaje: string
}

const POR_DOCUMENTO: Record<string, { accion: string; documento: string }> = {
    factura: { accion: 'facturas.anular', documento: 'la factura (POST /facturas/:id/anular)' },
    mora: { accion: 'facturas.anular', documento: 'la factura de mora (POST /facturas/:id/anular)' },
    pago: { accion: 'pagos.anular', documento: 'el pago (POST /pagos/:id/anular)' },
    nota_credito: {
        accion: 'facturas.nota_credito',
        documento: 'la nota de crédito (emitiendo un cargo o anulando la factura)',
    },
    egreso: { accion: 'egresos.anular', documento: 'el egreso (POST /egresos/:id/anular)' },
    reclasificacion: {
        accion: 'facturas.anular',
        documento: 'la factura certificada (POST /facturas/:id/anular: anula su DTE)',
    },
    // fase 4 (§10.3, §10.9): el documento (liquidación, depósito, traslado, línea del extracto, provisión,
    // castigo) es de solo inserción y el libro lo refleja; revertir solo el asiento los desacuerda
    liquidacion_cobro: {
        accion: 'cobros.liquidar',
        documento: 'la liquidación con un asiento de ajuste que la explique (las liquidaciones no se anulan)',
    },
    // B1 (§5.7): la recepción de una entrega es de solo inserción; su diferencia es de quien entregó
    entrega_caja: {
        accion: 'cajas.recibir_entrega',
        documento: 'la entrega con un asiento de ajuste (una entrega recibida no se anula)',
    },
    // apertura de caja (16 dic): el turno es de solo inserción y guarda su diferencia de apertura
    apertura_caja: {
        accion: 'cajas.abrir',
        documento: 'la apertura con un asiento de ajuste (el turno no se edita)',
    },
    // B9 (§5.7): la reposición sella sus gastos y el conteo es la diferencia del encargado; los dos
    // son de solo inserción
    reposicion_caja: {
        accion: 'caja_chica.reponer',
        documento: 'la reposición con un asiento de ajuste (una reposición no se anula: sella sus gastos)',
    },
    conteo_caja: {
        accion: 'caja_chica.contar',
        documento: 'el conteo con otro conteo o un asiento de ajuste (un conteo no se anula)',
    },
    // B11: la reclasificación de una factura cobrada en caja sin factura se revierte al anular el pago
    recibo_interno: { accion: 'pagos.anular', documento: 'el pago (POST /pagos/:id/anular)' },
    // B5: un depósito que el banco aún no muestra se anula; uno ya acreditado, después de anular su
    // conciliación (o con un asiento de ajuste si salió de un turno ya cerrado)
    deposito: {
        accion: 'cajas.anular_deposito',
        documento:
            'el depósito (POST /depositos/:id/anular); si salió de un turno ya cerrado, con un asiento de ajuste',
    },
    devolucion_saldo: {
        accion: 'pagos.anular_devolucion',
        documento: 'la devolución de saldo a favor (POST /devoluciones-saldo/:id/anular)',
    },
    traslado: { accion: 'bancos.trasladar', documento: 'el traslado con otro traslado en sentido contrario' },
    banco: {
        accion: 'bancos.conciliar',
        documento: 'la conciliación (POST /bancos/conciliaciones/:id/anular) y registra la línea otra vez',
    },
    provision: { accion: 'cartera.provisionar', documento: 'la estimación con un asiento de ajuste' },
    castigo: { accion: 'cartera.castigar', documento: 'el castigo con un asiento de ajuste' },
    // fase 5 (§3.4, §10.10): compras, pagos a proveedores, activos y diferidos
    compra: { accion: 'compras.anular', documento: 'la compra (POST /compras/:id/anular)' },
    pago_proveedor: {
        accion: 'compras.pagar',
        documento: 'el pago al proveedor (POST /pagos-proveedores/:id/anular)',
    },
    // B8: el anticipo y su aplicación se anulan con su documento
    anticipo_proveedor: {
        accion: 'compras.anular_anticipo',
        documento: 'el anticipo (POST /anticipos-proveedores/:id/anular)',
    },
    aplicacion_anticipo: {
        accion: 'compras.anular_aplicacion_anticipo',
        documento: 'la aplicación del anticipo (POST /anticipos-proveedores/aplicaciones/:id/anular)',
    },
    // B10: la constancia recibida se revierte al anular su pago
    constancia_recibida: { accion: 'pagos.anular', documento: 'el pago (POST /pagos/:id/anular)' },
    depreciacion: {
        accion: 'activos.dar_de_baja',
        documento: 'la cuota con un asiento de ajuste (las cuotas de depreciación no se anulan)',
    },
    baja_activo: { accion: 'activos.dar_de_baja', documento: 'la baja con un asiento de ajuste' },
    alta_activo: { accion: 'activos.dar_de_baja', documento: 'el activo dándolo de baja (retiro)' },
    diferido: {
        accion: 'libro.registrar_asiento',
        documento: 'el diferimiento con un asiento de ajuste (las cuotas no se anulan)',
    },
    // H23: la entrega de un premio de sorteo (en especie e ISR) se deshace junto con el ganador
    sorteo: {
        accion: 'sorteos.anular_entrega',
        documento: 'la entrega del premio (POST /lealtad/sorteos/:id/ganadores/:ganadorId/anular-entrega)',
    },
    // decisión B: la diferencia de cobro se revierte en espejo al anular el pago aplicado a su factura
    diferencia_cobro: {
        accion: 'pagos.anular',
        documento: 'el pago aplicado a la factura (POST /pagos/:id/anular): revierte sus diferencias',
    },
    // B3 (§5.8): la diferencia aceptada al conciliar se revierte al deshacer su conciliación
    diferencia_conciliacion: {
        accion: 'bancos.conciliar',
        documento: 'la conciliación (POST /bancos/conciliaciones/:id/anular): revierte su diferencia',
    },
    // fase 6 PR C (§9.1): los asientos del cierre anual se revierten al reabrir el ejercicio
    cierre_anual: {
        accion: 'libro.reabrir_ejercicio',
        documento: 'el ejercicio (POST /libro/ejercicios/reabrir)',
    },
    // decisiones del PM (19 oct): la bonificación (lo que era una factura de Q0) es de solo inserción
    bonificacion: {
        accion: 'libro.registrar_asiento',
        documento: 'la bonificación con un asiento de ajuste (las bonificaciones no se anulan)',
    },
}

/** null si el asiento se puede revertir directo; si no, qué acción usar. */
export function bloqueoReversoDirecto(
    asientoId: number,
    origenTipo: string,
    origenId: number | null,
): BloqueoReverso | null {
    const documento = POR_DOCUMENTO[origenTipo]
    if (documento) {
        return {
            codigo: 'reverso_por_documento',
            accion: documento.accion,
            mensaje:
                `El asiento ${asientoId} es de origen ${origenTipo} ${origenId ?? ''}`.trimEnd() +
                `: no se revierte directo; anula ${documento.documento}`,
        }
    }
    // `ajuste` con origen = saldo inicial importado (y la aplicación de su saldo a favor)
    if (origenTipo === 'ajuste' && origenId !== null) {
        return {
            codigo: 'reverso_por_documento',
            accion: 'facturas.anular_saldo_inicial',
            mensaje: `El asiento ${asientoId} es del saldo inicial ${origenId}: no se revierte directo; anula el saldo inicial`,
        }
    }
    return null
}
