import { DomainAction, type Transaccion } from '#shared/domain_action'
import { SolicitudInvalida, ValidacionFallida } from '#shared/errores'
import { servicioDeNodo, vistaDecodificador, type DecodificadorVista } from '#core/iptv'
import { empresasQueCompartenNodo } from '#integraciones/nodo/configuracion'
import { TABLA_EQUIPOS_CLIENTE } from '#integraciones/equipos/equipos_cliente'
import { normalizarMac, normalizarSerie } from '#inventario/unidades'

export const MODOS_EQUIPO_IPTV = ['stb', 'app'] as const
export const ACCIONES_EQUIPO_IPTV = ['habilitado', 'configurado', 'revocado'] as const
export const TIPOS_EQUIPO_IPTV = [
    'android_tv',
    'fire_tv',
    'webos',
    'tizen',
    'roku',
    'ios',
    'android_movil',
    'otro',
] as const

export interface EntradaReportarEquipoIptv {
    servicio_id: number
    /** id del equipo en Nodo (siempre; la llave) */
    equipo_id: string | number
    mac?: string | null
    serie?: string | null
    modo: (typeof MODOS_EQUIPO_IPTV)[number]
    tipo?: string | null
    accion: (typeof ACCIONES_EQUIPO_IPTV)[number]
    ocurrido_en: string
    cliente_id?: number | null
    empresa_id?: number | null
}

export interface SalidaReportarEquipoIptv {
    servicio_id: number
    /** `aplicado`, o `ignorado` si ya había un aviso más nuevo del mismo equipo (o un revocado de uno desconocido) */
    resultado: 'aplicado' | 'ignorado'
    equipo: DecodificadorVista | null
    /** servicios donde se revocó el mismo equipo porque pasó a este abonado */
    revocado_en_servicios: number[]
}

type Fila = Record<string, any>

const ultimaMarca = (f: Fila): number =>
    Math.max(
        ...[f.habilitado_en, f.ultima_conexion, f.revocado_en]
            .filter((v) => v !== null && v !== undefined)
            .map((v) => new Date(v).getTime()),
        0,
    )

/**
 * Nodo avisa un decodificador o app de TV habilitado, configurado o revocado (`contratos/nodo-iptv.md`
 * §4.2, N-A5). Queda como equipo del cliente con rol `decodificador` y el `equipo_id` de Nodo como
 * llave (varios por servicio):
 * - `habilitado` / `configurado`: lo agrega o lo actualiza (MAC o null en teléfonos, serie, modo, tipo;
 *   `habilitado_en` y `ultima_conexion`). Si ese mismo equipo seguía activo en otro servicio de un Nodo
 *   compartido, allí se revoca (pasó a otro abonado, aunque el `revocado` del anterior llegue después).
 * - `revocado`: lo marca revocado (deja de verse en la ficha; queda en la bitácora).
 * Avisos fuera de orden: uno más viejo que el último aplicado del mismo equipo se ignora (200). Cada
 * cambio emite `servicio.equipos_cliente_cambiado` (rol `decodificador`, origen `nodo`) y su diff.
 */
export default class ReportarEquipoIptv extends DomainAction<
    EntradaReportarEquipoIptv,
    SalidaReportarEquipoIptv
