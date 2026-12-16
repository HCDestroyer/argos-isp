import { createWriteStream } from 'node:fs'
import type { Writable } from 'node:stream'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { D, aTexto, dec, type Dec } from '#ledger/dinero'
import { CUENTAS } from '#ledger/plan_cuentas'
import { campoCsv } from '#importacion/csv'
import { COLUMNAS, ENTIDADES, type Entidad } from '#importacion/canonico'
import { ARCHIVOS } from '#importacion/origenes/csv'
import { ZipEnFlujo, type EntradaEscrita } from '#importacion/exportacion/zip'

/**
 * Exportación portable de **una empresa** en el formato canónico del importador (fase X de
 * `contratos/respaldos-y-migracion.md` §5.2): un CSV por entidad con las columnas de `COLUMNAS`
 * (`canonico.ts`, la misma definición que valida al importar), `LEEME.md` y `manifiesto.json`, en un
 * .zip escrito en flujo.
 *
 * - **Solo lectura**: todo se lee en una transacción `REPEATABLE READ` (una sola foto de la base: los
 *   saldos cuadran con las facturas y los pagos aunque alguien cobre mientras se exporta) y por páginas
 *   (`PAGINA` filas a la vez), nunca la empresa entera en memoria.
 * - **Sin secretos** (§5.2): `pass_ppp`, `api_password` y `radius_secret` salen **vacíos**; no se
 *   exportan tokens, credenciales guardadas, claves de FEL ni del portal. Lo dice el LEEME.
 * - Los `id` son los de ArgosIsp: con `--sistema=<sistema_sugerido>` del manifiesto, importar dos veces
 *   el mismo archivo no duplica nada (idempotencia del importador).
 * - `saldos.csv` lleva el saldo de **cada** cliente exportado en la empresa: CxC (1.1.03) menos
 *   anticipos (2.1.01), lo mismo que compara el cuadre del importador. Es el dato que manda al importar
 *   (el saldo inicial cubre lo que no expliquen las facturas y los pagos).
 */

export const FORMATO_EXPORTACION = 'argosisp-exportacion-csv'
export const VERSION_FORMATO = 1
const PAGINA = 1000

type Fila = Record<string, string | null>

export interface TotalesExportacion {
    /** suma de `saldos.csv` (positivo = le deben a la empresa) */
    saldo_total: string
    /** suma de `total` de `facturas.csv` */
    facturado: string
    /** suma de `pagado` de `facturas.csv` */
    pagado_en_facturas: string
    /** suma de `monto` de `pagos.csv` */
    pagos: string
    /** suma de `monto` de `promesas.csv` */
    promesas: string
}

export interface ManifiestoExportacion {
    formato: typeof FORMATO_EXPORTACION
    version: number
    generada_en: string
    empresa: { id: number; nombre: string; nit: string | null }
    /** valor de `--sistema` (o «Sistema de origen» en el panel) al importar este archivo */
    sistema_sugerido: string
    archivos: Array<{
        nombre: string
        entidad: Entidad | null
        filas: number | null
        bytes: number
        sha256: string
    }>
    filas: Record<Entidad, number>
    totales: TotalesExportacion
    excluido: string[]
}

export interface ResultadoGeneracion {
    manifiesto: ManifiestoExportacion
    tamano_bytes: number
}

/** Lo que nunca va en el archivo (también en el LEEME). */
export const EXCLUIDO = [
    'Contraseñas PPPoE (`servicios.csv`, columna `pass_ppp` vacía)',
    'Clave de la API de RouterOS y secreto RADIUS de los routers (`api_password` y `radius_secret` vacías)',
    'Tokens de API, sesiones, credenciales de FEL, de pasarelas, de SmartOLT o del ACS y claves del portal',
    'Historial contable (libro, asientos, cajas, bancos), auditoría, documentos FEL y archivos adjuntos',
]

/** `argosisp_e<id>`: clave de idempotencia al importar (minúsculas, dígitos y `_`). */
export function sistemaSugerido(empresaId: number): string {
    return `argosisp_e${empresaId}`
}

