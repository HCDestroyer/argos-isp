import type { Schema } from '@argosisp/contracts'
import type { RespuestaFixture, RutasFixture } from '~/utils/fetchFixtures'
import { bd } from '../bd'
import { conPermiso, empresaActivaDe, problemaTipado } from '../comun'
import { leerConector } from './rutas'

type Respuesta = Schema<'PlantillasWhatsappIris'>
type Plantilla = Schema<'PlantillaWhatsappIris'>

/**
 * `GET /integraciones/iris/plantillas-whatsapp` (A52) en modo fixtures, con los datos del tablero
 * `Avisos` (aprobado el 13 dic 2026). Como la API: sin conector activo con URL, `422 iris_apagado`;
 * con contrato < 0.13.0, `422 iris_contrato_anterior`.
 *
 * Con `localStorage.argos_fixtures_iris_canje = 'plantillas'` el conector está encendido con
 * contrato 0.15.0 (como en `iris/rutas.ts`). Para Playwright y las pruebas, `localStorage.argos_fixtures_plantillas_iris` fuerza un caso:
 * `ok` (todas aprobadas), `revisar` (5 por revisar), `apagado`, `504`, `502`, `version`, `empresa`
 * o `lento` (tarda 30 s, para ver «Leyendo…»).
 */
export const CLAVE_PLANTILLAS_IRIS = 'argos_fixtures_plantillas_iris'

export type CasoPlantillasIris = 'ok' | 'revisar' | 'apagado' | '504' | '502' | 'version' | 'empresa' | 'lento'

function forzado(): CasoPlantillasIris | null {
    try {
        const valor = globalThis.localStorage?.getItem(CLAVE_PLANTILLAS_IRIS)
        return valor === 'ok' || valor === 'revisar' || valor === 'apagado' || valor === '504' || valor === '502' || valor === 'version' || valor === 'empresa' || valor === 'lento' ? valor : null
    }
    catch {
        return null
    }
}

const VISTA: Record<string, string> = {
    factura_por_vencer: 'Hola 👋 Te recordamos que tu factura de internet por {{moneda}} {{monto}} vence el {{vence_en}}. Puedes pagar en agencias, por transferencia o en tu portal. ¡Gracias por tu preferencia!',
    factura_vencida: 'Hola, tu factura por {{moneda}} {{monto}} venció el {{vence_en}}. Para evitar la suspensión del servicio, realiza tu pago lo antes posible. Si ya pagaste, ignora este mensaje.',
    promesa_por_vencer: 'Hola, tu promesa de pago por {{moneda}} {{monto}} vence el {{vence_en}}. Recuerda pagar a tiempo para no perder el servicio.',
    pago_recibido: 'Recibimos tu pago de {{moneda}} {{monto}} el {{fecha}}. ¡Gracias!',
}

function plantilla(nombre: string, estado: string, codigos: string[], categoria = 'UTILITY'): Plantilla {
    return {
        nombre,
        idioma: 'es',
        categoria,
        estado,
        aprobada: estado === 'APPROVED' || estado === 'FLAGGED',
        codigos_aviso: codigos,
        vista_previa: VISTA[codigos[0] ?? ''] ?? null,
    }
}

const CODIGOS = ['factura_por_vencer', 'factura_vencida', 'pago_recibido', 'corte_por_falta_de_pago', 'servicio_reactivado', 'bienvenida', 'bienvenida_servicio', 'corte_proximo', 'promesa_por_vencer', 'debito_fallido', 'debito_desactivado', 'suscripcion_suspendida', 'suscripcion_reactivada']

/** Todas aprobadas salvo `bienvenida` y `debito_fallido`, que Iris no tiene (tablero, estado `ok`). */
export function plantillasAprobadas(): Plantilla[] {
    return [
        plantilla('aviso_factura_por_vencer', 'APPROVED', ['factura_por_vencer']),
        plantilla('factura_vencida_v2', 'APPROVED', ['factura_vencida']),
        plantilla('corte_proximo', 'APPROVED', ['corte_proximo']),
        plantilla('corte_falta_de_pago', 'APPROVED', ['corte_por_falta_de_pago']),
        plantilla('servicio_reactivado', 'APPROVED', ['servicio_reactivado']),
        plantilla('pago_recibido', 'APPROVED', ['pago_recibido']),
        plantilla('promesa_por_vencer', 'APPROVED', ['promesa_por_vencer']),
        plantilla('bienvenida_servicio', 'APPROVED', ['bienvenida_servicio']),
        plantilla('debito_desactivado', 'APPROVED', ['debito_desactivado']),
        plantilla('suscripcion_cambio', 'APPROVED', ['suscripcion_suspendida', 'suscripcion_reactivada']),
    ]
}

