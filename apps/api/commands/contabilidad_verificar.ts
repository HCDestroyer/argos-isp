import { writeFile } from 'node:fs/promises'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace contabilidad:verificar` (`pnpm contabilidad:verificar`): reglas de consistencia del libro
 * sobre la base ya restaurada y migrada (R4, `contratos/respaldos-y-migracion.md`). Imprime un informe en
 * Markdown (o JSON con --json) y sale con 1 si algo no cuadra: `argosisp restaurar` no abre el sistema
 * en ese caso. Solo lee. Lógica en `app/ledger/verificacion_restauracion.ts`.
 */
export default class ContabilidadVerificar extends BaseCommand {
    static commandName = 'contabilidad:verificar'
    static description =
        'Verifica la consistencia del libro (Debe = Haber, auxiliar de clientes, sellos) tras restaurar'

    static options: CommandOptions = {
        startApp: true,
    }

    @flags.number({ description: 'Solo esta empresa (core.empresas.id); sin ella, todas' })
    declare empresa?: number

    @flags.string({ description: 'Escribe el informe en este archivo además de imprimirlo' })
    declare salida?: string

    @flags.boolean({ description: 'Informe en JSON en lugar de Markdown' })
    declare json?: boolean

    async run() {
        const { verificarConsistenciaLibro, informeConsistenciaMarkdown } =
            await import('#ledger/verificacion_restauracion')
        const informe = await verificarConsistenciaLibro({ empresaId: this.empresa })
        const texto = this.json
            ? `${JSON.stringify(informe, null, 2)}\n`
            : informeConsistenciaMarkdown(informe)
        if (this.salida) await writeFile(this.salida, texto)
        process.stdout.write(texto)
        this.exitCode = informe.ok ? 0 : 1
    }
}