function lineaCsv(columnas: string[], fila: Fila): string {
    return columnas.map((c) => campoCsv(fila[c] ?? '')).join(',') + '\r\n'
}

/** Ids de a `PAGINA`, en orden. */
function* trozos<T>(lista: T[]): Generator<T[]> {
    for (let i = 0; i < lista.length; i += PAGINA) yield lista.slice(i, i + PAGINA)
}

async function filas<T>(cliente: QueryClientContract, sql: string, enlaces: unknown[]): Promise<T[]> {
    const r = (await cliente.rawQuery(sql, enlaces as never[])) as { rows: T[] }
    return r.rows
}

const FECHA_GT = (col: string) => `to_char((${col}) AT TIME ZONE 'America/Guatemala', 'YYYY-MM-DD')`

/** Estado del servicio en el formato canónico (`activo` \| `suspendido` \| `retirado`). */
export function estadoCanonico(estado: string): 'activo' | 'suspendido' | 'retirado' {
    if (estado === 'retirado') return 'retirado'
    if (estado === 'limitado' || estado === 'suspendido') return 'suspendido'
    return 'activo' // activo y pendiente_instalacion
}

class Lector {
    readonly totales = {
        saldo: new D(0) as Dec,
        facturado: new D(0) as Dec,
        pagado: new D(0) as Dec,
        pagos: new D(0) as Dec,
        promesas: new D(0) as Dec,
    }
    readonly conteo = Object.fromEntries(ENTIDADES.map((e) => [e, 0])) as Record<Entidad, number>
    clientes: number[] = []
    routers: number[] = []
    planes: number[] = []

    constructor(
        private readonly c: QueryClientContract,
        private readonly empresa: number,
    ) {}

    async preparar() {
        const ids = (sql: string, enlaces: unknown[]) =>
            filas<{ id: string }>(this.c, sql, enlaces).then((r) => r.map((f) => Number(f.id)))
        const e = this.empresa
        this.clientes = await ids(
            `SELECT id FROM (
                SELECT cliente_id AS id FROM core.servicios WHERE empresa_id = ?
                UNION SELECT cliente_id FROM billing.facturas WHERE empresa_id = ?
                UNION SELECT cliente_id FROM billing.pagos WHERE empresa_id = ?
                UNION SELECT cliente_id FROM billing.promesas WHERE empresa_id = ?
                UNION SELECT m.cliente_id FROM ledger.movimientos m
                        JOIN ledger.asientos a ON a.id = m.asiento_id
                        JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                       WHERE a.empresa_id = ? AND m.cliente_id IS NOT NULL AND cu.codigo IN (?, ?)
             ) x ORDER BY id`,
            [e, e, e, e, e, CUENTAS.CXC_CLIENTES, CUENTAS.ANTICIPOS_CLIENTES],
        )
        this.routers = await ids(
            `SELECT id FROM network.routers
              WHERE empresa_sugerida_id = ?
                 OR id IN (SELECT router_id FROM core.servicios WHERE empresa_id = ? AND router_id IS NOT NULL)
              ORDER BY id`,
            [e, e],
        )
        this.planes = await ids(
            `SELECT DISTINCT plan_id AS id FROM core.servicios WHERE empresa_id = ? ORDER BY 1`,
            [e],
        )
    }

    async *routersCsv(): AsyncGenerator<Fila> {
        for (const ids of trozos(this.routers)) {
            yield* await filas<Fila>(
                this.c,
                `SELECT id::text, nombre, host, host(nas_ip) AS nas_ip, api_usuario,
                        '' AS api_password, '' AS radius_secret, modo_seguridad
                   FROM network.routers WHERE id = ANY(?) ORDER BY id`,
                [ids],
            )
        }
    }

