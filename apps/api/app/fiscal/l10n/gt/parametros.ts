import type { DefinicionParametro } from '#fiscal/localizacion'

/**
 * Catálogo de parámetros GT de `gt-2026.1` (contrato §5). Cada valor cita la investigación del
 * líder (`inv. X.n`, con el artículo cuando lo hay) y su confianza. Lo NO VERIFICADO no trae valor:
 * el cálculo que lo necesite responde 422 `parametro_sin_confirmar` hasta que el contador lo llene.
 *
 * Representación de los valores (jsonb):
 *  - `porcentaje`: string decimal en por ciento ("12.00" = 12 %; "0.05" = 0.05 %).
 *  - `monto`: string con 2 decimales, en quetzales ("2500.00").
 *  - `entero`, `bool`: número y booleano JSON. `fecha`: "YYYY-MM-DD". `texto` y `enum`: string.
 *  - `json`: objeto o lista; un valor nuevo debe tener la misma forma que el del paquete.
 *
 * `vigente_desde`: 2013-01-01 (contrato §11.2) salvo que la fuente cite la fecha del cambio
 * (tasas transitorias del ISR, límite del pequeño contribuyente de 2026). Nada se calcula antes de
 * `inicio_libros`, así que esa fecha base no reescribe documentos de otro sistema.
 */

/** Fecha base de los valores del paquete (contrato §11.2). */
export const DESDE_PAQUETE = '2013-01-01'

const v = (valor: DefinicionParametro['valores'][number]['valor'], vigente_desde = DESDE_PAQUETE) => [
    { vigente_desde, valor },
]

export const REGIMENES_GT = ['utilidades', 'opcional_simplificado', 'pequeno_contribuyente'] as const
export type RegimenGt = (typeof REGIMENES_GT)[number]

