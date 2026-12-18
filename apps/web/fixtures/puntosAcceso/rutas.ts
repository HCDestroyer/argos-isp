import type { Problem, Schema } from '@argosisp/contracts'
import type { RespuestaFixture, RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, numeroQuery, paginar, problemaTipado, registrarAccion, usuariosPorToken, versionCambiada } from '../comun'
import { ocupacionRed } from '../routers/pools'
import type { FilaAntena } from './datos'

/**
 * Puntos de acceso como la API de A1 (`contratos/antenas.md` §6 y §7): lista de PON y antenas lado a
 * lado, alta y edición de antenas con su rango (409 `punto_duplicado`, `red_de_otro_punto`) y «Mover
 * a otro router» (422 `rango_insuficiente` y `red_en_uso` sin cambiar nada; 202 con el movimiento,
 * que avanza dos servicios por lectura como el job del núcleo).
 */

type Punto = Schema<'PuntoAcceso'>
type Movimiento = Schema<'MovimientoPuntoAcceso'>
type Errores = NonNullable<Problem['errors']>

const pa = () => bd.puntosAcceso
const TIPOS_ANTENA = ['sectorial', 'ptmp', 'ptp', 'omni'] as const

function sumarOcupacion(lista: Schema<'OcupacionPool'>[]): Schema<'OcupacionPool'> | null {
    if (!lista.length) {
        return null
    }
    const total = lista.reduce((t, o) => t + o.total, 0)
    const asignadas = lista.reduce((t, o) => t + o.asignadas, 0)
    const libres = lista.reduce((t, o) => t + o.libres, 0)
    const reservadas = lista.reduce((t, o) => t + o.reservadas, 0)
    return { total, asignadas, libres, reservadas, porcentaje: asignadas + libres === 0 ? 0 : Math.round((asignadas / (asignadas + libres)) * 1000) / 10 }
}

function serviciosVivos(id: number): number[] {
    return (pa().servicios[id] ?? []).filter(s => bd.servicios.find(x => x.id === s)?.estado !== 'retirado')
}

function comunes(id: number, routerId: number | null) {
    const redes = (pa().rangos[id] ?? []).map(r => bd.redesIpv4.find(x => x.id === r)).filter((r): r is Schema<'RedIpv4'> => Boolean(r))
    const redesV = redes.map(r => ({ id: r.id, cidr: r.cidr, ocupacion: ocupacionRed(r) }))
    return {
        router_nombre: bd.routers.find(r => r.id === routerId)?.nombre ?? null,
        redes_ipv4: redesV,
        ocupacion: sumarOcupacion(redesV.map(r => r.ocupacion)),
        vlans: bd.redAcceso.vlans.filter(v => v.puerto_pon_id === id).map(v => ({ id: v.id, router_id: v.router_id, nombre: v.nombre, vlan_id: v.vlan_id })),
        servicios: serviciosVivos(id).length,
        // Con IP pública: en los fixtures, los que el router nuevo no podrá reasignar (§4).
        servicios_ip_publica: serviciosVivos(id).filter(s => pa().sinPublicaLibre.includes(s)).length,
        movimiento_en_curso_id: pa().movimientos.find(m => m.punto_acceso_id === id && m.estado === 'en_curso')?.id ?? null,
        solo_lectura: false,
    }
}

export function vistaAntena(fila: FilaAntena): Punto {
    return {
        ...fila,
        etiqueta: fila.nombre ?? '',
        olt_nombre: null,
        zona_nombre: bd.zonas.find(z => z.id === fila.zona_id)?.nombre ?? null,
        ...comunes(fila.id, fila.router_id),
    }
}

