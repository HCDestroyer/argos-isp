import { randomInt } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { observarEventos, type Transaccion } from '#shared/domain_action'
import { Problema, ReglaNegocio, type ErrorCampo } from '#shared/errores'
import { cifrar, descifrar } from '#shared/cifrado'
import type { NombreEvento } from '#shared/eventos'
import { capacidadesDe, type ComponenteServicio, type TipoServicio } from '#core/tipos_servicio'
import { conectorListo, configNodo, empresasQueCompartenNodo } from '#integraciones/nodo/configuracion'
import {
    cambiarEstadoAbonadoNodo,
    eliminarAbonadoNodo,
    estadoAbonadoNodo,
    guardarAbonadoNodo,
    validarCredencialesIptv,
    type EstadoAbonadoNodo,
} from '#integraciones/nodo/cliente'
import { TABLA_ENVIOS_NODO, versionActualNodo } from '#integraciones/nodo/envios'
import type { EstadoNodoServicio } from '#core/consultas/servicios'
import { paginar } from '#shared/paginacion'

/**
 * IPTV con Nodo, lado de A1 (`contratos/nodo-iptv.md` 0.4.4; N-A2, N-A3, N-A4).
 *
 * - Credenciales de TV por servicio en `core.servicios_iptv`: usuario único por Nodo (todas las empresas
 *   cuyo conector apunta a la misma URL, `empresasQueCompartenNodo`) y contraseña cifrada como la de
 *   PPPoE. La contraseña nunca sale en logs, auditoría (`***`), outbox ni respuestas, salvo
 *   `iptv.ver_credenciales`.
 * - **Cuándo se llama a Nodo**: un observador de eventos (`observarEventos`) anota el servicio cuando se
 *   emite un hecho que le toca (alta, estado, plan, datos del cliente, facturas, pagos, promesas) y, al
 *   terminar la acción y dentro de su transacción (`antesDeConfirmar`), `sincronizarNodoServicio`
 *   compara lo que Nodo debe tener (nombre, contacto, zona, plan, estado de §6 y `aviso_mora`) con lo
 *   último calculado y encola en la cola de A6 solo lo que cambió: el alta con credenciales (una vez),
 *   el `PUT` si cambiaron datos o plan, o el `POST …/estado` si cambió el estado o la mora. Así ninguna
 *   acción que emite esos eventos necesita conocer a Nodo, y lo de varias acciones anidadas sale una
 *   sola vez.
 * - Restablecer manda `POST …/credenciales` desde su acción (`RestablecerCredencialesIptv`); la
 *   eliminación sin historial, `DELETE` (si el servicio llegó alguna vez a Nodo).
 */

export const TABLA_IPTV = 'core.servicios_iptv'

/** Fila de `core.servicios_iptv`. */
export interface FilaIptv {
    servicio_id: number
    usuario: string
    contrasena_cifrada: string | null
    origen_contrasena: 'argos' | 'nodo' | 'iris'
    abonado_id: string | null
    vinculado_en: Date | null
    primer_ingreso_en: Date | null
    credenciales_cambiadas_en: Date
    datos_nodo: DatosNodo | null
    estado_nodo: EstadoAbonadoNodo | null
    aviso_mora: boolean
    credenciales_enviadas: boolean
    actualizado_en: Date
    created_at: Date
    updated_at: Date
}

/** El plan (o servicio) trae IPTV: tipo `iptv` o `mixto` con el componente `iptv`. */
export function conIptv(tipo: TipoServicio, componentes?: readonly ComponenteServicio[] | null): boolean {
    return capacidadesDe(tipo, componentes).componentes.includes('iptv')
}

export async function filaIptv(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
    bloquear = false,
): Promise<FilaIptv | null> {
    const q = cliente.from(TABLA_IPTV).where('servicio_id', servicioId)
    if (bloquear) q.forUpdate()
    return ((await q.first()) ?? null) as FilaIptv | null
}

// ---------------------------------------------------------------------------------------------------
// Usuario y contraseña (§7)
// ---------------------------------------------------------------------------------------------------

/** El usuario de TV ya lo usa otro servicio en un Nodo compartido (§7). */
export class UsuarioIptvOcupado extends Problema {
    constructor(usuario: string, status: 409 | 422 = 422) {
        super(
            status,
            'iptv_usuario_ocupado',
            'Usuario de TV ocupado',
            `«${usuario}» ya lo usa otro servicio en este Nodo`,
            [
                {
                    field: 'iptv.usuario',
                    rule: 'iptv_usuario_ocupado',
                    message: `«${usuario}» ya lo usa otro servicio en este Nodo`,
                },
            ],
        )
    }
}

/**
 * Servicio que usa el usuario de TV en el espacio de usuarios del Nodo de la empresa (las empresas que
 * comparten la URL), sin contar `servicioId`. Retirados incluidos: su usuario no se reutiliza (como el
 * `user_ppp`).
 */
export async function servicioConUsuarioIptv(
    trx: QueryClientContract,
    empresaId: number,
    usuario: string,
    servicioId: number | null,
): Promise<number | null> {
    const empresas = await empresasQueCompartenNodo(empresaId, trx)
    const fila = (await trx
        .from(`${TABLA_IPTV} as si`)
        .join('core.servicios as s', 's.id', 'si.servicio_id')
        .where('si.usuario', usuario)
        .whereIn('s.empresa_id', empresas)
        .if(servicioId !== null, (q) => q.whereNot('si.servicio_id', servicioId!))
        .select('si.servicio_id')
        .first()) as { servicio_id: number } | null
    return fila ? Number(fila.servicio_id) : null
}

/**
 * Reserva el usuario de TV en la transacción: candado por usuario (dos altas a la vez con el mismo
 * usuario se serializan) y `iptv_usuario_ocupado` (422 en el alta, 409 al vincular) si otro servicio del
 * mismo Nodo lo tiene.
 */
