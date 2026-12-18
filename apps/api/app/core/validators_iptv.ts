import vine from '@vinejs/vine'
import { idEntidad, instanteIso } from '#shared/validadores'
import { ACCIONES_EQUIPO_IPTV, MODOS_EQUIPO_IPTV } from '#core/actions/reportar_equipo_iptv'

/**
 * Validadores de IPTV con Nodo (`contratos/nodo-iptv.md` 0.4.4 §4.2 y §7). En las rutas de Nodo, los
 * campos que Argos no conoce no se rechazan (VineJS los ignora); el formato de las credenciales lo revisa
 * la acción con los códigos del contrato (`credenciales_invalidas`).
 */

const empresaCliente = {
    cliente_id: idEntidad().nullable().optional().meta({
        description: 'Se comprueba contra el servicio: 422 servicio_no_coincide',
    }),
    empresa_id: idEntidad().nullable().optional().meta({
        description: 'Se comprueba contra X-Empresa-Id y el servicio: 422 servicio_no_coincide',
    }),
}

/** Id de Nodo: texto o entero (se guarda como texto). */
const idNodo = (description: string) => vine.any().meta({ type: ['string', 'integer'], description })

export const listarAbonadosIptvValidator = vine.compile(
    vine.object({
        empresa: idEntidad().optional().meta({
            description: 'Opcional; si no es la de X-Empresa-Id: 422 servicio_no_coincide',
        }),
        cursor: vine.string().trim().maxLength(200).optional(),
        limit: vine
            .number()
            .withoutDecimals()
            .range([1, 200])
            .optional()
            .meta({ description: '1 a 200 (100 por defecto)' }),
        actualizado_desde: instanteIso().optional().meta({
            description:
                'RFC 3339: solo los servicios con actualizado_en ≥ este instante; sin él, el barrido completo',
        }),
    }),
)

export const reportarEquipoIptvValidator = vine.compile(
    vine.object({
        equipo_id: idNodo('Id del equipo en Nodo (siempre): la llave del decodificador'),
        mac: vine.string().trim().maxLength(64).nullable().optional().meta({
            description: 'null en teléfonos (no hay MAC legible)',
        }),
        serie: vine.string().trim().maxLength(128).nullable().optional(),
        modo: vine.enum(MODOS_EQUIPO_IPTV),
        tipo: vine.string().trim().maxLength(40).nullable().optional().meta({
            description: 'android_tv, fire_tv, webos, tizen, roku, ios, android_movil u otro',
        }),
        accion: vine.enum(ACCIONES_EQUIPO_IPTV),
        ocurrido_en: instanteIso(),
        ...empresaCliente,
    }),
)

export const primerIngresoIptvValidator = vine.compile(
    vine.object({
        ocurrido_en: instanteIso(),
        ...empresaCliente,
    }),
)

export const solicitarRestablecimientoIptvValidator = vine.compile(
    vine.object({
        solicitado_en: instanteIso().optional(),
        solicitado_por: vine.string().trim().maxLength(200).nullable().optional().meta({
            description: 'Quién lo pidió en Nodo (texto libre, para la bitácora)',
        }),
        ...empresaCliente,
    }),
)

export const vincularAbonadoIptvValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad(),
        usuario: vine.string().trim().maxLength(256).meta({
            description:
                'Usuario de TV que ya tiene en Nodo (§7: ^[a-z0-9._-]{4,32}$; si no cumple, 422 credenciales_invalidas)',
        }),
        abonado_id: idNodo('Id del abonado en Nodo'),
        nombre: vine.string().trim().maxLength(300).nullable().optional().meta({
            description: 'Solo para comparar: coincide_nombre',
        }),
        contacto: vine.any().optional().meta({ description: 'Solo para comparar; Argos no lo guarda' }),
        ...empresaCliente,
    }),
)

export const restablecerCredencialesIptvValidator = vine.compile(
    vine.object({
        contrasena: vine.string().maxLength(256).optional().meta({
            description:
                'Contraseña nueva (^[!-~]{8,64}$); sin ella Argos genera una. Nunca vuelve en la respuesta',
        }),
    }),
)

export const usuarioSugeridoIptvValidator = vine.compile(
    vine.object({
        cliente_id: idEntidad()
            .optional()
            .meta({ description: 'Para armar el usuario con el nombre del cliente' }),
        nombre: vine.string().trim().maxLength(200).optional().meta({
            description: 'Sin cliente: el nombre con el que armar el usuario',
        }),
        empresa_id: idEntidad().optional().meta({
            description: 'Empresa del servicio (su Nodo); sin ella, la activa (X-Empresa-Id)',
        }),
        usuario: vine.string().trim().maxLength(256).optional().meta({
            description: 'Revisar si este usuario está libre (y con formato válido) en vez de proponer uno',
        }),
    }),
)

export const generarTokenNodoValidator = vine.compile(
    vine.object({
        nombre: vine.string().trim().minLength(2).maxLength(100).optional(),
    }),
)

/** `POST /integraciones/nodo/tokens/:id/revocar` (diseño «Configuración de TV» ◆4): motivo obligatorio. */
export const revocarTokenNodoValidator = vine.compile(
    vine.object({
        motivo: vine.string().trim().minLength(5).maxLength(500).meta({
            description:
                'Por qué se revoca (5 a 500 caracteres); queda en la auditoría de nodo.revocar_token',
        }),
    }),
)
