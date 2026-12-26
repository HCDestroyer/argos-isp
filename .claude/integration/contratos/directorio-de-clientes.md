# Directorio de clientes entre varias instalaciones de Argos (análisis)

Estado: **F0 (contrato), 26 dic 2026.** Base aceptada por Iris y por el líder: el directorio vive en un Argos (el conectado a Iris), la búsqueda se reparte sin copiar datos y cada servidor manda sobre sus clientes. Iris revisó este plan contra Argos 1.48.0 y propuso las correcciones C1–C6; están en §10 y **mandan sobre el texto anterior** donde no cuadre (cada punto viejo que cambió lleva una nota «→ §10»). El contrato con Iris está en `propuesta-directorio-iris.md` (§16 de `iris.md`, 0.20.0, propuesta). Nada construido.

Pedido del PM (2026-12-09): con 3 servidores corriendo Argos, un solo buscador de clientes para todos. Se busca al cliente y, al elegirlo, se ofrece: ir a su gestión, información básica, sus servicios, o información detallada.

Marcas: **decisión propuesta** = la recomiendo; **por verificar** = hay que comprobarlo en el código antes de prometerlo.

## 1. Qué hay que resolver y qué no

Cada instalación de Argos es independiente: su base, sus usuarios, su ACL y su libro (regla 14: crecer agregando servidores). El directorio **no cambia eso**. Solo agrega una vista de búsqueda por encima. Por lo mismo:

- **No se mezclan bases ni se replica el libro.** El directorio no escribe nada en ninguna instalación.
- **El ACL de cada instalación sigue mandando.** Que alguien encuentre a un cliente no le da derecho a ver sus facturas; eso lo decide el servidor dueño del cliente con los permisos de esa persona allí.
- **Un cliente que existe en dos servidores no se fusiona.** Se muestra como «posible mismo cliente»; unirlos sería una decisión humana, y no está en alcance.

## 2. Cómo se podría construir

| | A. Consulta repartida (la búsqueda va a cada servidor) | B. Índice central (cada servidor envía un resumen) |
| --- | --- | --- |
| Idea | El directorio pregunta en paralelo a cada servidor y junta las respuestas | Cada servidor publica por eventos un resumen mínimo de sus clientes a un índice central; se busca ahí |
| Datos personales | **No se copian**; viven solo en su servidor | Se copia un resumen (nombre, teléfono, documento) |
| Frescura | Siempre al día | Al día por eventos (regla 5), más una reconciliación nocturna |
| Si un servidor está caído | Sus resultados faltan, y **se dice cuáles** | Se sigue encontrando a sus clientes (el detalle no) |
| Velocidad | La del servidor más lento (con tope de tiempo) | Inmediata |
| Complejidad | Baja: un endpoint de búsqueda y un cliente que lo llama | Alta: sincronización, huecos, reconciliación, borrados |
| Búsqueda por apellido «parecido» | Cada servidor la resuelve a su manera | Una sola, uniforme |

**Decisión propuesta: empezar con A.** Con 3 servidores (hasta unos 5), preguntar en paralelo con un tope de 2 s es rápido, no duplica datos personales y no puede quedar desactualizado. El índice central (B) solo se justifica si hay más servidores, si alguno es lento o está caído a menudo, o si se necesita buscar por similitud en todo el conjunto. La API del directorio se diseña de modo que se pueda pasar de A a B sin cambiar la pantalla.

## 3. Cómo funciona con A

```
Usuario ─▶ buscador (directorio)
              │  1. consulta en paralelo, con tope de 2 s
              ├──▶ servidor 1  POST /api/v1/directorio/servidor/buscar  (C4: nunca GET con ?q=, → §10)
              ├──▶ servidor 2
              └──▶ servidor 3
              │  2. une, ordena y marca cuáles no respondieron
              ▼
          lista de resultados (nombre, servidor, empresa, estado)
              │  3. al elegir uno: se pide el nivel de detalle al servidor dueño
              ▼
          ficha del cliente  →  «Abrir en su servidor» (autologin)
```

### 3.1 Qué hace cada nivel

| Nivel | Qué muestra | De dónde sale | Permiso que se exige en el servidor dueño |
| --- | --- | --- | --- |
| **Resultado** | Nombre, servidor, empresa, estado general (activo, suspendido, retirado), teléfono parcial (últimos 4), código del cliente | La búsqueda | `directorio.buscar` |
| **Información básica** | Nombre completo, teléfonos, correo, dirección, zona | `GET /directorio/clientes/:id` en vivo | `clientes.ver` |
| **Servicios** | Lista de servicios: plan, estado, router, dirección de instalación | `GET /directorio/clientes/:id/servicios` en vivo | `servicios.ver` |
| **Información detallada** | Documentos (NIT, CUI), saldo, facturas vencidas, promesas | En vivo | Los permisos de facturación de ese servidor (`facturas.ver`, etc.) |
| **Ir a su gestión** | Abre la ficha del cliente en el panel de ese servidor | Enlace con autologin | La persona entra con su usuario de **ese** servidor |

