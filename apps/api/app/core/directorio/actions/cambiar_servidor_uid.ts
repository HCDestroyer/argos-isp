import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ReglaNegocio } from '#shared/errores'
import { uuidV7 } from '#shared/uuid_v7'
import { estadoUidInstalacion, rutaMarcaInstalacion } from '#core/directorio/ajustes'
import { revocarCredencial } from '#core/directorio/actions/revocar_credencial_directorio'

export interface SalidaCambiarUid {
    modo: 'regenerar' | 'adoptar'
    servidor_uid: string
    anterior: string
    credenciales_revocadas: number
    marca: string
}

/**
 * `directorio.confirmar_servidor_uid` (consola: `node ace directorio:servidor_uid`, contrato Iris 0.20.0
 * §16.9): resuelve una base restaurada en otra máquina (o confirma el uid de una instalación).
 *
 * - `regenerar`: es una copia. Uid nuevo (UUID v7) en `core.instalacion`, se revocan las credenciales de
 *   directorio que tenía (motivo `uid_regenerado`) y se reescribe la marca de la máquina.
 * - `adoptar`: es el mismo servidor en otra máquina. La marca toma el uid de la base.
 *
 * La marca vive en `ARGOSISP_MARCA_INSTALACION` (por defecto `/etc/argosisp/instalacion`; la escribe el
 * instalador de A6 en cada máquina). Si no se puede escribir, nada cambia (`422 marca_no_escrita`).
 */
export default class CambiarServidorUid extends DomainAction<
    { modo: 'regenerar' | 'adoptar' },
    SalidaCambiarUid
> {
    readonly nombre = 'directorio.confirmar_servidor_uid'

    protected async handle(
        input: { modo: 'regenerar' | 'adoptar' },
        t: Transaccion,
    ): Promise<SalidaCambiarUid> {
        t.fijarEmpresa(null)
        t.fijarEntidad('instalacion', 1)
        const actual = await estadoUidInstalacion(t.trx)
        let uid = actual.uid
        let revocadas = 0
        if (input.modo === 'regenerar') {
            uid = uuidV7()
            await t.trx
                .from('core.instalacion')
                .where('id', 1)
                .update({ servidor_uid: uid, updated_at: t.trx.knexRawQuery('now()') })
            await t.registrarCambios(
                { tipo: 'instalacion', id: 1 },
                { servidor_uid: actual.uid },
                { servidor_uid: uid },
            )
            const vivas = (await t.trx
                .from('core.directorio_credenciales')
                .whereNull('revocada_en')
                .select('id')) as Array<{ id: number }>
            for (const c of vivas) if (await revocarCredencial(t, Number(c.id), 'uid_regenerado')) revocadas++
        }
        const marca = rutaMarcaInstalacion()
        try {
            await mkdir(dirname(marca), { recursive: true })
            await writeFile(marca, `${uid}\n`, { mode: 0o644 })
        } catch {
            throw new ReglaNegocio(
                `No se pudo escribir la marca de la máquina en ${marca}`,
                'marca_no_escrita',
            )
        }
        t.anotarAuditoria({ marca_anterior: actual.marca, credenciales_revocadas: revocadas })
        return {
            modo: input.modo,
            servidor_uid: uid,
            anterior: actual.uid,
            credenciales_revocadas: revocadas,
            marca,
        }
    }
}
