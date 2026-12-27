import type { Schema } from '@argosisp/contracts'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import UApp from '@nuxt/ui/components/App.vue'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { conexionesDirectorio } from '~~/fixtures/directorio/datos'
import PaginaDirectorio from '~/pages/directorio.vue'
import PaginaAjustesDirectorio from '~/pages/configuracion/directorio.vue'
import PaginaZonas from '~/pages/configuracion/zonas.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Directorio de clientes (tableros `Dir*`, aprobados por el PM el 26 dic 2026; contrato Iris §16):
 * textos y estados, el buscador (solo al pulsar, un solo «Buscando…», agrupado por servidor, nunca
 * «no existe» con servidores sin responder), la vista rápida por nivel, las tres pestañas de Ajustes
 * (cada una lee lo suyo solo al abrirla) y Zonas con municipio. Fixtures tipados como la API.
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

/** Espera a que exista (vi.waitFor solo reintenta si la condición lanza). */
function aparece(selector: string): Promise<Element> {
    return esperar(() => {
        const elemento = document.body.querySelector(selector)
        if (!elemento) {
            throw new Error(`Todavía no aparece ${selector}`)
        }
        return elemento
    })
}

function enBody(prueba: string): HTMLElement | null {
    return document.body.querySelector<HTMLElement>(`[data-prueba="${prueba}"]`)
}

async function escribir(prueba: string, valor: string) {
    const campo = document.body.querySelector<HTMLInputElement>(`[data-prueba="${prueba}"] input, input[data-prueba="${prueba}"]`)
    if (!campo) {
        throw new Error(`Sin campo ${prueba}`)
    }
    campo.value = valor
    campo.dispatchEvent(new Event('input'))
    await flushPromises()
}

function fila(datos: Partial<Schema<'FilaDirectorio'>> = {}): Schema<'FilaDirectorio'> {
    return {
        servidor_id: 1,
        servidor_uid: '0193f5a0-1d22-7a10-8c55-0b7e6f9d2c31',
        empresa: { id: 1, nombre: 'ArgosNet', es_demo: false },
        cliente_id: 877,
        codigo: 'C-000877',
        nombre: 'Juan Pérez López',
        tipo: 'persona',
        estado_general: 'activo',
        servicios_total: 1,
        servicios_total_cliente: 1,
        zona: { id: 1, nombre: 'Escuintla centro' },
        municipio: 'Escuintla',
        telefono_final: '3344',
        coincidencia: 'nombre',
        grupo: null,
        grupo_tipo: null,
        ...datos,
    }
}

function servidor(id: number, nombre: string, estado: ServidorBusqueda['estado'], motivo: ServidorBusqueda['motivo'] = null): ServidorBusqueda {
    return { id, servidor_uid: null, nombre, propio: id === 1, estado, motivo, resultados: estado === 'ok' ? 0 : null, truncado: false }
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
    useTerminoDirectorioPendiente().value = null
    localStorage.clear()
    for (const vista of montadas.splice(0)) {
        vista.unmount()
    }
    document.body.innerHTML = ''
})

