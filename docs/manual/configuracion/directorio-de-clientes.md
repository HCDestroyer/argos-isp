---
orden: 9
pantallas:
    - /configuracion/directorio
    - /configuracion/directorio?pestana=servidores#servidores
    - /configuracion/directorio?pestana=alcances#quien-puede-buscar
    - /configuracion/directorio?pestana=compartir#este-servidor-comparte
---

# Directorio de clientes

Une tus servidores Argos para buscar a un cliente en todos a la vez, sin copiar datos entre ellos. Está en **Ajustes → Comunicación e integraciones → Directorio de clientes**, con tres pestañas. Cada pestaña aparece solo si tienes su permiso.

## Servidores

Permiso `directorio.conexiones`.

- **Encender o apagar el directorio** con el interruptor. Encendido, las personas con permiso buscan desde este panel y desde Iris («Disponible para Iris»; en Iris puede tardar hasta 6 horas en aparecer, o al momento con Integraciones → Argos → Revisar ahora). Apagado, nadie busca en otros servidores; las conexiones y el alcance se guardan.
- **Ajustes:** el nombre de este servidor (así lo ven los demás) y los topes por persona, para que nadie pueda sacar la cartera completa.
- **Conectar un servidor:** en el otro servidor generan un enlace de conexión (pestaña «Este servidor comparte»). Pégalo aquí y toca **Conectar**. El otro servidor decide qué empresas y hasta qué nivel te deja ver. Si el enlace venció o ya se usó, pide uno nuevo.
- **La lista** muestra cada servidor con su estado y qué hacer: «Responde», «No responde», «En pausa» (se vuelve a probar solo), «Sin acceso» (el otro servidor revocó la conexión: pide un enlace nuevo), «Identificador cambiado» (respondió otra máquina: hace falta un enlace nuevo), «Versión incompatible» o «Sin probar». «Conviene actualizar» avisa que ese servidor tiene una versión vieja del directorio.
- **Probar** pregunta al servidor si responde. **Dar de baja** (en «⋯») lo quita del buscador; si lo vuelves a conectar y es el mismo servidor, el alcance de cada persona regresa solo.

Si un servidor queda sin acceso, te llega un aviso en la campana.

## Quién puede buscar

Permiso `directorio.alcance`. **Por defecto nadie busca, ni el administrador.** Para buscar, una persona necesita el permiso «Buscar en el directorio» en su rol y aquí, al menos un servidor con una empresa. Para buscar desde Iris, además: su permiso en Iris y su usuario de Argos vinculado.

1. Elige **Por rol** o **Por persona** y toca el rol o la persona.
2. En cada empresa de cada servidor elige el nivel:
    - **Ninguno:** no busca ahí.
    - **Resultado:** ve nombre, zona, estado y cuántos servicios. No alcanza para abrirle un ticket desde Iris.
    - **Básica:** además teléfono, correo y dirección.
    - **Servicios:** además sus servicios con plan y estado.
3. Toca **Guardar** en la barra de abajo.

Lo que el otro servidor no permite aparece apagado: gana el menor de los dos niveles. En una persona, la primera opción es «Como su rol» y puedes subir, bajar o quitar lo que le da su rol. **Excluir este servidor** hace que busque solo en los otros (en Iris el servidor propio nunca aparece en «otros Argos»). Las empresas de prueba (Demo) quedan fuera salvo que las elijas.

## Este servidor comparte

Permiso `directorio.exponer`.

- **Compartir sí o no** con el interruptor. Si lo apagas, los directorios conectados ven este servidor «Sin acceso» hasta que lo vuelvas a encender.
- **Generar código de conexión:** eliges las empresas, hasta qué nivel y cuántas búsquedas por minuto. El enlace **se ve una sola vez**, dura 15 minutos y sirve una vez: cópialo y pásalo por un canal seguro a quien administra el otro servidor.
- **Directorios conectados:** cada uno con sus empresas, su nivel y su estado. **Revocar** le quita el acceso al momento; para volver hace falta un código nuevo.

Nunca sale de este servidor: saldos, deuda, facturas, promesas, montos, NIT, DPI, contraseñas ni notas internas. Cada búsqueda queda en la bitácora con quién la hizo.
