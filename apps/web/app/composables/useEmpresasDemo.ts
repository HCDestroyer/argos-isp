import type { Schema } from '@argosisp/contracts'

/**
 * Empresas de demostración (`EmpresaGrupo.es_demo`, PR #493 de A6; regla «Empresa demo» del
 * `CLAUDE.md`): el panel les pone la etiqueta «Demo» en la lista de empresas, en su ficha y en el
 * selector de la empresa activa, para que nadie las confunda con una real. La marca es de solo
 * lectura: el panel no la cambia.
 *
 * `GET /me` (`EmpresaResumen`, lo que pinta el selector) todavía no trae `es_demo` (pedido en
 * `.claude/integration/a4.md`). Mientras tanto la marca sale de `GET /empresas` (`empresas.ver`):
 * la lee el menú de la cuenta al entrar y la actualiza cada pantalla de Empresas con su propia
 * lista. Sin ese permiso no se puede saber y no se marca nada (nunca se adivina por el nombre).
 */
export function useEmpresasDemo() {
    const ids = useState<number[]>('empresas:demo', () => [])
    const { puede } = usePermisos()

    /** Toma la marca de las empresas de una lista; las que no vienen en ella quedan como estaban. */
    function registrar(lista: readonly Pick<Schema<'EmpresaGrupo'>, 'id' | 'es_demo'>[]): void {
        const vistas = new Set(lista.map(empresa => empresa.id))
        ids.value = [
            ...ids.value.filter(id => !vistas.has(id)),
            ...lista.filter(empresa => empresa.es_demo).map(empresa => empresa.id),
        ]
    }

    /** Lee `GET /empresas` (solo con `empresas.ver`); si falla, no marca nada. */
    async function cargar(): Promise<void> {
        if (!puede('empresas.ver')) {
            return
        }
        const resultado = await useEmpresas().listar()
        if (resultado.ok) {
            registrar(resultado.data)
        }
    }

    function esDemo(id: number | null | undefined): boolean {
        return typeof id === 'number' && ids.value.includes(id)
    }

    return { ids, registrar, cargar, esDemo }
}
