import { descifrar } from '#shared/cifrado'
import { ValidacionFallida } from '#shared/errores'
import { FORMATO_UUID } from '#shared/uuid_v7'
import { normalizarTelefono } from '#core/telefonos'
import { paresPorServidor } from '#core/directorio/alcance'
import { pasoCircuito, registrarResultado, type ResultadoIntento } from '#core/directorio/circuito'
import { FalloConexion, llamarDueno, type RespuestaDueno } from '#core/directorio/cliente_http'
import {
    buscarComoDueno,
    leerComoDueno,
    type EmpresaDirectorio,
    type FilaDueno,
} from '#core/directorio/dueno'
import {
    ClienteFueraDeEmpresaDirectorio,
    ClienteNoEncontradoDirectorio,
    NIVEL_TOPE_API,
    RechazoDirectorio,
    ServidorNoDisponible,
    esNivel,
    nivelMenor,
    rangoNivel,
    type EstadoServidor,
    type MotivoServidor,
    type Nivel,
} from '#core/directorio/errores'
import type { PersonaDirectorio } from '#core/directorio/persona'
import { contratoCompatible, servidoresVivos, type FilaServidor } from '#core/directorio/servidores'
import { CONTRATO_DIRECTORIO_FUERA_DE_EMPRESA } from '#core/directorio/ajustes'
import { contratoAdmite } from '#integraciones/iris/configuracion'

/**
 * Búsqueda y lectura repartidas del Argos directorio (contrato Iris 0.20.0 §16.4, §16.5 y §16.9). No
 * escribe nada: devuelve la respuesta y lo que la acción debe registrar (auditoría y marcas de
 * `sin_acceso`). Las consultas van en paralelo, 1 s para conectar y 2 s por servidor; la búsqueda
 * completa responde en 2,5 s como mucho. Un servidor que falla nunca hace fallar la búsqueda.
 */

/** Tope de toda la búsqueda (§16.8). */
export const TOPE_BUSQUEDA_MS = 2_500
/** Margen para armar la respuesta y auditar dentro del tope. */
const MARGEN_MS = 250

export interface EstadoConsulta {
    estado: EstadoServidor
    motivo: MotivoServidor | null
}

/** Marca persistente que deja una respuesta (`sin_acceso` o `incompatible`). */
export interface MarcaServidor {
    servidor_id: number
    sin_acceso_motivo?: 'credencial_revocada' | 'no_expuesto' | 'uid_cambiado'
    uid_rechazado?: string | null
    contrato_directorio?: string
}

/* ------------------------------------------------------------------ validación */

/** `q` según §16.4: se recorta; de 3 a 100 caracteres, sin caracteres de control. */
function validarQ(valor: unknown, errores: Array<{ field: string; rule: string; message: string }>): string {
    if (typeof valor !== 'string') {
        errores.push({ field: 'q', rule: 'min_length', message: 'q es obligatorio: de 3 a 100 caracteres' })
        return ''
    }
    const q = valor.trim()
    const largo = [...q].length
    if (largo < 3) errores.push({ field: 'q', rule: 'min_length', message: 'q lleva al menos 3 caracteres' })
    else if (largo > 100) {
        errores.push({ field: 'q', rule: 'max_length', message: 'q lleva como mucho 100 caracteres' })
    }
    // eslint-disable-next-line no-control-regex
    else if (/[\u0000-\u001F\u007F-\u009F]/.test(q)) {
        errores.push({ field: 'q', rule: 'sin_control', message: 'q no lleva caracteres de control' })
    }
    return q
}

function enteroPositivo(valor: unknown): number | null {
    if (typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0) return valor
    if (typeof valor === 'string' && /^[1-9]\d{0,17}$/.test(valor) && Number.isSafeInteger(Number(valor))) {
        return Number(valor)
    }
    return null
}

export interface PeticionBusqueda {
    q: string
    servidores: number[] | null
    limite: number
}

