import { randomBytes } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import app from '@adonisjs/core/services/app'
import CrearCliente from '#core/actions/crear_cliente'
import CrearServicio from '#core/actions/crear_servicio'
import CrearPlan from '#network/actions/crear_plan'
import ImplementarPlan from '#network/actions/implementar_plan'
import GenerarFacturas from '#billing/actions/generar_facturas'
import RegistrarPago from '#billing/actions/registrar_pago'
import VencerFactura from '#billing/actions/vencer_factura'
import EvaluarEstadoServicio from '#billing/actions/evaluar_estado_servicio'
import {
    exigirFelDeLaboratorio,
    exigirSinIntegracionesReales,
    type AceptacionIntegracionesReales,
} from '#operacion/demo/integraciones_reales'
import { entidadPorExterno } from '#core/ids_externos'
import { hoyGuatemala } from '#ledger/fechas'
import { CERO, aTexto, dec } from '#ledger/dinero'
import { Azar } from '#operacion/demo/azar'
import { APELLIDOS, NOMBRES_HOMBRE, NOMBRES_MUJER } from '#operacion/demo/datos_gt'
import { Errores, ctxSistema, enParalelo, type Progreso } from '#operacion/demo/contexto'
import { BaseConDatos, EntornoProduccion } from '#operacion/demo/operacion'

/**
 * `demo:operacion --router <id|nombre>`: operación de prueba sobre un router **ya agregado** (servidor
 * de pruebas con un MikroTik de verdad; `argosisp demo`). Pensada para medir cuántos clientes
 * aguanta el router subiendo por escalones (`--agregar`), así que es mucho más simple que la demo
 * completa: no crea empresas, zonas, routers, cajas ni inventario, y no toca la configuración del
 * router (modo, control de velocidad, RADIUS).
 *
 * 1. Clientes `persona` sin correo ni teléfono (CF): notify no tiene a quién escribir, así que la
 *    carga nunca manda avisos a personas reales.
 * 2. Un servicio por cliente en ese router, con el plan que ya tenga implementado (si no tiene
 *    ninguno, crea e implementa «Demo 10 Mb» y «Demo 25 Mb») y la plantilla por defecto (o la primera vigente). PPPoE con
 *    usuario `demo-0001`, `demo-0002`… (sigue la numeración de las corridas anteriores) y una
 *    contraseña al azar. Instalado el día 1 de hace `meses - 1` meses.
 * 3. Historia corta con el reloj real: `facturas.generar` del servicio (todos sus periodos hasta hoy),
 *    `pagos.registrar` por pasarela según un perfil fijo por número (70 % al día, 15 % debe el último
 *    mes, 15 % debe los dos últimos), `facturas.vencer` de lo que quedó sin pagar y
 *    `servicios.evaluar_estado` (activos, limitados y suspendidos de verdad en el router).
 *
 * Todo por las acciones de dominio (auditoría y eventos). Se reconoce lo suyo por el id externo
 * `demo_router` (`core.ids_externos`) de clientes y servicios.
 */

export const SISTEMA_DEMO_ROUTER = 'demo_router'
export const PREFIJO_PPP_DEMO = 'demo-'

/** No se encontró el router pedido, o hay varios y no se dijo cuál. Trae la lista para elegir. */
export class RouterNoElegido extends Error {
    constructor(
        mensaje: string,
        readonly routers: Array<{ id: number; nombre: string; host: string }>,
    ) {
        super(mensaje)
    }
}

/**
 * La empresa del router factura con un certificador FEL real (INFILE u otro, pruebas o producción):
 * la demo mandaría sus facturas a certificar. Nunca se salta (ni aceptando integraciones reales).
 */
export { FelRealEnEmpresaDemo as FelEnProduccion } from '#operacion/demo/integraciones_reales'

/** El router no tiene de dónde dar IPv4 a los servicios (ni redes ni pool en el plan). */
export class RouterSinRed extends Error {}

