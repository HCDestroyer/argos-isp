// Copia de apps/api/app/shared/error_seguro.ts (coa no importa de la API). Mantener igual:
// la verificación scripts/verificar-errores-seguros.mjs compara las dos copias.
/**
 * Texto seguro de un error: el ÚNICO punto que convierte un error en texto para lo que sale del log
 * interno (`audit.acciones.error`, `audit.red`, `audit.cambios`, payloads del outbox y webhooks a
 * Iris y Horus, columnas de error de tablas de negocio, respuestas HTTP, notificaciones).
 *
 * Regla de seguridad (PM, 16 dic 2026): nunca sale SQL. Los errores de Postgres que vienen de
 * knex/Lucid traen en `message` la consulta completa (`insert into "core"."clientes" (...) values
 * (...) - duplicate key ...`) y su `detail` trae valores (`Key (nit)=(1234567)`). Aquí:
 *
 * - Error de negocio propio (`Problema` y cualquier error con mensaje que no parezca SQL): se conserva
 *   el mensaje para el operador, con `clave=valor` sensibles y tokens como `***`, sin stack y recortado.
 * - Error de base de datos (SQLSTATE con `severity`/`routine`/`constraint`… o un texto con SQL o con
 *   frases de Postgres): un texto genérico en español con el SQLSTATE y, si lo hay, el nombre de la
 *   restricción. Nunca la consulta, los parámetros ni el `detail`.
 *
 * Sin dependencias de Adonis: lo usan también scripts y pruebas.
 */

/** Texto que reemplaza un error interno no previsto. */
export const ERROR_INTERNO = 'Error interno; el detalle quedó en el log del servidor'

const MAX_POR_DEFECTO = 1000

const CLAVE_SENSIBLE =
    /\b(pass_ppp|password|passwd|contrase(?:n|ñ)a|clave|secret|secreto|radius_secret|token|api_key|credencial(?:es)?)(\s*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}&]+)/gi
const TOKENS = /\b(atk_|oat_|argn_|Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/g
/** `https://usuario:clave@host` → `https://usuario:***@host` */
const URL_CON_CLAVE = /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+):[^\s@/]+@/gi

/**
 * Señales de SQL o de un mensaje de Postgres en un texto. Son estrictas a propósito: el filtro
 * también corre sobre payloads y respuestas completas y no debe tocar texto normal.
 */
