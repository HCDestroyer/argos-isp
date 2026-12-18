import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto } from '#shared/errores'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { usuarioDelActor } from '#shared/contexto'
import { TABLA_IPTV, calcularAbonado, filaIptv, sincronizarNodoServicio } from '#core/iptv'
import { leerAbonadoNodo, type AbonadoLeidoNodo } from '#integraciones/nodo/cliente'
import { conectorListo, configNodo } from '#integraciones/nodo/configuracion'
import { NodoNoConfigurado } from '#integraciones/nodo/http'
import {
    EJEMPLOS_MAXIMOS,
    TABLA_CONCILIACIONES_NODO,
    detalleError,
    diferenciasAbonado,
    serviciosAConciliar,
    serviciosEliminadosConNodo,
    tieneEnvioPendiente,
    tomarLockConciliacion,
    vistaConciliacion,
    type EjemploConciliacion,
    type FilaConciliacionNodo,
    type VistaConciliacionNodo,
} from '#integraciones/nodo/conciliacion'

export interface EntradaConciliarNodo {
    /** la empresa; por defecto la activa del contexto («Conciliar ahora») */
    empresa_id?: number
    origen?: 'programado' | 'manual'
    /** la llama el cron: sin conector o con otra corrida en curso no corre (null) en vez de fallar */
    programada?: boolean
}

/** Lecturas a Nodo en paralelo por tanda (cada GET tiene su propio tiempo límite de 10 s). */
const LECTURAS_A_LA_VEZ = 8

/** Campos de datos: si alguno difiere se reenvía el `PUT` completo; si no, basta `POST …/estado`. */
const CAMPOS_DATOS = new Set(['plan_id', 'nombre', 'contacto', 'zona'])

type Lectura = { ok: true; abonado: AbonadoLeidoNodo | null } | { ok: false; detalle: string }

async function leer(empresaId: number, servicioId: number): Promise<Lectura> {
    try {
        return { ok: true, abonado: await leerAbonadoNodo(empresaId, servicioId) }
    } catch (error) {
        return { ok: false, detalle: detalleError(error) }
    }
}

/**
 * `nodo.conciliar` (`contratos/nodo-iptv.md` 0.4.5 §8): pone a Nodo al día con Argos en los servicios
 * con IPTV de una empresa. La corre el cron nocturno (`nodo:worker`) y «Conciliar ahora»
 * (`POST /integraciones/nodo/conciliar`).
 *
 * Por servicio (`serviciosAConciliar`):
 * - sin credenciales de TV (servicio con IPTV de antes de N-A2): `sincronizarNodoServicio` de A1 las
 *   genera y encola el alta con ellas (`creados`);
 * - con una llamada pendiente en la cola: no se lee (`en_cola`; la cola lo pone al día);
 * - lee `GET /integracion/abonados/{servicio_id}` y compara con lo que Nodo debe tener
 *   (`calcularAbonado` de A1, la misma cuenta que usa la sincronización). Si difiere, olvida lo último
 *   enviado en `core.servicios_iptv` (los datos si cambió plan, nombre, contacto o zona; si no, el
 *   estado) y llama a `sincronizarNodoServicio`, que encola el `PUT` completo o el `POST …/estado` con
 *   una `version` nueva (`reenviados`);
 * - Nodo responde 404: se encola otra vez el alta con credenciales, salvo que la contraseña la haya
 *   puesto Nodo (vinculado, «Contraseña puesta en Nodo»): se anota y no se reenvía
 *   (`contrasena_en_nodo`). Con `baja` esperada, un 404 es lo correcto;
 * - Nodo no responde o rechaza la lectura: `fallidos` (la próxima corrida lo intenta otra vez).
 *
 * Servicios eliminados que Nodo aún tiene: `solo_en_nodo`, sin tocarlos. Nunca se borra nada en Nodo
 * y los abonados propios de Nodo no entran (§0.2).
 *
 * Una corrida a la vez por empresa (advisory lock): «Conciliar ahora» con otra en curso, 409
 * `conciliacion_en_curso`. Conector apagado: 503 `nodo_no_configurado`. Deja su corrida en
 * `integraciones.nodo_conciliaciones` y solo deja fila en `audit.acciones` si reenvió algo o falló.
 */
export default class ConciliarNodo extends DomainAction<EntradaConciliarNodo, VistaConciliacionNodo | null> {
    readonly nombre = 'nodo.conciliar'

    protected override auditarExito(salida: VistaConciliacionNodo | null): boolean {
        return salida !== null && (salida.reenviados > 0 || salida.fallidos > 0)
    }