export function validarBusqueda(cuerpo: unknown): PeticionBusqueda {
    const c = (typeof cuerpo === 'object' && cuerpo !== null ? cuerpo : {}) as Record<string, unknown>
    const errores: Array<{ field: string; rule: string; message: string }> = []
    const q = validarQ(c.q, errores)
    let servidores: number[] | null = null
    if (c.servidores !== undefined && c.servidores !== null) {
        const lista = Array.isArray(c.servidores) ? c.servidores.map(enteroPositivo) : null
        if (!lista || lista.some((x) => x === null) || lista.length > 20) {
            errores.push({
                field: 'servidores',
                rule: 'array',
                message: 'Ids enteros positivos, como mucho 20',
            })
        } else if (new Set(lista).size !== lista.length) {
            errores.push({ field: 'servidores', rule: 'distinct', message: 'Sin repetir servidores' })
        } else {
            servidores = lista as number[]
        }
    }
    let limite = 20
    if (c.limite !== undefined && c.limite !== null) {
        const n = typeof c.limite === 'number' ? c.limite : Number.NaN
        if (!Number.isInteger(n) || n < 1 || n > 20) {
            errores.push({ field: 'limite', rule: 'range', message: 'limite es un entero de 1 a 20' })
        } else limite = n
    }
    if (errores.length > 0) throw new ValidacionFallida(errores)
    return { q, servidores, limite }
}

export interface PeticionLectura {
    servidor_uid: string | null
    servidor_id: number | null
    empresa_id: number
    cliente_id: number
    nivel: 'basica' | 'servicios'
}

export function validarLectura(cuerpo: unknown): PeticionLectura {
    const c = (typeof cuerpo === 'object' && cuerpo !== null ? cuerpo : {}) as Record<string, unknown>
    const errores: Array<{ field: string; rule: string; message: string }> = []
    const tieneUid = c.servidor_uid !== undefined && c.servidor_uid !== null
    const tieneId = c.servidor_id !== undefined && c.servidor_id !== null
    let servidorUid: string | null = null
    let servidorId: number | null = null
    if (tieneUid === tieneId) {
        errores.push({
            field: 'servidor_uid',
            rule: 'uno_de_dos',
            message: 'Lleva servidor_uid o servidor_id (uno de los dos)',
        })
    } else if (tieneUid) {
        if (typeof c.servidor_uid !== 'string' || !FORMATO_UUID.test(c.servidor_uid)) {
            errores.push({ field: 'servidor_uid', rule: 'uuid', message: 'servidor_uid es un UUID' })
        } else servidorUid = c.servidor_uid.toLowerCase()
    } else {
        servidorId = enteroPositivo(c.servidor_id)
        if (servidorId === null) {
            errores.push({ field: 'servidor_id', rule: 'entero', message: 'Entero positivo' })
        }
    }
    const empresaId = enteroPositivo(c.empresa_id)
    if (empresaId === null) errores.push({ field: 'empresa_id', rule: 'entero', message: 'Entero positivo' })
    const clienteId = enteroPositivo(c.cliente_id)
    if (clienteId === null) errores.push({ field: 'cliente_id', rule: 'entero', message: 'Entero positivo' })
    if (c.nivel !== 'basica' && c.nivel !== 'servicios') {
        errores.push({ field: 'nivel', rule: 'enum', message: 'nivel es basica o servicios' })
    }
    if (errores.length > 0) throw new ValidacionFallida(errores)
    return {
        servidor_uid: servidorUid,
        servidor_id: servidorId,
        empresa_id: empresaId!,
        cliente_id: clienteId!,
        nivel: c.nivel as 'basica' | 'servicios',
    }
}

/* ------------------------------------------------------------------ actor declarado */

export function actorParaDueno(persona: PersonaDirectorio) {
    return {
        usuario_id: persona.usuarioId,
        nombre: persona.nombre,
        via: persona.actorIris ? { sistema: 'iris' as const, actor: persona.actorIris } : null,
    }
}

/* ------------------------------------------------------------------ clasificación */

function tipoProblema(cuerpo: unknown): string | null {
    const tipo = (cuerpo as { type?: unknown } | null)?.type
    return typeof tipo === 'string' ? tipo.replace(/^urn:argosisp:problema:/, '') : null
}

interface Clasificada extends EstadoConsulta {
    marca?: MarcaServidor
    /**
     * Un `4xx` de negocio del dueño (`404 cliente_no_encontrado`, `403 empresa_no_permitida`, `422
     * validacion`…): el dueño respondió, así que para el circuito es una respuesta sana (§16.9). Quien llama
     * decide qué hacer con el cuerpo.
     */
    negocio?: true
}

