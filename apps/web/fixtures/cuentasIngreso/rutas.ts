import type { Problem, Schema } from '@argosisp/contracts'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, empresaActivaDe, empresaNoPermitida, noEncontrado, normalizar, paginar, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'
import type { AsignacionIngresoFila } from './datos'

type Cuenta = Schema<'Cuenta'>
type CuentaResumen = Schema<'CuentaIngresoResumen'>
type Clave = NonNullable<AsignacionIngresoFila['clave']>
type Componente = NonNullable<AsignacionIngresoFila['componente']>
type Usuario = { id: number, nombre: string }

const CLAVES: readonly Clave[] = ['internet', 'cable', 'iptv', 'adicional', 'concepto']
const DE_FABRICA: Record<Clave, string> = { internet: '4.1.01', cable: '4.1.01', iptv: '4.1.01', adicional: '4.1.03', concepto: '4.1.03' }
/** Las de 4.1 que son del sistema (contrato §2): mora, sobrantes y lealtad. */
const DEL_SISTEMA = ['4.1.02', '4.1.04', '4.1.05', '4.1.06']
const INTERNA = '4.3.01'
const FIJAS: { clave: string, codigo: string | null, motivo: string }[] = [
    { clave: 'mora', codigo: '4.1.02', motivo: 'Recargos por mora' },
    { clave: 'promocion_velocidad', codigo: null, motivo: 'La promoción de velocidad va a la cuenta de la mensualidad de su plan' },
    { clave: 'cargo_no_facturable', codigo: INTERNA, motivo: 'Cargo que no se factura (B11): cuenta interna' },
    { clave: 'descuentos', codigo: '5.1.01', motivo: 'Descuentos, contra la cuenta de la línea' },
    { clave: 'sobrantes_caja', codigo: '4.1.04', motivo: 'Sobrantes de caja' },
    { clave: 'lealtad_diferidos', codigo: '4.1.05', motivo: 'Ingresos diferidos por lealtad' },
    { clave: 'lealtad_puntos', codigo: '4.1.06', motivo: 'Puntos canjeados o vencidos' },
]

function resumenCuenta(cuenta: Cuenta): CuentaResumen {
    return { id: cuenta.id, codigo: cuenta.codigo, nombre: cuenta.nombre }
}

/** La cuenta por código que ve la empresa (la común o la suya). */
function porCodigo(codigo: string, empresaId: number): Cuenta | null {
    return bd.cuentas.find(c => c.codigo === codigo && (c.empresa_id === null || c.empresa_id === undefined || c.empresa_id === empresaId)) ?? null
}

function cuentaPorId(id: number | null): Cuenta | null {
    return id === null ? null : bd.cuentas.find(c => c.id === id) ?? null
}

function codigoDe(id: number | null): string | null {
    return cuentaPorId(id)?.codigo ?? null
}

/** Empresa: `empresa_id` (query o cuerpo) o la activa; 422 `empresa_requerida`. */
function empresaDe(solicitud: SolicitudFixture, delCuerpo?: unknown): { id: number } | { falla: RespuestaFixture } {
    const fuera = empresaNoPermitida(solicitud)
    if (fuera) {
        return { falla: fuera }
    }
    const pedida = typeof delCuerpo === 'number' ? delCuerpo : Number(solicitud.query.get('empresa_id'))
    if (Number.isInteger(pedida) && pedida > 0) {
        return { id: pedida }
    }
    const activa = empresaActivaDe(solicitud)
    return activa === null
        ? { falla: problemaTipado(422, 'empresa_requerida', 'Empresa requerida', 'Elige la empresa activa (X-Empresa-Id)') }
        : { id: activa }
}

function fila(empresaId: number, ambito: AsignacionIngresoFila['ambito'], clave: Clave | null, referenciaId: number | null, componente: Componente | null): AsignacionIngresoFila | undefined {
    return bd.cuentasIngreso.asignaciones.find(f => f.empresa_id === empresaId && f.ambito === ambito && f.clave === clave && f.referencia_id === referenciaId && f.componente === componente)
}