> → §10 (C5, C6): los niveles `resultado`, `basica` y `servicios` van con la credencial servidor-a-servidor más el actor declarado; «detallada» no tiene API (se abre en el panel del dueño con autologin) y nunca viajan saldos ni documentos entre servidores. El párrafo siguiente queda solo como historia.

Cada nivel se pide **en vivo y con la identidad de la persona** (no con un token del directorio todopoderoso). Así, si alguien tiene permiso de ver clientes en el servidor 1 pero no en el 2, el directorio le muestra lo que su ACL permite en cada uno.

### 3.2 Cómo se conectan los servidores

- **Conexión por pares:** el servidor que hace de directorio guarda, por cada servidor, su URL y una credencial de solo lectura (`directorio.buscar`), con el mismo mecanismo de códigos de conexión que ya existe entre Argos, Horus e Iris. La configuración es **por servidor**, nunca un único valor global implícito (regla 14).
- **Autologin a la gestión:** reutilizar el patrón ya probado de autologin por ticket (ticket de 60 s y un solo uso, con **vinculación** de usuarios, sin crear usuarios nunca; se usa entre Iris y Argos). La persona debe existir en el servidor destino; si no, ve «no tienes acceso a este servidor» con el motivo.
- **Cualquier servidor puede tener el rol de directorio** (es un rol, no una instalación aparte). Dónde conviene que viva: §3.3.

### 3.3 ¿Argos o Iris? (revisado en los contratos de los dos)

**Recomendación: Argos.** Un servidor Argos con el rol de directorio. Iris lo consume después, no lo aloja.

| Criterio | Argos | Iris |
| --- | --- | --- |
| Dueño de los clientes | **Sí**: los datos y su ACL viven allí | No: guarda solo una instantánea de lectura con lista blanca de campos |
| Agrupar por NIT o CUI | Puede: el dato es suyo | **Por diseño no se le da**: el contrato excluye el NIT/CUI de la búsqueda `q` del token de Iris |
| Alcance de servidores y auditoría | Encaja con su ACL y su auditoría (reglas 8 y 9) | Tendría que duplicar el ACL de otro sistema |
| Depende del otro sistema | No | Sí: Iris solo ve los clientes que Argos le manda por conector |
| Sigue funcionando sin el otro | Sí | Iris está pensado para funcionar completo sin Argos, y un directorio que depende de Argos contradice eso |
| Usuarios | Los del operador | Usuarios propios, vinculados a mano con los de Argos |

Lo que sí le da a Iris: cuando alguien atiende un ticket, Iris puede preguntarle al directorio de Argos «¿este cliente tiene otras fichas?» y mostrarlo en la ficha. Es una mejora posterior (D5) que no cambia el diseño.

**Qué servidor Argos:** uno designado como directorio. Si cae, la búsqueda deja de funcionar, pero **ningún servidor pierde su operación**; otro Argos puede tomar el rol con la misma configuración (conexiones por pares y alcances), que se exporta e importa. No se monta alta disponibilidad para esto: no hace falta todavía.

## 4. Datos personales y seguridad

| Tema | Regla |
| --- | --- |
| Qué sale en una búsqueda | Lo mínimo del nivel «Resultado»; el teléfono y el documento **siempre enmascarados** (últimos 4) |
| Buscar por documento | Solo por coincidencia **exacta** (NIT o CUI completos), que el servidor dueño resuelve; la lista nunca devuelve el documento completo |
| Quién puede buscar | Permiso nuevo `directorio.buscar`. Un servidor puede **no exponerse** si su dueño no lo activa (`directorio.exponer`) |
| Alcance | La búsqueda respeta el alcance del usuario por empresa (multiempresa): un usuario acotado a la empresa X nunca ve clientes de la Y, ni en otro servidor |
| Tránsito | Siempre por HTTPS con credencial por servidor, revocable; sin datos en URLs (la consulta va por `POST` si lleva documento) |
| Auditoría | Cada búsqueda y cada apertura de ficha deja fila en **los dos lados**: en el directorio (quién buscó) y en el servidor dueño (quién preguntó por quién), con canal `directorio` |
| Límites | Máximo de resultados por servidor (20) y límite de peticiones por usuario, para que no sirva como extractor de la cartera |
| Retención | El directorio **no guarda** resultados (con A); solo la auditoría |

## 5. Fallas previstas

