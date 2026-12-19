import { flushPromises } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import { planesIptv } from '~~/fixtures/tvConfig/datos'
import { UApp } from '#components'
import PaginaNodo from '~/pages/configuracion/integraciones/nodo.vue'
import PaginaCable from '~/pages/configuracion/integraciones/acs/cable-por-modelo.vue'
import PaginaPlanNuevo from '~/pages/planes/nuevo.vue'
import { esperar } from '../ayudas/esperar'

/**
 * «Configuración de TV» (tableros `TvNodo*`, `TvNodoPlan*` y `TvCatvModelos*`, aprobados el 18 dic
 * 2026): Nodo (conexión, envíos «Por revisar», conciliación, tokens con motivo y entrega de la clave),
 * el plan con IPTV («En Nodo») y el cable por modelo del ACS. Composables contra los fixtures, los
 * textos de `utils/nodo.ts` y `utils/modelosCatv.ts` y las dos pantallas.
 */
function conApp(componente: Parameters<typeof h>[0]) {
    return defineComponent({ render: () => h(UApp, null, { default: () => h(componente) }) })
}

function acsOperativo() {
    bd.operacionPm.acs[1] = { empresa_id: 1, activo: true, operativo: true, url: 'https://acs.miisp.gt:7557', usuario: 'argos', clave: '***', ca: false, probado_en: '2026-12-18T14:41:00.000Z', prueba_ok: true, prueba_error: null, prueba_latencia_ms: 180, probado_por: 'Ana Cruz', pppoe_por_acs: false, version: 2 }
}

beforeEach(async () => {
    reiniciarFixtures()
    sesionFixture('fixture-admin')
    useUsuarioActual().value = meAdmin
    useEmpresaActiva().inicializar()
    useEmpresaActiva().elegir(1)
    await flushPromises()
})

afterEach(() => {
    sesionFixture(null)
    useUsuarioActual().value = null
})

describe('Nodo · textos', () => {
    it('el estado del conector sale de version, URL, encendido y la última prueba', () => {
        const base = { version: 3, url_base: 'https://nodo', activo: true, prueba_ok: true }
        expect(claseConectorNodo({ ...base, version: 0 })).toBe('sinconf')
        expect(claseConectorNodo({ ...base, activo: false })).toBe('apagado')
        expect(claseConectorNodo(base)).toBe('operativo')
        expect(claseConectorNodo({ ...base, prueba_ok: false })).toBe('falla')
        expect(claseConectorNodo({ ...base, prueba_ok: null })).toBe('sinprobar')
        expect(ESTADOS_CONECTOR_NODO.operativo.etiqueta).toBe('Conectado')
    })

    it('envíos: qué se mandó, a quién y qué pasó; rechazado no se reintenta solo', () => {
        const [rechazado, fallido, , paquete] = bd.tv.envios
        expect(queSeMandoNodo(fallido!)).toBe('Cambio de estado · corte')
        expect(aQuienNodo(rechazado!)).toEqual({ titulo: 'S-000001 · Sala', detalle: 'Ana Lucía Morales' })
        expect(aQuienNodo(paquete!).titulo).toBe('Plan TV Plus')
        expect(quePasoNodo(rechazado!)).toBe('Nodo: «iptv_usuario_ocupado» (422). No se reintenta solo.')
        expect(quePasoNodo(fallido!)).toBe('6 intentos sin respuesta. La TV sigue con su último estado.')
    })

    it('conciliación: avance con total o lotes_total y nada sin ellos', () => {
        expect(avanceConciliacionNodo({ revisados: 103, total: 412, lotes: 1, lotes_total: 5 })).toEqual({ porcentaje: 25, texto: '103 de 412 servicios' })
        expect(avanceConciliacionNodo({ revisados: 0, total: null, lotes: 2, lotes_total: 5 })).toEqual({ porcentaje: 40, texto: '2 de 5 lotes' })
        expect(avanceConciliacionNodo({ revisados: 0, total: null, lotes: 2, lotes_total: null })).toBeNull()
        expect(contadoresConciliacionNodo(bd.tv.conciliaciones[0]!).map(c => c.valor)).toEqual([412, 405, 5, 0, 2, 0, 0, 1])
    })

    it('plan con IPTV: En Nodo, aviso en la lista y equipos «Lo de Nodo»', () => {
        // Los dos planes de «Configuración de TV» (`planesIptv`); el catálogo de planes trae otros con IPTV.
        const [plus, basica] = bd.tv.envios.length ? bd.planes.filter(p => planesIptv.some(t => t.id === p.id)) : []
        expect(estadoPlanNodo(plus!.nodo, true)?.etiqueta).toBe('En Nodo · al día')
        expect(estadoPlanNodo(basica!.nodo, true)).toMatchObject({ etiqueta: 'Nodo lo rechazó', reintentar: true })
        expect(estadoPlanNodo(null, true)?.etiqueta).toBe('Aún no está en Nodo')
        expect(estadoPlanNodo(null, false)).toBeNull()
        expect([planSinNodo(plus!), planSinNodo(basica!), planSinNodo({ componentes: ['internet'], nodo: null })]).toEqual([false, true, false])
        expect(equiposPlanNodo(2, null)).toBe('4 (Nodo)')
        expect(erroresTelevisionPlan({ pantallas: 3, equipos_max: 2, grupos: [] })).toEqual({ grupos: 'Elige al menos un grupo de canales', equipos_max: 'No puede ser menor que las pantallas' })
    })
})

