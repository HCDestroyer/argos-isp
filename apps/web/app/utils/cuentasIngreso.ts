import type { Problem, Schema } from '@argosisp/contracts'
import { codigoProblema } from './cobro'

/**
 * Textos y reglas de «Cuentas de ingreso» (Ajustes › Facturación y cobro; tablero `CuentasIngreso`,
 * aprobado por el PM el 16 dic 2026; contrato `contratos/cuentas-ingreso.md`). Solo presentación:
 * qué cuenta usa cada cosa lo decide la API (`GET /libro/cuentas-ingreso*`).
 */
type CuentaResumen = Schema<'CuentaIngresoResumen'>
type ResumenCuentas = Schema<'CuentasIngresoResumen'>
export type ClaveDefectoIngreso = ResumenCuentas['defectos'][number]['clave']
export type ComponenteIngreso = Schema<'PlanCuentasIngreso'>['componentes'][number]['componente']
export type TipoServicioIngreso = Schema<'PlanCuentasIngreso'>['tipo_servicio']
export type AmbitoIngreso = 'defecto' | 'plan' | 'concepto' | 'adicional'

/** Pestañas de la pantalla (`?pestana=`). */
export type PestanaCuentasIngreso = 'siempre' | 'planes' | 'conceptos' | 'adicionales'
export const PESTANAS_CUENTAS_INGRESO: readonly PestanaCuentasIngreso[] = ['siempre', 'planes', 'conceptos', 'adicionales']

/** «Todos · Con cuenta propia · La de siempre» (`?propia=`). */
export type FiltroPropia = 'todos' | 'propia' | 'siempre'

/** `propia` de la API: true = solo con cuenta propia; false = solo los que siguen la de siempre. */
export function propiaDeFiltro(filtro: FiltroPropia): boolean | undefined {
    return filtro === 'todos' ? undefined : filtro === 'propia'
}

/** Cada «la de siempre» con su nombre, de qué se trata y cómo se cuentan los que la siguen. */
export const DEFECTOS_INGRESO: Record<ClaveDefectoIngreso, { titulo: string, detalle: string, icono: string, unidad: [string, string] }> = {
    internet: { titulo: 'Mensualidad de internet', detalle: 'Planes de internet y la parte de internet de los combos', icono: 'i-lucide-wifi', unidad: ['plan', 'planes'] },
    cable: { titulo: 'Mensualidad de cable', detalle: 'Planes de cable y su parte en los combos', icono: 'i-lucide-tv', unidad: ['plan', 'planes'] },
    iptv: { titulo: 'Mensualidad de IPTV', detalle: 'Planes de IPTV y su parte en los combos', icono: 'i-lucide-tv', unidad: ['plan', 'planes'] },
    adicional: { titulo: 'Servicios adicionales', detalle: 'IP pública, streaming, seguro de equipo… cobrados aparte', icono: 'i-lucide-gift', unidad: ['adicional', 'adicionales'] },
    concepto: { titulo: 'Conceptos de cargo', detalle: 'Instalación, visita técnica, equipo… en cargos únicos', icono: 'i-lucide-file-text', unidad: ['concepto', 'conceptos'] },
}

/** La de fábrica de cada tipo (contrato §1): lo que queda al «Volver a la de fábrica». */
export const CODIGO_DE_FABRICA: Record<ClaveDefectoIngreso, string> = {
    internet: '4.1.01',
    cable: '4.1.01',
    iptv: '4.1.01',
    adicional: '4.1.03',
    concepto: '4.1.03',
}

/** «Lo siguen 5 planes», «Lo sigue 1 adicional». */
export function textoSiguen(clave: ClaveDefectoIngreso, siguen: number): string {
    const [uno, varios] = DEFECTOS_INGRESO[clave].unidad
    return siguen === 1 ? `Lo sigue 1 ${uno}` : `Lo siguen ${siguen.toLocaleString('es-GT')} ${varios}`
}

/** Las fijas del sistema (`fijas[].clave` de la API) con su nombre en la pantalla y su icono. */
const FIJAS_INGRESO: Record<string, { titulo: string, icono: string }> = {
    mora: { titulo: 'Recargo por mora', icono: 'i-lucide-clock' },
    promocion_velocidad: { titulo: 'Promoción de velocidad cobrada', icono: 'i-lucide-gauge' },
    cargo_no_facturable: { titulo: 'Cargo que no se factura (caja sin factura)', icono: 'i-lucide-lock' },
    descuentos: { titulo: 'Descuentos y bonificaciones', icono: 'i-lucide-percent' },
    sobrantes_caja: { titulo: 'Sobrantes de caja', icono: 'i-lucide-wallet' },
    lealtad_diferidos: { titulo: 'Lealtad: ingresos diferidos', icono: 'i-lucide-award' },
    lealtad_puntos: { titulo: 'Lealtad: puntos canjeados o vencidos', icono: 'i-lucide-award' },
}

