import { DomainAction, type Transaccion } from '#shared/domain_action'
import { limpiarTextoError, mensajeErrorSeguro } from '#shared/error_seguro'
import {
    agente,
    agenteConfigurado,
    type RespaldoAgente,
    type SaludAgente,
    type TrabajoAgente,
} from '#operacion/respaldos/agente'
import type { FilaRespaldo } from '#operacion/respaldos/registro'

/**
 * `respaldos.sincronizar` (sistema; cron `sistema.sincronizar_respaldos` cada minuto en `notify:worker`,
 * y al pedir o listar respaldos): pone `core.respaldos` al día con el agente del servicio `backup`.
 *
 * 1. **Despacha** el respaldo manual `solicitado` (`POST /trabajos m-<id>`): `en_curso`; si hay otro
 *    respaldo corriendo (el diario), espera con aviso y se reintenta en la siguiente vuelta.
 * 2. **Trabajos** terminados del agente (`m-*` del panel, `p-*` del diario): `listo` (emite
 *    `respaldo.creado`) o `fallido` (emite `respaldo.fallido`). Los diarios se registran aquí.
 * 3. **Archivos**: un respaldo de la carpeta sin fila (anterior a esta versión, o de `argosisp
 *    respaldar`) se registra `listo` sin evento; los datos que cambian (copia remota reintentada)
 *    se actualizan; una fila `listo` cuyo archivo ya no está pasa a `expirado` (lo borró la retención).
 * 4. **Plazos**: un pedido que el agente no aceptó en `ESPERA_DESPACHO_MS` (no responde) o en
 *    `ESPERA_OCUPADO_MS` (siempre ocupado), o un `en_curso` que el agente no conoce, pasa a `fallido`.
 *
 * Varias instancias (regla 14): advisory lock de transacción; la que no lo toma devuelve
 * `omitido`. Idempotente: `trabajo_id` y `clave` son únicos. Solo deja fila en `audit.acciones`
 * cuando cambió algo o falló (excepción de CLAUDE.md §9, como `routeros.sondear`).
 */

export const ESPERA_DESPACHO_MS = 10 * 60_000
export const ESPERA_OCUPADO_MS = 6 * 3600_000
const LOCK = 'respaldos:sincronizar'

export interface EntradaSincronizar {
    /** false: solo lee y registra, no despacha pedidos (por defecto true) */
    despachar?: boolean
}

export interface SalidaSincronizar {
    omitido?: boolean
    configurado: boolean
    disponible: boolean
    error: string | null
    salud: SaludAgente | null
    cambios: number
    creados: number
    fallidos: number
}

const TERMINALES = new Set(['listo', 'fallido', 'borrado', 'expirado'])

function datosArchivo(a: RespaldoAgente) {
    return {
        fecha: a.fecha,
        archivo: a.archivo,
        tamano_bytes: a.tamano_bytes,
        cifrado: a.cifrado,
        sha256: a.sha256,
        verificado: a.verificado,
        ubicacion: a.ubicacion,
        ubicacion_motivo: a.ubicacion_motivo ?? null,
        version_argosisp: a.version,
        ultima_migracion: a.ultima_migracion,
        filas_total: a.filas_total,
        comprobantes: a.comprobantes ? JSON.stringify(a.comprobantes) : null,
    }
}

function mensaje(error: unknown): string {
    if (error && typeof error === 'object' && 'message' in error) {
        const p = error as { message: string; detail?: string; detalle?: string }
        return limpiarTextoError(p.detalle ?? p.detail ?? p.message) ?? mensajeErrorSeguro(error)
    }
    return mensajeErrorSeguro(error)
}

export default class SincronizarRespaldos extends DomainAction<EntradaSincronizar, SalidaSincronizar> {
    readonly nombre = 'respaldos.sincronizar'

    protected auditarExito(salida: SalidaSincronizar): boolean {
        return salida.cambios > 0
    }

