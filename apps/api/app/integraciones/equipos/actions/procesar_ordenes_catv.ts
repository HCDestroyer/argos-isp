import { DETALLE_EMPRESA_DEMO, servicioEsDemo } from '#shared/empresa_demo'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import * as smartolt from '#integraciones/equipos/smartolt'
import * as genieacs from '#integraciones/equipos/genieacs'
import { ErrorEquipos } from '#integraciones/equipos/http'
import type { ConfigSmartOlt } from '#integraciones/equipos/configuracion'
import { leerInstancia } from '#integraciones/equipos/smartolt_instancias'
import { acsDeEmpresa } from '#integraciones/equipos/acs'
import {
    TABLA_CORTES_MANUALES,
    corteAbierto,
    servicioParaCorte,
    type CausaCorteManual,
    type FilaCorteManual,
} from '#integraciones/equipos/cortes_manuales'
import {
    CONFIRMAR_CADA_S,
    CONFIRMAR_HASTA_MIN,
    ESPERAS_CATV_S,
    MAX_INTENTOS_CATV,
    TABLA_CATV_ORDENES,
    TABLA_MODELOS_CATV,
    accionDeseadaDeServicio,
    accionRespaldo,
    resolverViaCatv,
    type EstadoCatv,
    type FilaModeloCatv,
    type FilaOrdenCatv,
} from '#integraciones/equipos/catv'
import SolicitarCorteManual from '#integraciones/equipos/actions/solicitar_corte_manual'
import CancelarCorteManual from '#integraciones/equipos/actions/cancelar_corte_manual'
import { encolarEquipos } from '#integraciones/equipos/cola'

export interface EntradaProcesarOrdenesCatv {
    /** órdenes a llevar adelante (las que ya no estén abiertas o vencidas se omiten) */
    orden_ids: number[]
}

export interface SalidaProcesarOrdenesCatv {
    procesadas: number
    aplicadas: number
    en_curso: number
    reintentos: number
    fallidas: number
    derivadas: number
}

type Resultado =
    | { tipo: 'aplicado'; tarea?: FilaOrdenCatv['tarea_smartolt'] }
    | { tipo: 'en_curso'; tarea: NonNullable<FilaOrdenCatv['tarea_smartolt']> }
    | { tipo: 'seguir' }
    | { tipo: 'esperar'; segundos: number; error: string }
    | { tipo: 'reintentar'; error: string }
    | { tipo: 'no_soportado'; error: string }
    | { tipo: 'fallido'; error: string }
    | { tipo: 'derivar'; causa: CausaCorteManual; error: string }

const ACCION_SMARTOLT = { cortar: 'disable_catv', reconectar: 'enable_catv' } as const
const ESTADO_DESEADO: Record<FilaOrdenCatv['accion'], EstadoCatv> = {
    cortar: 'deshabilitado',
    reconectar: 'habilitado',
}

const NO_SOPORTADO = /not supported/i
const SIN_ONU = /no onu was found|onu not found|not found|subscription expired|no onu type/i
const EN_COLA = /queued|being processed/i
const METODO_OCUPADO = /already in progress/i

/** Un error de SmartOLT o del ACS como resultado de la orden. */
function resultadoDeError(error: unknown): Resultado {
    if (error instanceof smartolt.ErrorSmartOlt) {
        if (error.status === 429) {
            return { tipo: 'esperar', segundos: error.retryAfter ?? 60, error: error.message }
        }
        if (error.status === 409 && error.codigo === 'onu_busy') {
            return { tipo: 'en_curso', tarea: 'sincrona' }
        }
        if (NO_SOPORTADO.test(error.message)) return { tipo: 'no_soportado', error: error.message }
        if (METODO_OCUPADO.test(error.message)) return { tipo: 'esperar', segundos: 30, error: error.message }
        if (error.status === 400 && SIN_ONU.test(error.message)) {
            return { tipo: 'fallido', error: error.message }
        }
        if (error.status === 401 || error.status === 403) return { tipo: 'fallido', error: error.message }
        return { tipo: 'reintentar', error: error.message }
    }
    if (error instanceof ErrorEquipos) return { tipo: 'reintentar', error: error.message }
    throw error
}

