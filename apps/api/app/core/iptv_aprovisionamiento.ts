import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { Transaccion } from '#shared/domain_action'
import { Problema } from '#shared/errores'
import { cifrar } from '#shared/cifrado'
import type { ComponenteServicio, TipoServicio } from '#core/tipos_servicio'
import {
    TABLA_IPTV,
    UsuarioIptvOcupado,
    conIptv,
    contrasenaIptv,
    crearCredencialesIptv,
    exigirUsuarioIptvLibre,
    filaIptv,
    servicioConUsuarioIptv,
    sincronizarNodoServicio,
} from '#core/iptv'
import { conectorListo, configNodo } from '#integraciones/nodo/configuracion'
import { enviarCredencialesNodo, validarCredencialesIptv } from '#integraciones/nodo/cliente'
import { TABLA_ENVIOS_NODO } from '#integraciones/nodo/envios'

/**
 * Paso Nodo de la activación de la instalación (`contratos/nodo-iptv.md` §7, contrato Iris 0.17.0
 * §12.2; N-A6). Lo usan `servicios.aprovisionar` (A6, `#integraciones/equipos`), su reintento solo del
 * paso Nodo y `servicios.activar_instalacion` con `iptv`.
 *
 * - **Credenciales desde Iris** (`iptv.usuario`, `iptv.contrasena`, opcionales): mismo formato que §7
 *   (`422 credenciales_invalidas` en `iptv.usuario` / `iptv.contrasena`) y usuario único por Nodo
 *   (`422 iptv_usuario_ocupado`). Sin ellas, se usan las que Argos generó al crear el servicio (o se
 *   generan ahora). La contraseña solo viaja de Iris a Argos: se guarda cifrada (`core.servicios_iptv`),
 *   en la auditoría queda `***` y nunca sale en eventos, webhooks ni respuestas.
 * - **El paso** (`ejecutarPasoNodo`) encola en la cola de A6 (misma transacción) lo necesario para que
 *   Nodo quede con el abonado al día: si Nodo ya recibió un alta con credenciales y cambian, `POST
 *   …/credenciales`; si nunca la recibió, el alta (`PUT` con credenciales); y siempre el `PUT` con el
 *   estado completo (forzado: también en un reintento sin cambios). Devuelve los envíos encolados.
 * - **El resultado se lee de esos envíos** (`resultadoPasoNodo`): todos entregados → listo; alguno
 *   rechazado → `nodo_rechazo` (definitiva, con el `code` de Nodo); fallido, descartado o pendiente más
 *   de `PLAZO_PASO_NODO_MS` (los 10 min de §12.2) → `nodo_no_disponible` (reintentable).
 */

/** Lo que Iris puede mandar en `iptv` (los dos opcionales). */
export interface CredencialesIris {
    usuario?: string | null
    contrasena?: string | null
}

/** Los 10 min de §12.2 en que Iris consulta el aprovisionamiento si el webhook no llega. */
export const PLAZO_PASO_NODO_MS = 10 * 60 * 1000

export type CausaPasoNodo = 'nodo_no_disponible' | 'nodo_rechazo'

export type ResultadoPasoNodo =
    | { estado: 'listo' }
    | { estado: 'pendiente' }
    | {
          estado: 'fallido'
          causa: CausaPasoNodo
          reintentable: boolean
          codigo: string | null
          detalle: string
      }

/** El bloque `iptv` de `instalacion.aprovisionada` y de `GET /aprovisionamientos/:id`. Nunca la contraseña. */
export interface BloqueIptvAprovisionado {
    usuario: string | null
    /** estado del abonado en Nodo (§6: `pendiente`, `activo`, `corte`, `baja`), o null si aún no se calculó */
    estado: string | null
    /** decodificadores y apps que Nodo reportó (equipos del cliente, rol `decodificador`; sin revocados) */
    equipos: Array<{
        equipo_id: string
        mac: string | null
        serie: string | null
        modo: 'stb' | 'app' | null
        tipo: string | null
    }>
}

/** Normaliza el bloque `iptv` del pedido: null o vacío = sin credenciales de Iris. */
export function credencialesDelPedido(iptv: CredencialesIris | null | undefined): CredencialesIris {
    if (!iptv) return {}
    return {
        ...(iptv.usuario !== undefined && iptv.usuario !== null ? { usuario: iptv.usuario } : {}),
        ...(iptv.contrasena !== undefined && iptv.contrasena !== null ? { contrasena: iptv.contrasena } : {}),
    }
}

