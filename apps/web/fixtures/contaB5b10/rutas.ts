/**
 * Rutas de contabilidad B5–B10 en modo fixtures, como la API de A3 (`.claude/diseno/decisiones-pm.md`,
 * «Contabilidad B5–B10»): anular depósito, devolver saldo a favor y anular la devolución, cartera a
 * una fecha (`sin_factura`, `filtros.fuente`), subcuentas de gasto e ingreso, anticipos a proveedores
 * y constancias de retención por recibir. Mismos códigos de error (409/422) que la API.
 */
import type { Problem, Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import type { ManejadorFixture, RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, deLaEmpresa, empresaActivaDe, idDe, noEncontrado, numeroQuery, paginar, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'
import { HOY_FIXTURES } from '../facturacion/datos'
import { rutasReportes } from '../reportes/rutas'
import { CLIENTE_RETENEDOR, CLIENTE_SALDO_A_FAVOR, SALDOS_ANIO_B7, devueltoA, diasEntre } from './datos'

type Deposito = Schema<'Deposito'>
type DevolucionSaldo = Schema<'DevolucionSaldo'>
type AnticipoProveedor = Schema<'AnticipoProveedor'>
type Cuenta = Schema<'Cuenta'>
type ReporteCartera = Schema<'ReporteCarteraVencida'>

const FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const MONTO = /^\d{1,12}(\.\d{1,2})?$/

/** Devoluciones que el banco ya muestra (conciliadas): anularlas responde 409 `devolucion_conciliada`. */
const DEVOLUCIONES_CONCILIADAS = new Set([4])

function usuarioId(solicitud: SolicitudFixture): number | null {
    return solicitud.token ? usuariosPorToken[solicitud.token]?.id ?? null : null
}

function usuarioNombre(solicitud: SolicitudFixture): string | null {
    return solicitud.token ? usuariosPorToken[solicitud.token]?.nombre ?? null : null
}

function motivoDe(cuerpo: Record<string, unknown>): string | null {
    const motivo = typeof cuerpo.motivo === 'string' ? cuerpo.motivo.trim() : ''
    return motivo.length >= 3 && motivo.length <= 500 ? motivo : null
}

const sinMotivo = (): RespuestaFixture => datosInvalidos([{ field: 'motivo', message: 'Escribe el motivo (al menos 3 caracteres)', rule: 'minLength' }])

// ── B5 · Anular depósito ──────────────────────────────────────────────────────────────────────

const anularDeposito: ManejadorFixture = (solicitud) => {
    const deposito = bd.depositos.find(d => d.id === idDe(solicitud))
    if (!deposito) {
        return noEncontrado('el depósito')
    }
    const motivo = motivoDe(cuerpoObjeto(solicitud))
    if (!motivo) {
        return sinMotivo()
    }
    if (deposito.anulado) {
        return problemaTipado(409, 'deposito_anulado', 'Conflicto', `El depósito ${deposito.boleta} ya está anulado`)
    }
    if (deposito.estado === 'acreditado') {
        return problemaTipado(409, 'deposito_acreditado', 'Conflicto', `El banco ya muestra el depósito ${deposito.boleta} (conciliado el ${deposito.acreditado_en ?? ''}). Para anularlo, primero anula esa conciliación.`)
    }
    if (deposito.diferencia_pendiente_id) {
        return problemaTipado(409, 'deposito_en_aprobacion', 'Depósito en una diferencia por aprobar', `El depósito ${deposito.id} está en la diferencia ${deposito.diferencia_pendiente_id} que espera aprobación: recházala primero`)
    }
    const turno = deposito.turno_id ? bd.turnos.find(t => t.id === deposito.turno_id) : undefined
    if (turno && turno.cerrado_en !== null) {
        return problemaTipado(409, 'turno_cerrado', 'Conflicto', `El depósito salió del turno ${turno.id}, que ya cerró: se corrige con un asiento de ajuste.`)
    }
    Object.assign(deposito, {
        anulado: true,
        anulado_en: ahora(),
        motivo_anulacion: motivo,
        anulado_por: usuarioId(solicitud),
        anulado_por_nombre: usuarioNombre(solicitud),
        asiento_reverso_id: siguienteId(bd.asientos),
    } satisfies Partial<Deposito>)
    registrarAccion(solicitud, 'cajas.anular_deposito', { tipo: 'deposito', id: deposito.id }, { motivo })
    return { status: 200, cuerpo: structuredClone(deposito) }
}

// ── B5 · Devolver saldo a favor ───────────────────────────────────────────────────────────────

/** Como `saldoAnticipos` de la API, menos lo ya devuelto: el saldo a favor del cliente en la empresa. */
export function saldoAFavor(clienteId: number, empresaId: number): Decimal {
    const pagado = bd.pagos
        .filter(p => p.cliente_id === clienteId && p.estado === 'registrado' && p.empresa_id === empresaId)
        .reduce((total, p) => total.plus(p.monto).minus(p.aplicaciones.reduce((suma, a) => suma.plus(a.monto), new Decimal(0))), new Decimal(0))
    return Decimal.max(pagado.minus(devueltoA(bd.devolucionesSaldo, clienteId, id => id === empresaId)), 0)
}

const devolverSaldo: ManejadorFixture = (solicitud) => {
    const clienteId = idDe(solicitud)
    const cliente = bd.clientes.find(c => c.id === clienteId)
    if (!cliente || clienteId === null) {
        return noEncontrado('el cliente')
    }
    const cuerpo = cuerpoObjeto(solicitud)
    const errores: NonNullable<Problem['errors']> = []
    const monto = typeof cuerpo.monto === 'string' && MONTO.test(cuerpo.monto) ? new Decimal(cuerpo.monto) : null
    if (!monto || monto.lte(0)) {
        errores.push({ field: 'monto', message: 'Mayor que 0 con hasta 2 decimales', rule: 'monto' })
    }
    if (cuerpo.metodo !== 'transferencia' && cuerpo.metodo !== 'cheque') {
        errores.push({ field: 'metodo', message: 'Transferencia o cheque', rule: 'enum' })
    }
    const referencia = typeof cuerpo.referencia === 'string' ? cuerpo.referencia.trim() : ''
    if (!referencia) {
        errores.push({ field: 'referencia', message: 'Obligatoria', rule: 'required' })
    }
    const motivo = motivoDe(cuerpo)
    if (!motivo) {
        errores.push({ field: 'motivo', message: 'Obligatorio', rule: 'required' })
    }
    const fecha = typeof cuerpo.fecha === 'string' && FECHA.test(cuerpo.fecha) ? cuerpo.fecha : HOY_FIXTURES
    if (fecha > HOY_FIXTURES) {
        errores.push({ field: 'fecha', message: 'No puede ser futura', rule: 'futuro' })
    }
    const cuentaBancaria = bd.cuentasBancarias.find(c => c.id === cuerpo.cuenta_bancaria_id)
    const empresaId = typeof cuerpo.empresa_id === 'number' ? cuerpo.empresa_id : (empresaActivaDe(solicitud) ?? cuentaBancaria?.empresa_id ?? 1)
    if (!cuentaBancaria || cuentaBancaria.empresa_id !== empresaId || !cuentaBancaria.activa) {
        errores.push({ field: 'cuenta_bancaria_id', message: 'Elige una cuenta bancaria activa de la empresa', rule: 'cuenta_bancaria' })
    }
    if (errores.length || !monto || !cuentaBancaria || !motivo) {
        return datosInvalidos(errores)
    }
    const disponible = saldoAFavor(clienteId, empresaId)
    if (monto.gt(disponible)) {
        return datosInvalidos([{ field: 'monto', message: `El saldo a favor del cliente en la empresa es ${disponible.toFixed(2)}`, rule: 'devolucion_excede_saldo' }])
    }
    const repetida = bd.devolucionesSaldo.find(d => d.estado === 'vigente' && d.metodo === cuerpo.metodo && d.cuenta_bancaria_id === cuentaBancaria.id && d.referencia.toLowerCase() === referencia.toLowerCase())
    if (repetida) {
        return problemaTipado(409, 'devolucion_duplicada', 'Conflicto', `La ${repetida.metodo === 'cheque' ? 'cheque' : 'transferencia'} ${referencia} ya está registrada en esta cuenta (devolución del ${repetida.fecha})`, [
            { field: 'referencia', message: `Ya está registrada en esta cuenta (devolución del ${repetida.fecha})`, rule: 'devolucion_duplicada' },
        ])
    }
    const nueva: DevolucionSaldo = {
        id: siguienteId(bd.devolucionesSaldo),
        empresa_id: empresaId,
        cliente_id: clienteId,
        cliente_nombre: cliente.nombre,
        cliente_codigo: cliente.codigo,
        monto: monto.toFixed(2),
        metodo: cuerpo.metodo === 'cheque' ? 'cheque' : 'transferencia',
        cuenta_bancaria_id: cuentaBancaria.id,
        cuenta_id: cuentaBancaria.cuenta_id,
        cuenta_codigo: cuentaBancaria.cuenta_codigo,
        cuenta_nombre: `${cuentaBancaria.banco_nombre} · ${cuentaBancaria.alias}`,
        referencia,
        motivo,
        fecha,
        asiento_id: siguienteId(bd.asientos),
        estado: 'vigente',
        anulada_en: null,
        motivo_anulacion: null,
        fuentes: bd.pagos
            .filter(p => p.cliente_id === clienteId && p.empresa_id === empresaId && p.estado === 'registrado' && p.aplicaciones.length === 0)
            .slice(0, 1)
            .map(p => ({ tipo: 'pago' as const, id: p.id, monto: monto.toFixed(2) })),
        registrado_por: usuarioId(solicitud),
        registrado_por_nombre: usuarioNombre(solicitud),
        created_at: ahora(),
    }
    bd.devolucionesSaldo.push(nueva)
    registrarAccion(solicitud, 'pagos.devolver_saldo', { tipo: 'cliente', id: clienteId }, cuerpo)
    return { status: 201, cuerpo: structuredClone(nueva) }
}

const anularDevolucion: ManejadorFixture = (solicitud) => {
    const devolucion = bd.devolucionesSaldo.find(d => d.id === idDe(solicitud))
    if (!devolucion) {
        return noEncontrado('la devolución')
    }
    const motivo = motivoDe(cuerpoObjeto(solicitud))
    if (!motivo) {
        return sinMotivo()
    }
    if (devolucion.estado === 'anulada') {
        return problemaTipado(409, 'devolucion_anulada', 'Conflicto', 'La devolución ya está anulada')
    }
    if (DEVOLUCIONES_CONCILIADAS.has(devolucion.id)) {
        return problemaTipado(409, 'devolucion_conciliada', 'Conflicto', `El estado de cuenta ya muestra la devolución ${devolucion.referencia}. Para anularla, primero anula esa conciliación.`)
    }
    Object.assign(devolucion, { estado: 'anulada', anulada_en: ahora(), motivo_anulacion: motivo } satisfies Partial<DevolucionSaldo>)
    registrarAccion(solicitud, 'pagos.anular_devolucion', { tipo: 'devolucion_saldo', id: devolucion.id }, { motivo })
    return { status: 200, cuerpo: structuredClone(devolucion) }
}

// ── B6 · Cartera a una fecha ──────────────────────────────────────────────────────────────────

/**
 * Corte pasado: lo que se debía ese día según el libro (`filtros.fuente = libro`), con `sin_factura`
 * (saldo que ninguna factura explica); corte de hoy: el de las facturas, sin esa columna.
 */
const carteraAlCorte: ManejadorFixture = async (solicitud) => {
    const original = rutasReportes['GET /api/v1/reportes/cartera-vencida']
    if (!original) {
        return noEncontrado('el reporte')
    }
    const respuesta = await original(solicitud)
    const formato = solicitud.query.get('formato')
    if (respuesta.status !== 200 || (formato !== null && formato !== 'json')) {
        return respuesta
    }
    const reporte = structuredClone(respuesta.cuerpo) as ReporteCartera
    const corte = solicitud.query.get('corte') ?? HOY_FIXTURES
    const historica = corte < HOY_FIXTURES && solicitud.query.get('saldo') !== 'actual'
    reporte.filtros = { ...reporte.filtros, corte, fuente: historica ? 'libro' : 'facturas' }
    if (!historica) {
        return { status: 200, cuerpo: reporte }
    }
    // Al corte: lo de después no cuenta. Los tramos se corren un mes y aparece el saldo sin factura.
    const filas: ReporteCartera['filas'] = reporte.filas.map(f => ({
        ...f,
        por_vencer: new Decimal(f.por_vencer).plus(f.dias_0_30).toFixed(2),
        dias_0_30: f.dias_31_60,
        dias_31_60: f.dias_61_90,
        dias_61_90: '0.00',
        vencido: new Decimal(f.dias_31_60).plus(f.dias_61_90).plus(f.dias_mas_90).toFixed(2),
        sin_factura: '0.00',
    }))
    if (!solicitud.query.get('cliente_id')) {
        filas.push({ grupo_id: CLIENTE_SALDO_A_FAVOR, grupo: 'Ferretería San José', facturas: 0, por_vencer: '0.00', dias_0_30: '0.00', dias_31_60: '0.00', dias_61_90: '0.00', dias_mas_90: '0.00', vencido: '0.00', total: '180.00', sin_factura: '180.00' })
    }
    const suma = (clave: 'por_vencer' | 'dias_0_30' | 'dias_31_60' | 'dias_61_90' | 'dias_mas_90' | 'vencido' | 'sin_factura') => filas.reduce((s, f) => s.plus(f[clave] ?? '0'), new Decimal(0))
    for (const fila of filas) {
        fila.total = new Decimal(fila.por_vencer).plus(fila.vencido).plus(fila.sin_factura ?? '0').toFixed(2)
    }
    reporte.filas = filas
    reporte.totales = {
        ...reporte.totales,
        facturas: filas.reduce((n, f) => n + f.facturas, 0),
        por_vencer: suma('por_vencer').toFixed(2),
        dias_0_30: suma('dias_0_30').toFixed(2),
        dias_31_60: suma('dias_31_60').toFixed(2),
        dias_61_90: suma('dias_61_90').toFixed(2),
        dias_mas_90: suma('dias_mas_90').toFixed(2),
        vencido: suma('vencido').toFixed(2),
        sin_factura: suma('sin_factura').toFixed(2),
        total: filas.reduce((s, f) => s.plus(f.total), new Decimal(0)).toFixed(2),
    }
    return { status: 200, cuerpo: reporte }
}

// ── B7 · Subcuentas de gasto e ingreso ────────────────────────────────────────────────────────

/** Grupos que admiten subcuentas: de gasto o ingreso, de agrupación y no la raíz (`4`, `5`). */
function admiteSubcuentas(cuenta: Cuenta): boolean {
    return (cuenta.tipo === 'gasto' || cuenta.tipo === 'ingreso') && !cuenta.imputable && cuenta.padre_id !== null
}

const crearCuenta: ManejadorFixture = (solicitud) => {
    const cuerpo = cuerpoObjeto(solicitud)
    const nombre = typeof cuerpo.nombre === 'string' ? cuerpo.nombre.trim() : ''
    if (nombre.length < 3 || nombre.length > 120) {
        return datosInvalidos([{ field: 'nombre', message: 'Mínimo 3 letras', rule: 'minLength' }])
    }
    const padre = bd.cuentas.find(c => c.id === cuerpo.padre_id)
    if (!padre) {
        return datosInvalidos([{ field: 'padre_id', message: 'El grupo no existe', rule: 'exists' }])
    }
    if (!admiteSubcuentas(padre)) {
        return problemaTipado(422, 'padre_no_admite_subcuentas', 'Regla de negocio', `${padre.codigo} ${padre.nombre} no admite subcuentas: elige un grupo de gastos o de ingresos.`, [
            { field: 'padre_id', message: 'Solo grupos de gastos o de ingresos', rule: 'padre_no_admite_subcuentas' },
        ])
    }
    const empresaId = typeof cuerpo.empresa_id === 'number' ? cuerpo.empresa_id : (empresaActivaDe(solicitud) ?? 1)
    const hermanas = bd.cuentas.filter(c => c.padre_id === padre.id && (c.empresa_id === null || c.empresa_id === undefined || c.empresa_id === empresaId))
    const igual = hermanas.find(c => c.nombre.toLowerCase() === nombre.toLowerCase())
    if (igual) {
        return problemaTipado(409, 'cuenta_duplicada', 'Conflicto', `Ya hay una cuenta con ese nombre en ${padre.codigo} (${igual.codigo}).`, [
            { field: 'nombre', message: `Ya hay una cuenta con ese nombre en ${padre.codigo} (${igual.codigo}).`, rule: 'cuenta_duplicada' },
        ])
    }
    const usados = bd.cuentas.filter(c => c.padre_id === padre.id).map(c => Number(c.codigo.split('.').pop()))
    const siguiente = Math.max(0, ...usados) + 1
    if (siguiente > 99) {
        return problemaTipado(422, 'sin_numeros_libres', 'Regla de negocio', `${padre.codigo} ya no tiene números libres.`)
    }
    const categoria = padre.tipo === 'gasto' && typeof cuerpo.categoria_fiscal === 'string' ? cuerpo.categoria_fiscal : null
    const momento = ahora()
    const nueva: Cuenta = {
        empresa_id: empresaId,
        id: siguienteId(bd.cuentas),
        codigo: `${padre.codigo}.${String(siguiente).padStart(2, '0')}`,
        nombre,
        tipo: padre.tipo,
        padre_id: padre.id,
        imputable: true,
        auxiliar_cliente: false,
        activa: true,
        pais: 'GT',
        naturaleza: padre.tipo === 'gasto' ? 'deudora' : 'acreedora',
        contracuenta: false,
        reinicia_anual: true,
        auxiliar_proveedor: false,
        categoria_fiscal: categoria,
        libro_inventario: false,
        categoria_flujo: 'operacion',
        interna: false,
        movimientos: 0,
        ultimo_movimiento: null,
        version: 1,
        created_at: momento,
        updated_at: momento,
    }
    bd.cuentas.push(nueva)
    registrarAccion(solicitud, 'libro.crear_cuenta', { tipo: 'cuenta', id: nueva.id }, cuerpo)
    return { status: 201, cuerpo: structuredClone(nueva) }
}

function cambiarActiva(activa: boolean): ManejadorFixture {
    return (solicitud) => {
        const cuenta = bd.cuentas.find(c => c.id === idDe(solicitud))
        if (!cuenta) {
            return noEncontrado('la cuenta')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== cuenta.version) {
            return problemaTipado(409, 'conflicto_version', 'Conflicto de versión', 'Otra persona cambió esta cuenta hace un momento. Vuelve a cargar.')
        }
        if (!cuenta.empresa_id) {
            return problemaTipado(422, 'cuenta_del_plan', 'Regla de negocio', 'Las cuentas del plan no se desactivan.')
        }
        if (!activa && new Decimal(SALDOS_ANIO_B7[cuenta.id] ?? '0').abs().gt(0)) {
            return problemaTipado(409, 'cuenta_con_saldo', 'Conflicto', `${cuenta.codigo} tiene saldo este año: se desactiva después del cierre del ejercicio.`)
        }
        Object.assign(cuenta, { activa, version: cuenta.version + 1, updated_at: ahora() } satisfies Partial<Cuenta>)
        registrarAccion(solicitud, activa ? 'libro.reactivar_cuenta' : 'libro.desactivar_cuenta', { tipo: 'cuenta', id: cuenta.id }, cuerpo)
        return { status: 200, cuerpo: structuredClone(cuenta) }
    }
}

function cero(): string {
    return '0.00'
}

/** Balance de comprobación: el saldo de cada cuenta en el periodo (los de B7 y los movimientos del diario). */
const comprobacion: ManejadorFixture = (solicitud) => {
    const desde = solicitud.query.get('desde') ?? `${HOY_FIXTURES.slice(0, 4)}-01-01`
    const hasta = solicitud.query.get('hasta') ?? HOY_FIXTURES
    const saldos = new Map<number, Decimal>()
    for (const asiento of bd.asientos.filter(a => a.fecha >= desde && a.fecha <= hasta)) {
        for (const m of asiento.movimientos) {
            saldos.set(m.cuenta_id, (saldos.get(m.cuenta_id) ?? new Decimal(0)).plus(m.debe).minus(m.haber))
        }
    }
    for (const [id, monto] of Object.entries(SALDOS_ANIO_B7)) {
        const cuenta = bd.cuentas.find(c => c.id === Number(id))
        saldos.set(Number(id), cuenta?.naturaleza === 'acreedora' ? new Decimal(monto).neg() : new Decimal(monto))
    }
    const cuentas = bd.cuentas.filter(c => c.imputable && saldos.has(c.id)).map((c) => {
        const saldo = saldos.get(c.id) ?? new Decimal(0)
        return {
            cuenta_id: c.id,
            codigo: c.codigo,
            nombre: c.nombre,
            tipo: c.tipo,
            nivel: c.codigo.split('.').length,
            padre_id: c.padre_id,
            imputable: true,
            saldo_inicial_deudor: cero(),
            saldo_inicial_acreedor: cero(),
            debe: saldo.gt(0) ? saldo.toFixed(2) : cero(),
            haber: saldo.lt(0) ? saldo.abs().toFixed(2) : cero(),
            saldo_final_deudor: saldo.gt(0) ? saldo.toFixed(2) : cero(),
            saldo_final_acreedor: saldo.lt(0) ? saldo.abs().toFixed(2) : cero(),
        }
    })
    const deudor = cuentas.reduce((s, c) => s.plus(c.saldo_final_deudor), new Decimal(0)).toFixed(2)
    const acreedor = cuentas.reduce((s, c) => s.plus(c.saldo_final_acreedor), new Decimal(0)).toFixed(2)
    const totales = { saldo_inicial_deudor: cero(), saldo_inicial_acreedor: cero(), debe: deudor, haber: acreedor, saldo_final_deudor: deudor, saldo_final_acreedor: acreedor, cuadra: deudor === acreedor }
    const empresa = bd.empresas.find(e => e.id === (empresaActivaDe(solicitud) ?? 1))
    const cuerpo: Schema<'BalanceComprobacion'> = {
        desde,
        hasta,
        sin_cierre_anual: solicitud.query.get('sin_cierre_anual') === 'true',
        consolidado: false,
        empresas: [{ empresa_id: empresa?.id ?? 1, nombre_comercial: empresa?.nombre_comercial ?? null, nit: empresa?.nit ?? null, cuentas, grupos: [], totales }],
        total: { cuentas, grupos: [], totales },
    }
    return { status: 200, cuerpo }
}

// ── B8 · Anticipos a proveedores ──────────────────────────────────────────────────────────────

/** Vuelve a calcular `aplicado` y `saldo` del anticipo desde sus aplicaciones vigentes. */
function recalcular(anticipo: AnticipoProveedor): void {
    const aplicado = anticipo.aplicaciones.filter(a => a.estado === 'vigente').reduce((s, a) => s.plus(a.monto), new Decimal(0))
    anticipo.aplicado = aplicado.toFixed(2)
    anticipo.saldo = anticipo.estado === 'anulado' ? '0.00' : new Decimal(anticipo.monto).minus(aplicado).toFixed(2)
}

const listarAnticipos: ManejadorFixture = (solicitud) => {
    const proveedor = numeroQuery(solicitud, 'proveedor_id')
    const estado = solicitud.query.get('estado')
    const conSaldo = solicitud.query.get('con_saldo') === 'true'
    const filas = deLaEmpresa(bd.anticiposProveedores, solicitud)
        .filter(a => proveedor === undefined || a.proveedor_id === proveedor)
        .filter(a => !estado || a.estado === estado)
        .filter(a => !conSaldo || new Decimal(a.saldo).gt(0))
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id)
    return { status: 200, cuerpo: paginar(structuredClone(filas), solicitud) }
}

const registrarAnticipo: ManejadorFixture = (solicitud) => {
    const cuerpo = cuerpoObjeto(solicitud)
    const proveedor = bd.proveedores.find(p => p.id === cuerpo.proveedor_id)
    const errores: NonNullable<Problem['errors']> = []
    if (!proveedor) {
        errores.push({ field: 'proveedor_id', message: 'Elige el proveedor', rule: 'exists' })
    }
    const monto = typeof cuerpo.monto === 'string' && MONTO.test(cuerpo.monto) ? new Decimal(cuerpo.monto) : null
    if (!monto || monto.lte(0)) {
        errores.push({ field: 'monto', message: 'Mayor que 0 con hasta 2 decimales', rule: 'monto' })
    }
    const fecha = typeof cuerpo.fecha === 'string' && FECHA.test(cuerpo.fecha) ? cuerpo.fecha : HOY_FIXTURES
    if (fecha > HOY_FIXTURES) {
        errores.push({ field: 'fecha', message: 'No puede ser futura', rule: 'futuro' })
    }
    let cuentaId = 0
    let cuentaCodigo = ''
    if (cuerpo.metodo === 'cuenta_bancaria') {
        const cuenta = bd.cuentasBancarias.find(c => c.id === cuerpo.cuenta_bancaria_id)
        if (!cuenta) {
            errores.push({ field: 'cuenta_bancaria_id', message: 'Elige la cuenta bancaria', rule: 'required' })
        }
        else if (proveedor && cuenta.empresa_id !== proveedor.empresa_id) {
            errores.push({ field: 'cuenta_bancaria_id', message: 'La cuenta es de otra empresa', rule: 'cuenta_de_otra_empresa' })
        }
        cuentaId = cuenta?.cuenta_id ?? 0
        cuentaCodigo = cuenta?.cuenta_codigo ?? ''
    }
    else if (cuerpo.metodo === 'banco') {
        if (typeof cuerpo.banco_id !== 'number') {
            errores.push({ field: 'banco_id', message: 'Elige el banco', rule: 'required' })
        }
        cuentaId = 6
        cuentaCodigo = '1.1.02.01'
    }
    else if (cuerpo.metodo === 'caja') {
        // La API lo permite desde el turno abierto; el panel no lo ofrece (decisión del PM, N2).
        errores.push({ field: 'metodo', message: 'Elige banco o cuenta bancaria', rule: 'enum' })
    }
    else {
        errores.push({ field: 'metodo', message: 'Elige de dónde sale el dinero', rule: 'enum' })
    }
    if (errores.length || !proveedor || !monto) {
        return datosInvalidos(errores)
    }
    const nuevo: AnticipoProveedor = {
        id: siguienteId(bd.anticiposProveedores),
        empresa_id: proveedor.empresa_id,
        proveedor_id: proveedor.id,
        proveedor_nombre: proveedor.nombre,
        fecha,
        metodo: cuerpo.metodo === 'banco' ? 'banco' : 'cuenta_bancaria',
        caja_id: null,
        turno_id: null,
        banco_id: cuerpo.metodo === 'banco' && typeof cuerpo.banco_id === 'number' ? cuerpo.banco_id : null,
        cuenta_bancaria_id: cuerpo.metodo === 'cuenta_bancaria' && typeof cuerpo.cuenta_bancaria_id === 'number' ? cuerpo.cuenta_bancaria_id : null,
        cuenta_id: cuentaId,
        cuenta_codigo: cuentaCodigo,
        monto: monto.toFixed(2),
        saldo: monto.toFixed(2),
        aplicado: '0.00',
        referencia: typeof cuerpo.referencia === 'string' && cuerpo.referencia.trim() ? cuerpo.referencia.trim() : null,
        descripcion: typeof cuerpo.descripcion === 'string' && cuerpo.descripcion.trim() ? cuerpo.descripcion.trim() : null,
        asiento_id: siguienteId(bd.asientos),
        estado: 'vigente',
        anulado_en: null,
        motivo_anulacion: null,
        asiento_reverso_id: null,
        registrado_por: usuarioId(solicitud),
        registrado_por_nombre: usuarioNombre(solicitud),
        created_at: ahora(),
        aplicaciones: [],
    }
    bd.anticiposProveedores.push(nuevo)
    registrarAccion(solicitud, 'compras.registrar_anticipo', { tipo: 'anticipo_proveedor', id: nuevo.id }, cuerpo)
    return { status: 201, cuerpo: structuredClone(nuevo) }
}

/** Compras del proveedor con saldo, en el orden en que se aplica: las pedidas primero, luego la más vieja. */
function comprasConSaldo(anticipo: AnticipoProveedor) {
    return bd.compras
        .filter(c => c.proveedor_id === anticipo.proveedor_id && c.empresa_id === anticipo.empresa_id && c.estado === 'vigente' && new Decimal(c.saldo).gt(0))
        .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id)
}

