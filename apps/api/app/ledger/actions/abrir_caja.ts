import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { NoEncontrado, ReglaNegocio, type ErrorCampo } from '#shared/errores'
import { aTexto } from '#ledger/dinero'
import { verTurno, type MotivoApertura, type TurnoVista } from '#ledger/cajas'
import { fondoParaAbrir } from '#ledger/custodia'
import { contadoDelConteo, ordenarDenominaciones, type LineaDenominacion } from '#ledger/resumen_turno'
import {
    MotivoAperturaRequerido,
    TurnoYaAbierto,
    turnoAbiertoResumen,
    turnoAnteriorDe,
} from '#ledger/apertura_caja'

/**
 * `cajas.abrir` (`POST /cajas/:id/abrir`): abre un turno con su fondo inicial.
 *
 * B1 (§5.7, decisión del PM): el fondo ya no se escribe a mano. El turno abre con `fondo_esperado` =
 * lo que quedó al cerrar el turno anterior (`fondo_siguiente`, o todo lo contado si se cerró sin
 * entrega) o, en el primer turno, el fondo fijo de la caja.
 *
 * «Abrir y cerrar caja» (aprobado por el PM el 16 dic 2026): al abrir se cuenta billete por billete
 * (`denominaciones`, el mismo formato del cierre). `fondo_inicial` = lo contado (la suma, o el total
 * escrito por clientes de antes; con los dos deben coincidir: 422 rule `denominaciones`). Sin conteo
 * ni total, abre con lo esperado (como antes). Si lo contado no es lo esperado y se contó por
 * denominaciones, `motivo` (de `MOTIVOS_APERTURA`) y `nota` son obligatorios: 422
 * `motivo_apertura_requerido`. Con solo `fondo_inicial` (cliente de antes) el motivo es opcional,
 * pero si llega uno, van los dos. La diferencia de apertura queda en el turno y en el corte, **no se
 * le carga a nadie** (recomendación 2 del PM) y **no escribe asiento** (pregunta abierta al auditor:
 * ver `.claude/integration/a3.md`). Si cuadra, el motivo se descarta.
 *
 * Un solo turno abierto por caja: 409 `turno_abierto` con quién la abrió y cuándo. Una caja chica
 * (B9) no abre turnos: 422 `caja_chica_sin_turno`. Queda `abierto_por` = el cajero: sus cobros en
 * efectivo sin `caja_id` van a esta caja mientras el turno siga abierto. Emite `caja.abierta`.
 *
 * Que solo opere su caja lo asegura el alcance ACL de la ruta (`exigirAlcance`).
 */

export interface EntradaAbrirCaja {
    caja_id: number
    fondo_inicial?: string | null
    denominaciones?: LineaDenominacion[] | null
    motivo?: MotivoApertura | null
    nota?: string | null
}

export default class AbrirCaja extends DomainAction<EntradaAbrirCaja, TurnoVista> {
    readonly nombre = 'cajas.abrir'

    protected async handle(input: EntradaAbrirCaja, t: Transaccion): Promise<TurnoVista> {
        t.fijarEntidad('caja', input.caja_id)
        const caja = await t.trx
            .from('ledger.cajas')
            .where('id', input.caja_id)
            .forUpdate()
            .select('id', 'activa', 'empresa_id', 'fondo_fijo', 'tipo')
            .first()
        if (!caja) throw new NoEncontrado(`La caja ${input.caja_id} no existe`)
        // la caja es de una empresa: solo la abre quien tiene acceso a ella
        exigirAccesoEmpresa(t.ctx, Number(caja.empresa_id))
        t.fijarEmpresa(Number(caja.empresa_id))
        if (!caja.activa) throw new ReglaNegocio(`La caja ${input.caja_id} está inactiva`, 'caja_inactiva')
        // B9: la caja chica no tiene turnos (su efectivo se controla con el fondo fijo y el conteo)
        if (caja.tipo === 'gastos') {
            throw new ReglaNegocio(
                `La caja ${input.caja_id} es una caja chica: no abre turnos (registra gastos, repón y cuenta)`,
                'caja_chica_sin_turno',
            )
        }

        const abierto = await turnoAbiertoResumen(t.trx, Number(caja.id))
        if (abierto) throw new TurnoYaAbierto(Number(caja.id), abierto)

        const esperado = await fondoParaAbrir(t.trx, {
            id: Number(caja.id),
            empresa_id: Number(caja.empresa_id),
            fondo_fijo: caja.fondo_fijo,
        })
        const contado =
            contadoDelConteo(input.fondo_inicial, input.denominaciones, 'fondo_inicial') ?? esperado
        const diferencia = contado.minus(esperado)
        const contoPorBillete = (input.denominaciones?.length ?? 0) > 0
        const motivo = input.motivo ?? null
        const nota = input.nota?.trim() || null
        const conMotivo = !diferencia.isZero() && (contoPorBillete || motivo !== null || nota !== null)
        if (conMotivo && (motivo === null || nota === null || nota.length < 3)) {
            const errores: ErrorCampo[] = []
            if (motivo === null) {
                errores.push({
                    field: 'motivo',
                    message: 'Elige el motivo de la diferencia',
                    rule: 'required',
                })
            }
            if (nota === null || nota.length < 3) {
                errores.push({
                    field: 'nota',
                    message: 'Explica la diferencia (mínimo 3 caracteres)',
                    rule: 'required',
                })
            }
            throw new MotivoAperturaRequerido(aTexto(esperado), aTexto(contado), aTexto(diferencia), errores)
        }

        const anterior = await turnoAnteriorDe(t.trx, Number(caja.id))
        const cajero = usuarioDelActor(t.ctx.actor)
        const [fila] = (await t.trx
            .insertQuery()
            .table('ledger.cajas_turnos')
            .insert({
                caja_id: caja.id,
                fondo_inicial: aTexto(contado),
                fondo_esperado: aTexto(esperado),
                abierto_por: cajero,
                denominaciones_apertura: contoPorBillete
                    ? JSON.stringify(ordenarDenominaciones(input.denominaciones!))
                    : null,
                motivo_apertura: conMotivo ? motivo : null,
                nota_apertura: conMotivo ? nota : null,
            })
            .returning('id')) as Array<{ id: number }>
        const turnoId = Number(fila!.id)
        t.fijarEntidad('caja_turno', turnoId)

        await t.emit('caja.abierta', {
            caja_id: Number(caja.id),
            empresa_id: Number(caja.empresa_id),
            turno_id: turnoId,
            cajero_id: cajero,
            esperado: aTexto(esperado),
            contado: aTexto(contado),
            diferencia: aTexto(diferencia),
            motivo: conMotivo ? motivo : null,
            turno_anterior_id: anterior?.id ?? null,
            entrega_recibe_id: anterior?.entrega_recibe_id ?? null,
        })
        return verTurno(turnoId, t.trx)
    }
}
