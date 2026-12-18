import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import GenerarFacturas from '#billing/actions/generar_facturas'
import EmitirFactura from '#billing/actions/emitir_factura'
import { configuracionDeServicio, leerServicio } from '#billing/configuracion'
import { periodosHasta } from '#billing/periodos'
import VencerFacturas from '#billing/actions/vencer_facturas'
import EjecutarCorte from '#billing/actions/ejecutar_corte'
import EvaluarEstadoServicio from '#billing/actions/evaluar_estado_servicio'
import VencerFactura from '#billing/actions/vencer_factura'
import IncumplirPromesas from '#billing/actions/incumplir_promesas'
import RegistrarPago from '#billing/actions/registrar_pago'
import AnularPago from '#billing/actions/anular_pago'
import AnularFactura from '#billing/actions/anular_factura'
import EmitirNotaCredito from '#billing/actions/emitir_nota_credito'
import CrearPromesaPago from '#billing/actions/crear_promesa_pago'
import RetirarServicio from '#core/actions/retirar_servicio'
import ProgramarPlanTemporal from '#core/actions/programar_plan_temporal'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import RecibirEntrega from '#ledger/actions/recibir_entrega'
import DepositarCaja from '#ledger/actions/depositar_caja'
import DepreciarActivos from '#ledger/actions/depreciar_activos'
import AmortizarDiferidos from '#ledger/actions/amortizar_diferidos'
import SellarAsientos from '#ledger/actions/sellar_asientos'
import { esperadoDelTurno } from '#ledger/resumen_turno'
import { saldoCustodia } from '#ledger/custodia'
import { turnoAbiertoDe } from '#ledger/cajas'
import { CERO, aTexto, dec, type Dec } from '#ledger/dinero'
import { Azar } from '#operacion/demo/azar'
import { ahoraReal, fijarDia } from '#operacion/demo/reloj'
import { altaServicio, mensualidad } from '#operacion/demo/altas'
import { PLANES, PLANTILLAS, type ClienteDemo, type ServicioDemo } from '#operacion/demo/plan'
import {
    ctxSistema,
    ctxUsuario,
    enParalelo,
    type CajaDemo,
    type ClaveEmpresa,
    type EstadoDemo,
    type Progreso,
} from '#operacion/demo/contexto'

/**
 * La historia de `demo:operacion`: corre día por día desde el inicio de la ventana hasta hoy con
 * el reloj simulado (`reloj.ts`) y en cada día hace lo que haría la operación real, siempre por
 * las acciones de dominio:
 *
 * 1. depósito del efectivo en custodia del día anterior (`cajas.depositar`);
 * 2. instalaciones del día (`servicios.crear` y compañía, `altas.ts`), retiros y planes temporales;
 * 3. crons de facturación: `facturas.generar` (días de inicio de ciclo e instalaciones),
 *    `facturas.vencer_pendientes`, `servicios.corte` (días siguientes a un vencimiento) y
 *    `promesas.incumplir_vencidas`;
 * 4. cobros del día (`pagos.registrar`) por caja, transferencia, depósito o pasarela, según el
 *    perfil del cliente; promesas (`promesas.crear`), notas de crédito, anulaciones;
 * 5. cierre de cajas con entrega a tesorería y «Recibí» (`cajas.cerrar`, `cajas.recibir_entrega`).
 *
 * El monto de cada pago sale de la deuda real del cliente en ese momento (o de un adelanto), así
 * que repetir un día ya hecho no paga dos veces lo mismo.
 */

type Evento =
    | { tipo: 'pago'; cliente: ClienteDemo; modo: 'total' | 'mitad' | 'adelanto'; hora: number }
    | { tipo: 'promesa'; cliente: ClienteDemo }
    | { tipo: 'alta'; cliente: ClienteDemo; servicio: ServicioDemo }
    | { tipo: 'retiro'; cliente: ClienteDemo; servicio: ServicioDemo }
    | { tipo: 'plan_temporal'; cliente: ClienteDemo; servicio: ServicioDemo }

const dia = (d: DateTime) => d.toISODate()!
const desde = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' })

export interface OpcionesHistoria {
    concurrencia: number
    /** reanudar a partir de este día (inclusive); null = desde el inicio */
    desdeDia: string | null
    /** se llama al terminar cada día (para guardar el avance) */
    alTerminarDia: (dia: string) => Promise<void>
}

