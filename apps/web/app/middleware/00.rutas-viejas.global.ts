/**
 * Las rutas de Ajustes que se unieron (Bancos, Portal del cliente, Respaldos e importación) llevan a
 * su pestaña nueva con `replace`: la ruta vieja no queda en el historial y los enlaces guardados
 * siguen sirviendo (`utils/rutasViejasAjustes.ts`).
 */
export default defineNuxtRouteMiddleware((to) => {
    const destino = destinoRutaVieja(to.path, to.query)
    if (destino) {
        return navigateTo({ ...destino, hash: to.hash }, { replace: true })
    }
})
