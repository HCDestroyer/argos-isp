import type { ServicioAaa } from './servicio.ts'

/**
 * RADIUS-9 (auditoría de seguridad dic-2026, `docs/seguridad/auditoria-2026-12/radius.md`): un NAS solo
 * autoriza y reporta accounting de los `user_ppp` de sus propios servicios.
 *
 * Quién pregunta: FreeRADIUS manda `X-Argos-Nas: %{client:shortname}` en cada llamada a `/aaa/*`
 * (`freeradius/sites-enabled/default`). El shortname es el del bloque `client` que aceptó el paquete
 * (`clients.d/router-<id>.conf`, `src/clientes/generar.ts`), o sea el que FreeRADIUS eligió por la IP de
 * origen y verificó con el secret. No se usa `NAS-IP-Address`: es un atributo que el propio NAS escribe y
 * un router registrado podría poner la IP de otro.
 *
 * Los clientes fijos de `clients.conf` (`localhost`, `mikrotik-lab`) no tienen shortname `router-<id>`:
 * no se comparan (los configura el administrador del servidor, no el panel).
 */

/** Cabecera con el shortname del cliente RADIUS (en minúsculas, como la entrega Node). */
export const CABECERA_NAS = 'x-argos-nas'

/** Motivo en el log, en `audit.red` y en el job (`contratos/accounting.md`). */
export const MOTIVO_NAS_DISTINTO = 'nas_distinto'

/** `router-<id>` → id; cualquier otra cosa (cliente fijo, cabecera ausente o rara) → null. */
export function routerDelNas(cabecera: string | string[] | undefined): number | null {
    const valor = Array.isArray(cabecera) ? cabecera[0] : cabecera
    if (!valor) return null
    const m = /^router-(\d{1,15})$/.exec(valor.trim())
    if (!m) return null
    const id = Number(m[1])
    return Number.isSafeInteger(id) && id > 0 ? id : null
}

/**
 * ¿Este NAS puede hablar por el servicio? Sí si es su router, si el router del servicio permite otros
 * NAS (`permitir_otros_nas`) o si el NAS no es un router del panel (null).
 */
export function nasPermitido(
    nasRouterId: number | null,
    registro: Pick<ServicioAaa, 'router_id' | 'permitir_otros_nas'>,
): boolean {
    if (nasRouterId === null) return true
    return nasRouterId === registro.router_id || registro.permitir_otros_nas
}

/**
 * `RADIUS_NAS_MODO` (la misma variable en la API): `rechazar` aplica RADIUS-9 (Access-Reject); `registrar`
 * no rechaza y solo encola el job `nas_distinto` para `audit.red` (`modo: registrar`). Sin la variable:
 * `registrar`, que nunca corta a nadie. `instalar.sh` pone `rechazar` en las instalaciones nuevas y
 * `argosisp actualizar` deja `registrar` en las que ya existían.
 */
export type ModoNas = 'registrar' | 'rechazar'

export function leerModoNas(valor: string | undefined): ModoNas {
    if (valor === undefined || valor === '') return 'registrar'
    if (valor !== 'registrar' && valor !== 'rechazar') throw new Error('RADIUS_NAS_MODO debe ser registrar o rechazar')
    return valor
}