const aplicarAnticipo: ManejadorFixture = (solicitud) => {
    const anticipo = bd.anticiposProveedores.find(a => a.id === idDe(solicitud))
    if (!anticipo) {
        return noEncontrado('el anticipo')
    }
    if (anticipo.estado === 'anulado') {
        return problemaTipado(409, 'anticipo_anulado', 'Conflicto', 'El anticipo está anulado')
    }
    const saldo = new Decimal(anticipo.saldo)
    if (saldo.lte(0)) {
        return problemaTipado(422, 'anticipo_sin_saldo', 'Regla de negocio', 'El anticipo ya no tiene saldo por aplicar')
    }
    const disponibles = comprasConSaldo(anticipo)
    if (!disponibles.length) {
        return problemaTipado(422, 'proveedor_sin_compras', 'Regla de negocio', `${anticipo.proveedor_nombre} no tiene compras por pagar`)
    }
    const cuerpo = cuerpoObjeto(solicitud)
    const pedidas = Array.isArray(cuerpo.compras) ? cuerpo.compras.filter((id): id is number => typeof id === 'number') : []
    const ordenadas = [...disponibles.filter(c => pedidas.includes(c.id)).sort((a, b) => pedidas.indexOf(a.id) - pedidas.indexOf(b.id)), ...disponibles.filter(c => !pedidas.includes(c.id))]
    let restante = typeof cuerpo.monto === 'string' && MONTO.test(cuerpo.monto) ? Decimal.min(new Decimal(cuerpo.monto), saldo) : saldo
    const fecha = typeof cuerpo.fecha === 'string' && FECHA.test(cuerpo.fecha) ? cuerpo.fecha : HOY_FIXTURES
    if (fecha < anticipo.fecha) {
        return problemaTipado(422, 'aplicacion_anterior', 'Regla de negocio', 'La aplicación no puede ser antes del anticipo', [{ field: 'fecha', message: 'No antes del anticipo ni de la compra', rule: 'aplicacion_anterior' }])
    }
    for (const compra of ordenadas) {
        if (restante.lte(0)) {
            break
        }
        const parte = Decimal.min(restante, compra.saldo)
        compra.saldo = new Decimal(compra.saldo).minus(parte).toFixed(2)
        anticipo.aplicaciones.push({
            id: Math.max(0, ...bd.anticiposProveedores.flatMap(a => a.aplicaciones.map(x => x.id))) + 1,
            compra_id: compra.id,
            documento: `${compra.tipo_documento} ${compra.serie ?? ''}-${compra.numero}`.replace(' -', ' '),
            fecha,
            monto: parte.toFixed(2),
            estado: 'vigente',
            anulado_en: null,
            motivo_anulacion: null,
            asiento_id: siguienteId(bd.asientos),
            asiento_reverso_id: null,
        })
        restante = restante.minus(parte)
    }
    recalcular(anticipo)
    registrarAccion(solicitud, 'compras.aplicar_anticipo', { tipo: 'anticipo_proveedor', id: anticipo.id }, cuerpo)
    return { status: 200, cuerpo: structuredClone(anticipo) }
}

