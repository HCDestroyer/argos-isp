import type { Schema } from '@argosisp/contracts'

/**
 * Equipos en casa del cliente como los guarda A6 (§10.15): el 7 es inalámbrico (antena y router del
 * cliente) y el 1 de fibra (la ONU en comodato y el router propio). Las claves viven aparte, como en la
 * API: la lista solo dice `tiene_clave`.
 */
const ahora = '2026-12-02T15:20:00Z'

export function equiposClienteIniciales(): Schema<'EquipoCliente'>[] {
    return [
        { id: 1, servicio_id: 7, rol: 'antena_cliente', marca: 'Ubiquiti', modelo: 'LiteBeam 5AC Gen2', serie: 'U8K2C4F1A7', mac: 'F4:92:BF:7A:10:2C', ip_gestion: '192.168.1.20', puerto: 443, usuario: 'ubnt', tiene_clave: true, clave_cambiada_en: ahora, unidad_id: null, version: 2, actualizado_en: ahora },
        { id: 2, servicio_id: 7, rol: 'router_cliente', marca: 'TP-Link', modelo: 'Archer C6', serie: '22130B4400917', mac: '50:91:E3:2A:8C:41', ip_gestion: '192.168.0.1', puerto: 80, usuario: 'admin', tiene_clave: true, clave_cambiada_en: '2026-03-14T17:05:00Z', unidad_id: null, version: 1, actualizado_en: '2026-03-14T17:05:00Z' },
        { id: 3, servicio_id: 1, rol: 'onu', marca: 'Huawei', modelo: 'EG8145V5', serie: 'HWTC1A2B3C01', mac: 'AA:BB:CC:00:00:01', ip_gestion: '192.168.100.1', puerto: 80, usuario: 'telecomadmin', tiene_clave: true, clave_cambiada_en: '2026-03-14T17:05:00Z', unidad_id: 1, version: 1, actualizado_en: '2026-03-14T17:05:00Z' },
        { id: 4, servicio_id: 1, rol: 'router_cliente', marca: 'Mercusys', modelo: 'MR70X', serie: null, mac: null, ip_gestion: '192.168.1.1', puerto: null, usuario: 'admin', tiene_clave: false, clave_cambiada_en: null, unidad_id: null, version: 1, actualizado_en: '2026-11-20T15:00:00Z' },
    ]
}

/** `equipo:<id>` o `punto:<id>` → la clave (cifrada en la API; en claro solo en los fixtures). */
export function clavesIniciales(): Record<string, string> {
    return { 'equipo:1': 'Lv9#kq2Tz', 'equipo:2': 'casa-mendez-2026', 'equipo:3': 'adminEG8145', 'punto:101': 'Torre#Norte5G' }
}
