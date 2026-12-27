import type { Transaccion } from '#shared/domain_action'
import type { MarcaServidor } from '#core/directorio/consulta'

/**
 * Guarda las marcas que dejó una respuesta de un dueño (contrato Iris 0.20.0 §16.9): `sin_acceso`
 * (`credencial_revocada`, `no_expuesto`, `uid_cambiado` con el uid recibido) o una versión mayor del
 * contrato. Desde entonces el directorio no lo reintenta en cada búsqueda: se avisa al admin
 * (`directorio.conexion_cambiada`, la vista de conexiones y el aviso de la campana, `avisos.ts`) y solo
 * «Probar» o un canje nuevo lo limpia. El evento sale una vez por cambio: la marca solo se guarda si no
 * estaba (`sin_acceso_desde` e `incompatible_desde` guardan desde cuándo).
 * Corre dentro de la acción que auditó la búsqueda o la lectura.
 */
export async function guardarMarcas(t: Transaccion, marcas: MarcaServidor[]): Promise<void> {
    for (const marca of marcas) {
        if (marca.sin_acceso_motivo) {
            const filas = (await t.trx
                .from('core.directorio_servidores')
                .where('id', marca.servidor_id)
                .whereNull('dado_de_baja_en')
                .whereNull('sin_acceso_motivo')
                .update(
                    {
                        sin_acceso_motivo: marca.sin_acceso_motivo,
                        sin_acceso_desde: t.trx.knexRawQuery('now()'),
                        uid_rechazado: marca.uid_rechazado ?? null,
                        updated_at: t.trx.knexRawQuery('now()'),
                    },
                    ['id'],
                )) as Array<{ id: number }>
            if (filas.length === 0) continue
            await t.registrarCambios(
                { tipo: 'directorio_servidor', id: marca.servidor_id },
                { sin_acceso_motivo: null, uid_rechazado: null },
                { sin_acceso_motivo: marca.sin_acceso_motivo, uid_rechazado: marca.uid_rechazado ?? null },
            )
            await t.emit('directorio.conexion_cambiada', {
                servidor_id: marca.servidor_id,
                accion: 'sin_acceso',
                campos: [
                    'sin_acceso_motivo',
                    ...(marca.sin_acceso_motivo === 'uid_cambiado' ? ['uid_rechazado'] : []),
                ],
            })
        } else if (marca.contrato_directorio) {
            const filas = (await t.trx
                .from('core.directorio_servidores')
                .where('id', marca.servidor_id)
                .whereNot('contrato_directorio', marca.contrato_directorio)
                .update(
                    {
                        contrato_directorio: marca.contrato_directorio,
                        incompatible_desde: t.trx.knexRawQuery('coalesce(incompatible_desde, now())'),
                        updated_at: t.trx.knexRawQuery('now()'),
                    },
                    ['id'],
                )) as Array<{ id: number }>
            if (filas.length === 0) continue
            await t.emit('directorio.conexion_cambiada', {
                servidor_id: marca.servidor_id,
                accion: 'incompatible',
                campos: ['contrato_directorio'],
            })
        }
    }
}
