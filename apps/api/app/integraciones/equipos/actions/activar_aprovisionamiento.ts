import { DomainAction, type Transaccion } from '#shared/domain_action'
import ActivarInstalacionServicio from '#core/actions/activar_instalacion_servicio'
import AsignarComodato from '#inventario/actions/asignar_comodato'
import { guardarEquipoGestionado } from '#integraciones/equipos/equipos'
import {
    estadoPaso,
    leerAprovisionamiento,
    marcarPaso,
    type FilaAprovisionamiento,
} from '#integraciones/equipos/aprovisionamientos'
import { terminarFallido } from '#integraciones/equipos/actions/fallar_aprovisionamiento'
import { descifrar } from '#shared/cifrado'
import { bloqueIptvAprovisionado, ejecutarPasoNodo } from '#core/iptv_aprovisionamiento'

/**
 * Emite `instalacion.aprovisionada` (uno final por aprovisionamiento). Con paso Nodo (0.17.0) lleva el
 * bloque `iptv { usuario, estado, equipos[] }`, nunca la contraseña.
 */
export async function emitirAprovisionada(
    t: Transaccion,
    fila: FilaAprovisionamiento,
    servicioEstado: string,
    activadoEn: Date,
    unidadId: number | null = fila.equipo.unidad_id,
): Promise<void> {
    await t.emit('instalacion.aprovisionada', {
        aprovisionamiento_id: fila.id,
        tipo: fila.tipo ?? 'instalacion',
        servicio_id: fila.servicio_id,
        empresa_id: fila.empresa_id,
        cliente_id: fila.cliente_id,
        origen_tipo: fila.origen_tipo,
        origen_id: fila.origen_id,
        idempotency_key: fila.idempotency_key,
        servicio_estado: servicioEstado,
        equipo: {
            tipo: fila.equipo.tipo,
            serie: fila.equipo.serie,
            mac: fila.equipo.mac,
            unidad_id: unidadId,
        },
        senal: fila.senal,
        activado_en: activadoEn.toISOString(),
        ...(fila.iptv ? { iptv: await bloqueIptvAprovisionado(t.trx, fila.servicio_id) } : {}),
    })
}

/**
 * `equipos.activar_aprovisionamiento` (worker): último tramo de A32, en una sola transacción.
 *
 * 1. Comodato: si el equipo es una unidad `disponible` del inventario, `inventario.asignar_comodato`
 *    (desde la bodega del técnico de la orden, con el origen de Iris).
 * 2. IP y activación: `servicios.activar_instalacion` con el origen de la orden (asigna IP si el
 *    servicio no la reservó, pasa a `activo` y empieza el cobro mensual; emite sus eventos de siempre).
 * 3. Guarda el equipo gestionado del servicio (id externo de SmartOLT, id del ACS) para A33 y A35.
 * 4. `listo`, borra SSID y clave cifrados y emite `instalacion.aprovisionada`.
 * 5. **0.17.0, paso Nodo** (servicio con IPTV): en lugar de 4, encola el alta a Nodo con las
 *    credenciales de Iris (o las de Argos) y queda `en_proceso`; `equipos.resolver_paso_iptv` lo cierra
 *    al leer el resultado de esos envíos. Conector apagado: `fallido` con `nodo_no_disponible`.
 *
 * Si algo de 1 o 2 falla, se revierte todo y el worker llama a `equipos.fallar_aprovisionamiento`.
 */
export default class ActivarAprovisionamiento extends DomainAction<{ id: number }, { estado: string }> {
    readonly nombre = 'equipos.activar_aprovisionamiento'

