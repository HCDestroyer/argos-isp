import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { bd } from '~~/fixtures/bd'

/**
 * «Otro sistema · Excel o CSV» de Importar (tableros `Pend1210ImportarCsv*`, PM 10 dic 2026;
 * `contratos/importar-otros.md` §7.2): la clave del sistema, el estado de cada archivo, lo que detiene
 * la vista previa (solo archivos o columnas obligatorias, nunca las filas con problemas), el pedido
 * con el decimal por archivo y `useImportacion` contra los fixtures (subir, 413, 422, revisar con
 * coma, `importacion_incompleta`, la corrida csv con sus problemas de formato y los sistemas usados).
 */
const CLIENTES = 'id,nombre,email,nombre_cliente\n1,Rosa Méndez,rosa@correo.gt,x\n2,,pedro@correo.gt,y\n3,Ana López,ana@,z\n'
const CLIENTES_SIN_NOMBRE = 'id,nombre_cliente\n1,Rosa\n'
const FACTURAS = 'id,cliente_id,total,pagado,vence\n10,1,"1,250",0,2026-01-31\n11,1,150.00,150.00,31/02/2025\n12,3,Q1 250,0,2026-02-28\n'

function archivo(nombre: string, texto: string): File {
    return new File([texto], nombre, { type: 'text/csv' })
}

function revisado(entidad: EntidadCsv, revision: Partial<ArchivoCsvRevisado['revision'] & object> = {}): ArchivoCsvRevisado {
    return {
        id: 1,
        tipo: 'csv',
        nombre: `${entidad}.csv`,
        tamano: 100,
        sha256: '0'.repeat(64),
        subido_en: '2026-12-10T12:00:00Z',
        entidad,
        formato: 'csv',
        hoja: null,
        filas: 3,
        revision: {
            decimal: 'punto',
            filas: 3,
            columnas: ['id'],
            columnas_faltantes: [],
            columnas_desconocidas: [],
            filas_con_problemas: 0,
            filas_con_avisos: 0,
            montos_ambiguos: 0,
            problemas: [],
            problemas_cuantos: 0,
            ...revision,
        },
    }
}

function fila(a: ArchivoCsvRevisado | null, cambios: Partial<ArchivoFila> = {}): ArchivoFila {
    return { archivo: a, local: null, subiendo: false, problema: null, ...cambios }
}

const obligatorios = (): Partial<Record<EntidadCsv, ArchivoFila>> => ({
    routers: fila(revisado('routers')),
    planes: fila(revisado('planes')),
    clientes: fila(revisado('clientes')),
    servicios: fila(revisado('servicios')),
})

