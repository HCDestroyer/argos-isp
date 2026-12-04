import { isIPv4 } from 'node:net'
import { CERO, type Dec } from '#ledger/dinero'
import type { FilaSql, TablaSql } from '#importacion/mysql_dump'
import { leerCsv } from '#importacion/csv'
import {
    normalizarFuente,
    type ArchivoOrigen,
    type Entidad,
    type FilasPorEntidad,
    type FuenteCanonica,
    type ProblemaFila,
} from '#importacion/canonico'
import {
    filasCanonicas,
    montoOrigen,
    normalizarId,
    ProblemasOrigen,
    texto,
    TrazaOrigen,
    type FilaOrigen,
} from '#importacion/origenes/esquema_sql'
import { avisoClavePendiente, estadoClave } from '#importacion/origenes/claves'

/**
 * Adaptador de origen `wisphub`: traduce lo leído de la **API de WispHub** (`wisphub_api.ts`)
 * al formato canónico (`canonico.ts`). Solo traduce: no habla con la red ni con la base.
 *
 * Fuente: especificación OpenAPI pública de WispHub 1.2.0 (https://wisphub.net/api-docs/,
 * `https://wisphub.net/static/yaml/api/api-main.yaml`). Detalle, lo que no trae y lo sin
 * confirmar: `.claude/integration/contratos/importar-otros.md` §2.1 y §4.
 *
 * Lo esencial:
 * - `/clientes/` es **una fila por servicio** (`id_servicio`): cada una es un cliente y su
 *   servicio en ArgosIsp (respuesta 3 del PM), ids = `id_servicio`; el reporte avisa de los que
 *   comparten DPI o NIT para unirlos a mano.
 * - La factura dice su cliente por `cliente.usuario` (`texto@empresa`), no el `id_servicio`: se
 *   enlaza con el `usuario` de `/clientes/`.
 * - No hay lista de pagos: un pago por factura con `total_cobrado` y `fecha_pago`.
 * - No hay redes, promesas ni saldo a favor confiable; `clientes.saldo` solo se compara.
 * - Los estados vienen como texto o número; un valor desconocido omite la fila con el valor.
 */

/** Lo que devuelve la API, sin tocar (cada elemento es un objeto JSON de `results`). */
export type ObjetoWisphub = Record<string, unknown>

export interface DatosWisphub {
    clientes: ObjetoWisphub[]
    planes: ObjetoWisphub[]
    /** detalle de cada plan: `{ id, tipo, ...detalle }` o `{ id, tipo, error }` si no se pudo leer */
    planesDetalle: ObjetoWisphub[]
    routers: ObjetoWisphub[]
    zonas: ObjetoWisphub[]
    formasPago: ObjetoWisphub[]
    facturas: ObjetoWisphub[]
}

export interface OpcionesWisphub {
    /** prefijo para inferir redes IPv4 de las IPs de los servicios (16 a 30); null = no inferir */
    inferirRedes?: number | null
    /** nombre con que salen los problemas en el reporte (`wisphub-api:clientes`) */
    nombre?: string
    /**
     * Saldos a favor del CSV que sube el ISP (respuesta 4 del PM): entran como saldo inicial a
     * favor (`RegistrarSaldoInicial` negativo). Nunca se adivinan.
     */
    saldosAFavor?: SaldoAFavor[]
}

/** Fila del CSV de saldos a favor (`cliente_id` = `id_servicio` de WispHub, `saldo_a_favor` > 0). */
export interface SaldoAFavor {
    linea: number
    cliente_id: string
    saldo_a_favor: string
}

/**
 * Lee el CSV de saldos a favor que sube el ISP: columnas `cliente_id` (o `id_servicio`) y
 * `saldo_a_favor` (o `saldo`), con punto decimal. Las filas con problemas salen en el reporte.
 */
