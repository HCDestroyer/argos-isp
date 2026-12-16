import type { Schema } from '@argosisp/contracts'
import { roles } from '../usuarios/datos'
import { meAdmin } from './sesiones'

/**
 * `GET /me` de usuarios con un solo rol base (`roles.base.json`, los permisos de `ROLES_BASE`
 * recortados al contrato): para probar qué ve cada rol en una pantalla (Inicio, tablero
 * `Dashboard1216Roles`). La sesión de los fixtures sigue siendo la del admin; lo que cambia es lo
 * que el panel muestra según los permisos del usuario.
 */
function meDeRol(rol: string, id: number, nombre: string): Schema<'Me'> {
    const base = roles.find(r => r.nombre === rol)
    if (!base) {
        throw new Error(`Rol base desconocido en los fixtures: ${rol}`)
    }
    return { ...meAdmin, id, nombre, email: `${rol}@argos.test`, roles: [rol], permisos: [...base.permisos] }
}

export const meContabilidad = meDeRol('contabilidad', 31, 'Carla Contreras')
export const meSoporte = meDeRol('soporte', 32, 'Sergio Pérez')
export const meLectura = meDeRol('lectura', 33, 'Lucía Lemus')
