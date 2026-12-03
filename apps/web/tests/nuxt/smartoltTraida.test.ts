import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import UApp from '@nuxt/ui/components/App.vue'
import type { Problem, Schema } from '@argosisp/contracts'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { usuariosPorToken } from '~~/fixtures/comun'
import PaginaTraer from '~/pages/configuracion/integraciones/smartolt/[id]/traer.vue'
import PaginaInstancia from '~/pages/configuracion/integraciones/smartolt/[id]/index.vue'
import { esperar } from '../ayudas/esperar'

/**
 * «Traer configuración de SmartOLT» (v2 aprobada por el PM el 1 dic 2026, tableros
 * `PlanSmartoltImportar*`): reglas de pantalla (`utils/smartoltTraida.ts`), el composable contra los
 * fixtures fieles a la API (lectura, simular, traer 202, reintentar, deshacer, borrador con
 * `version`, omitir siempre) y los estados de la pantalla (403, 429 con su hora, 409 al traer).
 */
function enApp(componente: Component) {
    return defineComponent({ render: () => h(UApp, null, { default: () => h(componente) }) })
}

const montadas: { unmount: () => void }[] = []
async function montar(componente: Component, route: string) {
    const vista = await mountSuspended(enApp(componente), { route, attachTo: document.body })
    montadas.push(vista)
    return vista
}
const enBody = (prueba: string) => document.body.querySelector<HTMLElement>(`[data-prueba="${prueba}"]`)
const clic = async (prueba: string) => {
    enBody(prueba)!.click()
    await flushPromises()
}

function instancia(datos: Partial<Schema<'InstanciaSmartOlt'>> & { id: number, nombre: string }): Schema<'InstanciaSmartOlt'> {
    return {
        empresa_id: 1, compartida: false, nota: null, url: `https://i${datos.id}.smartolt.com`, token: '***', activo: true, operativa: true,
        probado_en: '2026-12-01T14:40:00.000Z', prueba_ok: true, prueba_error: null, prueba_latencia_ms: 212, probado_por: 'Ana Cruz', olts_sincronizadas_en: '2026-12-01T14:40:00.000Z', version: 1,
        olts: [
            { id: 11, smartolt_olt_id: '1', nombre: 'OLT Centro', hardware: 'Huawei MA5800-X7', ip: '10.20.0.11', presente: true, origen: 'sincronizada', olt: { id: 1, nombre: 'OLT Centro' }, perfiles: [] },
            { id: 12, smartolt_olt_id: '2', nombre: 'OLT-NORTE-02', hardware: 'ZTE C320', ip: '10.20.0.12', presente: true, origen: 'sincronizada', olt: null, perfiles: [] },
        ],
        ...datos,
    }
}

beforeEach(async () => {
    reiniciarFixtures()
    sesionFixture('fixture-admin')
    useUsuarioActual().value = meAdmin
    useEmpresaActiva().inicializar()
    useEmpresaActiva().elegir(1)
    bd.operacionPm.smartolt = [
        instancia({ id: 1, nombre: 'Principal' }),
        instancia({ id: 2, nombre: 'Cuenta 403' }),
        instancia({ id: 3, nombre: 'Cuenta 429' }),
    ]
    bd.smartoltTraer.demoraMs = 0
    await flushPromises()
})

afterEach(() => {
    usuariosPorToken['fixture-admin'] = meAdmin
    sesionFixture(null)
    useUsuarioActual().value = null
    localStorage.clear()
    for (const vista of montadas.splice(0)) {
        vista.unmount()
    }
})

async function leer(id = 1): Promise<Schema<'ConfiguracionSmartOlt'>> {
    const r = await useSmartoltTraida().leer(id)
    if (!r.ok) {
        throw new Error(r.problema.title)
    }
    return r.data
}