/** 422 `servicio_sin_iptv` en el campo `iptv`: Iris mandó credenciales de TV a un servicio sin IPTV. */
export class IptvSinServicioIptv extends Problema {
    constructor(servicioId: number) {
        super(422, 'servicio_sin_iptv', 'Servicio sin IPTV', `El servicio ${servicioId} no tiene IPTV`, [
            { field: 'iptv', rule: 'servicio_sin_iptv', message: 'El plan del servicio no trae IPTV' },
        ])
    }
}

/** ¿El servicio (por su plan) tiene IPTV? */
export async function servicioConIptv(cliente: QueryClientContract, servicioId: number): Promise<boolean> {
    const s = (await cliente
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .where('s.id', servicioId)
        .select('p.tipo_servicio', 'p.componentes')
        .first()) as { tipo_servicio: TipoServicio; componentes: ComponenteServicio[] | null } | null
    return s ? conIptv(s.tipo_servicio, s.componentes) : false
}

/**
 * Valida las credenciales de Iris al aceptar, sin escribir nada: formato (§7) y, si el usuario no es el
 * que el servicio ya tiene, que esté libre en su Nodo (`422 iptv_usuario_ocupado`). El candado y la
 * revisión definitiva los hace `ejecutarPasoNodo` al guardarlas.
 */
export async function validarCredencialesIris(
    cliente: QueryClientContract,
    servicio: { id: number; empresa_id: number },
    credenciales: CredencialesIris,
): Promise<void> {
    validarCredencialesIptv(credenciales)
    if (!credenciales.usuario) return
    const fila = await filaIptv(servicio.id, cliente)
    if (fila?.usuario === credenciales.usuario) return
    if (
        (await servicioConUsuarioIptv(cliente, servicio.empresa_id, credenciales.usuario, servicio.id)) !==
        null
    ) {
        throw new UsuarioIptvOcupado(credenciales.usuario, 422)
    }
}

/** ¿Nodo ya recibió (2xx) un alta con credenciales o un cambio de credenciales de este servicio? */
async function credencialesEntregadas(trx: TransactionClientContract, servicioId: number): Promise<boolean> {
    const fila = await trx
        .from(TABLA_ENVIOS_NODO)
        .where({ servicio_id: servicioId, estado: 'enviado' })
        .where((q) =>
            q
                .where('operacion', 'abonado_credenciales')
                .orWhere((w) => w.where('operacion', 'abonado_guardar').whereNotNull('contrasena_cifrada')),
        )
        .select('id')
        .first()
    return Boolean(fila)
}

async function ultimoEnvio(trx: TransactionClientContract, servicioId: number): Promise<number> {
    const fila = (await trx
        .from(TABLA_ENVIOS_NODO)
        .where('servicio_id', servicioId)
        .max('id as id')
        .first()) as {
        id: number | string | null
    } | null
    return fila?.id ? Number(fila.id) : 0
}

/**
 * El paso Nodo, dentro de la transacción de la acción y **después** de activar el servicio (el estado
 * que se manda es el de ahora). Guarda las credenciales de Iris (si vienen y cambian: diff con la
 * contraseña como `***` y `servicio.config_cambiada` con `credenciales_iptv`) y encola lo que haga
 * falta. null si el conector con Nodo de la empresa está apagado o incompleto (no se encola nada; las
 * credenciales quedan guardadas y el alta sale en el próximo cambio o en otro intento).
 */
