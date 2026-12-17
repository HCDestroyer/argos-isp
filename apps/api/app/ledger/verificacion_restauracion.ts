import db from '@adonisjs/lucid/services/db'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { DateTime } from 'luxon'
import { calcularChecksPorClave } from '#ledger/checks'
import { integridadLibro } from '#ledger/sellos'
import { hoyGuatemala } from '#ledger/fechas'

/**
 * Consistencia del libro después de restaurar un respaldo (R4 de `contratos/respaldos-y-migracion.md`).
 * Solo lee. La corre `node ace contabilidad:verificar` (`pnpm contabilidad:verificar` en el repo,
 * `argosisp restaurar` en un servidor) con la base restaurada y migrada, ANTES de abrir el sistema.
 *
 * Reglas, por empresa salvo la primera:
 *  - `asientos_cuadrados`: todo asiento tiene al menos 2 movimientos y Debe = Haber (la base ya lo
 *    exige al insertar; aquí se vuelve a comprobar sobre lo que quedó restaurado).
 *  - `libro_cuadrado`: Σ debe = Σ haber de la empresa.
 *  - `auxiliar_clientes`: ninguna partida de 1.1.03 ni 2.1.01 sin cliente (el saldo del cliente es la
 *    suma de su auxiliar: una partida sin cliente no pertenece a nadie).
 *  - `cartera_cuadra`: la antigüedad de cartera (saldo por cliente según facturas) = saldo de 1.1.03.
 *  - `sello_integridad`: la cadena de hash de los asientos (`ledger.asientos_sellos`) se recalcula y
 *    coincide. Asientos aún sin sello solo avisan: el sellador corre cada minuto.
 *
 * El resultado es `ok` solo sin anomalías. Un fallo al calcular una regla cuenta como anomalía: nunca
 * se da por buena una verificación que no pudo correr.
 */

export type ResultadoRegla = 'ok' | 'anomalia' | 'aviso'

export interface ReglaVerificada {
    clave: string
    titulo: string
    empresa_id: number | null
    resultado: ResultadoRegla
    esperado: string
    obtenido: string
    detalle?: unknown
}

export interface InformeConsistencia {
    ok: boolean
    generado: string
    periodo: string
    empresas: number[]
    anomalias: number
    avisos: number
    reglas: ReglaVerificada[]
}

const MUESTRA = 20

async function filas<T>(sql: string, valores: Array<string | number> = []): Promise<T[]> {
    const { rows } = (await db.rawQuery(sql, valores)) as { rows: T[] }
    return rows
}

