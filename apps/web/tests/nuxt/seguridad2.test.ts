import { flushPromises } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { Component } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { meAdmin, meCajero } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import { UApp } from '#components'
import NasDistintosTarjeta from '~/components/NasDistintosTarjeta.vue'
import RespaldoDetalle from '~/components/RespaldoDetalle.vue'
import RouterBitacoraComandos from '~/components/RouterBitacoraComandos.vue'
import RouterEditarModal from '~/components/RouterEditarModal.vue'
import UsuarioFormulario from '~/components/UsuarioFormulario.vue'
import PaginaRespaldos from '~/pages/configuracion/respaldos/index.vue'
import PaginaTokens from '~/pages/usuarios/tokens.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Seguridad, segunda ronda (auditoría dic-2026): tokens con vencimiento y último uso (NUC-3), el
 * efecto de cambiar la contraseña, respaldos que no salen del servidor sin clave (INF-7), la casilla
 * «Permitir clientes de otros NAS», los eventos `radius` y la tarjeta de clientes que entran por otro
 * router (RADIUS-9).
 */

const DIA = 86_400_000

function enApp(componente: Component) {
    return defineComponent({ render: () => h(UApp, null, { default: () => h(componente) }) })
}

const montadas: { unmount: () => void }[] = []

async function montar(componente: Component, route = '/') {
    const vista = await mountSuspended(enApp(componente), { route, attachTo: document.body })
    montadas.push(vista)
    await flushPromises()
    return vista
}

/** Monta sin `UApp` (componentes con props) y lo desmonta al terminar, antes de vaciar el body. */
async function montarCon<P extends Record<string, unknown>>(componente: Component, props: P) {
    const vista = await mountSuspended(componente, { props, attachTo: document.body })
    montadas.push(vista)
    await flushPromises()
    return vista
}

function enBody(prueba: string): HTMLElement | null {
    return document.body.querySelector<HTMLElement>(`[data-prueba="${prueba}"]`)
}

beforeEach(async () => {
    reiniciarFixtures()
    sesionFixture('fixture-admin')
    useUsuarioActual().value = meAdmin
    await flushPromises()
})

afterEach(() => {
    sesionFixture(null)
    useUsuarioActual().value = null
    localStorage.clear()
    for (const vista of montadas.splice(0)) {
        vista.unmount()
    }
    document.body.innerHTML = ''
})

