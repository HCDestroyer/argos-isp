# Autorizar ONU en SmartOLT por componentes, sin preset (diseño)

Estado: **diseño para decisión del PM**. Nada construido. Pedido del PM (2026-12-09): en vez de depender de un preset de SmartOLT por plan, autorizar con cada cosa por separado (plan, VLAN, zona…), para que esa información viva también en Argos.

## 1. Por qué tiene sentido

- La API de SmartOLT tiene **dos modos** en `POST /api/onu/authorize_onu` (revisado en `https://www.smartolt.com/openapi.json`):
  - *con preset*: solo `olt_id`, `pon_type`, `sn` y `authorization_preset_id`; el resto lo pone el preset;
  - *sin preset*: se manda cada dato: `onu_type`, `onu_mode` (`Routing` o `Bridging`), `name`, `vlan` (o `cvlan`/`svlan`), `zone`, `odb`, `address_or_comment`, `onu_external_id`, `custom_profile` y `upload_speed_profile_name` / `download_speed_profile_name`.
- **Los presets no se pueden crear ni editar por la API**: solo en la web de SmartOLT. Argos nunca podría administrarlos ni auditarlos; si alguien los cambia allá, Argos no se entera.
- Con componentes, **Argos es el dueño del dato** (regla del proyecto: la información de red vive y se audita en Argos), funciona con varias OLT y varias empresas, y no depende de que alguien haya creado el preset correcto.

## 2. De dónde sale cada dato

| Dato de `authorize_onu` | De dónde lo toma Argos | Ya existe |
| --- | --- | --- |
| `upload_speed_profile_name` y `download_speed_profile_name` | Los perfiles de velocidad ligados al **plan** (por instancia de SmartOLT) | Sí: `integraciones.smartolt_planes_perfiles` y «Traer de SmartOLT» (1.33.1) |
| `vlan` (o `cvlan` / `svlan`) | La **VLAN de internet del puerto PON** o de la OLT, en la red de acceso de Argos | Sí: VLAN y puertos PON se traen y se guardan (`red-acceso.md`) |
| `zone` | La **zona** del servicio o del puerto, ligada a la zona de SmartOLT | Sí: zonas traídas de `get_zones` |
| `odb` (splitter) | El splitter/caja del servicio, si se guarda | Por verificar |
| `onu_type` | El **modelo del equipo** (producto de inventario ↔ tipo de ONU de SmartOLT) | Parcial: falta el emparejamiento modelo ↔ `onu_type` |
| `onu_mode` | `Routing` o `Bridging` según el **tipo de conexión** del servicio | Parcial |
| `name`, `address_or_comment` | Nombre del cliente y dirección del servicio (con la regla de caracteres de SmartOLT) | Sí |
| `onu_external_id` | El id del servicio (garantiza que reintentar no duplica) | Sí |
| `board` y `port` | El puerto PON donde está o aparece la ONU | Sí |
| `custom_profile`, `line_profile_maptype` | Ajuste avanzado **por OLT** (marcas como Huawei) | Nuevo, opcional |

## 3. Lo que hacía el preset y ahora lo hace Argos

El preset también puede traer TR-069, WiFi, WAN, credenciales web e IP de gestión. Sin preset, `authorize_onu` **no** los lleva: se aplican en pasos separados, que en buena parte Argos ya tiene (TR-069 de SmartOLT, activación con WiFi y bienvenida). Hay que **verificar** en código cuáles quedan cubiertos y cuáles no antes de quitar el preset en una OLT. Los que falten se agregan como pasos explícitos del aprovisionamiento, no escondidos.

## 4. Cómo conviven los dos modos

Por OLT, el administrador elige el **método de autorización**:

| Método | Qué hace |
| --- | --- |
| `componentes` (nuevo, recomendado) | Arma la autorización con los datos de §2. Si falta alguno, **no autoriza** y dice cuál falta; nada se adivina |
| `preset` (compatibilidad) | Como hoy: un preset por OLT y plan |

- Las instalaciones actuales quedan en `preset` y siguen funcionando sin cambios. Pasar una OLT a `componentes` es un botón con una **lista de lo que falta** antes de activarlo.
- La pantalla «Perfiles de una OLT» ya no pide un preset por plan en una OLT `componentes`. El preset solo aparece si el método es `preset`.
- «Traer de SmartOLT» sigue pudiendo leer presets para sugerir datos, pero los planes salen de los perfiles de velocidad (1.33.1).

## 5. Fallas y cuidados

| Tema | Regla |
| --- | --- |
| Falta un dato (VLAN, zona, tipo de ONU, perfiles del plan) | Error claro que nombra el dato y la pantalla donde se completa; no se manda a medias |
| Reintento | `onu_external_id` fijo (el servicio): reintentar no duplica la ONU |
| Token restringido por zona o VLAN | Se avisa al leer; la autorización respeta la zona permitida |
| Tipo de ONU desconocido | Se lee la lista de tipos de SmartOLT y el emparejamiento modelo ↔ tipo se confirma en Argos |
| Cambio de plan | Ya cambia los perfiles de velocidad de la ONU con `update_onu_speed_profiles`; no cambia el preset porque ya no hay uno por plan |
| Auditoría | Cada autorización deja en `audit.red` lo enviado (sin credenciales) y la respuesta de SmartOLT, como el resto de comandos de red |

## 6. Fases

| Fase | Entrega | Criterio |
| --- | --- | --- |
| S1 | Emparejamiento modelo ↔ `onu_type` y lectura de tipos de ONU; método por OLT y su migración | Una OLT en `preset` no cambia en nada |
| S2 | Autorizar y reaprovisionar por `componentes`, con la lista de datos que faltan | Prueba contra el simulador de SmartOLT: autoriza, reintenta sin duplicar y falla con mensaje claro si falta algo |
| S3 | Pantalla de la OLT sin la tabla «plan → preset» en modo `componentes` | 390 y 1280 px, claro y oscuro |
| S4 | Pasos propios para lo que el preset traía (TR-069, WiFi, WAN) si algo no queda cubierto | Revisado contra §3 |

## 7. Decisiones (PM, 2026-12-09)

1. **`componentes` es el método recomendado.** El PM no tiene presets en su SmartOLT.
2. **`preset` se queda como opción** de compatibilidad (no se quita).
3. **Prioridad: adicional.** Primero se termina lo que ya está en el plan (prueba de punta a punta de «Traer de SmartOLT», Horus y el resto de la fase 2); este diseño entra después.
4. Sin presets no hay TR-069, WiFi ni WAN que conservar de ellos; igual se revisa §3 al construir S4.

Nota de prioridad: con **ningún preset** en SmartOLT, la autorización por preset de hoy no tiene qué usar. Este diseño es lo que permite autorizar ONU desde Argos en esa cuenta, así que conviene adelantarlo apenas termine la prueba de «Traer de SmartOLT».
