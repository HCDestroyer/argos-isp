import type { Problem, Schema } from '@argosisp/contracts'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, diferir } from '../bd'
import type { Entrada, TraidaGuardada } from './datos'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'

type Configuracion = Schema<'ConfiguracionSmartOlt'>
type Elemento = Schema<'ElementoConfiguracionSmartOlt'>
type Categoria = Schema<'ResumenCategoriaSmartOlt'>
type Simulacion = Schema<'SimulacionTraidaSmartOlt'>
type Traida = Schema<'TraidaSmartOlt'>
type ElementoTraida = Traida['hecho'][number]
type Resumen = Schema<'ResumenTraidaSmartOlt'>
type Deshacer = Schema<'DeshacerTraidaSmartOlt'>
type Borrador = Schema<'BorradorSmartOlt'>
type Omitido = Schema<'OmitidoSmartOlt'>
type Instancia = Schema<'InstanciaSmartOlt'>
type Errores = NonNullable<Problem['errors']>

const st = () => bd.smartoltTraer

/**
 * «Traer configuración de SmartOLT» (v2) en fixtures, con las reglas de la API (A6, PR #366): la
 * lectura compara una cuenta simulada (las OLT que trajo «Probar», 3 puertos por OLT, la VLAN 120 de
 * internet y la 900 de IPTV, zonas Centro y Parramos, y los pares 10M · 5M y 300M · 100M) con lo de
 * Argos; simular no guarda; traer es 202 y termina en segundo plano; la zona «Parramos» choca por
 * nombre (409) hasta que se le pone otro, y adoptar una VLAN responde el 501 de A2. Una instancia con
 * «403» o «429» en el token (o en el nombre) responde ese error al leer, como `infra/smartolt-simulado`.
 */

function instanciaDe(solicitud: SolicitudFixture): { ok: true, instancia: Instancia } | { ok: false, falla: RespuestaFixture } {
    const id = idDe(solicitud)
    const instancia = bd.operacionPm.smartolt.find(i => i.id === id)
    return instancia ? { ok: true, instancia } : { ok: false, falla: noEncontrado('la instancia de SmartOLT') }
}

function nombreUsuario(solicitud: SolicitudFixture): { id: number, nombre: string | null } | null {
    const u = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
    return u ? { id: u.id, nombre: u.nombre } : null
}

const PUERTOS = [{ board: '1', port: '1', onus: 42 }, { board: '1', port: '2', onus: 35 }, { board: '1', port: '3', onus: 0 }]
const ZONAS = [{ id: '1', nombre: 'Centro' }, { id: '2', nombre: 'Parramos' }]
const PARES = [
    { clave: '11:12', bajada: { id: 11, nombre: '10M', kbps: 10_240 }, subida: { id: 12, nombre: '5M', kbps: 5_120 } },
    { clave: '13:14', bajada: { id: 13, nombre: '300M', kbps: 307_200 }, subida: { id: 14, nombre: '100M-UP', kbps: 102_400 } },
]

const minus = (t: string) => t.trim().toLowerCase()
const pct = (a: number, b: number) => (b === 0 ? 100 : Math.round((Math.abs(a - b) / b) * 1000) / 10)
const sinPlan = null

function huellaDe(instanciaId: number): string {
    const hechas = st().traidas.filter(t => t.instanciaId === instanciaId && t.traida.estado !== 'en_proceso').length
    const deshechas = st().traidas.filter(t => t.instanciaId === instanciaId && t.traida.deshecha_en).length
    return `fx-${instanciaId}-${hechas}-${deshechas}`
}

function nada(motivo: string): Elemento['recomendado'] {
    return { accion: 'nada', destino_id: null, motivo, requiere_dato: null }
}

