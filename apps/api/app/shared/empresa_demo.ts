import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Empresa de demostración dentro de una instalación real (`core.empresas.es_demo`, decisión del PM
 * vía Iris, 23 dic 2026; `app/operacion/README.md`, «Empresa demo»).
 *
 * La marca solo se fija al crear la empresa por `demo:operacion --empresa-demo` y nunca cambia (un
 * disparador lo impide). Con ella **nada sale a personas ni a equipos reales**, aunque la instalación
 * tenga todo encendido: cada punto que hace un efecto fuera de Argos pregunta aquí y, si es demo,
 * deja la omisión visible (estado `omitido` o `descartado`, motivo `empresa_demo`) sin fallar.
 *
 * Puntos con la guarda (pruebas en `tests/operacion/empresa_demo_guardas.spec.ts`):
 * notify (todos los canales y el mensaje directo), envío de facturas y reportes por correo, FEL
 * (certificador falso siempre), Nodo, SmartOLT y GenieACS (también CATV), RouterOS (aplicar,
 * reconciliar, sondeos, desconexión local), `coa` (CoA y Disconnect), `aaa` (`/aaa/authorize`
 * rechaza: el registro sale como lápida), pasarelas de pago (la falsa siempre), los webhooks a Iris y
 * Horus (la historia de la carga se descarta) y las llamadas a la API de Horus de un servicio, cliente o
 * router demo (consulta 360, consumo, seguridad, «Ver en Horus»: `#integraciones/horus/cliente`).
 *
 * Sin caché en memoria: cada pregunta lee la fila (por clave primaria). La marca no cambia, pero una
 * caché por proceso sería estado entre peticiones (regla 14) y la lectura es barata.
 */

/** Motivo de cada omisión por empresa demo (estado `omitido` o `descartado`). */
export const MOTIVO_EMPRESA_DEMO = 'empresa_demo'

/** Texto para las bitácoras (`notify.envios.motivo`, `audit.red`, envíos de webhooks). */
export const DETALLE_EMPRESA_DEMO =
    'empresa_demo: empresa de demostración, no sale a personas ni a equipos reales'

/** ¿La empresa es de demostración? null o inexistente → false. */
export async function esEmpresaDemo(
    empresaId: number | string | null | undefined,
    cliente: QueryClientContract = db.connection(),
): Promise<boolean> {
    const id = Number(empresaId)
    if (!Number.isInteger(id) || id <= 0) return false
    const fila = (await cliente.from('core.empresas').where('id', id).select('es_demo').first()) as {
        es_demo: boolean
    } | null
    return fila?.es_demo === true
}

/** Ids de las empresas demo de la instalación (en orden). */
export async function empresasDemo(cliente: QueryClientContract = db.connection()): Promise<number[]> {
    const filas = (await cliente
        .from('core.empresas')
        .where('es_demo', true)
        .orderBy('id', 'asc')
        .select('id')) as Array<{ id: number }>
    return filas.map((f) => Number(f.id))
}

/** ¿El servicio es de una empresa demo? */
export async function servicioEsDemo(
    servicioId: number | string | null | undefined,
    cliente: QueryClientContract = db.connection(),
): Promise<boolean> {
    const id = Number(servicioId)
    if (!Number.isInteger(id) || id <= 0) return false
    const fila = (await cliente
        .from('core.servicios as s')
        .join('core.empresas as e', 'e.id', 's.empresa_id')
        .where('s.id', id)
        .select('e.es_demo')
        .first()) as { es_demo: boolean } | null
    return fila?.es_demo === true
}

/** De estos servicios, los de una empresa demo (una sola consulta). */
export async function serviciosDemo(
    servicioIds: Array<number | string>,
    cliente: QueryClientContract = db.connection(),
): Promise<Set<number>> {
    const ids = [...new Set(servicioIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))]
    if (ids.length === 0) return new Set()
    const filas = (await cliente
        .from('core.servicios as s')
        .join('core.empresas as e', 'e.id', 's.empresa_id')
        .whereIn('s.id', ids)
        .where('e.es_demo', true)
        .select('s.id')) as Array<{ id: number }>
    return new Set(filas.map((f) => Number(f.id)))
}

/**
 * ¿El cliente es de una empresa demo? Los clientes no llevan `empresa_id`: es demo el que tiene algún
 * servicio de una empresa demo (ante la duda gana no contactar).
 */
export async function clienteEsDemo(
    clienteId: number | string | null | undefined,
    cliente: QueryClientContract = db.connection(),
): Promise<boolean> {
    const id = Number(clienteId)
    if (!Number.isInteger(id) || id <= 0) return false
    const fila = await cliente
        .from('core.servicios as s')
        .join('core.empresas as e', 'e.id', 's.empresa_id')
        .where('s.cliente_id', id)
        .where('e.es_demo', true)
        .select('s.id')
        .first()
    return fila !== null && fila !== undefined
}

/**
 * ¿El router es de una empresa demo? Los routers son un catálogo compartido (sin `empresa_id`): es
 * demo el que tiene una empresa demo como sugerida (`empresa_sugerida_id`, la que pone la demo al
 * crearlo). Ante la duda gana no contactar: un router real marcado así a mano queda sin contactar.
 */
export async function routerEsDemo(
    routerId: number | string | null | undefined,
    cliente: QueryClientContract = db.connection(),
): Promise<boolean> {
    const id = Number(routerId)
    if (!Number.isInteger(id) || id <= 0) return false
    const fila = (await cliente
        .from('network.routers as r')
        .join('core.empresas as e', 'e.id', 'r.empresa_sugerida_id')
        .where('r.id', id)
        .select('e.es_demo')
        .first()) as { es_demo: boolean } | null
    return fila?.es_demo === true
}

/** SQL (booleano) para usar en un SELECT: la empresa de `columna` es demo. */
export function sqlEmpresaDemo(columna: string): string {
    return `COALESCE((SELECT e_demo.es_demo FROM core.empresas e_demo WHERE e_demo.id = ${columna}), false)`
}

/**
 * ¿El evento del outbox es parte de la historia de la carga de una empresa demo? Sí cuando la
 * empresa es demo y el evento ocurrió antes de `demo_cargada_en` (o la carga sigue en curso: sin
 * marca). Lo usan los webhooks a Iris y Horus (`#integraciones/webhooks_salientes`); los
 * consumidores internos (cachés, proyecciones) procesan la historia igual.
 */
export async function esHistoriaDemo(
    empresaId: number | string | null | undefined,
    outboxId: number | string,
    cliente: QueryClientContract = db.connection(),
): Promise<boolean> {
    const id = Number(empresaId)
    if (!Number.isInteger(id) || id <= 0) return false
    const empresa = (await cliente
        .from('core.empresas')
        .where('id', id)
        .select('es_demo', 'demo_cargada_en')
        .first()) as { es_demo: boolean; demo_cargada_en: Date | null } | null
    if (!empresa?.es_demo) return false
    if (!empresa.demo_cargada_en) return true
    if (!/^\d+$/.test(String(outboxId))) return false
    // en SQL: microsegundos de los dos lados (un `Date` de Node los truncaría)
    const { rows } = (await cliente.rawQuery(
        `SELECT o.created_at < e.demo_cargada_en AS antes
           FROM audit.outbox o, core.empresas e
          WHERE o.id = ? AND e.id = ?`,
        [Number(outboxId), id],
    )) as { rows: Array<{ antes: boolean }> }
    return rows[0]?.antes === true
}
