import type { Problem, Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import type { RespuestaFixture, RutasFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ajustesDe, certificaAlEmitir, fondoFijoDeCaja, problemaReceptor, registrarEntregaDelCierre } from './efectivo'
import { avisoSinFactura } from './recibos'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, empresaActivaDe, idDe, noEncontrado, paginar, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'

type Turno = Schema<'CajaTurno'>

const MONTO = /^\d{1,12}(\.\d{1,2})?$/

/** Como `Conflicto` de la API (`abrirCaja`/`cerrarCaja`): 409 con `type` `urn:argosisp:problema:<codigo>`. */
function conflicto(codigo: string, titulo: string, detalle: string): RespuestaFixture {
    const cuerpo: Problem = { type: `urn:argosisp:problema:${codigo}`, title: titulo, status: 409, detail: detalle }
    return { status: 409, cuerpo }
}

/**
 * Lo que la caja debería tener al cerrar, como `CerrarCaja` (A3): fondo inicial + cobros en
 * efectivo del turno (método `caja`, no anulados) − egresos en efectivo vigentes del turno −
 * depósitos al banco del turno (fase 4, `cajas.depositar`).
 */
export function esperadoDelTurno(turno: Turno): Decimal {
    const cobrado = bd.pagos
        .filter(p => p.caja_id === turno.caja_id && p.metodo === 'caja' && p.estado !== 'anulado')
        .filter(p => p.created_at >= turno.abierto_en && (turno.cerrado_en === null || p.created_at <= turno.cerrado_en))
        .reduce((suma, p) => suma.plus(p.monto), new Decimal(turno.fondo_inicial))
    const sinEgresos = bd.egresos
        .filter(e => e.turno_id === turno.id && e.metodo === 'caja' && e.estado === 'registrado')
        .reduce((suma, e) => suma.minus(e.monto), cobrado)
    return bd.depositos
        .filter(d => d.turno_id === turno.id && !d.anulado)
        .reduce((suma, d) => suma.minus(d.monto), sinEgresos)
}

type Denominacion = NonNullable<Turno['denominaciones']>[number]['valor']
type MotivoApertura = NonNullable<Turno['motivo_apertura']>
const MOTIVOS: MotivoApertura[] = ['falto_al_cerrar', 'se_tomo_cambio', 'error_al_contar', 'otro']
const NOMBRES_MOTIVO: Record<MotivoApertura, string> = {
    falto_al_cerrar: 'Faltó al cerrar el turno anterior',
    se_tomo_cambio: 'Se tomó cambio',
    error_al_contar: 'Error al contar',
    otro: 'Otro',
}

function nombreDeUsuario(id: number | null | undefined): string | null {
    return id ? bd.usuarios.find(u => u.id === id)?.nombre ?? null : null
}

function turnoAbiertoDe(caja: Schema<'Caja'>): Turno | null {
    const turno = bd.turnos.find(t => t.caja_id === caja.id && t.cerrado_en === null && t.id === caja.turno_abierto_id)
    return turno ? { ...turno, abierto_por_nombre: turno.abierto_por_nombre ?? nombreDeUsuario(turno.abierto_por) } : null
}

/** `AperturaCaja` como `aperturaDeCaja` (A3). */
export function aperturaDe(caja: Schema<'Caja'>): Schema<'AperturaCaja'> {
    const anterior = bd.turnos.filter(t => t.caja_id === caja.id && t.cerrado_en !== null).sort((a, b) => b.id - a.id)[0]
    const fondoFijo = fondoFijoDeCaja(caja).toFixed(2)
    const abierto = turnoAbiertoDe(caja)
    const recibe = anterior?.entregado_a ?? null
    return {
        caja_id: caja.id,
        caja_nombre: caja.nombre,
        empresa_id: caja.empresa_id ?? 1,
        activa: caja.activa,
        fondo_esperado: anterior ? new Decimal(anterior.fondo_siguiente ?? anterior.contado ?? '0').toFixed(2) : fondoFijo,
        origen: anterior ? 'turno_anterior' : 'fondo_fijo',
        turno_anterior: anterior?.cerrado_en
            ? {
                    id: anterior.id,
                    cerrado_por: anterior.cerrado_por ?? null,
                    cerrado_por_nombre: anterior.cerrado_por_nombre ?? nombreDeUsuario(anterior.cerrado_por),
                    cerrado_en: anterior.cerrado_en,
                    fondo_siguiente: new Decimal(anterior.fondo_siguiente ?? anterior.contado ?? '0').toFixed(2),
                    entrega_recibe_id: recibe,
                    entrega_recibe_nombre: anterior.entregado_a_nombre ?? nombreDeUsuario(recibe),
                }
            : null,
        fondo_fijo: fondoFijo,
        turno_abierto: abierto
            ? { id: abierto.id, abierto_por: abierto.abierto_por ?? null, abierto_por_nombre: abierto.abierto_por_nombre ?? null, abierto_en: abierto.abierto_en }
            : null,
        motivos: MOTIVOS.map(codigo => ({ codigo, nombre: NOMBRES_MOTIVO[codigo] })),
    }
}

type Monto = { cantidad: number, monto: string }

function sumar(filas: readonly { monto: string }[]): Monto {
    return { cantidad: filas.length, monto: filas.reduce((suma, f) => suma.plus(f.monto), new Decimal(0)).toFixed(2) }
}

/** `ResumenTurnoCaja` del turno abierto: la misma regla que `esperadoDelTurno`. */
export function resumenDelTurno(caja: Schema<'Caja'>, turno: Turno): Schema<'ResumenTurnoCaja'> {
    const delTurno = (p: Schema<'Pago'>) => p.estado !== 'anulado' && p.created_at >= turno.abierto_en
    const efectivo = bd.pagos.filter(p => delTurno(p) && p.caja_id === caja.id && p.metodo === 'caja')
    const otros = bd.pagos.filter(p => delTurno(p) && p.metodo !== 'caja' && p.metodo !== 'pasarela' && turno.abierto_por !== null && p.registrado_por === turno.abierto_por)
    const egresos = bd.egresos.filter(e => e.turno_id === turno.id && e.metodo === 'caja' && e.estado === 'registrado')
    const depositos = bd.depositos.filter(d => d.turno_id === turno.id && !d.anulado)
    const metodos = new Map<string, Schema<'Pago'>[]>()
    for (const pago of [...efectivo, ...otros]) {
        metodos.set(pago.metodo, [...(metodos.get(pago.metodo) ?? []), pago])
    }
    const salidas = [...egresos, ...depositos]
    return {
        caja_id: caja.id,
        caja_nombre: caja.nombre,
        empresa_id: caja.empresa_id ?? 1,
        turno_id: turno.id,
        abierto_en: turno.abierto_en,
        abierto_por: turno.abierto_por ?? null,
        abierto_por_nombre: turno.abierto_por_nombre ?? bd.usuarios.find(u => u.id === turno.abierto_por)?.nombre ?? null,
        cerrado_en: null,
        fondo_inicial: turno.fondo_inicial,
        fondo_esperado: turno.fondo_esperado ?? null,
        diferencia_apertura: turno.diferencia_apertura ?? null,
        motivo_apertura: turno.motivo_apertura ?? null,
        nota_apertura: turno.nota_apertura ?? null,
        denominaciones_apertura: turno.denominaciones_apertura ?? null,
        cobros: {
            ...sumar([...efectivo, ...otros]),
            por_metodo: [...metodos.entries()].map(([metodo, filas]) => ({ metodo, ...sumar(filas) })),
        },
        efectivo_cobrado: sumar(efectivo),
        otros_medios: sumar(otros),
        ingresos: { ...sumar(efectivo), cobros_efectivo: sumar(efectivo) },
        retiros: { ...sumar(salidas), egresos: sumar(egresos), depositos: sumar(depositos), pagos_proveedores: { cantidad: 0, monto: '0.00' } },
        esperado: esperadoDelTurno(turno).toFixed(2),
    }
}

/** Cajas y turnos (hoy 501 en la API: A3 los implementa el día 4). */
export const rutasCajas: RutasFixture = {
    /**
     * Alta de caja como `CrearCaja` (A3): de `empresa_id` o de la activa (422 empresa_requerida,
     * 403 empresa_no_permitida), nombre único por empresa (409 caja_duplicada) y su subcuenta
     * 1.1.01.NN marcada con la empresa.
     */
    'POST /api/v1/cajas': conPermiso('cajas.crear', conIdempotencia((solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const nombre = typeof cuerpo.nombre === 'string' ? cuerpo.nombre.trim() : ''
        if (nombre.length < 2 || nombre.length > 80) {
            return datosInvalidos([{ field: 'nombre', message: 'El nombre lleva de 2 a 80 caracteres', rule: nombre.length < 2 ? 'minLength' : 'maxLength' }])
        }
        const cajeroId = typeof cuerpo.cajero_id === 'number' ? cuerpo.cajero_id : null
        if (cajeroId !== null && !bd.usuarios.some(u => u.id === cajeroId)) {
            return datosInvalidos([{ field: 'cajero_id', message: `El usuario ${cajeroId} no existe`, rule: 'exists' }])
        }
        const empresaId = typeof cuerpo.empresa_id === 'number' ? cuerpo.empresa_id : empresaActivaDe(solicitud)
        if (empresaId === null) {
            return problemaTipado(422, 'empresa_requerida', 'Empresa requerida', 'Elige la empresa de la caja')
        }
        const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
        if (!bd.empresas.some(e => e.id === empresaId && e.activa) || !(usuario?.alcance_global || (usuario?.empresas ?? []).some(e => e.id === empresaId))) {
            return problemaTipado(403, 'empresa_no_permitida', 'Empresa no permitida', `No tienes acceso a la empresa ${empresaId}`)
        }
        const tipo = cuerpo.tipo === 'gastos' ? 'gastos' : 'cobros'
        // Decisión 6 del PM (30 nov 2026): la caja chica siempre tiene encargado.
        if (tipo === 'gastos' && cajeroId === null) {
            return datosInvalidos([{ field: 'cajero_id', message: 'La caja chica siempre tiene encargado', rule: 'required' }])
        }
        const fondoFijo = typeof cuerpo.fondo_fijo === 'string' && cuerpo.fondo_fijo ? cuerpo.fondo_fijo : null
        if (fondoFijo !== null && !MONTO.test(fondoFijo)) {
            return datosInvalidos([{ field: 'fondo_fijo', message: 'Monto con hasta 2 decimales, sin comas', rule: 'regex' }])
        }
        const fiscal = cuerpo.fiscal !== false
        const usuarios = Array.isArray(cuerpo.usuarios) ? cuerpo.usuarios.filter((u): u is number => typeof u === 'number').sort((a, b) => a - b) : []
        const repetida = bd.cajas.find(c => c.empresa_id === empresaId && c.nombre === nombre)
        if (repetida) {
            return conflicto('caja_duplicada', 'Caja duplicada', `La empresa ${empresaId} ya tiene una caja "${nombre}" (${repetida.id})`)
        }
        const momento = ahora()
        const hijas = bd.cuentas.filter(c => c.codigo.startsWith('1.1.01.'))
        const siguiente = Math.max(0, ...hijas.map(c => Number(c.codigo.split('.').at(-1)))) + 1
        const cuenta: Schema<'Cuenta'> = {
            id: siguienteId(bd.cuentas),
            codigo: `1.1.01.${String(siguiente).padStart(2, '0')}`,
            nombre: `Caja · ${nombre}`,
            tipo: 'activo',
            padre_id: bd.cuentas.find(c => c.codigo === '1.1.01')?.id ?? null,
            imputable: true,
            auxiliar_cliente: false,
            empresa_id: empresaId,
            activa: true,
            version: 1,
            created_at: momento,
            updated_at: momento,
        }
        bd.cuentas.push(cuenta)
        const caja: Schema<'Caja'> = {
            id: siguienteId(bd.cajas),
            empresa_id: empresaId,
            nombre,
            cajero_id: cajeroId,
            cajero_nombre: bd.usuarios.find(u => u.id === cajeroId)?.nombre ?? null,
            cuenta_id: cuenta.id,
            activa: true,
            turno_abierto_id: null,
            turno_abierto_por: null,
            turno_abierto_por_nombre: null,
            formato_recibo: 'pos_80',
            formato_factura: 'carta',
            tipo,
            fondo_fijo: fondoFijo === null ? null : new Decimal(fondoFijo).toFixed(2),
            fiscal,
            usuarios,
            aviso_sin_factura: null,
            certifica_al_emitir: certificaAlEmitir(empresaId),
            ultimo_cierre: null,
            fondo_fijo_efectivo: fondoFijo === null ? (tipo === 'gastos' ? ajustesDe(empresaId).fondo_caja_chica : ajustesDe(empresaId).fondo_cobros) : new Decimal(fondoFijo).toFixed(2),
            version: 1,
            created_at: momento,
            updated_at: momento,
        }
        caja.aviso_sin_factura = avisoSinFactura(caja)
        bd.cajas.push(caja)
        registrarAccion(solicitud, 'cajas.crear', { tipo: 'caja', id: caja.id }, { nombre, cajero_id: cajeroId, empresa_id: empresaId, tipo, fondo_fijo: fondoFijo, fiscal, usuarios })
        return { status: 201, cuerpo: caja }
    })),

    'GET /api/v1/cajas/:id/turnos': conPermiso('cajas.ver', (solicitud) => {
        const caja = bd.cajas.find(c => c.id === idDe(solicitud))
        if (!caja) {
            return noEncontrado('la caja')
        }
        const filas = bd.turnos.filter(t => t.caja_id === caja.id).sort((a, b) => b.id - a.id)
        return { status: 200, cuerpo: paginar(filas, solicitud) }
    }),

    /**
     * Lo que debe haber al abrir, como `aperturaDeCaja` (A3, diseño «Abrir y cerrar caja», 16 dic):
     * lo que dejó el último turno cerrado (`fondo_siguiente`, o todo lo contado si se cerró sin
     * entrega) o, en el primer turno, el fondo fijo; si ya está abierta, quién y desde cuándo.
     */
    'GET /api/v1/cajas/:id/apertura': conPermiso('cajas.abrir', (solicitud) => {
        const caja = bd.cajas.find(c => c.id === idDe(solicitud))
        if (!caja) {
            return noEncontrado('la caja')
        }
        if (caja.tipo === 'gastos') {
            return problemaTipado(422, 'caja_chica_sin_turno', 'Regla de negocio', `La caja ${caja.id} es una caja chica: no abre turnos (registra gastos, repón y cuenta)`)
        }
        return { status: 200, cuerpo: aperturaDe(caja) }
    }),

    'POST /api/v1/cajas/:id/abrir': conPermiso('cajas.abrir', conIdempotencia((solicitud) => {
        const caja = bd.cajas.find(c => c.id === idDe(solicitud))
        if (!caja) {
            return noEncontrado('la caja')
        }
        const { fondo_inicial: fondo, denominaciones, motivo, nota } = cuerpoObjeto(solicitud)
        if (fondo !== undefined && fondo !== null && (typeof fondo !== 'string' || !MONTO.test(fondo))) {
            return datosInvalidos([{ field: 'fondo_inicial', message: 'Monto con hasta 2 decimales, sin comas', rule: 'regex' }])
        }
        const conteo = Array.isArray(denominaciones) ? denominaciones as { valor: Denominacion, cantidad: number }[] : null
        const sumaConteo = conteo && conteo.length ? conteo.reduce((suma, d) => suma.plus(new Decimal(d.valor).times(d.cantidad)), new Decimal(0)) : null
        if (typeof fondo === 'string' && sumaConteo && !sumaConteo.equals(fondo)) {
            return datosInvalidos([{ field: 'denominaciones', message: 'La suma de las denominaciones no coincide con el fondo inicial', rule: 'denominaciones' }])
        }
        const abierto = turnoAbiertoDe(caja)
        if (abierto) {
            const quien = abierto.abierto_por_nombre ?? 'otra persona'
            return {
                status: 409,
                cuerpo: {
                    type: 'urn:argosisp:problema:turno_abierto',
                    title: 'Turno abierto',
                    status: 409,
                    detail: `La caja ${caja.id} ya la abrió ${quien} (turno ${abierto.id}); no se guardó nada`,
                    errors: [
                        { field: 'abierto_por_nombre', message: quien, rule: 'abierto' },
                        { field: 'abierto_en', message: abierto.abierto_en, rule: 'abierto' },
                    ],
                    turno_id: abierto.id,
                    abierto_por: abierto.abierto_por,
                    abierto_por_nombre: abierto.abierto_por_nombre,
                    abierto_en: abierto.abierto_en,
                },
            }
        }
        const esperado = new Decimal(aperturaDe(caja).fondo_esperado)
        const contado = sumaConteo ?? (typeof fondo === 'string' ? new Decimal(fondo) : esperado)
        const diferencia = contado.minus(esperado)
        const motivoApertura = typeof motivo === 'string' && MOTIVOS.includes(motivo as MotivoApertura) ? motivo as MotivoApertura : null
        const notaApertura = typeof nota === 'string' && nota.trim() ? nota.trim() : null
        const conMotivo = !diferencia.isZero() && (sumaConteo !== null || motivoApertura !== null || notaApertura !== null)
        if (conMotivo && (motivoApertura === null || notaApertura === null || notaApertura.length < 3)) {
            const errores: NonNullable<Problem['errors']> = [
                ...(motivoApertura === null ? [{ field: 'motivo', message: 'Elige el motivo de la diferencia', rule: 'required' }] : []),
                ...(notaApertura === null || notaApertura.length < 3 ? [{ field: 'nota', message: 'Explica la diferencia (mínimo 3 caracteres)', rule: 'required' }] : []),
            ]
            return {
                status: 422,
                cuerpo: {
                    type: 'urn:argosisp:problema:motivo_apertura_requerido',
                    title: 'Falta el motivo de la diferencia',
                    status: 422,
                    detail: `Hay una diferencia de Q${diferencia.toFixed(2)} (debe haber Q${esperado.toFixed(2)}, contaste Q${contado.toFixed(2)}): explica por qué`,
                    errors: errores,
                    esperado: esperado.toFixed(2),
                    contado: contado.toFixed(2),
                    diferencia: diferencia.toFixed(2),
                },
            }
        }
        const momento = ahora()
        const usuario = usuariosPorToken[solicitud.token ?? '']
        const turno: Turno = {
            id: siguienteId(bd.turnos),
            caja_id: caja.id,
            abierto_en: momento,
            fondo_inicial: contado.toFixed(2),
            cerrado_en: null,
            esperado: null,
            contado: null,
            diferencia: null,
            motivo: null,
            abierto_por: usuario?.id ?? null,
            abierto_por_nombre: nombreDeUsuario(usuario?.id) ?? usuario?.nombre ?? null,
            cerrado_por: null,
            fondo_esperado: esperado.toFixed(2),
            diferencia_apertura: diferencia.toFixed(2),
            motivo_apertura: conMotivo ? motivoApertura : null,
            nota_apertura: conMotivo ? notaApertura : null,
            denominaciones_apertura: conteo && conteo.length ? conteo : null,
            version: 1,
            created_at: momento,
            updated_at: momento,
        }
        bd.turnos.push(turno)
        Object.assign(caja, { turno_abierto_id: turno.id, turno_abierto_por: turno.abierto_por, turno_abierto_por_nombre: turno.abierto_por_nombre, turno_abierto_en: momento, version: caja.version + 1, updated_at: momento })
        registrarAccion(solicitud, 'cajas.abrir', { tipo: 'caja', id: caja.id }, { fondo_inicial: turno.fondo_inicial, motivo: turno.motivo_apertura })
        return { status: 201, cuerpo: turno }
    })),

    /**
     * Resumen del turno abierto como `ResumenTurnoCaja` (A3): con `caja_id`, el de esa caja; sin
     * ella, el de la caja del usuario (la que tiene asignada o en la que abrió el turno). 404
     * `sin_turno_abierto` si no hay. El esperado sigue la misma regla que el cierre.
     */
    'GET /api/v1/cajas/turno-actual/resumen': conPermiso('cajas.ver', (solicitud) => {
        const usuario = usuariosPorToken[solicitud.token ?? '']
        const pedida = Number(solicitud.query.get('caja_id'))
        const caja = pedida
            ? bd.cajas.find(c => c.id === pedida)
            : bd.cajas.find(c => c.activa && c.turno_abierto_id !== null && (c.cajero_id === usuario?.id || bd.turnos.find(t => t.id === c.turno_abierto_id)?.abierto_por === usuario?.id))
        const turno = caja ? bd.turnos.find(t => t.id === caja.turno_abierto_id) : undefined
        if (!caja || !turno) {
            return problemaTipado(404, 'sin_turno_abierto', 'Sin turno abierto', pedida ? `La caja ${pedida} no tiene un turno abierto` : 'No tienes una caja con turno abierto')
        }
        return { status: 200, cuerpo: resumenDelTurno(caja, turno) }
    }),

    'POST /api/v1/cajas/:id/cerrar': conPermiso('cajas.cerrar', conIdempotencia((solicitud) => {
        const caja = bd.cajas.find(c => c.id === idDe(solicitud))
        if (!caja) {
            return noEncontrado('la caja')
        }
        const { contado, motivo, denominaciones, fondo_siguiente: fondoSiguiente, entregado_a: entregadoA } = cuerpoObjeto(solicitud)
        if (contado !== undefined && contado !== null && (typeof contado !== 'string' || !MONTO.test(contado))) {
            return datosInvalidos([{ field: 'contado', message: 'Monto con hasta 2 decimales, sin comas', rule: 'regex' }])
        }
        const conteo = Array.isArray(denominaciones) ? denominaciones as { valor: string, cantidad: number }[] : null
        const sumaConteo = conteo ? conteo.reduce((suma, d) => suma.plus(new Decimal(d.valor).times(d.cantidad)), new Decimal(0)) : null
        if (typeof contado !== 'string' && !sumaConteo) {
            return datosInvalidos([{ field: 'contado', message: 'Envía el contado o las denominaciones', rule: 'required' }])
        }
        if (typeof contado === 'string' && sumaConteo && !sumaConteo.equals(contado)) {
            return datosInvalidos([{ field: 'denominaciones', message: 'La suma de las denominaciones no coincide con el contado', rule: 'denominaciones' }])
        }
        const total = typeof contado === 'string' ? new Decimal(contado) : (sumaConteo ?? new Decimal(0))
        const turno = bd.turnos.find(t => t.id === caja.turno_abierto_id)
        if (!turno) {
            const anterior = bd.turnos.filter(t => t.caja_id === caja.id && t.cerrado_en !== null).sort((x, y) => y.id - x.id)[0]
            if (!anterior?.cerrado_en) {
                return conflicto('sin_turno_abierto', 'Sin turno abierto', `La caja ${caja.id} no tiene un turno abierto`)
            }
            const quien = anterior.cerrado_por_nombre ?? bd.usuarios.find(u => u.id === anterior.cerrado_por)?.nombre ?? null
            return {
                status: 409,
                cuerpo: {
                    type: 'urn:argosisp:problema:sin_turno_abierto',
                    title: 'Sin turno abierto',
                    status: 409,
                    detail: `La caja ${caja.id} ya la cerró ${quien ?? 'otra persona'} (turno ${anterior.id}); no se guardó nada`,
                    errors: [
                        { field: 'cerrado_por_nombre', message: quien ?? 'otra persona', rule: 'cerrado' },
                        { field: 'cerrado_en', message: anterior.cerrado_en, rule: 'cerrado' },
                    ],
                    turno_id: anterior.id,
                    cerrado_por: anterior.cerrado_por ?? null,
                    cerrado_por_nombre: quien,
                    cerrado_en: anterior.cerrado_en,
                },
            }
        }
        // B1: con `fondo_siguiente`, ese fondo; sin él y con `entregado_a`, el fondo fijo de la caja (o todo
        // lo contado si no alcanza); sin ninguno de los dos, todo queda en la caja.
        const recibe = typeof entregadoA === 'number' ? entregadoA : null
        const fondo = typeof fondoSiguiente === 'string' && MONTO.test(fondoSiguiente)
            ? new Decimal(fondoSiguiente)
            : recibe !== null ? Decimal.min(fondoFijoDeCaja(caja), total) : null
        if (fondo && fondo.gt(total)) {
            return datosInvalidos([{ field: 'fondo_siguiente', message: 'El fondo que queda no puede ser mayor que lo contado', rule: 'max' }])
        }
        const resto = fondo ? total.minus(fondo) : new Decimal(0)
        if (resto.gt(0) && recibe === null) {
            return datosInvalidos([{ field: 'entregado_a', message: 'Indica a quién se entrega el efectivo que no queda en la caja', rule: 'requiredWhen' }])
        }
        const quienCierra = usuariosPorToken[solicitud.token ?? '']?.id ?? null
        if (resto.gt(0) && recibe !== null) {
            const invalido = problemaReceptor(caja.empresa_id ?? 1, recibe, quienCierra)
            if (invalido) {
                return invalido
            }
        }
        const receptor = resto.gt(0) && recibe !== null ? bd.usuarios.find(u => u.id === recibe) : undefined
        const esperado = esperadoDelTurno(turno)
        const diferencia = total.minus(esperado)
        const textoMotivo = typeof motivo === 'string' ? motivo.trim() : ''
        if (!diferencia.isZero() && textoMotivo.length < 3) {
            return datosInvalidos([{ field: 'motivo', message: 'El motivo es obligatorio si hay diferencia entre esperado y contado', rule: 'requiredWhen' }])
        }
        const momento = ahora()
        Object.assign(turno, {
            cerrado_en: momento,
            esperado: esperado.toFixed(2),
            contado: total.toFixed(2),
            diferencia: diferencia.toFixed(2),
            motivo: textoMotivo || null,
            cerrado_por: quienCierra,
            cerrado_por_nombre: nombreDeUsuario(quienCierra) ?? usuariosPorToken[solicitud.token ?? '']?.nombre ?? null,
            denominaciones: conteo,
            fondo_siguiente: fondo ? fondo.toFixed(2) : null,
            entregado_a: receptor ? receptor.id : null,
            entregado_a_nombre: receptor ? receptor.nombre : null,
            entregado_monto: receptor ? resto.toFixed(2) : null,
            version: turno.version + 1,
            updated_at: momento,
        })
        Object.assign(caja, { turno_abierto_id: null, ultimo_cierre: momento, version: caja.version + 1, updated_at: momento })
        if (receptor) {
            registrarEntregaDelCierre(caja, turno.id, resto, receptor.id, quienCierra)
        }
        registrarAccion(solicitud, 'cajas.cerrar', { tipo: 'caja', id: caja.id }, { contado: turno.contado, motivo: turno.motivo })
        return { status: 200, cuerpo: turno }
    })),
}