/** Compara la cuenta simulada con Argos de hoy (como `compararLectura` de la API). */
function comparar(instancia: Instancia): Elemento[] {
    const externos = st().externos[instancia.id] ?? {}
    const elementos: Elemento[] = []
    const base = (tipo: Elemento['tipo'], smartoltId: string, nombre: string, smartolt: Record<string, unknown>) => ({
        tipo,
        smartolt_id: smartoltId,
        nombre,
        huella: `${tipo}:${smartoltId}`,
        smartolt,
        plan: sinPlan,
        cambio_desde_borrador: null,
    })
    const olts = instancia.olts.filter(o => o.presente)
    const oltArgosDe = new Map<string, { id: number, nombre: string } | null>()
    for (const o of olts) {
        const nombre = o.nombre ?? `OLT ${o.smartolt_olt_id}`
        const ext = externos[`olt:${o.smartolt_olt_id}`]
        const ligada = o.olt ?? ext ?? null
        const mismoNombre = ligada ? null : bd.redAcceso.olts.find(x => minus(x.nombre) === minus(nombre)) ?? null
        const argos = ligada ?? (mismoNombre ? { id: mismoNombre.id, nombre: mismoNombre.nombre } : null)
        oltArgosDe.set(o.smartolt_olt_id, argos)
        elementos.push({
            ...base('olt', o.smartolt_olt_id, nombre, { nombre, hardware: o.hardware, modelo: o.hardware, ip: o.ip, subscription_expired: Boolean(o.subscription_expired), onus: PUERTOS.reduce((s, p) => s + p.onus, 0) }),
            argos: { estado: argos ? 'coincide' : 'solo_smartolt', id: argos?.id ?? null, nombre: argos?.nombre ?? null, ligado: ligada !== null, diferencias: [] },
            recomendado: ligada
                ? nada('Ya ligada')
                : mismoNombre
                    ? { accion: 'ligar', destino_id: mismoNombre.id, motivo: 'Mismo nombre en Argos', requiere_dato: null }
                    : o.subscription_expired
                        ? { accion: 'omitir', destino_id: null, motivo: 'Suscripción vencida en SmartOLT: no da sus puertos', requiere_dato: null }
                        : { accion: 'crear', destino_id: null, motivo: `Se crea «${nombre}» con su marca y modelo, y se liga`, requiere_dato: null },
        })
    }
    for (const o of olts) {
        const oltArgos = oltArgosDe.get(o.smartolt_olt_id) ?? null
        for (const p of PUERTOS) {
            const id = `${o.smartolt_olt_id}:${p.board}/${p.port}`
            const identificador = `0/${p.board}/${p.port}`
            const ext = externos[`puerto_pon:${id}`]
            const enArgos = !ext && oltArgos ? bd.redAcceso.puertosPon.find(x => x.olt_id === oltArgos.id && x.identificador === identificador) : undefined
            const destino = ext ?? (enArgos ? { id: enArgos.id, nombre: `${enArgos.identificador} de ${oltArgos!.nombre}` } : null)
            elementos.push({
                ...base('puerto_pon', id, `Puerto ${p.board}/${p.port} de ${o.nombre ?? o.smartolt_olt_id}`, { olt_id: o.smartolt_olt_id, board: p.board, port: p.port, pon_type: 'gpon', onus: p.onus, identificador_argos: identificador }),
                argos: { estado: destino ? 'coincide' : 'solo_smartolt', id: destino?.id ?? null, nombre: destino?.nombre ?? null, ligado: Boolean(ext), diferencias: [] },
                recomendado: ext
                    ? nada('Ya ligado')
                    : destino
                        ? { accion: 'ligar', destino_id: destino.id, motivo: `${p.board}/${p.port} es el ${identificador} de Argos`, requiere_dato: null }
                        : { accion: 'crear', destino_id: null, motivo: `Se crea el ${identificador}`, requiere_dato: null },
            })
        }
        const v120 = `${o.smartolt_olt_id}:1`
        const ext = externos[`vlan:${v120}`]
        const enArgos = ext ? null : bd.redAcceso.vlans.find(x => x.vlan_id === 120) ?? null
        const destino = ext ?? (enArgos ? { id: enArgos.id, nombre: `${enArgos.nombre} (${enArgos.interfaz_padre})` } : null)
        elementos.push({
            ...base('vlan', v120, 'VLAN 120 · Internet', { olt_id: o.smartolt_olt_id, vlan: 120, descripcion: 'Internet', scope: 'internet' }),
            argos: { estado: destino ? 'coincide' : 'solo_smartolt', id: destino?.id ?? null, nombre: destino?.nombre ?? null, ligado: Boolean(ext), diferencias: [] },
            recomendado: ext
                ? nada('Ya ligada')
                : destino
                    ? { accion: 'ligar', destino_id: destino.id, motivo: `Es ${destino.nombre}`, requiere_dato: null }
                    : { accion: 'omitir', destino_id: null, motivo: 'Para crearla elige el router y la interfaz (se escribe en el MikroTik)', requiere_dato: 'router' },
        })
        elementos.push({
            ...base('vlan', `${o.smartolt_olt_id}:2`, 'VLAN 900 · IPTV', { olt_id: o.smartolt_olt_id, vlan: 900, descripcion: 'IPTV', scope: 'iptv' }),
            argos: { estado: 'no_aplica', id: null, nombre: null, ligado: false, diferencias: [] },
            recomendado: { accion: 'omitir', destino_id: null, motivo: 'Argos solo guarda las VLAN de internet', requiere_dato: null },
        })
    }
    for (const z of ZONAS) {
        const ext = externos[`zona:${z.id}`]
        const enArgos = ext ? null : bd.zonas.find(x => minus(x.nombre) === minus(z.nombre)) ?? null
        const destino = ext ?? (enArgos ? { id: enArgos.id, nombre: enArgos.nombre } : null)
        elementos.push({
            ...base('zona', z.id, z.nombre, { nombre: z.nombre }),
            argos: { estado: destino ? 'coincide' : 'solo_smartolt', id: destino?.id ?? null, nombre: destino?.nombre ?? null, ligado: Boolean(ext), diferencias: [] },
            recomendado: ext ? nada('Ya ligada') : destino ? { accion: 'ligar', destino_id: destino.id, motivo: 'Mismo nombre en Argos', requiere_dato: null } : { accion: 'crear', destino_id: null, motivo: 'No está en Argos', requiere_dato: null },
        })
    }
    // Solo los planes con velocidad se comparan con los de SmartOLT (un plan de cable no tiene).
    const planes = bd.planes.filter(p => p.activo).flatMap(p => (p.bajada_kbps !== null && p.subida_kbps !== null ? [{ ...p, bajada_kbps: p.bajada_kbps, subida_kbps: p.subida_kbps }] : []))
    for (const par of PARES) {
        const presets = olts.map((o, i) => ({ olt_id: o.smartolt_olt_id, olt_nombre: o.nombre ?? o.smartolt_olt_id, preset_id: 100 + i, preset_nombre: `Residencial ${par.bajada.nombre}`, pon_type: 'gpon' }))
        const smartolt = { bajada: par.bajada, subida: par.subida, presets, olts_con_preset: olts.length, olts_total: olts.length }
        const nombre = `${par.bajada.nombre} · ${par.subida.nombre}`
        const ext = externos[`plan:${par.clave}`]
        const dif = (p: { bajada_kbps: number, subida_kbps: number }) => Math.max(pct(par.bajada.kbps, p.bajada_kbps), pct(par.subida.kbps, p.subida_kbps))
        const mejor = planes.map(p => ({ p, d: dif(p) })).sort((a, b) => a.d - b.d)[0]
        if (ext) {
            elementos.push({
                ...base('plan', par.clave, nombre, smartolt),
                argos: { estado: 'coincide', id: ext.id, nombre: ext.nombre, ligado: true, diferencias: [] },
                recomendado: nada('Ya ligado'),
                plan: { confianza: 'exacto', diferencia_pct: 0, precio_sugerido: null, plan_sugerido: null },
            })
            continue
        }
        if (mejor && mejor.d <= 5) {
            const confianza = mejor.d === 0 ? 'exacto' : 'parecido'
            elementos.push({
                ...base('plan', par.clave, nombre, smartolt),
                argos: {
                    estado: confianza === 'exacto' ? 'coincide' : 'distinto',
                    id: mejor.p.id,
                    nombre: mejor.p.nombre,
                    ligado: false,
                    diferencias: confianza === 'parecido' ? [{ campo: 'velocidad', smartolt: `${par.bajada.kbps / 1024} Mbps`, argos: `${mejor.p.bajada_kbps / 1000} Mbps` }] : [],
                },
                recomendado: { accion: 'ligar', destino_id: mejor.p.id, motivo: confianza === 'exacto' ? `Misma velocidad que ${mejor.p.nombre}` : `${par.bajada.kbps / 1024} Mbps en SmartOLT · ${mejor.p.bajada_kbps / 1000} en Argos`, requiere_dato: null },
                plan: { confianza, diferencia_pct: mejor.d, precio_sugerido: null, plan_sugerido: null },
            })
            continue
        }
        const parecidos = planes.filter(p => p.bajada_kbps >= 50_000).slice(0, 2)
        elementos.push({
            ...base('plan', par.clave, nombre, smartolt),
            argos: { estado: 'solo_smartolt', id: null, nombre: null, ligado: false, diferencias: [] },
            recomendado: { accion: 'omitir', destino_id: null, motivo: 'Sin plan parecido: para crearlo pon su precio', requiere_dato: 'precio' },
            plan: {
                confianza: 'sin_pareja',
                diferencia_pct: mejor?.d ?? null,
                precio_sugerido: { monto: '450.00', desde_planes: parecidos.map(p => ({ id: p.id, nombre: p.nombre, precio: p.precio, bajada_kbps: p.bajada_kbps })) },
                plan_sugerido: { nombre: `Fibra ${par.bajada.kbps / 1024}`, bajada_kbps: par.bajada.kbps, subida_kbps: par.subida.kbps, bajada_limitada_kbps: 1024, subida_limitada_kbps: 512 },
            },
        })
    }
    const ocultos = new Set((st().omitidos[instancia.id] ?? []).map(o => `${o.tipo}:${o.smartolt_id}`))
    return elementos.filter(e => !ocultos.has(`${e.tipo}:${e.smartolt_id}`))
}