export interface OpcionesDemoRouter {
    /** id o nombre del router; null = el único router activo */
    router: string | null
    /** clientes (y servicios) a crear en esta corrida */
    clientes: number
    /** meses de historia (facturas) de los clientes nuevos */
    meses: number
    /** sumar a una carga anterior de la demo (escalones) */
    agregar: boolean
    /** `NODE_ENV=production` (servidor instalado): solo con esta marca, que pone `argosisp demo` */
    permitirProduccion: boolean
    concurrencia: number
    semilla: number
    /** pruebas: la base es compartida con otras suites; no exigir que solo tenga datos de la demo */
    ignorarOtrosDatos?: boolean
    /** pruebas: plantilla de facturación de los servicios (por defecto la de `plantillaDemo`) */
    plantillaId?: number
    /** pruebas: día que cuenta como hoy (por defecto hoy en Guatemala) */
    hoy?: string
    /**
     * Seguir aunque haya integraciones reales (correo, Telegram, Iris, Horus o FEL real en otra
     * empresa), con el nombre de la instalación escrito por la persona. La FEL real en la empresa del
     * router detiene la demo igual.
     */
    aceptarIntegracionesReales?: AceptacionIntegracionesReales | null
    log?: Progreso
}

export interface ResumenDemoRouter {
    router: { id: number; nombre: string; tipo_conexion: string }
    empresa_id: number
    planes: string[]
    creados: { clientes: number; servicios: number; facturas: number; pagos: number }
    usuarios_ppp: { primero: string | null; ultimo: string | null }
    estados: Record<string, number>
    /** servicios de la demo (no retirados) en el router después de esta corrida */
    total_en_router: number
    errores: { total: number; por_accion: Record<string, number>; ejemplos: string[] }
    duracion_s: number
}

interface RouterElegido {
    id: number
    nombre: string
    host: string
    tipo_conexion: 'pppoe' | 'ip_estatica' | 'dhcp_fija'
    empresa_sugerida_id: number | null
}

export function exigirProduccionPermitida(permitir: boolean) {
    if ((process.env.NODE_ENV === 'production' || app.inProduction) && !permitir) {
        throw new EntornoProduccion(
            'En un servidor instalado la demo sobre un router se carga con `sudo argosisp demo` (docs/runbooks/servidor-de-pruebas.md)',
        )
    }
}

/** Router activo por id o nombre (sin distinguir mayúsculas); sin texto, el único que hay. */
export async function resolverRouter(texto: string | null): Promise<RouterElegido> {
    const routers = (await db
        .from('network.routers')
        .where('activo', true)
        .whereNull('unido_a_id')
        .orderBy('id', 'asc')
        .select('id', 'nombre', 'host', 'tipo_conexion', 'empresa_sugerida_id')) as RouterElegido[]
    const lista = routers.map((r) => ({ id: Number(r.id), nombre: r.nombre, host: r.host }))
    if (texto !== null && texto.trim() !== '') {
        const buscado = texto.trim()
        const encontrado = /^\d+$/.test(buscado)
            ? routers.find((r) => Number(r.id) === Number(buscado))
            : routers.find((r) => r.nombre.toLowerCase() === buscado.toLowerCase())
        if (!encontrado) {
            throw new RouterNoElegido(`No hay un router activo con id o nombre «${buscado}»`, lista)
        }
        return normalizarRouter(encontrado)
    }
    if (routers.length === 1) return normalizarRouter(routers[0]!)
    throw new RouterNoElegido(
        routers.length === 0
            ? 'No hay routers activos: agrega el router en el panel (Red → Routers) antes de cargar la demo'
            : `Hay ${routers.length} routers activos: elige uno con --router <id|nombre>`,
        lista,
    )
}

function normalizarRouter(r: RouterElegido): RouterElegido {
    return {
        ...r,
        id: Number(r.id),
        empresa_sugerida_id: r.empresa_sugerida_id === null ? null : Number(r.empresa_sugerida_id),
    }
}