const SEÑALES_SQL: RegExp[] = [
    // la consulta que knex antepone al mensaje (al inicio, tras `: `, `(` o `- `)
    /(^|[:(\-–]\s*|\n\s*)(insert\s+into|delete\s+from|truncate\s+table)\s+["\w]/i,
    /(^|[:(\-–]\s*|\n\s*)update\s+["\w][\w."]*\s+set\s+["\w]/i,
    /(^|[:(\-–]\s*|\n\s*)(select|with)\s[\s\S]{0,2000}?\bfrom\s+["\w]/i,
    // identificadores con esquema entre comillas: `"core"."clientes"`, `core."x"`
    /"?\b(core|network|billing|ledger|notify|audit|fiscal|integraciones|inventario|lealtad|operacion|portal|monitoreo|public|importacion)"?\."\w+"/i,
    /\bvalues\s*\(\s*(\$\d|\?|'|DEFAULT\b)/i,
    /\breturning\s+["*\w]/i,
    /\bwhere\s+["\w][\w."]*\s*(=|in|is)\s*(\$\d|\?|\()/i,
    // detail de Postgres con valores
    /\bKey\s*\([^)]*\)\s*=\s*\(/,
    /\bFailing row contains\b/i,
    // frases de errores de Postgres
    /\bviolates\s+(unique|foreign\s+key|check|not-null|exclusion)\s+constraint\b/i,
    /\bduplicate key value\b/i,
    /\bnull value in column\b/i,
    /\b(relation|column|function|schema|operator|type)\s+"[^"]+"\s+(does not exist|of relation|already exists)/i,
    /\bsyntax error at or near\b/i,
    /\binvalid input (syntax|value) for\b/i,
    /\bvalue too long for type\b/i,
    /\bout of range for type\b/i,
    /\bcurrent transaction is aborted\b/i,
    /\bpermission denied for (table|relation|schema|sequence|function)\b/i,
    /\bcould not serialize access\b/i,
    /\bdeadlock detected\b/i,
    /\bcanceling statement due to\b/i,
    /\bupdate or delete on table\b/i,
    /\binsert or update on table\b/i,
]

const PREFILTRO =
    /insert|update|delete|truncate|select|with\s|values|returning|where|key\s*\(|failing|violat|duplicate|null value|does not|already|syntax|invalid input|too long|out of range|transaction|permission|serializ|deadlock|cancel|"\./i

const SQLSTATE = /^[0-9A-Z]{5}$/

/** Si un texto trae SQL o un mensaje de Postgres (no debe salir del log interno). */
export function pareceSql(texto: string): boolean {
    // filtro barato antes de las expresiones completas (el recorrido de respuestas grandes)
    if (texto.length < 10 || !PREFILTRO.test(texto)) return false
    return SEÑALES_SQL.some((r) => r.test(texto))
}

interface ErrorPg {
    code?: unknown
    constraint?: unknown
    severity?: unknown
    routine?: unknown
    schema?: unknown
    table?: unknown
    column?: unknown
    detail?: unknown
    file?: unknown
    message?: unknown
}

/** Error de Postgres (directo de `pg` o envuelto por knex/Lucid). */
export function esErrorBaseDatos(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false
    const e = error as ErrorPg
    if (typeof e.code !== 'string' || !SQLSTATE.test(e.code)) return false
    return ['severity', 'routine', 'schema', 'table', 'constraint', 'file', 'detail'].some(
        (k) => k in (e as object),
    )
}

/** SQLSTATE deducido de la frase de Postgres cuando el texto no trae el código. */
function sqlstatePorFrase(texto: string): string | undefined {
    const frases: Array<[RegExp, string]> = [
        [/duplicate key value|violates unique constraint/i, '23505'],
        [/violates foreign key constraint|update or delete on table|insert or update on table/i, '23503'],
        [/violates check constraint/i, '23514'],
        [/violates not-null constraint|null value in column/i, '23502'],
        [/violates exclusion constraint/i, '23P01'],
        [/deadlock detected/i, '40P01'],
        [/could not serialize access/i, '40001'],
        [/syntax error at or near/i, '42601'],
        [/canceling statement due to statement timeout/i, '57014'],
    ]
    return frases.find(([r]) => r.test(texto))?.[1]
}

/** Descripción en español de una clase de SQLSTATE (sin datos). */
function descripcionSqlstate(codigo: string | undefined): string {
    if (!codigo) return 'Error de base de datos'
    const exactos: Record<string, string> = {
        '23505': 'Registro duplicado',
        '23503': 'Referencia inválida (un registro relacionado no existe o sigue en uso)',
        '23514': 'Los datos no cumplen una restricción',
        '23502': 'Falta un dato obligatorio',
        '23P01': 'Los datos se traslapan con un registro vigente',
        '40001': 'Conflicto de concurrencia; reintenta',
        '40P01': 'Conflicto de concurrencia; reintenta',
        '57014': 'La consulta se canceló por tiempo',
        '25P02': 'La transacción ya había fallado',
    }
    if (exactos[codigo]) return exactos[codigo]
    const clase = codigo.slice(0, 2)
    const clases: Record<string, string> = {
        '08': 'Sin conexión con la base de datos',
        '22': 'Dato inválido para la base de datos',
        '23': 'Los datos violan una restricción',
        '40': 'Conflicto de concurrencia; reintenta',
        '42': 'Consulta inválida en la base de datos',
        '53': 'La base de datos no tiene recursos disponibles',
        '57': 'La base de datos canceló la operación',
    }
    return clases[clase] ?? 'Error de base de datos'
}

/** Nombre de restricción presentable (identificador simple, sin comillas ni espacios). */
function restriccionSegura(valor: unknown): string | null {
    if (typeof valor !== 'string') return null
    return /^[A-Za-z0-9_]{1,63}$/.test(valor) ? valor : null
}

function textoBaseDatos(codigo: string | undefined, restriccion: string | null): string {
    const base = descripcionSqlstate(codigo)
    const partes = [codigo ? `SQLSTATE ${codigo}` : null, restriccion ? `restricción ${restriccion}` : null]
        .filter(Boolean)
        .join(', ')
    return partes ? `${base} (${partes})` : base
}

function recortar(texto: string, max: number): string {
    return texto.length > max ? `${texto.slice(0, Math.max(0, max - 1))}…` : texto
}

/** Enmascara `clave=valor` sensibles, tokens conocidos y credenciales en URLs. */
export function enmascararSecretos(texto: string): string {
    return texto
        .replace(CLAVE_SENSIBLE, (_m, clave: string, sep: string) => `${clave}${sep}***`)
        .replace(TOKENS, (_m, prefijo: string) => `${prefijo}***`)
        .replace(URL_CON_CLAVE, (_m, inicio: string) => `${inicio}:***@`)
}

/**
 * Limpia un texto de error ya armado (o leído de una fila vieja): si trae SQL lo reemplaza por el
 * texto genérico (conservando SQLSTATE y restricción si aparecen), quita el stack, enmascara
 * secretos y recorta. `null`/vacío → `null`.
 */
export function limpiarTextoError(texto: string | null | undefined, max = MAX_POR_DEFECTO): string | null {
    if (texto === null || texto === undefined) return null
    let limpio = String(texto)
    if (!limpio) return null
    // sin stack: solo hasta la primera línea `at …`
    const stack = limpio.search(/\n\s+at\s/)
    if (stack >= 0) limpio = limpio.slice(0, stack)
    if (pareceSql(limpio)) {
        // `23505: insert into …` (formato viejo de la bitácora) o `… unique constraint "x"`
        const codigo = /(?:^|[\s(])([0-9][0-9A-Z]{4})(?=:)/.exec(limpio)?.[1] ?? sqlstatePorFrase(limpio)
        const restriccion = restriccionSegura(/constraint\s+"([^"]+)"/i.exec(limpio)?.[1])
        const generico = textoBaseDatos(codigo, restriccion)
        // conserva el contexto que una persona escribió delante (`Iris no respondió: …`)
        const inicioSql = limpio.search(
            /\b(insert\s+into|update\s|delete\s+from|select\s|with\s|truncate\s)/i,
        )
        let contexto = inicioSql > 0 ? limpio.slice(0, inicioSql) : ''
        contexto = contexto.replace(/[0-9][0-9A-Z]{4}:\s*$/, '')
        if (!/:\s*$/.test(contexto) || pareceSql(contexto) || contexto.length > 200) contexto = ''
        const prefijoCodigo = !contexto && codigo && limpio.startsWith(`${codigo}:`) ? `${codigo}: ` : ''
        limpio = `${prefijoCodigo}${contexto}${generico}`
    }
    return recortar(enmascararSecretos(limpio).trim(), max)
}

/**
 * Mensaje que escribimos nosotros en un trigger o función (`RAISE EXCEPTION 'Asiento % descuadrado…'`,
 * rutina `exec_stmt_raise`): se conserva, sin la consulta que knex le antepone (`<sql> - <mensaje>`).
 */
function mensajePropioDeLaBase(e: ErrorPg): string | null {
    if (e.routine !== 'exec_stmt_raise' || typeof e.message !== 'string') return null
    const texto = e.message
    const candidatos = [texto]
    for (let i = texto.indexOf(' - '); i >= 0; i = texto.indexOf(' - ', i + 3)) {
        candidatos.push(texto.slice(i + 3))
    }
    const limpio = candidatos.find(
        (c) => c.trim() && !pareceSql(c) && !/^\s*(set|insert|update|delete|select|with|call)\b/i.test(c),
    )
    return limpio ? limpiarTextoError(limpio) : null
}

/**
 * Texto seguro de cualquier error. Conserva el prefijo `CODIGO: ` (p. ej. `E_REGLA_NEGOCIO: …`,
 * `23505: …`) que usa el registro del sistema para clasificar el nivel.
 */
export function textoErrorSeguro(error: unknown, max = MAX_POR_DEFECTO): string {
    if (error === null || error === undefined) return ERROR_INTERNO
    if (esErrorBaseDatos(error)) {
        const e = error as ErrorPg
        const codigo = e.code as string
        const propio = mensajePropioDeLaBase(e)
        if (propio) return recortar(`${codigo}: ${propio}`, max)
        return recortar(`${codigo}: ${textoBaseDatos(codigo, restriccionSegura(e.constraint))}`, max)
    }
    if (
        error instanceof Error ||
        (typeof error === 'object' && typeof (error as ErrorPg).message === 'string')
    ) {
        const e = error as { code?: unknown; message: string }
        const codigo = typeof e.code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(e.code) ? e.code : undefined
        const mensaje = limpiarTextoError(e.message, max) ?? ERROR_INTERNO
        // si el mensaje ya trae su código (`23505: …`) no se repite
        const texto = codigo && !mensaje.startsWith(`${codigo}:`) ? `${codigo}: ${mensaje}` : mensaje
        return recortar(texto, max)
    }
    if (typeof error === 'string') return limpiarTextoError(error, max) ?? ERROR_INTERNO
    return ERROR_INTERNO
}

/**
 * Recorre un valor JSON (payload de evento, respuesta de un equipo, cuerpo HTTP) y limpia cada
 * texto que traiga SQL. Las claves de error (`error`, `causa`, `detalle`, `ultimo_error`…) pasan por
 * `limpiarTextoError` completo (también secretos y recorte); el resto solo se reemplaza si parece
 * SQL, para no alterar datos normales.
 */
export function limpiarErroresEnValor<T>(valor: T, profundidad = 0): T {
    if (profundidad > 12) return valor
    if (typeof valor === 'string') return (pareceSql(valor) ? limpiarTextoError(valor) : valor) as T
    if (Array.isArray(valor)) {
        let cambio = false
        const salida = valor.map((v) => {
            const l = limpiarErroresEnValor(v, profundidad + 1)
            if (l !== v) cambio = true
            return l
        })
        return (cambio ? salida : valor) as T
    }
    if (valor === null || typeof valor !== 'object') return valor
    // modelos de Lucid, DateTime…: se revisa lo que de verdad se serializa
    if (Object.getPrototypeOf(valor) !== Object.prototype && Object.getPrototypeOf(valor) !== null) {
        const toJSON = (valor as { toJSON?: unknown }).toJSON
        if (typeof toJSON !== 'function') return valor
        const plano: unknown = toJSON.call(valor)
        if (
            plano === valor ||
            (plano !== null &&
                typeof plano === 'object' &&
                Object.getPrototypeOf(plano) !== Object.prototype &&
                !Array.isArray(plano))
        ) {
            return valor
        }
        const limpio = limpiarErroresEnValor(plano, profundidad + 1)
        return (limpio === plano ? valor : limpio) as T
    }
    let cambio = false
    const salida: Record<string, unknown> = {}
    for (const [clave, interno] of Object.entries(valor as Record<string, unknown>)) {
        let limpio: unknown
        if (typeof interno === 'string' && CLAVE_ERROR.test(clave)) {
            limpio = limpiarTextoError(interno, 2000)
        } else {
            limpio = limpiarErroresEnValor(interno, profundidad + 1)
        }
        if (limpio !== interno) cambio = true
        salida[clave] = limpio
    }
    return (cambio ? salida : valor) as T
}

/** Claves cuyo texto es un error (se limpian siempre, no solo si parecen SQL). */
const CLAVE_ERROR =
    /^(error|errores?_?texto|ultimo_error|error_[a-z_]+|[a-z_]+_error|causa|failedReason|stack)$/i

/**
 * Solo el mensaje seguro de un error, sin el prefijo `CODIGO: ` (para armar textos como
 * `Iris no respondió: …`). Un error de Postgres da el texto genérico con su SQLSTATE.
 */
export function mensajeErrorSeguro(error: unknown, max = MAX_POR_DEFECTO): string {
    if (esErrorBaseDatos(error)) return textoErrorSeguro(error, max)
    if (
        error instanceof Error ||
        (typeof error === 'object' && error !== null && typeof (error as ErrorPg).message === 'string')
    ) {
        return limpiarTextoError((error as { message: string }).message, max) ?? ERROR_INTERNO
    }
    if (typeof error === 'string') return limpiarTextoError(error, max) ?? ERROR_INTERNO
    return ERROR_INTERNO
}
