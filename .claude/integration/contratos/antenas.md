# Contrato · Antenas como punto de acceso (propuesta, pendiente de decisión)

Dueño: **A1**. Estado: **propuesta, sin código**. Versión 0 (2026-12-03).

Pedidos del PM del 3 dic 2026:

1. Para activar servicios inalámbricos hace falta una lista de antenas: los AP o sectores de los que cuelgan los CPE. Por ahora se cargan a mano en Argos.
2. Una antena puede tener su propio rango de IP: «a veces pueden estar en bridge, pero por seguridad cada antena puede tener asignado un rango».
3. «Es bastante similar a PON, PPPoE server, rango»: la antena es el gemelo inalámbrico del puerto PON dentro de la red de acceso (`red-acceso.md`), no una isla aparte.
4. «¿Pero no se debe hacer lo mismo en varios lugares?»: un solo mecanismo para PON y antena, y un solo dueño de los datos.

Este documento propone el camino. A1 se detuvo antes de escribir código porque la opción de una sola tabla obliga a migrar `network.olt_puertos_pon`, que usan A6 (traer y deshacer de SmartOLT) y A4 (panel). El líder elige la opción (§7) y después se implementa en una PR.

## §1 Modelo: un punto de acceso con tipo

```
Fibra:       OLT ── punto de acceso tipo pon ──┐
Inalámbrico: Router ── punto de acceso tipo antena ──┤
                                                     ├─ VLAN ── servidor PPPoE ── red IPv4 (opcional)
                                                     └─ rango propio: redes IPv4 reservadas (opcional)
Servicio ── punto_acceso_id (opcional) ── la IPAM toma la IPv4 del rango del punto, si lo tiene
```

### `network.puntos_acceso`: la tabla actual de puertos PON, renombrada

| Columna | Tipo | Regla |
| --- | --- | --- |
| `tipo` | text NOT NULL DEFAULT `pon` | `pon` o `antena` |
| `olt_id` | bigint NULL → `network.olts` | obligatorio en `pon` y null en `antena` (CHECK) |
| `identificador` | text NULL | `pon`: `marco/slot/puerto` como hoy, único por OLT. `antena`: null |
| `router_id` | bigint NULL → `network.routers` | obligatorio en `antena`. En `pon` es null: el router sale de sus VLAN, como hoy |
| `nombre` | text NULL | obligatorio en `antena` (único por router sin distinguir mayúsculas, 409 `punto_duplicado`). En `pon` es null y se muestra el identificador |
| `empresa_id` | bigint NULL | null = compartido. En `pon` sigue siendo la de su OLT |
| `zona_id` | bigint NULL → `core.zonas` | opcional; la zona es solo un área geográfica y nunca lleva rango |
| `activo` | boolean NOT NULL DEFAULT true | inactivo = no se ofrece a servicios nuevos |
| `descripcion` | text NULL | como hoy |
| `origen` | text NOT NULL DEFAULT `argos` | `argos` o el nombre del sistema externo dueño del dato (§5) |
| `id_externo` | text NULL | único por `origen` cuando no es null |
| `version`, `created_at`, `updated_at` | | como hoy |

### `network.puntos_acceso_antena`: los datos que solo tiene una antena (1:1)

`punto_acceso_id` (PK y FK), `tipo_antena` (`sectorial`, `ptmp`, `ptp` u `omni`), `marca`, `modelo`, `ip_gestion` (inet), `frecuencia_mhz`, `ancho_canal_mhz`, `ssid`, `coordenadas` ("lat,lng", como en routers), `azimut_grados` (0–359) y `altura_m`. **Nunca contraseñas del equipo.** Si algún día hacen falta credenciales de gestión, será una decisión aparte.

### Columnas comunes en otras tablas (las dos clases de punto usan la misma)

