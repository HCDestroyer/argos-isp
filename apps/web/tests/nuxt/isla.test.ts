import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, reactive } from 'vue'

/**
 * Isla dinámica (PM, 3 dic 2026): `useIsla` y los registros de cambios, selección y proceso. Las
 * pantallas y sus estados en el navegador se prueban en `tests/e2e/isla-dinamica.spec.ts`.
 */
describe('isla dinámica', () => {
    it('cuenta los cambios por campo y escribe el texto en singular o plural', () => {
        expect(contarCambios({ a: 1, b: 'x', c: [1] }, { a: 1, b: 'y', c: [2] })).toBe(2)
        expect(contarCambios({ a: 1 }, null)).toBe(0)
        expect(textoCambios(1)).toBe('1 cambio sin guardar')
        expect(textoCambios(3)).toBe('3 cambios sin guardar')
    })

    it('el 409 de versión dice que otro usuario lo cambió; el 422, que se revisen los campos', () => {
        expect(mensajeIsla({ type: 'urn:argos:version_conflicto', title: 'Conflicto de versión', status: 409 })).toBe('No se guardó: otro usuario lo cambió')
        expect(mensajeIsla({ type: 'about:blank', title: 'Datos inválidos', status: 422 })).toBe('No se guardó: revisa los campos marcados')
        expect(mensajeIsla({ type: 'about:blank', title: 'Error', status: 500, detail: 'Sin conexión' })).toBe('No se guardó: Sin conexión')
    })

    it('cambios: guardar con «Deshacer», error con el mensaje y descartar', async () => {
        const datos = reactive({ nombre: 'A' })
        let respuesta: ResultadoGuardarIsla = { ok: false, mensaje: 'No se guardó: otro usuario lo cambió' }
        let deshecho = false
        const Prueba = defineComponent({
            setup() {
                useCambiosIsla({
                    cantidad: () => contarCambios(datos, { nombre: 'A' }),
                    guardar: async () => respuesta,
                    descartar: () => {
                        datos.nombre = 'A'
                    },
                    vigilar: () => datos,
                })
                return () => h('form', [h('input', { 'data-prueba': 'campo' })])
            },
        })
        const vista = await mountSuspended(Prueba, { attachTo: document.body })
        const { estado } = useIsla()
        expect(estado.cambios?.cantidad).toBe(0)
        // Lo que cambia la pantalla sola (al cargar) no cuenta: sin tocar nada no hay cambios.
        datos.nombre = 'B'
        await nextTick()
        expect(estado.cambios?.cantidad).toBe(0)
        // Al escribir en el formulario, sí.
        document.querySelector('[data-prueba="campo"]')!.dispatchEvent(new Event('input', { bubbles: true }))
        await nextTick()
        expect(estado.cambios?.cantidad).toBe(1)

        await estado.cambios!.guardar()
        expect(estado.cambios?.fase).toBe('error')
        expect(estado.cambios?.mensaje).toBe('No se guardó: otro usuario lo cambió')
        // Al tocar algo, vuelve a «Guardar».
        datos.nombre = 'C'
        await nextTick()
        expect(estado.cambios?.fase).toBe('editando')

        respuesta = { ok: true, deshacer: async () => {
            deshecho = true
            return { ok: true, data: null }
        } }
        await estado.cambios!.guardar()
        expect(estado.aviso?.tipo).toBe('guardado')
        expect(estado.aviso?.deshacer).toBeTypeOf('function')
        await estado.aviso!.deshacer!()
        expect(deshecho).toBe(true)
        expect(estado.aviso?.texto).toBe('Se deshizo el cambio')

        estado.cambios!.descartar()
        await nextTick()
        expect(datos.nombre).toBe('A')
        expect(estado.cambios?.cantidad).toBe(0)
        vista.unmount()
    })

    it('selección: aparece con elementos elegidos y se va al quitarlos', async () => {
        const elegidos = reactive<number[]>([])
        const Prueba = defineComponent({
            setup() {
                useSeleccionIsla(() => (elegidos.length ? { texto: `${elegidos.length} seleccionados`, acciones: [], quitar: () => elegidos.splice(0) } : null))
                return () => h('div')
            },
        })
        const vista = await mountSuspended(Prueba)
        const { estado } = useIsla()
        expect(estado.selecciones).toHaveLength(0)
        elegidos.push(1, 2)
        await nextTick()
        expect(estado.selecciones.at(-1)?.datos.texto).toBe('2 seleccionados')
        estado.selecciones.at(-1)!.datos.quitar()
        await nextTick()
        expect(estado.selecciones).toHaveLength(0)
        vista.unmount()
    })

    it('proceso largo: corre, termina con su resultado y «Ver»; un error deja «Reintentar»', async () => {
        const { estado, cerrarProceso } = useIsla()
        iniciarProcesoIsla({
            texto: 'Generando facturas…',
            tarea: async () => ({ ok: true, data: 412 }),
            resultado: n => `Listo · ${n} facturas emitidas`,
            ver: { etiqueta: 'Ver facturas', to: '/facturas' },
        })
        expect(estado.proceso?.estado).toBe('corriendo')
        await flushPromises()
        expect(estado.proceso).toMatchObject({ estado: 'listo', resultado: 'Listo · 412 facturas emitidas', ver: { to: '/facturas' } })
        cerrarProceso()
        expect(estado.proceso).toBeNull()

        iniciarProcesoIsla({
            texto: 'Generando facturas…',
            tarea: async () => ({ ok: false, problema: { type: 'about:blank', title: 'Error', status: 500, detail: 'Sin conexión' } }),
            resultado: () => '',
        })
        await flushPromises()
        expect(estado.proceso?.estado).toBe('error')
        expect(estado.proceso?.resultado).toBe('No se pudo: Sin conexión')
        expect(estado.proceso?.reintentar).toBeTypeOf('function')
        cerrarProceso()
    })
})