/** Estado de un servidor según la respuesta (§16.9); `ok` solo con `200` y el uid guardado. */
export function clasificarRespuesta(servidor: FilaServidor, r: RespuestaDueno): Clasificada {
    const contrato = r.cabeceras['x-directorio-contrato'] ?? null
    if (
        (r.status === 422 && tipoProblema(r.cuerpo) === 'contrato_incompatible') ||
        (contrato && !contratoCompatible(contrato))
    ) {
        return {
            estado: 'incompatible',
            motivo: 'version',
            marca:
                contrato && !contratoCompatible(contrato)
                    ? { servidor_id: servidor.id, contrato_directorio: contrato }
                    : undefined,
        }
    }
    if (r.status === 401) {
        return {
            estado: 'sin_acceso',
            motivo: 'credencial_revocada',
            marca: { servidor_id: servidor.id, sin_acceso_motivo: 'credencial_revocada' },
        }
    }
    if (r.status === 403 && tipoProblema(r.cuerpo) === 'directorio_no_expuesto') {
        return {
            estado: 'sin_acceso',
            motivo: 'no_expuesto',
            marca: { servidor_id: servidor.id, sin_acceso_motivo: 'no_expuesto' },
        }
    }
    if (r.status === 429) return { estado: 'sin_respuesta', motivo: 'limite' }
    if (r.status >= 400 && r.status < 500) {
        // 4xx de negocio (403 empresa_no_permitida, 404…): lo resuelve quien llama; el dueño sí respondió
        return { estado: 'sin_respuesta', motivo: 'error', negocio: true }
    }
    if (r.status !== 200) return { estado: 'sin_respuesta', motivo: 'error' }
    const cuerpoUid = (r.cuerpo as { servidor_uid?: unknown } | null)?.servidor_uid
    const cabeceraUid = r.cabeceras['x-directorio-servidor-uid']
    const esperado = servidor.servidor_uid
    const recibido = typeof cuerpoUid === 'string' ? cuerpoUid.toLowerCase() : null
    if (!esperado || recibido !== esperado || (cabeceraUid ?? '').toLowerCase() !== esperado) {
        return {
            estado: 'sin_acceso',
            motivo: 'uid_cambiado',
            marca: {
                servidor_id: servidor.id,
                sin_acceso_motivo: 'uid_cambiado',
                uid_rechazado: recibido && FORMATO_UUID.test(recibido) ? recibido : null,
            },
        }
    }
    return { estado: 'ok', motivo: null }
}

/** Estado sin llamar: marcas guardadas (sin acceso, versión) o circuito abierto. */
async function estadoPrevio(servidor: FilaServidor): Promise<EstadoConsulta | null> {
    if (servidor.sin_acceso_motivo) return { estado: 'sin_acceso', motivo: servidor.sin_acceso_motivo }
    if (!contratoCompatible(servidor.contrato_directorio)) {
        return { estado: 'incompatible', motivo: 'version' }
    }
    if ((await pasoCircuito(servidor.id)) === 'en_pausa') {
        return { estado: 'en_pausa', motivo: 'circuito_abierto' }
    }
    return null
}

/** Un estado de consulta real como resultado de intento (`en_pausa` no sale de una llamada). */
export function estadoComoResultado(estado: EstadoServidor): ResultadoIntento {
    return estado === 'en_pausa' ? 'sin_respuesta' : estado
}

