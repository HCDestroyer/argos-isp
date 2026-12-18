import type { Problem } from '@argosisp/contracts'

/**
 * Isla dinámica (diseño aprobado por el PM el 3 dic 2026, tableros `IslaDinamica*`): una cápsula
 * oscura abajo y al centro del contenido que aparece **solo cuando hay algo pendiente** y desaparece
 * cuando no. Cualquier pantalla registra aquí lo que tiene pendiente y `IslaDinamica` (en el layout)
 * lo pinta:
 *
 * 1. Cambios sin guardar («N cambios sin guardar · Descartar · Guardar»), luego «Guardando…»,
 *    «Guardado» (con «Deshacer» 4 s donde se puede deshacer; si no, 2 s) o el error de la API con
 *    «Reintentar» (los cambios se conservan). Salir con cambios sacude la isla y no sale
 *    (`useCambiosIsla`).
 * 2. Selección en una lista con casillas («N seleccionados», resumen, acciones y quitar).
 * 3. Cobro («N facturas · Q total» y «Cobrar Q …» en verde).
 * 4. Proceso largo («Generando…» con su barra), que vive aquí y sigue al cambiar de pantalla.
 *
 * Si hay dos cosas a la vez manda la que pide acción (cambios, luego selección, luego cobro) y el
 * proceso queda como un punto con su avance dentro de la isla.
 *
 * El panel es una SPA (`ssr: false`): el estado es de este módulo, uno por pestaña del navegador.
 */

export type ColorAccionIsla = 'primario' | 'neutro' | 'peligro' | 'exito'

export interface AccionIsla {
    etiqueta: string
    icono?: string
    color?: ColorAccionIsla
    /** Enlace (navega) o acción. */
    to?: string
    alElegir?: () => void
    prueba?: string
}

/**
 * Lo que devuelve guardar: `ok` con `deshacer` opcional (solo donde existe), o el mensaje del error
 * (`null`: no hubo error que mostrar, por ejemplo se canceló la confirmación; la isla vuelve a
 * «N cambios sin guardar»).
 */
export type ResultadoGuardarIsla = { ok: true, deshacer?: () => Promise<Resultado<unknown>>, texto?: string } | { ok: false, mensaje: string | null }

export type FaseCambios = 'editando' | 'guardando' | 'error'

/** Control de los cambios de un formulario: lo crea `useCambiosIsla`. */
export interface ControlCambios {
    readonly id: symbol
    cantidad: number
    fase: FaseCambios
    mensaje: string | null
    /** Sube en cada intento de salir con cambios: la isla se sacude. */
    sacudidas: number
    avisoSalir: boolean
    guardar: () => Promise<void>
    descartar: () => void
    cerrarError: () => void
}

export interface SeleccionIsla {
    /** «5 seleccionados». */
    texto: string
    /** «12 facturas · Q 3,400.00 vencidos». */
    resumen?: string
    acciones: AccionIsla[]
    quitar: () => void
}

export interface CobroIsla {
    /** «2 facturas». */
    texto: string
    /** «Q 450.00». */
    total: string
    accion: AccionIsla
}

export interface AvisoIsla {
    tipo: 'guardado' | 'error'
    texto: string
    deshacer?: () => Promise<void>
    /** Un paso siguiente junto al aviso («Ver anulados», «Volver a cargar»). */
    accion?: AccionIsla
    hasta: number
}

export interface ProcesoIsla {
    texto: string
    /** Con avance conocido: hechos de total; sin él, barra indeterminada. */
    hechos: number | null
    total: number | null
    estado: 'corriendo' | 'listo' | 'error'
    /** Al terminar: «Listo · 412 facturas emitidas». */
    resultado: string | null
    ver: { etiqueta: string, to: string } | null
    reintentar: (() => void) | null
    /** Texto del botón de reintento («Reintentar TV»); sin él, «Reintentar». */
    etiquetaReintentar?: string
    /** Unidad del avance: «37 de 120 clientes». */
    unidad?: string
    /** «Ver» mientras corre (el detalle del proceso, por ejemplo el movimiento de una antena). */
    verEnCurso?: { etiqueta: string, to: string } | null
}