- `network.vlans.puerto_pon_id` pasa a apuntar a `puntos_acceso` de cualquier tipo. Se expone como `punto_acceso_id`, y `puerto_pon_id` queda como alias de solo los de tipo `pon` mientras el panel y A6 lo usen. El tope de 2 VLAN por punto aplica solo a `pon`. En `antena`, la VLAN tiene que ser del router de la antena (422 `vlan_de_otro_router`).
- `network.redes_ipv4.punto_acceso_id` (NULL): es el **rango** del punto. Una red pertenece a lo sumo a un punto, así que queda reservada para él: otro punto no puede tomarla (409 `red_de_otro_punto`). La red tiene que ser del router del punto. En `pon`, ese router es el de alguna VLAN del puerto, y un puerto sin VLAN da 422.
- `core.servicios.punto_acceso_id` (NULL): de qué puerto PON o antena cuelga el servicio. Tiene que ser del router del servicio (422 `punto_de_otro_router`), compartido o de su empresa (422 `punto_de_otra_empresa`) y estar activo cuando es nuevo para el servicio (422 `punto_inactivo`).

Compatibilidad: el renombre deja una vista actualizable `network.olt_puertos_pon` (`SELECT id, olt_id, identificador, descripcion, version, created_at, updated_at FROM network.puntos_acceso WHERE tipo = 'pon' WITH CHECK OPTION`). Así A6 (`traer_elemento_smartolt`, `deshacer_traida_smartolt`, `smartolt_simular`, `equipos.ts`), las acciones de puertos PON y el panel siguen igual sin tocarse. La vista se quita cuando A4 y A6 pasen al nombre nuevo.

## §2 IPAM: una sola regla para los dos tipos

`asignarIpv4` y `reconciliarAsignaciones` (`#network/ipam_v4`, `#core/asignaciones_servicio`) reciben el punto del servicio. Es el mismo código para PON y para antena:

| Caso | IPv4 |
| --- | --- |
| Punto **con rango** | Solo de sus redes. Rango lleno → **409 `punto_sin_ipv4`**, con el nombre del punto en `detail` y en `errors[]`. Nunca cae en silencio a otra red. Una `ipv4` o una `red_ipv4_id` pedidas a mano fuera del rango → 422 `ip_fuera_del_punto` |
| Punto **sin rango** (bridge) o servicio sin punto | De las redes del router, como hoy, **sin tocar las redes reservadas de otro punto**. Una IP pedida a mano en una red reservada de otro punto → 422 `red_de_otro_punto` |
| PPPoE sin IPv4 fija (pool) | Como hoy. Si el punto tiene rango, la IP sale del rango salvo que se pida `ipv4: null` |

- El rango del punto manda sobre la red del servidor PPPoE y sobre la IP pública del plan. Si los dos chocan, gana el rango y se avisa en `warnings`.
- **Estable**: una IP vigente se conserva al editar otros campos. Solo se reubica en el alta, al cambiar de punto o de router, o al pedirla a mano. Así, asignar después una red a un punto no mueve a nadie de golpe.
- Quitar una red de un punto no mueve las IP vigentes. Asignarle una red que ya tiene servicios de otro punto tampoco los mueve. Las dos cosas se ven en la ocupación.

## §3 Cambiar el punto de un servicio

`PUT /servicios/:id` con `punto_acceso_id` (también `antena_id` como alias, §6):

- La IP sigue siendo válida (el punto nuevo no tiene rango y la IP no está en una red reservada de otro, o la IP ya es del rango nuevo) → `servicio.config_cambiada` con `campos: ['punto_acceso']`. **Sin Disconnect**: `coa` ignora los campos que no conoce y RouterOS no tiene nada que corregir. No abre tramo en `asignaciones_historial`.
- La IP tiene que pasar al rango del punto nuevo → `campos: ['punto_acceso', 'ips']` y `asignacion.cambiada`. Desconecta igual que cualquier cambio de IP.
- Al cambiar de router, un punto que no es del router nuevo se quita solo (`punto_acceso` en `campos`), salvo `routers.unir`: el punto pasa al router que queda junto con sus redes, porque es el mismo equipo.

## §4 API, permisos y eventos

