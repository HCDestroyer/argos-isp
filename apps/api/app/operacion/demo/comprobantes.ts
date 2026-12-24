import { randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import RegistrarComprobante from '#billing/actions/registrar_comprobante'
import AprobarComprobante from '#billing/actions/aprobar_comprobante'
import RechazarComprobante from '#billing/actions/rechazar_comprobante'
import { aTexto, dec } from '#ledger/dinero'
import { Azar } from '#operacion/demo/azar'
import { ctxUsuario, type EstadoDemo, type Progreso } from '#operacion/demo/contexto'
import type { ContextoAccion } from '#shared/contexto'
import type { CausaRechazoComprobante } from '#shared/eventos'

/**
 * Comprobantes de pago de `demo:operacion` (pedido del PM vía Iris, 23 dic 2026): la cola de caja
 * de hoy con boletas que los clientes subieron por el portal o que un cajero cargó en el panel.
 * Sale de clientes con deuda que pagan por depósito o transferencia; por cada uno, siempre en el
 * mismo orden (misma semilla, mismos comprobantes): **aprobado** (crea el pago y reactiva si
 * corresponde), **rechazado** (con su causa) o **pendiente** (queda en la cola para la demo).
 *
 * Todo por las acciones de billing: `comprobantes.registrar`, `comprobantes.aprobar`,
 * `comprobantes.rechazar`. La foto es un PNG mínimo de 1×1 (el tipo se revisa por el contenido) y
 * se guarda en el almacenamiento de comprobantes como cualquier otra. Idempotente por la
 * referencia `CMP-…`: una corrida reanudada no la registra dos veces.
 */

/** PNG de 1×1 transparente: la «foto» de la boleta. */
const PNG_1X1 = Uint8Array.from(
    Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        'base64',
    ),
)

type Decision = 'aprobar' | 'pendiente' | 'rechazar'
/** Reparto fijo: la mitad aprobados, tres de cada diez pendientes y dos rechazados. */
const DECISIONES: readonly Decision[] = [
    'aprobar',
    'pendiente',
    'rechazar',
    'aprobar',
    'aprobar',
    'pendiente',
    'aprobar',
    'rechazar',
    'pendiente',
    'aprobar',
]

const RECHAZOS: ReadonlyArray<{ causa: CausaRechazoComprobante; motivo: string }> = [
    { causa: 'no_aparece', motivo: 'La boleta no aparece en el estado de cuenta del banco' },
    { causa: 'ilegible', motivo: 'La foto no se lee: no se distingue la referencia' },
    { causa: 'monto_distinto', motivo: 'El monto de la boleta no coincide con el depositado' },
]

export async function faseComprobantes(e: EstadoDemo, semilla: number, log: Progreso) {
    const hoy = DateTime.fromISO(e.mundo.hoy, { zone: 'utc' })
    const az = new Azar(semilla).derivar('comprobantes')
    // candidatos en el orden del mundo (determinista): primero las personas que pagan por banco y
    // después las demás (cualquiera puede depositar y subir la boleta); solo cuentan las que deben
    const personas = e.mundo.clientes.filter((c) => c.tipo === 'persona')
    const porBanco = (c: (typeof personas)[number]) => c.metodo === 'deposito' || c.metodo === 'transferencia'
    const candidatos = [...personas.filter(porBanco), ...personas.filter((c) => !porBanco(c))]
    const objetivo = Math.max(3, Math.round(e.mundo.clientes.length * 0.03))
    let n = 0
    const cuenta = { aprobados: 0, rechazados: 0, pendientes: 0 }
    for (const c of candidatos) {
        if (n >= objetivo) break
        const clienteId = e.clientes.get(c.externo)
        if (!clienteId) continue
        const referencia = `CMP-${e.mundo.hoy.replace(/-/g, '')}-${clienteId}`
        // ya registrado (corrida reanudada): cuenta en el reparto, no se repite
        if (await db.from('billing.comprobantes').where('referencia', referencia).first()) {
            n++
            continue
        }
        const deuda = dec(
            (
                (await db
                    .from('billing.facturas')
                    .where('cliente_id', clienteId)
                    .whereIn('estado', ['emitida', 'parcial', 'vencida'])
                    .select(db.raw('coalesce(sum(total - pagado), 0) as deuda'))
                    .first()) as { deuda: string }
            ).deuda,
        )
        if (!deuda.gt(0)) continue
        const decision = DECISIONES[n % DECISIONES.length]!
        n++
        const azc = az.derivar(c.externo)

        const empresaId = e.empresaId(c.empresa)
        const cajero = e.cajas.find((x) => x.empresa === c.empresa)!.cajeroId
        const servicioId =
            c.servicios.map((s) => e.servicios.get(s.externo)).find((id) => id !== undefined) ?? null
        const porPortal = azc.probable(0.7)
        const ctxRegistro: ContextoAccion = porPortal
            ? {
                  actor: { tipo: 'sistema', id: null },
                  canal: 'portal',
                  requestId: `demo-operacion-${randomUUID()}`,
                  empresaId,
              }
            : ctxUsuario(cajero, empresaId)
        try {
            const comprobante = await new RegistrarComprobante().execute(
                {
                    cliente_id: clienteId,
                    servicio_id: servicioId,
                    metodo: c.metodo === 'transferencia' ? 'transferencia' : 'deposito',
                    cuenta_bancaria_id: e.cuentas.get(c.empresa)![0]!,
                    ...(c.metodo === 'transferencia' ? { banco_origen_id: azc.entero(1, 6) } : {}),
                    referencia,
                    monto: aTexto(deuda),
                    fecha_deposito: hoy.minus({ days: azc.entero(0, 2) }).toISODate()!,
                    archivo: { contenido: PNG_1X1, nombre: `boleta-${clienteId}.png` },
                    canal: porPortal ? 'portal' : 'panel',
                    empresa_id: empresaId,
                },
                ctxRegistro,
            )
            e.contar('comprobantes')
            e.contar(`comprobantes_${porPortal ? 'portal' : 'panel'}`)
            const id = Number(comprobante.id)
            if (decision === 'aprobar') {
                await new AprobarComprobante().execute({ comprobante_id: id }, ctxUsuario(cajero, empresaId))
                cuenta.aprobados++
                e.contar('comprobantes_aprobados')
            } else if (decision === 'rechazar') {
                const r = azc.elegir(RECHAZOS)
                await new RechazarComprobante().execute(
                    { comprobante_id: id, motivo: r.motivo, causa: r.causa },
                    ctxUsuario(cajero, empresaId),
                )
                cuenta.rechazados++
                e.contar('comprobantes_rechazados')
            } else {
                cuenta.pendientes++
                e.contar('comprobantes_pendientes')
            }
        } catch (error) {
            e.errores.anotar(`comprobantes.${decision === 'pendiente' ? 'registrar' : decision}`, error)
        }
    }
    log(
        `comprobantes: ${cuenta.aprobados} aprobados, ${cuenta.rechazados} rechazados, ${cuenta.pendientes} pendientes`,
    )
}
