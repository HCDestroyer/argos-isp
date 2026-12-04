import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { cifrar } from '#shared/cifrado'
import { verificarVersion } from '#shared/version'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { normalizarUrl, type ConfigSmartOlt } from '#integraciones/equipos/configuracion'
import * as smartolt from '#integraciones/equipos/smartolt'
import { errorDeLectura } from '#integraciones/equipos/smartolt_configuracion'
import {
    CompartidaSinAlcance,
    TABLA_INSTANCIAS,
    TABLA_OLTS,
    TABLA_PERFILES,
    alcanceGlobal,
    empresaQueMira,
    exigirNombreLibre,
    exigirUrlLibre,
    instanciaAdministrable,
    instanciaDesdeFila,
    instanciaSinSecretos,
    vistaInstancia,
    type FilaInstancia,
    type VistaInstancia,
} from '#integraciones/equipos/smartolt_instancias'

export interface PerfilInstanciaEntrada {
    /** id de la OLT en SmartOLT (`get_olts`), de esta instancia */
    smartolt_olt_id: string
    plan_id?: number | null
    /** número del preset (compatibilidad); este o `authorization_preset_nombre` */
    authorization_preset_id?: number
    /** P4: nombre del preset en SmartOLT; Argos lo busca en esa OLT (una llamada por OLT) */
    authorization_preset_nombre?: string
    pon_type?: 'gpon' | 'epon' | null
}

/** Perfil ya con el número del preset (y su nombre si se eligió por nombre). */
interface PerfilResuelto {
    smartolt_olt_id: string
    plan_id?: number | null
    authorization_preset_id: number
    authorization_preset_nombre: string | null
    pon_type?: 'gpon' | 'epon' | null
}

export interface EntradaEditarInstancia {
    id: number
    version: number
    nombre?: string
    url?: string
    /** Omitido: se conserva; texto: se reemplaza. Nunca vuelve */
    token?: string
    activo?: boolean
    nota?: string | null
    /** el token de SmartOLT tiene restricciones de zona o VLAN (SmartOLT esconde lo de afuera) */
    token_restringido?: boolean
    /**
     * la cuenta usa el TR-069 integrado de SmartOLT (§10). Apagarla a mano la deja bloqueada: la detección
     * automática no la vuelve a encender; encenderla a mano quita el bloqueo
     */
    tr069?: boolean
    tr069_perfil?: string | null
    tr069_interfaz?: 'wan' | 'mgmt' | 'dhcp' | null
    pppoe_por_tr069?: boolean
    /** pasar a compartida o devolverla a una empresa (solo con alcance global) */
    compartida?: boolean
    /** la empresa dueña (sin `compartida`); con acceso a ella. Por defecto se conserva (o la activa) */
    empresa_id?: number | null
    /** reemplaza todos los perfiles de autorización de las OLT de esta instancia */
    perfiles?: PerfilInstanciaEntrada[]
}

/**
 * `smartolt.editar_instancia` (`PUT /integraciones/smartolt/instancias/:id`, §5.1).
 *
 * - `version` (409 `conflicto_version`). Una compartida, o volverla compartida, solo con alcance global.
 * - Cambiar URL o token **borra la última prueba**: deja de estar operativa hasta probarla.
 * - `perfiles` reemplaza los perfiles de las OLT de la instancia; una OLT que todavía no se sincronizó
 *   se crea `origen: manual`. Cada cambio queda en `audit.cambios` (el token como `***`).
 * - Emite `equipos.config_cambiada` (`accion: editada`) con los nombres de lo que cambió.
 */
export default class EditarInstanciaSmartOlt extends DomainAction<EntradaEditarInstancia, VistaInstancia> {
    readonly nombre = 'smartolt.editar_instancia'
    protected override readonly camposEntradaOcultos = ['token']

