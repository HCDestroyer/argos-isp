/**
 * Qué ajustes puede abrir el usuario (`utils/configuracionSecciones.ts`): las pantallas con permiso,
 * con `puede()`; las que todavía no tienen permiso propio (`permiso: null`, como Importar desde
 * Mikrowisp, decisión 24 del PM) solo con el rol `admin`. Un grupo sin ninguna pantalla permitida
 * no aparece (respuestas del PM, 26 nov 2026), y el buscador tampoco encuentra lo no permitido.
 */
export function usePaginasConfiguracion() {
    const { puede } = usePermisos()
    const usuario = useUsuarioActual()

    const esAdmin = computed(() => usuario.value?.roles?.includes('admin') === true)

    /** Una pantalla o una pestaña: con su permiso; sin permiso propio (`null`), solo el rol `admin`. */
    function puedePagina(destino: { permiso: string | readonly string[] | null }): boolean {
        return destino.permiso === null ? esAdmin.value : puede(destino.permiso)
    }

    /**
     * Las pestañas que el usuario puede ver de una entrada (Ajustes agrupados): una pestaña sin
     * permiso no aparece y, si queda una sola, la pantalla no lleva barra de pestañas.
     */
    function pestanasDe(id: string): PestanaAjuste[] {
        const pagina = SECCIONES_CONFIGURACION.flatMap(s => s.paginas).find(p => p.id === id)
        return (pagina?.pestanas ?? []).filter(puedePagina)
    }

    /** Los grupos de Ajustes con sus pantallas permitidas (sin grupos vacíos). */
    const grupos = computed(() => gruposAjustesVisibles(puedePagina))

    /** La lista que se pinta: las secciones de cada empresa quedan dentro de «Empresas». */
    const gruposLista = computed(() => gruposAjustesNavegacion(grupos.value))

    /** Si hay algo de Ajustes que el usuario pueda abrir (el enlace «Ajustes» del menú). */
    const hayAjustes = computed(() => grupos.value.length > 0)

    function buscar(texto: string): ResultadoAjuste[] {
        return buscarAjustes(grupos.value, texto)
    }

    return { esAdmin, puedePagina, pestanasDe, grupos, gruposLista, hayAjustes, buscar }
}