describe('Nodo · composables contra los fixtures', () => {
    it('«Por revisar» pide rechazado y fallido en una consulta; reintentar deja el envío en cola', async () => {
        const revisar = await useNodo().envios({ estado: ['rechazado', 'fallido'] })
        expect(revisar.ok && revisar.data.data.map(e => e.estado)).toEqual(['fallido', 'rechazado'])
        const r = await useNodo().reintentarEnvio(1, nuevaClaveIdempotencia())
        expect(r.ok && [r.data.estado, r.data.reintentos_manuales]).toEqual(['pendiente', 1])
        const conector = await useNodo().ver()
        expect(conector.ok && conector.data.envios).toEqual({ pendientes: 3, rechazados: 0, fallidos: 1 })
    })

    it('regenerar el secreto de entrada lo devuelve una sola vez; cambiar la URL borra la prueba; versión vieja es 409', async () => {
        const regenerado = await useNodo().configurar({ version: 3, regenerar_secreto_entrada: true })
        expect(regenerado.ok && regenerado.data.secreto_entrada_nuevo).toMatch(/^nse_/)
        const leido = await useNodo().ver()
        expect(leido.ok && 'secreto_entrada_nuevo' in leido.data).toBe(false)
        const url = await useNodo().configurar({ version: 4, url_base: 'https://nodo2.ejemplo.com' })
        expect(url.ok && [url.data.probado_en, url.data.operativo]).toEqual([null, false])
        const vieja = await useNodo().configurar({ version: 4, activo: false })
        expect(!vieja.ok && vieja.problema.status).toBe(409)
    })

    it('conciliar ahora responde la corrida; con una en curso, 409; apagado, 503', async () => {
        const r = await useNodo().conciliar(nuevaClaveIdempotencia())
        expect(r.ok && [r.data.origen, r.data.estado]).toEqual(['manual', 'completa'])
        bd.tv.conciliaciones.push({ ...bd.tv.conciliaciones[0]!, id: 99, estado: 'en_curso' })
        const enCurso = await useNodo().conciliar(nuevaClaveIdempotencia())
        expect(!enCurso.ok && enCurso.problema.type).toBe('urn:argosisp:problema:conciliacion_en_curso')
        bd.tv.nodo[1]!.vista.activo = false
        const apagado = await useNodo().conciliar(nuevaClaveIdempotencia())
        expect(!apagado.ok && apagado.problema.status).toBe(503)
    })

    it('revocar un token exige motivo (◆4) y queda en la bitácora', async () => {
        const sinMotivo = await useNodo().revocarToken(501, 'no')
        expect(!sinMotivo.ok && sinMotivo.problema.errors?.[0]?.field).toBe('motivo')
        const r = await useNodo().revocarToken(501, 'Nodo cambió de servidor')
        expect(r.ok && r.data.revocado_en).toBeTruthy()
        expect(bd.acciones.at(-1)).toMatchObject({ accion: 'nodo.revocar_token', entrada: { motivo: 'Nodo cambió de servidor' } })
    })

    it('entrega de la clave por empresa con versión', async () => {
        const antes = await useEmpresas().iptv(1)
        expect(antes.ok && antes.data).toMatchObject({ entrega_credenciales: 'ninguno', version: 0 })
        const r = await useEmpresas().configurarIptv(1, 0, 'argos', nuevaClaveIdempotencia())
        expect(r.ok && [r.data.entrega_credenciales, r.data.version, r.data.actualizado_por?.id]).toEqual(['argos', 1, meAdmin.id])
        const vieja = await useEmpresas().configurarIptv(1, 0, 'iris', nuevaClaveIdempotencia())
        expect(!vieja.ok && vieja.problema.status).toBe(409)
    })

    it('grupos de canales con su cantidad; enviar el plan a Nodo lo deja «Enviando»', async () => {
        const grupos = await useNodo().gruposCanales()
        expect(grupos.ok && grupos.data.data[0]).toEqual({ id: 1, nombre: 'Nacionales', canales: 18 })
        const r = await usePlanes().sincronizarNodo(41, nuevaClaveIdempotencia())
        expect(r.ok && [r.data.encolado, r.data.plan.nodo?.estado]).toEqual([true, 'pendiente'])
    })
})

