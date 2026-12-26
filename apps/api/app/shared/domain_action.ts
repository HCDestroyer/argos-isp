import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { Actor, ContextoAccion, ViaActuacion } from '#shared/contexto'
import { MASCARA, enmascarar, esCampoSensible } from '#shared/enmascarar'
import { nombreCampo } from '#shared/nombres_campo'
import { insertarEvento } from '#shared/outbox'
import { limpiarErroresEnValor, textoErrorSeguro } from '#shared/error_seguro'
import { confirmarEfectoIdempotencia } from '#shared/idempotencia'
import type { NombreEvento, PayloadEvento } from '#shared/eventos'

/**
 * Clase base de toda acción de dominio.
 *
 * ```ts
 * export default class SuspenderServicio extends DomainAction<{ servicioId: number; motivo: string }, Servicio> {
 *     readonly nombre = 'servicios.suspender'
 *     protected async handle(input, t: Transaccion) {
 *         const antes = await Servicio.findOrFail(input.servicioId, { client: t.trx })
 *         ...
 *         await t.registrarCambios({ tipo: 'servicio', id }, antesPlano, despuesPlano)
 *         await t.emit('servicio.estado_cambiado', { servicio_id: id, de, a, motivo })
 *         return servicio
 *     }
 * }
 * await new SuspenderServicio().execute(input, ctx.contextoAccion())
 * ```
 *
 * - `execute` abre una transacción Lucid (o un savepoint si recibe `{ trx }` de otra acción).
 * - Al terminar bien escribe `audit.acciones` con resultado `ok` en la MISMA transacción, con la
 *   empresa de lo que hizo (`t.fijarEmpresa`) o la empresa activa del contexto (multiempresa).
 * - Antes del COMMIT ejecuta `SET CONSTRAINTS ALL IMMEDIATE` (ver `verificarRestriccionesDiferidas`):
 *   así un asiento descuadrado falla como error normal de la acción y no se pierde en el COMMIT.
 * - Si falla, la transacción se revierte y la auditoría del error se escribe en una transacción
 *   aparte; el error se relanza.
 * - `nombre` es el mismo nombre del permiso del ACL (`servicios.suspender`).
 * - Actuación vinculada (`ctx.via`, Iris 0.7.0 A23): el actor es el usuario de Argos vinculado al
 *   operador de Iris y `audit.acciones.via_token_id` guarda el token Iris. Solo la acción de nivel
 *   superior llamada como `ctx.via.permiso` puede correr con ella; otra lanza un error.
 * - Con `ctx.idempotencia` (petición con `Idempotency-Key`), la acción de nivel superior marca el
 *   efecto en su reserva dentro de la misma transacción (`confirmarEfectoIdempotencia`): 409
 *   `idempotencia_retomada` y reversión total si otra petición retomó la reserva colgada.
 * - `t.alConfirmar(fn)` registra trabajo que solo debe correr si el COMMIT se confirmó (invalidar
 *   cachés de Redis, despertar workers). En acciones anidadas se acumula en la transacción externa
 *   y se descarta si el savepoint o la transacción externa se revierten.
 * - `t.antesDeConfirmar(clave, fn)` registra trabajo que corre **dentro** de la transacción, una vez por
 *   clave, al terminar la acción de nivel superior (antes de su auditoría y del COMMIT). Los
 *   observadores de eventos (`observarEventos`) lo usan para encolar en la misma transacción lo que
 *   piden varios eventos de una acción (p. ej. la llamada a Nodo de un servicio con IPTV).
 */
export abstract class DomainAction<Entrada, Salida> {
    /** Nombre de la acción = nombre del permiso (`modulo.verbo`). */
    abstract readonly nombre: string

    protected abstract handle(input: Entrada, t: Transaccion): Promise<Salida>

    /**
     * Si el resultado exitoso se registra en `audit.acciones`. Por defecto siempre (regla 9).
     * Única excepción admitida: telemetría de alta frecuencia que no es una acción de nadie
     * (Interim-Update de accounting). Los errores se auditan siempre.
     */
    protected auditarExito(_salida: Salida): boolean {
        return true
    }

    /**
     * Campos de primer nivel de la entrada que se auditan como `***` aunque su nombre no parezca
     * sensible (p. ej. `valor` de `clientes.verificar_identidad`: el documento que dictó el
     * cliente). Vale para la fila de éxito y para la de error.
     */
    protected readonly camposEntradaOcultos: readonly string[] = []

    /**
     * Último ajuste de la entrada ya enmascarada antes de auditarla, para ocultar campos anidados
     * (p. ej. `representante.*` salvo `documento_tipo` en `servicios.cambiar_titular`, Iris 0.14.1).
     */
    protected ajustarEntradaAuditada(entrada: unknown): unknown {
        return entrada
    }

