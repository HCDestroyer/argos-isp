---
orden: 1
pantallas:
    - /configuracion/avisos
    - /configuracion/notificaciones
    - /configuracion/plantillas-whatsapp
    - /notificaciones
---

# Avisos

Aquí decides qué les avisa ArgosIsp a tus clientes y a tu equipo, por qué canal y con qué texto: el servidor de correo, el bot de Telegram, WhatsApp (que sale por Iris), el texto de cada aviso, los recordatorios de pago y el registro de cada mensaje que salió (o que no salió, y por qué). Lo que guardes aquí rige desde ese momento, sin reiniciar nada.

Menú: **Ajustes → Comunicación e integraciones → Avisos**. Antes eran dos pantallas, «Canales de aviso» y «Plantillas de avisos»; sus enlaces viejos siguen funcionando y llevan a la pestaña que corresponde.

## Quién la usa

- **Ver la pantalla:** permiso `notificaciones.ver`. Lo traen los roles `admin`, `soporte` y `lectura`.
- **Ver solo las plantillas de WhatsApp de Iris:** permiso `notificaciones.ver_plantillas_iris`. Con él, sin `notificaciones.ver`, ves únicamente «WhatsApp por Iris · Solo lectura», sin pestañas ni interruptores.
- **Cambiar la configuración de los canales y los «Se envía»:** permiso `notificaciones.configurar`. Solo lo trae `admin`.
- **Editar los textos, los recordatorios y el interruptor de WhatsApp de cada aviso:** permiso `notificaciones.editar`. Solo lo trae `admin`.
- **Enviar una prueba:** permiso `notificaciones.probar`. Solo lo trae `admin`.
- El filtro por cliente de «Envíos» y el nombre de cada cliente necesitan además `clientes.ver`.

Sin `notificaciones.configurar` o `notificaciones.editar` ves todo, con los controles deshabilitados; en «Avisos y textos» el botón dice «Ver» en lugar de «Editar».

## Cómo sale un aviso

Cuando pasa algo en la cuenta de un cliente (se emite una factura, se registra un pago, se suspende el servicio…), ArgosIsp prepara el aviso con el texto de ese evento y lo manda **por todos los canales que sirvan**. Un canal sirve si:

1. está encendido y configurado en la pestaña «Canales»,
2. el tipo de aviso «Se envía» y el texto de ese canal está activo (pestaña «Avisos y textos»), y
3. el cliente tiene destino en ese canal (correo en su ficha, o Telegram vinculado).

Por **WhatsApp** el aviso no sale de ArgosIsp: lo manda Iris con una plantilla aprobada por Meta, e Iris elige un solo canal para ese cliente. Si salió por WhatsApp, ArgosIsp no lo repite por correo ni Telegram (en «Envíos» queda «Omitido: ya salió por WhatsApp»). Si el hecho nació en Iris (un pago por chat), ArgosIsp no avisa: lo hace Iris en la conversación.

Si un envío por Telegram falla sin remedio y el cliente no tenía ya el mismo aviso por correo, ArgosIsp lo manda por correo como respaldo. Los errores pasajeros se reintentan solos.

::: tip
Un mismo hecho nunca se avisa dos veces: si el sistema recibe el mismo evento de nuevo, no crea otro envío.
:::

## Guardar los cambios

Los interruptores y los campos de «Canales» y los «Se envía» de «Avisos y textos» no tienen botón «Guardar» fijo: al cambiar algo aparece abajo la isla **«N cambios sin guardar · Descartar · Guardar»**. Si intentas salir con cambios, la isla se sacude y no sale. Al guardar dice «Guardado»; si falla, el mensaje del error y «Reintentar» (tus cambios se conservan). El cambio queda en la bitácora; las contraseñas y tokens aparecen como `***`.

### Configuración global o de una empresa

En «Canales» y «Avisos y textos», a la derecha de las pestañas, **«Configuración de»** elige qué configuración miras: la **global** (todas las empresas) o la de **una empresa**. Con una empresa aparece el interruptor **«Usar la configuración global»**: encendido, la empresa usa la global y todo queda bloqueado; apágalo para darle su propio correo, su bot y sus avisos. Una etiqueta dice de dónde sale lo que ves:

| Etiqueta                          | Qué quiere decir                                                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| «Guardada» (verde)                | Se guardó desde el panel y es la que rige                                                                                   |
| «Hereda la global» (gris)         | La empresa usa la configuración global                                                                                      |
| «Del entorno, sin guardar» (azul) | Nunca se guardó desde el panel: rigen los valores que el servidor trae de su instalación. En cuanto guardas, manda el panel |
| «Sin configurar» (gris)           | No hay nada configurado todavía                                                                                             |

## Pestaña «Canales»