    async *redesCsv(): AsyncGenerator<Fila> {
        for (const ids of trozos(this.routers)) {
            yield* await filas<Fila>(
                this.c,
                `SELECT router_id::text, cidr::text AS cidr, host(gateway) AS gateway, tipo
                   FROM network.redes_ipv4 WHERE router_id = ANY(?) ORDER BY router_id, id`,
                [ids],
            )
        }
    }

    async *planesCsv(): AsyncGenerator<Fila> {
        for (const ids of trozos(this.planes)) {
            yield* await filas<Fila>(
                this.c,
                `SELECT p.id::text, p.nombre, p.precio::text AS precio,
                        p.bajada_kbps::text AS bajada, p.subida_kbps::text AS subida,
                        nullif(p.bajada_limitada_kbps, 0)::text AS bajada_limitada,
                        nullif(p.subida_limitada_kbps, 0)::text AS subida_limitada,
                        pr.profile_ppp AS perfil_ppp, pr.pool_ipv4, '' AS equivale_a
                   FROM network.planes p
                   LEFT JOIN LATERAL (
                        SELECT profile_ppp, pool_ipv4 FROM network.planes_routers x
                         WHERE x.plan_id = p.id AND x.router_id = ANY(?)
                         ORDER BY x.router_id LIMIT 1
                   ) pr ON true
                  WHERE p.id = ANY(?) ORDER BY p.id`,
                [this.routers, ids],
            )
        }
    }

    async *clientesCsv(): AsyncGenerator<Fila> {
        for (const ids of trozos(this.clientes)) {
            yield* await filas<Fila>(
                this.c,
                `SELECT c.id::text, c.nombre, c.tipo, c.nit_cui AS nit, c.nombre_fiscal, c.direccion_fiscal,
                        c.email, c.telefono, c.movil, c.direccion, c.coordenadas, z.nombre AS zona
                   FROM core.clientes c LEFT JOIN core.zonas z ON z.id = c.zona_id
                  WHERE c.id = ANY(?) ORDER BY c.id`,
                [ids],
            )
        }
    }

    async *serviciosCsv(): AsyncGenerator<Fila> {
        let desde = 0
        for (;;) {
            const pagina = await filas<Fila & { estado_real: string }>(
                this.c,
                `SELECT s.id::text, s.cliente_id::text, s.router_id::text, s.plan_id::text, s.tipo_conexion,
                        s.user_ppp, '' AS pass_ppp,
                        (SELECT host(a.ip) FROM network.ipv4_asignaciones a
                          WHERE a.servicio_id = s.id AND a.fin IS NULL ORDER BY a.id LIMIT 1) AS ip,
                        s.mac::text AS mac, CASE WHEN s.amarre_ip_mac THEN 'si' ELSE 'no' END AS amarre_ip_mac,
                        s.direccion, s.coordenadas, to_char(s.fecha_instalacion, 'YYYY-MM-DD') AS fecha_instalacion,
                        s.estado AS estado_real
                   FROM core.servicios s
                  WHERE s.empresa_id = ? AND s.id > ? ORDER BY s.id LIMIT ?`,
                [this.empresa, desde, PAGINA],
            )
            if (pagina.length === 0) return
            for (const f of pagina) {
                const { estado_real: estadoReal, ...resto } = f
                yield { ...resto, estado: estadoCanonico(estadoReal) }
            }
            desde = Number(pagina.at(-1)!.id)
        }
    }