interface EstadoIsla {
    cambios: ControlCambios | null
    selecciones: { id: symbol, datos: SeleccionIsla }[]
    cobros: { id: symbol, datos: CobroIsla }[]
    aviso: AvisoIsla | null
    proceso: ProcesoIsla | null
}

const estado = reactive<EstadoIsla>({
    cambios: null,
    selecciones: [],
    cobros: [],
    aviso: null,
    proceso: null,
})

let temporizadorAviso: ReturnType<typeof setTimeout> | null = null
let temporizadorProceso: ReturnType<typeof setTimeout> | null = null
/** Sube con cada proceso nuevo: un seguimiento viejo deja de leer cuando ya no es el actual. */
let generacionProceso = 0

/** «Guardado» (con «Deshacer» 4 s) o un error corto; luego se va. */
function avisar(aviso: Omit<AvisoIsla, 'hasta'>, ms: number): void {
    if (temporizadorAviso) {
        clearTimeout(temporizadorAviso)
    }
    estado.aviso = { ...aviso, hasta: Date.now() + ms }
    temporizadorAviso = setTimeout(() => {
        estado.aviso = null
    }, ms)
}

/** Texto de un problema RFC 9457 para la isla: el 409 de versión dice que otro usuario lo cambió. */
export function mensajeIsla(problema: Problem): string {
    if (problema.status === 409 && /versi[oó]n/i.test(`${problema.title} ${problema.detail ?? ''} ${problema.type}`)) {
        return 'No se guardó: otro usuario lo cambió'
    }
    if (problema.status === 422) {
        return 'No se guardó: revisa los campos marcados'
    }
    return `No se guardó: ${problema.detail ?? problema.title}`
}

/** «1 cambio sin guardar», «3 cambios sin guardar». */
export function textoCambios(cantidad: number): string {
    return cantidad === 1 ? '1 cambio sin guardar' : `${cantidad} cambios sin guardar`
}

/** Cuántos campos de primer nivel de `actual` difieren de `base` (comparados como JSON). */
export function contarCambios(actual: object, base: object | null | undefined): number {
    if (!base) {
        return 0
    }
    const a = actual as Record<string, unknown>
    const b = base as Record<string, unknown>
    const claves = new Set([...Object.keys(a), ...Object.keys(b)])
    let cantidad = 0
    for (const clave of claves) {
        if (JSON.stringify(a[clave] ?? null) !== JSON.stringify(b[clave] ?? null)) {
            cantidad++
        }
    }
    return cantidad
}

export interface OpcionesCambiosIsla {
    /** Cuántos cambios hay (0: la isla de cambios no aparece). */
    cantidad: () => number
    guardar: () => Promise<ResultadoGuardarIsla>
    descartar: () => void
    /** Lo que se edita (se vigila a fondo): al tocar algo después de un error, la isla vuelve a «Guardar». */
    vigilar?: () => unknown
    /**
     * `true` dentro de una ventana o panel lateral: la isla la pinta el propio formulario
     * (`<IslaDinamica :control>`), porque la del layout queda detrás del panel. No vigila la salida.
     */
    local?: boolean
}

/**
 * Registra los cambios sin guardar de un formulario. Devuelve el control que pinta la isla. Fuera
 * de una ventana, salir de la pantalla con cambios no sale: la isla se sacude y dice «Tienes cambios
 * sin guardar» (también al cerrar la pestaña, con el aviso del navegador).
 */
