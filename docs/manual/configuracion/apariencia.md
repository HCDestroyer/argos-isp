---
orden: 3
pantallas:
    - /configuracion/apariencia
---

# Apariencia

Cambia cómo se ve el sistema para todos: el **color** del panel y del portal, el modo inicial (claro, oscuro o el del dispositivo), el **nombre de la marca**, un eslogan y el **logo** y la **imagen de fondo** de las pantallas de inicio de sesión del panel y del portal.

## Quién la usa

- **Ver:** `apariencia.ver` (roles `admin` y `lectura`).
- **Cambiar color, modo, nombre y eslogan:** `apariencia.editar` (solo `admin`).
- **Subir o quitar el logo del inicio de sesión:** `apariencia.subir_logo_login` / `apariencia.quitar_logo_login` (solo `admin`).
- **Subir o quitar el fondo:** `apariencia.subir_fondo_login` / `apariencia.quitar_fondo_login` (solo `admin`).

## Colores disponibles

Índigo (el de siempre), Azul, Violeta, Esmeralda, Naranja, Rosa y Pizarra. Todos se leen bien en modo claro y oscuro (contraste AA).

## Logo y fondo

- **Logo**: PNG o SVG, hasta 512 KB.
- **Fondo**: PNG, JPG, WebP o SVG, hasta 1.5 MB.

Los SVG se limpian al subirlos (sin scripts ni enlaces externos). Si alguien más cambió la apariencia mientras la editabas, el sistema te pide recargar antes de guardar.

El logo de cada empresa (el que sale en el portal del cliente, los PDF y los correos) se cambia en **Ajustes → Empresa y fiscal → Datos de la empresa**, no aquí.

## Accesos rápidos

Cada usuario elige sus accesos rápidos (hasta 12). Si no ha elegido ninguno, ve los sugeridos para su rol (por ejemplo, el cajero: Cobrar, Caja, Clientes y Comprobantes). Se guardan por usuario y no afectan a nadie más.

- **En la computadora**, los 2 primeros van arriba, junto a «Buscar», y el resto en «Más». Del 3.º al 6.º también aparecen en la isla de abajo, centrada; al bajar por una lista se encoge a solo íconos y vuelve a crecer al subir.
- **En el teléfono**, los 2 primeros van en la isla de abajo, junto a Inicio, Avisos y «Más».
- **Con el teclado**, **Alt + número** (en Mac, **⌥ + número**) abre el acceso de ese número, del 1 al 9, aunque estés escribiendo en un campo. **Ctrl K** (en Mac, **⌘ K**) abre el buscador de secciones.

::: tip En Linux
Algunos navegadores en Linux usan Alt + número para cambiar de pestaña y no dejan que llegue al panel. Ahí usa Ctrl K para buscar la sección o los botones de los accesos.
:::
