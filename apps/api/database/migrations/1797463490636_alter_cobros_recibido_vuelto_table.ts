import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Efectivo recibido y vuelto de un cobro en caja (pedido de A4). Solo para el recibo y la
 * auditoría: a la caja entra `monto` (lo que se aplica); el vuelto nunca fue dinero de la caja,
 * así que no tiene asiento. Se guarda en el cobro (no en cada pago) porque un cobro en efectivo
 * de varias empresas se divide en un pago por empresa y el cliente entregó un solo billete.
 * `billing.cobros` es inmutable (trigger): los dos campos se escriben al insertar.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE billing.cobros
                ADD COLUMN recibido numeric(14, 2) CHECK (recibido > 0),
                ADD COLUMN vuelto numeric(14, 2) CHECK (vuelto >= 0),
                ADD CONSTRAINT cobros_recibido_vuelto CHECK ((recibido IS NULL) = (vuelto IS NULL));
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE billing.cobros
                DROP CONSTRAINT cobros_recibido_vuelto,
                DROP COLUMN recibido,
                DROP COLUMN vuelto;
        `)
    }
}