export class Historia {
    readonly agenda = new Map<string, Evento[]>()
    /** raíz del azar de la historia; nunca se consume: cada decisión deriva la suya por clave */
    private readonly raiz: Azar
    readonly diasCorte = new Set<string>()
    /** último día de corte de la historia: ahí corre el cron `servicios.corte` completo */
    readonly ultimoCorte: string | null

    constructor(
        private readonly e: EstadoDemo,
        semilla: number,
        private readonly log: Progreso,
        private readonly acotado = false,
    ) {
        this.raiz = new Azar(semilla).derivar('historia')
        this.planificar()
        this.ultimoCorte =
            [...this.diasCorte]
                .filter((x) => x >= e.mundo.inicio && x <= e.mundo.hoy)
                .sort()
                .at(-1) ?? null
    }

    private agregar(d: string, ev: Evento) {
        if (d < this.e.mundo.inicio || d > this.e.mundo.hoy) return
        const lista = this.agenda.get(d) ?? []
        lista.push(ev)
        this.agenda.set(d, lista)
    }

    /** Agenda determinista de toda la historia. */
    private planificar() {
        const { mundo } = this.e
        const inicio = desde(mundo.inicio)
        const hoy = desde(mundo.hoy)
        // días de corte: el siguiente a cada vencimiento (inicio de ciclo + días de gracia)
        for (let m = -1; m <= mundo.meses; m++) {
            for (const p of PLANTILLAS) {
                const ciclo = inicio.plus({ months: m }).set({ day: p.datos.dia })
                this.diasCorte.add(dia(ciclo.plus({ days: p.datos.dias_gracia + 1 })))
            }
        }
        for (const c of mundo.clientes) {
            const az = new Azar(c.semilla_pago)
            for (const s of c.servicios) {
                if (s.instalacion >= mundo.inicio || s.pendiente) {
                    this.agregar(s.instalacion, { tipo: 'alta', cliente: c, servicio: s })
                }
                if (s.retiro) this.agregar(s.retiro, { tipo: 'retiro', cliente: c, servicio: s })
                if (s.plan_temporal) {
                    const cuando = dia(inicio.plus({ days: az.entero(40, 120) }))
                    if (!s.retiro || s.retiro > cuando) {
                        this.agregar(cuando, { tipo: 'plan_temporal', cliente: c, servicio: s })
                    }
                }
            }
            if (c.servicios.every((s) => s.pendiente)) continue
            const diaCiclo = PLANTILLAS.find((p) => p.clave === c.servicios[0]!.plantilla)!.datos.dia
            for (let k = 0; k < mundo.meses; k++) {
                const ciclo = inicio.plus({ months: k }).set({ day: diaCiclo })
                const en = (a: number, b: number) => dia(ciclo.plus({ days: az.entero(a, b) }))
                const hora = az.entero(9, 17)
                const pago = (d: string, modo: 'total' | 'mitad' | 'adelanto' = 'total') =>
                    this.agregar(d, { tipo: 'pago', cliente: c, modo, hora })
                switch (c.perfil) {
                    case 'puntual':
                        pago(en(0, 4))
                        break
                    case 'tardio':
                        pago(en(6, 22))
                        break
                    case 'abonos':
                        pago(en(1, 5), 'mitad')
                        pago(en(10, 20))
                        break
                    case 'adelantado':
                        if (k % 3 === 0) pago(en(0, 3), 'adelanto')
                        else if (az.probable(0.2)) pago(en(0, 4))
                        break
                    case 'cronico':
                        if (k % 2 === 1) pago(en(8, 25))
                        else if (az.probable(0.6)) {
                            // le cortan: promete y, a veces, cumple
                            this.agregar(en(9, 12), { tipo: 'promesa', cliente: c })
                            if (az.probable(0.6)) pago(en(13, 15))
                        }
                        break
                    case 'desertor':
                        if (k < mundo.meses - (c.semilla_pago % 2 === 0 ? 3 : 2)) pago(en(0, 6))
                        break
                }
            }
            // desertores: siete de cada diez prometen pagar en los últimos días (promesa vigente hoy)
            if (c.perfil === 'desertor' && az.probable(0.7)) {
                this.agregar(dia(hoy.minus({ days: az.entero(0, 3) })), { tipo: 'promesa', cliente: c })
            }
        }
    }