    protected async handle(input: EntradaSincronizar, t: Transaccion): Promise<SalidaSincronizar> {
        const salida: SalidaSincronizar = {
            configurado: agenteConfigurado() !== null,
            disponible: false,
            error: null,
            salud: null,
            cambios: 0,
            creados: 0,
            fallidos: 0,
        }
        if (!salida.configurado) return salida
        const { rows: lock } = (await t.trx.rawQuery(`SELECT pg_try_advisory_xact_lock(hashtext(?)) AS ok`, [
            LOCK,
        ])) as { rows: Array<{ ok: boolean }> }
        if (!lock[0]?.ok) return { ...salida, omitido: true }

        const ahora = new Date()
        let salud: SaludAgente
        let archivos: RespaldoAgente[]
        let trabajos: TrabajoAgente[]
        try {
            ;[salud, archivos, trabajos] = await Promise.all([
                agente.salud(),
                agente.respaldos(),
                agente.trabajos(),
            ])
        } catch (error) {
            salida.error = mensaje(error)
            // sin agente: solo vencen los pedidos que nunca se pudieron despachar
            const vencidos = (await t.trx
                .from('core.respaldos')
                .where('estado', 'solicitado')
                .where('solicitado_en', '<', new Date(ahora.getTime() - ESPERA_DESPACHO_MS))
                .forUpdate()
                .select('*')) as FilaRespaldo[]
            for (const f of vencidos) {
                await this.fallar(t, f, `El servicio de respaldos no respondió: ${salida.error}`, salida)
            }
            return salida
        }
        salida.disponible = true
        salida.salud = salud

        const claves = archivos.map((a) => a.clave)
        const ids = trabajos.map((x) => x.id)
        const filas = (await t.trx
            .from('core.respaldos')
            .where((q) => {
                q.whereIn('estado', ['solicitado', 'en_curso', 'listo', 'fallido'])
                if (claves.length) q.orWhereIn('clave', claves)
                if (ids.length) q.orWhereIn('trabajo_id', ids)
            })
            .forUpdate()
            .select('*')) as FilaRespaldo[]
        const porTrabajo = new Map(filas.filter((f) => f.trabajo_id).map((f) => [f.trabajo_id!, f]))
        const porClave = new Map(filas.filter((f) => f.clave).map((f) => [f.clave!, f]))
        const porArchivo = new Map(archivos.map((a) => [a.clave, a]))
        const trabajoDe = new Map(trabajos.map((x) => [x.id, x]))
        /** claves que el paso 2 acaba de escribir con los datos del archivo */
        const registradas = new Set<string>()

        // 2. Trabajos terminados (de lo más viejo a lo más nuevo)
        for (const tr of [...trabajos].reverse()) {
            if (tr.estado === 'en_curso') continue
            const fila = porTrabajo.get(tr.id)
            if (tr.estado === 'listo' && tr.clave) {
                const archivo = porArchivo.get(tr.clave)
                const yaRegistrada = porClave.get(tr.clave)
                // ya registrado (un fallido por plazo que al final terminó sí se corrige)
                if (fila && TERMINALES.has(fila.estado) && fila.estado !== 'fallido') continue
                if (!fila && yaRegistrada) {
                    // registrada antes por su archivo: solo se le pone el trabajo
                    if (!yaRegistrada.trabajo_id) {
                        await t.trx.from('core.respaldos').where('id', yaRegistrada.id).update({
                            trabajo_id: tr.id,
                            actualizado_en: ahora,
                        })
                        porTrabajo.set(tr.id, yaRegistrada)
                    }
                    continue
                }
                const datos = {
                    estado: archivo ? 'listo' : 'expirado',
                    clave: tr.clave,
                    terminado_en: tr.fin ?? ahora,
                    causa: null,
                    aviso: tr.aviso,
                    actualizado_en: ahora,
                    ...(archivo ? datosArchivo(archivo) : {}),
                }
                let id: number
                if (fila) {
                    await t.trx.from('core.respaldos').where('id', fila.id).update(datos)
                    id = Number(fila.id)
                } else {
                    const [nueva] = await t.trx
                        .table('core.respaldos')
                        .insert({
                            origen: tr.origen,
                            trabajo_id: tr.id,
                            solicitado_en: tr.inicio ?? ahora,
                            iniciado_en: tr.inicio ?? ahora,
                            ...datos,
                        })
                        .returning('id')
                    id = Number((nueva as { id: number }).id)
                }
                registradas.add(tr.clave)
                porClave.set(tr.clave, {
                    ...(fila ?? ({} as FilaRespaldo)),
                    id,
                    clave: tr.clave,
                    estado: 'listo',
                })
                salida.cambios++
                if (archivo) {
                    salida.creados++
                    await t.emit('respaldo.creado', {
                        respaldo_id: id,
                        clave: tr.clave,
                        tamano_bytes: archivo.tamano_bytes,
                        cifrado: archivo.cifrado,
                        origen: tr.origen,
                        ubicacion: archivo.ubicacion,
                    })
                }
                continue
            }
            // fallido
            const causa = tr.causa ?? 'El respaldo falló (sin detalle)'
            if (fila) {
                if (fila.estado === 'solicitado' || fila.estado === 'en_curso') {
                    await this.fallar(t, fila, causa, salida, tr.fin)
                }
            } else if (tr.origen === 'programado') {
                const [nueva] = await t.trx
                    .table('core.respaldos')
                    .insert({
                        origen: 'programado',
                        estado: 'fallido',
                        trabajo_id: tr.id,
                        solicitado_en: tr.inicio ?? ahora,
                        iniciado_en: tr.inicio ?? ahora,
                        terminado_en: tr.fin ?? ahora,
                        causa,
                        actualizado_en: ahora,
                    })
                    .returning('id')
                const id = Number((nueva as { id: number }).id)
                salida.cambios++
                salida.fallidos++
                await t.emit('respaldo.fallido', { respaldo_id: id, origen: 'programado', causa })
            }
        }

        // 3. Archivos de la carpeta
        for (const a of archivos) {
            const fila = porClave.get(a.clave)
            if (!fila) {
                const trabajoLibre = a.trabajo && !porTrabajo.has(a.trabajo) ? a.trabajo : null
                await t.trx.table('core.respaldos').insert({
                    origen: a.origen,
                    estado: 'listo',
                    trabajo_id: trabajoLibre,
                    clave: a.clave,
                    solicitado_en: a.fecha,
                    iniciado_en: a.fecha,
                    terminado_en: a.fecha,
                    actualizado_en: ahora,
                    ...datosArchivo(a),
                })
                salida.cambios++
                continue
            }
            if (fila.estado !== 'listo' || registradas.has(a.clave)) continue
            const cambio =
                fila.ubicacion !== a.ubicacion ||
                (fila.ubicacion_motivo ?? null) !== (a.ubicacion_motivo ?? null) ||
                Number(fila.tamano_bytes) !== a.tamano_bytes ||
                fila.sha256 !== a.sha256 ||
                fila.verificado !== a.verificado ||
                JSON.stringify(fila.comprobantes) !== JSON.stringify(a.comprobantes)
            if (cambio) {
                await t.trx
                    .from('core.respaldos')
                    .where('id', fila.id)
                    .update({ ...datosArchivo(a), actualizado_en: ahora })
                salida.cambios++
            }
        }
        // listo sin archivo: lo borró la retención (o alguien a mano en el servidor)
        for (const f of filas) {
            if (f.estado === 'listo' && f.clave && !porArchivo.has(f.clave)) {
                await t.trx
                    .from('core.respaldos')
                    .where('id', f.id)
                    .update({ estado: 'expirado', actualizado_en: ahora })
                salida.cambios++
            }
        }

        // 4. en_curso que el agente no conoce (se perdió su estado)
        for (const f of filas) {
            if (f.estado === 'en_curso' && f.trabajo_id && !trabajoDe.has(f.trabajo_id)) {
                await this.fallar(t, f, 'El servicio de respaldos perdió el trabajo (¿se reinició?)', salida)
            }
        }

        // 1. Despacho del pedido manual (a lo más uno: índice único)
        if (input.despachar !== false) {
            const pedido = filas.find((f) => f.estado === 'solicitado')
            if (pedido) await this.despachar(t, pedido, ahora, salida)
        }
        return salida
    }

