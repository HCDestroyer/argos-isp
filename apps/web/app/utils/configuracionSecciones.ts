/**
 * Catálogo único de Ajustes (tableros AjustesEscritorio y AjustesMovil; respuestas del PM del 26 nov
 * 2026): ocho grupos por tarea y cada pantalla una sola vez. De aquí salen la página de tarjetas
 * (`/configuracion`), la lista de la izquierda dentro de cada ajuste (`AjustesNavegacion`), el
 * buscador, las migas y el grupo «Ajustes» del buscador Ctrl K (`navegacion.ts`).
 *
 * Las rutas siguen siendo `/configuracion/…` (y las de siempre fuera de ella) para no romper enlaces
 * ni la ayuda. Los permisos son los de cada página (`definePageMeta`), con los nombres de
 * `apps/api/app/core/permisos.ts`; los `id` son los de las secciones del menú de antes, para no
 * romper los accesos rápidos guardados.
 */
export interface PaginaConfiguracion {
    id: string
    etiqueta: string
    /** Frase de la pantalla: debajo del título y en el tooltip del buscador Ctrl K. */
    descripcion: string
    icono: string
    ruta: string
    /** Uno, o una lista de la que basta uno. `null`: solo el rol `admin` (pantallas sin permiso propio todavía). */
    permiso: string | readonly string[] | null
    /** Palabras de lo que hay dentro, para el buscador («correo», «NIT», «mora»…), separadas por comas. */
    palabras: string
    /** Rutas que cuentan como esta pantalla (subpáginas, como la edición de una plantilla). */
    tambien?: RegExp
    /**
     * Sección de cada empresa (tablero PlanEmpresaConfig, PM 30 nov 2026): se entra desde «Empresas»
     * y no se repite en la lista de Ajustes de quien puede abrir «Empresas»; el buscador la sigue
     * encontrando.
     */
    enEmpresa?: boolean
    /** Etiqueta corta junto al nombre en la lista («Todo junto»). */
    destacada?: string
    /** Frase corta de la tarjeta en la página de Ajustes (sin ella, la `descripcion`). */
    frase?: string
    /**
     * Pestañas de una entrada que reúne varias pantallas (Ajustes agrupados, PM 13 dic 2026): cada una
     * con su permiso (una pestaña sin permiso no aparece) y sus palabras, para que el buscador lleve a
     * la pestaña exacta (`?pestana=<id>`).
     */
    pestanas?: readonly PestanaAjuste[]
    /** `id` de las entradas que esta reemplazó: los accesos rápidos guardados con ellos siguen abriendo aquí. */
    idsAnteriores?: readonly string[]
}

/** Pestaña de una entrada de Ajustes (`?pestana=<id>`). */
export interface PestanaAjuste {
    id: string
    etiqueta: string
    /** Como el de la entrada: uno, una lista de la que basta uno, o `null` (solo el rol `admin`). */
    permiso: string | readonly string[] | null
    palabras: string
}

export interface SeccionConfiguracion {
    id: string
    etiqueta: string
    /** Frase corta del grupo (encabezado de su tarjeta en la página de Ajustes). */
    resumen: string
    icono: string
    paginas: PaginaConfiguracion[]
}

/** Ruta de la página de Ajustes (tarjetas por grupo). */
export const RUTA_AJUSTES = '/configuracion'
/** La empresa en un solo lugar (tablero PlanEmpresaConfig): sus 8 secciones y su avance. */
export const RUTA_EMPRESA_CONFIG = '/configuracion/empresas/resumen'
/** Entradas con pestañas (Ajustes agrupados, PM 13 dic 2026). */
export const RUTA_BANCOS = '/configuracion/bancos'
export const RUTA_PORTAL_CLIENTE = '/configuracion/portal-cliente'
export const RUTA_RESPALDOS = '/configuracion/respaldos'
/** Directorio de clientes entre varios Argos (PM, 26 dic 2026): una entrada con tres pestañas. */
export const RUTA_DIRECTORIO_AJUSTES = '/configuracion/directorio'
/** Zonas con su municipio (pantalla nueva, PM 26 dic 2026). */
export const RUTA_ZONAS = '/configuracion/zonas'
/** El asistente de 5 pasos de «Importar desde otro sistema», dentro de Respaldos e importación. */
export const RUTA_ASISTENTE_IMPORTAR = '/configuracion/respaldos/importar'

