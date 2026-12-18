import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado, Problema, ReglaNegocio, type ErrorCampo, type ProblemaJson } from '#shared/errores'
import { aTexto } from '#ledger/dinero'
import { fondoFijoDe } from '#ledger/custodia'
import { MOTIVOS_APERTURA, NOMBRES_MOTIVO_APERTURA, type MotivoApertura } from '#ledger/cajas'

/**
 * Lo que debe haber al abrir una caja (diseño «Abrir y cerrar caja», aprobado por el PM el 16 dic
 * 2026): `GET /cajas/:id/apertura` y las piezas que comparten `cajas.abrir` y `cajas.cerrar`
 * (el turno anterior, el turno abierto y los 409 que dicen quién abrió o cerró la caja y cuándo).
 *
 * `fondo_esperado` sigue la regla de B1 (`fondoParaAbrir`): lo que quedó al cerrar el último turno
 * (`fondo_siguiente`, o todo lo contado si se cerró sin entrega) o, en el primer turno, el fondo fijo
 * de la caja (el propio o el de cobros de la empresa).
 */

/**
 * Desde qué pantalla del panel se cerró un turno (lo manda el panel en `POST /cajas/:id/cerrar`,
 * `desde`): `cajas` (página Cajas), `cajas_y_efectivo` (Cajas y efectivo) o `barra_superior` (el
 * acceso a la caja del encabezado). null = no lo dijo (API, IA o un cierre de antes del 17 dic).
 */
export const DESDE_CIERRE = ['cajas', 'cajas_y_efectivo', 'barra_superior'] as const
export type DesdeCierre = (typeof DESDE_CIERRE)[number]

export interface TurnoAnterior {
    id: number
    cerrado_por: number | null
    cerrado_por_nombre: string | null
    /** roles de quien cerró, por nombre y separados por coma (los de hoy; null sin usuario o sin rol) */
    cerrado_por_rol: string | null
    cerrado_en: Date
    /** canal de la petición que cerró (`panel`, `api`, `ia`…; null en cierres de antes del 17 dic) */
    cerrado_canal: string | null
    /** pantalla del panel desde la que se cerró (null si no se dijo) */
    cerrado_desde: DesdeCierre | null
    /** lo que quedó en la caja para este turno */
    fondo_siguiente: string
    /**
     * Quien recibió (o debe recibir, si sigue «por recibir») la entrega del turno anterior; null sin
     * entrega. A esa persona le avisa notify si la apertura no cuadra (recomendación 5 del PM).
     */
    entrega_recibe_id: number | null
    entrega_recibe_nombre: string | null
}

export interface TurnoAbiertoResumen {
    id: number
    abierto_por: number | null
    abierto_por_nombre: string | null
    abierto_en: Date
    /** con cuánto se abrió (lo contado al abrir) */
    fondo_inicial: string
}

/** Roles de un usuario por nombre (`Supervisora, Cajero`), o null. */
function sqlRolesDe(columnaUsuario: string): string {
    return `(SELECT string_agg(DISTINCT r.nombre, ', ' ORDER BY r.nombre) FROM core.usuarios_roles ur
               JOIN core.roles r ON r.id = ur.role_id WHERE ur.usuario_id = ${columnaUsuario})`
}

export interface AperturaCaja {
    caja_id: number
    caja_nombre: string
    empresa_id: number
    activa: boolean
    /** lo que debe haber al abrir */
    fondo_esperado: string
    origen: 'turno_anterior' | 'fondo_fijo'
    /** el último turno cerrado (null en el primer turno) */
    turno_anterior: TurnoAnterior | null
    /** fondo fijo con el que abre la caja (el propio o el de cobros de la empresa) */
    fondo_fijo: string
    /** si la caja ya está abierta: quién y desde cuándo (null si no) */
    turno_abierto: TurnoAbiertoResumen | null
    /** motivos de una diferencia al abrir (van con nota obligatoria) */
    motivos: Array<{ codigo: MotivoApertura; nombre: string }>
}