function categoria(elementos: Elemento[], ocultos: number, plural: [string, string]): Categoria {
    const ya = elementos.filter(e => e.argos.estado === 'coincide').length
    const nuevas = elementos.filter(e => e.argos.estado === 'solo_smartolt').length
    const distintas = elementos.filter(e => e.argos.estado === 'distinto').length
    const noAplica = elementos.filter(e => e.argos.estado === 'no_aplica').length
    const partes = [
        nuevas ? `${nuevas} ${nuevas === 1 ? plural[0] : plural[1]}` : null,
        ya ? `${ya} ya en Argos` : null,
        distintas ? `${distintas} distinta${distintas === 1 ? '' : 's'}` : null,
        noAplica ? `${noAplica} no aplica${noAplica === 1 ? '' : 'n'}` : null,
    ].filter(Boolean)
    const cuenta = (accion: string) => elementos.filter(e => e.recomendado.accion === accion).length
    const rec = [
        cuenta('crear') ? `crea ${cuenta('crear')}` : null,
        cuenta('ligar') ? `liga ${cuenta('ligar')}` : null,
        cuenta('omitir') ? `omite ${cuenta('omitir')}` : null,
    ].filter(Boolean).join(' · ')
    return {
        total: elementos.length,
        ya,
        nuevas,
        distintas,
        no_aplica: noAplica,
        ocultos,
        frase: partes.join(', ') || 'Nada en SmartOLT',
        recomendado: rec ? rec.charAt(0).toUpperCase() + rec.slice(1) : 'Nada que hacer',
    }
}

function lectura(instancia: Instancia, solicitud: SolicitudFixture): Configuracion {
    const elementos = comparar(instancia)
    const de = (tipo: Elemento['tipo']) => elementos.filter(e => e.tipo === tipo)
    const omitidos = st().omitidos[instancia.id] ?? []
    const ocultosDe = (tipo: Elemento['tipo']) => omitidos.filter(o => o.tipo === tipo).length
    st().lectura += 1
    const huella = huellaDe(instancia.id)
    st().lecturas[instancia.id] = { id: st().lectura, huella }
    const borrador = st().borradores[instancia.id] ?? null
    const empresaId = Number(solicitud.headers.get('X-Empresa-Id')) || instancia.empresa_id || 1
    const olts = instancia.olts.filter(o => o.presente)
    return {
        lectura_id: st().lectura,
        huella,
        leido_en: ahora(),
        leido_por: nombreUsuario(solicitud),
        llamadas: 3 + 3 * olts.length,
        instancia: { id: instancia.id, nombre: instancia.nombre, compartida: instancia.compartida, empresa_id: instancia.empresa_id },
        empresa_id: empresaId,
        token_restringido: Boolean(instancia.token_restringido),
        token_restringido_origen: instancia.token_restringido ? 'cuenta' : null,
        presets_no_habilitados: [],
        categorias: {
            olt: categoria(de('olt'), ocultosDe('olt'), ['nueva', 'nuevas']),
            puerto_pon: categoria(de('puerto_pon'), ocultosDe('puerto_pon'), ['nuevo', 'nuevos']),
            vlan: categoria(de('vlan'), ocultosDe('vlan'), ['nueva', 'nuevas']),
            zona: categoria(de('zona'), ocultosDe('zona'), ['nueva', 'nuevas']),
            plan: categoria(de('plan'), ocultosDe('plan'), ['velocidad sin plan', 'velocidades sin plan']),
        },
        olts: de('olt'),
        puertos_pon: de('puerto_pon'),
        vlans: de('vlan'),
        zonas: de('zona'),
        planes: de('plan'),
        ocultos: omitidos,
        solo_argos: {
            olts: bd.redAcceso.olts.filter(o => !elementos.some(e => e.tipo === 'olt' && e.argos.id === o.id)).map(o => ({ id: o.id, nombre: o.nombre })),
            puertos_pon: [],
            planes: [],
        },
        onus: { total: olts.length * PUERTOS.reduce((s, p) => s + p.onus, 0), por_olt: olts.map(o => ({ smartolt_olt_id: o.smartolt_olt_id, nombre: o.nombre ?? o.smartolt_olt_id, onus: PUERTOS.reduce((s, p) => s + p.onus, 0) })) },
        borrador: borrador
            ? {
                    ...borrador,
                    desde_lectura: { nuevos: 0, cambiados: 0, quitados: 0, frase: null },
                    elecciones_vigentes: borrador.elecciones.length,
                    elecciones_descartadas: [],
                }
            : null,
    }
}

