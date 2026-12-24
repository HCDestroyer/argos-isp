import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Padre del plan partido en grupos (`contratos/control-velocidad.md` §14.3, pedido del PM del 24 dic 2026):
 * un plan cuyo padre `argosisp-plan-<id>` no cabe en los 128 elementos del `target` de RouterOS se parte
 * en `argosisp-plan-<id>-g<k>`. Cada fila dice en qué grupo está un servicio en ese router y plan; la
 * asignación es estable (un alta o una baja no mueve a los demás). Sin filas para un router y plan = un
 * solo padre. La escribe `routeros/grupos_padre.ts` (`sincronizarGruposPadre`) dentro del lock del router.
 *
 * - `peso`: elementos del `target` que el servicio aporta en el peor caso (1 por sesión PPPoE, los de su
 *   cola en `cola_simple` y `pcq_plan`); la suma por grupo no pasa de 120 al asignar.
 * - Si el servicio cambia de router o de plan, la fila deja de valer (las lecturas cruzan router y plan) y
 *   la siguiente sincronización la reemplaza o la borra.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE network.grupos_padre (
                servicio_id bigint PRIMARY KEY REFERENCES core.servicios (id) ON DELETE CASCADE,
                router_id bigint NOT NULL REFERENCES network.routers (id) ON DELETE CASCADE,
                plan_id bigint NOT NULL REFERENCES network.planes (id) ON DELETE CASCADE,
                grupo smallint NOT NULL CHECK (grupo >= 1),
                peso smallint NOT NULL CHECK (peso >= 1),
                asignado_en timestamptz NOT NULL DEFAULT now()
            );
            CREATE INDEX grupos_padre_router_plan ON network.grupos_padre (router_id, plan_id, grupo);
        `)
    }

    async down() {
        this.schema.raw('DROP TABLE network.grupos_padre')
    }
}
