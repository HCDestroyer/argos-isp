import type { Schema } from '@argosisp/contracts'

type Valores = Schema<'ValoresLimitesSenal'>

/**
 * Los límites de fábrica como los siembra A6 (`contratos/equipos-olt-acs.md` §10.14): fibra con
 * GPON clase B+ de ITU-T G.984.2 (temperatura y CATV de Argos, aprobados por el PM) y antenas con los
 * umbrales de uso común (guías de Ubiquiti airMAX y MikroTik Wireless).
 */
export const VALORES_FABRICA: Record<'clase_b_plus' | 'clase_c_plus' | 'estandar', Valores> = {
    clase_b_plus: {
        rx_onu: { min: -27, max: -8, aviso_margen: 2 },
        rx_olt: { min: -28, max: -8, aviso_margen: 2 },
        tx: { min: 0.5, max: 5 },
        temperatura: { aviso: 60, critico: 70 },
        catv_rx: { min: -10, max: 2, aviso_margen: 2 },
    },
    clase_c_plus: {
        rx_onu: { min: -30, max: -8, aviso_margen: 2 },
        rx_olt: { min: -32, max: -12, aviso_margen: 2 },
        tx: { min: 0.5, max: 5 },
        temperatura: { aviso: 60, critico: 70 },
        catv_rx: { min: -10, max: 2, aviso_margen: 2 },
    },
    estandar: {
        rssi: { bien: -65, mal: -75 },
        snr: { bien: 25, mal: 15 },
        ccq: { bien: 80, mal: 60 },
    },
}

/** La empresa no tiene los suyos: `version` 0 y `origen` `fabrica`. */
export function limitesSenalIniciales(): Schema<'LimitesSenal'>[] {
    return [
        { tecnologia: 'fibra', perfil: 'clase_b_plus', origen: 'fabrica', version: 0, valores: structuredClone(VALORES_FABRICA.clase_b_plus), actualizado_en: null },
        { tecnologia: 'inalambrico', perfil: 'estandar', origen: 'fabrica', version: 0, valores: structuredClone(VALORES_FABRICA.estandar), actualizado_en: null },
    ]
}
