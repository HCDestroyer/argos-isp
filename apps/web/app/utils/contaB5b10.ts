import type { Problem } from '@argosisp/contracts'
import Decimal from 'decimal.js'

/**
 * Lógica de presentación de contabilidad B5–B10 (diseño aprobado por el PM el 14 dic 2026,
 * `.claude/diseno/generadores/conta_b5b10.py`): estados con ícono + texto + color, textos de los
 * días y los errores de la API dichos en lenguaje de la pantalla. Sin llamadas a la API.
 */

export type ColorEstado = 'success' | 'info' | 'warning' | 'error' | 'neutral'

export interface EstadoDocumentoConta {
    etiqueta: string
    icono: string
    color: ColorEstado
    /** Segunda línea bajo el estado («depositado hoy», «conciliado el 12 dic»). */
    detalle: string
}

/** Días entre dos fechas `YYYY-MM-DD` (positivo si `hasta` es después). */
export function diasEntreFechas(desde: string, hasta: string): number {
    return Math.round((Date.parse(`${hasta.slice(0, 10)}T12:00:00Z`) - Date.parse(`${desde.slice(0, 10)}T12:00:00Z`)) / 86_400_000)
}

/** «hoy», «ayer», «hace 2 días». */
export function haceDias(fecha: string, hoy: string): string {
    const dias = diasEntreFechas(fecha, hoy)
    if (dias <= 0) {
        return 'hoy'
    }
    return dias === 1 ? 'ayer' : `hace ${dias} días`
}

// ── B5 · Depósitos ────────────────────────────────────────────────────────────────────────────

/**
 * Estado del depósito: anulado (gris), en el banco (verde), diferencia por aprobar (ámbar: una
 * diferencia de conciliación que lo usa espera aprobación) o en camino al banco (cian).
 */
export function estadoDepositoCaja(deposito: DepositoCaja, hoy: string): EstadoDocumentoConta {
    if (deposito.anulado) {
        const cuando = deposito.anulado_en ? formatearFechaCorta(deposito.anulado_en) : ''
        return { etiqueta: 'Anulado', icono: 'i-lucide-x', color: 'neutral', detalle: [cuando, deposito.anulado_por_nombre ?? '', deposito.motivo_anulacion ? `«${deposito.motivo_anulacion}»` : ''].filter(Boolean).join(' · ') }
    }
    if (deposito.estado === 'acreditado') {
        return { etiqueta: 'En el banco', icono: 'i-lucide-check', color: 'success', detalle: deposito.acreditado_en ? `conciliado el ${formatearFechaCorta(deposito.acreditado_en)}` : 'conciliado' }
    }
    if (deposito.diferencia_pendiente_id) {
        return { etiqueta: 'Diferencia por aprobar', icono: 'i-lucide-triangle-alert', color: 'warning', detalle: 'el banco mostró otro monto; espera aprobación' }
    }
    return { etiqueta: 'En camino al banco', icono: 'i-lucide-clock', color: 'info', detalle: `depositado ${haceDias(deposito.fecha, hoy)}` }
}

/** De dónde salió el efectivo: la custodia de una persona o el turno de una caja. */
export function origenDeposito(deposito: DepositoCaja): { titulo: string, detalle: string, icono: string } {
    if (deposito.origen === 'custodia') {
        return {
            titulo: `Custodia de ${deposito.custodio_nombre ?? 'quien depositó'}`,
            detalle: deposito.anulado ? 'el efectivo volvió a su custodia' : 'efectivo que ya salió de una caja',
            icono: 'i-lucide-shield-check',
        }
    }
    return {
        titulo: deposito.turno_cajero_nombre ? `Turno de ${deposito.turno_cajero_nombre}` : deposito.turno_id ? `Turno #${deposito.turno_id}` : 'Turno de caja',
        detalle: deposito.caja_nombre ?? 'Caja de cobros',
        icono: 'i-lucide-credit-card',
    }
}

/** Busca por boleta, cuenta, caja o persona (sin acentos). */
export function coincideDeposito(deposito: DepositoCaja, texto: string): boolean {
    const q = sinAcentos(texto)
    if (!q) {
        return true
    }
    return [deposito.boleta, deposito.cuenta_nombre, deposito.caja_nombre, deposito.custodio_nombre, deposito.turno_cajero_nombre].some(v => sinAcentos(v ?? '').includes(q))
}

export interface ResumenDepositos {
    enCamino: { monto: Decimal, cantidad: number, masViejo: string | null }
    enBanco: { monto: Decimal, cantidad: number }
    anulados: { monto: Decimal, cantidad: number }
}

