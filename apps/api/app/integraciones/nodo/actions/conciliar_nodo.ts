import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { calcularAbonado, filaIptv, olvidarUltimoEnvioNodo, sincronizarNodoServicio } from '#core/iptv'
import {
    EJEMPLOS_MAXIMOS,
    TABLA_CONCILIACIONES_NODO,
    diferenciasAbonado,
    tieneEnvioPendiente,
    type EjemploConciliacion,
    type FilaConciliacionNodo,
    type LecturaNodo,
} from '#integraciones/nodo/conciliacion'

export interface EntradaConciliarNodo {
    conciliacion_id: number
    empresa_id: number
    /** servicios del lote, en orden */
    servicios: number[]
    /** lo leído en Nodo antes de abrir la transacción (los que no están no se leyeron: en cola o sin fila) */
    lecturas: LecturaNodo[]
    /** servicios eliminados en Argos leídos en Nodo («solo en Nodo») */
    eliminados: LecturaNodo[]
}

export interface ResultadoLoteConciliacion {
    conciliacion_id: number
    revisados: number
    iguales: number
    reenviados: number
    creados: number
    en_cola: number
    contrasena_en_nodo: number
    fallidos: number
    solo_en_nodo: number
}

/** Campos de datos: si alguno difiere se reenvía el `PUT` completo; si no, basta `POST …/estado`. */
const CAMPOS_DATOS = new Set(['plan_id', 'nombre', 'contacto', 'zona'])

/**
 * `nodo.conciliar` (`contratos/nodo-iptv.md` 0.4.5 §8): aplica **un lote** de una corrida de
 * conciliación en una transacción corta. Las lecturas a Nodo ya vienen hechas (fuera de toda
 * transacción, `conciliarEmpresaNodo` en `conciliacion.ts`); aquí no se llama a Nodo.
 *
 * Por servicio del lote:
 * - sin credenciales de TV (servicio con IPTV de antes de N-A2): `sincronizarNodoServicio` de A1 las
 *   genera y encola el alta con ellas (`creados`);
 * - con una llamada pendiente en la cola, o sin lectura: `en_cola` (la cola lo pone al día);
 * - compara lo leído con lo que Nodo debe tener (`calcularAbonado` de A1). Si difiere,
 *   `olvidarUltimoEnvioNodo` (A1) y `sincronizarNodoServicio` encolan el `PUT` completo o el
 *   `POST …/estado` con `version` nueva (`reenviados`);
 * - Nodo respondió 404: alta otra vez con credenciales, salvo contraseña puesta en Nodo
 *   (`contrasena_en_nodo`, sin reenviar). Con `baja` esperada, un 404 es lo correcto;
 * - lectura fallida: `fallidos`.
 * Eliminados que Nodo aún tiene: `solo_en_nodo`, sin tocarlos. Nunca se borra nada en Nodo.
 *
 * Suma los contadores y los ejemplos a la corrida en la misma transacción. Solo deja fila en
 * `audit.acciones` si el lote reenvió algo o falló; la entrada auditada no lleva lo leído en Nodo.
 */
export default class ConciliarNodo extends DomainAction<EntradaConciliarNodo, ResultadoLoteConciliacion> {
    readonly nombre = 'nodo.conciliar'

    protected override auditarExito(salida: ResultadoLoteConciliacion): boolean {
        return salida.reenviados > 0 || salida.fallidos > 0
    }

    protected override ajustarEntradaAuditada(entrada: unknown): unknown {
        const e = entrada as EntradaConciliarNodo
        return {
            conciliacion_id: e.conciliacion_id,
            empresa_id: e.empresa_id,
            servicios: e.servicios.length,
            lecturas: e.lecturas.length,
            eliminados: e.eliminados.length,
        }
    }

