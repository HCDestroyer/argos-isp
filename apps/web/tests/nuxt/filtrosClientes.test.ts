import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'

describe('filtros de clientes · URL y parámetros de la API', () => {
    it('lee la URL e ignora lo que no entiende', () => {
        const filtros = leerFiltrosClientes({
            q: 'pérez',
            zona: ['3', 'x', '5'],
            estado: ['suspendido', 'cortado'],
            router: 'abc',
            plan: '-2',
            deuda: '1',
            promesa: 'no',
            saldo_min: '300',
            saldo_max: '1e3',
            deuda_min: '61',
            alta_desde: '2026-01-01',
            alta_hasta: '01/02/2026',
            correo: '0',
            paga: ['caja', 'cheque'],
            dato: 'Tipo Vivienda',
        })
        expect(filtros).toEqual({
            ...FILTROS_CLIENTES_VACIOS,
            q: 'pérez',
            zonas: [3, 5],
            estados: ['suspendido'],
            conDeuda: true,
            saldoMin: '300',
            deudaDiasMin: 61,
            altaDesde: '2026-01-01',
            correo: false,
            metodos: ['caja'],
        })
        expect(leerFiltrosClientes({ estado: 'cortado' }).estados).toEqual([])
    })

    it('ida y vuelta por la URL sin perder criterios', () => {
        const filtros: EstadoFiltrosClientes = {
            ...filtrosClientesVacios(),
            q: ' ana ',
            direccion: 'aldea el rosario',
            direccionEn: 'servicio',
            zonas: [2, 4],
            estados: ['limitado', 'suspendido'],
            tipos: ['cable'],
            routerId: 1,
            planId: 4,
            saldoMin: '300',
            deudaDiasMin: 61,
            conDeuda: true,
            promesa: false,
            metodos: ['deposito'],
            telefono: true,
            clienteDesde: '2025-01-01',
            campo: 'tipo_vivienda',
            campoValor: 'propia',
            nitInvalido: true,
            empresas: [2],
        }
        const query = queryFiltrosClientes(filtros)
        expect(query).toEqual({
            q: 'ana', dir: 'aldea el rosario', dir_en: 'servicio', zona: ['2', '4'], router: '1', estado: ['limitado', 'suspendido'], tipo: ['cable'], plan: '4',
            saldo_min: '300', deuda_min: '61', deuda: '1', promesa: '0', paga: ['deposito'], tel: '1', desde: '2025-01-01', dato: 'tipo_vivienda', dato_valor: 'propia',
            nit_invalido: '1', empresa: ['2'],
        })
        expect(leerFiltrosClientes(query)).toEqual({ ...filtros, q: 'ana' })
        expect(queryFiltrosClientes(filtrosClientesVacios())).toEqual({})
    })

    it('manda los nombres del contrato y no manda banderas apagadas', () => {
        expect(filtrosApiClientes({ ...filtrosClientesVacios(), estados: ['suspendido'], routerId: 1, planId: 2, conDeuda: true, zonas: [3], saldoMax: '500', correo: false }))
            .toEqual({ estados_servicio: ['suspendido'], router_id: 1, plan_id: 2, con_deuda_vencida: true, zonas: [3], saldo_max: '500', con_correo: false })
        const apagadas = filtrosApiClientes(filtrosClientesVacios())
        expect(apagadas).toEqual({})
        expect('con_deuda_vencida' in apagadas).toBe(false)
        expect('con_promesa_activa' in apagadas).toBe(false)
        // Una sola letra en la dirección no se manda (la API pide al menos 2).
        expect(filtrosApiClientes({ ...filtrosClientesVacios(), direccion: 'a' })).toEqual({})
    })

    it('búsqueda guardada: los criterios de la API vuelven a los mismos filtros', () => {
        const filtros: EstadoFiltrosClientes = { ...filtrosClientesVacios(), direccion: '5a calle', zonas: [1], estados: ['suspendido'], alDia: true, promesa: true, metodos: ['caja'], posiblesDuplicados: true }
        expect(filtrosDesdeCriterios({ ...filtrosApiClientes(filtros) })).toEqual(filtros)
        // Formas viejas de un solo valor también se entienden.
        expect(filtrosDesdeCriterios({ zona_id: 3, estado_servicio: 'activo', basura: 'x' })).toMatchObject({ zonas: [3], estados: ['activo'] })
    })

    it('cuenta los criterios sin contar la búsqueda y los describe como chips', () => {
        expect(contarFiltrosClientes({ ...filtrosClientesVacios(), q: 'ana' })).toBe(0)
        expect(hayFiltrosClientes({ ...filtrosClientesVacios(), q: 'ana' })).toBe(true)
        expect(contarFiltrosClientes({ ...filtrosClientesVacios(), zonas: [1, 2], conDeuda: true, promesa: true })).toBe(3)
        expect(hayFiltrosClientes({ ...filtrosClientesVacios(), q: '   ' })).toBe(false)

        const nombres: NombresCriterios = { zona: id => (id === 1 ? 'El Rosario' : 'San Pedro'), router: String, plan: String, empresa: String, campo: c => c }
        const chips = criteriosClientes({ ...filtrosClientesVacios(), direccion: 'aldea el rosario', zonas: [1, 2], estados: ['suspendido'], saldoMin: '300', deudaDiasMin: 61, correo: false }, nombres)
        expect(chips.map(c => [c.etiqueta, c.valor])).toEqual([
            ['Dirección', '«aldea el rosario»'],
            ['Zona', 'El Rosario o San Pedro'],
            ['Estado', 'Suspendido'],
            ['Saldo', '≥ Q 300'],
            ['Deuda', '+60 días'],
            ['Correo', 'sin correo'],
        ])
        const sinZona = { ...filtrosClientesVacios(), zonas: [1, 2] }
        chips[1]?.quitar(sinZona)
        expect(sinZona.zonas).toEqual([])
    })

    it('tramos de antigüedad de la deuda ↔ días', () => {
        expect(rangoDeTramos(['61-90', '90+'])).toEqual({ min: 61, max: null })
        expect(rangoDeTramos(['1-30'])).toEqual({ min: 1, max: 30 })
        expect(rangoDeTramos([])).toEqual({ min: null, max: null })
        expect(tramosDeudaElegidos({ deudaDiasMin: 61, deudaDiasMax: null })).toEqual(['61-90', '90+'])
        expect(tramosDeudaElegidos({ deudaDiasMin: null, deudaDiasMax: null })).toEqual([])
    })

    it('resalta sin tildes ni mayúsculas y por partes', () => {
        const partes = partesResaltadas('5ta. Calle 0-41, Zona 1', '5a calle zona')
        expect(partes.filter(p => p.resaltado).map(p => p.texto)).toEqual(['5', 'Calle', 'Zona'])
        expect(partesResaltadas('Aldea El Rosario, lote 14', 'aldea el rosario').filter(p => p.resaltado).map(p => p.texto)).toEqual(['Aldea El Rosario'])
        expect(partesResaltadas('Pérez', 'perez')).toEqual([{ texto: 'Pérez', resaltado: true }])
        expect(partesResaltadas('Sin nada', '')).toEqual([{ texto: 'Sin nada', resaltado: false }])
    })

    it('pestañas: Todos, Suspendidos, Con deuda, Al día y Con promesa', () => {
        const base: EstadoFiltrosClientes = { ...filtrosClientesVacios(), zonas: [2] }
        expect(accesoRapidoClientes(base)).toBe('todos')

        const cortados = aplicarAccesoRapidoClientes(base, 'cortados')
        expect(cortados).toMatchObject({ estados: ['suspendido'], conDeuda: false, zonas: [2] })
        expect(accesoRapidoClientes(cortados)).toBe('cortados')

        const deuda = aplicarAccesoRapidoClientes(cortados, 'deuda')
        expect(deuda).toMatchObject({ estados: [], conDeuda: true, zonas: [2] })
        expect(accesoRapidoClientes(deuda)).toBe('deuda')

        expect(accesoRapidoClientes({ ...base, estados: ['activo'] })).toBeNull()
        expect(aplicarAccesoRapidoClientes(deuda, 'todos')).toMatchObject({ estados: [], conDeuda: false, zonas: [2] })

        const alDia = aplicarAccesoRapidoClientes(filtrosClientesVacios(), 'al_dia')
        expect(accesoRapidoClientes(alDia)).toBe('al_dia')
        expect(filtrosApiClientes(alDia)).toEqual({ con_deuda_vencida: false })
        expect(queryFiltrosClientes(alDia)).toEqual({ al_dia: '1' })
        expect(leerFiltrosClientes({ al_dia: '1', deuda: '1' })).toMatchObject({ alDia: true, conDeuda: false })

        const promesa = aplicarAccesoRapidoClientes(alDia, 'promesa')
        expect(promesa).toMatchObject({ alDia: false, promesa: true })
        expect(accesoRapidoClientes(promesa)).toBe('promesa')
        expect(accesoRapidoClientes({ ...promesa, conDeuda: true })).toBeNull()
    })
})