/** Indicadores de la lista: en camino, llegaron al banco este mes y anulados este mes. */
export function resumenDepositos(depositos: readonly DepositoCaja[], hoy: string): ResumenDepositos {
    const mes = hoy.slice(0, 7)
    const enCamino = depositos.filter(d => !d.anulado && d.estado === 'en_transito')
    const enBanco = depositos.filter(d => !d.anulado && d.estado === 'acreditado' && (d.acreditado_en ?? d.fecha).startsWith(mes))
    const anulados = depositos.filter(d => d.anulado && (d.anulado_en ?? d.fecha).slice(0, 7) === mes)
    const suma = (lista: readonly DepositoCaja[]) => lista.reduce((s, d) => s.plus(d.monto), new Decimal(0))
    const viejo = [...enCamino].sort((a, b) => a.fecha.localeCompare(b.fecha))[0]
    return {
        enCamino: { monto: suma(enCamino), cantidad: enCamino.length, masViejo: viejo ? haceDias(viejo.fecha, hoy) : null },
        enBanco: { monto: suma(enBanco), cantidad: enBanco.length },
        anulados: { monto: suma(anulados), cantidad: anulados.length },
    }
}

/** El 409 de anular un depósito, dicho como en el tablero («No se anuló: el banco ya lo muestra.»). */
export function problemaAnularDeposito(problema: Problem): Problem {
    switch (codigoProblema(problema)) {
        case 'deposito_acreditado':
            return { ...problema, title: 'No se anuló: el banco ya lo muestra.', detail: 'Ya se concilió con el estado de cuenta. Para anularlo, primero anula esa conciliación.' }
        case 'deposito_en_aprobacion':
            return { ...problema, title: 'No se anuló: una diferencia por aprobar lo usa.', detail: 'Primero aprueba o rechaza esa diferencia en la conciliación.' }
        case 'turno_cerrado':
            return { ...problema, title: 'No se anuló: salió de un turno que ya cerró.', detail: 'Su efectivo ya se entregó. Se corrige con un asiento de ajuste en el libro.' }
        case 'deposito_anulado':
            return { ...problema, title: 'Ya estaba anulado.', detail: 'Vuelve a cargar la lista.' }
        default:
            return problema
    }
}

// ── B5 · Devoluciones de saldo ────────────────────────────────────────────────────────────────

export const METODOS_DEVOLUCION: Record<DevolucionSaldo['metodo'], { etiqueta: string, icono: string, referencia: string }> = {
    transferencia: { etiqueta: 'Transferencia', icono: 'i-lucide-arrow-left-right', referencia: 'Número de transferencia' },
    cheque: { etiqueta: 'Cheque', icono: 'i-lucide-banknote', referencia: 'Número de cheque' },
}

export const FUENTES_DEVOLUCION: Record<DevolucionSaldo['fuentes'][number]['tipo'], string> = {
    pago: 'Pago',
    saldo_inicial: 'Saldo inicial',
    nota_credito: 'Nota de crédito',
}

export function estadoDevolucion(devolucion: DevolucionSaldo): EstadoDocumentoConta {
    if (devolucion.estado === 'anulada') {
        return {
            etiqueta: 'Anulada',
            icono: 'i-lucide-x',
            color: 'neutral',
            detalle: [devolucion.anulada_en ? formatearFechaCorta(devolucion.anulada_en) : '', devolucion.motivo_anulacion ? `«${devolucion.motivo_anulacion}»` : ''].filter(Boolean).join(' · '),
        }
    }
    return { etiqueta: 'Vigente', icono: 'i-lucide-check', color: 'success', detalle: `«${devolucion.motivo}»` }
}

export function coincideDevolucion(devolucion: DevolucionSaldo, texto: string): boolean {
    const q = sinAcentos(texto)
    return !q || [devolucion.cliente_nombre, devolucion.cliente_codigo, devolucion.referencia, devolucion.cuenta_nombre, devolucion.registrado_por_nombre ?? ''].some(v => sinAcentos(v).includes(q))
}

/** Quién registró un documento: su nombre; sin nombre (usuario borrado), `usuario #N`; el sistema, null. */
export function quienRegistro(documento: { registrado_por: number | null, registrado_por_nombre?: string | null }): string | null {
    if (documento.registrado_por_nombre) {
        return documento.registrado_por_nombre
    }
    return documento.registrado_por ? `usuario #${documento.registrado_por}` : null
}

/** Segunda línea de una devolución en la lista: quién la registró (y el motivo en la ficha del cliente). */
export function detalleDevolucion(devolucion: DevolucionSaldo, deCliente: boolean): string {
    if (devolucion.estado === 'anulada') {
        return estadoDevolucion(devolucion).detalle
    }
    const quien = quienRegistro(devolucion)
    if (!deCliente) {
        return quien ?? ''
    }
    return [quien, `«${devolucion.motivo}»`].filter(Boolean).join(' · ')
}