/** Llama al dueño y clasifica; registra el resultado en el circuito. */
async function llamarYClasificar(
    servidor: FilaServidor,
    ruta: string,
    cuerpo: unknown,
): Promise<{ clasificada: Clasificada; respuesta: RespuestaDueno | null }> {
    let respuesta: RespuestaDueno | null = null
    let clasificada: Clasificada
    try {
        respuesta = await llamarDueno({
            urlBase: servidor.url_base!,
            ruta,
            metodo: 'POST',
            credencial: descifrar(servidor.credencial_cifrada!),
            secreto: descifrar(servidor.secreto_firma_cifrado!),
            cuerpo,
        })
        clasificada = clasificarRespuesta(servidor, respuesta)
    } catch (error) {
        clasificada = {
            estado: 'sin_respuesta',
            motivo: error instanceof FalloConexion && error.tipo === 'timeout' ? 'timeout' : 'error',
        }
    }
    // §16.9: solo cuentan como fallo sin conexión, timeout, 5xx y 429; un 4xx de negocio cierra el circuito
    await registrarResultado(servidor.id, {
        resultado: clasificada.negocio ? 'error_negocio' : estadoComoResultado(clasificada.estado),
        motivo: clasificada.negocio ? null : clasificada.motivo,
        problema: clasificada.negocio && respuesta ? tipoProblema(respuesta.cuerpo) : null,
        origen: ruta === '/servidor/buscar' ? 'busqueda' : 'lectura',
        contrato: respuesta?.cabeceras['x-directorio-contrato'] ?? null,
    }).catch(() => {})
    return { clasificada, respuesta }
}

/* ------------------------------------------------------------------ búsqueda */

export interface FilaDirectorio {
    servidor_id: number
    servidor_uid: string
    empresa: EmpresaDirectorio
    cliente_id: number
    codigo: string
    nombre: string
    tipo: 'persona' | 'empresa'
    estado_general: string
    servicios_total: number
    servicios_total_cliente: number
    zona: { id: number; nombre: string } | null
    municipio: string | null
    telefono_final: string | null
    coincidencia: 'nombre' | 'telefono' | 'codigo'
    grupo: number | null
    grupo_tipo: 'misma_ficha' | 'misma_persona' | 'misma_empresa' | 'posible' | null
}

export interface ServidorRespuesta {
    id: number
    servidor_uid: string | null
    nombre: string
    propio: boolean
    estado: EstadoServidor
    motivo: MotivoServidor | null
    resultados: number | null
    truncado: boolean
}

export interface ResultadoBusqueda {
    respuesta: { data: FilaDirectorio[]; servidores: ServidorRespuesta[]; completa: boolean }
    tipoQ: 'nombre' | 'telefono' | 'codigo'
    marcas: MarcaServidor[]
}

/** Toma solo los campos de §16.4 de una fila del dueño (C6: nada más pasa, ni las huellas). */
function filaSegura(servidor: FilaServidor, f: unknown): FilaDirectorio | null {
    const x = (typeof f === 'object' && f !== null ? f : {}) as Record<string, unknown>
    const empresa = (x.empresa ?? {}) as Record<string, unknown>
    const empresaId = enteroPositivo(empresa.id)
    const clienteId = enteroPositivo(x.cliente_id)
    if (!empresaId || !clienteId || typeof x.nombre !== 'string') return null
    const zona = x.zona as { id?: unknown; nombre?: unknown } | null | undefined
    const coincidencia =
        x.coincidencia === 'telefono' || x.coincidencia === 'codigo' ? x.coincidencia : 'nombre'
    return {
        servidor_id: servidor.id,
        servidor_uid: servidor.servidor_uid!,
        empresa: {
            id: empresaId,
            nombre: typeof empresa.nombre === 'string' ? empresa.nombre : '',
            es_demo: empresa.es_demo === true,
        },
        cliente_id: clienteId,
        codigo: typeof x.codigo === 'string' ? x.codigo : '',
        nombre: x.nombre,
        tipo: x.tipo === 'empresa' ? 'empresa' : 'persona',
        estado_general: typeof x.estado_general === 'string' ? x.estado_general : 'sin_servicios',
        servicios_total: Number.isInteger(x.servicios_total) ? (x.servicios_total as number) : 0,
        servicios_total_cliente: Number.isInteger(x.servicios_total_cliente)
            ? (x.servicios_total_cliente as number)
            : 0,
        zona:
            zona && enteroPositivo(zona.id) && typeof zona.nombre === 'string'
                ? { id: enteroPositivo(zona.id)!, nombre: zona.nombre }
                : null,
        municipio: typeof x.municipio === 'string' ? x.municipio : null,
        telefono_final:
            typeof x.telefono_final === 'string' && /^\d{4}$/.test(x.telefono_final)
                ? x.telefono_final
                : null,
        coincidencia,
        grupo: null,
        grupo_tipo: null,
    }
}

function deFilaDueno(servidor: FilaServidor, f: FilaDueno): FilaDirectorio {
    return filaSegura(servidor, f)!
}

