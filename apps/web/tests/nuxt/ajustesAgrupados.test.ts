import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import UApp from '@nuxt/ui/components/App.vue'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import PaginaBancos from '~/pages/configuracion/bancos.vue'
import PaginaPortal from '~/pages/configuracion/portal-cliente.vue'
import PaginaRespaldos from '~/pages/configuracion/respaldos/index.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Ajustes agrupados (tableros Bancos, PortalCliente y Respaldos, aprobados por el PM el 13 dic 2026):
 * las rutas viejas llevan a la pestaña con su consulta, Bancos desde Empresas, una pestaña sin
 * permiso no aparece, y Respaldos con su lista, sus estados, «Hacer respaldo ahora» (nivel 0),
 * descargar (nivel 1) y borrar (nivel 3: motivo y clave). Errores visibles, nunca datos inventados.
 */
function enApp(componente: Component) {
    return defineComponent({ render: () => h(UApp, null, { default: () => h(componente) }) })
}

const montadas: { unmount: () => void }[] = []

async function montar(componente: Component, route: string) {
    const vista = await mountSuspended(enApp(componente), { route, attachTo: document.body })
    montadas.push(vista)
    await flushPromises()
    return vista
}

function enBody(prueba: string): HTMLElement | null {
    return document.body.querySelector<HTMLElement>(`[data-prueba="${prueba}"]`)
}

function boton(texto: string): HTMLButtonElement | undefined {
    return [...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === texto)
}

async function escribir(selector: string, valor: string) {
    const campo = document.body.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)
    if (!campo) {
        throw new Error(`Sin campo ${selector}`)
    }
    campo.value = valor
    campo.dispatchEvent(new Event('input'))
    await flushPromises()
}

beforeEach(async () => {
    reiniciarFixtures()
    sesionFixture('fixture-admin')
    useUsuarioActual().value = meAdmin
    await flushPromises()
    useEmpresaActiva().eleccion.value = 1
})

afterEach(() => {
    sesionFixture(null)
    useUsuarioActual().value = null
    useEmpresaActiva().eleccion.value = null
    localStorage.clear()
    for (const vista of montadas.splice(0)) {
        vista.unmount()
    }
    document.body.innerHTML = ''
})

describe('rutas viejas de Ajustes', () => {
    it('llevan a la pestaña nueva y conservan la consulta (empresa, corrida)', () => {
        expect(destinoRutaVieja('/configuracion/cuentas-bancarias', { empresa: '2' })).toEqual({ path: '/configuracion/bancos', query: { empresa: '2', pestana: 'cuentas' } })
        expect(destinoRutaVieja('/configuracion/bancos-origen', {})).toEqual({ path: '/configuracion/bancos', query: { pestana: 'origen' } })
        expect(destinoRutaVieja('/configuracion/portal-contrasena', {})).toEqual({ path: '/configuracion/portal-cliente', query: { pestana: 'contrasena' } })
        expect(destinoRutaVieja('/configuracion/nodos-portal/', {})).toEqual({ path: '/configuracion/portal-cliente', query: { pestana: 'nodos' } })
        expect(destinoRutaVieja('/configuracion/importar', {})).toEqual({ path: '/configuracion/respaldos', query: { pestana: 'importar' } })
        // Una corrida (o la que sigue en curso desde la isla) va directo al asistente.
        expect(destinoRutaVieja('/configuracion/importar', { corrida: '7' })).toEqual({ path: '/configuracion/respaldos/importar', query: { corrida: '7' } })
        expect(destinoRutaVieja('/configuracion/bancos', {})).toBeNull()
    })

    it('la navegación a una ruta vieja termina en la nueva sin dejarla en el historial', async () => {
        await montar(PaginaBancos, '/configuracion/bancos')
        await useRouter().push('/configuracion/cuentas-bancarias?empresa=1')
        await esperar(() => expect(useRoute().fullPath).toBe('/configuracion/bancos?empresa=1&pestana=cuentas'))
    })

    it('Empresas › «Cuentas bancarias» abre Bancos › Cuentas propias con la empresa', () => {
        expect(SECCIONES_EMPRESA.cuentas_bancarias).toMatchObject({ ruta: '/configuracion/bancos?pestana=cuentas', conEmpresa: true })
    })
})