function puntosPon(): Punto[] {
    return bd.redAcceso.puertosPon.map((puerto) => {
        const olt = bd.redAcceso.olts.find(o => o.id === puerto.olt_id)
        const routerId = pa().routerPon[puerto.id] ?? null
        return {
            id: puerto.id,
            tipo: 'pon',
            etiqueta: `${olt?.nombre ?? 'OLT'} · ${puerto.identificador}`,
            nombre: null,
            olt_id: puerto.olt_id,
            olt_nombre: olt?.nombre ?? null,
            identificador: puerto.identificador,
            router_id: routerId,
            empresa_id: olt?.empresa_id ?? null,
            zona_id: null,
            zona_nombre: null,
            activo: true,
            descripcion: puerto.descripcion,
            origen: 'argos',
            id_externo: null,
            antena: null,
            ...comunes(puerto.id, routerId),
            version: puerto.version,
            created_at: puerto.created_at,
            updated_at: puerto.updated_at,
        }
    })
}

function todos(): Punto[] {
    return [...pa().antenas.map(vistaAntena), ...puntosPon()]
}

function buscarPunto(id: number): Punto | undefined {
    return todos().find(p => p.id === id)
}

/** Redes de otro punto (reservadas) y de otro router: 409 / 422 como la API. */
function revisarRango(redes: unknown, routerId: number, puntoId: number | null): RespuestaFixture | null {
    if (!Array.isArray(redes)) {
        return null
    }
    for (const redId of redes) {
        const red = bd.redesIpv4.find(r => r.id === redId)
        if (!red || red.router_id !== routerId) {
            return datosInvalidos([{ field: 'redes_ipv4_ids', message: 'La red no es del router del punto' }])
        }
        const duenio = Object.entries(pa().rangos).find(([id, lista]) => Number(id) !== puntoId && lista.includes(red.id))
        if (duenio) {
            return problemaTipado(409, 'red_de_otro_punto', 'Red de otro punto', `${red.cidr} ya es el rango de otro punto de acceso`, [{ field: 'redes_ipv4_ids', message: 'Ya es el rango de otro punto' }])
        }
    }
    return null
}

function validarAntena(cuerpo: Record<string, unknown>, creando: boolean): Errores {
    const errores: Errores = []
    if (creando || 'nombre' in cuerpo) {
        if (typeof cuerpo.nombre !== 'string' || !cuerpo.nombre.trim()) {
            errores.push({ field: 'nombre', message: 'El nombre es obligatorio' })
        }
    }
    if ((creando || 'tipo_antena' in cuerpo) && !TIPOS_ANTENA.includes(cuerpo.tipo_antena as typeof TIPOS_ANTENA[number])) {
        errores.push({ field: 'tipo_antena', message: 'Tipo de antena no válido' })
    }
    if (typeof cuerpo.azimut_grados === 'number' && (cuerpo.azimut_grados < 0 || cuerpo.azimut_grados > 359)) {
        errores.push({ field: 'azimut_grados', message: 'De 0 a 359' })
    }
    return errores
}

function nombreRepetido(nombre: string, routerId: number, id: number | null): boolean {
    return pa().antenas.some(a => a.id !== id && a.router_id === routerId && a.nombre?.toLowerCase() === nombre.trim().toLowerCase())
}

function datosAntena(cuerpo: Record<string, unknown>, anterior: FilaAntena['antena']): NonNullable<FilaAntena['antena']> {
    const texto = (clave: string, previo: string | null) => (clave in cuerpo ? (typeof cuerpo[clave] === 'string' ? cuerpo[clave] : null) : previo)
    const numero = (clave: string, previo: number | null) => (clave in cuerpo ? (typeof cuerpo[clave] === 'number' ? cuerpo[clave] : null) : previo)
    return {
        tipo_antena: TIPOS_ANTENA.find(t => t === cuerpo.tipo_antena) ?? anterior?.tipo_antena ?? 'sectorial',
        marca: texto('marca', anterior?.marca ?? null),
        modelo: texto('modelo', anterior?.modelo ?? null),
        ip_gestion: texto('ip_gestion', anterior?.ip_gestion ?? null),
        frecuencia_mhz: numero('frecuencia_mhz', anterior?.frecuencia_mhz ?? null),
        ancho_canal_mhz: numero('ancho_canal_mhz', anterior?.ancho_canal_mhz ?? null),
        ssid: texto('ssid', anterior?.ssid ?? null),
        coordenadas: texto('coordenadas', anterior?.coordenadas ?? null),
        azimut_grados: numero('azimut_grados', anterior?.azimut_grados ?? null),
        puerto_gestion: numero('puerto_gestion', anterior?.puerto_gestion ?? null),
        usuario_gestion: texto('usuario_gestion', anterior?.usuario_gestion ?? null),
        tiene_clave: anterior?.tiene_clave ?? false,
        altura_m: numero('altura_m', anterior?.altura_m ?? null),
    }
}

