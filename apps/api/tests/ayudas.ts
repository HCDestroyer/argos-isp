import { randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import Usuario from '#core/models/usuario'
import type { ApiResponse } from '@japa/api-client'
import type { ContextoAccion } from '#shared/contexto'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Utilidades de prueba. Los datos llevan sufijos únicos porque ledger y audit no se truncan.
 */

let contadorUnico = 0

/**
 * Sufijo de 8 caracteres que no se repite en una corrida: 4 al azar (distinguen corridas sobre la
 * misma base) y 4 de un contador en base 36. Con 8 caracteres al azar, dos de los miles de planes,
 * clientes o routers de una corrida llegaban a coincidir y chocaban con su índice único.
 */
export function unico(prefijo: string): string {
    contadorUnico += 1
    return `${prefijo}-${randomUUID().slice(0, 4)}${contadorUnico.toString(36).padStart(4, '0')}`
}

export function contextoPrueba(actorId: number | null = null): ContextoAccion {
    return {
        actor: actorId ? { tipo: 'usuario', id: actorId } : { tipo: 'sistema', id: null },
        canal: 'consola',
        requestId: randomUUID(),
    }
}

/** Crea un usuario con los roles dados y devuelve un token Bearer de sesión. */
export async function usuarioConRoles(roles: string[], password = 'clave-de-prueba') {
    const usuario = await Usuario.create({
        nombre: unico('Usuario'),
        email: `${unico('u')}@prueba.local`,
        password,
        activo: true,
    })
    for (const nombre of roles) {
        const rol = (await db.from('core.roles').where('nombre', nombre).select('id').firstOrFail()) as {
            id: number
        }
        await db.table('core.usuarios_roles').insert({ usuario_id: usuario.id, role_id: rol.id })
    }
    const token = await Usuario.accessTokens.create(usuario)
    return { usuario, password, token: token.value!.release() }
}

/** Espera la respuesta y verifica el status: `await estado(client.get('/x'), 200)`. */
export async function estado(peticion: PromiseLike<ApiResponse>, status: number): Promise<ApiResponse> {
    const respuesta = await peticion
    respuesta.assertStatus(status)
    return respuesta
}

/**
 * Deja la empresa 1 como recién migrada sin datos guardados (`version = 0`: las lecturas usan los
 * valores por defecto del entorno). Reemplaza al antiguo `DELETE FROM core.empresa`.
 */
export async function restablecerEmpresaPrincipal() {
    await db.from('core.empresas').where('id', 1).update({
        nit: null,
        razon_social: null,
        nombre_comercial: 'ArgosIsp',
        direccion_fiscal: null,
        municipio: null,
        departamento: null,
        telefono: null,
        telefono_alterno: null,
        whatsapp: null,
        correo: null,
        sitio_web: null,
        horario: null,
        instrucciones_pago: null,
        color_marca: null,
        regimen_isr: null,
        codigo_establecimiento: null,
        logo: null,
        logo_tipo: null,
        logo_etag: null,
        activa: true,
        version: 0,
    })
}

/**
 * Desactiva todas las empresas salvo la 1. Las pruebas de multiempresa lo llaman al terminar: con
 * una sola empresa activa, el resto de la suite se comporta como siempre (servicios sin
 * `empresa_id` van a la única activa).
 */
export async function soloEmpresaPrincipal() {
    await db.from('core.empresas').whereNot('id', 1).where('activa', true).update({ activa: false })
}

/**
 * Quita un permiso de la lista `alcances.permisos` de los tokens de API de un usuario (una instalación
 * de antes del contrato que lo sumó). Solo toca los tokens que tienen esa lista: uno sin ella
 * (`alcances: {}`, hereda el rol) es válido y otra prueba puede haberlo dejado; con `jsonb_set` sobre la
 * lista ausente, `alcances` quedaba en null y la prueba fallaba según el orden de los archivos.
 */
export async function quitarPermisoDeTokens(
    usuarioId: number,
    permiso: string,
    opciones: { soloVigentes?: boolean; cliente?: QueryClientContract } = {},
): Promise<void> {
    await (opciones.cliente ?? db).rawQuery(
        `UPDATE core.tokens_api
            SET alcances = jsonb_set(alcances, '{permisos}', (alcances -> 'permisos') - ?::text)
          WHERE usuario_id = ? AND alcances -> 'permisos' IS NOT NULL
            ${opciones.soloVigentes ? 'AND revocado_en IS NULL' : ''}`,
        [permiso, usuarioId],
    )
}