/** Errores de devolver y anular dichos como en el tablero. */
export function problemaDevolucion(problema: Problem): Problem {
    switch (codigoProblema(problema)) {
        case 'devolucion_duplicada':
            return { ...problema, title: 'No se guardó nada.', detail: 'Corrige lo marcado y vuelve a intentar.' }
        case 'devolucion_conciliada':
            return { ...problema, title: 'No se anuló: ya está conciliada con el banco.', detail: problema.detail ?? 'Para anularla, primero anula esa conciliación.' }
        default:
            if (problema.status === 422) {
                return { ...problema, title: 'No se guardó nada.', detail: 'Corrige lo marcado y vuelve a intentar.' }
            }
            return problema
    }
}

// ── B6 · Cartera a una fecha ──────────────────────────────────────────────────────────────────

export interface OpcionAlDia {
    valor: string
    titulo: string
    detalle: string
}

/** Último día del mes anterior a `hoy`. */
export function finMesPasado(hoy: string): string {
    const [anio, mes] = hoy.split('-').map(Number)
    const fin = new Date(Date.UTC(anio!, mes! - 1, 0))
    return fin.toISOString().slice(0, 10)
}

/** «Hoy», «Fin del mes pasado» (para el cierre) y «Fin del año pasado». «Otra fecha…» va aparte. */
export function opcionesAlDia(hoy: string): OpcionAlDia[] {
    const finMes = finMesPasado(hoy)
    const finAnio = `${Number(hoy.slice(0, 4)) - 1}-12-31`
    return [
        { valor: hoy, titulo: 'Hoy', detalle: 'Lo que deben ahora' },
        { valor: finMes, titulo: 'Fin del mes pasado', detalle: `${formatearDiaMes(finMes)} · para el cierre` },
        { valor: finAnio, titulo: 'Fin del año pasado', detalle: formatearDiaMes(finAnio) },
    ]
}

/** `2026-11-30` → `30 nov 2026`. */
export function formatearDiaMes(fecha: string): string {
    const [anio, mes, dia] = fecha.split('-').map(Number)
    return `${dia} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][mes! - 1]} ${anio}`
}

/** «Al día: hoy, 14 dic 2026» o «Al día: 30 nov 2026». */
export function etiquetaAlDia(corte: string, hoy: string): string {
    return corte >= hoy ? `Al día: hoy, ${formatearDiaMes(hoy)}` : `Al día: ${formatearDiaMes(corte)}`
}

// ── B7 · Plan de cuentas ──────────────────────────────────────────────────────────────────────

export const CATEGORIAS_FISCALES: Record<CategoriaFiscalCuenta, string> = {
    deducible: 'Deducible',
    no_deducible: 'No deducible',
    limite_parientes: 'Con límite: pagos a parientes',
    limite_exterior: 'Con límite: pagos al exterior',
    limite_viaticos: 'Con límite: viáticos',
    donacion_ong: 'Donación a ONG',
    publicidad: 'Publicidad',
    depreciacion: 'Depreciación',
}