export async function exigirUsuarioIptvLibre(
    trx: TransactionClientContract,
    empresaId: number,
    usuario: string,
    servicioId: number | null,
    status: 409 | 422 = 422,
) {
    await trx.rawQuery(`SELECT pg_advisory_xact_lock(hashtext('core:iptv_usuario:' || ?::text))`, [usuario])
    if ((await servicioConUsuarioIptv(trx, empresaId, usuario, servicioId)) !== null) {
        throw new UsuarioIptvOcupado(usuario, status)
    }
}

/** Raíz legible del usuario de TV a partir del nombre: «Ana Morales» → `amorales` (§7). */
export function raizUsuarioIptv(nombre: string, clienteId: number): string {
    const partes = nombre
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((p) => p.length > 0)
    let raiz = partes.length >= 2 ? `${partes[0]![0]}${partes[1]}` : (partes[0] ?? 'tv')
    raiz = raiz.slice(0, 24)
    if (raiz.length < 4) raiz = `${raiz}${clienteId}`.slice(0, 24)
    if (raiz.length < 4) raiz = raiz.padEnd(4, '0')
    return raiz
}

/**
 * Un usuario de TV libre en el Nodo de la empresa: la raíz y, si está tomada, la raíz con un número
 * (`amorales2`, `amorales3`…). No reserva nada: el alta lo revisa otra vez con candado.
 */
export async function sugerirUsuarioIptv(
    cliente: QueryClientContract,
    empresaId: number,
    nombre: string,
    clienteId: number,
): Promise<string> {
    const raiz = raizUsuarioIptv(nombre, clienteId)
    const empresas = await empresasQueCompartenNodo(empresaId, cliente)
    const tomados = new Set(
        (
            (await cliente
                .from(`${TABLA_IPTV} as si`)
                .join('core.servicios as s', 's.id', 'si.servicio_id')
                .whereIn('s.empresa_id', empresas)
                .whereLike('si.usuario', `${raiz}%`)
                .select('si.usuario')) as Array<{ usuario: string }>
        ).map((f) => f.usuario),
    )
    if (!tomados.has(raiz)) return raiz
    for (let n = 2; ; n++) {
        const candidato = `${raiz}${n}`
        if (!tomados.has(candidato)) return candidato
    }
}

const ALFABETO_TV = 'abcdefghjkmnpqrstuvwxyz23456789'

/** Contraseña de TV: 10 caracteres sin ambiguos (fácil de escribir con el control remoto). */
export function generarContrasenaIptv(): string {
    return Array.from({ length: 10 }, () => ALFABETO_TV[randomInt(ALFABETO_TV.length)]).join('')
}

export interface CredencialesIptvEntrada {
    usuario?: string
    contrasena?: string
}

/**
 * Crea las credenciales de TV de un servicio con IPTV (alta, o un plan que pasa a tener IPTV): toma
 * las que vienen (formato §7, 422 `credenciales_invalidas` o `iptv_usuario_ocupado`) o las genera. La
 * contraseña queda cifrada; el alta a Nodo la manda `sincronizarNodoServicio` al terminar la acción.
 */
export async function crearCredencialesIptv(
    trx: TransactionClientContract,
    servicio: { id: number; empresa_id: number; cliente_id: number; cliente_nombre: string },
    entrada: CredencialesIptvEntrada = {},
): Promise<{ usuario: string }> {
    validarCredencialesIptv({ usuario: entrada.usuario, contrasena: entrada.contrasena })
    const usuario =
        entrada.usuario ??
        (await sugerirUsuarioIptv(trx, servicio.empresa_id, servicio.cliente_nombre, servicio.cliente_id))
    await exigirUsuarioIptvLibre(trx, servicio.empresa_id, usuario, servicio.id)
    await trx
        .insertQuery()
        .table(TABLA_IPTV)
        .insert({
            servicio_id: servicio.id,
            usuario,
            contrasena_cifrada: cifrar(entrada.contrasena ?? generarContrasenaIptv()),
            origen_contrasena: 'argos',
        })
    return { usuario }
}

/**
 * De dónde salió la contraseña de TV del servicio (contrato Iris 0.17.0): `argos` (la generó o la puso
 * Argos), `iris` (la escribió el técnico en Iris) o `nodo` (abonado ligado: Argos no la conoce). null sin
 * credenciales de TV. Lo usa el aviso «Datos de tu TV» (A6/notify): con `entrega_credenciales = iris` y
 * origen distinto de `iris`, Iris no tiene la contraseña y la manda Argos como si fuera `argos`.
 */
