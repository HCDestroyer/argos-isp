/**
 * CSV de lo que muestra una pantalla cuando la API no trae su propia exportación (lista de «IP
 * pública pendiente» de un movimiento, claves PPPoE nuevas de una importación): comillas donde hace
 * falta y BOM para que Excel lea los acentos.
 */

/**
 * Una celda que empieza con `=`, `+`, `-`, `@`, tabulador o retorno se abre en Excel o LibreOffice
 * como fórmula (`=HYPERLINK(...)` con el nombre de un cliente o el motivo de un cierre). Se le antepone
 * `'` para que quede como texto; los números negativos (`-50.00`) se dejan tal cual. Espejo de
 * `celdaCsv` de `apps/api/app/billing/reportes/exportar.ts` (PANEL-2 de la auditoría de diciembre 2026).
 */
export function sinFormula(valor: string): string {
    return /^[=+\-@\t\r]/.test(valor) && !/^-?\d+(\.\d+)?$/.test(valor) ? `'${valor}` : valor
}

/** Celda CSV: sin fórmula y entre comillas cuando hace falta (o siempre, con `siempreComillas`). */
export function celdaCsv(valor: string | number | null | undefined, siempreComillas = false): string {
    const texto = sinFormula(String(valor ?? ''))
    return siempreComillas || /[",\n\r;]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

export function textoCsv(filas: readonly (readonly string[])[]): string {
    return filas.map(f => f.map(valor => celdaCsv(valor)).join(',')).join('\n')
}

export function descargarCsv(nombre: string, filas: readonly (readonly string[])[]): void {
    const enlace = document.createElement('a')
    enlace.href = URL.createObjectURL(new Blob(['﻿', textoCsv(filas)], { type: 'text/csv;charset=utf-8' }))
    enlace.download = nombre
    enlace.click()
    URL.revokeObjectURL(enlace.href)
}
