import type { Schema } from '@argosisp/contracts'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import { CLAVE_IRIS_CANJE } from '~~/fixtures/iris/rutas'
import { CLAVE_ABRIR_PLANTILLA_IRIS, CLAVE_PLANTILLAS_IRIS, plantillasAprobadas, plantillasPorRevisar, respuestaPlantillasIris } from '~~/fixtures/iris/plantillasWhatsapp'
import { configuracionGlobal, plantillasNotificacion } from '~~/fixtures/notificaciones/datos'
import { UApp } from '#components'
import PaginaAvisos from '~/pages/configuracion/avisos.vue'
import { destinoAvisos } from '~/utils/redireccionAvisos'
import { esperar } from '../ayudas/esperar'

/**
 * Ajustes › Avisos (tableros `Avisos` y `AvisosMovil`, aprobados por el PM el 13 dic 2026): una sola
 * entrada con Canales (WhatsApp por Iris con las plantillas de Iris, A52), Avisos y textos,
 * Recordatorios y Envíos; las rutas viejas redirigen; permisos exactos.
 */

type Me = Schema<'Me'>

function conApp(componente: Parameters<typeof h>[0]) {
    return defineComponent({ render: () => h(UApp, null, { default: () => h(componente) }) })
}

/** Rol con solo las plantillas de Iris (sin `notificaciones.ver`). */
const SOLO_IRIS: Me = { ...meAdmin, id: 92, nombre: 'Solo plantillas', roles: ['lectura'], permisos: ['notificaciones.ver_plantillas_iris'] }
/** Soporte: ve todo sin configurar ni editar. */
const SOPORTE: Me = { ...meAdmin, id: 93, nombre: 'Soporte', roles: ['soporte'], permisos: ['notificaciones.ver', 'notificaciones.ver_plantillas_iris', 'clientes.ver'] }

