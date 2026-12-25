import type { Schema } from '@argosisp/contracts'
import type { RutasFixture } from '~/utils/fetchFixtures'
import { bd, siguienteId } from '../bd'
import { ahora, conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, idDe, noEncontrado, paginar, problemaTipado, registrarAccion, usuariosPorToken } from '../comun'

type Respaldo = Schema<'Respaldo'>

const VIGENTES: readonly Respaldo['estado'][] = ['solicitado', 'en_curso', 'listo', 'fallido']
/** En los fixtures, un respaldo manual tarda unos segundos: la lista lo ve terminar al releer. */
const DURACION_MS = 4000

/** Lo que haría el servicio `backup` al terminar: el manual en curso queda listo y verificado. */
function avanzar(): void {
    for (const r of bd.respaldos) {
        if (r.estado === 'en_curso' && r.iniciado_en && Date.now() - new Date(r.iniciado_en).getTime() >= DURACION_MS) {
            const sello = r.iniciado_en.replace(/[-:]/g, '').replace(/\.\d+/, '')
            const clave = `argosisp-${sello}-manual`
            Object.assign(r, {
                estado: 'listo',
                clave,
                fecha: r.iniciado_en,
                terminado_en: ahora(),
                archivo: `${clave}.dump.age`,
                tamano_bytes: 1_840_000_000,
                cifrado: true,
                sha256: `ab12${'c3'.repeat(30)}`,
                verificado: true,
                ubicacion: 'local_y_remoto',
                ubicacion_motivo: null,
                version_argosisp: '1.39.0',
                ultima_migracion: '1765584000000',
                filas_total: 4_812_400,
                comprobantes: { archivo: `${clave}.comprobantes.tar.age`, tamano_bytes: 312_000_000, cifrado: true, sha256: `de34${'f5'.repeat(30)}`, archivos: 18_210 },
                descargable: true,
                borrable: true,
            } satisfies Partial<Respaldo>)
            // INF-7: sin clave age no se cifra ni sale del servidor
            if (bd.servicioRespaldos.remoto_sin_cifrar) {
                Object.assign(r, { archivo: `${clave}.dump`, cifrado: false, descargable: false, ubicacion: 'solo_local', ubicacion_motivo: 'sin_cifrar', comprobantes: null } satisfies Partial<Respaldo>)
            }
        }
    }
}

/**
 * Escenario INF-7 (A6): con `localStorage.argos_fixtures_respaldos = 'sin_clave'` hay copia remota
 * configurada y no hay clave age, como respondería la API: el servicio trae `remoto_sin_cifrar` y los
 * respaldos recientes quedaron `solo_local` por `sin_cifrar` (una sola vez por carga de los fixtures).
 */
export const CLAVE_RESPALDOS_ESCENARIO = 'argos_fixtures_respaldos'
let escenarioAplicado = false

function aplicarEscenario(): void {
    if (escenarioAplicado) {
        return
    }
    escenarioAplicado = true
    let valor: string | null
    try {
        valor = globalThis.localStorage?.getItem(CLAVE_RESPALDOS_ESCENARIO) ?? null
    }
    catch {
        valor = null
    }
    if (valor !== 'sin_clave') {
        return
    }
    Object.assign(bd.servicioRespaldos, { cifrado: false, remoto: true, remoto_sin_cifrar: true } satisfies Partial<Schema<'ServicioRespaldos'>>)
    for (const r of bd.respaldos.filter(x => x.estado === 'listo' && x.id >= 6)) {
        Object.assign(r, { cifrado: false, descargable: false, ubicacion: 'solo_local', ubicacion_motivo: 'sin_cifrar', aviso: 'Sin clave de cifrado (age): el respaldo no se copió al almacenamiento remoto' } satisfies Partial<Respaldo>)
    }
}