export async function ejecutarPasoNodo(
    t: Transaccion,
    servicioId: number,
    entrada: CredencialesIris,
    /** quién mandó la contraseña: `iris` (token de Iris) o `argos` (panel); queda en `origen_contrasena` */
    origen: 'iris' | 'argos' = 'iris',
): Promise<{ usuario: string; envios: number[] } | null> {
    const credenciales = credencialesDelPedido(entrada)
    validarCredencialesIptv(credenciales)
    const s = (await t.trx
        .from('core.servicios as s')
        .join('core.clientes as c', 'c.id', 's.cliente_id')
        .where('s.id', servicioId)
        .select('s.empresa_id', 's.cliente_id', 'c.nombre')
        .first()) as { empresa_id: number; cliente_id: number; nombre: string }
    const empresaId = Number(s.empresa_id)
    let fila = await filaIptv(servicioId, t.trx, true)
    let cambiaron = false
    if (!fila) {
        const { usuario } = await crearCredencialesIptv(
            t.trx,
            {
                id: servicioId,
                empresa_id: empresaId,
                cliente_id: Number(s.cliente_id),
                cliente_nombre: s.nombre,
            },
            {
                ...(credenciales.usuario ? { usuario: credenciales.usuario } : {}),
                ...(credenciales.contrasena ? { contrasena: credenciales.contrasena } : {}),
            },
        )
        if (credenciales.contrasena && origen === 'iris') {
            await t.trx
                .from(TABLA_IPTV)
                .where('servicio_id', servicioId)
                .update({ origen_contrasena: 'iris' })
        }
        fila = (await filaIptv(servicioId, t.trx, true))!
        await t.registrarCambios({ tipo: 'servicio', id: servicioId }, null, {
            iptv_usuario: usuario,
            iptv_password: fila.contrasena_cifrada,
        })
        cambiaron = true
    } else {
        const usuario = credenciales.usuario ?? fila.usuario
        const actual = contrasenaIptv(fila)
        const cambiaUsuario = usuario !== fila.usuario
        const cambiaContrasena =
            credenciales.contrasena !== undefined &&
            (credenciales.contrasena !== actual || fila.origen_contrasena !== origen)
        if (cambiaUsuario || cambiaContrasena) {
            if (cambiaUsuario) await exigirUsuarioIptvLibre(t.trx, empresaId, usuario, servicioId)
            const cifrada = cambiaContrasena ? cifrar(credenciales.contrasena!) : fila.contrasena_cifrada
            await t.trx
                .from(TABLA_IPTV)
                .where('servicio_id', servicioId)
                .update({
                    usuario,
                    contrasena_cifrada: cifrada,
                    ...(cambiaContrasena ? { origen_contrasena: origen } : {}),
                    credenciales_cambiadas_en: t.trx.knexRawQuery('now()'),
                    actualizado_en: t.trx.knexRawQuery('now()'),
                    updated_at: t.trx.knexRawQuery('now()'),
                })
            await t.registrarCambios(
                { tipo: 'servicio', id: servicioId },
                {
                    iptv_usuario: fila.usuario,
                    iptv_password: fila.contrasena_cifrada ?? 'puesta_en_nodo',
                    iptv_origen_contrasena: fila.origen_contrasena,
                },
                {
                    iptv_usuario: usuario,
                    iptv_password: cifrada,
                    iptv_origen_contrasena: cambiaContrasena ? origen : fila.origen_contrasena,
                },
            )
            fila = (await filaIptv(servicioId, t.trx, true))!
            cambiaron = true
        }
    }
    if (cambiaron) {
        await t.emit('servicio.config_cambiada', {
            servicio_id: servicioId,
            empresa_id: empresaId,
            campos: ['credenciales_iptv'],
        })
    }
    if (!conectorListo(await configNodo(empresaId, t.trx))) return null

    // lo que ya esperaba su reintento en la cola de este servicio sale ahora: los envíos de un servicio
    // salen en orden y el paso no puede quedar detrás de una espera de hasta 12 h
    await t.trx
        .from(TABLA_ENVIOS_NODO)
        .where({ servicio_id: servicioId, estado: 'pendiente' })
        .where('proximo_intento_en', '>', t.trx.knexRawQuery('now()'))
        .update({ proximo_intento_en: t.trx.knexRawQuery('now()'), updated_at: t.trx.knexRawQuery('now()') })
    const desde = await ultimoEnvio(t.trx, servicioId)
    const entregadas = fila.abonado_id !== null || (await credencialesEntregadas(t.trx, servicioId))
    const contrasena = contrasenaIptv(fila)
    if (entregadas && cambiaron && contrasena) {
        // Nodo ya tiene el abonado con otras credenciales: §4.1 «restablecer»
        await enviarCredencialesNodo(t, {
            empresa_id: empresaId,
            servicio_id: servicioId,
            usuario: fila.usuario,
            contrasena,
        })
    }
    // `datos_nodo` en null fuerza el `PUT` con el estado completo (también en un reintento sin cambios);
    // sin alta entregada, `credenciales_enviadas = false` hace que ese `PUT` lleve las credenciales
    await t.trx
        .from(TABLA_IPTV)
        .where('servicio_id', servicioId)
        .update({
            datos_nodo: null,
            ...(entregadas ? {} : { credenciales_enviadas: false }),
            updated_at: t.trx.knexRawQuery('now()'),
        })
    await sincronizarNodoServicio(t, servicioId)
    const envios = (await t.trx
        .from(TABLA_ENVIOS_NODO)
        .where('servicio_id', servicioId)
        .where('id', '>', desde)
        .orderBy('id')
        .select('id')) as Array<{ id: number | string }>
    return { usuario: fila.usuario, envios: envios.map((e) => Number(e.id)) }
}