| Método y ruta | Permiso | Notas |
| --- | --- | --- |
| `GET /puntos-acceso?tipo=&router_id=&olt_id=&zona_id=&activo=&q=&cursor=&limit=` | `red_acceso.ver` | Filtra por la empresa activa más lo compartido, y por el alcance de router y zona. Cada fila trae `redes_ipv4[]` con su `ocupacion` (`OcupacionPool`), la `ocupacion` sumada del rango (null sin rango), `vlans[]`, `servicios` (no retirados) y `antena` (o null) |
| `GET /puntos-acceso/:id` | `red_acceso.ver` | |
| `POST /puntos-acceso` | `olts.editar` (pon) o `antenas.crear` (antena) | `tipo`, los datos comunes, `antena{}`, `redes_ipv4_ids[]` |
| `PUT /puntos-acceso/:id` | `olts.editar` o `antenas.editar` | `version` (409). `tipo`, `olt_id` y `router_id` no se editan |
| `POST /puntos-acceso/:id/desactivar` y `/activar` | `antenas.desactivar` o `olts.editar` | `version` |
| `DELETE /puntos-acceso/:id` | `olts.editar` o `antenas.eliminar` | Solo sin historial (`eliminar.md`): con servicios, también retirados → 422 `punto_con_historial`; con VLAN → 409 `punto_con_vlans`. Las redes del rango se liberan con su diff |
| `GET /antenas`, `GET /antenas/:id` | `red_acceso.ver` | Alias de `?tipo=antena` para Iris y el panel |

- Los puertos PON siguen con sus rutas de hoy (`/olts/:id/puertos-pon`, `/puertos-pon/:id`), que llaman a las mismas acciones.
- Permisos nuevos: `antenas.crear`, `antenas.editar`, `antenas.desactivar` y `antenas.eliminar` (`tecnico` y `admin`). Para ver alcanza `red_acceso.ver`, como en las OLT.
- **Evento:** `red_acceso.cambiada`, emitido por la misma función para los dos tipos: `entidad: 'puerto_pon'` o `'antena'`, `router_id` (el de la antena; null en `pon`), `estado: null` y `campos[]` (`redes_ipv4` cuando cambia el rango). No se usa `catalogo.cambiado`.
- `GET /routers/:id/red-acceso` suma `antenas[]` junto a `olts[]`, para que el panel muestre fibra e inalámbrico lado a lado.
- Vistas: `Servicio` suma `punto_acceso_id` y `punto_acceso` (`{ id, tipo, nombre }`), opcionales hasta que las fixtures los traigan. `RedIpv4` suma `punto_acceso_id`. Y `GET /servicios?punto_acceso_id=`.

## §5 Un solo dueño del dato

- `origen = 'argos'`: Argos es el dueño y el panel lo edita.
- `origen ≠ 'argos'` (el sistema externo de red: antenas, NAP, IP, diagramas): **solo lectura en Argos**. Editar, desactivar, eliminar o cambiar el rango desde el panel o la API responde **409 `punto_de_sistema_externo`**. Solo escribe la sincronización: un usuario de integración con el permiso `puntos_acceso.sincronizar`, que hace un upsert por (`origen`, `id_externo`) pasando por las mismas acciones, con auditoría y eventos. Ligar un servicio a ese punto sí se hace en Argos, porque es un dato del servicio.
- El paso de `argos` a un origen externo es una adopción única por punto: se toma el dato, se fija `origen` y `id_externo` y desde ahí manda el otro sistema. Nunca se edita lo mismo en dos sistemas.
- Lo que SmartOLT trae hoy (puertos PON con `core.ids_externos` `smartolt:<instancia>`) sigue con `origen = argos`: SmartOLT no es el dueño de la red. Si el sistema externo de red llega a ser dueño también de los puertos PON, se adoptan igual.

## §6 RouterOS, administrado/adoptado e Iris