function usuarioDe(solicitud: SolicitudFixture): number | null {
    return solicitud.token ? usuariosPorToken[solicitud.token]?.id ?? null : null
}

function nombreUsuario(solicitud: SolicitudFixture): string | null {
    return solicitud.token ? usuariosPorToken[solicitud.token]?.nombre ?? null : null
}

/* ---------------------------------------------------------------- job de movimiento */

/** IPv4 nueva en la red del rango: la siguiente libre del /24 (como la IPAM, sin repetir). */
function siguienteIp(redId: number | null): string | null {
    const red = bd.redesIpv4.find(r => r.id === redId)
    if (!red) {
        return null
    }
    const base = red.cidr.split('/')[0]?.split('.').slice(0, 3).join('.') ?? ''
    const usadas = new Set(bd.servicios.map(s => s.ipv4))
    for (let n = 20; n < 255; n++) {
        if (!usadas.has(`${base}.${n}`)) {
            return `${base}.${n}`
        }
    }
    return null
}

/** Como el cron `puntos_acceso_movimientos`: dos servicios pendientes por lectura. */
function avanzar(movimiento: Movimiento): void {
    if (movimiento.estado !== 'en_curso') {
        return
    }
    const destino = bd.routers.find(r => r.id === movimiento.a_router_id)
    const rango = movimiento.rango as { modo?: string, red_ids?: number[] }
    for (const fila of movimiento.servicios.filter(s => s.resultado === 'pendiente').slice(0, 2)) {
        const motivo = pa().fallaran[fila.servicio_id]
        if (motivo) {
            fila.resultado = 'fallido'
            fila.motivo = motivo
            continue
        }
        const servicio = bd.servicios.find(s => s.id === fila.servicio_id)
        const sinPublica = pa().sinPublicaLibre.includes(fila.servicio_id)
        if (servicio && sinPublica) {
            // §4: el router nuevo no tiene IP pública libre; conserva la anterior y queda marcado.
            servicio.router_id = movimiento.a_router_id
            servicio.router_nombre = destino?.nombre ?? servicio.router_nombre
            servicio.ip_publica_pendiente_desde = ahora()
            servicio.version++
            fila.resultado = 'movido'
            fila.motivo = `${destino?.nombre ?? 'El router nuevo'} no tenía IP pública libre`
            fila.ip_publica_pendiente = true
            fila.ipv4_nueva = servicio.ipv4
            continue
        }
        if (servicio) {
            servicio.router_id = movimiento.a_router_id
            servicio.router_nombre = destino?.nombre ?? servicio.router_nombre
            if (rango.modo !== 'mover_red') {
                servicio.ipv4 = siguienteIp(rango.red_ids?.[0] ?? null) ?? servicio.ipv4
            }
            servicio.version++
            fila.ipv4_nueva = servicio.ipv4
        }
        fila.resultado = 'movido'
        fila.motivo = null
    }
    movimiento.movidos = movimiento.servicios.filter(s => s.resultado === 'movido').length
    movimiento.fallidos = movimiento.servicios.filter(s => s.resultado === 'fallido').length
    movimiento.pendientes = movimiento.servicios.filter(s => s.resultado === 'pendiente').length
    movimiento.ip_publica_pendiente = movimiento.servicios.filter(s => s.ip_publica_pendiente).length
    if (!movimiento.pendientes) {
        movimiento.estado = movimiento.fallidos ? 'con_fallos' : 'terminado'
        movimiento.terminado_en = ahora()
    }
}