describe('Tokens de API (NUC-3)', () => {
    const ahora = Date.parse('2026-12-25T18:00:00.000Z')
    const base = { revocado_en: null, vence_en: null, ultimo_uso: null, created_at: '2026-12-01T15:00:00.000Z' }

    it('estado: revocado gana; vencido cuando vence_en ya pasó; si no, activo', () => {
        expect(estadoTokenApi({ ...base, revocado_en: '2026-12-02T00:00:00.000Z', vence_en: '2026-12-03T00:00:00.000Z' }, ahora)).toBe('revocado')
        expect(estadoTokenApi({ ...base, vence_en: '2026-12-25T17:59:59.000Z' }, ahora)).toBe('vencido')
        expect(estadoTokenApi({ ...base, vence_en: '2026-12-26T05:59:59.999Z' }, ahora)).toBe('activo')
        expect(estadoTokenApi(base, ahora)).toBe('activo')
        expect(ESTADOS_TOKEN_API.vencido).toEqual({ etiqueta: 'Vencido', icono: 'i-lucide-calendar-x', color: 'warning' })
    })

    it('sin uso: más de 90 días desde el último uso o, si nunca se usó, desde que se creó; solo activos', () => {
        expect(tokenSinUsoLargo({ ...base, ultimo_uso: new Date(ahora - 91 * DIA).toISOString() }, ahora)).toBe(true)
        expect(tokenSinUsoLargo({ ...base, ultimo_uso: new Date(ahora - 89 * DIA).toISOString() }, ahora)).toBe(false)
        expect(tokenSinUsoLargo({ ...base, created_at: new Date(ahora - 120 * DIA).toISOString() }, ahora)).toBe(true)
        expect(tokenSinUsoLargo({ ...base, created_at: new Date(ahora - 120 * DIA).toISOString(), revocado_en: '2026-12-01T00:00:00.000Z' }, ahora)).toBe(false)
        expect(textoVenceToken(base)).toBe('No vence')
        expect(textoVenceToken({ vence_en: '2027-01-31T05:59:59.999Z' })).toBe('30/01/2027')
    })

    it('esquema: «Vence» vacío o un día futuro; viaja como el fin de ese día en Guatemala', () => {
        const entrada = { ...entradaTokenVacia(), usuario_id: 2, nombre: 'Agente' }
        expect(esquemaToken.safeParse({ ...entrada, vence: '2020-01-01' }).success).toBe(false)
        expect(esquemaToken.safeParse({ ...entrada, vence: hoyGuatemala() }).success).toBe(false)
        expect(cuerpoToken(esquemaToken.parse(entrada))).toEqual({ usuario_id: 2, nombre: 'Agente', alcances: {} })
        const manana = primerDiaVenceToken()
        expect(cuerpoToken(esquemaToken.parse({ ...entrada, vence: manana }))).toEqual({ usuario_id: 2, nombre: 'Agente', alcances: {}, vence_en: finDiaGuatemala(manana) })
    })

    it('la API (fixtures) guarda vence_en y rechaza uno pasado con 422 vence_en_pasado', async () => {
        const pasado = await useTokensApi().crear({ usuario_id: meCajero.id, nombre: 'Viejo', vence_en: '2020-01-01T00:00:00.000Z' })
        expect(!pasado.ok && pasado.problema.errors?.[0]).toMatchObject({ field: 'vence_en', rule: 'vence_en_pasado' })
        const futuro = new Date(Date.now() + 10 * DIA).toISOString()
        const creado = await useTokensApi().crear({ usuario_id: meCajero.id, nombre: 'Con fecha', vence_en: futuro })
        expect(creado.ok && creado.data.datos.vence_en).toBe(futuro)
    })

    it('la lista: columnas Vence y Último uso, estado Vencido y aviso de los que llevan 90 días sin usarse', async () => {
        const hace = (dias: number) => new Date(Date.now() - dias * DIA).toISOString()
        bd.tokensApi = [
            { id: 1, usuario_id: meCajero.id, nombre: 'Agente de cobranza', alcances: {}, ultimo_uso: hace(1), vence_en: new Date(Date.now() + 30 * DIA).toISOString(), revocado_en: null, created_at: hace(200) },
            { id: 2, usuario_id: meAdmin.id, nombre: 'Script viejo', alcances: {}, ultimo_uso: hace(120), vence_en: null, revocado_en: null, created_at: hace(300) },
            { id: 3, usuario_id: meAdmin.id, nombre: 'Prueba vencida', alcances: {}, ultimo_uso: hace(10), vence_en: hace(2), revocado_en: null, created_at: hace(40) },
        ]
        await montar(PaginaTokens, '/usuarios/tokens')
        await esperar(() => expect(document.body.querySelector('[data-token="3"]')).not.toBeNull())
        const cabecera = document.body.querySelector('[data-prueba="tabla-tokens"] thead')?.textContent ?? ''
        expect(cabecera).toContain('Vence')
        expect(cabecera).toContain('Último uso')
        expect(enBody('estado-token-3')?.textContent).toContain('Vencido')
        expect(enBody('estado-token-1')?.textContent).toContain('Activo')
        expect(enBody('vence-token-2')?.textContent).toBe('No vence')
        expect(enBody('sin-uso-token-2')?.textContent).toContain('Más de 90 días sin usarse')
        expect(enBody('sin-uso-token-1')).toBeNull()
        expect(enBody('aviso-tokens-sin-uso')?.textContent).toContain('1 token lleva más de 90 días sin usarse')
        expect(enBody('aviso-tokens-sin-uso')?.textContent).toContain('«Script viejo»')
        // un vencido todavía se puede revocar (y queda Revocado)
        expect(enBody('revocar-token-3')).not.toBeNull()
    })

    it('el alta ofrece «Vence» opcional', async () => {
        await montar(PaginaTokens, '/usuarios/tokens')
        enBody('nuevo-token')?.click()
        await esperar(() => expect(enBody('token-vence')).not.toBeNull())
        expect(document.body.textContent).toContain('Deja de funcionar al terminar ese día')
    })
})

describe('Contraseña de un usuario (NUC-3)', () => {
    it('al editar, junto a la contraseña dice qué pasa con sesiones y tokens', async () => {
        const usuario = bd.usuarios.find(u => u.id === meCajero.id)!
        await montarCon(UsuarioFormulario, { usuario, open: true })
        await esperar(() => expect(enBody('usuario-password-efecto')).not.toBeNull())
        expect(enBody('usuario-password-efecto')?.textContent).toBe('Al cambiar la contraseña se cierran las demás sesiones y se revocan los tokens de API de este usuario. Las integraciones de Iris, Horus y Nodo no se ven afectadas.')
    })

    it('al crear no aparece (no hay tokens que revocar)', async () => {
        await montarCon(UsuarioFormulario, { usuario: null, open: true })
        await esperar(() => expect(document.body.textContent).toContain('Al menos 8 caracteres.'))
        expect(enBody('usuario-password-efecto')).toBeNull()
    })

    it('los fixtures revocan sus tokens como la API al cambiar la contraseña', async () => {
        const usuario = bd.usuarios.find(u => u.id === meCajero.id)!
        const r = await useUsuarios().editar(usuario.id, { version: usuario.version, password: 'nueva-clave-segura' })
        expect(r.ok).toBe(true)
        expect(bd.tokensApi.find(t => t.id === 1)?.revocado_en).not.toBeNull()
    })
})