const anularAnticipo: ManejadorFixture = (solicitud) => {
    const anticipo = bd.anticiposProveedores.find(a => a.id === idDe(solicitud))
    if (!anticipo) {
        return noEncontrado('el anticipo')
    }
    const motivo = motivoDe(cuerpoObjeto(solicitud))
    if (!motivo) {
        return sinMotivo()
    }
    if (anticipo.estado === 'anulado') {
        return problemaTipado(409, 'anticipo_anulado', 'Conflicto', 'El anticipo ya está anulado')
    }
    const vigente = anticipo.aplicaciones.find(a => a.estado === 'vigente')
    if (vigente) {
        return problemaTipado(409, 'anticipo_aplicado', 'Conflicto', `Está aplicado a ${vigente.documento}. Deshaz antes esa aplicación.`)
    }
    Object.assign(anticipo, { estado: 'anulado', anulado_en: ahora(), motivo_anulacion: motivo, asiento_reverso_id: siguienteId(bd.asientos) } satisfies Partial<AnticipoProveedor>)
    recalcular(anticipo)
    registrarAccion(solicitud, 'compras.anular_anticipo', { tipo: 'anticipo_proveedor', id: anticipo.id }, { motivo })
    return { status: 200, cuerpo: structuredClone(anticipo) }
}

