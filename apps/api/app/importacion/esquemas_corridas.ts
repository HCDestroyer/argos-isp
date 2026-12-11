import {
    booleano,
    definirEsquema,
    entero,
    enumerado,
    fecha,
    id,
    instante,
    jsonLibre,
    lista,
    nulable,
    objeto,
    pagina,
    texto,
} from '#shared/openapi/esquemas'
import { ESTADOS_CORRIDA, FASES_CORRIDA, ORIGENES_PANEL, TIPOS_ARCHIVO } from '#importacion/corridas'
import { CODIGOS_PROBLEMA, ENTIDADES } from '#importacion/canonico'
import { SEPARADORES_DECIMALES } from '#importacion/montos'
import { ARCHIVOS } from '#importacion/origenes/csv'

/** Schemas de importar desde el panel (A6, `contratos/importar-otros.md` §7). */

const monto = { type: 'string', description: 'Monto con 2 decimales y signo' }

const propiedadesArchivo = {
    id,
    tipo: enumerado(TIPOS_ARCHIVO),
    nombre: { ...texto, description: 'Nombre con que se subió' },
    tamano: { ...entero, description: 'Bytes' },
    sha256: texto,
    subido_en: instante,
    entidad: {
        ...nulable(enumerado(ENTIDADES)),
        description: 'Solo tipo csv: qué entidad del formato canónico trae',
    },
    formato: { ...nulable(enumerado(['csv', 'xlsx'])), description: 'Solo tipo csv: CSV o Excel' },
    hoja: { ...nulable(texto), description: 'Solo Excel: la hoja que se leyó' },
    filas: { ...nulable(entero), description: 'Solo tipo csv: filas de datos (sin el encabezado)' },
}

export const ArchivoImportacion = definirEsquema('ArchivoImportacion', objeto(propiedadesArchivo))

const separador = enumerado(SEPARADORES_DECIMALES)
const ProblemaFormato = definirEsquema(
    'ProblemaFormatoImportacion',
    objeto({
        archivo: {
            ...texto,
            description:
                'Archivo del formato (`facturas.csv`, también si se subió un Excel) o tabla del volcado',
        },
        entidad: { ...nulable(enumerado(ENTIDADES)), description: 'null en un volcado' },
        linea: { ...entero, description: 'Línea del CSV o fila de la hoja (1 = encabezado)' },
        id_origen: { ...nulable(texto), description: 'Columna id de la fila, si la trae' },
        columna: { ...nulable(texto), description: 'null en los problemas de un volcado o de la API' },
        valor: { ...nulable(texto), description: 'Tal como vino ("" si faltaba)' },
        motivo: { ...texto, description: 'Por qué, sin repetir la columna ni el valor' },
        codigo: {
            ...enumerado(CODIGOS_PROBLEMA),
            description:
                'Estable para el panel. monto_ambiguo: «1,250» con punto decimal (¿coma decimal?); columna_desconocida: aviso del encabezado (línea 1)',
        },
        omitida: { ...booleano, description: 'true: la fila no entra; false: entra sin ese dato' },
    }),
)

export const RevisionArchivoImportacion = definirEsquema(
    'RevisionArchivoImportacion',
    objeto({
        decimal: { ...separador, description: 'Separador decimal con que se revisó' },
        filas: entero,
        columnas: { ...lista(texto), description: 'Encabezado, en minúsculas' },
        columnas_faltantes: {
            ...lista(texto),
            description: 'Obligatorias que no están: la corrida responde 422 importacion_incompleta',
        },
        columnas_desconocidas: { ...lista(texto), description: 'Se ignoran con un aviso' },
        filas_con_problemas: { ...entero, description: 'No entrarían (el resto sí)' },
        filas_con_avisos: { ...entero, description: 'Entrarían sin algún dato' },
        montos_ambiguos: {
            ...entero,
            description: 'Montos como «1,250» con punto decimal: sugiere marcar el archivo con coma',
        },
        problemas: {
            ...lista(ProblemaFormato),
            description:
                'Los primeros 200 (sin los de una columna obligatoria que falta, que ya dice columnas_faltantes)',
        },
        problemas_cuantos: entero,
    }),
)

export const ArchivoImportacionRevisado = definirEsquema(
    'ArchivoImportacionRevisado',
    objeto({
        ...propiedadesArchivo,
        revision: {
            ...nulable(RevisionArchivoImportacion),
            description: 'Solo tipo csv; null en volcado y saldos a favor',
        },
    }),
)

const Conteo = objeto({ origen: entero, creados: entero, existentes: entero, omitidos: entero })
const Montos = objeto({ facturado: monto, cobrado: monto, pendiente: monto, pagos: monto })

