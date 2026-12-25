import type { Schema } from '@argosisp/contracts'

type Respaldo = Schema<'Respaldo'>

const GB = 1_000_000_000
const MB = 1_000_000
const ANA = { id: 1, nombre: 'Ana Castillo' }
const LUIS = { id: 2, nombre: 'Luis Pérez' }

/** Un respaldo como lo devuelve `GET /respaldos` (A6), con los valores por defecto de la API. */
function respaldo(datos: Partial<Respaldo> & Pick<Respaldo, 'id' | 'origen' | 'estado' | 'solicitado_en'>): Respaldo {
    return {
        clave: null,
        fecha: null,
        solicitado_por: null,
        iniciado_en: null,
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
        ...datos,
    }
}

/** Uno listo con todo (tablero Respaldos): clave, archivos, tamaños y SHA-256. */
function listo(id: number, origen: Respaldo['origen'], fechaUtc: string, extra: Partial<Respaldo> = {}): Respaldo {
    const sello = fechaUtc.replace(/[-:]/g, '').replace(/\.\d+/, '')
    const clave = `argosisp-${sello}${origen === 'manual' ? '-manual' : ''}`
    const cifrado = extra.cifrado ?? true
    const fin = new Date(new Date(fechaUtc).getTime() + 8 * 60_000).toISOString()
    return respaldo({
        id,
        origen,
        estado: 'listo',
        clave,
        fecha: fechaUtc,
        solicitado_en: new Date(new Date(fechaUtc).getTime() - 60_000).toISOString(),
        iniciado_en: fechaUtc,
        terminado_en: fin,
        archivo: `${clave}.dump${cifrado ? '.age' : ''}`,
        tamano_bytes: 1.84 * GB,
        cifrado,
        sha256: `3f9a6c0e${'5d2b1a90'.repeat(6)}b7d41c21e`.slice(0, 64),
        verificado: true,
        ubicacion: 'local_y_remoto',
        version_argosisp: '1.39.0',
        ultima_migracion: '1765584000000',
        filas_total: 4_812_330,
        comprobantes: { archivo: `${clave}.comprobantes.tar${cifrado ? '.age' : ''}`, tamano_bytes: 312 * MB, cifrado, sha256: `9c1e${'a7'.repeat(30)}`, archivos: 18_204 },
        descargable: cifrado,
        borrable: origen === 'manual',
        ...extra,
    })
}

/** La lista del tablero: manuales y automáticos, uno solo local, uno fallido y uno sin cifrar. */
export function respaldosIniciales(): Respaldo[] {
    return [
        listo(7, 'manual', '2026-12-13T15:15:02.000Z', { solicitado_por: ANA }),
        listo(6, 'programado', '2026-12-13T03:14:00.000Z'),
        listo(5, 'programado', '2026-12-12T03:13:00.000Z', { tamano_bytes: 1.83 * GB, ubicacion: 'solo_local', ubicacion_motivo: 'copia_pendiente', aviso: 'Copia remota falló; se reintenta sola' }),
        respaldo({ id: 4, origen: 'programado', estado: 'fallido', solicitado_en: '2026-12-11T03:13:00.000Z', iniciado_en: '2026-12-11T03:13:00.000Z', terminado_en: '2026-12-11T03:13:40.000Z', causa: 'Sin espacio libre en el servidor de respaldos' }),
        listo(3, 'manual', '2026-12-10T22:05:00.000Z', { solicitado_por: LUIS, tamano_bytes: 1.82 * GB }),
        listo(2, 'programado', '2026-12-10T03:13:00.000Z', { tamano_bytes: 1.82 * GB }),
        listo(1, 'programado', '2026-12-03T03:13:00.000Z', { tamano_bytes: 1.79 * GB, cifrado: false, ubicacion: 'local', aviso: 'Sin cifrar: es de antes de configurar las claves age' }),
    ]
}

/** El servicio `backup` respondiendo, con age y copia remota (`servicio` de `GET /respaldos`). */
export function servicioRespaldosInicial(): Schema<'ServicioRespaldos'> {
    return { configurado: true, disponible: true, error: null, cifrado: true, remoto: true, remoto_sin_cifrar: false, retencion_dias: 14, hora_diaria: '21:13', en_curso: false }
}
