import type { HttpContext } from '@adonisjs/core/http'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import db from '@adonisjs/lucid/services/db'
import { CERO, aTexto, dec } from '#ledger/dinero'
import { saldoCliente } from '#ledger/consultas'
import { MONEDA_SERVICIO } from '#core/consultas/servicios'
import { calcularAbonado, servicioDeNodo } from '#core/iptv'
import type { EstadoAbonadoNodo } from '#integraciones/nodo/cliente'
import { claveLimite, exigirBajoLimite } from '#core/limite_ventana'
import { pagoEnLineaDeEmpresa } from '#billing/pasarelas/cuentas'
import { numeroDocumento } from '#portal/fel'

/**
 * Estado de cuenta para la pantalla de pago de la TV (`contratos/nodo-iptv.md` §4.2, 0.4.3):
 * `GET /iptv/abonados/:servicio_id/estado-cuenta`, firmada por Nodo. Es una **consulta**, no una
 * acción: no audita cada lectura ni emite eventos.
 *
 * - `estado` y `aviso_mora`: los de §6 (`calcularAbonado` de A1, la misma regla que va a Nodo).
 * - `saldo`: lo que debe el cliente en el libro de la empresa = suma de su auxiliar CxC (debe − haber),
 *   nunca una columna. Con saldo a favor (CxC ≤ 0) va `"0.00"`: la TV nunca muestra un negativo. Los
 *   anticipos viven en su propia cuenta y no se restan (tampoco se muestran).
 * - `facturas_vencidas`: las facturas `vencidas` del servicio, la más antigua primero, con el número
 *   que ve el cliente (serie-número del DTE certificado o el id, como el portal) y su total.
 * - `referencia_pago`: el código del cliente (`core.clientes.codigo`), el que se da al pagar.
 * - `enlace_pago`: `<portal>/cuenta` (donde está «Pagar en línea») solo si la empresa tiene pasarela
 *   (`pagoEnLineaDeEmpresa`, la misma regla del portal) y la URL pública del portal es `https://`;
 *   si no, null. Una lectura nunca crea cobros en la pasarela.
 * - `telefono_soporte`: `core.empresas.telefono` (o null; Nodo usa el suyo).
 */

export interface FacturaVencidaNodo {
    numero: string
    total: string
    vencimiento: string
}

export interface EstadoCuentaNodo {
    servicio_id: number
    estado: EstadoAbonadoNodo
    aviso_mora: boolean
    saldo: string
    moneda: string
    facturas_vencidas: FacturaVencidaNodo[]
    referencia_pago: string
    enlace_pago: string | null
    telefono_soporte: string | null
    generado_en: string
}

function entero(nombre: string, defecto: number): number {
    const valor = Number(process.env[nombre])
    return Number.isInteger(valor) && valor >= 1 ? valor : defecto
}

/**
 * Límites del contrato: 1200 por minuto por token y 30 por minuto por servicio (Redis, ventana fija,
 * válido con varias instancias). `IPTV_ESTADO_CUENTA_LIMITE_TOKEN` y `IPTV_ESTADO_CUENTA_LIMITE_SERVICIO`
 * los cambian; la clave lleva el prefijo `COLAS_PREFIJO` (`claveLimite`), propio de cada entorno de pruebas.
 */
export async function limitarEstadoCuentaNodo(
    ctx: HttpContext,
    empresaId: number,
    servicioId: number,
): Promise<void> {
    const usuario = ctx.auth.user!
    const tokenId = ctx.auth.authenticatedViaGuard === 'tokens' ? ctx.auth.use('tokens').token?.id : null
    await exigirBajoLimite(
        [
            {
                clave: claveLimite('iptv_estado_cuenta', 'token', String(tokenId ?? `u${usuario.id}`)),
                tope: entero('IPTV_ESTADO_CUENTA_LIMITE_TOKEN', 1200),
                ventanaS: 60,
            },
            {
                clave: claveLimite('iptv_estado_cuenta', 'servicio', empresaId, servicioId),
                tope: entero('IPTV_ESTADO_CUENTA_LIMITE_SERVICIO', 30),
                ventanaS: 60,
            },
        ],
        {
            codigo: 'demasiadas_consultas',
            titulo: 'Demasiadas consultas',
            detalle:
                'Se pasó el límite de consultas del estado de cuenta (1200 por minuto por token, 30 por servicio); reintentar después de Retry-After',
        },
        ctx,
    )
}