| Falla | Qué pasa | Cómo se evita el daño |
| --- | --- | --- |
| Un servidor no responde o tarda | Los demás resultados salen igual, con un aviso claro: «Servidor 2 no respondió. Reintentar» | Tope de 2 s por servidor, en paralelo; **nunca** se muestra una lista como completa si faltó alguno |
| Un servidor responde con error de permisos | Se muestra como «sin acceso a este servidor» y no se reintenta | El motivo viene del ACL de ese servidor |
| Credencial revocada o rotada | Ese servidor sale como «desconectado» en la pantalla de conexiones | Prueba de conexión con estado visible (como la de SmartOLT) |
| Servidores en versiones distintas | El contrato del directorio lleva su versión; si no coincide, ese servidor sale como «versión incompatible» | Se actualiza el servidor, no se adivina |
| El mismo cliente en dos servidores | Se agrupan visualmente («posible mismo cliente») por documento coincidente; no se fusionan | Fusionar es siempre manual |
| Un nombre muy común | Muchos resultados | Tope por servidor y filtros (servidor, empresa, estado) |
| El directorio se usa para extraer datos | Límites de peticiones y de resultados; auditoría de cada búsqueda | Revisión de actividad por usuario |

## 6. Fases

| Fase | Entrega | Criterio de «hecho» |
| --- | --- | --- |
| **D0** | Decidir dónde vive el buscador: un Argos con rol de directorio, o Iris (si ya cubre lo necesario) | Una frase del PM tras revisar lo existente |
| **D1** | Endpoint `GET /directorio/buscar` en cada Argos (nivel «Resultado»), conexiones por pares, pantalla del buscador con estado por servidor | Con un servidor caído, el resto responde y se avisa; respeta el alcance por empresa |
| **D2** | Niveles «básica», «servicios» y «detallada» en vivo, con los permisos de la persona en cada servidor | Sin permiso, el nivel no se muestra |
| **D3** | «Ir a su gestión» con autologin | La persona llega a la ficha en el servidor correcto, o ve el motivo si no tiene acceso |
| **D4** (si hace falta) | Índice central por eventos para más servidores | Misma pantalla, con reconciliación nocturna sin diferencias |

Cada fase cumple la Definición de Terminado de `CLAUDE.md` §11. Permisos nuevos (con `pnpm verificar:permisos`): `directorio.buscar`, `directorio.exponer`, `directorio.conexiones`. Eventos nuevos: `directorio.conexion_cambiada` (nunca credenciales), `directorio.busqueda_realizada` (usuario, servidores consultados, cuántos resultados; nunca el texto buscado).

## 7. Caso confirmado por el PM (2026-12-09)

Los servidores son del **mismo operador**. Un cliente puede tener **servicios en lugares distintos**, cada uno atendido por un servidor, o bien **una empresa por servidor** con el mismo cliente registrado en las tres. O sea: **la misma persona existe como tres fichas, una en cada servidor.**

Eso cambia el centro del diseño: el directorio no muestra «resultados», muestra **personas**, y cada persona tiene una ficha por servidor.

```
Juan Pérez  ·  3 servidores
 ├─ Servidor Norte  · Empresa A · cliente 1042 · 1 servicio  · Activo
 ├─ Servidor Sur    · Empresa B · cliente  877 · 2 servicios · Suspendido
 └─ Servidor Este   · Empresa C · cliente 3310 · 1 servicio  · Activo
```

- **Cómo se sabe que es la misma persona:** por el **NIT o CUI exacto**. El directorio pregunta a cada servidor y agrupa a los que devuelven el mismo documento. Para no mover documentos completos entre servidores, cada servidor devuelve una **huella** del documento (HMAC con una clave compartida del operador) además de sus últimos 4; el directorio agrupa por la huella.
- **Sin documento o con documento distinto** (por ejemplo, uno lo tiene y otro no): no se agrupa solo. Aparecen separados con la marca «posible mismo cliente» (mismo teléfono o mismo nombre), y una persona con el permiso `directorio.vincular` puede confirmar el vínculo. Un vínculo confirmado se guarda en el directorio, no en los servidores.
- **Al elegir a la persona:**
  - **Resumen de la persona:** sus fichas, cuántos servicios tiene en cada servidor y su estado general (el peor estado manda: si uno está suspendido se ve, aunque los otros estén activos).
  - **Por ficha:** información básica, servicios, información detallada (según los permisos de esa persona en ese servidor) e «Ir a su gestión».
  - **Total de servicios y deuda entre servidores** (→ §10, C6: **no hay deuda ni saldos entre servidores**, ni siquiera informativos; solo el total de servicios): solo como suma informativa en la pantalla, **nunca** como un dato contable. Cada empresa lleva su propio libro; un cliente que debe en una empresa y tiene saldo a favor en otra no se compensa.
- **Lo que no se hace:** fusionar fichas, mover servicios entre servidores, ni cobrar una deuda de una empresa con un pago hecho en otra. Cada empresa sigue siendo dueña de sus datos y de su dinero.
- **Si una empresa no responde:** la persona se muestra con las fichas de las que sí respondieron y la marca «falta información de Servidor Sur». Nunca se muestra «Al día» o un total como completos con una ficha faltante.