function claveLectura(tipo: string, smartoltId: string): string {
    return `${tipo === 'plan_nuevo' || tipo === 'plan_perfil' ? 'plan' : tipo}:${smartoltId}`
}

/** Valida como `AceptarTraidaSmartOlt.validar` (422 por elemento) y el 409 `smartolt_cambio`. */
function validar(instancia: Instancia, solicitud: SolicitudFixture): { ok: true, entradas: Entrada[], elementos: Map<string, Elemento> } | { ok: false, falla: RespuestaFixture } {
    const cuerpo = cuerpoObjeto(solicitud)
    const ultima = st().lecturas[instancia.id]
    if (!ultima || ultima.id !== cuerpo.lectura_id) {
        return { ok: false, falla: problemaTipado(409, 'smartolt_cambio', 'Algo cambió desde la lectura', 'Desde esta lectura SmartOLT cambió (hay una lectura más nueva). No se guardó nada: lee otra vez') }
    }
    if (ultima.huella !== cuerpo.huella || huellaDe(instancia.id) !== cuerpo.huella) {
        return { ok: false, falla: problemaTipado(409, 'smartolt_cambio', 'Algo cambió desde la lectura', 'Algo cambió en Argos o en SmartOLT desde la lectura. No se guardó nada: lee otra vez') }
    }
    const elementos = new Map(comparar(instancia).map(e => [`${e.tipo}:${e.smartolt_id}`, e]))
    const entradas = (Array.isArray(cuerpo.elementos) ? cuerpo.elementos : []) as Entrada[]
    const errores: Errores = []
    entradas.forEach((e, i) => {
        const campo = (c: string) => `elementos.${i}.${c}`
        const comparado = elementos.get(claveLectura(e.tipo, e.smartolt_id))
        if (!comparado) {
            errores.push({ field: campo('smartolt_id'), rule: 'existe', message: 'No está en la lectura de SmartOLT' })
            return
        }
        if (e.accion === 'omitir') {
            return
        }
        if (comparado.argos.estado === 'no_aplica') {
            errores.push({ field: campo('accion'), rule: 'no_aplica', message: comparado.recomendado.motivo })
        }
        if (e.accion === 'ligar' && !e.destino_id) {
            errores.push({ field: campo('destino_id'), rule: 'required', message: 'Elige con qué registro de Argos se liga' })
        }
        if (e.tipo === 'vlan' && (e.accion === 'crear' || e.accion === 'adoptar') && !e.router_id) {
            errores.push({ field: campo('router_id'), rule: 'required', message: 'Elige el router donde vive la VLAN' })
        }
        if (e.tipo === 'vlan' && e.accion === 'crear' && !e.interfaz_padre?.trim()) {
            errores.push({ field: campo('interfaz_padre'), rule: 'required', message: 'Elige la interfaz del router (sfp1, bridge…)' })
        }
        if (e.tipo === 'plan_nuevo' && !e.plan?.precio) {
            errores.push({ field: campo('plan.precio'), rule: 'precio_requerido', message: 'Pon el precio del plan: SmartOLT no lo tiene' })
        }
    })
    return errores.length ? { ok: false, falla: datosInvalidos(errores) } : { ok: true, entradas, elementos }
}

function nombreDestino(e: Entrada, comparado: Elemento | undefined): string | null {
    if (!e.destino_id) {
        return null
    }
    if (comparado?.argos.id === e.destino_id) {
        return comparado.argos.nombre
    }
    switch (claveLectura(e.tipo, '').split(':')[0]) {
        case 'olt': return bd.redAcceso.olts.find(o => o.id === e.destino_id)?.nombre ?? null
        case 'zona': return bd.zonas.find(z => z.id === e.destino_id)?.nombre ?? null
        case 'plan': return bd.planes.find(p => p.id === e.destino_id)?.nombre ?? null
        default: return null
    }
}

