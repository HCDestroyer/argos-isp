# Directorio de clientes entre varios Argos (A1, fase F1)

Contrato: `contratos/iris.md` §16 (0.20.0) y `contratos/directorio-de-clientes.md` §10. Un operador con
varios servidores Argos busca a un cliente en todos a la vez, **sin copiar datos**: el Argos conectado a
Iris (el «directorio») pregunta en vivo a cada servidor «dueño» y cada dueño manda sobre sus clientes.
Iris pregunta solo a su Argos.

## Piezas

| Archivo | Qué hace |
| --- | --- |
| `ajustes.ts` | `core.instalacion` (`servidor_uid`, UUID v7), `core.directorio_ajustes` (rol encendido, exposición, nombre, topes) y la marca por máquina (`ARGOSISP_MARCA_INSTALACION`, por defecto `/etc/argosisp/instalacion`) |
| `persona.ts` | Quién busca y el orden de errores de §16.3 (cabeceras de Iris, conector, vínculo, permiso propio, alcance, capacidad) |
| `alcance.ts` | Alcance de directorio por rol y por usuario (el usuario ajusta el rol; `ninguno` quita un par; «excluir el propio»). Cada par queda ligado al `servidor_uid` (0.20.1): reconectar el mismo uid devuelve el alcance; otro uid no hereda nada |
| `consulta.ts` | Búsqueda y lectura repartidas: validación exacta de §16.4/§16.5, fan-out en paralelo (2 s por servidor, 2,5 s en total; `fetchSeguro` no expone el tiempo de conexión aparte, así que el 1 s para conectar queda dentro de los 2 s), estados y motivos, `misma_ficha`, comprobación del uid en cada respuesta y recorte a los campos del contrato (C6) |
| `dueno.ts` | Lo que responde un dueño: coincidencia de `q` (teléfono exacto, código exacto, nombre que contiene sin tildes; nunca NIT/CUI), una fila por (empresa, cliente), ficha por nivel |
| `peticion_dueno.ts` | Comprobaciones del dueño: uid confirmado, exposición, credencial, contrato 1.x, firma v2 (±5 min) e `X-Directorio-Id` sin repetir en 10 min (Redis) |
| `cliente_http.ts` | Cliente HTTP por `fetchSeguro` (INF-17: DNS validado e IP fijada en cada conexión: canje, version, buscar, leer y revocar), tope de 2 s, sin redirecciones, firma v2 (`firmarV2`); la URL también pasa por `errorDestinoProhibido` al guardarse (modo laboratorio: `DIRECTORIO_PERMITIR_HTTP`) |
| `circuito.ts` | Interruptor de circuito en Redis (3 fallos → 30 s de pausa → una sola petición de prueba) y último estado conocido. Solo cuentan como fallo sin conexión, timeout, `5xx` y `429`; un `4xx` de negocio del dueño es respuesta sana (0.20.1) |
| `topes.ts` | Topes en Redis: por persona (búsquedas por minuto y por día, lecturas), por conector Iris y, en el dueño, por credencial y por actor declarado |
| `actions/` | Acciones con auditoría (lista abajo) |

## Rutas (`start/routes/directorio.ts`)

- Iris y panel (`directorio.buscar`): `POST /directorio/buscar`, `POST /directorio/clientes/leer`, `GET /directorio/servidores`.
- Argos directorio: `GET|PUT /directorio/ajustes`, `GET|POST /directorio/conexiones`, `POST /directorio/conexiones/:id/probar|baja` (`directorio.conexiones`), `GET|PUT /directorio/alcances/roles/:id` y `…/usuarios/:id` (`directorio.alcance`).
- Servidor dueño, panel (`directorio.exponer`): `PUT /directorio/exposicion`, `POST /directorio/exposicion/codigos`, `GET /directorio/exposicion/credenciales`, `POST /directorio/exposicion/credenciales/:id/revocar`.
- Servidor dueño, otro Argos: `POST /directorio/conexion/canjear` (sin sesión, con el código) y, con la credencial `atk_` (`directorio.responder`) y la firma v2, `POST /directorio/conexion/revocar`, `GET /directorio/servidor/version`, `POST /directorio/servidor/buscar`, `POST /directorio/servidor/clientes/leer`. Cada respuesta lleva `X-Directorio-Servidor-Uid` y `X-Directorio-Contrato`.
- Consola: `node ace directorio:servidor_uid [--regenerar | --adoptar]`.

