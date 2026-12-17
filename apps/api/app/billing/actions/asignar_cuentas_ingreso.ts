import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { ConflictoVersion, NoEncontrado } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { exigirEmpresaActiva, resolverEmpresaActiva } from '#core/empresas'
import {
    exigirCuentaAsignable,
    errorReferencia,
    type AmbitoCuenta,
    type ClaveDefecto,
    type Componente,
    type CuentaResumen,
} from '#billing/cuentas_ingreso'

/**
 * `libro.asignar_cuentas` (`POST /libro/cuentas-ingreso/asignar` y `POST /libro/cuentas-ingreso/defecto/:clave`;
 * diseño aprobado el 16 dic 2026, `contratos/cuentas-ingreso.md`): a qué cuenta de ingreso va lo que
 * se cobra en la empresa (la indicada o la activa).
 *
 * - `ambito = defecto` con `clave`: la de siempre de un tipo de cobro; `cuenta_id` null = la de fábrica.
 * - `ambito = plan | concepto | adicional` con `referencias[]` (uno o varios a la vez): la propia de
 *   cada uno; `cuenta_id` null = «usar la de siempre». En planes, una por componente (`componente`;
 *   sin él, internet si el plan lo trae o su único componente). El concepto guarda su cuenta en
 *   `billing.conceptos_cargo.cuenta_codigo` (y sube su `version`).
 * - La cuenta: 4.1 o subcuenta, imputable, activa, común o de la empresa, no del sistema (422
 *   `cuenta_no_permitida`, `cuenta_inactiva`, `cuenta_de_otra_empresa` en `cuenta_id`). 422
 *   `componente_inexistente` si el plan no trae ese componente; `concepto_no_facturable` si el concepto
 *   va a 4.3.01 (B11); `referencia_de_otra_empresa` si el concepto o adicional no es de la empresa.
 * - `version` por referencia (o la del defecto): la leída en `GET /libro/cuentas-ingreso*` (0 = nunca
 *   se asignó); distinta → 409 `conflicto_version` y no se guarda nada.
 * - Una fila de `audit.cambios` por cada cosa que cambió (`cuenta_ingreso` o `concepto_cargo`) y un
 *   `libro.cuentas_ingreso_cambiadas` si algo cambió. Lo ya facturado no se toca: solo aplica a las
 *   facturas que se emitan desde ahora.
 */

export interface ReferenciaCuenta {
    id: number
    componente?: Componente | null
    version: number
}

export interface EntradaAsignarCuentas {
    empresa_id?: number | null
    ambito: AmbitoCuenta
    /** solo en `defecto` */
    clave?: ClaveDefecto | null
    /** en `defecto`, la versión leída */
    version?: number | null
    /** en `plan`, `concepto` y `adicional` */
    referencias?: ReferenciaCuenta[]
    /** null = la de siempre (en `defecto`: la de fábrica) */
    cuenta_id: number | null
}

export interface CambioCuenta {
    clave: ClaveDefecto | null
    referencia_id: number | null
    componente: Componente | null
    /** código de la cuenta propia antes y después (null = la de siempre o la de fábrica) */
    de: string | null
    a: string | null
    version: number
}

export interface ResultadoAsignarCuentas {
    empresa_id: number
    ambito: AmbitoCuenta
    cuenta: CuentaResumen | null
    cambios: CambioCuenta[]
}

interface Objetivo {
    campo: string
    clave: ClaveDefecto | null
    referencia_id: number | null
    componente: Componente | null
    version: number
}

export default class AsignarCuentasIngreso extends DomainAction<
    EntradaAsignarCuentas,
    ResultadoAsignarCuentas
