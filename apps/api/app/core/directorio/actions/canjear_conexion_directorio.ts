import { randomBytes } from 'node:crypto'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Problema } from '#shared/errores'
import { cifrar } from '#shared/cifrado'
import CrearTokenApi from '#core/actions/crear_token_api'
import { asegurarUsuarioTecnico } from '#core/usuario_tecnico'
import { CONTRATO_DIRECTORIO, estadoUidInstalacion, leerAjustesDirectorio } from '#core/directorio/ajustes'
import {
    ContratoIncompatible,
    RechazoDirectorio,
    UidPorConfirmar,
    type Nivel,
} from '#core/directorio/errores'
import { contratoCompatible } from '#core/directorio/servidores'
import { empresasActivas, type EmpresaDirectorio } from '#core/directorio/dueno'
import { versionInstalada } from '#monitoreo/version'

export interface EntradaCanjearConexion {
    /** SHA-256 del código (lo calcula la ruta: el código nunca llega a la auditoría) */
    codigo_sha256: string
    directorio: {
        nombre: string
        url_base?: string | null
        version_argos?: string | null
        contrato_directorio: string
    }
}

export interface SalidaCanjearConexion {
    credencial: string
    secreto_firma: string
    conexion_id: number
    servidor: { servidor_uid: string; nombre: string; version_argos: string; contrato_directorio: string }
    empresas: EmpresaDirectorio[]
    nivel_maximo: Nivel
    limite_por_minuto: number
}

/** 410 `codigo_no_valido`: el código venció, ya se usó, se anuló o no existe. */
export class CodigoNoValido extends Problema {
    constructor() {
        super(
            410,
            'codigo_no_valido',
            'Código de conexión no válido',
            'El código de conexión venció, ya se usó o no existe',
        )
    }
}

/** Rol de los usuarios técnicos «Directorio · …» (solo `directorio.responder`). */
export const ROL_DIRECTORIO = 'integracion_directorio'

/**
 * `directorio.canjear_conexion` (contrato Iris 0.20.0 §16.9): otro Argos canjea, de servidor a servidor,
 * el código que generó este dueño. Crea el usuario técnico «Directorio · <nombre>» con un `atk_` que
 * solo tiene `directorio.responder` y alcance por las empresas elegidas (nunca por zona ni router), y el
 * `secreto_firma` (lo genera el dueño; se guarda cifrado). El valor de los dos solo sale en esta
 * respuesta y nunca queda en la auditoría (la salida no se audita).
 *
 * Errores: `503 uid_por_confirmar`, `403 directorio_no_expuesto`, `410 codigo_no_valido` y
 * `422 contrato_incompatible`.
 */
export default class CanjearConexionDirectorio extends DomainAction<
    EntradaCanjearConexion,
    SalidaCanjearConexion
> {
    readonly nombre = 'directorio.canjear_conexion'

    protected async handle(input: EntradaCanjearConexion, t: Transaccion): Promise<SalidaCanjearConexion> {
        t.fijarEmpresa(null)
        const uid = await estadoUidInstalacion(t.trx)
        if (uid.estado === 'por_confirmar') throw new UidPorConfirmar()
        const ajustes = await leerAjustesDirectorio(t.trx)
        if (!ajustes.expone) {
            throw new RechazoDirectorio(
                'directorio_no_expuesto',
                'Este servidor no expone su directorio de clientes',
            )
        }
        const codigo = (await t.trx
            .from('core.directorio_codigos')
            .where('codigo_sha256', input.codigo_sha256)
            .forUpdate()
            .select(
                'id',
                'empresas',
                'nivel_maximo',
                'limite_por_minuto',
                'vence_en',
                'usado_en',
                'anulado_en',
            )
            .first()) as {
            id: number
            empresas: Array<number | string>
            nivel_maximo: Nivel
            limite_por_minuto: number
            vence_en: Date
            usado_en: Date | null
            anulado_en: Date | null
        } | null
        if (
            !codigo ||
            codigo.usado_en ||
            codigo.anulado_en ||
            new Date(codigo.vence_en).getTime() <= Date.now()
        ) {
            throw new CodigoNoValido()
        }
        t.fijarEntidad('directorio_codigo', Number(codigo.id))
        if (!contratoCompatible(input.directorio.contrato_directorio)) {
            throw new ContratoIncompatible(input.directorio.contrato_directorio)
        }

        const empresas = await empresasActivas(codigo.empresas.map(Number), t.trx)
        const ids = empresas.map((e) => e.id)
        const nombre = `Directorio · ${input.directorio.nombre}`.slice(0, 120)
        const usuarioId = await asegurarUsuarioTecnico(t, {
            sistema: 'directorio',
            nombre,
            email: `directorio-${Number(codigo.id)}@integraciones.argosisp.local`,
            rol: ROL_DIRECTORIO,
            descripcionRol:
                'Credencial de otro Argos para el directorio de clientes: solo responde búsquedas y lecturas, por empresas',
            permisos: ['directorio.responder'],
        })
        // alcance por las empresas elegidas (nunca global, zona ni router)
        await t.trx.from('core.usuarios').where('id', usuarioId).update({ alcance_global: false })
        await t.trx.from('core.usuarios_empresas').where('usuario_id', usuarioId).delete()
        if (ids.length > 0) {
            await t.trx
                .table('core.usuarios_empresas')
                .multiInsert(ids.map((empresaId) => ({ usuario_id: usuarioId, empresa_id: empresaId })))
        }
        await t.registrarCambios(
            { tipo: 'usuario', id: usuarioId },
            { alcance_global: true, empresas: [] },
            { alcance_global: false, empresas: ids },
        )
        const token = await new CrearTokenApi().execute(
            { usuario_id: usuarioId, nombre, alcances: { permisos: ['directorio.responder'] } },
            t.ctx,
            { trx: t.trx },
        )
        const secreto = `dsec_${randomBytes(32).toString('base64url')}`
        const [credencial] = (await t.trx
            .table('core.directorio_credenciales')
            .insert({
                codigo_id: codigo.id,
                usuario_id: usuarioId,
                token_api_id: token.datos.id,
                secreto_firma_cifrado: cifrar(secreto),
                directorio_nombre: input.directorio.nombre,
                directorio_url_base: input.directorio.url_base ?? '',
                directorio_version_argos: input.directorio.version_argos ?? null,
                directorio_contrato: input.directorio.contrato_directorio,
                empresas: `{${ids.join(',')}}`,
                nivel_maximo: codigo.nivel_maximo,
                limite_por_minuto: codigo.limite_por_minuto,
            })
            .returning('id')) as Array<{ id: number }>
        await t.trx
            .from('core.directorio_codigos')
            .where('id', codigo.id)
            .update({ usado_en: t.trx.knexRawQuery('now()') })
        const version = await versionInstalada()
        t.anotarAuditoria({ credencial_id: Number(credencial!.id), usuario_id: usuarioId, empresas: ids })
        return {
            credencial: token.token,
            secreto_firma: secreto,
            conexion_id: Number(credencial!.id),
            servidor: {
                servidor_uid: uid.uid,
                nombre: ajustes.nombre_servidor,
                version_argos: version.version,
                contrato_directorio: CONTRATO_DIRECTORIO,
            },
            empresas,
            nivel_maximo: codigo.nivel_maximo,
            limite_por_minuto: Number(codigo.limite_por_minuto),
        }
    }
}