## Acciones y auditoría

| Acción | Dónde | Notas |
| --- | --- | --- |
| `directorio.buscar` | directorio | Entrada `{ tipo_q, limite, servidores[] { id, estado, motivo, resultados } }`; nunca `q`. Consulta a los dueños fuera de la transacción y audita después; los errores de §16.7 también dejan fila con el actor ya conocido |
| `directorio.leer_cliente` | directorio | Trío, `servidor_id`, nivel y estado; entidad `cliente` solo en el propio |
| `directorio.registrar_sin_acceso` | directorio | Guarda la marca `sin_acceso` de una lectura que falló |
| `directorio.conectar_servidor`, `probar_servidor`, `dar_baja_servidor`, `cambiar_ajustes`, `fijar_alcance` | directorio | Diff en `audit.cambios`; credencial y secreto solo como `***` |
| `directorio.responder_busqueda`, `directorio.responder_lectura` | dueño | Actor = usuario técnico de la credencial, canal `directorio`; entrada con el actor declarado (`servidor`, `usuario_id`, `nombre`, `via`), empresas y resultados |
| `directorio.generar_codigo`, `canjear_conexion`, `revocar_credencial`, `cambiar_exposicion` | dueño | El código solo queda como SHA-256; la credencial y el secreto nunca se auditan |
| `directorio.confirmar_servidor_uid` | consola | `--regenerar` (uid nuevo, revoca credenciales) o `--adoptar` |

`GET /directorio/servidores` no deja fila (§16.5 bis).

## Eventos

Emite (internos, no van a Iris): `directorio.conexion_cambiada` (`servidor_id`, `accion`: conectada,
probada, baja, sin_acceso, incompatible, ajustes; `campos[]`) y `directorio.alcance_cambiado` (`rol_id` o
`usuario_id`, `campos[]`). `catalogo.cambiado` de zonas suma `municipio` en `campos[]`. No consume eventos.

## Decisiones de F1

- `grupo`/`grupo_tipo` solo con `misma_ficha`; las huellas son de F3 (el dueño responde `huellas: null` y el
  directorio nunca las devuelve).
- Un cliente está en una empresa si tiene algún servicio en ella (también retirado); uno sin ningún servicio
  está en todas las empresas consultadas (regla de multiempresa), con `estado_general: sin_servicios`.
- El servidor propio se consulta en proceso y no deja `directorio.responder_busqueda` (la fila del
  directorio lo cubre). Su alcance se recorta además con las empresas del token de Iris y del usuario vinculado.
- `sin_acceso` (credencial revocada, no expuesto, uid cambiado) queda guardado en la conexión y no se
  reintenta en cada búsqueda; «Probar» lo limpia salvo `uid_cambiado` (solo un canje nuevo guarda otro uid).
- Nadie tiene `directorio.buscar` ni `directorio.responder` por defecto, ni `admin` (`SOLO_ASIGNADOS`); los
  da quien tiene `directorio.alcance` o `directorio.exponer` (`ADMINISTRADOR_DE_ASIGNADO` en la cobertura).

## Leer: cliente que no está (contrato 0.20.1)

`404 cliente_no_encontrado` solo si el cliente no existe en ese servidor; `404 cliente_fuera_de_empresa` si existe
pero ya no tiene presencia en esa empresa (sus servicios pasaron a otra o la empresa no está activa). Lo responde el
dueño (`dueno.ts`, `responder_lectura`) y el directorio lo propaga tal cual, sin decir a qué empresa pasó.

Un dueño con `contrato_directorio` < 1.1.0 no distingue los dos códigos: si responde `cliente_no_encontrado`, el
directorio lo convierte en `cliente_fuera_de_empresa` (Iris conserva la copia). `CONTRATO_DIRECTORIO` es 1.1.0.

**Orden al actualizar:** primero los servidores dueños y luego el Argos conectado a Iris (el directorio).