export function leerSaldosAFavor(contenido: string): SaldoAFavor[] {
    const filas = leerCsv(contenido)
    const columnas = new Set(filas.flatMap((f) => Object.keys(f.valores)))
    const id = ['cliente_id', 'id_servicio'].find((c) => columnas.has(c))
    const columnaMonto = ['saldo_a_favor', 'saldo'].find((c) => columnas.has(c))
    if (filas.length > 0 && (!id || !columnaMonto)) {
        throw new Error(
            `${ARCHIVO_SALDOS_A_FAVOR}: se esperan las columnas cliente_id (o id_servicio) y saldo_a_favor; vinieron ${[...columnas].join(', ')}`,
        )
    }
    return filas.map((f) => ({
        linea: f.linea,
        cliente_id: (f.valores[id!] ?? '').trim(),
        saldo_a_favor: (f.valores[columnaMonto!] ?? '').trim(),
    }))
}

/** Nombre del archivo de saldos a favor en el reporte. */
export const ARCHIVO_SALDOS_A_FAVOR = 'saldos_a_favor.csv'

/** Tablas del archivo del origen (una por endpoint). */
export const TABLAS = {
    clientes: 'clientes',
    planes: 'plan_internet',
    planesDetalle: 'plan_internet_detalle',
    routers: 'router',
    zonas: 'zonas',
    formasPago: 'formas_de_pago',
    facturas: 'facturas',
} as const satisfies Record<keyof DatosWisphub, string>

/** `estado` de `/clientes/`: filtro numérico documentado (1–4) o su texto. */
export const ESTADOS_SERVICIO: Record<string, 'activo' | 'suspendido' | 'retirado' | 'gratis'> = {
    '1': 'activo',
    activo: 'activo',
    '2': 'suspendido',
    suspendido: 'suspendido',
    '3': 'retirado',
    cancelado: 'retirado',
    '4': 'gratis',
    gratis: 'gratis',
}

type EstadoFactura = 'pendiente' | 'pagada' | 'cancelada' | 'revision' | 'transferida'

/** `estado` de `/facturas/`: filtro numérico documentado (1–5) o su texto. */
export const ESTADOS_FACTURA: Record<string, EstadoFactura> = {
    '1': 'pendiente',
    'pendiente de pago': 'pendiente',
    pendiente: 'pendiente',
    '2': 'pagada',
    pagada: 'pagada',
    '3': 'cancelada',
    cancelada: 'cancelada',
    '4': 'revision',
    'en revision': 'revision',
    '5': 'transferida',
    'se transfirio': 'transferida',
}

/** `tipo` de `/plan-internet/` (sin valores documentados): PPPoE o cola simple. */
export function tipoPlan(valor: unknown): 'pppoe' | 'queue' | null {
    const t = clave(valor)
    if (t.includes('pppoe')) return 'pppoe'
    if (t.includes('queue') || t.includes('cola')) return 'queue'
    return null
}

/** Texto en minúsculas, sin tildes ni espacios de más (para comparar estados). */
function clave(valor: unknown): string {
    return str(valor)
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[\s_]+/g, ' ')
        .trim()
}

/** Valor JSON → texto del formato canónico (null y objetos vacíos → ''). */
function str(valor: unknown): string {
    if (valor === null || valor === undefined) return ''
    if (typeof valor === 'string') return valor.trim()
    if (typeof valor === 'number' || typeof valor === 'boolean') return String(valor)
    return JSON.stringify(valor)
}

function objeto(valor: unknown): ObjetoWisphub | null {
    return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as ObjetoWisphub) : null
}

function idDe(valor: unknown): string {
    return normalizarId(str(valor))
}

/** `{ id, nombre }` anidado → id (o '') */
function idAnidado(valor: unknown): string {
    return idDe(objeto(valor)?.id)
}

function nombreAnidado(valor: unknown): string {
    return str(objeto(valor)?.nombre)
}

/**
 * Clave PPPoE utilizable: texto sin espacios de hasta 64 caracteres que no esté enmascarado.
 * WispHub la devuelve en `/clientes/` según su esquema; no sabemos si en claro (sin confirmar).
 */
export function claveUtilizable(valor: unknown): string | null {
    const t = str(valor)
    return estadoClave(t) === 'ok' ? t : null
}

