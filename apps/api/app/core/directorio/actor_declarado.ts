/**
 * Actor declarado por el Argos directorio en el cuerpo firmado (contrato Iris 0.20.0 §16.9): quién pidió
 * la búsqueda allá y, si nació en Iris, su `usuario:<id>`. Solo sirve para auditoría y topes del dueño;
 * no da permisos.
 */
export interface ActorDeclarado {
    usuario_id: number
    nombre: string
    via: { sistema: 'iris'; actor: string } | null
}

/** Clave de topes del actor declarado: la persona de Iris si la hay; si no, el usuario del directorio. */
export function claveDeActorDeclarado(actor: ActorDeclarado): string {
    return actor.via ? `iris:${actor.via.actor}` : `usuario:${actor.usuario_id}`
}

/** Lo que se audita en el dueño (§16.8): `servidor`, `usuario_id`, `nombre` y `via`. */
export function actorDeclaradoAuditado(servidor: string, actor: ActorDeclarado) {
    return { servidor, usuario_id: actor.usuario_id, nombre: actor.nombre, via: actor.via }
}