export async function verificarConsistenciaLibro(
    opciones: { empresaId?: number } = {},
): Promise<InformeConsistencia> {
    const reglas: ReglaVerificada[] = []
    const periodo = `${hoyGuatemala().slice(0, 7)}-01`

    const filasEmpresas = await filas<{ id: number }>('SELECT id FROM core.empresas ORDER BY id')
    const todas = filasEmpresas.map((e) => Number(e.id))
    const empresas = opciones.empresaId ? todas.filter((id) => id === opciones.empresaId) : todas

    // Una regla que no puede calcularse es una anomalía, no un silencio.
    const correr = async (
        clave: string,
        titulo: string,
        empresaId: number | null,
        calculo: () => Promise<Omit<ReglaVerificada, 'clave' | 'titulo' | 'empresa_id'>>,
    ) => {
        try {
            reglas.push({ clave, titulo, empresa_id: empresaId, ...(await calculo()) })
        } catch (error) {
            reglas.push({
                clave,
                titulo,
                empresa_id: empresaId,
                resultado: 'anomalia',
                esperado: 'se calcula',
                obtenido: 'error al calcular',
                detalle: mensajeErrorSeguro(error),
            })
        }
    }

    await correr(
        'asientos_cuadrados',
        'Todo asiento cuadra (Debe = Haber, al menos 2 movimientos)',
        null,
        async () => {
            const malos = await filas<{
                id: number
                empresa_id: number
                movimientos: number
                debe: string
                haber: string
            }>(
                `SELECT a.id, a.empresa_id, count(m.id)::int AS movimientos,
                    coalesce(sum(m.debe), 0)::text AS debe, coalesce(sum(m.haber), 0)::text AS haber
               FROM ledger.asientos a LEFT JOIN ledger.movimientos m ON m.asiento_id = a.id
              ${opciones.empresaId ? 'WHERE a.empresa_id = ?' : ''}
              GROUP BY a.id, a.empresa_id
             HAVING count(m.id) < 2 OR coalesce(sum(m.debe), 0) <> coalesce(sum(m.haber), 0)
              ORDER BY a.id LIMIT ${MUESTRA + 1}`,
                opciones.empresaId ? [opciones.empresaId] : [],
            )
            return {
                resultado: malos.length === 0 ? 'ok' : 'anomalia',
                esperado: '0 asientos descuadrados',
                obtenido: malos.length > MUESTRA ? `más de ${MUESTRA}` : String(malos.length),
                detalle: malos.length ? malos.slice(0, MUESTRA) : undefined,
            }
        },
    )

    for (const empresaId of empresas) {
        await correr('libro_cuadrado', 'Σ Debe = Σ Haber de la empresa', empresaId, async () => {
            const [f] = await filas<{ debe: string; haber: string }>(
                `SELECT coalesce(sum(m.debe), 0)::numeric(16, 2)::text AS debe,
                        coalesce(sum(m.haber), 0)::numeric(16, 2)::text AS haber
                   FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
                  WHERE a.empresa_id = ?`,
                [empresaId],
            )
            // Sumas redondeadas a 2 decimales en Postgres: se comparan como texto, sin number de JS.
            const debe = f?.debe ?? '0.00'
            const haber = f?.haber ?? '0.00'
            return {
                resultado: debe === haber ? 'ok' : 'anomalia',
                esperado: `Debe ${debe}`,
                obtenido: `Haber ${haber}`,
            }
        })

        const checks = await calcularChecksPorClave(db.connection(), empresaId, 'mensual', periodo, [
            'cxc_auxiliar',
            'cxc_antiguedad',
        ]).catch((error: unknown) => error as Error)
        const titulos: Record<string, [string, string]> = {
            cxc_auxiliar: [
                'auxiliar_clientes',
                'Auxiliar de clientes = 1.1.03 y 2.1.01 (sin partidas sin cliente)',
            ],
            cxc_antiguedad: ['cartera_cuadra', 'Saldo por cliente según facturas = 1.1.03'],
        }
        if (checks instanceof Error) {
            for (const [clave, titulo] of Object.values(titulos) as Array<[string, string]>) {
                reglas.push({
                    clave,
                    titulo,
                    empresa_id: empresaId,
                    resultado: 'anomalia',
                    esperado: 'se calcula',
                    obtenido: 'error al calcular',
                    detalle: mensajeErrorSeguro(checks),
                })
            }
        } else {
            for (const clave of Object.keys(titulos)) {
                const c = checks.find((x) => x.clave === clave)
                const [nombre, titulo] = titulos[clave] as [string, string]
                reglas.push({
                    clave: nombre,
                    titulo,
                    empresa_id: empresaId,
                    resultado: c ? (c.resultado === 'ok' ? 'ok' : 'anomalia') : 'anomalia',
                    esperado: c?.esperado ?? 'se calcula',
                    obtenido: c?.obtenido ?? 'sin resultado',
                    detalle: c?.detalle ?? undefined,
                })
            }
        }
    }

    for (const empresaId of empresas) {
        await correr('sello_integridad', 'Cadena de hash de los asientos intacta', empresaId, async () => {
            const { data } = await integridadLibro({}, [empresaId])
            const i = data[0]
            if (!i) throw new Error('la empresa no existe')
            const aviso = i.verificado && i.sin_sellar > 0
            return {
                resultado: !i.verificado ? 'anomalia' : aviso ? 'aviso' : 'ok',
                esperado: `${i.sellos} sellos recalculados sin ruptura`,
                obtenido: i.verificado
                    ? `${i.verificados} verificados${aviso ? `, ${i.sin_sellar} asientos aún sin sellar` : ''}`
                    : `ruptura en el sello ${i.ruptura?.sello} (${i.ruptura?.motivo})`,
                detalle: i.ruptura ?? undefined,
            }
        })
    }

    const anomalias = reglas.filter((r) => r.resultado === 'anomalia').length
    return {
        ok: anomalias === 0,
        generado: DateTime.utc().toISO()!,
        periodo,
        empresas,
        anomalias,
        avisos: reglas.filter((r) => r.resultado === 'aviso').length,
        reglas,
    }
}

export function informeConsistenciaMarkdown(informe: InformeConsistencia): string {
    const marca = { ok: 'OK', anomalia: 'ANOMALIA', aviso: 'aviso' } as const
    const lineas = [
        '# Consistencia del libro después de restaurar',
        '',
        `Generado: ${informe.generado} · empresas: ${informe.empresas.join(', ') || 'ninguna'} · ${
            informe.ok ? 'TODO CUADRA' : `${informe.anomalias} ANOMALÍA(S): NO ABRIR EL SISTEMA`
        }`,
        '',
        '| Regla | Empresa | Resultado | Esperado | Obtenido |',
        '| --- | --- | --- | --- | --- |',
        ...informe.reglas.map(
            (r) =>
                `| ${r.titulo} | ${r.empresa_id ?? 'todas'} | ${marca[r.resultado]} | ${r.esperado} | ${r.obtenido} |`,
        ),
    ]
    const detalles = informe.reglas.filter((r) => r.resultado !== 'ok' && r.detalle !== undefined)
    if (detalles.length) {
        lineas.push('', '## Detalle', '')
        for (const r of detalles) {
            lineas.push(
                `- ${r.titulo} (empresa ${r.empresa_id ?? 'todas'}): \`${JSON.stringify(r.detalle)}\``,
            )
        }
    }
    return `${lineas.join('\n')}\n`
}
