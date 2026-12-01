import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { verEmpresaCompleta } from '#core/empresas'
import { hoyFiscal } from '#fiscal/comun'
import { frasesVigentes } from '#fiscal/frases'
import { configuracionFel, estadoFel } from '#fiscal/fel/configuracion'
import { agenteRetenedorDe } from '#fiscal/agente_retenedor'

/**
 * «Empresa en un solo lugar» (tablero `PlanEmpresaConfig`, aprobado por el PM el 30 nov 2026; pedido 7
 * a la API): el estado de las 8 secciones de la página de una empresa y su avance («Lista para
 * facturar · 7 de 8»). Solo lectura; cada sección se edita en su endpoint de siempre.
 *
 * | Sección | Completa cuando | Si no |
 * | --- | --- | --- |
 * | `datos_marca` | NIT válido, razón social, nombre comercial y dirección fiscal | falta (bloquea) |
 * | `contacto_pago` | teléfono, WhatsApp o correo | falta |
 * | `regimen_impuestos` | régimen del ISR vigente (localización instalada) | falta (bloquea) |
 * | `frases` | alguna frase vigente | falta con FEL activa (bloquea); opcional sin FEL |
 * | `establecimientos` | algún establecimiento activo | falta con FEL activa (bloquea); opcional sin FEL |
 * | `factura_electronica` | certificador, credenciales probadas, establecimiento y NIT | falta (bloquea); opcional si la FEL está desactivada |
 * | `cuentas_bancarias` | alguna cuenta activa | opcional |
 * | `cajas` | alguna caja de cobros activa | falta |
 *
 * `lista_para_facturar` = ninguna sección que bloquea falta. `faltan[]` dice qué falta (campo y texto).
 * La marca de agente de retención del IVA va aparte (`agente_retencion_iva`, de `GET /fiscal/agente-retenedor`).
 */

export const SECCIONES_EMPRESA = [
    'datos_marca',
    'contacto_pago',
    'regimen_impuestos',
    'frases',
    'establecimientos',
    'factura_electronica',
    'cuentas_bancarias',
    'cajas',
] as const
export type SeccionEmpresa = (typeof SECCIONES_EMPRESA)[number]

export interface EstadoSeccion {
    seccion: SeccionEmpresa
    titulo: string
    estado: 'completa' | 'falta' | 'opcional'
    /** si falta, impide facturar */
    bloquea: boolean
    resumen: string
    faltan: Array<{ campo: string; texto: string }>
}

export interface ConfiguracionEmpresa {
    empresa_id: number
    nombre: string
    lista_para_facturar: boolean
    completas: number
    total: number
    secciones: EstadoSeccion[]
    agente_retencion_iva: {
        activo: boolean
        vigente_desde: string | null
        resolucion: { numero: string | null; fecha: string | null } | null
    }
}

const TITULOS: Record<SeccionEmpresa, string> = {
    datos_marca: 'Datos y marca',
    contacto_pago: 'Contacto y cómo pagar',
    regimen_impuestos: 'Régimen e impuestos',
    frases: 'Frases de la factura',
    establecimientos: 'Establecimientos',
    factura_electronica: 'Factura electrónica',
    cuentas_bancarias: 'Cuentas bancarias',
    cajas: 'Cajas y efectivo',
}

const TEXTOS_FEL: Record<string, string> = {
    proveedor: 'Elige el certificador',
    credenciales: 'Faltan las credenciales del certificador',
    credenciales_sin_probar: 'Prueba las credenciales del certificador',
    establecimiento: 'Falta un establecimiento activo',
    nit_emisor: 'El NIT de la empresa no es válido',
}

