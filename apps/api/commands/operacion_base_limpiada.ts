import { readFile } from 'node:fs/promises'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace operacion:base-limpiada --resumen <archivo.json>`: fila de auditoría
 * `sistema.base_limpiada` (actor sistema, canal consola) en la base que acaba de dejar `argosisp
 * limpiar`. El resumen lo escribe `infra/backups/limpiar.sh` (`respaldo`, `conservadas`,
 * `vaciadas`, `descartadas`). Con `--resumen=-` lo lee de la entrada estándar.
 */
export default class OperacionBaseLimpiada extends BaseCommand {
    static commandName = 'operacion:base-limpiada'
    static description = 'Registra en la auditoría la limpieza de la base (lo llama argosisp limpiar)'

    static options: CommandOptions = {
        startApp: true,
    }

    @flags.string({ description: 'JSON del resumen de limpiar.sh (- = entrada estándar)', required: true })
    declare resumen: string

    async run() {
        const { default: RegistrarBaseLimpiada } = await import('#operacion/actions/registrar_base_limpiada')
        const { contextoSistema } = await import('#shared/contexto')
        const texto = this.resumen === '-' ? await leerEntrada() : await readFile(this.resumen, 'utf8')
        let datos: {
            respaldo?: unknown
            conservadas?: unknown
            vaciadas?: unknown
            descartadas?: unknown
            version?: unknown
        }
        try {
            datos = JSON.parse(texto)
        } catch {
            this.logger.error('El resumen no es JSON válido')
            this.exitCode = 1
            return
        }
        if (
            typeof datos.respaldo !== 'string' ||
            !Array.isArray(datos.conservadas) ||
            typeof datos.vaciadas !== 'number'
        ) {
            this.logger.error(
                'El resumen debe traer respaldo (texto), conservadas (lista) y vaciadas (número)',
            )
            this.exitCode = 1
            return
        }
        const r = await new RegistrarBaseLimpiada().execute(
            {
                respaldo: datos.respaldo,
                conservadas: datos.conservadas.map(String),
                vaciadas: datos.vaciadas,
                descartadas:
                    datos.descartadas && typeof datos.descartadas === 'object'
                        ? (datos.descartadas as Record<string, number>)
                        : {},
                version: typeof datos.version === 'string' ? datos.version : null,
            },
            contextoSistema('consola'),
        )
        this.logger.success(
            `sistema.base_limpiada en la auditoría: ${r.conservadas} tablas conservadas, ${r.vaciadas} vaciadas, respaldo previo ${r.respaldo}`,
        )
    }
}

async function leerEntrada(): Promise<string> {
    const partes: Buffer[] = []
    for await (const parte of process.stdin) partes.push(parte as Buffer)
    return Buffer.concat(partes).toString('utf8')
}