interface ConsultaServidor {
    servidor: FilaServidor
    estado: EstadoConsulta
    filas: FilaDirectorio[]
    truncado: boolean
    marca?: MarcaServidor
    respondio: boolean
}

function conTope<T>(promesa: Promise<T>, ms: number, alVencer: () => T): Promise<T> {
    return new Promise((resolver) => {
        const timer = setTimeout(() => resolver(alVencer()), Math.max(ms, 0))
        promesa.then(
            (valor) => {
                clearTimeout(timer)
                resolver(valor)
            },
            () => {
                clearTimeout(timer)
                resolver(alVencer())
            },
        )
    })
}

async function buscarEnServidor(
    servidor: FilaServidor,
    empresas: number[],
    peticion: PeticionBusqueda,
    persona: PersonaDirectorio,
): Promise<ConsultaServidor> {
    if (empresas.length === 0) {
        return {
            servidor,
            estado: { estado: 'ok', motivo: null },
            filas: [],
            truncado: false,
            respondio: true,
        }
    }
    if (servidor.propio) {
        const r = await buscarComoDueno({ q: peticion.q, empresas, limite: peticion.limite })
        await registrarResultado(servidor.id, { resultado: 'ok', motivo: null, origen: 'busqueda' }).catch(
            () => {},
        )
        return {
            servidor,
            estado: { estado: 'ok', motivo: null },
            filas: r.data.map((f) => deFilaDueno(servidor, f)),
            truncado: r.truncado,
            respondio: true,
        }
    }
    const previo = await estadoPrevio(servidor)
    if (previo) return { servidor, estado: previo, filas: [], truncado: false, respondio: false }
    const { clasificada, respuesta } = await llamarYClasificar(servidor, '/servidor/buscar', {
        q: peticion.q,
        empresas,
        limite: peticion.limite,
        actor: actorParaDueno(persona),
    })
    if (clasificada.estado !== 'ok' || !respuesta) {
        return {
            servidor,
            estado: clasificada,
            filas: [],
            truncado: false,
            marca: clasificada.marca,
            respondio: false,
        }
    }
    const cuerpo = respuesta.cuerpo as { data?: unknown; truncado?: unknown }
    const permitidas = new Set(empresas)
    const filas = (Array.isArray(cuerpo.data) ? cuerpo.data : [])
        .map((f) => filaSegura(servidor, f))
        .filter((f): f is FilaDirectorio => f !== null && permitidas.has(f.empresa.id))
        .slice(0, peticion.limite)
    return { servidor, estado: clasificada, filas, truncado: cuerpo.truncado === true, respondio: true }
}

/** Empresas a consultar en un servidor: las del alcance ∩ lo que expone el dueño (∩ token en el propio). */
function empresasDelServidor(
    servidor: FilaServidor,
    pares: Array<{ empresa_id: number }>,
    persona: PersonaDirectorio,
) {
    const expuestas = new Set(servidor.empresas.map((e) => e.id))
    return pares
        .map((p) => p.empresa_id)
        .filter((id) => expuestas.has(id))
        .filter((id) => !servidor.propio || persona.empresasPropio.includes(id))
}

/** Orden de §16.4: exactas primero; las filas de un mismo grupo juntas; `misma_ficha` numerado. */
export function ordenarYAgrupar(
    filas: FilaDirectorio[],
    ordenServidor: Map<number, number>,
): FilaDirectorio[] {
    const rango = (f: FilaDirectorio) => (f.coincidencia === 'nombre' ? 1 : 0)
    const base = filas
        .map((f, i) => ({ f, i }))
        .sort(
            (a, b) =>
                rango(a.f) - rango(b.f) ||
                (ordenServidor.get(a.f.servidor_id) ?? 0) - (ordenServidor.get(b.f.servidor_id) ?? 0) ||
                a.i - b.i,
        )
        .map((x) => x.f)
    const grupos = new Map<string, FilaDirectorio[]>()
    for (const f of base) {
        const k = `${f.servidor_uid}:${f.cliente_id}`
        const lista = grupos.get(k) ?? []
        lista.push(f)
        grupos.set(k, lista)
    }
    const salida: FilaDirectorio[] = []
    const emitidos = new Set<string>()
    let numero = 0
    for (const f of base) {
        const k = `${f.servidor_uid}:${f.cliente_id}`
        if (emitidos.has(k)) continue
        emitidos.add(k)
        const lista = grupos.get(k)!
        if (lista.length > 1) {
            numero += 1
            for (const x of lista) salida.push({ ...x, grupo: numero, grupo_tipo: 'misma_ficha' })
        } else {
            salida.push(f)
        }
    }
    return salida
}

