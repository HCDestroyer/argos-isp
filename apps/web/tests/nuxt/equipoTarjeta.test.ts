import type { Schema } from '@argosisp/contracts'
import { describe, expect, it } from 'vitest'

/**
 * Tarjeta «Equipo» (tableros `Pend1203Equipo*`): fuente, estado, capacidades (genérica «no se sabe»,
 * nunca inventadas), las horas de SmartOLT sin zona y las reglas del Wi-Fi de SmartOLT.
 */
describe('tarjeta Equipo · textos y reglas', () => {
    const conocida: Schema<'CapacidadesOnu'> = { conocido: true, modelo: 'Huawei EG8145V5', generica: false, catv: true, wifi: true, tr069: true, pppoe: true, voip: true, puertos_ethernet: 4, ssids_wifi: 2, puertos_voip: 1, capacidad: 'Bridging/Routing' }

    it('la fuente y el estado de la ONU en ícono, texto y color', () => {
        expect(fuenteEquipo('smartolt_omci')?.label).toBe('SmartOLT básico (sin TR-069)')
        expect(fuenteEquipo(null)).toBeNull()
        expect(estadoOnu({ onu: { onu_external_id: 'x', estado: 'Online', senal: 'Very good', tr069: 'activo', perfil_tr069: null, wan: null } })).toMatchObject({ label: 'En línea · señal muy buena', color: 'success' })
        expect(estadoOnu({ onu: { onu_external_id: 'x', estado: 'LOS', senal: null, tr069: 'activo', perfil_tr069: null, wan: null } })).toMatchObject({ label: 'Fuera de línea · sin señal (LOS)', color: 'error' })
        expect(estadoOnu({ onu: null })).toBeNull()
    })

    it('capacidades: las del catálogo, y «no se sabe» tachado en una genérica', () => {
        expect(capacidadesEquipo(conocida, [{ banda: '5' }, { banda: '2.4' }]).map(c => c.texto)).toEqual(['Wi-Fi 2.4 y 5 GHz', '4 puertos LAN', 'CATV', '1 teléfono'])
        const generica = capacidadesEquipo({ ...conocida, generica: true }, [])
        expect(generica.map(c => [c.texto, c.tiene])).toEqual([['Wi-Fi: no se sabe', false], ['Puertos: no se sabe', false], ['CATV: no se sabe', false]])
        expect(capacidadesEquipo({ ...conocida, catv: false, puertos_voip: 0 }, [{ banda: '2.4' }]).map(c => c.texto)).toEqual(['Wi-Fi 2.4 GHz', '4 puertos LAN', 'Sin CATV'])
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
})
