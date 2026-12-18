# Contrato: cuentas de ingreso

Dueño: A3 (billing y ledger). Lo consume A4 (pantalla Ajustes › Facturación y cobro › «Cuentas de ingreso», formularios de plan, concepto y adicional). Diseño aprobado por el PM el 16 dic 2026 («Asignar cuentas de ingreso (aprobado 16 dic)» en `.claude/diseno/decisiones-pm.md`, tableros `CuentasIngreso*`).

## 1. Qué decide

A qué cuenta de ingreso va lo que se cobra, **por empresa**:

| Ámbito | Dónde se guarda | Sin asignar |
| --- | --- | --- |
| `defecto` (la de siempre), `clave` = `internet`, `cable`, `iptv`, `adicional`, `concepto` | `billing.cuentas_ingreso` (`ambito = defecto`) | La de fábrica: internet, cable e IPTV `4.1.01`; adicional y concepto `4.1.03` |
| `plan`, una por componente (`internet`, `cable`, `iptv`) | `billing.cuentas_ingreso` (`ambito = plan`, `referencia_id` = plan, `componente`) | La de siempre del componente |
| `adicional` (`core.adicionales.id`) | `billing.cuentas_ingreso` (`ambito = adicional`) | La de siempre de los adicionales |
| `concepto` (`billing.conceptos_cargo.id`) | `billing.conceptos_cargo.cuenta_codigo` (null = la de siempre) | La de siempre de los conceptos |

- `cuenta_id` null en una fila = la de siempre (en `defecto`, la de fábrica). Sin fila es lo mismo. Las filas no se borran.
- Migración: los conceptos que tenían `4.1.03` pasaron a la de siempre (null, decisión 2; con su diff en `audit.cambios` y `version + 1`). La siembra de empresas nuevas los crea en null.
- Planes compartidos entre empresas: la cuenta es de cada empresa (la misma fila de `network.planes`, una asignación por empresa).

## 2. Cuentas permitidas (decisión 1)

Imputables y activas de `4.1` y sus subcuentas, comunes o de la empresa, **menos las del sistema** `4.1.02` (mora), `4.1.04` (sobrantes), `4.1.05` y `4.1.06` (lealtad). Nunca `4.2` ni la interna `4.3.01`. Errores 422 en `cuenta_id` (`type` `urn:argosisp:problema:<codigo>`):

| Código | Cuándo |
| --- | --- |
| `cuenta_no_permitida` | No existe, no es de 4.1, es de agrupación o es del sistema |
| `cuenta_de_otra_empresa` | Subcuenta de otra empresa |
| `cuenta_inactiva` | Desactivada |
| `componente_inexistente` (en `referencias.N.componente`) | El plan no trae ese componente, un combo sin internet sin `componente`, o `componente` fuera de planes |
| `concepto_no_facturable` (en `referencias.N.id`) | Concepto B11 (va a `4.3.01`) |
| `referencia_de_otra_empresa` (en `referencias.N.id`) | Concepto o adicional de otra empresa |

El formulario de conceptos (`POST/PUT /conceptos-cargo`) conserva su validación anterior (`exigirCuentaIngreso`: de ingreso, imputable, activa, común o de la empresa) para no romper las pruebas del auditor que usan `4.1.04`; la regla estricta es la de `/libro/cuentas-ingreso/*`.

**Códigos reservados (decisión 3):** `4.1.97` (cable) y `4.1.98` (IPTV) quedan para el paquete fiscal cuando el contador confirme P-N14 (`CODIGOS_RESERVADOS_PAQUETE` en `ledger/plan_cuentas.ts`). `libro.crear_cuenta` se los salta. El paquete que las agregue debe usar esos códigos.

## 3. Endpoints (`/api/v1`)

Empresa: `empresa_id` (query o cuerpo) o la activa (`X-Empresa-Id`); 422 `empresa_requerida` si hay varias y no se eligió.

| Método y ruta | Permiso | Qué |
| --- | --- | --- |
| `GET /libro/cuentas-ingreso` | `libro.ver` | `{ empresa_id, defectos[], fijas[], totales, propias }` (`propias`: cuántos planes, conceptos y adicionales tienen cuenta propia, lo mismo que filtra `propia=true`; 17 dic). `defectos[]`: `clave`, `cuenta {id,codigo,nombre}`, `de_fabrica`, `falta_cuenta_contador` (cable e IPTV aún en la de fábrica), `siguen`, `version`, `actualizado_por {id,nombre}|null`, `actualizado_en`. `fijas[]`: `clave` (`mora`, `promocion_velocidad`, `cargo_no_facturable`, `descuentos`, `sobrantes_caja`, `lealtad_diferidos`, `lealtad_puntos`), `cuenta|null` (null en la promoción: la de su plan), `motivo` |
| `GET /libro/cuentas-ingreso/planes?q=&propia=&cursor=&limit=` | `libro.ver` | `{ data, nextCursor }`: `plan_id`, `nombre`, `tipo_servicio`, `tipo` (residencial, empresarial o dedicado; 17 dic), `precio` (de lista, con IVA; 17 dic), `activo`, `servicios` (de la empresa, sin retirar), `componentes[] { componente, cuenta, propia, actualizado_por, actualizado_en, version }`. Planes activos o con servicios de la empresa |
| `GET /libro/cuentas-ingreso/conceptos?…` | `libro.ver` | `concepto_id`, `nombre`, `tipo`, `activo`, `facturable`, `cuenta`, `propia`, `actualizado_por`, `actualizado_en`, `version` (la del concepto) |
| `GET /libro/cuentas-ingreso/adicionales?…` | `libro.ver` | `adicional_id`, `nombre`, `codigo`, `activo`, `cuenta`, `propia`, `actualizado_por`, `actualizado_en`, `version` |
| `GET /libro/cuentas-ingreso/cuentas?q=` | `libro.ver` | Selector: solo las permitidas, comunes y de la empresa (`CuentaIngresoAsignable`: `id`, `codigo`, `nombre`, `empresa_id`; null = del plan de cuentas; 17 dic) |
| `GET /libro/cuentas-ingreso/siguiente-codigo` | `libro.ver` | `{ empresa_id, padre_id, padre_codigo: "4.1", siguiente_codigo }`: el código que tomaría ahora una subcuenta nueva de 4.1 con `POST /libro/cuentas` (misma regla, sin 4.1.97, 4.1.98 ni 99; null = sin números libres). Si otra persona crea una antes, el POST responde con la que tomó (17 dic) |
| `POST /libro/cuentas-ingreso/defecto/:clave` `{ cuenta_id \| null, version, empresa_id? }` | `libro.asignar_cuentas` | Cambia la de siempre (null = la de fábrica). 404 si la clave no existe |
| `POST /libro/cuentas-ingreso/asignar` `{ ambito: plan\|concepto\|adicional, referencias: [{ id, componente?, version }], cuenta_id \| null, empresa_id? }` | `libro.asignar_cuentas` | Uno o varios a la vez, todo o nada. null = «Usar la de siempre» |
| `GET /libro/cuentas/:id/usos` | `libro.ver` | Dónde se usa una cuenta (empresas que ve el usuario): `empresa_id`, `ambito`, `clave`, `referencia_id`, `componente`, `nombre` |

