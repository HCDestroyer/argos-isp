# Contrato · Puntos de acceso: puertos PON y antenas

Dueño: **A1**. Versión 1 (2026-12-03): implementada en la rama `agente/a1-antenas`, con la opción A que eligió el líder. Implementación: `apps/api/app/network/red_acceso/puntos_acceso*.ts`, `movimientos.ts` y `cola_movimientos.ts`; acciones en `app/network/actions/` (`*_antena.ts`, `*_punto_acceso.ts`); rutas en `start/routes/puntos_acceso.ts`; pruebas en `tests/network/puntos_acceso.spec.ts`.

Pedidos y decisiones del 3 dic 2026:

1. **PM.** Para activar servicios inalámbricos hace falta una lista de antenas: los AP o sectores de los que cuelgan los CPE. Por ahora se cargan a mano en Argos.
2. **PM.** Una antena puede tener su propio rango de IP: «a veces pueden estar en bridge, pero por seguridad cada antena puede tener asignado un rango».
3. **PM.** «Es bastante similar a PON, PPPoE server, rango»: la antena es el gemelo inalámbrico del puerto PON dentro de la red de acceso (`red-acceso.md`).
4. **PM.** «¿Pero no se debe hacer lo mismo en varios lugares?»: un solo mecanismo para los dos y un solo dueño de los datos.
5. **PM.** Mover una antena (o un puerto PON) a otro router con todos sus clientes, sin que nada lo limite y siempre con historial.
6. **PM.** IP pública al cambiar de router: «se le reasigna la IP pública, y si no, entonces informa y tomamos la decisión, pero no debe detener nada».
7. **Líder.**
   - Opción A: una tabla con vista de compatibilidad.
   - Ver con `red_acceso.ver`.
   - SmartOLT no es dueño de la red.
   - Los nombres `punto_acceso`, `punto_acceso.movido` y `puntos_acceso.mover_router`.

```
Fibra:       OLT ── punto de acceso tipo pon ───┐
Inalámbrico: Router ── punto de acceso tipo antena ─┤
                                                    ├─ VLAN (vlans.puerto_pon_id) ── servidor PPPoE ── red
                                                    └─ rango propio: redes_ipv4.punto_acceso_id (opcional)
Servicio ── servicios.punto_acceso_id (opcional) → la IPAM toma la IPv4 privada del rango del punto
```

## §1 Modelo

### `network.puntos_acceso`: la tabla de puertos PON, renombrada

| Columna | Regla |
| --- | --- |
| `tipo` | `pon` (por defecto) o `antena` |
| `olt_id`, `identificador` | Obligatorios en `pon` y null en `antena` (CHECK `puntos_acceso_por_tipo`). Identificador único por OLT, como siempre |
| `router_id` | Obligatorio en `antena`. En `pon` es opcional: se pone con `PUT /puertos-pon/:id` mientras sea null y hace falta para tener rango. Después solo cambia con **mover de router** (§6) |
| `nombre` | Obligatorio en `antena`, único por router sin distinguir mayúsculas (409 `punto_duplicado`). En `pon` es null y se muestra `etiqueta` = «OLT · 0/1/3» |
| `empresa_id` | Null = compartido. En `pon` vale la de su OLT (no se edita en el punto) |
| `zona_id` | Opcional. Solo un área geográfica: **la zona nunca lleva rango** |
| `activo` | Inactivo = no se ofrece a servicios nuevos (422 `punto_inactivo`). Los que ya cuelgan de él lo conservan |
| `descripcion` | |
| `origen`, `id_externo` | `argos` por defecto, o el sistema que sincroniza el dato. (`origen`, `id_externo`) es único (409 `externo_duplicado`). Ver §5 |
| `version` | 409 `conflicto_version` |

**Vista de compatibilidad.** `network.olt_puertos_pon` es una vista actualizable con las columnas de antes:

```sql
SELECT id, olt_id, identificador, descripcion, version, created_at, updated_at
  FROM network.puntos_acceso WHERE tipo = 'pon' WITH CASCADED CHECK OPTION
```

- Aguanta todo lo que hace A6 (traer y deshacer de SmartOLT, `smartolt_simular`, `equipos.ts`): `insert … returning`, `update`, `delete`, `select … for update`, y la cascada al borrar la OLT. La prueba de la vista está en la suite. No hubo que portar ninguna llamada de A6.
- Una antena nunca aparece en la vista.
- La vista se quita cuando A4 y A6 lean la tabla nueva.

