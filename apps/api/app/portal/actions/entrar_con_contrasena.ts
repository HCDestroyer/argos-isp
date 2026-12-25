import { randomUUID } from 'node:crypto'
import hash from '@adonisjs/core/services/hash'
import { DateTime } from 'luxon'
import { Problema } from '#shared/errores'
import type { ContextoAccion } from '#shared/contexto'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { nombreParcial } from '#portal/consultas'
import { empresaPrincipalDelCliente, marcaDeEmpresa } from '#portal/marca'
import {
    CredencialesPortalInvalidas,
    SQL_DOCUMENTO_CLIENTE,
    abrirSesionPortal,
    claveDocumento,
    coincideAlguno,
    contrasenaPropia,
    empresasDelCliente,
    hashesPorDefecto,
    marcarIntentoExitoso,
    normalizarDocumento,
    registrarIntento,
    verificarSenuelo,
} from '#portal/acceso/contrasenas'
import { configAcceso } from '#portal/acceso/codigos'
import { leerEmpresa } from '#portal/empresa'
import { emitirCodigoAcceso, type SolicitudCodigo } from '#portal/actions/solicitar_codigo'
import type { SesionPortalVista } from '#portal/actions/verificar_codigo'

export interface EntradaEntrarConContrasena {
    /** NIT, CUI o pasaporte como lo escribió el cliente; se audita como `***` */
    documento: string
    contrasena: string
    ip: string
    /** Portal de una empresa (`/entrar?empresa=`): solo clientes con servicios en ella y su contraseña */
    empresa_id?: number | null
}

/** Máximo de clientes con el mismo documento que se comparan (un documento repetido es raro). */
const MAX_CANDIDATOS = 10

/** Espejo del schema `PortalEntrada`. */
export interface EntradaPortalVista {
    /** `sesion`: entró (contraseña propia); `codigo_requerido`: primera entrada con la de la empresa */
    resultado: 'sesion' | 'codigo_requerido'
    sesion: SesionPortalVista | null
    /** el código que se envió al correo o Telegram registrado (se verifica en `POST /portal/verificar`) */
    codigo: SolicitudCodigo | null
}

export interface ResultadoEntrada {
    /** token de la sesión (va en la cookie); null si falta el código */
    token: string | null
    entrada: EntradaPortalVista
}

interface Candidato {
    id: number
    nombre: string
}

/**
 * Entrada al portal con documento y contraseña (`POST /portal/entrar`).
 *
 * 1. Cuenta el intento (por documento y por IP) **antes** de verificar y fuera de la transacción:
 *    al pasarse responde 429 sin comparar nada.
 * 2. Busca los clientes con ese documento (normalizado; `CF` no es un documento). Con `empresa_id`,
 *    solo los que tienen servicios en esa empresa.
 * 3. Compara la contraseña:
 *    - con la **propia** de cada candidato que tenga una;
 *    - con la **por defecto** de sus empresas solo si el documento es de **un único** cliente y
 *      ese cliente no tiene propia (con varios, la de por defecto sería la misma para todos y no
 *      dice quién es).
 *    Entra si exactamente un cliente coincide. Cualquier otro caso: 422 `credenciales_invalidas`
 *    con el mismo texto (no revela si el documento existe).
 * 4. Con la contraseña **propia**, abre la sesión (`origen = contrasena`).
 * 5. Con la **por defecto** (la misma para todos los clientes de la empresa, PORTAL-4) no abre sesión:
 *    envía un código (`proposito = contrasena_defecto`) al correo o Telegram registrado y responde
 *    `codigo_requerido`. `POST /portal/verificar` con ese código abre la sesión con
 *    `debe_cambiar_contrasena`: solo puede fijar la suya o salir (403 `cambio_contrasena_requerido`).
 *    Sin ningún canal registrado (o sin canal disponible) responde 403 `sin_canal_registrado`: debe
 *    pedir ayuda a la empresa. Así conocer la contraseña de la empresa y el documento de otro ya no basta.
 */
export default class EntrarConContrasena extends DomainAction<EntradaEntrarConContrasena, ResultadoEntrada> {
    readonly nombre = 'portal.entrar_con_contrasena'
    protected readonly camposEntradaOcultos = ['documento']

    #contrasenaCorrecta = false