Con este caso la fase D1 pasa a incluir el agrupamiento por huella de documento, y se agrega:

| Fase | Entrega | Criterio de «hecho» |
| --- | --- | --- |
| **D1b** | Huella del documento en la respuesta de búsqueda y agrupamiento por persona; vínculo manual de posibles duplicados | La misma persona en 3 servidores sale como una sola con 3 fichas; con un servidor caído se avisa; un documento mal escrito no agrupa en falso |

Permiso nuevo: `directorio.vincular`. Evento: `directorio.vinculo_cambiado` (nunca documentos ni nombres).

## 8. Quién ve qué: alcance de servidores (respuesta del PM, 2026-12-09)

No todas las personas tienen usuario en los tres servidores, pero **tienen que tener el permiso**, y hay que poder decidir **qué servidores le aparecen a cada persona**, incluido el caso «solo los de otros servidores» (no el suyo).

**Decisión propuesta:** el directorio tiene su **propio alcance de servidores**, que decide el administrador por usuario o por rol, aparte del ACL de cada servidor.

| Ajuste (por usuario o rol) | Efecto |
| --- | --- |
| **Servidores y empresas visibles** | Lista de servidores, y dentro de cada uno las empresas, en los que esa persona puede buscar (§8.1). Los que no estén ahí no se consultan ni se mencionan |
| **Excluir el propio** | Marca «solo otros servidores»: la búsqueda omite el servidor donde la persona trabaja (el que ya ve en su panel) |
| **Hasta qué nivel** | Para cada servidor visible: `resultado`, `basica`, `servicios` o `detalle`. Por defecto `resultado` |
| **Puede abrir su gestión** | Solo si tiene usuario vinculado en ese servidor |

Reglas:

1. **Se aplica en el directorio y otra vez en el servidor dueño.** El directorio no consulta lo que la persona no puede ver; y el servidor dueño comprueba que la credencial del directorio solo lea hasta el nivel que ese servidor permitió. Si el directorio tuviera un fallo, el servidor dueño sigue limitando.
2. **Sin usuario en el servidor** (el caso general): la persona ve **hasta donde le llegue su alcance**. Los niveles `resultado`, `basica` y `servicios` salen por los endpoints `/directorio/*` del servidor dueño, que devuelven **solo los campos del directorio** (nombre, contacto, estado, servicios con plan y estado). **Nunca** facturas, saldos, documentos completos ni credenciales. Esos datos y «Ir a su gestión» exigen usuario propio en ese servidor y el permiso allí.
3. **Con usuario en el servidor:** la información detallada y la gestión se piden con **la identidad de la persona** (autologin por ticket) y mandan los permisos de ese servidor.
4. **Sin permiso no hay directorio:** quien no tiene `directorio.buscar` no ve ni el buscador. Sin alcance de servidores configurado, no ve ninguno (denegado por defecto).
5. **Auditoría:** cambiar el alcance de una persona (`directorio.alcance_cambiado`, solo nombres) queda registrado, y cada búsqueda guarda qué servidores se consultaron.

Permisos nuevos: `directorio.alcance` (administrar quién ve qué). Se suma a `directorio.buscar`, `directorio.exponer`, `directorio.conexiones` y `directorio.vincular`.

### 8.1 Varias empresas por servidor (pregunta del PM, 2026-12-09)

Cada servidor puede tener **varias empresas** (multiempresa, `contratos/multiempresa.md`): un cliente es uno solo en el servidor y sus servicios y su dinero van por empresa (`empresas[]` en el cliente, `empresa_id` en cada servicio). El directorio lo respeta así:

- **La unidad de alcance pasa a ser (servidor, empresa)**, no solo el servidor. El administrador marca, por usuario o rol, en qué empresas de cada servidor puede buscar. Un usuario acotado a la empresa B del servidor Sur no ve nada de la empresa C del mismo servidor.
- **La ficha sigue siendo una por servidor** (hay un solo cliente), pero **lista sus empresas**, y los servicios aparecen agrupados por empresa. Solo se muestran las empresas del alcance de la persona; las demás ni se mencionan, ni cuentan en los totales.
- **Cada servidor aplica su propio filtro de empresa** (`ctx.empresaId` y el alcance del usuario del directorio en ese servidor): la credencial del directorio lleva la lista de empresas permitidas y el servidor nunca devuelve otras.
- **Mismo cliente en dos empresas del mismo servidor:** ya es un solo cliente allí, sin trabajo del directorio. El agrupamiento por huella solo une **entre servidores**.
- **Estado general:** el peor estado entre las empresas visibles. Un cliente suspendido en la empresa B y activo en la A se ve como «suspendido en B».
- **Sin alcance global no hay consolidado:** igual que en Argos (regla 13), ver todas las empresas de un servidor exige tener alcance global allí.