Arriba, los cuatro canales con su estado en palabras (en el teléfono, una lista; tócalo para abrir su pantalla): **WhatsApp por Iris**, **Correo**, **Telegram** y **Alertas al equipo**. Debajo, lo del canal elegido.

### WhatsApp por Iris

- **«Avisos a clientes por WhatsApp»:** el interruptor del canal. A la derecha, «Iris conectado» (con su contrato si tienes `iris.ver`) o «Iris no está conectado», y entonces el interruptor no se puede encender.
- **Plantillas de Iris:** se aprueban en Iris; aquí solo se ven. Se leen de Iris **cada vez que entras**, sin guardar copia: «Leído de Iris hoy 10:42» y «Leer otra vez».
- **Tres números:** cuántos avisos salen por WhatsApp (de los 13 que ArgosIsp le pide a Iris), cuántos salen con el texto de Argos por correo y Telegram, y cuántas plantillas están por revisar (en ámbar si hay). Con plantillas por revisar aparece «N plantillas por revisar y N avisos salen hoy sin WhatsApp. Nadie se queda sin aviso», con «Abrir en Iris» si es una sola plantilla o «Ver las por revisar» si son varias.
- **Lista por aviso** (Cobro y corte, Instalación, Débito automático y suscripciones): cómo sale («Sale por WhatsApp», «WhatsApp apagado» o «Sale con el texto de Argos»), la plantilla de Iris con su estado y el interruptor **«WhatsApp»** de ese aviso (apagado, sale por correo y Telegram aunque la plantilla esté aprobada). Filtros «Todos», «Por WhatsApp», «Con el texto de Argos» y «Por revisar». Los avisos que no tienen interruptor propio en Argos (los decide Iris con la plantilla) lo muestran deshabilitado.
- **Al tocar un aviso** se abre un panel con qué pasa con ese aviso, «Avisar por WhatsApp», la vista previa como mensaje de chat con lo que llena Argos resaltado, «Lo que llena Argos» y la plantilla (nombre, idioma, tipo y estado). El texto se cambia solo en Iris.
- **«Abrir en Iris»** (junto al nombre de la plantilla en la lista y abajo en el panel) abre esa plantilla en Iris, en otra pestaña, con tu usuario de Iris y sin volver a iniciar sesión. Necesitas `iris.ver` e `iris.abrir`; en Iris entras con tus propios permisos y empresas. Si Iris es anterior a la 0.16.1 no dice dónde está la plantilla y el botón no aparece. Si Iris no la encuentra (la borraron o pasó a otra empresa) aparece el aviso «Iris no encontró la plantilla»: pulsa «Leer otra vez» y vuelve a intentar.

**Estados de una plantilla** (los pone Meta; «¿Qué significa cada estado?» los explica). Debajo de cada uno, en gris, va el código de Meta:

| Estado                                      | Código de Meta   | ¿Se usa?                                   |
| ------------------------------------------- | ---------------- | ------------------------------------------ |
| «Aprobada»                                  | `APPROVED`       | Sí                                         |
| «Aprobada, con aviso de calidad» (ámbar)    | `FLAGGED`        | Sí, pero cuenta como «por revisar»         |
| «En revisión de Meta»                       | `PENDING`        | No: sale con el texto de Argos mientras    |
| «Rechazada por Meta»                        | `REJECTED`       | No: se corrige en Iris                     |
| «Pausada por Meta»                          | `PAUSED`         | No                                         |
| «Desactivada por Meta»                      | `DISABLED`       | No: hay que hacer una nueva en Iris        |
| «En apelación»                              | `IN_APPEAL`      | No                                         |
| «Sin cupo en Meta»                          | `LIMIT_EXCEEDED` | No                                         |
| «Estado desconocido»                        | cualquier otro   | No, por seguridad                          |

Si Iris no responde no se muestran números ni lista, solo el aviso con «Reintentar» (o el botón que lo resuelve) y el código técnico pequeño: «Iris no está conectado» (`iris_apagado`), «Iris no respondió a tiempo» (`iris_sin_respuesta · 504`), «No se pudieron leer las plantillas» (`iris_error · 502`, con «Registro de fallos»), «Iris necesita actualizarse» (`iris_contrato_anterior`), «Iris no tiene permiso para esta empresa» (`iris_empresa_no_permitida`, con «Cambiar de empresa») y «Elige una empresa» (las plantillas son de cada empresa: elige la empresa con la que trabajas).

### Correo