describe('avisos · estados de Meta y lista por aviso', () => {
    it('cada estado de la lista cerrada en palabras; FLAGGED se usa y cuenta como por revisar; fuera de la lista, desconocido', () => {
        expect(estadosMetaParaLeyenda().map(e => [e.codigo, e.etiqueta, e.utilizable])).toEqual([
            ['APPROVED', 'Aprobada', true],
            ['FLAGGED', 'Aprobada, con aviso de calidad', true],
            ['PENDING', 'En revisión de Meta', false],
            ['REJECTED', 'Rechazada por Meta', false],
            ['PAUSED', 'Pausada por Meta', false],
            ['DISABLED', 'Desactivada por Meta', false],
            ['IN_APPEAL', 'En apelación', false],
            ['LIMIT_EXCEEDED', 'Sin cupo en Meta', false],
        ])
        expect(estadoMeta('FLAGGED').color).toBe('warning')
        expect(porRevisar('FLAGGED')).toBe(true)
        expect(porRevisar('APPROVED')).toBe(false)
        // Comparación exacta: en minúsculas o desconocido, no utilizable.
        expect(estadoMeta('approved')).toMatchObject({ etiqueta: 'Estado desconocido', utilizable: false, conocido: false, codigo: 'approved' })
        expect(estadoMeta('ARCHIVED')).toMatchObject({ etiqueta: 'Estado desconocido', utilizable: false })
    })

    it('todas aprobadas: 11 por WhatsApp de 13 (dos sin plantilla en Iris), 0 por revisar', () => {
        const resumen = resumenAvisosWhatsapp(respuestaPlantillasIris(1, plantillasAprobadas()), plantillasNotificacion, {}, true)
        expect([resumen.total, resumen.salenWhatsapp, resumen.conTextoArgos, resumen.plantillasPorRevisar]).toEqual([13, 11, 2, 0])
        expect(resumen.filas.find(f => f.codigo === 'bienvenida')).toMatchObject({ plantilla: null, comoSale: 'argos' })
        expect(resumen.filas.find(f => f.codigo === 'factura_vencida')).toMatchObject({ comoSale: 'whatsapp', detalle: 'Con plantilla aprobada' })
        // El interruptor de WhatsApp del aviso es el `activa` de las plantillas evento × WhatsApp de Argos con ese código.
        const pago = resumen.filas.find(f => f.codigo === 'pago_recibido')
        expect(pago?.plantillasArgos).toHaveLength(2)
        expect(pago?.whatsapp).toBe(true)
        // Cada aviso de Argos tiene su interruptor: los seis del bloque C (0.15.0) con su plantilla
        // evento × WhatsApp y `bienvenida_servicio` con la de `bienvenida`.
        expect(resumen.filas.filter(f => f.whatsapp === null).map(f => f.codigo)).toEqual([])
        for (const codigo of ['corte_proximo', 'promesa_por_vencer', 'debito_fallido', 'debito_desactivado', 'suscripcion_suspendida', 'suscripcion_reactivada']) {
            expect(resumen.filas.find(f => f.codigo === codigo)?.plantillasArgos, codigo).toHaveLength(1)
        }
        const bienvenida = plantillasArgosDeCodigo('bienvenida', plantillasNotificacion).map(p => p.id)
        expect(resumen.filas.find(f => f.codigo === 'bienvenida_servicio')?.plantillasArgos).toEqual(bienvenida)
        // Suspendida y reactivada comparten la plantilla de `suscripcion.estado_cambiada` (como corte y reactivado del servicio).
        const suspendida = resumen.filas.find(f => f.codigo === 'suscripcion_suspendida')!
        expect(resumen.filas.find(f => f.codigo === 'suscripcion_reactivada')?.plantillasArgos).toEqual(suspendida.plantillasArgos)
        const apagada = resumenAvisosWhatsapp(respuestaPlantillasIris(1, plantillasAprobadas()), plantillasNotificacion, { [suspendida.plantillasArgos[0]!]: false }, true)
        expect(apagada.filas.find(f => f.codigo === 'suscripcion_suspendida')).toMatchObject({ whatsapp: false, comoSale: 'apagado' })
        // Un código que Iris trae y Argos no pide sigue sin interruptor propio.
        expect(plantillasArgosDeCodigo('corte_programado', plantillasNotificacion)).toEqual([])
    })

    it('por revisar: FLAGGED sale por WhatsApp vigilada; las demás salen con el texto de Argos; apagar el aviso o el canal', () => {
        const iris = respuestaPlantillasIris(1, plantillasPorRevisar())
        const resumen = resumenAvisosWhatsapp(iris, plantillasNotificacion, {}, true)
        expect(resumen.plantillasPorRevisar).toBe(5)
        expect(resumen.filas.find(f => f.codigo === 'corte_por_falta_de_pago')).toMatchObject({ comoSale: 'whatsapp', detalle: 'Meta la vigila', revisar: true })
        expect(resumen.filas.find(f => f.codigo === 'promesa_por_vencer')).toMatchObject({ comoSale: 'argos', revisar: true })
        expect(resumen.avisosSinWhatsapp).toBe(4)
        expect(textoPorRevisar(resumen)).toBe('5 plantillas por revisar y 4 avisos salen hoy sin WhatsApp.')
        expect(filtrarAvisosWhatsapp(resumen.filas, 'revisar').map(f => f.codigo)).toEqual(['corte_proximo', 'corte_por_falta_de_pago', 'promesa_por_vencer', 'debito_fallido', 'suscripcion_reactivada'])
        const pago = resumen.filas.find(f => f.codigo === 'pago_recibido')!
        const apagado = resumenAvisosWhatsapp(iris, plantillasNotificacion, Object.fromEntries(pago.plantillasArgos.map(id => [id, false])), true)
        expect(apagado.filas.find(f => f.codigo === 'pago_recibido')).toMatchObject({ comoSale: 'apagado', whatsapp: false })
        expect(resumenAvisosWhatsapp(iris, plantillasNotificacion, {}, false).salenWhatsapp).toBe(0)
    })

    it('vista previa con las variables resaltadas, «Leído de Iris hoy» y los errores de la lectura', () => {
        expect(partesVistaPrevia('Tu factura por {{moneda}} {{monto}}.')).toEqual([
            { texto: 'Tu factura por ', variable: false },
            { texto: 'moneda', variable: true },
            { texto: ' ', variable: false },
            { texto: 'monto', variable: true },
            { texto: '.', variable: false },
        ])
        const hoy = new Date('2026-12-13T18:00:00.000Z')
        expect(textoLeidoIris('2026-12-13T16:42:00.000Z', hoy)).toBe('hoy 10:42')
        expect(textoLeidoIris('2026-12-12T16:42:00.000Z', hoy)).toBe('12 dic, 10:42')
        const problema = (codigo: string, status: number) => ({ type: `urn:argosisp:problema:${codigo}`, title: 'x', status })
        expect(estadoErrorIris(problema('iris_apagado', 422))).toBe('apagado')
        expect(estadoErrorIris(problema('iris_sin_respuesta', 504))).toBe('sin_respuesta')
        expect(estadoErrorIris(problema('iris_error', 502))).toBe('error')
        expect(estadoErrorIris(problema('iris_contrato_anterior', 422))).toBe('version')
        expect(estadoErrorIris(problema('iris_empresa_no_permitida', 422))).toBe('empresa')
        expect(estadoErrorIris(problema('empresa_requerida', 422))).toBe('sin_empresa')
        expect(estadoErrorIris({ type: 'about:blank', title: 'x', status: 500 })).toBe('otro')
    })
})

