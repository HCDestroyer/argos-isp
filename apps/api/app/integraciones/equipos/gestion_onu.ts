import type { Transaccion } from '#shared/domain_action'
import { normalizarSerie } from '#inventario/unidades'
import { equiposDelServicio } from '#inventario/comodato'
import { EquipoSinGestion } from '#integraciones/equipos/equipos'
import {
    instanciaParaServicio,
    leerInstancia,
    type InstanciaSmartOlt,
} from '#integraciones/equipos/smartolt_instancias'

/**
 * Lo común de volver a aprovisionar y desaprovisionar la ONU de un servicio instalado (tarjeta «Equipo»
 * integrada, `Pend1203EquipoGestion`, PM 4 dic 2026; contrato `equipos-olt-acs.md` §10.13).
 */

export interface FilaEquipoOnu {
    servicio_id: number
    empresa_id: number
    tipo: 'ont' | 'cpe_wireless' | 'router_tr069'
    serie: string | null
    smartolt_external_id: string | null
    smartolt_instancia_id: number | null
}

/** El equipo ONT del servicio (bloqueado) y su cuenta de SmartOLT operativa; 409 si no hay. */
export async function onuDelServicio(
    t: Transaccion,
    servicio: { id: number; empresa_id: number },
): Promise<{
    fila: FilaEquipoOnu
    instancia: InstanciaSmartOlt & { config: NonNullable<InstanciaSmartOlt['config']> }
}> {
    const fila = (await t.trx
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicio.id)
        .forUpdate()
        .first()) as FilaEquipoOnu | null
    if (!fila || fila.tipo !== 'ont') {
        throw new EquipoSinGestion(null, 'El servicio no tiene una ONT registrada en Argos')
    }
    let instancia: InstanciaSmartOlt | null
    if (fila.smartolt_instancia_id === null) {
        const eleccion = await instanciaParaServicio(servicio, null, { cliente: t.trx })
        instancia = eleccion.instancia
    } else {
        instancia = await leerInstancia(Number(fila.smartolt_instancia_id), t.trx)
    }
    if (!instancia?.operativa || !instancia.config) {
        throw new EquipoSinGestion(
            null,
            'La ONU solo se gestiona en una cuenta de SmartOLT encendida y probada',
        )
    }
    return {
        fila,
        instancia: instancia as InstanciaSmartOlt & { config: NonNullable<InstanciaSmartOlt['config']> },
    }
}

export interface ComodatoOnu {
    unidad_id: number
    serie: string | null
    estado: string
    /** la unidad en comodato es la ONU que quedó en SmartOLT; si no, falta «Cambiar el equipo en comodato» */
    coincide: boolean
}

/**
 * El comodato del servicio según inventario (lectura pública `equiposDelServicio`). Argos no lo mueve
 * aquí: si la ONU cambió, el panel ofrece «Cambiar el equipo en comodato…» (`servicios.cambiar_equipo`).
 */
export async function comodatoDe(servicioId: number, serie: string | null): Promise<ComodatoOnu | null> {
    const equipos = await equiposDelServicio(servicioId)
    if (equipos.length === 0) return null
    const s = normalizarSerie(serie)
    const propio = equipos.find((e) => s !== null && normalizarSerie(e.serie) === s) ?? equipos[0]!
    return {
        unidad_id: Number(propio.id),
        serie: propio.serie ?? null,
        estado: String(propio.estado),
        coincide: s !== null && normalizarSerie(propio.serie) === s,
    }
}
