#!/usr/bin/env node
/**
 * Verificación estática de la regla «nunca SQL fuera del log interno» (PM, 16 dic 2026).
 *
 * Falla si en `apps/api/app`, `apps/api/start` o `services/coa/src`:
 *  1. se toma el `.message` crudo de un error desconocido (`(e as Error).message`,
 *     `e instanceof Error ? e.message : String(e)`): hay que usar `mensajeErrorSeguro(e)` o
 *     `textoErrorSeguro(e)` de `#shared/error_seguro`. Se admite en comparaciones
 *     (`.includes(`, `.startsWith(`, `.test(`) y en líneas del logger;
 *  2. un payload de `t.emit(...)` o `insertarEvento(...)` lleva `<algo>.message`;
 *  3. alguien escribe en `audit.acciones` fuera de `DomainAction`, o en `audit.red` sin
 *     `limpiarErroresEnValor`;
 *  4. la copia de `error_seguro.ts` de `services/coa` difiere de la de la API.
 *
 * Una línea se exime con el comentario `// error-seguro: ok (<motivo>)`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const raiz = new URL('..', import.meta.url).pathname
const carpetas = ['apps/api/app', 'apps/api/start', 'services/coa/src']
const fallas = []

function archivos(dir) {
    const salida = []
    for (const nombre of readdirSync(dir)) {
        const ruta = join(dir, nombre)
        if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta))
        else if (ruta.endsWith('.ts') && !ruta.endsWith('.d.ts')) salida.push(ruta)
    }
    return salida
}

const MENSAJE_CRUDO =
    /\((\w+) as Error\)\??\.message\b|\b(\w+) instanceof Error \? \2\.message\b/
const COMPARACION = /\.message\)?\s*\)?\.(includes|startsWith|endsWith|test|match)\(|\.test\([^)]*\.message/
const LOGGER = /\b(logger|log|req\.log|this\.log|console)\.(error|warn|info|debug|trace|fatal)\(/
const EXENCION = /error-seguro:\s*ok/

/** Texto de la llamada que empieza en `inicio` (paréntesis balanceados). */
function llamada(texto, inicio) {
    let nivel = 0
    for (let i = texto.indexOf('(', inicio); i < texto.length; i++) {
        if (texto[i] === '(') nivel++
        else if (texto[i] === ')' && --nivel === 0) return texto.slice(inicio, i + 1)
    }
    return texto.slice(inicio)
}

for (const carpeta of carpetas) {
    for (const ruta of archivos(join(raiz, carpeta))) {
        const rel = relative(raiz, ruta)
        if (rel.endsWith('error_seguro.ts')) continue
        const texto = readFileSync(ruta, 'utf8')
        const lineas = texto.split('\n')

        lineas.forEach((linea, i) => {
            if (EXENCION.test(linea) || LOGGER.test(linea) || COMPARACION.test(linea)) return
            if (MENSAJE_CRUDO.test(linea)) {
                fallas.push(`${rel}:${i + 1}: mensaje crudo de un error; usa mensajeErrorSeguro()`)
            }
        })

        for (const m of texto.matchAll(/\b(t\.emit|this\.emit|insertarEvento)\s*\(/g)) {
            const cuerpo = llamada(texto, m.index)
            const linea = texto.slice(0, m.index).split('\n').length
            if (/\b(error|err|e|falla|fallo|ultimo|causa)\??\.message\b/.test(cuerpo) && !EXENCION.test(cuerpo)) {
                fallas.push(`${rel}:${linea}: payload de evento con el .message crudo de un error`)
            }
        }

        if (!rel.endsWith('shared/domain_action.ts') && /table\(\s*['"]audit\.acciones['"]\s*\)|INSERT INTO audit\.acciones/i.test(texto)) {
            fallas.push(`${rel}: escribe en audit.acciones fuera de DomainAction`)
        }
        if (/table\(\s*['"]audit\.red['"]\s*\)\s*\.insert|INSERT INTO audit\.red/i.test(texto) && !texto.includes('limpiarErroresEnValor')) {
            fallas.push(`${rel}: escribe en audit.red sin limpiarErroresEnValor`)
        }
    }
}

const api = readFileSync(join(raiz, 'apps/api/app/shared/error_seguro.ts'), 'utf8')
const coa = readFileSync(join(raiz, 'services/coa/src/error_seguro.ts'), 'utf8').split('\n').slice(2).join('\n')
if (api !== coa) fallas.push('services/coa/src/error_seguro.ts no es copia de apps/api/app/shared/error_seguro.ts')

if (fallas.length > 0) {
    console.error('Errores con posible SQL o datos internos fuera del log (ver #shared/error_seguro):')
    for (const f of fallas) console.error(`  ${f}`)
    process.exit(1)
}
console.log('verificar-errores-seguros: ok')