    async execute(
        input: Entrada,
        ctx: ContextoAccion,
        opciones: { trx?: TransactionClientContract } = {},
    ): Promise<Salida> {
        // Iris 0.7.0 (A23): la actuación vinculada solo vale para la acción que la ruta declaró;
        // las anidadas (`{ trx }`) heredan el contexto de esa acción
        if (ctx.via && !opciones.trx && ctx.via.permiso !== this.nombre) {
            throw new Error(
                `${this.nombre}: la actuación vinculada de esta petición solo sirve para ${ctx.via.permiso}`,
            )
        }
        const entrada = this.ajustarEntradaAuditada(
            ocultarCampos(enmascarar(input), this.camposEntradaOcultos),
        )
        let t: Transaccion | undefined

        const anidada = Boolean(opciones.trx)
        const simulada = opciones.trx ? simulaciones.has(opciones.trx) : false
        const ejecutar = async (trx: TransactionClientContract) => {
            if (simulada) simulaciones.add(trx)
            t = new Transaccion(trx, ctx)
            transacciones.set(trx, t)
            const salida = await this.handle(input, t)
            // trabajo previo al COMMIT: lo corre la acción de nivel superior (las anidadas lo pasan arriba)
            const externa = anidada ? transacciones.get(opciones.trx!) : undefined
            if (externa) externa.agregarPrevios(t.extraerPrevios())
            else await t.correrPrevios()
            if (this.auditarExito(salida)) {
                // t.ctx: la acción pudo identificar al actor (login)
                await registrarAccion(
                    trx,
                    t.ctx,
                    this.nombre,
                    t.entradaAuditada(entrada),
                    t.entidadActual,
                    null,
                    t.empresaAuditoria,
                )
            }
            // Idempotency-Key: la acción de nivel superior marca su efecto en el mismo COMMIT; si otra
            // petición retomó la reserva, 409 y se revierte todo (`#shared/idempotencia`)
            if (!anidada && !simulada && ctx.idempotencia) {
                await confirmarEfectoIdempotencia(trx, ctx.idempotencia)
            }
            // Las acciones anidadas dejan la verificación a la transacción externa.
            if (!anidada) await verificarRestriccionesDiferidas(trx)
            return salida
        }

        let salida: Salida
        try {
            salida = opciones.trx ? await opciones.trx.transaction(ejecutar) : await db.transaction(ejecutar)
        } catch (error) {
            // en una simulación nada queda escrito, tampoco el error
            if (!simulada) {
                await this.auditarError(
                    this.contextoDeError(ctx, t),
                    entrada,
                    t?.entidadActual,
                    error,
                    t?.empresaAuditoria,
                )
            }
            throw error
        }

        const pendientes = t?.extraerGanchos() ?? []
        if (opciones.trx) {
            // El savepoint se liberó, pero la transacción externa aún puede revertirse.
            const externa = transacciones.get(opciones.trx)
            if (externa) externa.agregarGanchos(pendientes)
            else {
                for (const gancho of pendientes) opciones.trx.after('commit', () => correrGancho(gancho, ctx))
            }
        } else {
            for (const gancho of pendientes) await correrGancho(gancho, ctx)
        }
        return salida
    }

    /**
     * Contexto con el que se audita un error. Por defecto el que recibió `execute`. Una acción que
     * identifica al actor dentro de ella (`t.identificarActor`, p. ej. el directorio de clientes, que
     * resuelve el usuario vinculado de Iris) puede auditar el error con ese actor si ya lo conocía.
     */
    protected contextoDeError(ctx: ContextoAccion, _t: Transaccion | undefined): ContextoAccion {
        return ctx
    }

    private async auditarError(
        ctx: ContextoAccion,
        entrada: unknown,
        entidad: EntidadRef | undefined,
        error: unknown,
        empresaId: number | null = ctx.empresaId ?? null,
    ) {
        try {
            await db.transaction((trx) =>
                registrarAccion(trx, ctx, this.nombre, entrada, entidad, error, empresaId),
            )
        } catch (errorAuditoria) {
            logger.error(
                { err: errorAuditoria, accion: this.nombre, requestId: ctx.requestId },
                'No se pudo auditar el error de la acción',
            )
        }
    }
}

function ocultarCampos(entrada: unknown, campos: readonly string[]): unknown {
    if (campos.length === 0 || typeof entrada !== 'object' || entrada === null || Array.isArray(entrada)) {
        return entrada
    }
    const salida = { ...(entrada as Record<string, unknown>) }
    for (const campo of campos) {
        if (campo in salida && salida[campo] !== null) salida[campo] = MASCARA
    }
    return salida
}

