/**
 * Término que deja Ctrl K para la siguiente visita a `/directorio` (nunca va en la URL, contrato Iris
 * §16.4). Va aparte del buscador para que el layout no arrastre su código al paquete inicial.
 */
export function useTerminoDirectorioPendiente() {
    return useState<string | null>('directorio:termino-pendiente', () => null)
}
