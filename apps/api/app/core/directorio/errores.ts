import { Problema, type ErrorCampo, type ProblemaJson } from '#shared/errores'

/**
 * Niveles y errores del directorio de clientes (contrato Iris 0.20.0 §16.3, §16.7 y §16.9). Todos en
 * `application/problem+json` con `type = urn:argosisp:problema:<code>`. Ningún error lleva el texto
 * buscado, documentos, huellas ni datos de la ficha.
 */

/** Niveles de menos a más (`detallada` no tiene API: fase F4). */
export const NIVELES = ['resultado', 'basica', 'servicios'] as const
export type Nivel = (typeof NIVELES)[number]

/** Tope de nivel de Iris (§16.3) y de cualquier lectura por API. */
export const NIVEL_TOPE_API: Nivel = 'servicios'

export function rangoNivel(nivel: Nivel): number {
    return NIVELES.indexOf(nivel)
}

export function esNivel(valor: unknown): valor is Nivel {
    return typeof valor === 'string' && (NIVELES as readonly string[]).includes(valor)
}

/** El menor de varios niveles. */
export function nivelMenor(...niveles: Nivel[]): Nivel {
    return niveles.reduce((a, b) => (rangoNivel(a) <= rangoNivel(b) ? a : b))
}

/** Estados de un servidor en una respuesta del directorio (§16.4 y §16.9). */
export const ESTADOS_SERVIDOR = ['ok', 'sin_respuesta', 'sin_acceso', 'incompatible', 'en_pausa'] as const
export type EstadoServidor = (typeof ESTADOS_SERVIDOR)[number]

/** Resultado de un intento real contra el dueño (último estado de la conexión, panel). */
export const RESULTADOS_INTENTO = [
    'ok',
    'sin_respuesta',
    'sin_acceso',
    'incompatible',
    'error_negocio',
] as const
export type ResultadoIntento = (typeof RESULTADOS_INTENTO)[number]
export const ORIGENES_INTENTO = ['prueba', 'busqueda', 'lectura'] as const
export type OrigenIntento = (typeof ORIGENES_INTENTO)[number]

export const MOTIVOS_SERVIDOR = [
    'timeout',
    'error',
    'limite',
    'credencial_revocada',
    'no_expuesto',
    'uid_cambiado',
    'version',
    'circuito_abierto',
] as const
export type MotivoServidor = (typeof MOTIVOS_SERVIDOR)[number]

/** Problema con miembros de extensión (RFC 9457) bajo `extensions`. */
export class ProblemaDirectorio extends Problema {
    constructor(
        status: number,
        codigo: string,
        titulo: string,
        detalle: string,
        readonly extensions: Record<string, unknown> | null = null,
        errores?: ErrorCampo[],
    ) {
        super(status, codigo, titulo, detalle, errores)
    }

    override toJSON(): ProblemaJson & { extensions?: Record<string, unknown> } {
        const json = super.toJSON()
        return this.extensions ? { ...json, extensions: this.extensions } : json
    }
}

const TITULOS_403: Record<string, string> = {
    actor_ia_no_permitido: 'El asistente de IA no busca en el directorio',
    actor_no_permitido: 'Actor de Iris no permitido',
    actor_sin_vinculo: 'Operador de Iris sin vinculación',
    actor_inactivo: 'Usuario vinculado inactivo',
    actor_sin_permiso: 'El usuario vinculado no tiene el permiso',
    sin_alcance_directorio: 'Sin alcance en el directorio',
    fuera_de_alcance: 'Fuera del alcance del directorio',
    nivel_no_permitido: 'Nivel no permitido',
    empresa_no_permitida: 'Empresa no permitida',
    directorio_no_expuesto: 'Este servidor no expone su directorio',
}

/** 403 del directorio con su `code`. */
export class RechazoDirectorio extends Problema {
    constructor(
        readonly codigo: keyof typeof TITULOS_403 | string,
        detalle: string,
    ) {
        super(403, codigo, TITULOS_403[codigo] ?? 'Prohibido', detalle)
    }
}