**`network.puntos_acceso_antena` (1:1, solo antenas).** Columnas: `tipo_antena` (`sectorial` \| `ptmp` \| `ptp` \| `omni`), `marca`, `modelo`, `ip_gestion` (inet), `frecuencia_mhz`, `ancho_canal_mhz`, `ssid`, `coordenadas` ("lat,lng"), `azimut_grados` (0–359) y `altura_m` (metros enteros). Gestión (decisión del PM, 4 dic 2026): `puerto_gestion`, `usuario_gestion` y `contrasena_gestion` (cifrada `v1` en reposo, como `routers.api_password`). La vista solo dice `tiene_clave`; la clave se fija con `puntos_acceso.fijar_clave` y se lee con `puntos_acceso.ver_clave` (cada lectura auditada, nunca la clave; de fábrica admin y técnico; Iris 403).

**Columnas comunes en otras tablas.** Las mismas para los dos tipos:

- `network.vlans.puerto_pon_id`: el punto del que cuelga la VLAN, de cualquier tipo. En la API sale como `punto_acceso_id` y `punto_acceso { id, tipo, nombre }`. `puerto_pon_id` y `puerto_pon` siguen saliendo, pero solo con un PON. Al crear o editar se acepta `punto_acceso_id` (cualquier tipo) o `puerto_pon_id` (solo PON). Reglas:
  - el tope de 2 VLAN aplica solo al PON (422 `puerto_pon_lleno`);
  - una antena tiene que ser del router de la VLAN (422 `punto_de_otro_router`).
- `network.redes_ipv4.punto_acceso_id`: el **rango** del punto. Una red es de a lo sumo un punto y **queda reservada** para él: otro punto no la toma (409 `red_de_otro_punto`) y la IPAM no la entrega a servicios de otro punto ni sin punto. La red tiene que ser del router del punto (422).
- `core.servicios.punto_acceso_id`. Reglas:
  - del router del servicio (422 `punto_de_otro_router`; un PON sin router no se valida por router);
  - compartido o de la empresa del servicio (422 `punto_de_otra_empresa`);
  - activo si es nuevo para el servicio (422 `punto_inactivo`).
- `core.servicios.ip_publica_pendiente_desde` (§4).

## §2 IPAM: una sola regla para los dos tipos

`asignarIpv4` (`#network/ipam_v4`) y `reconciliarAsignaciones` (`#core/asignaciones_servicio`) reciben el punto del servicio. Es el mismo código para PON y para antena.

| Caso | IPv4 privada |
| --- | --- |
| Punto **con rango** | Solo de sus redes. Si el rango está lleno: **409 `punto_sin_ipv4`**, con el nombre del punto en `detail` y en `errors[]`. Nunca cae en silencio a otra red. Una `ipv4` o una `red_ipv4_id` pedidas a mano fuera del rango → 422 `ip_fuera_del_punto` |
| Punto **sin rango** (bridge) o servicio sin punto | De las redes del router, como antes, **sin las redes reservadas a un punto**. Una IP o una red pedidas a mano en una red reservada de otro punto → 422 `red_de_otro_punto` |
| PPPoE en un punto con rango | La IPv4 sale del rango, nunca del pool del router. El rango también gana sobre la red del servidor PPPoE |

- **Estable.** La IP vigente se conserva al editar otros datos. Solo se reubica en el alta, al cambiar de punto o de router, o al pedirla a mano.
- Asignar después una red a un punto no mueve a nadie; quitarla tampoco. Los dos casos se ven en la ocupación.
- **IP pública** (regla única `rangoDelPuntoAplica`, decisión del PM): un plan con IP pública (o el adicional) **siempre conserva una IP pública**. El rango del punto solo gobierna las IP privadas. Si el servicio tiene IP pública y su punto tiene rango, sale el aviso `punto_rango_no_usado` en `warnings[]`.

## §3 Cambiar el punto de un servicio

`POST /servicios` y `PUT /servicios/:id` aceptan `punto_acceso_id` (null lo quita). Al cambiar de router, un punto de otro router se quita solo.

- **La IP sigue siendo válida** → `servicio.config_cambiada` con `campos: ['punto_acceso']`. **Sin Disconnect**: `coa` ignora el campo y RouterOS no tiene nada que corregir. No abre tramo en `asignaciones_historial`.
- **La IP tiene que pasar al rango nuevo** (o salir de un rango reservado) → `campos: ['punto_acceso', 'ips']` y `asignacion.cambiada`. Desconecta como cualquier cambio de IP.
- Lecturas:
  - la vista `Servicio` suma `punto_acceso_id`, `punto_acceso` e `ip_publica_pendiente_desde` (opcionales en el OpenAPI hasta las fixtures; la API siempre los envía);
  - filtro `GET /servicios?punto_acceso_id=`.