export const PARAMETROS_GT: readonly DefinicionParametro[] = [
    {
        clave: 'moneda',
        tipo: 'enum',
        alcance: 'N',
        opciones: ['GTQ'],
        descripcion: 'Moneda funcional: las cuentas se llevan en quetzales',
        fuente: 'inv. B.4 (Código de Comercio, art. 369)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v('GTQ'),
    },
    {
        clave: 'ejercicio',
        tipo: 'json',
        alcance: 'N',
        descripcion: 'Ejercicio fiscal y contable: del 1 de enero al 31 de diciembre (MM-DD)',
        fuente: 'inv. A.2 (LAT, art. 37); B.2',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v({ inicio: '01-01', fin: '12-31' }),
    },
    {
        clave: 'inicio_libros',
        tipo: 'fecha',
        alcance: 'E',
        descripcion:
            'Desde cuándo ArgosIsp es el libro oficial de la empresa. Lo fija el instalador con la fecha de instalación; antes de ella no se calculan libros de IVA ni declaraciones',
        fuente: 'diseño (contrato §11.5)',
        confianza: 'diseno',
        confirmar_contador: false,
        valores: [],
    },
    {
        clave: 'tipo_cambio_fuente',
        tipo: 'texto',
        alcance: 'G',
        descripcion:
            'Fuente del tipo de cambio de referencia: servicio web del Banguat (TipoCambioDia). Hora de publicación y días sin publicación: confirmar con contador',
        fuente: 'inv. B.4 (Banguat, TipoCambioDia)',
        confianza: 'media',
        confirmar_contador: true,
        valores: v('banguat_tipo_cambio_dia'),
    },
    {
        clave: 'iva_incluido',
        tipo: 'bool',
        alcance: 'N',
        descripcion: 'El IVA va incluido en el precio de venta y en facturas y notas',
        fuente: 'inv. A.1 (Ley IVA, arts. 10 y 32)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v(true),
    },
    {
        clave: 'regimen',
        tipo: 'enum',
        alcance: 'E',
        opciones: ['utilidades', 'opcional_simplificado', 'pequeno_contribuyente'],
        descripcion:
            'Régimen de la empresa. Sin indicación la SAT inscribe en el régimen sobre utilidades. Se cambia solo con POST /fiscal/regimen: rige el 1 de enero, con aviso a la SAT en diciembre',
        fuente: 'inv. A.2 (LAT, arts. 14, 50 y 51); A.3',
        confianza: 'alta',
        confirmar_contador: false,
        accion: 'fiscal.cambiar_regimen',
        valores: v('utilidades'),
    },
    {
        clave: 'iva_declaracion',
        tipo: 'json',
        alcance: 'G',
        descripcion: 'Declaración del IVA (régimen general): mensual, dentro del mes calendario siguiente',
        fuente: 'inv. A.1 (Ley IVA, art. 40; SAT, Declaraguate)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v({ periodo: 'mensual', plazo: 'mes_siguiente', formulario: 'SAT-2237' }),
    },
    {
        clave: 'credito_fiscal_ventana_meses',
        tipo: 'entero',
        alcance: 'G',
        minimo: '0',
        descripcion: 'Meses siguientes al periodo en que se puede reportar el crédito fiscal',
        fuente: 'inv. A.1 (Ley IVA, art. 20)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v(2),
    },
    {
        clave: 'nota_ventana_meses',
        tipo: 'entero',
        alcance: 'G',
        minimo: '0',
        descripcion: 'Meses desde la factura para registrar sus notas de crédito y débito',
        fuente: 'inv. A.1 (Ley IVA, art. 17)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v(2),
    },
    {
        clave: 'agente_retencion_iva',
        tipo: 'bool',
        alcance: 'E',
        descripcion: 'La empresa es agente de retención del IVA',
        fuente: 'inv. A.1',
        confianza: 'diseno',
        confirmar_contador: false,
        valores: v(false),
    },
    {
        clave: 'contribuyente_especial',
        tipo: 'bool',
        alcance: 'E',
        descripcion: 'La empresa es contribuyente especial (con agente, exige estados financieros auditados)',
        fuente: 'inv. A.1; A.2 (LAT, art. 40)',
        confianza: 'diseno',
        confirmar_contador: false,
        valores: v(false),
    },
    {
        clave: 'ret_iva_minimo',
        tipo: 'monto',
        alcance: 'G',
        minimo: '0',
        descripcion:
            'No se retiene IVA en compras menores a este monto (salvo sector público, tarjetas y combustible). Sector público: Q2,500 o Q30,000, confirmar con contador',
        fuente: 'inv. A.1 (SAT); NO VERIFICADO 18',
        confianza: 'media',
        confirmar_contador: true,
        valores: v('2500.00'),
    },
    {
        clave: 'ret_iva_pequeno_desde',
        tipo: 'monto',
        alcance: 'G',
        minimo: '0',
        descripcion:
            'Retención de IVA a un pequeño contribuyente (impuestos RET_IVA_PC_*): solo en facturas con total desde este monto',
        fuente: 'inv. A.1 (SAT, Retenciones Web IVA)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v('2500.01'),
    },
    {
        clave: 'ret_iva_plazo',
        tipo: 'json',
        alcance: 'G',
        descripcion: 'Plazo para enterar las retenciones de IVA: primeros días hábiles del mes siguiente',
        fuente: 'inv. A.1 (SAT, Declaraguate)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v({ dias: 15, dias_habiles: true, formulario: 'SAT-2340' }),
    },
    {
        clave: 'pc_limite_anual',
        tipo: 'monto',
        alcance: 'G',
        minimo: '0',
        descripcion:
            'Límite anual del pequeño contribuyente: 125 salarios mínimos no agrícolas (2026). Se actualiza cada año; los años anteriores no traen valor',
        fuente: 'inv. A.3 (Decreto 31-2024; SAT, Libro Electrónico Tributario)',
        confianza: 'media-alta',
        confirmar_contador: false,
        valores: v('500285.00', '2026-01-01'),
    },
    {
        clave: 'pc_alertas',
        tipo: 'json',
        alcance: 'E',
        descripcion:
            'Umbrales del tablero (porcentaje del límite anual) para avisar al pequeño contribuyente',
        fuente: 'diseño (inv., tabla de parámetros #19)',
        confianza: 'diseno',
        confirmar_contador: false,
        valores: v(['80.00', '100.00']),
    },
    {
        clave: 'pc_declaracion',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Declaración mensual del pequeño contribuyente, dentro del mes siguiente, aunque no haya ventas',
        fuente: 'inv. A.3 (Ley IVA, art. 48; SAT)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v({ periodo: 'mensual', plazo: 'mes_siguiente', formulario: 'SAT-2046' }),
    },
    {
        clave: 'isr_trimestral_metodo',
        tipo: 'enum',
        alcance: 'E',
        opciones: ['renta_presunta', 'cierre_parcial'],
        descripcion:
            'Forma de los pagos trimestrales del ISR: renta presunta (8 % de las rentas brutas) o cierres parciales. Cambiarla exige autorización de la SAT',
        fuente: 'inv. A.2 (LAT, art. 38)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v('renta_presunta'),
    },
    {
        clave: 'isr_trimestral_presunta',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion: 'Renta imponible estimada del trimestre, sobre las rentas brutas sin exentas',
        fuente: 'inv. A.2 (LAT, art. 38)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v('8.00'),
    },
    {
        clave: 'isr_trimestral_plazo',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Plazo del pago trimestral: dentro del mes siguiente (SAT); el 4.º con la declaración anual. La LAT compilada dice 10 días: confirmar con contador',
        fuente: 'inv. A.2 (SAT, preguntas frecuentes); NO VERIFICADO 17',
        confianza: 'media',
        confirmar_contador: true,
        valores: v({ plazo: 'mes_siguiente', cuarto_trimestre: 'con_la_anual', formulario: 'SAT-1361' }),
    },
    {
        clave: 'isr_anual_plazo',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Declaración anual del ISR: dentro de los primeros 3 meses del año siguiente (hasta el 31 de marzo)',
        fuente: 'inv. A.2 (LAT, art. 39; SAT)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v({ vence: '03-31', formulario: 'SAT-1411' }),
    },
    {
        clave: 'isr_opcional_tramos',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Régimen opcional simplificado, renta imponible mensual sin IVA: 5 % hasta Q30,000; desde Q30,000.01, Q1,500 + 7 % del excedente. 2013 (6 % transitorio) no trae valor',
        fuente: 'inv. A.2 (LAT, arts. 44 y 173)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v(
            {
                tramos: [
                    {
                        desde: '0.01',
                        hasta: '30000.00',
                        fijo: '0.00',
                        porcentaje: '5.00',
                        sobre_excedente_de: '0.00',
                    },
                    {
                        desde: '30000.01',
                        hasta: null,
                        fijo: '1500.00',
                        porcentaje: '7.00',
                        sobre_excedente_de: '30000.00',
                    },
                ],
            },
            '2014-01-01',
        ),
    },
    {
        clave: 'isr_opcional_no_retenido',
        tipo: 'enum',
        alcance: 'E',
        opciones: ['art46_directo', 'art44_escala'],
        descripcion:
            'Cálculo del ISR opcional sobre lo no retenido: 7 % directo (art. 46) o la escala del art. 44. El borrador muestra los dos',
        fuente: 'inv. E.1; NO VERIFICADO 14',
        confianza: 'no_verificado',
        confirmar_contador: true,
        valores: v('art46_directo'),
    },
    {
        clave: 'isr_opcional_plazo',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Declaración mensual del régimen opcional: primeros 10 días (hábiles según la SAT) del mes siguiente',
        fuente: 'inv. A.2 (LAT, art. 49; SAT, RetenISR)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v({ dias: 10, dias_habiles: true, formulario: 'SAT-1311' }),
    },
    {
        clave: 'isr_retenciones_plazo',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Plazo para enterar retenciones de ISR (capital, no residentes, régimen opcional): 10 días del mes siguiente. Medio y formulario que sustituyen a RetenISR: confirmar con contador',
        fuente: 'inv. A.2 (LAT, arts. 48, 94 y 105); NO VERIFICADO 10',
        confianza: 'alta',
        confirmar_contador: true,
        valores: v({ dias: 10, formulario: null }),
    },
    {
        clave: 'iso_base',
        tipo: 'json',
        alcance: 'G',
        descripcion: 'Base del ISO: la mayor entre ¼ del activo neto y ¼ de los ingresos brutos',
        fuente: 'inv. A.4 (Congreso, iniciativa 5822)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v({ regla: 'mayor_cuarto_activo_neto_o_cuarto_ingresos_brutos' }),
    },
    {
        clave: 'iso_base_periodo',
        tipo: 'texto',
        alcance: 'G',
        descripcion: 'De qué periodo salen el activo neto y los ingresos brutos de la base del ISO',
        fuente: 'inv. A.4',
        confianza: 'no_verificado',
        confirmar_contador: true,
        valores: [],
    },
    {
        clave: 'iso_umbral_margen',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion:
            'Margen bruto sobre los ingresos brutos por encima del cual se paga ISO (mayor que este valor)',
        fuente: 'inv. A.4 (SAT, principales impuestos)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v('4.00'),
    },
    {
        clave: 'iso_acreditamiento',
        tipo: 'enum',
        alcance: 'E',
        opciones: ['iso_a_isr', 'isr_a_iso'],
        descripcion:
            'ISO acreditable al ISR en los 3 años siguientes (iso_a_isr) o pagos trimestrales del ISR acreditados al ISO del mismo año (isr_a_iso)',
        fuente: 'inv. A.4 (Congreso, iniciativa 5822; MINFIN)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v('iso_a_isr'),
    },
    {
        clave: 'iso_plazo',
        tipo: 'json',
        alcance: 'G',
        descripcion: 'ISO trimestral: dentro del mes siguiente al fin del trimestre',
        fuente: 'inv. A.4 (SAT; Congreso)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v({ plazo: 'mes_siguiente', formulario: 'SAT-1608' }),
    },
    {
        clave: 'iso_regla_4x',
        tipo: 'bool',
        alcance: 'G',
        descripcion: 'Si el activo neto es mayor que 4 veces los ingresos brutos se usa la base de ingresos',
        fuente: 'inv. A.4; NO VERIFICADO 4',
        confianza: 'no_verificado',
        confirmar_contador: true,
        valores: [],
    },
    {
        clave: 'iso_exencion_inicio',
        tipo: 'bool',
        alcance: 'G',
        descripcion: 'Exención del ISO en los primeros 4 trimestres de operación',
        fuente: 'inv. A.4; NO VERIFICADO 4',
        confianza: 'no_verificado',
        confirmar_contador: true,
        valores: [],
    },
    {
        clave: 'depreciacion',
        tipo: 'json',
        alcance: 'E',
        tope_por_clave: true,
        descripcion:
            'Porcentaje anual máximo de depreciación en línea recta por clase de activo (las de 1.2.01). La empresa puede usar menos, nunca más. El equipo de red va en «otros bienes muebles» (10 %) hasta que el contador lo clasifique',
        fuente: 'inv. A.2 (LAT, art. 28); NO VERIFICADO 5',
        confianza: 'alta',
        confirmar_contador: true,
        valores: v({
            equipo_red: '10.00',
            computacion: '33.33',
            mobiliario: '20.00',
            vehiculos: '20.00',
            herramientas: '25.00',
            edificios: '5.00',
            otros: '10.00',
        }),
    },
    {
        clave: 'reserva_incobrables_max',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion: 'Reserva de cuentas incobrables deducible: máximo sobre los saldos deudores al cierre',
        fuente: 'inv. A.2 (LAT, art. 21.20)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v('3.00'),
    },
    {
        clave: 'reserva_indemnizaciones_max',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion: 'Reserva de indemnizaciones deducible: máximo sobre las remuneraciones anuales',
        fuente: 'inv. A.2 (LAT, art. 21.8)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v('8.33'),
    },
    {
        clave: 'limites_deduccion',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Límites de deducción sobre la renta bruta: sueldos a socios y parientes 10 %, servicios del exterior 5 %, viáticos 3 %, donaciones a ONG 5 % y máximo Q500,000 al año',
        fuente: 'inv. A.2 (LAT, art. 21)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v({
            sueldos_socios_parientes: '10.00',
            servicios_exterior: '5.00',
            viaticos: '3.00',
            donaciones_ong: '5.00',
            donaciones_ong_maximo: '500000.00',
        }),
    },
    {
        clave: 'reserva_legal_pct',
        tipo: 'porcentaje',
        alcance: 'E',
        minimo: '5',
        maximo: '100',
        descripcion:
            'Reserva legal: porcentaje de la utilidad neta de cada ejercicio (mínimo 5 %). El 15 % del capital es el umbral para capitalizarla, no un tope',
        fuente: 'inv. B.3 (Código de Comercio, arts. 36 y 37)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v('5.00'),
    },
    {
        clave: 'reserva_legal_base',
        tipo: 'enum',
        alcance: 'E',
        opciones: ['antes_isr', 'despues_isr'],
        descripcion: 'Utilidad sobre la que se calcula la reserva legal (la ley no lo define)',
        fuente: 'inv. B.3 (Prensa Libre)',
        confianza: 'baja',
        confirmar_contador: true,
        valores: v('despues_isr'),
    },
    {
        clave: 'marco_contable',
        tipo: 'enum',
        alcance: 'E',
        opciones: ['niif_pymes', 'niif_completas'],
        descripcion: 'Marco contable de la empresa',
        fuente: 'inv. B.2 (Colegio de Contadores Públicos y Auditores)',
        confianza: 'baja-media',
        confirmar_contador: true,
        valores: v('niif_pymes'),
    },
    {
        clave: 'requiere_auditoria',
        tipo: 'bool',
        alcance: 'E',
        derivado: true,
        descripcion:
            'Estados financieros auditados con la declaración anual. Sin valor propio se deriva: agente de retención de IVA o contribuyente especial',
        fuente: 'inv. A.2 (LAT, art. 40); B.2',
        confianza: 'alta',
        confirmar_contador: false,
        valores: [],
    },
    {
        clave: 'fel_modo',
        tipo: 'enum',
        alcance: 'E',
        opciones: ['obligatoria', 'opcional', 'desactivada'],
        descripcion:
            'Obligatoriedad legal de la FEL para la empresa (régimen general y pequeño contribuyente: obligatoria). El modo con que la empresa emite vive en la configuración de FEL',
        fuente: 'inv. C (SAT, preguntas frecuentes de cumplimiento tributario)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v('obligatoria'),
    },
    {
        clave: 'consumidor_final_limite',
        tipo: 'monto',
        alcance: 'G',
        minimo: '0',
        descripcion:
            'Consumidor Final (CF) solo en documentos con total menor a este monto; desde él, NIT, CUI o pasaporte',
        fuente: 'inv. C.2 (Reglamento del IVA, art. 30.9, reformado por el AG 12-2023)',
        confianza: 'media-alta',
        confirmar_contador: false,
        valores: v('2500.00'),
    },
    {
        clave: 'dte_anulacion_plazo',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Anulación de un DTE: dentro del mes de emisión y hasta el vencimiento de la declaración mensual del IVA',
        fuente: 'inv. C.3 (SAT, preguntas frecuentes)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v({ regla: 'mes_emision_hasta_vencimiento_iva' }),
    },
    {
        clave: 'fel_contingencia_plazo',
        tipo: 'entero',
        alcance: 'G',
        minimo: '0',
        descripcion: 'Días para transmitir los DTE emitidos en contingencia',
        fuente: 'inv. C.3; NO VERIFICADO 7',
        confianza: 'no_verificado',
        confirmar_contador: true,
        valores: [],
    },
    {
        clave: 'mora_tributaria',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion: 'Multa por mora: por ciento diario del impuesto pagado tarde (0.0005 diario = 0.05 %)',
        fuente: 'inv. E.2 (Código Tributario, art. 92)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v('0.05'),
    },
    {
        clave: 'multa_declaracion_tardia',
        tipo: 'json',
        alcance: 'G',
        descripcion: 'Multa por declaración tardía: Q50 por día, máximo Q1,000',
        fuente: 'inv. E.2 (Código Tributario, art. 94.9)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v({ por_dia: '50.00', maximo: '1000.00' }),
    },
    {
        clave: 'interes_resarcitorio',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion: 'Interés resarcitorio: tasa semestral que fija la Junta Monetaria',
        fuente: 'inv. E.2 (Código Tributario, art. 58); NO VERIFICADO 9',
        confianza: 'no_verificado',
        confirmar_contador: true,
        valores: [],
    },
    {
        clave: 'conservacion_anios',
        tipo: 'json',
        alcance: 'G',
        descripcion:
            'Conservación: libros durante toda la vida de la empresa; documentos al menos 5 años; prescripción tributaria 4 años',
        fuente: 'inv. B.1 (Código de Comercio, arts. 376 y 382; Código Tributario, art. 47)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v({ libros: 'indefinida', documentos_minimo_anios: 5, prescripcion_tributaria_anios: 4 }),
    },
    {
        clave: 'libros_ventana_meses',
        tipo: 'entero',
        alcance: 'G',
        minimo: '0',
        descripcion: 'Meses de atraso con que un libro se considera al día',
        fuente: 'inv. B.1 (Ley IVA, art. 37; Código Tributario, art. 94.4)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v(2),
    },
    {
        clave: 'mora_con_iva',
        tipo: 'bool',
        alcance: 'E',
        descripcion:
            'Los recargos por mora llevan IVA. Por defecto no (decisión del PM); el art. 12 podría incluirlos: solo el contador lo activa. Aplica a lo nuevo',
        fuente: 'inv. A.1 (Ley IVA, art. 12); decisión del PM 2026-10-17',
        confianza: 'diseno',
        confirmar_contador: true,
        valores: v(false),
    },
    // tasas de declaración (no van en documentos): siguen siendo parámetros (contrato §10.2)
    {
        clave: 'isr_utilidades_tasa',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion:
            'ISR del régimen sobre utilidades, sobre la renta imponible (31 % en 2013, 28 % en 2014, 25 % desde 2015)',
        fuente: 'inv. A.2 (LAT, arts. 36 y 172)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: [
            { vigente_desde: '2013-01-01', valor: '31.00' },
            { vigente_desde: '2014-01-01', valor: '28.00' },
            { vigente_desde: '2015-01-01', valor: '25.00' },
        ],
    },
    {
        clave: 'isr_opcional_directo',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion: 'Régimen opcional: pago directo sobre lo que los clientes no retuvieron',
        fuente: 'inv. A.2 (LAT, art. 46)',
        confianza: 'alta',
        confirmar_contador: false,
        valores: v('7.00'),
    },
    {
        clave: 'iso_tasa',
        tipo: 'porcentaje',
        alcance: 'G',
        minimo: '0',
        maximo: '100',
        descripcion: 'Impuesto de Solidaridad sobre su base trimestral',
        fuente: 'inv. A.4 (Decreto 73-2008; Congreso, iniciativa 5822)',
        confianza: 'media',
        confirmar_contador: false,
        valores: v('1.00'),
    },
    // contabilidad completa (contrato §10, referencia Odoo)
    {
        clave: 'certificar_pago_parcial',
        tipo: 'bool',
        alcance: 'E',
        descripcion:
            'Certificar un aviso de cobro con un pago parcial (DTE por lo pagado). Por defecto no: se certifica cuando el aviso queda cubierto',
        fuente: 'inv. A.1 (Ley IVA, art. 4.1); contrato §10.1',
        confianza: 'no_verificado',
        confirmar_contador: true,
        valores: v(false),
    },
    {
        clave: 'iva_redondeo',
        tipo: 'enum',
        alcance: 'N',
        opciones: ['por_linea'],
        descripcion:
            'Redondeo del IVA: por línea (como hoy), con la diferencia en la línea mayor y ROUND_HALF_UP. Si FEL exige otro: contador',
        fuente: 'odoo §3.1; contrato §10.2',
        confianza: 'diseno',
        confirmar_contador: true,
        valores: v('por_linea'),
    },
    {
        clave: 'cobros_liquidar_dias',
        tipo: 'entero',
        alcance: 'E',
        minimo: '0',
        descripcion:
            'Días que un cobro de pasarela, agente o débito puede seguir sin liquidar antes de ser anomalía',
        fuente: 'diseño (contrato §10.3)',
        confianza: 'diseno',
        confirmar_contador: false,
        valores: v(7),
    },
    {
        clave: 'diferencia_cobro_tope',
        tipo: 'monto',
        alcance: 'E',
        minimo: '0',
        descripcion: 'Diferencia máxima de un cobro que se cierra contra 5.3.05 Diferencias de cobro',
        fuente: 'diseño (contrato §10.9)',
        confianza: 'diseno',
        confirmar_contador: false,
        valores: v('1.00'),
    },
    {
        clave: 'depreciacion_inicio',
        tipo: 'enum',
        alcance: 'E',
        opciones: ['mes_alta', 'mes_siguiente'],
        descripcion: 'Mes en que empieza a depreciarse un activo: el del alta o el siguiente',
        fuente: 'diseño (contrato §10.10)',
        confianza: 'diseno',
        confirmar_contador: true,
        valores: v('mes_siguiente'),
    },
    {
        clave: 'diferir_periodos_cruzados',
        tipo: 'bool',
        alcance: 'E',
        descripcion: 'Diferir los periodos de facturación que cruzan el fin de mes (ciclo aniversario)',
        fuente: 'odoo §9; contrato §10.10',
        confianza: 'diseno',
        confirmar_contador: true,
        valores: v(false),
    },
]