describe('reglas de pantalla', () => {
    it('lo recomendado: lo ligado no entra; lo que pide un dato se manda como «omitir»', async () => {
        const config = await leer()
        const elecciones = eleccionesRecomendadas(config)
        // la OLT ya ligada («nada que hacer») no tiene elección
        expect(elecciones['olt:1']).toBeUndefined()
        expect(elecciones['olt:2']).toMatchObject({ tipo: 'olt', accion: 'crear' })
        // la VLAN nueva pide router: con lo recomendado se omite
        expect(elecciones['vlan:2:1']?.accion).toBe('omitir')
        // el par sin pareja pide precio: plan nuevo omitido
        expect(elecciones['plan:13:14']).toMatchObject({ tipo: 'plan_nuevo', accion: 'omitir' })

        // crear la VLAN sin router o el plan sin precio no se inventa: se manda «omitir»
        const conDudas = {
            ...elecciones,
            'vlan:2:1': { tipo: 'vlan' as const, smartolt_id: '2:1', accion: 'crear' as const, router_id: 1, interfaz_padre: '' },
            'plan:13:14': { tipo: 'plan_nuevo' as const, smartolt_id: '13:14', accion: 'crear' as const, plan: { nombre: 'Fibra 300', precio: '' } },
        }
        const elementos = elementosParaTraer(config, conDudas)
        expect(elementos.find(e => e.smartolt_id === '2:1')?.accion).toBe('omitir')
        expect(elementos.find(e => e.smartolt_id === '13:14')?.accion).toBe('omitir')
        // con sus datos, sí
        conDudas['vlan:2:1'].interfaz_padre = 'sfp1'
        conDudas['plan:13:14'].plan.precio = '450.00'
        const completos = elementosParaTraer(config, conDudas)
        expect(completos.find(e => e.smartolt_id === '2:1')).toMatchObject({ accion: 'crear', router_id: 1, interfaz_padre: 'sfp1' })
        expect(completos.find(e => e.smartolt_id === '13:14')).toMatchObject({ tipo: 'plan_nuevo', accion: 'crear', plan: { nombre: 'Fibra 300', precio: '450.00' } })
        // lo de IPTV nunca se trae
        expect(completos.find(e => e.smartolt_id === '1:2')?.accion).toBe('omitir')
        expect(conteoElecciones(completos).crear).toBeGreaterThan(conteoElecciones(elementosParaTraer(config, elecciones)).crear)
    })

    it('al retomar, las elecciones guardadas valen donde el elemento sigue en SmartOLT', async () => {
        const config = await leer()
        const combinadas = combinarConBorrador(config, [
            { tipo: 'olt', smartolt_id: '2', accion: 'omitir' },
            { tipo: 'zona', smartolt_id: '999', accion: 'crear' },
            { tipo: 'plan_nuevo', smartolt_id: '13:14', accion: 'crear', plan: { nombre: 'Fibra 300', precio: '450.00' } },
            { tipo: 'cualquiera', smartolt_id: '1', accion: 'crear' },
        ])
        expect(combinadas['olt:2']?.accion).toBe('omitir')
        expect(combinadas['zona:999']).toBeUndefined()
        expect(combinadas['plan:13:14']?.plan?.precio).toBe('450.00')
    })

    it('errores al leer: 403 sin números, 429 con la hora de Guatemala, red', () => {
        const p403: Problem = { type: 'urn:argosisp:problema:smartolt_acceso_negado', title: 'SmartOLT negó el acceso', status: 403, detail: 'Token inválido' }
        expect(problemaLectura(p403)).toMatchObject({ clase: 'acceso', titulo: 'No se pudo leer SmartOLT' })
        expect(problemaLectura(p403).texto).toContain('SmartOLT rechazó el token (403)')
        const p429 = { type: 'urn:argosisp:problema:smartolt_limite', title: 'Límite de SmartOLT', status: 429, retry_after: 1800 } as Problem
        // 09:30 en Guatemala (UTC-6) + 30 min
        const r = problemaLectura(p429, new Date('2026-12-01T15:30:00.000Z'))
        expect(r).toMatchObject({ clase: 'limite', titulo: 'SmartOLT pidió esperar', hora: '10:00' })
        expect(r.texto).toContain('Se puede leer otra vez a las 10:00')
        expect(problemaLectura({ type: 'about:blank', title: 'Sin conexión con la API', status: 0 }).clase).toBe('red')
        expect(problemaLectura({ type: 'urn:argosisp:problema:smartolt_no_responde', title: 'SmartOLT no respondió', status: 502 }).clase).toBe('red')
    })

    it('barra, agrupación del resumen, fallo por nombre y velocidades', () => {
        const barra = segmentosBarra({ total: 4, ya: 1, nuevas: 2, distintas: 1, no_aplica: 0, ocultos: 0, frase: '', recomendado: '' })
        expect(barra.map(s => s.clave)).toEqual(['ya', 'nuevas', 'distintas'])
        expect(barra[1]!.pct).toBe(50)
        const lineas = ['0/1/1', '0/1/2', '0/1/3'].map(n => ({ tipo: 'puerto_pon' as const, smartolt_id: n, nombre: n, accion: 'crear' as const, destino: null, motivo: '' }))
        expect(agruparLineas(lineas)).toEqual([expect.objectContaining({ titulo: '3 puertos PON', detalle: '0/1/1 · 0/1/2 · 0/1/3' })])
        expect(agruparLineas([{ tipo: 'olt', smartolt_id: '2', nombre: 'OLT-NORTE-02', accion: 'ligar', destino: { id: 4, nombre: 'OLT Norte' }, motivo: 'Argos conserva sus datos' }])[0]!.titulo).toBe('OLT-NORTE-02 → OLT Norte')
        const fallo = { elemento_id: 1, tipo: 'zona' as const, smartolt_id: '2', nombre: 'Parramos', accion: 'crear' as const, estado: 'fallido' as const, resultado: null, causa: 'nombre_repetido', reintentable: true, problema: { type: 'urn:argosisp:problema:nombre_repetido', title: 'Nombre repetido', status: 409 }, intentos: 1, conservado_motivo: null }
        expect(fallaPorNombre(fallo)).toBe(true)
        expect(fallaPorNombre({ ...fallo, accion: 'adoptar', problema: { type: 'x', title: 'x', status: 501 } })).toBe(false)
        expect(mbps(104_960)).toBe('102.5')
        expect(mbps(102_400)).toBe('100')
        expect(pasoDeBorrador('planes')).toBe(3)
        expect(borradorDePaso(4)).toBe('revisar')
    })
})

