import type { Schema } from '@argosisp/contracts'
import { describe, expect, it } from 'vitest'
import { valoresCalculados, calcularRedIpv4 } from '~/utils/calculadoraIpv4'
import { agruparAvisoIpv6, avisoAgotada, avisoTraslape, estadoRed, rangoComun, redesDeClientes, resumenIpv4, tipoRed, tituloAvisoIpv6, tituloGrupoIpv6 } from '~/utils/redesIps'

/** Presentación de «Red e IPs» (tableros `Redes1216*`, aprobados el 17 dic). */
type Plan = Schema<'DireccionamientoRouter'>['planes'][number]
type Red = Schema<'RedIpv4'>

function ocupacion(asignadas: number, libres: number, reservadas = 1): Schema<'OcupacionPool'> {
    return { total: asignadas + libres + reservadas, asignadas, libres, reservadas, porcentaje: asignadas + libres ? Math.round((asignadas / (asignadas + libres)) * 1000) / 10 : 0 }
}

function plan(nombre: string, delegado: 64 | 56 | 48, codigos: Plan['avisos'][number]['codigo'][]): Plan {
    return {
        plan_id: nombre.length,
        nombre,
        dual_stack: 'ambos',
        ipv4: { origen: 'redes', pool: null, libres: 10 },
        ipv6: { prefijo_enlace: 64, prefijo_delegado: delegado, redes_lan_por_cliente: 2 ** (64 - delegado), enlaces_libres: 0, delegados_libres: 0 },
        avisos: codigos.map(codigo => ({ codigo, mensaje: codigo })),
    }
}

function red(id: number, cidr: string, o: Schema<'OcupacionPool'>): Red {
    return { id, router_id: 1, nombre: null, cidr, gateway: null, tipo: 'pool', rango_inicio: null, rango_fin: null, dns_primario: null, dns_secundario: null, uso: 'clientes', ocupacion: o, version: 1, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }
}

describe('Red e IPs: estados, aviso agrupado y traslapes', () => {
    it('estado de una red: agotada, casi llena desde 85 %, sin usar y con espacio', () => {
        expect(estadoRed(ocupacion(253, 0))).toBe('agotada')
        expect(estadoRed(ocupacion(233, 20))).toBe('casi_llena')
        expect(estadoRed(ocupacion(0, 253))).toBe('sin_usar')
        expect(estadoRed(ocupacion(796, 225))).toBe('con_espacio')
    })

    it('resumen IPv4: usadas de las que se pueden entregar, agotadas y casi llenas', () => {
        const r = resumenIpv4([red(1, '10.20.8.0/24', ocupacion(253, 0)), red(2, '10.20.9.0/24', ocupacion(233, 20)), red(3, '10.20.4.0/22', ocupacion(796, 225))])
        expect(r).toMatchObject({ usadas: 1282, total: 1527, agotadas: 1, casiLlenas: 1, redes: 3 })
    })

    it('un solo aviso de IPv6 agrupado por lo que falta, no uno por plan', () => {
        const planes = [
            ...['Fibra 50', 'Fibra 100', 'Hogar 30'].map(n => plan(n, 56, ['sin_pool_enlace', 'sin_pool_delegacion'])),
            ...['Pyme 50', 'Pyme 100'].map(n => plan(n, 48, ['sin_pool_enlace', 'sin_pool_delegacion'])),
            plan('Solo v4', 56, []),
        ]
        const aviso = agruparAvisoIpv6(planes)!
        expect(aviso.planes).toBe(5)
        expect(aviso.grupos).toHaveLength(2)
        expect(tituloAvisoIpv6(aviso)).toBe('Faltan 2 pools IPv6 para 5 planes: enlace /64 y delegación /56.')
        expect(tituloGrupoIpv6(aviso.grupos[1]!)).toBe('Enlace /64 y delegación /48 · 2 planes')
        expect(agruparAvisoIpv6([plan('Listo', 56, [])])).toBeNull()
    })

    it('red agotada: qué plan ya no puede dar IP y qué redes se llenaron', () => {
        const redes = [red(1, '10.20.8.0/24', ocupacion(253, 0)), red(2, '10.20.9.0/24', ocupacion(253, 0))]
        const aviso = avisoAgotada([{ ...plan('Fibra Chimaltenango', 56, []), avisos: [{ codigo: 'sin_ipv4_libres', mensaje: '' }] }], redes)
        expect(aviso).toEqual({
            titulo: 'Fibra Chimaltenango ya no puede dar IP a servicios nuevos.',
            detalle: 'Sus redes 10.20.8.0/24 y 10.20.9.0/24 se llenaron. Agrega otra red o amplía una de ellas.',
        })
    })

    it('red que choca: con el router, el nombre y lo que comparten', () => {
        expect(rangoComun('10.20.6.0/24', '10.20.4.0/22')).toBe('10.20.6.0 – 10.20.6.255')
        const base = { red_id: 3, router_id: 1, router_nombre: 'MK Centro', fuera_de_alcance: false, siguiente_libre: null }
        expect(avisoTraslape({ ...base, cidr: '10.20.4.0/22', relacion: 'igual', nombre: 'Clientes fibra' }, '10.20.4.0/22', 1))
            .toBe('Esta red ya está agregada en este router como «Clientes fibra».')
        expect(avisoTraslape({ ...base, cidr: '10.20.4.0/22', relacion: 'contiene', nombre: 'Clientes fibra' }, '10.20.6.0/24', 1))
            .toBe('Está dentro de 10.20.4.0/22 «Clientes fibra» de MK Centro: comparten 10.20.6.0 – 10.20.6.255.')
        expect(avisoTraslape({ ...base, cidr: '10.20.12.0/24', relacion: 'igual', nombre: null }, '10.20.12.0/24', 2))
            .toBe('Esta red ya está agregada en MK Centro.')
    })

    it('tipo de la red por su `uso`: las de gestión no cuentan en las cifras de clientes', () => {
        const gestion = { ...red(9, '172.16.40.0/24', ocupacion(61, 192)), uso: 'gestion' as const }
        expect(tipoRed(gestion)).toBe('gestion')
        expect(redesDeClientes([gestion, red(1, '10.20.8.0/24', ocupacion(1, 1))])).toHaveLength(1)
        expect(tipoRed({ cidr: '190.56.12.64/27', publica: undefined, uso: undefined })).toBe('publica')
    })

    it('«Dejar IPs al inicio para equipos» corre la primera IP sin pasar de la última', () => {
        expect(valoresCalculados(calcularRedIpv4('10.20.12.0/24'), 10)).toEqual({ gateway: '10.20.12.1', rango_inicio: '10.20.12.12', rango_fin: '10.20.12.254' })
        expect(valoresCalculados(calcularRedIpv4('10.20.12.0/30'), 10).rango_inicio).toBe('10.20.12.2')
    })
})