/**
 * `gt-2026.3` (decisión del PM, `a3.md` fila 47): tope por egreso que un cajero registra de su caja
 * abierta. Sobre el tope lo registra contabilidad (`egresos.registrar_sin_limite`).
 */
export const PARAMETRO_EGRESO_CAJERO_MAXIMO: DefinicionParametro = {
    clave: 'egreso_cajero_maximo',
    tipo: 'monto',
    alcance: 'E',
    minimo: '0',
    descripcion:
        'Monto máximo de un egreso que el cajero registra desde su caja abierta; sobre él lo registra contabilidad',
    fuente: 'decisión del PM (a3.md, egresos de caja del cajero)',
    confianza: 'diseno',
    confirmar_contador: false,
    valores: v('500.00'),
}

export const PARAMETROS_GT_2026_3: readonly DefinicionParametro[] = [
    ...PARAMETROS_GT,
    PARAMETRO_EGRESO_CAJERO_MAXIMO,
]

/**
 * `gt-2026.5` (decisión 12 del PM, 21 nov 2026): el aviso del límite del pequeño contribuyente llega
 * al 80 % y al 95 % (y al 100 %, cuando ya lo superó). Nuevo valor de `pc_alertas` vigente desde el
 * 21 nov 2026; el de antes (80 y 100) queda para las fechas anteriores. Se cambia por empresa como
 * cualquier parámetro (`PUT /fiscal/parametros/pc_alertas`).
 */