describe('cable por modelo del ACS', () => {
    it('textos de la lista y de la prueba', () => {
        expect(resumenModelosCatv(bd.tv.modelosCatv)).toBe('4 modelos · 2 probados · 1 falló · 1 sin probar')
        expect(detallePruebaCatv(bd.tv.modelosCatv[0]!)).toContain('leyó «true»')
        expect(resultadoPruebaCatv({ ok: true, valor: 'true', estado: 'encendido', escribible: true, en_vivo: true, error: null, dispositivo: 'x' })).toMatchObject({ titulo: 'La ruta funciona', color: 'success' })
        expect(esquemaModeloCatv.safeParse({ ...estadoModeloCatv(null, 'HG8245'), ruta: 'X.Y' }).success).toBe(false)
        expect(esquemaModeloCatv.safeParse({ ...estadoModeloCatv(null, 'HG8245'), ruta: 'Device.X_HW.Enable', valor_apagado: 'true' }).success).toBe(false)
    })

    it('lista con servicios_cable; repetido 409; probar sin guardar; en vivo con un servicio ajeno 422', async () => {
        acsOperativo()
        const lista = await useModelosCatv().listar()
        expect(lista.ok && lista.data.data.map(m => m.servicios_cable)).toEqual([2, 1, 0, 0])
        const datos = { modelo: 'hg8247h', ruta: 'InternetGatewayDevice.X_HW_CATV.Enable', valor_encendido: 'true', valor_apagado: 'false', tipo_valor: 'xsd:boolean' as const }
        const repetido = await useModelosCatv().crear(datos)
        expect(!repetido.ok && repetido.problema.type).toBe('urn:argosisp:problema:modelo_catv_repetido')
        const prueba = await useModelosCatv().probarSinGuardar({ ...datos, modelo: 'HG8145V5' })
        expect(prueba.ok && [prueba.data.ok, prueba.data.en_vivo]).toEqual([true, false])
        const ajeno = await useModelosCatv().probar(1, 3)
        expect(!ajeno.ok && ajeno.problema.type).toBe('urn:argosisp:problema:equipo_sin_acs')
        const vivo = await useModelosCatv().probar(1, 2)
        expect(vivo.ok && [vivo.data.en_vivo, vivo.data.modelo.prueba_ok]).toEqual([true, true])
    })

    it('sin ACS operativo: probar 409; los modelos vistos excluyen los que ya tienen ruta', async () => {
        const sinAcs = await useModelosCatv().probar(1)
        expect(!sinAcs.ok && sinAcs.problema.type).toBe('urn:argosisp:problema:acs_no_operativo')
        acsOperativo()
        await useModelosCatv().crear({ modelo: 'F601', ruta: 'Device.X_ZTE.CATV', valor_encendido: '1', valor_apagado: '0', tipo_valor: 'xsd:unsignedInt' })
        const vistos = await useModelosCatv().vistos()
        expect(vistos.ok && vistos.data.data.map(v => v.modelo)).toEqual(['HG8145V5', 'V2802RH'])
    })

    it('editar con versión borra la prueba si cambia la ruta; quitar responde 204', async () => {
        acsOperativo()
        const m = bd.tv.modelosCatv[0]!
        const r = await useModelosCatv().editar(m.id, { version: m.version, modelo: m.modelo, ruta: 'InternetGatewayDevice.X_HW_CATV.RFEnable', valor_encendido: 'true', valor_apagado: 'false', tipo_valor: 'xsd:boolean' })
        expect(r.ok && [r.data.version, r.data.probado_en]).toEqual([3, null])
        const vieja = await useModelosCatv().editar(m.id, { version: 2, modelo: m.modelo, ruta: m.ruta, valor_encendido: 'true', valor_apagado: 'false', tipo_valor: 'xsd:boolean' })
        expect(!vieja.ok && vieja.problema.status).toBe(409)
        const quitado = await useModelosCatv().eliminar(m.id)
        expect(quitado.ok).toBe(true)
    })
})