Ejemplo de resultado: `Juan Pérez · 3 servidores · 5 empresas` → Norte (A, B), Sur (C), Este (D, E), con los servicios de cada empresa debajo.

## 8.2 Mejoras a la propuesta (v2: lógica y aplicación)

### Lógica

| # | Mejora | Por qué |
| --- | --- | --- |
| L1 | **Resultados por goteo:** la pantalla muestra cada servidor apenas responde, con su estado («buscando», «listo», «no respondió»); no espera al más lento | La búsqueda se siente rápida y un servidor lento no la traba |
| L2 | **Interruptor de circuito por servidor:** tras 3 fallos seguidos, ese servidor se salta durante 30 s y figura «en pausa» con su causa y botón «Reintentar ahora» | Un servidor caído no agrega 2 s a cada búsqueda. Es disponibilidad, no consistencia de datos, así que no rompe la regla de no usar TTL |
| L3 | **Búsqueda exacta y aproximada separadas:** documento, teléfono y código van por coincidencia exacta; el nombre pide al menos 3 caracteres y se normaliza (sin tildes ni mayúsculas) | Evita respuestas enormes y que se use para extraer la cartera |
| L4 | **Identidad en tres niveles:** `mismo` (huella del documento coincide), `posible` (nombre o teléfono parecidos) y `separado` (una persona confirmó que **no** es el mismo). Los vínculos y separaciones se guardan en `directorio.vinculos`, nunca en los servidores | Un falso «mismo» o un falso «distinto» se corrigen una vez y no vuelven |
| L5 | (→ §10, C2 y C3: se normaliza con `limpiarDocumento` **conservando** el dígito verificador, el pasaporte lleva país, y la huella nunca sale de los servidores Argos) **Huella con clave del operador:** HMAC del documento normalizado (NIT sin guion ni dígito, CUI de 13 dígitos) con una clave compartida por los servidores del operador; rotable | Los servidores no se pasan documentos completos y no se puede deducir el documento de la huella sin la clave |
| L6 | **Alcance efectivo = intersección:** lo que el directorio le permite a la persona ∩ lo que el servidor permite a la credencial del directorio. Por defecto, denegado | Dos candados independientes |
| L7 | **Motivo de consulta** para los niveles `servicios` y `detalle` (lista corta: «atención al cliente», «cobranza», «soporte», «otro»), guardado en la auditoría | Disuade el uso curioso y da evidencia si alguien pregunta |
| L8 | **Versión del contrato:** `GET /directorio/version` y negociación por semver; un servidor con otra versión mayor figura «versión incompatible» | Actualizar los servidores no tiene que ser simultáneo |
| L9 | **Credencial por servidor:** con las empresas permitidas, rotación y revocación; con lista de IP permitidas opcional | La fuga de una credencial no abre todo |

### Aplicación (panel)

| # | Pantalla | Qué tiene |
| --- | --- | --- |
| P1 | **Buscador** (`/directorio`) | Un campo, filtros por servidor, empresa y estado; resultados por persona con sus fichas; vista rápida lateral al elegir (no saca de la lista); en teléfono, pantalla completa con la acción principal abajo |
| P2 | **Atajo global** | En la búsqueda general del panel (Ctrl K), una opción «Buscar en otros servidores» cuando el usuario tiene el permiso. Así no hace falta recordar otra pantalla |
| P3 | **Conexiones** (`/configuracion/directorio/servidores`) | Lista de servidores con estado, versión, última respuesta y «Probar»; alta con código de conexión |
| P4 | **Alcances** (`/configuracion/directorio/alcances`) | Matriz por rol y por usuario: servidor × empresa × nivel, con «Excluir el propio». Muestra de dónde viene cada valor (rol o ajuste del usuario) |
| P5 | **Vínculos** (`/configuracion/directorio/vinculos`) | Posibles duplicados por confirmar, vinculados y separados, con quién y cuándo |
| P6 | **Bitácora** | Búsquedas y aperturas de ficha, filtrables por persona y por servidor |

Reglas de pantalla (`CLAUDE.md` §10): solo componentes de Nuxt UI, tipos del OpenAPI, claro y oscuro, 390 y 1280 px, error visible con «Reintentar» y nunca un total calculado sobre datos que faltan. El diseño de las seis pantallas va a `.claude/diseno/` y el PM lo aprueba antes de programar.

## 9. Decisiones y preguntas

Decidido por el PM (2026-12-09):
- El alcance de servidores se administra **por usuario y por rol**, ambos (el rol da el valor por defecto y el usuario lo ajusta).

Recomendado, a confirmar por el PM:
1. **Argos aloja el directorio** (§3.3), e Iris lo consulta más adelante.
2. Empezar con la consulta repartida (A).

