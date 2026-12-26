import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { meAdmin, meCajero } from '~~/fixtures/auth/sesiones'

/**
 * Catálogo único de Ajustes (plan del menú y Ajustes, lote 1; respuestas del PM del 26 nov 2026):
 * ocho grupos, cada pantalla una sola vez con el permiso de su página, la lista del índice igual a
 * la unión del catálogo, grupos vacíos fuera y un buscador que ignora tildes y busca por lo de dentro.
 */
const WEB = resolve(__dirname, '../..')
const PAGINAS = join(WEB, 'app/pages')

function permisoDePagina(archivo: string): string | string[] | undefined {
    const texto = readFileSync(archivo, 'utf8')
    const meta = texto.match(/definePageMeta\(\{[^}]*permiso: ('[^']+'|\[[^\]]*\])/)?.[1]
    if (!meta) {
        return undefined
    }
    const lista = [...meta.matchAll(/'([^']+)'/g)].map(m => m[1] ?? '')
    return meta.startsWith('[') ? lista : lista[0]
}

function ruta(archivo: string): string {
    return '/' + relative(PAGINAS, archivo).replace(/\.vue$/, '').replace(/(^|\/)index$/, '').replace(/\[(\w+)\]/g, '1')
}

const PAGINAS_AJUSTES = SECCIONES_CONFIGURACION.flatMap(seccion => seccion.paginas)

describe('Ajustes · catálogo único', () => {
    afterEach(() => {
        useUsuarioActual().value = null
    })

    it('ocho grupos con los nombres aprobados y 29 pantallas (Cajas y efectivo, B11; Empresas, PlanEmpresaConfig; Avisos junta dos y Ajustes agrupados reúne 5 en 3, 13 dic; Cuentas de ingreso, 16 dic; Zonas y Directorio de clientes, 26 dic), cada una una sola vez', () => {
        expect(SECCIONES_CONFIGURACION.map(seccion => seccion.etiqueta)).toEqual(['Empresa y fiscal', 'Facturación y cobro', 'Clientes y portal', 'Red y equipos', 'Comunicación e integraciones', 'Usuarios y seguridad', 'Apariencia y reportes', 'Sistema'])
        expect(PAGINAS_AJUSTES).toHaveLength(31)
        expect(new Set(PAGINAS_AJUSTES.map(p => p.id)).size).toBe(31)
        expect(new Set(PAGINAS_AJUSTES.map(p => p.ruta)).size).toBe(31)
        expect(PAGINAS_AJUSTES.map(p => p.etiqueta)).toEqual(expect.arrayContaining(['Empresas', 'Datos de la empresa', 'Régimen e impuestos', 'Conceptos y adicionales', 'Corte, caídas y retiro', 'Avisos', 'Registro de fallos']))
        // «Canales de aviso» y «Plantillas de avisos» ya no son entradas: sus rutas llevan a Avisos (PM, 13 dic 2026).
        expect(PAGINAS_AJUSTES.map(p => p.etiqueta)).not.toContain('Canales de aviso')
        expect(PAGINAS_AJUSTES.map(p => p.etiqueta)).not.toContain('Plantillas de avisos')
        for (const vieja of ['/configuracion/notificaciones', '/notificaciones', '/configuracion/plantillas-whatsapp']) {
            expect([vieja, ubicacionConfiguracion(vieja)?.pagina.ruta]).toEqual([vieja, '/configuracion/avisos'])
        }
    })

    it('cada página de /configuracion y las 7 de fuera están en el catálogo con el permiso de su página', () => {
        const archivos = (readdirSync(join(PAGINAS, 'configuracion'), { recursive: true }) as string[])
            .filter(nombre => nombre.endsWith('.vue'))
            .map(nombre => join(PAGINAS, 'configuracion', nombre))
        const fuera = ['plantillas/index.vue', 'campos-personalizados.vue', 'notificaciones/index.vue', 'usuarios/index.vue', 'usuarios/roles.vue', 'usuarios/tokens.vue', 'sistema/tareas.vue', 'sistema/salud.vue', 'sistema/registro.vue', 'sistema/almacenamiento.vue']
        for (const archivo of [...archivos, ...fuera.map(nombre => join(PAGINAS, nombre))]) {
            const destino = ruta(archivo)
            if (destino === RUTA_AJUSTES) {
                continue
            }
            const lugar = ubicacionConfiguracion(destino)
            expect(lugar, destino).not.toBeNull()
            if (lugar?.pagina.ruta === destino && lugar.pagina.permiso === null) {
                // Sin permiso propio: la página exige el rol admin en su middleware.
                expect([destino, readFileSync(archivo, 'utf8').includes('roles?.includes(\'admin\')')]).toEqual([destino, true])
            }
            else if (lugar?.pagina.ruta === destino) {
                expect([destino, permisoDePagina(archivo)]).toEqual([destino, lugar.pagina.permiso])
            }
        }
        // Cada pantalla del catálogo existe.
        for (const pagina of PAGINAS_AJUSTES) {
            const candidatos = [join(PAGINAS, `${pagina.ruta}.vue`), join(PAGINAS, pagina.ruta, 'index.vue')]
            expect(candidatos.some(existsSync), pagina.ruta).toBe(true)
        }
    })

    it('la lista de permisos del índice y del menú es la unión del catálogo (corrige ajustes_cobro y reportes; SmartOLT y ACS con sus permisos)', () => {
        const indice = permisoDePagina(join(PAGINAS, 'configuracion/index.vue'))
        expect(indice).toEqual([...PERMISOS_AJUSTES])
        expect(PERMISOS_AJUSTES).toEqual(expect.arrayContaining(['ajustes_cobro.ver', 'reportes.ver', 'smartolt.ver', 'acs.ver']))
        expect(obtenerSeccion('configuracion').permiso).toEqual(PERMISOS_AJUSTES)
        // Con solo uno de los que faltaban se entra a Ajustes.
        useUsuarioActual().value = { ...meCajero, permisos: ['reportes.ver'] }
        expect(usePermisos().puedeAbrir(RUTA_AJUSTES)).toBe(true)
        expect(usePaginasConfiguracion().grupos.value.map(g => g.id)).toEqual(['config-apariencia'])
    })

    it('el grupo «Ajustes» del buscador Ctrl K sale del catálogo, sin «Iris» suelto y con Reglas de cobro y Respaldos e importación', () => {
        const ajustes = GRUPOS_PANEL.find(grupo => grupo.id === 'configuracion')
        expect(ajustes?.subgrupos?.map(subgrupo => subgrupo.id)).toEqual(SECCIONES_CONFIGURACION.map(seccion => seccion.id))
        const ids = seccionesDeGrupo(ajustes!).map(seccion => seccion.id)
        expect(ids).toContain('reglas-cobro')
        expect(ids).toContain('respaldos')
        expect(ids).not.toContain('importar')
        expect(ids).not.toContain('integracion-iris')
        // Ctrl K ofrece cada pestaña aparte, con su ruta y sus palabras.
        const bancos = seccionesDeGrupo(ajustes!).find(seccion => seccion.id === 'bancos')
        expect(bancos?.pestanas?.map(p => [p.etiqueta, p.ruta])).toEqual([['Cuentas propias', '/configuracion/bancos?pestana=cuentas'], ['Bancos de origen', '/configuracion/bancos?pestana=origen']])
        expect(obtenerSeccion('respaldos').pestanas?.find(p => p.etiqueta === 'Importar')).toMatchObject({ soloRol: 'admin', permiso: SIN_PERMISO })
    })

    it('cada usuario ve solo lo que puede abrir; un grupo sin nada permitido no aparece', () => {
        useUsuarioActual().value = meAdmin
        expect(usePaginasConfiguracion().grupos.value).toHaveLength(8)
        // El ejemplo del tablero (AjustesEscritorio, rol contabilidad): 3 grupos de 8.
        useUsuarioActual().value = { ...meAdmin, roles: ['contabilidad'], permisos: ['fiscal.ver', 'fel.ver', 'cuentas_bancarias.ver', 'bancos.ver', 'ajustes_cobro.ver', 'reportes.ver'] }
        const { grupos, buscar, hayAjustes } = usePaginasConfiguracion()
        expect(grupos.value.map(g => g.etiqueta)).toEqual(['Empresa y fiscal', 'Facturación y cobro', 'Apariencia y reportes'])
        expect(grupos.value.every(g => g.paginas.length > 0)).toBe(true)
        expect(grupos.value.flatMap(g => g.paginas.map(p => p.id))).not.toContain('importar')
        // El buscador tampoco encuentra lo no permitido.
        expect(buscar('logo').map(r => r.pagina.id)).toEqual([])
        expect(hayAjustes.value).toBe(true)
        useUsuarioActual().value = { ...meAdmin, roles: ['lectura'], permisos: ['clientes.ver'] }
        expect(usePaginasConfiguracion().hayAjustes.value).toBe(false)
    })

    it('el buscador ignora tildes y mayúsculas y busca por lo que hay dentro', () => {
        const todos = SECCIONES_CONFIGURACION
        const ids = (texto: string) => buscarAjustes(todos, texto).map(r => r.pagina.id)
        // Avisos primero (tablero AjustesEscritorio: «Enter» lo abre); junta las palabras de las dos entradas viejas.
        expect(ids('correo')).toEqual(['notificaciones', 'empresas', 'empresa'])
        expect(ids('plantillas de WhatsApp')).toEqual(['notificaciones'])
        expect(ids('recordatorios')).toEqual(['notificaciones'])
        expect(ids('envios')).toContain('notificaciones')
        expect(ids('mora')).toEqual(['plantillas'])
        expect(ids('LOGO').sort()).toEqual(['apariencia', 'empresas'])
        expect(ids('nit')).toContain('empresas')
        expect(ids('radius')).toContain('salud')
        expect(ids('regimen')).toEqual(['fiscal'])
        expect(ids('')).toEqual([])
        expect(ids('zzz')).toEqual([])
        // Lo que coincide por nombre va primero; por una palabra, se muestra esa palabra.
        const fel = buscarAjustes(todos, 'factura')
        expect(fel[0]?.campo).toBe('etiqueta')
        const correo = buscarAjustes(todos, 'correo').find(r => r.pagina.id === 'empresa')
        expect(correo).toMatchObject({ campo: 'palabras', fragmento: 'correo de atención' })
        expect(resaltar('correo de atención', 'CORREO')).toEqual([{ texto: 'correo', marca: true }, { texto: ' de atención', marca: false }])
        expect(resaltar('Régimen', 'regi')).toEqual([{ texto: 'Régi', marca: true }, { texto: 'men', marca: false }])
    })

    it('Ajustes agrupados: las entradas con pestañas (tres «Todo junto» y Directorio de clientes) y los id viejos apuntando a ellas', () => {
        const entradas = PAGINAS_AJUSTES.filter(p => p.pestanas)
        expect(entradas.map(p => [p.id, p.etiqueta, p.ruta, p.destacada])).toEqual([
            ['bancos', 'Bancos', '/configuracion/bancos', 'Todo junto'],
            ['portal-cliente', 'Portal del cliente', '/configuracion/portal-cliente', 'Todo junto'],
            ['directorio-ajustes', 'Directorio de clientes', '/configuracion/directorio', 'Nuevo'],
            ['respaldos', 'Respaldos e importación', '/configuracion/respaldos', 'Todo junto'],
        ])
        expect(entradas.map(p => p.frase)).toEqual(['Cuentas propias · Bancos de origen', 'Contraseña · Nodos en otros servidores', 'Servidores · Quién puede buscar · Este servidor comparte', 'Respaldos · Importar · Exportar'])
        // Bancos ya no es una sección de cada empresa: sale en la lista también para quien entra por Empresas.
        expect(PAGINAS_AJUSTES.find(p => p.id === 'bancos')?.enEmpresa).toBeUndefined()
        expect(ubicacionConfiguracion('/configuracion/respaldos')?.seccion.id).toBe('config-sistema')
        expect(ubicacionConfiguracion('/configuracion/respaldos/importar')?.pagina.id).toBe('respaldos')
        expect(SECCIONES_CONFIGURACION.find(s => s.id === 'config-comunicacion')?.paginas.map(p => p.id)).not.toContain('importar')
        for (const [viejo, nuevo] of [['cuentas-bancarias', 'bancos'], ['bancos-origen', 'bancos'], ['portal-contrasena', 'portal-cliente'], ['nodos-portal', 'portal-cliente'], ['importar', 'respaldos'], ['plantillas', 'plantillas']] as const) {
            expect(idVigenteAjuste(viejo), viejo).toBe(nuevo)
            expect(obtenerSeccion(viejo).id).toBe(nuevo)
        }
        expect(rutaPestana({ ruta: '/configuracion/bancos' }, { id: 'origen' })).toBe('/configuracion/bancos?pestana=origen')
    })

    it('una pestaña sin permiso no aparece; con una sola, queda sin barra', () => {
        useUsuarioActual().value = { ...meCajero, roles: ['soporte'], permisos: ['nodos_portal.administrar'] }
        const solo = usePaginasConfiguracion()
        expect(solo.pestanasDe('portal-cliente').map(p => p.id)).toEqual(['nodos'])
        expect(solo.grupos.value.flatMap(g => g.paginas).find(p => p.id === 'portal-cliente')?.pestanas?.map(p => p.id)).toEqual(['nodos'])
        expect(solo.buscar('contraseña del portal').map(r => r.pagina.id)).toEqual([])
        useUsuarioActual().value = meAdmin
        expect(usePaginasConfiguracion().pestanasDe('portal-cliente').map(p => p.id)).toEqual(['contrasena', 'nodos'])
        expect(usePaginasConfiguracion().pestanasDe('respaldos').map(p => p.id)).toEqual(['respaldos', 'importar', 'exportar'])
        // Importar es del rol admin: un usuario con respaldos.ver sin el rol no la ve. Exportar va por
        // `exportar.datos` (solo admin en el catálogo): sin ese permiso tampoco aparece.
        useUsuarioActual().value = { ...meAdmin, roles: ['soporte'] }
        expect(usePaginasConfiguracion().pestanasDe('respaldos').map(p => p.id)).toEqual(['respaldos', 'exportar'])
        useUsuarioActual().value = { ...meAdmin, roles: ['soporte'], permisos: meAdmin.permisos.filter(p => p !== 'exportar.datos') }
        expect(usePaginasConfiguracion().pestanasDe('respaldos').map(p => p.id)).toEqual(['respaldos'])
    })

    it('el buscador encuentra las palabras de antes y lleva a la pestaña exacta', () => {
        const todos = SECCIONES_CONFIGURACION
        const origen = buscarAjustes(todos, 'origen')
        expect(origen.map(r => [r.pagina.id, r.pestana?.id, r.ruta])).toEqual([['bancos', 'origen', '/configuracion/bancos?pestana=origen']])
        expect(origen[0]).toMatchObject({ campo: 'pestana', fragmento: 'Bancos de origen' })
        const contrasena = buscarAjustes(todos, 'contraseña')
        expect(contrasena.map(r => [r.pagina.id, r.ruta])).toEqual([['portal-cliente', '/configuracion/portal-cliente?pestana=contrasena'], ['usuarios', '/usuarios']])
        expect(buscarAjustes(todos, 'importar').map(r => [r.pagina.id, r.ruta])).toEqual([['respaldos', '/configuracion/respaldos?pestana=importar']])
        expect(buscarAjustes(todos, 'nodos')[0]?.ruta).toBe('/configuracion/portal-cliente?pestana=nodos')
        expect(buscarAjustes(todos, 'backup')[0]?.ruta).toBe('/configuracion/respaldos?pestana=respaldos')
        // Por el nombre de la entrada se abre la entrada (su primera pestaña).
        expect(buscarAjustes(todos, 'bancos')[0]).toMatchObject({ campo: 'etiqueta', pestana: null, ruta: '/configuracion/bancos' })
    })
})