describe('Bancos', () => {
    it('dos pestañas; «Bancos de origen» con su leyenda y «Para todas las empresas»', async () => {
        await montar(PaginaBancos, '/configuracion/bancos?pestana=origen')
        await esperar(() => expect(enBody('bancos-origen')).not.toBeNull())
        expect(enBody('pestanas-ajuste')?.textContent).toMatch(/Cuentas propias.*Bancos de origen/)
        expect(document.body.textContent).toContain('Para todas las empresas')
        expect(enBody('leyenda-bancos')?.textContent).toContain('oculto en esta empresa')
        expect(enBody('nota-configuracion')?.textContent).toContain('El catálogo es uno para todas las empresas')
        expect(enBody('agregar-banco')).not.toBeNull()
    })

    it('desde Empresas: la empresa fija, «Vienes de Empresas» y «Volver a Empresas»', async () => {
        await montar(PaginaBancos, '/configuracion/bancos?pestana=cuentas&empresa=1')
        await esperar(() => expect(document.body.querySelector('[data-cuenta]')).not.toBeNull())
        const nombre = bd.empresas.find(e => e.id === 1)?.nombre_comercial ?? ''
        expect(enBody('vienes-de-empresas')?.textContent).toContain(`Vienes de Empresas › ${nombre}.`)
        expect(enBody('vienes-de-empresas')?.querySelector('a')?.getAttribute('href')).toBe('/configuracion/empresas/resumen?empresa=1')
        expect(enBody('empresa-ajuste-fija')?.textContent).toContain(nombre)
        expect(enBody('empresa-ajuste-selector')).toBeNull()
        expect(enBody('aviso-cuentas')?.textContent).toContain('Aquí depositan los clientes.')
    })

    it('si no se pueden leer las cuentas, error con «Reintentar» y ninguna fila', async () => {
        simularFalla('GET /api/v1/cuentas-bancarias', 503)
        await montar(PaginaBancos, '/configuracion/bancos')
        await esperar(() => expect(boton('Reintentar')).toBeDefined())
        expect(document.body.querySelector('[data-cuenta]')).toBeNull()
    })
})

describe('Portal del cliente', () => {
    it('con los dos permisos, dos pestañas y «Relacionado»', async () => {
        await montar(PaginaPortal, '/configuracion/portal-cliente')
        await esperar(() => expect(enBody('estado-contrasena-defecto')).not.toBeNull())
        expect(enBody('pestanas-ajuste')?.textContent).toMatch(/Contraseña del portal.*Nodos del portal/)
        expect(enBody('nota-configuracion')?.textContent).toContain('color y logo en Apariencia')
    })

    it('solo con nodos_portal.administrar: sin barra de pestañas y la tarjeta se llama «Nodos del portal»', async () => {
        useUsuarioActual().value = { ...meAdmin, roles: ['soporte'], permisos: ['nodos_portal.administrar'] }
        await montar(PaginaPortal, '/configuracion/portal-cliente?pestana=contrasena')
        await esperar(() => expect(enBody('tabla-nodos')).not.toBeNull())
        expect(enBody('pestanas-ajuste')).toBeNull()
        expect(enBody('titulo-pestana-unica')?.textContent?.trim()).toBe('Nodos del portal')
        expect(enBody('pestana-contrasena')).toBeNull()
    })

    it('revocar un nodo pide confirmar con su resumen (nivel 1)', async () => {
        await montar(PaginaPortal, '/configuracion/portal-cliente?pestana=nodos')
        await esperar(() => expect(document.body.querySelector('[data-nodo="portal-mixco"]')).not.toBeNull())
        document.body.querySelector<HTMLButtonElement>('[aria-label="Revocar el nodo portal-mixco"]')?.click()
        await esperar(() => expect(enBody('resumen-confirmacion')?.textContent).toContain('portal-mixco'))
        expect(document.body.textContent).toContain('¿Revocar el nodo portal-mixco?')
        boton('Revocar nodo')?.click()
        await esperar(() => expect(bd.nodosPortal.find(n => n.nombre === 'portal-mixco')?.revocado_en).not.toBeNull())
    })
})