> {
    readonly nombre = 'iptv.reportar_equipo'

    protected async handle(
        input: EntradaReportarEquipoIptv,
        t: Transaccion,
    ): Promise<SalidaReportarEquipoIptv> {
        const empresaId = t.ctx.empresaId
        if (!empresaId) throw new SolicitudInvalida('Nodo debe mandar X-Empresa-Id')
        t.fijarEntidad('servicio', input.servicio_id)
        t.fijarEmpresa(empresaId)
        const servicio = await servicioDeNodo(t.trx, input.servicio_id, empresaId, input)
        const equipoId = String(input.equipo_id).trim()
        const cuando = new Date(input.ocurrido_en)
        let mac: string | null = null
        if (input.mac !== undefined && input.mac !== null && input.mac.trim() !== '') {
            mac = normalizarMac(input.mac)
            if (!mac) {
                throw new ValidacionFallida([{ field: 'mac', rule: 'mac', message: 'La MAC no es válida' }])
            }
        }
        const serie = normalizarSerie(input.serie ?? null)
        // un equipo solo puede estar ligado a un abonado del mismo Nodo a la vez
        await t.trx.rawQuery(`SELECT pg_advisory_xact_lock(hashtext('core:iptv_equipo:' || ?::text))`, [
            equipoId,
        ])

        const actual = (await t.trx
            .from(TABLA_EQUIPOS_CLIENTE)
            .where({ servicio_id: servicio.id, rol: 'decodificador', nodo_equipo_id: equipoId })
            .forUpdate()
            .first()) as Fila | null
        if (actual && ultimaMarca(actual) > cuando.getTime()) {
            return {
                servicio_id: servicio.id,
                resultado: 'ignorado',
                equipo: vistaDecodificador(actual),
                revocado_en_servicios: [],
            }
        }

        if (input.accion === 'revocado') {
            if (!actual || actual.estado_nodo === 'revocado') {
                return {
                    servicio_id: servicio.id,
                    resultado: 'ignorado',
                    equipo: actual ? vistaDecodificador(actual) : null,
                    revocado_en_servicios: [],
                }
            }
            const despues = await this.revocar(t, actual, servicio, cuando)
            return {
                servicio_id: servicio.id,
                resultado: 'aplicado',
                equipo: vistaDecodificador(despues),
                revocado_en_servicios: [],
            }
        }

        // pasó a este abonado: se revoca donde siguiera activo (mismo Nodo)
        const empresas = await empresasQueCompartenNodo(empresaId, t.trx)
        const otros = (await t.trx
            .from(`${TABLA_EQUIPOS_CLIENTE} as e`)
            .where('e.rol', 'decodificador')
            .where('e.nodo_equipo_id', equipoId)
            .whereNot('e.servicio_id', servicio.id)
            .whereNot('e.estado_nodo', 'revocado')
            .whereIn('e.empresa_id', empresas)
            .forUpdate()
            .select('e.*')) as Fila[]
        const revocados: number[] = []
        for (const otro of otros) {
            const s = (await t.trx
                .from('core.servicios')
                .where('id', otro.servicio_id)
                .select('cliente_id')
                .first()) as {
                cliente_id: number
            }
            await this.revocar(
                t,
                otro,
                {
                    id: Number(otro.servicio_id),
                    empresa_id: Number(otro.empresa_id),
                    cliente_id: Number(s.cliente_id),
                },
                cuando,
            )
            revocados.push(Number(otro.servicio_id))
        }

        const datos = {
            mac,
            serie,
            modo: input.modo,
            tipo_dispositivo: input.tipo ?? null,
            estado_nodo: input.accion,
            habilitado_en:
                input.accion === 'habilitado' || !actual?.habilitado_en || actual.estado_nodo === 'revocado'
                    ? cuando
                    : actual.habilitado_en,
            ultima_conexion: cuando,
            revocado_en: null,
        }
        let filas: Fila[]
        if (actual) {
            filas = (await t.trx
                .from(TABLA_EQUIPOS_CLIENTE)
                .where('id', actual.id)
                .update({
                    ...datos,
                    version: Number(actual.version) + 1,
                    updated_at: t.trx.knexRawQuery('now()'),
                })
                .returning('*')) as Fila[]
        } else {
            filas = (await t.trx
                .insertQuery()
                .table(TABLA_EQUIPOS_CLIENTE)
                .insert({
                    servicio_id: servicio.id,
                    empresa_id: servicio.empresa_id,
                    rol: 'decodificador',
                    nodo_equipo_id: equipoId,
                    ...datos,
                })
                .returning('*')) as Fila[]
        }
        const fila = filas[0]!
        const campos = this.diff(actual, fila)
        await t.registrarCambios(
            { tipo: 'equipo_cliente', id: Number(fila.id) },
            actual ? this.plano(actual) : null,
            this.plano(fila),
        )
        await t.emit('servicio.equipos_cliente_cambiado', {
            servicio_id: servicio.id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            equipo_id: Number(fila.id),
            rol: 'decodificador',
            accion: actual && actual.estado_nodo !== 'revocado' ? 'editado' : 'agregado',
            campos,
            clave_cambiada: false,
            origen: 'nodo',
        })
        return {
            servicio_id: servicio.id,
            resultado: 'aplicado',
            equipo: vistaDecodificador(fila),
            revocado_en_servicios: revocados,
        }
    }

    private plano(f: Fila) {
        return {
            rol: f.rol,
            nodo_equipo_id: f.nodo_equipo_id,
            mac: f.mac,
            serie: f.serie,
            modo: f.modo,
            tipo_dispositivo: f.tipo_dispositivo,
            estado_nodo: f.estado_nodo,
            habilitado_en: f.habilitado_en ? new Date(f.habilitado_en).toISOString() : null,
            revocado_en: f.revocado_en ? new Date(f.revocado_en).toISOString() : null,
        }
    }

    private diff(antes: Fila | null, despues: Fila): string[] {
        const a = antes ? this.plano(antes) : null
        const d = this.plano(despues)
        return (Object.keys(d) as Array<keyof typeof d>).filter(
            (k) => JSON.stringify(a?.[k] ?? null) !== JSON.stringify(d[k]),
        )
    }

    private async revocar(
        t: Transaccion,
        fila: Fila,
        servicio: { id: number; empresa_id: number; cliente_id: number },
        cuando: Date,
    ): Promise<Fila> {
        const [despues] = (await t.trx
            .from(TABLA_EQUIPOS_CLIENTE)
            .where('id', fila.id)
            .update({
                estado_nodo: 'revocado',
                revocado_en: cuando,
                version: Number(fila.version) + 1,
                updated_at: t.trx.knexRawQuery('now()'),
            })
            .returning('*')) as Fila[]
        await t.registrarCambios(
            { tipo: 'equipo_cliente', id: Number(fila.id) },
            this.plano(fila),
            this.plano(despues!),
        )
        await t.emit('servicio.equipos_cliente_cambiado', {
            servicio_id: servicio.id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            equipo_id: Number(fila.id),
            rol: 'decodificador',
            accion: 'revocado',
            campos: ['estado_nodo', 'revocado_en'],
            clave_cambiada: false,
            origen: 'nodo',
        })
        return despues!
    }
}
