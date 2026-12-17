import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { limpiarErroresEnValor, limpiarTextoError, pareceSql } from '#shared/error_seguro'

/**
 * Limpieza de errores ya guardados (PM, 17 dic 2026: «sí, limpia el SQL viejo de esas tablas»).
 *
 * Antes de #452 varias columnas de error de tablas de negocio guardaban el mensaje crudo de knex,
 * con la consulta SQL, sus parámetros y el `detail` de Postgres. La API ya los enmascara al leer,
 * pero el texto seguía en la base y en los respaldos. Esto los reescribe con la MISMA función que
 * usa la API (`limpiarTextoError` / `limpiarErroresEnValor`): no hay un segundo filtro en SQL.
 *
 * Reglas:
 * - Nunca `audit.*` ni `ledger.*` (inmutables; se enmascaran al leer).
 * - Tampoco tablas con trigger de inmutabilidad: `inventario.movimientos.causa` y
 *   `fiscal.dte_intentos.respuesta` quedan fuera (`rechazar_modificacion` en UPDATE).
 * - Solo `UPDATE` de la columna de error, fila por fila por su llave; nunca `updated_at`, `version`
 *   ni otra columna. Recorre por lotes ordenados por la llave (no carga tablas enteras).
 * - Solo escribe si el texto cambia al pasar por la función: correrla dos veces no cambia nada.
 */

/**
 * Cómo se limpia cada columna:
 * - `texto`: columna de error; pasa entera por `limpiarTextoError` (SQL, stack, secretos), sin recorte.
 * - `texto_si_sql`: texto que no es solo de error (avance, detalle de prueba): solo si parece SQL.
 * - `json`: `jsonb` con resultados o payloads; `limpiarErroresEnValor` (claves de error y textos con SQL).
 * - `json_en_texto`: `text` con un JSON (cuerpo de webhook guardado); igual que `json`.
 */
export type ModoLimpieza = 'texto' | 'texto_si_sql' | 'json' | 'json_en_texto'

export interface ColumnaConError {
    /** `schema.tabla` */
    tabla: string
    columna: string
    modo: ModoLimpieza
    /** Llave por la que se recorre y se actualiza (por defecto `id`). */
    llave?: string
}

export const COLUMNAS_CON_ERROR: readonly ColumnaConError[] = [
    // lista aprobada por el PM
    { tabla: 'billing.facturas', columna: 'fel_error', modo: 'texto' },
    { tabla: 'core.cron_corridas', columna: 'error', modo: 'texto' },
    { tabla: 'core.respaldos', columna: 'causa', modo: 'texto' },
    { tabla: 'fiscal.dte', columna: 'ultimo_error', modo: 'texto' },
    { tabla: 'importacion.conexiones_origen', columna: 'prueba_error', modo: 'texto' },
    { tabla: 'importacion.corridas', columna: 'error', modo: 'texto' },
    { tabla: 'importacion.exportaciones', columna: 'error', modo: 'texto' },
    { tabla: 'integraciones.acs_config', columna: 'prueba_error', modo: 'texto', llave: 'empresa_id' },
    { tabla: 'integraciones.aprovisionamientos', columna: 'causa', modo: 'texto' },
    { tabla: 'integraciones.cortes_manuales', columna: 'causa', modo: 'texto' },
    { tabla: 'integraciones.horus_conector', columna: 'ultima_prueba_error', modo: 'texto' },
    { tabla: 'integraciones.horus_datos', columna: 'ultimo_error', modo: 'texto' },
    { tabla: 'integraciones.horus_envios', columna: 'ultimo_error', modo: 'texto' },
    { tabla: 'integraciones.horus_envios', columna: 'cuerpo', modo: 'json_en_texto' },
    { tabla: 'integraciones.horus_salud', columna: 'ultimo_error', modo: 'texto' },
    { tabla: 'integraciones.iris_envios', columna: 'ultimo_error', modo: 'texto' },
    { tabla: 'integraciones.iris_envios', columna: 'cuerpo', modo: 'json_en_texto' },
    { tabla: 'integraciones.iris_prospectos', columna: 'ultimo_error', modo: 'texto' },
    { tabla: 'integraciones.smartolt_instancias', columna: 'prueba_error', modo: 'texto' },
    { tabla: 'integraciones.smartolt_traida_elementos', columna: 'causa', modo: 'texto' },
    { tabla: 'integraciones.wifi_solicitudes', columna: 'causa', modo: 'texto' },
    { tabla: 'inventario.compras_borradores', columna: 'error_extraccion', modo: 'texto' },
    { tabla: 'notify.consentimientos_iris', columna: 'ultimo_error', modo: 'texto' },
    { tabla: 'notify.envios', columna: 'error', modo: 'texto' },
    // agregadas en la revisión: también guardan el texto de un error
    { tabla: 'billing.pasarela_cuentas', columna: 'prueba_detalle', modo: 'texto_si_sql' },
    { tabla: 'billing.reportes_envios_corridas', columna: 'resultados', modo: 'json' },
    { tabla: 'billing.pasarela_eventos', columna: 'resultado', modo: 'json' },
    { tabla: 'core.cron_corridas', columna: 'detalle', modo: 'json' },
    { tabla: 'core.almacenamiento_mediciones', columna: 'resultado', modo: 'json' },
    { tabla: 'core.idempotency_keys', columna: 'respuesta', modo: 'json' },
    { tabla: 'fiscal.fel_credenciales', columna: 'resultado_prueba', modo: 'json' },
    { tabla: 'importacion.corridas', columna: 'fase_detalle', modo: 'texto_si_sql' },
    { tabla: 'importacion.corridas', columna: 'reporte', modo: 'json' },
    { tabla: 'integraciones.aprovisionamientos', columna: 'detalle', modo: 'texto' },
    { tabla: 'integraciones.aprovisionamientos', columna: 'pasos', modo: 'json' },
    { tabla: 'integraciones.smartolt_traida_elementos', columna: 'problema', modo: 'json' },
    { tabla: 'integraciones.smartolt_traida_elementos', columna: 'resultado', modo: 'json' },
    { tabla: 'integraciones.wifi_solicitudes', columna: 'verificacion', modo: 'json' },
    { tabla: 'notify.bienvenidas', columna: 'ultimo_estado', modo: 'json' },
    { tabla: 'notify.incidentes', columna: 'detalle', modo: 'json' },
]