    protected async handle(input: EntradaConciliarNodo, t: Transaccion): Promise<ResultadoLoteConciliacion> {
        const empresaId = input.empresa_id
        t.fijarEmpresa(empresaId)
        const corrida = (await t.trx
            .from(TABLA_CONCILIACIONES_NODO)
            .where({ id: input.conciliacion_id, empresa_id: empresaId })
            .forUpdate()
            .first()) as FilaConciliacionNodo | null
        if (!corrida) throw new NoEncontrado(`La conciliación ${input.conciliacion_id} no existe`)
        t.fijarEntidad('conciliacion_nodo', Number(corrida.id))

        const cuenta: ResultadoLoteConciliacion = {
            conciliacion_id: Number(corrida.id),
            revisados: 0,
            iguales: 0,
            reenviados: 0,
            creados: 0,
            en_cola: 0,
            contrasena_en_nodo: 0,
            fallidos: 0,
            solo_en_nodo: 0,
        }
        const previos =
            typeof corrida.ejemplos === 'string'
                ? (JSON.parse(corrida.ejemplos) as EjemploConciliacion[])
                : (corrida.ejemplos ?? [])
        const ejemplos: EjemploConciliacion[] = [...previos]
        const anotar = (e: EjemploConciliacion) => {
            if (ejemplos.length < EJEMPLOS_MAXIMOS) ejemplos.push(e)
        }
        const lecturas = new Map(input.lecturas.map((l) => [l.servicio_id, l]))

        for (const servicioId of input.servicios) {
            cuenta.revisados++
            const fila = await filaIptv(servicioId, t.trx, true)
            if (!fila) {
                const calculado = await calcularAbonado(t.trx, servicioId)
                if (!calculado?.con_iptv || calculado.estado_argos === 'retirado') continue
                await sincronizarNodoServicio(t, servicioId)
                cuenta.creados++
                cuenta.reenviados++
                anotar({
                    servicio_id: servicioId,
                    resultado: 'creado',
                    diferencias: ['no_existe'],
                    detalle: null,
                })
                continue
            }
            const lectura = lecturas.get(servicioId)
            if (!lectura || (await tieneEnvioPendiente(t.trx, servicioId))) {
                cuenta.en_cola++
                continue
            }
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
            if (!esperado) continue
            const baja = !esperado.con_iptv || esperado.estado === 'baja'
            let diferencias: string[]
            let que: 'datos' | 'estado' | 'credenciales'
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
                que = 'credenciales'
            } else {
                diferencias = diferenciasAbonado(esperado, lectura.abonado)
                if (diferencias.length === 0) {
                    cuenta.iguales++
                    continue
                }
                que = diferencias.some((d) => CAMPOS_DATOS.has(d)) ? 'datos' : 'estado'
            }
            await olvidarUltimoEnvioNodo(t.trx, servicioId, que)
            await sincronizarNodoServicio(t, servicioId)
            cuenta.reenviados++
            anotar({ servicio_id: servicioId, resultado: 'reenviado', diferencias, detalle: null })
        }

        for (const lectura of input.eliminados) {
            if (!lectura.ok) {
                cuenta.fallidos++
                anotar({
                    servicio_id: lectura.servicio_id,
                    resultado: 'fallido',
                    diferencias: [],
                    detalle: lectura.detalle,
                })
            } else if (lectura.abonado !== null) {
                cuenta.solo_en_nodo++
                anotar({
                    servicio_id: lectura.servicio_id,
                    resultado: 'solo_en_nodo',
                    diferencias: [],
                    detalle: 'Eliminado en Argos; Nodo aún lo tiene (no se toca)',
                })
            }
        }

        const incrementos: Record<string, unknown> = {}
        for (const [campo, n] of Object.entries(cuenta)) {
            if (campo !== 'conciliacion_id') incrementos[campo] = t.trx.knexRawQuery('?? + ?', [campo, n])
        }
        await t.trx
            .from(TABLA_CONCILIACIONES_NODO)
            .where('id', corrida.id)
            .update({
                ...incrementos,
                lotes: t.trx.knexRawQuery('lotes + 1'),
                ejemplos: JSON.stringify(ejemplos),
                updated_at: t.trx.knexRawQuery('now()'),
            })
        return cuenta
    }
}
