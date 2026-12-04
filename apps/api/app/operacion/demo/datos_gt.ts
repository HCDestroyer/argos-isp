/**
 * Catálogos para `demo:operacion`: nombres, apellidos, localidades con coordenadas reales
 * aproximadas (centro del casco urbano) y colonias. Todo es ficticio: ninguna persona ni empresa
 * existe; los NIT y CUI se generan con dígito verificador válido pero al azar.
 */

export const NOMBRES_MUJER = [
    'María José',
    'Ana Lucía',
    'Sofía',
    'Gabriela',
    'Andrea',
    'Mónica',
    'Claudia',
    'Karla',
    'Lucía',
    'Rosa María',
    'Brenda',
    'Ingrid',
    'Lesly',
    'Mayra',
    'Sandra',
    'Verónica',
    'Wendy',
    'Yesenia',
    'Marisol',
    'Fernanda',
    'Alejandra',
    'Paola',
    'Silvia',
    'Elena',
    'Dulce María',
    'Heidy',
    'Evelyn',
    'Gladys',
    'Patricia',
    'Carmen',
    'Floridalma',
    'Glenda',
    'Jennifer',
    'Leticia',
    'Nidia',
    'Olga',
] as const

export const NOMBRES_HOMBRE = [
    'José Luis',
    'Carlos Enrique',
    'Juan Carlos',
    'Luis Fernando',
    'Jorge Alberto',
    'Mario',
    'Óscar',
    'Edgar',
    'Byron',
    'Erick',
    'Marvin',
    'Selvin',
    'Kevin',
    'Diego',
    'Pablo',
    'Rodrigo',
    'Héctor',
    'Julio César',
    'Otto',
    'Rony',
    'Wilson',
    'Hugo',
    'Fredy',
    'Estuardo',
    'Manuel',
    'Francisco',
    'Gerson',
    'Alex',
    'Walter',
    'Edwin',
    'Allan',
    'Cristian',
    'Daniel',
    'Josué',
    'Rubén',
    'Sergio',
] as const

export const APELLIDOS = [
    'López',
    'García',
    'Pérez',
    'González',
    'Hernández',
    'Rodríguez',
    'Morales',
    'Martínez',
    'Castillo',
    'Ramírez',
    'Méndez',
    'Juárez',
    'Ruiz',
    'Gómez',
    'Díaz',
    'Reyes',
    'Cruz',
    'Mejía',
    'Orellana',
    'Barrios',
    'Estrada',
    'Cifuentes',
    'Monterroso',
    'Sandoval',
    'Aguilar',
    'Recinos',
    'Velásquez',
    'Chávez',
    'Ajú',
    'Xicará',
    'Cuxil',
    'Tzoc',
    'Coyoy',
    'Batz',
    'Sicán',
    'Pirir',
    'Chicol',
    'Toj',
    'Escobar',
    'Quiñónez',
    'Solares',
    'Paz',
    'De León',
    'Fuentes',
    'Galindo',
    'Marroquín',
    'Samayoa',
] as const

export const GIROS_EMPRESA = [
    ['Farmacia', ['La Esperanza', 'San Judas', 'El Buen Pastor', 'Santa Clara', 'Del Pueblo']],
    ['Ferretería', ['El Martillo', 'La Llave', 'San José', 'El Constructor', 'Central']],
    ['Panadería', ['La Espiga', 'El Trigal', 'San Martín', 'Doña Tere']],
    ['Distribuidora', ['El Quetzal', 'Del Valle', 'La Ceiba', 'Los Volcanes', 'Mayapán']],
    ['Colegio', ['Mixto Bethel', 'Santa Teresita', 'Liceo Cristiano', 'El Shaddai', 'Bilingüe Galileo']],
    ['Clínica', ['Médica Familiar', 'Dental Sonrisas', 'San Rafael', 'Pediátrica Ángeles']],
    ['Restaurante', ['El Fogón', 'Doña Chepita', 'La Cabaña', 'Los Cebollines del Sur']],
    ['Hotel', ['Posada del Ángel', 'Casa Volcán', 'El Mirador', 'Villa Colonial']],
    ['Agencia', ['de Viajes Maya', 'de Seguros Quetzal', 'Contable Asesores']],
    ['Taller', ['Mecánico El Rápido', 'de Motos Hermanos Pérez', 'Electro Servicio']],
    ['Café Internet', ['La Red', 'Ciber Zona', 'Click']],
    ['Supermercado', ['La Económica', 'El Ahorro', 'Mi Despensa']],
] as const

export const FORMAS_SOCIEDAD = ['Sociedad Anónima', 'S.A.', 'y Compañía Limitada'] as const

/** Localidad con su centro (lat, lon), departamento (código del CUI) y colonias. */
export interface Localidad {
    zona: string
    municipio: string
    departamento: string
    /** dos dígitos de departamento para el CUI (01 Guatemala … 22) */
    depto_cui: string
    /** dos dígitos de municipio dentro del departamento */
    muni_cui: string
    lat: number
    lon: number
    colonias: readonly string[]
    /** prefijo de teléfono fijo plausible */
    telefono_fijo: string
}