    private async despachar(t: Transaccion, f: FilaRespaldo, ahora: Date, salida: SalidaSincronizar) {
        const trabajoId = f.trabajo_id ?? `m-${f.id}`
        const espera = ahora.getTime() - new Date(f.solicitado_en).getTime()
        let resultado: 'aceptado' | 'existente' | 'ocupado' | 'error'
        let error = ''
        try {
            const r = await agente.iniciar(trabajoId)
            resultado = r.resultado
        } catch (e) {
            resultado = 'error'
            error = mensaje(e)
        }
        if (resultado === 'aceptado' || resultado === 'existente') {
            await t.trx
                .from('core.respaldos')
                .where('id', f.id)
                .update({
                    estado: 'en_curso',
                    trabajo_id: trabajoId,
                    iniciado_en: ahora,
                    aviso: null,
                    intentos_despacho: f.intentos_despacho + 1,
                    actualizado_en: ahora,
                })
            salida.cambios++
            return
        }
        if (resultado === 'ocupado' && espera < ESPERA_OCUPADO_MS) {
            const aviso = 'Hay otro respaldo en curso; este empieza cuando termine'
            if (f.aviso !== aviso) {
                await t.trx
                    .from('core.respaldos')
                    .where('id', f.id)
                    .update({ aviso, intentos_despacho: f.intentos_despacho + 1, actualizado_en: ahora })
                salida.cambios++
            }
            return
        }
        if (resultado === 'error' && espera < ESPERA_DESPACHO_MS) return
        await this.fallar(
            t,
            f,
            resultado === 'ocupado'
                ? 'Hubo otro respaldo en curso durante horas; pide uno nuevo'
                : `El servicio de respaldos no aceptó el pedido: ${error}`,
            salida,
        )
    }

    private async fallar(
        t: Transaccion,
        f: FilaRespaldo,
        causaCruda: string,
        salida: SalidaSincronizar,
        fin: string | Date | null = null,
    ) {
        const causa = limpiarTextoError(causaCruda) ?? 'Error desconocido'
        await t.trx
            .from('core.respaldos')
            .where('id', f.id)
            .update({ estado: 'fallido', causa, terminado_en: fin ?? new Date(), actualizado_en: new Date() })
        salida.cambios++
        salida.fallidos++
        await t.emit('respaldo.fallido', { respaldo_id: Number(f.id), origen: f.origen, causa })
    }
}