/** Grupos donde se crean subcuentas: de gasto o ingreso, de agrupación y no la raíz (`4`, `5`). */
export function gruposConSubcuentas(cuentas: readonly Cuenta[]): Cuenta[] {
    return cuentas
        .filter(c => (c.tipo === 'gasto' || c.tipo === 'ingreso') && !c.imputable && c.padre_id !== null)
        // Gastos primero (la mayoría de las subcuentas nuevas son de gasto).
        .sort((a, b) => a.tipo.localeCompare(b.tipo) || a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
}

/** El código que tendrá la subcuenta nueva: el siguiente número libre del grupo (`5.2.17`). */
export function siguienteCodigo(cuentas: readonly Cuenta[], padre: Cuenta): string {
    const usados = cuentas.filter(c => c.padre_id === padre.id).map(c => Number(c.codigo.split('.').pop()) || 0)
    return `${padre.codigo}.${String(Math.max(0, ...usados) + 1).padStart(2, '0')}`
}

/** Saldo del año de una cuenta desde el balance de comprobación (en valor absoluto), o `null` si no se leyó. */
export function saldoDelAnio(balance: BalanceComprobacion | null, cuentaId: number): Decimal | null {
    if (!balance) {
        return null
    }
    const fila = balance.empresas.flatMap(e => e.cuentas).find(c => c.cuenta_id === cuentaId)
    return fila ? new Decimal(fila.saldo_final_deudor).minus(fila.saldo_final_acreedor).abs() : new Decimal(0)
}

export function problemaCuenta(problema: Problem): Problem {
    switch (codigoProblema(problema)) {
        case 'cuenta_duplicada':
            return { ...problema, title: 'No se creó.', detail: 'Corrige lo marcado.' }
        case 'padre_no_admite_subcuentas':
            return { ...problema, title: 'No se creó: ese grupo no admite subcuentas.', detail: 'Elige un grupo de gastos o de ingresos.' }
        case 'sin_numeros_libres':
            return { ...problema, title: 'No se creó: el grupo ya no tiene números libres.' }
        case 'cuenta_con_saldo':
            return { ...problema, title: 'No se desactivó: la cuenta tiene saldo este año.', detail: 'Se desactiva después del cierre del ejercicio, cuando su saldo vuelve a cero.' }
        default:
            return problema
    }
}

// ── B8 · Anticipos ────────────────────────────────────────────────────────────────────────────

export function estadoAnticipo(anticipo: AnticipoProveedor): EstadoDocumentoConta {
    if (anticipo.estado === 'anulado') {
        return { etiqueta: 'Anulado', icono: 'i-lucide-x', color: 'neutral', detalle: anticipo.motivo_anulacion ? `«${anticipo.motivo_anulacion}»` : '' }
    }
    if (new Decimal(anticipo.saldo).lte(0)) {
        return { etiqueta: 'Aplicado', icono: 'i-lucide-check', color: 'success', detalle: '' }
    }
    return { etiqueta: 'Por aplicar', icono: 'i-lucide-clock', color: 'info', detalle: '' }
}

/** De dónde salió el dinero: «Cuenta BI · 000-123456-7» y la referencia. */
export function origenAnticipo(anticipo: AnticipoProveedor, cuentas: readonly { id: number, banco_nombre: string, numero: string }[]): string {
    if (anticipo.metodo === 'cuenta_bancaria') {
        const cuenta = cuentas.find(c => c.id === anticipo.cuenta_bancaria_id)
        return cuenta ? `Cuenta ${cuenta.banco_nombre} · ${cuenta.numero}` : `Cuenta ${anticipo.cuenta_codigo}`
    }
    if (anticipo.metodo === 'banco') {
        return `Banco del libro · ${anticipo.cuenta_codigo}`
    }
    return 'Caja'
}

export function problemaAnticipo(problema: Problem): Problem {
    switch (codigoProblema(problema)) {
        case 'anticipo_aplicado':
            return { ...problema, title: 'No se anuló: el anticipo está aplicado.', detail: problema.detail ?? 'Deshaz antes sus aplicaciones.' }
        case 'proveedor_sin_compras':
            return { ...problema, title: 'El proveedor no tiene compras por pagar.', detail: 'Registra primero su factura en Compras y gastos.' }
        case 'aplicacion_anterior':
            return { ...problema, title: 'No se aplicó: la fecha es anterior al anticipo o a la compra.' }
        default:
            return problema
    }
}

// ── B10 · Constancias por recibir ─────────────────────────────────────────────────────────────

/** Desde los 30 días (decisión 6 del PM) los días van en ámbar. */
export function constanciaAtrasada(constancia: ConstanciaPorRecibir): boolean {
    return constancia.estado === 'por_recibir' && constancia.dias >= DIAS_AVISO_CONSTANCIA
}

export function problemaConstancia(problema: Problem): Problem {
    switch (codigoProblema(problema)) {
        case 'constancia_duplicada':
            return { ...problema, title: 'No se guardó.', detail: 'Corrige el número y vuelve a intentar.' }
        case 'constancia_ya_recibida':
            return { ...problema, title: 'Ya estaba marcada recibida.', detail: 'Vuelve a cargar la lista.' }
        case 'pago_anulado':
            return { ...problema, title: 'No se guardó: el pago se anuló.', detail: 'La constancia por recibir se anuló con él.' }
        default:
            return problema
    }
}

/** Texto sin acentos y en minúsculas, para buscar. */
export function sinAcentos(texto: string): string {
    return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

// ── B10 · Pareja con retención ────────────────────────────────────────────────────────────────

/** «Retención de IVA (15 % del IVA)» o «Retención de ISR (5 % de lo facturado sin IVA)»; sin tasa, solo el nombre. */
export function etiquetaRetencion(retencion: { impuesto: 'iva' | 'isr', tasa?: string | null }): string {
    const nombre = retencion.impuesto === 'iva' ? 'Retención de IVA' : 'Retención de ISR'
    if (!retencion.tasa) {
        return nombre
    }
    const porcentaje = new Decimal(retencion.tasa).toString()
    return `${nombre} (${porcentaje} % ${retencion.impuesto === 'iva' ? 'del IVA' : 'de lo facturado sin IVA'})`
}

// ── B7 · Subcuentas ───────────────────────────────────────────────────────────────────────────

/** Uso de una subcuenta para confirmar «Desactivar»: «14 · el último el 30 jun» o «Ninguno». */
export function textoMovimientosCuenta(movimientos: number, ultimo: string | null): string {
    if (movimientos <= 0) {
        return 'Ninguno'
    }
    return ultimo ? `${movimientos} · el último el ${formatearFechaCorta(ultimo)}` : String(movimientos)
}
