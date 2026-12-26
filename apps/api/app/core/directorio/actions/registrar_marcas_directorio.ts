import { DomainAction, type Transaccion } from '#shared/domain_action'
import type { MarcaServidor } from '#core/directorio/consulta'
import { guardarMarcas } from '#core/directorio/marcas'

/**
 * `directorio.registrar_sin_acceso`: guarda la marca de `sin_acceso` (o de versión) que dejó una lectura
 * que falló (`503 servidor_no_disponible`), para que no se pierda con la reversión de la lectura
 * (contrato Iris 0.20.0 §16.9: se avisa al admin y no se reintenta en cada búsqueda).
 */
export default class RegistrarMarcasDirectorio extends DomainAction<{ marcas: MarcaServidor[] }, void> {
    readonly nombre = 'directorio.registrar_sin_acceso'

    protected async handle(input: { marcas: MarcaServidor[] }, t: Transaccion): Promise<void> {
        t.fijarEmpresa(null)
        await guardarMarcas(t, input.marcas)
    }
}