    protected async handle(input: EntradaEditarInstancia, t: Transaccion): Promise<VistaInstancia> {
        const antes = await instanciaAdministrable(t.trx, t.ctx, input.id)
        t.fijarEntidad('instancia_smartolt', input.id)
        t.fijarEmpresa(antes.empresa_id === null ? null : Number(antes.empresa_id))
        verificarVersion('integraciones.smartolt_instancias', input.id, antes.version, input.version)

        const errores: ErrorCampo[] = []
        const cambios: Record<string, unknown> = {}
        if (input.nombre !== undefined) {
            const nombre = input.nombre.trim()
            if (!nombre) errores.push({ field: 'nombre', rule: 'requerido', message: 'Ponle un nombre' })
            else if (nombre !== antes.nombre) cambios.nombre = nombre
        }
        if (input.url !== undefined) {
            const r = normalizarUrl(input.url.trim(), 'smartolt')
            if (r.error) errores.push({ field: 'url', rule: 'url', message: r.error })
            else if (r.url !== antes.url) cambios.url = r.url
        }
        if (input.token !== undefined) {
            const token = input.token.trim()
            if (token.length < 8) {
                errores.push({
                    field: 'token',
                    rule: 'minLength',
                    message: 'El token de SmartOLT es más largo',
                })
            } else {
                cambios.token_cifrado = cifrar(token)
            }
        }
        if (input.activo !== undefined && input.activo !== antes.activo) cambios.activo = input.activo
        if (input.token_restringido !== undefined && input.token_restringido !== antes.token_restringido) {
            cambios.token_restringido = input.token_restringido
        }
        if (input.tr069 !== undefined) {
            if (input.tr069 !== Boolean(antes.tr069)) cambios.tr069 = input.tr069
            // decisión del PM (3 dic 2026): el apagado a mano se queda; encender a mano lo suelta
            if (!input.tr069 !== Boolean(antes.tr069_bloqueado)) cambios.tr069_bloqueado = !input.tr069
        }
        if (input.tr069_perfil !== undefined) {
            const perfil = input.tr069_perfil?.trim() || null
            if (perfil !== (antes.tr069_perfil ?? null)) cambios.tr069_perfil = perfil
        }
        if (input.tr069_interfaz !== undefined && input.tr069_interfaz !== (antes.tr069_interfaz ?? null)) {
            cambios.tr069_interfaz = input.tr069_interfaz
        }
        if (input.pppoe_por_tr069 !== undefined && input.pppoe_por_tr069 !== Boolean(antes.pppoe_por_tr069)) {
            cambios.pppoe_por_tr069 = input.pppoe_por_tr069
        }
        if (input.nota !== undefined) {
            const nota = input.nota?.trim() || null
            if (nota !== (antes.nota ?? null)) cambios.nota = nota
        }
        const compartidaFinal = input.compartida ?? antes.empresa_id === null
        if (compartidaFinal !== (antes.empresa_id === null)) {
            if (!alcanceGlobal(t.ctx)) throw new CompartidaSinAlcance()
        }
        const duenaFinal = compartidaFinal
            ? null
            : (input.empresa_id ??
              (antes.empresa_id === null ? exigirEmpresaActivaDelContexto(t.ctx) : Number(antes.empresa_id)))
        if (duenaFinal !== null) exigirAccesoEmpresa(t.ctx, duenaFinal)
        if (duenaFinal !== (antes.empresa_id === null ? null : Number(antes.empresa_id))) {
            cambios.empresa_id = duenaFinal
        }
        if (input.perfiles) {
            const vistos = new Set<string>()
            input.perfiles.forEach((p, i) => {
                if (p.authorization_preset_id === undefined && !p.authorization_preset_nombre) {
                    errores.push({
                        field: `perfiles.${i}.authorization_preset_id`,
                        rule: 'requerido',
                        message: 'Elige el perfil de autorización por su nombre o su número',
                    })
                }
                const k = `${p.smartolt_olt_id.trim()}:${p.plan_id ?? 0}`
                if (vistos.has(k)) {
                    errores.push({
                        field: `perfiles.${i}`,
                        rule: 'unico',
                        message: 'Ya hay un perfil para esa OLT y ese plan',
                    })
                }
                vistos.add(k)
            })
        }
        if (errores.length > 0) throw new ValidacionFallida(errores)

        const empresaFinal =
            'empresa_id' in cambios ? (cambios.empresa_id as number | null) : antes.empresa_id
        if ('url' in cambios) await exigirUrlLibre(t.trx, String(cambios.url), input.id)
        if ('nombre' in cambios || 'empresa_id' in cambios) {
            await exigirNombreLibre(
                t.trx,
                empresaFinal === null ? null : Number(empresaFinal),
                String(cambios.nombre ?? antes.nombre),
                input.id,
            )
        }
        // Una prueba vale solo para la URL y el token con los que se hizo
        if ('url' in cambios || 'token_cifrado' in cambios) {
            Object.assign(cambios, {
                probado_en: null,
                prueba_ok: null,
                prueba_error: null,
                prueba_latencia_ms: null,
                probado_por_id: null,
            })
        }

        const campos = Object.keys(cambios)
            .filter(
                (k) =>
                    ![
                        'probado_en',
                        'prueba_ok',
                        'prueba_error',
                        'prueba_latencia_ms',
                        'probado_por_id',
                    ].includes(k),
            )
            .map((k) => (k === 'token_cifrado' ? 'token' : k === 'empresa_id' ? 'empresa' : k))
        let perfilesCambiaron = false
        if (input.perfiles) {
            const config = instanciaDesdeFila({ ...antes, ...cambios } as FilaInstancia).config
            const resueltos = await this.resolverPresets(input.perfiles, config)
            perfilesCambiaron = await this.reemplazarPerfiles(t, input.id, resueltos)
        }
        if (perfilesCambiaron) campos.push('perfiles')

        if (campos.length > 0) {
            await t.trx
                .from(TABLA_INSTANCIAS)
                .where('id', input.id)
                .update({ ...cambios, version: antes.version + 1, updated_at: new Date() })
        }
        const despues = (await t.trx.from(TABLA_INSTANCIAS).where('id', input.id).first()) as FilaInstancia
        if (Object.keys(cambios).length > 0) {
            await t.registrarCambios(
                { tipo: 'instancia_smartolt', id: input.id },
                instanciaSinSecretos(antes),
                instanciaSinSecretos(despues, 'token_cifrado' in cambios),
            )
        }
        if (campos.length > 0) {
            await t.emit('equipos.config_cambiada', {
                sistema: 'smartolt',
                empresa_id: despues.empresa_id === null ? null : Number(despues.empresa_id),
                instancia_id: input.id,
                accion: 'editada',
                campos,
                operativa: instanciaDesdeFila(despues).operativa,
            })
        }
        return vistaInstancia(despues, t.trx, empresaQueMira(t.ctx))
    }