function simular(instancia: Instancia, entradas: Entrada[], elementos: Map<string, Elemento>): Simulacion {
    const sim: Simulacion = { se_crea: [], se_liga: [], se_omite: [], fallaria: [], falta_decidir: [], escribe_en_router: [], por_olt: [], total_cambios: 0, boton: '' }
    const elegidos = new Set<string>()
    for (const e of entradas) {
        const comparado = elementos.get(claveLectura(e.tipo, e.smartolt_id))
        const linea = {
            tipo: e.tipo,
            smartolt_id: e.smartolt_id,
            nombre: e.plan?.nombre ?? e.nombre ?? comparado?.nombre ?? e.smartolt_id,
            accion: e.accion,
            destino: e.accion === 'ligar' && e.destino_id ? { id: e.destino_id, nombre: nombreDestino(e, comparado) } : null,
            motivo: comparado && comparado.recomendado.accion === e.accion ? comparado.recomendado.motivo : e.accion === 'omitir' ? 'Lo omites esta vez' : 'Elegido por ti',
        }
        if (e.accion === 'omitir') {
            sim.se_omite.push(linea)
            continue
        }
        elegidos.add(claveLectura(e.tipo, e.smartolt_id))
        if (e.tipo === 'vlan' && e.accion === 'adoptar') {
            sim.se_liga.push({ ...linea, motivo: 'Se lee el router al traer: se adopta si tiene esa VLAN' })
            continue
        }
        if (e.accion === 'ligar') {
            sim.se_liga.push(linea)
        }
        else {
            sim.se_crea.push(linea)
        }
        if (e.tipo === 'vlan' && e.accion === 'crear') {
            sim.escribe_en_router.push({ smartolt_id: e.smartolt_id, router_id: Number(e.router_id), interfaz_padre: String(e.interfaz_padre), vlan: Number((comparado?.smartolt as { vlan?: number } | undefined)?.vlan ?? 0) })
        }
    }
    for (const c of elementos.values()) {
        if (c.recomendado.requiere_dato && !elegidos.has(`${c.tipo}:${c.smartolt_id}`)) {
            sim.falta_decidir.push({ tipo: c.tipo, smartolt_id: c.smartolt_id, nombre: c.nombre, requiere_dato: c.recomendado.requiere_dato, motivo: c.recomendado.motivo })
        }
    }
    for (const o of instancia.olts.filter(x => x.presente)) {
        const comparado = elementos.get(`olt:${o.smartolt_olt_id}`)
        const hoy = comparado?.argos.id ? { id: comparado.argos.id, nombre: comparado.argos.nombre ?? '' } : null
        const puertosHoy = hoy ? bd.redAcceso.puertosPon.filter(p => p.olt_id === hoy.id).length : 0
        const puertosNuevos = entradas.filter(e => e.tipo === 'puerto_pon' && e.accion === 'crear' && e.smartolt_id.startsWith(`${o.smartolt_olt_id}:`)).length
        const vlansNuevas = entradas.filter(e => e.tipo === 'vlan' && e.accion === 'crear' && e.smartolt_id.startsWith(`${o.smartolt_olt_id}:`)).length
        const oltEntrada = entradas.find(e => e.tipo === 'olt' && e.smartolt_id === o.smartolt_olt_id)
        const alTerminar = hoy ?? (oltEntrada?.accion === 'crear' ? { id: null, nombre: oltEntrada.nombre ?? o.nombre ?? o.smartolt_olt_id } : null)
        sim.por_olt.push({
            smartolt_olt_id: o.smartolt_olt_id,
            nombre: o.nombre ?? o.smartolt_olt_id,
            hoy: { olt: hoy, puertos: puertosHoy, vlans: 0 },
            al_terminar: { olt: alTerminar, puertos: puertosHoy + puertosNuevos, puertos_nuevos: puertosNuevos, vlans: vlansNuevas, vlans_nuevas: vlansNuevas },
            onus_esperan: PUERTOS.reduce((s, p) => s + p.onus, 0),
        })
    }
    sim.total_cambios = sim.se_crea.length + sim.se_liga.length
    sim.boton = `Traer ${sim.total_cambios} ${sim.total_cambios === 1 ? 'cambio' : 'cambios'}`
    return sim
}

function totales(t: Traida): Traida['totales'] {
    return { pendiente: t.pendiente.length, hecho: t.hecho.length, fallido: t.fallido.length, omitido: t.omitido.length, deshecho: t.deshecho.length }
}

function reordenar(t: Traida, todos: ElementoTraida[]): void {
    t.pendiente = todos.filter(e => e.estado === 'pendiente')
    t.hecho = todos.filter(e => e.estado === 'hecho')
    t.fallido = todos.filter(e => e.estado === 'fallido')
    t.omitido = todos.filter(e => e.estado === 'omitido')
    t.deshecho = todos.filter(e => e.estado === 'deshecho')
    t.totales = totales(t)
    t.estado = t.pendiente.length ? 'en_proceso' : t.fallido.length ? 'con_fallos' : 'terminada'
}

const todosDe = (t: Traida) => [...t.pendiente, ...t.hecho, ...t.fallido, ...t.omitido, ...t.deshecho].sort((a, b) => a.elemento_id - b.elemento_id)

/** Lleva cada elemento pendiente por «su acción» (en fixtures: unas reglas fijas). */
function procesar(g: TraidaGuardada, renombres: Map<number, string> = new Map()): void {
    const externos = (st().externos[g.instanciaId] ??= {})
    const todos = todosDe(g.traida)
    for (const e of todos) {
        if (e.estado !== 'pendiente') {
            continue
        }
        e.intentos += 1
        const nuevoNombre = renombres.get(e.elemento_id)
        if (nuevoNombre) {
            e.nombre = nuevoNombre
        }
        const entrada = (e as ElementoTraida & { entrada?: Entrada }).entrada
        if (e.tipo === 'vlan' && e.accion === 'adoptar') {
            e.estado = 'fallido'
            e.causa = 'descubrir_no_disponible'
            e.reintentable = false
            e.problema = { type: 'urn:argosisp:problema:descubrir_no_disponible', title: 'Lectura del router no disponible', status: 501, detail: 'Este servidor todavía no sabe leer la red de acceso del router (falta el lector de RouterOS)' }
            continue
        }
        if (e.tipo === 'zona' && e.accion === 'crear' && minus(e.nombre ?? '') === 'parramos') {
            e.estado = 'fallido'
            e.causa = 'nombre_repetido'
            e.reintentable = true
            e.problema = { type: 'urn:argosisp:problema:nombre_repetido', title: 'Nombre repetido', status: 409, detail: 'Ya existe una zona con ese nombre en otra empresa' }
            continue
        }
        const clave = claveLectura(e.tipo, e.smartolt_id)
        const entidadTipo = claveLectura(e.tipo, '').split(':')[0] as 'olt' | 'puerto_pon' | 'vlan' | 'zona' | 'plan'
        const id = e.accion === 'ligar' && entrada?.destino_id ? entrada.destino_id : 9000 + e.elemento_id
        externos[clave] = { id, nombre: e.nombre ?? e.smartolt_id }
        g.externos.push({ clave, entidad_tipo: entidadTipo, entidad_id: id, accion: e.accion === 'crear' ? 'eliminar' : 'soltar', elemento_id: e.elemento_id })
        e.estado = 'hecho'
        e.causa = null
        e.reintentable = null
        e.problema = null
        e.resultado = { entidad_tipo: entidadTipo, entidad_id: id, creado: e.accion === 'crear', ligado: e.accion !== 'crear', externo_id: null, nota: null }
    }
    g.traida.terminada_en = ahora()
    reordenar(g.traida, todos)
}