    async correr(op: OpcionesHistoria) {
        const inicio = desde(op.desdeDia ?? this.e.mundo.inicio)
        const hoy = desde(this.e.mundo.hoy)
        for (let d = inicio; d <= hoy; d = d.plus({ days: 1 })) {
            await this.correrDia(dia(d), op.concurrencia, dia(d) === this.e.mundo.hoy)
            await op.alTerminarDia(dia(d))
            if (d.day === 1 || dia(d) === this.e.mundo.hoy) {
                const facturas = this.e.contadores.get('facturas') ?? 0
                const pagos = this.e.contadores.get('pagos') ?? 0
                this.log(
                    `historia: ${dia(d)} · ${facturas} facturas, ${pagos} pagos, ${this.e.errores.total} errores`,
                )
            }
        }
    }

    /** Azar de una decisión concreta: no depende del orden en que terminan las tareas en paralelo. */
    private az(clave: string): Azar {
        return this.raiz.derivar(clave)
    }

    private async intentar<T>(accion: string, fn: () => Promise<T>): Promise<T | null> {
        const t0 = ahoraReal()
        try {
            return await fn()
        } catch (error) {
            this.e.errores.anotar(accion, error)
            return null
        } finally {
            this.e.medir(accion, ahoraReal() - t0)
        }
    }

    private async correrDia(d: string, concurrencia: number, esHoy: boolean) {
        const eventos = this.agenda.get(d) ?? []
        const dt = desde(d)
        const domingo = dt.weekday === 7

        // 1. cron de facturación del inicio de ciclo
        fijarDia(d, '06:00')
        if (dt.day === 1 || dt.day === 15) await this.facturarCiclo(d, concurrencia)

        // cierre contable del mes anterior: depreciación de los equipos en comodato, diferidos y sellado
        if (dt.day === 1) await this.cierreDeMes()

        // 2. instalaciones del día y su primera factura
        fijarDia(d, '07:00')
        const altas = eventos.filter((x) => x.tipo === 'alta')
        const nuevos: number[] = []
        await enParalelo(altas, concurrencia, async (ev) => {
            const id = await this.intentar('servicios.crear', () =>
                altaServicio(this.e, ev.cliente, ev.servicio),
            )
            if (id && !ev.servicio.pendiente) nuevos.push(id)
        })
        await enParalelo(nuevos, concurrencia, async (servicioId) => {
            const r = await this.intentar('facturas.generar', () =>
                new GenerarFacturas().execute({ hasta: d, servicio_id: servicioId }, ctxSistema()),
            )
            if (r) this.contarGeneracion(r)
        })

        // 3. vencimientos, promesas vencidas y depósito del efectivo de ayer (días hábiles)
        fijarDia(d, '07:30')
        await this.vencerEnParalelo(d, concurrencia)
        for (const ctx of this.ctxCron()) {
            await this.intentar('facturas.vencer_pendientes', () =>
                new VencerFacturas().execute({ hasta: d }, ctx),
            )
        }
        fijarDia(d, '07:45')
        await this.incumplirPromesas()
        fijarDia(d, '08:30')
        if (!domingo) await this.depositar(d)
        // corte del día siguiente a un vencimiento (horas de corte 08:00 y 09:00 de las plantillas)
        if (this.diasCorte.has(d)) {
            fijarDia(d, '09:05')
            if (d === this.ultimoCorte) {
                for (const ctx of this.ctxCron()) {
                    const r = await this.intentar('servicios.corte', () =>
                        new EjecutarCorte().execute({ ahora: new Date() }, ctx),
                    )
                    if (r) this.e.contar('cortes_ejecutados')
                }
            } else {
                await this.cortarEnParalelo(concurrencia)
            }
        }

        // 4. notas de crédito y anulaciones (día 3 de cada mes, sobre el ciclo del 1)
        if (dt.day === 3) {
            fijarDia(d, '08:45')
            await this.ajustesDelMes(d)
        }

        // 5. cobros, por hora; las cajas abren solo si hay cobros en efectivo
        const pagos = eventos.filter((x) => x.tipo === 'pago').sort((a, b) => a.hora - b.hora)
        const cajasHoy = new Set<CajaDemo>()
        for (const p of pagos) {
            if (this.metodoDelDia(p.cliente, domingo) === 'caja') cajasHoy.add(this.cajaDe(p.cliente))
        }
        fijarDia(d, '09:10')
        for (const caja of cajasHoy) await this.abrirCaja(caja)
        for (const hora of [...new Set(pagos.map((p) => p.hora))]) {
            fijarDia(d, `${String(hora).padStart(2, '0')}:15`)
            await enParalelo(
                pagos.filter((p) => p.hora === hora),
                concurrencia,
                (p) => this.pagar(p.cliente, p.modo, d, domingo),
            )
        }

        // promesas, retiros y planes temporales por la tarde
        fijarDia(d, '17:40')
        await enParalelo(
            eventos.filter((x) => x.tipo === 'promesa'),
            concurrencia,
            (ev) => this.prometer(ev.cliente, d),
        )
        await enParalelo(
            eventos.filter((x) => x.tipo === 'retiro' || x.tipo === 'plan_temporal'),
            concurrencia,
            async (ev) => {
                const servicioId = this.e.servicios.get(ev.servicio.externo)
                if (!servicioId) return
                const ctx = ctxSistema(this.e.empresaId(ev.cliente.empresa))
                if (ev.tipo === 'retiro') {
                    const r = await this.intentar('servicios.retirar', () =>
                        new RetirarServicio().execute(
                            {
                                id: servicioId,
                                motivo: this.az(`retiro:${ev.servicio.externo}`).elegir(MOTIVOS_RETIRO),
                                equipo_entregado: ev.servicio.comodato,
                            },
                            ctx,
                        ),
                    )
                    if (r) this.e.contar('retiros')
                } else {
                    const mejor = PLANES.find((x) => x.clave === 'fibra-200')!
                    const r = await this.intentar('servicios.programar_plan_temporal', () =>
                        new ProgramarPlanTemporal().execute(
                            {
                                servicio_id: servicioId,
                                plan_id: this.e.planes.get(mejor.clave)!,
                                inicio: new Date(),
                                dias: 30,
                                motivo: 'Promoción: 30 días al doble de velocidad',
                            },
                            ctx,
                        ),
                    )
                    if (r) this.e.contar('planes_temporales')
                }
            },
        )

        // 6. cierre de cajas (hoy quedan abiertas: el turno está en curso)
        if (!esHoy) {
            fijarDia(d, '18:00')
            for (const caja of cajasHoy) await this.cerrarCaja(caja, d)
        }
    }

