# 0091 · Exportar los datos de la cuenta en varios archivos

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T9.6 («`export-my-data` + UI», aceptación: «Zip con todas las tablas del sujeto»). Migración 040, función `export-my-data` y tarjeta «Llevarme mis datos» en Privacidad. Sin
  dependencias ni módulos nativos. La función está desplegada en staging.

## Contexto

Cualquiera puede pedir una copia de sus datos en un formato que otros programas lean (art. 20 del RGPD). El plan pide un solo `.zip` con JSON, CSV y fotos. No cabe: un archivo de Storage llega a 50 MB
en el plan gratuito, y un proceso de una Edge Function, a 256 MB de memoria y 2 s de CPU. A 600 KB por foto, tres fotos por semana los llenan en unos seis meses.

## Decisión

**1. Varios archivos.** El primero son los datos: `datos.json` con todo, un CSV por tabla y un `LEEME.txt`. Los siguientes, las fotos, de 25 MiB en 25 MiB.

**2. Un archivo por llamada.** La app llama a la función hasta que la copia está lista. La fila de `data_exports` guarda cuántos archivos hay y la última foto incluida, así que si se corta sigue por
donde iba, y dos móviles a la vez no repiten ni se saltan nada.

**3. Qué sale lo decide la base, no la función.** `export_my_data()` se ejecuta con la sesión de la persona y devuelve las filas enteras, así que una columna nueva sale sola. La prueba 052 falla si una
tabla nueva no sale en ninguna exportación.

**4. Cada quien lo suyo.**

| Quién       | Qué lleva                                                                                                              | Qué no                                                                                    |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Cliente     | Perfil, registros, fotos, check-ins con sus comentarios, los planes que ha visto y quién ha visto sus datos            | Los borradores de su profesional                                                          |
| Profesional | Perfil, biblioteca, plantillas, cuestionarios, invitaciones y cuándo empezó y terminó cada vínculo, sin decir con quién | Los datos y los planes de sus clientes: son datos de salud de otra persona, que ya puede pedirlos |

Tampoco salen el código de cada dispositivo (serviría para mandarle avisos) ni las columnas internas de los avisos.

**5. Vale 24 horas y hay una por persona.** Mientras vale, pedirla otra vez devuelve la misma. Al caducar no se puede descargar, y el barrido diario (ADR 0085) borra sus archivos aunque la fila siga: son
una copia de todos sus datos de salud.

**6. La descarga se firma en el momento, por 5 minutos.** El plan decía una dirección de 24 horas, pero esa dirección abre los datos a quien la tenga y no se puede anular. La abre el navegador del
móvil, que guarda el archivo donde la persona elija; así no hace falta un módulo nativo.

**7. El CSV es para personas y el JSON para programas.** El CSV lleva `;` y coma decimal, porque una hoja en español leería `7.5` como el 7 de mayo. Un texto que empieza como una fórmula lleva un
apóstrofo delante: parte la ha escrito otra persona.

## Consecuencias y límites

- **En un proyecto sin la función desplegada, el botón da error.** Pasos en `docs/runbooks/export-my-data.md`.
- **No avisa cuando termina** (el plan decía «notifica»): se prepara con la app abierta, en segundos o pocos minutos. Si se cierra, se sigue al volver a pulsar.
- Lo que el móvil aún no ha sincronizado no está en la copia.
- Los nombres de las columnas van en inglés, como en la base; los de los archivos y el `LEEME.txt`, en español.
- Un archivo caducado puede tardar hasta un día en borrarse, y no se borra ninguno si `purge-orphans` está parada.
- Quien ha pedido borrar su cuenta puede llevarse sus datos durante los 14 días.
- **Para el abogado (T9.1)**: si el profesional tiene derecho a llevarse los planes que ha escrito para sus clientes. Hoy se le dice que no van incluidos.

## Alternativas consideradas

| Alternativa                                   | Por qué no                                                                        |
| --------------------------------------------- | --------------------------------------------------------------------------------- |
| Un solo `.zip`                                | No cabe a partir de unas 80 fotos                                                 |
| Prepararla en un job y avisar                 | Más piezas para algo que se pide una vez al año, y el aviso diría que la ha pedido |
| Mandarla por correo                           | Datos de salud en un buzón, para siempre                                          |
| Que el `.zip` lo haga el móvil                | Exige un módulo nativo y todas las fotos en la memoria del móvil                  |
| Una librería para el `.zip`                   | Sin compresión son cien líneas, y las fotos no se comprimen más                   |
| Traducir las columnas                         | Unas doscientas que mantener a mano                                               |

## Verificación

- pgTAP `052_export_my_data` (74 pruebas) y 88 mutantes SQL: 87 detectados. El que queda es el cerrojo entre dos peticiones a la vez, que una sola sesión no puede probar.
- Jest: el `.zip` se lee con otro lector y las sumas las calcula Node; 107 mutantes de la función y de la app, todos detectados.
- `index_test.ts` arranca la función contra un servidor falso; en esta máquina se ha ejecutado con un sustituto de Deno, y con Deno lo ejecuta el CI.
- Contra el Supabase local, con 12 fotos de 2,9 MB: tres archivos, cada llamada en 1,1 s o menos; `unzip` y el `tar` de Windows los abren y las 12 fotos salen idénticas. Ni otra persona ni su
  profesional los pueden descargar.
- **No probado en un móvil** ni en el proyecto alojado, donde el límite de CPU es real.
