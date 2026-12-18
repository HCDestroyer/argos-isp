import db from '@adonisjs/lucid/services/db'
import { NoEncontrado, ValidacionFallida } from '#shared/errores'
import type { Transaccion } from '#shared/domain_action'
import { normalizarMac, normalizarSerie } from '#inventario/unidades'
import { equiposDelServicio } from '#inventario/comodato'

/**
 * Equipos en casa del cliente por servicio y sus claves (decisión del PM del 4 dic 2026, «Claves de los
 * equipos del cliente»; contrato `equipos-olt-acs.md` §10.15). Un servicio inalámbrico tiene antena del
 * cliente (CPE) y router; uno de fibra, la ONU y, si lo hay, un router propio. Uno por rol y servicio.
 *
 * La clave va cifrada en reposo (`cifrar()`) y **nunca** sale en listas, eventos, bitácora, avisos ni en
 * el portal: solo `equipos_cliente.ver_clave` la devuelve, y queda auditado quién la vio.
 */

export const TABLA_EQUIPOS_CLIENTE = 'integraciones.equipos_cliente'

/**
 * `decodificador` (N-A5, `contratos/nodo-iptv.md` §4.2): decodificador o app de TV que reporta Nodo, varios
 * por servicio, con el `equipo_id` de Nodo como llave. Solo lo escribe Nodo (`POST /iptv/abonados/{id}/equipos`):
 * el panel e Iris agregan los demás roles (`ROLES_EQUIPO_MANUALES`).
 */
export const ROLES_EQUIPO = ['antena_cliente', 'router_cliente', 'onu', 'decodificador'] as const
export type RolEquipo = (typeof ROLES_EQUIPO)[number]
/** Roles que se agregan desde el panel o Iris (uno por rol y servicio) */
export const ROLES_EQUIPO_MANUALES = ['antena_cliente', 'router_cliente', 'onu'] as const

/** Campos de datos (sin la clave) que se agregan y editan. */
export const CAMPOS_EQUIPO = [
    'marca',
    'modelo',
    'serie',
    'mac',
    'ip_gestion',
    'puerto',
    'usuario',
    'unidad_id',
] as const

export interface FilaEquipoCliente {
    id: number
    servicio_id: number
    empresa_id: number
    rol: RolEquipo
    marca: string | null
    modelo: string | null
    serie: string | null
    mac: string | null
    ip_gestion: string | null
    puerto: number | null
    usuario: string | null
    clave_cifrada: string | null
    clave_cambiada_en: Date | string | null
    clave_cambiada_por: number | null
    unidad_id: number | null
    /** decodificador: `equipo_id` de Nodo, modo, tipo, estado y fechas (N-A5) */
    nodo_equipo_id?: string | null
    modo?: 'stb' | 'app' | null
    tipo_dispositivo?: string | null
    estado_nodo?: 'habilitado' | 'configurado' | 'revocado' | null
    habilitado_en?: Date | string | null
    ultima_conexion?: Date | string | null
    revocado_en?: Date | string | null
    version: number
    created_at: Date | string
    updated_at: Date | string
}

export interface VistaEquipoCliente {
    id: number
    servicio_id: number
    rol: RolEquipo
    marca: string | null
    modelo: string | null
    serie: string | null
    mac: string | null
    ip_gestion: string | null
    puerto: number | null
    usuario: string | null
    /** hay clave guardada (nunca se devuelve aquí) */
    tiene_clave: boolean
    clave_cambiada_en: string | null
    unidad_id: number | null
    /** solo en un `decodificador`: lo que reporta Nodo (N-A5); null en los demás roles */
    nodo: {
        equipo_id: string
        modo: 'stb' | 'app' | null
        tipo: string | null
        estado: 'habilitado' | 'configurado' | 'revocado'
        habilitado_en: string | null
        ultima_conexion: string | null
        revocado_en: string | null
    } | null
    version: number
    actualizado_en: string
}

const fechaIso = (v: Date | string | null | undefined) =>
    v === null || v === undefined ? null : new Date(v).toISOString()

export function vistaEquipoCliente(f: FilaEquipoCliente): VistaEquipoCliente {
    return {
        id: Number(f.id),
        servicio_id: Number(f.servicio_id),
        rol: f.rol,
        marca: f.marca,
        modelo: f.modelo,
        serie: f.serie,
        mac: f.mac,
        ip_gestion: f.ip_gestion,
        puerto: f.puerto === null ? null : Number(f.puerto),
        usuario: f.usuario,
        tiene_clave: f.clave_cifrada !== null,
        clave_cambiada_en: f.clave_cambiada_en === null ? null : new Date(f.clave_cambiada_en).toISOString(),
        unidad_id: f.unidad_id === null ? null : Number(f.unidad_id),
        nodo:
            f.rol === 'decodificador' && f.nodo_equipo_id
                ? {
                      equipo_id: f.nodo_equipo_id,
                      modo: f.modo ?? null,
                      tipo: f.tipo_dispositivo ?? null,
                      estado: f.estado_nodo ?? 'habilitado',
                      habilitado_en: fechaIso(f.habilitado_en),
                      ultima_conexion: fechaIso(f.ultima_conexion),
                      revocado_en: fechaIso(f.revocado_en),
                  }
                : null,
        version: Number(f.version),
        actualizado_en: new Date(f.updated_at).toISOString(),
    }
}