const PROTEGIDOS = /^(audit|ledger)\./

/** Valor limpio de una celda, o `undefined` si no cambia. */
export function valorLimpio(valor: unknown, modo: ModoLimpieza): unknown {
    if (valor === null || valor === undefined) return undefined
    if (modo === 'json') {
        const limpio = limpiarErroresEnValor(valor)
        return limpio === valor ? undefined : limpio
    }
    if (typeof valor !== 'string' || !valor) return undefined
    if (modo === 'json_en_texto') {
        let objeto: unknown
        try {
            objeto = JSON.parse(valor)
        } catch {
            return valorLimpio(valor, 'texto_si_sql')
        }
        const limpio = limpiarErroresEnValor(objeto)
        return limpio === objeto ? undefined : JSON.stringify(limpio)
    }
    if (modo === 'texto_si_sql' && !pareceSql(valor)) return undefined
    // sin recorte: solo se quita lo inseguro
    const limpio = limpiarTextoError(valor, Math.max(valor.length, 1000))
    return limpio && limpio !== valor ? limpio : undefined
}

async function existeColumna(cliente: QueryClientContract, tabla: string, columna: string) {
    const [esquema = '', nombre = ''] = tabla.split('.')
    const r = await cliente.rawQuery(
        `SELECT data_type FROM information_schema.columns
          WHERE table_schema = ? AND table_name = ? AND column_name = ?`,
        [esquema, nombre, columna],
    )
    return (r.rows[0] as { data_type: string } | undefined)?.data_type ?? null
}

/**
 * Recorre las columnas y reescribe solo los valores que cambian. Devuelve cuántas filas cambió por
 * `schema.tabla.columna` (sin contenido). Una columna que no existe se salta.
 */
export async function limpiarErroresGuardados(
    cliente: QueryClientContract,
    opciones: { columnas?: readonly ColumnaConError[]; lote?: number } = {},
): Promise<Record<string, number>> {
    const columnas = opciones.columnas ?? COLUMNAS_CON_ERROR
    const lote = opciones.lote ?? 500
    const conteo: Record<string, number> = {}
    for (const c of columnas) {
        if (PROTEGIDOS.test(c.tabla)) throw new Error(`${c.tabla} es inmutable: no se limpia`)
        const tipo = await existeColumna(cliente, c.tabla, c.columna)
        if (!tipo) continue
        const llave = c.llave ?? 'id'
        const esJsonb = tipo === 'jsonb' || tipo === 'json'
        let cambiadas = 0
        let ultima: string | number | null = null
        for (;;) {
            const consulta = cliente
                .from(c.tabla)
                .select({ k: llave, v: c.columna })
                .whereNotNull(c.columna)
                .orderBy(llave)
                .limit(lote)
            if (ultima !== null) consulta.where(llave, '>', ultima)
            const filas = (await consulta) as Array<{ k: string | number; v: unknown }>
            for (const fila of filas) {
                const nuevo = valorLimpio(fila.v, c.modo)
                if (nuevo === undefined) continue
                // solo la columna de error; `updated_at`, `version` y el resto quedan igual
                await cliente.rawQuery(`UPDATE ?? SET ?? = ?${esJsonb ? '::jsonb' : ''} WHERE ?? = ?`, [
                    c.tabla,
                    c.columna,
                    esJsonb ? JSON.stringify(nuevo) : (nuevo as string),
                    llave,
                    fila.k,
                ])
                cambiadas++
            }
            if (filas.length < lote) break
            ultima = filas[filas.length - 1]!.k
        }
        conteo[`${c.tabla}.${c.columna}`] = cambiadas
    }
    return conteo
}