/**
 * Ejecuta ya las restricciones DEFERRABLE pendientes (p. ej. el cuadre de `ledger.asientos`).
 *
 * Importante: knex (y por tanto Lucid) NO rechaza la promesa de `commit()` si el COMMIT falla por
 * una restricción diferida; la transacción se revierte en silencio. Toda transacción que inserte en
 * `ledger.*` fuera de una `DomainAction` debe llamar a esta función justo antes de terminar.
 */
export async function verificarRestriccionesDiferidas(trx: TransactionClientContract): Promise<void> {
    await trx.rawQuery('SET CONSTRAINTS ALL IMMEDIATE')
}

export interface EntidadRef {
    /** tipo en singular y snake_case: `servicio`, `cliente`, `factura` */
    tipo: string
    id: number
}

type Registro = Record<string, unknown>

/** Trabajo posterior al COMMIT (invalidar cachés, avisar a workers). */
export type GanchoConfirmacion = () => Promise<void> | void

/** Trabajo dentro de la transacción, antes del COMMIT (`Transaccion.antesDeConfirmar`). */
export type TrabajoPrevio = (t: Transaccion) => Promise<void> | void

/**
 * Observador de eventos dentro de la transacción: corre al emitir el evento (`t.emit`), en la misma
 * transacción. Debe ser barato: lo normal es anotar qué hacer con `t.antesDeConfirmar`.
 */
export type ObservadorEvento = (
    t: Transaccion,
    evento: NombreEvento,
    payload: Record<string, unknown>,
) => Promise<void> | void

const observadores = new Map<string, Map<string, ObservadorEvento>>()

/**
 * Registra `fn` para esos eventos (idempotente por `nombre`: registrarlo otra vez lo reemplaza). Lo
 * usan los módulos que deben actuar en la misma transacción que el hecho (regla 3) sin que cada acción
 * que emite el evento los conozca. Se registra en un preload (`start/observadores.ts`).
 */
export function observarEventos(nombre: string, eventos: readonly NombreEvento[], fn: ObservadorEvento) {
    for (const evento of eventos) {
        const lista = observadores.get(evento) ?? new Map<string, ObservadorEvento>()
        lista.set(nombre, fn)
        observadores.set(evento, lista)
    }
}

/**
 * Transacciones de una simulación (`simularEnTransaccion`): todo se revierte al terminar, así que
 * las acciones anidadas en ellas tampoco escriben la auditoría de sus errores aparte.
 */
const simulaciones = new WeakSet<TransactionClientContract>()

/**
 * Corre `fn` con una `Transaccion` que **siempre** se revierte: para vistas previas que ejecutan la
 * lógica real de las acciones (con acciones anidadas por `{ trx: t.trx }`) sin dejar nada escrito
 * (ni cambios, ni auditoría, ni eventos, ni ganchos posteriores al COMMIT).
 */
export async function simularEnTransaccion<T>(
    ctx: ContextoAccion,
    fn: (t: Transaccion) => Promise<T>,
): Promise<T> {
    const trx = await db.transaction()
    simulaciones.add(trx)
    try {
        return await fn(new Transaccion(trx, ctx))
    } finally {
        await trx.rollback()
    }
}

/** Transacción Lucid → unidad de trabajo de la acción que la abrió (para acciones anidadas). */
const transacciones = new WeakMap<TransactionClientContract, Transaccion>()

async function correrGancho(gancho: GanchoConfirmacion, ctx: ContextoAccion) {
    try {
        await gancho()
    } catch (error) {
        // El cambio ya está confirmado: un gancho que falla se registra pero no revierte nada.
        logger.error({ err: error, requestId: ctx.requestId }, 'Falló un gancho posterior al COMMIT')
    }
}

/**
 * Campos que no se auditan como cambio. `contactos_registrados` (Iris 0.15.1, A57) es un valor derivado de
 * `telefono`, `movil`, `email` y `campos_sin_confirmar`, que ya dejan su diff; sí va en `campos[]` de
 * `cliente.actualizado`.
 */
const CAMPOS_IGNORADOS = new Set(['created_at', 'updated_at', 'version', 'contactos_registrados'])

/**
 * Unidad de trabajo de una ejecución: transacción, contexto y helpers de auditoría/outbox.
 */
export class Transaccion {
    #entidad?: EntidadRef
    #empresaId?: number | null
    #ganchos: GanchoConfirmacion[] = []
    #previos = new Map<string, TrabajoPrevio>()
    #ctx: ContextoAccion
    #anotaciones?: Record<string, unknown>
    #entradaFija?: Record<string, unknown>