/**
 * Reparte la búsqueda. `servidores` pedidos fuera del alcance (o que no existen): `422 validacion`
 * (`servidores` / `servidor_no_disponible`, el mismo código en los dos casos).
 */
export async function buscarEnDirectorio(
    persona: PersonaDirectorio,
    peticion: PeticionBusqueda,
    inicio: number = Date.now(),
): Promise<ResultadoBusqueda> {
    const vivos = await servidoresVivos()
    const porServidor = paresPorServidor(persona.alcance)
    let alcance = vivos.filter((s) => porServidor.has(s.id))
    if (peticion.servidores) {
        const ids = new Set(alcance.map((s) => s.id))
        if (peticion.servidores.some((id) => !ids.has(id))) {
            throw new ValidacionFallida([
                {
                    field: 'servidores',
                    rule: 'servidor_no_disponible',
                    message: 'Algún servidor no existe o no está en tu alcance',
                },
            ])
        }
        const pedidos = new Set(peticion.servidores)
        alcance = alcance.filter((s) => pedidos.has(s.id))
    }
    const restante = TOPE_BUSQUEDA_MS - MARGEN_MS - (Date.now() - inicio)
    const consultas = await Promise.all(
        alcance.map((servidor) =>
            conTope<ConsultaServidor>(
                buscarEnServidor(
                    servidor,
                    empresasDelServidor(servidor, porServidor.get(servidor.id)!, persona),
                    peticion,
                    persona,
                ),
                restante,
                () => ({
                    servidor,
                    estado: { estado: 'sin_respuesta', motivo: 'timeout' },
                    filas: [],
                    truncado: false,
                    respondio: false,
                }),
            ),
        ),
    )
    const orden = new Map(alcance.map((s, i) => [s.id, i]))
    const data = ordenarYAgrupar(
        consultas.flatMap((c) => c.filas),
        orden,
    )
    const servidores = consultas.map((c): ServidorRespuesta => ({
        id: c.servidor.id,
        servidor_uid: c.servidor.servidor_uid,
        nombre: c.servidor.nombre,
        propio: c.servidor.propio,
        estado: c.estado.estado,
        motivo: c.estado.motivo,
        resultados: c.respondio ? c.filas.length : null,
        truncado: c.respondio ? c.truncado : false,
    }))
    const tipoQ: ResultadoBusqueda['tipoQ'] = normalizarTelefono(peticion.q)
        ? 'telefono'
        : data.some((f) => f.coincidencia === 'codigo')
          ? 'codigo'
          : 'nombre'
    return {
        respuesta: { data, servidores, completa: servidores.every((s) => s.estado === 'ok') },
        tipoQ,
        marcas: consultas.flatMap((c) => (c.marca ? [c.marca] : [])),
    }
}

/* ------------------------------------------------------------------ lectura */

export interface FichaDirectorio {
    servidor_id: number
    servidor_uid: string
    empresa: EmpresaDirectorio
    nivel: 'basica' | 'servicios'
    cliente: Record<string, unknown>
    servicios?: Array<Record<string, unknown>>
    leido_en: string
}

export interface ResultadoLectura {
    ficha: FichaDirectorio | null
    error: unknown
    servidor: FilaServidor | null
    marcas: MarcaServidor[]
    estado: EstadoConsulta | null
}

const CAMPOS_CLIENTE = [
    'id',
    'codigo',
    'nombre',
    'tipo',
    'estado_general',
    'servicios_total',
    'servicios_total_cliente',
    'zona',
    'municipio',
    'telefono',
    'movil',
    'email',
    'direccion',
    'referencia',
] as const