    async execute(input: EntradaEntrarConContrasena, ctx: ContextoAccion) {
        const documento = normalizarDocumento(input.documento)
        const intento = await registrarIntento(claveDocumento(documento), input.ip)
        this.#contrasenaCorrecta = false
        try {
            return await super.execute(input, ctx)
        } finally {
            // La contraseña acertó aunque falte el código o no haya canal: no cuenta como fallo.
            if (this.#contrasenaCorrecta) await marcarIntentoExitoso(intento)
        }
    }

    protected async handle(input: EntradaEntrarConContrasena, t: Transaccion): Promise<ResultadoEntrada> {
        const documento = normalizarDocumento(input.documento)
        const empresaId = input.empresa_id ?? null
        t.fijarEmpresa(empresaId)

        const filtroEmpresa =
            empresaId === null
                ? ''
                : `AND EXISTS (SELECT 1 FROM core.servicios s
                                WHERE s.cliente_id = c.id AND s.empresa_id = ? AND s.estado <> 'retirado')`
        const buscados =
            documento === '' || documento === 'CF'
                ? null
                : await t.trx.rawQuery(
                      `SELECT c.id, c.nombre FROM core.clientes c
                        WHERE ${SQL_DOCUMENTO_CLIENTE} = ? ${filtroEmpresa}
                        ORDER BY c.id
                        LIMIT ${MAX_CANDIDATOS}`,
                      empresaId === null ? [documento] : [documento, empresaId],
                  )
        const candidatos = (buscados?.rows ?? []) as Candidato[]

        if (candidatos.length === 0) {
            await verificarSenuelo(input.contrasena)
            throw new CredencialesPortalInvalidas()
        }

        const aciertos: Array<{ cliente: Candidato; porDefecto: boolean }> = []
        let comparadas = 0
        for (const candidato of candidatos) {
            const propia = await contrasenaPropia(t.trx, Number(candidato.id))
            if (propia) {
                comparadas += 1
                if (await hash.verify(propia, input.contrasena)) {
                    aciertos.push({ cliente: candidato, porDefecto: false })
                }
            } else if (candidatos.length === 1) {
                const empresas = await empresasDelCliente(t.trx, Number(candidato.id), empresaId)
                const hashes = await hashesPorDefecto(t.trx, empresas)
                comparadas += hashes.length
                if (await coincideAlguno(hashes, input.contrasena)) {
                    aciertos.push({ cliente: candidato, porDefecto: true })
                }
            }
        }
        // Sin ninguna comparación (sin contraseña configurada, o documento repetido sin propias), la
        // respuesta tardaría menos y diría que el documento existe: se compara con el señuelo.
        if (comparadas === 0) await verificarSenuelo(input.contrasena)
        if (aciertos.length !== 1) {
            throw new CredencialesPortalInvalidas()
        }

        const { cliente, porDefecto } = aciertos[0]!
        const clienteId = Number(cliente.id)
        this.#contrasenaCorrecta = true
        t.fijarEntidad('cliente', clienteId)
        t.anotarAuditoria({ con_contrasena_por_defecto: porDefecto })

        if (porDefecto) return this.#pedirCodigo(input, t, clienteId, empresaId)

        t.identificarActor({ tipo: 'cliente', id: clienteId })
        const sesion = await abrirSesionPortal(t.trx, {
            clienteId,
            origen: 'contrasena',
            ip: input.ip,
        })
        return {
            token: sesion.token,
            entrada: {
                resultado: 'sesion',
                codigo: null,
                sesion: {
                    cliente: { nombre_parcial: nombreParcial(cliente.nombre) },
                    expira_en: sesion.expiraEn.toISO()!,
                    empresa_principal: await marcaDeEmpresa(
                        empresaId ?? (await empresaPrincipalDelCliente(clienteId, t.trx)),
                        t.trx,
                    ),
                    origen: 'contrasena',
                    debe_cambiar_contrasena: false,
                },
            },
        }
    }

    /**
     * Primera entrada con la contraseña de la empresa (PORTAL-4): el código va al correo o Telegram
     * registrado del cliente. El actor sigue siendo `sistema` hasta verificarlo.
     */
    async #pedirCodigo(
        input: EntradaEntrarConContrasena,
        t: Transaccion,
        clienteId: number,
        empresaId: number | null,
    ): Promise<ResultadoEntrada> {
        const solicitud = randomUUID()
        const expira = DateTime.utc().plus({ seconds: configAcceso().codigoVigenciaS })
        const emitido = await emitirCodigoAcceso(t, {
            clienteId,
            servicioId: null,
            ip: input.ip,
            solicitud,
            expira,
            proposito: 'contrasena_defecto',
            empresaId,
        })
        if (emitido.resultado === 'limite') throw new CodigosPrimeraEntradaAgotados(emitido.reintentarEnS)
        if (emitido.resultado === 'sin_destino') {
            const empresa = await leerEmpresa(
                t.trx,
                empresaId ?? (await empresaPrincipalDelCliente(clienteId, t.trx)),
            )
            throw new PrimeraEntradaSinCanal(empresa.nombre, emitido.registrado)
        }
        t.anotarAuditoria({ codigo_enviado_por: emitido.canal })
        return {
            token: null,
            entrada: {
                resultado: 'codigo_requerido',
                sesion: null,
                codigo: { solicitud, expira_en: expira.toISO()!, destino: emitido.destino },
            },
        }
    }
}

/**
 * 403 `sin_canal_registrado`: entró con la contraseña de la empresa y no hay a dónde enviarle el código
 * que confirma que es el titular (PORTAL-4). Solo se responde después de acertar la contraseña.
 */
export class PrimeraEntradaSinCanal extends Problema {
    constructor(empresa: string, registrado: boolean) {
        const nombre = empresa.trim() || 'la empresa'
        super(
            403,
            'sin_canal_registrado',
            'Pide ayuda para entrar',
            registrado
                ? `Es tu primera vez con la contraseña que te dio ${nombre}. Para confirmar que eres tú necesitamos ` +
                      `enviarte un código, pero ahora no podemos enviarlo. Comunícate con ${nombre} para que te ayuden a entrar.`
                : `Es tu primera vez con la contraseña que te dio ${nombre}. Para confirmar que eres tú te enviamos un ` +
                      `código a tu correo o Telegram, pero no tienes ninguno registrado. Comunícate con ${nombre} para que ` +
                      'registren tu correo o tu Telegram y vuelve a intentarlo.',
        )
    }
}

/** 429: ya se enviaron `PORTAL_CODIGO_MAX_HORA` códigos al cliente en la última hora. */
export class CodigosPrimeraEntradaAgotados extends Problema {
    constructor(readonly reintentarEnS: number) {
        const minutos = Math.max(1, Math.ceil(reintentarEnS / 60))
        super(
            429,
            'demasiadas_peticiones',
            'Demasiados códigos',
            `Ya te enviamos varios códigos en la última hora. Intenta de nuevo en ${minutos} minuto${
                minutos === 1 ? '' : 's'
            }.`,
        )
    }
}
