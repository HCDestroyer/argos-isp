import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { alcanceDePermiso, permite, type Alcance, type AlcancesToken } from '#core/acl'
import { usuarioDelActor, type ContextoAccion } from '#shared/contexto'
import { Problema, Prohibido, ValidacionFallida, type ErrorCampo } from '#shared/errores'

/**
 * Certificación opcional al cobrar (`contratos/certificacion-en-caja.md`, aprobado por el PM el 16 dic
 * 2026). Tres niveles y manda el más estricto:
 *
 * | Empresa (`fel_configuracion.modo`) | Caja `automatica` | Caja `elige_operador` | Caja `manual` |
 * | --- | --- | --- | --- |
 * | `obligatoria` | certifica | no permitida (422) | no permitida (422) |
 * | `opcional` | certifica | elige quien tiene `pagos.elegir_certificacion`; si no, `certificar_por_defecto` | no certifica |
 * | `desactivada` | sin DTE | sin DTE | sin DTE |
 *
 * La combinación no permitida se rechaza al configurar (la caja o el modo de la empresa), nunca al
 * cobrar. Una caja sin factura o una caja chica solo admite `automatica` (nunca certifica).
 */

export const CERTIFICACIONES_CAJA = ['automatica', 'elige_operador', 'manual'] as const
export type CertificacionCaja = (typeof CERTIFICACIONES_CAJA)[number]

/** Lo que decidió cada pago (`pago.registrado.certificacion`). */
export const CERTIFICACIONES_PAGO = ['automatica', 'solicitada', 'omitida'] as const
export type CertificacionPago = (typeof CERTIFICACIONES_PAGO)[number]

/** Lista fija del PM: «No la pidió», «La certifico luego», «Falta el NIT». */
export const MOTIVOS_NO_CERTIFICAR = ['no_la_pidio', 'certificar_luego', 'falta_nit'] as const
export type MotivoNoCertificar = (typeof MOTIVOS_NO_CERTIFICAR)[number]

export const TEXTO_MOTIVO: Record<MotivoNoCertificar, string> = {
    no_la_pidio: 'No la pidió',
    certificar_luego: 'La certifico luego',
    falta_nit: 'Falta el NIT',
}

export const TEXTO_CERTIFICACION_CAJA: Record<CertificacionCaja, string> = {
    automatica: 'Automática',
    elige_operador: 'El cajero elige',
    manual: 'Después',
}

/** Caja que no certifica siempre, en una empresa con FEL obligatoria. */
export interface CajaIncompatible {
    caja_id: number
    nombre: string
    certificacion: CertificacionCaja
}

/**
 * 422 `certificacion_incompatible`: con FEL obligatoria toda caja certifica al cobrar. `errors[]` trae
 * una fila por caja con `caja_id`, `nombre` y su valor (`certificacion`).
 */
export class CertificacionIncompatible extends Problema {
    constructor(detalle: string, cajas: CajaIncompatible[], campo = 'certificacion') {
        const errores = cajas.map((c): ErrorCampo & CajaIncompatible => ({
            field: campo,
            message: `La caja «${c.nombre}» está en «${TEXTO_CERTIFICACION_CAJA[c.certificacion]}»: con la factura electrónica obligatoria solo puede ser «Automática»`,
            rule: 'certificacion_incompatible',
            caja_id: c.caja_id,
            nombre: c.nombre,
            certificacion: c.certificacion,
        }))
        super(422, 'certificacion_incompatible', 'Certificación incompatible', detalle, errores)
    }
}

/** Modo FEL de la empresa (sin configuración = `desactivada`). */
export async function modoFelDe(
    cliente: QueryClientContract,
    empresaId: number,
): Promise<'obligatoria' | 'opcional' | 'desactivada'> {
    const fila = (await cliente
        .from('fiscal.fel_configuracion')
        .where('empresa_id', empresaId)
        .select('modo')
        .first()) as { modo: 'obligatoria' | 'opcional' | 'desactivada' } | null
    return fila?.modo ?? 'desactivada'
}

