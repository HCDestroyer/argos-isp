import type { Schema } from '@argosisp/contracts'

/**
 * Textos del aprovisionamiento de un servicio (`GET /aprovisionamientos/:id`, A6 y A1): el nombre de
 * cada paso y la causa de un fallo en palabras simples, incluido el paso de la TV en Nodo (N-A6,
 * contrato Iris 0.17.0 §12.2).
 */
type Aprovisionamiento = Schema<'Aprovisionamiento'>
type Paso = NonNullable<Aprovisionamiento['pasos']>[number]['paso']

export const PASOS_APROVISIONAMIENTO: Record<Paso, string> = {
    ip: 'IP',
    equipo: 'Equipo',
    wifi: 'Wi-Fi inicial',
    activacion: 'Activación',
    iptv: 'TV (Nodo)',
}

/** La causa en palabras simples; las que no se conocen, el `detalle` de la API o el código. */
export function textoCausaAprovisionamiento(a: Pick<Aprovisionamiento, 'causa' | 'detalle' | 'codigo_nodo'>): string {
    switch (a.causa) {
        case 'nodo_no_disponible':
            return 'Nodo no respondió; se puede reintentar'
        case 'nodo_rechazo':
            return `Nodo rechazó el alta${a.codigo_nodo ? ` («${a.codigo_nodo}»)` : ''}`
        default:
            return a.detalle ?? a.causa ?? 'falló'
    }
}

/** «No se aprovisionó: … (TV (Nodo))»: la causa y el paso que falló. */
export function resultadoFalloAprovisionamiento(a: Pick<Aprovisionamiento, 'causa' | 'detalle' | 'codigo_nodo' | 'pasos'>): string {
    const fallido = a.pasos?.find(p => p.estado === 'fallido')
    return `No se aprovisionó: ${textoCausaAprovisionamiento(a)}${fallido ? ` (${PASOS_APROVISIONAMIENTO[fallido.paso]})` : ''}`
}

/**
 * Solo la TV se puede reintentar desde el panel (`POST /aprovisionamientos/:id/reintentar-iptv`):
 * el paso `iptv` falló, la API lo marca `reintentable` y la causa es que Nodo no respondió. El
 * servicio ya está activo; solo falta la TV.
 */
export function puedeReintentarIptv(a: Pick<Aprovisionamiento, 'estado' | 'causa' | 'reintentable' | 'pasos'>): boolean {
    return a.estado === 'fallido'
        && a.causa === 'nodo_no_disponible'
        && a.reintentable !== false
        && Boolean(a.pasos?.some(p => p.paso === 'iptv' && p.estado === 'fallido'))
}