export async function origenContrasenaIptv(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<'argos' | 'nodo' | 'iris' | null> {
    const fila = await filaIptv(servicioId, cliente)
    return fila?.origen_contrasena ?? null
}

/** Contraseña de TV en claro (solo para mandarla a Nodo o para `iptv.ver_credenciales`). */
export function contrasenaIptv(fila: FilaIptv): string | null {
    return fila.contrasena_cifrada ? descifrar(fila.contrasena_cifrada) : null
}

// ---------------------------------------------------------------------------------------------------
// Planes con IPTV (§5)
// ---------------------------------------------------------------------------------------------------

/** Estado de la sincronización de un plan con IPTV en Nodo (`Plan.nodo`). */
export interface EstadoNodoPlan {
    /** estado del último envío del plan (`pendiente`, `enviado`, `rechazado`, `fallido`, `descartado`) */
    estado: string
    envio_id: number
    /** algún envío del plan llegó a Nodo: ya se puede asignar */
    sincronizado: boolean
    code: string | null
    actualizado_en: string
}

/**
 * Estado de Nodo de varios planes: el último envío de cada plan entre `empresas` (las que comparten el
 * Nodo de la empresa activa; null = todas) y si alguno llegó (`enviado`).
 */
export async function estadoNodoPlanes(
    planIds: number[],
    empresas: number[] | null,
    cliente: QueryClientContract = db.connection(),
): Promise<Map<number, EstadoNodoPlan>> {
    const mapa = new Map<number, EstadoNodoPlan>()
    if (planIds.length === 0) return mapa
    const filas = (await cliente
        .from(`${TABLA_ENVIOS_NODO} as e`)
        .whereIn('e.plan_id', planIds)
        .where('e.operacion', 'paquete_guardar')
        .if(empresas !== null, (q) => q.whereIn('e.empresa_id', empresas!))
        .select(
            cliente.raw('DISTINCT ON (e.plan_id) e.plan_id, e.id, e.estado, e.ultimo_codigo, e.updated_at'),
            cliente.raw(
                `EXISTS (SELECT 1 FROM ${TABLA_ENVIOS_NODO} x WHERE x.plan_id = e.plan_id AND x.operacion = 'paquete_guardar' AND x.estado = 'enviado'${
                    empresas !== null ? ` AND x.empresa_id = ANY(?::bigint[])` : ''
                }) AS sincronizado`,
                empresas !== null ? [empresas] : [],
            ),
        )
        .orderBy('e.plan_id')
        .orderBy('e.id', 'desc')) as Array<{
        plan_id: number
        id: number
        estado: string
        ultimo_codigo: string | null
        updated_at: Date
        sincronizado: boolean
    }>
    for (const f of filas) {
        mapa.set(Number(f.plan_id), {
            estado: f.estado,
            envio_id: Number(f.id),
            sincronizado: Boolean(f.sincronizado),
            code: f.ultimo_codigo,
            actualizado_en: new Date(f.updated_at).toISOString(),
        })
    }
    return mapa
}

/**
 * El plan llegó a Nodo para la empresa: algún `PUT /integracion/paquetes/{plan_id}` entregado a una
 * empresa que comparte su Nodo. Sin conector listo no se exige nada (el servicio se crea y se cobra;
 * Nodo se pone al día al encenderlo, decisión del diseño «Servicios del cliente», pregunta 5).
 */
export async function planIptvSincronizado(
    trx: QueryClientContract,
    planId: number,
    empresaId: number,
): Promise<boolean> {
    if (!conectorListo(await configNodo(empresaId, trx))) return true
    const empresas = await empresasQueCompartenNodo(empresaId, trx)
    const fila = await trx
        .from(TABLA_ENVIOS_NODO)
        .where({ plan_id: planId, operacion: 'paquete_guardar', estado: 'enviado' })
        .whereIn('empresa_id', empresas)
        .select('id')
        .first()
    return Boolean(fila)
}

/** 422 `iptv_plan_sin_sincronizar` (§5): el plan con IPTV todavía no está en Nodo. */
export async function exigirPlanIptvSincronizado(
    trx: QueryClientContract,
    plan: {
        id: number
        nombre: string
        tipo_servicio: TipoServicio
        componentes: readonly ComponenteServicio[]
    },
    empresaId: number,
    campo = 'plan_id',
) {
    if (!conIptv(plan.tipo_servicio, plan.componentes)) return
    if (await planIptvSincronizado(trx, plan.id, empresaId)) return
    throw new Problema(
        422,
        'iptv_plan_sin_sincronizar',
        'Plan de IPTV sin sincronizar',
        `El plan ${plan.nombre} todavía no está en Nodo: sincronícenlo primero`,
        [
            {
                field: campo,
                rule: 'iptv_plan_sin_sincronizar',
                message: 'Aún no está en Nodo: no se puede asignar',
            },
        ],
    )
}

// ---------------------------------------------------------------------------------------------------
// Lo que Nodo debe tener de un servicio (§4.1, §6)
// ---------------------------------------------------------------------------------------------------

/** Datos del abonado que van en el `PUT` (sin estado ni credenciales). */
export interface DatosNodo {
    nombre: string
    contacto: {
        telefono: string | null
        movil: string | null
        email: string | null
        direccion: string | null
    }
    zona: { id: number; nombre: string } | null
    plan_id: number
}

export interface AbonadoCalculado {
    servicio_id: number
    cliente_id: number
    empresa_id: number
    estado_argos: string
    con_iptv: boolean
    datos: DatosNodo
    estado: EstadoAbonadoNodo
    aviso_mora: boolean
}

/**
 * `aviso_mora` (§6): activo con alguna factura de servicio vencida y sin promesa activa (con promesa,
 * canales sin recordatorio). Fuera de `activo` no aplica (false).
 */
async function avisoMora(cliente: QueryClientContract, servicioId: number, estado: string): Promise<boolean> {
    if (estado !== 'activo' && estado !== 'limitado') return false
    const fila = (await cliente.rawQuery(
        `SELECT EXISTS (
                SELECT 1 FROM billing.facturas f
                WHERE f.servicio_id = ? AND f.tipo = 'servicio' AND f.estado = 'vencida'
            ) AND NOT EXISTS (
                SELECT 1 FROM billing.promesas p WHERE p.servicio_id = ? AND p.estado = 'activa'
            ) AS mora`,
        [servicioId, servicioId],
    )) as { rows: Array<{ mora: boolean }> }
    return Boolean(fila.rows[0]?.mora)
}

/** Lo que Nodo debe tener del servicio (null si no existe). */
export async function calcularAbonado(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<AbonadoCalculado | null> {
    const s = (await cliente
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .join('core.clientes as c', 'c.id', 's.cliente_id')
        .leftJoin('core.zonas as z', 'z.id', 'c.zona_id')
        .where('s.id', servicioId)
        .select(
            's.id',
            's.empresa_id',
            's.cliente_id',
            's.plan_id',
            's.estado',
            'p.tipo_servicio',
            'p.componentes',
            'c.nombre',
            'c.telefono',
            'c.movil',
            'c.email',
            'c.direccion',
            'c.zona_id',
            'z.nombre as zona_nombre',
        )
        .first()) as Record<string, any> | null
    if (!s) return null
    const estado = String(s.estado)
    return {
        servicio_id: Number(s.id),
        cliente_id: Number(s.cliente_id),
        empresa_id: Number(s.empresa_id),
        estado_argos: estado,
        con_iptv: conIptv(s.tipo_servicio as TipoServicio, s.componentes as ComponenteServicio[]),
        datos: {
            nombre: String(s.nombre),
            contacto: {
                telefono: s.telefono ?? null,
                movil: s.movil ?? null,
                email: s.email ?? null,
                direccion: s.direccion ?? null,
            },
            zona: s.zona_id === null ? null : { id: Number(s.zona_id), nombre: String(s.zona_nombre ?? '') },
            plan_id: Number(s.plan_id),
        },
        estado: estadoAbonadoNodo(estado),
        aviso_mora: await avisoMora(cliente, Number(s.id), estado),
    }
}

/** JSON con las claves ordenadas: jsonb no conserva el orden de las claves al guardar. */
function estable(valor: unknown): string {
    if (Array.isArray(valor)) return `[${valor.map(estable).join(',')}]`
    if (valor && typeof valor === 'object') {
        const obj = valor as Record<string, unknown>
        return `{${Object.keys(obj)
            .toSorted()
            .map((k) => `${JSON.stringify(k)}:${estable(obj[k])}`)
            .join(',')}}`
    }
    return JSON.stringify(valor ?? null)
}

function mismosDatos(a: DatosNodo | null, b: DatosNodo): boolean {
    return a !== null && estable(a) === estable(b)
}

/**
 * Pone a Nodo al día con el servicio, dentro de la transacción de la acción (corre en
 * `antesDeConfirmar`). Encola a lo sumo una llamada:
 * - servicio con IPTV sin credenciales (un plan que pasó a tener IPTV): las genera;
 * - credenciales de Argos aún no encoladas (alta): `PUT` con `credenciales`;
 * - cambiaron nombre, contacto, zona o plan: `PUT` sin credenciales (lleva también estado y mora);
 * - cambió solo el estado o `aviso_mora`: `POST …/estado`;
 * - perdió la IPTV (cambio de plan): `POST …/estado` con `baja`.
 * Con el conector apagado no se encola nada; lo calculado queda guardado igual (la conciliación de
 * Nodo lo lee) y el alta con credenciales se intenta de nuevo en el próximo cambio.
 */
export async function sincronizarNodoServicio(t: Transaccion, servicioId: number): Promise<void> {
    const calculado = await calcularAbonado(t.trx, servicioId)
    if (!calculado) return
    let fila = await filaIptv(servicioId, t.trx, true)
    if (!calculado.con_iptv) {
        if (!fila || fila.estado_nodo === 'baja') return
        if (fila.credenciales_enviadas) {
            await cambiarEstadoAbonadoNodo(t, {
                empresa_id: calculado.empresa_id,
                servicio_id: servicioId,
                estado: 'baja',
                aviso_mora: false,
            })
        }
        await t.trx
            .from(TABLA_IPTV)
            .where('servicio_id', servicioId)
            .update({
                estado_nodo: 'baja',
                aviso_mora: false,
                actualizado_en: t.trx.knexRawQuery('now()'),
                updated_at: t.trx.knexRawQuery('now()'),
            })
        return
    }
    if (!fila) {
        const cliente = (await t.trx
            .from('core.clientes')
            .where('id', calculado.cliente_id)
            .select('nombre')
            .first()) as {
            nombre: string
        }
        await crearCredencialesIptv(t.trx, {
            id: servicioId,
            empresa_id: calculado.empresa_id,
            cliente_id: calculado.cliente_id,
            cliente_nombre: cliente.nombre,
        })
        await t.emit('servicio.config_cambiada', {
            servicio_id: servicioId,
            empresa_id: calculado.empresa_id,
            campos: ['credenciales_iptv'],
        })
        fila = (await filaIptv(servicioId, t.trx, true))!
    }

    const cambianDatos = !mismosDatos(fila.datos_nodo, calculado.datos)
    const cambiaEstado = fila.estado_nodo !== calculado.estado || fila.aviso_mora !== calculado.aviso_mora
    const abonado = {
        servicio_id: servicioId,
        cliente_id: calculado.cliente_id,
        empresa_id: calculado.empresa_id,
        nombre: calculado.datos.nombre,
        contacto: calculado.datos.contacto,
        zona: calculado.datos.zona,
        plan_id: calculado.datos.plan_id,
        estado: calculado.estado,
        aviso_mora: calculado.aviso_mora,
    }
    let credencialesEnviadas = fila.credenciales_enviadas
    if (!fila.credenciales_enviadas) {
        // alta (o un plan que pasó a tener IPTV, o un conector que se encendió después): con credenciales
        const contrasena = contrasenaIptv(fila)
        const encolado = await guardarAbonadoNodo(t, {
            ...abonado,
            credenciales: contrasena ? { usuario: fila.usuario, contrasena } : null,
        })
        credencialesEnviadas = encolado !== null
    } else if (cambianDatos) {
        await guardarAbonadoNodo(t, abonado)
    } else if (cambiaEstado) {
        await cambiarEstadoAbonadoNodo(t, {
            empresa_id: calculado.empresa_id,
            servicio_id: servicioId,
            estado: calculado.estado,
            aviso_mora: calculado.aviso_mora,
        })
    }
    if (cambianDatos || cambiaEstado || credencialesEnviadas !== fila.credenciales_enviadas) {
        await t.trx
            .from(TABLA_IPTV)
            .where('servicio_id', servicioId)
            .update({
                datos_nodo: JSON.stringify(calculado.datos),
                estado_nodo: calculado.estado,
                aviso_mora: calculado.aviso_mora,
                credenciales_enviadas: credencialesEnviadas,
                ...(cambianDatos || cambiaEstado ? { actualizado_en: t.trx.knexRawQuery('now()') } : {}),
                updated_at: t.trx.knexRawQuery('now()'),
            })
    }
}

/**
 * API para A6 (conciliación §8): olvida lo último enviado a Nodo de un servicio para que la próxima
 * `sincronizarNodoServicio` vuelva a encolarlo con `version` nueva aunque Argos no haya cambiado:
 * - `datos`: el `PUT` completo sin credenciales (lleva también estado y mora);
 * - `estado`: el `POST …/estado` (o `baja` si el plan perdió la IPTV);
 * - `credenciales`: el alta `PUT` con credenciales (Nodo no tiene el abonado).
 * Solo toca las columnas de caché de la sincronización, nunca las credenciales. Llamarla en la
 * transacción de la acción, justo antes de `sincronizarNodoServicio`.
 */
export async function olvidarUltimoEnvioNodo(
    trx: TransactionClientContract,
    servicioId: number,
    que: 'datos' | 'estado' | 'credenciales',
): Promise<void> {
    const columnas =
        que === 'datos'
            ? { datos_nodo: null }
            : que === 'estado'
              ? { estado_nodo: null }
              : { credenciales_enviadas: false }
    await trx
        .from(TABLA_IPTV)
        .where('servicio_id', servicioId)
        .update({ ...columnas, updated_at: trx.knexRawQuery('now()') })
}

/** Anota el servicio para ponerlo al día con Nodo al terminar la acción. */
export function anotarServicioNodo(t: Transaccion, servicioId: number) {
    t.antesDeConfirmar(`iptv:servicio:${servicioId}`, (tt) => sincronizarNodoServicio(tt, servicioId))
}

/** Servicios con IPTV de esos clientes (para los hechos por cliente: datos, pagos, castigos). */
async function serviciosIptvDeClientes(trx: QueryClientContract, clientes: number[]): Promise<number[]> {
    if (clientes.length === 0) return []
    const filas = (await trx
        .from(`${TABLA_IPTV} as si`)
        .join('core.servicios as s', 's.id', 'si.servicio_id')
        .whereIn('s.cliente_id', clientes)
        .select('si.servicio_id')) as Array<{ servicio_id: number }>
    return filas.map((f) => Number(f.servicio_id))
}

const numeros = (valor: unknown): number[] =>
    (Array.isArray(valor) ? valor : [valor])
        .map((v) => (v && typeof v === 'object' && 'id' in v ? (v as { id: unknown }).id : v))
        .filter((v) => v !== null && v !== undefined && v !== '')
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0)

/** Hechos de un servicio que pueden cambiar lo que Nodo tiene (datos, plan, estado). */
const EVENTOS_SERVICIO: NombreEvento[] = [
    'servicio.creado',
    'servicio.estado_cambiado',
    'servicio.config_cambiada',
    'servicio.datos_cambiados',
    'servicio.titular_cambiado',
]
/** Hechos que pueden cambiar `aviso_mora` de un servicio (facturas vencidas y promesas). */
const EVENTOS_MORA_SERVICIO: NombreEvento[] = [
    'factura.vencida',
    'factura.anulada',
    'factura.sustituida',
    'nota_credito.emitida',
    'nota_credito.anulada',
    'promesa.creada',
    'promesa.cumplida',
    'promesa.incumplida',
    'promesa.cancelada',
]
/** Hechos por cliente (datos del cliente, pagos y castigos). */
const EVENTOS_CLIENTE: NombreEvento[] = [
    'cliente.actualizado',
    'pago.registrado',
    'pago.anulado',
    'pago.reasignado',
    'cartera.castigada',
]

let registrados = false

/** Registra los observadores de IPTV (preload `start/observadores.ts`). Idempotente. */
export function registrarObservadoresIptv() {
    if (registrados) return
    registrados = true
    observarEventos(
        'iptv:servicio',
        [...EVENTOS_SERVICIO, ...EVENTOS_MORA_SERVICIO],
        (t, _evento, payload) => {
            for (const id of numeros(payload.servicio_id)) anotarServicioNodo(t, id)
            for (const id of numeros(payload.servicios)) anotarServicioNodo(t, id)
        },
    )
    observarEventos('iptv:cliente', EVENTOS_CLIENTE, async (t, _evento, payload) => {
        const clientes = [...new Set([...numeros(payload.cliente_id), ...numeros(payload.clientes)])]
        for (const id of await serviciosIptvDeClientes(t.trx, clientes)) anotarServicioNodo(t, id)
        for (const id of numeros(payload.servicios)) anotarServicioNodo(t, id)
    })
    observarEventos('iptv:eliminado', ['servicio.eliminado'], (t, _evento, payload) => {
        const servicioId = Number(payload.servicio_id)
        const empresaId = Number(payload.empresa_id)
        t.antesDeConfirmar(`iptv:eliminado:${servicioId}`, async (tt) => {
            // solo si alguna vez se le mandó algo a Nodo (tiene `version`)
            if ((await versionActualNodo('servicio', servicioId, tt.trx)) === 0) return
            await eliminarAbonadoNodo(tt, { empresa_id: empresaId, servicio_id: servicioId })
        })
    })
}

// ---------------------------------------------------------------------------------------------------
// Errores de las rutas `/iptv/*` (§4.2)
// ---------------------------------------------------------------------------------------------------

export class ServicioDesconocido extends Problema {
    constructor(servicioId: number) {
        super(
            404,
            'servicio_desconocido',
            'Servicio desconocido',
            `Argos no tiene el servicio ${servicioId} en esta empresa`,
        )
    }
}

export class ServicioSinIptv extends Problema {
    constructor(servicioId: number) {
        super(422, 'servicio_sin_iptv', 'Servicio sin IPTV', `El servicio ${servicioId} no tiene IPTV`)
    }
}

export class ServicioRetiradoIptv extends Problema {
    constructor(servicioId: number) {
        super(410, 'servicio_retirado', 'Servicio retirado', `El servicio ${servicioId} está retirado`)
    }
}

export class ServicioNoCoincide extends Problema {
    constructor(detalle: string, errores?: ErrorCampo[]) {
        super(422, 'servicio_no_coincide', 'El servicio no coincide', detalle, errores)
    }
}

export interface ServicioIptvNodo {
    id: number
    empresa_id: number
    cliente_id: number
    plan_id: number
    estado: string
    tipo_servicio: TipoServicio
    componentes: ComponenteServicio[]
    plan_nombre: string
}

/**
 * El servicio de una llamada de Nodo (§4.2, 0.4.1), bloqueado: 404 `servicio_desconocido` si no existe
 * o es de otra empresa; 422 `servicio_no_coincide` si `cliente_id` o `empresa_id` del cuerpo no son los
 * suyos; 410 `servicio_retirado`; 422 `servicio_sin_iptv`.
 */
export async function servicioDeNodo(
    trx: TransactionClientContract,
    servicioId: number,
    empresaId: number,
    cuerpo: { cliente_id?: number | null; empresa_id?: number | null } = {},
): Promise<ServicioIptvNodo> {
    const s = (await trx
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .where('s.id', servicioId)
        .forUpdate('s')
        .select(
            's.id',
            's.empresa_id',
            's.cliente_id',
            's.plan_id',
            's.estado',
            'p.tipo_servicio',
            'p.componentes',
            'p.nombre as plan_nombre',
        )
        .first()) as Record<string, any> | null
    if (!s || Number(s.empresa_id) !== empresaId) throw new ServicioDesconocido(servicioId)
    const errores: ErrorCampo[] = []
    if (
        cuerpo.empresa_id !== undefined &&
        cuerpo.empresa_id !== null &&
        Number(cuerpo.empresa_id) !== empresaId
    ) {
        errores.push({
            field: 'empresa_id',
            rule: 'servicio_no_coincide',
            message: 'No es la empresa del servicio',
        })
    }
    if (
        cuerpo.cliente_id !== undefined &&
        cuerpo.cliente_id !== null &&
        Number(cuerpo.cliente_id) !== Number(s.cliente_id)
    ) {
        errores.push({
            field: 'cliente_id',
            rule: 'servicio_no_coincide',
            message: 'No es el cliente del servicio',
        })
    }
    if (errores.length > 0) {
        throw new ServicioNoCoincide('El cliente o la empresa no son los del servicio', errores)
    }
    if (s.estado === 'retirado') throw new ServicioRetiradoIptv(servicioId)
    if (!conIptv(s.tipo_servicio, s.componentes)) throw new ServicioSinIptv(servicioId)
    return {
        id: Number(s.id),
        empresa_id: Number(s.empresa_id),
        cliente_id: Number(s.cliente_id),
        plan_id: Number(s.plan_id),
        estado: String(s.estado),
        tipo_servicio: s.tipo_servicio,
        componentes: s.componentes,
        plan_nombre: String(s.plan_nombre),
    }
}

/** 422 `tipo_sin_iptv` en una acción del panel sobre un servicio sin IPTV. */
export function exigirServicioConIptv(fila: FilaIptv | null, servicioId: number): FilaIptv {
    if (!fila) {
        throw new ReglaNegocio(
            `El servicio ${servicioId} no tiene credenciales de TV (no es IPTV)`,
            'servicio_sin_iptv',
        )
    }
    return fila
}

// ---------------------------------------------------------------------------------------------------
// Estado de la cola hacia Nodo por servicio (diseño «Servicios del cliente» ◆3)
// ---------------------------------------------------------------------------------------------------

/**
 * Estado hacia Nodo de cada servicio con IPTV (pedido de A4 del 18 dic): el último envío de la cola de
 * A6; `sin_conector` si su empresa no tiene el conector encendido y con URL (aunque haya envíos viejos);
 * `sin_envios` si tiene conector y todavía no se mandó nada. Un servicio sin IPTV no aparece (→ null).
 */
export async function estadoNodoServicios(
    servicios: Array<{ id: number; empresa_id: number; iptv: unknown }>,
    cliente: QueryClientContract = db.connection(),
): Promise<Map<number, EstadoNodoServicio>> {
    const mapa = new Map<number, EstadoNodoServicio>()
    const ids = servicios.filter((s) => s.iptv !== null && s.iptv !== undefined).map((s) => Number(s.id))
    if (ids.length === 0) return mapa
    const empresas = [...new Set(servicios.map((s) => Number(s.empresa_id)))]
    const conectadas = new Set(
        (
            (await cliente
                .from('integraciones.nodo_conectores')
                .whereIn('empresa_id', empresas)
                .where('activo', true)
                .whereNotNull('url_base')
                .select('empresa_id')) as Array<{ empresa_id: number }>
        ).map((c) => Number(c.empresa_id)),
    )
    for (const s of servicios) {
        if (s.iptv === null || s.iptv === undefined) continue
        mapa.set(Number(s.id), {
            estado: conectadas.has(Number(s.empresa_id)) ? 'sin_envios' : 'sin_conector',
            envio_id: null,
            intentos: 0,
            proximo_intento_en: null,
            code: null,
            detail: null,
            actualizado_en: null,
        })
    }
    const conConector = servicios
        .filter((s) => s.iptv !== null && s.iptv !== undefined && conectadas.has(Number(s.empresa_id)))
        .map((s) => Number(s.id))
    if (conConector.length === 0) return mapa
    const filas = (await cliente
        .from(`${TABLA_ENVIOS_NODO} as e`)
        .whereIn('e.servicio_id', conConector)
        .select(
            cliente.raw(
                'DISTINCT ON (e.servicio_id) e.servicio_id, e.id, e.estado, e.intentos, e.proximo_intento_en, e.ultimo_codigo, e.ultimo_error, e.updated_at',
            ),
        )
        .orderBy('e.servicio_id')
        .orderBy('e.id', 'desc')) as Array<Record<string, any>>
    for (const f of filas) {
        mapa.set(Number(f.servicio_id), {
            estado: f.estado,
            envio_id: Number(f.id),
            intentos: Number(f.intentos),
            proximo_intento_en:
                f.estado === 'pendiente' && f.proximo_intento_en
                    ? new Date(f.proximo_intento_en).toISOString()
                    : null,
            code: f.ultimo_codigo ?? null,
            detail: f.estado === 'enviado' ? null : (f.ultimo_error ?? null),
            actualizado_en: new Date(f.updated_at).toISOString(),
        })
    }
    return mapa
}

/**
 * Completa `nodo` en servicios de una lectura: con `puedeVer` (permiso `nodo.ver`) el último envío del
 * servicio; sin el permiso, null en todos.
 */
export async function conEstadoNodo<T extends { id: number; empresa_id: number; iptv: unknown }>(
    servicios: T[],
    puedeVer: boolean,
): Promise<Array<T & { nodo: EstadoNodoServicio | null }>> {
    const mapa = puedeVer ? await estadoNodoServicios(servicios) : new Map<number, EstadoNodoServicio>()
    return servicios.map((s) => ({ ...s, nodo: mapa.get(Number(s.id)) ?? null }))
}

/**
 * Completa `nodo` en planes de una lectura: el último envío de cada plan con IPTV al Nodo de la empresa
 * activa (las empresas que lo comparten; sin empresa activa, a cualquiera). Sin IPTV o sin envíos, null.
 */
export async function conEstadoNodoPlanes<
    T extends { id: number; tipo_servicio: TipoServicio; componentes: ComponenteServicio[] },
>(planes: T[], empresaActiva: number | null): Promise<Array<T & { nodo: EstadoNodoPlan | null }>> {
    const ids = planes.filter((p) => conIptv(p.tipo_servicio, p.componentes)).map((p) => Number(p.id))
    const empresas = empresaActiva === null ? null : await empresasQueCompartenNodo(empresaActiva)
    const mapa = await estadoNodoPlanes(ids, empresas)
    return planes.map((p) => ({ ...p, nodo: mapa.get(Number(p.id)) ?? null }))
}

// ---------------------------------------------------------------------------------------------------
// Lectura del bloque IPTV de la ficha (`GET /servicios/:id/iptv`)
// ---------------------------------------------------------------------------------------------------

/** Decodificador o app de TV que reportó Nodo (equipos del cliente, rol `decodificador`; N-A5). */
export interface DecodificadorVista {
    /** id de la fila en equipos del cliente */
    id: number
    /** `equipo_id` de Nodo (la llave) */
    equipo_id: string
    mac: string | null
    serie: string | null
    modo: 'stb' | 'app' | null
    tipo: string | null
    estado: 'habilitado' | 'configurado' | 'revocado'
    habilitado_en: string | null
    ultima_conexion: string | null
    revocado_en: string | null
}

export interface VistaIptvServicio {
    servicio_id: number
    usuario: string
    abonado_id: string | null
    /** `argos`: Argos la conoce (se ve con `iptv.ver_credenciales`); `nodo`: «Contraseña puesta en Nodo» */
    origen_contrasena: 'argos' | 'nodo' | 'iris'
    vinculado_en: string | null
    primer_ingreso_en: string | null
    credenciales_cambiadas_en: string
    /** lo último calculado para Nodo (§6) */
    estado_nodo: EstadoAbonadoNodo | null
    aviso_mora: boolean
    /** del plan: reproducciones a la vez y equipos a la vez (null = Nodo usa pantallas + 2) */
    pantallas: number | null
    equipos_max: number | null
    /** decodificadores y apps activos (sin los revocados), los más nuevos primero */
    equipos: DecodificadorVista[]
}

const iso = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString())