/** 409 `iris_apagado` (§16.3 paso 2 y §7.7). */
export class IrisApagado extends Problema {
    constructor() {
        super(
            409,
            'iris_apagado',
            'Integración Iris apagada',
            'El conector Iris está apagado o desconectado, o el token es de otro canje',
        )
    }
}

/** 422 `capacidad_no_disponible`: este Argos no tiene el directorio encendido (§16.2). */
export class CapacidadNoDisponible extends Problema {
    constructor() {
        super(
            422,
            'capacidad_no_disponible',
            'Directorio no disponible',
            'Este Argos no tiene encendido el directorio de clientes (capacidades.directorio_clientes = false)',
        )
    }
}

/** 404 `cliente_no_encontrado` (leer, §16.5): el cliente no existe en ese servidor. */
export class ClienteNoEncontradoDirectorio extends Problema {
    constructor() {
        super(404, 'cliente_no_encontrado', 'Cliente no encontrado', 'El cliente no existe en ese servidor')
    }
}

/**
 * 404 `cliente_fuera_de_empresa` (leer, §16.5, contrato 0.20.1): el cliente existe en ese servidor pero ya
 * no tiene presencia en esa empresa. Nunca dice a qué empresa pasó ni lleva datos del cliente.
 */
export class ClienteFueraDeEmpresaDirectorio extends Problema {
    constructor() {
        super(
            404,
            'cliente_fuera_de_empresa',
            'Cliente fuera de la empresa',
            'El cliente ya no tiene presencia en esa empresa de ese servidor',
        )
    }
}

/** 429 `limite_busquedas` con `Retry-After` (lo pone el manejador de errores) y `extensions.alcance`. */
export class LimiteBusquedas extends ProblemaDirectorio {
    constructor(
        alcance: 'persona' | 'conector' | 'credencial',
        readonly reintentarEnS: number,
    ) {
        super(
            429,
            'limite_busquedas',
            'Demasiadas búsquedas',
            'Se pasó el tope de búsquedas o lecturas del directorio; espera los segundos de Retry-After',
            { alcance },
        )
    }
}

/** 503 `servidor_no_disponible` de leer (§16.5). */
export class ServidorNoDisponible extends ProblemaDirectorio {
    constructor(servidor: {
        id: number
        servidor_uid: string | null
        estado: EstadoServidor
        motivo: MotivoServidor | null
    }) {
        super(
            503,
            'servidor_no_disponible',
            'Servidor no disponible',
            'El servidor dueño no respondió, no dejó leer o cambió de identidad',
            { servidor },
        )
    }
}

/** 401 de las peticiones entre servidores (firma, §16.9). */
export class FirmaDirectorioInvalida extends Problema {
    constructor(codigo: 'firma_invalida' | 'firma_repetida') {
        super(
            401,
            codigo,
            codigo === 'firma_repetida' ? 'Petición repetida' : 'Firma inválida',
            codigo === 'firma_repetida'
                ? 'X-Directorio-Id ya se usó en los últimos 10 minutos'
                : 'La firma X-Directorio-Firma no coincide o la hora está fuera de la ventana de ±5 min',
        )
    }
}

/** 503 `uid_por_confirmar`: la base trae otro uid que la marca de la máquina (§16.9). */
export class UidPorConfirmar extends Problema {
    constructor() {
        super(
            503,
            'uid_por_confirmar',
            'Identidad del servidor por confirmar',
            'La base trae otro servidor_uid que esta máquina: un admin debe correr node ace directorio:servidor_uid --regenerar o --adoptar',
        )
    }
}

/** 422 `contrato_incompatible`: otra versión mayor del contrato entre servidores. */
export class ContratoIncompatible extends Problema {
    constructor(recibido: string | null) {
        super(
            422,
            'contrato_incompatible',
            'Contrato del directorio incompatible',
            `Este servidor habla contrato_directorio 1.x; llegó ${recibido ?? 'ninguno'}`,
        )
    }
}