Abierto:
3. ¿Todos los clientes tienen NIT o CUI? Los que no, solo se agrupan a mano.

## 10. Revisión de Iris y decisiones (26 dic 2026, F0)

Iris revisó el plan contra Argos 1.48.0. Base aceptada: el directorio vive en un Argos, la búsqueda se reparte sin copiar datos (opción A) y cada servidor manda sobre sus clientes. **Iris pregunta a su Argos y ese Argos pregunta a los otros.** Esta sección manda sobre §1–§9 donde no cuadren.

### 10.1 Decisiones del líder

| # | Decisión |
| --- | --- |
| DL1 | **El Argos directorio es el que está conectado a Iris** (el del conector `integraciones.iris_conector`). Un operador con varios Iris no está en alcance. |
| DL2 | **Por defecto nadie puede buscar.** `directorio.buscar` lo asigna un admin a una persona o a un rol del Argos directorio; además, **en cada servidor dueño** la credencial servidor-a-servidor del directorio solo lee lo que ese servidor habilitó (empresas, nivel máximo y cantidad). Sin las dos cosas no hay resultados de ese servidor. |
| DL3 | Supuesto F0 (§9 punto 1 y 2): Argos aloja el directorio y se empieza con la consulta repartida. Quedan confirmados por la base aceptada. |

### 10.2 Correcciones de Iris (C1–C6), aceptadas

| # | Corrección | Cómo queda en el contrato |
| --- | --- | --- |
| C1 | **Nunca agrupar por la huella de NIT/CUI si es CF, vacío o inválido.** Un NIT de empresa se muestra como «misma empresa», no «misma persona». Coincidir agrupa en pantalla y **nunca fusiona**. | No llevan huella de documento: `tipo_documento_fiscal = cf`, `nit_cui` nulo o vacío, `nit_cui_invalido = true`, o un valor que `validarDocumentoFiscal` no acepta. Grupo `misma_empresa` si alguna ficha del grupo es `tipo = empresa`; si no, `misma_persona`. El grupo es solo de pantalla; nada se escribe en ningún servidor. |
| C2 | **Normalizar con `limpiarDocumento`, conservando el dígito verificador.** Pasaporte, con país. | NIT y CUI: `limpiarDocumento` (sin espacios ni guiones, mayúsculas), dígito verificador incluido, país `GT`. Pasaporte: `limpiarDocumento` + `pais_fiscal`. Ver pregunta Q1 sobre NIT ↔ CUI. |
| C3 | **La huella y su clave nunca salen de los servidores Argos** (ni navegador, ni Iris, ni logs). A Iris le llega un número de grupo válido solo para esa búsqueda. La huella lleva versión de clave para rotarla. | Huella = HMAC-SHA256 con la clave del operador `vN`; viaja solo en la respuesta servidor-a-servidor (dueño → directorio) y el directorio la quita antes de responder. `grupo` es un entero efímero (1, 2, 3… por respuesta). En logs, `RUTAS_OCULTAS_LOG`; nunca en `audit.*`. Rotación: durante el cambio, el dueño manda las huellas de las versiones activas (como mucho dos). |
| C4 | **Siempre `POST /directorio/buscar`, nunca GET con `?q=`.** | También entre servidores (`POST /directorio/servidor/buscar`). |
| C5 | **Un solo modelo de permisos.** `resultado`, `basica` y `servicios` van con la credencial del directorio más el actor declarado (el actor solo sirve para auditoría y topes). El dueño limita por empresa, nivel y cantidad. `detallada` no tiene API: se abre en el panel del dueño con autologin. | Reemplaza §3.1 (detallada por API) y el «con la identidad de la persona» de §3.1/§8 regla 3: la identidad de la persona solo cuenta al **entrar** al panel del dueño (F4). |
| C6 | **Nada de deuda ni saldos entre servidores.** | Ningún nivel lleva saldo, deuda, facturas, promesas ni montos. Reemplaza la «suma informativa» de §7. |

**Menores (aceptados):**

- «Posible mismo cliente» por teléfono usa la **huella del teléfono normalizado** (`normalizarTelefono`, forma E.164 sin separadores), con las mismas reglas de C3. Grupo `posible`; nunca `misma_persona`.
- Se reutilizan `buscarClientes` (con `coincidencias[]`, sin NIT/CUI), `normalizarTelefono`, `limpiarDocumento` y `destino_seguro.ts` (toda URL de otro servidor pasa por `errorDestinoProhibido`).
- Quedan para después: **L7** (motivo de consulta), **P6** (bitácora con pantalla propia) y **D4** (índice central). **La auditoría va desde el inicio** (F1) en los dos lados.
- Iris nunca busca ni recibe NIT/CUI: busca por nombre, teléfono y código.

