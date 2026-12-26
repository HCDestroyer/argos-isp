import { DomainAction, type Transaccion } from '#shared/domain_action'
import type { ContextoAccion } from '#shared/contexto'
import { leerAjustesDirectorio } from '#core/directorio/ajustes'
import { buscarEnDirectorio, validarBusqueda, type ResultadoBusqueda } from '#core/directorio/consulta'
import { guardarMarcas } from '#core/directorio/marcas'
import { RechazoPersona, resolverPersona, type OrigenDirectorio } from '#core/directorio/persona'
import { claveConector, clavePersona, exigirTopes } from '#core/directorio/topes'

type Respuesta = ResultadoBusqueda['respuesta']

/** Entrada interna: lo ya resuelto fuera de la transacción (o el error que hay que auditar). */
interface Preparado {
    resultado?: ResultadoBusqueda
    limite?: number
    error?: unknown
}

/**
 * `directorio.buscar` (contrato Iris 0.20.0 §16.4 y §16.8): busca en los servidores del alcance de la
 * persona, en paralelo y sin copiar datos. La usan Iris (con `X-Iris-Actor`) y el panel del Argos
 * directorio.
 *
 * - Las comprobaciones de §16.3 (`resolverPersona`), los topes, la validación y las consultas a los dueños
 *   corren **antes** de abrir la transacción: no se tiene una conexión a Postgres abierta mientras se
 *   espera a otros servidores. Después, una transacción corta audita y guarda las marcas de `sin_acceso`.
 * - Auditoría: actor = el usuario de Argos vinculado (vía = el token Iris), canal `api`, `X-Iris-Actor` y
 *   `X-Iris-Conversacion` guardados. Entrada `{ tipo_q, limite, servidores[] { id, estado, motivo,
 *   resultados } }`; nunca el texto buscado. Un error de §16.7 también deja su fila, con el actor que ya
 *   se conocía.
 */
export default class BuscarEnDirectorio extends DomainAction<Preparado, Respuesta> {
    readonly nombre = 'directorio.buscar'

    /** Punto de entrada de la ruta. */
    async buscar(cuerpo: unknown, origen: OrigenDirectorio, ctxBase: ContextoAccion): Promise<Respuesta> {
        const inicio = Date.now()
        let ctx = ctxBase
        let preparado: Preparado
        try {
            const resuelta = await resolverPersona(origen, ctxBase, this.nombre)
            ctx = resuelta.ctx
            const persona = resuelta.persona
            const ajustes = await leerAjustesDirectorio()
            await exigirTopes([
                {
                    alcance: 'persona',
                    clave: clavePersona('busquedas', persona.clavePersona),
                    tope: ajustes.busquedas_persona_minuto,
                    ventanaS: 60,
                },
                {
                    alcance: 'persona',
                    clave: clavePersona('busquedas_dia', persona.clavePersona),
                    tope: ajustes.busquedas_persona_dia,
                    ventanaS: 86_400,
                },
                ...(origen.esIris
                    ? [
                          {
                              alcance: 'conector' as const,
                              clave: claveConector(),
                              tope: ajustes.busquedas_conector_minuto,
                              ventanaS: 60,
                          },
                      ]
                    : []),
            ])
            const peticion = validarBusqueda(cuerpo)
            preparado = {
                resultado: await buscarEnDirectorio(persona, peticion, inicio),
                limite: peticion.limite,
            }
        } catch (error) {
            if (error instanceof RechazoPersona) {
                ctx = error.ctx
                preparado = { error: error.causa }
            } else {
                preparado = { error }
            }
        }
        return this.execute(preparado, ctx)
    }

    protected override ajustarEntradaAuditada(entrada: unknown): unknown {
        return { limite: (entrada as Preparado).limite ?? null }
    }

    protected async handle(input: Preparado, t: Transaccion): Promise<Respuesta> {
        t.fijarEmpresa(null)
        if (input.error !== undefined) throw input.error
        const r = input.resultado!
        await guardarMarcas(t, r.marcas)
        t.fijarEntradaAuditada({
            tipo_q: r.tipoQ,
            limite: input.limite ?? 20,
            servidores: r.respuesta.servidores.map((s) => ({
                id: s.id,
                estado: s.estado,
                motivo: s.motivo,
                resultados: s.resultados,
            })),
        })
        return r.respuesta
    }
}