/** La de siempre de un tipo: la elegida por la empresa o la de fábrica. */
function laDeSiempre(empresaId: number, clave: Clave): Cuenta {
    const elegida = cuentaPorId(fila(empresaId, 'defecto', clave, null, null)?.cuenta_id ?? null)
    return elegida ?? porCodigo(DE_FABRICA[clave], empresaId) ?? bd.cuentas.find(c => c.codigo === DE_FABRICA[clave])!
}

function componentesDe(plan: Schema<'Plan'>): Componente[] {
    if (plan.componentes?.length) {
        return plan.componentes
    }
    const tipo = plan.tipo_servicio ?? 'internet'
    return [tipo === 'mixto' ? 'internet' : tipo]
}

function serviciosDe(planId: number, empresaId: number): number {
    return bd.servicios.filter(s => s.plan_id === planId && (s.empresa_id ?? 1) === empresaId && s.estado !== 'retirado').length
}

function planesVisibles(empresaId: number): Schema<'Plan'>[] {
    return bd.planes.filter(p => p.activo || serviciosDe(p.id, empresaId) > 0)
}

function vistaPlan(plan: Schema<'Plan'>, empresaId: number): Schema<'PlanCuentasIngreso'> {
    const componentes = componentesDe(plan)
    return {
        plan_id: plan.id,
        nombre: plan.nombre,
        tipo_servicio: plan.tipo_servicio ?? 'internet',
        activo: plan.activo,
        servicios: serviciosDe(plan.id, empresaId),
        componentes: componentes.map((componente) => {
            const asignada = fila(empresaId, 'plan', null, plan.id, componente)
            const propia = cuentaPorId(asignada?.cuenta_id ?? null)
            return {
                componente,
                cuenta: resumenCuenta(propia ?? laDeSiempre(empresaId, componente)),
                propia: propia !== null,
                actualizado_por: asignada?.actualizado_por ?? null,
                actualizado_en: asignada?.actualizado_en ?? null,
                version: asignada?.version ?? 0,
            }
        }),
    }
}

function vistaConcepto(concepto: Schema<'ConceptoCargo'>, empresaId: number): Schema<'ConceptoCuentaIngreso'> {
    const facturable = concepto.facturable ?? true
    const propia = facturable && concepto.cuenta_propia === true
    const meta = bd.cuentasIngreso.conceptos[concepto.id]
    const cuenta = !facturable
        ? (porCodigo(INTERNA, empresaId) ?? laDeSiempre(empresaId, 'concepto'))
        : propia ? (porCodigo(concepto.cuenta_codigo, empresaId) ?? laDeSiempre(empresaId, 'concepto')) : laDeSiempre(empresaId, 'concepto')
    return {
        concepto_id: concepto.id,
        nombre: concepto.nombre,
        tipo: concepto.tipo,
        activo: concepto.activo,
        facturable,
        cuenta: resumenCuenta(cuenta),
        propia,
        actualizado_por: propia ? meta?.actualizado_por ?? null : null,
        actualizado_en: propia ? meta?.actualizado_en ?? null : null,
        version: concepto.version,
    }
}

function vistaAdicional(adicional: Schema<'Adicional'>, empresaId: number): Schema<'AdicionalCuentaIngreso'> {
    const asignada = fila(empresaId, 'adicional', null, adicional.id, null)
    const propia = cuentaPorId(asignada?.cuenta_id ?? null)
    return {
        adicional_id: adicional.id,
        nombre: adicional.nombre,
        codigo: adicional.codigo,
        activo: adicional.activo,
        cuenta: resumenCuenta(propia ?? laDeSiempre(empresaId, 'adicional')),
        propia: propia !== null,
        actualizado_por: asignada?.actualizado_por ?? null,
        actualizado_en: asignada?.actualizado_en ?? null,
        version: asignada?.version ?? 0,
    }
}