/** Cajas de la empresa que no certifican siempre (las que impiden pasar a FEL obligatoria). */
export async function cajasQueNoCertificanSiempre(
    cliente: QueryClientContract,
    empresaId: number,
): Promise<CajaIncompatible[]> {
    const filas = (await cliente
        .from('ledger.cajas')
        .where('empresa_id', empresaId)
        .whereNot('certificacion', 'automatica')
        .orderBy('nombre')
        .orderBy('id')
        .select('id', 'nombre', 'certificacion')) as Array<{
        id: number
        nombre: string
        certificacion: CertificacionCaja
    }>
    return filas.map((f) => ({ caja_id: Number(f.id), nombre: f.nombre, certificacion: f.certificacion }))
}

/**
 * Valida y completa el ajuste de una caja (crear o editar). `pedida` = lo que llegó (undefined = no
 * cambia); `actual` = lo que tiene (o el de fábrica al crear).
 *
 * - Caja sin factura o caja chica: solo `automatica` (422 en `certificacion`, rule `caja_sin_factura`
 *   o `caja_chica`). Si la caja pasa a sin factura sin enviar el campo, vuelve a `automatica`.
 * - `certificar_por_defecto` solo con `elige_operador` (422, rule `solo_elige_operador`); al pasar a
 *   `elige_operador` sin él, `true` (el interruptor viene encendido).
 * - Empresa con FEL obligatoria: 422 `certificacion_incompatible`.
 */
export async function resolverCertificacionCaja(
    cliente: QueryClientContract,
    datos: {
        empresaId: number
        cajaId: number | null
        nombre: string
        fiscal: boolean
        tipo: 'cobros' | 'gastos'
        pedida: { certificacion?: CertificacionCaja; certificar_por_defecto?: boolean | null }
        actual: { certificacion: CertificacionCaja; certificar_por_defecto: boolean | null }
    },
): Promise<{ certificacion: CertificacionCaja; certificar_por_defecto: boolean | null }> {
    const { pedida, actual } = datos
    const noCertifica = !datos.fiscal || datos.tipo === 'gastos'
    if (noCertifica) {
        if (pedida.certificacion !== undefined && pedida.certificacion !== 'automatica') {
            const chica = datos.tipo === 'gastos'
            throw new ValidacionFallida([
                {
                    field: 'certificacion',
                    message: chica
                        ? 'Una caja chica no cobra: no tiene certificación al cobrar'
                        : 'Una caja sin factura nunca certifica: no tiene este ajuste',
                    rule: chica ? 'caja_chica' : 'caja_sin_factura',
                },
            ])
        }
        if (pedida.certificar_por_defecto !== undefined && pedida.certificar_por_defecto !== null) {
            throw new ValidacionFallida([
                {
                    field: 'certificar_por_defecto',
                    message: 'Solo una caja «El cajero elige» tiene interruptor',
                    rule: 'solo_elige_operador',
                },
            ])
        }
        return { certificacion: 'automatica', certificar_por_defecto: null }
    }

    const certificacion = pedida.certificacion ?? actual.certificacion
    let porDefecto: boolean | null
    if (certificacion === 'elige_operador') {
        porDefecto =
            pedida.certificar_por_defecto ??
            (actual.certificacion === 'elige_operador' ? actual.certificar_por_defecto : null) ??
            true
    } else {
        if (pedida.certificar_por_defecto !== undefined && pedida.certificar_por_defecto !== null) {
            throw new ValidacionFallida([
                {
                    field: 'certificar_por_defecto',
                    message: 'Solo una caja «El cajero elige» tiene interruptor',
                    rule: 'solo_elige_operador',
                },
            ])
        }
        porDefecto = null
    }

    if (certificacion !== 'automatica' && (await modoFelDe(cliente, datos.empresaId)) === 'obligatoria') {
        throw new CertificacionIncompatible(
            `La factura electrónica de la empresa es obligatoria: la caja «${datos.nombre}» solo puede certificar al cobrar (Automática)`,
            [{ caja_id: datos.cajaId ?? 0, nombre: datos.nombre, certificacion }],
        )
    }
    return { certificacion, certificar_por_defecto: porDefecto }
}