export function useCambiosIsla(opciones: OpcionesCambiosIsla): ControlCambios {
    const control = reactive<ControlCambios>({
        id: Symbol('cambios'),
        cantidad: 0,
        fase: 'editando',
        mensaje: null,
        sacudidas: 0,
        avisoSalir: false,
        async guardar() {
            if (control.fase === 'guardando') {
                return
            }
            control.fase = 'guardando'
            control.mensaje = null
            control.avisoSalir = false
            const resultado = await opciones.guardar()
            if (resultado.ok) {
                control.fase = 'editando'
                const deshacer = resultado.deshacer
                avisar({
                    tipo: 'guardado',
                    texto: resultado.texto ?? 'Guardado',
                    deshacer: deshacer
                        ? async () => {
                            estado.aviso = null
                            const vuelta = await deshacer()
                            avisar(vuelta.ok ? { tipo: 'guardado', texto: 'Se deshizo el cambio' } : { tipo: 'error', texto: mensajeIsla(vuelta.problema) }, vuelta.ok ? 2000 : 6000)
                        }
                        : undefined,
                }, deshacer ? 4000 : 2000)
                return
            }
            control.fase = resultado.mensaje ? 'error' : 'editando'
            control.mensaje = resultado.mensaje
        },
        descartar() {
            control.fase = 'editando'
            control.mensaje = null
            control.avisoSalir = false
            opciones.descartar()
            tocado.value = false
        },
        cerrarError() {
            control.fase = 'editando'
            control.mensaje = null
        },
    }) as ControlCambios

    /*
     * Un formulario solo tiene cambios después de que la persona tocó algo (escribir, elegir,
     * marcar) dentro del contenido o de un panel. Lo que la pantalla cambia sola al cargar (el
     * catálogo de campos, un valor por defecto, la normalización de un campo) no cuenta: sin esto,
     * una diferencia de carga marcaba «cambios sin guardar» y el aviso de salida detenía la
     * navegación (CI de la PR #375).
     */
    const tocado = ref(false)
    function alTocar(evento: Event) {
        const objetivo = evento.target
        if (objetivo instanceof Element && objetivo.closest('form, [role="dialog"], .panel-cuerpo')) {
            tocado.value = true
        }
    }
    const EVENTOS_TOQUE = ['input', 'change', 'pointerdown', 'keydown'] as const
    onMounted(() => EVENTOS_TOQUE.forEach(tipo => document.addEventListener(tipo, alTocar, true)))
    onBeforeUnmount(() => EVENTOS_TOQUE.forEach(tipo => document.removeEventListener(tipo, alTocar, true)))

    watchEffect(() => {
        const cantidad = opciones.cantidad()
        control.cantidad = tocado.value ? cantidad : 0
    })
    if (opciones.vigilar) {
        watch(opciones.vigilar, () => {
            if (control.fase === 'error') {
                control.fase = 'editando'
                control.mensaje = null
            }
        }, { deep: true })
    }
    watch(() => control.cantidad, (cantidad) => {
        control.avisoSalir = false
        if (cantidad === 0 && control.fase === 'error') {
            control.fase = 'editando'
            control.mensaje = null
        }
    })

    if (!opciones.local) {
        estado.cambios = control
        onBeforeUnmount(() => {
            if (estado.cambios?.id === control.id) {
                estado.cambios = null
            }
        })
        onBeforeRouteLeave(() => {
            if (control.cantidad === 0 || control.fase === 'guardando') {
                return true
            }
            control.sacudidas++
            control.avisoSalir = true
            return false
        })
        const alCerrarPestana = (evento: BeforeUnloadEvent) => {
            if (control.cantidad > 0) {
                evento.preventDefault()
            }
        }
        onMounted(() => window.addEventListener('beforeunload', alCerrarPestana))
        onBeforeUnmount(() => window.removeEventListener('beforeunload', alCerrarPestana))
    }
    return control
}

/** Una selección en una lista: `datos()` da `null` cuando no hay nada elegido. */
export function useSeleccionIsla(datos: () => SeleccionIsla | null): void {
    const id = Symbol('seleccion')
    const quitar = () => {
        estado.selecciones = estado.selecciones.filter(s => s.id !== id)
    }
    watchEffect(() => {
        const actual = datos()
        quitar()
        if (actual) {
            estado.selecciones.push({ id, datos: actual })
        }
    })
    onBeforeUnmount(quitar)
}