const anularAplicacion: ManejadorFixture = (solicitud) => {
    const id = idDe(solicitud)
    const anticipo = bd.anticiposProveedores.find(a => a.aplicaciones.some(x => x.id === id))
    const aplicacion = anticipo?.aplicaciones.find(x => x.id === id)
    if (!anticipo || !aplicacion) {
        return noEncontrado('la aplicación')
    }
    const motivo = motivoDe(cuerpoObjeto(solicitud))
    if (!motivo) {
        return sinMotivo()
    }
    if (aplicacion.estado === 'anulada') {
        return problemaTipado(409, 'aplicacion_anulada', 'Conflicto', 'La aplicación ya está deshecha')
    }
    Object.assign(aplicacion, { estado: 'anulada', anulado_en: ahora(), motivo_anulacion: motivo, asiento_reverso_id: siguienteId(bd.asientos) })
    const compra = bd.compras.find(c => c.id === aplicacion.compra_id)
    if (compra) {
        compra.saldo = new Decimal(compra.saldo).plus(aplicacion.monto).toFixed(2)
    }
    recalcular(anticipo)
    registrarAccion(solicitud, 'compras.anular_aplicacion_anticipo', { tipo: 'anticipo_proveedor', id: anticipo.id }, { motivo, aplicacion_id: aplicacion.id })
    return { status: 200, cuerpo: structuredClone(anticipo) }
}

