# Seguridad

Cómo se protegen el panel, la API y el portal: permisos, sesiones, tokens y límites.

- [ACL del panel](acl-panel.md)
- [Portal del cliente](portal.md)

## Auditoría de diciembre 2026

Pedido del PM (25 dic 2026): «Audita seguridad, implementa, parchea y estructura» y «además mejora e implementa». Seis agentes auditaron en paralelo, cada uno en su área, con un modelo de amenazas concreto. Solo se reporta lo que tiene una ruta de ataque real desde una entrada del sistema. Cada corrección lleva una prueba que falla sin el arreglo.

| Área | Informe | PR | Altos | Medios | Corregidos o mejorados | Pendientes |
| --- | --- | --- | --- | --- | --- | --- |
| Núcleo: autenticación, ACL, multiempresa | [nucleo.md](auditoria-2026-12/nucleo.md) | #511 | 1 | 3 | 5 | 2 |
| RADIUS y CoA | [radius.md](auditoria-2026-12/radius.md) | #508 | 1 | 4 | 8 | 1 |
| Dinero: cajas, pasarelas, FEL, libro | [dinero.md](auditoria-2026-12/dinero.md) | #510 | 0 | 5 | 7 | 3 |
| Panel | [panel.md](auditoria-2026-12/panel.md) | #512 | 0 | 2 | 6 | 1 |
| Portal del cliente | [portal.md](auditoria-2026-12/portal.md) | #509 | 2 | 1 | 3 | 5 |
| Integraciones e infraestructura | [integraciones-infra.md](auditoria-2026-12/integraciones-infra.md) | #513 | 1 | 4 | 15 | 2 |

**Críticos: ninguno.** Ningún hallazgo se estaba explotando ni era trivial de explotar en producción.

### Altos

| Id | Qué | Estado |
| --- | --- | --- |
| RADIUS-1 / INF-13 | `aaa` entregaba la contraseña PPPoE a quien llegara a su puerto, sin credencial. En la instalación estándar el puerto solo escucha en el propio servidor | Corregido: `AAA_REST_TOKEN`, que generan el instalador y `argosisp actualizar` |
| NUC-1 | Un admin acotado a una empresa podía editar, desactivar o cambiarle el logo a otra | Corregido, con una verificación automática |
| PORTAL-1 | Desde la página de corte, «Ver mi cuenta» (abierta por IP o por el enlace de corte) podía cambiar el correo y tomar la cuenta | Corregido: editar el contacto exige código o contraseña |
| PORTAL-4 | La contraseña inicial del portal es la misma para todos los clientes de una empresa | Pendiente: decisión del PM |

### Verificaciones automáticas nuevas (CI)

- Toda acción `empresas.*`, salvo `crear`, exige acceso a la empresa.
- Toda tabla de `ledger` y `audit` tiene sus triggers de inmutabilidad, y el rol de la API no tiene UPDATE, DELETE ni TRUNCATE sobre ellas.
- Cada llamada `rest` de FreeRADIUS lleva el token de `aaa`.
- Las cabeceras de seguridad del proxy, del panel y de la API.
- La generación y la regeneración de los tokens internos por `argosisp`.
- La firma del paquete con minisign (`firma_paquete.test.mjs`) y la red de compose cerrada a la LAN con tráfico real (`probar-firewall-lan.sh`).
- ESLint en el panel prohíbe `v-html`, `innerHTML`, `javascript:` y `eval`.
- El log oculta secretos, claves y cabeceras con credenciales.

### Decisiones pendientes del PM

1. **PORTAL-4.** Recomendación: pedir un código de acceso la primera vez que alguien entra con la contraseña inicial del portal.
2. **PORTAL-2.** Recomendación: en routers de IP fija, la sesión abierta con el código de corte exige lo mismo que la sesión por IP.
3. **RADIUS-9.** Recomendación: que cada router solo autorice a sus propios clientes.
4. **NUC-3.** Recomendación: restablecer la contraseña revoca los tokens `atk_` del usuario, y los tokens pueden tener fecha de vencimiento.
5. **DINERO-4.** Recomendación: en producción, la pasarela de prueba exige una variable explícita y su propio secreto.
6. **INF-7.** Recomendación: el respaldo remoto exige cifrado con `age`.
7. **INF-10.** Hecho el código (firma con minisign y verificación en `instalar.sh` y `argosisp`): falta que el PM genere el par de claves y cargue la privada en `ARGOSISP_MINISIGN_KEY` (`firma-paquete.md`). INF-11 corregido.

### Pendientes técnicos con dueño

- **A2:** el resto de INF-12 (`empresa_id` en `audit.red` de equipos sin servicio); `destino_seguro` en la URL REST del router; INF-9 (contraseña de Redis), junto con `aaa` y `coa`. INF-15 corregido en el host (cadena `ARGOSISP-LAN`).
- **Dueño de inventario:** INF-16 (`REVOKE UPDATE` en seis tablas).
- **Contratos con Iris, Horus y Nodo:** INF-5 e INF-6 corregidos del lado de Argos; la firma v2 (`id` dentro de la firma) queda como propuesta (`.claude/integration/contratos/propuesta-firma-v2.md`) y el id de Nodo será obligatorio en el próximo contrato.
- **A5:** ~~PORTAL-5 (CSP con hashes en el portal), PORTAL-6 (tiempo de respuesta de `POST /portal/codigo`) y `X-Frame-Options`/CSP de las páginas HTML de la API~~: corregidos en la 3.ª ronda (`auditoria-2026-12/portal.md`).

### Correcciones posteriores

- **INF-17 (medio, SSRF por DNS).** `destino_seguro.ts` revisaba solo el literal del host: un nombre que resolvía a `127.0.0.1`, `::1` o `169.254.x.x` pasaba el control. Corregido: al conectar se resuelven todas las direcciones A/AAAA y se rechaza si alguna está prohibida, y el socket va a la dirección ya validada (sin segunda resolución, así que el rebinding de DNS no sirve). Lo usan Horus, Iris (también los avisos de WhatsApp y consentimientos), Nodo, webhooks salientes, SmartOLT/GenieACS y la API REST de RouterOS. Prueba: `tests/integraciones/destino_seguro_dns.spec.ts` (DNS simulado). Se numeró INF-17 porque INF-16 ya era el `REVOKE UPDATE` de inventario. Pendiente: el origen WispHub del importador y el agente de respaldos remotos siguen con `fetch` directo (URL por consola o `.env`, no por el panel).