export function fijaIngreso(clave: string, motivo: string): { titulo: string, icono: string } {
    return FIJAS_INGRESO[clave] ?? { titulo: motivo, icono: 'i-lucide-lock' }
}

export const NOMBRE_COMPONENTE: Record<ComponenteIngreso, string> = {
    internet: 'Internet',
    cable: 'Cable',
    iptv: 'IPTV',
}

export const ICONO_COMPONENTE: Record<ComponenteIngreso, string> = {
    internet: 'i-lucide-wifi',
    cable: 'i-lucide-tv',
    iptv: 'i-lucide-tv',
}

/** Etiqueta del tipo de plan: «Internet», «Cable», «Internet + IPTV». */
export function tipoPlanIngreso(tipo: TipoServicioIngreso, componentes: readonly ComponenteIngreso[]): { etiqueta: string, icono: string } {
    if (tipo === 'mixto' || componentes.length > 1) {
        return { etiqueta: componentes.map(c => NOMBRE_COMPONENTE[c]).join(' + '), icono: 'i-lucide-layers' }
    }
    const unico = componentes[0] ?? tipo
    return { etiqueta: NOMBRE_COMPONENTE[unico], icono: ICONO_COMPONENTE[unico] }
}

/** «4.1.01 Ingresos por servicios de internet». */
export function textoCuenta(cuenta: Pick<CuentaResumen, 'codigo' | 'nombre'> | null | undefined): string {
    return cuenta ? `${cuenta.codigo} ${cuenta.nombre}`.trim() : ''
}

/** «Ana Contreras · 12 dic» de quien la cambió por última vez (vacío si nadie). */
export function textoQuienCambio(actualizadoPor: { nombre: string } | null, actualizadoEn: string | null, formatear: (fecha: string) => string): string {
    if (!actualizadoPor) {
        return ''
    }
    return actualizadoEn ? `${actualizadoPor.nombre} · ${formatear(actualizadoEn)}` : actualizadoPor.nombre
}

/**
 * Texto de un 422 al guardar la cuenta (contrato §2): «No se guardó. La cuenta 4.1.08 está
 * inactiva…». `codigo` es el código de la cuenta elegida, si se conoce.
 */
export function mensajeErrorCuenta(problema: Problem, codigo: string | null): string {
    const cuenta = codigo ? `La cuenta ${codigo}` : 'La cuenta elegida'
    switch (codigoProblema(problema) ?? '') {
        case 'cuenta_inactiva':
            return `${cuenta} está inactiva. Elige otra o vuelve a activarla en el plan de cuentas.`
        case 'cuenta_no_permitida':
            return `${cuenta} no se puede usar: solo las de 4.1 que no son del sistema.`
        case 'cuenta_de_otra_empresa':
            return `${cuenta} es de otra empresa. Elige una común o de esta empresa.`
        case 'componente_inexistente':
            return 'El plan ya no trae ese servicio. Vuelve a cargar la lista.'
        case 'concepto_no_facturable':
            return 'Ese concepto no se factura: va a la cuenta interna 4.3.01.'
        case 'referencia_de_otra_empresa':
            return 'Ese registro es de otra empresa.'
        default:
            return problema.detail ?? problema.title
    }
}

/** ¿Es el 409 de versión (otra persona lo cambió) y no el de la `Idempotency-Key`? */
export function esConflictoVersion(problema: Problem): boolean {
    return problema.status === 409 && !(codigoProblema(problema) ?? '').startsWith('idempotencia')
}

/** El error de la cuenta va en el campo (422 en `cuenta_id`); los demás, arriba de la ventana. */
export function errorEnCampoCuenta(problema: Problem): boolean {
    return problema.status === 422 && ['cuenta_inactiva', 'cuenta_no_permitida', 'cuenta_de_otra_empresa'].includes(codigoProblema(problema) ?? '')
}

/** Grupo de 4.1 donde se crean las subcuentas de ingreso. */
export const GRUPO_SUBCUENTAS_INGRESO = '4.1'