/** Fila plana para el archivo del origen: anidados como JSON y `id` primero. */
function aplanar(o: ObjetoWisphub, id: string): FilaSql {
    const fila: FilaSql = { id: id || null }
    for (const [k, v] of Object.entries(o)) {
        if (k === 'id') continue
        fila[k] = v === null || v === undefined ? null : str(v)
    }
    return fila
}

function tabla(filas: FilaSql[]): TablaSql {
    const columnas: string[] = []
    for (const f of filas) for (const c of Object.keys(f)) if (!columnas.includes(c)) columnas.push(c)
    return { columnas, filas }
}

/** Monto de un campo JSON (número o texto con punto decimal). */
function monto(o: ObjetoWisphub, campo: string) {
    return montoOrigen({ [campo]: o[campo] === null || o[campo] === undefined ? null : str(o[campo]) }, campo)
}

function mes(v: unknown): string | null {
    const t = str(v)
    return /^\d{4}-\d{2}/.test(t) && !t.startsWith('0000') ? t.slice(0, 7) : null
}

export function fuenteDesdeWisphub(datos: DatosWisphub, opciones: OpcionesWisphub = {}): FuenteCanonica {
    const { filas, duenosFacturas, problemas, archivo, notas, clavesPendientes, documentosCompartidos } =
        filasDesdeWisphub(datos, opciones)
    const fuente = normalizarFuente(filas)
    for (const s of fuente.servicios) if (clavesPendientes.has(s.id)) s.clave_pendiente = true
    fuente.problemas.push(...problemas)
    fuente.duenosFacturas = duenosFacturas
    fuente.archivo = archivo
    fuente.notas = [...(fuente.notas ?? []), ...notas]
    fuente.documentos_compartidos = documentosCompartidos
    return fuente
}

