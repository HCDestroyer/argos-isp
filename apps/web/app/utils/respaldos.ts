import type { Schema } from '@argosisp/contracts'

type RespaldoApi = Schema<'Respaldo'>
type ServicioApi = Schema<'ServicioRespaldos'>
type ColorChip = 'success' | 'warning' | 'error' | 'info' | 'neutral'

/** Chip con ícono + texto + color (paleta viva del sistema visual). */
export interface ChipRespaldo {
    etiqueta: string
    color: ColorChip
    icono: string
}

/**
 * Tamaño de un respaldo como en el tablero: `1.84 GB`, `312 MB` (base 1000). `—` sin tamaño.
 */
export function formatearTamanoRespaldo(bytes: number | null | undefined): string {
    if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
        return '—'
    }
    const unidades = ['B', 'KB', 'MB', 'GB', 'TB'] as const
    let valor = bytes
    let unidad = 0
    while (valor >= 1000 && unidad < unidades.length - 1) {
        valor /= 1000
        unidad++
    }
    const decimales = unidad >= 3 ? 2 : 0
    return `${valor.toFixed(decimales)} ${unidades[unidad]}`
}

/** Fecha y hora de Guatemala del respaldo (el momento del pg_dump o, sin él, cuándo se pidió). */
export function fechaRespaldo(r: Pick<RespaldoApi, 'fecha' | 'solicitado_en'>): { dia: string, hora: string } {
    const valor = r.fecha ?? r.solicitado_en
    return { dia: formatearDiaMesAnio(valor), hora: formatearHora(valor) }
}

/** «Manual · Ana Castillo» o «Automático · Diario». */
export function tipoRespaldo(r: Pick<RespaldoApi, 'origen' | 'solicitado_por'>): { tipo: string, quien: string } {
    return r.origen === 'manual'
        ? { tipo: 'Manual', quien: r.solicitado_por?.nombre ?? 'Desde el panel' }
        : { tipo: 'Automático', quien: 'Diario' }
}

/** El estado con su nota debajo (tablero Respaldos): Listo + «Verificado», Respaldando, en espera, Falló con su causa. */
export function estadoRespaldo(r: RespaldoApi): ChipRespaldo & { nota: string } {
    switch (r.estado) {
        case 'listo':
            return {
                etiqueta: 'Listo',
                color: 'success',
                icono: 'i-lucide-check',
                nota: r.aviso ?? (r.cifrado === false ? 'Sin cifrar: no se descarga' : r.verificado ? 'Verificado' : 'Sin verificar'),
            }
        case 'en_curso':
            return { etiqueta: 'Respaldando', color: 'info', icono: 'i-lucide-refresh-cw', nota: `Empezó ${formatearHora(r.iniciado_en ?? r.solicitado_en)} · la lista se actualiza sola` }
        case 'solicitado':
            return { etiqueta: 'Pedido · en espera', color: 'info', icono: 'i-lucide-clock', nota: r.aviso ?? 'Esperando al servicio de respaldos' }
        case 'fallido':
            return { etiqueta: 'Falló', color: 'error', icono: 'i-lucide-circle-x', nota: r.causa ?? 'El servicio no dijo por qué' }
        case 'borrado':
            return { etiqueta: 'Borrado', color: 'neutral', icono: 'i-lucide-trash-2', nota: r.borrado_por ? `Lo borró ${r.borrado_por.nombre}${r.borrado_en ? ` · ${formatearDiaMesAnio(r.borrado_en)}` : ''}` : 'Borrado a mano' }
        case 'expirado':
            return { etiqueta: 'Expirado', color: 'neutral', icono: 'i-lucide-hourglass', nota: 'Lo quitó la retención' }
    }
}

/** Dónde está: Local y remoto, Solo local (ámbar: la copia remota se reintenta sola) o Local. */
export function ubicacionRespaldo(ubicacion: RespaldoApi['ubicacion']): ChipRespaldo | null {
    switch (ubicacion) {
        case 'local_y_remoto':
            return { etiqueta: 'Local y remoto', color: 'success', icono: 'i-lucide-cloud' }
        case 'solo_local':
            return { etiqueta: 'Solo local', color: 'warning', icono: 'i-lucide-triangle-alert' }
        case 'local':
            return { etiqueta: 'Local', color: 'info', icono: 'i-lucide-server' }
        default:
            return null
    }
}