/** `<PORTAL_URL_PUBLICA o NOTIFY_PORTAL_URL>/cuenta`, solo `https://`; null si no hay. */
export function urlPagoPortal(entorno: NodeJS.ProcessEnv = process.env): string | null {
    const texto = (entorno.PORTAL_URL_PUBLICA || entorno.NOTIFY_PORTAL_URL || '').trim()
    if (!texto) return null
    let base: URL
    try {
        base = new URL(texto)
    } catch {
        return null
    }
    if (base.protocol !== 'https:') return null
    return `${base.origin}${base.pathname.replace(/\/+$/, '')}/cuenta`
}

async function facturasVencidas(
    trx: TransactionClientContract,
    servicioId: number,
    empresaId: number,
): Promise<FacturaVencidaNodo[]> {
    const dte = (campo: string) =>
        `(select d.${campo} from fiscal.dte d
           where d.documento_id = f.id
             and d.documento_tipo = case when f.tipo = 'mora' then 'nota_debito' else 'factura' end
             and d.estado <> 'rechazado' and d.autorizacion is not null
           order by d.id desc limit 1)`
    const filas = (await trx
        .from('billing.facturas as f')
        .where('f.servicio_id', servicioId)
        .where('f.empresa_id', empresaId)
        .where('f.estado', 'vencida')
        .orderBy([
            { column: 'f.vence_en', order: 'asc' },
            { column: 'f.id', order: 'asc' },
        ])
        .select(
            'f.id',
            'f.total',
            trx.raw(`to_char(f.vence_en, 'YYYY-MM-DD') as vence_en`),
            trx.raw(`${dte('serie')} as serie`),
            trx.raw(`${dte('numero')} as numero`),
        )) as Array<{
        id: number
        total: string
        vence_en: string
        serie: string | null
        numero: string | null
    }>
    return filas.map((f) => ({
        numero: numeroDocumento(Number(f.id), { serie: f.serie, numero: f.numero }),
        total: aTexto(f.total),
        vencimiento: f.vence_en,
    }))
}

/** Arma la respuesta; los errores de §4.2 los lanza `servicioDeNodo`. */
export async function estadoCuentaNodo(
    servicioId: number,
    empresaId: number,
    comprobar: { cliente_id?: number; empresa_id?: number } = {},
    ahora: Date = new Date(),
): Promise<EstadoCuentaNodo> {
    return db.transaction(async (trx) => {
        const servicio = await servicioDeNodo(trx, servicioId, empresaId, comprobar)
        const abonado = await calcularAbonado(trx, servicioId)
        const cliente = (await trx
            .from('core.clientes')
            .where('id', servicio.cliente_id)
            .select('codigo')
            .firstOrFail()) as { codigo: string }
        const empresa = (await trx
            .from('core.empresas')
            .where('id', empresaId)
            .select('telefono')
            .first()) as {
            telefono: string | null
        } | null
        const deuda = await saldoCliente(servicio.cliente_id, trx, empresaId)
        const saldo = deuda.greaterThan(CERO) ? deuda : CERO
        const telefono = empresa?.telefono?.trim() || null
        const enlace = urlPagoPortal()
        return {
            servicio_id: servicio.id,
            estado: abonado!.estado,
            aviso_mora: abonado!.aviso_mora,
            saldo: aTexto(dec(saldo)),
            moneda: MONEDA_SERVICIO,
            facturas_vencidas: await facturasVencidas(trx, servicioId, empresaId),
            referencia_pago: cliente.codigo,
            enlace_pago: enlace !== null && (await pagoEnLineaDeEmpresa(empresaId)) ? enlace : null,
            telefono_soporte: telefono,
            generado_en: ahora.toISOString(),
        }
    })
}