describe('tipo y componentes del plan', () => {
    function entrada(parcial: Partial<EntradaPlan>): EntradaPlan {
        return { ...entradaPlanVacia(), nombre: 'Paquete', precio: '250.00', ...parcial }
    }

    it('el mixto pide 2 o 3 componentes y el desglose cabe en el precio (internet es el resto)', () => {
        expect(esquemaPlan.safeParse(entrada({ tipo_servicio: 'mixto', componentes: ['internet'] })).success).toBe(false)
        const excede = esquemaPlan.safeParse(entrada({ tipo_servicio: 'mixto', componentes: ['internet', 'cable', 'iptv'], precio_cable: '150.00', precio_iptv: '100.00' }))
        expect(!excede.success && excede.error.issues[0]?.path).toEqual(['precio_cable'])
        // Sin internet la suma puede igualar el precio.
        expect(esquemaPlan.safeParse(entrada({ tipo_servicio: 'mixto', componentes: ['cable', 'iptv'], precio_cable: '150.00', precio_iptv: '100.00' })).success).toBe(true)
        expect(lineasMixto(entrada({ tipo_servicio: 'mixto', componentes: ['internet', 'cable', 'iptv'], precio_cable: '60.00', precio_iptv: '50.00' }))).toEqual([
            { componente: 'internet', monto: '140.00' },
            { componente: 'cable', monto: '60.00' },
            { componente: 'iptv', monto: '50.00' },
        ])
        expect(lineasMixto(entrada({ tipo_servicio: 'mixto', componentes: ['cable', 'iptv'], precio_cable: '60.00' }))).toEqual([
            { componente: 'cable', monto: '60.00' },
            { componente: 'iptv', monto: '190.00' },
        ])
    })

    it('el cable no manda velocidad; al editar a cable la deja en null; los simples van sin componentes', () => {
        const cable = cuerpoPlan(esquemaPlan.parse(entrada({ tipo_servicio: 'cable' })))
        expect(cable).toEqual({ nombre: 'Paquete', tipo: 'residencial', precio: '250.00', tipo_servicio: 'cable', componentes: [], precio_cable: null, precio_iptv: null, global: true, activo: true })
        expect(cambiosPlan(esquemaPlan.parse(entrada({ tipo_servicio: 'cable' })), 3)).toMatchObject({ bajada_kbps: null, subida_kbps: null, version: 3 })
        expect(cuerpoPlan(esquemaPlan.parse(entrada({ tipo_servicio: 'iptv' })))).toMatchObject({ tipo_servicio: 'iptv', componentes: [], bajada_kbps: 20_000 })
        expect([planConIptv(entrada({ tipo_servicio: 'mixto', componentes: ['internet', 'iptv'] })), planConVelocidad(entrada({ tipo_servicio: 'cable' }))]).toEqual([true, false])
    })

    it('la fixture: crear un plan de cable y un mixto; pasar a cable un plan con servicios da 422 alta_cable_pendiente', async () => {
        const cable = await usePlanes().crear(cuerpoPlan(esquemaPlan.parse(entrada({ nombre: 'Cable Básico', tipo_servicio: 'cable' }))))
        expect(cable.ok && [cable.data.tipo_servicio, cable.data.componentes]).toEqual(['cable', ['cable']])
        const mixto = await usePlanes().crear(cuerpoPlan(esquemaPlan.parse(entrada({ nombre: 'Triple', tipo_servicio: 'mixto', componentes: ['internet', 'cable', 'iptv'], precio_cable: '60.00', precio_iptv: '50.00' }))))
        expect(mixto.ok && [mixto.data.componentes, mixto.data.precio_cable]).toEqual([['internet', 'cable', 'iptv'], '60.00'])
        const conServicios = bd.planes.find(p => bd.servicios.some(s => s.plan_id === p.id))!
        const r = await usePlanes().editar(conServicios.id, cambiosPlan(esquemaPlan.parse({ ...entradaDesdePlan(conServicios), tipo_servicio: 'cable' }), conServicios.version))
        expect(!r.ok && r.problema.type).toBe('urn:argosisp:problema:alta_cable_pendiente')
    })

    it('el formulario nuevo: elegir Cable esconde la velocidad; IPTV muestra Televisión', async () => {
        const vista = await mountSuspended(conApp(PaginaPlanNuevo), { route: '/planes/nuevo' })
        await esperar(() => expect(vista.find('[data-prueba="plan-tipo-servicio"]').exists()).toBe(true))
        expect(vista.text()).toContain('2 · Velocidad')
        const opcion = (valor: string) => vista.find(`[data-prueba="plan-tipo-servicio-opciones"] [role="radio"][value="${valor}"]`)
        await opcion('cable').trigger('click')
        await esperar(() => expect(vista.text()).not.toContain('· Velocidad'))
        expect(vista.find('[data-prueba="plan-tipo-servicio-resumen"]').text()).toContain('Cable')
        await opcion('iptv').trigger('click')
        await esperar(() => expect(vista.find('[data-prueba="plan-television"]').exists()).toBe(true))
        expect(vista.text()).toContain('3 · Televisión')
        vista.unmount()
    })
})

