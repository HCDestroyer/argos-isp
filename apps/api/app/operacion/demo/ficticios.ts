import { nitConVerificador, type Localidad } from '#operacion/demo/datos_gt'
import { DOMINIO_CORREO_DEMO, telefonoDemo } from '#notify/destinos_demo'

/**
 * Datos de contacto y documentos de `demo:operacion` que **no pueden ser de una persona real**
 * (pedido del PM vía Iris, 23 dic 2026: la demo de Argos + Iris no debe escribirle ni facturarle a
 * nadie). Todos pasan las validaciones de Argos, para que la demo funcione como una operación real.
 *
 * - **Teléfonos**: rangos de ficción de Ofcom (`#notify/destinos_demo`, con el motivo). Cada uso
 *   tiene su tramo para que no se repitan: los clientes desde el 0, los contactos desde
 *   `TRAMO_CONTACTOS` y las empresas de la demo al final de la capacidad (14 000 números: más
 *   allá se repiten).
 * - **Correos**: `<usuario>@argos-demo.invalid` (TLD reservado, RFC 2606 / 6761).
 * - **NIT**: cuerpo de 11 dígitos que empieza en `99` (12 caracteres con el dígito verificador,
 *   módulo 11 de la SAT). La SAT asigna NIT correlativos que hoy no pasan de 9 caracteres y, a las
 *   personas, el CUI de 13 dígitos como NIT: un NIT de 12 caracteres que empieza en 99 no es de
 *   nadie, y aun así pasa `nitValido`.
 * - **CUI (DPI)**: 8 dígitos + verificador + el departamento real de la localidad + municipio `99`.
 *   Ningún departamento llega a 99 municipios (el que más tiene no pasa de 35), así que el RENAP
 *   no puede haberlo emitido; `cuiValido` solo exige departamento 01-22 y municipio distinto de 00.
 * - **CF** (consumidor final) sigue siendo la mayoría de las personas, como en la operación real.
 * - Los nombres se arman combinando nombres y apellidos comunes: pueden coincidir con alguien, pero
 *   sin teléfono, correo ni documento suyos.
 */

export const PREFIJO_NIT_DEMO = 99_000_000_000
export const MUNICIPIO_CUI_DEMO = '99'
/** Primer índice de los teléfonos de contactos (los clientes usan de 0 a `TRAMO_CONTACTOS - 1`). */
export const TRAMO_CONTACTOS = 9_000
/** Índices reservados al final de la capacidad: empresas de la demo y tesorería. */
export const TELEFONOS_EMPRESAS_DEMO = { principal: 13_999, segunda: 13_998 } as const

/** NIT de demostración `n` (0 ≤ n < 1e9): 12 caracteres con el verificador. */
export function nitDemo(n: number): string {
    return nitConVerificador(PREFIJO_NIT_DEMO + (Math.trunc(Math.abs(n)) % 1_000_000_000))
}

/** El NIT (sin guion) es de demostración. */
export function esNitDemo(nit: string): boolean {
    return /^99\d{9}[0-9K]$/.test(nit.replace(/-/g, '').toUpperCase())
}

/**
 * CUI de demostración: correlativo de 8 dígitos con el verificador que circula (Σ d·(i+2) mod 11;
 * se salta el correlativo si da 10), el departamento de la localidad y el municipio `99`.
 */
export function cuiDemo(correlativo: number, localidad: Pick<Localidad, 'depto_cui'>): string {
    for (let c = correlativo; ; c++) {
        const cuerpo = String(c % 100_000_000).padStart(8, '0')
        let total = 0
        for (let i = 0; i < 8; i++) total += Number(cuerpo[i]) * (i + 2)
        const v = total % 11
        if (v === 10) continue
        return `${cuerpo}${v}${localidad.depto_cui}${MUNICIPIO_CUI_DEMO}`
    }
}

export function esCuiDemo(cui: string): boolean {
    return /^\d{11}99$/.test(cui)
}

/** Correo de demostración con este usuario (minúsculas, dígitos, puntos y guiones). */
export function correoDemo(usuario: string): string {
    return `${usuario}@${DOMINIO_CORREO_DEMO}`
}

export { telefonoDemo }