export async function configuracionEmpresa(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ConfiguracionEmpresa> {
    const empresa = await verEmpresaCompleta(empresaId, cliente)
    const hoy = hoyFiscal()
    const fel = await configuracionFel(empresaId, cliente)
    const felActiva = fel.modo !== 'desactivada'
    const secciones: EstadoSeccion[] = []
    const seccion = (
        s: SeccionEmpresa,
        faltan: EstadoSeccion['faltan'],
        opciones: { opcional?: boolean; bloquea?: boolean; resumen: string },
    ) =>
        secciones.push({
            seccion: s,
            titulo: TITULOS[s],
            estado: faltan.length === 0 ? 'completa' : opciones.opcional ? 'opcional' : 'falta',
            bloquea: faltan.length > 0 && !opciones.opcional && opciones.bloquea === true,
            resumen: opciones.resumen,
            faltan,
        })

    // 1. Datos y marca
    const datos: EstadoSeccion['faltan'] = []
    if (!empresa.nit) datos.push({ campo: 'nit', texto: 'Falta el NIT' })
    else if (empresa.nit_valido === false) datos.push({ campo: 'nit', texto: 'El NIT no es válido' })
    if (!empresa.razon_social) datos.push({ campo: 'razon_social', texto: 'Falta la razón social' })
    if (!empresa.nombre_comercial) {
        datos.push({ campo: 'nombre_comercial', texto: 'Falta el nombre comercial' })
    }
    if (!empresa.direccion_fiscal) {
        datos.push({ campo: 'direccion_fiscal', texto: 'Falta la dirección fiscal' })
    }
    seccion('datos_marca', datos, {
        bloquea: true,
        resumen: [empresa.razon_social ?? empresa.nombre_comercial, empresa.nit ? `NIT ${empresa.nit}` : null]
            .filter(Boolean)
            .join(' · '),
    })

    // 2. Contacto y cómo pagar
    const contacto: EstadoSeccion['faltan'] = []
    if (!empresa.telefono && !empresa.whatsapp && !empresa.correo) {
        contacto.push({ campo: 'telefono', texto: 'Falta un teléfono, WhatsApp o correo' })
    }
    seccion('contacto_pago', contacto, {
        resumen: [empresa.telefono, empresa.correo].filter(Boolean).join(' · ') || 'Sin contacto',
    })

    // 3. Régimen e impuestos
    const regimen: EstadoSeccion['faltan'] = []
    if (!empresa.regimen_isr) regimen.push({ campo: 'regimen_isr', texto: 'Falta el régimen del ISR' })
    let agente: ConfiguracionEmpresa['agente_retencion_iva'] = {
        activo: false,
        vigente_desde: null,
        resolucion: null,
    }
    try {
        const marca = await agenteRetenedorDe(empresaId, hoy, cliente)
        agente = { activo: marca.activo, vigente_desde: marca.desde, resolucion: marca.resolucion }
    } catch {
        // sin localización instalada: sin marca (la sección ya dice que falta el régimen)
    }
    seccion('regimen_impuestos', regimen, {
        bloquea: true,
        resumen: [empresa.regimen_isr, agente.activo ? 'agente de retención del IVA' : null]
            .filter(Boolean)
            .join(' · '),
    })

    // 4. Frases
    let frases = 0
    try {
        const vigentes = await frasesVigentes(empresaId, hoy, cliente)
        frases = vigentes.length
    } catch {
        frases = 0
    }
    seccion('frases', frases > 0 ? [] : [{ campo: 'frases', texto: 'No hay frases vigentes' }], {
        opcional: !felActiva,
        bloquea: true,
        resumen: `${frases} ${frases === 1 ? 'frase vigente' : 'frases vigentes'}`,
    })

    // 5. Establecimientos
    const establecimientos = Number(
        (
            (await cliente
                .from('fiscal.establecimientos')
                .where({ empresa_id: empresaId, activo: true })
                .count('* as n')
                .first()) as { n: string | number }
        ).n,
    )
    seccion(
        'establecimientos',
        establecimientos > 0 ? [] : [{ campo: 'establecimientos', texto: 'Falta un establecimiento activo' }],
        {
            opcional: !felActiva,
            bloquea: true,
            resumen: `${establecimientos} ${establecimientos === 1 ? 'activo' : 'activos'}`,
        },
    )

    // 6. Factura electrónica
    const estado = await estadoFel(empresaId, cliente)
    seccion(
        'factura_electronica',
        felActiva
            ? estado.faltantes.map((f) => ({ campo: f, texto: TEXTOS_FEL[f] ?? f }))
            : [{ campo: 'fel_modo', texto: 'La empresa no usa factura electrónica' }],
        {
            opcional: !felActiva,
            bloquea: true,
            resumen: felActiva
                ? `${fel.modo} · ${fel.proveedor ?? 'sin certificador'} · ${fel.ambiente}`
                : 'Desactivada',
        },
    )

    // 7. Cuentas bancarias
    const cuentas = Number(
        (
            (await cliente
                .from('billing.cuentas_bancarias')
                .where({ empresa_id: empresaId, activa: true })
                .count('* as n')
                .first()) as { n: string | number }
        ).n,
    )
    seccion(
        'cuentas_bancarias',
        cuentas > 0 ? [] : [{ campo: 'cuentas_bancarias', texto: 'Sin cuentas bancarias' }],
        {
            opcional: true,
            resumen: `${cuentas} ${cuentas === 1 ? 'cuenta' : 'cuentas'}`,
        },
    )

    // 8. Cajas y efectivo
    const cajas = Number(
        (
            (await cliente
                .from('ledger.cajas')
                .where({ empresa_id: empresaId, activa: true, tipo: 'cobros' })
                .count('* as n')
                .first()) as { n: string | number }
        ).n,
    )
    seccion('cajas', cajas > 0 ? [] : [{ campo: 'cajas', texto: 'Falta una caja de cobros' }], {
        resumen: `${cajas} ${cajas === 1 ? 'caja' : 'cajas'} de cobros`,
    })

    return {
        empresa_id: empresaId,
        nombre: empresa.nombre_comercial,
        lista_para_facturar: !secciones.some((s) => s.bloquea),
        completas: secciones.filter((s) => s.estado === 'completa').length,
        total: secciones.length,
        secciones,
        agente_retencion_iva: agente,
    }
}