describe('textos del directorio', () => {
    it('estados del servidor: uid cambiado aparte, sin dato es «Sin probar»', () => {
        expect(estadoServidor('sin_acceso', 'uid_cambiado')).toBe('uid_cambiado')
        expect(estadoServidor('sin_acceso', 'credencial_revocada')).toBe('sin_acceso')
        expect(estadoServidor(null, null)).toBe('sin_probar')
        expect(ESTADOS_SERVIDOR.uid_cambiado).toMatchObject({ etiqueta: 'Identificador cambiado', color: 'error' })
        expect(ESTADOS_SERVIDOR.en_pausa.color).toBe('neutral')
    })

    it('último estado de una conexión: «Responde» con «Respondió hace», no responde con el último contacto y el globo', () => {
        const ahora = Date.parse('2026-12-27T16:45:00.000Z')
        const [norte, sur, oriente, altiplano, costa, peten, occidente] = conexionesDirectorio(ahora)
        expect(textosConexion(norte!, ahora)).toMatchObject({ estado: 'ok', etiqueta: 'Responde', contacto: null, globo: null })
        expect(textosConexion(sur!, ahora)).toEqual({
            estado: 'ok',
            etiqueta: 'Responde',
            explicacion: 'Respondió hace 2 min.',
            contacto: null,
            globo: 'Último intento: hoy 10:43, en una búsqueda',
        })
        // Hora de Guatemala (UTC-6) y lo que hizo el último intento, como en el tablero.
        expect(textosConexion(oriente!, ahora)).toMatchObject({
            estado: 'sin_respuesta',
            etiqueta: 'No responde',
            explicacion: 'Tardó más de 2 segundos en la última búsqueda (hoy 10:20). Sigue conectado.',
            contacto: 'Último contacto hace 3 h',
        })
        expect(textosConexion(altiplano!, ahora)).toMatchObject({
            estado: 'en_pausa',
            etiqueta: 'En pausa hasta 10:45',
            explicacion: 'No respondió 3 veces seguidas. Vuelve a probar solo a las 10:45.',
            contacto: 'Último contacto hace 26 h',
        })
        expect(textosConexion(costa!, ahora)).toMatchObject({ estado: 'sin_acceso', globo: 'Último intento: 22/12/2026, 09:00, al pulsar «Probar»' })
        expect(textosConexion(peten!, ahora)).toMatchObject({ estado: 'incompatible', explicacion: 'Habla el directorio 2.0.0. Actualiza el que esté atrás.' })
        expect(textosConexion(occidente!, ahora).estado).toBe('uid_cambiado')
        // Sin ningún intento: «Sin probar», sin contacto ni globo (nunca un «Responde» inventado).
        expect(textosConexion({ ...sur!, ultimo_estado: null }, ahora)).toMatchObject({ estado: 'sin_probar', etiqueta: 'Sin probar', contacto: null, globo: null })
        expect(textosConexion({ ...peten!, ultimo_estado: null }, ahora).estado).toBe('incompatible')
        // Nunca respondió desde que se conectó.
        expect(textosConexion({ ...oriente!, ultimo_estado: { ...oriente!.ultimo_estado!, ultimo_exito_en: null } }, ahora).contacto).toBe('No ha respondido desde que se conectó')
        expect(cuandoIntento('2026-12-27T06:30:00.000Z', ahora)).toBe('hoy 00:30')
        expect(cuandoIntento('2026-12-27T05:30:00.000Z', ahora)).toBe('26/12/2026, 23:30')
    })

    it('rótulos iguales a Iris: «Pendiente de instalación» y «Mismo cliente en otra empresa» sin número', () => {
        expect(ESTADOS_CLIENTE.pendiente_instalacion.etiqueta).toBe('Pendiente de instalación')
        expect(rotuloGrupo(fila({ grupo: 1, grupo_tipo: 'misma_ficha' }))).toBe('Mismo cliente en otra empresa')
        expect(rotuloGrupo(fila())).toBeNull()
        expect(NIVELES.resultado.ayuda).toContain('No alcanza para abrirle un ticket desde Iris')
    })

    it('contrato 1.0 «conviene actualizar», 1.1 no', () => {
        expect(convieneActualizar('1.0.0')).toBe(true)
        expect(convieneActualizar('1.1.0')).toBe(false)
        expect(convieneActualizar(null)).toBe(false)
    })

    it('niveles: gana el menor y el tope apaga los de arriba', () => {
        expect(nivelMenor('servicios', 'basica')).toBe('basica')
        expect(nivelMayor('resultado', 'basica')).toBe('basica')
        expect(pasaDelTope('servicios', 'basica')).toBe(true)
        expect(pasaDelTope('ninguno', 'resultado')).toBe(false)
    })

    it('resumen: completa, faltan servidores y nunca «no existe» con servidores sin responder', () => {
        const completa = resumenBusqueda({ data: [fila()], servidores: [servidor(1, 'Norte', 'ok'), servidor(2, 'Sur', 'ok')], completa: true })
        expect(completa).toMatchObject({ tipo: 'completa', titulo: 'Búsqueda completa.' })
        expect(completa.detalle).toBe('Respondieron los 2 servidores: 1 cliente en 1 de ellos.')

        const parcial = resumenBusqueda({ data: [fila()], servidores: [servidor(1, 'Norte', 'ok'), servidor(3, 'Oriente', 'sin_respuesta', 'timeout'), servidor(4, 'Altiplano', 'en_pausa', 'circuito_abierto')], completa: false })
        expect(parcial.titulo).toBe('Faltan servidores: Oriente y Altiplano.')
        expect(parcial.faltan.map(s => s.id)).toEqual([3, 4])

        const vaciaParcial = resumenBusqueda({ data: [], servidores: [servidor(1, 'Norte', 'ok'), servidor(2, 'Sur', 'ok'), servidor(3, 'Oriente', 'sin_respuesta')], completa: false })
        expect(vaciaParcial.tipo).toBe('vacia_parcial')
        expect(vaciaParcial.titulo).toBe('Nada en Norte ni en Sur, pero faltan Oriente.')
        expect(vaciaParcial.detalle).toContain('no se puede decir «no existe»')
    })

    it('fila: detalle, servicios y lugar sin municipio', () => {
        expect(detalleFila(fila())).toBe('C-000877 · tel. ••3344 · coincide por nombre')
        expect(textoServicios(fila({ servicios_total: 1, servicios_total_cliente: 2 }))).toBe('1 servicio · 2 en total')
        expect(lugarFila(fila({ municipio: null, zona: { id: 7, nombre: 'Mercado central' } }))).toEqual({ principal: 'Zona Mercado central', secundario: 'sin municipio' })
    })

    it('errores del enlace de conexión en palabras', () => {
        expect(errorConexion({ type: 'urn:argosisp:problema:codigo_no_valido', title: 'x', status: 422 }).titulo).toBe('El enlace ya no sirve.')
        expect(errorConexion({ type: 'urn:argosisp:problema:servidor_uid_duplicado', title: 'x', status: 409 }).titulo).toBe('Ese servidor ya está conectado.')
        expect(enlaceConexionValido('https://sur.ejemplo.gt/conectar#dk_abc')).toBe(true)
        expect(enlaceConexionValido('https://sur.ejemplo.gt/otra#dk_abc')).toBe(false)
    })

    it('juntar los que faltan reemplaza su estado y sus filas', () => {
        const base = { data: [fila()], servidores: [servidor(1, 'Norte', 'ok'), servidor(3, 'Oriente', 'sin_respuesta')], completa: false }
        const nueva = { data: [fila({ servidor_id: 3, cliente_id: 51, nombre: 'Juana' })], servidores: [servidor(3, 'Oriente', 'ok')], completa: true }
        const junta = juntarBusquedas(base, nueva)
        expect(junta.completa).toBe(true)
        expect(junta.data.map(f => f.nombre)).toEqual(['Juan Pérez López', 'Juana'])
    })
})