    /**
     * Cron de facturación de un día de inicio de ciclo. El cron real (`facturas.generar`) recorre
     * los servicios uno tras otro; para que la demo termine a tiempo, primero se emite en paralelo
     * el periodo que empieza hoy de cada servicio con `facturas.emitir` (la misma acción, una
     * transacción auditada por factura, que el cron llama por dentro) y después corre el cron
     * completo, que ya no encuentra nada pendiente y deja su corrida registrada.
     */
    private async facturarCiclo(d: string, concurrencia: number) {
        const diaDelMes = desde(d).day
        const plantillas = PLANTILLAS.filter((p) => p.datos.dia === diaDelMes).map((p) =>
            this.e.plantillas.get(p.clave)!,
        )
        const candidatos = (await db
            .from('core.servicios')
            .whereIn('id', [...this.e.servicios.values()])
            .whereIn('plantilla_facturacion_id', plantillas)
            .whereIn('estado', ['activo', 'limitado', 'suspendido'])
            .select('id')) as Array<{ id: number }>
        await enParalelo(candidatos, concurrencia, async ({ id }) => {
            const servicio = await leerServicio(db.connection(), Number(id))
            const config = await configuracionDeServicio(db.connection(), servicio)
            if (!config) return
            const periodo = periodosHasta(config, servicio.inicio, d).find((p) => p.periodo === d)
            if (!periodo) return
            const r = await this.intentar('facturas.emitir', () =>
                new EmitirFactura().execute({ servicio_id: Number(id), periodo }, ctxSistema()),
            )
            if (r?.creada && r.factura_id) this.e.contar('facturas')
            else if (r?.creada && r.bonificacion_id) this.e.contar('bonificaciones')
        })
        for (const ctx of this.ctxCron()) {
            const r = await this.intentar('facturas.generar', () =>
                new GenerarFacturas().execute({ hasta: d }, ctx),
            )
            if (r) this.contarGeneracion(r)
        }
    }

