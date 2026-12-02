import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { aTexto, dec } from '#ledger/dinero'
import { hoyGuatemala } from '#ledger/fechas'
import { diferimientoDeFactura } from '#ledger/diferidos'
import { plazosSat } from '#billing/plazos_sat'
import type { FacturaFila } from '#billing/facturas'
import type { Permiso } from '#core/permisos'

/**
 * Qué se puede hacer con una factura y por qué (tablero `PlanFacturaAcciones`, aprobado por el PM el
 * 30 nov 2026; pedido 1 a la API). El panel pinta la barra, «Más» y la tarjeta «Qué se puede hacer y
 * por qué» con esto y no copia las reglas del backend.
 *
 * - Cada acción trae `permitida` y, si no, `motivo` (`codigo` estable + `texto` para la persona); si
 *   sí, `detalle` opcional («tiene saldo de Q 575.00», «hasta el 31 ene 2027»).
 * - Lo que el rol no permite **no aparece** (decisión del PM): una acción sale solo si el usuario tiene
 *   su permiso (`permiso`; anular una certificada dentro del plazo exige además `fel.anular`, y fuera del
 *   plazo `facturas.nota_credito`).
 * - Las reglas son las de las acciones (`facturas.anular`, `facturas.nota_credito`,
 *   `facturas.sustituir`, `fel.certificar`…): si la acción la rechazara, aquí sale `permitida: false`
 *   con el mismo motivo.
 */

export const ACCIONES_FACTURA = [
    'cobrar',
    'imprimir',
    'enviar',
    'reintentar_sat',
    'certificar',
    'nota_credito',
    'sustituir',
    'anular',
    'descargar_xml',
    'historial',
] as const
export type AccionFactura = (typeof ACCIONES_FACTURA)[number]

export const GRUPOS_ACCION = ['principal', 'corregir', 'documento', 'cuidado'] as const

export interface AccionPermitida {
    accion: AccionFactura
    grupo: (typeof GRUPOS_ACCION)[number]
    permiso: Permiso
    permitida: boolean
    motivo: { codigo: string; texto: string } | null
    detalle: string | null
}

const GRUPO: Record<AccionFactura, AccionPermitida['grupo']> = {
    cobrar: 'principal',
    imprimir: 'principal',
    enviar: 'principal',
    reintentar_sat: 'principal',
    certificar: 'principal',
    nota_credito: 'corregir',
    sustituir: 'corregir',
    anular: 'cuidado',
    descargar_xml: 'documento',
    historial: 'documento',
}

const PERMISO: Record<AccionFactura, Permiso> = {
    cobrar: 'pagos.registrar',
    imprimir: 'facturas.ver',
    enviar: 'facturas.enviar',
    reintentar_sat: 'fel.certificar',
    certificar: 'fel.certificar',
    nota_credito: 'facturas.nota_credito',
    sustituir: 'facturas.sustituir',
    anular: 'facturas.anular',
    descargar_xml: 'fel.ver',
    historial: 'facturas.ver',
}

const PENDIENTES = ['emitida', 'parcial', 'vencida']
const DTE_EN_CURSO = ['pendiente', 'enviando', 'error_temporal', 'contingencia']

type FilaAcciones = Pick<
    FacturaFila,
    | 'id'
    | 'empresa_id'
    | 'tipo'
    | 'estado'
    | 'total'
    | 'pagado'
    | 'acreditado'
    | 'emitida_en'
    | 'fel_estado'
    | 'fel_accion'
    | 'fel_modo'
    | 'no_fiscal'
    | 'recibo_numero'
    | 'sustituida_por'
>

/** Documento que sale al imprimir o enviar la factura (`GET /facturas/:id/pdf`). */
export type DocumentoFactura = 'factura_sat' | 'aviso_cobro' | 'recibo' | 'factura'

export function documentoDeFactura(
    f: Pick<FilaAcciones, 'fel_estado' | 'no_fiscal' | 'recibo_numero' | 'fel_modo'>,
): DocumentoFactura {
    if (
        f.fel_estado === 'certificado' ||
        f.fel_estado === 'anulacion_pendiente' ||
        f.fel_estado === 'anulado'
    ) {
        return 'factura_sat'
    }
    if (f.no_fiscal && f.recibo_numero) return 'recibo'
    if (f.fel_modo === 'desactivada' || f.no_fiscal) return 'factura'
    return 'aviso_cobro'
}

function fechaCorta(iso: string): string {
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    const [a, m, d] = iso.split('-')
    return `${Number(d)} ${meses[Number(m) - 1]} ${a}`
}

