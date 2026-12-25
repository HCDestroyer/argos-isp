import {
    booleano,
    definirEsquema,
    entero,
    enumerado,
    instante,
    lista,
    nulable,
    objeto,
    texto,
} from '#shared/openapi/esquemas'
import { ESTADOS_RESPALDO } from '#operacion/respaldos/registro'

/** Esquemas de `/respaldos` (fase E de `contratos/respaldos-y-migracion.md`). */

const usuarioRef = nulable(objeto({ id: entero, nombre: texto }))

const ComprobantesRespaldo = nulable(
    objeto({
        archivo: texto,
        tamano_bytes: nulable(entero),
        cifrado: booleano,
        sha256: nulable(texto),
        archivos: { ...nulable(entero), description: 'Cantidad de archivos dentro del tar' },
    }),
)

export const Respaldo = definirEsquema(
    'Respaldo',
    objeto({
        id: entero,
        origen: { ...enumerado(['manual', 'programado']), description: 'manual = pedido desde el panel' },
        estado: {
            ...enumerado(ESTADOS_RESPALDO),
            description:
                '`solicitado` (esperando al servicio de respaldos), `en_curso`, `listo`, `fallido` (ver `causa`), ' +
                '`borrado` (manual borrado a mano) o `expirado` (lo borró la retención)',
        },
        clave: {
            ...nulable(texto),
            description:
                '`argosisp-<AAAAMMDDTHHMMSSZ>[-manual]`; null mientras no termina. Se escribe para confirmar el borrado',
        },
        fecha: { ...nulable(instante), description: 'Momento del pg_dump (UTC)' },
        solicitado_por: { ...usuarioRef, description: 'Quién lo pidió (null en los automáticos)' },
        solicitado_en: instante,
        iniciado_en: nulable(instante),
        terminado_en: nulable(instante),
        archivo: { ...nulable(texto), description: 'Nombre del archivo del dump (`.dump` o `.dump.age`)' },
        tamano_bytes: nulable(entero),
        cifrado: { ...nulable(booleano), description: 'Cifrado con age' },
        sha256: { ...nulable(texto), description: 'SHA-256 del archivo, para verificar la descarga' },
        verificado: {
            ...nulable(booleano),
            description: 'El servicio leyó el dump completo (`pg_restore --list`) antes de darlo por bueno',
        },
        ubicacion: {
            ...nulable(enumerado(['local', 'local_y_remoto', 'solo_local'])),
            description:
                '`local` sin destino remoto configurado; `local_y_remoto` copiado con rclone; `solo_local` no está ' +
                'en el remoto (ver `ubicacion_motivo`)',
        },
        ubicacion_motivo: {
            ...nulable(enumerado(['sin_cifrar', 'copia_pendiente'])),
            description:
                'Solo con `solo_local`: `sin_cifrar` no se sube porque falta la clave age (al remoto solo sale lo ' +
                'cifrado; se configura con `argosisp clave-respaldos`); `copia_pendiente` la copia falló y se ' +
                'reintenta en la siguiente corrida',
        },
        version_argosisp: nulable(texto),
        ultima_migracion: nulable(texto),
        filas_total: nulable(entero),
        comprobantes: { ...ComprobantesRespaldo, description: 'tar de los comprobantes del mismo respaldo' },
        causa: { ...nulable(texto), description: 'Por qué falló (en español, sin rutas ni secretos)' },
        aviso: {
            ...nulable(texto),
            description: 'Aviso sin falla: en espera de otro respaldo, copia remota fallida…',
        },
        borrado_por: usuarioRef,
        borrado_en: nulable(instante),
        descargable: { ...booleano, description: 'listo y cifrado con age' },
        borrable: { ...booleano, description: 'manual y listo (los automáticos los borra la retención)' },
    }),
)

export const ServicioRespaldos = definirEsquema(
    'ServicioRespaldos',
    objeto({
        configurado: { ...booleano, description: 'La API tiene BACKUP_AGENTE_URL y BACKUP_AGENTE_TOKEN' },
        disponible: { ...booleano, description: 'El agente del servicio backup respondió ahora' },
        error: { ...nulable(texto), description: 'Por qué no respondió' },
        cifrado: {
            ...nulable(booleano),
            description:
                'Hay destinatarios age: sin ellos los respaldos salen sin cifrar, no se descargan y no se copian al remoto',
        },
        remoto: { ...nulable(booleano), description: 'Hay destino remoto (rclone)' },
        remoto_sin_cifrar: {
            ...nulable(booleano),
            description:
                'Hay destino remoto y no hay clave age: ningún respaldo se copia fuera del servidor hasta configurarla',
        },
        retencion_dias: nulable(entero),
        hora_diaria: {
            ...nulable(texto),
            pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
            description:
                'Hora del respaldo diario, `HH:MM` (24 h) en hora de Guatemala (UTC−6), convertida de BACKUP_HORA ' +
                '(UTC) del servicio backup. null si el servicio no respondió, no la informa o no es válida ' +
                '(sin respaldo automático).',
            examples: ['21:13'],
        },
        en_curso: { ...nulable(booleano), description: 'Hay un respaldo corriendo ahora (manual o diario)' },
    }),
)

export const RespaldosPagina = definirEsquema(
    'RespaldosPagina',
    objeto({
        data: lista(Respaldo),
        nextCursor: { type: ['string', 'null'] },
        servicio: ServicioRespaldos,
    }),
)