/** `GET /servicios/:id/equipos-cliente`: sin la clave. */
export async function equiposClienteDelServicio(servicioId: number): Promise<VistaEquipoCliente[]> {
    const filas = (await db
        .from(TABLA_EQUIPOS_CLIENTE)
        .where('servicio_id', servicioId)
        // los decodificadores revocados por Nodo ya no están en casa del cliente
        .where((q) => q.whereNot('rol', 'decodificador').orWhereNot('estado_nodo', 'revocado'))
        .orderByRaw(
            `array_position(ARRAY['antena_cliente', 'onu', 'router_cliente', 'decodificador']::text[], rol), id`,
        )) as FilaEquipoCliente[]
    return filas.map(vistaEquipoCliente)
}

/** El equipo del servicio (bloqueado); 404 si no es de ese servicio. */
export async function equipoDelServicio(
    t: Transaccion,
    servicioId: number,
    equipoId: number,
): Promise<FilaEquipoCliente> {
    const fila = (await t.trx
        .from(TABLA_EQUIPOS_CLIENTE)
        .where({ id: equipoId, servicio_id: servicioId })
        .forUpdate()
        .first()) as FilaEquipoCliente | null
    if (!fila) throw new NoEncontrado(`El equipo ${equipoId} no es de este servicio`)
    t.fijarEntidad('equipo_cliente', Number(fila.id))
    t.fijarEmpresa(Number(fila.empresa_id))
    return fila
}

/** El servicio (bloqueado) con su empresa y cliente. */
export async function servicioDeEquipos(
    t: Transaccion,
    servicioId: number,
): Promise<{ empresa_id: number; cliente_id: number }> {
    const fila = (await t.trx
        .from('core.servicios')
        .where('id', servicioId)
        .forUpdate()
        .select('empresa_id', 'cliente_id')
        .first()) as { empresa_id: number; cliente_id: number } | null
    if (!fila) throw new NoEncontrado(`El servicio ${servicioId} no existe`)
    t.fijarEmpresa(Number(fila.empresa_id))
    return { empresa_id: Number(fila.empresa_id), cliente_id: Number(fila.cliente_id) }
}

export interface DatosEquipo {
    marca?: string | null
    modelo?: string | null
    serie?: string | null
    mac?: string | null
    ip_gestion?: string | null
    puerto?: number | null
    usuario?: string | null
    unidad_id?: number | null
}

/** Normaliza serie y MAC y revisa que la unidad de comodato sea del servicio (lectura pública de inventario). */
export async function normalizarDatos(servicioId: number, datos: DatosEquipo): Promise<DatosEquipo> {
    const salida: DatosEquipo = { ...datos }
    if (datos.serie !== undefined) salida.serie = normalizarSerie(datos.serie)
    if (datos.mac !== undefined && datos.mac !== null) {
        const mac = normalizarMac(datos.mac)
        if (!mac) throw new ValidacionFallida([{ field: 'mac', rule: 'mac', message: 'La MAC no es válida' }])
        salida.mac = mac
    }
    if (datos.unidad_id !== undefined && datos.unidad_id !== null) {
        const comodato = await equiposDelServicio(servicioId)
        if (!comodato.some((u) => Number(u.id) === datos.unidad_id)) {
            throw new ValidacionFallida([
                {
                    field: 'unidad_id',
                    rule: 'comodato',
                    message: 'La unidad no está en comodato en este servicio',
                },
            ])
        }
    }
    return salida
}

/**
 * Diff de datos para `audit.cambios`. La clave va con el nombre `password` (campo sensible: se escribe
 * `***`), con el texto cifrado como valor crudo para que un cambio de clave sí deje su fila.
 */
export function planoAuditable(f: Partial<FilaEquipoCliente> | null): Record<string, unknown> | null {
    if (!f) return null
    const salida: Record<string, unknown> = {}
    for (const c of ['rol', ...CAMPOS_EQUIPO] as const) {
        if (c in f) salida[c] = f[c as keyof FilaEquipoCliente] ?? null
    }
    if ('clave_cifrada' in f) salida.password = f.clave_cifrada ?? null
    return salida
}