export const rutasPuntosAcceso: RutasFixture = {
    /** `GET /servicios/ip-publica-pendiente/resumen` (`contratos/antenas.md` §4, `servicios.ver`). */
    'GET /api/v1/servicios/ip-publica-pendiente/resumen': conPermiso('servicios.ver', (solicitud) => {
        const routerId = numeroQuery(solicitud, 'router_id')
        const marcados = bd.servicios.filter(s => s.estado !== 'retirado' && s.ip_publica_pendiente_desde && (routerId === undefined || s.router_id === routerId))
        const porRouter = new Map<number, number>()
        for (const s of marcados) {
            // Un servicio de solo cable no tiene router ni IP pública: no entra en el resumen por router.
            if (s.router_id !== null) {
                porRouter.set(s.router_id, (porRouter.get(s.router_id) ?? 0) + 1)
            }
        }
        const resumen: Schema<'ResumenIpPublicaPendiente'> = {
            total: marcados.length,
            desde: marcados.map(s => s.ip_publica_pendiente_desde ?? '').sort()[0] ?? null,
            por_router: [...porRouter.entries()].map(([id, total]) => ({ router_id: id, router_nombre: bd.routers.find(r => r.id === id)?.nombre ?? '', total })),
        }
        return { status: 200, cuerpo: resumen }
    }),

    'GET /api/v1/puntos-acceso': conPermiso('red_acceso.ver', (solicitud) => {
        const tipo = solicitud.query.get('tipo')
        const routerId = numeroQuery(solicitud, 'router_id')
        const zonaId = numeroQuery(solicitud, 'zona_id')
        const q = (solicitud.query.get('q') ?? '').trim().toLowerCase()
        const filas = todos()
            .filter(p => !tipo || p.tipo === tipo)
            .filter(p => routerId === undefined || p.router_id === routerId)
            .filter(p => zonaId === undefined || p.zona_id === zonaId)
            .filter(p => !q || [p.etiqueta, p.router_nombre, p.antena?.marca, p.antena?.modelo, p.antena?.ssid].some(v => v?.toLowerCase().includes(q)))
        return { status: 200, cuerpo: paginar(filas, solicitud, 50) }
    }),

    'GET /api/v1/puntos-acceso/movimientos/:id': conPermiso('red_acceso.ver', (solicitud) => {
        const movimiento = pa().movimientos.find(m => m.id === idDe(solicitud))
        if (!movimiento) {
            return noEncontrado('el movimiento')
        }
        avanzar(movimiento)
        return { status: 200, cuerpo: structuredClone(movimiento) }
    }),

    'POST /api/v1/puntos-acceso/movimientos/:id/reintentar': conPermiso('puntos_acceso.mover_router', (solicitud) => {
        const movimiento = pa().movimientos.find(m => m.id === idDe(solicitud))
        if (!movimiento) {
            return noEncontrado('el movimiento')
        }
        for (const fila of movimiento.servicios.filter(s => s.resultado === 'fallido')) {
            fila.resultado = 'pendiente'
            fila.motivo = null
            pa().fallaran = Object.fromEntries(Object.entries(pa().fallaran).filter(([id]) => Number(id) !== fila.servicio_id))
        }
        movimiento.estado = 'en_curso'
        movimiento.terminado_en = null
        movimiento.fallidos = 0
        movimiento.pendientes = movimiento.servicios.filter(s => s.resultado === 'pendiente').length
        registrarAccion(solicitud, 'puntos_acceso.reintentar_movimiento', { tipo: 'punto_acceso', id: movimiento.punto_acceso_id }, { movimiento_id: movimiento.id })
        return { status: 200, cuerpo: structuredClone(movimiento) }
    }),

    'GET /api/v1/puntos-acceso/:id': conPermiso('red_acceso.ver', (solicitud) => {
        const punto = buscarPunto(idDe(solicitud) ?? 0)
        return punto ? { status: 200, cuerpo: punto } : noEncontrado('el punto de acceso')
    }),

    'GET /api/v1/puntos-acceso/:id/movimientos': conPermiso('red_acceso.ver', (solicitud) => {
        const id = idDe(solicitud) ?? 0
        if (!buscarPunto(id)) {
            return noEncontrado('el punto de acceso')
        }
        const estado = solicitud.query.get('estado')
        const nombre = (routerId: number | null) => bd.routers.find(r => r.id === routerId)?.nombre ?? null
        const filas: Schema<'MovimientoPuntoAccesoResumen'>[] = pa().movimientos
            .filter(m => m.punto_acceso_id === id && (!estado || m.estado === estado))
            .sort((a, b) => b.id - a.id)
            .map(m => ({
                id: m.id,
                punto_acceso_id: m.punto_acceso_id,
                de_router_id: m.de_router_id,
                de_router_nombre: nombre(m.de_router_id),
                a_router_id: m.a_router_id,
                a_router_nombre: nombre(m.a_router_id),
                motivo: m.motivo,
                estado: m.estado,
                total: m.total,
                movidos: m.movidos,
                fallidos: m.fallidos,
                pendientes: m.pendientes,
                ip_publica_pendiente: m.ip_publica_pendiente,
                iniciado_por: m.iniciado_por,
                iniciado_por_nombre: bd.usuarios.find(u => u.id === m.iniciado_por)?.nombre ?? null,
                created_at: m.created_at,
                terminado_en: m.terminado_en,
            }))
        return { status: 200, cuerpo: paginar(filas, solicitud, 50) }
    }),

    /** Routers a los que se puede mover el punto, con su contacto y sus IP libres (selector de «Mover»). */
    'GET /api/v1/puntos-acceso/:id/destinos': conPermiso('red_acceso.ver', (solicitud) => {
        const punto = buscarPunto(idDe(solicitud) ?? 0)
        if (!punto) {
            return noEncontrado('el punto de acceso')
        }
        const necesitan = serviciosVivos(punto.id).filter(s => !pa().sinPublicaLibre.includes(s)).length
        const reservadas = new Set(Object.entries(pa().rangos).filter(([id]) => Number(id) !== punto.id).flatMap(([, l]) => l))
        const destinos: Schema<'DestinosPuntoAcceso'> = {
            necesitan,
            routers: bd.routers.filter(r => r.id !== punto.router_id).map((r) => {
                const redes = bd.redesIpv4.filter(x => x.router_id === r.id && !reservadas.has(x.id))
                const privadas = redes.filter(x => !x.publica).map(x => ocupacionRed(x).libres)
                const mejor = Math.max(0, ...privadas)
                return {
                    router_id: r.id,
                    nombre: r.nombre,
                    en_linea: bd.routersSinRespuesta.includes(r.id) ? false : true,
                    ultimo_contacto: ahora(),
                    ipv4_libres: privadas.reduce((t, n) => t + n, 0),
                    ipv4_libres_mejor_red: mejor,
                    ipv4_publicas_libres: redes.filter(x => x.publica).reduce((t, x) => t + ocupacionRed(x).libres, 0),
                    cabe: punto.redes_ipv4.length ? mejor >= necesitan : privadas.reduce((t, n) => t + n, 0) >= necesitan,
                }
            }),
        }
        return { status: 200, cuerpo: destinos }
    }),

    'GET /api/v1/puntos-acceso/:id/historial': conPermiso('red_acceso.ver', (solicitud) => {
        const id = idDe(solicitud) ?? 0
        if (!buscarPunto(id)) {
            return noEncontrado('el punto de acceso')
        }
        const tramos = pa().tramos.filter(t => t.punto_acceso_id === id).sort((a, b) => b.id - a.id).map(({ punto_acceso_id: _p, ...t }) => t)
        return { status: 200, cuerpo: tramos }
    }),

    'POST /api/v1/puntos-acceso/:id/mover-router': conPermiso('puntos_acceso.mover_router', conIdempotencia((solicitud) => {
        const punto = buscarPunto(idDe(solicitud) ?? 0)
        if (!punto) {
            return noEncontrado('el punto de acceso')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== punto.version) {
            return versionCambiada()
        }
        if (punto.movimiento_en_curso_id) {
            return problemaTipado(409, 'movimiento_en_curso', 'Movimiento en curso', 'Este punto ya se está moviendo')
        }
        const destino = bd.routers.find(r => r.id === cuerpo.router_id)
        if (!destino) {
            return datosInvalidos([{ field: 'router_id', message: 'Elige el router nuevo' }])
        }
        if (destino.id === punto.router_id) {
            return problemaTipado(422, 'mismo_router', 'Mismo router', 'El punto ya cuelga de ese router', [{ field: 'router_id', message: 'Ya cuelga de este router' }])
        }
        if (typeof cuerpo.motivo !== 'string' || !cuerpo.motivo.trim()) {
            return datosInvalidos([{ field: 'motivo', message: 'Escribe el motivo' }])
        }
        const modo = punto.redes_ipv4.length ? (cuerpo.rango === 'red' || cuerpo.rango === 'mover_red' ? cuerpo.rango : 'automatico') : 'sin_rango'
        const servicios = serviciosVivos(punto.id)
        const reservadas = new Set(Object.entries(pa().rangos).filter(([id]) => Number(id) !== punto.id).flatMap(([, l]) => l))
        let redIds: number[] = []
        if (modo === 'mover_red') {
            const enUso = punto.redes_ipv4.find(r => bd.redAcceso.servidoresPppoe.some(s => s.red_ipv4_id === r.id))
            if (enUso) {
                const servidor = bd.redAcceso.servidoresPppoe.find(s => s.red_ipv4_id === enUso.id)
                return problemaTipado(422, 'red_en_uso', 'Red en uso', `${enUso.cidr} la usa también el servidor PPPoE ${servidor?.nombre ?? ''} de ${punto.router_nombre ?? 'el router anterior'}`, [{ field: 'rango', message: 'La red la usa otra cosa del router anterior' }])
            }
            redIds = punto.redes_ipv4.map(r => r.id)
        }
        else if (modo === 'red' || modo === 'automatico') {
            const candidatas = bd.redesIpv4.filter(r => r.router_id === destino.id && !r.publica && !reservadas.has(r.id))
            const red = modo === 'red' ? candidatas.find(r => r.id === cuerpo.red_id) : candidatas.find(r => ocupacionRed(r).libres >= servicios.length)
            const libres = red ? ocupacionRed(red).libres : 0
            if (!red || libres < servicios.length) {
                return problemaTipado(422, 'rango_insuficiente', 'No caben', `No caben: ${servicios.length} clientes con IP privada y ${libres} libres. No se cambió nada.`, [{ field: 'red_id', message: `servicios=${servicios.length}, libres=${libres}` }])
            }
            redIds = [red.id]
        }
        const anterior = punto.router_id
        if (punto.tipo === 'antena') {
            const fila = pa().antenas.find(a => a.id === punto.id)!
            fila.router_id = destino.id
            fila.version++
        }
        else {
            pa().routerPon[punto.id] = destino.id
        }
        if (modo === 'mover_red') {
            for (const red of bd.redesIpv4.filter(r => redIds.includes(r.id))) {
                red.router_id = destino.id
            }
        }
        else if (modo !== 'sin_rango') {
            pa().rangos[punto.id] = redIds
        }
        const usuario = usuarioDe(solicitud)
        const movimiento: Movimiento = {
            id: siguienteId(pa().movimientos),
            punto_acceso_id: punto.id,
            de_router_id: anterior,
            a_router_id: destino.id,
            rango: { modo, red_ids: redIds } as unknown as Movimiento['rango'],
            motivo: cuerpo.motivo.trim(),
            estado: servicios.length ? 'en_curso' : 'terminado',
            total: servicios.length,
            movidos: 0,
            fallidos: 0,
            pendientes: servicios.length,
            ip_publica_pendiente: 0,
            limpieza_pendiente: bd.routersSinRespuesta.includes(anterior ?? 0) ? [anterior ?? 0] : [],
            servicios: servicios.map((s) => {
                const fila = bd.servicios.find(x => x.id === s)
                return { servicio_id: s, codigo: fila?.codigo ?? null, cliente_id: fila?.cliente_id ?? 0, cliente_nombre: fila?.cliente_nombre ?? '', de_router_id: anterior, resultado: 'pendiente', motivo: null, ipv4_anterior: fila?.ipv4 ?? null, ipv4_nueva: null, ip_publica_pendiente: false }
            }),
            iniciado_por: usuario,
            created_at: ahora(),
            terminado_en: servicios.length ? null : ahora(),
        }
        pa().movimientos.push(movimiento)
        for (const tramo of pa().tramos.filter(t => t.punto_acceso_id === punto.id && t.hasta === null)) {
            tramo.hasta = movimiento.created_at
        }
        pa().tramos.push({ id: siguienteId(pa().tramos), punto_acceso_id: punto.id, router_id: destino.id, router_nombre: destino.nombre, desde: movimiento.created_at, hasta: null, movido_por: usuario, movido_por_nombre: nombreUsuario(solicitud), motivo: movimiento.motivo, movimiento_id: movimiento.id })
        registrarAccion(solicitud, 'puntos_acceso.mover_router', { tipo: 'punto_acceso', id: punto.id }, { router_id: destino.id, rango: modo, motivo: movimiento.motivo })
        return { status: 202, cuerpo: structuredClone(movimiento) }
    })),

    'POST /api/v1/antenas': conPermiso('antenas.crear', (solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const errores = validarAntena(cuerpo, true)
        const routerId = typeof cuerpo.router_id === 'number' ? cuerpo.router_id : 0
        if (!bd.routers.some(r => r.id === routerId)) {
            errores.push({ field: 'router_id', message: 'Elige el router' })
        }
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const nombre = String(cuerpo.nombre).trim()
        if (nombreRepetido(nombre, routerId, null)) {
            return problemaTipado(409, 'punto_duplicado', 'Punto duplicado', 'Ya hay una antena con ese nombre en el router', [{ field: 'nombre', message: 'Ya hay una antena con ese nombre en el router' }])
        }
        const id = Math.max(100, ...pa().antenas.map(a => a.id)) + 1
        const rango = revisarRango(cuerpo.redes_ipv4_ids, routerId, id)
        if (rango) {
            return rango
        }
        const fila: FilaAntena = {
            id,
            tipo: 'antena',
            nombre,
            router_id: routerId,
            empresa_id: typeof cuerpo.empresa_id === 'number' ? cuerpo.empresa_id : null,
            zona_id: typeof cuerpo.zona_id === 'number' ? cuerpo.zona_id : null,
            activo: cuerpo.activo !== false,
            descripcion: typeof cuerpo.descripcion === 'string' ? cuerpo.descripcion : null,
            origen: 'argos',
            id_externo: null,
            olt_id: null,
            identificador: null,
            antena: datosAntena(cuerpo, null),
            version: 1,
            created_at: ahora(),
            updated_at: ahora(),
        }
        pa().antenas.push(fila)
        pa().rangos[id] = Array.isArray(cuerpo.redes_ipv4_ids) ? cuerpo.redes_ipv4_ids.filter((r): r is number => typeof r === 'number') : []
        pa().servicios[id] = []
        pa().tramos.push({ id: siguienteId(pa().tramos), punto_acceso_id: id, router_id: routerId, router_nombre: bd.routers.find(r => r.id === routerId)?.nombre ?? null, desde: fila.created_at, hasta: null, movido_por: usuarioDe(solicitud), movido_por_nombre: nombreUsuario(solicitud), motivo: 'Alta de la antena', movimiento_id: null })
        registrarAccion(solicitud, 'antenas.crear', { tipo: 'punto_acceso', id }, { ...cuerpo })
        return { status: 201, cuerpo: vistaAntena(fila) }
    }),

    'PUT /api/v1/antenas/:id': conPermiso('antenas.editar', (solicitud) => {
        const fila = pa().antenas.find(a => a.id === idDe(solicitud))
        if (!fila) {
            return noEncontrado('la antena')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== fila.version) {
            return versionCambiada()
        }
        const errores = validarAntena(cuerpo, false)
        if (errores.length) {
            return datosInvalidos(errores)
        }
        if (typeof cuerpo.nombre === 'string' && nombreRepetido(cuerpo.nombre, fila.router_id ?? 0, fila.id)) {
            return problemaTipado(409, 'punto_duplicado', 'Punto duplicado', 'Ya hay una antena con ese nombre en el router', [{ field: 'nombre', message: 'Ya hay una antena con ese nombre en el router' }])
        }
        const rango = revisarRango(cuerpo.redes_ipv4_ids, fila.router_id ?? 0, fila.id)
        if (rango) {
            return rango
        }
        if (typeof cuerpo.nombre === 'string') {
            fila.nombre = cuerpo.nombre.trim()
        }
        for (const clave of ['zona_id', 'empresa_id'] as const) {
            if (clave in cuerpo) {
                fila[clave] = typeof cuerpo[clave] === 'number' ? cuerpo[clave] : null
            }
        }
        if ('descripcion' in cuerpo) {
            fila.descripcion = typeof cuerpo.descripcion === 'string' ? cuerpo.descripcion : null
        }
        fila.antena = datosAntena(cuerpo, fila.antena)
        if (Array.isArray(cuerpo.redes_ipv4_ids)) {
            pa().rangos[fila.id] = cuerpo.redes_ipv4_ids.filter((r): r is number => typeof r === 'number')
        }
        fila.version++
        fila.updated_at = ahora()
        registrarAccion(solicitud, 'antenas.editar', { tipo: 'punto_acceso', id: fila.id }, { ...cuerpo })
        return { status: 200, cuerpo: vistaAntena(fila) }
    }),

    'POST /api/v1/antenas/:id/desactivar': conPermiso('antenas.desactivar', solicitud => cambiarActiva(solicitud, false)),
    'POST /api/v1/antenas/:id/activar': conPermiso('antenas.activar', solicitud => cambiarActiva(solicitud, true)),

    'DELETE /api/v1/antenas/:id': conPermiso('antenas.eliminar', (solicitud) => {
        const fila = pa().antenas.find(a => a.id === idDe(solicitud))
        if (!fila) {
            return noEncontrado('la antena')
        }
        if ((pa().servicios[fila.id] ?? []).length || pa().movimientos.some(m => m.punto_acceso_id === fila.id)) {
            return problemaTipado(422, 'punto_con_historial', 'Con historial', 'Tiene servicios o movimientos: desactívala')
        }
        pa().antenas = pa().antenas.filter(a => a.id !== fila.id)
        pa().rangos = Object.fromEntries(Object.entries(pa().rangos).filter(([id]) => Number(id) !== fila.id))
        registrarAccion(solicitud, 'antenas.eliminar', { tipo: 'punto_acceso', id: fila.id }, {})
        return { status: 204, cuerpo: undefined }
    }),
}

function cambiarActiva(solicitud: SolicitudFixture, activo: boolean): RespuestaFixture {
    const fila = pa().antenas.find(a => a.id === idDe(solicitud))
    if (!fila) {
        return noEncontrado('la antena')
    }
    if (cuerpoObjeto(solicitud).version !== fila.version) {
        return versionCambiada()
    }
    fila.activo = activo
    fila.version++
    registrarAccion(solicitud, activo ? 'antenas.activar' : 'antenas.desactivar', { tipo: 'punto_acceso', id: fila.id }, {})
    return { status: 200, cuerpo: vistaAntena(fila) }
}