describe('omitir siempre sin leer otra vez (la huella no cuenta los ocultos)', () => {
    it('ocultar y devolver en la lectura que ya se tiene, con su categoría', async () => {
        const config = await leer()
        const parramos = config.zonas.find(z => z.smartolt_id === '2')!
        const antes = config.categorias.zona
        const oculta = ocultarEnLectura(config, parramos, { tipo: 'zona', smartolt_id: '2', nombre: 'Parramos', omitido_por: null, omitido_en: '2026-12-02T15:00:00.000Z' })
        expect(oculta.zonas.some(z => z.smartolt_id === '2')).toBe(false)
        expect(oculta.ocultos).toHaveLength(1)
        expect(oculta.categorias.zona).toMatchObject({ total: antes.total - 1, nuevas: antes.nuevas - 1, ocultos: antes.ocultos + 1 })
        // la misma lectura (y su huella) sigue sirviendo para simular
        const sim = await useSmartoltTraida().simular(1, { lectura_id: oculta.lectura_id, huella: oculta.huella, elementos: elementosParaTraer(oculta, eleccionesRecomendadas(oculta)) })
        expect(sim.ok).toBe(true)
        const devuelta = devolverALectura(oculta, parramos)
        expect(devuelta.zonas.some(z => z.smartolt_id === '2')).toBe(true)
        expect(devuelta.categorias.zona).toEqual(antes)
    })

    it('la lectura dice quién la pidió', async () => {
        expect((await leer()).leido_por?.nombre).toBe(meAdmin.nombre)
    })
})