describe('Respaldos sin clave de cifrado (INF-7)', () => {
    it('textos del motivo: solo para solo_local', () => {
        expect(motivoUbicacion({ ubicacion: 'solo_local', ubicacion_motivo: 'sin_cifrar' })).toBe('No se copió al almacenamiento externo porque no hay clave de cifrado')
        expect(motivoUbicacion({ ubicacion: 'solo_local', ubicacion_motivo: 'copia_pendiente' })).toBe('Copia externa pendiente')
        expect(motivoUbicacion({ ubicacion: 'local_y_remoto', ubicacion_motivo: null })).toBeNull()
    })

    it('la fila dice por qué no está afuera; sin remoto_sin_cifrar no hay aviso', async () => {
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(enBody('motivo-ubicacion-5')).not.toBeNull())
        expect(enBody('motivo-ubicacion-5')?.textContent).toBe('Copia externa pendiente')
        expect(enBody('motivo-ubicacion-7')).toBeNull()
        expect(enBody('respaldos-remoto-sin-cifrar')).toBeNull()
    })

    it('con remoto_sin_cifrar: aviso arriba de la lista con el comando y la copia remota detenida', async () => {
        Object.assign(bd.servicioRespaldos, { cifrado: false, remoto_sin_cifrar: true })
        Object.assign(bd.respaldos.find(r => r.id === 7)!, { ubicacion: 'solo_local', ubicacion_motivo: 'sin_cifrar' })
        await montar(PaginaRespaldos, '/configuracion/respaldos')
        await esperar(() => expect(enBody('respaldos-remoto-sin-cifrar')).not.toBeNull())
        expect(enBody('respaldos-remoto-sin-cifrar')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Los respaldos no se están copiando al almacenamiento externo: falta la clave de cifrado. En el servidor corre sudo argosisp clave-respaldos generar y guarda la clave fuera del servidor.')
        expect(enBody('servicio-respaldos')?.textContent).toContain('Detenida: falta la clave')
        expect(enBody('motivo-ubicacion-7')?.textContent).toBe('No se copió al almacenamiento externo porque no hay clave de cifrado')
    })

    it('el detalle también lo dice', async () => {
        const respaldo = { ...bd.respaldos.find(r => r.id === 5)! }
        await montarCon(RespaldoDetalle, { respaldo, open: true, caido: false })
        await esperar(() => expect(enBody('detalle-motivo-ubicacion')).not.toBeNull())
        expect(enBody('detalle-motivo-ubicacion')?.textContent).toContain('Copia externa pendiente')
    })
})

describe('Router: permitir clientes de otros NAS (RADIUS-9)', () => {
    it('la casilla manda permitir_otros_nas con la version y la ayuda de A2', async () => {
        const router = structuredClone(bd.routers[0]!)
        expect(router.permitir_otros_nas).toBe(false)
        await montarCon(RouterEditarModal, { router, open: true })
        await esperar(() => expect(enBody('permitir-otros-nas')).not.toBeNull())
        expect(enBody('router-editar-otros-nas')?.textContent).toContain('Permitir clientes de otros NAS')
        expect(enBody('router-editar-otros-nas')?.textContent).toContain(AYUDA_PERMITIR_OTROS_NAS)
        enBody('permitir-otros-nas')?.click()
        await flushPromises()
        enBody('router-editar-guardar')?.click()
        await esperar(() => expect(bd.routers[0]!.permitir_otros_nas).toBe(true))
        expect(bd.routers[0]!.version).toBe(router.version + 1)
    })

    it('sin RADIUS no se ofrece', async () => {
        const router = { ...structuredClone(bd.routers[0]!), modo_seguridad: 'api' as const }
        await montarCon(RouterEditarModal, { router, open: true })
        await esperar(() => expect(document.body.querySelector('[data-prueba="router-editar"]')).not.toBeNull())
        expect(enBody('permitir-otros-nas')).toBeNull()
    })
})

