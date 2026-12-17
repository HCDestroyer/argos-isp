import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { h } from 'vue'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import ListaFija from '~/components/ListaFija.vue'
import PaginacionCursor from '~/components/PaginacionCursor.vue'

/**
 * Patrón de lista fija (decisión del PM del 16 dic, `Aud1216Listas`): búsqueda y filtros quietos,
 * filas con su propio scroll, «Filtros (n)» en el teléfono y «Ver 25 / 50 / 100» recordado por
 * usuario y por lista.
 */
describe('lista fija · «Ver 25 / 50 / 100»', () => {
    afterEach(() => {
        window.localStorage.clear()
    })

    it('50 de fábrica; recuerda la elección por usuario y por lista', () => {
        expect(leerLimiteLista(7, 'clientes')).toBe(50)
        guardarLimiteLista(7, 'clientes', 100)
        expect(leerLimiteLista(7, 'clientes')).toBe(100)
        // Otra lista y otro usuario no la heredan.
        expect(leerLimiteLista(7, 'facturas')).toBe(50)
        expect(leerLimiteLista(8, 'clientes')).toBe(50)
        // Sin usuario no se guarda nada.
        const antes = window.localStorage.length
        guardarLimiteLista(null, 'clientes', 25)
        expect(window.localStorage.length).toBe(antes)
    })

    it('un valor guardado que no es 25, 50 ni 100 vuelve a 50', () => {
        window.localStorage.setItem(claveLimiteLista(7, 'clientes'), '500')
        expect(leerLimiteLista(7, 'clientes')).toBe(50)
        window.localStorage.setItem(claveLimiteLista(7, 'clientes'), 'abc')
        expect(leerLimiteLista(7, 'clientes')).toBe(50)
    })

    it('la paginación muestra «Ver» solo con límite, marca el elegido y avisa el cambio', async () => {
        const sin = await mountSuspended(PaginacionCursor, { props: { pagina: 1, hayAnterior: false, haySiguiente: true, filas: 20 } })
        expect(sin.find('[data-prueba="ver-limite"]').exists()).toBe(false)
        expect(sin.find('[data-prueba="paginacion-texto"]').text()).not.toContain('hay más')

        const con = await mountSuspended(PaginacionCursor, { props: { pagina: 2, hayAnterior: true, haySiguiente: true, filas: 50, limite: 50 } })
        const ver = con.find('[data-prueba="ver-limite"]')
        expect(ver.exists()).toBe(true)
        const botones = ver.findAll('button')
        expect(botones.map(b => b.text())).toEqual(['25', '50', '100'])
        expect(botones.map(b => b.attributes('aria-pressed'))).toEqual(['false', 'true', 'false'])
        // Sin total en la API: «hay más» mientras exista otra página.
        expect(con.find('[data-prueba="paginacion-texto"]').text()).toContain('hay más')

        await botones[2]!.trigger('click')
        expect(con.emitted('update:limite')).toEqual([[100]])
        // Volver a elegir el mismo no recarga.
        await botones[1]!.trigger('click')
        expect(con.emitted('update:limite')).toHaveLength(1)
    })
})

describe('lista fija · estructura', () => {
    it('búsqueda, filtros, chips, filas y pie en su lugar; «Filtros (n)» pliega los filtros en el teléfono', async () => {
        const lista = await mountSuspended(ListaFija, {
            props: { filtrosActivos: 2 },
            slots: {
                encima: () => h('div', { 'data-prueba': 'encima' }, 'Contadores'),
                busqueda: () => h('div', { 'data-prueba': 'busqueda' }, 'Buscar'),
                filtros: () => h('div', { 'data-prueba': 'accesos' }, 'Todos'),
                panel: () => h('div', { 'data-prueba': 'panel' }, 'Zona'),
                chips: () => h('div', { 'data-prueba': 'chips' }, 'Zona: Centro'),
                default: () => h('div', { 'data-prueba': 'tabla' }, 'Filas'),
                pie: () => h('div', { 'data-prueba': 'pie' }, 'Página 1'),
            },
        })
        for (const parte of ['encima', 'busqueda', 'accesos', 'panel', 'chips', 'tabla', 'pie']) {
            expect(lista.find(`[data-prueba="${parte}"]`).exists(), parte).toBe(true)
        }
        // Las filas van en el único contenedor que crece y desplaza; la barra no se encoge.
        expect(lista.find('[data-prueba="lista-fija-filas"]').classes()).toEqual(expect.arrayContaining(['min-h-0', 'flex-1']))
        expect(lista.find('[data-prueba="lista-fija-barra"]').classes()).toContain('shrink-0')

        const boton = lista.find('[data-prueba="filtros-telefono"]')
        expect(boton.text()).toBe('Filtros (2)')
        expect(boton.attributes('aria-expanded')).toBe('false')
        expect(boton.attributes('aria-controls')).toBe('lista-fija-accesos lista-fija-filtros')
        // Plegados en el teléfono (`hidden`), visibles desde `sm`.
        const accesos = lista.find('#lista-fija-accesos')
        expect(accesos.classes()).toEqual(expect.arrayContaining(['hidden', 'sm:flex']))
        await boton.trigger('click')
        expect(boton.attributes('aria-expanded')).toBe('true')
        expect(lista.find('#lista-fija-accesos').classes()).toContain('flex')
        expect(lista.find('#lista-fija-filtros').classes()).toContain('block')
    })

    it('sin filtros no hay botón «Filtros»; sin filtros puestos dice solo «Filtros»', async () => {
        const sola = await mountSuspended(ListaFija, { slots: { busqueda: () => h('span', 'Buscar'), default: () => h('span', 'Filas') } })
        expect(sola.find('[data-prueba="filtros-telefono"]').exists()).toBe(false)
        const conFiltros = await mountSuspended(ListaFija, { slots: { filtros: () => h('span', 'Todos'), default: () => h('span', 'Filas') } })
        expect(conFiltros.find('[data-prueba="filtros-telefono"]').text()).toBe('Filtros')
    })
})

describe('lista de clientes · filas por página', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
    })

    it('pide a la API el límite elegido', async () => {
        const pagina25 = await useClientes().listar({ limit: 25 })
        expect(pagina25.ok && pagina25.data.data).toHaveLength(25)
        expect(pagina25.ok && pagina25.data.nextCursor).toBeTruthy()
        const pagina50 = await useClientes().listar({ limit: 50 })
        expect(pagina50.ok && pagina50.data.nextCursor).toBeFalsy()
    })
})
