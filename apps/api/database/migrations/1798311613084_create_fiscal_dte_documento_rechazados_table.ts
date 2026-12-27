import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Rendimiento de `GET /facturas`: el conteo de la pestaña «SAT por resolver» (y el filtro `sat`) busca
 * facturas sin DTE vigente y con un DTE rechazado (`facturas_filtros.ts`). Los vigentes ya tienen el
 * índice único parcial `dte_documento_vigente`; este cubre los rechazados, que son pocos.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(
            `CREATE INDEX dte_documento_rechazado ON fiscal.dte (documento_id) WHERE estado = 'rechazado'`,
        )
    }

    async down() {
        this.schema.raw('DROP INDEX IF EXISTS fiscal.dte_documento_rechazado')
    }
}