    constructor(
        readonly trx: TransactionClientContract,
        ctx: ContextoAccion,
    ) {
        this.#ctx = ctx
    }

    get ctx(): ContextoAccion {
        return this.#ctx
    }

    /**
     * Fija el actor de la acción cuando se conoce dentro de ella: `auth.login` llega anónima y
     * queda auditada (acción, cambios y eventos posteriores) con el usuario que inició sesión. Solo
     * para acciones que autentican; las demás usan el actor del contexto.
     */
    identificarActor(
        actor: Actor,
        extra: Pick<ContextoAccion, 'via' | 'empresaId' | 'empresasPermitidas'> = {},
    ) {
        this.#ctx = { ...this.#ctx, ...extra, actor }
    }

    /**
     * Vía de una actuación vinculada (Iris 0.7.0, A23): el token Iris por el que llegó la acción
     * que corre como el usuario vinculado (`ctx.actor`). null en todo lo demás.
     */
    get via(): ViaActuacion | null {
        return this.#ctx.via ?? null
    }

    get entidadActual(): EntidadRef | undefined {
        return this.#entidad
    }

    /**
     * Empresa a la que pertenece lo que hizo la acción (la del servicio, la de la factura…); se
     * guarda en `audit.acciones.empresa_id`. Sin llamarla, se usa la empresa activa del contexto.
     */
    fijarEmpresa(empresaId: number | null) {
        this.#empresaId = empresaId
    }

    /** Empresa para la auditoría: la fijada por la acción o la activa del contexto. */
    get empresaAuditoria(): number | null {
        return this.#empresaId !== undefined ? this.#empresaId : (this.#ctx.empresaId ?? null)
    }

    /**
     * Agrega datos al registro de `audit.acciones.entrada` (bajo la clave `auditoria`) de una
     * ejecución exitosa: lo que una lectura de datos personales devolvió (p. ej. qué clientes leyó
     * un token de integración). Nunca datos sensibles: no se enmascaran.
     */
    anotarAuditoria(datos: Record<string, unknown>) {
        this.#anotaciones = { ...this.#anotaciones, ...datos }
    }

    /**
     * Reemplaza por completo la entrada de `audit.acciones` de una ejecución exitosa (las anotaciones
     * de `anotarAuditoria` se siguen sumando bajo `auditoria`). Para acciones cuya entrada no se puede
     * guardar tal cual y cuyo registro se arma con el resultado (`directorio.buscar` guarda el tipo de
     * búsqueda y lo que respondió cada servidor, nunca el texto buscado). No se enmascara: nunca datos
     * sensibles.
     */
    fijarEntradaAuditada(entrada: Record<string, unknown>) {
        this.#entradaFija = entrada
    }

