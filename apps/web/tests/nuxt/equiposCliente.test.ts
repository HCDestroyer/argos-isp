import { describe, expect, it } from 'vitest'

/**
 * Equipos en casa del cliente (tablero `Pend1203EquiposCliente`, §10.15): nombres por rol, la línea del
 * comodato, el enlace de gestión y el esquema espejo del validador de A6.
 */
describe('equipos del cliente · textos y reglas', () => {
    it('nombra cada rol según la tecnología y deja agregar solo los que faltan', () => {
        expect(nombreRolEquipo('antena_cliente')).toBe('Antena del cliente')
        expect(nombreRolEquipo('router_cliente', 'fibra')).toBe('Router propio del cliente')
        expect(nombreRolEquipo('router_cliente', 'inalambrico')).toBe('Router del cliente')
        expect(rolesLibres([{ rol: 'antena_cliente' }])).toEqual(['onu', 'router_cliente'])
        expect(modeloEquipoCliente({ marca: null, modelo: null })).toBe('Sin marca ni modelo')
    })

    it('el decodificador de Nodo tiene nombre e ícono, va al final y no se anota a mano', () => {
        expect(nombreRolEquipo('decodificador')).toBe('Decodificador')
        expect(iconoRolEquipo('decodificador')).toBe('i-lucide-tv')
        expect(ordenRolEquipo('decodificador')).toBe(ROLES_EQUIPO_CLIENTE.length)
        expect(esEquipoManual({ rol: 'decodificador' })).toBe(false)
        expect(esEquipoManual({ rol: 'onu' })).toBe(true)
        expect(rolesLibres([{ rol: 'decodificador' }])).toEqual(ROLES_EQUIPO_CLIENTE)
    })

    it('un servicio de solo cable (sin router) se nombra «Sin router»', () => {
        const base = { cliente_id: 1, cliente_nombre: 'Ana', plan_id: 2, plan_nombre: 'Cable', zona_nombre: null }
        expect(nombreRouter({ ...base, router_id: null, router_nombre: '' })).toBe('Sin router')
        expect(nombreRouter({ ...base, router_id: 3, router_nombre: '' })).toBe('Router #3')
    })

    it('la línea del comodato y el enlace de gestión', () => {
        expect(comodatoEquipoCliente({ unidad_id: null }, [])).toMatchObject({ label: 'Del cliente · sin comodato', color: 'neutral' })
        expect(comodatoEquipoCliente({ unidad_id: 9 }, null)).toMatchObject({ label: 'En comodato', color: 'success' })
        expect(urlGestion('192.168.1.20', 443)).toBe('https://192.168.1.20')
        expect(urlGestion('192.168.0.1', 8080)).toBe('http://192.168.0.1:8080')
        expect(urlGestion(null, 80)).toBeNull()
        expect(textoGestion('192.168.0.1', 8080)).toBe('192.168.0.1:8080')
    })

    it('el esquema pide una MAC válida y un puerto de 1 a 65535; la clave es obligatoria', () => {
        const base = estadoEquipoCliente(null, 'router_cliente')
        expect(esquemaEquipoCliente.safeParse({ ...base, mac: 'xx' }).success).toBe(false)
        expect(esquemaEquipoCliente.safeParse({ ...base, puerto: '70000' }).success).toBe(false)
        expect(esquemaEquipoCliente.safeParse({ ...base, mac: '50:91:e3:2a:8c:41', puerto: '80' }).success).toBe(true)
        expect(cuerpoEquipoCliente(esquemaEquipoCliente.parse({ ...base, puerto: '80', usuario: ' admin ' }))).toMatchObject({ puerto: 80, usuario: 'admin', marca: null })
        expect(esquemaClaveEquipo.safeParse({ usuario: '', clave: '' }).success).toBe(false)
        expect(SEGUNDOS_CLAVE_VISIBLE).toBe(30)
    })
})

describe('plan de cable sin velocidad', () => {
    it('velocidadPlan dice «Sin velocidad (cable)» si falta la bajada o la subida', () => {
        expect(velocidadPlan(null, null)).toBe('Sin velocidad (cable)')
        expect(velocidadPlan(20_000, 10_000)).toBe('20 Mbps / 10 Mbps')
        expect(velocidadPlan(20_000, 10_000, { flechas: true })).toBe('20 Mbps ↓ / 10 Mbps ↑')
        expect(velocidadPlan(512, 256, { separador: '/' })).toBe('512 kbps/256 kbps')
    })
})
