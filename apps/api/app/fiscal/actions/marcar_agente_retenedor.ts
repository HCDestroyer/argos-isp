import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, ValidacionFallida } from '#shared/errores'
import { fechaValida } from '#ledger/fechas'
import { empresaFiscal, exigirVigenciaAbierta, hoyFiscal } from '#fiscal/comun'
import { invalidarParametros } from '#fiscal/cache_parametros'
import { frasesVigentes, type FraseVista } from '#fiscal/frases'
import { filasValores, resolver } from '#fiscal/parametros'
import {
    CLAVE_AGENTE_RETENEDOR,
    agenteRetenedorDe,
    type AgenteRetenedorIva,
    type ResolucionDesignacion,
} from '#fiscal/agente_retenedor'

/**
 * `fiscal.marcar_agente_retenedor` (`POST /fiscal/agente-retenedor`, permiso `fiscal.configurar`):
 * marca (o desmarca con `activo: false`) a la empresa como **agente de retención del IVA** designado
 * por la SAT desde `vigente_desde`, con el número y la fecha de la resolución (opcionales).
 *
 * La marca es el parámetro `agente_retencion_iva` (alcance E) con su vigencia: el mismo que ya usan
 * el calendario fiscal (retenciones de IVA) y las retenciones de compras. Solo inserción, como todo
 * `fiscal.parametros_valores`; la resolución va en su columna `resolucion`.
 *
 * Con la marca vigente, la frase tipo 2 escenario 1 «Agente de Retención del IVA» se deriva sola en
 * los DTE (`frasesDeDesignacion`) y el envío la exige (`frasesObligatoriasFaltantes`).
 *
 * - 422 `sin_cambio` si la empresa ya estaba así en esa fecha; `vigencia_en_periodo_bloqueado`; fecha
 *   de resolución futura (`resolucion.fecha`). 409 `vigencia_duplicada`.
 * - `audit.cambios` (`parametro_fiscal`: `agente_retenedor_iva` y `resolucion`), eventos
 *   `fiscal.parametros_cambiados` (`agente_retencion_iva`, lo consume el calendario) y
 *   `fiscal.config_cambiada` (`agente_retenedor_iva` y `frases`).
 */

export interface EntradaMarcarAgenteRetenedor {
    empresa_id?: number | null
    activo?: boolean
    vigente_desde: string
    resolucion?: { numero?: string | null; fecha?: string | null } | null
    motivo?: string | null
}

export interface AgenteRetenedorMarcado {
    empresa_id: number
    activo: boolean
    vigente_desde: string
    anterior: boolean
    resolucion: ResolucionDesignacion | null
    valor_id: number
    /** marca vigente hoy e historial */
    agente_retenedor_iva: AgenteRetenedorIva
    /** frases que aplican desde `vigente_desde` */
    frases: FraseVista[]
}

export default class MarcarAgenteRetenedor extends DomainAction<
    EntradaMarcarAgenteRetenedor,
    AgenteRetenedorMarcado
> {
    readonly nombre = 'fiscal.marcar_agente_retenedor'

    protected async handle(
        input: EntradaMarcarAgenteRetenedor,
        t: Transaccion,
    ): Promise<AgenteRetenedorMarcado> {
        const vigenteDesde = fechaValida(input.vigente_desde, 'vigente_desde')
        const { empresaId, instalacion } = await empresaFiscal(t, input.empresa_id)
        const activo = input.activo ?? true

        const numero = input.resolucion?.numero?.trim() || null
        const fechaResolucion = input.resolucion?.fecha
            ? fechaValida(input.resolucion.fecha, 'resolucion.fecha')
            : null
        if (fechaResolucion && fechaResolucion > hoyFiscal()) {
            throw new ValidacionFallida([
                {
                    field: 'resolucion.fecha',
                    message: 'La fecha de la resolución de la SAT no puede ser futura',
                    rule: 'fecha_futura',
                },
            ])
        }
        const resolucion = numero || fechaResolucion ? { numero, fecha: fechaResolucion } : null

        const filas = await filasValores(instalacion.pais, empresaId, t.trx, CLAVE_AGENTE_RETENEDOR)
        const anterior = resolver(filas, CLAVE_AGENTE_RETENEDOR, vigenteDesde)?.valor === true
        if (anterior === activo) {
            throw new ValidacionFallida([
                {
                    field: 'activo',
                    message: activo
                        ? `La empresa ya es agente de retención del IVA al ${vigenteDesde}`
                        : `La empresa no es agente de retención del IVA al ${vigenteDesde}`,
                    rule: 'sin_cambio',
                },
            ])
        }
        await exigirVigenciaAbierta(t.trx, empresaId, vigenteDesde)
        const repetida = filas.find(
            (f) => f.empresa_id === empresaId && f.origen === 'usuario' && f.vigente_desde === vigenteDesde,
        )
        if (repetida) {
            throw new Conflicto(
                `La marca de agente de retención del IVA ya tiene un valor con vigencia ${vigenteDesde} (${repetida.id}); use otra fecha`,
                'vigencia_duplicada',
                'Vigencia duplicada',
            )
        }

        const motivo = [
            activo
                ? 'Designación SAT: agente de retención del IVA'
                : 'Fin de la designación de agente de retención del IVA',
            resolucion
                ? `resolución ${resolucion.numero ?? 's/n'}${resolucion.fecha ? ` del ${resolucion.fecha}` : ''}`
                : null,
            input.motivo?.trim() || null,
        ]
            .filter(Boolean)
            .join('; ')
        const [fila] = (await t.trx
            .insertQuery()
            .table('fiscal.parametros_valores')
            .insert({
                pais: instalacion.pais,
                empresa_id: empresaId,
                clave: CLAVE_AGENTE_RETENEDOR,
                valor: JSON.stringify(activo),
                vigente_desde: vigenteDesde,
                origen: 'usuario',
                motivo,
                resolucion: resolucion ? JSON.stringify(resolucion) : null,
                creado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        const valorId = Number(fila!.id)
        t.fijarEntidad('parametro_fiscal', valorId)

        await t.registrarCambios(
            { tipo: 'parametro_fiscal', id: valorId },
            { agente_retenedor_iva: anterior, resolucion: null },
            { agente_retenedor_iva: activo, resolucion },
        )
        await t.emit('fiscal.parametros_cambiados', {
            empresa_id: empresaId,
            claves: [CLAVE_AGENTE_RETENEDOR],
            vigente_desde: vigenteDesde,
        })
        await t.emit('fiscal.config_cambiada', {
            empresa_id: empresaId,
            // la frase 2-1 se deriva de la marca: cambia con ella
            campos: ['agente_retenedor_iva', 'frases'],
        })
        t.alConfirmar(() => invalidarParametros(empresaId))

        return {
            empresa_id: empresaId,
            activo,
            vigente_desde: vigenteDesde,
            anterior,
            resolucion,
            valor_id: valorId,
            agente_retenedor_iva: await agenteRetenedorDe(empresaId, hoyFiscal(), t.trx),
            frases: await frasesVigentes(empresaId, vigenteDesde, t.trx),
        }
    }
}