## §4 IP pública al cambiar de router (decisión del PM, 3 dic 2026)

Se aplica a cualquier cambio de router: editar el router del servicio, cambiar a un punto de otro router y mover un punto (§6).

- **Cómo se identifica el rango público de un router.** Son sus `redes_ipv4` con `publica = true`. Las redes no se traslapan, así que la IP pública vigente **sigue siendo enrutable** en el router nuevo solo si su red es del router nuevo. Pasa al mover el punto con `rango: mover_red` cuando la red pública es parte de su rango, y en `routers.unir`.
- **Sigue siendo enrutable** → se conserva.
- **El router nuevo tiene otro pool público** → se reasigna una IP pública libre suya. Va con `ips` en `servicio.config_cambiada` y `asignacion.cambiada`, y desconecta.
- **El router nuevo no tiene IP pública libre** → **no se detiene nada**:
  - el servicio cambia de router igual y **conserva su IP pública anterior**; si no tenía, toma una privada;
  - se marca `core.servicios.ip_publica_pendiente_desde`;
  - sale `servicio.ip_publica_pendiente { servicio_id, empresa_id, cliente_id, router_id, de_router_id, ipv4, motivo: 'sin_ip_publica_libre' }`, una vez por marca;
  - aparece en «Registro de fallos» como **advertencia** (origen `red`);
  - `warnings[]` lleva `ip_publica_pendiente` mientras siga marcado, y el resumen del movimiento lo cuenta en `ip_publica_pendiente`;
  - el panel los cuenta en `GET /servicios/ip-publica-pendiente/resumen` (`total`, `desde`, `por_router[]`) y los lista con `GET /servicios?ip_publica_pendiente=true` (Red › Direcciones IP, respuesta 11 del PM);
  - mientras siga marcado, editar el servicio tampoco falla por la IP pública;
  - la marca se quita sola cuando el servicio recibe una IP pública de una red de su router (por ejemplo, al editar después de agregar una red pública).

## §5 Un solo dueño del dato

- `ORIGENES_DUENOS` (`#network/red_acceso/puntos_acceso`) es la lista de sistemas dueños del inventario de red. **Hoy está vacía.**
- Un punto cuyo `origen` está en esa lista es **de solo lectura en Argos**:
  - editarlo, desactivarlo o eliminarlo responde **409 `punto_de_sistema_externo`**;
  - solo lo escribe su sincronización (`editarPunto(..., { sincronizacion: true })`, por las mismas acciones, con auditoría y eventos);
  - `solo_lectura: true` en la vista.
- `argos` y SmartOLT (que no es dueño de la red, decisión del líder) se editan siempre en Argos. Ligar un servicio a un punto, o moverlo de router, se hace en Argos aunque el dueño del punto sea otro sistema.
- Cuando llegue el inventario de red externo (antenas, NAP, IP, diagramas), se agrega su nombre a la lista y desde ahí manda él. Nunca se edita lo mismo en dos sistemas.

## §6 Mover un punto de acceso a otro router

```
POST /api/v1/puntos-acceso/:id/mover-router      (permiso puntos_acceso.mover_router)
{ "version": 4, "router_id": 12, "rango": "automatico" | "red" | "mover_red", "red_id": 88 (solo con "red"), "motivo": "cambio de torre" }
→ 202 MovimientoPuntoAcceso (estado en_curso)
→ 409 conflicto_version · movimiento_en_curso (uno abierto por punto)
→ 422 rango_insuficiente (errors[]: servicios=N, libres=M, red_id) — no cambia nada
→ 422 red_en_uso (mover_red y otra cosa del router anterior usa la red) · mismo_router
```

1. **Nada lo limita.** No se consulta al router anterior: puede estar caído.
2. **Rango (todo o nada, antes de cambiar algo).** Se cuentan los servicios del punto con IPv4 **privada**; los de IP pública siguen la regla de §4 y nunca detienen el movimiento.
   - `red` + `red_id`: red del router nuevo, libre de otro punto, con libres suficientes.
   - `automatico` (por defecto): la primera red privada del router nuevo, sin punto, que alcance.
   - `mover_red`: las redes del rango pasan al router nuevo (con diff y `router.redes_cambiadas` de los dos routers) **solo si** ningún servicio de otro punto ni servidor PPPoE las usa. Las IPs no cambian.
   - Punto sin rango (bridge): alcanza con que el router nuevo tenga libres esas IPv4 fuera de los rangos de sus puntos.