    async *facturasCsv(): AsyncGenerator<Fila> {
        let desde = 0
        for (;;) {
            const pagina = await filas<Fila & { clave_unica: string; periodo_real: string }>(
                this.c,
                `SELECT f.id::text, f.cliente_id::text, f.servicio_id::text,
                        to_char(f.periodo, 'YYYY-MM-DD') AS periodo_real, f.clave_unica,
                        f.total::text AS total, f.pagado::text AS pagado,
                        to_char(f.vence_en, 'YYYY-MM-DD') AS vence, ${FECHA_GT('f.emitida_en')} AS emitida,
                        (SELECT string_agg(l.concepto, '; ' ORDER BY l.id) FROM billing.facturas_lineas l
                          WHERE l.factura_id = f.id) AS concepto,
                        f.estado AS nota
                   FROM billing.facturas f
                  WHERE f.empresa_id = ? AND f.estado <> 'anulada' AND f.id > ?
                  ORDER BY f.id LIMIT ?`,
                [this.empresa, desde, PAGINA],
            )
            if (pagina.length === 0) return
            for (const f of pagina) {
                const { clave_unica: clave, periodo_real: periodo, ...resto } = f
                // periodo solo en la mensualidad (`<servicio>-<periodo>`); lo demás es cargo único
                const mensual = f.servicio_id !== null && clave === `${f.servicio_id}-${periodo}`
                this.totales.facturado = this.totales.facturado.plus(dec(f.total))
                this.totales.pagado = this.totales.pagado.plus(dec(f.pagado))
                yield {
                    ...resto,
                    periodo: mensual ? periodo.slice(0, 7) : '',
                    fecha_pago: '',
                    nota: `estado en ArgosIsp: ${f.nota}`,
                }
            }
            desde = Number(pagina.at(-1)!.id)
        }
    }

    async *saldosCsv(): AsyncGenerator<Fila> {
        for (const ids of trozos(this.clientes)) {
            const saldos = await filas<{ cliente_id: string; cxc: string; anticipo: string }>(
                this.c,
                `SELECT m.cliente_id::text,
                        coalesce(sum(CASE WHEN cu.codigo = ? THEN m.debe - m.haber END), 0)::text AS cxc,
                        coalesce(sum(CASE WHEN cu.codigo = ? THEN m.haber - m.debe END), 0)::text AS anticipo
                   FROM ledger.movimientos m
                   JOIN ledger.cuentas cu ON cu.id = m.cuenta_id
                   JOIN ledger.asientos a ON a.id = m.asiento_id
                  WHERE a.empresa_id = ? AND m.cliente_id = ANY(?) AND cu.codigo IN (?, ?)
                  GROUP BY m.cliente_id`,
                [
                    CUENTAS.CXC_CLIENTES,
                    CUENTAS.ANTICIPOS_CLIENTES,
                    this.empresa,
                    ids,
                    CUENTAS.CXC_CLIENTES,
                    CUENTAS.ANTICIPOS_CLIENTES,
                ],
            )
            const porCliente = new Map(
                saldos.map((s) => [Number(s.cliente_id), dec(s.cxc).minus(dec(s.anticipo))]),
            )
            for (const id of ids) {
                const saldo = porCliente.get(id) ?? new D(0)
                this.totales.saldo = this.totales.saldo.plus(saldo)
                yield { cliente_id: String(id), saldo: aTexto(saldo) }
            }
        }
    }

