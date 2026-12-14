import {
    booleano,
    definirEsquema,
    entero,
    enumerado,
    instante,
    nulable,
    objeto,
    pagina,
    Dinero,
    texto,
} from '#shared/openapi/esquemas'
import { ENTIDADES } from '#importacion/canonico'
import { ESTADOS_EXPORTACION, FORMATOS_EXPORTACION } from '#importacion/exportacion/registro'

/** Esquemas de `/exportaciones` (fase X de `contratos/respaldos-y-migracion.md` §5.2). */

const FilasExportacion = objeto(Object.fromEntries(ENTIDADES.map((e) => [e, entero])))

const TotalesExportacion = objeto({
    saldo_total: { ...Dinero, description: 'Suma de saldos.csv (positivo: le deben a la empresa)' },
    facturado: { ...Dinero, description: 'Suma de `total` de facturas.csv (no anuladas)' },
    pagado_en_facturas: { ...Dinero, description: 'Suma de `pagado` de facturas.csv' },
    pagos: { ...Dinero, description: 'Suma de `monto` de pagos.csv (registrados, no anulados)' },
    promesas: { ...Dinero, description: 'Suma de `monto` de promesas.csv (vigentes)' },
})

export const Exportacion = definirEsquema(
    'Exportacion',
    objeto({
        id: entero,
        empresa_id: entero,
        formato: enumerado(FORMATOS_EXPORTACION),
        estado: {
            ...enumerado(ESTADOS_EXPORTACION),
            description:
                '`en_cola` (esperando al worker), `generando`, `lista` (se descarga), `fallida` (ver `error`) o ' +
                '`expirada` (su archivo se borró: se conservan las 5 más nuevas listas por empresa)',
        },
        archivo: {
            ...nulable(texto),
            description: 'Nombre del .zip (`argosisp-e<empresa>-<marca>-<id>.zip`)',
        },
        tamano_bytes: nulable(entero),
        sha256: { ...nulable(texto), description: 'SHA-256 del .zip, para verificar la descarga' },
        filas: { ...nulable(FilasExportacion), description: 'Filas de cada CSV' },
        totales: {
            ...nulable(TotalesExportacion),
            description: 'Totales de dinero del archivo (los mismos del LEEME y del manifiesto)',
        },
        error_codigo: {
            ...nulable(texto),
            description: '`interrumpida`, `sin_espacio`, `exportacion_muy_grande` o `error`',
        },
        error: { ...nulable(texto), description: 'Por qué falló, en español' },
        solicitada_por: nulable(objeto({ id: entero, nombre: texto })),
        solicitada_en: instante,
        iniciada_en: nulable(instante),
        terminada_en: nulable(instante),
        expirada_en: nulable(instante),
        descargable: { ...booleano, description: 'Está `lista`' },
    }),
)

export const ExportacionesPagina = definirEsquema('ExportacionesPagina', pagina(Exportacion))