3. **En la transacción del pedido:**
   - el punto pasa al router nuevo con su rango nuevo;
   - las VLAN del punto que están en otro router se desligan (diff y `red_acceso.cambiada` de la VLAN);
   - se cierra el tramo de historial y se abre el nuevo;
   - se crea el movimiento con cada servicio no retirado en `pendiente`;
   - se emite `red_acceso.cambiada` (`accion: 'movida'`) para el router nuevo y para el anterior.
   - Sin servicios, el movimiento termina ahí.
4. **Job.** El cron del núcleo `puntos_acceso_movimientos` corre cada 30 s y también en cuanto se acepta un movimiento. Toma un advisory lock por punto. Por cada servicio pendiente:
   - una acción `puntos_acceso.mover_servicio`, con `servicios.editar` anidada: su diff de `router_id` e `ipv4`, `servicio.config_cambiada` (`router`, `ips`) y `asignacion.cambiada`;
   - el resultado (`movido` o `fallido` con motivo) se escribe en la misma transacción;
   - un error de negocio (por ejemplo, el router nuevo tiene varios servidores PPPoE y hay que elegir) deja ese servicio `fallido` y el job sigue;
   - al final, `puntos_acceso.cerrar_movimiento` → `terminado` o `con_fallos`, y `punto_acceso.movido`.
   - **Reanudable e idempotente**: un servicio ya movido no se edita otra vez y correrlo dos veces no duplica nada.
   - `POST /puntos-acceso/movimientos/:id/reintentar` vuelve a poner en `pendiente` lo fallido.
5. **Progreso.** `GET /puntos-acceso/movimientos/:id` devuelve:
   - `estado`, `total`, `movidos`, `fallidos`, `pendientes`, `ip_publica_pendiente`;
   - `limpieza_pendiente[]`: routers anteriores que `routeros` tiene pendientes;
   - `servicios[]` con su resultado, motivo, `ip_publica_pendiente`, `codigo`, `cliente_id`, `cliente_nombre`, `ipv4_anterior` e `ipv4_nueva`.
   - Es lo que lee la isla dinámica («Moviendo 37 de 120 clientes»).
6. **Historial.**
   - `network.puntos_acceso_routers`: `desde`, `hasta`, `router_id`, `movido_por`, `motivo`, `movimiento_id`. El alta abre el primer tramo. Se lee con `GET /puntos-acceso/:id/historial`, que suma `movido_por_nombre`.
   - El movimiento con cada servicio y su resultado.
   - Por servicio, su diff y su tramo de `asignaciones_historial`.
7. **Consumidores (revisado en `main` 1.30.0; no hace falta trabajo de A2):**
   - `routeros` (`AplicarRedServicio`) escribe en el router nuevo y limpia en los anteriores donde escribió.
   - Si el router anterior está caído, lo marca pendiente y no lanza. `ReconciliarRouterOS` (`recuperado`) borra los huérfanos cuando vuelve.
   - `coa` desconecta con `router`.
   - `aaa:user:*` se reescribe por servicio.

## §7 API (`/api/v1`, todo en `packages/contracts`)