    /**
     * Contexto de los crons de facturación. Sobre una base vacía, como el worker: sistema, todas las
     * empresas. Acotado (`--forzar` sobre una base con datos, o las pruebas), uno por empresa de la
     * demo (`empresasDelProceso`): los crons no tocan servicios ni facturas que no son de la demo.
     */
    private ctxCron() {
        return this.acotado ? [...this.e.empresas.values()].map((id) => ctxSistema(id)) : [ctxSistema()]
    }

    /** `promesas.incumplir_vencidas`; acotado, servicio por servicio de la demo con promesa activa. */
    private async incumplirPromesas() {
        if (!this.acotado) {
            await this.intentar('promesas.incumplir_vencidas', () =>
                new IncumplirPromesas().execute({ ahora: new Date() }, ctxSistema()),
            )
            return
        }
        const servicios = (await db
            .from('billing.promesas')
            .where('estado', 'activa')
            .whereIn('empresa_id', [...this.e.empresas.values()])
            .where('vence_en', '<', new Date())
            .distinct('servicio_id')) as Array<{ servicio_id: number }>
        for (const { servicio_id: servicioId } of servicios) {
            await this.intentar('promesas.incumplir_vencidas', () =>
                new IncumplirPromesas().execute(
                    { ahora: new Date(), servicio_id: Number(servicioId) },
                    ctxSistema(),
                ),
            )
        }
    }

    /**
     * Vencimientos del día en paralelo con `facturas.vencer` (la acción que el cron
     * `facturas.vencer_pendientes` llama por dentro, factura por factura); el cron corre después,
     * encuentra lo que falte (moras) y deja su corrida.
     */
    private async vencerEnParalelo(d: string, concurrencia: number) {
        const facturas = (await db
            .from('billing.facturas')
            .whereIn('empresa_id', [...this.e.empresas.values()])
            .whereIn('estado', ['emitida', 'parcial'])
            .where('vence_en', '<', d)
            .select('id')) as Array<{ id: number }>
        await enParalelo(facturas, concurrencia, async ({ id }) => {
            const r = await this.intentar('facturas.vencer', () =>
                new VencerFactura().execute({ factura_id: Number(id), hoy: d }, ctxSistema()),
            )
            if (r?.vencida) this.e.contar('facturas_vencidas')
        })
    }

    /**
     * Corte de un día de corte: `servicios.evaluar_estado` (la acción que el cron `servicios.corte`
     * llama por dentro, servicio por servicio) en paralelo para los servicios que pueden cambiar
     * (con facturas vencidas, o limitados o suspendidos). El cron completo corre en el último día
     * de corte de la historia.
     */
    private async cortarEnParalelo(concurrencia: number) {
        const candidatos = (await db
            .from('core.servicios as s')
            .whereIn('s.id', [...this.e.servicios.values()])
            .whereIn('s.estado', ['activo', 'limitado', 'suspendido'])
            .where((q) =>
                q
                    .whereIn('s.estado', ['limitado', 'suspendido'])
                    .orWhereExists((f) =>
                        f
                            .from('billing.facturas as f')
                            .whereRaw('f.servicio_id = s.id')
                            .where('f.estado', 'vencida'),
                    ),
            )
            .select('s.id')) as Array<{ id: number }>
        const ahora = new Date()
        await enParalelo(candidatos, concurrencia, async ({ id }) => {
            const r = await this.intentar('servicios.evaluar_estado', () =>
                new EvaluarEstadoServicio().execute({ servicio_id: Number(id), ahora }, ctxSistema()),
            )
            if (r?.cambiado) this.e.contar('cortes_cambios')
        })
        this.e.contar('cortes_ejecutados')
    }

    private async cierreDeMes() {
        for (const [, empresaId] of this.e.empresas) {
            const ctx = ctxSistema(empresaId)
            const r = await this.intentar('activos.depreciar', () =>
                new DepreciarActivos().execute({ empresa_id: empresaId }, ctx),
            )
            if (r) this.e.contar('corridas_depreciacion')
            await this.intentar('diferidos.amortizar', () =>
                new AmortizarDiferidos().execute({ empresa_id: empresaId }, ctx),
            )
        }
        await sellarTodo(this.e)
    }

    private contarGeneracion(r: { generadas: number; bonificadas: number; errores: number }) {
        this.e.contar('facturas', r.generadas)
        this.e.contar('bonificaciones', r.bonificadas)
        if (r.errores > 0) {
            this.e.errores.anotar('facturas.generar', new Error(`${r.errores} servicios con error`))
        }
    }