// ── B10 · Constancias por recibir y retenciones del cliente ───────────────────────────────────

const listarPorRecibir: ManejadorFixture = (solicitud) => {
    const estado = solicitud.query.get('estado') ?? 'por_recibir'
    const impuesto = solicitud.query.get('impuesto')
    const cliente = numeroQuery(solicitud, 'cliente_id')
    const filas = deLaEmpresa(bd.constanciasPorRecibir, solicitud)
        .filter(c => estado === 'todas' || c.estado === estado)
        .filter(c => !impuesto || c.impuesto === impuesto)
        .filter(c => cliente === undefined || c.cliente_id === cliente)
        .map(c => ({ ...c, dias: c.estado === 'por_recibir' ? diasEntre(c.fecha_pago, HOY_FIXTURES) : c.dias }))
        .sort((a, b) => b.dias - a.dias || a.id - b.id)
    return { status: 200, cuerpo: paginar(structuredClone(filas), solicitud) }
}

const marcarRecibida: ManejadorFixture = (solicitud) => {
    const constancia = bd.constanciasPorRecibir.find(c => c.id === idDe(solicitud))
    if (!constancia) {
        return noEncontrado('la constancia por recibir')
    }
    const cuerpo = cuerpoObjeto(solicitud)
    const numero = typeof cuerpo.numero === 'string' ? cuerpo.numero.trim() : ''
    if (!numero || numero.length > 60) {
        return datosInvalidos([{ field: 'numero', message: 'Escribe el número de la constancia', rule: 'required' }])
    }
    const fecha = typeof cuerpo.fecha === 'string' && FECHA.test(cuerpo.fecha) ? cuerpo.fecha : HOY_FIXTURES
    if (constancia.estado === 'anulada') {
        return problemaTipado(409, 'pago_anulado', 'Conflicto', 'El pago se anuló: la constancia por recibir se anuló con él')
    }
    if (constancia.estado === 'recibida') {
        return problemaTipado(409, 'constancia_ya_recibida', 'Conflicto', `Ya se marcó recibida (${constancia.numero ?? ''})`)
    }
    const repetida = bd.constanciasPorRecibir.find(c => c.id !== constancia.id && c.estado === 'recibida' && c.impuesto === constancia.impuesto && c.numero?.toLowerCase() === numero.toLowerCase())
    if (repetida) {
        return problemaTipado(409, 'constancia_duplicada', 'Conflicto', `Ese número ya está registrado (${repetida.cliente_nombre ?? 'otro cliente'}, ${repetida.recibida_en ?? ''})`, [
            { field: 'numero', message: `Ese número ya está registrado (${repetida.cliente_nombre ?? 'otro cliente'}, ${repetida.recibida_en ?? ''}).`, rule: 'constancia_duplicada' },
        ])
    }
    Object.assign(constancia, { estado: 'recibida', numero, recibida_en: fecha, constancia_id: siguienteId(bd.constanciasPorRecibir) + 100 })
    registrarAccion(solicitud, 'constancias.marcar_recibida', { tipo: 'constancia_por_recibir', id: constancia.id }, cuerpo)
    return { status: 200, cuerpo: structuredClone(constancia) }
}

