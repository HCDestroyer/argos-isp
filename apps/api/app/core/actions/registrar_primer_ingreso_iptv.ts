import { DomainAction, type Transaccion } from '#shared/domain_action'
import { SolicitudInvalida } from '#shared/errores'
import { filaIptv, servicioDeNodo, TABLA_IPTV } from '#core/iptv'

export interface EntradaPrimerIngresoIptv {
    servicio_id: number
    ocurrido_en: string
    cliente_id?: number | null
    empresa_id?: number | null
}

export interface SalidaPrimerIngresoIptv {
    servicio_id: number
    primer_ingreso_en: string
    /** false si ya estaba registrado (se conserva el primero) */
    nuevo: boolean
}

/**
 * Primer ingreso a la TV que avisa Nodo (`contratos/nodo-iptv.md` §4.2): una sola vez. Repetirlo
 * responde 200 con el que ya estaba y no deja fila de auditoría (solo se audita el primero).
 */
export default class RegistrarPrimerIngresoIptv extends DomainAction<
    EntradaPrimerIngresoIptv,
    SalidaPrimerIngresoIptv
> {
    readonly nombre = 'iptv.registrar_primer_ingreso'

    protected auditarExito(salida: SalidaPrimerIngresoIptv): boolean {
        return salida.nuevo
    }

    protected async handle(
        input: EntradaPrimerIngresoIptv,
        t: Transaccion,
    ): Promise<SalidaPrimerIngresoIptv> {
        const empresaId = t.ctx.empresaId
        if (!empresaId) throw new SolicitudInvalida('Nodo debe mandar X-Empresa-Id')
        t.fijarEntidad('servicio', input.servicio_id)
        t.fijarEmpresa(empresaId)
        await servicioDeNodo(t.trx, input.servicio_id, empresaId, input)
        const fila = await filaIptv(input.servicio_id, t.trx, true)
        if (fila?.primer_ingreso_en) {
            return {
                servicio_id: input.servicio_id,
                primer_ingreso_en: new Date(fila.primer_ingreso_en).toISOString(),
                nuevo: false,
            }
        }
        const cuando = new Date(input.ocurrido_en)
        if (fila) {
            await t.trx
                .from(TABLA_IPTV)
                .where('servicio_id', input.servicio_id)
                .update({ primer_ingreso_en: cuando, updated_at: t.trx.knexRawQuery('now()') })
            await t.registrarCambios(
                { tipo: 'servicio', id: input.servicio_id },
                { iptv_primer_ingreso_en: null },
                { iptv_primer_ingreso_en: cuando.toISOString() },
            )
        }
        return {
            servicio_id: input.servicio_id,
            primer_ingreso_en: cuando.toISOString(),
            nuevo: fila !== null,
        }
    }
}