describe('importar csv · reglas', () => {
    it('la clave del sistema sale del nombre: minúsculas, sin tildes, con _', () => {
        expect(claveSistema('Gestión Pro')).toBe('gestion_pro')
        expect(claveSistema('  ISP-Net 2.0 ')).toBe('isp_net_2_0')
        expect(claveSistema('ñ')).toBe('n')
        expect(claveSistema('***')).toBe('')
        expect(sistemaDe('otro', '')).toBeNull()
        expect(sistemaDe('mikrowisp', 'lo que sea')).toBe('mikrowisp')
    })

    it('reconoce cada archivo soltado por su nombre', () => {
        expect(entidadPorNombre('clientes.csv')).toBe('clientes')
        expect(entidadPorNombre('Facturas.xlsx')).toBe('facturas')
        expect(entidadPorNombre('pagos (2).csv')).toBe('pagos')
        expect(entidadPorNombre('reporte.csv')).toBeNull()
        // La extensión no decide: el .xls llega a su fila y la API responde 422.
        expect(entidadPorNombre('pagos.xls')).toBe('pagos')
    })

    it('nueve entidades: routers, planes, clientes y servicios obligatorias', () => {
        expect(ENTIDADES_CSV).toHaveLength(9)
        expect(ENTIDADES_CSV.filter(e => e.obligatorio).map(e => e.entidad)).toEqual(['routers', 'planes', 'clientes', 'servicios'])
    })

    it('estado de cada fila: falta, sin subir, listo, con aviso, faltan columnas, filas con problemas, error', () => {
        const clientes = entidadCsv('clientes')
        const redes = entidadCsv('redes')
        expect(estadoArchivoCsv(clientes, undefined).label).toBe('Falta · obligatorio')
        expect(estadoArchivoCsv(redes, undefined).label).toBe('Sin subir')
        expect(estadoArchivoCsv(clientes, fila(revisado('clientes'))).clave).toBe('listo')
        expect(estadoArchivoCsv(clientes, fila(revisado('clientes', { columnas_desconocidas: ['iva'] }))).label).toBe('Listo con aviso')
        expect(estadoArchivoCsv(clientes, fila(revisado('clientes', { columnas_faltantes: ['nombre'] }))).label).toBe('Faltan columnas')
        expect(estadoArchivoCsv(clientes, fila(revisado('clientes', { filas_con_problemas: 2 }))).label).toBe('Filas con problemas')
        expect(estadoArchivoCsv(clientes, fila(null, { subiendo: true })).label).toBe('Subiendo')
        expect(estadoArchivoCsv(clientes, fila(null, { problema: { type: 'x', title: 'Archivo muy grande', status: 413 } })).label).toBe('No se subió')
        expect(detalleArchivoCsv(clientes, fila(revisado('clientes', { columnas_faltantes: ['nombre'], columnas_desconocidas: ['nombre_cliente'] })))).toBe('Falta la columna «nombre» (trae «nombre_cliente», que no se conoce)')
        expect(detalleArchivoCsv(entidadCsv('facturas'), fila(revisado('facturas', { filas: 9812, montos_ambiguos: 14, filas_con_problemas: 14 })))).toContain('14 montos ambiguos como «1,250»: ¿viene con coma decimal?')
    })

    it('la vista previa solo se detiene por un archivo o una columna obligatoria, nunca por filas con problemas', () => {
        expect(motivoVistaBloqueada('gestion_pro', {})).toBe('Sube al menos routers, planes, clientes y servicios.')
        const sinServicios = obligatorios()
        delete sinServicios.servicios
        expect(motivoVistaBloqueada('gestion_pro', sinServicios)).toBe('Falta servicios.csv: es obligatorio.')
        const sinColumna = { ...obligatorios(), clientes: fila(revisado('clientes', { columnas_faltantes: ['nombre'] })) }
        expect(motivoVistaBloqueada('gestion_pro', sinColumna)).toBe('Falta la columna «nombre» en clientes.csv. Las filas con problemas no detienen: se ven en la vista previa.')
        const conProblemas = { ...obligatorios(), facturas: fila(revisado('facturas', { filas_con_problemas: 14 })) }
        expect(motivoVistaBloqueada('gestion_pro', conProblemas)).toBeNull()
        expect(motivoVistaBloqueada(null, obligatorios())).toBe('Escribe el nombre del sistema de donde salen los archivos.')
    })

    it('el pedido lleva los archivos por entidad y solo el decimal que difiere del general', () => {
        const filas = { ...obligatorios(), facturas: fila({ ...revisado('facturas'), id: 9 }) }
        const pedido = pedidoCsv({ enSeco: true, sistema: 'gestion_pro', sistemaNombre: 'Gestión Pro', filas, general: 'punto', propios: { facturas: 'coma', clientes: 'punto' }, aceptarClavesNuevas: true })
        expect(pedido).toMatchObject({ origen: 'csv', en_seco: true, sistema: 'gestion_pro', sistema_nombre: 'Gestión Pro', aceptar_claves_nuevas: false })
        expect(pedido.archivos).toMatchObject({ facturas: 9, clientes: 1 })
        expect(pedido.decimal).toEqual({ general: 'punto', archivos: { 'facturas.csv': 'coma' } })
    })

    it('el 422 de la corrida vuelve a la fila de cada entidad', () => {
        const errores = erroresPorEntidad({
            type: 'urn:argosisp:problema:importacion_incompleta',
            title: 'Faltan archivos o columnas obligatorias',
            status: 422,
            errors: [
                { field: 'archivos.servicios', rule: 'required', message: 'Falta servicios.csv' },
                { field: 'archivos.clientes', rule: 'columnas', message: 'Faltan columnas obligatorias en clientes.csv: nombre' },
            ],
        })
        expect(errores).toEqual({ servicios: 'Falta servicios.csv: es obligatorio', clientes: 'Faltan columnas obligatorias en clientes.csv: nombre' })
    })

    it('«Ya importaste de…»: por el panel con su corrida, por consola sin ella, nada la primera vez', () => {
        const sistemas: SistemaImportacion[] = [
            { sistema: 'gestion_pro', nombre: 'Gestión Pro', ultima_importacion: { corrida_id: 5, origen: 'csv', terminada_en: '2026-12-02T15:00:00Z' }, ultima_vista_previa: null, importado: true },
            { sistema: 'otro_isp', nombre: null, ultima_importacion: null, ultima_vista_previa: null, importado: true },
            { sistema: 'prueba', nombre: 'Prueba', ultima_importacion: null, ultima_vista_previa: { corrida_id: 3, origen: 'csv', terminada_en: '2026-12-01T15:00:00Z' }, importado: false },
        ]
        expect(avisoSistemaUsado(sistemas, 'gestion_pro', null)).toBe('Ya importaste de «Gestión Pro» el 2 dic (corrida #5).')
        expect(avisoSistemaUsado(sistemas, 'otro_isp', 'Otro ISP')).toBe('Ya importaste de «Otro ISP» por consola.')
        expect(avisoSistemaUsado(sistemas, 'prueba', 'Prueba')).toBeNull()
        expect(avisoSistemaUsado(sistemas, 'nuevo', 'Nuevo')).toBeNull()
    })

    it('problemas de formato: filas distintas, filtros y la isla con el nombre del sistema', () => {
        const base = { archivo: 'pagos.csv', entidad: 'pagos' as const, id_origen: null, columna: 'monto', valor: '1,50', motivo: 'x', codigo: 'monto_ambiguo' as const }
        const problemas: ProblemaFormato[] = [
            { ...base, linea: 41, omitida: true },
            { ...base, linea: 41, omitida: false, columna: 'fecha', codigo: 'fecha_invalida' },
            { ...base, linea: 77, omitida: false },
            { ...base, linea: 1, omitida: false, codigo: 'columna_desconocida' },
        ]
        expect(contarFilasProblemas(problemas)).toEqual({ noEntran: 1, sinDato: 1 })
        expect(filtrarProblemas(problemas, 'no_entran', null)).toHaveLength(1)
        expect(filtrarProblemas(problemas, 'sin_dato', 'pagos.csv')).toHaveLength(3)
        expect(textoFila({ linea: 1 })).toBe('Encabezado')
        expect(textoIslaImportar({ origen: 'csv', fase: 'servicios', fase_detalle: null, sistema: 'gestion_pro', sistema_nombre: 'Gestión Pro' })).toBe('Importando de Gestión Pro · Servicios')
        expect(nombreSistemaCorrida({ origen: 'csv', sistema: 'mikrowisp', sistema_nombre: null })).toBe('Mikrowisp')
    })

    it('resumen por archivo: los no subidos «No aplica», con problemas «Revisar»', () => {
        const filas = resumenPorArchivo({
            por_archivo: [
                { archivo: 'facturas.csv', entidad: 'facturas', nombre: 'facturas.csv', leidas: 9812, entran: 9810, creadas: 9810, existentes: 0, al_saldo: 0, solo_archivo: 0, omitidas: 2, con_problemas: 2, con_avisos: 0 },
                { archivo: 'planes.csv', entidad: 'planes', nombre: 'planes.xlsx', leidas: 19, entran: 19, creadas: 8, existentes: 11, al_saldo: 0, solo_archivo: 0, omitidas: 0, con_problemas: 0, con_avisos: 0 },
            ],
        })
        expect(filas.find(f => f.entidad.entidad === 'facturas')?.estado.label).toBe('Revisar')
        expect(filas.find(f => f.entidad.entidad === 'planes')).toMatchObject({ nota: '11 ya existían', estado: { label: 'Listo' } })
        expect(filas.find(f => f.entidad.entidad === 'redes')).toMatchObject({ nota: 'No subiste redes.csv: se usan las de cada router en Argos', estado: { label: 'No aplica' } })
    })
})

