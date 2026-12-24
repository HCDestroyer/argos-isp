import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { credencialesFel, proveedorFel } from '#fiscal/fel/configuracion'
import { registrarIntento } from '#fiscal/fel/dte'
import type { AmbienteFel, CredencialesFel, ProveedorFel } from '#fiscal/fel/proveedor'
import { DETALLE_EMPRESA_DEMO, esEmpresaDemo } from '#shared/empresa_demo'

/** Credenciales del certificador falso para una empresa demo (no son secretas: el falso no las valida). */
const CREDENCIALES_FALSO_DEMO: CredencialesFel = { usuario: 'empresa-demo', llave: 'empresa-demo' }

/**
 * Certificador y credenciales con que se envía un DTE. En una empresa de demostración
 * (`#shared/empresa_demo`) **siempre el falso**, aunque el DTE diga otro proveedor (se configuró a
 * mano o venía de antes): una factura inventada nunca llega a INFILE ni a la SAT. El cambio queda en
 * `fiscal.dte_intentos` (`validar`, `empresa_demo`) cada vez.
 */
export async function certificadorDelDte(
    trx: TransactionClientContract,
    dte: { id: number; empresa_id: number; proveedor: string; ambiente: AmbienteFel },
): Promise<{ proveedor: ProveedorFel | null; cred: CredencialesFel | null }> {
    if (dte.proveedor !== 'falso' && (await esEmpresaDemo(dte.empresa_id, trx))) {
        await registrarIntento(trx, dte.id, 'validar', 'empresa_demo', {
            proveedor_configurado: dte.proveedor,
            usado: 'falso',
            detalle: DETALLE_EMPRESA_DEMO,
        })
        return { proveedor: proveedorFel('falso'), cred: CREDENCIALES_FALSO_DEMO }
    }
    return {
        proveedor: proveedorFel(dte.proveedor),
        cred: await credencialesFel(dte.empresa_id, dte.proveedor, dte.ambiente, trx),
    }
}
