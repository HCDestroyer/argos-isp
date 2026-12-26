/*
|--------------------------------------------------------------------------
| Variables de entorno
|--------------------------------------------------------------------------
|
| Se validan al arrancar. Documentadas en `.env.example`.
|
*/
import { Env } from '@adonisjs/core/env'
import { validarClaveAaaPpp } from '#shared/clave_aaa_ppp'

export default await Env.create(new URL('../', import.meta.url), {
    NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
    PORT: Env.schema.number(),
    HOST: Env.schema.string({ format: 'host' }),
    APP_KEY: Env.schema.string(),
    LOG_LEVEL: Env.schema.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const),

    /*
    |----------------------------------------------------------
    | Base de datos
    |----------------------------------------------------------
    */
    DB_HOST: Env.schema.string({ format: 'host' }),
    DB_PORT: Env.schema.number(),
    DB_USER: Env.schema.string(),
    DB_PASSWORD: Env.schema.string.optional(),
    DB_DATABASE: Env.schema.string(),
    DB_POOL_MAX: Env.schema.number.optional(),

    /*
    |----------------------------------------------------------
    | Redis (colas, outbox y cachés; lo usan A1/A2/A3)
    |----------------------------------------------------------
    */
    REDIS_HOST: Env.schema.string.optional({ format: 'host' }),
    REDIS_PORT: Env.schema.number.optional(),
    REDIS_PASSWORD: Env.schema.string.optional(),

    /** Prefijo de las claves de BullMQ en Redis (por defecto `argosisp`; las pruebas usan uno propio). */
    COLAS_PREFIJO: Env.schema.string.optional(),

    /**
     * Cola FEL (`fiscal:worker`): envíos simultáneos al certificador por empresa (por defecto 4) y en
     * total por corrida (por defecto 8). Ninguno tiene una transacción abierta mientras espera.
     */
    FEL_ENVIOS_POR_EMPRESA: Env.schema.number.optional(),
    FEL_ENVIOS_SIMULTANEOS: Env.schema.number.optional(),

    /** Prefijo de `aaa:user:<user_ppp>` (contrato con A2). Por defecto `aaa:user:`. */
    AAA_REDIS_PREFIJO: Env.schema.string.optional(),
    /** Stream de Redis del bus de eventos (contrato). Por defecto `argos:eventos`. */
    EVENTOS_STREAM: Env.schema.string.optional(),

    /** Vigía de `aaa` (A2, `node ace aaa:vigilar`): nodos `nombre=url` separados por coma. */
    AAA_SALUD_NODOS: Env.schema.string.optional(),
    /** ms sin responder antes de emitir `aaa.caido` (por defecto 60000) */
    AAA_CAIDO_TRAS_MS: Env.schema.number.optional(),

    /**
     * Sesiones colgadas (A2, cron de `node ace sesiones:worker`): se cierran las abiertas sin
     * Interim-Update ni Stop en `SESIONES_COLGADAS_INTERVALOS` (3) × `AAA_INTERIM_SEGUNDOS` (300,
     * el mismo `Acct-Interim-Interval` que entrega `aaa`). Revisa cada `SESIONES_COLGADAS_CADA_MS`
     * (300000); 0 lo apaga.
     */
    AAA_INTERIM_SEGUNDOS: Env.schema.number.optional(),
    SESIONES_COLGADAS_INTERVALOS: Env.schema.number.optional(),
    SESIONES_COLGADAS_CADA_MS: Env.schema.number.optional(),
    /**
     * Caídas repetidas de un servicio (A2, pedido A6 de Iris): el umbral y la ventana son ajustes de
     * operación por empresa (`caidas.umbral`, `caidas.ventana_min`, `caidas.activo`; 3 en 60 min de
     * fábrica, decisión del PM 31). Aquí solo las causas que no cuentan,
     * `CAIDAS_REPETIDAS_CAUSAS_IGNORADAS` (lista separada por comas; por defecto las que provoca Argos o
     * el router entero). `CAIDAS_REPETIDAS_SESIONES` y `CAIDAS_REPETIDAS_VENTANA_MIN` ya no se usan.
     */
    CAIDAS_REPETIDAS_SESIONES: Env.schema.number.optional(),
    CAIDAS_REPETIDAS_VENTANA_MIN: Env.schema.number.optional(),
    CAIDAS_REPETIDAS_CAUSAS_IGNORADAS: Env.schema.string.optional(),
    /** ms entre health checks (por defecto 5000) */
    AAA_SALUD_CADA_MS: Env.schema.number.optional(),

    /*
    |----------------------------------------------------------
    | API REST de RouterOS (A2, servicios sin PPPoE; app/network/routeros)
    |----------------------------------------------------------
    */
    /** ms por petición (5000), reintentos ante red caída o 5xx (3) y espera base del backoff (500) */
    ROUTEROS_TIMEOUT_MS: Env.schema.number.optional(),
    ROUTEROS_REINTENTOS: Env.schema.number.optional(),
    ROUTEROS_ESPERA_MS: Env.schema.number.optional(),
    /** Velocidad y address-list del suspendido (las mismas que PPPoE: 2M/2M por defecto, suspendidos) */
    ROUTEROS_SUSPENDIDO_RATE_LIMIT: Env.schema.string.optional(),
    ROUTEROS_SUSPENDIDO_ADDRESS_LIST: Env.schema.string.optional(),
    /** Interfaz del ARP estático (amarre IP-MAC) y servidor DHCP del lease si el router no los define */
    ROUTEROS_INTERFAZ_CLIENTES: Env.schema.string.optional(),
    ROUTEROS_DHCP_SERVIDOR: Env.schema.string.optional(),
    /** ms entre reconciliaciones completas (900000) y entre sondeos de routers caídos (30000) */
    ROUTEROS_RECONCILIAR_CADA_MS: Env.schema.number.optional(),
    ROUTEROS_SONDA_PORTAL_MS: Env.schema.number.optional(),
    // RADIUS-9: `registrar` (solo deja constancia) o `rechazar`; la misma en aaa (`#network/sesiones/nas`)
    RADIUS_NAS_MODO: Env.schema.enum.optional(['registrar', 'rechazar'] as const),
    ROUTEROS_RECUPERAR_CADA_MS: Env.schema.number.optional(),
    /**
     * Contacto de los routers (`Router.en_linea`, A2): ms entre sondeos de la API REST a los routers
     * sin contacto reciente (por defecto `AAA_INTERIM_SEGUNDOS` × 1000; 0 lo apaga) y segundos mínimos
     * entre dos escrituras del mismo router desde un proceso (60)
     */
    ROUTEROS_SONDEO_CADA_MS: Env.schema.number.optional(),
    /** Sondeo de `/ppp/active` de los routers sin RADIUS (`contratos/pppoe-local.md` §6): ms (60000); 0 lo apaga */
    ROUTEROS_SESIONES_PPP_CADA_MS: Env.schema.number.optional(),
    ROUTERS_CONTACTO_MINIMO_S: Env.schema.number.optional(),

    /*
    |----------------------------------------------------------
    | Notificaciones (A6): correo SMTP, Telegram y datos de la empresa en plantillas
    |----------------------------------------------------------
    */
    SMTP_HOST: Env.schema.string.optional({ format: 'host' }),
    SMTP_PORT: Env.schema.number.optional(),
    SMTP_SECURE: Env.schema.boolean.optional(),
    SMTP_USER: Env.schema.string.optional(),
    SMTP_PASSWORD: Env.schema.string.optional(),
    MAIL_FROM: Env.schema.string.optional(),
    TELEGRAM_BOT_TOKEN: Env.schema.string.optional(),
    TELEGRAM_API_ROOT: Env.schema.string.optional(),
    /** Bot (webhook y vinculación, `contratos/telegram.md`) */
    TELEGRAM_BOT_NOMBRE: Env.schema.string.optional(),
    TELEGRAM_WEBHOOK_SECRET: Env.schema.string.optional(),
    TELEGRAM_WEBHOOK_URL: Env.schema.string.optional(),
    TELEGRAM_CODIGO_VIGENCIA_S: Env.schema.number.optional(),
    NOTIFY_INTENTOS: Env.schema.number.optional(),
    NOTIFY_EMPRESA_NOMBRE: Env.schema.string.optional(),
    NOTIFY_EMPRESA_TELEFONO: Env.schema.string.optional(),
    NOTIFY_PORTAL_URL: Env.schema.string.optional(),
    /** URL pública de la API (sin `/api/v1`): arma `{{empresa.logo_url}}` en los avisos. */
    NOTIFY_API_URL: Env.schema.string.optional(),
    TELEGRAM_CHAT_EQUIPO: Env.schema.string.optional(),
    /** Avisos fiscales a contabilidad (valor inicial; después se edita en el panel). */
    NOTIFY_CORREO_CONTABILIDAD: Env.schema.string.optional(),
    NOTIFY_CRON_TOLERANCIA_MIN: Env.schema.number.optional(),
    /** Nombre de esta instancia en las corridas de crons (por defecto `host:pid`) */
    ARGOSISP_INSTANCIA: Env.schema.string.optional(),
    /**
     * Conector Horus (A6): se configura desde el panel. Solo este flag de laboratorio es de
     * entorno: permite `http://` en la URL de Horus y sus receptores (por defecto solo https).
     */
    HORUS_PERMITIR_HTTP: Env.schema.boolean.optional(),
    /** Importar desde WispHub (A6): acepta `http://` en la URL de su API (solo el simulado de pruebas). */
    WISPHUB_PERMITIR_HTTP: Env.schema.boolean.optional(),
    /** Importar desde WispHub (A6): pausa entre peticiones a su API en ms (por defecto 200). */
    WISPHUB_PAUSA_MS: Env.schema.number.optional(),
    /** Importar desde el panel (A6): tamaño máximo del volcado SQL subido, en MB (por defecto 2048). */
    IMPORTACION_VOLCADO_MAX_MB: Env.schema.number.optional(),
    /** Importar desde el panel (A6): cada cuántos ms el worker barre las corridas pendientes (30000). */
    IMPORTACION_PENDIENTES_CADA_MS: Env.schema.number.optional(),
    /** Respaldos desde el panel (A6, fase E): URL del agente del servicio backup (`http://backup:8790`). */
    BACKUP_AGENTE_URL: Env.schema.string.optional(),
    /** Token del agente de respaldos (el `BACKUP_AGENTE_TOKEN` del servicio backup). */
    BACKUP_AGENTE_TOKEN: Env.schema.string.optional(),
    /** URL pública de la API (sin `/api/v1`): receptor de webhooks y enlace de conexión de Horus. */
    API_PUBLIC_URL: Env.schema.string.optional(),
    /** Bearer de GET /metrics (Prometheus). Vacío = /metrics responde 404. */
    METRICS_TOKEN: Env.schema.string.optional(),

    /*
    |----------------------------------------------------------
    | Seguridad
    |----------------------------------------------------------
    */
    INTERNAL_TOKEN: Env.schema.string(),
    /**
     * Token propio de cada servicio para `/internal/*` (INF-11): cada uno abre solo sus rutas
     * (`#middleware/interno_middleware`). Vacíos = el servicio aún usa INTERNAL_TOKEN.
     */
    INTERNAL_TOKEN_AAA: Env.schema.string.optional(),
    INTERNAL_TOKEN_COA: Env.schema.string.optional(),
    INTERNAL_TOKEN_WIREGUARD: Env.schema.string.optional(),
    /**
     * 32 bytes en base64: cifra pass_ppp, secretos de routers y de integraciones (formato v1, la
     * comparten aaa y coa). Obligatoria: sin ella la API no arranca (`#shared/clave_aaa_ppp`).
     */
    AAA_PPP_KEY: validarClaveAaaPpp,
    ACCESS_TOKEN_EXPIRA: Env.schema.string.optional(),
    CORS_ORIGINS: Env.schema.string.optional(),
    /** `Secure` de la cookie de sesión del panel; `false` solo en desarrollo (`app/core/auth/sesion_panel.ts`). */
    PANEL_COOKIE_SEGURA: Env.schema.boolean.optional(),
    /** Sesión deslizante del panel (`app/core/auth/sesion_deslizante.ts`): horas sin uso para vencer (12). */
    PANEL_SESION_INACTIVIDAD_H: Env.schema.number.optional(),
    /** Tope absoluto de la sesión del panel en horas desde el login, aunque se use (72). */
    PANEL_SESION_MAXIMA_H: Env.schema.number.optional(),

    /*
    |----------------------------------------------------------
    | Seed del usuario administrador de laboratorio
    |----------------------------------------------------------
    */
    SEED_ADMIN_EMAIL: Env.schema.string.optional(),
    SEED_ADMIN_PASSWORD: Env.schema.string.optional(),
    SEED_ADMIN_NOMBRE: Env.schema.string.optional(),

    /*
    |----------------------------------------------------------
    | Portal: identificación del cliente por IP (GET /portal/quien-soy)
    |----------------------------------------------------------
    */
    PORTAL_PROXIES_CONFIABLES: Env.schema.string.optional(),
    PORTAL_CABECERA_IP: Env.schema.string.optional(),
    /** Límite por IP de los endpoints públicos del portal (`app/portal/limite_peticiones.ts`) y prefijo en Redis. */
    PORTAL_LIMITE_PETICIONES: Env.schema.number.optional(),
    // límite de POST /auth/login (A1, `app/core/auth/limite_login.ts`)
    LOGIN_LIMITE_IP: Env.schema.number.optional(),
    LOGIN_LIMITE_USUARIO: Env.schema.number.optional(),
    LOGIN_LIMITE_VENTANA_S: Env.schema.number.optional(),
    LOGIN_LIMITE_PREFIJO: Env.schema.string.optional(),
    PORTAL_LIMITE_VENTANA_S: Env.schema.number.optional(),
    PORTAL_REDIS_PREFIJO: Env.schema.string.optional(),
    /** Ventana de auditoría de quien-soy y estado (`app/portal/auditoria_unica.ts`). */
    PORTAL_AUDITORIA_VENTANA_S: Env.schema.number.optional(),
    /** Acceso por código y sesión del portal (`app/portal/acceso/codigos.ts`). */
    PORTAL_CODIGO_VIGENCIA_S: Env.schema.number.optional(),
    PORTAL_CODIGO_INTENTOS: Env.schema.number.optional(),
    PORTAL_CODIGO_MAX_HORA: Env.schema.number.optional(),
    PORTAL_SESION_INACTIVIDAD_S: Env.schema.number.optional(),
    PORTAL_SESION_MAX_S: Env.schema.number.optional(),
    PORTAL_CONTRASENA_FALLOS_DOCUMENTO: Env.schema.number.optional(),
    PORTAL_CONTRASENA_FALLOS_IP: Env.schema.number.optional(),
    PORTAL_CONTRASENA_VENTANA_S: Env.schema.number.optional(),
    PORTAL_SESION_CORTE_MAX_S: Env.schema.number.optional(),
    /** `Secure` de la cookie del portal: `auto` (HTTPS detectado) o `siempre` (`app/portal/acceso/sesion.ts`). */
    PORTAL_COOKIE_SEGURA: Env.schema.enum.optional(['auto', 'siempre'] as const),
    /** URL pública del portal para el retorno de la pasarela (`app/portal/pagos_en_linea.ts`). */
    PORTAL_URL_PUBLICA: Env.schema.string.optional(),
    /** URL pública del panel: los tickets de autologin de Horus abren `<PANEL_URL_PUBLICA>/sso/entrar#…` (`app/core/sso.ts`). */
    PANEL_URL_PUBLICA: Env.schema.string.optional(),
    /**
     * Orígenes de Iris (`https://host[:puerto]`, separados por espacios) que pueden pedir «Conectar
     * con un botón» sin que el admin escriba el dominio para confirmar (contrato Iris §1.4;
     * `app/integraciones/iris/autorizacion.ts`). Vacía: solo la URL del conector Iris configurado.
     */
    ARGOSISP_IRIS_ORIGENES: Env.schema.string.optional(),

    /*
    |----------------------------------------------------------
    | Billing: archivos de comprobantes de depósito (`app/billing/comprobantes_archivos.ts`)
    |----------------------------------------------------------
    */
    COMPROBANTES_DIR: Env.schema.string.optional(),

    /*
    |----------------------------------------------------------
    | Almacenamiento de archivos (`app/shared/almacenamiento`, contratos/almacenamiento.md)
    | local (por defecto: COMPROBANTES_DIR) o s3 (cualquier compatible: MinIO, B2, Wasabi…)
    |----------------------------------------------------------
    */
    ALMACENAMIENTO_CONTROLADOR: Env.schema.enum.optional(['local', 's3'] as const),
    ALMACENAMIENTO_S3_ENDPOINT: Env.schema.string.optional(),
    ALMACENAMIENTO_S3_REGION: Env.schema.string.optional(),
    ALMACENAMIENTO_S3_BUCKET: Env.schema.string.optional(),
    ALMACENAMIENTO_S3_PREFIJO: Env.schema.string.optional(),
    ALMACENAMIENTO_S3_ACCESS_KEY: Env.schema.string.optional(),
    ALMACENAMIENTO_S3_SECRET_KEY: Env.schema.string.optional(),
    ALMACENAMIENTO_S3_FORZAR_RUTA: Env.schema.boolean.optional(),
    ALMACENAMIENTO_S3_CREAR_BUCKET: Env.schema.boolean.optional(),

    /*
    |----------------------------------------------------------
    | Billing: pasarela de pago en línea (`app/billing/pasarelas`)
    |----------------------------------------------------------
    */
    /** Proveedor activo (`falsa` por defecto fuera de producción; en producción sin él no hay pasarela). */
    PASARELA_PROVEEDOR: Env.schema.string.optional(),
    /** Secreto HMAC de los webhooks de la pasarela falsa (laboratorio). */
    PASARELA_FALSA_SECRETO: Env.schema.string.optional(),
    /**
     * Con `NODE_ENV=production`, la pasarela falsa solo funciona con `si` y un `PASARELA_FALSA_SECRETO`
     * propio de 32 caracteres o más (DINERO-4). Texto libre a propósito: un valor raro no impide
     * arrancar, solo deja la falsa apagada.
     */
    PASARELA_FALSA_PERMITIR_PRODUCCION: Env.schema.string.optional(),
    /** URL pública de la API para armar `url_pago` de la pasarela falsa (p. ej. https://api.lab.local). */
    PASARELA_URL_PUBLICA: Env.schema.string.optional(),
    PASARELA_RETORNO_ORIGENES: Env.schema.string.optional(),
    /** Recurrente (`PASARELA_PROVEEDOR=recurrente`): llave secreta `sk_live_…` o `sk_test_…` (Sandbox). */
    RECURRENTE_SECRET_KEY: Env.schema.string.optional(),
    /** Secreto de firma del endpoint de webhooks (`whsec_…`, Svix). */
    RECURRENTE_WEBHOOK_SECRETO: Env.schema.string.optional(),
    /** URL base de la API (por defecto https://app.recurrente.com/api; la misma para Sandbox). */
    RECURRENTE_API_URL: Env.schema.string.optional(),
    /** Horas de vigencia del checkout (por defecto 24). */
    RECURRENTE_EXPIRA_HORAS: Env.schema.number.optional(),
})