    /** @internal entrada enmascarada + anotaciones de la acción */
    entradaAuditada(entrada: unknown): unknown {
        if (this.#entradaFija !== undefined) entrada = this.#entradaFija
        if (!this.#anotaciones) return entrada
        const base = typeof entrada === 'object' && entrada !== null ? entrada : { entrada }
        return { ...base, auditoria: this.#anotaciones }
    }

    /** Entidad principal afectada; se guarda en `audit.acciones.entidad_tipo/entidad_id`. */
    fijarEntidad(tipo: string, id: number) {
        this.#entidad = { tipo, id }
    }

    /** Inserta el evento en `audit.outbox` dentro de la transacción de la acción. */
    async emit<E extends NombreEvento>(evento: E, payload: PayloadEvento<E>): Promise<void> {
        await insertarEvento(this.trx, evento, payload, this.ctx.requestId)
        const lista = observadores.get(evento)
        if (lista) {
            for (const fn of lista.values()) await fn(this, evento, payload as Record<string, unknown>)
        }
    }

    /**
     * Corre `trabajo` dentro de la transacción al terminar la acción de nivel superior, antes de su
     * auditoría y del COMMIT; una sola vez por `clave` (la primera registrada gana). Si falla, la acción
     * entera se revierte. Lo que registre a su vez también corre.
     */
    antesDeConfirmar(clave: string, trabajo: TrabajoPrevio): void {
        if (!this.#previos.has(clave)) this.#previos.set(clave, trabajo)
    }

    /** @internal */
    extraerPrevios(): Map<string, TrabajoPrevio> {
        const previos = this.#previos
        this.#previos = new Map()
        return previos
    }

    /** @internal trabajo previo de una acción anidada que terminó bien */
    agregarPrevios(previos: Map<string, TrabajoPrevio>): void {
        for (const [clave, trabajo] of previos) this.antesDeConfirmar(clave, trabajo)
    }

    /** @internal corre el trabajo previo pendiente (y el que registre mientras corre) */
    async correrPrevios(): Promise<void> {
        while (this.#previos.size > 0) {
            const [clave, trabajo] = this.#previos.entries().next().value as [string, TrabajoPrevio]
            this.#previos.delete(clave)
            await trabajo(this)
        }
    }

    /**
     * Ejecuta `gancho` solo después de que la transacción más externa confirme el COMMIT.
     * Si la acción (o la que la envuelve) falla, el gancho se descarta. Errores del gancho se
     * registran en el log y no afectan la respuesta.
     */
    alConfirmar(gancho: GanchoConfirmacion): void {
        this.#ganchos.push(gancho)
    }

    /** @internal */
    extraerGanchos(): GanchoConfirmacion[] {
        const ganchos = this.#ganchos
        this.#ganchos = []
        return ganchos
    }

    /** @internal ganchos de una acción anidada que terminó bien */
    agregarGanchos(ganchos: GanchoConfirmacion[]): void {
        this.#ganchos.push(...ganchos)
    }

    /**
     * Escribe en `audit.cambios` un registro por campo que cambió entre `antes` y `despues`.
     * Acepta objetos planos o modelos Lucid (se usa `$attributes`). Los nombres de campo se
     * guardan en snake_case con `nombreCampo` (las claves snake_case quedan igual: `ipv4`,
     * `prefijo_enlace_v6`); los sensibles se enmascaran como `***`. Devuelve los campos escritos.
     */
    async registrarCambios(
        entidad: EntidadRef,
        antes: object | null | undefined,
        despues: object | null | undefined,
    ): Promise<string[]> {
        this.#entidad ??= entidad
        const a = normalizar(antes)
        const d = normalizar(despues)
        const campos = [...new Set([...Object.keys(a), ...Object.keys(d)])]
            .filter((campo) => !CAMPOS_IGNORADOS.has(campo))
            .sort()

        const filas = []
        for (const campo of campos) {
            const valorAntes = a[campo] ?? null
            const valorDespues = d[campo] ?? null
            if (JSON.stringify(valorAntes) === JSON.stringify(valorDespues)) continue
            const sensible = esCampoSensible(campo)
            filas.push({
                entidad_tipo: entidad.tipo,
                entidad_id: entidad.id,
                campo,
                antes: JSON.stringify(
                    sensible && valorAntes !== null ? MASCARA : limpiarErroresEnValor(valorAntes),
                ),
                despues: JSON.stringify(
                    sensible && valorDespues !== null ? MASCARA : limpiarErroresEnValor(valorDespues),
                ),
                actor_tipo: this.ctx.actor.tipo,
                actor_id: this.ctx.actor.id,
                request_id: this.ctx.requestId,
            })
        }

        if (filas.length > 0) {
            await this.trx.insertQuery().table('audit.cambios').multiInsert(filas)
        }
        return filas.map((fila) => fila.campo)
    }
}

function normalizar(entrada: object | null | undefined): Registro {
    if (!entrada) return {}
    const valor = entrada as Registro
    const origen =
        '$attributes' in valor && typeof valor.$attributes === 'object' && valor.$attributes !== null
            ? (valor.$attributes as Registro)
            : valor
    const plano = JSON.parse(JSON.stringify(origen)) as Registro
    const salida: Registro = {}
    for (const [clave, interno] of Object.entries(plano)) {
        salida[nombreCampo(clave)] = interno
    }
    return salida
}

async function registrarAccion(
    trx: TransactionClientContract,
    ctx: ContextoAccion,
    accion: string,
    entrada: unknown,
    entidad: EntidadRef | undefined,
    error: unknown,
    empresaId: number | null,
) {
    await trx
        .insertQuery()
        .table('audit.acciones')
        .insert({
            empresa_id: empresaId,
            actor_tipo: ctx.actor.tipo,
            actor_id: ctx.actor.id,
            canal: ctx.canal,
            accion,
            entidad_tipo: entidad?.tipo ?? null,
            entidad_id: entidad?.id ?? null,
            entrada: JSON.stringify(entrada ?? null),
            resultado: error ? 'error' : 'ok',
            // nunca SQL ni valores de Postgres en la bitácora (`#shared/error_seguro`)
            error: error ? textoErrorSeguro(error) : null,
            request_id: ctx.requestId,
            iris_actor: ctx.iris?.actor ?? null,
            iris_conversacion: ctx.iris?.conversacion ?? null,
            via_token_id: ctx.via?.tokenApiId ?? null,
        })
}