function resumen(empresaId: number): Schema<'CuentasIngresoResumen'> {
    const planes = planesVisibles(empresaId)
    const adicionales = bd.adicionales.filter(a => a.empresa_id === empresaId)
    const conceptos = bd.conceptosCargo.filter(c => (c.empresa_id ?? 1) === empresaId)
    const siguen: Record<Clave, number> = {
        internet: 0,
        cable: 0,
        iptv: 0,
        adicional: adicionales.filter(a => !fila(empresaId, 'adicional', null, a.id, null)?.cuenta_id).length,
        concepto: conceptos.filter(c => (c.facturable ?? true) && c.cuenta_propia !== true).length,
    }
    for (const plan of planes) {
        for (const componente of componentesDe(plan)) {
            if (!fila(empresaId, 'plan', null, plan.id, componente)?.cuenta_id) {
                siguen[componente]++
            }
        }
    }
    return {
        empresa_id: empresaId,
        defectos: CLAVES.map((clave) => {
            const asignada = fila(empresaId, 'defecto', clave, null, null)
            const propia = cuentaPorId(asignada?.cuenta_id ?? null)
            return {
                clave,
                cuenta: resumenCuenta(laDeSiempre(empresaId, clave)),
                de_fabrica: propia === null,
                falta_cuenta_contador: (clave === 'cable' || clave === 'iptv') && propia === null,
                siguen: siguen[clave],
                version: asignada?.version ?? 0,
                actualizado_por: asignada?.actualizado_por ?? null,
                actualizado_en: asignada?.actualizado_en ?? null,
            }
        }),
        fijas: FIJAS.map((f) => {
            const cuenta = f.codigo ? porCodigo(f.codigo, empresaId) : null
            return { clave: f.clave, cuenta: cuenta ? resumenCuenta(cuenta) : null, motivo: f.motivo }
        }),
        totales: { planes: planes.length, conceptos: conceptos.length, adicionales: adicionales.length },
    }
}

/** Solo las permitidas (contrato §2): imputables y activas de 4.1, comunes o de la empresa, sin las del sistema. */
function permitidas(empresaId: number): Cuenta[] {
    return bd.cuentas
        .filter(c => c.tipo === 'ingreso' && c.imputable && c.activa && c.codigo.startsWith('4.1.') && !DEL_SISTEMA.includes(c.codigo))
        .filter(c => c.empresa_id === null || c.empresa_id === undefined || c.empresa_id === empresaId)
        .sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
}

/** 422 de la cuenta elegida (en `cuenta_id`), o null si se puede usar. */
function validarCuenta(cuentaId: number | null, empresaId: number): RespuestaFixture | null {
    if (cuentaId === null) {
        return null
    }
    const cuenta = cuentaPorId(cuentaId)
    const error = (codigo: string, detalle: string) => problemaTipado(422, codigo, 'Regla de negocio', detalle, [{ field: 'cuenta_id', message: detalle, rule: codigo }])
    if (!cuenta || cuenta.tipo !== 'ingreso' || !cuenta.imputable || !cuenta.codigo.startsWith('4.1.') || DEL_SISTEMA.includes(cuenta.codigo)) {
        return error('cuenta_no_permitida', 'Solo cuentas imputables de 4.1 que no son del sistema')
    }
    if (cuenta.empresa_id !== null && cuenta.empresa_id !== undefined && cuenta.empresa_id !== empresaId) {
        return error('cuenta_de_otra_empresa', `${cuenta.codigo} es de otra empresa`)
    }
    if (!cuenta.activa) {
        return error('cuenta_inactiva', `${cuenta.codigo} está inactiva`)
    }
    return null
}

function usuarioDe(solicitud: SolicitudFixture): Usuario | null {
    const me = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
    return me ? { id: me.id, nombre: me.nombre } : null
}

