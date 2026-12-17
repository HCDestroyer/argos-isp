import { DateTime } from 'luxon'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { usuarioDelActor } from '#shared/contexto'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { aTexto, dec } from '#ledger/dinero'
import { ZONA_NEGOCIO, fechaValida, hoyGuatemala } from '#ledger/fechas'
import { PasarelaNoConfigurada, pasarela, proveedorConfigurado } from '#billing/pasarelas/pasarela'
import {
    fuenteDeCuenta,
    filaCuentaPasarela,
    hayCuentasPasarela,
    idsCuentasAConciliar,
    type FuentePasarela,
} from '#billing/pasarelas/cuentas'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { ReglaNegocio } from '#shared/errores'

/**
 * `pasarela.conciliar` (cron `conciliar` del `billing-worker`, una vez al día con lock; y
 * `POST /pasarela/conciliar`): compara lo que dice el proveedor (`consultar`) con nuestros cobros y
 * pagos `pasarela` del día (Guatemala; por defecto ayer) y guarda la corrida con sus diferencias.
 *
 * | Diferencia | Qué significa |
 * | --- | --- |
 * | `pago_sin_registrar` | el proveedor cobró y no tenemos el pago (webhook perdido) |
 * | `pago_sin_cobro_en_proveedor` | tenemos el pago y el proveedor no lo da por pagado |
 * | `monto_distinto` | el monto pagado no coincide |
 * | `pago_anulado` | el proveedor cobró pero el pago está anulado |
 * | `pago_sin_cobro` | pago `pasarela` del día sin cobro en línea |
 * | `error_consulta` | el proveedor no respondió por ese cobro |
 * | `reembolso_sin_aplicar` | el proveedor reembolsó y el aviso se rechazó por una regla de negocio |
 *
 * Una corrida es de UNA cuenta de pasarela (`cuenta_id`; D0): el cron `conciliar` recorre todas las
 * cuentas activas, una acción por cuenta. Sin `cuenta_id` vale cuando hay una sola fuente (la cuenta
 * activa única o, sin cuentas en la base, el entorno); con varias, 422 `cuenta_requerida`.
 *
 * Solo reporta: no registra ni anula pagos (eso lo decide una persona). Los cobros que cuadran
 * quedan con `conciliado_en`.
 */

export interface EntradaConciliar {
    fecha?: string
    /** cuenta de pasarela a conciliar (null/ausente: la única fuente, o el entorno sin cuentas) */
    cuenta_id?: number | null
}

export interface Diferencia {
    tipo: string
    cobro_id: number | null
    pago_id: number | null
    id_proveedor: string | null
    nuestro: string | null
    proveedor: string | null
    detalle: string
}

export interface ResultadoConciliacion {
    id: number
    proveedor: string
    pasarela_cuenta_id: number | null
    fecha: string
    revisados: number
    conciliados: number
    /** cobros que cuadraron (quedan con `conciliado_en`) */
    cobros_conciliados: number[]
    diferencias: Diferencia[]
}

export default class ConciliarPasarela extends DomainAction<EntradaConciliar, ResultadoConciliacion> {
    readonly nombre = 'pasarela.conciliar'