### 10.3 Fases (reemplazan D0–D4 de §6 y D1b de §7)

| Fase | Quién | Entrega | Criterio de «hecho» |
| --- | --- | --- | --- |
| **F0** | Argos (A1) + Iris | Este texto, `propuesta-directorio-iris.md` (§16 de `iris.md`, 0.20.0) y maquetas en `.claude/diseno/` | Iris acepta el texto; el PM aprueba las maquetas |
| **F1** | Argos | Conexión entre servidores (canje, credencial, firma, versión), alcances (servidor × empresa × nivel, por rol y por usuario), `POST /directorio/buscar` y `POST /directorio/clientes/leer` con C1–C6, topes y auditoría; capacidad `directorio_clientes` hacia Iris | Las pruebas de §16.10 de la propuesta pasan; con un servidor caído el resto responde y se avisa |
| **F2** | Iris | Buscador y vista rápida en Iris consumiendo §16 | Iris no guarda resultados; muestra el estado de cada servidor |
| **F3** | Argos | Agrupar por persona (huella de documento y de teléfono, `grupo` efímero); vínculo y separación manual (L4, `directorio.vincular`) | La misma persona en 3 servidores sale como un grupo; CF, inválido y NIT de empresa no agrupan como persona |
| **F4** | Argos (+ Iris) | «Abrir en su Argos» con autologin al panel del dueño (nivel `detallada` y gestión) | La persona llega a la ficha del dueño con su usuario de allí, o ve el motivo |

En F1 y F2 los campos `grupo` y `grupo_tipo` existen y solo se llenan para `misma_ficha` (el mismo cliente en dos empresas del mismo servidor, sin huella); el resto va `null` hasta F3, e Iris lo tolera desde el inicio.

**Requisito de Iris (26 dic 2026):** el nivel `resultado` trae también el lugar y el número de servicios, para distinguir a dos clientes con el mismo nombre, y nunca la dirección exacta. Queda en §16.4 de la propuesta como `zona { id, nombre }`, `municipio` (de la zona del cliente, Q9 decidida), `servicios_total` (de esa empresa) y `servicios_total_cliente` (de las empresas del alcance en ese servidor).

**Segunda vuelta de Iris (26 dic 2026), en §16 de la propuesta:**

- **`servidor_uid` estable:** cada instalación genera una vez un UUID (`core.instalacion`), lo da en el canje, en `GET …/servidor/version` y en cada respuesta; sobrevive a reconectar. El directorio lo comprueba en cada respuesta y, si cambió, marca `sin_acceso` / `uid_cambiado` y avisa al admin. Una base restaurada en otra máquina no expone el directorio hasta que un admin corre `node ace directorio:servidor_uid --regenerar` (copia) o `--adoptar` (mismo servidor, otra máquina); el instalador deja una marca por máquina y el restaurador pregunta. `leer` acepta `servidor_uid` o `servidor_id` (uno de los dos); Iris guarda el uid y usa `servidor_id` solo en la sesión.
- **Copia mínima del ticket** por (`servidor_uid`, `empresa.id`, `cliente_id`): se refresca si quien abre el ticket puede leer y la copia tiene más de 15 min; sin vínculo o permiso se ve la copia sin error; con `404` se anonimiza y con otro error se conserva y se dice; no entra en la instantánea de §2.2.
- **`GET /directorio/servidores`:** servidores del alcance con `nivel_maximo` efectivo y el último `estado` conocido (Redis, sin consultar a los dueños; no es caché de clientes). No deja auditoría: es lectura de configuración propia. Iris la usa para buscar solo en los otros servidores.
- El nivel `servicios` va **sin router** en esta versión (§2.4 de `iris.md`: el router solo con `servicios.ver_red`). Iris busca al pulsar un botón, con un solo estado «Buscando».

### 10.4 Permisos y eventos (ajustados)

- Permisos nuevos en Argos: `directorio.buscar` (buscar y leer hasta el nivel del alcance), `directorio.alcance` (administrar quién ve qué), `directorio.conexiones` (alta, prueba y baja de servidores en el directorio), `directorio.exponer` (en el dueño: emitir y revocar credenciales para otros directorios), `directorio.vincular` (F3). Todos con `pnpm verificar:permisos`.
- El token de Iris suma `directorio.buscar` por migración, **solo para abrir la ruta**: decide el usuario de Argos vinculado al `X-Iris-Actor` (mismo patrón que §7.7 de `iris.md`).
- Eventos internos (no van a Iris): `directorio.conexion_cambiada` (servidor_id, accion, campos[]; nunca credenciales), `directorio.alcance_cambiado` (rol_id o usuario_id, campos[]). Se **retira** `directorio.busqueda_realizada` del catálogo propuesto: la búsqueda no cambia estado, queda en `audit.acciones` (regla 9) y no hace falta un evento.