describe('avisos · rutas viejas, cambios y textos', () => {
    it('las rutas viejas llevan a su pestaña (con canal, empresa y los filtros de envíos)', () => {
        expect(destinoAvisos('/configuracion/notificaciones', {})).toMatchObject({ path: '/configuracion/avisos', query: { tab: 'canales' } })
        expect(destinoAvisos('/configuracion/notificaciones', { canal: 'telegram', empresa: '2' })).toMatchObject({ query: { tab: 'canales', canal: 'telegram', empresa: '2' } })
        expect(destinoAvisos('/configuracion/notificaciones', { canal: 'fax' })).toMatchObject({ query: { tab: 'canales' } })
        expect(destinoAvisos('/notificaciones', {})).toMatchObject({ query: { tab: 'textos' } })
        expect(destinoAvisos('/notificaciones', { tab: 'plantillas' })).toMatchObject({ query: { tab: 'textos' } })
        expect(destinoAvisos('/notificaciones', { tab: 'recordatorios' })).toMatchObject({ query: { tab: 'recordatorios' } })
        expect(destinoAvisos('/notificaciones', { tab: 'envios', estado: 'fallido', canal: 'correo' })).toMatchObject({ query: { tab: 'envios', estado: 'fallido', canal: 'correo' } })
        expect(destinoAvisos('/configuracion/plantillas-whatsapp', {})).toMatchObject({ query: { tab: 'canales', canal: 'whatsapp' } })
    })

    it('el router redirige las tres rutas viejas', () => {
        const router = useRouter()
        expect(router.resolve('/configuracion/notificaciones').matched.at(-1)?.redirect).toBeDefined()
        expect(router.resolve('/notificaciones?tab=envios').matched.at(-1)?.redirect).toBeDefined()
        expect(router.resolve('/configuracion/plantillas-whatsapp').matched.at(-1)?.redirect).toBeDefined()
    })

    it('cada campo, interruptor y secreto cuenta un cambio', () => {
        const base = formularioNotificaciones(configuracionGlobal)
        const actual = structuredClone(base)
        expect(contarCambiosNotificaciones(actual, base)).toBe(0)
        actual.correo.host = 'smtp.otro.gt'
        actual.whatsapp.activo = true
        actual.avisos.pago = false
        actual.secretos.password = { accion: 'reemplazar', valor: 'x' }
        expect(contarCambiosNotificaciones(actual, base)).toBe(4)
        expect(contarCambiosNotificaciones(actual, null)).toBe(0)
    })

    it('Avisos y textos: una fila por aviso agrupada por tipo, con su estado en cada canal y el de Iris en WhatsApp', () => {
        const iris = respuestaPlantillasIris(1, plantillasAprobadas())
        const grupos = gruposTextos(plantillasNotificacion, bd.eventosNotificacion, iris, { grupo: 'cliente', canal: 'todos', buscar: '' })
        expect(grupos[0]).toMatchObject({ id: 'factura', titulo: 'Facturas', interruptor: true })
        const vencida = grupos.flatMap(g => g.filas).find(f => f.evento === 'factura.vencida')
        expect(vencida?.correo?.etiqueta).toBe('Activa')
        expect(vencida?.whatsapp?.etiqueta).toBe('Aprobada')
        expect(grupos.flatMap(g => g.filas).find(f => f.evento === 'factura.emitida')?.whatsapp).toBeNull()
        expect(estadoWhatsappTexto(plantillasNotificacion.find(p => p.canal === 'whatsapp' && p.evento === 'factura.vencida'), null)?.etiqueta).toBe('Sin leer de Iris')
        const alertas = gruposTextos(plantillasNotificacion, bd.eventosNotificacion, null, { grupo: 'alerta', canal: 'todos', buscar: 'aaa' })
        expect(alertas.map(g => g.id)).toEqual(['alerta'])
        expect(gruposTextos(plantillasNotificacion, bd.eventosNotificacion, null, { grupo: 'cliente', canal: 'whatsapp', buscar: '' }).flatMap(g => g.filas).every(f => f.plantillas.whatsapp)).toBe(true)
        expect(contarTextosPorGrupo(plantillasNotificacion, bd.eventosNotificacion).recordatorio).toBe(5)
    })
})

