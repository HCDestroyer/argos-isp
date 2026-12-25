/**
 * Por qué un secreto RADIUS no se puede guardar, o null si sirve (auditoría de seguridad 2026-12,
 * NUC-7, pedido de A2 RADIUS-4). FreeRADIUS expande `${...}` y `$ENV{...}` al leer `clients.d` y no
 * acepta caracteres de control: con uno de esos valores no arranca en el siguiente reinicio y ningún
 * router autentica. `aaa` también lo bloquea al escribir `clients.d`; aquí se corta al guardar.
 */
export function motivoSecretoRadiusInvalido(valor: string): string | null {
    if (valor.includes('${') || valor.includes('$ENV{')) {
        return 'El secreto RADIUS no puede llevar ${ ni $ENV{: FreeRADIUS los expande y deja de arrancar'
    }
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(valor)) {
        return 'El secreto RADIUS no puede llevar caracteres de control (saltos de línea, tabuladores)'
    }
    return null
}
