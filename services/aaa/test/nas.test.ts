import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import {
    idJobNasDistinto,
    type ColaAccounting,
    type RechazoNas,
    type RegistroAccounting,
} from '../src/accounting.ts'
import { crearApp } from '../src/app.ts'
import type { ResolutorServicios } from '../src/fuentes.ts'
import { leerModoNas, nasPermitido, routerDelNas } from '../src/nas.ts'
import { leerConfig } from '../src/config.ts'
import type { ServicioAaa } from '../src/servicio.ts'
import { parsearRegistro } from '../src/servicio.ts'
import { CLAVE, cuerpoRest, PERFIL, servicio } from './ayudas.ts'

/**
 * RADIUS-9 (auditoría de seguridad dic-2026): un NAS solo autoriza y reporta accounting de los
 * `user_ppp` de sus propios servicios. El NAS es el cliente RADIUS que eligió FreeRADIUS
 * (`X-Argos-Nas: router-<id>`), no el `NAS-IP-Address` del paquete.
 */

function app(parcial: Partial<ServicioAaa> = {}, nasModo: 'registrar' | 'rechazar' = 'rechazar') {
    const rechazos: RechazoNas[] = []
    const encolados: RegistroAccounting[] = []
    const cola: ColaAccounting = {
        encolar: async (r) => {
            encolados.push(r)
        },
        registrarNasDistinto: async (r) => {
            rechazos.push(r)
        },
    }
    const resolutor = {
        resolver: async (usuario: string) => ({
            registro: servicio({ user_ppp: usuario, servicio_id: 7, router_id: 3, ...parcial }, 'clave-ppp'),
            origen: 'redis' as const,
        }),
    } as unknown as ResolutorServicios
    const instancia = crearApp({
        resolutor,
        claveSecretos: CLAVE,
        perfil: PERFIL,
        logLevel: 'silent',
        cola,
        nasModo,
    })
    return { app: instancia, rechazos, encolados }
}

function autorizar(a: ReturnType<typeof app>['app'], nas?: string) {
    return a.inject({
        method: 'POST',
        url: '/aaa/authorize',
        headers: nas === undefined ? {} : { 'x-argos-nas': nas },
        payload: cuerpoRest({ 'User-Name': 'cliente7', 'NAS-IP-Address': '192.0.2.3' }),
    })
}

describe('RADIUS-9: authorize solo desde el router del servicio', () => {
    it('otro router registrado: Access-Reject (401) sin contraseña y queda para audit.red', async () => {
        const { app: a, rechazos } = app()
        const res = await autorizar(a, 'router-9')
        assert.equal(res.statusCode, 401)
        assert.ok(!res.body.includes('clave-ppp'))
        await new Promise((r) => setImmediate(r))
        assert.equal(rechazos.length, 1)
        assert.equal(rechazos[0]!.tipo, 'nas_distinto')
        assert.equal(rechazos[0]!.nas_router_id, 9)
        assert.equal(rechazos[0]!.router_id, 3)
        assert.equal(rechazos[0]!.servicio_id, 7)
        assert.equal(rechazos[0]!.user_ppp, 'cliente7')
        assert.equal(rechazos[0]!.nas_ip, '192.0.2.3')
        assert.equal(rechazos[0]!.modo, 'rechazar')
        await a.close()
    })

    it('modo registrar: otro router sigue autorizando (200) y solo queda constancia con modo registrar', async () => {
        const { app: a, rechazos } = app({}, 'registrar')
        const res = await autorizar(a, 'router-9')
        assert.equal(res.statusCode, 200)
        assert.equal(res.json()['control:Cleartext-Password'], 'clave-ppp')
        await new Promise((r) => setImmediate(r))
        assert.equal(rechazos.length, 1)
        assert.equal(rechazos[0]!.modo, 'registrar')
        await a.close()
    })

    it('modo registrar con permitir_otros_nas o desde su router: ni constancia', async () => {
        for (const [parcial, nas] of [
            [{ permitir_otros_nas: true }, 'router-9'],
            [{}, 'router-3'],
        ] as const) {
            const { app: a, rechazos } = app(parcial, 'registrar')
            assert.equal((await autorizar(a, nas)).statusCode, 200)
            assert.equal(rechazos.length, 0)
            await a.close()
        }
    })

    it('sin nasModo en las dependencias, el valor por defecto es registrar (nunca corta)', async () => {
        const resolutor = {
            resolver: async (u: string) => ({ registro: servicio({ user_ppp: u, router_id: 3 }), origen: 'redis' as const }),
        } as unknown as ResolutorServicios
        const a = crearApp({ resolutor, claveSecretos: CLAVE, perfil: PERFIL, logLevel: 'silent' })
        assert.equal((await autorizar(a, 'router-9')).statusCode, 200)
        await a.close()
    })

    it('su propio router: 200 con la contraseña', async () => {
        const { app: a, rechazos } = app()
        const res = await autorizar(a, 'router-3')
        assert.equal(res.statusCode, 200)
        assert.equal(res.json()['control:Cleartext-Password'], 'clave-ppp')
        assert.equal(rechazos.length, 0)
        await a.close()
    })

    it('con permitir_otros_nas en el router del servicio: otro NAS sí autoriza', async () => {
        const { app: a, rechazos } = app({ permitir_otros_nas: true })
        const res = await autorizar(a, 'router-9')
        assert.equal(res.statusCode, 200)
        assert.equal(rechazos.length, 0)
        await a.close()
    })

    it('clientes fijos de clients.conf o sin cabecera: no se comparan', async () => {
        for (const nas of [undefined, 'localhost', 'mikrotik-lab', '']) {
            const { app: a } = app()
            const res = await autorizar(a, nas)
            assert.equal(res.statusCode, 200, String(nas))
            await a.close()
        }
    })

    it('un fallo al registrar el rechazo no cambia el Reject', async () => {
        const cola: ColaAccounting = {
            encolar: async () => {},
            registrarNasDistinto: async () => {
                throw new Error('Redis caído')
            },
        }
        const resolutor = {
            resolver: async (u: string) => ({
                registro: servicio({ user_ppp: u, router_id: 3 }),
                origen: 'redis' as const,
            }),
        } as unknown as ResolutorServicios
        const a = crearApp({
            resolutor,
            claveSecretos: CLAVE,
            perfil: PERFIL,
            logLevel: 'silent',
            cola,
            nasModo: 'rechazar',
        })
        const res = await autorizar(a, 'router-4')
        assert.equal(res.statusCode, 401)
        await a.close()
    })
})

