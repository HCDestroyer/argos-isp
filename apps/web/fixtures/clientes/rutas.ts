import type { Problem, Schema } from '@argosisp/contracts'
import type { RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { errorValorCampo, type ValorCampoFormulario } from '~/utils/camposPersonalizados'
import { deducirTipoDocumento, errorDocumentoFiscal, limpiarDocumento, nitValido, type TipoDocumentoFiscal } from '~/utils/documentoFiscal'
import { errorTelefono, telefonoGuardado } from '../telefonos'
import { bd, siguienteId } from '../bd'
import {
    ahora,
    conIdempotencia,
    conPermiso,
    cuerpoObjeto,
    datosInvalidos,
    empresasDeLista,
    idDe,
    noEncontrado,
    normalizar,
    numeroQuery,
    paginar,
    problema,
    problemaTipado,
    registrarAccion,
    usuariosPorToken,
    versionCambiada,
} from '../comun'
import { estadoCuentaDe } from './estado-cuenta'
import { codigoCliente, contactosRegistrados } from './datos'

type Cliente = Schema<'Cliente'>
type CamposCliente = Omit<Cliente, 'id' | 'codigo' | 'version' | 'created_at' | 'updated_at' | 'telegram_chat_id'>

const TIPOS_DOCUMENTO: readonly TipoDocumentoFiscal[] = ['nit', 'cui', 'pasaporte', 'cf']
const CAMPOS_TEXTO = ['nit_cui', 'nombre_fiscal', 'direccion_fiscal', 'email', 'direccion', 'referencia', 'coordenadas'] as const
/** Teléfonos (pedido A14 de Iris): se validan y normalizan solo si cambian, como `telefonoParaGuardar`. */
const CAMPOS_TELEFONO = ['telefono', 'movil'] as const

/** Validación mínima, en el espíritu de `crearClienteValidator`, para probar el 422 en pantalla. */
function validar(cuerpo: Record<string, unknown>, anterior?: Cliente): NonNullable<Problem['errors']> {
    const parcial = anterior !== undefined
    const errores: NonNullable<Problem['errors']> = []
    for (const campo of CAMPOS_TELEFONO) {
        const error = errorTelefono(campo, cuerpo[campo], anterior?.[campo])
        if (error) {
            errores.push(error)
        }
    }
    if (typeof cuerpo.referencia === 'string' && cuerpo.referencia.trim().length > 300) {
        errores.push({ field: 'referencia', message: 'Máximo 300 caracteres', rule: 'maxLength' })
    }
    const { nombre, nit_cui: nit, email } = cuerpo
    if (!parcial || nombre !== undefined) {
        if (typeof nombre !== 'string' || nombre.trim().length < 2) {
            errores.push({ field: 'nombre', message: 'El nombre debe tener al menos 2 caracteres', rule: 'minLength' })
        }
    }
    // `validarDocumentoFiscal` de A1: el tipo indicado o, sin él, el que se deduce del número.
    const tipoPedido = cuerpo.tipo_documento_fiscal
    if (tipoPedido !== undefined && !TIPOS_DOCUMENTO.includes(tipoPedido as TipoDocumentoFiscal)) {
        errores.push({ field: 'tipo_documento_fiscal', message: 'Uno de: nit, cui, pasaporte, cf', rule: 'enum' })
    }
    else if (tipoPedido !== undefined || (typeof nit === 'string' && nit.trim())) {
        const tipo = (tipoPedido as TipoDocumentoFiscal | undefined) ?? deducirTipoDocumento(typeof nit === 'string' ? nit : null)
        const pais = typeof cuerpo.pais_fiscal === 'string' ? cuerpo.pais_fiscal : 'GT'
        const error = tipo
            ? errorDocumentoFiscal(tipo, typeof nit === 'string' ? nit : '', pais)
            : { campo: 'nit_cui', mensaje: 'El NIT no es válido (dígito verificador)' }
        if (error) {
            errores.push({ field: error.campo, message: error.mensaje, rule: tipo ?? 'nit' })
        }
    }
    if (typeof email === 'string' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        errores.push({ field: 'email', message: 'Correo inválido', rule: 'email' })
    }
    // `validarCamposPersonalizados` (A1): en el alta siempre; al editar, si llegan (se reemplazan).
    if (!parcial || cuerpo.campos_personalizados !== undefined) {
        const valores = typeof cuerpo.campos_personalizados === 'object' && cuerpo.campos_personalizados !== null ? cuerpo.campos_personalizados as Record<string, unknown> : {}
        for (const campo of bd.camposPersonalizados.filter(c => c.activo)) {
            const mensaje = errorValorCampo(campo, comoValor(valores[campo.clave]))
            if (mensaje) {
                errores.push({ field: `campos_personalizados.${campo.clave}`, message: mensaje, rule: mensaje.endsWith('es obligatorio') ? 'required' : campo.tipo })
            }
        }
    }
    if (typeof nombre === 'string' && nombre.trim().toLowerCase() === 'duplicado') {
        errores.push({ field: 'nombre', message: 'Ya existe un cliente con ese nombre (prueba del 422 desde la API)', rule: 'unique' })
    }
    return errores
}

/** Un valor del cuerpo como lo compara `errorValorCampo` (un objeto o lista nunca es de un tipo válido). */
function comoValor(valor: unknown): ValorCampoFormulario {
    if (valor === null || valor === undefined || typeof valor === 'string' || typeof valor === 'number' || typeof valor === 'boolean') {
        return valor
    }
    // NaN no es texto, ni número finito, ni fecha, ni booleano, ni opción: falla en todos los tipos
    return Number.NaN
}

function texto(valor: unknown): string | null {
    return typeof valor === 'string' && valor.trim() ? valor.trim() : null
}

/** Aplica al cliente los campos presentes en el cuerpo, como hace la acción `editarCliente`. */
function aplicar(base: CamposCliente, cuerpo: Record<string, unknown>): CamposCliente {
    const resultado: CamposCliente = { ...base }
    if (typeof cuerpo.nombre === 'string') {
        resultado.nombre = cuerpo.nombre.trim()
    }
    if (cuerpo.tipo === 'persona' || cuerpo.tipo === 'empresa') {
        resultado.tipo = cuerpo.tipo
    }
    if (cuerpo.canal_preferido === 'correo' || cuerpo.canal_preferido === 'telegram' || cuerpo.canal_preferido === 'whatsapp') {
        resultado.canal_preferido = cuerpo.canal_preferido
    }
    for (const campo of CAMPOS_TEXTO) {
        if (campo in cuerpo) {
            resultado[campo] = texto(cuerpo[campo])
        }
    }
    for (const campo of CAMPOS_TELEFONO) {
        resultado[campo] = telefonoGuardado(cuerpo[campo], base[campo])
    }
    if (resultado.nit_cui) {
        resultado.nit_cui = resultado.nit_cui.toUpperCase()
    }
    if ('nit_cui' in cuerpo || 'tipo_documento_fiscal' in cuerpo) {
        // Como la API: se guarda sin guiones ni espacios y la marca de inválido se apaga al corregirlo.
        const tipo = TIPOS_DOCUMENTO.find(t => t === cuerpo.tipo_documento_fiscal) ?? deducirTipoDocumento(resultado.nit_cui) ?? 'nit'
        resultado.tipo_documento_fiscal = tipo
        resultado.nit_cui = tipo === 'cf' ? (resultado.nit_cui === 'CF' ? 'CF' : null) : (resultado.nit_cui ? limpiarDocumento(resultado.nit_cui) : null)
        // NIT con forma pero sin módulo 11: se guarda con la marca (fel-establecimientos R1)
        resultado.nit_cui_invalido = tipo === 'nit' && resultado.nit_cui !== null && !nitValido(resultado.nit_cui)
    }
    if (typeof cuerpo.pais_fiscal === 'string') {
        resultado.pais_fiscal = cuerpo.pais_fiscal.toUpperCase()
    }
    for (const campo of ['agente_retencion_iva', 'sector_publico'] as const) {
        const valor = cuerpo[campo]
        if (typeof valor === 'boolean') {
            resultado[campo] = valor
        }
    }
    if ('zona_id' in cuerpo) {
        resultado.zona_id = typeof cuerpo.zona_id === 'number' ? cuerpo.zona_id : null
    }
    // Como la API: el objeto llega completo y reemplaza al guardado.
    if (typeof cuerpo.campos_personalizados === 'object' && cuerpo.campos_personalizados !== null && !Array.isArray(cuerpo.campos_personalizados)) {
        resultado.campos_personalizados = { ...cuerpo.campos_personalizados }
    }
    // Como la API (Iris 0.15.1): un dato que escribe el panel cuenta como registrado
    resultado.contactos_registrados = contactosRegistrados(resultado)
    return resultado
}

const VACIO: CamposCliente = {
    nombre: '',
    tipo: 'persona',
    nit_cui: null,
    nombre_fiscal: null,
    direccion_fiscal: null,
    email: null,
    telefono: null,
    movil: null,
    direccion: null,
    referencia: null,
    coordenadas: null,
    zona_id: null,
    campos_personalizados: {},
    canal_preferido: 'correo',
    responsable_pago_id: null,
    responsable_pago_nombre: null,
    tipo_documento_fiscal: 'cf',
    nit_cui_invalido: false,
    pais_fiscal: 'GT',
    agente_retencion_iva: false,
    sector_publico: false,
    codigo_externo: null,
    referido_por_id: null,
    referido_empresa_id: null,
    codigos_referido: [],
    externo: null,
    nit_verificado_en: null,
    nit_verificado_por: null,
    nit_verificado_por_nombre: null,
    contactos_registrados: { telefono: false, movil: false, email: false },
}

/** Como `RESUMEN_SERVICIOS` de la API: suspendido > limitado > activo > pendiente de instalación. */
const GRAVEDAD: Record<Schema<'Servicio'>['estado'], number> = { suspendido: 4, limitado: 3, activo: 2, pendiente_instalacion: 1, retirado: 0 }

/** Fila de `GET /clientes/:id/dependientes`: el estado más grave de sus servicios no retirados. */
function dependiente(cliente: Cliente): Schema<'DependientePago'> {
    const servicios = bd.servicios.filter(s => s.cliente_id === cliente.id)
    const vivos = servicios.filter(s => s.estado !== 'retirado')
    const peor = vivos.reduce<Schema<'Servicio'>['estado'] | null>((estado, s) => (estado === null || GRAVEDAD[s.estado] > GRAVEDAD[estado] ? s.estado : estado), null)
    return {
        id: cliente.id,
        nombre: cliente.nombre,
        nit_cui: cliente.nit_cui,
        servicios: vivos.length,
        estado_servicio: peor ?? (servicios.length ? 'retirado' : null),
    }
}

/** Motivo opcional de 3 a 500 caracteres, como el validador de responsable de pago. */
function errorMotivo(cuerpo: Record<string, unknown>): NonNullable<Problem['errors']> {
    const { motivo } = cuerpo
    if (motivo === undefined) {
        return []
    }
    const texto = typeof motivo === 'string' ? motivo.trim() : ''
    return texto.length < 3 || texto.length > 500 ? [{ field: 'motivo', message: 'El motivo debe tener entre 3 y 500 caracteres', rule: 'minLength' }] : []
}

function responsableInvalido(message: string) {
    return datosInvalidos([{ field: 'responsable_id', message, rule: 'responsable_pago' }])
}

/** Como `textoBusqueda` de la API: sin tildes, minúsculas, ordinales sin sufijo y solo letras y dígitos. */
function textoBusqueda(valor: string | null | undefined): string {
    return (valor ?? '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/(\d+)(ta|to|ra|ro|da|do|va|vo|na|no|ma|mo|a|o)\b\.?/g, '$1')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
}

/** Todas las palabras de la búsqueda están en el texto (por partes, como `palabrasDireccion`). */
function contienePalabras(texto: string | null | undefined, busqueda: string): boolean {
    const palabras = textoBusqueda(busqueda).split(' ').filter(Boolean)
    const base = textoBusqueda(texto)
    return palabras.length > 0 && palabras.every(p => base.includes(p))
}

type Coincidencia = Schema<'CoincidenciaCliente'>

/** Número de factura o recibo escrito en la caja (`interpretarDocumento` de la API, simplificado). */
interface NumeroDocumento {
    numero: number | null
    serie: string | null
    uuid: string | null
    recibo: number | null
    interno: number | null
}

function interpretarDocumento(q: string): NumeroDocumento | null {
    const t = q.trim().toUpperCase()
    if (/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(t)) {
        return { numero: null, serie: null, uuid: t, recibo: null, interno: null }
    }
    const interno = /^#(\d{1,12})$/.exec(t)
    if (interno) {
        return { numero: null, serie: null, uuid: null, recibo: null, interno: Number(interno[1]) }
    }
    const recibo = /^R-?0*(\d{1,12})$/.exec(t)
    if (recibo) {
        return { numero: null, serie: null, uuid: null, recibo: Number(recibo[1]), interno: null }
    }
    // Serie y número: «A-4512», «FAC-A 004512», «A8723B3D 2426348482»; o la serie pegada en letras («A4512»).
    const factura = /^(?:FAC-?)?([A-Z0-9]{1,10})[-\s]+0*(\d{1,12})$/.exec(t) ?? /^(?:FAC-?)?([A-Z]{1,4})0*(\d{1,12})$/.exec(t)
    if (factura) {
        return { numero: Number(factura[2]), serie: factura[1] ?? null, uuid: null, recibo: null, interno: null }
    }
    const solo = /^0*(\d{1,12})$/.exec(t)
    if (solo) {
        const numero = Number(solo[1])
        return { numero, serie: null, uuid: null, recibo: numero, interno: null }
    }
    return null
}

/** Número que muestra la API (`NUMERO_FACTURA`): serie y número del DTE, o `#id` sin DTE. */
function numeroFactura(f: Schema<'Factura'>): string {
    return f.fel_serie && f.fel_numero ? `${f.fel_serie} ${f.fel_numero.padStart(6, '0')}` : `#${f.id}`
}

function facturasDelNumero(doc: NumeroDocumento, empresas: number[] | null): Schema<'Factura'>[] {
    return bd.facturas.filter((f) => {
        if (empresas !== null && !empresas.includes(f.empresa_id ?? 1)) {
            return false
        }
        if (doc.uuid) {
            return (f.fel_uuid ?? '').toUpperCase() === doc.uuid
        }
        if (doc.interno !== null) {
            return f.id === doc.interno
        }
        if (doc.numero === null) {
            return false
        }
        const porDte = f.fel_numero !== null && Number(f.fel_numero) === doc.numero && (!doc.serie || (f.fel_serie ?? '').toUpperCase() === doc.serie)
        return porDte || (!doc.serie && f.id_externo === String(doc.numero))
    })
}

function recibosDelNumero(doc: NumeroDocumento, empresas: number[] | null): Schema<'Pago'>[] {
    if (doc.recibo === null) {
        return []
    }
    return bd.pagos.filter(p => p.recibo_numero === doc.recibo && (empresas === null || empresas.includes(p.empresa_id ?? 1)))
}

/**
 * Por qué coincidió (búsqueda avanzada, 16 dic): como `coincidenciasClientes` de la API. Nombre,
 * código, correo, NIT/CUI (`***`), teléfono, dirección y referencia del cliente y de sus servicios
 * (sin tildes y por partes), user_ppp, factura y recibo.
 */
function coincidencias(cliente: Cliente, q: string, permisos: string[], empresas: number[] | null): Coincidencia[] {
    const t = q.trim()
    if (!t) {
        return []
    }
    const n = normalizar(t)
    const lista: Coincidencia[] = []
    const poner = (c: Omit<Coincidencia, 'servicio_id' | 'factura_id'> & Partial<Pick<Coincidencia, 'servicio_id' | 'factura_id'>>) => {
        lista.push({ servicio_id: null, factura_id: null, ...c })
    }
    if (normalizar(cliente.codigo).includes(n)) {
        poner({ campo: 'codigo', etiqueta: 'Código', texto: cliente.codigo })
    }
    if (normalizar(cliente.nombre).includes(n)) {
        poner({ campo: 'nombre', etiqueta: 'Nombre', texto: cliente.nombre })
    }
    if (cliente.email && normalizar(cliente.email).includes(n)) {
        poner({ campo: 'email', etiqueta: 'Correo', texto: cliente.email })
    }
    if (cliente.nit_cui && normalizar(cliente.nit_cui).replace(/[\s-]/g, '') === n.replace(/[\s-]/g, '')) {
        poner({ campo: 'nit_cui', etiqueta: 'NIT/CUI', texto: '***' })
    }
    const digitos = t.replace(/\D/g, '')
    if (digitos.length >= 4) {
        if (cliente.telefono && cliente.telefono.replace(/\D/g, '').includes(digitos)) {
            poner({ campo: 'telefono', etiqueta: 'Teléfono', texto: cliente.telefono })
        }
        if (cliente.movil && cliente.movil.replace(/\D/g, '').includes(digitos)) {
            poner({ campo: 'movil', etiqueta: 'Móvil', texto: cliente.movil })
        }
    }
    if (contienePalabras(cliente.direccion, t)) {
        poner({ campo: 'direccion', etiqueta: 'Dirección', texto: cliente.direccion ?? '' })
    }
    if (contienePalabras(cliente.referencia, t)) {
        poner({ campo: 'referencia', etiqueta: 'Referencia', texto: cliente.referencia ?? '' })
    }
    for (const s of bd.servicios.filter(x => x.cliente_id === cliente.id && (empresas === null || empresas.includes(x.empresa_id)))) {
        const base = { etiqueta: `Servicio ${s.codigo ?? s.id}`, servicio_id: s.id }
        if (contienePalabras(s.direccion, t)) {
            poner({ ...base, campo: 'servicio_direccion', texto: s.direccion ?? '' })
        }
        if (contienePalabras(s.referencia, t)) {
            poner({ ...base, campo: 'servicio_referencia', texto: s.referencia ?? '' })
        }
        if (s.user_ppp && normalizar(s.user_ppp).includes(n)) {
            poner({ ...base, campo: 'user_ppp', texto: s.user_ppp })
        }
        if (s.ipv4 === t) {
            poner({ ...base, campo: 'ip', texto: t })
        }
    }
    const doc = interpretarDocumento(t)
    if (doc && permisos.includes('facturas.ver')) {
        for (const f of facturasDelNumero(doc, empresas).filter(x => x.cliente_id === cliente.id)) {
            poner({ campo: 'factura', etiqueta: 'Factura', texto: numeroFactura(f), factura_id: f.id })
        }
    }
    if (doc && permisos.includes('pagos.ver')) {
        for (const p of recibosDelNumero(doc, empresas).filter(x => x.cliente_id === cliente.id)) {
            poner({ campo: 'recibo', etiqueta: 'Recibo', texto: `Recibo #${p.recibo_numero}` })
        }
    }
    return lista
}

/** `true`/`false` de un query param booleano, o `undefined` si no viene. */
function banderaQuery(solicitud: SolicitudFixture, nombre: string): boolean | undefined {
    const valor = solicitud.query.get(nombre)
    if (valor === 'true' || valor === '1') {
        return true
    }
    return valor === 'false' || valor === '0' ? false : undefined
}

/** Valores de un parámetro que se repite (`zonas=1&zonas=2`) más el de un solo valor. */
function variosQuery(solicitud: SolicitudFixture, varios: string, uno?: string): string[] {
    return [...solicitud.query.getAll(varios), ...(uno ? solicitud.query.getAll(uno) : [])].filter(Boolean)
}

const HOY_GT = () => new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 10)

/** Saldo del auxiliar y días de la factura vencida pendiente más vieja (lo de la fila nueva). */
function cuentaDeFila(cliente: Cliente, permisos: string[]): Pick<Cliente, 'saldo' | 'deuda_dias'> {
    if (!permisos.includes('clientes.estado_cuenta')) {
        return { saldo: null, deuda_dias: null }
    }
    const saldo = estadoCuentaDe(cliente.id).saldo
    const vencidas = bd.facturas.filter(f => f.cliente_id === cliente.id && f.estado === 'vencida')
    const vieja = vencidas.map(f => f.vence_en.slice(0, 10)).sort()[0]
    const deuda = vieja ? Math.max(0, Math.round((Date.parse(HOY_GT()) - Date.parse(vieja)) / 86_400_000)) : null
    return { saldo, deuda_dias: deuda }
}

function resumenServicios(cliente: Cliente, empresas: number[] | null): NonNullable<Cliente['servicios_resumen']> {
    const resumen = { pendiente_instalacion: 0, activo: 0, limitado: 0, suspendido: 0, retirado: 0 }
    for (const s of bd.servicios) {
        if (s.cliente_id === cliente.id && (empresas === null || empresas.includes(s.empresa_id))) {
            resumen[s.estado] += 1
        }
    }
    return resumen
}

/** Método más usado en sus pagos no anulados de los últimos 12 meses (respuesta 4 del PM). */
function metodoHabitual(clienteId: number): string | null {
    const desde = Date.now() - 365 * 86_400_000
    const cuenta = new Map<string, number>()
    for (const p of bd.pagos) {
        if (p.cliente_id === clienteId && p.estado !== 'anulado' && Date.parse(p.created_at) >= desde) {
            cuenta.set(p.metodo, (cuenta.get(p.metodo) ?? 0) + 1)
        }
    }
    return [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/**
 * Igual que `aplicarFiltrosAvanzados` de la API: estado, router, plan, tipo y alta sobre el MISMO
 * servicio; deuda = alguna factura `vencida`; promesa = algún servicio con promesa activa; y los
 * criterios nuevos de la búsqueda avanzada (todos a la vez; dentro de uno, cualquiera de sus valores).
 */
function cumpleFiltrosAvanzados(cliente: Cliente, solicitud: SolicitudFixture, fila: Pick<Cliente, 'saldo' | 'deuda_dias'>): boolean {
    const estados = variosQuery(solicitud, 'estados_servicio', 'estado_servicio')
    const tipos = variosQuery(solicitud, 'tipos_servicio')
    const router = numeroQuery(solicitud, 'router_id')
    const plan = numeroQuery(solicitud, 'plan_id')
    const altaDesde = solicitud.query.get('servicio_alta_desde')
    const altaHasta = solicitud.query.get('servicio_alta_hasta')
    const servicios = bd.servicios.filter(s => s.cliente_id === cliente.id)
    if (estados.length || tipos.length || router !== undefined || plan !== undefined || altaDesde || altaHasta) {
        const alguno = servicios.some((s) => {
            const alta = (s.instalado_en ?? s.created_at).slice(0, 10)
            return (!estados.length || estados.includes(s.estado))
                && (!tipos.length || tipos.includes(s.tipo_servicio ?? 'internet'))
                && (router === undefined || s.router_id === router)
                && (plan === undefined || s.plan_id === plan)
                && (!altaDesde || alta >= altaDesde)
                && (!altaHasta || alta <= altaHasta)
        })
        if (!alguno) {
            return false
        }
    }
    const deuda = banderaQuery(solicitud, 'con_deuda_vencida')
    if (deuda !== undefined && bd.facturas.some(f => f.cliente_id === cliente.id && f.estado === 'vencida') !== deuda) {
        return false
    }
    const promesa = banderaQuery(solicitud, 'con_promesa_activa')
    if (promesa !== undefined && servicios.some(s => s.promesa_activa) !== promesa) {
        return false
    }
    // Localización fiscal (A1): NIT/CUI que no pasó la validación al migrar.
    const invalido = banderaQuery(solicitud, 'nit_cui_invalido')
    if (invalido !== undefined && (cliente.nit_cui_invalido === true) !== invalido) {
        return false
    }
    const direccion = solicitud.query.get('direccion')
    if (direccion) {
        const en = solicitud.query.get('direccion_en') ?? 'ambas'
        const enCliente = en !== 'servicio' && (contienePalabras(cliente.direccion, direccion) || contienePalabras(cliente.referencia, direccion))
        const enServicio = en !== 'cliente' && servicios.some(s => contienePalabras(s.direccion, direccion) || contienePalabras(s.referencia, direccion))
        if (!enCliente && !enServicio) {
            return false
        }
    }
    const zonas = variosQuery(solicitud, 'zonas').map(Number)
    if (zonas.length && !zonas.includes(cliente.zona_id ?? -1)) {
        return false
    }
    const saldoMin = solicitud.query.get('saldo_min')
    const saldoMax = solicitud.query.get('saldo_max')
    const saldo = Number(fila.saldo ?? '0')
    if ((saldoMin && saldo < Number(saldoMin)) || (saldoMax && saldo > Number(saldoMax))) {
        return false
    }
    const diasMin = numeroQuery(solicitud, 'deuda_dias_min')
    const diasMax = numeroQuery(solicitud, 'deuda_dias_max')
    if (diasMin !== undefined || diasMax !== undefined) {
        const d = fila.deuda_dias
        if (d === null || d === undefined || (diasMin !== undefined && d < diasMin) || (diasMax !== undefined && d > diasMax)) {
            return false
        }
    }
    const metodos = variosQuery(solicitud, 'metodos_pago')
    if (metodos.length && !metodos.includes(metodoHabitual(cliente.id) ?? '')) {
        return false
    }
    const correo = banderaQuery(solicitud, 'con_correo')
    if (correo !== undefined && Boolean(cliente.email) !== correo) {
        return false
    }
    const telefono = banderaQuery(solicitud, 'con_telefono')
    if (telefono !== undefined && Boolean(cliente.telefono || cliente.movil) !== telefono) {
        return false
    }
    const desde = solicitud.query.get('cliente_desde')
    const hasta = solicitud.query.get('cliente_hasta')
    const creado = cliente.created_at.slice(0, 10)
    if ((desde && creado < desde) || (hasta && creado > hasta)) {
        return false
    }
    const campo = solicitud.query.get('campo_personalizado')
    if (campo) {
        const valor = (cliente.campos_personalizados ?? {})[campo]
        if (valor === undefined || valor === null || valor === '') {
            return false
        }
        const pedido = solicitud.query.get('campo_valor')
        if (pedido && String(valor).toLowerCase() !== pedido.toLowerCase()) {
            return false
        }
    }
    const empresasPedidas = variosQuery(solicitud, 'empresa_id').map(Number)
    return !empresasPedidas.length || servicios.some(s => empresasPedidas.includes(s.empresa_id))
}

/**
 * La búsqueda de `GET /clientes`, `/clientes/contar` y `/clientes/exportar`: mismos filtros, filas
 * con lo de la búsqueda avanzada (`coincidencias`, `servicios_resumen`, `saldo`, `deuda_dias`) y la
 * factura exacta cuando el texto es una sola factura.
 */
function buscarClientes(solicitud: SolicitudFixture): { filas: Cliente[], facturaExacta: Schema<'FacturaExactaCliente'> | null } {
    const q = (solicitud.query.get('q') ?? '').trim()
    const zona = numeroQuery(solicitud, 'zona_id')
    const responsable = numeroQuery(solicitud, 'responsable_pago_id')
    const permisos = (solicitud.token ? usuariosPorToken[solicitud.token]?.permisos : undefined) ?? []
    // Multiempresa (A1): clientes con algún servicio en la empresa, o sin servicios.
    const empresas = empresasDeLista(solicitud)
    const filas = bd.clientes
        .filter((cliente) => {
            const suyos = bd.servicios.filter(s => s.cliente_id === cliente.id)
            return empresas === null || !suyos.length || suyos.some(s => empresas.includes(s.empresa_id))
        })
        .filter(cliente => zona === undefined || cliente.zona_id === zona)
        .filter(cliente => responsable === undefined || cliente.responsable_pago_id === responsable)
        .map((cliente) => {
            const fila: Cliente = { ...cliente, servicios_resumen: resumenServicios(cliente, empresas), ...cuentaDeFila(cliente, permisos) }
            if (q) {
                fila.coincidencias = coincidencias(cliente, q, permisos, empresas)
            }
            return fila
        })
        .filter(fila => !q || (fila.coincidencias ?? []).length > 0)
        .filter(fila => cumpleFiltrosAvanzados(fila, solicitud, fila))
        .sort((a, b) => b.id - a.id)
    const doc = q ? interpretarDocumento(q) : null
    const facturas = doc && permisos.includes('facturas.ver') ? facturasDelNumero(doc, empresas) : []
    const unica = facturas.length === 1 ? facturas[0] : undefined
    const facturaExacta = unica ? { id: unica.id, numero: numeroFactura(unica), cliente_id: unica.cliente_id } : null
    return { filas, facturaExacta }
}

export const rutasClientes: RutasFixture = {
    'GET /api/v1/clientes': conPermiso('clientes.ver', (solicitud) => {
        const { filas, facturaExacta } = buscarClientes(solicitud)
        const primera = !solicitud.query.get('cursor')
        const extra = solicitud.query.get('q') && primera ? { factura_exacta: facturaExacta } : {}
        if (solicitud.query.get('posibles_duplicados') === 'true') {
            // Como A1 (respuesta 4 del PM): grupos con el mismo DPI o NIT, seguidos; solo lee, nunca une.
            const documento = (c: Schema<'Cliente'>) => (c.nit_cui ?? '').replace(/[\s-]/g, '').toUpperCase()
            const grupos = new Map<string, number[]>()
            for (const c of bd.clientes) {
                const clave = documento(c)
                if (clave && clave !== 'CF') {
                    grupos.set(clave, [...(grupos.get(clave) ?? []), c.id])
                }
            }
            const conGrupo = filas
                .filter(c => (grupos.get(documento(c)) ?? []).length > 1)
                .map((c) => {
                    const ids = [...(grupos.get(documento(c)) ?? [])].sort((a, b) => a - b)
                    return { ...c, duplicado: { grupo_id: ids[0] ?? c.id, clientes: ids } }
                })
                .sort((a, b) => a.duplicado.grupo_id - b.duplicado.grupo_id || a.id - b.id)
            const pagina: Schema<'PaginaClientes'> = { ...paginar(conGrupo, solicitud), ...extra }
            return { status: 200, cuerpo: pagina }
        }
        const pagina: Schema<'PaginaClientes'> = { ...paginar(filas, solicitud), ...extra }
        return { status: 200, cuerpo: pagina }
    }),

    /** «Ver 37 clientes»: los mismos filtros sin traer filas (`contarClientes` de A1). */
    'GET /api/v1/clientes/contar': conPermiso('clientes.ver', (solicitud) => {
        const sinCuenta = ['saldo_min', 'saldo_max', 'deuda_dias_min', 'deuda_dias_max'].some(p => solicitud.query.has(p))
        const permisos = (solicitud.token ? usuariosPorToken[solicitud.token]?.permisos : undefined) ?? []
        if (sinCuenta && !permisos.includes('clientes.estado_cuenta')) {
            return problema(403, 'Sin permiso', 'Falta el permiso clientes.estado_cuenta.')
        }
        let { filas } = buscarClientes(solicitud)
        if (solicitud.query.get('posibles_duplicados') === 'true') {
            const documento = (c: Schema<'Cliente'>) => (c.nit_cui ?? '').replace(/[\s-]/g, '').toUpperCase()
            filas = filas.filter(c => documento(c) && documento(c) !== 'CF' && bd.clientes.filter(o => documento(o) === documento(c)).length > 1)
        }
        const conteo: Schema<'ConteoClientes'> = { total: filas.length }
        return { status: 200, cuerpo: conteo }
    }),

    /**
     * Como `ExportarClientes` (A1): CSV con las columnas pedidas (nunca contraseñas PPPoE), queda en
     * la bitácora con los criterios y el número de filas. En fixtures el XLSX también sale como CSV.
     */
    'GET /api/v1/clientes/exportar': conPermiso('clientes.exportar', (solicitud) => {
        const { filas } = buscarClientes(solicitud)
        if (filas.length > 20_000) {
            return problemaTipado(422, 'exportacion_muy_grande', 'Exportación muy grande', 'Son más de 20,000 clientes: afina los criterios.')
        }
        const columnas = solicitud.query.getAll('columnas')
        const elegidas = columnas.length ? columnas : ['codigo', 'nombre', 'telefono', 'direccion', 'zona', 'servicios', 'saldo', 'deuda_dias']
        const valor = (c: Cliente, columna: string): string => {
            if (columna === 'zona') {
                return bd.zonas.find(z => z.id === c.zona_id)?.nombre ?? ''
            }
            if (columna === 'servicios') {
                return Object.entries(c.servicios_resumen ?? {}).filter(([, n]) => n > 0).map(([e, n]) => `${e}: ${n}`).join('; ')
            }
            if (columna === 'cliente_desde') {
                return c.created_at.slice(0, 10)
            }
            const dato = (c as unknown as Record<string, unknown>)[columna]
            return dato === null || dato === undefined ? '' : String(dato)
        }
        const csv = [elegidas.join(','), ...filas.map(c => elegidas.map(col => `"${valor(c, col).replace(/"/g, '""')}"`).join(','))].join('\n')
        const formato = solicitud.query.get('formato') ?? 'xlsx'
        registrarAccion(solicitud, 'clientes.exportar', { tipo: 'cliente', id: 0 }, { formato, columnas: elegidas, filas: filas.length })
        return {
            status: 200,
            cuerpo: new TextEncoder().encode(csv),
            contentType: formato === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            headers: { 'Content-Disposition': `attachment; filename="clientes.${formato}"`, 'X-Filas': String(filas.length) },
        }
    }),

    'GET /api/v1/clientes/:id': conPermiso('clientes.ver', (solicitud) => {
        const cliente = bd.clientes.find(c => c.id === idDe(solicitud))
        return cliente ? { status: 200, cuerpo: cliente } : noEncontrado('el cliente')
    }),

    /** Como `VincularTelegramCliente` (A1): chat id con signo y hasta 20 dígitos; repetir no cambia nada. */
    'POST /api/v1/clientes/:id/vincular-telegram': conPermiso('clientes.vincular_telegram', (solicitud) => {
        const cliente = bd.clientes.find(c => c.id === idDe(solicitud))
        if (!cliente) {
            return noEncontrado('el cliente')
        }
        const chat = String(cuerpoObjeto(solicitud).chat_id ?? '')
        if (!/^-?\d{1,20}$/.test(chat)) {
            return datosInvalidos([{ field: 'chat_id', message: 'El chat id no es válido', rule: 'regex' }])
        }
        cliente.telegram_chat_id = chat
        cliente.version += 1
        registrarAccion(solicitud, 'clientes.vincular_telegram', { tipo: 'cliente', id: cliente.id }, { chat_id: '***' })
        return { status: 200, cuerpo: cliente }
    }),

    'POST /api/v1/clientes/:id/desvincular-telegram': conPermiso('clientes.desvincular_telegram', (solicitud) => {
        const cliente = bd.clientes.find(c => c.id === idDe(solicitud))
        if (!cliente) {
            return noEncontrado('el cliente')
        }
        if (cliente.telegram_chat_id) {
            cliente.telegram_chat_id = null
            cliente.version += 1
            registrarAccion(solicitud, 'clientes.desvincular_telegram', { tipo: 'cliente', id: cliente.id }, {})
        }
        return { status: 200, cuerpo: cliente }
    }),

    'GET /api/v1/clientes/:id/dependientes': conPermiso('clientes.ver', (solicitud) => {
        const id = idDe(solicitud)
        if (!bd.clientes.some(c => c.id === id)) {
            return noEncontrado('el cliente')
        }
        const filas = bd.clientes
            .filter(c => c.responsable_pago_id === id)
            .sort((a, b) => a.nombre.localeCompare(b.nombre) || a.id - b.id)
            .map(dependiente)
        return { status: 200, cuerpo: paginar(filas, solicitud) }
    }),

    /** Como `AsignarResponsablePago` (A1): un solo nivel, sin ciclos; repetir el mismo no cambia nada. */
    'POST /api/v1/clientes/:id/responsable-pago': conPermiso('clientes.asignar_responsable_pago', conIdempotencia((solicitud) => {
        const id = idDe(solicitud)
        const cliente = bd.clientes.find(c => c.id === id)
        const cuerpo = cuerpoObjeto(solicitud)
        const responsableId = cuerpo.responsable_id
        if (typeof responsableId !== 'number' || !Number.isInteger(responsableId) || responsableId < 1) {
            return datosInvalidos([{ field: 'responsable_id', message: 'Elige el cliente responsable', rule: 'required' }])
        }
        const motivo = errorMotivo(cuerpo)
        if (motivo.length) {
            return datosInvalidos(motivo)
        }
        if (id === responsableId) {
            return responsableInvalido('Un cliente no puede ser su propio responsable de pago')
        }
        if (!cliente) {
            return noEncontrado('el cliente')
        }
        const responsable = bd.clientes.find(c => c.id === responsableId)
        if (!responsable) {
            return responsableInvalido(`El cliente ${responsableId} no existe`)
        }
        if (cliente.responsable_pago_id === responsableId) {
            return { status: 200, cuerpo: cliente }
        }
        if (responsable.responsable_pago_id !== null && responsable.responsable_pago_id !== undefined) {
            return responsableInvalido(`El cliente ${responsableId} tiene a su vez un responsable de pago; solo se admite un nivel`)
        }
        if (bd.clientes.some(c => c.responsable_pago_id === cliente.id)) {
            return responsableInvalido(`El cliente ${cliente.id} es responsable de pago de otros clientes y no puede tener responsable`)
        }
        Object.assign(cliente, { responsable_pago_id: responsable.id, responsable_pago_nombre: responsable.nombre, version: cliente.version + 1, updated_at: ahora() })
        registrarAccion(solicitud, 'clientes.asignar_responsable_pago', { tipo: 'cliente', id: cliente.id }, cuerpo)
        return { status: 200, cuerpo: cliente }
    })),

    'POST /api/v1/clientes/:id/quitar-responsable-pago': conPermiso('clientes.quitar_responsable_pago', conIdempotencia((solicitud) => {
        const cliente = bd.clientes.find(c => c.id === idDe(solicitud))
        if (!cliente) {
            return noEncontrado('el cliente')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const motivo = errorMotivo(cuerpo)
        if (motivo.length) {
            return datosInvalidos(motivo)
        }
        if (cliente.responsable_pago_id === null || cliente.responsable_pago_id === undefined) {
            return { status: 200, cuerpo: cliente }
        }
        Object.assign(cliente, { responsable_pago_id: null, responsable_pago_nombre: null, version: cliente.version + 1, updated_at: ahora() })
        registrarAccion(solicitud, 'clientes.quitar_responsable_pago', { tipo: 'cliente', id: cliente.id }, cuerpo)
        return { status: 200, cuerpo: cliente }
    })),

    'GET /api/v1/clientes/:id/estado-cuenta': conPermiso('clientes.estado_cuenta', (solicitud) => {
        const id = idDe(solicitud)
        const cliente = bd.clientes.find(c => c.id === id)
        return cliente ? { status: 200, cuerpo: estadoCuentaDe(cliente.id, numeroQuery(solicitud, 'empresa_id')) } : noEncontrado('el cliente')
    }),

    'POST /api/v1/clientes': conPermiso('clientes.crear', conIdempotencia((solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const errores = validar(cuerpo)
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const momento = ahora()
        const id = siguienteId(bd.clientes)
        const cliente: Cliente = {
            ...aplicar(VACIO, cuerpo),
            id,
            codigo: codigoCliente(id),
            telegram_chat_id: null,
            version: 1,
            created_at: momento,
            updated_at: momento,
        }
        bd.clientes.push(cliente)
        registrarAccion(solicitud, 'clientes.crear', { tipo: 'cliente', id: cliente.id }, cuerpo)
        return { status: 201, cuerpo: cliente }
    })),

    /**
     * Como `VerificarNitCliente` (A1, Iris 0.14.1): una persona del panel confirma el NIT con el
     * documento o la consulta SAT. 422 `nit_no_verificable` sin un NIT válido; 409 si cambió la versión.
     */
    'POST /api/v1/clientes/:id/verificar-nit': conPermiso('clientes.verificar_nit', (solicitud) => {
        const cliente = bd.clientes.find(c => c.id === idDe(solicitud))
        if (!cliente) {
            return noEncontrado('el cliente')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        const errores: NonNullable<Problem['errors']> = []
        if (cuerpo.metodo !== 'documento' && cuerpo.metodo !== 'consulta_sat') {
            errores.push({ field: 'metodo', message: 'Uno de: documento, consulta_sat', rule: 'enum' })
        }
        if (typeof cuerpo.version !== 'number') {
            errores.push({ field: 'version', message: 'La versión es obligatoria', rule: 'required' })
        }
        if (errores.length) {
            return datosInvalidos(errores)
        }
        if (cuerpo.version !== cliente.version) {
            return problemaTipado(409, 'conflicto_version', 'Conflicto de versión', `El cliente ${cliente.id} cambió desde que lo leíste; vuelve a cargarlo`)
        }
        if (cliente.tipo_documento_fiscal !== 'nit' || !cliente.nit_cui || !nitValido(cliente.nit_cui)) {
            return problemaTipado(422, 'nit_no_verificable', 'Regla de negocio', 'El cliente no tiene un NIT válido (tipo nit con dígito verificador)')
        }
        const usuario = solicitud.token ? usuariosPorToken[solicitud.token] : undefined
        const momento = ahora()
        Object.assign(cliente, {
            nit_verificado_en: momento,
            nit_verificado_por: usuario?.id ?? null,
            nit_verificado_por_nombre: usuario?.nombre ?? null,
            version: cliente.version + 1,
            updated_at: momento,
        })
        registrarAccion(solicitud, 'clientes.verificar_nit', { tipo: 'cliente', id: cliente.id }, cuerpo)
        const respuesta: Schema<'NitVerificado'> = {
            cliente_id: cliente.id,
            nit_verificado_en: momento,
            nit_verificado_por: usuario?.id ?? 0,
            version: cliente.version,
        }
        return { status: 200, cuerpo: respuesta }
    }),

    'PUT /api/v1/clientes/:id': conPermiso('clientes.editar', (solicitud) => {
        const indice = bd.clientes.findIndex(c => c.id === idDe(solicitud))
        const actual = bd.clientes[indice]
        if (!actual) {
            return noEncontrado('el cliente')
        }
        const cuerpo = cuerpoObjeto(solicitud)
        if (cuerpo.version !== actual.version) {
            return versionCambiada()
        }
        const errores = validar(cuerpo, actual)
        if (errores.length) {
            return datosInvalidos(errores)
        }
        const editado: Cliente = {
            ...actual,
            ...aplicar(actual, cuerpo),
            version: actual.version + 1,
            updated_at: ahora(),
        }
        // Iris 0.14.1: como el trigger `core.borrar_nit_verificado`, un NIT que cambia deja de estar verificado.
        if (editado.nit_cui !== actual.nit_cui) {
            Object.assign(editado, { nit_verificado_en: null, nit_verificado_por: null, nit_verificado_por_nombre: null })
        }
        bd.clientes[indice] = editado
        registrarAccion(solicitud, 'clientes.editar', { tipo: 'cliente', id: editado.id }, cuerpo)
        return { status: 200, cuerpo: editado }
    }),
}