const ResultadoImportacion = definirEsquema(
    'ResultadoImportacion',
    objeto({
        resumen: objeto(
            Object.fromEntries(
                [
                    'routers',
                    'redes',
                    'planes',
                    'zonas',
                    'clientes',
                    'implementaciones',
                    'servicios',
                    'facturas',
                    'saldos',
                    'pagos',
                    'promesas',
                ].map((k) => [k, Conteo]),
            ),
        ),
        saldos: objeto({
            clientes: entero,
            suma_origen: monto,
            suma_importada: monto,
            diferencia: monto,
            cuadra: booleano,
        }),
        dinero: objeto({
            origen: Montos,
            argosisp: objeto({
                facturado: monto,
                cobrado: monto,
                pendiente: monto,
                pagos: monto,
                saldos_iniciales: monto,
            }),
            diferencia: Montos,
            explicacion: lista(texto),
        }),
        claves_routers: {
            ...lista(
                objeto({
                    router_origen: texto,
                    router_id: nulable(id),
                    nombre: texto,
                    estado: enumerado([
                        'listo',
                        'no_agregado',
                        'sin_credenciales',
                        'inalcanzable',
                        'sin_permiso',
                    ]),
                    motivo: nulable(texto),
                    servicios: entero,
                    del_router: entero,
                    sin_clave: entero,
                }),
            ),
            description:
                'Un renglón por router con claves PPPoE que el origen no dio en claro (§5). La importación nunca cambia el modo del router',
        },
        claves_nuevas: {
            ...lista(
                objeto({
                    servicio_origen: texto,
                    servicio_id: {
                        ...nulable(id),
                        description:
                            'El servicio en ArgosIsp («Ver servicio»); null en seco (la corrida se revierte)',
                    },
                    router_origen: texto,
                    user_ppp: texto,
                    entrega: {
                        ...enumerado(['acs', 'visita']),
                        description:
                            'Cómo llega la clave al equipo: `acs` si la empresa tiene el ACS operativo con PPPoE por ACS; si no, `visita`',
                    },
                    motivo: texto,
                }),
            ),
            description: 'Servicios con clave PPPoE nueva: llevarla al equipo por el ACS o en visita',
        },
        claves_fijadas: { ...entero, description: 'Servicios ya importados cuya clave se tomó del router' },
        claves_por_fijar: lista(
            objeto({ servicio_origen: texto, servicio_id: id, router_origen: texto, motivo: texto }),
        ),
        sin_clave: {
            ...entero,
            description:
                'Servicios que quedarían (o quedaron) con clave nueva por routers que no están listos',
        },
        mismo_documento: {
            ...lista(
                objeto({ tipo: enumerado(['dpi', 'nit']), documento: texto, clientes_origen: lista(texto) }),
            ),
            description:
                'Clientes del origen con el mismo DPI o NIT: entran aparte y se unen a mano (Posibles duplicados)',
        },
        errores_csv: {
            ...lista(
                objeto({ linea: entero, cliente_origen: nulable(texto), mensaje: texto, aviso: booleano }),
            ),
            description:
                'Filas del CSV de saldos a favor con problema (aviso = se usó con aviso; si no, no se usó)',
        },
        errores: lista(objeto({ entidad: texto, id_origen: texto, accion: texto, mensaje: texto })),
        problemas_formato: {
            ...lista(ProblemaFormato),
            description:
                'Filas que no entraron (omitida) o entraron sin un dato. Todas en GET /importacion/corridas/:id; en la lista, las primeras 100',
        },
        problemas_formato_cuantos: { ...entero, description: 'Cuántos problemas de formato hay en total' },
        por_archivo: {
            ...lista(
                objeto({
                    archivo: { ...texto, description: 'facturas.csv, o la tabla del volcado' },
                    entidad: { ...nulable(enumerado(ENTIDADES)), description: 'null en un volcado' },
                    nombre: {
                        ...nulable(texto),
                        description: 'Solo csv: nombre con que se subió (p. ej. routers.xlsx)',
                    },
                    leidas: entero,
                    entran: { ...entero, description: 'creadas + existentes + al_saldo' },
                    creadas: { ...entero, description: 'En seco: las que se crearían' },
                    existentes: { ...entero, description: 'Ya importadas antes: no se duplican' },
                    al_saldo: entero,
                    solo_archivo: entero,
                    omitidas: entero,
                    con_problemas: { ...entero, description: 'Omitidas por un problema de formato' },
                    con_avisos: { ...entero, description: 'Entran sin algún dato' },
                }),
            ),
            description:
                'Resumen por archivo (cuadre por tabla del reporte): leídas = creadas + existentes + al_saldo + solo_archivo + omitidas',
        },
    }),
)