/** Clientes y servicios que no son de esta demo (sin el id externo `demo_router`). */
export async function datosAjenos(): Promise<{ clientes: number; servicios: number }> {
    const fila = (await db.rawQuery(
        `SELECT
            (SELECT count(*)::int FROM core.clientes c WHERE NOT EXISTS (
                SELECT 1 FROM core.ids_externos x
                 WHERE x.sistema = ? AND x.entidad_tipo = 'cliente' AND x.entidad_id = c.id)) AS clientes,
            (SELECT count(*)::int FROM core.servicios s WHERE NOT EXISTS (
                SELECT 1 FROM core.ids_externos x
                 WHERE x.sistema = ? AND x.entidad_tipo = 'servicio' AND x.entidad_id = s.id)) AS servicios`,
        [SISTEMA_DEMO_ROUTER, SISTEMA_DEMO_ROUTER],
    )) as { rows: Array<{ clientes: number; servicios: number }> }
    return fila.rows[0]!
}

/** Último número usado por la demo (ids externos `c-<n>` y usuarios `demo-<n>`); 0 si no hay. */
export async function ultimoNumeroDemo(): Promise<number> {
    const fila = (await db.rawQuery(
        `SELECT greatest(
            (SELECT max(substring(externo_id FROM '^c-([0-9]+)$')::int) FROM core.ids_externos
              WHERE sistema = ? AND entidad_tipo = 'cliente'),
            (SELECT max(substring(user_ppp FROM '^demo-([0-9]+)$')::int) FROM core.servicios),
            0) AS n`,
        [SISTEMA_DEMO_ROUTER],
    )) as { rows: Array<{ n: number | null }> }
    return Number(fila.rows[0]?.n ?? 0)
}

/** `demo-0001` (4 dígitos al menos; sigue con 5 después de 9999). */
export function usuarioDemo(n: number): string {
    return `${PREFIJO_PPP_DEMO}${String(n).padStart(4, '0')}`
}

/** Contraseña PPPoE al azar (16 caracteres sin ambigüedades de RouterOS: letras y dígitos). */
function contrasenaDemo(): string {
    return randomBytes(12)
        .toString('base64')
        .replace(/[^A-Za-z0-9]/g, 'x')
        .slice(0, 16)
}

function macDemo(n: number): string {
    const b = [0x02, 0xde, 0x30, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]
    return b.map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join(':')
}

/**
 * Perfil de pago fijo por número: 0 = paga todo, 1 = debe el último periodo, 2 = debe los dos
 * últimos. 14 de cada 20 al día, 3 deben uno y 3 deben dos.
 */
export function perfilDemo(n: number): 0 | 1 | 2 {
    const k = n % 20
    return k < 14 ? 0 : k < 17 ? 1 : 2
}

const PLANES_DEMO = [
    { nombre: 'Demo 10 Mb', precio: '150.00', bajada_mb: 10, subida_mb: 5 },
    { nombre: 'Demo 25 Mb', precio: '250.00', bajada_mb: 25, subida_mb: 10 },
] as const

/** Planes de internet ya implementados en el router; si no hay, crea e implementa los de la demo. */
async function planesDelRouter(router: RouterElegido, log: Progreso) {
    const implementados = async () =>
        (await db
            .from('network.planes_routers as pr')
            .join('network.planes as p', 'p.id', 'pr.plan_id')
            .where('pr.router_id', router.id)
            .where('p.activo', true)
            .where('p.tipo_servicio', 'internet')
            .orderBy('p.id', 'asc')
            .select('p.id', 'p.nombre')) as Array<{ id: number; nombre: string }>
    let planes = await implementados()
    if (planes.length > 0) return planes.map((p) => ({ id: Number(p.id), nombre: p.nombre }))
    for (const p of PLANES_DEMO) {
        const ya = (await db.from('network.planes').where('nombre', p.nombre).select('id').first()) as {
            id: number
        } | null
        let id = ya ? Number(ya.id) : 0
        if (!ya) {
            const creado = await new CrearPlan().execute(
                {
                    nombre: p.nombre,
                    precio: p.precio,
                    tipo: 'residencial',
                    reuso: 8,
                    bajada_kbps: p.bajada_mb * 1000,
                    subida_kbps: p.subida_mb * 1000,
                    bajada_limitada_kbps: 1024,
                    subida_limitada_kbps: 512,
                    dual_stack: 'v4',
                    global: true,
                },
                ctxSistema(),
            )
            id = Number(creado.id)
        }
        await new ImplementarPlan().execute(
            { plan_id: id, router_id: router.id, profile_ppp: 'default' },
            ctxSistema(router.empresa_sugerida_id),
        )
    }
    planes = await implementados()
    log(`planes: el router no tenía planes; se implementaron ${planes.map((p) => p.nombre).join(' y ')}`)
    return planes.map((p) => ({ id: Number(p.id), nombre: p.nombre }))
}

