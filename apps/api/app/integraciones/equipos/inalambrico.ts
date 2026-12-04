import { EquipoSinGestion } from '#integraciones/equipos/equipos'
import {
    evaluarInalambrico,
    limitesDeEmpresa,
    tecnologiaDelServicio,
    type EstadosInalambrico,
    type LimitesInalambrico,
    type OrigenLimites,
    type PerfilSenal,
} from '#integraciones/equipos/limites_senal'

/**
 * Diagnóstico de la señal de un servicio inalámbrico (antena, CPE). PM, 4 dic 2026: «en antenas es otro
 * estándar». **Sin fuente de lectura todavía** (el PM elige las marcas): los niveles van en null con su
 * `aviso`, y los límites de `inalambrico` de la empresa ya vienen para cuando haya lectura. Contrato
 * `equipos-olt-acs.md` §10.14.
 */

export const AVISO_SIN_FUENTE = 'Sin fuente de lectura para esta antena'

export interface VistaSenalInalambrica {
    /** señal que recibe el cliente (RSSI, dBm) */
    rssi_dbm: number | null
    /** relación señal a ruido (dB) */
    snr_db: number | null
    /** calidad del enlace (CCQ o equivalente, %) */
    ccq_pct: number | null
    /** piso de ruido (dBm): informativo, sin estado */
    ruido_dbm: number | null
    estados: EstadosInalambrico
    limites: {
        tecnologia: 'inalambrico'
        perfil: PerfilSenal
        origen: OrigenLimites
        valores: LimitesInalambrico
    }
    lectura: 'guardada' | 'vivo' | null
    leido_en: string | null
    aviso: string | null
}

export interface VistaInalambrico {
    servicio_id: number
    tecnologia: 'inalambrico'
    senal: VistaSenalInalambrica
    problemas: Array<{ codigo: string; severidad: 'critico' | 'aviso' | 'info'; mensaje: string }>
    leido_en: string
}

/** `GET /servicios/:id/equipo/inalambrico`: 409 `equipo_sin_gestion` si el equipo del servicio no es inalámbrico. */
export async function diagnosticoInalambrico(
    servicioId: number,
    empresaId: number,
): Promise<VistaInalambrico> {
    if ((await tecnologiaDelServicio(servicioId)) !== 'inalambrico') {
        throw new EquipoSinGestion(null, 'El equipo de este servicio no es inalámbrico (antena)')
    }
    const limites = await limitesDeEmpresa(empresaId, 'inalambrico')
    const niveles = { rssi_dbm: null, snr_db: null, ccq_pct: null }
    return {
        servicio_id: servicioId,
        tecnologia: 'inalambrico',
        senal: {
            ...niveles,
            ruido_dbm: null,
            estados: evaluarInalambrico(niveles, limites.valores),
            limites: {
                tecnologia: 'inalambrico',
                perfil: limites.perfil,
                origen: limites.origen,
                valores: limites.valores,
            },
            lectura: null,
            leido_en: null,
            aviso: AVISO_SIN_FUENTE,
        },
        problemas: [],
        leido_en: new Date().toISOString(),
    }
}
