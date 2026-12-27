import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Directorio de clientes: último estado conocido de cada conexión (pedido de A4, pantalla Servidores).
 * Una fila por servidor, que reemplaza cada intento real contra el dueño («Probar», búsqueda o
 * lectura): resultado, motivo, cuándo se intentó por última vez, cuándo respondió por última vez y el
 * contrato que dijo hablar. Sin TTL: se actualiza al ocurrir (regla 5). El circuito (fallos seguidos y
 * pausa) sigue en Redis porque su pausa de 30 s es disponibilidad, no un dato.
 *
 * Sin llave foránea a `core.directorio_servidores` a propósito: el intento se guarda en otra conexión
 * mientras «Probar» o «Dar de baja» tienen la fila del servidor `FOR UPDATE`, y el `FOR KEY SHARE` de la
 * llave foránea esperaría a esa misma transacción. Los servidores nunca se borran (la baja es una marca).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE core.directorio_servidores_estado (
                servidor_id bigint PRIMARY KEY,
                resultado text NOT NULL CHECK (
                    resultado IN ('ok', 'sin_respuesta', 'sin_acceso', 'incompatible', 'error_negocio')
                ),
                motivo text,
                problema text,
                origen text NOT NULL CHECK (origen IN ('prueba', 'busqueda', 'lectura')),
                contrato_directorio text,
                ultimo_intento_en timestamptz NOT NULL,
                ultimo_exito_en timestamptz
            );
        `)
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS core.directorio_servidores_estado;`)
    }
}