/**
 * Por qué un respaldo `solo_local` no está en el almacenamiento externo (INF-7, A6): `sin_cifrar` no se
 * sube porque falta la clave age; `copia_pendiente` la copia falló y se reintenta. `null` en los demás.
 */
export function motivoUbicacion(r: Pick<RespaldoApi, 'ubicacion' | 'ubicacion_motivo'>): string | null {
    if (r.ubicacion !== 'solo_local') {
        return null
    }
    switch (r.ubicacion_motivo) {
        case 'sin_cifrar':
            return 'No se copió al almacenamiento externo porque no hay clave de cifrado'
        case 'copia_pendiente':
            return 'Copia externa pendiente'
        default:
            return null
    }
}

/** Comando que crea la clave de cifrado de los respaldos en el servidor (`argosisp clave-respaldos`, A6). */
export const COMANDO_CLAVE_RESPALDOS = 'sudo argosisp clave-respaldos generar'

/** Un respaldo que todavía avanza: la lista se vuelve a leer sola. */
export function respaldoAvanza(r: Pick<RespaldoApi, 'estado'>): boolean {
    return r.estado === 'solicitado' || r.estado === 'en_curso'
}

/** «09:15 a 09:23 (8 min)»; `null` si no empezó o no terminó. */
export function duracionRespaldo(r: Pick<RespaldoApi, 'iniciado_en' | 'terminado_en'>): string | null {
    if (!r.iniciado_en || !r.terminado_en) {
        return null
    }
    const minutos = Math.max(0, Math.round((new Date(r.terminado_en).getTime() - new Date(r.iniciado_en).getTime()) / 60_000))
    return `${formatearHora(r.iniciado_en)} a ${formatearHora(r.terminado_en)} (${minutos} min)`
}

/** SHA-256 corto para leerlo de un vistazo: `3f9a6c0e…b7d41c21e`. */
export function shaCorto(sha: string | null | undefined): string {
    if (!sha) {
        return '—'
    }
    return sha.length > 20 ? `${sha.slice(0, 8)}…${sha.slice(-9)}` : sha
}

/** Las cuatro piezas del servicio de respaldos (arriba de la lista). */
export function resumenServicio(s: ServicioApi): { servicio: ChipRespaldo, cifrado: ChipRespaldo, remoto: ChipRespaldo, retencion: string } {
    return {
        servicio: s.disponible
            ? { etiqueta: 'Responde', color: 'success', icono: 'i-lucide-check' }
            : { etiqueta: 'No responde', color: 'error', icono: 'i-lucide-x' },
        cifrado: s.cifrado === true
            ? { etiqueta: 'Cifrado con age', color: 'success', icono: 'i-lucide-lock' }
            : s.cifrado === false
                ? { etiqueta: 'Sin cifrar: no se descargan', color: 'warning', icono: 'i-lucide-lock-open' }
                : { etiqueta: 'Sin dato', color: 'neutral', icono: 'i-lucide-circle-help' },
        // INF-7: con destino remoto y sin clave age nada sale del servidor
        remoto: s.remoto === true && s.remoto_sin_cifrar === true
            ? { etiqueta: 'Detenida: falta la clave', color: 'warning', icono: 'i-lucide-cloud-off' }
            : s.remoto === true
                ? { etiqueta: 'Sí, copia remota', color: 'success', icono: 'i-lucide-cloud' }
                : s.remoto === false
                    ? { etiqueta: 'No, solo en el servidor', color: 'warning', icono: 'i-lucide-server' }
                    : { etiqueta: 'Sin dato', color: 'neutral', icono: 'i-lucide-circle-help' },
        retencion: s.retencion_dias === null ? '—' : s.retencion_dias === 1 ? '1 día' : `${s.retencion_dias} días`,
    }
}

/**
 * Por qué no se puede pedir un respaldo ahora (el botón queda apagado con el motivo al lado), o
 * `null`: el servicio no responde, o ya hay uno manual pedido o corriendo (la API daría 409).
 */
export function motivoSinRespaldarDe(servicio: ServicioApi | null, filas: readonly RespaldoApi[]): string | null {
    if (!servicio) {
        return null
    }
    if (!servicio.configurado || !servicio.disponible) {
        return 'El servicio no responde'
    }
    if (filas.some(r => r.origen === 'manual' && respaldoAvanza(r))) {
        return 'Ya hay un respaldo manual en curso'
    }
    return null
}