/**
 * La factura (alias) quedó sin certificar por decisión del cobro: el último pago vigente que le aplicó
 * omitió la certificación. Un pago sin fila en `billing.pagos_certificacion` cuenta como `automatica`.
 * Solo vale mientras la empresa tenga la FEL `opcional` (quien la consulta lo combina con el modo).
 */
export function sqlCertificacionOmitida(aliasFactura: string): string {
    return `coalesce((SELECT coalesce(pc.certificacion, 'automatica') = 'omitida'
          FROM billing.pagos_aplicaciones pa
          JOIN billing.pagos p ON p.id = pa.pago_id
          LEFT JOIN billing.pagos_certificacion pc ON pc.pago_id = p.id
         WHERE pa.factura_id = ${aliasFactura}.id AND pa.monto > 0 AND p.estado = 'registrado'
         ORDER BY p.id DESC LIMIT 1), false)`
}

/**
 * «Certificar ahora» con `pagos.elegir_certificacion` y sin `fel.certificar` (decisión 4 del PM): solo
 * una factura que su cobro dejó sin certificar. Las demás siguen pidiendo `fel.certificar` (403).
 */
export async function exigirCertificacionOmitida(
    facturaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<void> {
    const { rows } = (await cliente.rawQuery(
        `SELECT ${sqlCertificacionOmitida('f')} AS omitida FROM billing.facturas f WHERE f.id = ?`,
        [facturaId],
    )) as { rows: Array<{ omitida: boolean }> }
    if (!rows[0]?.omitida) {
        throw new Prohibido(
            'Con «Elegir si se certifica al cobrar» solo se certifican las facturas que el cobro dejó sin certificar; para las demás se requiere el permiso fel.certificar',
        )
    }
}

/**
 * Alcance con el que el actor tiene `pagos.elegir_certificacion` (recortado por su token de API), o
 * null si no lo tiene. Un actor que no es usuario (sistema, webhook) nunca elige.
 */
export async function alcanceParaElegir(ctx: ContextoAccion): Promise<Alcance | null> {
    const usuario = usuarioDelActor(ctx.actor)
    if (!usuario) return null
    let token: AlcancesToken | null = null
    if (ctx.tokenApiId) {
        const fila = (await db
            .from('core.tokens_api')
            .where('id', ctx.tokenApiId)
            .select('alcances')
            .first()) as { alcances: AlcancesToken | null } | null
        token = fila?.alcances ?? {}
    }
    return alcanceDePermiso(usuario, 'pagos.elegir_certificacion', token)
}

export interface DecisionCertificacion {
    certificacion: CertificacionPago
    motivo: MotivoNoCertificar | null
    /** el operador eligió con el interruptor (tenía el permiso en esa caja y envió `certificar`) */
    eligio_operador: boolean
    caja_id: number | null
    /**
     * la regla de la caja entró en juego (caja `elige_operador` o `manual` con FEL opcional). Solo
     * entonces `pago.registrado` lleva `certificacion`: sin él, el consumidor entiende `automatica` y
     * los cobros de siempre no cambian.
     */
    aplica: boolean
}

/**
 * Qué se hace con la factura de un pago al cobrar (tabla del §1). Sin caja, en una caja sin factura,
 * con la FEL obligatoria o desactivada, o en una caja `automatica`: `automatica` (lo de siempre). Caja
 * `manual`: `omitida`. Caja `elige_operador` con FEL opcional: si el actor tiene el permiso (en el
 * alcance de esa caja) y envió `certificar`, eso (`solicitada` u `omitida`); si no, el valor por
 * defecto de la caja (`automatica` u `omitida`). El motivo solo queda cuando el operador omitió.
 */
export async function decidirCertificacion(
    cliente: QueryClientContract,
    datos: {
        empresaId: number
        cajaId: number | null
        certificar?: boolean | null
        motivo?: MotivoNoCertificar | null
        alcanceElegir: Alcance | null
    },
): Promise<DecisionCertificacion> {
    const automatica: DecisionCertificacion = {
        certificacion: 'automatica',
        motivo: null,
        eligio_operador: false,
        caja_id: datos.cajaId,
        aplica: false,
    }
    if (datos.cajaId === null) return automatica
    const caja = (await cliente
        .from('ledger.cajas')
        .where('id', datos.cajaId)
        .select('empresa_id', 'fiscal', 'tipo', 'certificacion', 'certificar_por_defecto')
        .first()) as {
        empresa_id: number
        fiscal: boolean
        tipo: string
        certificacion: CertificacionCaja
        certificar_por_defecto: boolean | null
    } | null
    if (!caja || Number(caja.empresa_id) !== datos.empresaId || !caja.fiscal || caja.tipo !== 'cobros') {
        return {
            ...automatica,
            caja_id: caja && Number(caja.empresa_id) === datos.empresaId ? datos.cajaId : null,
        }
    }
    if (caja.certificacion === 'automatica') return automatica
    if ((await modoFelDe(cliente, datos.empresaId)) !== 'opcional') return automatica
    if (caja.certificacion === 'manual') return { ...automatica, certificacion: 'omitida', aplica: true }

    const puedeElegir = datos.alcanceElegir !== null && permite(datos.alcanceElegir, { caja: [datos.cajaId] })
    if (puedeElegir && typeof datos.certificar === 'boolean') {
        return datos.certificar
            ? { ...automatica, certificacion: 'solicitada', eligio_operador: true, aplica: true }
            : {
                  ...automatica,
                  certificacion: 'omitida',
                  motivo: datos.motivo ?? null,
                  eligio_operador: true,
                  aplica: true,
              }
    }
    return caja.certificar_por_defecto === false
        ? { ...automatica, certificacion: 'omitida', aplica: true }
        : { ...automatica, aplica: true }
}

/** La decisión de certificación de un pago, para la ficha y el recibo (`GET /pagos/:id`). */
export interface CertificacionDePago {
    certificacion: CertificacionPago
    motivo: MotivoNoCertificar | null
    /** «No la pidió», «La certifico luego», «Falta el NIT» (null sin motivo) */
    motivo_texto: string | null
    /**
     * `operador`: la eligió quien cobró con el interruptor; `caja`: la puso la regla de la caja
     * (automática, manual o su valor por defecto) sin que nadie eligiera
     */
    decidio: 'operador' | 'caja'
    /** quien eligió (el que registró el cobro); null si decidió la caja */
    elegido_por: number | null
    elegido_por_nombre: string | null
    caja_id: number | null
    decidida_en: Date
}

/**
 * Lo que guardó `pagos.registrar` en `billing.pagos_certificacion` (pedido de A4 del 17 dic: «Karla Ruiz
 * eligió «No la pidió»»). null en un pago sin fila (de antes de la certificación en caja o que no
 * entró por `pagos.registrar`): para la FEL cuenta como `automatica`.
 */
export async function certificacionDePago(
    pagoId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<CertificacionDePago | null> {
    const fila = (await cliente
        .from('billing.pagos_certificacion as pc')
        .join('billing.pagos as p', 'p.id', 'pc.pago_id')
        .leftJoin('core.usuarios as u', 'u.id', 'p.registrado_por')
        .where('pc.pago_id', pagoId)
        .select(
            'pc.certificacion',
            'pc.motivo',
            'pc.eligio_operador',
            'pc.caja_id',
            'pc.created_at',
            'p.registrado_por',
            'u.nombre as registrado_por_nombre',
        )
        .first()) as {
        certificacion: CertificacionPago
        motivo: MotivoNoCertificar | null
        eligio_operador: boolean
        caja_id: number | string | null
        created_at: Date
        registrado_por: number | string | null
        registrado_por_nombre: string | null
    } | null
    if (!fila) return null
    const operador = fila.eligio_operador && fila.registrado_por !== null
    return {
        certificacion: fila.certificacion,
        motivo: fila.motivo,
        motivo_texto: fila.motivo ? TEXTO_MOTIVO[fila.motivo] : null,
        decidio: operador ? 'operador' : 'caja',
        elegido_por: operador ? Number(fila.registrado_por) : null,
        elegido_por_nombre: operador ? fila.registrado_por_nombre : null,
        caja_id: fila.caja_id === null ? null : Number(fila.caja_id),
        decidida_en: fila.created_at,
    }
}
