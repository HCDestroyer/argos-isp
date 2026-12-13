/**
 * Registro del auditor contable: cómo se comporta cada tabla de `ledger` y `audit` (y los documentos
 * de `billing` que la regla 4 declara inmutables). Lo lee `libro.spec.ts`:
 *
 *  - Una tabla que existe en la base y no está aquí hace fallar la prueba con el texto exacto que
 *    hay que agregar. Cada fase que crea tablas en `ledger` o `audit` la clasifica aquí en su PR.
 *  - Las tablas del contrato que todavía no existen se ignoran hasta que la migración las cree; a
 *    partir de ahí se revisan solas.
 *
 * Fuente: regla 4 de `CLAUDE.md` y `contratos/localizacion-fiscal.md` (§3.4, §3.7, §10.3–§10.10).
 */

/** Solo inserción: trigger BEFORE UPDATE y DELETE por fila, y sin UPDATE/DELETE/TRUNCATE para la app. */
export const INMUTABLES: Record<string, string> = {
    // hoy
    'ledger.asientos': 'libro (regla 4)',
    'ledger.movimientos': 'libro (regla 4)',
    'ledger.cierres_mensuales': 'cierre de mes; reabrir agrega una reapertura',
    'ledger.reaperturas_mensuales': 'reapertura de mes',
    'ledger.egresos': 'egreso; anular agrega egresos_anulaciones',
    'ledger.egresos_anulaciones': 'anulación de egreso',
    'audit.acciones': 'auditoría (regla 9)',
    'audit.cambios': 'auditoría (regla 9)',
    'audit.red': 'auditoría (regla 9)',
    'audit.outbox': 'eventos; la app solo marca publicado_en e intentos (permiso por columna)',
    'billing.notas_credito': 'nota de crédito',
    'billing.cobros': 'cobro repartido',
    'billing.pagos_reasignaciones':
        'parte de un pago que pasó de una factura al saldo a favor o a otra factura (PM, 30 nov 2026)',
    'billing.pagos_aplicaciones': 'aplicación de un pago a una factura (dinero)',
    'billing.saldos_iniciales_aplicaciones': 'aplicación de un saldo a favor importado (dinero)',
    // localización fiscal, fase 3 (FEL)
    'billing.notas_credito_lineas': 'nota de crédito por línea (§10.9)',
    'billing.sustituciones': 'sustitución de una factura (§10.9)',
    'billing.notas_credito_aplicaciones':
        'aplicación del saldo a favor de una nota de crédito a una factura (dinero; lealtad §15.2)',
    'fiscal.dte_intentos': 'bitácora ante el certificador (§3.6)',
    // localización fiscal §10.7 (numeración guardada)
    'ledger.asientos_numeros': 'número de diario asignado al insertar (§10.7)',
    'ledger.asientos_partidas': 'partida legal asignada al cerrar el mes (§10.7)',
    // §3.4 compras y retenciones
    'ledger.compras': 'compra (§3.4)',
    'ledger.compras_lineas': 'línea de compra (§3.4)',
    'ledger.compras_anulaciones': 'anulación de compra (§3.4)',
    'ledger.pagos_proveedores': 'pago a proveedor (§3.4)',
    'ledger.pagos_proveedores_anulaciones': 'anulación de pago a proveedor (§3.4)',
    'ledger.constancias_retencion': 'constancia de retención (§3.4)',
    // fase 5 (A3): retención emitida por impuesto y aplicación de un pago a proveedor (§3.4)
    'ledger.compras_retenciones': 'retención emitida en una compra, por impuesto (§3.4)',
    'ledger.pagos_proveedores_aplicaciones': 'aplicación de un pago a proveedor a una compra (§3.4)',
    // §3.7 y §10.4–§10.5 cierres y bloqueos
    'ledger.bloqueos': 'bloqueo; el vigente es la última fila (§3.7)',
    'ledger.bloqueos_excepciones': 'excepción de bloqueo; revocar = fila nueva (§10.4)',
    // fase 6 (A3): revocación de una excepción y cuentas que ponen un asiento bajo el bloqueo de impuestos
    'ledger.bloqueos_excepciones_revocaciones': 'revocación de una excepción de bloqueo (§10.4)',
    'ledger.cuentas_con_impuesto':
        'cuentas con impuesto para el bloqueo de impuestos; la cambia una migración (fase 7: etiquetas, §10.2)',
    'ledger.cierres_anuales': 'cierre anual (§3.7)',
    // fase 6 PR C (A3): reabrir el ejercicio = fila nueva; el cierre no se borra (§9.1)
    'ledger.reaperturas_anuales': 'reapertura de un cierre anual (§9.1)',
    'ledger.cierres_checks': 'lista de verificación de cierre (§10.5)',
    // fase 6 PR D (A3): libros legales con folio (§3.7, §7; desvíos s y t de §20)
    'fiscal.libros_habilitados': 'rango de folios habilitado de un libro; correlativo al anterior (§3.7)',
    'fiscal.libros_emisiones': 'emisión oficial con folio, archivo y SHA-256; reimprimir = fila nueva (§7)',
    // fase 7 PR A (A3): calendario fiscal (§3.2, §3.7, §21)
    'fiscal.feriados': 'día inhábil global; retirarlo = fila nueva con activo false (§3.2)',
    'fiscal.alertas':
        'alerta de vencimiento o del límite PC; clave única por obligación (o año) y umbral (§11.3)',
    // fase 7 PR B y C (A3): pagos de declaraciones, su anulación, ajustes fiscales e ISO por acreditar (§21)
    'fiscal.declaraciones_pagos':
        'pago de una declaración con su asiento; un pago vigente por versión (trigger)',
    'fiscal.declaraciones_pagos_anulaciones':
        'anulación del pago de una declaración con su reverso (§21 PR C)',
    'fiscal.ajustes_fiscales':
        'ajuste del resultado contable a la renta imponible; se anula con otra fila (§9.3)',
    'fiscal.iso_acreditamientos':
        'ISO por acreditar: origen, acreditado y vencido; cuenta la fila de un documento vigente (§9.3)',
    // fase 8 PR C (A3): preferencia de pantalla; la vigente es la última fila (empresa, clave, usuario)
    'fiscal.consejos_ocultos':
        'ocultar o mostrar un consejo fiscal por empresa o usuario; la vigente es la última fila (§22 PR C)',
    // §10.3 conciliación bancaria
    'ledger.extractos': 'extracto bancario (§10.3)',
    'ledger.extractos_lineas': 'línea de extracto (§10.3)',
    'ledger.conciliaciones': 'conciliación; deshacer = conciliaciones_anulaciones (§10.3)',
    'ledger.conciliaciones_anulaciones': 'anulación de conciliación (§10.3)',
    // fase 4 (A3): cobros por liquidar (§10.3)
    'ledger.liquidaciones_cobro': 'liquidación de un proveedor de cobro (§10.3)',
    'ledger.liquidaciones_pagos': 'pago o contracargo incluido en una liquidación (§10.3)',
    'ledger.depositos': 'depósito de caja a banco (§10.3)',
    'ledger.traslados': 'traslado entre cuentas propias (§10.3)',
    'ledger.transitos_acreditados': 'llegada al banco de un depósito o traslado, al conciliar (§10.3)',
    'ledger.transitos_reatribuciones':
        'llegada reatribuida a otro documento (reverso y llegada nueva, §18 desvío c)',
    'ledger.recuperaciones_castigo': 'recuperación de un castigo, base e IVA (§18, H17)',
    // fase 4 (A3): cartera y diferencias de cobro (§10.9)
    'ledger.provisiones_cartera': 'estimación para cuentas incobrables (§10.9)',
    'ledger.castigos': 'castigo de cartera (§10.9)',
    'ledger.castigos_facturas': 'factura castigada (§10.9)',
    'billing.diferencias_cobro': 'diferencia de cobro cerrada con su nota (§10.9)',
    // §10.10 integridad, activos y diferidos
    'ledger.asientos_sellos': 'cadena de hash de asientos (§10.10)',
    'ledger.activos': 'activo fijo; la baja es activos_bajas (§10.10)',
    'ledger.activos_bajas': 'baja de activo (§10.10)',
    'ledger.activos_cuotas': 'cuota de depreciación (§10.10)',
    'ledger.diferimientos': 'diferimiento (§10.10)',
    'ledger.diferimientos_cuotas': 'cuota de diferimiento (§10.10)',
    // fase 5 (A3): diferimiento cancelado al anular su compra antes de amortizarlo (§10.10)
    'ledger.diferimientos_cancelaciones': 'cancelación de un diferimiento (§10.10)',
    // programa de lealtad, fase 1 (`contratos/lealtad.md` §3): el auxiliar de puntos
    'lealtad.movimientos': 'auxiliar de puntos: lotes y salidas; corregir = reverso (lealtad §3)',
    'lealtad.consumos': 'qué lote paga cada salida de puntos (lealtad §3)',
    'lealtad.avisos_vencimiento': 'aviso de puntos por vencer, uno por lote (lealtad §6.1)',
    // sorteos, fase 3 (lealtad §7 y §15.3)
    'lealtad.sorteos_boletos':
        'boletos de un sorteo (criterio al corte o canje), antes del corte (lealtad §7)',
    'lealtad.sorteos_participantes':
        'foto del corte con seudónimo y boletos; base de lista_hash (lealtad §7.3)',
    'lealtad.sorteos_requisitos': 'marca del checklist legal; vale la última por clave (lealtad §8)',
    'lealtad.sorteos_archivos':
        'evidencias, imágenes de premios, acta y constancias con su SHA-256; el archivo vive en disco (lealtad §15.4)',
    // B1 (plan de contabilidad §5.7): entregas de efectivo de las cajas de cobros y su recepción
    'ledger.entregas': 'entrega de efectivo de una caja de cobros (B1, §5.7)',
    'ledger.entregas_recepciones': '«Recibí» o «No lo recibí» de una entrega (B1)',
    // B9 (plan de contabilidad §5.7): caja chica
    'ledger.egresos_comprobantes': 'archivo del comprobante de un egreso; uno por egreso (B9)',
    'ledger.reposiciones': 'reposición de una caja chica desde la custodia o el banco (B9, §5.7)',
    'ledger.reposiciones_documentos': 'gastos y conteos que sella una reposición (B9)',
    'ledger.conteos_caja': 'conteo sorpresa de una caja chica (B9)',
    // B11: caja sin factura (recibos no fiscales y facturas fuera de la SAT)
    'billing.recibos': 'recibo no fiscal de un pago (caja sin factura o cargo no facturable, B11)',
    'billing.facturas_no_fiscales':
        'factura fuera de la SAT: cobrada solo en cajas sin factura o cargo no facturable (B11)',
    'billing.facturas_no_fiscales_anulaciones': 'la factura vuelve a ser aviso al anular el pago (B11)',
    // B5 (plan de contabilidad §5.6 punto 5): anular depósito y devolver saldo a favor
    'ledger.depositos_anulaciones':
        'anulación de un depósito que el banco aún no muestra; el efectivo vuelve (B5)',
    'billing.devoluciones_saldo': 'devolución del saldo a favor por transferencia o cheque (B5)',
    'billing.devoluciones_saldo_fuentes':
        'qué pago, saldo inicial o nota de crédito paga cada devolución (B5)',
    'billing.devoluciones_saldo_anulaciones': 'anulación de una devolución de saldo a favor (B5)',
    // B8 (plan de contabilidad §7): anticipo a proveedor y su aplicación a compras al crédito
    'ledger.anticipos_proveedores': 'anticipo a un proveedor desde caja o banco (B8, 1.1.16)',
    'ledger.anticipos_proveedores_anulaciones': 'anulación de un anticipo sin aplicaciones, con reverso (B8)',
    'ledger.anticipos_proveedores_aplicaciones': 'aplicación de un anticipo a una compra al crédito (B8)',
    'ledger.anticipos_proveedores_aplicaciones_anulaciones':
        'deshacer la aplicación de un anticipo, con reverso (B8)',
    // B10 (plan de contabilidad §5.8): retención del cliente sin constancia
    'ledger.constancias_por_recibir':
        'retención de IVA o ISR de un pago cuya constancia no llegó; 1.1.05/1.1.06 sin etiqueta (B10)',
    'ledger.constancias_por_recibir_recepciones':
        'llegó la constancia: su número y el asiento constancia_recibida que pasa la etiqueta (B10)',
    // servicios adicionales (`contratos/adicionales.md`, A1)
    'core.servicios_adicionales_bloqueos':
        'historial de bloqueos de adicionales por la suspensión del servicio',
}

