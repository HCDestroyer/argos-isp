import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'

/**
 * Importar desde otro sistema (tableros `Pend1203Importar*`, aprobados por el PM el 3 dic 2026;
 * `contratos/importar-otros.md`): nombres de las fases, el estado de cada router para las claves
 * PPPoE y lo que bloquea «Importar» (respuesta 2).
 */
type Corrida = Schema<'CorridaImportacion'>
type Resultado = Schema<'ResultadoImportacion'>
type ClavesRouter = Resultado['claves_routers'][number]

export type OrigenImportar = Corrida['origen']

export const NOMBRE_ORIGEN: Record<OrigenImportar, string> = {
    mikrowisp: 'Mikrowisp',
    smartisp: 'SmartISP',
    wisphub: 'WispHub',
    csv: 'Otro sistema · Excel o CSV',
}

type Fase = NonNullable<Corrida['fase']>

/** Las fases en el orden del importador, con su nombre corto. */
export const FASES_IMPORTAR: { fase: Fase, titulo: string }[] = [
    { fase: 'leyendo', titulo: 'Leyendo el origen' },
    { fase: 'routers', titulo: 'Routers' },
    { fase: 'redes', titulo: 'Redes' },
    { fase: 'planes', titulo: 'Planes' },
    { fase: 'zonas', titulo: 'Zonas' },
    { fase: 'clientes', titulo: 'Clientes' },
    { fase: 'servicios', titulo: 'Servicios' },
    { fase: 'facturas', titulo: 'Facturas' },
    { fase: 'pagos', titulo: 'Pagos' },
    { fase: 'saldos', titulo: 'Saldos a favor' },
    { fase: 'promesas', titulo: 'Promesas' },
    { fase: 'cuadre', titulo: 'Cuadre' },
]

export function tituloFase(fase: Corrida['fase']): string {
    return FASES_IMPORTAR.find(f => f.fase === fase)?.titulo ?? 'Preparando'
}

/** Estado de cada fase en la lista del paso 4: hecha, en curso o en espera. */
export function estadoFase(corrida: Pick<Corrida, 'fase' | 'estado'>, fase: Fase): 'hecha' | 'actual' | 'espera' {
    const actual = FASES_IMPORTAR.findIndex(f => f.fase === corrida.fase)
    const esta = FASES_IMPORTAR.findIndex(f => f.fase === fase)
    if (corrida.estado === 'terminada') {
        return 'hecha'
    }
    if (esta < actual) {
        return 'hecha'
    }
    return esta === actual ? 'actual' : 'espera'
}

/**
 * «Importando de WispHub · Servicios» (la isla agrega «412 de 1,318»). En csv, el nombre del sistema
 * que exportó los archivos («Importando de Gestión Pro · Servicios»).
 */
export function textoIslaImportar(corrida: Pick<Corrida, 'origen' | 'fase' | 'fase_detalle'> & Partial<Pick<Corrida, 'sistema' | 'sistema_nombre'>>): string {
    return `Importando de ${nombreSistemaCorrida(corrida)} · ${tituloFase(corrida.fase)}`
}

export function enCurso(corrida: Pick<Corrida, 'estado'>): boolean {
    return corrida.estado === 'en_cola' || corrida.estado === 'corriendo'
}

export function estadoCorrida(corrida: Pick<Corrida, 'estado' | 'en_seco'>): { label: string, color: BadgeProps['color'], icon: string } {
    switch (corrida.estado) {
        case 'en_cola':
            return { label: 'En cola', color: 'neutral', icon: 'i-lucide-clock' }
        case 'corriendo':
            return { label: 'Corriendo', color: 'info', icon: 'i-lucide-loader' }
        case 'fallida':
            return { label: 'Se detuvo', color: 'error', icon: 'i-lucide-x' }
        default:
            return corrida.en_seco
                ? { label: 'Vista previa', color: 'neutral', icon: 'i-lucide-eye' }
                : { label: 'Terminada', color: 'success', icon: 'i-lucide-check' }
    }
}