/** Facturas marcadas para cobrar: `datos()` da `null` cuando no aplica. */
export function useCobroIsla(datos: () => CobroIsla | null): void {
    const id = Symbol('cobro')
    const quitar = () => {
        estado.cobros = estado.cobros.filter(c => c.id !== id)
    }
    watchEffect(() => {
        const actual = datos()
        quitar()
        if (actual) {
            estado.cobros.push({ id, datos: actual })
        }
    })
    onBeforeUnmount(quitar)
}

export interface OpcionesProceso<T> {
    /** «Generando facturas…». */
    texto: string
    tarea: () => Promise<Resultado<T>>
    /** «412 facturas emitidas». */
    resultado: (datos: T) => string
    ver?: { etiqueta: string, to: string }
    alTerminar?: (datos: T) => void
}

/** Proceso largo: corre aquí (en el layout), así sigue visible al cambiar de pantalla. */
export function iniciarProcesoIsla<T>(opciones: OpcionesProceso<T>): void {
    if (temporizadorProceso) {
        clearTimeout(temporizadorProceso)
    }
    generacionProceso++
    estado.proceso = { texto: opciones.texto, hechos: null, total: null, estado: 'corriendo', resultado: null, ver: null, reintentar: null }
    void opciones.tarea().then((resultado) => {
        if (resultado.ok) {
            estado.proceso = { ...estado.proceso!, estado: 'listo', resultado: opciones.resultado(resultado.data), ver: opciones.ver ?? null }
            opciones.alTerminar?.(resultado.data)
            temporizadorProceso = setTimeout(() => {
                estado.proceso = null
            }, 10_000)
            return
        }
        estado.proceso = {
            ...estado.proceso!,
            estado: 'error',
            resultado: mensajeIsla(resultado.problema).replace(/^No se guardó/, 'No se pudo'),
            reintentar: () => iniciarProcesoIsla(opciones),
        }
    })
}

export interface AvanceProceso {
    hechos: number
    total: number
    terminado: boolean
}

export interface OpcionesSeguimientoIsla<T> {
    /** «Moviendo Sector Norte 5G a MK Sur ·». */
    texto: string
    /** «clientes»: «37 de 120 clientes». */
    unidad?: string
    /** Lee el avance en el servidor (el proceso corre allá: sigue aunque se cierre el navegador). */
    leer: () => Promise<Resultado<T>>
    avance: (datos: T) => AvanceProceso
    /** Al terminar: «Listo · 119 de 120 movidos». */
    resultado: (datos: T) => string
    ver?: { etiqueta: string, to: string }
    intervaloMs?: number
    alTerminar?: (datos: T) => void
    /**
     * Al terminar con algo que se puede reintentar (el paso de la TV de un aprovisionamiento): la isla
     * queda en error con el resultado y ese botón. null = terminó sin reintento.
     */
    reintentoAlTerminar?: (datos: T) => { etiqueta: string, accion: () => void } | null
}

/**
 * Proceso largo que corre en el servidor (un job): la isla lee su avance cada `intervaloMs` y lo
 * pinta («37 de 120 clientes») hasta que termina, en cualquier pantalla. Si la lectura falla, la isla
 * dice que no se pudo leer el avance, con «Reintentar» (el job sigue en el servidor).
 */