/** Solo los campos de §16.5 (C6): nada más pasa de la ficha del dueño. */
function fichaSegura(
    servidor: FilaServidor,
    nivel: 'basica' | 'servicios',
    cuerpo: unknown,
): FichaDirectorio {
    const c = (typeof cuerpo === 'object' && cuerpo !== null ? cuerpo : {}) as Record<string, unknown>
    const cli = (c.cliente ?? {}) as Record<string, unknown>
    const empresa = (c.empresa ?? {}) as Record<string, unknown>
    const cliente: Record<string, unknown> = {}
    for (const campo of CAMPOS_CLIENTE) cliente[campo] = cli[campo] ?? null
    const ficha: FichaDirectorio = {
        servidor_id: servidor.id,
        servidor_uid: servidor.servidor_uid!,
        empresa: {
            id: enteroPositivo(empresa.id) ?? 0,
            nombre: typeof empresa.nombre === 'string' ? empresa.nombre : '',
            es_demo: empresa.es_demo === true,
        },
        nivel,
        cliente,
        leido_en: typeof c.leido_en === 'string' ? c.leido_en : new Date().toISOString(),
    }
    if (nivel === 'servicios') {
        ficha.servicios = (Array.isArray(c.servicios) ? c.servicios : []).map((s) => {
            const x = (s ?? {}) as Record<string, unknown>
            const plan = (x.plan ?? {}) as Record<string, unknown>
            return {
                id: x.id ?? null,
                codigo: x.codigo ?? null,
                tipo_servicio: x.tipo_servicio ?? null,
                estado: x.estado ?? null,
                plan: { id: plan.id ?? null, nombre: plan.nombre ?? null },
                direccion: x.direccion ?? null,
                desde: x.desde ?? null,
            }
        })
    }
    return ficha
}

/**
 * Resuelve el servidor y comprueba el alcance de la persona (primer candado), luego lee en el dueño o en
 * proceso. Los errores de negocio (403, 404, 503) vuelven en `error` para que la acción los audite.
 */
