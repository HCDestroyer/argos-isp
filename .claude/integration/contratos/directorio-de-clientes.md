# Directorio de clientes entre varias instalaciones de Argos (análisis)

Estado: **análisis para decisión del PM**. Nada construido.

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
              ├──▶ servidor 1  GET /api/v1/directorio/buscar?q=…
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
  - **Total de servicios y deuda entre servidores:** solo como suma informativa en la pantalla, **nunca** como un dato contable. Cada empresa lleva su propio libro; un cliente que debe en una empresa y tiene saldo a favor en otra no se compensa.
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
| L5 | **Huella con clave del operador:** HMAC del documento normalizado (NIT sin guion ni dígito, CUI de 13 dígitos) con una clave compartida por los servidores del operador; rotable | Los servidores no se pasan documentos completos y no se puede deducir el documento de la huella sin la clave |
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
