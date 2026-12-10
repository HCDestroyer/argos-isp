import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'

/**
 * Antenas y puntos de acceso (tableros `Pend1203PuntosAcceso`, `AntenaForm`, `AntenaMover` y
 * `AntenaMovimiento`): textos y colores, el esquema de la antena y `usePuntosAcceso` contra los
 * fixtures (mismas reglas que A1: 409 nombre repetido, 422 no caben, red en uso, movimiento por pasos).
 */
describe('puntos de acceso · textos y reglas', () => {
    const ocupacion = (asignadas: number, libres: number) => ({ total: asignadas + libres + 1, asignadas, libres, reservadas: 1, porcentaje: Math.round((asignadas / (asignadas + libres)) * 1000) / 10 })

    it('la barra es verde, ámbar desde 80 % y roja desde 90 %', () => {
        expect(colorOcupacionRango(47)).toBe('success')
        expect(colorOcupacionRango(80)).toBe('warning')
        expect(colorOcupacionRango(89.9)).toBe('warning')
        expect(colorOcupacionRango(90)).toBe('error')
    })

    it('«120 de 254 · 47 %» y «Casi lleno · 3 libres»', () => {
        expect(textoOcupacion(ocupacion(120, 134))).toBe('120 de 254 · 47 %')
        expect(textoOcupacion(ocupacion(58, 3))).toBe('Casi lleno · 3 libres')
    })

    it('una red de otro punto o pública no se elige para el rango, con su motivo', () => {
        const puntos = [{ id: 7, etiqueta: 'Sector Este', redes_ipv4: [{ id: 3, cidr: '10.30.10.0/24', ocupacion: ocupacion(0, 254) }] }] as unknown as PuntoAcceso[]
        expect(motivoRedNoElegible({ id: 3, publica: false }, 1, puntos)).toBe('Es el rango de Sector Este')
        expect(motivoRedNoElegible({ id: 3, publica: false }, 7, puntos)).toBeNull()
        expect(motivoRedNoElegible({ id: 4, publica: true }, 1, puntos)).toContain('Pública')
        expect(motivoRedNoElegible({ id: 5, publica: false }, 1, puntos)).toBeNull()
    })

    it('el esquema de la antena: vacíos opcionales a null y rango propio con al menos una red', () => {
        const base = { ...estadoAntena(null, 1), nombre: 'Sector Norte 5G' }
        expect(esquemaAntena.safeParse({ ...base, con_rango: true, redes_ipv4_ids: [] }).success).toBe(false)
        expect(esquemaAntena.safeParse({ ...base, con_rango: false, azimut_grados: '400' }).success).toBe(false)
        expect(esquemaAntena.safeParse({ ...base, con_rango: false, coordenadas: '14.6612, -90.8198' }).success).toBe(true)
        const salida = esquemaAntena.parse({ ...base, con_rango: false, frecuencia_mhz: '5820', marca: ' Ubiquiti ' })
        expect(cuerpoNuevaAntena(salida)).toMatchObject({ router_id: 1, nombre: 'Sector Norte 5G', frecuencia_mhz: 5820, marca: 'Ubiquiti', ssid: null, azimut_grados: null, redes_ipv4_ids: [] })
    })

    it('el 422 del mover marca su opción y dice que no se cambió nada', () => {
        const noCaben = errorMover({ type: 'urn:argosisp:problema:rango_insuficiente', title: 'No caben', status: 422, detail: 'No caben: 4 clientes y 2 libres.' })
        expect(noCaben).toMatchObject({ modo: 'red', titulo: 'No caben y no se cambió nada.' })
        expect(errorMover({ type: 'urn:argosisp:problema:red_en_uso', title: 'Red en uso', status: 422 })?.modo).toBe('mover_red')
        expect(errorMover({ type: 'about:blank', title: 'Error', status: 500 })).toBeNull()
    })
})

describe('puntos de acceso · usePuntosAcceso (fixtures)', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
    })

    afterEach(() => {
        sesionFixture(null)
    })

    it('lista PON y antenas lado a lado, con rango, ocupación y servicios', async () => {
        const r = await usePuntosAcceso().listar()
        expect(r.ok).toBe(true)
        if (!r.ok) {
            return
        }
        const tipos = new Set(r.data.data.map(p => p.tipo))
        expect(tipos).toEqual(new Set(['pon', 'antena']))
        const sector = r.data.data.find(p => p.etiqueta === 'Sector Norte 5G')!
        expect(sector.redes_ipv4.map(x => x.cidr)).toEqual(['100.64.10.0/24'])
        expect(sector.ocupacion).not.toBeNull()
        expect(sector.servicios).toBe(4)
    })

    it('409 con el nombre repetido en el mismo router; 409 con una red de otro punto', async () => {
        const repetido = await usePuntosAcceso().crearAntena({ router_id: 1, nombre: 'sector norte 5g', tipo_antena: 'omni' })
        expect(!repetido.ok && codigoProblema(repetido.problema)).toBe('punto_duplicado')
        const ajena = await usePuntosAcceso().crearAntena({ router_id: 1, nombre: 'Nueva', tipo_antena: 'omni', redes_ipv4_ids: [2] })
        expect(!ajena.ok && codigoProblema(ajena.problema)).toBe('red_de_otro_punto')
        const nueva = await usePuntosAcceso().crearAntena({ router_id: 1, nombre: 'Nueva', tipo_antena: 'omni' })
        expect(nueva.ok && nueva.data.redes_ipv4).toEqual([])
    })

    it('mover: llevar una red que usa un servidor PPPoE es 422 y no cambia nada; automático mueve por pasos', async () => {
        const antes = await usePuntosAcceso().ver(101)
        expect(antes.ok).toBe(true)
        if (!antes.ok) {
            return
        }
        const enUso = await usePuntosAcceso().moverRouter(101, { version: antes.data.version, router_id: 2, rango: 'mover_red', motivo: 'Cambio de torre' }, nuevaClaveIdempotencia())
        expect(!enUso.ok && codigoProblema(enUso.problema)).toBe('red_en_uso')
        const sigue = await usePuntosAcceso().ver(101)
        expect(sigue.ok && sigue.data.router_id).toBe(1)

        const r = await usePuntosAcceso().moverRouter(101, { version: antes.data.version, router_id: 2, rango: 'automatico', motivo: 'Cambio de torre' }, nuevaClaveIdempotencia())
        expect(r.ok && r.data.estado).toBe('en_curso')
        if (!r.ok) {
            return
        }
        let m = r.data
        for (let i = 0; i < 5 && m.estado === 'en_curso'; i++) {
            const leido = await usePuntosAcceso().movimiento(m.id)
            if (leido.ok) {
                m = leido.data
            }
        }
        // El servicio 4 falla (el router nuevo tiene dos servidores PPPoE) y el 6 queda con la IP pública pendiente.
        expect(m).toMatchObject({ estado: 'con_fallos', total: 4, movidos: 3, fallidos: 1, ip_publica_pendiente: 1 })
        const resumen = await useServicios().resumenIpPublicaPendiente()
        expect(resumen.ok && resumen.data.total).toBe(1)
        const lista = await usePuntosAcceso().movimientos(101)
        expect(lista.ok && lista.data.data[0]).toMatchObject({ id: m.id, de_router_nombre: 'RB-Centro', a_router_nombre: 'CCR-Mixco', estado: 'con_fallos' })
        const otra = await usePuntosAcceso().reintentarMovimiento(m.id)
        expect(otra.ok && otra.data).toMatchObject({ estado: 'en_curso', fallidos: 0, pendientes: 1 })
    })
})