/** El cliente agente retenedor de IVA retiene el 4.8 % de la base (IVA de servicios); los demás no retienen. */
const retencionesCliente: ManejadorFixture = (solicitud) => {
    const clienteId = idDe(solicitud)
    if (!bd.clientes.some(c => c.id === clienteId)) {
        return noEncontrado('el cliente')
    }
    const totalTexto = solicitud.query.get('total') ?? '0'
    const total = MONTO.test(totalTexto) ? new Decimal(totalTexto) : new Decimal(0)
    const retiene = clienteId === CLIENTE_RETENEDOR
    const base = total.div('1.12').toDecimalPlaces(2)
    const monto = base.times('0.048').toDecimalPlaces(2)
    const cuerpo: Schema<'PerfilFiscalFactura'> = retiene
        ? {
                tipo_impuesto: 'agente_retenedor_iva',
                retiene_isr: false,
                exento_aplicado: false,
                motivo_exento: null,
                regimen: 'general',
                retenciones: [{ impuesto: 'iva', codigo: 'RET_IVA_ESP', base: base.toFixed(2), tasa: '4.80', monto: monto.toFixed(2) }],
                sin_retencion: [{ impuesto: 'isr', motivo: 'cliente_no_retiene' }],
                total_retenciones: monto.toFixed(2),
                a_recibir: total.minus(monto).toFixed(2),
            }
        : {
                tipo_impuesto: 'normal',
                retiene_isr: false,
                exento_aplicado: false,
                motivo_exento: null,
                regimen: 'general',
                retenciones: [],
                sin_retencion: [{ impuesto: 'iva', motivo: 'cliente_no_retiene' }, { impuesto: 'isr', motivo: 'cliente_no_retiene' }],
                total_retenciones: '0.00',
                a_recibir: total.toFixed(2),
            }
    return { status: 200, cuerpo }
}

