import {
    booleano,
    definirEsquema,
    entero,
    enumerado,
    lista,
    nulable,
    objeto,
    texto,
} from '#shared/openapi/esquemas'

/** Esquema de `GET /demo/integraciones-reales` (`revisarParaDemoDatos`). */

const TIPOS = ['fel', 'correo', 'telegram', 'iris', 'horus', 'nodo', 'smartolt', 'acs', 'routers'] as const

export const RevisionIntegracionesDemo = definirEsquema(
    'RevisionIntegracionesDemo',
    objeto({
        nombre: { ...texto, description: 'Nombre de la instalación que hay que escribir para aceptar' },
        hallazgos: lista(
            objeto({
                tipo: enumerado(TIPOS),
                empresa_id: { ...nulable(entero), description: 'null = toda la instalación' },
                titulo: { ...texto, description: 'Qué se encontró, en lenguaje llano' },
                riesgo: { ...texto, description: 'Qué pasaría con los datos de la demo' },
            }),
        ),
        se_puede_aceptar: {
            ...booleano,
            description: 'false con FEL real: `demo:datos` carga en las empresas existentes y nunca sigue',
        },
        confirmacion_coincide: {
            ...nulable(booleano),
            description: 'Solo con `confirmacion`: si coincide con `nombre` (sin mayúsculas ni tildes)',
        },
        mensaje: { ...nulable(texto), description: 'Texto para la persona; null si no hay nada real' },
    }),
)
