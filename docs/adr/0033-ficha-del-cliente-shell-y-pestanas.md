# 0033 · Ficha del cliente: una pantalla con cuatro pestañas, lectura bajo RLS y sin migración

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.6 (plan §13, M4: «Ficha del cliente (shell + pestañas)»; aceptación: «Navega entre pestañas; datos vía
  RLS»). Es el sitio donde colgarán los planes (T4.7), el seguimiento (T5.10), los check-ins (T7.10) y las fotos (T7.5).

## Contexto

La lista de clientes (T3.4) enseñaba nombre y fecha de alta, sin salida: no había una pantalla de un cliente. El plan §5.1 define la
ficha con cuatro pestañas (Resumen · Planes · Seguimiento · Check-ins). Los contenidos de las tres últimas dependen de tareas que
aún no existen, así que esta tarea es el **armazón**: la ruta, la lectura del cliente y la navegación entre pestañas.

## Decisión

1. **Sin migración.** La lectura ya está cubierta por la RLS de las migraciones 002/003: el profesional lee `client_links` suyos y el
   perfil (`profiles`) solo de quien tiene vínculo **activo**. Lo prueban las pgTAP existentes («tras desvincular el profesional
   pierde el acceso»); esta tarea no cambia ninguna política.
2. **Ruta `professional/client/[id]`**, fuera de las pestañas (como `food/[id]` y `exercise/[id]`), con el **id de la cuenta del
   cliente** (`client_id`), no el del vínculo: es el que usarán las demás tablas (`plans.client_id`, registros, check-ins). El
   vínculo (`linkId`, el de `end_link`) sigue viajando en `ClientSummary`.
3. **`clientsRepository.get(clientId)`** pide el vínculo activo de esa cuenta con el mismo `select` que la lista (el nombre sale de
   `profiles!client_links_client_fkey`) y `maybeSingle()`. Devuelve `null` si no hay ninguno: el cliente no existe, el vínculo
   terminó o es de otro profesional; la RLS no distingue esos casos y la pantalla tampoco («Este cliente no existe o ya no es tu
   cliente»). Una forma inesperada es `unknown`; los fallos, `AppError` sin el mensaje del servidor.
4. **`useClient(clientId)`** con la clave `['clients', cuenta, 'detail', clientId]` (ADR 0023). Cuelga de `clientsKeys.user`, así que
   `useRefreshClients` (tras desvincular) también la invalida: la ficha de un cliente desvinculado no se queda en caché.
5. **Cuatro pestañas como botones en fila que pasan a otra línea** (`Box row wrap`), no un navegador anidado: las pestañas no son
   rutas (no hay enlaces profundos a una pestaña ni historial entre ellas), y con la fuente grande una fila de cuatro rótulos no cabe
   en una línea. La activa va rellena **y dice «pestaña seleccionada»** (el estado no va solo por color). El orden y los nombres
   están en `domain/client-tabs.ts`. Al volver atrás y entrar de nuevo se abre siempre en Resumen.
6. **Contenido de hoy**: Resumen enseña el nombre y «Cliente desde el …». Planes, Seguimiento y Check-ins dicen que todavía no están
   disponibles; cada tarea sustituirá su panel. **No se leen aún `client_profiles`** (edad, altura, objetivo): ninguna pantalla de la
   app los escribe todavía, y leer datos de salud que nadie ha podido rellenar solo sumaría código y exposición. Se añadirá con la
   pantalla que los pide.
7. **La fila de la lista abre la ficha y «Desvincular» sigue en la fila**, pero como control aparte: `ListItem` gana la propiedad
   `action`, que va **fuera** del botón de la fila (como hermano). Un botón dentro de otro botón no se alcanza con un lector de
   pantalla; así «Desvincular» conserva su nombre propio («Desvincular a Ana») y la fila entera lleva la pista «Abre la ficha del
   cliente».

## Alternativas descartadas

- **Un navegador de pestañas anidado (`Tabs` de Expo Router).** Añade rutas, historial y estado por pestaña que hoy no hacen falta;
  se puede migrar luego sin cambiar el contenido de los paneles.
- **Pasar el id del vínculo en la ruta.** Obliga a una consulta más para llegar al id de cuenta que usan los planes y los registros.
- **Leer `client_profiles` ya.** Ver el punto 6.
- **Mover «Desvincular» a la ficha.** Es lo razonable a largo plazo (una acción destructiva fuera de la fila), pero cambia lo que
  decidió el ADR 0028 y sus pruebas; queda como mejora aparte.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack): queda para la comprobación manual del hito M4.
- La cabecera de la ficha repite la de las pantallas de biblioteca y de invitaciones (`Stack.Screen` con los tokens del tema): hay
  tres copias; conviene extraerla a un componente compartido cuando haya una cuarta.
- Tres de las cuatro pestañas son marcadores de posición hasta T4.7, T5.10 y T7.10.

## Nota (2026-12-26): el Resumen deja de estar vacío

En las pruebas en el móvil, el Resumen (punto 6) no decía nada útil. Ahora enseña además:

- **Cómo va**: adherencia de los últimos 7 días, última actividad, último check-in y avisos. Es la fila del cliente en el Panel
  (`get_dashboard`, misma consulta y misma caché), así que las dos pantallas no se pueden contradecir y no hace falta otra RPC. Un
  cliente que queda fuera del tope de 500 filas del Panel no enseña esta tarjeta.
- **Planes vigentes**: la dieta y la rutina activas, de la misma lista que la pestaña «Planes». Pulsar una la abre.

`client_profiles` sigue sin leerse, por el mismo motivo.
