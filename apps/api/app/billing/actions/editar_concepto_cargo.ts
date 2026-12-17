import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, ConflictoVersion, NoEncontrado, Prohibido } from '#shared/errores'
import { usuarioDelActor } from '#shared/contexto'
import { cuentaDefecto } from '#billing/cuentas_ingreso'
import {
    ConceptoDeSistema,
    exigirCuentaIngreso,
    verConceptoCargo,
    type ConceptoCargoVista,
    type TipoConceptoCargo,
} from '#billing/cargos_unicos'

/**
 * `conceptos_cargo.editar` (`PUT /conceptos-cargo/:id`, con `version`, permiso
 * `facturas.configurar_conceptos`): cambia nombre, tipo, cuenta, IVA o `activo` (uno inactivo no se
 * usa en cargos nuevos; nunca se borra). Solo afecta a los cargos que se emitan después: cada línea
 * guarda su cuenta y su IVA al emitirse. Cada campo queda en `audit.cambios`.
 *
 * `codigo_sistema` es de solo lectura (contrato Iris 0.14.3): un valor distinto del actual (ponerlo,
 * cambiarlo o quitarlo) responde `422 concepto_de_sistema`, igual que desactivar un concepto de sistema
 * (Iris cobra la instalación con él y `cobro_equipo` lo exige activo). Nombre, tipo, cuenta e IVA sí
 * se editan. No hay borrado (y un trigger impide borrar o recodificar la fila).
 */

export interface EntradaEditarConceptoCargo {
    id: number
    version: number
    nombre?: string
    tipo?: TipoConceptoCargo
    /** null = la de siempre de los conceptos (cuentas de ingreso); ausente = sin cambio */
    cuenta_codigo?: string | null
    /**
     * La ruta lo fija con `libro.asignar_cuentas`: sin él, cambiar la cuenta responde 403. Ausente
     * (llamadas internas) no se exige.
     */
    puede_asignar_cuenta?: boolean
    gravable?: boolean
    facturable?: boolean
    activo?: boolean
    /** Solo lectura: distinto del actual → `422 concepto_de_sistema`. */
    codigo_sistema?: string | null
}

type FilaConcepto = Pick<
    ConceptoCargoVista,
    'id' | 'nombre' | 'tipo' | 'gravable' | 'facturable' | 'activo' | 'codigo_sistema' | 'version'
> & { empresa_id: number; cuenta_codigo: string | null }

export default class EditarConceptoCargo extends DomainAction<
    EntradaEditarConceptoCargo,
    ConceptoCargoVista
> {
    readonly nombre = 'conceptos_cargo.editar'

    protected async handle(input: EntradaEditarConceptoCargo, t: Transaccion): Promise<ConceptoCargoVista> {
        t.fijarEntidad('concepto_cargo', input.id)
        const previo = (await t.trx
            .from('billing.conceptos_cargo')
            .where('id', input.id)
            .forUpdate()
            .select(
                'id',
                'empresa_id',
                'nombre',
                'tipo',
                'cuenta_codigo',
                'gravable',
                'facturable',
                'activo',
                'codigo_sistema',
                'version',
            )
            .first()) as FilaConcepto | null
        if (!previo) throw new NoEncontrado(`El concepto de cargo ${input.id} no existe`)
        const empresaId = Number(previo.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        if (previo.version !== input.version) throw new ConflictoVersion('El concepto de cargo', input.id)

        if (input.codigo_sistema !== undefined && input.codigo_sistema !== previo.codigo_sistema) {
            throw new ConceptoDeSistema(
                previo.codigo_sistema
                    ? `El concepto ${previo.id} es el de sistema «${previo.codigo_sistema}»: su código no se cambia ni se quita`
                    : 'codigo_sistema lo fija el sistema: no se asigna a otro concepto',
                'codigo_sistema',
            )
        }
        if (previo.codigo_sistema && input.activo === false) {
            throw new ConceptoDeSistema(
                `El concepto ${previo.id} es el de sistema «${previo.codigo_sistema}»: no se desactiva`,
                'activo',
            )
        }
        const cuenta = await cuentaPedida(t, input.cuenta_codigo, previo.cuenta_codigo, empresaId)
        const despues = {
            nombre: input.nombre?.trim() ?? previo.nombre,
            tipo: input.tipo ?? previo.tipo,
            cuenta_codigo: cuenta,
            gravable: input.gravable ?? previo.gravable,
            facturable: input.facturable ?? previo.facturable,
            activo: input.activo ?? previo.activo,
        }
        const cambiaCuenta = despues.cuenta_codigo !== previo.cuenta_codigo
        if (cambiaCuenta) {
            if (input.puede_asignar_cuenta === false) {
                throw new Prohibido(
                    'Cambiar la cuenta de ingreso del concepto requiere el permiso libro.asignar_cuentas',
                )
            }
            if (despues.cuenta_codigo !== null) {
                await exigirCuentaIngreso(t.trx, despues.cuenta_codigo, empresaId)
            }
        }
        const repetido = await t.trx
            .from('billing.conceptos_cargo')
            .where('empresa_id', empresaId)
            .where('nombre', despues.nombre)
            .whereNot('id', previo.id)
            .select('id')
            .first()
        if (repetido) {
            throw new Conflicto(
                `El concepto «${despues.nombre}» ya existe (${repetido.id})`,
                'concepto_cargo_duplicado',
                'Concepto duplicado',
            )
        }
        await t.trx
            .from('billing.conceptos_cargo')
            .where('id', previo.id)
            .update({
                ...despues,
                ...(cambiaCuenta
                    ? {
                          cuenta_actualizada_por: usuarioDelActor(t.ctx.actor),
                          cuenta_actualizada_en: new Date(),
                      }
                    : {}),
                version: t.trx.knexRawQuery('version + 1'),
                updated_at: t.trx.knexRawQuery('now()'),
            } as Record<string, unknown>)
        await t.registrarCambios(
            { tipo: 'concepto_cargo', id: previo.id },
            {
                nombre: previo.nombre,
                tipo: previo.tipo,
                cuenta_codigo: previo.cuenta_codigo,
                gravable: previo.gravable,
                facturable: previo.facturable,
                activo: previo.activo,
            },
            despues,
        )
        if (cambiaCuenta) {
            await t.emit('libro.cuentas_ingreso_cambiadas', {
                empresa_id: empresaId,
                ambito: 'concepto',
                clave: null,
                referencias: [
                    { id: previo.id, componente: null, de: previo.cuenta_codigo, a: despues.cuenta_codigo },
                ],
                componente: null,
                de: null,
                a: despues.cuenta_codigo,
            })
        }
        return verConceptoCargo(previo.id, t.trx)
    }
}

/**
 * La cuenta que queda en el concepto: ausente = la que tenía; null = la de siempre. Un concepto que
 * sigue la de siempre y recibe el mismo código que ella (el formulario devuelve lo que leyó) sigue en
 * la de siempre: no se vuelve propia ni pide el permiso.
 */
export async function cuentaPedida(
    t: Transaccion,
    pedida: string | null | undefined,
    actual: string | null,
    empresaId: number,
): Promise<string | null> {
    if (pedida === undefined) return actual
    if (pedida === null) return null
    if (actual === null && pedida === (await cuentaDefecto(t.trx, empresaId, 'concepto'))) return null
    return pedida
}