describe('useSmartoltTraida contra los fixtures', () => {
    it('simular no guarda; traer es 202 y termina en segundo plano; reintentar con otro nombre; deshacer la última', async () => {
        const api = useSmartoltTraida()
        const config = await leer()
        expect(config.categorias.olt.frase).toContain('1 nueva')
        const elecciones = eleccionesRecomendadas(config)
        const cuerpo = { lectura_id: config.lectura_id, huella: config.huella, elementos: elementosParaTraer(config, elecciones) }

        const sim = await api.simular(1, cuerpo)
        expect(sim.ok && sim.data.boton).toMatch(/^Traer \d+ cambios$/)
        expect(new Set(sim.ok ? sim.data.falta_decidir.map(f => f.requiere_dato) : [])).toEqual(new Set(['precio', 'router']))
        expect(bd.smartoltTraer.traidas).toHaveLength(0)

        const r = await api.traer(1, cuerpo, 'clave-1')
        expect(r.ok && r.data.estado).toBe('en_proceso')
        const traidaId = r.ok ? r.data.traida_id : 0
        let traida = await esperar(async () => {
            const t = await api.verTraida(traidaId)
            expect(t.ok && t.data.estado).not.toBe('en_proceso')
            return t.ok ? t.data : null
        })
        // la zona «Parramos» choca por nombre: lo demás sí quedó
        expect(traida?.estado).toBe('con_fallos')
        const parramos = traida!.fallido.find(f => f.nombre === 'Parramos')!
        expect(fallaPorNombre(parramos)).toBe(true)

        // una fila que no falló no se reintenta (422); la fila de Parramos, con otro nombre, sí
        const ajeno = await api.reintentar(traidaId, { elementos: [traida!.hecho[0]!.elemento_id] }, 'clave-ajena')
        expect(!ajeno.ok && ajeno.problema.status).toBe(422)
        const re = await api.reintentar(traidaId, { elementos: [parramos.elemento_id], cambios: [{ elemento_id: parramos.elemento_id, nombre: 'Parramos Sur' }] }, 'clave-2')
        expect(re.ok && re.data.elementos).toBe(1)
        traida = await esperar(async () => {
            const t = await api.verTraida(traidaId)
            expect(t.ok && t.data.estado).toBe('terminada')
            return t.ok ? t.data : null
        })
        expect(traida!.hecho.some(h => h.nombre === 'Parramos Sur')).toBe(true)

        // repetir: lo traído sale como «Ya en Argos» y la lectura vieja ya no sirve (409)
        const vieja = await api.traer(1, cuerpo, 'clave-3')
        expect(!vieja.ok && esCambioDesdeLectura(vieja.problema)).toBe(true)
        const otra = await leer()
        expect(otra.olts.find(o => o.smartolt_id === '2')?.recomendado.accion).toBe('nada')

        const historial = await api.listarTraidas(1)
        expect(historial.ok && historial.data[0]?.deshacer.posible).toBe(true)
        const simDeshacer = await api.simularDeshacer(traidaId)
        expect(simDeshacer.ok && simDeshacer.data.deshechos.length).toBeGreaterThan(0)
        const deshecha = await api.deshacer(traidaId, 'clave-4')
        expect(deshecha.ok && deshecha.data.deshechos.length).toBe(simDeshacer.ok ? simDeshacer.data.deshechos.length : -1)
        const despues = await api.listarTraidas(1)
        expect(despues.ok && despues.data[0]?.deshacer.motivo_codigo).toBe('ya_deshecha')
        expect((await leer()).olts.find(o => o.smartolt_id === '2')?.recomendado.accion).toBe('crear')
    })

    it('borrador: uno por cuenta con `version`; 409 si otra persona lo guardó', async () => {
        const api = useSmartoltTraida()
        expect(await api.verBorrador(1)).toEqual({ ok: true, data: null })
        const primero = await api.guardarBorrador(1, { version: 0, paso: 'planes', elecciones: [{ tipo: 'olt', smartolt_id: '2', accion: 'omitir' }] })
        expect(primero.ok && primero.data.version).toBe(1)
        const choque = await api.guardarBorrador(1, { version: 0, paso: 'red', elecciones: [] })
        expect(!choque.ok && choque.problema.status).toBe(409)
        const config = await leer()
        expect(config.borrador?.paso).toBe('planes')
        expect(await api.descartarBorrador(1)).toEqual({ ok: true, data: null })
        expect(await api.verBorrador(1)).toEqual({ ok: true, data: null })
    })

    it('omitir siempre lo saca de la lectura; volver a sugerir lo devuelve', async () => {
        const api = useSmartoltTraida()
        await api.omitirSiempre(1, 'zona', '2', 'Parramos')
        let config = await leer()
        expect(config.zonas.some(z => z.smartolt_id === '2')).toBe(false)
        expect(config.ocultos).toHaveLength(1)
        await api.volverASugerir(1, 'zona', '2')
        config = await leer()
        expect(config.zonas.some(z => z.smartolt_id === '2')).toBe(true)
    })
})

