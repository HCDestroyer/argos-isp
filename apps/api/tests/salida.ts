import { writeSync } from 'node:fs'

/**
 * Salida garantizada al terminar la corrida.
 *
 * Japa termina la corrida y Adonis cierra la app (Postgres, Redis, colas), pero si una prueba deja un
 * recurso abierto el proceso no sale nunca: pasó en CI cuando el `group.each.setup` de una suite falló
 * después de `RouterOSFalso.levantar()` y antes de devolver su limpieza (Japa solo registra la limpieza
 * si el setup termina bien). El servidor HTTP falso quedó escuchando, el resumen salió con «FAILED» y
 * GitHub canceló el job a los 30 minutos sin el código de salida.
 *
 * Este vigía arranca en el teardown global con un temporizador `unref()` (no mantiene vivo el proceso):
 * si todo se cerró, el proceso sale solo y el temporizador nunca corre. Si sigue vivo pasado el plazo,
 * escribe en stderr qué recursos quedaron abiertos (para encontrar la fuga) y sale con el
 * `process.exitCode` que dejó Japa (1 si hubo fallas, 0 si pasó; el aviso en stderr deja la fuga a la
 * vista sin cambiar el resultado de la corrida).
 */
export const PLAZO_SALIDA_MS = 15_000

export function vigilarSalida(plazoMs = PLAZO_SALIDA_MS) {
    setTimeout(() => {
        const recursos = process.getActiveResourcesInfo().filter((r) => r !== 'Timeout')
        try {
            writeSync(
                2,
                `\n[salida] la corrida terminó pero el proceso sigue vivo tras ${plazoMs} ms; ` +
                    `recursos abiertos: ${recursos.join(', ') || '(ninguno visible)'}. Saliendo.\n`,
            )
        } catch {
            // stderr cerrado
        }
        process.exit(process.exitCode ?? 0)
    }, plazoMs).unref()
}