/** Las 8 zonas de la empresa principal (región central). */
export const LOCALIDADES: readonly Localidad[] = [
    {
        zona: 'Zona 18',
        municipio: 'Guatemala',
        departamento: 'Guatemala',
        depto_cui: '01',
        muni_cui: '01',
        lat: 14.656,
        lon: -90.487,
        colonias: [
            'Colonia El Limón',
            'Paraíso I',
            'Lavarreda',
            'Kennedy',
            'San Rafael',
            'Maya',
            'Atlántida',
        ],
        telefono_fijo: '22',
    },
    {
        zona: 'Mixco',
        municipio: 'Mixco',
        departamento: 'Guatemala',
        depto_cui: '01',
        muni_cui: '08',
        lat: 14.6333,
        lon: -90.6064,
        colonias: [
            'Colonia El Milagro',
            'Lo de Coy',
            'Primero de Julio',
            'Belencito',
            'Ciudad San Cristóbal',
            'El Naranjo',
        ],
        telefono_fijo: '24',
    },
    {
        zona: 'Villa Nueva',
        municipio: 'Villa Nueva',
        departamento: 'Guatemala',
        depto_cui: '01',
        muni_cui: '15',
        lat: 14.5269,
        lon: -90.5875,
        colonias: ['Ciudad Peronia', 'Mario Alioto', 'Alameda Norte', 'Bárcenas', 'El Zarzal', 'Enriqueta'],
        telefono_fijo: '66',
    },
    {
        zona: 'San Miguel Petapa',
        municipio: 'San Miguel Petapa',
        departamento: 'Guatemala',
        depto_cui: '01',
        muni_cui: '17',
        lat: 14.5017,
        lon: -90.5583,
        colonias: [
            'Villa Hermosa',
            'Prados de Villa Hermosa',
            'Los Álamos',
            'Valles de María',
            'Ciudad Real',
        ],
        telefono_fijo: '66',
    },
    {
        zona: 'Amatitlán',
        municipio: 'Amatitlán',
        departamento: 'Guatemala',
        depto_cui: '01',
        muni_cui: '14',
        lat: 14.4874,
        lon: -90.6152,
        colonias: ['Barrio La Cruz', 'Colonia Llano de Ánimas', 'Mexicanos', 'El Rosario', 'Los Pinos'],
        telefono_fijo: '66',
    },
    {
        zona: 'Chimaltenango',
        municipio: 'Chimaltenango',
        departamento: 'Chimaltenango',
        depto_cui: '04',
        muni_cui: '01',
        lat: 14.6611,
        lon: -90.8194,
        colonias: [
            'Colonia Hunapú',
            'San Antonio',
            'Bethania',
            'El Esfuerzo',
            'Las Rosas',
            'Quintas Los Aposentos',
        ],
        telefono_fijo: '78',
    },
    {
        zona: 'Antigua Guatemala',
        municipio: 'Antigua Guatemala',
        departamento: 'Sacatepéquez',
        depto_cui: '03',
        muni_cui: '01',
        lat: 14.5586,
        lon: -90.7295,
        colonias: ['San Felipe de Jesús', 'Jocotenango', 'San Pedro Las Huertas', 'Santa Ana', 'El Panorama'],
        telefono_fijo: '78',
    },
    {
        zona: 'Escuintla',
        municipio: 'Escuintla',
        departamento: 'Escuintla',
        depto_cui: '05',
        muni_cui: '01',
        lat: 14.305,
        lon: -90.785,
        colonias: ['Colonia Las Flores', 'El Recreo', 'Hunapú', 'La Ilusión', 'Barrio El Calvario'],
        telefono_fijo: '78',
    },
]

/** Zonas de la segunda empresa (`--empresas 2`): una operación pequeña en Alta Verapaz. */
export const LOCALIDADES_SEGUNDA: readonly Localidad[] = [
    {
        zona: 'Cobán',
        municipio: 'Cobán',
        departamento: 'Alta Verapaz',
        depto_cui: '16',
        muni_cui: '01',
        lat: 15.4703,
        lon: -90.3708,
        colonias: [
            'Barrio San Marcos',
            'Colonia Magdalena',
            'La Libertad',
            'Chichochoc',
            'Barrio Santo Domingo',
        ],
        telefono_fijo: '79',
    },
    {
        zona: 'San Pedro Carchá',
        municipio: 'San Pedro Carchá',
        departamento: 'Alta Verapaz',
        depto_cui: '16',
        muni_cui: '02',
        lat: 15.4772,
        lon: -90.3125,
        colonias: ['Barrio San Antonio', 'Colonia El Esfuerzo', 'Chamil', 'Barrio Santa Ana'],
        telefono_fijo: '79',
    },
]

/** Calle y número a la guatemalteca: «4a. calle 3-20». */
export function calleGt(n: number, m: number, k: number): string {
    const tipo = n % 2 === 0 ? 'calle' : 'avenida'
    return `${(n % 14) + 1}a. ${tipo} ${(m % 30) + 1}-${String((k % 89) + 10).padStart(2, '0')}`
}

/** NIT con dígito verificador válido para un cuerpo numérico. */
export function nitConVerificador(cuerpo: number): string {
    const digitos = String(cuerpo)
    let factor = digitos.length + 1
    let total = 0
    for (const c of digitos) {
        total += Number(c) * factor
        factor -= 1
    }
    const v = (11 - (total % 11)) % 11
    return `${digitos}${v === 10 ? 'K' : v}`
}

/**
 * CUI (DPI) de 13 dígitos: 8 de correlativo, 1 verificador (módulo 11 sobre los 8; se reintenta
 * con otro correlativo si sale 10) y 4 de departamento y municipio.
 */
export function cuiValido(correlativo: number, localidad: Localidad): string {
    for (let c = correlativo; ; c++) {
        const cuerpo = String(c % 100_000_000).padStart(8, '0')
        let total = 0
        for (let i = 0; i < 8; i++) total += Number(cuerpo[i]) * (i + 2)
        const v = total % 11
        if (v === 10) continue
        return `${cuerpo}${v}${localidad.depto_cui}${localidad.muni_cui}`
    }
}