describe('importar csv · useImportacion (fixtures)', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
    })

    afterEach(() => {
        sesionFixture(null)
    })

    it('subir revisa el archivo: columnas desconocidas, filas que no entran y las que entran sin un dato', async () => {
        const r = await useImportacion().subirArchivoCsv('clientes', archivo('clientes.csv', CLIENTES), 'punto')
        expect(r.ok).toBe(true)
        if (!r.ok || !r.data.revision) {
            return
        }
        expect(r.data).toMatchObject({ tipo: 'csv', entidad: 'clientes', formato: 'csv', filas: 3 })
        expect(r.data.revision).toMatchObject({ columnas_faltantes: [], columnas_desconocidas: ['nombre_cliente'], filas_con_problemas: 1, filas_con_avisos: 1 })
        expect(r.data.revision.problemas.find(p => p.linea === 3)).toMatchObject({ columna: 'nombre', valor: '', codigo: 'falta_dato', omitida: true })
        expect(r.data.revision.problemas.find(p => p.linea === 4)).toMatchObject({ columna: 'email', codigo: 'correo_invalido', omitida: false })
    })

    it('montos como `montos.ts`: «1,250» ambiguo con punto, «150.00» ambiguo con coma; nunca como 0', async () => {
        const r = await useImportacion().subirArchivoCsv('facturas', archivo('facturas.csv', FACTURAS), 'punto')
        expect(r.ok && r.data.revision).toMatchObject({ montos_ambiguos: 1, filas_con_problemas: 2, filas_con_avisos: 1 })
        if (!r.ok) {
            return
        }
        const coma = await useImportacion().revisarArchivo(r.data.id, 'coma')
        expect(coma.ok && coma.data.revision).toMatchObject({ decimal: 'coma', montos_ambiguos: 2 })
        const problemas = coma.ok ? coma.data.revision?.problemas ?? [] : []
        // Con coma, «1,250» es 1.250: tres decimales, como `montos.ts` de la API.
        expect(problemas.find(p => p.valor === '1,250')).toMatchObject({ codigo: 'monto_decimales', omitida: true })
        expect(problemas.find(p => p.valor === '150.00')).toMatchObject({ codigo: 'monto_ambiguo', omitida: true })
    })

    it('413 pasado los 50 MB y 422 con un .xls; un Excel entra con su hoja', async () => {
        const grande = new File([new Uint8Array(50 * 1024 * 1024 + 1)], 'clientes.csv', { type: 'text/csv' })
        const r413 = await useImportacion().subirArchivoCsv('clientes', grande, 'punto')
        expect(!r413.ok && r413.problema.status).toBe(413)
        const xls = await useImportacion().subirArchivoCsv('clientes', archivo('clientes.xls', 'x'), 'punto')
        expect(!xls.ok && xls.problema.errors?.[0]).toMatchObject({ field: 'archivo' })
        const xlsx = await useImportacion().subirArchivoCsv('routers', new File(['PK'], 'routers.xlsx'), 'punto')
        expect(xlsx.ok && xlsx.data).toMatchObject({ formato: 'xlsx', hoja: 'routers', filas: 6 })
    })

    it('la corrida csv: 422 importacion_incompleta sin un archivo o una columna; luego en seco con problemas por archivo', async () => {
        const im = useImportacion()
        const subidos: Partial<Record<EntidadCsv, number>> = {}
        for (const [entidad, nombre, texto] of [
            ['routers', 'routers.csv', 'id,nombre,host,nas_ip\n1,RB-Centro,10.0.0.1,10.0.0.1\n2,MK Sur,10.0.0.2,10.0.0.2\n'],
            ['planes', 'planes.csv', 'id,nombre,precio,bajada,subida\n1,Hogar,150.00,10M,5M\n'],
            ['clientes', 'clientes.csv', CLIENTES_SIN_NOMBRE],
        ] as const) {
            const r = await im.subirArchivoCsv(entidad, archivo(nombre, texto), 'punto')
            if (r.ok) {
                subidos[entidad] = r.data.id
            }
        }
        const incompleta = await im.correr({ origen: 'csv', en_seco: true, sistema: 'gestion_pro', archivos: subidos }, nuevaClaveIdempotencia())
        expect(!incompleta.ok && incompleta.problema.type).toBe('urn:argosisp:problema:importacion_incompleta')
        const errores = !incompleta.ok ? erroresPorEntidad(incompleta.problema) : {}
        expect(errores.servicios).toBe('Falta servicios.csv: es obligatorio')
        expect(errores.clientes).toContain('nombre')

        const clientes = await im.subirArchivoCsv('clientes', archivo('clientes.csv', CLIENTES), 'punto')
        const servicios = await im.subirArchivoCsv('servicios', archivo('servicios.csv', 'id,cliente_id,router_id,plan_id,user_ppp\n1,1,1,1,rosa\n2,3,2,1,ana\n'), 'punto')
        const facturas = await im.subirArchivoCsv('facturas', archivo('facturas.csv', FACTURAS), 'punto')
        expect(clientes.ok && servicios.ok && facturas.ok).toBe(true)
        if (!clientes.ok || !servicios.ok || !facturas.ok) {
            return
        }
        const corrida = await im.correr({
            origen: 'csv',
            en_seco: true,
            sistema: 'gestion_pro',
            sistema_nombre: 'Gestión Pro',
            archivos: { ...subidos, clientes: clientes.data.id, servicios: servicios.data.id, facturas: facturas.data.id },
            decimal: { general: 'punto', archivos: { 'facturas.csv': 'coma' } },
        }, nuevaClaveIdempotencia())
        expect(corrida.ok).toBe(true)
        let fin: CorridaImportacion | null = null
        for (let i = 0; i < 20 && corrida.ok; i++) {
            const c = await im.corrida(corrida.data.id)
            fin = c.ok ? c.data : null
            if (fin && !enCurso(fin)) {
                break
            }
        }
        expect(fin).toMatchObject({ estado: 'terminada', origen: 'csv', sistema: 'gestion_pro', sistema_nombre: 'Gestión Pro', decimal: { general: 'punto', archivos: { 'facturas.csv': 'coma' } } })
        expect(fin?.resultado?.por_archivo.map(f => f.archivo)).toEqual(['routers.csv', 'planes.csv', 'clientes.csv', 'servicios.csv', 'facturas.csv'])
        expect(fin?.resultado?.por_archivo.find(f => f.entidad === 'clientes')).toMatchObject({ leidas: 3, entran: 2, con_problemas: 1, con_avisos: 1 })
        expect(fin?.resultado?.problemas_formato.some(p => p.archivo === 'facturas.csv' && p.valor === '150.00' && p.omitida)).toBe(true)
        expect(fin?.resultado?.resumen.servicios).toMatchObject({ origen: 2, creados: 2 })

        const sistemas = await im.sistemas()
        expect(sistemas.ok && sistemas.data.data.find(s => s.sistema === 'gestion_pro')).toMatchObject({ nombre: 'Gestión Pro', importado: true, ultima_vista_previa: { corrida_id: fin?.id } })
    })

    it('plantillas: un .zip', async () => {
        const r = await useImportacion().plantillas()
        expect(r.ok && r.data.type).toBe('application/zip')
        expect(bd.importacion.archivos).toHaveLength(0)
    })
})