| Campo                    | Qué es                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| «Enviar correos»         | Interruptor del canal. Apagado, ningún aviso sale por correo                                                         |
| «Servidor»               | Nombre o IP de tu servidor de correo saliente (`smtp.tu-dominio.gt`)                                                 |
| «Puerto»                 | Normalmente `587` (STARTTLS) o `465` (TLS)                                                                           |
| «Cifrado»                | «Automático (STARTTLS si el servidor lo ofrece)», «STARTTLS obligatorio», «TLS desde el inicio (465)» o «Sin cifrar» |
| «Usuario» y «Contraseña» | La cuenta con que ArgosIsp entra a tu servidor de correo                                                             |
| «Remitente»              | La dirección que ve el cliente (`no-responder@tu-dominio.gt`)                                                        |
| «Nombre visible»         | El nombre que acompaña al remitente; con varias empresas, el correo sale con el nombre comercial de la del aviso      |

### Telegram

| Campo                 | Qué es                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| «Token del bot»       | El token que te da @BotFather al crear el bot (`123456:ABC…`)                                                      |
| «Nombre del bot»      | El usuario del bot (`@MiIspBot`). Con él se arman los enlaces que el cliente toca para vincularse                  |
| «Avisos a clientes»   | Avisos por Telegram a los clientes que vincularon su cuenta                                                        |
| «Chat del equipo»     | El chat o grupo donde llegan las alertas (`-1001234567890`). El bot tiene que ser miembro del grupo                |
| «Secreto del webhook» | Clave con que Telegram firma lo que le manda a ArgosIsp. Si guardas un token sin secreto, ArgosIsp genera uno      |
| «Ruta del webhook»    | Solo lectura: la dirección donde ArgosIsp recibe los mensajes de ese bot                                           |