export const SECCIONES_CONFIGURACION: SeccionConfiguracion[] = [
    {
        id: 'config-empresa',
        etiqueta: 'Empresa y fiscal',
        resumen: 'Quién factura y cómo',
        icono: 'i-lucide-building',
        paginas: [
            { id: 'empresa-config', etiqueta: 'Empresas', descripcion: 'Cada empresa con sus 8 secciones y lo que le falta para facturar', icono: 'i-lucide-building-2', ruta: RUTA_EMPRESA_CONFIG, permiso: 'empresas.ver', palabras: 'lista para facturar, avance, agente de retención, secciones, empresa nueva', destacada: 'Todo junto' },
            { id: 'empresas', etiqueta: 'Datos de la empresa', descripcion: 'Los datos legales con los que se factura y se declara', icono: 'i-lucide-building', ruta: '/configuracion/empresas', permiso: 'empresas.ver', palabras: 'NIT, logo, razón social, correo de facturación, empresa sugerida', enEmpresa: true },
            { id: 'fiscal', etiqueta: 'Régimen e impuestos', descripcion: 'País, régimen, establecimientos, frases e impuestos de cada empresa', icono: 'i-lucide-landmark', ruta: '/configuracion/fiscal', permiso: 'fiscal.ver', palabras: 'IVA, ISR, feriados, establecimientos, frases, parámetros, pequeño contribuyente', enEmpresa: true },
            { id: 'fel', etiqueta: 'Factura electrónica (FEL)', descripcion: 'Certificador, credenciales, contingencia y momento de certificar', icono: 'i-lucide-shield-check', ruta: '/configuracion/fel', permiso: 'fel.ver', palabras: 'certificador, contingencia, INFILE, credenciales', enEmpresa: true },
            { id: 'empresa', etiqueta: 'Contacto y pagos', descripcion: 'Contacto, horario e instrucciones de pago del aviso y el portal', icono: 'i-lucide-contact', ruta: '/configuracion/empresa', permiso: 'empresa.ver', palabras: 'teléfono, horario, correo de atención, cómo pagar', enEmpresa: true },
        ],
    },
    {
        id: 'config-cobro',
        etiqueta: 'Facturación y cobro',
        resumen: 'Cuándo se factura, cuándo se corta y cómo se cobra',
        icono: 'i-lucide-receipt',
        paginas: [
            { id: 'plantillas', etiqueta: 'Plantillas de facturación', descripcion: 'Ciclos de facturación, corte, mora y reglas de promesas', icono: 'i-lucide-receipt', ruta: '/plantillas', permiso: 'plantillas.ver', palabras: 'ciclo, corte, mora, promesas, día de pago' },
            { id: 'aviso-cobro', etiqueta: 'Plantillas de documentos', descripcion: 'Aviso de cobro, factura, recibo y nota de crédito en carta o POS 80 mm', icono: 'i-lucide-file-code-2', ruta: '/configuracion/aviso-cobro', permiso: 'documentos.ver', palabras: 'aviso, recibo, factura, nota de crédito, carta, 80 mm, impresión', tambien: /^\/configuracion\/plantillas-documentos(\/|$)/ },
            { id: 'plantillas-conceptos', etiqueta: 'Conceptos y adicionales', descripcion: 'Lo que se puede cobrar aparte de la mensualidad', icono: 'i-lucide-file-text', ruta: '/configuracion/plantillas-conceptos', permiso: ['facturas.ver', 'adicionales.ver'], palabras: 'cargo único, IP pública, adicionales, conceptos, no se factura, recibo' },
            { id: 'cuentas-ingreso', etiqueta: 'Cuentas de ingreso', descripcion: 'A qué cuenta del libro va lo que cobras: la de siempre y la de cada plan, concepto o adicional', icono: 'i-lucide-network', ruta: '/configuracion/cuentas-ingreso', permiso: 'libro.ver', palabras: 'cuenta contable, 4.1, ingresos, instalación, IPTV, cable, subcuenta, la de siempre, libro', destacada: 'Nuevo' },
            { id: 'ajustes-cajas', etiqueta: 'Cajas y efectivo', descripcion: 'Cuánto efectivo se queda en cada caja y cuánto tiempo puede tenerlo una persona', icono: 'i-lucide-wallet-cards', ruta: '/configuracion/cajas', permiso: 'cajas.ver', palabras: 'fondo de cambio, caja chica, custodia, plazo, tope, lo deposito yo', enEmpresa: true },
            { id: 'reglas-cobro', etiqueta: 'Reglas de cobro y libro', descripcion: 'Aprobación de asientos y tope de la pausa sin cobro', icono: 'i-lucide-sliders-vertical', ruta: '/configuracion/reglas-cobro', permiso: 'ajustes_cobro.ver', palabras: 'aprobar asientos, pausa sin cobro, libro' },
            // Ajustes agrupados (PM, 13 dic 2026): Cuentas bancarias + Bancos de origen. No es `enEmpresa`:
            // sale en la lista para todos; Empresas › «Cuentas bancarias» abre la pestaña con la empresa elegida.
            {
                id: 'bancos',
                etiqueta: 'Bancos',
                descripcion: 'Las cuentas donde te depositan y los bancos de donde viene el dinero',
                frase: 'Cuentas propias · Bancos de origen',
                icono: 'i-lucide-landmark',
                ruta: RUTA_BANCOS,
                permiso: 'cuentas_bancarias.ver',
                palabras: 'Cuentas bancarias, Bancos de origen, depósitos, transferencias, ACH, remesas, catálogo de bancos',
                destacada: 'Todo junto',
                pestanas: [
                    { id: 'cuentas', etiqueta: 'Cuentas propias', permiso: 'cuentas_bancarias.ver', palabras: 'Cuentas bancarias, cuentas propias, depósitos, transferencias, ACH, remesas' },
                    { id: 'origen', etiqueta: 'Bancos de origen', permiso: 'cuentas_bancarias.ver', palabras: 'Bancos de origen, catálogo de bancos' },
                ],
                idsAnteriores: ['cuentas-bancarias', 'bancos-origen'],
            },
            { id: 'proveedores-cobro', etiqueta: 'Proveedores de cobro', descripcion: 'Pasarelas, agentes y débitos con su cuenta puente y fecha de corte', icono: 'i-lucide-credit-card', ruta: '/configuracion/proveedores-cobro', permiso: 'bancos.ver', palabras: 'pasarelas, agentes, débitos, tarjeta' },
        ],
    },
    {
        id: 'config-clientes',
        etiqueta: 'Clientes y portal',
        resumen: 'Qué se pide de cada cliente y cómo entra a su portal',
        icono: 'i-lucide-users',
        paginas: [
            { id: 'campos-personalizados', etiqueta: 'Campos personalizados', descripcion: 'Datos extra de la ficha del cliente: tipo, obligatorio y orden', icono: 'i-lucide-text-cursor-input', ruta: '/campos-personalizados', permiso: 'campos_personalizados.editar', palabras: 'datos extra de la ficha' },
            // Directorio de clientes (PM, 26 dic 2026): pantalla nueva, con el municipio de cada zona.
            { id: 'zonas', etiqueta: 'Zonas', descripcion: 'Los sectores donde están tus clientes, con su municipio', icono: 'i-lucide-map', ruta: RUTA_ZONAS, permiso: 'zonas.ver', palabras: 'sectores, municipio, empresa sugerida, barrio, colonia', destacada: 'Nuevo' },
            // Ajustes agrupados (PM, 13 dic 2026): Contraseña del portal + Nodos del portal, cada pestaña con su permiso.
            {
                id: 'portal-cliente',
                etiqueta: 'Portal del cliente',
                descripcion: 'Con qué contraseña entran los clientes y los portales instalados en otros servidores',
                frase: 'Contraseña · Nodos en otros servidores',
                icono: 'i-lucide-monitor',
                ruta: RUTA_PORTAL_CLIENTE,
                permiso: ['empresa.ver', 'nodos_portal.administrar'],
                palabras: 'Contraseña del portal, Nodos del portal, clave de entrada del cliente, portal en otro servidor, token',
                destacada: 'Todo junto',
                pestanas: [
                    { id: 'contrasena', etiqueta: 'Contraseña del portal', permiso: 'empresa.ver', palabras: 'Contraseña del portal, clave de entrada del cliente' },
                    { id: 'nodos', etiqueta: 'Nodos del portal', permiso: 'nodos_portal.administrar', palabras: 'Nodos del portal, portal en otro servidor, token' },
                ],
                idsAnteriores: ['portal-contrasena', 'nodos-portal'],
            },
        ],
    },
    {
        id: 'config-red',
        etiqueta: 'Red y equipos',
        resumen: 'Qué ve el cliente cortado y cómo se manejan los equipos',
        icono: 'i-lucide-network',
        paginas: [
            { id: 'portal-corte', etiqueta: 'Corte, caídas y retiro', descripcion: 'A dónde van los suspendidos, caídas y fallas generales, retiro e historial de IP', icono: 'i-lucide-octagon-pause', ruta: '/configuracion/portal-corte', permiso: 'portal_corte.ver', palabras: 'página de corte, fallas, historial de IP, suspendidos, RADIUS' },
            { id: 'inventario', etiqueta: 'Inventario', descripcion: 'Firma al recibir traslados y la IA que lee facturas de compra', icono: 'i-lucide-package', ruta: '/configuracion/inventario', permiso: 'inventario.configurar', palabras: 'firma de traslados, lector de facturas' },
        ],
    },
    {
        id: 'config-comunicacion',
        etiqueta: 'Comunicación e integraciones',
        resumen: 'Avisos al cliente y sistemas conectados',
        icono: 'i-lucide-bell',
        paginas: [
            // Avisos (PM, 13 dic 2026): junta «Canales de aviso» y «Plantillas de avisos»; conserva el id de la primera.
            { id: 'notificaciones', etiqueta: 'Avisos', descripcion: 'Correo, Telegram y WhatsApp por Iris: canales, textos de cada aviso, recordatorios de pago y registro de envíos', icono: 'i-lucide-bell', ruta: '/configuracion/avisos', permiso: ['notificaciones.ver', 'notificaciones.ver_plantillas_iris'], palabras: 'correo, SMTP, Telegram, WhatsApp, plantillas, plantillas de WhatsApp, textos del correo, recordatorios, envíos, alertas, contabilidad', destacada: 'Nuevo', tambien: /^\/(configuracion\/(notificaciones|plantillas-whatsapp)|notificaciones)\/?$/ },
            { id: 'integraciones', etiqueta: 'Integraciones', descripcion: 'Iris, Horus Flow, SmartOLT (sus instancias y OLT) y el ACS de cada empresa: conexión y credenciales', icono: 'i-lucide-blocks', ruta: '/configuracion/integraciones', permiso: ['horus.ver', 'iris.ver', 'smartolt.ver', 'acs.ver', 'nodo.ver'], palabras: 'Iris, Horus, SmartOLT, OLT, ONU, GenieACS, ACS, Wi-Fi, Nodo, IPTV, TV, cable, CATV', tambien: /^\/configuracion\/integraciones\// },
            // Directorio de clientes (PM, 26 dic 2026): una entrada con tres pestañas, cada una con su permiso,
            // como «Portal del cliente»; la entrada aparece con cualquiera de los tres.
            {
                id: 'directorio-ajustes',
                etiqueta: 'Directorio de clientes',
                descripcion: 'Busca a un cliente en todos tus servidores Argos a la vez, sin copiar datos entre ellos',
                frase: 'Servidores · Quién puede buscar · Este servidor comparte',
                icono: 'i-lucide-globe',
                ruta: RUTA_DIRECTORIO_AJUSTES,
                permiso: ['directorio.conexiones', 'directorio.alcance', 'directorio.exponer'],
                palabras: 'Servidores, Quién puede buscar, Este servidor comparte, otros Argos, enlace de conexión, código de conexión, alcance, nivel, revocar',
                destacada: 'Nuevo',
                pestanas: [
                    { id: 'servidores', etiqueta: 'Servidores', permiso: 'directorio.conexiones', palabras: 'Servidores, conectar un servidor, enlace de conexión, probar, dar de baja, encender el directorio, topes' },
                    { id: 'alcances', etiqueta: 'Quién puede buscar', permiso: 'directorio.alcance', palabras: 'Quién puede buscar, alcance, nivel, por rol, por persona, excluir este servidor' },
                    { id: 'compartir', etiqueta: 'Este servidor comparte', permiso: 'directorio.exponer', palabras: 'Este servidor comparte, código de conexión, generar código, revocar, exponer' },
                ],
            },
        ],
    },
    {
        id: 'config-usuarios',
        etiqueta: 'Usuarios y seguridad',
        resumen: 'Quién entra y qué puede hacer',
        icono: 'i-lucide-shield',
        paginas: [
            { id: 'usuarios', etiqueta: 'Usuarios', descripcion: 'Usuarios del panel: alta, roles con su alcance, desactivar y empresas', icono: 'i-lucide-user', ruta: '/usuarios', permiso: 'usuarios.ver', palabras: 'alta, desactivar, empresas, contraseña' },
            { id: 'roles', etiqueta: 'Roles y permisos', descripcion: 'Roles con sus permisos y el catálogo de permisos', icono: 'i-lucide-shield', ruta: '/usuarios/roles', permiso: 'roles.ver', palabras: 'qué puede hacer cada rol, ACL' },
            { id: 'tokens', etiqueta: 'Tokens de API', descripcion: 'Tokens para integraciones y agentes de IA: crear y revocar', icono: 'i-lucide-key-round', ruta: '/usuarios/tokens', permiso: 'tokens.ver', palabras: 'integraciones, agentes de IA' },
        ],
    },
    {
        id: 'config-apariencia',
        etiqueta: 'Apariencia y reportes',
        resumen: 'Cómo se ve Argos y cómo cuentan sus reportes',
        icono: 'i-lucide-palette',
        paginas: [
            { id: 'apariencia', etiqueta: 'Apariencia', descripcion: 'Color del panel y del portal, marca, logo e inicio de sesión', icono: 'i-lucide-palette', ruta: '/configuracion/apariencia', permiso: 'apariencia.ver', palabras: 'color, logo, inicio de sesión, modo oscuro' },
            { id: 'config-reportes', etiqueta: 'Ajustes de reportes', descripcion: 'Cuándo un servicio cuenta como baja en los reportes', icono: 'i-lucide-chart-pie', ruta: '/configuracion/reportes', permiso: 'reportes.ver', palabras: 'cuándo cuenta una baja' },
        ],
    },
    {
        id: 'config-sistema',
        etiqueta: 'Sistema',
        resumen: 'Cómo está el servidor y sus copias',
        icono: 'i-lucide-activity',
        paginas: [
            { id: 'salud', etiqueta: 'Salud del sistema', descripcion: 'Estado del servidor, la base, Redis, colas, RADIUS y respaldos', icono: 'i-lucide-heart-pulse', ruta: '/sistema/salud', permiso: 'sistema.ver_salud', palabras: 'servidor, colas, RADIUS' },
            // Ajustes agrupados (PM, 13 dic 2026): respaldos desde el panel, Importar (sale de Comunicación e
            // integraciones; decisión 24: solo el rol admin) y Exportar (la exportación portable de A6, `exportar.datos`).
            {
                id: 'respaldos',
                etiqueta: 'Respaldos e importación',
                descripcion: 'Copias de la base para no perder nada, y traer datos de otro sistema',
                frase: 'Respaldos · Importar · Exportar',
                icono: 'i-lucide-archive',
                ruta: RUTA_RESPALDOS,
                permiso: 'respaldos.ver',
                palabras: 'Importar desde otro sistema, migrar, traer clientes, excel, csv, plantillas, Mikrowisp, SmartISP, WispHub, respaldo, backup, copia de seguridad, descargar, exportar',
                tambien: /^\/configuracion\/respaldos\//,
                destacada: 'Todo junto',
                pestanas: [
                    { id: 'respaldos', etiqueta: 'Respaldos', permiso: 'respaldos.ver', palabras: 'respaldo, backup, copia de seguridad, descargar' },
                    { id: 'importar', etiqueta: 'Importar', permiso: null, palabras: 'Importar desde otro sistema, migrar, traer clientes, excel, csv, plantillas, Mikrowisp, SmartISP, WispHub' },
                    { id: 'exportar', etiqueta: 'Exportar', permiso: 'exportar.datos', palabras: 'exportar, llevarme mis datos, csv, excel, mudar de sistema' },
                ],
                idsAnteriores: ['importar'],
            },
            { id: 'registro', etiqueta: 'Registro de fallos', descripcion: 'Errores y avisos recientes de la API, la red, RADIUS, CoA y colas', icono: 'i-lucide-scroll-text', ruta: '/sistema/registro', permiso: 'sistema.ver_registro', palabras: 'errores y avisos' },
            { id: 'almacenamiento', etiqueta: 'Almacenamiento', descripcion: 'Qué ocupa espacio: disco, archivos, base de datos y Redis', icono: 'i-lucide-hard-drive', ruta: '/sistema/almacenamiento', permiso: 'sistema.ver_almacenamiento', palabras: 'disco, base, archivos' },
            { id: 'tareas', etiqueta: 'Tareas programadas', descripcion: 'Cuándo corrieron y cuándo corren las tareas automáticas', icono: 'i-lucide-calendar-clock', ruta: '/sistema/tareas', permiso: 'sistema.ver_crons', palabras: 'crons, cuándo corrieron' },
        ],
    },
]

/**
 * Permisos con los que se entra a Ajustes: la unión del catálogo, en su orden (basta uno). Es la
 * lista del `definePageMeta` de `/configuracion` y la del enlace «Ajustes» del menú; una prueba
 * (`ajustesCatalogo.test.ts`) vigila que sigan iguales.
 */
export const PERMISOS_AJUSTES: readonly string[] = [...new Set(SECCIONES_CONFIGURACION
    .flatMap(seccion => seccion.paginas)
    .flatMap(pagina => (pagina.permiso === null ? [] : typeof pagina.permiso === 'string' ? [pagina.permiso] : [...pagina.permiso])))]

/** El grupo y la pantalla de una ruta (`null` fuera de Ajustes). */
export function ubicacionConfiguracion(ruta: string): { seccion: SeccionConfiguracion, pagina: PaginaConfiguracion } | null {
    for (const seccion of SECCIONES_CONFIGURACION) {
        const pagina = seccion.paginas.find(p => p.ruta === ruta) ?? seccion.paginas.find(p => p.tambien?.test(ruta))
        if (pagina) {
            return { seccion, pagina }
        }
    }
    return null
}

/**
 * La lista de Ajustes (página y columna izquierda): sin las secciones de cada empresa cuando se
 * puede abrir «Empresas», que las reúne (tablero PlanEmpresaConfig).
 */
export function gruposAjustesNavegacion(grupos: SeccionConfiguracion[]): SeccionConfiguracion[] {
    const conEmpresas = grupos.some(grupo => grupo.paginas.some(p => p.ruta === RUTA_EMPRESA_CONFIG))
    if (!conEmpresas) {
        return grupos
    }
    return grupos
        .map(seccion => ({ ...seccion, paginas: seccion.paginas.filter(p => !p.enEmpresa) }))
        .filter(seccion => seccion.paginas.length > 0)
}

/** Lo que decide si se ve una pantalla o una pestaña: su `permiso` (`null` = solo el rol `admin`). */
export type PuedeAjuste = (destino: { permiso: string | readonly string[] | null }) => boolean

/**
 * Grupos con sus pantallas permitidas; un grupo sin ninguna no aparece. Las pestañas sin permiso
 * se quitan de su entrada (una pestaña sin permiso no aparece, ni en la pantalla ni en el buscador).
 */
export function gruposAjustesVisibles(puedePagina: PuedeAjuste): SeccionConfiguracion[] {
    return SECCIONES_CONFIGURACION
        .map(seccion => ({
            ...seccion,
            paginas: seccion.paginas
                .filter(puedePagina)
                .map(pagina => (pagina.pestanas ? sinPestanasProhibidas(pagina, puedePagina) : pagina)),
        }))
        .filter(seccion => seccion.paginas.length > 0)
}

/**
 * La entrada sin las pestañas que el usuario no puede ver, ni sus palabras: «contraseña del portal»
 * no lleva a Portal del cliente a quien solo ve los nodos.
 */
function sinPestanasProhibidas(pagina: PaginaConfiguracion, puede: PuedeAjuste): PaginaConfiguracion {
    const prohibidas = (pagina.pestanas ?? []).filter(p => !puede(p))
    if (!prohibidas.length) {
        return pagina
    }
    const ajenas = new Set(prohibidas.flatMap(p => [p.etiqueta, ...p.palabras.split(',')]).map(t => normalizarBusqueda(t.trim())))
    const propias = new Set((pagina.pestanas ?? []).filter(puede).flatMap(p => [p.etiqueta, ...p.palabras.split(',')]).map(t => normalizarBusqueda(t.trim())))
    return {
        ...pagina,
        palabras: pagina.palabras.split(',').map(t => t.trim()).filter(t => !ajenas.has(normalizarBusqueda(t)) || propias.has(normalizarBusqueda(t))).join(', '),
        pestanas: (pagina.pestanas ?? []).filter(puede),
    }
}

/** La ruta de una pestaña: la de su entrada con `?pestana=<id>`. */
export function rutaPestana(pagina: Pick<PaginaConfiguracion, 'ruta'>, pestana: Pick<PestanaAjuste, 'id'> | null): string {
    return pestana ? `${pagina.ruta}?pestana=${encodeURIComponent(pestana.id)}` : pagina.ruta
}

/**
 * El `id` vigente de una entrada de Ajustes: el de siempre, o el de la entrada que reemplazó a otra
 * (`cuentas-bancarias` → `bancos`). Los accesos rápidos guardados con un `id` viejo no se rompen.
 */
export function idVigenteAjuste(id: string): string {
    for (const seccion of SECCIONES_CONFIGURACION) {
        const pagina = seccion.paginas.find(p => p.idsAnteriores?.includes(id))
        if (pagina) {
            return pagina.id
        }
    }
    return id
}

/** Dónde coincidió la búsqueda: el nombre, la descripción, una de las palabras, el grupo o una pestaña. */
export type CampoAjuste = 'etiqueta' | 'descripcion' | 'palabras' | 'grupo' | 'pestana'

export interface ResultadoAjuste {
    seccion: SeccionConfiguracion
    pagina: PaginaConfiguracion
    campo: CampoAjuste
    /** Lo que coincidió, para mostrarlo debajo del nombre (una de las palabras, o `null`). */
    fragmento: string | null
    /** La pestaña a la que lleva («Bancos › pestaña Bancos de origen»), o `null`. */
    pestana: PestanaAjuste | null
    /** A dónde lleva: la entrada, o su pestaña (`?pestana=`). */
    ruta: string
}

/** Si `termino` (ya normalizado) aparece en `texto` al inicio de una palabra: «logo» no encuentra «catálogo». */
function contiene(texto: string, termino: string): boolean {
    return inicioDePalabra(normalizarBusqueda(texto), termino) >= 0
}

function inicioDePalabra(base: string, termino: string): number {
    let desde = base.indexOf(termino)
    while (desde > 0 && /[\p{L}\p{N}]/u.test(base.charAt(desde - 1))) {
        desde = base.indexOf(termino, desde + 1)
    }
    return desde
}

function palabraQueCoincide(palabras: string, termino: string): string | null {
    return palabras.split(',').map(p => p.trim()).find(p => contiene(p, termino)) ?? null
}

/** La pestaña que coincide: por su nombre o por sus palabras (con la palabra que coincidió). */
function pestanaQueCoincide(pagina: PaginaConfiguracion, termino: string): { pestana: PestanaAjuste, fragmento: string } | null {
    for (const pestana of pagina.pestanas ?? []) {
        if (contiene(pestana.etiqueta, termino)) {
            return { pestana, fragmento: pestana.etiqueta }
        }
        const palabra = palabraQueCoincide(pestana.palabras, termino)
        if (palabra) {
            return { pestana, fragmento: palabra }
        }
    }
    return null
}

/**
 * Busca en las pantallas permitidas, sin tildes ni mayúsculas y por inicio de palabra: nombre,
 * descripción, palabras de lo que hay dentro, pestañas y grupo. Primero lo que coincide por nombre;
 * después, lo que tiene justo esa palabra y el resto, en el orden del catálogo. Si la palabra es de
 * una pestaña («origen», «contraseña», «importar»), el resultado lleva a esa pestaña.
 */
export function buscarAjustes(grupos: SeccionConfiguracion[], texto: string): ResultadoAjuste[] {
    const termino = normalizarBusqueda(texto.trim())
    if (!termino) {
        return []
    }
    const resultados: ResultadoAjuste[] = []
    for (const seccion of grupos) {
        for (const pagina of seccion.paginas) {
            const enPestana = pestanaQueCoincide(pagina, termino)
            const palabra = palabraQueCoincide(pagina.palabras, termino)
            const campo: CampoAjuste | null = contiene(pagina.etiqueta, termino)
                ? 'etiqueta'
                : enPestana
                    ? 'pestana'
                    : palabra
                        ? 'palabras'
                        : contiene(pagina.descripcion, termino)
                            ? 'descripcion'
                            : contiene(seccion.etiqueta, termino) ? 'grupo' : null
            if (campo) {
                const pestana = campo === 'etiqueta' ? null : enPestana?.pestana ?? null
                resultados.push({
                    seccion,
                    pagina,
                    campo,
                    fragmento: campo === 'pestana' ? enPestana?.fragmento ?? null : campo === 'palabras' ? palabra : null,
                    pestana,
                    ruta: rutaPestana(pagina, pestana),
                })
            }
        }
    }
    // Primero por nombre; luego por el nombre de una pestaña («contraseña» → Portal del cliente › Contraseña
    // del portal); luego la que tiene justo esa palabra («correo» → Avisos); luego el resto.
    const orden = (r: ResultadoAjuste) => (r.campo === 'etiqueta'
        ? 0
        : r.campo === 'pestana' && r.pestana && contiene(r.pestana.etiqueta, termino)
            ? 1
            : r.fragmento !== null && normalizarBusqueda(r.fragmento) === termino ? 2 : 3)
    return resultados.map((r, i) => ({ r, i })).sort((a, b) => orden(a.r) - orden(b.r) || a.i - b.i).map(({ r }) => r)
}

/**
 * Parte un texto en trozos para resaltar lo buscado (`<mark>`), sin tildes ni mayúsculas.
 * «correo de atención» con «CORREO» → [{ texto: 'correo', marca: true }, { texto: ' de atención', marca: false }].
 */
export function resaltar(texto: string, busqueda: string): { texto: string, marca: boolean }[] {
    const termino = normalizarBusqueda(busqueda.trim())
    const base = normalizarBusqueda(texto)
    const inicio = termino ? inicioDePalabra(base, termino) : -1
    if (inicio < 0 || base.length !== texto.length) {
        return [{ texto, marca: false }]
    }
    return [
        { texto: texto.slice(0, inicio), marca: false },
        { texto: texto.slice(inicio, inicio + termino.length), marca: true },
        { texto: texto.slice(inicio + termino.length), marca: false },
    ].filter(trozo => trozo.texto.length > 0)
}

/** Quita tildes y pasa a minúsculas, para buscar «fel», «envios»… sin importar cómo se escriba. */
export function normalizarBusqueda(texto: string): string {
    return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** Fila de la lista de integraciones (tablero OperConfigIntegraciones). */
export interface IntegracionItem {
    id: string
    nombre: string
    frase: string
    icono: string
    tono: string
    to: string
    estado: { etiqueta: string, color: 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral', icono?: string, prueba?: string } | null
}