    /** Caja de cobro según la zona del cliente. */
    private cajaDe(c: ClienteDemo): CajaDemo {
        return (
            this.e.cajas.find((x) => x.empresa === c.empresa && x.zonas.includes(c.zona)) ??
            this.e.cajas.find((x) => x.empresa === c.empresa)!
        )
    }

    /** Las agencias no abren el domingo: ese día el cliente de caja paga en línea. */
    private metodoDelDia(c: ClienteDemo, domingo: boolean) {
        return c.metodo === 'caja' && domingo ? 'pasarela' : c.metodo
    }

    private async abrirCaja(caja: CajaDemo) {
        const abierto = await turnoAbiertoDe(db.connection(), caja.id)
        if (abierto) return
        const r = await this.intentar('cajas.abrir', () =>
            new AbrirCaja().execute(
                { caja_id: caja.id },
                ctxUsuario(caja.cajeroId, this.e.empresaId(caja.empresa)),
            ),
        )
        if (r) this.e.contar('turnos_caja')
    }

    private async cerrarCaja(caja: CajaDemo, d: string) {
        const turno = await turnoAbiertoDe(db.connection(), caja.id)
        if (!turno) return
        const empresaId = this.e.empresaId(caja.empresa)
        const esperado = await esperadoDelTurno(db.connection(), turno.id)
        // de vez en cuando falta un billete
        const falta = this.az(`caja:${caja.id}:${d}`).probable(0.04) && esperado.gt(600)
        const contado = falta
            ? esperado.minus(this.az(`caja:${caja.id}:${d}:monto`).elegir(['5.00', '10.00', '20.00']))
            : esperado
        const tesorero = this.e.tesoreros.get(caja.empresa)!
        const cerrado = await this.intentar('cajas.cerrar', () =>
            new CerrarCaja().execute(
                {
                    caja_id: caja.id,
                    contado: aTexto(contado),
                    motivo: falta ? 'Faltante al cuadrar: se cobró sin dar vuelto exacto' : null,
                    entregado_a: contado.gt(500) ? tesorero : null,
                },
                ctxUsuario(caja.cajeroId, empresaId),
            ),
        )
        if (!cerrado) return
        this.e.contar('cierres_caja')
        if (falta) this.e.contar('cierres_con_diferencia')
        const entregaId = (cerrado as { entrega_id?: number | null }).entrega_id
        if (entregaId) {
            const r = await this.intentar('cajas.recibir_entrega', () =>
                new RecibirEntrega().execute({ entrega_id: entregaId }, ctxUsuario(tesorero, empresaId)),
            )
            if (r) this.e.contar('entregas_recibidas')
        }
        void d
    }

    private async depositar(d: string) {
        for (const [clave, empresaId] of this.e.empresas) {
            const tesorero = this.e.tesoreros.get(clave)!
            const custodia = await saldoCustodia(db.connection(), empresaId, tesorero)
            if (!custodia.gt(0)) continue
            const cuenta = this.e.cuentas.get(clave)![0]!
            const r = await this.intentar('cajas.depositar', () =>
                new DepositarCaja().execute(
                    {
                        empresa_id: empresaId,
                        desde: 'custodia',
                        monto: aTexto(custodia),
                        boleta: `DEP-${clave === 'principal' ? 'C' : 'V'}-${d.replace(/-/g, '')}`,
                        cuenta_bancaria_id: cuenta,
                        fecha: d,
                    },
                    ctxUsuario(tesorero, empresaId),
                ),
            )
            if (r) this.e.contar('depositos')
        }
    }

    /** Deuda vigente del cliente (facturas con saldo). */
    private async deuda(clienteId: number): Promise<Dec> {
        const fila = (await db
            .from('billing.facturas')
            .where('cliente_id', clienteId)
            .whereIn('estado', ['emitida', 'parcial', 'vencida'])
            .select(db.raw('coalesce(sum(total - pagado), 0) as deuda'))
            .first()) as { deuda: string }
        return dec(fila.deuda)
    }