function resumen(g: TraidaGuardada): Resumen {
    const t = g.traida
    const ultima = st().traidas.filter(x => x.instanciaId === g.instanciaId).at(-1)
    const deshacibles = g.externos.length
    const motivo = (): Resumen['deshacer'] => {
        if (t.deshecha_en) {
            return { posible: false, motivo_codigo: 'ya_deshecha', motivo: 'Ya se deshizo', deshacibles: 0, conservados: 0 }
        }
        if (t.estado === 'en_proceso') {
            return { posible: false, motivo_codigo: 'en_curso', motivo: 'Todavía se está trayendo', deshacibles: 0, conservados: 0 }
        }
        if (ultima !== g) {
            return { posible: false, motivo_codigo: 'no_es_la_ultima', motivo: 'Solo se deshace la última traída', deshacibles: 0, conservados: 0 }
        }
        if (!deshacibles) {
            return { posible: false, motivo_codigo: 'nada_que_deshacer', motivo: 'No creó ni ligó nada', deshacibles: 0, conservados: 0 }
        }
        return { posible: true, motivo_codigo: null, motivo: null, deshacibles, conservados: 0 }
    }
    return { id: t.id, estado: t.estado, creada_por: t.creada_por, creada_en: t.creada_en, terminada_en: t.terminada_en, deshecha_en: t.deshecha_en, deshecha_por: t.deshecha_por, totales: t.totales, deshacer: motivo() }
}

function deshacerDe(g: TraidaGuardada): Deshacer {
    const todos = todosDe(g.traida)
    return {
        traida_id: g.traida.id,
        deshechos: g.externos.map((x) => {
            const e = todos.find(y => y.elemento_id === x.elemento_id)!
            return { elemento_id: x.elemento_id, tipo: e.tipo, smartolt_id: e.smartolt_id, nombre: e.nombre, accion: x.accion, entidad_tipo: x.entidad_tipo, entidad_id: x.entidad_id, motivo: null }
        }),
        conservados: [],
    }
}

function traidaDe(solicitud: SolicitudFixture): TraidaGuardada | null {
    const id = idDe(solicitud)
    return st().traidas.find(g => g.traida.id === id) ?? null
}

function sinEntrada(t: Traida): Traida {
    const limpiar = (lista: ElementoTraida[]) => lista.map(({ entrada: _entrada, ...e }: ElementoTraida & { entrada?: Entrada }) => e)
    return { ...t, pendiente: limpiar(t.pendiente), hecho: limpiar(t.hecho), fallido: limpiar(t.fallido), omitido: limpiar(t.omitido), deshecho: limpiar(t.deshecho) }
}