describe('Respaldos e importación', () => {
    it('el servicio, el automático con su hora y la lista con estado, tamaño y dónde está', async () => {
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(enBody('tabla-respaldos')).not.toBeNull())
        expect(enBody('pestanas-ajuste')?.textContent).toMatch(/Respaldos.*Importar.*Exportar.*Pronto/)
        const servicio = enBody('servicio-respaldos')?.textContent ?? ''
        expect(servicio).toContain('Responde')
        expect(servicio).toContain('Cifrado con age')
        expect(servicio).toContain('Sí, copia remota')
        expect(servicio).toContain('14 días')
        expect(document.body.textContent).toContain('Automático, todos los días a las 21:13:')
        const filas = [...document.body.querySelectorAll<HTMLElement>('[data-respaldo]')]
        expect(filas).toHaveLength(7)
        const manual = document.body.querySelector('[data-respaldo="7"]')?.closest('tr')?.textContent ?? ''
        expect(manual).toContain('13 dic 2026')
        expect(manual).toContain('09:15')
        expect(manual).toContain('Ana Castillo')
        expect(manual).toContain('1.84 GB')
        expect(manual).toContain('Local y remoto')
        expect(document.body.querySelector('[data-respaldo="5"]')?.closest('tr')?.textContent).toContain('Solo local')
        expect(document.body.querySelector('[data-respaldo="4"]')?.closest('tr')?.textContent).toContain('Sin espacio libre')
        expect(document.body.querySelector('[data-respaldo="1"]')?.closest('tr')?.textContent).toContain('No se descarga')
        expect(enBody('nota-configuracion')?.textContent).toContain('Solo el admin ve, pide, descarga y borra respaldos.')
    })

    it('sin hora del servicio dice «una vez al día»', async () => {
        bd.servicioRespaldos.hora_diaria = null
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(document.body.textContent).toContain('Automático, una vez al día:'))
    })

    it('«Hacer respaldo ahora» sin confirmar: queda en curso y el botón se apaga con el motivo', async () => {
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(enBody('respaldar-ahora')?.hasAttribute('disabled')).toBe(false))
        enBody('respaldar-ahora')?.click()
        await esperar(() => expect(bd.respaldos.some(r => r.origen === 'manual' && r.estado === 'en_curso')).toBe(true))
        await esperar(() => expect(enBody('motivo-sin-respaldar')?.textContent).toBe('Ya hay un respaldo manual en curso'))
        expect(enBody('respaldar-ahora')?.hasAttribute('disabled')).toBe(true)
        expect(document.body.querySelector('[data-estado="en_curso"]')).not.toBeNull()
    })

    it('con el servicio caído: alerta con «Reintentar», la última lista y los botones apagados', async () => {
        bd.servicioRespaldos.disponible = false
        bd.servicioRespaldos.error = 'El agente no respondió'
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(enBody('respaldos-sin-servicio')).not.toBeNull())
        expect(enBody('respaldos-sin-servicio')?.textContent).toContain('La lista es la última conocida')
        expect(enBody('servicio-respaldos')).toBeNull()
        expect(enBody('motivo-sin-respaldar')?.textContent).toBe('El servicio no responde')
        expect(enBody('respaldar-ahora')?.hasAttribute('disabled')).toBe(true)
        expect([...document.body.querySelectorAll('[data-prueba="descargar-respaldo"]')].every(b => b.hasAttribute('disabled'))).toBe(true)
    })

    it('si la lista no se puede leer: «Reintentar» y ni lista ni estado del servicio', async () => {
        simularFalla('GET /api/v1/respaldos', 503)
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(enBody('respaldos-error')).not.toBeNull())
        expect(boton('Reintentar')).toBeDefined()
        expect(enBody('tabla-respaldos')).toBeNull()
        expect(enBody('servicio-respaldos')).toBeNull()
        expect(enBody('respaldar-ahora')?.hasAttribute('disabled')).toBe(true)
    })

    it('vacío: «Aún no hay respaldos» con «Hacer respaldo ahora»', async () => {
        bd.respaldos = []
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(enBody('respaldos-vacio')?.textContent).toContain('Aún no hay respaldos'))
    })

    it('descargar pide confirmar con resumen y consecuencia (nivel 1)', async () => {
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(enBody('descargar-respaldo')).not.toBeNull())
        enBody('descargar-respaldo')?.click()
        await esperar(() => expect(enBody('resumen-confirmacion')?.textContent).toContain('SHA-256'))
        expect(document.body.textContent).toContain('¿Descargar el respaldo del 13 dic 2026 · 09:15?')
        expect(enBody('efecto-confirmacion')?.textContent).toContain('no trae el .env')
        expect(boton('Descargar 1.84 GB')).toBeDefined()
    })

    it('borrar un manual: nivel 3 con motivo y la clave escrita; los automáticos no se borran', async () => {
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(document.body.querySelector('[data-respaldo="7"]')).not.toBeNull())
        // El detalle de un automático no ofrece Borrar.
        ;(document.body.querySelector('[data-respaldo="6"]')?.closest('tr') as HTMLElement | null)?.click()
        await esperar(() => expect(enBody('detalle-respaldo')).not.toBeNull())
        expect(enBody('detalle-borrar')).toBeNull()
        expect(enBody('detalle-respaldo')?.textContent).toContain('argosisp-20261213T031400Z')
        // El manual sí.
        ;(document.body.querySelector('[data-respaldo="7"]')?.closest('tr') as HTMLElement | null)?.click()
        await esperar(() => expect(enBody('detalle-borrar')).not.toBeNull())
        enBody('detalle-borrar')?.click()
        const clave = bd.respaldos.find(r => r.id === 7)?.clave ?? ''
        await esperar(() => expect(document.body.textContent).toContain('¿Borrar el respaldo manual del 13 dic 2026 · 09:15?'))
        expect(boton('Borrar respaldo')?.hasAttribute('disabled')).toBe(true)
        await escribir('[data-prueba="escribir-confirmar"] input, input[data-prueba="escribir-confirmar"]', clave)
        await escribir('textarea', 'Ya no hace falta: era antes de importar')
        boton('Borrar respaldo')?.click()
        await esperar(() => expect(bd.respaldos.find(r => r.id === 7)?.estado).toBe('borrado'))
        expect(bd.acciones.at(-1)).toMatchObject({ accion: 'respaldos.borrar', entrada: { confirmacion: clave, motivo: 'Ya no hace falta: era antes de importar' } })
        await esperar(() => expect(document.body.querySelector('[data-respaldo="7"]')).toBeNull())
    })

    it('Importar: los orígenes, «Antes de importar» y las corridas anteriores a la vista', async () => {
        await montar(PaginaRespaldos, '/configuracion/respaldos?pestana=importar')
        await esperar(() => expect(enBody('pestana-importar')).not.toBeNull())
        expect(document.body.querySelector('[data-origen="mikrowisp"]')?.getAttribute('href')).toBe('/configuracion/respaldos/importar?origen=mikrowisp')
        expect(enBody('empezar-importacion')?.getAttribute('href')).toBe('/configuracion/respaldos/importar')
        expect(document.body.textContent).toContain('Haz un respaldo')
        expect(enBody('corridas-lista')).not.toBeNull()
        expect(enBody('nota-configuracion')?.textContent).toContain('Una importación en curso sigue en la isla')
    })

    it('Exportar: «Próximamente», el botón apagado y ningún dato', async () => {
        await montar(PaginaRespaldos, '/configuracion/respaldos?pestana=exportar')
        await esperar(() => expect(enBody('pestana-exportar')).not.toBeNull())
        expect(document.body.textContent).toContain('Próximamente')
        expect(enBody('exportar-deshabilitado')?.hasAttribute('disabled')).toBe(true)
    })
})