> {
    readonly nombre = 'libro.asignar_cuentas'

    protected async handle(input: EntradaAsignarCuentas, t: Transaccion): Promise<ResultadoAsignarCuentas> {
        let empresaId: number
        if (input.empresa_id) {
            await exigirEmpresaActiva(t.trx, input.empresa_id)
            empresaId = input.empresa_id
        } else {
            empresaId = await resolverEmpresaActiva(t.ctx, t.trx)
        }
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)

        const cuenta =
            input.cuenta_id === null ? null : await exigirCuentaAsignable(t.trx, input.cuenta_id, empresaId)
        const objetivos = await this.objetivos(t, input, empresaId)
        const usuarioId = usuarioDelActor(t.ctx.actor)
        const cambios: CambioCuenta[] = []

        for (const o of objetivos) {
            if (input.ambito === 'concepto') {
                const k = (await t.trx
                    .from('billing.conceptos_cargo')
                    .where('id', o.referencia_id!)
                    .forUpdate()
                    .select('cuenta_codigo', 'version')
                    .first()) as { cuenta_codigo: string | null; version: number }
                if (Number(k.version) !== o.version) {
                    throw new ConflictoVersion('concepto_cargo', o.referencia_id!)
                }
                const a = cuenta?.codigo ?? null
                if (k.cuenta_codigo === a) continue
                const version = Number(k.version) + 1
                await t.trx.from('billing.conceptos_cargo').where('id', o.referencia_id!).update({
                    cuenta_codigo: a,
                    version,
                    cuenta_actualizada_por: usuarioId,
                    cuenta_actualizada_en: new Date(),
                    updated_at: new Date(),
                })
                await t.registrarCambios(
                    { tipo: 'concepto_cargo', id: o.referencia_id! },
                    { cuenta_codigo: k.cuenta_codigo },
                    { cuenta_codigo: a },
                )
                cambios.push({ ...this.sinCampo(o), de: k.cuenta_codigo, a, version })
                continue
            }
            const ambito = input.ambito as 'defecto' | 'plan' | 'adicional'
            const previa = (await t.trx
                .from('billing.cuentas_ingreso as ci')
                .leftJoin('ledger.cuentas as c', 'c.id', 'ci.cuenta_id')
                .where({ 'ci.empresa_id': empresaId, 'ci.ambito': ambito })
                .whereRaw(`coalesce(ci.clave, '') = ?`, [o.clave ?? ''])
                .whereRaw(`coalesce(ci.referencia_id, 0) = ?`, [o.referencia_id ?? 0])
                .whereRaw(`coalesce(ci.componente, '') = ?`, [o.componente ?? ''])
                .forUpdate('ci')
                .select('ci.id', 'ci.version', 'ci.cuenta_id', 'c.codigo')
                .first()) as {
                id: number
                version: number
                cuenta_id: number | null
                codigo: string | null
            } | null
            const versionActual = previa ? Number(previa.version) : 0
            if (versionActual !== o.version) {
                throw new ConflictoVersion('cuenta_ingreso', `${ambito} ${o.clave ?? o.referencia_id}`)
            }
            const de = previa?.codigo ?? null
            const a = cuenta?.codigo ?? null
            if (de === a) continue
            const version = versionActual + 1
            let filaId: number
            if (previa) {
                filaId = Number(previa.id)
                await t.trx
                    .from('billing.cuentas_ingreso')
                    .where('id', filaId)
                    .update({
                        cuenta_id: cuenta?.id ?? null,
                        version,
                        actualizado_por: usuarioId,
                        actualizado_en: new Date(),
                    })
            } else {
                const [fila] = (await t.trx
                    .insertQuery()
                    .table('billing.cuentas_ingreso')
                    .insert({
                        empresa_id: empresaId,
                        ambito,
                        clave: o.clave,
                        referencia_id: o.referencia_id,
                        componente: o.componente,
                        cuenta_id: cuenta?.id ?? null,
                        version,
                        actualizado_por: usuarioId,
                    })
                    .returning('id')) as Array<{ id: number }>
                filaId = Number(fila!.id)
            }
            await t.registrarCambios(
                { tipo: 'cuenta_ingreso', id: filaId },
                previa
                    ? { cuenta: de }
                    : {
                          empresa_id: empresaId,
                          ambito,
                          clave: o.clave,
                          referencia_id: o.referencia_id,
                          componente: o.componente,
                          cuenta: null,
                      },
                {
                    empresa_id: empresaId,
                    ambito,
                    clave: o.clave,
                    referencia_id: o.referencia_id,
                    componente: o.componente,
                    cuenta: a,
                },
            )
            cambios.push({ ...this.sinCampo(o), de, a, version })
        }

        if (cambios.length > 0) {
            await t.emit('libro.cuentas_ingreso_cambiadas', {
                empresa_id: empresaId,
                ambito: input.ambito,
                clave: input.ambito === 'defecto' ? (input.clave ?? null) : null,
                referencias:
                    input.ambito === 'defecto'
                        ? []
                        : cambios.map((c) => ({
                              id: c.referencia_id!,
                              componente: c.componente,
                              de: c.de,
                              a: c.a,
                          })),
                componente: cambios.length === 1 ? cambios[0]!.componente : null,
                de: input.ambito === 'defecto' ? cambios[0]!.de : null,
                a: cuenta?.codigo ?? null,
            })
        }
        return { empresa_id: empresaId, ambito: input.ambito, cuenta, cambios }
    }

    private sinCampo(o: Objetivo) {
        return { clave: o.clave, referencia_id: o.referencia_id, componente: o.componente }
    }

    /** Qué se cambia, validado contra la empresa (planes por componente). */
    private async objetivos(
        t: Transaccion,
        input: EntradaAsignarCuentas,
        empresaId: number,
    ): Promise<Objetivo[]> {
        if (input.ambito === 'defecto') {
            if (!input.clave) {
                throw errorReferencia('clave', 'clave_requerida', 'Falta la clave de la de siempre')
            }
            return [
                {
                    campo: 'clave',
                    clave: input.clave,
                    referencia_id: null,
                    componente: null,
                    version: input.version ?? 0,
                },
            ]
        }
        const referencias = input.referencias ?? []
        if (referencias.length === 0) {
            throw errorReferencia('referencias', 'referencias_requeridas', 'Indica al menos un elemento')
        }
        const salida: Objetivo[] = []
        const vistos = new Set<string>()
        for (const [i, r] of referencias.entries()) {
            const campo = `referencias.${i}`
            let componente: Componente | null = null
            if (input.ambito === 'plan') {
                const plan = (await t.trx
                    .from('network.planes')
                    .where('id', r.id)
                    .select('componentes')
                    .first()) as {
                    componentes: Componente[] | null
                } | null
                if (!plan) throw new NoEncontrado(`El plan ${r.id} no existe`)
                const comps = plan.componentes?.length ? plan.componentes : (['internet'] as Componente[])
                if (r.componente) {
                    if (!comps.includes(r.componente)) {
                        throw errorReferencia(
                            `${campo}.componente`,
                            'componente_inexistente',
                            `El plan ${r.id} no trae ${r.componente} (trae ${comps.join(', ')})`,
                        )
                    }
                    componente = r.componente
                } else if (comps.includes('internet') || comps.length === 1) {
                    componente = comps.includes('internet') ? 'internet' : comps[0]!
                } else {
                    throw errorReferencia(
                        `${campo}.componente`,
                        'componente_inexistente',
                        `El plan ${r.id} es un combo (${comps.join(', ')}): indica el componente`,
                    )
                }
            } else {
                if (r.componente) {
                    throw errorReferencia(
                        `${campo}.componente`,
                        'componente_inexistente',
                        'Solo los planes tienen componentes',
                    )
                }
                const tabla = input.ambito === 'concepto' ? 'billing.conceptos_cargo' : 'core.adicionales'
                const fila = (await t.trx
                    .from(tabla)
                    .where('id', r.id)
                    .select('empresa_id', ...(input.ambito === 'concepto' ? ['facturable'] : []))
                    .first()) as { empresa_id: number; facturable?: boolean } | null
                if (!fila) {
                    throw new NoEncontrado(
                        `${input.ambito === 'concepto' ? 'El concepto de cargo' : 'El adicional'} ${r.id} no existe`,
                    )
                }
                if (Number(fila.empresa_id) !== empresaId) {
                    throw errorReferencia(
                        `${campo}.id`,
                        'referencia_de_otra_empresa',
                        `${r.id} es de otra empresa: la cuenta se asigna en la empresa de cada uno`,
                    )
                }
                if (fila.facturable === false) {
                    throw errorReferencia(
                        `${campo}.id`,
                        'concepto_no_facturable',
                        `El concepto ${r.id} no se factura: va a la cuenta interna 4.3.01`,
                    )
                }
            }
            const llave = `${r.id}:${componente ?? ''}`
            if (vistos.has(llave)) continue
            vistos.add(llave)
            salida.push({ campo, clave: null, referencia_id: r.id, componente, version: r.version })
        }
        return salida
    }
}
