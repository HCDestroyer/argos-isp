/**
 * Paleta de gráficas del panel: la del diseño aprobado por el PM el 11 dic 2026
 * (`.claude/diseno/decisiones-pm.md`, «Gráficas con colores vivos»; tableros `Graficas*`), que sale
 * de ContaPanel, NuevoInicio y Oscuro del canvas. Validada con el validador de la skill dataviz:
 * - claro sobre #FFFFFF: peor par vecino ΔE 10.3 (daltonismo) y 15.4 (vista normal), todas ≥ 3:1;
 * - oscuro sobre #121A2B: 8.3 y 16.0, todas dentro de la banda de luz y ≥ 3:1.
 *
 * Reglas: orden fijo, nunca cíclico ni salteado (1.ª serie índigo, 2.ª cian, 3.ª rosa…); más de 5
 * series se juntan en «Otros» (`OTROS`, gris); en puntos o mapas solo las 3 primeras. Verde, ámbar
 * y rojo quedan para estados (con ícono y texto), nunca como serie.
 * Los `fill` de SVG necesitan sRGB literal, no var() ni oklch: por eso hex.
 */
export const CATEGORICAL = {
    light: ['#4F46E5', '#0891B2', '#DB2777', '#EA580C', '#9333EA'],
    dark: ['#7C83F7', '#05B0CF', '#EC4899', '#EA580C', '#A855F7'],
} as const

/** Nombre de cada ranura, para la guía y las pruebas. */
export const NOMBRES_CATEGORICAL = ['Índigo', 'Cian', 'Rosa', 'Naranja', 'Violeta'] as const

/** «Otros» (series de más de la quinta) y partes neutras como «Otros activos». */
export const OTROS = {
    light: '#CBD5E1',
    dark: '#334155',
} as const

/**
 * Antigüedad (cartera vencida, cuentas por pagar), de lo menos a lo más vencido: «por vencer» en
 * gris y luego naranjas, como en ContaPanel. El `#FDBA74` del tablero no llega a 2:1 sobre blanco:
 * por eso el 0–30 claro es `#FB923C`. Reemplaza al azul secuencial anterior (respuesta 3 del PM).
 */
export const ANTIGUEDAD = {
    light: ['#CBD5E1', '#FB923C', '#EA580C', '#C2410C', '#7C2D12'],
    dark: ['#334155', '#9A3412', '#EA580C', '#FB923C', '#FED7AA'],
} as const

/** Escala ordenada de las gráficas (`escala="secuencial"`): la de antigüedad. */
export const SECUENCIAL = ANTIGUEDAD

/**
 * Tinta del gráfico por tema (tableros `Graficas*`): rejilla muy suave, eje gris y los números del
 * eje en gris, nunca del color de la serie. Al cambiar el tema se re-tematiza sin recargar datos.
 */
export const CHART_INK = {
    light: {
        text: '#0F172A',
        muted: '#64748B',
        grid: '#EEF0F5',
        axis: '#CBD5E1',
        surface: '#FFFFFF',
    },
    dark: { text: '#F1F5F9', muted: '#94A3B8', grid: '#1E2638', axis: '#2A3550', surface: '#121A2B' },
} as const

export type ChartMode = keyof typeof CHART_INK

/** Líneas de umbral (aviso / crítico): los colores de estado, solo como referencia, nunca como serie. */
export const THRESHOLD_INK = {
    light: { warning: '#a16207', critical: '#dc2626' },
    dark: { warning: '#e9b949', critical: '#f25c69' },
} as const