    private async pagar(c: ClienteDemo, modo: 'total' | 'mitad' | 'adelanto', d: string, domingo: boolean) {
        const clienteId = this.e.clientes.get(c.externo)
        if (!clienteId) return
        const deuda = await this.deuda(clienteId)
        let monto: Dec
        if (modo === 'adelanto') monto = deuda.plus(mensualidad(c).times(2))
        else if (modo === 'mitad') monto = deuda.div(2).toDecimalPlaces(0, 0)
        else monto = deuda
        if (!monto.gt(0)) return
        const empresaId = this.e.empresaId(c.empresa)
        const metodo = this.metodoDelDia(c, domingo)
        const sufijo = `${d.replace(/-/g, '')}-${clienteId}-${modo[0]}`
        const cuenta = this.e.cuentas.get(c.empresa)!
        let entrada: Parameters<RegistrarPago['execute']>[0]
        let ctx = ctxSistema(empresaId)
        switch (metodo) {
            case 'caja': {
                const caja = this.cajaDe(c)
                entrada = {
                    cliente_id: clienteId,
                    metodo: 'caja',
                    monto: aTexto(monto),
                    caja_id: caja.id,
                    empresa_id: empresaId,
                    ...decisionFactura(c),
                }
                ctx = ctxUsuario(caja.cajeroId, empresaId)
                break
            }
            // transferencias y depósitos los registra el cajero en el cobro rápido de su caja: la caja
            // decide la certificación igual que en efectivo
            case 'transferencia': {
                const caja = this.cajaDe(c)
                ctx = ctxUsuario(caja.cajeroId, empresaId)
                entrada = {
                    cliente_id: clienteId,
                    metodo: 'transferencia',
                    monto: aTexto(monto),
                    cuenta_bancaria_id: cuenta[0]!,
                    banco_origen_id: this.az(`banco:${sufijo}`).entero(1, 6),
                    referencia: `TRF-${sufijo}`,
                    empresa_id: empresaId,
                    caja_id: caja.id,
                    ...decisionFactura(c),
                }
                break
            }
            case 'deposito': {
                const caja = this.cajaDe(c)
                ctx = ctxUsuario(caja.cajeroId, empresaId)
                entrada = {
                    cliente_id: clienteId,
                    metodo: 'deposito',
                    monto: aTexto(monto),
                    cuenta_bancaria_id: cuenta[cuenta.length > 1 ? 1 : 0]!,
                    referencia: `BOL-${sufijo}`,
                    empresa_id: empresaId,
                    caja_id: caja.id,
                    ...decisionFactura(c),
                }
                break
            }
            default: {
                // pasarela: 3.5 % + Q2.00 de comisión. Sin caja: el cobro en línea certifica como
                // siempre (`automatica`)
                const comision = monto.times('0.035').plus(2).toDecimalPlaces(2)
                entrada = {
                    cliente_id: clienteId,
                    metodo: 'pasarela',
                    monto: aTexto(monto),
                    pasarela: 'Pasarela en línea',
                    comision: aTexto(comision.gt(monto) ? CERO : comision),
                    referencia: `WEB-${sufijo}`,
                    empresa_id: empresaId,
                }
            }
        }
        const pago = await this.intentar(`pagos.registrar (${metodo})`, () =>
            new RegistrarPago().execute(entrada, ctx),
        )
        if (!pago) return
        this.e.contar('pagos')
        this.e.contar(`pagos_${metodo}`)
        if (modo === 'adelanto') this.e.contar('pagos_adelantados')
        if (modo === 'mitad') this.e.contar('abonos')
        // un depósito de cada 150 rebota (boleta rechazada): se anula el pago
        if (metodo === 'deposito' && this.az(`rebote:${sufijo}`).probable(1 / 150)) {
            const r = await this.intentar('pagos.anular', () =>
                new AnularPago().execute(
                    {
                        pago_id: Number(pago.id),
                        motivo: 'La boleta no aparece en el estado de cuenta del banco',
                    },
                    ctxSistema(empresaId),
                ),
            )
            if (r) this.e.contar('pagos_anulados')
        }
    }

    private async prometer(c: ClienteDemo, d: string) {
        const empresaId = this.e.empresaId(c.empresa)
        for (const s of c.servicios) {
            const servicioId = this.e.servicios.get(s.externo)
            if (!servicioId) continue
            const fila = (await db
                .from('core.servicios')
                .where('id', servicioId)
                .select('estado')
                .first()) as {
                estado: string
            }
            if (!['limitado', 'suspendido'].includes(fila.estado)) continue
            // casi siempre dentro del plazo de la plantilla; una de cada diez pide de más y se rechaza
            const azp = this.az(`promesa:${c.externo}:${d}`)
            const vence = desde(d)
                .plus({ days: azp.probable(0.1) ? 7 : azp.entero(2, 3) })
                .set({ hour: 23 })
            const r = await this.intentar('promesas.crear', () =>
                new CrearPromesaPago().execute(
                    {
                        servicio_id: servicioId,
                        vence_en: vence.toJSDate(),
                        canal: this.az(`canal:${c.externo}:${d}`).elegir([
                            'operador',
                            'portal',
                            'ia',
                        ] as const),
                    },
                    ctxSistema(empresaId),
                ),
            )
            if (r) this.e.contar('promesas')
            return
        }
    }