function filtrar<T extends { nombre: string, codigo?: string }>(filas: T[], solicitud: SolicitudFixture, propiaDe: (fila: T) => boolean): T[] {
    const q = normalizar(solicitud.query.get('q'))
    const propia = solicitud.query.get('propia')
    return filas
        .filter(f => !q || normalizar(f.nombre).includes(q) || normalizar(f.codigo ?? '').includes(q))
        .filter(f => propia === null || propia === '' || propiaDe(f) === (propia === 'true'))
}

const conflicto = () => problemaTipado(409, 'conflicto_version', 'Conflicto de versión', 'Otra persona cambió esta cuenta; vuelve a cargar')

type Cambio = Schema<'CuentasIngresoAsignadas'>['cambios'][number]

/**
 * Cuentas de ingreso (A3, `contratos/cuentas-ingreso.md`): mismas reglas, errores y permisos que
 * `apps/api/app/billing/cuentas_ingreso.ts` y `libro.asignar_cuentas`.
 */
export const rutasCuentasIngreso: RutasFixture = {
    'GET /api/v1/libro/cuentas-ingreso': conPermiso('libro.ver', (solicitud) => {
        const empresa = empresaDe(solicitud)
        return 'falla' in empresa ? empresa.falla : { status: 200, cuerpo: resumen(empresa.id) }
    }),

    'GET /api/v1/libro/cuentas-ingreso/planes': conPermiso('libro.ver', (solicitud) => {
        const empresa = empresaDe(solicitud)
        if ('falla' in empresa) {
            return empresa.falla
        }
        const filas = filtrar(planesVisibles(empresa.id).map(p => vistaPlan(p, empresa.id)), solicitud, p => p.componentes.some(c => c.propia))
        return { status: 200, cuerpo: paginar(filas, solicitud) }
    }),

    'GET /api/v1/libro/cuentas-ingreso/conceptos': conPermiso('libro.ver', (solicitud) => {
        const empresa = empresaDe(solicitud)
        if ('falla' in empresa) {
            return empresa.falla
        }
        const conceptos = bd.conceptosCargo.filter(c => (c.empresa_id ?? 1) === empresa.id).map(c => vistaConcepto(c, empresa.id))
        return { status: 200, cuerpo: paginar(filtrar(conceptos, solicitud, c => c.propia), solicitud) }
    }),

    'GET /api/v1/libro/cuentas-ingreso/adicionales': conPermiso('libro.ver', (solicitud) => {
        const empresa = empresaDe(solicitud)
        if ('falla' in empresa) {
            return empresa.falla
        }
        const adicionales = bd.adicionales.filter(a => a.empresa_id === empresa.id).map(a => vistaAdicional(a, empresa.id))
        return { status: 200, cuerpo: paginar(filtrar(adicionales, solicitud, a => a.propia), solicitud) }
    }),

    'GET /api/v1/libro/cuentas-ingreso/cuentas': conPermiso('libro.ver', (solicitud) => {
        const empresa = empresaDe(solicitud)
        if ('falla' in empresa) {
            return empresa.falla
        }
        const q = normalizar(solicitud.query.get('q'))
        const cuentas = permitidas(empresa.id).filter(c => !q || normalizar(`${c.codigo} ${c.nombre}`).includes(q)).map(resumenCuenta)
        return { status: 200, cuerpo: cuentas }
    }),

    'POST /api/v1/libro/cuentas-ingreso/defecto/:clave': conPermiso('libro.asignar_cuentas', conIdempotencia((solicitud) => {
        const clave = solicitud.params.clave as Clave
        if (!CLAVES.includes(clave)) {
            return noEncontrado(`la cuenta de siempre ${solicitud.params.clave}`)
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const cuentaId = typeof cuerpo.cuenta_id === 'number' ? cuerpo.cuenta_id : null
        if (typeof cuerpo.version !== 'number') {
            return datosInvalidos([{ field: 'version', message: 'El campo version es obligatorio', rule: 'required' }])
        }
        const empresa = empresaDe(solicitud, cuerpo.empresa_id)
        if ('falla' in empresa) {
            return empresa.falla
        }
        const invalida = validarCuenta(cuentaId, empresa.id)
        if (invalida) {
            return invalida
        }
        const actual = fila(empresa.id, 'defecto', clave, null, null)
        if ((actual?.version ?? 0) !== cuerpo.version) {
            return conflicto()
        }
        const de = codigoDe(actual?.cuenta_id ?? null)
        const cambios: Cambio[] = []
        if ((actual?.cuenta_id ?? null) !== cuentaId) {
            const nueva: AsignacionIngresoFila = { empresa_id: empresa.id, ambito: 'defecto', clave, referencia_id: null, componente: null, cuenta_id: cuentaId, version: (actual?.version ?? 0) + 1, actualizado_por: usuarioDe(solicitud), actualizado_en: ahora() }
            bd.cuentasIngreso.asignaciones = [...bd.cuentasIngreso.asignaciones.filter(f => f !== actual), nueva]
            cambios.push({ clave, referencia_id: null, componente: null, de, a: codigoDe(cuentaId), version: nueva.version })
            registrarAccion(solicitud, 'libro.asignar_cuentas', { tipo: 'empresa', id: empresa.id }, { ambito: 'defecto', clave, cuenta_id: cuentaId })
        }
        const cuenta = cuentaPorId(cuentaId)
        return { status: 200, cuerpo: { empresa_id: empresa.id, ambito: 'defecto', cuenta: cuenta ? resumenCuenta(cuenta) : null, cambios } satisfies Schema<'CuentasIngresoAsignadas'> }
    })),

    'POST /api/v1/libro/cuentas-ingreso/asignar': conPermiso('libro.asignar_cuentas', conIdempotencia((solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const ambito = cuerpo.ambito
        const referencias = Array.isArray(cuerpo.referencias) ? cuerpo.referencias as { id?: unknown, componente?: unknown, version?: unknown }[] : []
        const errores: NonNullable<Problem['errors']> = []
        if (ambito !== 'plan' && ambito !== 'concepto' && ambito !== 'adicional') {
            errores.push({ field: 'ambito', message: 'El ámbito debe ser plan, concepto o adicional', rule: 'enum' })
        }
        if (!referencias.length) {
            errores.push({ field: 'referencias', message: 'Elige al menos uno', rule: 'minLength' })
        }
        referencias.forEach((r, i) => {
            if (typeof r.id !== 'number' || typeof r.version !== 'number') {
                errores.push({ field: `referencias.${i}`, message: 'id y version son obligatorios', rule: 'required' })
            }
        })
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const empresa = empresaDe(solicitud, cuerpo.empresa_id)
        if ('falla' in empresa) {
            return empresa.falla
        }
        const cuentaId = typeof cuerpo.cuenta_id === 'number' ? cuerpo.cuenta_id : null
        const invalida = validarCuenta(cuentaId, empresa.id)
        if (invalida) {
            return invalida
        }
        const usuario = usuarioDe(solicitud)
        const momento = ahora()
        const a = codigoDe(cuentaId)
        const cambios: Cambio[] = []
        const aplicar: (() => void)[] = []
        for (const [indice, referencia] of referencias.entries()) {
            const id = referencia.id as number
            const version = referencia.version as number
            if (ambito === 'concepto') {
                const concepto = bd.conceptosCargo.find(c => c.id === id)
                if (!concepto) {
                    return noEncontrado(`el concepto ${id}`)
                }
                if ((concepto.empresa_id ?? 1) !== empresa.id) {
                    return problemaTipado(422, 'referencia_de_otra_empresa', 'Regla de negocio', 'El concepto es de otra empresa', [{ field: `referencias.${indice}.id`, message: 'De otra empresa', rule: 'referencia_de_otra_empresa' }])
                }
                if (concepto.facturable === false) {
                    return problemaTipado(422, 'concepto_no_facturable', 'Regla de negocio', 'Ese concepto no se factura: va a 4.3.01', [{ field: `referencias.${indice}.id`, message: 'No se factura', rule: 'concepto_no_facturable' }])
                }
                if (concepto.version !== version) {
                    return conflicto()
                }
                const antes = concepto.cuenta_propia === true ? concepto.cuenta_codigo : null
                if (antes !== a) {
                    cambios.push({ clave: null, referencia_id: id, componente: null, de: antes, a, version: version + 1 })
                    aplicar.push(() => {
                        const siempre = laDeSiempre(empresa.id, 'concepto')
                        const cuenta = cuentaPorId(cuentaId) ?? siempre
                        Object.assign(concepto, { cuenta_codigo: cuenta.codigo, cuenta_nombre: cuenta.nombre, cuenta_propia: cuentaId !== null, version: version + 1, updated_at: momento })
                        if (usuario) {
                            bd.cuentasIngreso.conceptos[id] = { actualizado_por: usuario, actualizado_en: momento }
                        }
                    })
                }
                continue
            }
            let componente: Componente | null = null
            if (ambito === 'plan') {
                const plan = bd.planes.find(p => p.id === id)
                if (!plan) {
                    return noEncontrado(`el plan ${id}`)
                }
                const componentes = componentesDe(plan)
                const pedido = typeof referencia.componente === 'string' ? referencia.componente as Componente : null
                componente = pedido ?? (componentes.includes('internet') ? 'internet' : componentes.length === 1 ? componentes[0]! : null)
                if (!componente || !componentes.includes(componente)) {
                    return problemaTipado(422, 'componente_inexistente', 'Regla de negocio', 'El plan no trae ese componente', [{ field: `referencias.${indice}.componente`, message: 'El plan no trae ese componente', rule: 'componente_inexistente' }])
                }
            }
            else {
                const adicional = bd.adicionales.find(x => x.id === id)
                if (!adicional) {
                    return noEncontrado(`el adicional ${id}`)
                }
                if (adicional.empresa_id !== empresa.id) {
                    return problemaTipado(422, 'referencia_de_otra_empresa', 'Regla de negocio', 'El adicional es de otra empresa', [{ field: `referencias.${indice}.id`, message: 'De otra empresa', rule: 'referencia_de_otra_empresa' }])
                }
            }
            const ambitoFila = ambito === 'plan' ? 'plan' : 'adicional'
            const actual = fila(empresa.id, ambitoFila, null, id, componente)
            if ((actual?.version ?? 0) !== version) {
                return conflicto()
            }
            const de = codigoDe(actual?.cuenta_id ?? null)
            if (de !== a) {
                const nueva: AsignacionIngresoFila = { empresa_id: empresa.id, ambito: ambitoFila, clave: null, referencia_id: id, componente, cuenta_id: cuentaId, version: version + 1, actualizado_por: usuario, actualizado_en: momento }
                cambios.push({ clave: null, referencia_id: id, componente, de, a, version: nueva.version })
                aplicar.push(() => {
                    bd.cuentasIngreso.asignaciones = [...bd.cuentasIngreso.asignaciones.filter(f => f !== actual), nueva]
                })
            }
        }
        // Todo o nada: se aplica solo si todas pasaron.
        aplicar.forEach(paso => paso())
        if (cambios.length) {
            registrarAccion(solicitud, 'libro.asignar_cuentas', { tipo: 'empresa', id: empresa.id }, { ambito, referencias, cuenta_id: cuentaId })
        }
        const cuenta = cuentaPorId(cuentaId)
        return { status: 200, cuerpo: { empresa_id: empresa.id, ambito: ambito as 'plan' | 'concepto' | 'adicional', cuenta: cuenta ? resumenCuenta(cuenta) : null, cambios } satisfies Schema<'CuentasIngresoAsignadas'> }
    })),
}