/** Último turno cerrado de la caja, con quién lo cerró y a quién entregó. */
export async function turnoAnteriorDe(
    cliente: QueryClientContract,
    cajaId: number,
): Promise<TurnoAnterior | null> {
    const fila = (await cliente
        .from('ledger.cajas_turnos as t')
        .where('t.caja_id', cajaId)
        .whereNotNull('t.cerrado_en')
        .orderBy('t.id', 'desc')
        .select(
            't.id',
            't.cerrado_por',
            cliente.raw(
                '(SELECT u.nombre FROM core.usuarios u WHERE u.id = t.cerrado_por) AS cerrado_por_nombre',
            ),
            cliente.raw(`${sqlRolesDe('t.cerrado_por')} AS cerrado_por_rol`),
            't.cerrado_en',
            't.cerrado_canal',
            't.cerrado_desde',
            cliente.raw('coalesce(t.fondo_siguiente, t.contado, 0)::text AS fondo_siguiente'),
            cliente.raw(
                `(SELECT coalesce(r.recibido_por, e.recibe_id) FROM ledger.entregas e
                    LEFT JOIN ledger.entregas_recepciones r ON r.entrega_id = e.id
                   WHERE e.turno_id = t.id AND (r.id IS NULL OR r.resultado = 'recibida')
                   ORDER BY e.id DESC LIMIT 1) AS entrega_recibe_id`,
            ),
        )
        .first()) as {
        id: number | string
        cerrado_por: number | string | null
        cerrado_por_nombre: string | null
        cerrado_por_rol: string | null
        cerrado_en: Date
        cerrado_canal: string | null
        cerrado_desde: DesdeCierre | null
        fondo_siguiente: string
        entrega_recibe_id: number | string | null
    } | null
    if (!fila) return null
    const recibe = fila.entrega_recibe_id === null ? null : Number(fila.entrega_recibe_id)
    const nombre =
        recibe === null
            ? null
            : ((
                  (await cliente.from('core.usuarios').where('id', recibe).select('nombre').first()) as {
                      nombre: string
                  } | null
              )?.nombre ?? null)
    return {
        id: Number(fila.id),
        cerrado_por: fila.cerrado_por === null ? null : Number(fila.cerrado_por),
        cerrado_por_nombre: fila.cerrado_por_nombre,
        cerrado_por_rol: fila.cerrado_por === null ? null : fila.cerrado_por_rol,
        cerrado_en: fila.cerrado_en,
        cerrado_canal: fila.cerrado_canal,
        cerrado_desde: fila.cerrado_desde,
        fondo_siguiente: aTexto(fila.fondo_siguiente),
        entrega_recibe_id: recibe,
        entrega_recibe_nombre: nombre,
    }
}

/** Turno abierto de la caja con quién lo abrió y cuándo, o null. */
export async function turnoAbiertoResumen(
    cliente: QueryClientContract,
    cajaId: number,
): Promise<TurnoAbiertoResumen | null> {
    const fila = (await cliente
        .from('ledger.cajas_turnos as t')
        .where('t.caja_id', cajaId)
        .whereNull('t.cerrado_en')
        .select(
            't.id',
            't.abierto_por',
            cliente.raw(
                '(SELECT u.nombre FROM core.usuarios u WHERE u.id = t.abierto_por) AS abierto_por_nombre',
            ),
            't.abierto_en',
            cliente.raw('t.fondo_inicial::text AS fondo_inicial'),
        )
        .first()) as {
        id: number | string
        abierto_por: number | string | null
        abierto_por_nombre: string | null
        abierto_en: Date
        fondo_inicial: string
    } | null
    if (!fila) return null
    return {
        id: Number(fila.id),
        abierto_por: fila.abierto_por === null ? null : Number(fila.abierto_por),
        abierto_por_nombre: fila.abierto_por_nombre,
        abierto_en: fila.abierto_en,
        fondo_inicial: aTexto(fila.fondo_inicial),
    }
}