export const rutasContaB5b10: RutasFixture = {
    'POST /api/v1/depositos/:id/anular': conPermiso('cajas.anular_deposito', conIdempotencia(anularDeposito)),

    'GET /api/v1/devoluciones-saldo': conPermiso('pagos.ver', (solicitud) => {
        const cliente = numeroQuery(solicitud, 'cliente_id')
        const estado = solicitud.query.get('estado')
        const filas = deLaEmpresa(bd.devolucionesSaldo, solicitud)
            .filter(d => cliente === undefined || d.cliente_id === cliente)
            .filter(d => !estado || d.estado === estado)
            .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id)
        return { status: 200, cuerpo: paginar(structuredClone(filas), solicitud) }
    }),
    'GET /api/v1/devoluciones-saldo/:id': conPermiso('pagos.ver', (solicitud) => {
        const devolucion = bd.devolucionesSaldo.find(d => d.id === idDe(solicitud))
        return devolucion ? { status: 200, cuerpo: structuredClone(devolucion) } : noEncontrado('la devolución')
    }),
    'POST /api/v1/clientes/:id/devolver-saldo': conPermiso('pagos.devolver_saldo', conIdempotencia(devolverSaldo)),
    'POST /api/v1/devoluciones-saldo/:id/anular': conPermiso('pagos.anular_devolucion', conIdempotencia(anularDevolucion)),

    'GET /api/v1/reportes/cartera-vencida': carteraAlCorte,

    'POST /api/v1/libro/cuentas': conPermiso('libro.crear_cuenta', conIdempotencia(crearCuenta)),
    'POST /api/v1/libro/cuentas/:id/desactivar': conPermiso('libro.desactivar_cuenta', conIdempotencia(cambiarActiva(false))),
    'POST /api/v1/libro/cuentas/:id/reactivar': conPermiso('libro.reactivar_cuenta', conIdempotencia(cambiarActiva(true))),
    'GET /api/v1/libro/comprobacion': conPermiso('libro.ver', comprobacion),

    'GET /api/v1/anticipos-proveedores': conPermiso('compras.ver', listarAnticipos),
    'GET /api/v1/anticipos-proveedores/:id': conPermiso('compras.ver', (solicitud) => {
        const anticipo = bd.anticiposProveedores.find(a => a.id === idDe(solicitud))
        return anticipo ? { status: 200, cuerpo: structuredClone(anticipo) } : noEncontrado('el anticipo')
    }),
    'POST /api/v1/anticipos-proveedores': conPermiso('compras.registrar_anticipo', conIdempotencia(registrarAnticipo)),
    'POST /api/v1/anticipos-proveedores/:id/aplicar': conPermiso('compras.aplicar_anticipo', conIdempotencia(aplicarAnticipo)),
    'POST /api/v1/anticipos-proveedores/:id/anular': conPermiso('compras.anular_anticipo', conIdempotencia(anularAnticipo)),
    'POST /api/v1/anticipos-proveedores/aplicaciones/:id/anular': conPermiso('compras.anular_aplicacion_anticipo', conIdempotencia(anularAplicacion)),

    'GET /api/v1/constancias/por-recibir': conPermiso('compras.ver', listarPorRecibir),
    'POST /api/v1/constancias/por-recibir/:id/recibir': conPermiso('constancias.marcar_recibida', conIdempotencia(marcarRecibida)),

    'GET /api/v1/clientes/:id/perfil-fiscal/retenciones': conPermiso('clientes.ver', retencionesCliente),
}