describe('respaldos · textos', () => {
    it('tamaños, estados y dónde está como el tablero', () => {
        expect(formatearTamanoRespaldo(1_840_000_000)).toBe('1.84 GB')
        expect(formatearTamanoRespaldo(312_000_000)).toBe('312 MB')
        expect(formatearTamanoRespaldo(null)).toBe('—')
        expect(ubicacionRespaldo('solo_local')).toMatchObject({ etiqueta: 'Solo local', color: 'warning' })
        expect(ubicacionRespaldo(null)).toBeNull()
        expect(shaCorto('3f9a6c0e5d2b1a905d2b1a905d2b1a905d2b1a905d2b1a905d2b1a90b7d41c21e')).toBe('3f9a6c0e…b7d41c21e')
        const fallido = bd.respaldos.find(r => r.estado === 'fallido')
        expect(fallido && estadoRespaldo(fallido)).toMatchObject({ etiqueta: 'Falló', nota: 'Sin espacio libre en el servidor de respaldos' })
        expect(motivoSinRespaldarDe({ ...bd.servicioRespaldos, disponible: false }, [])).toBe('El servicio no responde')
        expect(motivoSinRespaldarDe(bd.servicioRespaldos, bd.respaldos)).toBeNull()
    })

    it('la ayuda sigue a la pestaña', () => {
        expect(claveAyudaDeRuta([{ path: '/configuracion/bancos' }], { pestana: 'origen' })).toBe('/configuracion/bancos?pestana=origen')
        expect(claveAyudaDeRuta([{ path: '/configuracion/bancos' }], {})).toBe('/configuracion/bancos')
        expect(claveAyudaDeRuta([{ path: '/configuracion/bancos' }], { pestana: 'nada' })).toBe('/configuracion/bancos')
    })
})