export const PC_ALERTAS_DESDE_2026_5 = '2026-11-21'

export const PARAMETROS_GT_2026_5: readonly DefinicionParametro[] = PARAMETROS_GT_2026_3.map((p) =>
    p.clave === 'pc_alertas'
        ? {
              ...p,
              descripcion:
                  'Umbrales de aviso (porcentaje del límite anual) del pequeño contribuyente en el tablero, el panel del dueño y las alertas: 80 % y 95 % de fábrica',
              fuente: 'decisión del PM 12 (21 nov 2026)',
              valores: [
                  ...p.valores,
                  { vigente_desde: PC_ALERTAS_DESDE_2026_5, valor: ['80.00', '95.00', '100.00'] },
              ],
          }
        : p,
)

/**
 * `gt-2026.9` (certificación opcional al cobrar, decisión 5 del PM del 16 dic 2026,
 * `contratos/certificacion-en-caja.md`): hasta cuándo se certifica lo cobrado sin certificar con FEL
 * opcional. El contador aún no da la regla: el plazo viene sin valor (`GET /fel/pendientes` no lo usa
 * hasta que alguien lo llene) y el aviso ámbar del reporte sale desde los 7 días. Argos no certifica
 * nada solo.
 */
export const PARAMETROS_CERTIFICACION_GT: readonly DefinicionParametro[] = [
    {
        clave: 'fel_certificar_plazo_dias',
        tipo: 'entero',
        alcance: 'E',
        minimo: '0',
        descripcion:
            'Días que hay para certificar lo cobrado sin certificar (FEL opcional) para que el IVA cuente en su periodo. Sin valor: «dentro del mismo mes del cobro» mientras el contador confirma',
        fuente: 'decisión 5 del PM (16 dic 2026); por confirmar con el contador',
        confianza: 'no_verificado',
        confirmar_contador: true,
        valores: [],
    },
    {
        clave: 'fel_certificar_alerta_dias',
        tipo: 'entero',
        alcance: 'E',
        minimo: '0',
        descripcion:
            'Desde cuántos días el reporte «Por certificar» marca en ámbar lo cobrado sin certificar',
        fuente: 'decisión 5 del PM (16 dic 2026)',
        confianza: 'diseno',
        confirmar_contador: false,
        valores: v(7),
    },
]

export const PARAMETROS_GT_2026_9: readonly DefinicionParametro[] = [
    ...PARAMETROS_GT_2026_5,
    ...PARAMETROS_CERTIFICACION_GT,
]