    /**
     * P4: los perfiles elegidos por nombre se buscan en SmartOLT (`get_authorization_presets?olt_id=`, una
     * llamada por OLT y en el presupuesto de la cuenta). Con número, se usa el número (compatibilidad).
     * Nombre que no existe o que está dos veces en esa OLT: `422` en `perfiles.N.authorization_preset_nombre`.
     */
    private async resolverPresets(
        perfiles: PerfilInstanciaEntrada[],
        config: ConfigSmartOlt | null,
    ): Promise<PerfilResuelto[]> {
        const porOlt = new Map<string, smartolt.PresetSmartOlt[] | null>()
        const errores: ErrorCampo[] = []
        const salida: PerfilResuelto[] = []
        for (const [i, p] of perfiles.entries()) {
            const nombre = p.authorization_preset_nombre?.trim() || null
            if (p.authorization_preset_id !== undefined || !nombre) {
                salida.push({
                    ...p,
                    authorization_preset_id: p.authorization_preset_id!,
                    authorization_preset_nombre: nombre,
                })
                continue
            }
            const campo = `perfiles.${i}.authorization_preset_nombre`
            if (!config) {
                errores.push({
                    field: campo,
                    rule: 'smartolt',
                    message: 'El token de la instancia no se puede leer',
                })
                continue
            }
            const olt = p.smartolt_olt_id.trim()
            if (!porOlt.has(olt)) {
                try {
                    porOlt.set(olt, await smartolt.presetsAutorizacion(config, olt))
                } catch (error) {
                    throw errorDeLectura(error)
                }
            }
            const presets = porOlt.get(olt)
            const iguales = (presets ?? []).filter((x) => x.nombre.toLowerCase() === nombre.toLowerCase())
            if (presets === null) {
                errores.push({
                    field: campo,
                    rule: 'smartolt',
                    message: 'La cuenta de SmartOLT no tiene perfiles de autorización',
                })
            } else if (iguales.length !== 1) {
                errores.push({
                    field: campo,
                    rule: iguales.length === 0 ? 'no_existe' : 'ambiguo',
                    message:
                        iguales.length === 0
                            ? `La OLT ${olt} no tiene un perfil «${nombre}» en SmartOLT`
                            : `La OLT ${olt} tiene más de un perfil «${nombre}»: elige por número`,
                })
            } else {
                salida.push({
                    ...p,
                    authorization_preset_id: iguales[0]!.id,
                    authorization_preset_nombre: iguales[0]!.nombre,
                })
            }
        }
        if (errores.length > 0) throw new ValidacionFallida(errores)
        return salida
    }

