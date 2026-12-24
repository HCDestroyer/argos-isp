import type { Schema } from '@argosisp/contracts'
import { deducirTipoDocumento, limpiarDocumento, nitValido } from '~/utils/documentoFiscal'

type Cliente = Schema<'Cliente'>

interface Semilla {
    nombre: string
    tipo?: Cliente['tipo']
    nit?: string
    fiscal?: string
    zona: number | null
    canal?: Cliente['canal_preferido']
}

/**
 * Responsable de pago (A1, día 4): Carlos Enrique Monterroso (10) paga por Andrea Paola Gómez
 * (12, suspendida) y Silvia Patricia Orellana (17, limitada). Un solo nivel.
 */
const RESPONSABLES: Record<number, number> = { 12: 10, 17: 10 }

/** Clientes de ejemplo; el id es la posición + 1. Los ids 1 a 6 tienen la historia más completa. */
const semillas: Semilla[] = [
    { nombre: 'María José Pérez López', nit: '1234567-8', zona: 1 },
    { nombre: 'Juan Carlos Ramírez', nit: 'CF', zona: 1, canal: 'telegram' },
    { nombre: 'Comercial El Progreso, S.A.', tipo: 'empresa', nit: '4567890-1', fiscal: 'COMERCIAL EL PROGRESO, SOCIEDAD ANONIMA', zona: 2 },
    { nombre: 'Ana Lucía Morales', nit: '2984561320101', zona: 3 },
    { nombre: 'Pedro Antonio Xicará', nit: '7788990-K', zona: 2, canal: 'whatsapp' },
    { nombre: 'Farmacia La Bendición', tipo: 'empresa', nit: '9081726-3', fiscal: 'FARMACIA LA BENDICION', zona: 4 },
    { nombre: 'Rosa Elena Cifuentes', zona: 1 },
    { nombre: 'Luis Fernando Ajú', nit: '5566778-2', zona: 3 },
    { nombre: 'Gabriela Sofía Herrera', zona: 4 },
    { nombre: 'Carlos Enrique Monterroso', nit: 'CF', zona: 2 },
    { nombre: 'Hotel Posada del Valle', tipo: 'empresa', nit: '3344556-7', fiscal: 'INVERSIONES POSADA DEL VALLE, S.A.', zona: 1 },
    { nombre: 'Andrea Paola Gómez', zona: 3 },
    { nombre: 'José Manuel Tzul', nit: '6677889-0', zona: 4 },
    { nombre: 'Claudia Marisol Barrios', zona: null },
    { nombre: 'Ferretería San José', tipo: 'empresa', nit: '1122334-5', fiscal: 'FERRETERIA SAN JOSE', zona: 2 },
    { nombre: 'Mario Alberto Cojtí', zona: 1 },
    { nombre: 'Silvia Patricia Orellana', nit: 'CF', zona: 3 },
    { nombre: 'Kevin Alexander Choc', zona: 4 },
    { nombre: 'Lucía Fernanda Quemé', zona: 2 },
    { nombre: 'Colegio Mixto Esperanza', tipo: 'empresa', nit: '8899001-6', fiscal: 'ASOCIACION EDUCATIVA ESPERANZA', zona: 3 },
    { nombre: 'Byron Estuardo Sical', zona: 1 },
    { nombre: 'Karla Beatriz Fuentes', zona: 4 },
    { nombre: 'Óscar Rolando Pineda', nit: '2233445-9', zona: 2 },
    { nombre: 'Dulce María Toj', zona: 3 },
    { nombre: 'Taller Mecánico Hermanos Ruiz', tipo: 'empresa', nit: '5544332-1', fiscal: 'TALLER HERMANOS RUIZ', zona: 4 },
    { nombre: 'Walter Isaías Coc', zona: 1 },
    { nombre: 'Heidy Johana Velásquez', zona: 2 },
    { nombre: 'Edgar Leonel Batz', zona: null },
    // Iris 0.14.1: otra empresa con el NIT del Hotel Posada del Valle (11), también verificado: la
    // revisión de titular empresa con varios candidatos elige entre las dos.
    { nombre: 'Hotel Posada del Valle, sucursal Antigua', tipo: 'empresa', nit: '3344556-7', fiscal: 'INVERSIONES POSADA DEL VALLE, S.A.', zona: 1 },
]

function telefono(indice: number): string {
    return `5${String(5012000 + indice * 731).padStart(7, '0')}`
}

function correo(nombre: string): string {
    const base = nombre
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z ]/g, '')
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .join('.')
    return `${base}@correo.gt`
}

/**
 * Datos fiscales como los deja la migración de la localización fiscal (A1, fase 1): el tipo se
 * deduce del número y lo que no pasa el dígito verificador se conserva con `nit_cui_invalido`.
 * Varios NIT de ejemplo no cuadran con el módulo 11: así se ve el aviso «por corregir».
 */