const propiedadesCorrida = {
    id,
    empresa_id: id,
    origen: enumerado(ORIGENES_PANEL),
    en_seco: { ...booleano, description: 'Vista previa: no guardó nada' },
    desde: nulable(fecha),
    inferir_redes: nulable(entero),
    aceptar_claves_nuevas: booleano,
    volcado: nulable(ArchivoImportacion),
    saldos_a_favor: nulable(ArchivoImportacion),
    sistema: {
        ...texto,
        description:
            'Clave de idempotencia (`[a-z0-9_]`): el origen, o en csv el sistema que exportó los archivos (mikrowisp, smartisp, wisphub o el de «Otro»)',
    },
    sistema_nombre: {
        ...nulable(texto),
        description: 'csv: como lo escribió la persona («Gestión Pro»), para la isla y los avisos',
    },
    archivos: {
        ...nulable(objeto(Object.fromEntries(ENTIDADES.map((e) => [e, ArchivoImportacion])), [...ENTIDADES])),
        description: 'Solo csv: el archivo subido de cada entidad (las que no se subieron no vienen)',
    },
    decimal: {
        ...nulable(
            objeto({
                general: separador,
                archivos: {
                    ...objeto(
                        Object.fromEntries(Object.values(ARCHIVOS).map((a) => [a, separador])),
                        Object.values(ARCHIVOS),
                    ),
                    description: 'Solo los archivos con un separador distinto del general',
                },
            }),
        ),
        description: 'Solo csv: separador decimal general y por archivo',
    },
    estado: enumerado(ESTADOS_CORRIDA),
    fase: {
        ...nulable(enumerado(FASES_CORRIDA)),
        description:
            'Fase en curso (la última al terminar). Para la isla del panel junto con fase_hechos y fase_total',
    },
    fase_detalle: {
        ...nulable(texto),
        description: 'Detalle de la lectura del origen (p. ej. qué mes de facturas de WispHub va)',
    },
    fase_hechos: { ...nulable(entero), description: 'Hechos de la fase en curso' },
    fase_total: {
        ...nulable(entero),
        description: 'Cuántos trae la fase en curso; null = no se sabe (barra indeterminada)',
    },
    avance_en: nulable(instante),
    error: {
        ...nulable(objeto({ codigo: texto, mensaje: texto })),
        description:
            'Solo en fallida: `claves_pendientes`, `interrumpida`, `archivo_no_disponible`, `wisphub_*` o `error`. Nada se guardó',
    },
    creada_por: nulable(id),
    creada_en: instante,
    iniciada_en: nulable(instante),
    terminada_en: nulable(instante),
    resultado: {
        ...nulable(ResultadoImportacion),
        description: 'Lo que pinta el panel del reporte; null hasta que termina',
    },
    wisphub: {
        ...nulable(objeto({ clave_guardada: booleano })),
        description:
            'Solo WispHub: si la empresa tiene la clave de API guardada (nunca la clave; también `tiene_clave` en GET /importacion/conexiones). null en otros orígenes',
    },
}

export const CorridaImportacion = definirEsquema('CorridaImportacion', objeto(propiedadesCorrida))

export const CorridaImportacionDetalle = definirEsquema(
    'CorridaImportacionDetalle',
    objeto({
        ...propiedadesCorrida,
        reporte: {
            ...nulable(jsonLibre),
            description: 'Reporte completo del importador (mismo JSON que `pnpm importar --reporte`)',
        },
    }),
)

export const PaginaCorridasImportacion = definirEsquema(
    'PaginaCorridasImportacion',
    pagina(CorridaImportacion),
)

export const CorridaEncolada = definirEsquema(
    'CorridaEncolada',
    objeto({ id, estado: enumerado(['en_cola']) }),
)

const UltimaCorrida = objeto({ corrida_id: id, origen: enumerado(ORIGENES_PANEL), terminada_en: instante })

export const SistemaImportacion = definirEsquema(
    'SistemaImportacion',
    objeto({
        sistema: { ...texto, description: 'Clave de idempotencia (`[a-z0-9_]`)' },
        nombre: { ...nulable(texto), description: 'El último nombre que se escribió para mostrarlo' },
        ultima_importacion: {
            ...nulable(UltimaCorrida),
            description: 'Última importación real terminada desde el panel («Ya importaste de … el …»)',
        },
        ultima_vista_previa: { ...nulable(UltimaCorrida), description: 'Última vista previa terminada' },
        importado: {
            ...booleano,
            description:
                'Ya entró algo de este sistema (panel o consola): con el mismo nombre, lo ya importado no se duplica',
        },
    }),
)

export const PaginaSistemasImportacion = definirEsquema(
    'PaginaSistemasImportacion',
    pagina(SistemaImportacion),
)