    async *pagosCsv(): AsyncGenerator<Fila> {
        let desde = 0
        for (;;) {
            const pagina = await filas<{
                id: string
                cliente_id: string
                monto: string
                metodo: string
                fecha: string
            }>(
                this.c,
                `SELECT p.id::text, p.cliente_id::text, p.monto::text AS monto, p.metodo,
                        ${FECHA_GT('p.created_at')} AS fecha
                   FROM billing.pagos p
                  WHERE p.empresa_id = ? AND p.estado = 'registrado' AND p.id > ?
                  ORDER BY p.id LIMIT ?`,
                [this.empresa, desde, PAGINA],
            )
            if (pagina.length === 0) return
            const aplicaciones = await filas<{ pago_id: string; factura_id: string; monto: string }>(
                this.c,
                `SELECT pa.pago_id::text, pa.factura_id::text, sum(pa.monto)::text AS monto
                   FROM billing.pagos_aplicaciones pa
                   JOIN billing.facturas f ON f.id = pa.factura_id AND f.estado <> 'anulada'
                  WHERE pa.pago_id = ANY(?)
                  GROUP BY pa.pago_id, pa.factura_id
                 HAVING sum(pa.monto) > 0
                  ORDER BY pa.pago_id, pa.factura_id`,
                [pagina.map((p) => Number(p.id))],
            )
            const porPago = new Map<string, Array<{ factura_id: string; monto: string }>>()
            for (const a of aplicaciones) {
                const lista = porPago.get(a.pago_id) ?? []
                lista.push(a)
                porPago.set(a.pago_id, lista)
            }
            for (const p of pagina) {
                const base = { cliente_id: p.cliente_id, fecha: p.fecha, metodo: p.metodo }
                const lista = porPago.get(p.id) ?? []
                const aplicado = lista.reduce((s, a) => s.plus(dec(a.monto)), new D(0) as Dec)
                const resto = dec(p.monto).minus(aplicado)
                this.totales.pagos = this.totales.pagos.plus(dec(p.monto))
                if (lista.length === 0) {
                    yield { ...base, id: p.id, factura_id: '', monto: aTexto(p.monto) }
                    continue
                }
                if (lista.length === 1 && resto.isZero()) {
                    yield { ...base, id: p.id, factura_id: lista[0]!.factura_id, monto: aTexto(p.monto) }
                    continue
                }
                // un pago que cubrió varias facturas (o dejó saldo a favor): una fila por parte
                for (const [i, a] of lista.entries()) {
                    yield {
                        ...base,
                        id: `${p.id}-${i + 1}`,
                        factura_id: a.factura_id,
                        monto: aTexto(a.monto),
                    }
                }
                if (resto.greaterThan(0)) {
                    yield { ...base, id: `${p.id}-a`, factura_id: '', monto: aTexto(resto) }
                }
            }
            desde = Number(pagina.at(-1)!.id)
        }
    }

    async *promesasCsv(): AsyncGenerator<Fila> {
        let desde = 0
        for (;;) {
            const pagina = await filas<Fila>(
                this.c,
                `SELECT p.id::text, p.cliente_id::text,
                        coalesce(
                            (SELECT min(pf.factura_id) FROM billing.promesas_facturas pf
                              JOIN billing.facturas f ON f.id = pf.factura_id AND f.estado <> 'anulada'
                             WHERE pf.promesa_id = p.id),
                            (SELECT min(f.id) FROM billing.facturas f
                              WHERE f.estado <> 'anulada'
                                AND f.id IN (SELECT jsonb_array_elements_text(
                                    coalesce(p.reglas_snapshot -> 'importacion' -> 'facturas', '[]'::jsonb))::bigint)),
                            (SELECT min(f.id) FROM billing.facturas f
                              WHERE f.servicio_id = p.servicio_id AND f.estado IN ('emitida', 'parcial', 'vencida'))
                        )::text AS factura_id,
                        ${FECHA_GT('p.vence_en')} AS vence,
                        ${FECHA_GT('p.created_at')} AS fecha, p.monto::text AS monto,
                        CASE WHEN p.tipo = 'promesa' THEN '' ELSE p.tipo END AS descripcion
                   FROM billing.promesas p
                  WHERE p.empresa_id = ? AND p.estado = 'activa' AND p.id > ?
                  ORDER BY p.id LIMIT ?`,
                [this.empresa, desde, PAGINA],
            )
            if (pagina.length === 0) return
            for (const f of pagina) {
                this.totales.promesas = this.totales.promesas.plus(dec(f.monto))
                yield f
            }
            desde = Number(pagina.at(-1)!.id)
        }
    }

    fuente(entidad: Entidad): AsyncGenerator<Fila> {
        const fuentes: Record<Entidad, () => AsyncGenerator<Fila>> = {
            routers: () => this.routersCsv(),
            redes: () => this.redesCsv(),
            planes: () => this.planesCsv(),
            clientes: () => this.clientesCsv(),
            servicios: () => this.serviciosCsv(),
            facturas: () => this.facturasCsv(),
            saldos: () => this.saldosCsv(),
            pagos: () => this.pagosCsv(),
            promesas: () => this.promesasCsv(),
        }
        return fuentes[entidad]()
    }
}

