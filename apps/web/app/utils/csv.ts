/**
 * CSV de lo que muestra una pantalla cuando la API no trae su propia exportación (lista de «IP
 * pública pendiente» de un movimiento, claves PPPoE nuevas de una importación): comillas donde hace
 * falta y BOM para que Excel lea los acentos.
 */
export function textoCsv(filas: readonly (readonly string[])[]): string {
    const celda = (valor: string) => (/[",\n;]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor)
    return filas.map(f => f.map(celda).join(',')).join('\n')
}

export function descargarCsv(nombre: string, filas: readonly (readonly string[])[]): void {
    const enlace = document.createElement('a')
    enlace.href = URL.createObjectURL(new Blob(['﻿', textoCsv(filas)], { type: 'text/csv;charset=utf-8' }))
    enlace.download = nombre
    enlace.click()
    URL.revokeObjectURL(enlace.href)
}
