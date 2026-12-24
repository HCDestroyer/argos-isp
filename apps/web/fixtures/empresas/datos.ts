import type { Schema } from '@argosisp/contracts'

/**
 * Empresas (NIT) de la instalación (`contratos/multiempresa.md`). Dos activas para probar el
 * selector, la ficha agrupada y el cobro repartido: la 1 (principal, la de siempre) y Fibra del Sur.
 * Los mismos `EmpresaResumen` van en `auth/me.admin.json` (alcance global) y la 1 sola en
 * `auth/me.cajero.json`.
 */
const creado = '2026-09-01T15:00:00.000Z'

export const empresas: Schema<'EmpresaGrupo'>[] = [
    {
        id: 1,
        nit: '1234567-8',
        razon_social: 'ARGOSNET, SOCIEDAD ANONIMA',
        nombre_comercial: 'ArgosNet',
        direccion_fiscal: '6a avenida 12-30, zona 1',
        municipio: 'Guatemala',
        departamento: 'Guatemala',
        telefono: '2200-1000',
        telefono_alterno: null,
        whatsapp: '5555-1000',
        correo: 'cobros@argosnet.gt',
        sitio_web: null,
        horario: 'Lunes a viernes de 8:00 a 17:00',
        instrucciones_pago: null,
        url_corte: null,
        color_marca: null,
        regimen_isr: 'sujeto_pagos_trimestrales',
        codigo_establecimiento: 1,
        pais: 'GT',
        logo_url: null,
        logo_tipo: null,
        activa: true,
        principal: true,
        // como la API: derivado del módulo 11 (este NIT de ejemplo no cuadra)
        nit_valido: false,
        es_demo: false,
        demo_cargada_en: null,
        version: 3,
        created_at: creado,
        updated_at: creado,
    },
    {
        id: 2,
        nit: '7788990-1',
        razon_social: 'FIBRA DEL SUR, SOCIEDAD ANONIMA',
        nombre_comercial: 'Fibra del Sur',
        direccion_fiscal: 'Calzada Aguilar Batres 35-12, zona 12',
        municipio: 'Villa Nueva',
        departamento: 'Guatemala',
        telefono: '6600-2000',
        telefono_alterno: null,
        whatsapp: null,
        correo: 'pagos@fibradelsur.gt',
        sitio_web: null,
        horario: null,
        instrucciones_pago: null,
        url_corte: null,
        color_marca: null,
        regimen_isr: 'pequeno_contribuyente',
        codigo_establecimiento: 1,
        pais: 'GT',
        logo_url: null,
        logo_tipo: null,
        activa: true,
        principal: false,
        nit_valido: false,
        es_demo: false,
        demo_cargada_en: null,
        version: 1,
        created_at: creado,
        updated_at: creado,
    },
]

/**
 * Empresa de demostración (`demo:operacion --empresa-demo`, PR #493 de A6): `es_demo` y
 * `demo_cargada_en` son de solo lectura. No está en `empresas` para no cambiar las pruebas de dos
 * empresas: la agregan `agregarEmpresaDemoFixture()` (Vitest) o la clave `CLAVE_EMPRESA_DEMO` de
 * `localStorage` (Playwright). NIT de ficción como los de la demo (`99…`, 12 caracteres, módulo 11).
 */
export const empresaDemo: Schema<'EmpresaGrupo'> = {
    id: 3,
    nit: '99104410001-1',
    razon_social: 'CONECTA ALTIPLANO, SOCIEDAD ANONIMA',
    nombre_comercial: 'Conecta Altiplano · Demo',
    direccion_fiscal: '4a calle 7-21, zona 1',
    municipio: 'Quetzaltenango',
    departamento: 'Quetzaltenango',
    telefono: null,
    telefono_alterno: null,
    whatsapp: null,
    correo: 'cobros@argos-demo.invalid',
    sitio_web: null,
    horario: null,
    instrucciones_pago: null,
    url_corte: null,
    color_marca: null,
    regimen_isr: 'sujeto_pagos_trimestrales',
    codigo_establecimiento: 1,
    pais: 'GT',
    logo_url: null,
    logo_tipo: null,
    activa: true,
    principal: false,
    nit_valido: true,
    es_demo: true,
    demo_cargada_en: '2026-12-23T18:40:00.000Z',
    version: 1,
    created_at: '2026-12-23T17:55:00.000Z',
    updated_at: '2026-12-23T18:40:00.000Z',
}

/** `EmpresaResumen` de una empresa (lo que trae `GET /me`). */
export function resumenEmpresa(empresa: Schema<'EmpresaGrupo'>): Schema<'EmpresaResumen'> {
    return { id: empresa.id, nombre_comercial: empresa.nombre_comercial, nit: empresa.nit, logo_url: empresa.logo_url, es_demo: empresa.es_demo }
}
