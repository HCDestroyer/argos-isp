import type { Problem, Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import { formatearFecha, formatearFechaHora, formatearHora } from './formato'
import { haceCuanto } from './horus'

/**
 * Directorio de clientes entre varios Argos (contrato Iris §16; tableros `Dir*`, aprobados por el PM
 * el 26 dic 2026). Textos, estados y colores en un solo lugar: el buscador (`/directorio`) y las tres
 * pestañas de Ajustes › Directorio de clientes los comparten. Sin llamadas a la API: eso vive en los
 * composables `useDirectorio*`.
 */

export type BusquedaDirectorio = Schema<'BusquedaDirectorio'>
export type ServidorBusqueda = BusquedaDirectorio['servidores'][number]
export type FilaDirectorio = Schema<'FilaDirectorio'>
export type FichaDirectorio = Schema<'FichaDirectorio'>
export type ServidorAlcance = Schema<'ServidoresDirectorio'>['data'][number]
export type AjustesDirectorio = Schema<'AjustesDirectorio'>
export type ConexionDirectorio = Schema<'ConexionDirectorio'>
export type CredencialDirectorio = Schema<'CredencialDirectorio'>
export type CodigoDirectorio = Schema<'CodigoDirectorio'>
export type AlcanceDirectorio = Schema<'AlcanceDirectorio'>
export type PruebaConexionDirectorio = Schema<'PruebaConexionDirectorio'>
export type UltimoEstadoConexion = Schema<'UltimoEstadoConexionDirectorio'>
export type NivelDirectorio = ConexionDirectorio['nivel_maximo']
export type NivelAlcance = AlcanceDirectorio['pares'][number]['nivel']
export type EstadoServidorApi = ServidorBusqueda['estado']
export type MotivoServidorApi = NonNullable<ServidorBusqueda['motivo']>

type Color = NonNullable<BadgeProps['color']>

export interface PresentacionDirectorio {
    etiqueta: string
    color: Color
    icono: string
}

/** Los niveles en orden, de menos a más (el tope de un servidor apaga los de arriba). */
export const ORDEN_NIVELES: readonly NivelAlcance[] = ['ninguno', 'resultado', 'basica', 'servicios']

/**
 * Niveles con la ayuda de los tableros. «Resultado» lleva además lo que Iris pidió el 26 dic: con ese
 * nivel no se le abre un ticket desde Iris.
 */
export const NIVELES: Record<NivelAlcance, { etiqueta: string, ayuda: string }> = {
    ninguno: { etiqueta: 'Ninguno', ayuda: 'No busca en esta empresa' },
    resultado: { etiqueta: 'Resultado', ayuda: 'Ve nombre, zona, estado y cuántos servicios. No alcanza para abrirle un ticket desde Iris' },
    basica: { etiqueta: 'Básica', ayuda: 'Ve además teléfono, correo y dirección' },
    servicios: { etiqueta: 'Servicios', ayuda: 'Ve además sus servicios con plan y estado' },
}

/** El nivel menor de dos (el de aquí y el que da cada servidor: gana el menor). */
export function nivelMenor(a: NivelAlcance, b: NivelAlcance): NivelAlcance {
    return ORDEN_NIVELES.indexOf(a) <= ORDEN_NIVELES.indexOf(b) ? a : b
}

/** El nivel mayor (lo que dan varios roles juntos). */
export function nivelMayor(a: NivelAlcance, b: NivelAlcance): NivelAlcance {
    return ORDEN_NIVELES.indexOf(a) >= ORDEN_NIVELES.indexOf(b) ? a : b
}

/** Si `nivel` pasa del tope que pone el servidor (se ve apagado con su explicación). */
export function pasaDelTope(nivel: NivelAlcance, tope: NivelDirectorio): boolean {
    return ORDEN_NIVELES.indexOf(nivel) > ORDEN_NIVELES.indexOf(tope)
}

/**
 * Estado de un servidor (ícono + texto + color). `uid_cambiado` es un `sin_acceso` con ese motivo
 * que «Probar» no arregla; `sin_probar` es una conexión de la que todavía no se sabe nada.
 */
export type EstadoServidor = EstadoServidorApi | 'uid_cambiado' | 'sin_probar'

export const ESTADOS_SERVIDOR: Record<EstadoServidor, PresentacionDirectorio> = {
    ok: { etiqueta: 'Responde', color: 'success', icono: 'i-lucide-check' },
    sin_respuesta: { etiqueta: 'No responde', color: 'warning', icono: 'i-lucide-clock' },
    sin_acceso: { etiqueta: 'Sin acceso', color: 'error', icono: 'i-lucide-lock' },
    incompatible: { etiqueta: 'Versión incompatible', color: 'warning', icono: 'i-lucide-triangle-alert' },
    en_pausa: { etiqueta: 'En pausa', color: 'neutral', icono: 'i-lucide-pause' },
    uid_cambiado: { etiqueta: 'Identificador cambiado', color: 'error', icono: 'i-lucide-fingerprint' },
    sin_probar: { etiqueta: 'Sin probar', color: 'neutral', icono: 'i-lucide-info' },
}

export function estadoServidor(estado: EstadoServidorApi | null | undefined, motivo: MotivoServidorApi | null | undefined): EstadoServidor {
    if (!estado) {
        return 'sin_probar'
    }
    return estado === 'sin_acceso' && motivo === 'uid_cambiado' ? 'uid_cambiado' : estado
}

/** Qué pasó y qué hacer, debajo del estado (tablero `DirServidores`). */
export function explicacionServidor(estado: EstadoServidor, nombre: string, motivo?: MotivoServidorApi | null): string {
    switch (estado) {
        case 'ok':
            return 'Respondió en la última consulta.'
        case 'sin_respuesta':
            return motivo === 'limite'
                ? `${nombre} llegó a su tope de búsquedas por minuto. Sigue conectado.`
                : 'Tardó más de 2 segundos o dio error en la última consulta. Sigue conectado.'
        case 'sin_acceso':
            return motivo === 'no_expuesto'
                ? `${nombre} dejó de compartir sus clientes. Allá hay que volver a encenderlo.`
                : `${nombre} revocó la conexión. Pide allá un enlace nuevo y conéctalo otra vez.`
        case 'incompatible':
            return 'Habla otra versión del directorio. Actualiza el que esté atrás.'
        case 'en_pausa':
            return 'No respondió 3 veces seguidas. Se salta 30 segundos y vuelve a probar solo.'
        case 'uid_cambiado':
            return 'Respondió otra máquina con otro identificador. No se muestra ningún dato hasta conectar con un enlace nuevo.'
        case 'sin_probar':
            return 'Todavía no se sabe cómo está. Pulsa «Probar».'
    }
}

/**
 * Estado de una conexión en Servidores con lo último que se sabe de ella (`ultimo_estado` de
 * `GET /directorio/conexiones`, sin consultar al dueño). El propio siempre responde; las marcas
 * guardadas en la conexión (`sin_acceso`, versión incompatible) mandan; sin ningún intento todavía
 * (`ultimo_estado` null), «Sin probar»: nunca se inventa «Responde».
 */
export function estadoDeConexion(conexion: ConexionDirectorio): EstadoServidor {
    if (conexion.propio) {
        return 'ok'
    }
    if (conexion.sin_acceso_motivo) {
        return estadoServidor('sin_acceso', conexion.sin_acceso_motivo)
    }
    const ultimo = conexion.ultimo_estado
    if (ultimo) {
        return estadoServidor(ultimo.estado, ultimo.motivo)
    }
    return conexion.incompatible_desde ? 'incompatible' : 'sin_probar'
}

const ORIGEN_INTENTO: Record<UltimoEstadoConexion['origen'], { ultimo: string, globo: string }> = {
    prueba: { ultimo: 'la última prueba', globo: 'al pulsar «Probar»' },
    busqueda: { ultimo: 'la última búsqueda', globo: 'en una búsqueda' },
    lectura: { ultimo: 'la última ficha abierta', globo: 'al abrir una ficha' },
}

/** «hoy 10:41» si `iso` es de hoy en Guatemala; si no, «24/12/2026, 10:41». */
export function cuandoIntento(iso: string, ahora: number = Date.now()): string {
    return formatearFecha(iso) === formatearFecha(new Date(ahora)) ? `hoy ${formatearHora(iso)}` : formatearFechaHora(iso)
}

export interface TextosConexion {
    estado: EstadoServidor
    /** Texto del estado («En pausa hasta 10:43» cuando se sabe hasta cuándo). */
    etiqueta: string
    /** Qué pasó y qué hacer, debajo del estado. */
    explicacion: string
    /** «Último contacto hace 2 h» (o «Nunca respondió…») cuando no responde; null si no aplica. */
    contacto: string | null
    /** Globo del estado: la hora del último intento y qué lo hizo; null sin intentos. */
    globo: string | null
}

/** Textos de una conexión en Servidores (tablero `DirServidores`): estado, explicación, contacto y globo. */
export function textosConexion(conexion: ConexionDirectorio, ahora: number = Date.now()): TextosConexion {
    const estado = estadoDeConexion(conexion)
    const ultimo = conexion.propio ? null : conexion.ultimo_estado ?? null
    const pausaHasta = estado === 'en_pausa' ? ultimo?.pausa_hasta ?? null : null
    const etiqueta = pausaHasta ? `${ESTADOS_SERVIDOR.en_pausa.etiqueta} hasta ${formatearHora(pausaHasta)}` : ESTADOS_SERVIDOR[estado].etiqueta
    const globo = ultimo ? `Último intento: ${cuandoIntento(ultimo.ultimo_intento_en, ahora)}, ${ORIGEN_INTENTO[ultimo.origen].globo}` : null
    let contacto: string | null = null
    if (ultimo && estado !== 'ok') {
        contacto = ultimo.ultimo_exito_en ? `Último contacto ${haceCuanto(ultimo.ultimo_exito_en, ahora)}` : 'No ha respondido desde que se conectó'
    }
    return { estado, etiqueta, explicacion: explicacionConexion(conexion, estado, ultimo, ahora), contacto, globo }
}

function explicacionConexion(conexion: ConexionDirectorio, estado: EstadoServidor, ultimo: UltimoEstadoConexion | null, ahora: number): string {
    if (conexion.propio) {
        return 'Es donde estás. Sus clientes se buscan sin salir de aquí.'
    }
    if (estado === 'sin_acceso' && conexion.sin_acceso_desde) {
        return conexion.sin_acceso_motivo === 'no_expuesto'
            ? `${conexion.nombre} dejó de compartir el ${formatearFecha(conexion.sin_acceso_desde)}. Allá hay que volver a encenderlo.`
            : `${conexion.nombre} revocó la conexión el ${formatearFecha(conexion.sin_acceso_desde)}. Pide allá un enlace nuevo y conéctalo otra vez.`
    }
    if (estado === 'ok' && ultimo?.ultimo_exito_en) {
        return `Respondió ${haceCuanto(ultimo.ultimo_exito_en, ahora)}.`
    }
    if (estado === 'sin_respuesta' && ultimo && ultimo.motivo !== 'limite') {
        const que = ultimo.motivo === 'error' ? 'Dio error' : 'Tardó más de 2 segundos'
        return `${que} en ${ORIGEN_INTENTO[ultimo.origen].ultimo} (${cuandoIntento(ultimo.ultimo_intento_en, ahora)}). Sigue conectado.`
    }
    if (estado === 'en_pausa' && ultimo?.pausa_hasta) {
        return `No respondió ${Math.max(ultimo.fallos_seguidos, 3)} veces seguidas. Vuelve a probar solo a las ${formatearHora(ultimo.pausa_hasta)}.`
    }
    if (estado === 'incompatible' && ultimo?.contrato_directorio) {
        return `Habla el directorio ${ultimo.contrato_directorio}. Actualiza el que esté atrás.`
    }
    return explicacionServidor(estado, conexion.nombre, conexion.sin_acceso_motivo ?? ultimo?.motivo ?? null)
}

/**
 * Un servidor que informa `contrato_directorio` 1.0.x conviene actualizarlo aunque responda (pedido
 * de Iris, 26 dic): no distingue «ya no está en esa empresa» de «no existe».
 */
export function convieneActualizar(contrato: string | null | undefined): boolean {
    return typeof contrato === 'string' && /^1\.0(\.|$)/.test(contrato)
}

/**
 * Estado general del cliente con los colores fijos del servicio. «Pendiente de instalación» con el
 * rótulo de Iris (el tablero decía «Por instalar»).
 */
export const ESTADOS_CLIENTE: Record<FilaDirectorio['estado_general'], PresentacionDirectorio> = {
    activo: { etiqueta: 'Activo', color: 'success', icono: 'i-lucide-check' },
    limitado: { etiqueta: 'Limitado', color: 'warning', icono: 'i-lucide-gauge' },
    suspendido: { etiqueta: 'Suspendido', color: 'error', icono: 'i-lucide-ban' },
    retirado: { etiqueta: 'Retirado', color: 'neutral', icono: 'i-lucide-arrow-down' },
    pendiente_instalacion: { etiqueta: 'Pendiente de instalación', color: 'info', icono: 'i-lucide-clock' },
    sin_servicios: { etiqueta: 'Sin servicios', color: 'neutral', icono: 'i-lucide-info' },
}

/** Estado de un cliente o de un servicio de la ficha (texto libre en el contrato). */
export function presentacionEstado(estado: string): PresentacionDirectorio {
    return (ESTADOS_CLIENTE as Record<string, PresentacionDirectorio>)[estado] ?? { etiqueta: estado, color: 'neutral', icono: 'i-lucide-info' }
}

/** Rótulo del grupo: solo `misma_ficha` en F1, con el texto de Iris y sin número de grupo. */
export function rotuloGrupo(fila: Pick<FilaDirectorio, 'grupo_tipo'>): string | null {
    return fila.grupo_tipo === 'misma_ficha' ? 'Mismo cliente en otra empresa' : null
}

const COINCIDENCIA: Record<FilaDirectorio['coincidencia'], string> = {
    nombre: 'coincide por nombre',
    telefono: 'coincide por teléfono',
    codigo: 'coincide por código',
}

/** «C-000877 · tel. ••3344 · coincide por nombre». */
export function detalleFila(fila: FilaDirectorio): string {
    return [fila.codigo, fila.telefono_final ? `tel. ••${fila.telefono_final}` : null, COINCIDENCIA[fila.coincidencia]].filter(Boolean).join(' · ')
}

/** «1 servicio · 2 en total» (en total solo si el cliente tiene más en otras empresas). */
export function textoServicios(fila: Pick<FilaDirectorio, 'servicios_total' | 'servicios_total_cliente'>): string {
    const aqui = `${fila.servicios_total} ${fila.servicios_total === 1 ? 'servicio' : 'servicios'}`
    return fila.servicios_total_cliente > fila.servicios_total ? `${aqui} · ${fila.servicios_total_cliente} en total` : aqui
}

/** Municipio o zona: el municipio arriba y la zona abajo; sin municipio, la zona arriba y «sin municipio». */
export function lugarFila(fila: Pick<FilaDirectorio, 'municipio' | 'zona'>): { principal: string, secundario: string | null } {
    if (fila.municipio) {
        return { principal: fila.municipio, secundario: fila.zona ? `zona ${fila.zona.nombre}` : null }
    }
    if (fila.zona) {
        return { principal: `Zona ${fila.zona.nombre}`, secundario: 'sin municipio' }
    }
    return { principal: 'Sin zona', secundario: null }
}

/** Resultados agrupados por servidor, en el orden de `servidores[]` (el propio primero). */
export function agruparPorServidor(busqueda: BusquedaDirectorio): { servidor: ServidorBusqueda, filas: FilaDirectorio[] }[] {
    return busqueda.servidores.map(servidor => ({ servidor, filas: busqueda.data.filter(fila => fila.servidor_id === servidor.id) }))
}

/** «Oriente y Altiplano», «Norte, Sur y Oriente». */
export function listaNombres(nombres: readonly string[]): string {
    if (nombres.length <= 1) {
        return nombres[0] ?? ''
    }
    return `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`
}

export interface ResumenBusqueda {
    tipo: 'completa' | 'parcial' | 'vacia' | 'vacia_parcial'
    titulo: string
    detalle: string
    /** Los servidores que no respondieron (los de «Reintentar los que faltan»). */
    faltan: ServidorBusqueda[]
}

/**
 * Lo que dice la franja de arriba de los resultados. Con servidores sin responder nunca se dice «no
 * existe» (decisión del PM): «Nada en Norte ni en Sur, pero faltan Oriente y Altiplano».
 */
export function resumenBusqueda(busqueda: BusquedaDirectorio): ResumenBusqueda {
    const faltan = busqueda.servidores.filter(s => s.estado !== 'ok')
    const respondieron = busqueda.servidores.filter(s => s.estado === 'ok')
    const conResultados = new Set(busqueda.data.map(f => f.servidor_id)).size
    const clientes = busqueda.data.length
    const nombresFaltan = listaNombres(faltan.map(s => s.nombre))
    const nombresOk = respondieron.map(s => s.nombre)
    if (clientes === 0 && faltan.length === 0) {
        const total = busqueda.servidores.length
        return { tipo: 'vacia', titulo: `Ningún cliente coincide en ${total === 1 ? 'el servidor' : `los ${total} servidores`}`, detalle: 'Prueba con menos palabras, el teléfono completo o el código del cliente.', faltan }
    }
    if (clientes === 0) {
        const nada = nombresOk.length ? `Nada en ${nombresOk.length === 1 ? nombresOk[0] : `${nombresOk.slice(0, -1).join(', ')} ni en ${nombresOk.at(-1)}`}, pero ` : ''
        return {
            tipo: 'vacia_parcial',
            titulo: `${nada}${nada ? 'faltan' : 'Faltan'} ${nombresFaltan}.`,
            detalle: 'Con servidores sin responder no se puede decir «no existe».',
            faltan,
        }
    }
    if (faltan.length === 0) {
        const total = busqueda.servidores.length
        return {
            tipo: 'completa',
            titulo: 'Búsqueda completa.',
            detalle: `${total === 1 ? 'Respondió el servidor' : `Respondieron los ${total} servidores`}: ${clientes} ${clientes === 1 ? 'cliente' : 'clientes'} en ${conResultados === 1 ? '1 de ellos' : `${conResultados} de ellos`}.`,
            faltan,
        }
    }
    return {
        tipo: 'parcial',
        titulo: `Faltan servidores: ${nombresFaltan}.`,
        detalle: `Lo que ves llegó de ${listaNombres(nombresOk)}. Puede haber más clientes en los que faltan.`,
        faltan,
    }
}

/** Aviso de un servidor que no respondió, en su grupo (nunca «0 resultados»). */
export function avisoServidor(servidor: ServidorBusqueda): { titulo: string, detalle: string } | null {
    const estado = estadoServidor(servidor.estado, servidor.motivo)
    switch (estado) {
        case 'sin_respuesta':
            return servidor.motivo === 'limite'
                ? { titulo: `${servidor.nombre} llegó a su tope de búsquedas.`, detalle: 'Vuelve a intentar en un minuto. Sus clientes pueden estar ahí.' }
                : { titulo: `${servidor.nombre} no respondió a tiempo (más de 2 segundos).`, detalle: 'Sus clientes pueden estar ahí. No se cuentan en «sin resultados».' }
        case 'en_pausa':
            return { titulo: `${servidor.nombre} está en pausa.`, detalle: 'No respondió 3 veces seguidas. Se vuelve a probar solo en 30 segundos.' }
        case 'sin_acceso':
            return { titulo: `Sin acceso a ${servidor.nombre}.`, detalle: 'Ese servidor revocó la conexión o dejó de compartir. Avisa a quien administra el directorio.' }
        case 'uid_cambiado':
            return { titulo: `${servidor.nombre} cambió de identificador.`, detalle: 'Respondió otra máquina. Hace falta conectarlo con un enlace nuevo.' }
        case 'incompatible':
            return { titulo: `${servidor.nombre} habla otra versión del directorio.`, detalle: 'Hay que actualizar el servidor que esté atrás.' }
        default:
            return null
    }
}

/** Si el aviso del servidor lleva «Reintentar» (sin acceso, identificador o versión no se arreglan solos). */
export function servidorReintentable(servidor: ServidorBusqueda): boolean {
    return servidor.estado === 'sin_respuesta' || servidor.estado === 'en_pausa'
}

/** Errores al pegar el enlace de conexión (tablero `DirServidores`, ventana «Conectar un servidor»). */
export function errorConexion(problema: Problem): { titulo: string, detalle: string } {
    switch (codigoProblema(problema)) {
        case 'codigo_no_valido':
            return { titulo: 'El enlace ya no sirve.', detalle: 'Dura 15 minutos y sirve una sola vez. Pide uno nuevo en el otro servidor.' }
        case 'directorio_no_expuesto':
            return { titulo: 'Ese servidor no está compartiendo.', detalle: 'Allá hay que encender «Este servidor comparte sus clientes» y generar el código otra vez.' }
        case 'contrato_incompatible':
            return { titulo: 'Ese servidor habla otra versión del directorio.', detalle: 'Actualiza primero los servidores que comparten y después este (el que está conectado a Iris).' }
        case 'servidor_no_disponible':
            return { titulo: 'Ese servidor no respondió.', detalle: 'Revisa la dirección del enlace o vuelve a intentar en un momento. El código no se gastó.' }
        case 'servidor_uid_duplicado':
            return { titulo: 'Ese servidor ya está conectado.', detalle: 'Ya aparece en la lista con el mismo identificador. Si es otra máquina con la misma base, pide al técnico que confirme cuál es la buena.' }
        case 'uid_por_confirmar':
            return { titulo: 'Ese servidor no ha confirmado su identificador.', detalle: 'Allá lo resuelve el técnico con el comando de restaurar. Después genera otro código.' }
        default:
            return { titulo: problema.title, detalle: problema.detail ?? 'Vuelve a intentar en un momento.' }
    }
}

/** El enlace tiene la forma del contrato (`https://<dueño>/conectar#<código>`); en laboratorio, http. */
export function enlaceConexionValido(enlace: string): boolean {
    return /^https?:\/\/[^/\s]+(\/[^\s#]*)?\/conectar#\S+$/.test(enlace.trim())
}

/** Errores del buscador que no son de un servidor: tope, sin alcance, directorio apagado. */
export type ErrorBuscador = 'limite' | 'sin_alcance' | 'apagado' | 'otro'

export function tipoErrorBuscador(problema: Problem): ErrorBuscador {
    const codigo = codigoProblema(problema)
    if (problema.status === 429 || codigo === 'limite_busquedas') {
        return 'limite'
    }
    if (codigo === 'sin_alcance_directorio' || codigo === 'actor_sin_permiso' || problema.status === 403) {
        return 'sin_alcance'
    }
    if (codigo === 'capacidad_no_disponible') {
        return 'apagado'
    }
    return 'otro'
}

/** «Redes del Valle · Fibra Norte» de una lista de ids (las del código recién generado); las que el panel no ve, «1 empresa más». */
export function nombresEmpresas(ids: readonly number[], conocidas: readonly { id: number, nombre: string }[]): string {
    const nombres = ids.map(id => conocidas.find(e => e.id === id)?.nombre ?? null)
    const vistas = nombres.filter((n): n is string => n !== null)
    const ocultas = nombres.length - vistas.length
    return [...vistas, ...(ocultas ? [`${ocultas} ${ocultas === 1 ? 'empresa más' : 'empresas más'}`] : [])].join(' · ')
}

/** Estado de una credencial que este servidor dio (tablero `DirCompartir`). */
export function estadoCredencial(credencial: Pick<CredencialDirectorio, 'revocada_en' | 'motivo_revocacion'>): PresentacionDirectorio {
    if (!credencial.revocada_en) {
        return { etiqueta: 'Vigente', color: 'success', icono: 'i-lucide-check' }
    }
    if (credencial.motivo_revocacion === 'directorio') {
        return { etiqueta: 'Dada de baja allá', color: 'neutral', icono: 'i-lucide-arrow-down' }
    }
    if (credencial.motivo_revocacion === 'uid_regenerado') {
        return { etiqueta: 'Revocada al cambiar el identificador', color: 'error', icono: 'i-lucide-fingerprint' }
    }
    return { etiqueta: 'Revocada aquí', color: 'error', icono: 'i-lucide-circle-x' }
}

/** Resultado sin pedir nada a la API cuando la persona no tiene el permiso de lo que haría falta leer. */
export function sinPermisoDirectorio(permiso: string): { ok: false, problema: Problem } {
    return { ok: false, problema: { type: 'about:blank', title: 'Sin permiso', status: 403, detail: `Para ver esto hace falta el permiso ${permiso}.` } }
}