/** `GET /cajas/:id/apertura`. 404 si no existe; 422 `caja_chica_sin_turno` con una caja chica. */
export async function aperturaDeCaja(
    cajaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<AperturaCaja> {
    const caja = (await cliente
        .from('ledger.cajas')
        .where('id', cajaId)
        .select('id', 'nombre', 'empresa_id', 'activa', 'tipo', 'fondo_fijo')
        .first()) as {
        id: number | string
        nombre: string
        empresa_id: number | string
        activa: boolean
        tipo: string
        fondo_fijo: string | null
    } | null
    if (!caja) throw new NoEncontrado(`La caja ${cajaId} no existe`)
    if (caja.tipo === 'gastos') {
        throw new ReglaNegocio(
            `La caja ${cajaId} es una caja chica: no abre turnos (registra gastos, repón y cuenta)`,
            'caja_chica_sin_turno',
        )
    }
    const fondoFijo = await fondoFijoDe(cliente, {
        empresa_id: Number(caja.empresa_id),
        fondo_fijo: caja.fondo_fijo,
    })
    const anterior = await turnoAnteriorDe(cliente, cajaId)
    return {
        caja_id: Number(caja.id),
        caja_nombre: caja.nombre,
        empresa_id: Number(caja.empresa_id),
        activa: caja.activa,
        fondo_esperado: anterior ? anterior.fondo_siguiente : aTexto(fondoFijo),
        origen: anterior ? 'turno_anterior' : 'fondo_fijo',
        turno_anterior: anterior,
        fondo_fijo: aTexto(fondoFijo),
        turno_abierto: await turnoAbiertoResumen(cliente, cajaId),
        motivos: MOTIVOS_APERTURA.map((codigo) => ({ codigo, nombre: NOMBRES_MOTIVO_APERTURA[codigo] })),
    }
}

/*
|--------------------------------------------------------------------------
| Problemas con quién y cuándo (diseño 16 dic, ◆ 5)
|--------------------------------------------------------------------------
*/

function instanteIso(valor: Date | string | null): string | null {
    if (valor === null) return null
    return valor instanceof Date ? valor.toISOString() : new Date(valor).toISOString()
}

/**
 * 409 `turno_abierto` de `POST /cajas/:id/abrir`: la caja ya está abierta. Además de `detail`, trae
 * `turno_id`, `abierto_por`, `abierto_por_nombre`, `abierto_en` y `fondo_inicial` (con cuánto se
 * abrió; miembros de extensión del problem+json, RFC 9457 §3.2) y lo mismo en `errors[]`. No se
 * guardó nada.
 */
export class TurnoYaAbierto extends Problema {
    constructor(
        cajaId: number,
        readonly turno: TurnoAbiertoResumen,
    ) {
        const quien = turno.abierto_por_nombre ?? 'otra persona'
        super(
            409,
            'turno_abierto',
            'Turno abierto',
            `La caja ${cajaId} ya la abrió ${quien} (turno ${turno.id}); no se guardó nada`,
            [
                ...errorQuienCuando('abierto', turno.abierto_por_nombre, turno.abierto_en),
                { field: 'fondo_inicial', message: turno.fondo_inicial, rule: 'abierto' },
            ],
        )
    }

    override toJSON(): ProblemaJson {
        return {
            ...super.toJSON(),
            turno_id: this.turno.id,
            abierto_por: this.turno.abierto_por,
            abierto_por_nombre: this.turno.abierto_por_nombre,
            abierto_en: instanteIso(this.turno.abierto_en),
            fondo_inicial: this.turno.fondo_inicial,
        } as ProblemaJson
    }
}

/**
 * 409 `sin_turno_abierto` de `POST /cajas/:id/cerrar`: la caja no tiene turno abierto. Trae quién
 * cerró el último turno, con qué rol, cuándo y desde dónde (`turno_id`, `cerrado_por`,
 * `cerrado_por_nombre`, `cerrado_por_rol`, `cerrado_en`, `cerrado_canal`, `cerrado_desde`; null si la
 * caja nunca abrió) como miembros de extensión y en `errors[]`. No se guardó nada.
 */
export class CajaSinTurnoAbierto extends Problema {
    constructor(
        cajaId: number,
        readonly anterior: TurnoAnterior | null,
    ) {
        super(
            409,
            'sin_turno_abierto',
            'Sin turno abierto',
            anterior
                ? `La caja ${cajaId} ya la cerró ${anterior.cerrado_por_nombre ?? 'otra persona'} (turno ${anterior.id}); no se guardó nada`
                : `La caja ${cajaId} no tiene turno abierto`,
            anterior
                ? [
                      ...errorQuienCuando('cerrado', anterior.cerrado_por_nombre, anterior.cerrado_en),
                      ...(anterior.cerrado_por_rol
                          ? [{ field: 'cerrado_por_rol', message: anterior.cerrado_por_rol, rule: 'cerrado' }]
                          : []),
                      ...(anterior.cerrado_desde
                          ? [{ field: 'cerrado_desde', message: anterior.cerrado_desde, rule: 'cerrado' }]
                          : []),
                      ...(anterior.cerrado_canal
                          ? [{ field: 'cerrado_canal', message: anterior.cerrado_canal, rule: 'cerrado' }]
                          : []),
                  ]
                : undefined,
        )
    }

    override toJSON(): ProblemaJson {
        return {
            ...super.toJSON(),
            turno_id: this.anterior?.id ?? null,
            cerrado_por: this.anterior?.cerrado_por ?? null,
            cerrado_por_nombre: this.anterior?.cerrado_por_nombre ?? null,
            cerrado_por_rol: this.anterior?.cerrado_por_rol ?? null,
            cerrado_en: instanteIso(this.anterior?.cerrado_en ?? null),
            cerrado_canal: this.anterior?.cerrado_canal ?? null,
            cerrado_desde: this.anterior?.cerrado_desde ?? null,
        } as ProblemaJson
    }
}

function errorQuienCuando(que: 'abierto' | 'cerrado', nombre: string | null, en: Date): ErrorCampo[] {
    const cuando = instanteIso(en)
    return [
        { field: `${que}_por_nombre`, message: nombre ?? 'otra persona', rule: que },
        { field: `${que}_en`, message: cuando ?? '', rule: que },
    ]
}

/**
 * 422 `motivo_apertura_requerido`: lo contado al abrir no es lo que debía haber y falta el motivo o
 * la nota. Trae `esperado`, `contado` y `diferencia` como miembros de extensión.
 */
export class MotivoAperturaRequerido extends Problema {
    constructor(
        readonly esperado: string,
        readonly contado: string,
        readonly diferencia: string,
        errores: ErrorCampo[],
    ) {
        super(
            422,
            'motivo_apertura_requerido',
            'Falta el motivo de la diferencia',
            `Hay una diferencia de Q${diferencia} (debe haber Q${esperado}, contaste Q${contado}): explica por qué`,
            errores,
        )
    }

    override toJSON(): ProblemaJson {
        return {
            ...super.toJSON(),
            esperado: this.esperado,
            contado: this.contado,
            diferencia: this.diferencia,
        } as ProblemaJson
    }
}