/** Router y claves PPPoE (tablero ImportarRevisar): estado, consecuencia y la acción que lo arregla. */
export function estadoClavesRouter(router: Pick<ClavesRouter, 'estado'>): { label: string, color: BadgeProps['color'], icon: string, accion: 'agregar' | 'leer' | 'revisar' | null } {
    switch (router.estado) {
        case 'listo':
            return { label: 'Agregado · respondió', color: 'success', icon: 'i-lucide-check', accion: null }
        case 'no_agregado':
            return { label: 'No agregado a Argos', color: 'error', icon: 'i-lucide-x', accion: 'agregar' }
        case 'inalcanzable':
            return { label: 'No responde', color: 'warning', icon: 'i-lucide-triangle-alert', accion: 'leer' }
        case 'sin_permiso':
            return { label: 'Sin permiso sensitive', color: 'warning', icon: 'i-lucide-lock', accion: 'revisar' }
        default:
            return { label: 'Sin credenciales', color: 'warning', icon: 'i-lucide-key-round', accion: 'revisar' }
    }
}

/**
 * «Importar» se deshabilita si hay routers que dejarían servicios sin clave PPPoE, salvo la casilla
 * «Importar igual» (desmarcada de fábrica, respuesta 2 del PM).
 */
export function importarBloqueado(resultado: Pick<Resultado, 'sin_clave'>, aceptarClavesNuevas: boolean): boolean {
    return resultado.sin_clave > 0 && !aceptarClavesNuevas
}

/** Servicios que entran (creados y ya existentes del resumen). */
export function serviciosQueEntran(resultado: Pick<Resultado, 'resumen'>): number {
    return resultado.resumen.servicios.creados + resultado.resumen.servicios.existentes
}

/** Filas del resumen por entidad (tablero ImportarRevisar, pestaña Resumen). */
export const ENTIDADES_RESUMEN: { clave: keyof Resultado['resumen'], titulo: string, icono: string }[] = [
    { clave: 'routers', titulo: 'Routers', icono: 'i-lucide-server' },
    { clave: 'redes', titulo: 'Redes', icono: 'i-lucide-network' },
    { clave: 'planes', titulo: 'Planes', icono: 'i-lucide-gauge' },
    { clave: 'zonas', titulo: 'Zonas', icono: 'i-lucide-map' },
    { clave: 'clientes', titulo: 'Clientes', icono: 'i-lucide-users' },
    { clave: 'servicios', titulo: 'Servicios', icono: 'i-lucide-wifi' },
    { clave: 'facturas', titulo: 'Facturas', icono: 'i-lucide-receipt' },
    { clave: 'pagos', titulo: 'Pagos', icono: 'i-lucide-banknote' },
    { clave: 'saldos', titulo: 'Saldos a favor', icono: 'i-lucide-wallet' },
    { clave: 'promesas', titulo: 'Promesas', icono: 'i-lucide-calendar-clock' },
]

/** CSV de las claves PPPoE nuevas (respuesta 3: la lista con su CSV; el envío en lote por el ACS, después). */
export function filasClavesNuevas(resultado: Pick<Resultado, 'claves_nuevas'>): string[][] {
    return [['Servicio en el origen', 'Usuario PPPoE', 'Router', 'Por qué', 'Cómo llega al equipo'], ...resultado.claves_nuevas.map(c => [c.servicio_origen, c.user_ppp, c.router_origen, c.motivo, c.entrega === 'acs' ? 'Por el ACS' : 'Visita'])]
}

/** CSV de los grupos con el mismo DPI o NIT. */
export function filasMismoDocumento(resultado: Pick<Resultado, 'mismo_documento'>): string[][] {
    return [['Tipo', 'Documento', 'Clientes en el origen'], ...resultado.mismo_documento.map(g => [g.tipo.toUpperCase(), g.documento, g.clientes_origen.join(' · ')])]
}