- El punto de acceso **no es un objeto de RouterOS**: no tiene `estado` administrado o adoptado. Sus VLAN y servidores PPPoE conservan su propio `estado`, y `routeros` los reconcilia igual sea el padre un puerto PON o una antena (el consumidor ya ignora la `entidad` `puerto_pon` y va a ignorar `antena`). **No hace falta trabajo de A2.**
- Iris (propuesta aditiva en `a1.md`): `wireless.antena_id` opcional en `POST /servicios/:id/aprovisionar` (§12.2), junto a `ap` y `sector`, que siguen como texto libre; y `GET /antenas?router_id=` para su lista de lectura. El campo `punto_acceso` en `campos[]` de `servicio.config_cambiada` solo sale hacia conectores con la versión que lo acepte.

## §7 Opciones que se evaluaron

| Opción | A favor | En contra |
| --- | --- | --- |
| **A · Una tabla `puntos_acceso` (renombrar la de puertos PON) más una extensión 1:1 para la antena, con vista de compatibilidad** (la propuesta) | Un solo mecanismo de verdad: VLAN, rango, IPAM, ocupación, evento y pantalla. A6 y A4 no se tocan en la primera PR | Migración sobre una tabla viva. La vista actualizable debe probarse con lo que escribe A6 (insertar con `returning`, borrar y la cascada desde la OLT). El FK de `vlans` pasa a admitir antenas, y la regla por tipo la valida la acción |
| B · Agregar `tipo` y las columnas de antena a `olt_puertos_pon` sin renombrarla | Riesgo casi nulo | El nombre engaña: antenas en una tabla «de puertos de OLT». Deuda que alguien tendría que pagar después |
| C · Tabla `antenas` aparte con un módulo compartido | No migra nada | Igual son dos FK en `vlans`, en `redes_ipv4` y en `servicios`, o FK polimórficas sin integridad. Es la copia paralela que el PM no quiere. **Descartada** |

Recomendación de A1: **A**. Si el líder prefiere no migrar ahora, **B**, con el renombre más tarde, cuando A4 y A6 cambien de nombre.

## §8 Mover un punto de acceso a otro router (pedido del PM, 3 dic 2026)

«Se cambie una antena hacia otro router, esos clientes se quitan del router anterior (si está activo), nada lo limita, y así vez los migra al otro, llevando siempre un histórico». Vale igual para un puerto PON: es el mismo mecanismo.

**Acción** `puntos_acceso.mover_router` (permiso del mismo nombre, solo `tecnico` y `admin`; etiqueta en `bitacora.ts`: «Punto de acceso movido a otro router»).

```
POST /api/v1/puntos-acceso/:id/mover-router   (también /antenas/:id/mover-router)
{ "version": 4, "router_id": 12, "rango": { "red_id": 88 } | "automatico" | "mover_red", "motivo": "texto" }
Idempotency-Key opcional
→ 202 { movimiento_id, estado: "en_curso", total, movidos: 0 }
→ 409 conflicto_version · 409 movimiento_en_curso (ya hay uno abierto para el punto: devuelve su id)
→ 422 rango_insuficiente { errors[]: servicios: 120, libres: 64, red_id } — no cambia nada
→ 422 punto_de_sistema_externo — no aplica: mover es un cambio de red, no de dato del punto (§5); se permite
```

### Reglas

1. **Nada lo limita.** No se consulta al router anterior: puede estar caído. Su limpieza la hace `routeros` cuando vuelve (§8.3).
2. **Rango** (se decide y se valida antes de cambiar nada, todo o nada):
   - `{ red_id }`: una red del router nuevo, libre de otro punto, que alcance para todos los servicios del punto (cuenta sus IPs libres).
   - `automatico`: la primera red del router nuevo sin punto y con libres suficientes (por id).
   - `mover_red`: las redes del rango del punto se mueven al router nuevo (como en `routers.unir`), **solo si** ningún otro servicio ni servidor PPPoE del router anterior las usa; si no, 422 `red_en_uso`. Las IPs no cambian y nadie pierde su IP.
   - Sin rango (bridge): los servicios toman IP de las redes del router nuevo con la regla de §2; si no caben, 422 `rango_insuficiente` antes de empezar.
   - Si no cabe: 422 con los números (`servicios`, `libres`) y no cambia nada.