/**
 * `catv.procesar_ordenes` (lotes T3b y T3c, `contratos/tipos-servicio.md` §5.2 y §5 bis): lleva adelante
 * las órdenes de CATV vencidas. La llama el worker de la cola `equipos` (`procesarCatv`, con lock), una vez
 * por instancia de SmartOLT y una vez por orden del ACS. Las filas se toman con `FOR UPDATE SKIP LOCKED`:
 * dos workers nunca mandan la misma orden.
 *
 * - **SmartOLT, enviar**: una orden suelta va por `disable_catv` / `enable_catv` en el acto; dos o más de la
 *   misma instancia y acción van en `bulk_*_catv` con `async=1` (lotes de 1 000) para no gastar las 1 000
 *   llamadas por hora. `queued`, `409 onu_busy` o el lote: `en_curso` hasta confirmarse.
 * - **SmartOLT, confirmar**: `check_bulk_task_status` de las `en_curso` de la instancia; si la última tarea
 *   no es la del CATV, `get_onus_catv_statuses`.
 * - **ACS**: `setParameterValues` con la ruta y el valor del modelo; se confirma leyendo el parámetro.
 * - 429: espera lo que pide SmartOLT sin contar el intento. «CATV not supported»: `no_soportado`, orden
 *   `derivada` y la siguiente vía (el ACS si el modelo tiene ruta) o el respaldo a Iris. Agotados los
 *   intentos (o un rechazo definitivo): `fallido`, `catv.fallido` y respaldo `smartolt_fallo` /
 *   `acs_fallo`.
 * - Cada llamada queda en `audit.red`; cada cambio de orden en `audit.cambios` (`catv_orden`).
 */
export default class ProcesarOrdenesCatv extends DomainAction<
    EntradaProcesarOrdenesCatv,
    SalidaProcesarOrdenesCatv