/**
 * Plantilla de facturación de los servicios de la demo: la marcada por defecto; si ninguna lo está,
 * la primera vigente (sin retirar); null si no hay ninguna (los servicios no facturan).
 */
async function plantillaDemo(): Promise<number | null> {
    const fila = (await db
        .from('billing.plantillas_facturacion')
        .whereNull('retirada_en')
        .orderBy('por_defecto', 'desc')
        .orderBy('id', 'asc')
        .select('id')
        .first()) as { id: number } | null
    return fila ? Number(fila.id) : null
}

/** La empresa sugerida del router si está activa; si no, la primera empresa activa. */
async function empresaDe(router: RouterElegido): Promise<number> {
    const fila = (await db
        .from('core.empresas')
        .where('activa', true)
        .orderByRaw('(id = ?) desc, id asc', [router.empresa_sugerida_id ?? 0])
        .select('id')
        .first()) as { id: number } | null
    if (!fila) throw new Error('No hay empresas activas')
    return Number(fila.id)
}

async function totalEnRouter(routerId: number): Promise<number> {
    const fila = (await db
        .from('core.servicios as s')
        .join('core.ids_externos as x', (q) =>
            q
                .on('x.entidad_id', 's.id')
                .andOnVal('x.entidad_tipo', 'servicio')
                .andOnVal('x.sistema', SISTEMA_DEMO_ROUTER),
        )
        .where('s.router_id', routerId)
        .whereNot('s.estado', 'retirado')
        .count('* as n')
        .first()) as { n: string | number }
    return Number(fila.n)
}