3. **Paso del punto** (transacción corta): `router_id` del punto (en `pon`, sus VLAN), el rango elegido, fila de historial, fila de movimiento con la lista de servicios (`pendiente`) y `red_acceso.cambiada` con `accion: 'movida'` y `campos: ['router_id', …]`.
4. **Servicios** (job BullMQ `red_acceso:mover`, lock por punto de acceso, reanudable): por cada servicio pendiente, una `EditarServicio` anidada (`router_id`, la IP del rango nuevo si cambia, `punto_acceso_id` igual) en su propia transacción con su diff (`router`, `ips`) y su `servicio.config_cambiada` con `router` (+ `ips`) y `asignacion.cambiada`. Marca el resultado en la fila del movimiento en la misma transacción: `movido` o `fallido` con motivo. Correrlo otra vez solo toma los `pendiente` y los `fallido` (idempotente: un servicio ya en el router nuevo se marca `movido` sin otra edición).
5. **Progreso**: `GET /puntos-acceso/movimientos/:id` → `{ id, punto_acceso_id, de_router_id, a_router_id, estado (en_curso | terminado | con_fallos), total, movidos, fallidos, limpieza_pendiente, servicios[]: { servicio_id, resultado, motivo }, iniciado_por, iniciado_en, terminado_en }`. Es lo que lee la isla dinámica («Moviendo 37 de 120 clientes»). `POST …/movimientos/:id/reintentar` vuelve a encolar lo fallido.
6. **Historial**:
   - `network.puntos_acceso_routers` (`punto_acceso_id`, `router_id`, `desde`, `hasta`, `movido_por`, `motivo`, `movimiento_id`); el alta abre el primer tramo.
   - `network.puntos_acceso_movimientos` y `network.puntos_acceso_movimientos_servicios` (resultado por servicio).
   - Por servicio: el diff de `router` e `ips` en `audit.cambios` y el tramo de `asignaciones_historial`.
   - `GET /puntos-acceso/:id/historial` → tramos de router con su movimiento.
7. **Evento**: `red_acceso.cambiada` (`entidad: 'antena'` o `'puerto_pon'`, `accion: 'movida'`, `router_id` = el nuevo, `campos: ['router_id']`) al pasar el punto, y `punto_acceso.movido { movimiento_id, punto_acceso_id, empresa_id, de_router_id, a_router_id, total, movidos, fallidos }` al terminar el job (lo consume el panel para cerrar la isla; no va a Iris en esta versión).

### §8.3 Qué hacen los consumidores (revisado en el código de `main`, 1.30.0)

- **`routeros`** (`AplicarRedServicio`): con `servicio.config_cambiada` `router`, escribe el estado deseado en el router nuevo y **limpia en los anteriores** donde `audit.red` dice que escribió (secret, colas, address-list, lease, ARP). Si el router anterior no responde, emite `routeros.fallido`, lo marca pendiente y **no lanza**; al volver, `ReconciliarRouterOS` (`motivo: 'recuperado'`) borra los huérfanos con comment de Argos. Cubre los dos lados: no hace falta trabajo de A2. `limpieza_pendiente` del movimiento = routers anteriores marcados pendientes.
- **`coa`**: `router` en `campos` → Disconnect de la sesión abierta (al NAS de la sesión, el router anterior). Si ese NAS no responde: `coa.fallido`; la sesión vieja muere cuando el router vuelve (o la cierra `sesiones.cerrar_colgadas`) y el cliente ya autentica contra el router nuevo. Pedido menor a A2 en `a1.md`: que un Disconnect fallido por router caído no se reintente sin fin.
- **`aaa`**: `aaa:user:*` se reescribe por servicio con el router nuevo (`refrescarAaaAlConfirmar`).