- Escrituras con `Idempotency-Key`. `version` es la leída (0 = nunca se asignó); distinta → 409 `conflicto_version` y no se guarda nada.
- Respuesta de escritura: `{ empresa_id, ambito, cuenta|null, cambios[] { clave, referencia_id, componente, de, a, version } }`. «Deshacer» = volver a llamar con `de` (o null) y la `version` nueva de cada uno.
- Crear la subcuenta ahí mismo: `POST /libro/cuentas` (padre `4.1`, `libro.crear_cuenta`) y después asignar.

**Formularios:**

- Conceptos: `POST/PUT /conceptos-cargo` aceptan `cuenta_codigo` nullable (null = la de siempre; ausente en PUT = sin cambio). Elegir o cambiar una cuenta propia exige `libro.asignar_cuentas` (403). Si el concepto sigue la de siempre y llega el mismo código que ella (el formulario devuelve lo que leyó), sigue en la de siempre y no pide permiso. `ConceptoCargo` trae `cuenta_codigo` = la que usa hoy y `cuenta_propia`.
- Planes y adicionales (A1): el formulario guarda el plan o el adicional y, si cambió la cuenta, llama `POST /libro/cuentas-ingreso/asignar` (ver `a3.md`, pedido a A1 para aceptarlo en el mismo `POST/PUT`).

**Plan de cuentas:** `POST /libro/cuentas/:id/desactivar` de una subcuenta asignada responde **409 `cuenta_asignada`** con `errors[]` = dónde se usa (`field`: `defecto.internet`, `plan.12.cable`, `adicional.3`, `concepto.7`; `message`: nombre para mostrar). Nada se mueve solo a la de siempre.

## 4. Emisión

`propia → la de siempre de la empresa → la de fábrica`, guardada en `billing.facturas_lineas.cuenta_codigo` de **toda** línea nueva:

| Línea | Cuenta |
| --- | --- |
| Mensualidad del plan (y «Ajuste del monto del periodo», y el tramo inicial como cargo) | La del plan para su componente principal (internet si lo trae; si no, el primero: cable, IPTV). Hoy la factura lleva una sola línea por el plan; cuando T4 la desglose, cada línea usará la de su componente |
| Concepto recurrente del servicio (`billing.conceptos_recurrentes`) | La de siempre de `concepto` |
| Adicional cobrado | La del adicional |
| Cargo único | La del concepto (el equipo vendido del inventario usa la del concepto «Equipo», decisión 8); no facturable: `4.3.01` |
| Promoción de velocidad cobrada | La de la mensualidad de su plan (decisión 8) |
| Mora, descuentos, lealtad | Fijas (`4.1.02`, `5.1.01`, `4.1.05`/`4.1.06`) |

- **Lo ya facturado no cambia:** las líneas viejas sin `cuenta_codigo` siguen usando la de su tipo (`cuentaIngresoDeLinea`: `servicio` → 4.1.01, `mora` → 4.1.02, lo demás → 4.1.03), igual que cuando se emitieron. Notas de crédito, sustituciones y diferimientos usan la cuenta guardada en la línea.
- No hay caché de la emisión: se lee al emitir. El evento sirve para el registro de contabilidad y para cualquier caché futura (regla 5).

## 5. Evento `libro.cuentas_ingreso_cambiadas`

Lo emite `libro.asignar_cuentas` (y `conceptos_cargo.editar` cuando cambia la cuenta del concepto), uno por acción que cambió algo:

`empresa_id`, `ambito` (`defecto` | `plan` | `concepto` | `adicional`), `clave` (solo en `defecto`), `referencias[] { id, componente, de, a }` (vacío en `defecto`), `componente` (si fue uno solo), `de` (solo en `defecto`), `a`. `de` y `a` son códigos de la cuenta **propia** (null = la de siempre o, en `defecto`, la de fábrica). Nunca montos.

## 6. Permiso

`libro.asignar_cuentas` («Elegir a qué cuenta de ingreso va lo que se cobra: la de siempre y la de cada plan, concepto o adicional») para `admin` y `contabilidad`; también rige la cuenta del concepto. Con solo `libro.ver` todo es de lectura.
