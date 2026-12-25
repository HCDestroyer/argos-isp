import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * INF-7 de la auditoría de seguridad 2026-12: el respaldo remoto exige cifrado. Sin clave `age`,
 * `respaldar.sh` ya no copia al remoto y el respaldo queda `solo_local`. Esta columna dice por qué:
 *
 * - `sin_cifrar`: no está cifrado, así que nunca se sube (falta la clave: `argosisp clave-respaldos`);
 * - `copia_pendiente`: está cifrado y la copia falló; la siguiente corrida la reintenta.
 *
 * null con `local` (sin destino remoto) o `local_y_remoto`. Las filas existentes quedan en null y el
 * cron `respaldos.sincronizar` las completa con lo que diga el agente.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE core.respaldos
                ADD COLUMN IF NOT EXISTS ubicacion_motivo text
                    CHECK (ubicacion_motivo IN ('sin_cifrar', 'copia_pendiente'))
        `)
    }

    async down() {
        this.schema.raw('ALTER TABLE core.respaldos DROP COLUMN IF EXISTS ubicacion_motivo')
    }
}