### 10.5 Preguntas que deja la revisión contra el código

| # | Pregunta | Dónde no cuadra | Propuesta de A1 |
| --- | --- | --- | --- |
| Q1 | ¿Un CUI guardado como `nit` en un servidor y como `cui` en otro es la misma persona? | `normalizarNitCui` acepta 13 dígitos como CUI **o** como NIT (`apps/api/app/core/nit_cui.ts`), y la SAT usa el CUI como NIT | La huella de NIT y CUI no lleva el tipo: `doc:v1:GT:<valor limpio>`. El mismo número es la misma huella. El pasaporte sí lleva tipo y país (`pas:v1:<pais>:<valor>`). |
| Q2 | ¿Qué pasa con los teléfonos viejos sin normalizar? | `telefonos.ts`: los datos existentes **no se migraron**; `normalizarTelefono` devuelve `null` para los mal escritos | Sin forma normalizada, no hay huella de teléfono (no agrupa). La búsqueda por teléfono de Iris compara solo contra la forma normalizada; un teléfono viejo mal escrito puede no encontrarse. ¿Migración de normalización aparte? |
| Q3 | ¿«Misma empresa» si una ficha es `tipo = empresa` y la otra `persona` con el mismo NIT? | `core.clientes.tipo` es por ficha y puede diferir entre servidores | `misma_empresa` si cualquiera es empresa (lo conservador: nunca afirma «misma persona» sobre un NIT de empresa). |
| Q4 | ¿Buscar por documento exacto desde el panel del directorio? | Iris queda fuera (C2/§16), pero el panel de Argos podría | En F1 no. Si se pide, el directorio manda la **huella** del documento buscado (no el número) y el dueño compara con huellas indexadas; exige columna con índice por versión de clave. Decisión del PM. |
| Q5 | `destino_seguro.ts` revisa el literal del host, no resuelve DNS | Un nombre que resuelve a `127.0.0.1` pasa la revisión | Para el directorio basta igual que en las demás integraciones (el admin del directorio configura la URL y la credencial viene de un canje). Si el líder quiere más, que el cliente HTTP valide la IP ya resuelta. |
| Q6 | ¿Las empresas demo entran al directorio? | §15 de `iris.md`: nada de la demo sale a personas | Fuera por defecto; entran solo si el alcance de la persona las lista explícitamente, y salen con `empresa.es_demo: true`. |
| Q7 | Paginación | Regla 7 pide cursor en listas | El directorio **no pagina** a propósito (tope de 20 por servidor, anti-extracción). Excepción documentada en §16. |
| Q8 | Estado del interruptor de circuito con varias copias de la API | Regla 14: nada en memoria compartida | El contador de fallos y la pausa viven en Redis por servidor; es disponibilidad, no consistencia, así que la pausa de 30 s no rompe la regla 5. |
| Q9 | ¿De dónde sale el municipio del resultado (requisito de Iris)? | Argos **no guarda municipio** en `core.clientes` ni en `core.servicios`: solo en `core.empresas` y `fiscal.establecimientos`. El lugar del cliente es `zona_id` → `core.zonas`, un catálogo con el nombre que elige cada operador (puede ser un municipio o un barrio) | **Decidido por el líder (26 dic):** en F1 `core.zonas` gana `municipio` opcional (texto, lo llena el operador); el resultado lleva el de la zona del cliente o `null`. Nunca se deduce de la dirección libre. |
| Q10 | ¿Dónde vive `servidor_uid` y qué pasa con varias máquinas por instalación? | No existe hoy una tabla de identidad de la instalación; regla 14: varias copias de la API | Tabla de una fila `core.instalacion (servidor_uid uuid)` creada por migración (`node ace make:migration`); la marca de `/etc/argosisp/instalacion` la escribe el instalador con el mismo valor en cada máquina. A confirmar con A6 (instalador y `argosisp restaurar`). |

### 10.6 Actualizar varios servidores (contrato Iris 0.20.1, `contrato_directorio` 1.1.0)

`contrato_directorio` 1.1.0 es una menor de 1.0.0: el dueño distingue `404 cliente_no_encontrado` (no existe en ese servidor) de `404 cliente_fuera_de_empresa` (existe pero ya no está en esa empresa). Un dueño en 1.0.0 manda `cliente_no_encontrado` en los dos casos, así que el directorio, si el dueño informa < 1.1.0, lo convierte en `cliente_fuera_de_empresa`: Iris conserva su copia (más vale no borrar que borrar de más).

**Orden al actualizar:** primero los servidores dueños y luego el Argos conectado a Iris (el directorio). Mientras un dueño siga en 1.0.0, sus clientes borrados de verdad llegan a Iris como `cliente_fuera_de_empresa` y la copia del ticket no se anonimiza hasta que ese dueño se actualice.
