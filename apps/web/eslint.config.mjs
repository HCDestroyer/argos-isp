// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
    rules: {
        '@typescript-eslint/no-explicit-any': 'error',
        'vue/no-restricted-html-elements': ['error', 'button', 'input', 'select', 'textarea', 'table'],
    },
}, {
    // `Pestanas`: el único envoltorio de pestañas, con el nombre de la auditoría visual del 30 nov 2026.
    files: ['app/components/Pestanas.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
})