/** Estado `revisar` del tablero: en revisión, con aviso de calidad, rechazada, pausada y en apelación. */
export function plantillasPorRevisar(): Plantilla[] {
    return [
        plantilla('aviso_factura_por_vencer', 'APPROVED', ['factura_por_vencer']),
        plantilla('factura_vencida_v2', 'APPROVED', ['factura_vencida']),
        plantilla('corte_proximo_v2', 'PENDING', ['corte_proximo']),
        plantilla('corte_falta_de_pago', 'FLAGGED', ['corte_por_falta_de_pago']),
        plantilla('servicio_reactivado', 'APPROVED', ['servicio_reactivado']),
        plantilla('pago_recibido', 'APPROVED', ['pago_recibido']),
        plantilla('promesa_por_vencer', 'REJECTED', ['promesa_por_vencer']),
        plantilla('bienvenida_servicio', 'APPROVED', ['bienvenida_servicio']),
        plantilla('debito_rechazado', 'PAUSED', ['debito_fallido']),
        plantilla('debito_desactivado', 'APPROVED', ['debito_desactivado']),
        plantilla('suscripcion_suspendida', 'APPROVED', ['suscripcion_suspendida']),
        plantilla('suscripcion_reactivada', 'IN_APPEAL', ['suscripcion_reactivada'], 'MARKETING'),
    ]
}

/** Como `plantillasWhatsappIris` de A6: combina las plantillas con la mensajería declarada. */
export function respuestaPlantillasIris(empresaId: number, plantillas: Plantilla[]): Respuesta {
    const declarados = CODIGOS
    return {
        empresa_id: empresaId,
        leido_en: new Date().toISOString(),
        plantillas,
        mensajeria: { declarada: true, entrega_auto: true, canales: [{ canal: 'whatsapp', codigos: declarados }] },
        avisos: CODIGOS.map((codigo) => {
            const aprobadas = plantillas.filter(p => p.aprobada && p.codigos_aviso.includes(codigo))
            return {
                codigo,
                plantilla_aprobada: aprobadas.length > 0,
                plantillas: aprobadas.map(p => ({ nombre: p.nombre, idioma: p.idioma })),
                canales: declarados.includes(codigo) ? ['whatsapp'] : [],
                entrega_auto: true,
            }
        }),
    }
}

function contratoAdmite(contrato: string | null, minimo: string): boolean {
    return contrato !== null && contrato.localeCompare(minimo, undefined, { numeric: true }) >= 0
}

async function responder(empresaId: number): Promise<RespuestaFixture> {
    const caso = forzado()
    const conector = leerConector()
    if (caso === 'apagado' || (!caso && (!conector.activo || !conector.url_base))) {
        return problemaTipado(422, 'iris_apagado', 'Conector Iris no disponible', 'El conector con Iris está apagado o sin configurar')
    }
    if (caso === 'version' || (!caso && !contratoAdmite(conector.contrato, '0.13.0'))) {
        return problemaTipado(422, 'iris_contrato_anterior', 'Iris no tiene la lectura de plantillas', `El conector con Iris habla el contrato ${conector.contrato ?? '(sin informar)'}; la lectura de plantillas de WhatsApp existe desde 0.13.0`)
    }
    if (caso === 'empresa') {
        return problemaTipado(422, 'iris_empresa_no_permitida', 'Empresa fuera del conector con Iris', `La empresa ${empresaId} no está en el alcance del conector con Iris`)
    }
    if (caso === '504') {
        return problemaTipado(504, 'iris_sin_respuesta', 'Iris no respondió', 'Iris no respondió en 5 s')
    }
    if (caso === '502') {
        return problemaTipado(502, 'iris_error', 'Error de Iris', 'Iris respondió 500')
    }
    if (caso === 'lento') {
        await new Promise(listo => setTimeout(listo, 30_000))
    }
    return { status: 200, cuerpo: respuestaPlantillasIris(empresaId, caso === 'revisar' ? plantillasPorRevisar() : plantillasAprobadas()) }
}

export const rutasPlantillasIris: RutasFixture = {
    'GET /api/v1/integraciones/iris/plantillas-whatsapp': conPermiso('notificaciones.ver_plantillas_iris', (solicitud) => {
        // Como la API: de la empresa activa; sin ella y con varias empresas, 422 `empresa_requerida`.
        const empresaId = empresaActivaDe(solicitud) ?? (bd.empresas.length === 1 ? bd.empresas[0]?.id ?? null : null)
        if (empresaId === null) {
            return problemaTipado(422, 'empresa_requerida', 'Empresa requerida', 'Elige la empresa con la que trabajas (cabecera X-Empresa-Id) o indica empresa_id')
        }
        return responder(empresaId)
    }),
}
