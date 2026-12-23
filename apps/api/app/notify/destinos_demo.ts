import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Destinos de demostración: teléfonos y correos que **nunca** son de una persona real, para los
 * datos inventados de `demo:operacion` (pedido del PM vía Iris, 23 dic 2026). Pasan las
 * validaciones de Argos (`normalizarTelefono`, el email de VineJS) para que la demo se vea como
 * una operación de verdad, y notify los reconoce para no mandar nada a un servidor real.
 *
 * Teléfonos: los rangos que Ofcom (el regulador del Reino Unido) reserva **para ficción** («TV,
 * film and radio drama numbers»): nunca se asignan a un abonado, así que un WhatsApp o un SMS a
 * ellos no llega a nadie. Guatemala no tiene un rango así: el plan de numeración de la SIT asigna
 * todos los bloques de 8 dígitos que empiezan con 2 a 7 (los únicos que acepta
 * `#core/telefonos`), así que cualquier número guatemalteco inventado puede ser de alguien. Un
 * `+44` en una operación de Guatemala además salta a la vista: es de demo. Argos los guarda en
 * forma internacional (`+447700900123`).
 *
 * Correos: el TLD `.invalid` (RFC 2606 §2 y RFC 6761 §6.4): ningún resolvedor lo resuelve, así que
 * ningún servidor de correo puede entregarlo.
 */

/**
 * Bloques de 1 000 números de ficción de Ofcom, sin el `+44` (los 9 o 10 dígitos que van antes de
 * los 3 últimos). El primero es el de móviles (07700 900000–900999); los demás son geográficos
 * (Londres 020 7946 0xxx, Leeds, Sheffield, Nottingham, Leicester, Bristol, Reading, Birmingham,
 * Edinburgh, Glasgow, Liverpool, Manchester y el código sin área 01632 960xxx).
 */
export const BLOQUES_TELEFONO_DEMO = [
    '7700900',
    '2079460',
    '1134960',
    '1144960',
    '1154960',
    '1164960',
    '1174960',
    '1184960',
    '1214960',
    '1314960',
    '1414960',
    '1514960',
    '1614960',
    '1632960',
] as const

/** Números distintos que caben en los bloques (después se repiten). */
export const CAPACIDAD_TELEFONOS_DEMO = BLOQUES_TELEFONO_DEMO.length * 1000

/** Dominio de los correos inventados (TLD reservado `.invalid`). */
export const DOMINIO_CORREO_DEMO = 'argos-demo.invalid'

const TELEFONO_DEMO = new RegExp(`^44(${BLOQUES_TELEFONO_DEMO.join('|')})\\d{3}$`)

/** El `n`-ésimo número de ficción (`+447700900000`, `+447700900001`…); se repite pasada la capacidad. */
export function telefonoDemo(n: number): string {
    const k =
        ((Math.trunc(n) % CAPACIDAD_TELEFONOS_DEMO) + CAPACIDAD_TELEFONOS_DEMO) % CAPACIDAD_TELEFONOS_DEMO
    return `+44${BLOQUES_TELEFONO_DEMO[Math.floor(k / 1000)]}${String(k % 1000).padStart(3, '0')}`
}

/** El teléfono está en un rango de ficción (con o sin `+`, `00`, espacios o guiones). */
export function esTelefonoDemo(valor: string | null | undefined): boolean {
    if (!valor) return false
    let digitos = valor.replace(/[^\d+]/g, '')
    if (digitos.startsWith('+')) digitos = digitos.slice(1)
    else if (digitos.startsWith('00')) digitos = digitos.slice(2)
    else return false
    return TELEFONO_DEMO.test(digitos)
}

/**
 * El correo es del TLD reservado `.invalid` (RFC 2606 / RFC 6761): ningún servidor lo entrega. Solo
 * ese TLD: `example.com` y `.test` se usan en pruebas y configuraciones de laboratorio con otro fin.
 */
export function esCorreoDemo(valor: string | null | undefined): boolean {
    if (!valor) return false
    const arroba = valor.lastIndexOf('@')
    if (arroba < 0) return false
    const dominio = valor
        .slice(arroba + 1)
        .trim()
        .toLowerCase()
        .replace(/\.$/, '')
    return dominio.split('.').at(-1) === 'invalid'
}

/** Host de un servidor de correo de laboratorio: nadie fuera de la máquina recibe nada. */
export function smtpDeLaboratorio(host: string | null | undefined): boolean {
    if (!host) return true
    const h = host
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, '')
    return (
        h === 'localhost' ||
        h === '::1' ||
        /^127\./.test(h) ||
        h.endsWith('.localhost') ||
        /(^|[-.])(mailpit|mailhog)([-.]|$)/.test(h)
    )
}

/**
 * Motivo para no entregar un envío a un destino de demostración, o null si puede salir. Lo usa
 * `EnviarNotificacion` antes de llamar al canal (queda `omitido` con este motivo):
 *
 * - **Correo** a un dominio reservado con un servidor SMTP que no es de laboratorio: no se manda
 *   (rebotaría en un servidor real). Con Mailpit o `localhost` sí sale, para ver la demo.
 * - **WhatsApp** (por Iris) de un cliente cuyos teléfonos son todos de ficción: Argos no le pide
 *   el aviso a Iris (Iris toma el número de su copia del cliente).
 */
export async function motivoDestinoDemo(
    cliente: QueryClientContract,
    envio: { canal: string; destino: string; cliente_id: number | null; empresa_id: number | null },
    hostSmtp: () => Promise<string | null>,
): Promise<string | null> {
    if (envio.canal === 'correo' && esCorreoDemo(envio.destino)) {
        if (!smtpDeLaboratorio(await hostSmtp())) {
            return 'Correo de demostración (dominio reservado): no se manda a un servidor real'
        }
        return null
    }
    if (envio.canal === 'whatsapp' && envio.cliente_id !== null) {
        const fila = (await cliente
            .from('core.clientes')
            .where('id', envio.cliente_id)
            .select('telefono', 'movil')
            .first()) as { telefono: string | null; movil: string | null } | null
        const numeros = [fila?.telefono, fila?.movil].filter((x): x is string => Boolean(x?.trim()))
        if (numeros.length > 0 && numeros.every((x) => esTelefonoDemo(x))) {
            return 'Teléfono de demostración (rango de ficción): no se pide el aviso a Iris'
        }
    }
    return null
}