describe('Eventos de red de tipo radius (RADIUS-9)', () => {
    const evento = (respuesta: Record<string, unknown>) => ({ tipo: 'radius' as const, ok: false, respuesta, comando: { operacion: 'access-request', user_ppp: 'ana.1', nas_ip: '10.20.0.1' } })

    it('textos y colores por motivo y modo', () => {
        expect(resumenRespuesta(evento({ motivo: 'nas_distinto', modo: 'rechazar' }))).toBe('Rechazado: el cliente no es de este router')
        expect(resumenRespuesta(evento({ motivo: 'nas_distinto', modo: 'registrar' }))).toBe('Registrado: el cliente entró por otro router')
        expect(resumenRespuesta(evento({ motivo: 'nas_ip_ajena', modo: 'registrar' }))).toBe('Ignorado: el paquete decía ser de otro router')
        expect(resultadoEventoRed(evento({ motivo: 'nas_distinto', modo: 'registrar' }))).toMatchObject({ etiqueta: 'Registrado', color: 'warning' })
        expect(resultadoEventoRed(evento({ motivo: 'nas_distinto', modo: 'rechazar' }))).toMatchObject({ etiqueta: 'Rechazado', color: 'error' })
        expect(resumenComando(evento({}))).toBe('Access-Request · ana.1 · NAS 10.20.0.1')
        expect(TIPOS_EVENTO_RED.radius.etiqueta).toBe('RADIUS')
    })

    it('la bitácora del router los muestra y el filtro ?tipo=radius los deja solos', async () => {
        await montarCon(RouterBitacoraComandos, { routerId: 2 })
        await esperar(() => expect(document.body.textContent).toContain('Registrado: el cliente entró por otro router'))
        const r = await useRed().eventos({ tipo: 'radius' })
        expect(r.ok && r.data.data.map(e => e.id)).toEqual([5, 6])
    })
})

describe('Clientes que entran por otro router (RADIUS-9)', () => {
    it('el modo vigente y la lista por router con su enlace a los servicios', async () => {
        await montar(NasDistintosTarjeta, '/routers')
        await esperar(() => expect(enBody('nas-distintos-lista')).not.toBeNull())
        expect(enBody('nas-distintos-modo')?.textContent).toContain('Solo se registra')
        expect(enBody('nas-distintos-resumen')?.textContent).toContain('1 cliente entra por otro router')
        const fila = enBody('nas-distinto-1')!
        expect(fila.textContent).toContain('RB-Centro')
        expect(fila.textContent).toContain('entraron por CCR-Mixco')
        expect(fila.querySelector('a[href="/servicios?router=1"]')).not.toBeNull()
        expect(enBody('nas-distintos-listo')).toBeNull()
    })

    it('en registrar y sin nadie: ya se puede activar el bloqueo', async () => {
        bd.eventosRed = bd.eventosRed.filter(e => e.tipo !== 'radius')
        await montar(NasDistintosTarjeta, '/routers')
        await esperar(() => expect(enBody('nas-distintos-listo')).not.toBeNull())
        expect(enBody('nas-distintos-listo')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Ya se puede activar el bloqueo: cambia RADIUS_NAS_MODO=rechazar y corre argosisp levantar.')
    })

    it('en rechazar y sin nadie: el modo y ningún aviso', async () => {
        bd.eventosRed = bd.eventosRed.filter(e => e.tipo !== 'radius')
        bd.radiusNasModo = 'rechazar'
        await montar(NasDistintosTarjeta, '/routers')
        await esperar(() => expect(enBody('nas-distintos-modo')?.textContent).toContain('Solo desde su router'))
        expect(enBody('nas-distintos-resumen')?.textContent).toContain('Nadie entró por otro router en los últimos 7 días')
        expect(enBody('nas-distintos-listo')).toBeNull()
    })

    it('si la lectura falla: el error con «Reintentar», sin modo ni lista', async () => {
        simularFalla('GET /api/v1/red/nas-distintos', 503)
        await montar(NasDistintosTarjeta, '/routers')
        await esperar(() => expect(enBody('nas-distintos-error')).not.toBeNull())
        expect(enBody('nas-distintos-error')?.textContent).toContain('Reintentar')
        expect(enBody('nas-distintos-modo')).toBeNull()
        expect(enBody('nas-distintos-lista')).toBeNull()
    })

    it('en la ficha solo aparece el router que tiene clientes por otro NAS', async () => {
        const vista = await montarCon(NasDistintosTarjeta, { routerId: 2 })
        await flushPromises()
        await esperar(() => expect(vista.find('[data-prueba="nas-distintos"]').exists()).toBe(false))
        const ficha = await montarCon(NasDistintosTarjeta, { routerId: 1 })
        await esperar(() => expect(ficha.find('[data-prueba="nas-distinto-1"]').exists()).toBe(true))
    })
})