export const rutasSmartoltTraer: RutasFixture = {
    /** Interfaces del router (lectura en vivo por la API REST); un router con «caído» en el nombre no responde (502). */
    'GET /api/v1/routers/:id/interfaces': conPermiso('red_acceso.descubrir', (solicitud) => {
        const id = idDe(solicitud)
        const nas = bd.routers.find(x => x.id === id)
        if (!nas) {
            return noEncontrado('el router')
        }
        if (nas.nombre.toLowerCase().includes('caído')) {
            return problemaTipado(502, 'router_no_responde', 'El router no respondió', `${nas.nombre} no respondió a su API REST`)
        }
        const fila = (nombre: string, tipo: string, extra: Partial<Schema<'InterfacesRouter'>['interfaces'][number]> = {}) => ({ nombre, tipo, deshabilitada: false, activa: true, comentario: null, ...extra })
        const cuerpo: Schema<'InterfacesRouter'> = {
            router_id: nas.id,
            interfaces: [fila('bridge-clientes', 'bridge'), fila('ether1', 'ether', { comentario: 'WAN' }), fila('ether5', 'ether', { activa: false }), fila('sfp1', 'sfp', { comentario: 'OLT' }), fila('sfp2', 'sfp', { deshabilitada: true, activa: false })],
        }
        return { status: 200, cuerpo }
    }),

    'GET /api/v1/integraciones/smartolt/instancias/:id/configuracion': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        // Como `infra/smartolt-simulado`: el token elige el error (también el nombre, en las pruebas de Vitest).
        const token = bd.operacionPm.tokensSmartolt[r.instancia.id] ?? ''
        if (token.includes('403') || r.instancia.nombre.includes('403')) {
            return problemaTipado(403, 'smartolt_acceso_negado', 'SmartOLT negó el acceso', 'Token inválido. Revisa el token de la cuenta (y sus restricciones) en SmartOLT')
        }
        if (token.includes('429') || r.instancia.nombre.includes('429')) {
            const respuesta = problemaTipado(429, 'smartolt_limite', 'Límite de SmartOLT', 'SmartOLT llegó a su límite de llamadas de esta cuenta')
            return { ...respuesta, cuerpo: { ...(respuesta.cuerpo as object), retry_after: 1800 }, headers: { 'Retry-After': '1800' } }
        }
        return { status: 200, cuerpo: lectura(r.instancia, solicitud) }
    }),

    'POST /api/v1/integraciones/smartolt/instancias/:id/traer/simular': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        const v = validar(r.instancia, solicitud)
        return v.ok ? { status: 200, cuerpo: simular(r.instancia, v.entradas, v.elementos) } : v.falla
    }),

    'POST /api/v1/integraciones/smartolt/instancias/:id/traer': conPermiso('smartolt.traer_configuracion', conIdempotencia((solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        const enCurso = st().traidas.find(g => g.instanciaId === r.instancia.id && g.traida.estado === 'en_proceso')
        if (enCurso) {
            return problemaTipado(409, 'traida_en_curso', 'Traída en curso', `Ya se está trayendo la configuración de esta cuenta (traída ${enCurso.traida.id})`)
        }
        const v = validar(r.instancia, solicitud)
        if (!v.ok) {
            return v.falla
        }
        const id = st().traidas.reduce((m, g) => Math.max(m, g.traida.id), 0) + 1
        let elementoId = st().traidas.reduce((m, g) => Math.max(m, ...todosDe(g.traida).map(e => e.elemento_id)), 0)
        const todos: ElementoTraida[] = v.entradas.map((e) => {
            elementoId += 1
            return {
                elemento_id: elementoId,
                tipo: e.tipo,
                smartolt_id: e.smartolt_id,
                nombre: e.plan?.nombre ?? e.nombre ?? v.elementos.get(claveLectura(e.tipo, e.smartolt_id))?.nombre ?? null,
                accion: e.accion,
                estado: e.accion === 'omitir' ? 'omitido' : 'pendiente',
                resultado: null,
                causa: null,
                reintentable: null,
                problema: null,
                intentos: 0,
                conservado_motivo: null,
                entrada: e,
            } as ElementoTraida
        })
        const traida: Traida = {
            id,
            instancia_id: r.instancia.id,
            empresa_id: r.instancia.empresa_id,
            estado: 'en_proceso',
            creada_por: nombreUsuario(solicitud),
            creada_en: ahora(),
            terminada_en: null,
            deshecha_en: null,
            deshecha_por: null,
            totales: { pendiente: 0, hecho: 0, fallido: 0, omitido: 0, deshecho: 0 },
            hecho: [],
            fallido: [],
            omitido: [],
            pendiente: [],
            deshecho: [],
        }
        reordenar(traida, todos)
        traida.estado = 'en_proceso'
        const guardada: TraidaGuardada = { instanciaId: r.instancia.id, traida, externos: [] }
        st().traidas.push(guardada)
        Reflect.deleteProperty(st().borradores, r.instancia.id)
        registrarAccion(solicitud, 'smartolt.traer_configuracion', { tipo: 'instancia_smartolt', id: r.instancia.id }, { traida_id: id, elementos: v.entradas.length })
        diferir(st().demoraMs, () => procesar(guardada))
        return { status: 202, cuerpo: { traida_id: id, estado: 'en_proceso' } }
    })),

    'GET /api/v1/integraciones/smartolt/traidas/:id': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const g = traidaDe(solicitud)
        return g ? { status: 200, cuerpo: sinEntrada(g.traida) } : noEncontrado('la traída')
    }),

    'POST /api/v1/integraciones/smartolt/traidas/:id/reintentar': conPermiso('smartolt.traer_configuracion', conIdempotencia((solicitud) => {
        const g = traidaDe(solicitud)
        if (!g) {
            return noEncontrado('la traída')
        }
        if (g.traida.estado === 'en_proceso') {
            return problemaTipado(409, 'traida_en_curso', 'Traída en curso', 'Espera a que termine')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const cambios = (cuerpo.cambios ?? []) as Array<{ elemento_id: number, nombre: string }>
        const elegidos = Array.isArray(cuerpo.elementos) ? (cuerpo.elementos as number[]) : null
        const todos = todosDe(g.traida)
        // `elementos` (el «Reintentar» de una fila): solo esos, y cada uno tiene que ser un fallo de esta traída.
        const ajenos = (elegidos ?? []).filter(id => !todos.some(e => e.elemento_id === id && e.estado === 'fallido'))
        if (ajenos.length) {
            return datosInvalidos(ajenos.map(id => ({ field: 'elementos', rule: 'fallido', message: `El elemento ${id} no es un fallo de esta traída` })))
        }
        let elementos = 0
        for (const e of todos) {
            if (elegidos && !elegidos.includes(e.elemento_id)) {
                continue
            }
            if (e.estado === 'fallido' && (e.reintentable || cambios.some(c => c.elemento_id === e.elemento_id))) {
                e.estado = 'pendiente'
                elementos += 1
            }
        }
        if (!elementos) {
            return problemaTipado(409, 'nada_que_reintentar', 'Nada que reintentar', 'Lo que falló no se arregla reintentando: cámbialo o déjalo')
        }
        reordenar(g.traida, todos)
        registrarAccion(solicitud, 'smartolt.reintentar_traida', { tipo: 'traida_smartolt', id: g.traida.id }, { cambios })
        diferir(st().demoraMs, () => procesar(g, new Map(cambios.map(c => [c.elemento_id, c.nombre]))))
        return { status: 202, cuerpo: { traida_id: g.traida.id, estado: 'en_proceso', elementos } }
    })),

    'GET /api/v1/integraciones/smartolt/instancias/:id/traidas': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        const lista = st().traidas.filter(g => g.instanciaId === r.instancia.id).map(resumen).reverse()
        return { status: 200, cuerpo: { data: lista, nextCursor: null } }
    }),

    'POST /api/v1/integraciones/smartolt/traidas/:id/deshacer/simular': conPermiso('smartolt.deshacer_traida', (solicitud) => {
        const g = traidaDe(solicitud)
        if (!g) {
            return noEncontrado('la traída')
        }
        const d = deshacerDe(g)
        return { status: 200, cuerpo: { ...d, boton: `Deshacer ${d.deshechos.length} ${d.deshechos.length === 1 ? 'cambio' : 'cambios'}` } }
    }),

    'POST /api/v1/integraciones/smartolt/traidas/:id/deshacer': conPermiso('smartolt.deshacer_traida', conIdempotencia((solicitud) => {
        const g = traidaDe(solicitud)
        if (!g) {
            return noEncontrado('la traída')
        }
        const r = resumen(g)
        if (!r.deshacer.posible) {
            const codigo = r.deshacer.motivo_codigo === 'no_es_la_ultima' ? 'traida_no_es_la_ultima' : r.deshacer.motivo_codigo === 'ya_deshecha' ? 'traida_ya_deshecha' : r.deshacer.motivo_codigo === 'en_curso' ? 'traida_en_curso' : 'nada_que_deshacer'
            return problemaTipado(409, codigo, 'No se puede deshacer', r.deshacer.motivo ?? undefined)
        }
        const d = deshacerDe(g)
        const externos = st().externos[g.instanciaId] ?? {}
        for (const x of g.externos) {
            Reflect.deleteProperty(externos, x.clave)
        }
        const todos = todosDe(g.traida)
        for (const e of todos) {
            if (e.estado === 'hecho') {
                e.estado = 'deshecho'
            }
        }
        g.externos = []
        reordenar(g.traida, todos)
        g.traida.deshecha_en = ahora()
        g.traida.deshecha_por = nombreUsuario(solicitud)
        registrarAccion(solicitud, 'smartolt.deshacer_traida', { tipo: 'traida_smartolt', id: g.traida.id }, {})
        return { status: 200, cuerpo: d }
    })),

    'GET /api/v1/integraciones/smartolt/instancias/:id/borrador': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        const b = st().borradores[r.instancia.id]
        return b ? { status: 200, cuerpo: b } : noEncontrado('una traída a medias')
    }),

    'PUT /api/v1/integraciones/smartolt/instancias/:id/borrador': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const actual = st().borradores[r.instancia.id]
        if ((actual?.version ?? 0) !== cuerpo.version) {
            const quien = actual?.guardado_por?.nombre ?? 'Otra persona'
            return problemaTipado(409, 'conflicto_version', 'Otra persona guardó esta traída', `${quien} guardó la traída a medias mientras la editabas. Vuelve a abrirla para ver sus elecciones.`)
        }
        const nuevo: Borrador = {
            instancia_id: r.instancia.id,
            paso: cuerpo.paso as Borrador['paso'],
            elecciones: (cuerpo.elecciones ?? []) as Borrador['elecciones'],
            empresa_id: r.instancia.empresa_id,
            lectura_id: (cuerpo.lectura_id as number | null) ?? null,
            huella: (cuerpo.huella as string | null) ?? null,
            guardado_por: nombreUsuario(solicitud),
            guardado_en: ahora(),
            version: (actual?.version ?? 0) + 1,
        }
        st().borradores[r.instancia.id] = nuevo
        registrarAccion(solicitud, 'smartolt.guardar_borrador', { tipo: 'instancia_smartolt', id: r.instancia.id }, { paso: nuevo.paso })
        return { status: 200, cuerpo: nuevo }
    }),

    'DELETE /api/v1/integraciones/smartolt/instancias/:id/borrador': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        Reflect.deleteProperty(st().borradores, r.instancia.id)
        registrarAccion(solicitud, 'smartolt.descartar_borrador', { tipo: 'instancia_smartolt', id: r.instancia.id }, {})
        return { status: 204 }
    }),

    'GET /api/v1/integraciones/smartolt/instancias/:id/omitidos': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        return r.ok ? { status: 200, cuerpo: st().omitidos[r.instancia.id] ?? [] } : r.falla
    }),

    'POST /api/v1/integraciones/smartolt/instancias/:id/omitidos': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        const cuerpo = cuerpoObjeto(solicitud) as { tipo: Omitido['tipo'], smartolt_id: string, nombre?: string | null }
        const lista = (st().omitidos[r.instancia.id] ??= [])
        const ya = lista.some(o => o.tipo === cuerpo.tipo && o.smartolt_id === cuerpo.smartolt_id)
        if (!ya) {
            lista.push({ tipo: cuerpo.tipo, smartolt_id: cuerpo.smartolt_id, nombre: cuerpo.nombre ?? null, omitido_por: nombreUsuario(solicitud)?.nombre ?? null, omitido_en: ahora() })
            registrarAccion(solicitud, 'smartolt.omitir_siempre', { tipo: 'instancia_smartolt', id: r.instancia.id }, cuerpo)
        }
        return { status: 200, cuerpo: { creado: !ya } }
    }),

    'DELETE /api/v1/integraciones/smartolt/instancias/:id/omitidos': conPermiso('smartolt.traer_configuracion', (solicitud) => {
        const r = instanciaDe(solicitud)
        if (!r.ok) {
            return r.falla
        }
        const tipo = solicitud.query.get('tipo')
        const smartoltId = solicitud.query.get('smartolt_id')
        const lista = st().omitidos[r.instancia.id] ?? []
        const quedan = lista.filter(o => !(o.tipo === tipo && o.smartolt_id === smartoltId))
        st().omitidos[r.instancia.id] = quedan
        if (quedan.length !== lista.length) {
            registrarAccion(solicitud, 'smartolt.volver_a_sugerir', { tipo: 'instancia_smartolt', id: r.instancia.id }, { tipo, smartolt_id: smartoltId })
        }
        return { status: 200, cuerpo: { quitado: quedan.length !== lista.length } }
    }),
}