/** El CSV de una entidad en partes: BOM + encabezado y luego las filas de a `PAGINA`. */
async function* csvDe(lector: Lector, entidad: Entidad): AsyncGenerator<string> {
    const columnas = COLUMNAS[entidad].map((c) => c.nombre)
    yield '﻿' + columnas.map(campoCsv).join(',') + '\r\n'
    let bloque = ''
    let enBloque = 0
    for await (const fila of lector.fuente(entidad)) {
        lector.conteo[entidad]++
        bloque += lineaCsv(columnas, fila)
        if (++enBloque >= PAGINA) {
            yield bloque
            bloque = ''
            enBloque = 0
        }
    }
    if (bloque) yield bloque
}

/**
 * Escribe la exportación de `empresaId` en `destino` (un .zip). `cliente` debe ser una transacción
 * `REPEATABLE READ` (la abre `generarExportacion`; las pruebas pasan la suya).
 */
export async function escribirExportacion(
    cliente: QueryClientContract,
    empresaId: number,
    destino: string | Writable,
    ahora = new Date(),
): Promise<ResultadoGeneracion> {
    const empresa = (await cliente
        .from('core.empresas')
        .where('id', empresaId)
        .select('id', 'nombre_comercial', 'razon_social', 'nit')
        .first()) as {
        id: number
        nombre_comercial: string | null
        razon_social: string | null
        nit: string | null
    } | null
    if (!empresa) throw new Error(`La empresa ${empresaId} no existe`)

    const lector = new Lector(cliente, empresaId)
    await lector.preparar()

    const salida =
        typeof destino === 'string' ? createWriteStream(destino, { flags: 'wx', mode: 0o640 }) : destino
    const errorSalida = new Promise<never>((_r, rechazar) => salida.once('error', rechazar))
    errorSalida.catch(() => undefined)
    const zip = new ZipEnFlujo(salida, ahora)
    const escritas: Array<EntradaEscrita & { entidad: Entidad | null; filas: number | null }> = []
    try {
        for (const entidad of ENTIDADES) {
            const e = await Promise.race([
                zip.agregar(ARCHIVOS[entidad], csvDe(lector, entidad)),
                errorSalida,
            ])
            escritas.push({ ...e, entidad, filas: lector.conteo[entidad] })
        }
        const t = lector.totales
        const totales: TotalesExportacion = {
            saldo_total: aTexto(t.saldo),
            facturado: aTexto(t.facturado),
            pagado_en_facturas: aTexto(t.pagado),
            pagos: aTexto(t.pagos),
            promesas: aTexto(t.promesas),
        }
        const datosEmpresa = {
            id: Number(empresa.id),
            nombre: empresa.nombre_comercial ?? empresa.razon_social ?? `Empresa ${empresaId}`,
            nit: empresa.nit,
        }
        const base = {
            formato: FORMATO_EXPORTACION,
            version: VERSION_FORMATO,
            generada_en: ahora.toISOString(),
            empresa: datosEmpresa,
            sistema_sugerido: sistemaSugerido(empresaId),
            filas: lector.conteo,
            totales,
            excluido: EXCLUIDO,
        } as const
        const leeme = await Promise.race([zip.agregar('LEEME.md', [leemeExportacion(base)]), errorSalida])
        escritas.push({ ...leeme, entidad: null, filas: null })
        const manifiesto: ManifiestoExportacion = {
            ...base,
            archivos: escritas.map((a) => ({
                nombre: a.nombre,
                entidad: a.entidad,
                filas: a.filas,
                bytes: a.bytes,
                sha256: a.sha256,
            })),
        }
        await Promise.race([
            zip.agregar('manifiesto.json', [JSON.stringify(manifiesto, null, 2) + '\n']),
            errorSalida,
        ])
        const tamano = await Promise.race([zip.cerrar(), errorSalida])
        return { manifiesto, tamano_bytes: tamano }
    } catch (error) {
        salida.destroy()
        throw error
    }
}