describe('buscador (/directorio)', () => {
    it('no busca mientras escribe; busca al pulsar Buscar y agrupa por servidor', async () => {
        await montar(PaginaDirectorio, '/directorio')
        await aparece('[data-prueba="inicio-directorio"]')
        expect(enBody('inicio-directorio')?.textContent).toContain('Busca en Norte, Sur, Oriente y Altiplano a la vez')
        expect(enBody('nunca-nit')?.textContent).toContain('Nunca por NIT ni DPI')

        registroFixtures.length = 0
        await escribir('texto-directorio', 'ju')
        expect(enBody('buscar-directorio')?.hasAttribute('disabled')).toBe(true)
        await escribir('texto-directorio', 'juan pérez')
        expect(bd.directorio.busquedas).toBe(0)
        expect(registroFixtures.filter(r => r === 'POST /api/v1/directorio/buscar')).toEqual([])

        enBody('buscar-directorio')?.click()
        await aparece('[data-prueba="resumen-busqueda"]')
        expect(bd.directorio.busquedas).toBe(1)
        const resumen = enBody('resumen-busqueda')
        expect(resumen?.getAttribute('data-resumen')).toBe('parcial')
        expect(resumen?.textContent).toContain('Faltan servidores: Oriente y Altiplano.')
        const norte = document.body.querySelector('[data-grupo="Norte"]')
        expect(norte?.textContent).toContain('Este servidor')
        expect(norte?.textContent).toContain('2 resultados')
        expect(norte?.textContent).toContain('Ves hasta Servicios')
        expect(document.body.querySelectorAll('[data-prueba="rotulo-grupo"]')[0]?.textContent).toContain('Mismo cliente en otra empresa')
        // Oriente no respondió: su aviso con «Reintentar», nunca «0 resultados».
        expect(document.body.querySelector('[data-grupo="Oriente"]')?.textContent).toContain('sin respuesta')
        expect(document.body.textContent).toContain('Oriente no respondió a tiempo (más de 2 segundos).')
    })

    it('«Reintentar los que faltan» pregunta solo a esos y junta lo que llega', async () => {
        await montar(PaginaDirectorio, '/directorio')
        await aparece('[data-prueba="inicio-directorio"]')
        await escribir('texto-directorio', 'pérez')
        enBody('buscar-directorio')?.click()
        await aparece('[data-prueba="resumen-busqueda"]')
        const reintentar = [...document.body.querySelectorAll('button')].find(b => b.textContent?.includes('Reintentar los que faltan'))
        reintentar?.click()
        await aparece('[data-fila="Juana Pérez Morales"]')
        expect(bd.directorio.busquedas).toBe(2)
        // Altiplano sigue en pausa: la búsqueda no queda completa.
        expect(enBody('resumen-busqueda')?.textContent).toContain('Altiplano')
    })

    it('vista rápida: Básica del propio con «Abrir ficha»; Servicios fuera del alcance lo explica sin leer', async () => {
        await montar(PaginaDirectorio, '/directorio')
        await aparece('[data-prueba="inicio-directorio"]')
        await escribir('texto-directorio', 'juan pérez')
        enBody('buscar-directorio')?.click()
        await aparece('[data-prueba="resumen-busqueda"]')
        document.body.querySelector<HTMLElement>('[data-fila="Juan Pérez López"]')?.click()
        await aparece('[data-prueba="ficha-basica"]')
        expect(enBody('ficha-basica')?.textContent).toContain('+502 5512-3344')
        expect(enBody('sin-saldos')?.textContent).toContain('Sin saldos ni documentos')
        expect(enBody('abrir-ficha')?.getAttribute('href')).toBe('/clientes/877')

        // Servicios: la ficha con sus servicios (Norte deja ver hasta Servicios).
        document.body.querySelectorAll<HTMLElement>('[data-prueba="pestanas-vista-rapida"] button')[1]?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
        await aparece('[data-prueba="ficha-servicios"]')
        expect(enBody('ficha-servicios')?.textContent).toContain('S-001203 · Hogar 20 Mbps')
    })

    it('vista rápida de otro servidor: sin «Abrir ficha» y Servicios fuera del alcance sin leer', async () => {
        bd.directorio.conexiones.find(c => c.id === 2)!.nivel_maximo = 'basica'
        await montar(PaginaDirectorio, '/directorio')
        await aparece('[data-prueba="inicio-directorio"]')
        await escribir('texto-directorio', 'juan pérez')
        enBody('buscar-directorio')?.click()
        await aparece('[data-prueba="resumen-busqueda"]')
        document.body.querySelector<HTMLElement>('[data-fila="Juan Pérez Ajú"]')?.click()
        await aparece('[data-prueba="ficha-basica"]')
        expect(enBody('abrir-ficha')).toBeNull()
        expect(enBody('copiar-codigo')).not.toBeNull()
        document.body.querySelectorAll<HTMLElement>('[data-prueba="pestanas-vista-rapida"] button')[1]?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
        await aparece('[data-prueba="fuera-de-alcance"]')
        expect(enBody('fuera-de-alcance')?.textContent).toContain('Tu alcance en Sur llega hasta Básica.')
    })

    it('sin alcance: lo dice y no muestra el buscador vacío', async () => {
        bd.directorio.ajustes.activo = false
        await montar(PaginaDirectorio, '/directorio')
        await aparece('[data-prueba="directorio-apagado"]')
        expect(enBody('directorio-apagado')?.textContent).toContain('El directorio está apagado')
    })

    it('viene de Ctrl K: busca una sola vez con el término, sin ponerlo en la URL', async () => {
        useTerminoDirectorioPendiente().value = 'Ferretería'
        await montar(PaginaDirectorio, '/directorio')
        await aparece('[data-fila="Ferretería Juan Pérez"]')
        expect(bd.directorio.busquedas).toBe(1)
        expect(useRoute().fullPath).toBe('/directorio')
    })
})

