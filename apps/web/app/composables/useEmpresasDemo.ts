import type { Schema } from '@argosisp/contracts'

/**
 * Empresas de demostración (`es_demo`, PR #493 de A6; regla «Empresa demo» del `CLAUDE.md`): el
 * panel les pone la etiqueta «Demo» en la lista de empresas, en su ficha y en el selector de la
 * empresa activa, para que nadie las confunda con una real. La marca es de solo lectura: el panel no
 * la cambia.
 *
 * La marca sale de `GET /me` (`EmpresaResumen.es_demo`, lo que pinta el selector), así que la ve
 * también quien no tiene `empresas.ver`. Las pantallas de Empresas registran además la de su propia
 * lista (`GET /empresas`, que trae también las inactivas). Nunca se adivina por el nombre.
 */
export function useEmpresasDemo() {
    const ids = useState<number[]>('empresas:demo', () => [])
    const usuario = useUsuarioActual()

    /** Toma la marca de las empresas de una lista; las que no vienen en ella quedan como estaban. */
    function registrar(lista: readonly Pick<Schema<'EmpresaGrupo'>, 'id' | 'es_demo'>[]): void {
        const vistas = new Set(lista.map(empresa => empresa.id))
        ids.value = [
            ...ids.value.filter(id => !vistas.has(id)),
            ...lista.filter(empresa => empresa.es_demo).map(empresa => empresa.id),
        ]
    }

    function esDemo(id: number | null | undefined): boolean {
        if (typeof id !== 'number') {
            return false
        }
        const deMe = usuario.value?.empresas.find(empresa => empresa.id === id)
        if (deMe) {
            return deMe.es_demo
        }
        return ids.value.includes(id)
    }

    return { ids, registrar, esDemo }
}