    /** Reemplaza los perfiles de las OLT de la instancia; true si cambió algo. */
    private async reemplazarPerfiles(
        t: Transaccion,
        instanciaId: number,
        perfiles: PerfilResuelto[],
    ): Promise<boolean> {
        const resumen = (filas: Array<Record<string, unknown>>) =>
            filas
                .map(
                    (f) =>
                        `${String(f.smartolt_olt_id).trim()}/${f.plan_id ?? '*'}→${f.authorization_preset_id}${f.authorization_preset_nombre ? ` «${f.authorization_preset_nombre}»` : ''} ${f.pon_type ?? 'gpon'}`,
                )
                .sort()
        const previos = resumen(
            (await t.trx
                .from(`${TABLA_PERFILES} as p`)
                .join(`${TABLA_OLTS} as o`, 'o.id', 'p.smartolt_olt_ref_id')
                .where('o.instancia_id', instanciaId)
                .select(
                    'o.smartolt_olt_id',
                    'p.plan_id',
                    'p.authorization_preset_id',
                    'p.authorization_preset_nombre',
                    'p.pon_type',
                )) as Array<Record<string, unknown>>,
        )
        const nuevos = resumen(perfiles as unknown as Array<Record<string, unknown>>)
        if (previos.join('|') === nuevos.join('|')) return false
        await t.trx
            .from(TABLA_PERFILES)
            .whereIn(
                'smartolt_olt_ref_id',
                t.trx.from(TABLA_OLTS).where('instancia_id', instanciaId).select('id'),
            )
            .delete()
        for (const p of perfiles) {
            const oltId = p.smartolt_olt_id.trim()
            await t.trx
                .knexQuery()
                .table(TABLA_OLTS)
                .insert({ instancia_id: instanciaId, smartolt_olt_id: oltId, origen: 'manual' })
                .onConflict(['instancia_id', 'smartolt_olt_id'])
                .ignore()
            const ref = (await t.trx
                .from(TABLA_OLTS)
                .where({ instancia_id: instanciaId, smartolt_olt_id: oltId })
                .select('id')
                .firstOrFail()) as { id: number }
            await t.trx
                .insertQuery()
                .table(TABLA_PERFILES)
                .insert({
                    smartolt_olt_ref_id: ref.id,
                    plan_id: p.plan_id ?? null,
                    authorization_preset_id: p.authorization_preset_id,
                    authorization_preset_nombre: p.authorization_preset_nombre,
                    pon_type: p.pon_type ?? 'gpon',
                })
        }
        await t.registrarCambios(
            { tipo: 'instancia_smartolt', id: instanciaId },
            { perfiles: previos },
            { perfiles: nuevos },
        )
        return true
    }
}