    protected async handle(
        input: EntradaConciliarNodo,
        t: Transaccion,
    ): Promise<VistaConciliacionNodo | null> {
        const empresaId = input.empresa_id ?? exigirEmpresaActivaDelContexto(t.ctx)
        t.fijarEmpresa(empresaId)
        if (!conectorListo(await configNodo(empresaId, t.trx))) {
            if (input.programada) return null
            throw new NodoNoConfigurado()
        }
        if (!(await tomarLockConciliacion(t.trx, `empresa:${empresaId}`))) {
            if (input.programada) return null
            throw new Conflicto(
                'Ya hay una conciliación con Nodo en curso para esta empresa',
                'conciliacion_en_curso',
                'Conciliación en curso',
            )
        }

        const iniciada = new Date()
        const cuenta = {
            revisados: 0,
            iguales: 0,
            reenviados: 0,
            creados: 0,
            en_cola: 0,
            contrasena_en_nodo: 0,
            fallidos: 0,
            solo_en_nodo: 0,
        }
        const ejemplos: EjemploConciliacion[] = []
        const anotar = (e: EjemploConciliacion) => {
            if (ejemplos.length < EJEMPLOS_MAXIMOS) ejemplos.push(e)
        }

        // 1. servicios sin credenciales de TV y servicios con algo en la cola: sin leer a Nodo
        const porLeer: number[] = []
        for (const s of await serviciosAConciliar(t.trx, empresaId)) {
            cuenta.revisados++
            if (!s.con_fila) {
                await sincronizarNodoServicio(t, s.id)
                cuenta.creados++
                cuenta.reenviados++
                anotar({ servicio_id: s.id, resultado: 'creado', diferencias: ['no_existe'], detalle: null })
                continue
            }
            if (await tieneEnvioPendiente(t.trx, s.id)) {
                cuenta.en_cola++
                continue
            }
            porLeer.push(s.id)
        }

        // 2. lectura en Nodo por tandas y comparación
        for (let i = 0; i < porLeer.length; i += LECTURAS_A_LA_VEZ) {
            const tanda = porLeer.slice(i, i + LECTURAS_A_LA_VEZ)
            const lecturas = await Promise.all(tanda.map((id) => leer(empresaId, id)))
            for (const [n, servicioId] of tanda.entries()) {
                const lectura = lecturas[n]!
                if (!lectura.ok) {
                    cuenta.fallidos++
                    anotar({
                        servicio_id: servicioId,
                        resultado: 'fallido',
                        diferencias: [],
                        detalle: lectura.detalle,
                    })
                    continue
                }
                const esperado = await calcularAbonado(t.trx, servicioId)
                const fila = await filaIptv(servicioId, t.trx, true)
                if (!esperado || !fila) continue
                const baja = !esperado.con_iptv || esperado.estado === 'baja'
                let diferencias: string[]
                let olvidar: Record<string, unknown>
                if (lectura.abonado === null) {
                    if (baja) {
                        cuenta.iguales++
                        continue
                    }
                    if (fila.origen_contrasena === 'nodo') {
                        cuenta.contrasena_en_nodo++
                        anotar({
                            servicio_id: servicioId,
                            resultado: 'contrasena_en_nodo',
                            diferencias: ['no_existe'],
                            detalle:
                                'La contraseña de TV la puso Nodo: hace falta «Restablecer» para darlo de alta',
                        })
                        continue
                    }
                    diferencias = ['no_existe']
                    // alta otra vez, con credenciales
                    olvidar = { credenciales_enviadas: false }
                } else {
                    diferencias = diferenciasAbonado(esperado, lectura.abonado)
                    if (diferencias.length === 0) {
                        cuenta.iguales++
                        continue
                    }
                    olvidar = diferencias.some((d) => CAMPOS_DATOS.has(d))
                        ? { datos_nodo: null }
                        : { estado_nodo: null }
                }
                // olvida lo último enviado y deja que la sincronización de A1 encole el estado completo
                await t.trx
                    .from(TABLA_IPTV)
                    .where('servicio_id', servicioId)
                    .update({ ...olvidar, updated_at: t.trx.knexRawQuery('now()') })
                await sincronizarNodoServicio(t, servicioId)
                cuenta.reenviados++
                anotar({ servicio_id: servicioId, resultado: 'reenviado', diferencias, detalle: null })
            }
        }

        // 3. eliminados en Argos que Nodo aún tiene: solo se cuentan
        const eliminados = await serviciosEliminadosConNodo(t.trx, empresaId)
        for (let i = 0; i < eliminados.length; i += LECTURAS_A_LA_VEZ) {
            const tanda = eliminados.slice(i, i + LECTURAS_A_LA_VEZ)
            const lecturas = await Promise.all(tanda.map((id) => leer(empresaId, id)))
            for (const [n, servicioId] of tanda.entries()) {
                const lectura = lecturas[n]!
                if (!lectura.ok) {
                    cuenta.fallidos++
                    anotar({
                        servicio_id: servicioId,
                        resultado: 'fallido',
                        diferencias: [],
                        detalle: lectura.detalle,
                    })
                } else if (lectura.abonado !== null) {
                    cuenta.solo_en_nodo++
                    anotar({
                        servicio_id: servicioId,
                        resultado: 'solo_en_nodo',
                        diferencias: [],
                        detalle: 'Eliminado en Argos; Nodo aún lo tiene (no se toca)',
                    })
                }
            }
        }

        const [fila] = (await t.trx
            .insertQuery()
            .table(TABLA_CONCILIACIONES_NODO)
            .insert({
                empresa_id: empresaId,
                origen: input.origen ?? (input.programada ? 'programado' : 'manual'),
                estado: cuenta.fallidos > 0 ? 'con_fallos' : 'completa',
                ...cuenta,
                ejemplos: JSON.stringify(ejemplos),
                usuario_id: usuarioDelActor(t.ctx.actor),
                request_id: t.ctx.requestId,
                iniciada_en: iniciada,
                terminada_en: new Date(),
            })
            .returning('*')) as FilaConciliacionNodo[]
        t.fijarEntidad('conciliacion_nodo', Number(fila!.id))
        return vistaConciliacion(fila!)
    }
}