export const rutasRespaldos: RutasFixture = {
    /** Como `respaldosListar`: sin filtro, los vigentes; del más nuevo al más viejo, con el servicio. */
    'GET /api/v1/respaldos': conPermiso('respaldos.ver', (solicitud) => {
        aplicarEscenario()
        avanzar()
        const estado = solicitud.query.get('estado')
        const filas = bd.respaldos
            .filter(r => (estado ? r.estado === estado : VIGENTES.includes(r.estado)))
            .sort((a, b) => b.id - a.id)
        const servicio = { ...bd.servicioRespaldos, en_curso: bd.respaldos.some(r => r.estado === 'en_curso') }
        return { status: 200, cuerpo: { ...paginar(filas, solicitud), servicio } }
    }),

    'GET /api/v1/respaldos/:id': conPermiso('respaldos.ver', (solicitud) => {
        avanzar()
        const r = bd.respaldos.find(x => x.id === idDe(solicitud))
        return r ? { status: 200, cuerpo: r } : noEncontrado('el respaldo')
    }),

    /** Como `SolicitarRespaldo`: 409 si ya hay uno manual pedido o corriendo; 503 con el servicio caído. */
    'POST /api/v1/respaldos': conPermiso('respaldos.crear', conIdempotencia((solicitud) => {
        if (!bd.servicioRespaldos.disponible) {
            return problemaTipado(503, 'respaldos_servicio_no_responde', 'El servicio de respaldos no responde', 'No quedó nada pedido.')
        }
        if (bd.respaldos.some(r => r.origen === 'manual' && (r.estado === 'solicitado' || r.estado === 'en_curso'))) {
            return problemaTipado(409, 'respaldo_en_curso', 'Ya hay un respaldo manual en curso', 'Espera a que termine.')
        }
        const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
        const momento = ahora()
        const nuevo: Respaldo = {
            id: siguienteId(bd.respaldos),
            origen: 'manual',
            estado: 'en_curso',
            clave: null,
            fecha: null,
            solicitado_por: usuario ? { id: usuario.id, nombre: usuario.nombre } : null,
            solicitado_en: momento,
            iniciado_en: momento,
            terminado_en: null,
            archivo: null,
            tamano_bytes: null,
            cifrado: null,
            sha256: null,
            verificado: null,
            ubicacion: null,
            ubicacion_motivo: null,
            version_argosisp: null,
            ultima_migracion: null,
            filas_total: null,
            comprobantes: null,
            causa: null,
            aviso: null,
            borrado_por: null,
            borrado_en: null,
            descargable: false,
            borrable: false,
        }
        bd.respaldos.push(nuevo)
        registrarAccion(solicitud, 'respaldos.crear', { tipo: 'respaldo', id: nuevo.id }, {})
        return { status: 202, cuerpo: nuevo }
    })),

    /** Como `BorrarRespaldo`: solo manuales y listos; la clave escrita y un motivo de 5 a 500 caracteres. */
    'POST /api/v1/respaldos/:id/borrar': conPermiso('respaldos.borrar', conIdempotencia((solicitud) => {
        const r = bd.respaldos.find(x => x.id === idDe(solicitud))
        if (!r) {
            return noEncontrado('el respaldo')
        }
        if (r.origen !== 'manual') {
            return problemaTipado(409, 'respaldo_automatico', 'Los automáticos los borra la retención')
        }
        if (r.estado !== 'listo') {
            return problemaTipado(409, 'respaldo_no_disponible', 'El respaldo no está listo')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const motivo = String(cuerpo.motivo ?? '').trim()
        const errores: { field: string, message: string, rule: string }[] = []
        if (cuerpo.confirmacion !== r.clave) {
            errores.push({ field: 'confirmacion', message: 'No coincide con la clave del respaldo', rule: 'confirmacion' })
        }
        if (motivo.length < 5 || motivo.length > 500) {
            errores.push({ field: 'motivo', message: 'El motivo debe tener de 5 a 500 caracteres', rule: 'minLength' })
        }
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
        Object.assign(r, {
            estado: 'borrado',
            borrado_por: usuario ? { id: usuario.id, nombre: usuario.nombre } : null,
            borrado_en: ahora(),
            descargable: false,
            borrable: false,
        } satisfies Partial<Respaldo>)
        registrarAccion(solicitud, 'respaldos.borrar', { tipo: 'respaldo', id: r.id }, { confirmacion: r.clave, motivo })
        return { status: 200, cuerpo: r }
    })),
}
