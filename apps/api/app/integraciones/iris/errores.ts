import { Problema, type ErrorCampo } from '#shared/errores'

/** 422: el conector Iris está apagado o le falta configuración para lo que se pidió. */
export class ConectorIrisNoDisponible extends Problema {
    constructor(detalle = 'El conector con Iris está apagado o sin configurar') {
        super(422, 'iris_apagado', 'Conector Iris no disponible', detalle)
    }
}

/** 502: Iris no respondió o respondió con un error; `detail` lleva el error real. */
export class IrisRespondioError extends Problema {
    constructor(detalle: string) {
        super(502, 'iris_error', 'Error de Iris', detalle)
    }
}

/**
 * 422: Iris respondió `422` al pedir el ticket de autologin (contrato 0.16.1 §1.3): el destino no le
 * sirve, p. ej. la plantilla de WhatsApp ya no existe o cambió de empresa (`destino.ruta`). `detail` y
 * `errors[]` son los de Iris.
 */
export class IrisRechazoDestino extends Problema {
    constructor(detalle: string, errores: ErrorCampo[] = []) {
        super(422, 'iris_destino_rechazado', 'Iris no aceptó el destino', detalle, errores)
    }
}
