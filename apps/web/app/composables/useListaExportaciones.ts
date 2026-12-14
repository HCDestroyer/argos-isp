import type { Problem } from '@argosisp/contracts'

/**
 * Estado de la pestaña Exportar (mismo patrón que `useListaRespaldos`): la lista de la empresa
 * activa paginada por cursor, «Exportar datos de esta empresa» y la relectura sola mientras una
 * avanza. Lo crea la página (el botón vive en la cabecera de la tarjeta) y lo recibe
 * `ExportarDatos`. Sin empresa activa no se pide nada a la API: la pestaña pide elegir una. Un error
 * al leer deja `problema` y ninguna fila: nunca datos inventados.
 */
export function useListaExportaciones() {
    const toast = useToast()
    const { empresaId } = useEmpresaActiva()

    const filas = shallowRef<Exportacion[]>([])
    const siguiente = ref<string | null>(null)
    const cargando = ref(false)
    const cargandoMas = ref(false)
    const problema = ref<Problem | null>(null)
    /** La lista se leyó al menos una vez para la empresa activa (para el vacío y las filas grises). */
    const leida = ref(false)
    const pidiendo = ref(false)
    let temporizador: ReturnType<typeof setTimeout> | null = null
    /** Se abrió la pestaña al menos una vez: solo entonces un cambio de empresa vuelve a leer. */
    let usada = false

    const sinEmpresa = computed(() => empresaId.value === null || (problema.value !== null && codigoProblema(problema.value) === 'empresa_requerida'))
    const motivoSinExportar = computed(() => {
        if (sinEmpresa.value) {
            return 'Elige una empresa'
        }
        if (problema.value) {
            return 'No se pudo leer la lista'
        }
        return motivoSinExportarDe(empresaId.value, filas.value)
    })
    const puedeExportar = computed(() => !cargando.value && leida.value && motivoSinExportar.value === null)

    function detenerSeguimiento() {
        if (temporizador) {
            clearTimeout(temporizador)
            temporizador = null
        }
    }

    /** Mientras haya una en cola o generándose, la lista se relee sola cada 3 s. */
    function seguirSiAvanza() {
        detenerSeguimiento()
        if (import.meta.client && filas.value.some(exportacionAvanza)) {
            temporizador = setTimeout(() => void cargar(true), 3000)
        }
    }

    /** Avisa una vez cuando una que se seguía termina (lista o falló). */
    function avisarTerminadas(antes: readonly Exportacion[], ahora: readonly Exportacion[]) {
        for (const nueva of ahora) {
            const vieja = antes.find(f => f.id === nueva.id)
            if (!vieja || !exportacionAvanza(vieja) || exportacionAvanza(nueva)) {
                continue
            }
            if (nueva.estado === 'lista') {
                toast.add({ title: 'Exportación lista', description: `${resumenFilasExportacion(nueva) ?? 'El archivo'} · ${formatearTamanoExportacion(nueva.tamano_bytes)}. Ya se puede descargar.`, color: 'success', icon: 'i-lucide-check' })
            }
            else if (nueva.estado === 'fallida') {
                toast.add({ title: 'La exportación falló', description: estadoExportacion(nueva).nota, color: 'error', icon: 'i-lucide-circle-alert' })
            }
        }
    }

    async function cargar(silencioso = false) {
        usada = true
        detenerSeguimiento()
        if (empresaId.value === null) {
            filas.value = []
            siguiente.value = null
            problema.value = null
            leida.value = false
            return
        }
        const empresa = empresaId.value
        if (!silencioso) {
            cargando.value = true
        }
        const r = await useExportaciones().listar()
        cargando.value = false
        // La persona cambió de empresa mientras se leía: esa respuesta ya no vale.
        if (empresa !== empresaId.value) {
            return
        }
        if (!r.ok) {
            problema.value = r.problema
            filas.value = []
            siguiente.value = null
            leida.value = false
            return
        }
        if (silencioso) {
            avisarTerminadas(filas.value, r.data.data)
        }
        problema.value = null
        filas.value = r.data.data
        siguiente.value = r.data.nextCursor
        leida.value = true
        seguirSiAvanza()
    }

    async function cargarMas() {
        if (!siguiente.value) {
            return
        }
        cargandoMas.value = true
        const r = await useExportaciones().listar(siguiente.value)
        cargandoMas.value = false
        if (!r.ok) {
            toast.add({ title: 'No se pudieron leer más exportaciones', description: r.problema.detail ?? r.problema.title, color: 'error', icon: 'i-lucide-circle-alert' })
            return
        }
        filas.value = [...filas.value, ...r.data.data]
        siguiente.value = r.data.nextCursor
    }

    /** «Exportar datos de esta empresa» (nivel 0, sin confirmar: no borra ni cambia nada). */
    async function exportar() {
        if (pidiendo.value || empresaId.value === null) {
            return
        }
        pidiendo.value = true
        const r = await useExportaciones().solicitar(nuevaClaveIdempotencia())
        pidiendo.value = false
        if (!r.ok) {
            const enCurso = codigoProblema(r.problema) === 'exportacion_en_curso'
            toast.add({ title: enCurso ? 'Ya hay una exportación en curso' : 'No se pudo pedir la exportación', description: r.problema.detail ?? r.problema.title, color: 'error', icon: 'i-lucide-circle-alert' })
            await cargar(true)
            return
        }
        toast.add({ title: 'Exportación pedida', description: 'Tarda unos segundos; aparece lista abajo. Puedes seguir trabajando.', color: 'success', icon: 'i-lucide-check' })
        filas.value = [r.data, ...filas.value.filter(f => f.id !== r.data.id)]
        seguirSiAvanza()
    }

    watch(empresaId, () => {
        if (usada) {
            // Nunca las filas de la otra empresa mientras se leen las de esta.
            filas.value = []
            siguiente.value = null
            problema.value = null
            leida.value = false
            void cargar()
        }
    })
    onBeforeUnmount(detenerSeguimiento)

    return { filas, siguiente, cargando, cargandoMas, problema, leida, pidiendo, sinEmpresa, motivoSinExportar, puedeExportar, cargar, cargarMas, exportar }
}

export type ListaExportaciones = ReturnType<typeof useListaExportaciones>