describe('Ajustes › Directorio de clientes', () => {
    it('cada pestaña lee lo suyo solo al abrirla', async () => {
        registroFixtures.length = 0
        await montar(PaginaAjustesDirectorio, '/configuracion/directorio?pestana=servidores')
        await aparece('[data-prueba="lista-servidores"]')
        expect(registroFixtures).toContain('GET /api/v1/directorio/conexiones')
        expect(registroFixtures.some(r => r.includes('/directorio/exposicion/credenciales'))).toBe(false)
        expect(registroFixtures.some(r => r.includes('/directorio/alcances/'))).toBe(false)
        expect(registroFixtures.some(r => r.includes('/roles'))).toBe(false)
    })

    it('Servidores: estados en palabras, «Conviene actualizar» con contrato 1.0 y «Disponible para Iris»', async () => {
        await montar(PaginaAjustesDirectorio, '/configuracion/directorio?pestana=servidores')
        await aparece('[data-prueba="lista-servidores"]')
        expect(enBody('estado-directorio')?.textContent).toContain('Disponible para Iris')
        expect(enBody('aviso-iris')?.textContent).toContain('Puede tardar hasta 6 horas en aparecer')
        const occidente = document.body.querySelector('[data-servidor="Occidente"]')
        expect(occidente?.textContent).toContain('Identificador cambiado')
        expect(document.body.querySelector('[data-servidor="Costa"]')?.textContent).toContain('Sin acceso')
        expect(document.body.querySelector('[data-servidor="Oriente"] [data-prueba="conviene-actualizar"]')).not.toBeNull()
        expect(document.body.querySelector('[data-servidor="Sur"] [data-prueba="conviene-actualizar"]')).toBeNull()
        // Último estado conocido de la API: «Respondió hace…», no responde con el último contacto y el globo.
        const sur = document.body.querySelector('[data-servidor="Sur"]')
        expect(sur?.textContent).toContain('Responde')
        expect(sur?.textContent).toMatch(/Respondió hace \d+ min\./)
        expect(sur?.querySelector('[data-prueba="estado-servidor"]')?.getAttribute('data-globo')).toMatch(/^Último intento: hoy \d{2}:\d{2}, en una búsqueda$/)
        const oriente = document.body.querySelector('[data-servidor="Oriente"]')
        expect(oriente?.textContent).toContain('No responde')
        expect(oriente?.querySelector('[data-prueba="contacto-servidor"]')?.textContent).toBe('Último contacto hace 3 h')
        expect(document.body.querySelector('[data-servidor="Altiplano"] [data-prueba="estado-servidor"]')?.textContent).toMatch(/En pausa hasta \d{2}:\d{2}/)
        // No pide `GET /directorio/servidores`: el último estado viene en cada conexión.
        expect(registroFixtures.some(r => r.includes('/directorio/servidores'))).toBe(false)
    })

    it('Servidores: sin ningún intento sigue «Sin probar» y «Probar» lo reemplaza con la conexión de la API', async () => {
        const sur = bd.directorio.conexiones.find(c => c.nombre === 'Sur')!
        sur.ultimo_estado = null
        registroFixtures.length = 0
        await montar(PaginaAjustesDirectorio, '/configuracion/directorio?pestana=servidores')
        await aparece('[data-servidor="Sur"]')
        const fila = () => document.body.querySelector('[data-servidor="Sur"]')
        expect(fila()?.textContent).toContain('Sin probar')
        expect(fila()?.querySelector('[data-prueba="estado-servidor"]')?.hasAttribute('data-globo')).toBe(false)
        fila()?.querySelector<HTMLElement>('[data-prueba="probar-servidor"]')?.click()
        await esperar(() => {
            expect(fila()?.textContent).toContain('Respondió hace menos de un minuto.')
        })
        expect(fila()?.querySelector('[data-prueba="estado-servidor"]')?.getAttribute('data-globo')).toMatch(/al pulsar «Probar»$/)
        expect(registroFixtures).toContain('POST /api/v1/directorio/conexiones/2/probar')
    })

    it('Servidores: conectar con un enlace vencido dice qué hacer', async () => {
        await montar(PaginaAjustesDirectorio, '/configuracion/directorio?pestana=servidores')
        await aparece('[data-prueba="conectar-servidor"]')
        enBody('conectar-servidor')?.click()
        await aparece('[data-prueba="enlace-conexion"]')
        await escribir('enlace-conexion', 'https://sur.ejemplo.gt/conectar#vencido123')
        enBody('confirmar-conectar')?.click()
        await aparece('[data-prueba="error-conectar"]')
        expect(enBody('error-conectar')?.textContent).toContain('El enlace ya no sirve.')
    })

    it('Quién puede buscar: la regla, la línea de Iris y la nota de excluir', async () => {
        await montar(PaginaAjustesDirectorio, '/configuracion/directorio?pestana=alcances')
        await aparece('[data-prueba="matriz-alcance"]')
        expect(enBody('regla-alcance')?.textContent).toContain('Por defecto nadie busca, ni el administrador.')
        expect(enBody('regla-iris')?.textContent?.trim()).toBe('Para buscar desde Iris, además: su permiso en Iris y su usuario de Argos vinculado.')
        expect(enBody('nota-excluir-iris')?.textContent).toContain('En Iris el servidor propio nunca aparece en «otros Argos».')
        expect(document.body.querySelector('[data-rol="soporte"]')?.textContent).toContain('3 servidores · hasta Servicios')
    })

    it('Este servidor comparte: credenciales con su estado y el identificador', async () => {
        await montar(PaginaAjustesDirectorio, '/configuracion/directorio?pestana=compartir')
        await aparece('[data-prueba="lista-credenciales"]')
        expect(enBody('estado-compartir')?.textContent).toContain('Comparte')
        expect(document.body.querySelector('[data-credencial="Prueba de laboratorio"]')?.textContent).toContain('Dada de baja allá')
        expect(document.body.querySelector('[data-credencial="Central (con Iris)"]')?.textContent).toContain('ArgosNet · Fibra del Sur')
        expect(enBody('uid-servidor')?.textContent).toContain('0193f5a0-1d22-7a10-8c55-0b7e6f9d2c31')
    })

    it('las rutas del diseño llevan a su pestaña', () => {
        expect(destinoRutaVieja('/configuracion/directorio/servidores', {})).toEqual({ path: '/configuracion/directorio', query: { pestana: 'servidores' } })
        expect(destinoRutaVieja('/configuracion/directorio/compartir', {})).toEqual({ path: '/configuracion/directorio', query: { pestana: 'compartir' } })
    })
})

describe('Zonas', () => {
    it('avisa cuántas no tienen municipio y crea una con municipio', async () => {
        await montar(PaginaZonas, '/configuracion/zonas')
        await aparece('[data-prueba="lista-zonas"]')
        expect(enBody('zonas-sin-municipio')?.textContent).toContain('2 zonas sin municipio.')
        enBody('nueva-zona')?.click()
        await aparece('[data-prueba="zona-nombre"]')
        await escribir('zona-nombre', 'Puerto San José')
        await escribir('zona-municipio', 'San José')
        enBody('guardar-zona')?.click()
        await aparece('[data-zona="Puerto San José"]')
        expect(bd.zonas.find(z => z.nombre === 'Puerto San José')?.municipio).toBe('San José')
    })
})
