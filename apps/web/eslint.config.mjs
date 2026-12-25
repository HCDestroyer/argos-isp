// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
    rules: {
        '@typescript-eslint/no-explicit-any': 'error',
        'vue/no-restricted-html-elements': ['error', 'button', 'input', 'select', 'textarea', 'table'],
    },
}, {
    // Solo el código del panel: las pruebas sí leen y vacían el DOM con `innerHTML`.
    files: ['app/**/*.{ts,vue}'],
    rules: {
        // XSS (auditoría de diciembre 2026, PANEL-6): el panel nunca inserta HTML. Lo que viene de la
        // API (nombres, notas, el CHANGELOG) se pinta como texto; el Markdown pasa por `markdownSeguro`.
        'vue/no-v-html': 'error',
        'vue/no-v-text-v-html-on-component': 'error',
        'no-script-url': 'error',
        'no-restricted-properties': ['error',
            { property: 'innerHTML', message: 'Nada de HTML crudo: pinta texto con la plantilla (XSS).' },
            { property: 'outerHTML', message: 'Nada de HTML crudo: pinta texto con la plantilla (XSS).' },
            { property: 'insertAdjacentHTML', message: 'Nada de HTML crudo: pinta texto con la plantilla (XSS).' },
            { object: 'document', property: 'write', message: 'Nada de HTML crudo (XSS).' },
            { object: 'document', property: 'writeln', message: 'Nada de HTML crudo (XSS).' },
        ],
        'no-restricted-syntax': ['error',
            { selector: 'NewExpression[callee.name="Function"]', message: 'Sin código generado en tiempo de ejecución (la CSP no permite eval).' },
            { selector: 'CallExpression[callee.name="eval"]', message: 'Sin eval (la CSP no lo permite).' },
        ],
    },
}, {
    // `Pestanas`: el único envoltorio de pestañas, con el nombre de la auditoría visual del 30 nov 2026.
    files: ['app/components/Pestanas.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
})