export async function leerEnDirectorio(
    persona: PersonaDirectorio,
    peticion: PeticionLectura,
): Promise<ResultadoLectura> {
    const vivos = await servidoresVivos()
    const porServidor = paresPorServidor(persona.alcance)
    const servidor =
        vivos.find((s) =>
            peticion.servidor_uid !== null
                ? s.servidor_uid === peticion.servidor_uid
                : s.id === peticion.servidor_id,
        ) ?? null
    const pares = servidor ? porServidor.get(servidor.id) : undefined
    const vacio = { ficha: null, servidor, marcas: [], estado: null }
    if (!servidor || !pares) {
        return {
            ...vacio,
            servidor: null,
            error: new RechazoDirectorio(
                'fuera_de_alcance',
                'Ese servidor no existe o no está en tu alcance del directorio',
            ),
        }
    }
    const par = pares.find((p) => p.empresa_id === peticion.empresa_id)
    const empresas = empresasDelServidor(servidor, pares, persona)
    if (!par || !empresas.includes(peticion.empresa_id)) {
        return {
            ...vacio,
            error: new RechazoDirectorio(
                'fuera_de_alcance',
                'Esa empresa no está en tu alcance del directorio',
            ),
        }
    }
    const maximo: Nivel = nivelMenor(par.nivel, servidor.nivel_maximo, NIVEL_TOPE_API)
    if (rangoNivel(peticion.nivel) > rangoNivel(maximo)) {
        return {
            ...vacio,
            error: new RechazoDirectorio(
                'nivel_no_permitido',
                `Tu alcance en ese servidor y empresa llega hasta el nivel ${maximo}`,
            ),
        }
    }
    if (servidor.propio) {
        const ficha = await leerComoDueno({
            empresa_id: peticion.empresa_id,
            cliente_id: peticion.cliente_id,
            nivel: peticion.nivel,
            empresasCliente: empresas,
        })
        if (ficha === 'no_encontrado') return { ...vacio, error: new ClienteNoEncontradoDirectorio() }
        if (ficha === 'fuera_de_empresa') return { ...vacio, error: new ClienteFueraDeEmpresaDirectorio() }
        return {
            ...vacio,
            error: null,
            estado: { estado: 'ok', motivo: null },
            ficha: { servidor_id: servidor.id, servidor_uid: servidor.servidor_uid!, ...ficha },
        }
    }
    const noDisponible = (e: EstadoConsulta) =>
        new ServidorNoDisponible({
            id: servidor.id,
            servidor_uid: servidor.servidor_uid,
            estado: e.estado,
            motivo: e.motivo,
        })
    const previo = await estadoPrevio(servidor)
    if (previo) return { ...vacio, estado: previo, error: noDisponible(previo) }
    const { clasificada, respuesta } = await llamarYClasificar(servidor, '/servidor/clientes/leer', {
        empresa_id: peticion.empresa_id,
        cliente_id: peticion.cliente_id,
        nivel: peticion.nivel,
        actor: actorParaDueno(persona),
    })
    const marcas = clasificada.marca ? [clasificada.marca] : []
    if (respuesta && clasificada.motivo === 'error') {
        const tipo = tipoProblema(respuesta.cuerpo)
        // el segundo candado del dueño
        if (respuesta.status === 403 && tipo === 'empresa_no_permitida') {
            return {
                ...vacio,
                estado: clasificada,
                error: new RechazoDirectorio(
                    'fuera_de_alcance',
                    'El servidor dueño ya no permite esa empresa',
                ),
            }
        }
        if (respuesta.status === 403 && tipo === 'nivel_no_permitido') {
            return {
                ...vacio,
                estado: clasificada,
                error: new RechazoDirectorio('nivel_no_permitido', 'El servidor dueño no permite ese nivel'),
            }
        }
        if (respuesta.status === 404 && tipo === 'cliente_no_encontrado') {
            // un dueño < 1.1.0 no distingue los dos códigos: decir `fuera_de_empresa` hace que Iris conserve
            // su copia (más vale no borrar que borrar de más; contrato 0.20.1 §16.5 y §16.9)
            const contrato = respuesta.cabeceras['x-directorio-contrato'] ?? servidor.contrato_directorio
            const distingue = contratoAdmite(contrato, CONTRATO_DIRECTORIO_FUERA_DE_EMPRESA)
            return {
                ...vacio,
                estado: { estado: 'ok', motivo: null },
                error: distingue
                    ? new ClienteNoEncontradoDirectorio()
                    : new ClienteFueraDeEmpresaDirectorio(),
            }
        }
        if (respuesta.status === 404 && tipo === 'cliente_fuera_de_empresa') {
            return {
                ...vacio,
                estado: { estado: 'ok', motivo: null },
                error: new ClienteFueraDeEmpresaDirectorio(),
            }
        }
    }
    if (clasificada.estado !== 'ok' || !respuesta) {
        return { ...vacio, marcas, estado: clasificada, error: noDisponible(clasificada) }
    }
    return {
        ...vacio,
        marcas,
        estado: clasificada,
        error: null,
        ficha: fichaSegura(servidor, peticion.nivel, respuesta.cuerpo),
    }
}

/* ------------------------------------------------------------------ servidores del alcance */

export interface ServidorAlcance {
    id: number
    servidor_uid: string | null
    nombre: string
    propio: boolean
    nivel_maximo: Nivel
    estado: EstadoServidor | null
}

/** `GET /directorio/servidores` (§16.5 bis): sin consultar a ningún dueño. */
export async function servidoresDelAlcance(
    persona: PersonaDirectorio,
    ultimoEstado: (id: number) => Promise<EstadoServidor | null>,
): Promise<ServidorAlcance[]> {
    const vivos = await servidoresVivos()
    const porServidor = paresPorServidor(persona.alcance)
    const salida: ServidorAlcance[] = []
    for (const s of vivos) {
        const pares = porServidor.get(s.id)
        if (!pares) continue
        const dePersona = pares
            .map((p) => p.nivel)
            .filter(esNivel)
            .reduce((a, b) => (rangoNivel(a) >= rangoNivel(b) ? a : b))
        let estado: EstadoServidor | null
        if (s.sin_acceso_motivo) estado = 'sin_acceso'
        else if (!contratoCompatible(s.contrato_directorio)) estado = 'incompatible'
        else estado = await ultimoEstado(s.id)
        salida.push({
            id: s.id,
            servidor_uid: s.servidor_uid,
            nombre: s.nombre,
            propio: s.propio,
            nivel_maximo: nivelMenor(dePersona, s.nivel_maximo, NIVEL_TOPE_API),
            estado,
        })
    }
    return salida
}
