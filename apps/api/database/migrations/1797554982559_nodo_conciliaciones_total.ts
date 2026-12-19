import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Total de la corrida de conciliación con Nodo (diseño «Configuración de TV», ◆5): la barra de avance
 * de «Conciliar ahora» necesita saber cuántos servicios va a revisar (`total`) y en cuántos lotes
 * (`lotes_total`). Se fijan al empezar el recorrido; las corridas anteriores quedan en null.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE integraciones.nodo_conciliaciones
                ADD COLUMN IF NOT EXISTS total integer NULL CHECK (total >= 0),
                ADD COLUMN IF NOT EXISTS lotes_total integer NULL CHECK (lotes_total >= 0);
        `)
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE integraciones.nodo_conciliaciones
                DROP COLUMN IF EXISTS total,
                DROP COLUMN IF EXISTS lotes_total;
        `)
    }
}
