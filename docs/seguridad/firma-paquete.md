# Firma del paquete de instalación (INF-10)

Auditoría de seguridad del 25 dic 2026, hallazgo INF-10. El `.sha256` del paquete se baja del mismo lugar
que el paquete, así que solo detecta un archivo dañado, no uno cambiado a propósito. Desde esta versión,
cada `argosisp-<versión>.tar.gz` puede llevar una firma de [minisign](https://jedisct1.github.io/minisign/)
(`argosisp-<versión>.tar.gz.minisig`). `instalar.sh` y `argosisp actualizar` la verifican con una clave
pública escrita en los dos scripts.

## Cómo funciona

| Paso      | Quién                                                             | Qué hace                                                                                                                                                                                                                           |
| --------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firmar    | `imagenes.yml`, paso «Paquete de instalación»                     | Con el secreto `ARGOSISP_MINISIGN_KEY`, firma el paquete, comprueba la firma con la clave pública de `instalar.sh` y sube el `.minisig` a la Release junto al paquete. Sin el secreto, publica sin firma y deja un aviso en el log |
| Verificar | `instalar.sh` y `argosisp actualizar` (`verificar_firma_paquete`) | Después del `sha256`, verifica la firma con `openssl` (Ed25519 y BLAKE2b-512). No hace falta instalar minisign en el servidor                                                                                                      |

Qué pasa en el servidor:

| Caso                                                                                 | Resultado                                             |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| Firma válida                                                                         | Sigue: «firma del paquete verificada (minisign)»      |
| La versión no trae `.minisig` (publicada antes de la clave)                          | Sigue solo con el `sha256` y avisa                    |
| La clave pública del script todavía es el marcador `PENDIENTE-…`                     | Sigue solo con el `sha256` y avisa, aunque haya firma |
| Trae firma y no verifica (paquete cambiado, otra clave, firma rota, falta `openssl`) | Se detiene: no instala ni actualiza                   |

Si el secreto existe pero no corresponde a la clave pública del script, `imagenes.yml` falla antes de subir
el paquete: una firma que los servidores no pueden verificar los detendría.

## Generar el par de claves (lo hace el PM, una sola vez)

En una computadora de confianza, **nunca en el servidor ni en el repositorio**:

```bash
sudo apt-get install minisign        # o brew install minisign
minisign -G -W -p argosisp.pub -s argosisp.key
```

- `-W` crea la clave privada sin contraseña: GitHub Actions no puede escribir una. La protección es que solo
  vive en el secreto de GitHub y en la copia de respaldo.
- `argosisp.key` es la **privada**. Guarda una copia en el gestor de contraseñas del equipo (o en una memoria
  cifrada guardada aparte) y bórrala de la computadora cuando termines.
- `argosisp.pub` es la **pública**. Su segunda línea (empieza con `RW`, 56 caracteres) es la que va en los
  scripts.

### Cargar la privada en GitHub

1. Repositorio → _Settings_ → _Secrets and variables_ → _Actions_ → _New repository secret_.
2. Nombre: `ARGOSISP_MINISIGN_KEY`. Valor: el contenido completo de `argosisp.key` (las dos líneas).

### Poner la pública en los scripts (lo hace el líder)

En `infra/produccion/instalar.sh` y en `infra/produccion/argosisp`, la misma línea:

```bash
CLAVE_FIRMA_PAQUETE="RW…la segunda línea de argosisp.pub…"
```

La prueba `infra/produccion/firma_paquete.test.mjs` falla si los dos scripts no tienen la misma clave. Se
mergea en una PR normal; la versión siguiente ya sale firmada y verificada.

**Orden recomendado:** primero el secreto (las versiones salen firmadas y el log avisa que la clave pública
sigue pendiente), después la clave pública en los scripts. Al revés también funciona: con la clave puesta y
sin secreto, las versiones salen sin firma y los servidores avisan.

## Rotar o perder la clave

- Clave privada filtrada: genera un par nuevo, cambia el secreto y la clave pública de los scripts en la misma
  PR y publica una versión. Los servidores que todavía tienen el `argosisp` viejo verifican con la clave vieja:
  esa primera actualización se hace a mano con `argosisp actualizar` después de copiar el `argosisp` nuevo, o
  reinstalando el comando desde el paquete de la versión nueva (comprobando su `sha256` en la Release).
- Clave privada perdida (sin filtrarse): lo mismo, sin urgencia.

## Lo que queda

- Mientras una versión pueda salir sin firma, alguien que controle la Release podría quitar el `.minisig`:
  el servidor seguiría con el aviso. Cuando todas las versiones salgan firmadas, el paso siguiente es exigir
  la firma (`verificar_firma_paquete` devolviendo «sin firma» → detenerse) para las versiones nuevas.
- `instalar.sh` suelto (`curl … | sudo bash`) no puede verificarse a sí mismo: quien quiera revisarlo baja el
  paquete firmado, lo verifica con `minisign -Vm argosisp-<v>.tar.gz -P <clave pública>` y usa el
  `instalar.sh` de adentro.