/**
 * Resultado del paso, leído de sus envíos a Nodo (solo lectura). `desde`: cuándo se encolaron (el plazo
 * de `PLAZO_PASO_NODO_MS` cuenta desde ahí).
 */
export async function resultadoPasoNodo(
    cliente: QueryClientContract,
    envios: number[],
    desde: Date,
    ahora = new Date(),
): Promise<ResultadoPasoNodo> {
    if (envios.length === 0) {
        return {
            estado: 'fallido',
            causa: 'nodo_no_disponible',
            reintentable: true,
            codigo: null,
            detalle:
                'El conector con Nodo de la empresa está apagado o incompleto: no se pudo dar de alta la TV',
        }
    }
    const filas = (await cliente
        .from(TABLA_ENVIOS_NODO)
        .whereIn('id', envios)
        .orderBy('id')
        .select('id', 'estado', 'ultimo_status', 'ultimo_codigo')) as Array<{
        id: number
        estado: string
        ultimo_status: number | null
        ultimo_codigo: string | null
    }>
    const rechazado = filas.find((f) => f.estado === 'rechazado')
    if (rechazado) {
        const codigo = rechazado.ultimo_codigo ?? null
        return {
            estado: 'fallido',
            causa: 'nodo_rechazo',
            reintentable: false,
            codigo,
            detalle: `Nodo rechazó el alta de la TV${codigo ? ` (${codigo})` : ''}${
                rechazado.ultimo_status ? ` con ${rechazado.ultimo_status}` : ''
            }`,
        }
    }
    if (
        filas.length < envios.length ||
        filas.some((f) => f.estado === 'fallido' || f.estado === 'descartado')
    ) {
        return {
            estado: 'fallido',
            causa: 'nodo_no_disponible',
            reintentable: true,
            codigo: null,
            detalle: 'Nodo no respondió al alta de la TV: se puede reintentar solo ese paso',
        }
    }
    if (filas.every((f) => f.estado === 'enviado')) return { estado: 'listo' }
    if (ahora.getTime() - desde.getTime() > PLAZO_PASO_NODO_MS) {
        return {
            estado: 'fallido',
            causa: 'nodo_no_disponible',
            reintentable: true,
            codigo: null,
            detalle: 'Nodo no confirmó el alta de la TV en 10 minutos: se puede reintentar solo ese paso',
        }
    }
    return { estado: 'pendiente' }
}

/** Bloque `iptv` para Iris: usuario, estado en Nodo y decodificadores. Nunca la contraseña. */
export async function bloqueIptvAprovisionado(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<BloqueIptvAprovisionado> {
    const fila = await filaIptv(servicioId, cliente)
    const equipos = (await cliente
        .from('integraciones.equipos_cliente')
        .where({ servicio_id: servicioId, rol: 'decodificador' })
        .whereNot('estado_nodo', 'revocado')
        .orderBy('id', 'desc')
        .select('nodo_equipo_id', 'mac', 'serie', 'modo', 'tipo_dispositivo')) as Array<Record<string, any>>
    return {
        usuario: fila?.usuario ?? null,
        estado: fila?.estado_nodo ?? null,
        equipos: equipos.map((e) => ({
            equipo_id: String(e.nodo_equipo_id),
            mac: e.mac ?? null,
            serie: e.serie ?? null,
            modo: e.modo ?? null,
            tipo: e.tipo_dispositivo ?? null,
        })),
    }
}

/** Contrato de Iris desde el que el aprovisionamiento lleva el paso Nodo sin que Iris mande `iptv`. */
export const CONTRATO_PASO_NODO = '0.17.0'

/**
 * Para la idempotencia de las rutas de Iris (0.17.0, `contratos/nodo-iptv.md` §7): con `iptv` en el cuerpo,
 * la misma `Idempotency-Key` con otro cuerpo responde `409 clave_reutilizada`; sin él, como siempre (§3.1).
 */
export function conIptvEnCuerpo(cuerpo: unknown): boolean {
    if (!cuerpo || typeof cuerpo !== 'object') return false
    const iptv = (cuerpo as { iptv?: unknown }).iptv
    return iptv !== undefined && iptv !== null
}
