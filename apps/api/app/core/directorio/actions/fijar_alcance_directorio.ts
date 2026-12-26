import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ConflictoVersion, NoEncontrado, ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { servidoresVivos } from '#core/directorio/servidores'
import { verAlcanceSujeto, type VistaAlcanceSujeto } from '#core/directorio/consultas_admin'

export interface EntradaFijarAlcance {
    sujeto_tipo: 'rol' | 'usuario'
    sujeto_id: number
    excluir_propio: boolean | null
    pares: Array<{
        servidor_id: number
        empresa_id: number
        nivel: 'resultado' | 'basica' | 'servicios' | 'ninguno'
    }>
    version: number
}

/**
 * `directorio.fijar_alcance` (permiso `directorio.alcance`, contrato Iris 0.20.0 §16.3): reemplaza el
 * alcance de directorio de un rol o de un usuario (lista de servidor, empresa y nivel máximo, y «excluir el
 * propio»). Cada par nombra un servidor vivo y una empresa que ese servidor expone (en el propio, una
 * empresa activa). `ninguno` solo en un usuario (quita el par que le da un rol). Control por `version`
 * (0 si el sujeto no tenía alcance): otra versión responde `409`. Diff en `audit.cambios` y
 * `directorio.alcance_cambiado`.
 */
export default class FijarAlcanceDirectorio extends DomainAction<EntradaFijarAlcance, VistaAlcanceSujeto> {
    readonly nombre = 'directorio.fijar_alcance'

    protected async handle(input: EntradaFijarAlcance, t: Transaccion): Promise<VistaAlcanceSujeto> {
        t.fijarEmpresa(null)
        const tabla = input.sujeto_tipo === 'rol' ? 'core.roles' : 'core.usuarios'
        const existe = await t.trx.from(tabla).where('id', input.sujeto_id).select('id').first()
        if (!existe) {
            throw new NoEncontrado(
                `${input.sujeto_tipo === 'rol' ? 'El rol' : 'El usuario'} ${input.sujeto_id} no existe`,
            )
        }
        t.fijarEntidad(input.sujeto_tipo, input.sujeto_id)
        await t.trx.rawQuery(`SELECT pg_advisory_xact_lock(hashtext(?))`, [
            `directorio:alcance:${input.sujeto_tipo}:${input.sujeto_id}`,
        ])
        const antes = await verAlcanceSujeto(input.sujeto_tipo, input.sujeto_id, t.trx)
        if (antes.version !== input.version) {
            throw new ConflictoVersion('core.directorio_alcance_opciones', input.sujeto_id)
        }

        const lista = await servidoresVivos(t.trx)
        const vivos = new Map(lista.map((s) => [s.id, s]))
        const errores: ErrorCampo[] = []
        const vistos = new Set<string>()
        input.pares.forEach((par, i) => {
            const servidor = vivos.get(par.servidor_id)
            const k = `${par.servidor_id}:${par.empresa_id}`
            if (!servidor) {
                errores.push({
                    field: `pares.${i}.servidor_id`,
                    rule: 'servidor_no_disponible',
                    message: 'El servidor no existe o está dado de baja',
                })
            } else if (!servidor.empresas.some((e) => e.id === par.empresa_id)) {
                errores.push({
                    field: `pares.${i}.empresa_id`,
                    rule: 'empresa_no_expuesta',
                    message: 'Ese servidor no expone esa empresa',
                })
            }
            if (par.nivel === 'ninguno' && input.sujeto_tipo !== 'usuario') {
                errores.push({
                    field: `pares.${i}.nivel`,
                    rule: 'ninguno_solo_usuario',
                    message: '`ninguno` solo vale en el alcance de un usuario',
                })
            }
            if (vistos.has(k)) {
                errores.push({ field: `pares.${i}`, rule: 'distinct', message: 'Par repetido' })
            }
            vistos.add(k)
        })
        if (errores.length > 0) throw new ValidacionFallida(errores)

        await t.trx
            .from('core.directorio_alcances')
            .where({ sujeto_tipo: input.sujeto_tipo, sujeto_id: input.sujeto_id })
            .delete()
        if (input.pares.length > 0) {
            await t.trx.table('core.directorio_alcances').multiInsert(
                input.pares.map((p) => ({
                    sujeto_tipo: input.sujeto_tipo,
                    sujeto_id: input.sujeto_id,
                    servidor_id: p.servidor_id,
                    empresa_id: p.empresa_id,
                    nivel: p.nivel,
                })),
            )
        }
        await t.trx.rawQuery(
            `INSERT INTO core.directorio_alcance_opciones (sujeto_tipo, sujeto_id, excluir_propio, version)
             VALUES (?, ?, ?, 1)
             ON CONFLICT (sujeto_tipo, sujeto_id)
             DO UPDATE SET excluir_propio = EXCLUDED.excluir_propio,
                           version = core.directorio_alcance_opciones.version + 1,
                           updated_at = now()`,
            [input.sujeto_tipo, input.sujeto_id, input.excluir_propio as unknown as string],
        )
        const despues = await verAlcanceSujeto(input.sujeto_tipo, input.sujeto_id, t.trx)
        const entidad = { tipo: `directorio_alcance_${input.sujeto_tipo}`, id: input.sujeto_id }
        const campos = await t.registrarCambios(
            entidad,
            { pares: antes.pares, excluir_propio: antes.excluir_propio },
            { pares: despues.pares, excluir_propio: despues.excluir_propio },
        )
        if (campos.length > 0) {
            await t.emit('directorio.alcance_cambiado', {
                rol_id: input.sujeto_tipo === 'rol' ? input.sujeto_id : null,
                usuario_id: input.sujeto_tipo === 'usuario' ? input.sujeto_id : null,
                campos,
            })
        }
        return despues
    }
}