export async function cargarDemoEnRouter(op: OpcionesDemoRouter): Promise<ResumenDemoRouter> {
    exigirProduccionPermitida(op.permitirProduccion)
    // antes de crear o tocar nada (RouterOS y CoA hacia el router elegido son el objetivo de la demo)
    await exigirSinIntegracionesReales({ modo: 'router', aceptar: op.aceptarIntegracionesReales })
    const log = op.log ?? (() => {})
    const inicio = Date.now()
    const router = await resolverRouter(op.router)

    if (!op.ignorarOtrosDatos) {
        const ajenos = await datosAjenos()
        if (ajenos.clientes > 0 || ajenos.servicios > 0) {
            throw new BaseConDatos(
                `La base tiene ${ajenos.clientes} clientes y ${ajenos.servicios} servicios que no son de la demo: la demo solo carga en una base sin operación real (vacíala con \`sudo argosisp limpiar\`)`,
            )
        }
    }
    const previo = await ultimoNumeroDemo()
    if (previo > 0 && !op.agregar) {
        const enRouter = await totalEnRouter(router.id)
        throw new BaseConDatos(
            `Ya hay clientes de la demo (${enRouter} servicios en ${router.nombre}). Para sumar más usa \`argosisp demo --agregar N\`; para empezar de cero, \`argosisp limpiar\``,
        )
    }
    const empresaId = await empresaDe(router)
    // la empresa del router nunca factura la demo con un certificador real
    await exigirFelDeLaboratorio([empresaId])

    // sin redes IPv4 en el router, cada alta fallaría igual (salvo planes con pool del router)
    const redes = (await db
        .from('network.redes_ipv4')
        .where('router_id', router.id)
        .count('* as n')
        .first()) as { n: string | number }
    if (Number(redes.n) === 0) {
        const conPool = (await db
            .from('network.planes_routers')
            .where('router_id', router.id)
            .whereNotNull('pool_ipv4')
            .count('* as n')
            .first()) as { n: string | number }
        if (Number(conPool.n) === 0) {
            throw new RouterSinRed(
                `El router ${router.nombre} no tiene redes IPv4: agrega su red de clientes en el panel (Red → Routers → ${router.nombre} → Redes IPv4) y vuelve a correr la demo`,
            )
        }
    }
    const planes = await planesDelRouter(router, log)
    const plantillaId = op.plantillaId ?? (await plantillaDemo())
    const hoy = op.hoy ?? hoyGuatemala()
    const instalacion = DateTime.fromISO(hoy, { zone: 'utc' })
        .startOf('month')
        .minus({ months: op.meses - 1 })
        .toISODate()!
    const numeros = Array.from({ length: op.clientes }, (_, i) => previo + i + 1)
    log(
        `demo en ${router.nombre} (id ${router.id}, ${router.tipo_conexion}): ${op.clientes} clientes nuevos (${usuarioDemo(numeros[0]!)} a ${usuarioDemo(numeros.at(-1)!)}), instalados el ${instalacion}`,
    )

    const errores = new Errores()
    const intentar = async <T>(accion: string, fn: () => Promise<T>): Promise<T | null> => {
        try {
            return await fn()
        } catch (error) {
            errores.anotar(accion, error)
            return null
        }
    }
    const ctx = ctxSistema(empresaId)
    const creados = { clientes: 0, servicios: 0, facturas: 0, pagos: 0 }
    const servicios = new Map<number, { clienteId: number; servicioId: number }>()
    let hechos = 0

    // 1. altas
    await enParalelo(numeros, op.concurrencia, async (n) => {
        const az = new Azar(op.semilla + n)
        const mujer = az.probable(0.5)
        const nombre = `${az.elegir(mujer ? NOMBRES_MUJER : NOMBRES_HOMBRE)} ${az.elegir(APELLIDOS)} ${az.elegir(APELLIDOS)}`
        const clienteExterno = { sistema: SISTEMA_DEMO_ROUTER, id: `c-${n}` }
        let clienteId = await entidadPorExterno('cliente', clienteExterno)
        if (!clienteId) {
            const cliente = await intentar('clientes.crear', () =>
                new CrearCliente().execute(
                    {
                        nombre: `${nombre} (demo ${String(n).padStart(4, '0')})`,
                        tipo: 'persona',
                        nit_cui: 'CF',
                        direccion_fiscal: 'Ciudad',
                        direccion: `Cliente de prueba ${n}`,
                        canal_preferido: 'correo',
                        externo: clienteExterno,
                    },
                    ctx,
                ),
            )
            if (!cliente) return
            clienteId = Number(cliente.id)
            creados.clientes++
        }
        const plan = planes[(n - 1) % planes.length]!
        const pppoe = router.tipo_conexion === 'pppoe'
        const servicio = await intentar('servicios.crear', () =>
            new CrearServicio().execute(
                {
                    cliente_id: clienteId,
                    empresa_id: empresaId,
                    router_id: router.id,
                    plan_id: plan.id,
                    plantilla_facturacion_id: plantillaId,
                    fecha_instalacion: instalacion,
                    ...(pppoe
                        ? { user_ppp: usuarioDemo(n), pass_ppp: contrasenaDemo() }
                        : { mac: macDemo(n) }),
                    externo: { sistema: SISTEMA_DEMO_ROUTER, id: `s-${n}` },
                },
                ctx,
            ),
        )
        if (!servicio) return
        creados.servicios++
        servicios.set(n, { clienteId, servicioId: Number(servicio.id) })
        hechos++
        if (hechos % 100 === 0) log(`altas: ${hechos}/${numeros.length}`)
    })
    log(`altas: ${creados.clientes} clientes y ${creados.servicios} servicios`)

    // 2. facturas de todos los periodos hasta hoy y pagos según el perfil
    hechos = 0
    await enParalelo([...servicios.entries()], op.concurrencia, async ([n, s]) => {
        const r = await intentar('facturas.generar', () =>
            new GenerarFacturas().execute({ hasta: hoy, servicio_id: s.servicioId }, ctx),
        )
        if (r) creados.facturas += r.generadas
        const facturas = (await db
            .from('billing.facturas')
            .where('servicio_id', s.servicioId)
            .whereIn('estado', ['emitida', 'parcial', 'vencida'])
            .orderBy('periodo', 'asc')
            .select('id', db.raw('(total - pagado)::text as saldo'))) as Array<{ id: number; saldo: string }>
        const aPagar = facturas.slice(0, Math.max(0, facturas.length - perfilDemo(n)))
        const monto = aPagar.reduce((suma, f) => suma.plus(dec(f.saldo)), CERO)
        if (monto.gt(0)) {
            const pago = await intentar('pagos.registrar', () =>
                new RegistrarPago().execute(
                    {
                        cliente_id: s.clienteId,
                        metodo: 'pasarela',
                        pasarela: 'Pasarela de prueba',
                        monto: aTexto(monto),
                        comision: '0.00',
                        referencia: `DEMO-${hoy.replace(/-/g, '')}-${n}`,
                        facturas: aPagar.map((f) => Number(f.id)),
                        empresa_id: empresaId,
                    },
                    ctx,
                ),
            )
            if (pago) creados.pagos++
        }
        hechos++
        if (hechos % 100 === 0) log(`facturas y pagos: ${hechos}/${servicios.size}`)
    })
    log(`facturas y pagos: ${creados.facturas} facturas, ${creados.pagos} pagos`)

    // 3. vencimientos y estado de cada servicio (limitados y suspendidos de verdad en el router)
    const ids = [...servicios.values()].map((s) => s.servicioId)
    const vencibles = ids.length
        ? ((await db
              .from('billing.facturas')
              .whereIn('servicio_id', ids)
              .whereIn('estado', ['emitida', 'parcial'])
              .where('vence_en', '<', hoy)
              .select('id')) as Array<{ id: number }>)
        : []
    await enParalelo(vencibles, op.concurrencia, async ({ id }) => {
        await intentar('facturas.vencer', () =>
            new VencerFactura().execute({ factura_id: Number(id), hoy }, ctxSistema()),
        )
    })
    const ahora = new Date()
    await enParalelo(ids, op.concurrencia, async (servicioId) => {
        await intentar('servicios.evaluar_estado', () =>
            new EvaluarEstadoServicio().execute(
                { servicio_id: servicioId, ahora, ignorarHoraCorte: true },
                ctxSistema(),
            ),
        )
    })

    const estados = ids.length
        ? ((await db
              .from('core.servicios')
              .whereIn('id', ids)
              .groupBy('estado')
              .select('estado', db.raw('count(*)::int as n'))) as Array<{ estado: string; n: number }>)
        : []
    const usuarios = [...servicios.keys()].sort((a, b) => a - b)
    return {
        router: { id: router.id, nombre: router.nombre, tipo_conexion: router.tipo_conexion },
        empresa_id: empresaId,
        planes: planes.map((p) => p.nombre),
        creados,
        usuarios_ppp:
            router.tipo_conexion === 'pppoe' && usuarios.length
                ? { primero: usuarioDemo(usuarios[0]!), ultimo: usuarioDemo(usuarios.at(-1)!) }
                : { primero: null, ultimo: null },
        estados: Object.fromEntries(estados.map((e) => [e.estado, Number(e.n)])),
        total_en_router: await totalEnRouter(router.id),
        errores: {
            total: errores.total,
            por_accion: Object.fromEntries(errores.porAccion),
            ejemplos: errores.ejemplos,
        },
        duracion_s: Math.round((Date.now() - inicio) / 1000),
    }
}