/** La traducción sola (filas canónicas sin validar), los problemas propios y el archivo. */
export function filasDesdeWisphub(
    datos: DatosWisphub,
    opciones: OpcionesWisphub = {},
): {
    filas: FilasPorEntidad
    duenosFacturas: Map<string, string>
    problemas: ProblemaFila[]
    archivo: ArchivoOrigen
    notas: string[]
    /** servicios PPPoE cuya clave se completa desde el router */
    clavesPendientes: Set<string>
    /** clientes que comparten DPI o NIT (respuesta 3 del PM) */
    documentosCompartidos: NonNullable<FuenteCanonica['documentos_compartidos']>
} {
    const nombre = opciones.nombre ?? 'wisphub-api'
    const problemas = new ProblemasOrigen(nombre)
    const traza = new TrazaOrigen()
    traza.tabla(TABLAS.planesDetalle, 'detalle del plan: precio y velocidades van en el plan')
    traza.tabla(TABLAS.zonas, 'las zonas se crean por nombre al importar los clientes')
    traza.tabla(TABLAS.formasPago, 'catálogo de formas de pago: el nombre va en cada pago')
    const notas: string[] = [
        'WispHub no publica pagos sueltos: entra un pago por factura cobrada (total_cobrado y fecha_pago)',
        'WispHub no publica promesas de pago; los saldos a favor entran del CSV que sube el ISP (--saldos-a-favor)',
    ]
    const clavesPendientes = new Set<string>()
    /** plan original de los servicios «Gratis» → su plan Cortesía (precio 0) */
    const planesCortesia = new Set<string>()

    // ── Planes: lista + detalle ──────────────────────────────────────────────
    const detallePorPlan = new Map(datos.planesDetalle.map((d) => [idDe(d.id), d]))
    const tipoPorPlan = new Map<string, 'pppoe' | 'queue' | null>()
    const planes: FilaOrigen[] = []
    datos.planes.forEach((p, i) => {
        const id = idDe(p.id)
        const tipo = tipoPlan(p.tipo)
        tipoPorPlan.set(id, tipo)
        if (!tipo) {
            problemas.omitir(
                TABLAS.planes,
                i + 1,
                id,
                `tipo "${str(p.tipo)}" desconocido (se esperaba PPPoE o Queue)`,
            )
            return
        }
        const d = detallePorPlan.get(id)
        if (!d || d.error) {
            problemas.omitir(
                TABLAS.planes,
                i + 1,
                id,
                `sin detalle del plan (${d?.error ? str(d.error) : 'no se leyó'}): no hay precio ni velocidades`,
            )
            return
        }
        traza.vincular(TABLAS.planes, i + 1, 'planes', id)
        planes.push({
            __linea: String(i + 1),
            id,
            nombre: str(d.nombre) || str(p.nombre),
            precio: d.precio === null || d.precio === undefined ? null : str(d.precio),
            bajada: str(d.bajada),
            subida: str(d.subida),
            perfil_ppp: tipo === 'pppoe' ? str(d.perfil) || null : null,
        })
    })

    // ── Clientes y servicios (una fila de /clientes/ = un servicio) ─────────
    const servicioPorUsuario = new Map<string, string>()
    const clientes: FilaOrigen[] = []
    const servicios: FilaOrigen[] = []
    const saldoPorServicio = new Map<string, { linea: number; saldo: ObjetoWisphub }>()
    const precioPorPlan = new Map(planes.map((p) => [p.id!, p.precio]))
    datos.clientes.forEach((c, i) => {
        const id = idDe(c.id_servicio)
        const linea = i + 1
        if (!id) {
            problemas.omitir(TABLAS.clientes, linea, null, 'sin id_servicio')
            return
        }
        const usuario = str(c.usuario).toLowerCase()
        if (usuario) servicioPorUsuario.set(usuario, id)
        saldoPorServicio.set(id, { linea, saldo: c })

        const direccion = [str(c.direccion), str(c.localidad), str(c.ciudad)]
            .filter((x, j, xs) => x && xs.indexOf(x) === j)
            .join(', ')
        const persona = clave(c.tipo_persona)
        clientes.push({
            __linea: String(linea),
            id,
            nombre: str(c.nombre),
            tipo: /moral|juridic|empresa/.test(persona) ? 'empresa' : 'persona',
            nit: str(c.rfc) || str(c.cedula) || null,
            nombre_fiscal: str(c.razon_social) || null,
            email: str(c.email) || null,
            telefono: str(c.telefono) || null,
            direccion: direccion || null,
            coordenadas: str(c.coordenadas) || null,
            zona: nombreAnidado(c.zona) || null,
        })
        traza.vincular(TABLAS.clientes, linea, 'clientes', id)

        const estado = ESTADOS_SERVICIO[clave(c.estado)]
        if (!estado) {
            problemas.omitir(
                TABLAS.clientes,
                linea,
                id,
                `estado del servicio "${str(c.estado)}" desconocido (se esperaba Activo, Suspendido, Cancelado o Gratis)`,
            )
            return
        }
        const planOrigen = idAnidado(c.plan_internet)
        // «Gratis» (respuesta 6 del PM): plan Cortesía a precio 0 con la velocidad de su plan
        const gratis = estado === 'gratis' && planOrigen !== ''
        if (gratis) {
            planesCortesia.add(planOrigen)
            problemas.avisar(
                TABLAS.clientes,
                linea,
                id,
                `servicio «Gratis» en WispHub: entra activo en el plan Cortesía (precio 0) del plan ${planOrigen}`,
            )
        }
        const planId = planOrigen
        const tipo = planId ? tipoPorPlan.get(planId) : undefined
        if (planId && !tipo) {
            problemas.omitir(
                TABLAS.clientes,
                linea,
                id,
                tipo === undefined
                    ? `el plan ${planId} no está en /plan-internet/`
                    : `el plan ${planId} tiene un tipo desconocido: no se sabe si es PPPoE`,
            )
            return
        }
        const precioPlan = planId ? precioPorPlan.get(planId) : undefined
        if (!gratis && precioPlan && str(c.precio_plan)) {
            const a = monto(c, 'precio_plan')
            const b = montoOrigen({ precio: precioPlan }, 'precio')
            if (a.ok && b.ok && !a.valor.eq(b.valor)) {
                problemas.avisar(
                    TABLAS.clientes,
                    linea,
                    id,
                    `precio_plan ${a.valor.toFixed(2)} distinto del precio del plan ${b.valor.toFixed(2)}: entra con el del plan`,
                )
            }
        }
        const usuarioRb = str(c.cliente_rb)
        // Sin plan el servicio no se importa (servicios_sin_plan); el tipo solo evita otro error
        const pppoe = tipo === 'pppoe' || (!planId && usuarioRb !== '')
        const estadoPpp = estadoClave(str(c.password_servicio))
        const clavePpp = pppoe && estadoPpp === 'ok' ? str(c.password_servicio) : null
        if (pppoe && usuarioRb && estadoPpp !== 'ok') {
            clavesPendientes.add(id)
            problemas.avisar(TABLAS.clientes, linea, id, avisoClavePendiente(estadoPpp))
        }
        servicios.push({
            __linea: String(linea),
            id,
            cliente_id: id,
            router_id: idAnidado(c.router),
            plan_id: gratis ? idCortesia(planId) : planId || null,
            tipo_conexion: pppoe ? 'pppoe' : 'ip_estatica',
            user_ppp: pppoe ? usuarioRb : null,
            pass_ppp: clavePpp,
            ip: str(c.ip) || null,
            mac: str(c.mac_cpe) || null,
            direccion: direccion || null,
            coordenadas: str(c.coordenadas) || null,
            fecha_instalacion: str(c.fecha_instalacion) || null,
            estado: estado === 'gratis' ? 'activo' : estado,
        })
    })

    // ── Facturas y pagos (uno por factura cobrada) ──────────────────────────
    const formas = new Map(datos.formasPago.map((f) => [idDe(f.id), str(f.nombre)]))
    const duenosFacturas = new Map<string, string>()
    const pendientePorServicio = new Map<string, Dec>()
    const facturas: FilaOrigen[] = []
    const pagos: FilaOrigen[] = []
    const vistas = new Set<string>()
    datos.facturas.forEach((f, i) => {
        const linea = i + 1
        const id = idDe(f.id_factura)
        if (!id) {
            problemas.omitir(TABLAS.facturas, linea, null, 'sin id_factura')
            return
        }
        if (vistas.has(id)) {
            traza.soloArchivo(
                TABLAS.facturas,
                linea,
                'repetida en otra ventana de fechas: se tomó la primera',
            )
            return
        }
        vistas.add(id)
        const usuario = str(objeto(f.cliente)?.usuario).toLowerCase()
        const servicio = servicioPorUsuario.get(usuario)
        if (!servicio) {
            problemas.omitir(
                TABLAS.facturas,
                linea,
                id,
                `el cliente "${usuario}" de la factura no está en /clientes/`,
            )
            return
        }
        duenosFacturas.set(id, servicio)
        const estado = ESTADOS_FACTURA[clave(f.estado)]
        if (!estado) {
            problemas.omitir(
                TABLAS.facturas,
                linea,
                id,
                `estado "${str(f.estado)}" desconocido (se esperaba Pendiente de Pago, Pagada, Cancelada, En Revision o Se Transfirio)`,
            )
            return
        }
        if (estado === 'cancelada') {
            traza.soloArchivo(TABLAS.facturas, linea, 'cancelada en WispHub')
            return
        }
        if (estado === 'transferida') {
            traza.soloArchivo(
                TABLAS.facturas,
                linea,
                '«Se Transfirió» en WispHub: la deuda pasó a otra factura; no se cuenta',
            )
            return
        }
        const total = monto(f, 'total')
        if (!total.ok) {
            problemas.omitir(TABLAS.facturas, linea, id, total.motivo)
            return
        }
        let cobrado: Dec = CERO
        if (str(f.total_cobrado) !== '') {
            const leido = monto(f, 'total_cobrado')
            if (leido.ok) cobrado = leido.valor
            else problemas.avisar(TABLAS.facturas, linea, id, `${leido.motivo}; se toma 0 cobrado`)
        }
        if (cobrado.gt(total.valor)) {
            problemas.avisar(
                TABLAS.facturas,
                linea,
                id,
                `total_cobrado ${cobrado.toFixed(2)} mayor que el total ${total.valor.toFixed(2)}: se toma el total`,
            )
            cobrado = total.valor
        }
        if (cobrado.lt(0)) cobrado = CERO
        if (estado === 'revision') {
            problemas.avisar(
                TABLAS.facturas,
                linea,
                id,
                '«En Revisión» en WispHub: entra pendiente (pago reportado sin verificar)',
            )
        }
        const pagado = estado === 'pagada' ? total.valor : cobrado
        if (estado === 'pagada' && cobrado.gt(0) && cobrado.lt(total.valor)) {
            problemas.avisar(
                TABLAS.facturas,
                linea,
                id,
                `pagada con total_cobrado ${cobrado.toFixed(2)} menor que el total ${total.valor.toFixed(2)}: ` +
                    'la diferencia la cubre el saldo inicial',
            )
        }
        const articulos = Array.isArray(f.articulos) ? (f.articulos as unknown[]) : []
        const concepto = articulos
            .map((a) => str(objeto(a)?.descripcion))
            .filter(Boolean)
            .join(' · ')
        facturas.push({
            __linea: String(linea),
            id,
            cliente_id: servicio,
            servicio_id: servicio,
            periodo: mes(f.fecha_emision),
            total: total.valor.toFixed(2),
            pagado: pagado.toFixed(2),
            vence: str(f.fecha_vencimiento) || null,
            emitida: str(f.fecha_emision) || null,
            concepto: concepto || (str(f.folio) ? `Folio ${str(f.folio)}` : null),
            fecha_pago: estado === 'pagada' ? str(f.fecha_pago) || null : null,
            nota: null,
        })
        traza.vincular(TABLAS.facturas, linea, 'facturas', id)
        const pendiente = total.valor.minus(pagado)
        if (pendiente.gt(0)) {
            pendientePorServicio.set(servicio, (pendientePorServicio.get(servicio) ?? CERO).plus(pendiente))
        }
        if (cobrado.gt(0)) {
            const forma = objeto(f.forma_pago)
            pagos.push({
                __linea: String(linea),
                id: `f${id}`,
                cliente_id: servicio,
                factura_id: id,
                monto: cobrado.toFixed(2),
                fecha: str(f.fecha_pago) || null,
                metodo: str(forma?.nombre) || formas.get(idDe(forma?.id)) || null,
            })
        }
    })

    // `clientes.saldo` solo se compara con lo pendiente de sus facturas (respuesta 4 del PM)
    for (const [id, { linea, saldo }] of saldoPorServicio) {
        if (str(saldo.saldo) === '') continue
        const leido = monto(saldo, 'saldo')
        const pendiente = pendientePorServicio.get(id) ?? CERO
        if (!leido.ok) {
            problemas.avisar(`${TABLAS.clientes}.saldo`, linea, id, `${leido.motivo}; no se compara`)
        } else if (!leido.valor.eq(pendiente)) {
            problemas.avisar(
                `${TABLAS.clientes}.saldo`,
                linea,
                id,
                `saldo de WispHub ${leido.valor.toFixed(2)} y lo pendiente de sus facturas ${pendiente.toFixed(2)} ` +
                    'no coinciden; se importa lo de las facturas',
            )
        }
    }

    // ── Planes Cortesía: precio 0, la velocidad y el perfil de su plan ─────
    for (const original of [...planesCortesia].sort()) {
        const base = planes.find((p) => p.id === original)
        if (!base) continue // el plan original no entró: sus servicios salen como plan sin equivalente
        planes.push({
            ...base,
            __linea: undefined,
            id: idCortesia(original),
            nombre: `Cortesía · ${base.nombre}`,
            precio: '0.00',
        })
    }

    // ── Clientes que comparten DPI o NIT (respuesta 3 del PM: se unen a mano) ──
    const documentosCompartidos: NonNullable<FuenteCanonica['documentos_compartidos']> = []
    for (const campo of ['cedula', 'rfc'] as const) {
        const grupos = new Map<string, Array<{ id: string; linea: number }>>()
        datos.clientes.forEach((c, i) => {
            const doc = str(c[campo]).replace(/[\s-]/g, '').toUpperCase()
            if (!doc || doc === 'CF') return
            const lista = grupos.get(doc) ?? []
            lista.push({ id: idDe(c.id_servicio), linea: i + 1 })
            grupos.set(doc, lista)
        })
        const etiqueta = campo === 'cedula' ? 'DPI' : 'NIT'
        for (const [documento, grupo] of grupos) {
            if (grupo.length < 2) continue
            documentosCompartidos.push({
                tipo: campo === 'cedula' ? 'dpi' : 'nit',
                documento,
                clientes_origen: grupo.map((x) => x.id),
            })
            for (const x of grupo) {
                const otros = grupo.filter((y) => y.id !== x.id).map((y) => y.id)
                problemas.avisar(
                    TABLAS.clientes,
                    x.linea,
                    x.id,
                    `comparte ${etiqueta} con ${otros.join(', ')}: entra como cliente aparte; unirlos a mano si son la misma persona`,
                )
            }
        }
    }

    // ── Saldos a favor del CSV del ISP ──────────────────────────────────────
    const saldos: FilaOrigen[] = []
    const clientesIds = new Set(clientes.map((c) => c.id!))
    const vistosFavor = new Set<string>()
    for (const f of opciones.saldosAFavor ?? []) {
        const id = idDe(f.cliente_id)
        const leido = montoOrigen({ saldo_a_favor: f.saldo_a_favor }, 'saldo_a_favor')
        const archivoSaldos = new ProblemasOrigen(ARCHIVO_SALDOS_A_FAVOR)
        if (!id || !clientesIds.has(id)) {
            archivoSaldos.omitir(
                'saldos',
                f.linea,
                id || null,
                `el cliente ${id || '(vacío)'} no está en /clientes/`,
            )
        } else if (vistosFavor.has(id)) {
            archivoSaldos.omitir('saldos', f.linea, id, 'cliente repetido en el CSV: entra la primera fila')
        } else if (!leido.ok) {
            archivoSaldos.omitir('saldos', f.linea, id, leido.motivo)
        } else if (leido.valor.lte(0)) {
            archivoSaldos.omitir('saldos', f.linea, id, 'saldo_a_favor debe ser mayor que 0')
        } else {
            vistosFavor.add(id)
            const pendiente = pendientePorServicio.get(id) ?? CERO
            saldos.push({
                __linea: String(f.linea),
                cliente_id: id,
                saldo: pendiente.minus(leido.valor).toFixed(2),
            })
        }
        problemas.lista.push(...archivoSaldos.lista)
    }
    if (opciones.saldosAFavor) {
        notas.push(
            `Saldos a favor del CSV del ISP: ${saldos.length} de ${opciones.saldosAFavor.length} filas`,
        )
    }

    // ── Routers y redes ──────────────────────────────────────────────────────
    const routers: FilaOrigen[] = datos.routers.map((r, i) => {
        const id = idDe(r.id)
        traza.vincular(TABLAS.routers, i + 1, 'routers', id)
        const ip = str(r.ip)
        return {
            __linea: String(i + 1),
            id,
            nombre: str(r.nombre),
            host: ip,
            nas_ip: ip,
            api_usuario: null,
            api_password: null,
            radius_secret: null,
        }
    })
    if (routers.length > 0) {
        notas.push(
            'WispHub no entrega credenciales de los routers (API de MikroTik ni secreto RADIUS): cargarlas en el panel',
        )
    }
    const redes = inferirRedes(servicios, opciones.inferirRedes ?? null, problemas)
    if (opciones.inferirRedes) {
        notas.push(`Redes inferidas /${opciones.inferirRedes} de las IPs de los servicios: ${redes.length}`)
    } else {
        notas.push(
            'WispHub no publica las redes IPv4: crear las redes de cada router en ArgosIsp o usar --inferir-redes',
        )
    }
    datos.zonas.forEach((_z, i) =>
        traza.soloArchivo(TABLAS.zonas, i + 1, 'zona: va por nombre en el cliente'),
    )

    const entidades: Record<Entidad, FilaOrigen[]> = {
        routers,
        redes,
        planes,
        clientes,
        servicios,
        facturas,
        saldos,
        pagos,
        promesas: [],
    }
    const filas = filasCanonicas(
        entidades,
        {
            routers: TABLAS.routers,
            redes: 'redes_inferidas',
            planes: TABLAS.planes,
            clientes: TABLAS.clientes,
            servicios: TABLAS.clientes,
            facturas: TABLAS.facturas,
            saldos: ARCHIVO_SALDOS_A_FAVOR,
            pagos: TABLAS.facturas,
            promesas: 'promesas',
        },
        nombre,
    )
    return {
        filas,
        duenosFacturas,
        problemas: problemas.lista,
        archivo: archivoDe(datos, traza),
        notas,
        clavesPendientes,
        documentosCompartidos,
    }
}