/** Solo cambian una vez: al cerrarse. Un trigger rechaza UPDATE/DELETE de la fila ya cerrada. */
export const CIERRE_UNICO: Record<string, string> = {
    'ledger.cajas_turnos':
        'se abre con INSERT y se cierra con un UPDATE; cerrado, ya no cambia (hallazgo H3; B1: fondo_esperado tampoco cambia al cerrar)',
}

/** La aplicación las actualiza: configuración o contadores, con `version` y `audit.cambios`. */
export const MUTABLES: Record<string, string> = {
    'ledger.cuentas': 'plan de cuentas: renombrar o desactivar (con movimientos no se borra: FK)',
    'ledger.cajas':
        'catálogo de cajas (nombre, cajero, activa; B1: tipo y fondo_fijo; B11: fiscal y usuarios, con version y audit.cambios)',
    'ledger.cajas_ajustes':
        'ajustes de cajas y custodia por empresa con version y audit.cambios (B1; B9: fondo_caja_chica)',
    'billing.recibos_secuencias': 'último número de recibo por empresa, tomado con UPDATE … RETURNING (B11)',
    'ledger.bancos': 'catálogo de bancos del libro',
    'ledger.egresos_categorias': 'catálogo de categorías de egreso',
    'ledger.diarios': 'configuración de diarios por empresa (§10.7)',
    'ledger.secuencias': 'contador del correlativo (`ultimo`) tomado con FOR UPDATE (§10.7)',
    'ledger.proveedores': 'catálogo de proveedores con version (§3.4)',
    'ledger.reglas_conciliacion': 'configuración con version y audit.cambios (§10.3)',
    'ledger.proveedores_cobro':
        'fase 4 (A3): configuración del proveedor de cobro (nombre, banco, activo) con version y audit.cambios (§10.3)',
    'lealtad.programas': 'configuración del programa con version y audit.cambios (lealtad §3)',
    'lealtad.reglas':
        'reglas para ganar con version y audit.cambios; se desactivan, no se borran (lealtad §3)',
    'lealtad.referidos': 'estado del referido por acción, con version y audit.cambios (lealtad §3)',
    'lealtad.premios':
        'catálogo de premios con version y audit.cambios; existencias por canje (lealtad §3, fase 2)',
    'lealtad.canjes':
        'estado del canje por acción, con version y audit.cambios; los puntos van en movimientos (lealtad §3, fase 2)',
    'lealtad.sorteos':
        'estado por acción con version y audit.cambios; bases, semilla, lista_hash y resultado congelados por trigger (lealtad §7)',
    'lealtad.sorteos_premios': 'premios del sorteo; solo cambian en borrador (trigger) (lealtad §7.1)',
    'lealtad.sorteos_ganadores': 'estado de la entrega por acción con version y audit.cambios (lealtad §7.4)',
    // servicios adicionales (`contratos/adicionales.md`, A1): no son dinero ni libro; la factura de
    // los `cobrado` la hace A3 en billing
    'core.adicionales': 'catálogo por empresa con version y audit.cambios; se desactiva, no se borra',
    'core.motivos_cortesia': 'catálogo de motivos con version y audit.cambios; se desactiva, no se borra',
    'core.servicios_adicionales':
        'asignación a un servicio con version y audit.cambios; la baja es estado + baja_en, nunca DELETE',
    'network.planes_adicionales': 'configuración del plan (lista reemplazable) con el diff en audit.cambios',
    // fase 7 PR A (A3): el calendario lo concilia el cron con version + 1 y audit.cambios; nunca DELETE ni TRUNCATE
    'fiscal.obligaciones':
        'calendario fiscal: vence_en, formulario, regla, estado y declaracion_id con version y audit.cambios (§3.7)',
    'fiscal.declaraciones':
        'versión de una declaración: lo calculado no cambia (trigger); el estado solo avanza y se registra la revisión y la presentación (§3.7)',
}

/** Texto para el mensaje de una tabla sin clasificar. */
export function comoClasificar(tabla: string): string {
    return (
        `${tabla}: agréguela en apps/api/tests/contabilidad/clasificacion_tablas.ts a INMUTABLES ` +
        `('${tabla}': 'motivo', si es solo inserción: con trigger BEFORE UPDATE/DELETE y REVOKE para argosisp_app), ` +
        `a CIERRE_UNICO (si cambia una sola vez al cerrarse) o a MUTABLES ('${tabla}': 'por qué la app la actualiza')`
    )
}
