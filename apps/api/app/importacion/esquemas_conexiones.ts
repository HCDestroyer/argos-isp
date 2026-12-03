import {
    booleano,
    definirEsquema,
    entero,
    enumerado,
    id,
    instante,
    nulable,
    objeto,
    pagina,
    texto,
} from '#shared/openapi/esquemas'
import { SISTEMAS_CONEXION } from '#importacion/conexiones'

/** Schemas de las conexiones para importar (A6, `contratos/importar-otros.md` §6). */

export const ConexionOrigen = definirEsquema(
    'ConexionOrigen',
    objeto({
        id,
        empresa_id: id,
        sistema: enumerado(SISTEMAS_CONEXION),
        url: { ...texto, description: 'Base de la API del sistema de origen' },
        tiene_clave: { ...booleano, description: 'Hay clave de API guardada (nunca se devuelve)' },
        version: entero,
        probado_en: nulable(instante),
        prueba_ok: nulable(booleano),
        prueba_error: nulable(texto),
        prueba_servicios: {
            ...nulable(entero),
            description: 'Servicios que reportó el origen en la última prueba',
        },
        prueba_latencia_ms: nulable(entero),
        actualizado_en: instante,
    }),
)

export const PaginaConexionesOrigen = definirEsquema('PaginaConexionesOrigen', pagina(ConexionOrigen))

export const PruebaConexionOrigen = definirEsquema(
    'PruebaConexionOrigen',
    objeto({
        ok: booleano,
        codigo: {
            ...nulable(texto),
            description:
                'wisphub_clave_invalida, wisphub_permiso, wisphub_no_disponible, wisphub_respuesta_invalida, wisphub_sin_conexion o null',
        },
        error: nulable(texto),
        servicios: nulable(entero),
        latencia_ms: nulable(entero),
        conexion: ConexionOrigen,
    }),
)