/** Id canónico del plan Cortesía de un plan del origen. */
export function idCortesia(planOrigen: string): string {
    return `cortesia-${planOrigen}`
}

/** Una tabla por endpoint, con los objetos aplanados (anidados como JSON). */
function archivoDe(datos: DatosWisphub, traza: TrazaOrigen): ArchivoOrigen {
    const ids: Record<keyof DatosWisphub, (o: ObjetoWisphub) => string> = {
        clientes: (o) => idDe(o.id_servicio),
        planes: (o) => idDe(o.id),
        planesDetalle: (o) => idDe(o.id),
        routers: (o) => idDe(o.id),
        zonas: (o) => idDe(o.id),
        formasPago: (o) => idDe(o.id),
        facturas: (o) => idDe(o.id_factura),
    }
    const tablas = new Map<string, TablaSql>()
    for (const k of Object.keys(TABLAS) as Array<keyof DatosWisphub>) {
        tablas.set(TABLAS[k], tabla(datos[k].map((o) => aplanar(o, ids[k](o)))))
    }
    return traza.archivo(tablas)
}

/** Agrupa las IPv4 de los servicios de cada router en redes del prefijo dado. */
function inferirRedes(
    servicios: FilaOrigen[],
    prefijo: number | null,
    problemas: ProblemasOrigen,
): FilaOrigen[] {
    if (!prefijo) return []
    const vistas = new Set<string>()
    const redes: FilaOrigen[] = []
    for (const s of servicios) {
        const ip = texto(s.ip)
        const router = texto(s.router_id)
        if (!ip || !router || !isIPv4(ip)) continue
        const n = ip.split('.').reduce((acc, o) => acc * 256 + Number(o), 0)
        const mascara = prefijo === 0 ? 0 : 2 ** 32 - 2 ** (32 - prefijo)
        const red = Number((BigInt(n) & BigInt(mascara)).toString())
        const cidr = `${[24, 16, 8, 0].map((d) => Math.floor(red / 2 ** d) % 256).join('.')}/${prefijo}`
        const k = `${router}|${cidr}`
        if (vistas.has(k)) continue
        vistas.add(k)
        redes.push({ __linea: String(redes.length + 1), router_id: router, cidr, tipo: 'estatico' })
        problemas.avisar(
            'redes_inferidas',
            redes.length,
            null,
            `red ${cidr} del router ${router} inferida de las IPs de sus servicios: revisarla`,
        )
    }
    return redes
}

/** Ventanas de un mes `[desde, hasta]` (YYYY-MM-DD, inclusivas) para leer facturas por fecha de emisión. */
export function ventanasMensuales(desde: string, hasta: string): Array<[string, string]> {
    const ventanas: Array<[string, string]> = []
    let inicio = new Date(`${desde}T00:00:00Z`)
    const fin = new Date(`${hasta}T00:00:00Z`)
    while (inicio <= fin) {
        const siguiente = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 1))
        const ultimo = new Date(Math.min(siguiente.getTime() - 86_400_000, fin.getTime()))
        ventanas.push([inicio.toISOString().slice(0, 10), ultimo.toISOString().slice(0, 10)])
        inicio = siguiente
    }
    return ventanas
}

/** La `fecha_instalacion` más antigua de los clientes (YYYY-MM-DD) o null. */
export function primeraInstalacion(clientes: ObjetoWisphub[]): string | null {
    let primera: string | null = null
    for (const c of clientes) {
        const f = str(c.fecha_instalacion).slice(0, 10)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || f.startsWith('0000')) continue
        if (!primera || f < primera) primera = f
    }
    return primera
}
