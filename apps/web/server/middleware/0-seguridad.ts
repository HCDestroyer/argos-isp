/**
 * Cabeceras de seguridad en toda respuesta del panel (`server/utils/cabecerasSeguridad.ts`): el
 * HTML, los recursos de `/_nuxt/` y los errores. No depende de la ruta, así que ninguna variante
 * (`//`, `%2F`, mayúsculas, `/./`) la salta. La CSP de cada página la pone `server/plugins/seguridad.ts`.
 */
export default defineEventHandler((event) => {
    setResponseHeaders(event, CABECERAS_BASE)
})