describe('RADIUS-9: accounting lleva el router del NAS al worker', () => {
    it('con X-Argos-Nas: nas_router_id en el job; sin ella, ausente', async () => {
        const { app: a, encolados } = app()
        const cuerpo = cuerpoRest({
            'Acct-Status-Type': 'Start',
            'NAS-IP-Address': '192.0.2.3',
            'Acct-Session-Id': 'abc',
            'User-Name': 'cliente7',
        })
        const r1 = await a.inject({
            method: 'POST',
            url: '/aaa/accounting',
            headers: { 'x-argos-nas': 'router-9' },
            payload: cuerpo,
        })
        const r2 = await a.inject({ method: 'POST', url: '/aaa/accounting', payload: cuerpo })
        assert.equal(r1.statusCode, 204)
        assert.equal(r2.statusCode, 204)
        assert.equal(encolados[0]!.nas_router_id, 9)
        assert.ok(!('nas_router_id' in encolados[1]!))
        await a.close()
    })
})

describe('RADIUS-9: piezas', () => {
    it('routerDelNas solo acepta router-<id>', () => {
        assert.equal(routerDelNas('router-12'), 12)
        assert.equal(routerDelNas(['router-5']), 5)
        for (const v of [undefined, '', 'router-', 'router-0', 'router-1a', 'xrouter-1', 'router-1 2', 'localhost']) {
            assert.equal(routerDelNas(v), null, String(v))
        }
    })

    it('RADIUS_NAS_MODO: vacío o ausente = registrar; otro valor no arranca', () => {
        assert.equal(leerModoNas(undefined), 'registrar')
        assert.equal(leerModoNas(''), 'registrar')
        assert.equal(leerModoNas('rechazar'), 'rechazar')
        assert.throws(() => leerModoNas('si'))
        assert.equal(leerConfig({}).nasModo, 'registrar')
        assert.equal(leerConfig({ RADIUS_NAS_MODO: 'rechazar' }).nasModo, 'rechazar')
    })

    it('nasPermitido', () => {
        assert.equal(nasPermitido(null, { router_id: 1, permitir_otros_nas: false }), true)
        assert.equal(nasPermitido(1, { router_id: 1, permitir_otros_nas: false }), true)
        assert.equal(nasPermitido(2, { router_id: 1, permitir_otros_nas: false }), false)
        assert.equal(nasPermitido(2, { router_id: 1, permitir_otros_nas: true }), true)
    })

    it('un registro sin permitir_otros_nas (anterior) se trata como false', () => {
        const { permitir_otros_nas: _quitado, ...viejo } = servicio({ user_ppp: 'x' })
        void _quitado
        const r = parsearRegistro(viejo) as ServicioAaa
        assert.equal(r.permitir_otros_nas, false)
        assert.equal((parsearRegistro({ ...viejo, permitir_otros_nas: true }) as ServicioAaa).permitir_otros_nas, true)
    })

    it('index.ts pasa RADIUS_NAS_MODO a la app', async () => {
        const fuente = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8')
        assert.match(fuente, /nasModo: config\.nasModo/)
    })

    it('el jobId deduplica por NAS, usuario y ventana de 10 min, sin «:»', () => {
        const t = Date.UTC(2026, 11, 25, 10, 0, 0)
        const a = idJobNasDistinto({ nas_router_id: 9, user_ppp: 'u' }, t)
        assert.equal(a, idJobNasDistinto({ nas_router_id: 9, user_ppp: 'u' }, t + 60_000))
        assert.notEqual(a, idJobNasDistinto({ nas_router_id: 9, user_ppp: 'u' }, t + 11 * 60_000))
        assert.notEqual(a, idJobNasDistinto({ nas_router_id: 8, user_ppp: 'u' }, t))
        assert.ok(!a.includes(':'))
    })

    it('sites-enabled/default manda X-Argos-Nas con el shortname del cliente antes de cada rest', async () => {
        const sitio = await readFile(new URL('../freeradius/sites-enabled/default', import.meta.url), 'utf8')
        const lineas = sitio.split('\n').filter((l) => !l.trim().startsWith('#'))
        const llamadas = lineas
            .map((l, i) => ({ l: l.trim(), i }))
            .filter(({ l }) => l === 'rest' || l.startsWith('rest {'))
        assert.ok(llamadas.length >= 3)
        for (const { i } of llamadas) {
            assert.match(
                lineas.slice(Math.max(0, i - 6), i).join('\n'),
                /&REST-HTTP-Header \+= "X-Argos-Nas: %\{client:shortname\}"/,
                `rest en la línea ${i + 1} sin X-Argos-Nas`,
            )
        }
    })
})