Para que el bot responda a los clientes, después de guardar el token quien administra el servidor corre una vez `node ace telegram:webhook` (con `--empresa=<id>` para el bot de una empresa). Ver [Comandos del servidor](../../runbooks/comandos.md#comandos-de-la-api-dentro-del-contenedor).

### Alertas al equipo

No van a los clientes. **«Alertas al chat del equipo por Telegram»** (solo en la global): caídas del servidor RADIUS, cambios de velocidad fallidos, cajas con diferencia, procesos automáticos atrasados. **«Correo de contabilidad»**: una o varias direcciones separadas por coma para los avisos fiscales (integridad del libro, documento tributario rechazado, contingencia FEL y notas anuladas). Sus textos están en «Avisos y textos › Alertas al equipo».

### Enviar una prueba

- **Permiso:** `notificaciones.probar`. Al final de Correo y de Telegram: destino y «Enviar prueba».
- Manda un mensaje en ese momento **con la configuración guardada** (si cambiaste algo, guarda primero), aunque el canal esté apagado. El resultado queda junto al botón: «Enviado a …» con qué configuración salió, o «No se pudo enviar a …» con el error real (por ejemplo `535 5.7.8 Authentication failed` o `401 Unauthorized`).
- En correo el destino es obligatorio. En Telegram, vacío va al chat del equipo. La prueba queda en «Envíos».

### Contraseñas y tokens

La contraseña del correo, el token del bot y el secreto del webhook **nunca se vuelven a mostrar**: el campo dice «Guardado». «Reemplazar» (o «Escribir») abre el campo para el valor nuevo, «Borrar» lo quita al guardar y «Deshacer» lo deja como estaba. Si no tocas el campo, se conserva.

## Pestaña «Avisos y textos»

Qué avisos se envían y qué dice cada uno en cada canal.

- **Por tipo de aviso** (Facturas, Vencimiento, Recordatorios de pago, Corte y reactivación, Pagos, Promesas, Comprobantes y Lealtad), su interruptor **«Se envía»**. **Un tipo apagado no se envía por ningún canal** y queda registrado como «Omitido».
- **Debajo, cada aviso** con su estado por canal: Correo y Telegram, «Activa» o «Apagada»; WhatsApp (Iris), el estado de su plantilla en Iris («Aprobada», «Por revisar», «Sin plantilla en Iris»…).
- Filtros: «Avisos al cliente», «Recordatorios de pago» y «Alertas al equipo» (con cuántos hay), canal y «Buscar un aviso…».

### Editar el texto de un aviso

- **Permiso:** `notificaciones.editar`. Botón «Editar» de la fila; se abre un panel a la derecha con una pestaña por canal: Correo, Telegram y WhatsApp (Iris).
- «Activa»: apagada, ese aviso no se envía por ese canal.
- «Asunto»: en correo es el asunto; en Telegram va como primera línea (vacío = sin ella). Hasta 300 caracteres.
- «Mensaje»: texto plano de hasta 4000 caracteres con variables entre llaves dobles (`{{cliente.nombre}}`, `{{factura.total_q}}`). Para mostrar algo solo en ciertos casos: `{{#estado.es_suspendido}}…{{/estado.es_suspendido}}`. «Insertar» pone una variable donde está el cursor; al pasar encima ves un ejemplo. Los montos que terminan en `_q` ya vienen en quetzales y las fechas en hora de Guatemala.
- «Ver vista previa»: cómo lo recibe el cliente con datos de ejemplo, sin guardar. Si usaste una variable que ese aviso no trae, avisa «Variables que este aviso no trae (salen vacías)».
- «Guardar»: aviso «Aviso guardado». Se usa en lo que salga desde ese momento.
- **WhatsApp (Iris):** el texto no se edita aquí; sale la plantilla aprobada de Iris con el código que se muestra. El enlace «Canales › WhatsApp por Iris» lleva a sus plantillas.

## Pestaña «Recordatorios»

Hasta **tres recordatorios** por factura sin pagar, por el canal preferido de cada cliente: cuándo sale («3 días antes del vencimiento», «El día que vence», «3 días después del vencimiento»), la hora de Guatemala y si está «Activo» o «Apagado». Su texto es el aviso «Recordatorio de pago n» de «Avisos y textos». Si no se cambiaron, salen 3 días antes, el día del vencimiento y 3 días después, a las 09:00.

- **Editar** (`notificaciones.editar`): «Días respecto al vencimiento» (de −60 a 60: negativo es antes), «Hora» y «Activo». Cambiar un recordatorio no reenvía lo que ya salió.
- Solo reciben recordatorio las facturas con saldo pendiente. No sale uno cuya fecha es anterior a la emisión ni uno de hace más de 7 días; si el servidor estuvo detenido, al volver manda solo el último que toca. Los servicios pendientes de instalación no reciben recordatorios.

## Pestaña «Envíos»

El registro de cada mensaje: a clientes, al equipo y las pruebas. Filtros por cliente, aviso, canal y estado; columnas «Fecha», «Cliente» («Equipo» si es una alerta interna), «Aviso», «Canal», «Destino» y «Estado»; los más recientes primero, en hora de Guatemala.

| Estado                  | Qué quiere decir                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| «En cola» (azul, reloj) | Está esperando salir o reintentándose                                                                                                    |
| «Enviado» (verde)       | El servidor de correo, Telegram o Iris lo aceptó                                                                                         |
| «Fallido» (rojo)        | No se pudo enviar y ya no se reintenta. El error dice por qué                                                                            |
| «Omitido» (gris)        | No se mandó a propósito: ya salió por WhatsApp, canal o tipo de aviso apagado, o WhatsApp sin el conector con Iris. El motivo lo dice |

Debajo del estado puede decir «respaldo del #…»: el correo que salió porque falló el envío por otro canal. Al tocar un envío se abre su detalle en un panel: el motivo o el error, cliente, aviso, canal y destino, intentos, fechas, origen y el texto tal como salió (o el que se iba a enviar), con «Ver cliente».

## Preguntas frecuentes y errores

| Ves                                                       | Por qué                                                                         | Qué hacer                                                                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| «No se guardó: otro usuario lo cambió» / «Alguien más cambió esta configuración» | Otra persona guardó mientras tú editabas. Tus cambios no se guardaron | Pulsa «Recargar» y vuelve a aplicar tus cambios                                                                                 |
| «Escribe correos válidos separados por coma»              | El correo de contabilidad tiene una dirección mal escrita                       | Corrige la dirección; usa coma entre una y otra                                                                                 |
| La prueba dice `Authentication failed`                    | Usuario o contraseña del correo incorrectos                                     | Reemplaza la contraseña, guarda y prueba otra vez                                                                               |
| La prueba de Telegram dice `chat not found` o `Forbidden` | El bot no está en ese grupo o el cliente nunca le escribió                      | Agrega el bot al grupo del equipo                                                                                               |
| «Plantilla Mustache inválida: …»                          | El mensaje tiene llaves mal cerradas                                            | Revisa las llaves y vuelve a guardar                                                                                            |
| Los controles están deshabilitados                        | No tienes el permiso, o la empresa está heredando la global                     | Pide el permiso o apaga «Usar la configuración global»                                                                          |
| Un aviso «Sale con el texto de Argos»                     | Su plantilla de Iris no está aprobada (o Iris no tiene una)                     | Corrígela en Iris; mientras tanto el cliente lo recibe por correo y Telegram                                                    |
| Los avisos por WhatsApp salen «Omitido»                   | Falta el conector con Iris activo o su contrato es anterior a 0.6.0             | Revisa Ajustes → Comunicación e integraciones → Integraciones → Iris                                                            |
| Un cliente dice que no le llegó nada                      | Revisa en «Envíos» filtrando por el cliente                                     | «Fallido» con destino `-`: no tiene correo ni Telegram; agrégalo en su ficha. «Omitido»: ese aviso o canal está apagado        |

## Relacionado

- [Integraciones · Iris](../integraciones/iris.md)
- [Monitoreo y alertas del servidor](../../runbooks/monitoreo.md)
- [Puesta en marcha](../../guia/puesta-en-marcha.md)
