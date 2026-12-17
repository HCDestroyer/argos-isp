import { DateTime } from 'luxon'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Problema, Prohibido } from '#shared/errores'
import type { Alcance } from '#core/acl'
import {
    clientesParaExportar,
    type ClienteExportable,
    type FiltrosClientes,
    type OpcionesBusquedaClientes,
} from '#core/consultas/clientes'
import type { PermisosBusqueda } from '#core/consultas/busqueda_clientes'
import type { COLUMNAS_EXPORTAR_CLIENTES } from '#core/validators'
import { exportar, TIPOS_CONTENIDO } from '#billing/reportes/exportar'
import type { Columna, Fila, Reporte } from '#billing/reportes/definicion'

export type ColumnaExportarCliente = (typeof COLUMNAS_EXPORTAR_CLIENTES)[number]

/**
 * Tope de filas de una exportación síncrona. El diseño pide que más de 5,000 llegue en cola como
 * aviso; Argos aún no tiene avisos por usuario en el panel (anotado en `a1.md`), así que hasta este
 * tope se responde el archivo al momento y arriba de él 422 `exportacion_muy_grande` (afinar).
 */
export const TOPE_EXPORTAR_CLIENTES = 20_000

export interface EntradaExportarClientes {
    filtros: FiltrosClientes
    formato: 'xlsx' | 'csv'
    columnas: ColumnaExportarCliente[]
    empresas: number[] | null
    alcance?: Alcance
    sinDocumento: boolean
    permisos: PermisosBusqueda
}

export interface ArchivoExportado {
    archivo: Buffer
    nombre: string
    tipo: string
    filas: number
}

const DEFINICION: Record<ColumnaExportarCliente, Columna> = {
    codigo: { clave: 'codigo', titulo: 'Código', tipo: 'texto' },
    nombre: { clave: 'nombre', titulo: 'Nombre', tipo: 'texto' },
    tipo: { clave: 'tipo', titulo: 'Tipo', tipo: 'texto' },
    nit_cui: { clave: 'nit_cui', titulo: 'NIT/CUI', tipo: 'texto', nulable: true },
    nombre_fiscal: { clave: 'nombre_fiscal', titulo: 'Nombre fiscal', tipo: 'texto', nulable: true },
    email: { clave: 'email', titulo: 'Correo', tipo: 'texto', nulable: true },
    telefono: { clave: 'telefono', titulo: 'Teléfono', tipo: 'texto', nulable: true },
    movil: { clave: 'movil', titulo: 'Móvil', tipo: 'texto', nulable: true },
    direccion: { clave: 'direccion', titulo: 'Dirección', tipo: 'texto', nulable: true },
    referencia: { clave: 'referencia', titulo: 'Referencia', tipo: 'texto', nulable: true },
    zona: { clave: 'zona', titulo: 'Zona', tipo: 'texto', nulable: true },
    servicios: { clave: 'servicios', titulo: 'Servicios', tipo: 'texto' },
    saldo: { clave: 'saldo', titulo: 'Saldo', tipo: 'dinero', nulable: true },
    deuda_dias: { clave: 'deuda_dias', titulo: 'Días de deuda', tipo: 'entero', nulable: true },
    cliente_desde: { clave: 'cliente_desde', titulo: 'Cliente desde', tipo: 'fecha' },
}

const NOMBRES_ESTADO: Record<string, string> = {
    activo: 'activos',
    limitado: 'limitados',
    suspendido: 'suspendidos',
    retirado: 'retirados',
    pendiente_instalacion: 'por instalar',
}

function textoServicios(resumen: Record<string, number> | undefined): string {
    return Object.entries(resumen ?? {})
        .filter(([, n]) => n > 0)
        .map(([estado, n]) => `${n} ${NOMBRES_ESTADO[estado] ?? estado}`)
        .join(', ')
}

function valor(
    fila: ClienteExportable,
    columna: ColumnaExportarCliente,
    sinDocumento: boolean,
): string | number | null {
    const texto = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))
    switch (columna) {
        case 'zona':
            return fila.zona_nombre
        case 'servicios':
            return textoServicios(fila.servicios_resumen)
        case 'saldo':
            return fila.saldo ?? null
        case 'deuda_dias':
            return fila.deuda_dias ?? null
        case 'cliente_desde':
            return DateTime.fromJSDate(fila.created_at as Date, { zone: 'America/Guatemala' }).toISODate()
        case 'nit_cui':
            return sinDocumento && fila.nit_cui ? '***' : texto(fila.nit_cui)
        default:
            return texto(fila[columna])
    }
}

/**
 * `clientes.exportar` (búsqueda avanzada, 16 dic 2026): la lista de clientes con los mismos filtros
 * de `GET /clientes`, en XLSX o CSV, con las columnas elegidas. Nunca contraseñas PPPoE ni la
 * identidad registrada (no hay columnas para eso). La auditoría guarda los criterios, el formato,
 * las columnas y el número de filas, nunca el contenido.
 */
export default class ExportarClientes extends DomainAction<EntradaExportarClientes, ArchivoExportado> {
    readonly nombre = 'clientes.exportar'

    protected ajustarEntradaAuditada(entrada: unknown): unknown {
        const e = entrada as Partial<EntradaExportarClientes>
        return { criterios: e.filtros, formato: e.formato, columnas: e.columnas, empresas: e.empresas }
    }

    protected async handle(input: EntradaExportarClientes, t: Transaccion): Promise<ArchivoExportado> {
        if (input.columnas.some((c) => c === 'saldo' || c === 'deuda_dias') && !input.permisos.estadoCuenta) {
            throw new Prohibido('Exportar saldo o días de deuda requiere el permiso clientes.estado_cuenta')
        }
        const opciones: OpcionesBusquedaClientes & { permisos: PermisosBusqueda } = {
            sinDocumento: input.sinDocumento,
            permisos: input.permisos,
        }
        const filas = await clientesParaExportar(
            input.filtros,
            input.alcance,
            input.empresas,
            opciones,
            TOPE_EXPORTAR_CLIENTES,
        )
        if (filas.length > TOPE_EXPORTAR_CLIENTES) {
            throw new Problema(
                422,
                'exportacion_muy_grande',
                'Exportación muy grande',
                `Más de ${TOPE_EXPORTAR_CLIENTES.toLocaleString('en-US')} clientes: afina los criterios`,
            )
        }
        const columnas = input.columnas.map((c) => DEFINICION[c])
        const reporte: Reporte = {
            reporte: 'clientes',
            titulo: 'Clientes',
            filtros: { ...input.filtros },
            columnas,
            filas: filas.map(
                (f) =>
                    Object.fromEntries(
                        input.columnas.map((c) => [c, valor(f, c, input.sinDocumento)]),
                    ) as Fila,
            ),
            totales: Object.fromEntries(columnas.map((c) => [c.clave, null])),
            generado_en: new Date().toISOString(),
        }
        t.anotarAuditoria({ filas: filas.length })
        const hoy = DateTime.now().setZone('America/Guatemala').toFormat('yyyy-LL-dd')
        return {
            archivo: exportar(reporte, input.formato),
            nombre: `clientes-${hoy}.${input.formato}`,
            tipo: TIPOS_CONTENIDO[input.formato],
            filas: filas.length,
        }
    }
}