export interface AccionesDeFactura {
    acciones: AccionPermitida[]
    /** último día para anular el DTE en la SAT (null sin DTE certificado) */
    anulable_hasta: string | null
    /** último día de la ventana de notas de crédito (null sin DTE certificado) */
    nota_hasta: string | null
    /** documento que sale al imprimir o enviar */
    documento: DocumentoFactura
}

export async function accionesDeFactura(
    cliente: QueryClientContract,
    f: FilaAcciones,
    permisos: ReadonlySet<string>,
): Promise<AccionesDeFactura> {
    const plazos = await plazosSat(cliente, f)
    const hoy = hoyGuatemala()
    const saldo = dec(f.total).minus(dec(f.pagado))
    const cobrado = dec(f.pagado).minus(dec(f.acreditado ?? '0'))
    const anulada = f.estado === 'anulada'
    const castigada = f.estado === 'castigada'
    const enAnulacion = f.fel_estado === 'anulacion_pendiente'
    const rechazada = f.fel_estado === 'rechazado' && !anulada
    const certificada = f.fel_estado === 'certificado'
    const enCurso = f.fel_estado !== null && DTE_EN_CURSO.includes(f.fel_estado)
    const documento = documentoDeFactura(f)
    const diferida = await diferimientoDeFactura(cliente, f.id)
    const conNotas = dec(f.acreditado ?? '0').gt(0)
    const moras = (await cliente
        .from('billing.facturas')
        .where('factura_origen_id', f.id)
        .whereNotIn('estado', ['anulada'])
        .select('id')) as Array<{ id: number }>
    const ndebCertificada = moras.length
        ? await cliente
              .from('fiscal.dte')
              .where('documento_tipo', 'nota_debito')
              .whereIn(
                  'documento_id',
                  moras.map((m) => m.id),
              )
              .whereIn('estado', ['certificado', 'anulacion_pendiente'])
              .first()
        : null

    const no = (codigo: string, texto: string) => ({
        permitida: false,
        motivo: { codigo, texto },
        detalle: null,
    })
    const si = (detalle: string | null = null) => ({ permitida: true, motivo: null, detalle })
    const comunes = (): ReturnType<typeof no> | null => {
        if (anulada) return no('factura_anulada', 'Ya está anulada')
        if (castigada) return no('factura_castigada', 'Pasó a incobrable (castigada)')
        if (enAnulacion) {
            return no('anulacion_en_proceso', 'Se pidió anularla en la SAT; falta la confirmación')
        }
        return null
    }

    const reglas: Record<AccionFactura, () => ReturnType<typeof si> | ReturnType<typeof no>> = {
        cobrar: () => {
            const c = comunes()
            if (c) return c
            if (f.estado === 'por_certificar') {
                return no('por_certificar', 'Se está certificando; se cobra después')
            }
            if (f.estado === 'acreditada') return no('acreditada', 'Una nota de crédito la cubrió')
            if (!PENDIENTES.includes(f.estado) || saldo.lte(0)) return no('pagada', 'Ya está pagada')
            return si(`Tiene saldo de Q ${aTexto(saldo)}`)
        },
        imprimir: () =>
            si(
                anulada
                    ? 'Con el sello «Anulada»'
                    : documento === 'factura_sat'
                      ? 'PDF de la SAT'
                      : documento === 'recibo'
                        ? `Recibo de pago #${f.recibo_numero}`
                        : documento === 'aviso_cobro'
                          ? 'Aviso de cobro (aún no hay PDF de la SAT)'
                          : null,
            ),
        enviar: () => {
            const c = comunes()
            if (c) return c
            if (rechazada) return no('rechazada_sat', 'Hasta que se certifique')
            if (enCurso || f.estado === 'por_certificar') return no('certificando', 'Se está certificando')
            return si(
                documento === 'factura_sat'
                    ? 'La factura certificada (PDF de la SAT)'
                    : documento === 'recibo'
                      ? `El Recibo de pago #${f.recibo_numero}`
                      : documento === 'aviso_cobro'
                        ? 'El aviso de cobro'
                        : 'La factura',
            )
        },
        reintentar_sat: () => {
            if (anulada) return no('factura_anulada', 'Ya está anulada')
            if (rechazada) return si('Sale otra vez con el NIT de la ficha')
            if (f.no_fiscal) return no('no_fiscal', 'No va a la SAT')
            if (certificada || enAnulacion || f.fel_estado === 'anulado') {
                return no('ya_certificada', 'Ya está certificada')
            }
            if (f.fel_modo === 'desactivada') {
                return no('fel_desactivada', 'La empresa no usa factura electrónica')
            }
            return no('no_rechazada', 'La SAT no la ha rechazado')
        },
        certificar: () => {
            if (anulada) return no('factura_anulada', 'Ya está anulada')
            if (f.fel_accion === 'certificar_opcional') return si('Factura electrónica opcional')
            if (f.no_fiscal) return no('no_fiscal', 'No va a la SAT')
            if (f.fel_modo === 'desactivada') {
                return no('fel_desactivada', 'La empresa no usa factura electrónica')
            }
            if (certificada || enAnulacion) return no('ya_certificada', 'Ya está certificada')
            if (rechazada) return no('rechazada_sat', 'La SAT la rechazó: corrige y reintenta')
            if (f.fel_accion === 'al_cobrar') return no('al_cobrar', 'Se certifica al cobrarla')
            return no('certificando', 'Se está certificando')
        },
        nota_credito: () => {
            const c = comunes()
            if (c) return c
            if (diferida) return no('factura_diferida', 'Su ingreso está diferido')
            if (f.no_fiscal) return no('no_fiscal', 'No hay factura en la SAT')
            if (rechazada) return no('rechazada_sat', 'No hay factura certificada: corrige y reintenta')
            if (enCurso || f.estado === 'por_certificar') return no('certificando', 'Se está certificando')
            if (!PENDIENTES.includes(f.estado) || saldo.lte(0)) {
                return no('sin_saldo', 'No le queda saldo: anula y deja el dinero a favor')
            }
            if (certificada && plazos.nota_hasta && hoy > plazos.nota_hasta) {
                return no('fuera_de_ventana', `Pasó la ventana de notas (${fechaCorta(plazos.nota_hasta)})`)
            }
            return si(
                plazos.nota_hasta
                    ? `Hasta el ${fechaCorta(plazos.nota_hasta)}`
                    : 'Rebaja parte o todo el saldo',
            )
        },
        sustituir: () => {
            const c = comunes()
            if (c) return c
            if (f.tipo !== 'servicio') return no('es_mora', 'Un recargo se anula con su factura')
            if (f.sustituida_por) return no('ya_sustituida', `Ya la sustituyó la factura ${f.sustituida_por}`)
            if (cobrado.gt(0)) return no('tiene_pagos', 'Tiene un pago: usa «Anular factura»')
            if (enCurso || f.estado === 'por_certificar') return no('certificando', 'Se está certificando')
            if (certificada && plazos.nota_hasta && hoy > plazos.nota_hasta) {
                return no('fuera_de_ventana', `Pasó la ventana de notas (${fechaCorta(plazos.nota_hasta)})`)
            }
            return si('Cuando solo está mal el NIT o el nombre')
        },
        anular: () => {
            const c = comunes()
            if (c) return c
            if (diferida) return no('factura_diferida', 'Su ingreso está diferido')
            if (conNotas) {
                return no(
                    'factura_con_notas_credito',
                    'Tiene notas de crédito: acredita el resto con otra nota',
                )
            }
            if (ndebCertificada) {
                return no(
                    'factura_con_ndeb',
                    'Tiene recargos certificados como nota de débito: anúlalos primero',
                )
            }
            if (f.fel_estado === 'enviando') return no('certificando', 'Se está certificando')
            if (certificada && plazos.anulable_hasta && hoy > plazos.anulable_hasta) {
                if (!plazos.nota_hasta || hoy > plazos.nota_hasta) {
                    return no('fuera_de_ventana', 'Ya no se puede anular ni acreditar: pásalo a contabilidad')
                }
                return si(
                    `Con nota de crédito: el plazo de la SAT venció el ${fechaCorta(plazos.anulable_hasta)}`,
                )
            }
            if (certificada && plazos.anulable_hasta) {
                return si(`En la SAT hasta el ${fechaCorta(plazos.anulable_hasta)}`)
            }
            if (cobrado.gt(0)) return si('Decide en el mismo paso qué pasa con el pago')
            return si(f.fel_estado === 'rechazado' || !f.fel_estado ? 'Sin plazo: no está en la SAT' : null)
        },
        descargar_xml: () =>
            certificada || enAnulacion || f.fel_estado === 'anulado'
                ? si(null)
                : no('sin_xml', 'Aún no hay XML de la SAT'),
        historial: () => si(null),
    }

    const permisoExtraAnular = (): Permiso | null => {
        if (!certificada || !plazos.anulable_hasta) return null
        return hoy > plazos.anulable_hasta ? 'facturas.nota_credito' : 'fel.anular'
    }
    const acciones: AccionPermitida[] = []
    for (const accion of ACCIONES_FACTURA) {
        const permiso = PERMISO[accion]
        if (!permisos.has(permiso)) continue
        if (accion === 'anular') {
            const extra = permisoExtraAnular()
            if (extra && !permisos.has(extra)) continue
        }
        acciones.push({ accion, grupo: GRUPO[accion], permiso, ...reglas[accion]() })
    }
    return { acciones, anulable_hasta: plazos.anulable_hasta, nota_hasta: plazos.nota_hasta, documento }
}