describe('filtros de clientes · contra los fixtures', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
    })

    afterEach(() => {
        sesionFixture(null)
    })

    async function ids(filtros: EstadoFiltrosClientes): Promise<number[]> {
        const resultado = await useClientes().listar({ ...filtrosApiClientes(filtros), limit: 200 })
        expect(resultado.ok).toBe(true)
        return resultado.ok ? resultado.data.data.map(c => c.id).sort((a, b) => a - b) : []
    }

    it('"Cortados" trae solo clientes con un servicio suspendido', async () => {
        const cortados = await ids({ ...filtrosClientesVacios(), estados: ['suspendido'] })
        expect(cortados).toEqual([2, 12, 22])
    })

    it('"Con deuda" trae clientes con avisos vencidos y combina con estado', async () => {
        const todos = await ids(filtrosClientesVacios())
        const conDeuda = await ids({ ...filtrosClientesVacios(), conDeuda: true })
        expect(conDeuda.length).toBeGreaterThan(0)
        expect(conDeuda.length).toBeLessThan(todos.length)
        const cortadosConDeuda = await ids({ ...filtrosClientesVacios(), estados: ['suspendido'], conDeuda: true })
        expect(cortadosConDeuda.every(id => conDeuda.includes(id))).toBe(true)
    })

    it('con promesa activa', async () => {
        expect(await ids({ ...filtrosClientesVacios(), promesa: true })).toEqual([8, 12])
    })

    it('servicios: zona y deuda vencida', async () => {
        const deZona = new Set(await ids({ ...filtrosClientesVacios(), zonas: [3] }))
        const conDeuda = new Set(await ids({ ...filtrosClientesVacios(), conDeuda: true }))
        const resultado = await useServicios().listar({ zona_id: 3, con_deuda_vencida: true, limit: 200 })
        expect(resultado.ok).toBe(true)
        const servicios = resultado.ok ? resultado.data.data : []
        expect(servicios.length).toBeGreaterThan(0)
        expect(servicios.every(s => deZona.has(s.cliente_id) && conDeuda.has(s.cliente_id))).toBe(true)
    })

    it('la caja encuentra por dirección sin tildes ni mayúsculas y dice por qué', async () => {
        const resultado = await useClientes().listar({ q: 'SECTOR b', limit: 200 })
        expect(resultado.ok).toBe(true)
        const filas = resultado.ok ? resultado.data.data : []
        expect(filas.length).toBeGreaterThan(0)
        for (const fila of filas) {
            expect(fila.coincidencias?.some(c => c.campo === 'direccion' && /sector B/.test(c.texto))).toBe(true)
            expect(fila.servicios_resumen).toBeDefined()
        }
        expect(resultado.ok && resultado.data.factura_exacta).toBeNull()
    })

    it('número de factura: la fila dice «Factura» y la factura exacta sale arriba', async () => {
        const factura = bd.facturas.find(f => f.estado !== 'anulada')!
        Object.assign(factura, { fel_serie: 'A', fel_numero: '4512' })
        for (const texto of ['4512', 'A-4512', 'FAC-A 004512']) {
            const resultado = await useClientes().listar({ q: texto, limit: 50 })
            expect(resultado.ok).toBe(true)
            if (resultado.ok) {
                expect(resultado.data.factura_exacta).toEqual({ id: factura.id, numero: 'A 004512', cliente_id: factura.cliente_id })
                const fila = resultado.data.data.find(c => c.id === factura.cliente_id)
                expect(fila?.coincidencias).toContainEqual({ campo: 'factura', etiqueta: 'Factura', texto: 'A 004512', servicio_id: null, factura_id: factura.id })
            }
        }
    })

    it('contar da el mismo número que la lista, y saldo y antigüedad filtran', async () => {
        const filtros = { ...filtrosClientesVacios(), conDeuda: true }
        const conteo = await useClientes().contar(filtrosApiClientes(filtros))
        expect(conteo.ok && conteo.data).toBe((await ids(filtros)).length)

        const conSaldo = await ids({ ...filtrosClientesVacios(), saldoMin: '0.01' })
        expect(conSaldo.length).toBeGreaterThan(0)
        const resultado = await useClientes().listar({ saldo_min: '0.01', limit: 200 })
        expect(resultado.ok && resultado.data.data.every(c => Number(c.saldo) > 0)).toBe(true)
        expect((await ids({ ...filtrosClientesVacios(), saldoMin: '99999999' }))).toEqual([])
    })

    it('búsquedas guardadas: guardar, la mía primero, renombrar con versión y borrar', async () => {
        const api = useBusquedasGuardadas()
        const guardada = await api.guardar({ lista: 'clientes', nombre: 'Suspendidos de zona 3', criterios: { estados_servicio: ['suspendido'], zonas: [3], limit: 50 }, compartida: true }, nuevaClaveIdempotencia())
        expect(guardada.ok).toBe(true)
        if (!guardada.ok) {
            return
        }
        expect(guardada.data.criterios).toEqual({ estados_servicio: ['suspendido'], zonas: [3] })
        const repetida = await api.guardar({ lista: 'clientes', nombre: 'suspendidos de zona 3', criterios: {}, compartida: false }, nuevaClaveIdempotencia())
        expect(!repetida.ok && repetida.problema.status).toBe(409)

        const lista = await api.listar()
        expect(lista.ok && lista.data.filter(b => b.propia).map(b => b.nombre)).toEqual(['Con deuda y sin correo', 'Suspendidos de zona 3'])
        expect(lista.ok && lista.data.find(b => !b.propia)?.usuario_nombre).toBe('Karla Ruiz')

        const renombrada = await api.renombrar(guardada.data, 'Cortados zona 3')
        expect(renombrada.ok && renombrada.data.version).toBe(2)
        const vieja = await api.renombrar(guardada.data, 'Otro')
        expect(!vieja.ok && vieja.problema.status).toBe(409)
        if (renombrada.ok) {
            expect((await api.eliminar(renombrada.data)).ok).toBe(true)
        }
    })
})