describe('avisos · «Abrir en Iris» de una plantilla (contrato Iris 0.16.1, A58)', () => {
    it('cada plantilla de los fixtures trae su ruta con el patrón de §6.7', () => {
        const patron = /^\/administracion\/plantillas-whatsapp\/[1-9][0-9]{0,17}(\?empresa=[1-9][0-9]{0,17})?$/
        for (const p of [...plantillasAprobadas(), ...plantillasPorRevisar()]) {
            expect(p.ruta, p.nombre).toMatch(patron)
        }
        expect(plantillasPorRevisar().find(p => p.nombre === 'promesa_por_vencer')?.ruta).toBe('/administracion/plantillas-whatsapp/486?empresa=1')
    })

    it('el error del ticket en palabras, con el código de la API', () => {
        const problema = (codigo: string, status: number, detail?: string) => ({ type: `urn:argosisp:problema:${codigo}`, title: 'Título', status, detail })
        expect(errorAbrirPlantillaIris(problema('iris_destino_rechazado', 422, 'La plantilla no existe en Iris'))).toEqual({
            titulo: 'Iris no encontró la plantilla',
            texto: 'Puede que la hayan borrado o pasado a otra empresa. Pulsa «Leer otra vez» y vuelve a intentar. La plantilla no existe en Iris. (iris_destino_rechazado · 422)',
        })
        expect(errorAbrirPlantillaIris(problema('iris_error', 502, 'Iris respondió 500')).titulo).toBe('No se pudo abrir Iris')
        expect(errorAbrirPlantillaIris(problema('iris_apagado', 422)).texto).toContain('(iris_apagado · 422)')
        expect(errorAbrirPlantillaIris(problema('prohibido', 403, 'No tienes permiso'))).toEqual({ titulo: 'Título', texto: 'No tienes permiso (prohibido · 403)' })
    })
})