export function seguirProcesoIsla<T>(opciones: OpcionesSeguimientoIsla<T>): void {
    if (temporizadorProceso) {
        clearTimeout(temporizadorProceso)
    }
    const generacion = ++generacionProceso
    const ver = opciones.ver ?? null
    estado.proceso = { texto: opciones.texto, unidad: opciones.unidad, hechos: null, total: null, estado: 'corriendo', resultado: null, ver: null, verEnCurso: ver, reintentar: null }
    const leer = async () => {
        if (generacion !== generacionProceso) {
            return
        }
        const resultado = await opciones.leer()
        if (generacion !== generacionProceso || !estado.proceso) {
            return
        }
        if (!resultado.ok) {
            estado.proceso = {
                ...estado.proceso,
                estado: 'error',
                resultado: `No se pudo leer el avance: ${resultado.problema.detail ?? resultado.problema.title}`,
                ver,
                reintentar: () => seguirProcesoIsla(opciones),
            }
            return
        }
        const avance = opciones.avance(resultado.data)
        if (avance.terminado) {
            const reintento = opciones.reintentoAlTerminar?.(resultado.data) ?? null
            estado.proceso = reintento
                ? { ...estado.proceso, hechos: avance.hechos, total: avance.total, estado: 'error', resultado: opciones.resultado(resultado.data), ver, reintentar: reintento.accion, etiquetaReintentar: reintento.etiqueta }
                : { ...estado.proceso, hechos: avance.hechos, total: avance.total, estado: 'listo', resultado: opciones.resultado(resultado.data), ver }
            opciones.alTerminar?.(resultado.data)
            if (reintento) {
                return
            }
            temporizadorProceso = setTimeout(() => {
                estado.proceso = null
            }, 10_000)
            return
        }
        estado.proceso = { ...estado.proceso, hechos: avance.hechos, total: avance.total }
        temporizadorProceso = setTimeout(() => void leer(), opciones.intervaloMs ?? 3000)
    }
    void leer()
}

/** Cierra el aviso del proceso terminado (o con error). */
export function cerrarProcesoIsla(): void {
    if (estado.proceso?.estado !== 'corriendo') {
        estado.proceso = null
    }
}

/** El estado completo, para `IslaDinamica` y las pruebas. */
export function useIsla() {
    return {
        estado,
        avisarGuardado: (texto = 'Guardado') => avisar({ tipo: 'guardado', texto }, 2000),
        /**
         * Hecho de una acción de dominio (tableros de contabilidad B5–B10): «Depósito anulado · …»
         * con un paso siguiente o «Deshacer», o un error con su acción («Volver a cargar»).
         */
        avisarHecho: (texto: string, opciones: { accion?: AccionIsla, deshacer?: () => Promise<void>, error?: boolean } = {}) => avisar({
            tipo: opciones.error ? 'error' : 'guardado',
            texto,
            accion: opciones.accion,
            deshacer: opciones.deshacer,
        }, opciones.deshacer || opciones.accion ? 6000 : 3000),
        cerrarAviso: () => {
            estado.aviso = null
        },
        cerrarProceso: cerrarProcesoIsla,
    }
}

/** Lo que la isla necesita de un `UForm`: validar y obtener los datos ya transformados. */
export interface FormularioValidable {
    validate: (opciones: { silent: true, transform: true, nested: true }) => Promise<unknown>
}

export interface OpcionesCambiosFormulario<T> {
    formulario: () => FormularioValidable | null | undefined
    cantidad: () => number
    /** Manda los datos validados; devuelve el problema de la API o `null` si se guardó. */
    enviar: (datos: T) => Promise<Problem | null>
    descartar: () => void
    vigilar?: () => unknown
}

/**
 * Los cambios de un formulario de página (Ajustes) en la isla: valida con el esquema del `UForm`
 * (los errores quedan en sus campos), manda y dice «Guardado» o el error con «Reintentar».
 */
export function useCambiosFormulario<T>(opciones: OpcionesCambiosFormulario<T>): ControlCambios {
    return useCambiosIsla({
        cantidad: opciones.cantidad,
        descartar: opciones.descartar,
        vigilar: opciones.vigilar,
        async guardar() {
            const datos = await opciones.formulario()?.validate({ silent: true, transform: true, nested: true })
            if (!datos) {
                return { ok: false, mensaje: 'No se guardó: revisa los campos marcados' }
            }
            const problema = await opciones.enviar(datos as T)
            return problema ? { ok: false, mensaje: mensajeIsla(problema) } : { ok: true }
        },
    })
}