describe('pantallas', () => {
    it('Nodo: franja «Conectado», pestaña Envíos con 2 por revisar y su «Reintentar»', async () => {
        const vista = await mountSuspended(conApp(PaginaNodo), { route: '/configuracion/integraciones/nodo?pestana=envios' })
        await esperar(() => expect(vista.find('[data-prueba="nodo-tabla-envios"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="nodo-estado"]').text()).toContain('Conectado')
        expect(vista.findAll('[data-prueba="nodo-reintentar-envio"]')).toHaveLength(2)
        expect(vista.text()).toContain('Nodo: «iptv_usuario_ocupado» (422). No se reintenta solo.')
        vista.unmount()
    })

    it('Cable por modelo: resumen, filas y modelos del ACS sin ruta', async () => {
        acsOperativo()
        const vista = await mountSuspended(conApp(PaginaCable))
        await esperar(() => expect(vista.find('[data-prueba="catv-tabla"]').exists()).toBe(true))
        expect(vista.find('[data-prueba="catv-resumen"]').text()).toBe('4 modelos · 2 probados · 1 falló · 1 sin probar')
        expect(vista.find('[data-prueba="catv-vistos"]').text()).toContain('3 modelos del ACS sin ruta')
        expect(vista.find('[data-prueba="catv-acs-no-operativo"]').exists()).toBe(false)
        vista.unmount()
    })
})