describe('avisos · pantalla', () => {
    beforeEach(async () => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
        useEmpresaActiva().elegir(1)
        localStorage.setItem(CLAVE_IRIS_CANJE, 'plantillas')
        await flushPromises()
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
        localStorage.clear()
    })

    it('WhatsApp por Iris: Iris conectado con su contrato, números, lista por grupo y «Leído de Iris»', async () => {
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos' })
        await esperar(() => expect(vista.find('[data-prueba="lista-avisos-whatsapp"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="estado-iris"]').text()).toContain('Iris conectado')
        await esperar(() => expect(vista.find('[data-prueba="estado-iris"]').text()).toContain('contrato 0.15.0'))
        expect(vista.find('[data-prueba="leido-iris"]').text()).toMatch(/Leído de Iris (hoy|\d+ \w+,) \d\d:\d\d/)
        expect(vista.findAll('[data-aviso-whatsapp]')).toHaveLength(13)
        // WhatsApp apagado en la configuración de los fixtures: ningún aviso sale por WhatsApp.
        expect(vista.find('[data-numero="salen-whatsapp"]').text()).toBe('0')
        expect(vista.find('[data-numero="por-revisar"]').text()).toBe('0')
        expect(vista.findAll('[data-grupo]').map(g => g.attributes('data-grupo'))).toEqual(['cobro', 'inst', 'deb'])
        expect(vista.find('[data-prueba="alerta-por-revisar"]').exists()).toBe(false)
    })

    it('por revisar: alerta ámbar, filtro y el panel del aviso con el estado de Meta y su código en gris', async () => {
        localStorage.setItem(CLAVE_PLANTILLAS_IRIS, 'revisar')
        bd.notificaciones.global = { ...structuredClone(configuracionGlobal), whatsapp: { activo: true } }
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=canales&canal=whatsapp' })
        await esperar(() => expect(vista.find('[data-prueba="alerta-por-revisar"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="alerta-por-revisar"]').text()).toContain('5 plantillas por revisar y 4 avisos salen hoy sin WhatsApp.')
        expect(vista.find('[data-numero="salen-whatsapp"]').text()).toBe('8')
        await vista.get('[data-pastilla="revisar"]').trigger('click')
        expect(vista.findAll('[data-aviso-whatsapp]')).toHaveLength(5)
        expect(vista.find('[data-aviso-whatsapp="corte_por_falta_de_pago"] [data-estado-meta="FLAGGED"]').text()).toContain('Aprobada, con aviso de calidad')
        await vista.get('[data-aviso-whatsapp="promesa_por_vencer"]').trigger('click')
        await esperar(() => expect(document.body.querySelector('[data-prueba="codigo-meta"]')?.textContent).toContain('Meta: REJECTED'))
        expect(document.body.querySelector('[data-prueba="explicacion-aviso"]')?.textContent).toContain('Este aviso sale con el texto de Argos.')
        expect(document.body.querySelector('[data-prueba="vista-previa-whatsapp"]')?.textContent).toContain('vence_en')
        expect(document.body.querySelector('[data-prueba="abrir-en-iris"]')).not.toBeNull()
        vista.unmount()
    })

    it('«Abrir en Iris» abre la plantilla con autologin desde la fila y desde el panel', async () => {
        localStorage.setItem(CLAVE_PLANTILLAS_IRIS, 'revisar')
        const ventana = vi.spyOn(window, 'open').mockReturnValue(null)
        try {
            const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=canales&canal=whatsapp' })
            await esperar(() => expect(vista.find('[data-prueba="lista-avisos-whatsapp"]').exists()).toBe(true))
            // un botón por fila con plantilla; sin plantilla en Iris, no hay
            expect(vista.find('[data-prueba="abrir-en-iris-promesa_por_vencer"]').attributes('aria-label')).toBe('Abrir promesa_por_vencer en Iris')
            expect(vista.find('[data-prueba="abrir-en-iris-bienvenida"]').exists()).toBe(false)
            await vista.get('[data-prueba="abrir-en-iris-promesa_por_vencer"]').trigger('click')
            await esperar(() => expect(ventana).toHaveBeenCalledWith('https://iris.argosnet.gt/sso/entrar#ticket-plantilla-486', '_blank', 'noopener'))
            // el clic del botón no abre el panel de la fila
            expect(document.body.querySelector('[data-prueba="explicacion-aviso"]')).toBeNull()

            // panel: el mismo destino, con la ruta tal cual
            await vista.get('[data-aviso-whatsapp="debito_fallido"]').trigger('click')
            await esperar(() => expect(document.body.querySelector('[data-prueba="abrir-en-iris"]')).not.toBeNull())
            expect(document.body.querySelector('[data-prueba="abrir-en-iris"]')?.closest('[role="dialog"]')?.textContent).toContain('abre esta plantilla con tu usuario de Iris')
            ;(document.body.querySelector('[data-prueba="abrir-en-iris"]') as HTMLElement).click()
            await esperar(() => expect(ventana).toHaveBeenLastCalledWith('https://iris.argosnet.gt/sso/entrar#ticket-plantilla-491', '_blank', 'noopener'))
            vista.unmount()
        }
        finally {
            ventana.mockRestore()
        }
    })

    it('«Abrir en Iris»: si Iris rechaza el destino, aviso de error y no se abre nada', async () => {
        localStorage.setItem(CLAVE_PLANTILLAS_IRIS, 'revisar')
        localStorage.setItem(CLAVE_ABRIR_PLANTILLA_IRIS, 'rechazada')
        const ventana = vi.spyOn(window, 'open').mockReturnValue(null)
        try {
            const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=canales&canal=whatsapp' })
            await esperar(() => expect(vista.find('[data-prueba="abrir-en-iris-promesa_por_vencer"]').exists()).toBe(true))
            await vista.get('[data-prueba="abrir-en-iris-promesa_por_vencer"]').trigger('click')
            await esperar(() => expect(document.body.textContent).toContain('Iris no encontró la plantilla'))
            expect(document.body.textContent).toContain('iris_destino_rechazado · 422')
            expect(ventana).not.toHaveBeenCalled()

            localStorage.setItem(CLAVE_ABRIR_PLANTILLA_IRIS, '502')
            await vista.get('[data-prueba="abrir-en-iris-promesa_por_vencer"]').trigger('click')
            await esperar(() => expect(document.body.textContent).toContain('Iris respondió 500: Iris en mantenimiento'))
            expect(ventana).not.toHaveBeenCalled()
            vista.unmount()
        }
        finally {
            ventana.mockRestore()
        }
    })

    it('«Abrir en Iris»: sin ruta (Iris < 0.16.1) o sin iris.abrir no aparece; con varias por revisar, la alerta filtra', async () => {
        localStorage.setItem(CLAVE_PLANTILLAS_IRIS, 'sin_ruta')
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=canales&canal=whatsapp' })
        await esperar(() => expect(vista.find('[data-prueba="alerta-por-revisar"]').exists()).toBe(true))
        expect(vista.find('[data-prueba^="abrir-en-iris"]').exists()).toBe(false)
        // la alerta ya no lleva a Iris en su inicio: con varias plantillas por revisar, filtra la lista
        const alerta = vista.get('[data-prueba="alerta-por-revisar"]')
        expect(alerta.text()).not.toContain('Abrir en Iris')
        const ver = alerta.findAll('button').find(b => b.text().includes('Ver las por revisar'))!
        await ver.trigger('click')
        await esperar(() => expect(vista.findAll('[data-aviso-whatsapp]')).toHaveLength(5))
        await vista.get('[data-aviso-whatsapp="promesa_por_vencer"]').trigger('click')
        await esperar(() => expect(document.body.querySelector('[data-prueba="codigo-meta"]')).not.toBeNull())
        expect(document.body.querySelector('[data-prueba="abrir-en-iris"]')).toBeNull()
        vista.unmount()

        // con ruta pero sin iris.abrir (solo iris.ver): tampoco
        localStorage.setItem(CLAVE_PLANTILLAS_IRIS, 'revisar')
        useUsuarioActual().value = { ...SOPORTE, permisos: [...SOPORTE.permisos, 'iris.ver'] }
        useEmpresaActiva().elegir(1)
        const sinAbrir = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=canales&canal=whatsapp' })
        await esperar(() => expect(sinAbrir.find('[data-prueba="lista-avisos-whatsapp"]').exists()).toBe(true))
        expect(sinAbrir.find('[data-prueba^="abrir-en-iris"]').exists()).toBe(false)
        sinAbrir.unmount()

        // con iris.abrir pero sin iris.ver: tampoco (el botón sigue pidiendo iris.ver)
        useUsuarioActual().value = { ...SOPORTE, permisos: [...SOPORTE.permisos, 'iris.abrir'] }
        useEmpresaActiva().elegir(1)
        const sinVer = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=canales&canal=whatsapp' })
        await esperar(() => expect(sinVer.find('[data-prueba="lista-avisos-whatsapp"]').exists()).toBe(true))
        expect(sinVer.find('[data-prueba^="abrir-en-iris"]').exists()).toBe(false)
        sinVer.unmount()
    })

    it('errores sin números ni lista: 504 con «Reintentar» y su código; Iris apagado con el interruptor bloqueado', async () => {
        localStorage.setItem(CLAVE_PLANTILLAS_IRIS, '504')
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos' })
        await esperar(() => expect(vista.find('[data-prueba="error-plantillas-iris"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="error-plantillas-iris"]').text()).toContain('Iris no respondió a tiempo')
        expect(vista.find('[data-prueba="error-plantillas-iris"]').text()).toContain('iris_sin_respuesta · 504')
        expect(vista.find('[data-prueba="numeros-whatsapp"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="lista-avisos-whatsapp"]').exists()).toBe(false)
        localStorage.setItem(CLAVE_PLANTILLAS_IRIS, 'ok')
        await vista.get('[data-prueba="reintentar-plantillas"]').trigger('click')
        await esperar(() => expect(vista.find('[data-prueba="lista-avisos-whatsapp"]').exists()).toBe(true))
        vista.unmount()

        localStorage.setItem(CLAVE_PLANTILLAS_IRIS, 'apagado')
        const apagado = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos' })
        await esperar(() => expect(apagado.find('[data-error-iris="apagado"]').exists()).toBe(true))
        expect(apagado.find('[data-prueba="estado-iris"]').text()).toContain('Iris no está conectado')
        expect(apagado.find('[data-prueba="whatsapp-activo"]').attributes('disabled')).toBeDefined()
        expect(apagado.find('[data-canal="whatsapp"]').text()).toContain('Sin Iris')
    })

    it('apagar WhatsApp de un aviso es un cambio de la isla y al guardar apaga sus plantillas de WhatsApp', async () => {
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos' })
        await esperar(() => expect(vista.find('[data-prueba="whatsapp-aviso-pago_recibido"]').exists()).toBe(true))
        await vista.get('[data-prueba="whatsapp-aviso-pago_recibido"]').trigger('click')
        await esperar(() => expect(vista.get('[data-prueba="whatsapp-aviso-pago_recibido"]').attributes('aria-checked')).toBe('false'))
        // Nada se guarda hasta «Guardar» de la isla.
        expect(bd.plantillasNotificacion.filter(p => p.canal === 'whatsapp' && p.cuerpo === 'pago_recibido').every(p => p.activa)).toBe(true)
        await useIsla().estado.cambios?.guardar()
        await esperar(() => expect(bd.plantillasNotificacion.filter(p => p.canal === 'whatsapp' && p.cuerpo === 'pago_recibido').every(p => !p.activa)).toBe(true))
        expect(bd.acciones.filter(a => a.accion === 'notificaciones.editar')).toHaveLength(2)
    })

    it('los avisos del bloque C (0.15.0) tienen su interruptor de WhatsApp y se apagan como los demás', async () => {
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos' })
        await esperar(() => expect(vista.find('[data-prueba="whatsapp-aviso-corte_proximo"]').exists()).toBe(true))
        for (const codigo of ['corte_proximo', 'promesa_por_vencer', 'debito_fallido', 'debito_desactivado', 'suscripcion_suspendida', 'suscripcion_reactivada', 'bienvenida_servicio']) {
            expect(vista.get(`[data-prueba="whatsapp-aviso-${codigo}"]`).attributes('disabled'), codigo).toBeUndefined()
        }
        await vista.get('[data-prueba="whatsapp-aviso-debito_fallido"]').trigger('click')
        await esperar(() => expect(vista.get('[data-prueba="whatsapp-aviso-debito_fallido"]').attributes('aria-checked')).toBe('false'))
        await useIsla().estado.cambios?.guardar()
        await esperar(() => expect(bd.plantillasNotificacion.find(p => p.canal === 'whatsapp' && p.evento === 'debito.fallido')?.activa).toBe(false))
        expect(bd.plantillasNotificacion.find(p => p.canal === 'whatsapp' && p.evento === 'debito.desactivado')?.activa).toBe(true)
    })

    it('solo las plantillas de Iris: sin pestañas, ni otros canales, ni interruptores', async () => {
        useUsuarioActual().value = SOLO_IRIS
        useEmpresaActiva().elegir(1)
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=textos' })
        await esperar(() => expect(vista.find('[data-prueba="lista-avisos-whatsapp"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="cabecera-solo-lectura"]').text()).toContain('Solo lectura')
        expect(vista.find('[data-prueba="nota-solo-lectura"]').text()).toContain('notificaciones.ver_plantillas_iris')
        expect(vista.find('[data-prueba="avisos-pestanas"]').exists()).toBe(false)
        expect(vista.find('[data-prueba="canales-notificaciones"]').exists()).toBe(false)
        expect(vista.findAll('[role="switch"]')).toHaveLength(0)
        expect(vista.find('[data-prueba="avisos-textos"]').exists()).toBe(false)
    })

    it('soporte ve todo con los controles deshabilitados y «Ver» en lugar de «Editar»', async () => {
        useUsuarioActual().value = SOPORTE
        useEmpresaActiva().elegir(1)
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos' })
        await esperar(() => expect(vista.find('[data-prueba="whatsapp-aviso-pago_recibido"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="whatsapp-activo"]').attributes('disabled')).toBeDefined()
        expect(vista.find('[data-prueba="whatsapp-aviso-pago_recibido"]').attributes('disabled')).toBeDefined()
        vista.unmount()
        const textos = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=textos' })
        await esperar(() => expect(textos.find('[data-prueba="editar-aviso-factura.emitida"]').exists()).toBe(true))
        expect(textos.find('[data-prueba="editar-aviso-factura.emitida"]').text()).toBe('Ver')
        expect(textos.find('[data-prueba="aviso-factura"]').attributes('disabled')).toBeDefined()
    })

    it('Avisos y textos: apagar un tipo de aviso se guarda con la isla en `avisos`', async () => {
        const vista = await mountSuspended(conApp(PaginaAvisos), { route: '/configuracion/avisos?tab=textos' })
        await esperar(() => expect(vista.find('[data-prueba="aviso-promesa"]').exists()).toBe(true))
        await vista.get('[data-prueba="aviso-promesa"]').trigger('click')
        await esperar(() => expect(vista.find('[data-tipo-aviso="promesa"]').text()).toContain('apagado: no se envía por ningún canal'))
        await useIsla().estado.cambios?.guardar()
        await esperar(() => expect(bd.notificaciones.global.avisos.promesa).toBe(false))
    })
})