    protected async handle(input: { id: number }, t: Transaccion) {
        const fila = await leerAprovisionamiento(input.id, t.trx, { bloquear: true })
        if (!fila || fila.estado !== 'en_proceso') return { estado: fila?.estado ?? 'inexistente' }
        t.fijarEmpresa(fila.empresa_id)
        t.fijarEntidad('aprovisionamiento', fila.id)
        const origen =
            fila.origen_tipo === 'iris_orden' && fila.origen_id
                ? { origen_tipo: fila.origen_tipo, origen_id: fila.origen_id }
                : {}

        const unidadId = fila.equipo.unidad_id
        if (unidadId) {
            const u = (await t.trx
                .from('inventario.unidades')
                .where('id', unidadId)
                .select('estado')
                .first()) as {
                estado: string
            } | null
            if (u?.estado === 'disponible') {
                const origenIris =
                    fila.origen_tipo === 'iris_orden'
                        ? { origen_tipo: fila.origen_tipo, origen_id: fila.origen_id }
                        : { origen_tipo: null, origen_id: null }
                await new AsignarComodato().execute(
                    // 0.14.3: la bodega ya validada al aceptar (personal o de cuadrilla del técnico
                    // vinculado), sin volver a mirar el actor de Iris (con la orden cerrada es un agente)
                    fila.bodega_id !== null
                        ? {
                              servicio_id: fila.servicio_id,
                              unidad_id: unidadId,
                              bodega_id: fila.bodega_id,
                              ...origenIris,
                          }
                        : {
                              servicio_id: fila.servicio_id,
                              unidad_id: unidadId,
                              tecnico: fila.tecnico_id_externo
                                  ? { id_externo: fila.tecnico_id_externo }
                                  : null,
                              iris_actor: fila.iris_actor,
                              ...origenIris,
                          },
                    t.ctx,
                    { trx: t.trx },
                )
            }
        }
        const servicio = await new ActivarInstalacionServicio().execute(
            { id: fila.servicio_id, ...origen },
            t.ctx,
            { trx: t.trx },
        )
        const ahora = new Date()
        let pasos = marcarPaso(fila.pasos, 'ip', 'hecho', ahora)
        pasos = marcarPaso(pasos, 'activacion', 'hecho', ahora)

        if (fila.smartolt_external_id || fila.acs_device_id) {
            await guardarEquipoGestionado(t.trx, {
                servicio_id: fila.servicio_id,
                empresa_id: fila.empresa_id,
                tipo: fila.equipo.tipo,
                serie: fila.equipo.serie,
                mac: fila.equipo.mac,
                modelo: fila.equipo.modelo,
                unidad_id: unidadId,
                smartolt_external_id: fila.smartolt_external_id,
                smartolt_instancia_id: fila.smartolt_external_id ? fila.smartolt_instancia_id : null,
                acs_device_id: fila.acs_device_id,
                ...(fila.equipo.onu_tipo ? { smartolt_onu_tipo: fila.equipo.onu_tipo } : {}),
                aprovisionamiento_id: fila.id,
            })
        }
        // 0.17.0: con paso Nodo, el alta a Nodo se encola aquí (después de activar: manda el estado de
        // ahora) y el aprovisionamiento queda `en_proceso` hasta leer el resultado de esos envíos
        if (fila.iptv && estadoPaso(fila.pasos, 'iptv') === 'pendiente') {
            const contrasena = fila.iptv_contrasena_cifrada ? descifrar(fila.iptv_contrasena_cifrada) : null
            const paso = await ejecutarPasoNodo(
                t,
                fila.servicio_id,
                { usuario: fila.iptv.usuario, contrasena },
                fila.origen_tipo === 'argos_panel' ? 'argos' : 'iris',
            )
            if (!paso) {
                await terminarFallido(t, fila, marcarPaso(pasos, 'iptv', 'fallido', ahora), {
                    causa: 'nodo_no_disponible',
                    reintentable: true,
                    detalle:
                        'El conector con Nodo de la empresa está apagado o incompleto: no se pudo dar de alta la TV',
                })
                return { estado: 'fallido' }
            }
            await t.trx
                .from('integraciones.aprovisionamientos')
                .where('id', fila.id)
                .update({
                    pasos: JSON.stringify(pasos),
                    iptv: JSON.stringify({
                        usuario: paso.usuario,
                        envios: paso.envios,
                        desde: ahora.toISOString(),
                    }),
                    iptv_contrasena_cifrada: null,
                    wifi_ssid_cifrado: null,
                    wifi_clave_cifrada: null,
                    proximo_intento_en: ahora,
                    updated_at: ahora,
                })
            return { estado: 'en_proceso' }
        }
        await t.trx
            .from('integraciones.aprovisionamientos')
            .where('id', fila.id)
            .update({
                estado: 'listo',
                pasos: JSON.stringify(pasos),
                causa: null,
                detalle: null,
                reintentable: false,
                wifi_ssid_cifrado: null,
                wifi_clave_cifrada: null,
                proximo_intento_en: null,
                terminado_en: ahora,
                updated_at: ahora,
            })
        await emitirAprovisionada(t, fila, String(servicio.estado), ahora, unidadId)
        return { estado: 'listo' }
    }
}