function datosFiscales(nit: string | undefined, indice: number): Pick<Cliente, 'tipo_documento_fiscal' | 'nit_cui_invalido' | 'pais_fiscal' | 'agente_retencion_iva' | 'sector_publico'> {
    const tipo = deducirTipoDocumento(nit)
    const invalido = tipo === null && nit !== undefined && !nitValido(limpiarDocumento(nit))
    return {
        tipo_documento_fiscal: tipo ?? 'nit',
        nit_cui_invalido: invalido,
        pais_fiscal: 'GT',
        // Comercial El Progreso retiene IVA; el colegio es del sector público.
        agente_retencion_iva: indice === 2,
        sector_publico: indice === 19,
    }
}

/**
 * Como la API (Iris 0.15.1, A57): un dato de contacto cuenta como registrado si tiene valor y no llegó sin
 * confirmar desde Iris; las semillas no traen datos sin confirmar.
 */
export function contactosRegistrados(c: Pick<Cliente, 'telefono' | 'movil' | 'email'>): Cliente['contactos_registrados'] {
    return { telefono: Boolean(c.telefono), movil: Boolean(c.movil), email: Boolean(c.email) }
}

/** Código estable del cliente como lo deriva la API del id (`core.codigo_cliente`): `C-000455`. */
export function codigoCliente(id: number): string {
    return `C-${String(id).padStart(6, '0')}`
}

/**
 * NIT verificado en el panel (Iris 0.14.1, `POST /clientes/:id/verificar-nit`) por la administradora
 * (usuario 1): solo estas empresas cuentan como titular existente por NIT en el cambio de titular.
 * Comercial El Progreso (3) tiene un NIT válido sin verificar, para probar «Verificar NIT».
 */
export const NIT_VERIFICADOS: Record<number, string> = {
    11: '2026-10-05T17:45:00.000Z',
    29: '2026-10-06T14:10:00.000Z',
}

/** Usuario que verificó los NIT de las semillas (`me.admin.json`). */
export const VERIFICADOR_NIT = { id: 1, nombre: 'Ana Administradora' }

/** Cliente importado de Mikrowisp (con un pago histórico en `facturacion/datos.ts`). */
export const CLIENTE_IMPORTADO = 8

export const clientes: Cliente[] = semillas.map((semilla, indice) => {
    const id = indice + 1
    const creado = new Date(Date.UTC(2026, 8, 1 + indice, 16, 30)).toISOString()
    const contacto = {
        email: indice % 5 === 3 ? null : correo(semilla.nombre),
        telefono: telefono(indice),
        movil: indice % 3 === 0 ? telefono(indice + 100) : null,
    }
    return {
        id,
        // Como la API: `C-` + id con seis dígitos (lo pone la base al insertar)
        codigo: codigoCliente(id),
        codigo_externo: null,
        nombre: semilla.nombre,
        tipo: semilla.tipo ?? 'persona',
        nit_cui: semilla.nit ?? null,
        ...datosFiscales(semilla.nit, indice),
        nombre_fiscal: semilla.fiscal ?? (semilla.nit && semilla.nit !== 'CF' ? semilla.nombre.toUpperCase() : null),
        direccion_fiscal: semilla.nit && semilla.nit !== 'CF' ? `${3 + indice} calle ${indice + 1}-${20 + indice}, zona ${(indice % 18) + 1}` : null,
        ...contacto,
        contactos_registrados: contactosRegistrados(contacto),
        direccion: `Lote ${indice + 4}, sector ${String.fromCharCode(65 + (indice % 6))}`,
        // Pedido A12 de Iris: la API siempre lo envía; null hasta que alguien lo escriba.
        referencia: null,
        coordenadas: indice % 4 === 0 ? `14.${6300 + indice * 7},-90.${5000 + indice * 11}` : null,
        zona_id: semilla.zona,
        // El cliente 8 vino del importador (A6): su id de Mikrowisp queda aquí.
        campos_personalizados: id === CLIENTE_IMPORTADO ? { mikrowisp_id: '1042' } : {},
        canal_preferido: semilla.canal ?? 'correo',
        telegram_chat_id: semilla.canal === 'telegram' ? `70012${indice}` : null,
        // Como la API: siempre vienen; null si paga él mismo.
        responsable_pago_id: RESPONSABLES[id] ?? null,
        responsable_pago_nombre: RESPONSABLES[id] ? (semillas[(RESPONSABLES[id] ?? 0) - 1]?.nombre ?? null) : null,
        // Lealtad: sin referidor y sin códigos propios (los crea la API con el primer servicio)
        referido_por_id: null,
        referido_empresa_id: null,
        codigos_referido: [],
        // Como la API: null sin verificar (Iris 0.14.1)
        nit_verificado_en: NIT_VERIFICADOS[id] ?? null,
        nit_verificado_por: NIT_VERIFICADOS[id] ? VERIFICADOR_NIT.id : null,
        nit_verificado_por_nombre: NIT_VERIFICADOS[id] ? VERIFICADOR_NIT.nombre : null,
        // Como la API (`core.ids_externos`): el 8 vino de Mikrowisp; los demás se crearon en Argos.
        externo: id === CLIENTE_IMPORTADO ? { sistema: 'mikrowisp', id: '1042' } : null,
        version: 1,
        created_at: creado,
        updated_at: creado,
    }
})