| Método y ruta | Permiso | Notas |
| --- | --- | --- |
| `GET /puntos-acceso?tipo=&router_id=&olt_id=&zona_id=&activo=&q=&empresas=&cursor=&limit=` | `red_acceso.ver` | `{ data: PuntoAcceso[], nextCursor }`. Empresa activa más lo compartido, y alcance por router y zona |
| `GET /puntos-acceso/:id` | `red_acceso.ver` | `PuntoAcceso` |
| `GET /puntos-acceso/:id/historial` | `red_acceso.ver` | `TramoRouterPunto[]`, el más reciente primero |
| `POST /puntos-acceso/:id/mover-router` | `puntos_acceso.mover_router` | §6. Acepta `Idempotency-Key` |
| `POST /puntos-acceso/:id/fijar-clave` | `puntos_acceso.fijar_clave` | `{ version, clave \| null }` → `PuntoAcceso`. Cifrada en reposo; diff `***`. 422 `punto_sin_gestion` (PON); Iris 403 |
| `POST /puntos-acceso/:id/ver-clave` | `puntos_acceso.ver_clave` | `ClavePuntoAcceso` (con la clave). Cada lectura auditada, nunca la clave; Iris 403 |
| `GET /puntos-acceso/:id/destinos` | `red_acceso.ver` | `DestinosPuntoAcceso`: `necesitan` y por router `en_linea`, `ultimo_contacto`, `ipv4_libres`, `ipv4_libres_mejor_red`, `ipv4_publicas_libres`, `cabe` (selector de «Mover»; solo orienta) |
| `GET /puntos-acceso/:id/movimientos` | `red_acceso.ver` | Página de `MovimientoPuntoAccesoResumen` (cursor, `?estado=`): cuentas y nombres, sin `servicios[]` |
| `GET /puntos-acceso/movimientos/:id` | `red_acceso.ver` | `MovimientoPuntoAcceso` |
| `POST /puntos-acceso/movimientos/:id/reintentar` | `puntos_acceso.mover_router` | |
| `GET /antenas`, `GET /antenas/:id` | `red_acceso.ver` | Lo mismo con `tipo = antena` |
| `POST /antenas` | `antenas.crear` | `router_id, nombre, tipo_antena`, más `empresa_id?, zona_id?, activo?, descripcion?, origen?, id_externo?, redes_ipv4_ids?` y los datos de antena |
| `PUT /antenas/:id` | `antenas.editar` | `version` más lo de crear menos `router_id` y `activo`. `redes_ipv4_ids` reemplaza el rango |
| `POST /antenas/:id/desactivar`, `/activar` | `antenas.desactivar`, `antenas.activar` | `{ version }` |
| `DELETE /antenas/:id` | `antenas.eliminar` | Solo sin historial (`eliminar.md`): 422 `punto_con_historial` (servicios, también retirados, o movimientos); 409 `punto_con_vlans`. Libera el rango |
| `PUT /puertos-pon/:id` | `olts.editar` | Suma lo común: `router_id` (solo si no tenía), `zona_id`, `activo`, `descripcion`, `origen`, `id_externo`, `redes_ipv4_ids` |
| `DELETE /puertos-pon/:id` | `olts.editar` | Suma 422 `punto_con_historial` |
| `GET /routers/:id/red-acceso` | `red_acceso.ver` | Suma `antenas[]` junto a `olts[]` (fibra e inalámbrico lado a lado) |
| `POST/PUT …/vlans` | `vlans.*` | Suma `punto_acceso_id`. `GET /routers/:id/vlans?punto_acceso_id=` |

- `PuntoAcceso` lleva:
  - identidad: `id`, `tipo`, `etiqueta`, `nombre`, `olt_id`, `olt_nombre`, `identificador`;
  - ubicación y estado: `router_id`, `router_nombre`, `empresa_id`, `zona_id`, `zona_nombre`, `activo`, `descripcion`;
  - dueño del dato: `origen`, `id_externo`, `solo_lectura`;
  - `antena` (o null);
  - rango: `redes_ipv4[] { id, cidr, ocupacion }` y `ocupacion` sumada (`OcupacionPool`: total, asignadas, libres, reservadas, porcentaje; null sin rango);
  - `vlans[]`, `servicios` (no retirados), `servicios_ip_publica` (de ellos, con IPv4 pública), `movimiento_en_curso_id`, `version`.
- Las acciones del puerto PON y de la antena comparten `editarPunto`, `eliminarPunto`, `fijarRangoPunto`, `emitirPuntoAcceso`, la IPAM y el mover. Cada tipo solo valida lo suyo (identificador del PON, datos de la antena).
- Eliminar un router borra sus antenas (no pueden tener servicios) y deja sin router sus PON. Eliminar una zona con puntos responde 422 (`puntos_acceso`). `routers.unir` pasa los puntos del absorbido al que queda: es el mismo equipo y su rango ya se movió con las redes.

## §8 Eventos

- `red_acceso.cambiada`: `entidad: 'puerto_pon' | 'antena'`, `router_id` (null en un PON sin router), `estado: null`, `accion` `creada` \| `editada` \| `eliminada` \| `movida`, `campos[]` (nombres; `redes_ipv4_ids` cuando cambia el rango). `routeros` lo ignora (solo atiende VLAN y servidores). **No se usa `catalogo.cambiado`.**
- `servicio.config_cambiada`: `punto_acceso` en `campos[]` (§3).
- `punto_acceso.movido`: `movimiento_id`, `punto_acceso_id`, `tipo`, `empresa_id`, `de_router_id`, `a_router_id`, `estado` (`terminado` \| `con_fallos`), `total`, `movidos`, `fallidos`, `ip_publica_pendiente`. Uno por cierre (un reintento que vuelve a cerrar emite otro). No va a Iris.
- `servicio.ip_publica_pendiente` (§4). No va a Iris en esta versión.

## §9 Iris (propuesta aditiva, en `a1.md`; el espejo de Iris no se toca)

- `wireless.antena_id` opcional en `POST /servicios/:id/aprovisionar` (§12.2), con las mismas validaciones que `punto_acceso_id`. Con rango, la IPv4 sale de ahí.
- `GET /antenas?router_id=` para su lista de lectura.
- `punto_acceso` en `campos[]` solo hacia los conectores que lo acepten.
