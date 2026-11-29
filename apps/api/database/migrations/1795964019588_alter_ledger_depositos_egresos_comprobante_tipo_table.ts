import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A3 · pedidos de A4 sobre cajas y efectivo (27 nov 2026).
 *
 * - `ledger.depositos`: foto o PDF de la boleta del depósito (`archivo*`, opcional). El archivo vive
 *   en el almacenamiento compartido de los comprobantes (`COMPROBANTES_DIR/depositos/…`), nunca en
 *   la base ni en el disco de una instancia; la fila guarda la ruta, el tipo, el tamaño y el nombre.
 *   Los depósitos son solo inserción: el archivo se sube al registrarlos.
 * - `ledger.egresos.comprobante_tipo`: `ticket`, `factura` o `recibo`. Los egresos que ya tenían
 *   comprobante quedan en null (no se inventa el dato) y la API lo dice.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE ledger.depositos
                ADD COLUMN archivo text,
                ADD COLUMN archivo_tipo text
                    CONSTRAINT depositos_archivo_tipo CHECK (
                        archivo_tipo IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
                ADD COLUMN archivo_tamano integer
                    CONSTRAINT depositos_archivo_tamano CHECK (archivo_tamano > 0),
                ADD COLUMN archivo_nombre text,
                ADD CONSTRAINT depositos_archivo_completo CHECK (
                    (archivo IS NULL AND archivo_tipo IS NULL AND archivo_tamano IS NULL AND archivo_nombre IS NULL)
                    OR (archivo IS NOT NULL AND archivo_tipo IS NOT NULL AND archivo_tamano IS NOT NULL));

            ALTER TABLE ledger.egresos
                ADD COLUMN comprobante_tipo text
                    CONSTRAINT egresos_comprobante_tipo CHECK (comprobante_tipo IN ('ticket', 'factura', 'recibo'));
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE ledger.egresos DROP COLUMN comprobante_tipo;
            ALTER TABLE ledger.depositos
                DROP CONSTRAINT depositos_archivo_completo,
                DROP COLUMN archivo, DROP COLUMN archivo_tipo, DROP COLUMN archivo_tamano, DROP COLUMN archivo_nombre;
        `)
    }
}