    /**
     * Ajustes del mes sobre las facturas del ciclo del 1 aún sin pagar: ~1 % recibe una nota de
     * crédito parcial (falla de servicio) y ~0.2 % se anula (facturada por error).
     */
    private async ajustesDelMes(d: string) {
        const periodo = desde(d).set({ day: 1 })
        const facturas = (await db
            .from('billing.facturas')
            .whereIn('empresa_id', [...this.e.empresas.values()])
            .where('periodo', dia(periodo))
            .where('estado', 'emitida')
            .where('pagado', 0)
            .orderBy('id', 'asc')
            .select('id', 'empresa_id', 'total')) as Array<{ id: number; empresa_id: number; total: string }>
        for (const f of facturas) {
            const ctx = ctxSistema(Number(f.empresa_id))
            const x = this.az(`ajuste:${f.id}`).siguiente()
            if (x < 0.01) {
                const monto = dec(f.total)
                    .times(this.az(`ajuste:${f.id}:monto`).elegir(['0.10', '0.25', '0.5']))
                    .toDecimalPlaces(2)
                const r = await this.intentar('facturas.nota_credito', () =>
                    new EmitirNotaCredito().execute(
                        {
                            factura_id: Number(f.id),
                            monto: aTexto(monto),
                            motivo: this.az(`ajuste:${f.id}:motivo`).elegir(MOTIVOS_NOTA),
                        },
                        ctx,
                    ),
                )
                if (r) this.e.contar('notas_credito')
            } else if (x < 0.012) {
                const r = await this.intentar('facturas.anular', () =>
                    new AnularFactura().execute(
                        {
                            factura_id: Number(f.id),
                            motivo: 'Facturada por error: el servicio estaba en traslado',
                        },
                        ctx,
                    ),
                )
                if (r) this.e.contar('facturas_anuladas')
            }
        }
    }
}

/** Sella la cadena de hash de los asientos de cada empresa (lo que hace el cron `sellar`). */
export async function sellarTodo(e: EstadoDemo) {
    for (const [, empresaId] of e.empresas) {
        for (let vuelta = 0; vuelta < 200; vuelta++) {
            try {
                const r = await new SellarAsientos().execute(
                    { empresa_id: empresaId, limite: 5000, esperar: true },
                    ctxSistema(empresaId),
                )
                const sellados = r.empresas.reduce((s, x) => s + x.sellados, 0)
                e.contar('asientos_sellados', sellados)
                if (sellados === 0) break
            } catch (error) {
                e.errores.anotar('libro.sellar', error)
                break
            }
        }
    }
}

const MOTIVOS_RETIRO = [
    'Se muda fuera de la cobertura',
    'Contrató con otro proveedor',
    'Cierre del negocio',
    'Ya no necesita el servicio',
    'Viaja al extranjero',
] as const

const MOTIVOS_NOTA = [
    'Descuento por falla de servicio en el sector (corte de fibra)',
    'Compensación por días sin servicio',
    'Ajuste por cambio de plan a mitad de periodo',
] as const

export type { ClaveEmpresa }

/**
 * Lo que decide el cajero con el interruptor «Certificar factura (FEL)» (`contratos/certificacion-en-caja.md`
 * §2): lo enciende si el cliente da su NIT o CUI; a consumidor final (CF) lo deja apagado («No la
 * pidió»). Solo cuenta en una caja `elige_operador` con FEL opcional; en otra caja se ignora.
 */
function decisionFactura(
    c: ClienteDemo,
): Pick<Parameters<RegistrarPago['execute']>[0], 'certificar' | 'motivo_no_certificar'> {
    return c.nit_cui === 'CF'
        ? { certificar: false, motivo_no_certificar: 'no_la_pidio' }
        : { certificar: true, motivo_no_certificar: null }
}