    protected async handle(input: EntradaConciliar, t: Transaccion): Promise<ResultadoConciliacion> {
        const { cuenta, proveedor, adaptador } = await this.fuente(input, t)
        // la cuenta sembrada del entorno adopta lo anterior a D0 (cobros sin cuenta)
        const adopta = cuenta === null || cuenta.sembrada_desde_entorno
        const fecha = input.fecha
            ? fechaValida(input.fecha)
            : DateTime.fromISO(hoyGuatemala(), { zone: ZONA_NEGOCIO }).minus({ days: 1 }).toISODate()!
        const dia = (columna: string) => `(${columna} AT TIME ZONE '${ZONA_NEGOCIO}')::date = ?::date`

        const cobros = (await t.trx
            .from('billing.pasarela_cobros as pc')
            .leftJoin('billing.pagos as p', 'p.id', 'pc.pago_id')
            .where('pc.proveedor', proveedor)
            .if(cuenta !== null, (q) =>
                adopta
                    ? q.where((w) =>
                          w.where('pc.pasarela_cuenta_id', cuenta!.id).orWhereNull('pc.pasarela_cuenta_id'),
                      )
                    : q.where('pc.pasarela_cuenta_id', cuenta!.id),
            )
            .whereNotNull('pc.id_proveedor')
            .where((q) => q.whereRaw(dia('pc.created_at'), [fecha]).orWhereRaw(dia('pc.pagado_en'), [fecha]))
            .orderBy('pc.id', 'asc')
            .select(
                'pc.id',
                'pc.id_proveedor',
                'pc.pago_id',
                'p.monto as pago_monto',
                'p.estado as pago_estado',
            )) as Array<{
            id: number
            id_proveedor: string
            pago_id: number | null
            pago_monto: string | null
            pago_estado: string | null
        }>

        // Σ reembolsado aplicado de un cobro (H60), de los avisos de reembolso que se aplicaron
        const reembolsado = async (idProveedor: string) => {
            const fila = (await t.trx
                .from('billing.pasarela_eventos')
                .where({ proveedor, id_proveedor: idProveedor, estado: 'reembolsado' })
                .whereRaw(`coalesce(resultado->>'ignorado', '') = ''`)
                .select(
                    t.trx.raw(
                        `coalesce(sum((payload->'refund'->>'customer_refunded_amount_in_cents')::numeric), 0)::text as centavos`,
                    ),
                    t.trx.raw('count(*)::int as n'),
                )
                .first()) as { centavos: string; n: number }
            // H65: un aviso de reembolso rechazado (error de negocio) y nunca aplicado después
            const sinAplicar = (await t.trx
                .from('billing.pasarela_eventos as e')
                .where({ 'e.proveedor': proveedor, 'e.id_proveedor': idProveedor, 'e.estado': 'reembolsado' })
                .whereRaw(`e.resultado->>'ignorado' = 'error_de_negocio'`)
                .whereNotExists((q) =>
                    q
                        .from('billing.pasarela_eventos as x')
                        .whereRaw('x.proveedor = e.proveedor AND x.id_proveedor = e.id_proveedor')
                        .where('x.estado', 'reembolsado')
                        .whereRaw(`x.payload->'refund'->>'id' = e.payload->'refund'->>'id'`)
                        .whereRaw(`coalesce(x.resultado->>'ignorado', '') = ''`),
                )
                .select(
                    t.trx.raw(`e.payload->'refund'->>'id' as refund_id`),
                    t.trx.raw(`e.resultado->>'error' as error`),
                )
                .first()) as { refund_id: string | null; error: string | null } | null
            return { hay: Number(fila.n) > 0, monto: dec(fila.centavos).div(100), sinAplicar }
        }
        const diferencias: Diferencia[] = []
        const conciliados: number[] = []
        for (const cobro of cobros) {
            const comun = { cobro_id: cobro.id, pago_id: cobro.pago_id, id_proveedor: cobro.id_proveedor }
            let remoto
            try {
                remoto = await adaptador.consultar(cobro.id_proveedor)
            } catch (error) {
                diferencias.push({
                    ...comun,
                    tipo: 'error_consulta',
                    nuestro: null,
                    proveedor: null,
                    detalle: mensajeErrorSeguro(error),
                })
                continue
            }
            const pagadoRemoto = remoto.estado === 'pagado'
            const vigente = cobro.pago_id !== null && cobro.pago_estado !== 'anulado'
            // reembolsado en el proveedor (el checkout sigue «paid»): cuadra si lo vigente es lo pagado
            // menos lo reembolsado (total: pago anulado; parcial: el pago de reemplazo)
            if (pagadoRemoto && cobro.pago_id !== null) {
                const r = await reembolsado(cobro.id_proveedor)
                if (r.sinAplicar) {
                    diferencias.push({
                        ...comun,
                        tipo: 'reembolso_sin_aplicar',
                        nuestro: vigente ? (cobro.pago_monto ?? null) : null,
                        proveedor: remoto.monto_pagado,
                        detalle: `Reembolso ${r.sinAplicar.refund_id ?? ''} rechazado: ${r.sinAplicar.error ?? 'error de negocio'}`,
                    })
                    continue
                }
                if (r.hay) {
                    const resto = dec(remoto.monto_pagado ?? '0').minus(r.monto)
                    const nuestro = vigente ? dec(cobro.pago_monto ?? '0') : dec('0')
                    if (nuestro.equals(resto.gt(0) ? resto : dec('0'))) {
                        conciliados.push(cobro.id)
                        continue
                    }
                }
            }
            if (pagadoRemoto && cobro.pago_id === null) {
                diferencias.push({
                    ...comun,
                    tipo: 'pago_sin_registrar',
                    nuestro: null,
                    proveedor: remoto.monto_pagado,
                    detalle: 'El proveedor cobró y no hay pago registrado (¿webhook perdido?)',
                })
            } else if (pagadoRemoto && !vigente) {
                diferencias.push({
                    ...comun,
                    tipo: 'pago_anulado',
                    nuestro: cobro.pago_monto,
                    proveedor: remoto.monto_pagado,
                    detalle: 'El proveedor cobró pero el pago está anulado',
                })
            } else if (!pagadoRemoto && vigente) {
                diferencias.push({
                    ...comun,
                    tipo: 'pago_sin_cobro_en_proveedor',
                    nuestro: cobro.pago_monto,
                    proveedor: null,
                    detalle: `El proveedor dice ${remoto.estado}`,
                })
            } else if (
                pagadoRemoto &&
                !dec(remoto.monto_pagado ?? '0').equals(dec(cobro.pago_monto ?? '0'))
            ) {
                diferencias.push({
                    ...comun,
                    tipo: 'monto_distinto',
                    nuestro: aTexto(cobro.pago_monto ?? '0'),
                    proveedor: aTexto(remoto.monto_pagado ?? '0'),
                    detalle: 'El monto pagado no coincide',
                })
            } else if (pagadoRemoto) {
                conciliados.push(cobro.id)
            }
        }

        const sueltos = (await t.trx
            .from('billing.pagos as p')
            .where('p.metodo', 'pasarela')
            .where('p.pasarela', proveedor)
            .if(!adopta, (q) => q.where('p.empresa_id', cuenta!.empresa_id))
            .whereNot('p.estado', 'anulado')
            .whereRaw(dia('p.created_at'), [fecha])
            .whereNotExists((q) => q.from('billing.pasarela_cobros as pc').whereRaw('pc.pago_id = p.id'))
            .select('p.id', 'p.monto', 'p.referencia')) as Array<{
            id: number
            monto: string
            referencia: string | null
        }>
        for (const pago of sueltos) {
            diferencias.push({
                tipo: 'pago_sin_cobro',
                cobro_id: null,
                pago_id: pago.id,
                id_proveedor: pago.referencia,
                nuestro: pago.monto,
                proveedor: null,
                detalle: 'Pago por pasarela sin cobro en línea',
            })
        }

        // contracargos abiertos del día (sin acción automática): aviso para contabilidad
        const disputas = (await t.trx
            .from('billing.pasarela_eventos as e')
            .leftJoin('billing.pasarela_cobros as pc', (j) =>
                j.on('pc.id_proveedor', 'e.id_proveedor').andOn('pc.proveedor', 'e.proveedor'),
            )
            .where('e.proveedor', proveedor)
            .if(cuenta !== null, (q) =>
                adopta
                    ? q.where((w) =>
                          w.where('e.pasarela_cuenta_id', cuenta!.id).orWhereNull('e.pasarela_cuenta_id'),
                      )
                    : q.where('e.pasarela_cuenta_id', cuenta!.id),
            )
            .where('e.estado', 'disputa')
            .whereRaw(dia('e.created_at'), [fecha])
            .select('e.id_proveedor', 'pc.id as cobro_id', 'pc.pago_id')) as Array<{
            id_proveedor: string
            cobro_id: number | null
            pago_id: number | null
        }>
        for (const d of disputas) {
            diferencias.push({
                tipo: 'disputa',
                cobro_id: d.cobro_id,
                pago_id: d.pago_id,
                id_proveedor: d.id_proveedor,
                nuestro: null,
                proveedor: null,
                detalle:
                    'Contracargo abierto en el proveedor: revisarlo con contabilidad (sin acción automática)',
            })
        }

        if (conciliados.length > 0) {
            await t.trx
                .from('billing.pasarela_cobros')
                .whereIn('id', conciliados)
                .whereNull('conciliado_en')
                .update({ conciliado_en: t.trx.knexRawQuery('now()') } as Record<string, unknown>)
        }
        const [fila] = (await t.trx
            .insertQuery()
            .table('billing.pasarela_conciliaciones')
            .insert({
                proveedor,
                pasarela_cuenta_id: cuenta?.id ?? null,
                fecha,
                revisados: cobros.length,
                conciliados: conciliados.length,
                diferencias: JSON.stringify(diferencias),
                cobros_conciliados: t.trx.raw('?::bigint[]', [`{${conciliados.join(',')}}`]),
                ejecutado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        t.fijarEntidad('conciliacion_pasarela', fila!.id)
        return {
            id: fila!.id,
            proveedor,
            pasarela_cuenta_id: cuenta?.id ?? null,
            fecha,
            revisados: cobros.length,
            conciliados: conciliados.length,
            cobros_conciliados: conciliados,
            diferencias,
        }
    }

    private async fuente(input: EntradaConciliar, t: Transaccion): Promise<FuentePasarela> {
        if (input.cuenta_id) {
            const cuenta = await filaCuentaPasarela(input.cuenta_id, t.trx)
            exigirAccesoEmpresa(t.ctx, Number(cuenta.empresa_id))
            t.fijarEmpresa(Number(cuenta.empresa_id))
            return fuenteDeCuenta(cuenta)
        }
        const ids = await idsCuentasAConciliar(t.trx)
        if (ids.length > 1) {
            throw new ReglaNegocio(
                `Hay ${ids.length} cuentas de pasarela activas: indica cuenta_id (el cron concilia todas)`,
                'cuenta_requerida',
            )
        }
        const unica = ids[0]
        if (ids.length === 1 && unica !== null && unica !== undefined) {
            return fuenteDeCuenta(await filaCuentaPasarela(unica, t.trx))
        }
        if (await hayCuentasPasarela(t.trx)) {
            throw new PasarelaNoConfigurada('No hay cuentas de pasarela activas')
        }
        const proveedor = proveedorConfigurado()
        if (!proveedor) throw new PasarelaNoConfigurada()
        return { cuenta: null, proveedor, adaptador: await pasarela(proveedor) }
    }
}
