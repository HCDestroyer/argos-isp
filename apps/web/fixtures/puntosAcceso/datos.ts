import type { Schema } from '@argosisp/contracts'

/**
 * Puntos de acceso de los fixtures (`contratos/antenas.md`, A1). Los puertos PON son las filas de
 * `bd.redAcceso.puertosPon` (la API renombró la tabla: mismo id); aquí van las antenas y lo que la API
 * guarda junto al punto (router y rango del PON, servicios que cuelgan de él, tramos de historial y
 * movimientos).
 */
export type FilaAntena = Omit<Schema<'PuntoAcceso'>, 'etiqueta' | 'olt_nombre' | 'router_nombre' | 'zona_nombre' | 'ocupacion' | 'redes_ipv4' | 'vlans' | 'servicios' | 'movimiento_en_curso_id' | 'solo_lectura' | 'servicios_ip_publica'>

export interface PuntosAccesoFixtures {
    antenas: FilaAntena[]
    /** Router de cada puerto PON (en la API, `puntos_acceso.router_id`). */
    routerPon: Record<number, number | null>
    /** Rango de cada punto: ids de `redes_ipv4` (en la API, `redes_ipv4.punto_acceso_id`). */
    rangos: Record<number, number[]>
    /** Servicios de cada punto (en la API, `servicios.punto_acceso_id`). */
    servicios: Record<number, number[]>
    tramos: (Schema<'TramoRouterPunto'> & { punto_acceso_id: number })[]
    movimientos: Schema<'MovimientoPuntoAcceso'>[]
    /** Servicios que el job deja `fallido` (pruebas de «Reintentar los fallidos»), con su motivo. */
    fallaran: Record<number, string>
    /** Servicios con IP pública que el router nuevo no puede reasignar: quedan «IP pública pendiente». */
    sinPublicaLibre: number[]
}

const creado = '2025-02-14T16:00:00.000Z'
const meta = { version: 4, created_at: creado, updated_at: creado }
const antena = { origen: 'argos', id_externo: null, olt_id: null, olt_nombre: null, identificador: null } as const

/** Primer id de antena: los de puerto PON son de la misma tabla y van antes. */
export const PRIMERA_ANTENA = 101

export function puntosAccesoInicial(): PuntosAccesoFixtures {
    return {
        antenas: [
            {
                id: 101,
                tipo: 'antena',
                nombre: 'Sector Norte 5G',
                router_id: 1,
                empresa_id: null,
                zona_id: 1,
                activo: true,
                descripcion: null,
                ...antena,
                antena: { tipo_antena: 'sectorial', marca: 'Ubiquiti', modelo: 'LiteAP AC', ip_gestion: '10.90.0.21', frecuencia_mhz: 5820, ancho_canal_mhz: 40, ssid: 'RDV-NORTE-5G', coordenadas: '14.6612,-90.8198', azimut_grados: 45, altura_m: 30, puerto_gestion: 443, usuario_gestion: 'ubnt', tiene_clave: true },
                ...meta,
            },
            {
                id: 102,
                tipo: 'antena',
                nombre: 'Enlace Torre Playa',
                router_id: 2,
                empresa_id: 1,
                zona_id: 3,
                activo: true,
                descripcion: 'Enlace punto a punto a la torre de la playa',
                ...antena,
                antena: { tipo_antena: 'ptp', marca: 'Ubiquiti', modelo: 'airFiber 5XHD', ip_gestion: null, frecuencia_mhz: 5500, ancho_canal_mhz: null, ssid: null, coordenadas: null, azimut_grados: null, altura_m: null, puerto_gestion: null, usuario_gestion: null, tiene_clave: false },
                ...meta,
                version: 1,
            },
            {
                id: 103,
                tipo: 'antena',
                nombre: 'Sector Este',
                router_id: 1,
                empresa_id: null,
                zona_id: 2,
                activo: false,
                descripcion: null,
                ...antena,
                antena: { tipo_antena: 'sectorial', marca: 'Ubiquiti', modelo: 'LiteAP AC', ip_gestion: null, frecuencia_mhz: null, ancho_canal_mhz: null, ssid: null, coordenadas: null, azimut_grados: null, altura_m: null, puerto_gestion: null, usuario_gestion: null, tiene_clave: false },
                ...meta,
                version: 2,
            },
        ],
        routerPon: { 1: 1, 2: 2, 3: null },
        rangos: { 101: [1], 103: [2] },
        servicios: { 101: [1, 3, 4, 6], 102: [], 103: [], 1: [7, 8] },
        tramos: [
            { id: 1, punto_acceso_id: 101, router_id: 1, router_nombre: 'RB-Centro', desde: creado, hasta: null, movido_por: 1, movido_por_nombre: 'Administrador', motivo: 'Alta de la antena', movimiento_id: null },
            { id: 2, punto_acceso_id: 102, router_id: 2, router_nombre: 'CCR-Mixco', desde: creado, hasta: null, movido_por: 1, movido_por_nombre: 'Administrador', motivo: 'Alta de la antena', movimiento_id: null },
            { id: 3, punto_acceso_id: 103, router_id: 1, router_nombre: 'RB-Centro', desde: creado, hasta: null, movido_por: 1, movido_por_nombre: 'Administrador', motivo: 'Alta de la antena', movimiento_id: null },
        ],
        movimientos: [],
        fallaran: { 4: 'CCR-Mixco tiene 2 servidores PPPoE: hay que elegir uno en el servicio.' },
        sinPublicaLibre: [6],
    }
}
