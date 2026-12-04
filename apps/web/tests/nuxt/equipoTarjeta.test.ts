import { describe, expect, it } from 'vitest'

/**
 * Tarjeta «Equipo» (tableros `Pend1203Equipo*`): fuente, estado, capacidades (genérica «no se sabe»,
 * nunca inventadas), las horas de SmartOLT sin zona y las reglas del Wi-Fi de SmartOLT.
 */
describe('tarjeta Equipo · textos y reglas', () => {
    it('la fuente y el estado de la ONU en ícono, texto y color', () => {
        expect(fuenteEquipo('smartolt_omci')?.label).toBe('SmartOLT básico (sin TR-069)')
        expect(fuenteEquipo(null)).toBeNull()
        expect(estadoOnu({ onu: { onu_external_id: 'x', modelo: null, generica: false, estado: 'Online', senal: 'Very good', tr069: 'activo', perfil_tr069: null, wan: null } })).toMatchObject({ label: 'En línea · señal muy buena', color: 'success' })
        expect(estadoOnu({ onu: { onu_external_id: 'x', modelo: null, generica: false, estado: 'LOS', senal: null, tr069: 'activo', perfil_tr069: null, wan: null } })).toMatchObject({ label: 'Fuera de línea · sin señal (LOS)', color: 'error' })
        expect(estadoOnu({ onu: null })).toBeNull()
        expect(estadoOnu({ onu: { onu_external_id: 'x', modelo: null, generica: false, estado: 'Online', senal: 'Warning', tr069: 'activo', perfil_tr069: null, wan: null }, senal: { rx_onu_dbm: -25.6 } })).toMatchObject({ label: 'En línea · −25.6 dBm', color: 'warning' })
    })

    it('capacidades: las del diagnóstico, y «no se sabe» tachado cuando vienen en null (genérica)', () => {
        expect(capacidadesEquipo({ wifi: true, bandas: ['5', '2.4'], puertos_lan: 4, catv: true, telefono: true }).map(c => c.texto)).toEqual(['Wi-Fi 2.4 y 5 GHz', '4 puertos LAN', 'CATV', 'Teléfono'])
        const generica = capacidadesEquipo({ wifi: null, bandas: [], puertos_lan: null, catv: null, telefono: null })
        expect(generica.map(c => [c.texto, c.tiene])).toEqual([['Wi-Fi: no se sabe', false], ['Puertos: no se sabe', false], ['CATV: no se sabe', false]])
        expect(capacidadesEquipo({ wifi: true, bandas: ['2.4'], puertos_lan: 4, catv: false, telefono: false }).map(c => c.texto)).toEqual(['Wi-Fi 2.4 GHz', '4 puertos LAN', 'Sin CATV'])
    })

    it('las horas de SmartOLT vienen en hora de Guatemala sin zona', () => {
        const ahora = new Date('2026-12-03T16:30:00Z')
        expect(haceSmartolt('2026-12-03 10:18:00', ahora)).toBe('hace 12 min')
        expect(haceSmartolt('2026-12-03 08:30:00', ahora)).toBe('hace 2 horas')
        expect(haceSmartolt(null, ahora)).toBeNull()
        expect(duracionCorta(540)).toBe('9 min')
        expect(duracionCorta(7500)).toBe('2 h 5 min')
    })

    it('Wi-Fi: sin tildes ni «&», clave de 8 a 32, y algo que cambiar', () => {
        expect(esquemaWifiEquipo.safeParse({ banda: '5', ssid: 'Casa Méndez Ñ', clave: '' }).success).toBe(false)
        expect(esquemaWifiEquipo.safeParse({ banda: '5', ssid: 'A&B', clave: '' }).success).toBe(false)
        expect(esquemaWifiEquipo.safeParse({ banda: '5', ssid: '', clave: 'corta' }).success).toBe(false)
        expect(esquemaWifiEquipo.safeParse({ banda: '5', ssid: '', clave: '' }).success).toBe(false)
        expect(esquemaWifiEquipo.safeParse({ banda: 'ambas', ssid: 'CASA_MENDEZ', clave: 'clave-segura' }).success).toBe(true)
        expect(esquemaClaveWeb.safeParse({ usuario: 'tec', clave: '12345678' }).success).toBe(false)
        expect(esquemaClaveWeb.safeParse({ usuario: 'tecnico', clave: 'abc12345' }).success).toBe(true)
    })

    it('«resync fallido» destaca «Volver a aplicar»', () => {
        expect(pideVolverAAplicar({ codigo: 'resync_fallido', mensaje: '' })).toBe(true)
        expect(pideVolverAAplicar({ codigo: 'senal_baja', mensaje: 'Señal baja' })).toBe(false)
    })

    it('señal: umbrales GPON clase B+ con ícono, texto y color', () => {
        expect(estadoRxOnu(-21.4).label).toBe('Buena')
        expect(estadoRxOnu(-26).label).toBe('Débil')
        expect(estadoRxOnu(-28).label).toBe('Crítica')
        expect(estadoRxOnu(-6).label).toBe('Saturada')
        expect(estadoRxOlt(-27).label).toBe('Buena')
        expect(estadoRxOlt(-28.5).color).toBe('warning')
        expect(estadoRxOlt(-30).color).toBe('error')
        expect(estadoTx(2.3).label).toBe('Normal')
        expect(estadoTx(6).label).toBe('Fuera de rango')
        expect(estadoTemperatura(65).label).toBe('Alta')
        expect(estadoTemperatura(75).color).toBe('error')
        expect(estadoCatv(-0.8).label).toBe('Bueno')
        expect(estadoCatv(-9).label).toBe('Bajo')
        expect(estadoCatv(3).label).toBe('Alto')
        expect(estadoCatv(-11).label).toBe('Crítico')
    })

    it('señal guardada: lo que solo llega en vivo es «—» con «Solo en vivo», nunca inventado', () => {
        const niveles = nivelesSenal({ calidad: 'Very good', rx_onu_dbm: -21.4, rx_olt_dbm: -24.8, tx_dbm: null, temperatura_c: null, catv_rx_dbm: null, lectura: 'guardada', leido_en: '2026-12-04T16:18:00Z', aviso: null })
        expect(niveles.map(n => [n.clave, n.valor, n.estado.label])).toEqual([
            ['rx_onu', '−21.4 dBm', 'Buena'],
            ['rx_olt', '−24.8 dBm', 'Buena'],
            ['tx', '—', 'Solo en vivo'],
            ['temperatura', '—', 'Solo en vivo'],
            ['catv', '—', 'Solo en vivo'],
        ])
        const vivo = nivelesSenal({ calidad: null, rx_onu_dbm: null, rx_olt_dbm: -24.8, tx_dbm: 2.3, temperatura_c: 48, catv_rx_dbm: null, lectura: 'vivo', leido_en: '2026-12-04T16:18:00Z', aviso: null })
        expect(vivo.map(n => [n.valor, n.estado.label])).toEqual([['—', 'Sin dato'], ['−24.8 dBm', 'Buena'], ['+2.3 dBm', 'Normal'], ['48 °C', 'Normal'], ['—', 'Sin dato']])
        expect(leidoSenal({ lectura: 'vivo', leido_en: '2026-12-04T16:18:00Z' }, new Date('2026-12-04T16:18:10Z'))).toBe('En vivo · hace 10 s')
        expect(leidoSenal({ lectura: 'guardada', leido_en: '2026-12-04T16:06:00Z' }, new Date('2026-12-04T16:18:00Z'))).toBe('Guardada por SmartOLT · hace 12 min')
    })
})
