import { CODIGOS_RESERVADOS_PAQUETE } from '#ledger/plan_cuentas'

/**
 * Numeración de las subcuentas que crea `libro.crear_cuenta` (B7): el código del padre + el siguiente
 * número libre de dos dígitos entre todas sus hijas (de cualquier empresa: el código es único), sin
 * usar `99` («Otros») ni los reservados del paquete fiscal (`4.1.97` cable y `4.1.98` IPTV,
 * `CODIGOS_RESERVADOS_PAQUETE`). null = ya no hay números libres.
 *
 * La usan la acción (dentro de su lock) y `GET /libro/cuentas-ingreso/siguiente-codigo` (lo que el
 * panel muestra antes de crear: «Se crea como 4.1.10»), así los dos dicen el mismo número.
 */
export function siguienteCodigoSubcuenta(padreCodigo: string, hermanas: readonly string[]): string | null {
    const usados = new Set(
        hermanas
            .filter((c) => c.startsWith(`${padreCodigo}.`))
            .map((c) => Number(c.slice(padreCodigo.length + 1)))
            .filter(Number.isFinite),
    )
    const codigo = (n: number) => `${padreCodigo}.${String(n).padStart(2, '0')}`
    let numero = 1
    while (numero < 99 && (usados.has(numero) || codigo(numero) in CODIGOS_RESERVADOS_PAQUETE)) numero++
    return numero >= 99 ? null : codigo(numero)
}
