import { defineConfig } from '@adonisjs/core/bodyparser'

export default defineConfig({
    allowedMethods: ['POST', 'PUT', 'PATCH', 'DELETE'],

    form: {
        convertEmptyStringsToNull: true,
        types: ['application/x-www-form-urlencoded'],
    },

    json: {
        convertEmptyStringsToNull: true,
        types: [
            'application/json',
            'application/json-patch+json',
            'application/vnd.api+json',
            'application/csp-report',
        ],
    },

    multipart: {
        autoProcess: true,
        convertEmptyStringsToNull: true,
        // volcados de importación (A6): se escriben al almacenamiento compartido mientras llegan, con su
        // propio tope (`IMPORTACION_VOLCADO_MAX_MB`), sin pasar por el tope de 20 MB
        processManually: ['/api/v1/importacion/archivos'],
        limit: '20mb',
        types: ['multipart/form-data'],
    },
})
