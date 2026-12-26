import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Directorio de clientes, aviso en la campana (diseño del directorio aprobado el 26 dic 2026, ◆ 1): un
 * servidor conectado que queda «Versión incompatible» guarda desde cuándo (`incompatible_desde`), igual que
 * `sin_acceso_desde`. Con los dos, cada aviso tiene un id estable por cambio de estado (servidor, estado,
 * motivo y desde) y se cierra solo cuando el servidor vuelve a responder.
 *
 * Las filas que ya están incompatibles (versión mayor distinta de 1) toman `updated_at` como inicio.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE core.directorio_servidores ADD COLUMN incompatible_desde timestamptz;

            UPDATE core.directorio_servidores
               SET incompatible_desde = updated_at
             WHERE NOT propio
               AND coalesce(contrato_directorio, '') <> ''
               AND contrato_directorio !~ '^1\\.';
        `)
    }

    async down() {
        this.schema.raw(`ALTER TABLE core.directorio_servidores DROP COLUMN IF EXISTS incompatible_desde;`)
    }
}