export function vistaDecodificador(f: Record<string, any>): DecodificadorVista {
    return {
        id: Number(f.id),
        equipo_id: String(f.nodo_equipo_id),
        mac: f.mac ?? null,
        serie: f.serie ?? null,
        modo: f.modo ?? null,
        tipo: f.tipo_dispositivo ?? null,
        estado: f.estado_nodo,
        habilitado_en: iso(f.habilitado_en),
        ultima_conexion: iso(f.ultima_conexion),
        revocado_en: iso(f.revocado_en),
    }
}

/** El bloque IPTV de la ficha del servicio, sin la contraseña. 422 `servicio_sin_iptv` si no tiene. */
export async function vistaIptvServicio(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<VistaIptvServicio> {
    const fila = exigirServicioConIptv(await filaIptv(servicioId, cliente), servicioId)
    const plan = (await cliente
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .where('s.id', servicioId)
        .select('p.pantallas', 'p.equipos_max')
        .first()) as { pantallas: number | null; equipos_max: number | null }
    const equipos = (await cliente
        .from('integraciones.equipos_cliente')
        .where({ servicio_id: servicioId, rol: 'decodificador' })
        .whereNot('estado_nodo', 'revocado')
        .orderBy('id', 'desc')
        .select('*')) as Array<Record<string, any>>
    return {
        servicio_id: servicioId,
        usuario: fila.usuario,
        abonado_id: fila.abonado_id,
        origen_contrasena: fila.origen_contrasena,
        vinculado_en: iso(fila.vinculado_en),
        primer_ingreso_en: iso(fila.primer_ingreso_en),
        credenciales_cambiadas_en: iso(fila.credenciales_cambiadas_en)!,
        estado_nodo: fila.estado_nodo,
        aviso_mora: fila.aviso_mora,
        pantallas: plan.pantallas === null ? null : Number(plan.pantallas),
        equipos_max: plan.equipos_max === null ? null : Number(plan.equipos_max),
        equipos: equipos.map(vistaDecodificador),
    }
}

// ---------------------------------------------------------------------------------------------------
// Conciliación desde Nodo (`GET /iptv/abonados`, 0.4.4)
// ---------------------------------------------------------------------------------------------------

/** Elemento de `GET /iptv/abonados`: el cuerpo del `PUT` de §4.1 sin credenciales, más lo de 0.4.4. */
export interface AbonadoConciliacion extends DatosNodo {
    servicio_id: number
    cliente_id: number
    empresa_id: number
    estado: EstadoAbonadoNodo
    aviso_mora: boolean
    version: number
    /** usuario de TV (nunca la contraseña) */
    usuario: string
    /** id en Nodo o null si aún no se dio de alta (o no se ligó) */
    abonado_id: string | null
    plan_sincronizado: boolean
    actualizado_en: string
}

/**
 * Servicios con IPTV de la empresa, en orden de `servicio_id` con cursor (`{ data, nextCursor }`).
 * Con `actualizado_desde`, solo los que cambiaron desde entonces (los retirados en ese lapso vienen
 * con `estado: baja`). Lo que Nodo debe tener se calcula en el momento (estado de §6 y mora), igual que
 * en la cola.
 */
export async function listarAbonadosIptv(
    empresaId: number,
    filtros: { cursor?: string; limit?: number; actualizado_desde?: Date },
): Promise<{ data: AbonadoConciliacion[]; nextCursor: string | null }> {
    const cliente = db.connection()
    const empresas = await empresasQueCompartenNodo(empresaId, cliente)
    const consulta = cliente
        .from(`${TABLA_IPTV} as si`)
        .join('core.servicios as s', 's.id', 'si.servicio_id')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .join('core.clientes as c', 'c.id', 's.cliente_id')
        .leftJoin('core.zonas as z', 'z.id', 'c.zona_id')
        .where('s.empresa_id', empresaId)
        .if(filtros.actualizado_desde !== undefined, (q) =>
            q.where('si.actualizado_en', '>=', filtros.actualizado_desde!),
        )
        .select(
            'si.servicio_id as id',
            's.empresa_id',
            's.cliente_id',
            's.plan_id',
            's.estado',
            'p.tipo_servicio',
            'p.componentes',
            'c.nombre',
            'c.telefono',
            'c.movil',
            'c.email',
            'c.direccion',
            'c.zona_id',
            'z.nombre as zona_nombre',
            'si.usuario',
            'si.abonado_id',
            'si.actualizado_en',
            cliente.raw(
                `(SELECT v.version FROM integraciones.nodo_versiones v WHERE v.tipo = 'servicio' AND v.entidad_id = s.id) AS version`,
            ),
            cliente.raw(
                `(EXISTS (SELECT 1 FROM billing.facturas f WHERE f.servicio_id = s.id AND f.tipo = 'servicio' AND f.estado = 'vencida')
                  AND NOT EXISTS (SELECT 1 FROM billing.promesas pr WHERE pr.servicio_id = s.id AND pr.estado = 'activa')) AS mora`,
            ),
            cliente.raw(
                `EXISTS (SELECT 1 FROM ${TABLA_ENVIOS_NODO} e WHERE e.plan_id = s.plan_id AND e.operacion = 'paquete_guardar' AND e.estado = 'enviado' AND e.empresa_id = ANY(?::bigint[])) AS plan_sincronizado`,
                [empresas],
            ),
        )
    const limite = Math.min(Math.max(filtros.limit ?? 100, 1), 200)
    const r = await paginar<Record<string, any>>(
        consulta,
        { cursor: filtros.cursor, limit: limite },
        {
            columna: 'si.servicio_id',
            direccion: 'asc',
        },
    )
    return {
        nextCursor: r.nextCursor,
        data: r.data.map((f) => {
            const estadoArgos = String(f.estado)
            const iptv = conIptv(f.tipo_servicio, f.componentes)
            const estado: EstadoAbonadoNodo = iptv ? estadoAbonadoNodo(estadoArgos) : 'baja'
            return {
                servicio_id: Number(f.id),
                cliente_id: Number(f.cliente_id),
                empresa_id: Number(f.empresa_id),
                nombre: String(f.nombre),
                contacto: {
                    telefono: f.telefono ?? null,
                    movil: f.movil ?? null,
                    email: f.email ?? null,
                    direccion: f.direccion ?? null,
                },
                zona:
                    f.zona_id === null
                        ? null
                        : { id: Number(f.zona_id), nombre: String(f.zona_nombre ?? '') },
                plan_id: Number(f.plan_id),
                estado,
                aviso_mora: estado === 'activo' && Boolean(f.mora),
                version: f.version === null ? 0 : Number(f.version),
                usuario: String(f.usuario),
                abonado_id: f.abonado_id ?? null,
                plan_sincronizado: Boolean(f.plan_sincronizado),
                actualizado_en: new Date(f.actualizado_en).toISOString(),
            }
        }),
    }
}