describe('pantalla del asistente', () => {
    it('comparar → usar lo recomendado → revisar con el botón de la simulación → traer → resultado', async () => {
        await montar(PaginaTraer, '/configuracion/integraciones/smartolt/1/traer')
        await esperar(() => expect(enBody('traer-categorias')).not.toBeNull())
        expect(document.body.querySelector('[data-categoria="olt"]')?.textContent).toContain('1 nueva')
        await clic('traer-usar-recomendado')
        await esperar(() => expect(enBody('traer-que-cambia')).not.toBeNull())
        expect(enBody('traer-usaste-recomendado')).not.toBeNull()
        expect(enBody('traer-falta-decidir')?.textContent).toContain('300M · 100M-UP')
        expect(enBody('traer-nada-se-borra')).not.toBeNull()
        const boton = enBody('traer-confirmar')!
        expect(boton.textContent).toMatch(/Traer \d+ cambios/)
        await clic('traer-confirmar')
        await esperar(() => expect(enBody('traer-fallidos')).not.toBeNull())
        expect(enBody('traer-fallidos')?.textContent).toContain('Ya existe una zona con ese nombre')
        expect(enBody('traer-cambiar-nombre')).not.toBeNull()
        await esperar(() => expect(enBody('traer-deshacer-abrir')).not.toBeNull())
    })

    it('403 y 429 al leer: el error con su texto y «Reintentar», sin números', async () => {
        await montar(PaginaTraer, '/configuracion/integraciones/smartolt/2/traer')
        await esperar(() => expect(enBody('traer-error-acceso')).not.toBeNull())
        expect(enBody('traer-error-acceso')?.textContent).toContain('SmartOLT rechazó el token (403)')
        expect(enBody('traer-categorias')).toBeNull()
        expect(enBody('traer-usar-recomendado')).toBeNull()
        for (const v of montadas.splice(0)) {
            v.unmount()
        }
        await montar(PaginaTraer, '/configuracion/integraciones/smartolt/3/traer')
        await esperar(() => expect(enBody('traer-error-limite')).not.toBeNull())
        expect(enBody('traer-reintentar-lectura')?.textContent).toMatch(/Reintentar a las \d\d:\d\d/)
    })

    it('si alguien trajo mientras tanto, revisar muestra «Algo cambió» y no guarda nada', async () => {
        await montar(PaginaTraer, '/configuracion/integraciones/smartolt/1/traer')
        await esperar(() => expect(enBody('traer-usar-recomendado')).not.toBeNull())
        // otra persona lee y trae
        const api = useSmartoltTraida()
        const otra = await leer()
        await api.traer(1, { lectura_id: otra.lectura_id, huella: otra.huella, elementos: elementosParaTraer(otra, eleccionesRecomendadas(otra)) }, 'otra-persona')
        await clic('traer-usar-recomendado')
        await esperar(() => expect(enBody('traer-cambio-409')).not.toBeNull())
        expect(enBody('traer-cambio-409')?.textContent).toContain('No se guardó nada')
        expect(bd.smartoltTraer.traidas).toHaveLength(1)
    })

    it('la cuenta: «Traer configuración», la traída a medias con quién la guardó y las traídas', async () => {
        await montar(PaginaInstancia, '/configuracion/integraciones/smartolt/1')
        await esperar(() => expect(enBody('traer-entrada')).not.toBeNull())
        expect(enBody('traer-entrada')?.textContent).toContain('1 OLT de esta cuenta no está ligada')
        for (const v of montadas.splice(0)) {
            v.unmount()
        }
        await useSmartoltTraida().guardarBorrador(1, { version: 0, paso: 'planes', elecciones: [] })
        await montar(PaginaInstancia, '/configuracion/integraciones/smartolt/1')
        await esperar(() => expect(enBody('traer-a-medias')).not.toBeNull())
        expect(enBody('traer-a-medias')?.textContent).toContain('iba en «Planes»')
        expect(enBody('traer-a-medias')?.textContent).toContain(meAdmin.nombre)
    })

    it('sin `smartolt.traer_configuracion` la cuenta no ofrece traer', async () => {
        usuariosPorToken['fixture-admin'] = { ...meAdmin, permisos: meAdmin.permisos.filter(p => p !== 'smartolt.traer_configuracion') }
        useUsuarioActual().value = usuariosPorToken['fixture-admin']
        await montar(PaginaInstancia, '/configuracion/integraciones/smartolt/1')
        await esperar(() => expect(enBody('instancia-detalle')).not.toBeNull())
        expect(enBody('traer-entrada')).toBeNull()
        expect(enBody('traidas-cuenta')).toBeNull()
    })
})