> {
    readonly nombre = 'catv.procesar_ordenes'

    protected async handle(
        input: EntradaProcesarOrdenesCatv,
        t: Transaccion,
    ): Promise<SalidaProcesarOrdenesCatv> {
        const salida: SalidaProcesarOrdenesCatv = {
            procesadas: 0,
            aplicadas: 0,
            en_curso: 0,
            reintentos: 0,
            fallidas: 0,
            derivadas: 0,
        }
        if (input.orden_ids.length === 0) return salida
        const ahora = new Date()
        const filas = (await t.trx
            .from(TABLA_CATV_ORDENES)
            .whereIn('id', input.orden_ids)
            .whereIn('estado', ['pendiente', 'en_curso'])
            .where('proximo_intento_en', '<=', ahora)
            .orderBy('id')
            .forUpdate()
            .skipLocked()) as FilaOrdenCatv[]
        if (filas.length === 0) return salida
        // por servicio, en orden: una orden espera a la anterior abierta (p. ej. reconectar tras un corte en curso)
        const anteriores = (await t.trx
            .from(TABLA_CATV_ORDENES)
            .whereIn(
                'servicio_id',
                filas.map((f) => f.servicio_id),
            )
            .whereIn('estado', ['pendiente', 'en_curso'])
            .select('id', 'servicio_id')) as Array<{ id: number; servicio_id: number }>
        const enOrden = filas.filter(
            (f) =>
                !anteriores.some(
                    (a) => Number(a.servicio_id) === Number(f.servicio_id) && Number(a.id) < Number(f.id),
                ),
        )
        // empresa de demostración (`#shared/empresa_demo`): ni SmartOLT ni el ACS; la orden se cancela
        // con el motivo, sin `catv.fallido` ni respaldo
        const listas: FilaOrdenCatv[] = []
        for (const f of enOrden) {
            if (!(await servicioEsDemo(f.servicio_id, t.trx))) {
                listas.push(f)
                continue
            }
            await this.actualizar(t, f, { estado: 'cancelada', error: DETALLE_EMPRESA_DEMO })
            salida.procesadas++
        }
        const empresas = new Set(listas.map((f) => Number(f.empresa_id)))
        if (empresas.size === 1) t.fijarEmpresa([...empresas][0]!)
        if (listas.length === 1) t.fijarEntidad('catv_orden', Number(listas[0]!.id))

        const resultados = new Map<number, Resultado>()
        const smartoltPorInstancia = new Map<number, FilaOrdenCatv[]>()
        for (const f of listas) {
            if (f.via === 'acs') {
                resultados.set(Number(f.id), await this.aplicarAcs(t, f))
                continue
            }
            if (f.smartolt_instancia_id === null) {
                resultados.set(Number(f.id), {
                    tipo: 'derivar',
                    causa: 'instancia_no_operativa',
                    error: 'La instancia de SmartOLT ya no existe',
                })
                continue
            }
            const lista = smartoltPorInstancia.get(Number(f.smartolt_instancia_id)) ?? []
            lista.push(f)
            smartoltPorInstancia.set(Number(f.smartolt_instancia_id), lista)
        }
        for (const [instanciaId, lista] of smartoltPorInstancia) {
            for (const [id, r] of await this.smartolt(t, instanciaId, lista)) resultados.set(id, r)
        }

        for (const f of listas) {
            const r = resultados.get(Number(f.id))
            if (!r) continue
            salida.procesadas++
            const final = await this.aplicarResultado(t, f, r)
            if (final === 'aplicado') salida.aplicadas++
            else if (final === 'en_curso') salida.en_curso++
            else if (final === 'pendiente') salida.reintentos++
            else if (final === 'fallido') salida.fallidas++
            else if (final === 'derivada') salida.derivadas++
        }
        return salida
    }

    // ── SmartOLT ──────────────────────────────────────────────────────────────────────────────

    private async smartolt(
        t: Transaccion,
        instanciaId: number,
        filas: FilaOrdenCatv[],
    ): Promise<Map<number, Resultado>> {
        const r = new Map<number, Resultado>()
        const inst = await leerInstancia(instanciaId, t.trx)
        if (!inst?.operativa || !inst.config) {
            for (const f of filas) {
                r.set(Number(f.id), {
                    tipo: 'derivar',
                    causa: 'instancia_no_operativa',
                    error: `La instancia «${inst?.nombre ?? instanciaId}» de SmartOLT está apagada o sin probar`,
                })
            }
            return r
        }
        const config = inst.config
        const enCurso = filas.filter((f) => f.estado === 'en_curso')
        if (enCurso.length > 0) {
            for (const [id, x] of await this.confirmarSmartolt(config, enCurso)) r.set(id, x)
        }
        for (const accion of ['cortar', 'reconectar'] as const) {
            const pendientes = filas.filter((f) => f.estado === 'pendiente' && f.accion === accion)
            if (pendientes.length === 1) {
                const f = pendientes[0]!
                try {
                    const x = await smartolt.cambiarCatv(
                        config,
                        f.onu_external_id!,
                        accion,
                        Number(f.servicio_id),
                    )
                    r.set(
                        Number(f.id),
                        x.encolada
                            ? { tipo: 'en_curso', tarea: 'async' }
                            : { tipo: 'aplicado', tarea: 'sincrona' },
                    )
                } catch (error) {
                    r.set(Number(f.id), resultadoDeError(error))
                }
            } else if (pendientes.length > 1) {
                for (let i = 0; i < pendientes.length; i += smartolt.LOTE_CATV) {
                    const lote = pendientes.slice(i, i + smartolt.LOTE_CATV)
                    try {
                        const respuestas = await smartolt.cambiarCatvLote(
                            config,
                            lote.map((f) => f.onu_external_id!),
                            accion,
                        )
                        for (const f of lote) {
                            r.set(Number(f.id), this.resultadoDeLote(respuestas.get(f.onu_external_id!)))
                        }
                    } catch (error) {
                        const x = resultadoDeError(error)
                        for (const f of lote) r.set(Number(f.id), x)
                    }
                }
            }
        }
        return r
    }

    private resultadoDeLote(texto: string | undefined): Resultado {
        if (texto === undefined) return { tipo: 'reintentar', error: 'SmartOLT no respondió por esta ONU' }
        if (NO_SOPORTADO.test(texto)) return { tipo: 'no_soportado', error: `SmartOLT: ${texto}` }
        if (EN_COLA.test(texto)) return { tipo: 'en_curso', tarea: 'lote' }
        if (SIN_ONU.test(texto)) return { tipo: 'fallido', error: `SmartOLT: ${texto}` }
        if (/catv (disabled|enabled)/i.test(texto)) return { tipo: 'aplicado', tarea: 'lote' }
        return { tipo: 'reintentar', error: `SmartOLT: ${texto}` }
    }

    private async confirmarSmartolt(
        config: ConfigSmartOlt,
        filas: FilaOrdenCatv[],
    ): Promise<Map<number, Resultado>> {
        const r = new Map<number, Resultado>()
        let tareas: Map<string, smartolt.TareaLoteOnu>
        try {
            tareas = await smartolt.estadoTareasLote(
                config,
                filas.map((f) => f.onu_external_id!),
            )
        } catch (error) {
            const x = resultadoDeError(error)
            for (const f of filas) r.set(Number(f.id), x.tipo === 'en_curso' ? { tipo: 'seguir' } : x)
            return r
        }
        const sinTarea: FilaOrdenCatv[] = []
        for (const f of filas) {
            const tarea = tareas.get(f.onu_external_id!)
            const propia =
                tarea && (tarea.action === ACCION_SMARTOLT[f.accion] || tarea.action === 'catv_sync')
            if (!tarea || !propia) {
                sinTarea.push(f)
                continue
            }
            if (tarea.status === 'succeeded') r.set(Number(f.id), { tipo: 'aplicado' })
            else if (tarea.status === 'failed') {
                const texto = tarea.error_message ?? 'SmartOLT no pudo hacerlo'
                r.set(
                    Number(f.id),
                    NO_SOPORTADO.test(texto)
                        ? { tipo: 'no_soportado', error: `SmartOLT: ${texto}` }
                        : { tipo: 'reintentar', error: `SmartOLT: ${texto}` },
                )
            } else r.set(Number(f.id), { tipo: 'seguir' })
        }
        if (sinTarea.length > 0) {
            // la última tarea de la ONU no es la del CATV (o no hay): se lee el estado del CATV
            try {
                const estados = await smartolt.estadosCatv(config)
                for (const f of sinTarea) {
                    const estado = estados.get(f.onu_external_id!) ?? ''
                    const quiere = f.accion === 'cortar' ? /^disabled$/i : /^enabled$/i
                    if (quiere.test(estado)) r.set(Number(f.id), { tipo: 'aplicado' })
                    else if (NO_SOPORTADO.test(estado)) {
                        r.set(Number(f.id), { tipo: 'no_soportado', error: `SmartOLT: ${estado}` })
                    } else {
                        r.set(Number(f.id), {
                            tipo: 'reintentar',
                            error: estado
                                ? `SmartOLT dice CATV ${estado}`
                                : 'SmartOLT no tiene la tarea ni el estado del CATV de esta ONU',
                        })
                    }
                }
            } catch (error) {
                const x = resultadoDeError(error)
                for (const f of sinTarea) r.set(Number(f.id), x.tipo === 'en_curso' ? { tipo: 'seguir' } : x)
            }
        }
        return r
    }

    // ── ACS (TR-069) ──────────────────────────────────────────────────────────────────────────

    private async aplicarAcs(t: Transaccion, f: FilaOrdenCatv): Promise<Resultado> {
        const acs = await acsDeEmpresa(Number(f.empresa_id), t.trx)
        if (!acs.operativo || !acs.genieacs) {
            return {
                tipo: 'derivar',
                causa: 'instancia_no_operativa',
                error: 'El ACS de la empresa está apagado o sin probar',
            }
        }
        const modelo = (
            f.acs_modelo_id === null
                ? null
                : await t.trx.from(TABLA_MODELOS_CATV).where('id', f.acs_modelo_id).first()
        ) as FilaModeloCatv | null
        if (!modelo) {
            return {
                tipo: 'derivar',
                causa: 'acs_sin_parametro',
                error: 'El modelo de la ONU ya no tiene la ruta TR-069 del CATV',
            }
        }
        const valor = f.accion === 'cortar' ? modelo.valor_apagado : modelo.valor_encendido
        const servicioId = Number(f.servicio_id)
        try {
            const r = await genieacs.tarea(
                acs.genieacs,
                f.acs_device_id!,
                genieacs.setParametroTipado(modelo.ruta, valor, modelo.tipo_valor),
                servicioId,
            )
            if (r === 'rechazada') {
                return {
                    tipo: 'fallido',
                    error: `El equipo rechazó ${modelo.ruta} = ${valor} (falla de TR-069)`,
                }
            }
            if (r === 'sin_respuesta') {
                return { tipo: 'reintentar', error: 'El equipo no abrió sesión con el ACS a tiempo' }
            }
            const lectura = await genieacs.leerParametro(
                acs.genieacs,
                f.acs_device_id!,
                modelo.ruta,
                servicioId,
            )
            if (!lectura) return { tipo: 'fallido', error: 'El ACS ya no tiene el equipo' }
            if (genieacs.mismoValorTr069(lectura.valor, valor)) return { tipo: 'aplicado' }
            return {
                tipo: 'reintentar',
                error: `El ACS lee ${modelo.ruta} = ${lectura.valor ?? '(vacío)'}, se esperaba ${valor}`,
            }
        } catch (error) {
            if (error instanceof ErrorEquipos && error.status === 404) {
                return { tipo: 'fallido', error: 'El ACS ya no tiene el equipo' }
            }
            return resultadoDeError(error)
        }
    }

    // ── Resultado de cada orden ───────────────────────────────────────────────────────────────

    private async actualizar(
        t: Transaccion,
        f: FilaOrdenCatv,
        cambios: Record<string, unknown>,
        auditar = true,
    ) {
        await t.trx
            .from(TABLA_CATV_ORDENES)
            .where('id', f.id)
            .update({ ...cambios, updated_at: new Date(), version: Number(f.version) + 1 })
        if (auditar) {
            const antes: Record<string, unknown> = {}
            for (const k of Object.keys(cambios)) {
                antes[k] = (f as unknown as Record<string, unknown>)[k] ?? null
            }
            await t.registrarCambios({ tipo: 'catv_orden', id: Number(f.id) }, antes, cambios)
        }
    }

    private async aplicarResultado(
        t: Transaccion,
        f: FilaOrdenCatv,
        r: Resultado,
    ): Promise<FilaOrdenCatv['estado']> {
        const ahora = new Date()
        const en = (s: number) => new Date(ahora.getTime() + s * 1000)
        switch (r.tipo) {
            case 'aplicado': {
                await this.actualizar(t, f, {
                    estado: 'aplicado',
                    aplicado_en: ahora,
                    error: null,
                    ...(r.tarea ? { tarea_smartolt: r.tarea } : {}),
                    ...(f.enviado_en ? {} : { enviado_en: ahora }),
                })
                await this.fijarCatv(t, f, ESTADO_DESEADO[f.accion])
                await this.cancelarRespaldoAbierto(t, f)
                return 'aplicado'
            }
            case 'en_curso':
                await this.actualizar(t, f, {
                    estado: 'en_curso',
                    enviado_en: ahora,
                    tarea_smartolt: r.tarea,
                    proximo_intento_en: en(CONFIRMAR_CADA_S),
                })
                return 'en_curso'
            case 'seguir': {
                const desde = f.enviado_en ? new Date(f.enviado_en).getTime() : ahora.getTime()
                if (ahora.getTime() - desde > CONFIRMAR_HASTA_MIN * 60_000) {
                    return this.aplicarResultado(t, f, {
                        tipo: 'reintentar',
                        error: `SmartOLT no confirmó en ${CONFIRMAR_HASTA_MIN} min`,
                    })
                }
                await this.actualizar(t, f, { proximo_intento_en: en(CONFIRMAR_CADA_S) }, false)
                return f.estado
            }
            case 'esperar':
                // 429 o el mismo método ya en curso en la cuenta: sin contar el intento
                await this.actualizar(
                    t,
                    f,
                    { proximo_intento_en: en(Math.max(1, r.segundos)), error: r.error },
                    false,
                )
                return f.estado
            case 'reintentar': {
                const intentos = Number(f.intentos) + 1
                if (intentos >= MAX_INTENTOS_CATV) {
                    return this.fallar(t, { ...f, intentos: intentos - 1 }, `${r.error} (intentos agotados)`)
                }
                await this.actualizar(t, f, {
                    estado: 'pendiente',
                    intentos,
                    error: r.error,
                    proximo_intento_en: en(
                        ESPERAS_CATV_S[Math.min(intentos - 1, ESPERAS_CATV_S.length - 1)]!,
                    ),
                })
                return 'pendiente'
            }
            case 'fallido':
                return this.fallar(t, f, r.error)
            case 'no_soportado': {
                await this.fijarCatv(t, f, 'no_soportado')
                await this.actualizar(t, f, {
                    estado: 'derivada',
                    error: r.error,
                    intentos: Number(f.intentos) + 1,
                })
                await t.emit('catv.fallido', this.payloadFallo(f, r.error))
                await this.derivar(t, f, 'catv_no_soportado')
                return 'derivada'
            }
            case 'derivar':
                await this.actualizar(t, f, { estado: 'derivada', error: r.error })
                await this.derivar(t, f, r.causa)
                return 'derivada'
        }
    }

    private payloadFallo(f: FilaOrdenCatv, error: string) {
        return {
            servicio_id: Number(f.servicio_id),
            empresa_id: Number(f.empresa_id),
            orden_id: Number(f.id),
            accion: f.accion,
            via: f.via,
            error,
        }
    }

    private async fallar(t: Transaccion, f: FilaOrdenCatv, error: string): Promise<'fallido'> {
        await this.actualizar(t, f, { estado: 'fallido', error, intentos: Number(f.intentos) + 1 })
        await t.emit('catv.fallido', this.payloadFallo(f, error))
        await this.pedirRespaldo(t, f, f.via === 'acs' ? 'acs_fallo' : 'smartolt_fallo')
        return 'fallido'
    }

    /**
     * La orden no se puede hacer por su vía: la siguiente según §5 bis (el ACS si el modelo tiene ruta)
     * con una orden nueva, o el respaldo a Iris.
     */
    private async derivar(t: Transaccion, f: FilaOrdenCatv, causa: CausaCorteManual) {
        const servicio = await servicioParaCorte(t.trx, Number(f.servicio_id))
        if (!servicio || accionDeseadaDeServicio(servicio) !== f.accion) return
        const via = await resolverViaCatv(servicio, t.trx)
        if (via.via !== 'respaldo' && via.via !== f.via) {
            const [nueva] = (await t.trx
                .table(TABLA_CATV_ORDENES)
                .insert({
                    empresa_id: f.empresa_id,
                    servicio_id: f.servicio_id,
                    via: via.via,
                    smartolt_instancia_id: via.via === 'smartolt' ? via.instanciaId : null,
                    onu_external_id: via.via === 'smartolt' ? via.externo : null,
                    acs_device_id: via.via === 'acs' ? via.dispositivo : null,
                    acs_modelo_id: via.via === 'acs' ? via.modelo.id : null,
                    accion: f.accion,
                    origen: 'cambio_via',
                    request_id: t.ctx.requestId,
                })
                .returning('id')) as Array<{ id: number }>
            await t.registrarCambios({ tipo: 'catv_orden', id: Number(nueva!.id) }, null, {
                servicio_id: Number(f.servicio_id),
                via: via.via,
                accion: f.accion,
                estado: 'pendiente',
                derivada_de: Number(f.id),
            })
            t.alConfirmar(() => encolarEquipos('catv', 0))
            return
        }
        await this.pedirRespaldo(t, f, via.via === 'respaldo' ? via.causa : causa, servicio)
    }

    private async pedirRespaldo(
        t: Transaccion,
        f: FilaOrdenCatv,
        causa: CausaCorteManual,
        servicio?: { estado: string; cable: boolean } | null,
    ) {
        if (servicio === undefined) servicio = await servicioParaCorte(t.trx, Number(f.servicio_id))
        // el servicio cambió de estado mientras tanto: la orden contraria ya lo atiende
        if (!servicio || accionDeseadaDeServicio(servicio) !== f.accion) return
        const r = await new SolicitarCorteManual().execute(
            {
                servicio_id: Number(f.servicio_id),
                accion: accionRespaldo(f.accion),
                causa,
                catv_orden_id: Number(f.id),
                // Iris 0.15.1 §13.4: el servicio perdió el cable con `cambiar-tipo` y su CATV se apaga igual
                cable_quitado: !servicio.cable,
            },
            t.ctx,
            { trx: t.trx },
        )
        if (r.solicitud_id !== null) {
            await t.trx.from(TABLA_CATV_ORDENES).where('id', f.id).update({ corte_manual_id: r.solicitud_id })
        }
    }

    /** Hecho a distancia: una solicitud a Iris abierta de la misma acción ya no hace falta. */
    private async cancelarRespaldoAbierto(t: Transaccion, f: FilaOrdenCatv) {
        const abiertas = (await t.trx
            .from(TABLA_CORTES_MANUALES)
            .where('servicio_id', f.servicio_id)
            .where('accion', accionRespaldo(f.accion))
            .whereIn('estado', ['solicitada', 'en_curso', 'sin_iris'])
            .whereNull('cancelada_en')) as FilaCorteManual[]
        for (const a of abiertas.filter((x) => corteAbierto(x))) {
            await new CancelarCorteManual().execute(
                { solicitud_id: Number(a.id), motivo: 'hecho_remoto' },
                t.ctx,
                { trx: t.trx },
            )
        }
    }

    /** Lo confirmado del CATV en el equipo del servicio; emite `catv.estado_cambiado` si cambió. */
    private async fijarCatv(t: Transaccion, f: FilaOrdenCatv, a: EstadoCatv) {
        const fila = (await t.trx
            .from('integraciones.equipos_servicio')
            .where('servicio_id', f.servicio_id)
            .select('catv_estado')
            .forUpdate()
            .first()) as { catv_estado: EstadoCatv | null } | null
        if (!fila) return
        const de = fila.catv_estado ?? null
        await t.trx
            .from('integraciones.equipos_servicio')
            .where('servicio_id', f.servicio_id)
            .update({ catv_estado: a, catv_estado_en: new Date() })
        if (de === a) return
        await t.registrarCambios(
            { tipo: 'equipo_servicio', id: Number(f.servicio_id) },
            { catv_estado: de },
            { catv_estado: a },
        )
        const servicio = await servicioParaCorte(t.trx, Number(f.servicio_id))
        await t.emit('catv.estado_cambiado', {
            servicio_id: Number(f.servicio_id),
            empresa_id: Number(f.empresa_id),
            cliente_id: servicio?.cliente_id ?? null,
            de,
            a,
            orden_id: Number(f.id),
            via: f.via,
        })
    }
}