/** El LEEME del archivo: qué es, cómo se importa, qué no lleva y los totales para cuadrar. */
export function leemeExportacion(m: Omit<ManifiestoExportacion, 'archivos'>): string {
    const l = [
        `# Exportación de datos de ${m.empresa.nombre}${m.empresa.nit ? ` (NIT ${m.empresa.nit})` : ''}`,
        '',
        `Generada por ArgosIsp el ${m.generada_en} (UTC). Formato \`${m.formato}\` versión ${m.version}: el mismo formato canónico de las plantillas de importación (un CSV por entidad, UTF-8 con BOM, separador coma, punto decimal). Cada columna está explicada en las plantillas de importación (\`pnpm importar:plantillas\` o Ajustes › Respaldos e importación).`,
        '',
        '## Qué lleva',
        '',
        '| Archivo | Filas |',
        '| --- | --- |',
        ...ENTIDADES.map((e) => `| \`${ARCHIVOS[e]}\` | ${m.filas[e]} |`),
        '',
        '- Los `id` y las referencias son los ids de ArgosIsp en la instalación de origen.',
        '- `servicios.csv`: `estado` resume el de ArgosIsp (`limitado` y `suspendido` salen `suspendido`; `pendiente_instalacion`, `activo`). `ip` es la IPv4 asignada hoy.',
        '- `facturas.csv`: todas las facturas no anuladas, con su `total` y lo ya `pagado`; `periodo` solo en la mensualidad (lo demás es cargo único). `nota` dice su estado en ArgosIsp.',
        '- `pagos.csv`: los pagos registrados (no anulados). Un pago que cubrió varias facturas sale en una fila por factura (`<id>-1`, `<id>-2`…) y lo que quedó a favor en `<id>-a`.',
        '- `saldos.csv`: el saldo de cada cliente en esta empresa (positivo debe, negativo a favor). Es el dato que manda al importar.',
        '- `promesas.csv`: las promesas de pago vigentes, con la factura más antigua que cubren (el formato lleva una sola).',
        '',
        '## Qué no lleva',
        '',
        ...m.excluido.map((x) => `- ${x}`),
        '',
        'Al importar, los servicios PPPoE entran sin su contraseña: ArgosIsp les genera una nueva o la lee del `/ppp secret` del router (ver la guía de importación).',
        '',
        '## Cómo importarla en otra instalación',
        '',
        '1. Descomprime este archivo en una carpeta.',
        `2. Por consola: \`pnpm importar --origen=csv --fuente=<carpeta> --sistema=${m.sistema_sugerido} --empresa=<id o NIT> --dry-run\` y, si el reporte cuadra, sin \`--dry-run\`.`,
        `3. O en el panel: Ajustes › Respaldos e importación › Importar › «Otro sistema · Excel o CSV», con el sistema \`${m.sistema_sugerido}\` y los CSV de esta carpeta.`,
        '',
        'Importar dos veces el mismo archivo con el mismo sistema no duplica nada.',
        '',
        '## Totales para cuadrar',
        '',
        '| Total | Monto |',
        '| --- | --- |',
        `| Saldo de los clientes (suma de \`saldos.csv\`) | ${m.totales.saldo_total} |`,
        `| Facturado (suma de \`total\` en \`facturas.csv\`) | ${m.totales.facturado} |`,
        `| Pagado en facturas (suma de \`pagado\`) | ${m.totales.pagado_en_facturas} |`,
        `| Pagos (suma de \`monto\` en \`pagos.csv\`) | ${m.totales.pagos} |`,
        `| Promesas vigentes | ${m.totales.promesas} |`,
        '',
        'Después de importar, el saldo de cada cliente y estos totales deben coincidir (el reporte del importador compara el saldo cliente por cliente). `manifiesto.json` trae el SHA-256 de cada archivo.',
        '',
        'Esto es información de gestión: el libro contable y los libros legales salen de sus propios reportes.',
    ]
    return l.join('\n') + '\n'
}
