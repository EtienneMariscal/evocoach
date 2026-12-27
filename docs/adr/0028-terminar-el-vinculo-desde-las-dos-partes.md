# 0028 · Terminar el vínculo desde las dos partes

- **Estado**: Aceptada
- **Fecha**: 2026-12-03
- **Tarea relacionada**: T3.5 (plan §13, M3). Cierra el ciclo que abren T3.1–T3.4: invitar, canjear, ver al profesional y ver a los
  clientes.

## Contexto

La RPC `end_link(link_id)` existe desde la migración 007 (T1.11) y la cubren las pruebas pgTAP: cualquiera de las dos partes termina
el vínculo (activo o pendiente), el profesional pierde al instante el acceso a los datos del cliente (perfil, registros,
check-ins, fotos), los planes **activos** del par se archivan para que el siguiente profesional del cliente pueda publicar los suyos
y terminar uno ya terminado devuelve el vínculo sin cambios. Un vínculo que no es del usuario (o no existe) da `forbidden` (42501),
sin distinguir los dos casos. Faltaba la interfaz: el cliente no tenía cómo dejar a su profesional (T3.3 ya le entrega el `link_id`)
ni el profesional cómo dar de baja a un cliente.

## Decisión

1. **Sin migración.** `end_link` y sus pruebas (`003`, `006`, `007`, `008`, `009`, `011` y `014`: «tras desvincular el profesional
   pierde el acceso») ya cubren el criterio de aceptación del plan. Esta tarea es solo de cliente.
2. **`linksRepository.endLink(linkId)`** llama a la RPC y valida con Zod que lo devuelto es un vínculo `status: 'ended'`. Cualquier
   otra respuesta (un vínculo que sigue abierto, otra forma) es un `AppError` `unknown`: no se da por terminado algo que el servidor
   no confirmó, porque el profesional seguiría con acceso. Los fallos son `AppError` con su código (nunca el mensaje del servidor).
3. **Un solo flujo para las dos partes: `useEndLinkFlow`** (en `links`, exportado por su índice). `confirm(request)` abre una
   confirmación nativa (`Alert`, botón `destructive`, como la de revocar una invitación) con lo que va a pasar, y al confirmar llama
   a `end_link`. El texto cambia según quién actúa:
   - Cliente: «{{nombre}} dejará de ver tus datos y tus planes activos se archivarán. Tus datos siguen siendo tuyos y podrás
     vincularte con otro profesional con un código nuevo.»
   - Profesional: «Dejarás de ver sus datos al instante y sus planes activos se archivarán. Para volver a trabajar con esta persona
     tendrá que canjear una invitación nueva.»
   El nombre sale en el título de la confirmación del profesional («¿Desvincular a {{nombre}}?») para que no se desvincule a otro
   cliente por error; un cliente sin nombre sale como «Cliente sin nombre».
4. **Si falla**, un aviso (`useToast().showError`) con el texto de su código; con «Reintentar» solo si el código es pasajero (red,
   5xx), que repite el envío **sin volver a preguntar**. `forbidden` y similares no se arreglan repitiendo y no lo ofrecen.
5. **Se vuelve a leer siempre, también si falla** (`onSettled`): `end_link` es idempotente y el vínculo puede haberlo terminado el
   otro lado entre medias. La mutación espera a esa relectura (devuelve la promesa), de modo que el botón no vuelve a verse activo
   con la fila vieja. Lo que quien llama necesita al día además (la lista de clientes) se pasa como `alsoRefresh`: va en el hook y no
   en `mutate(…, { onSuccess })`, porque las llamadas por `mutate` no se ejecutan si la pantalla se desmonta antes de acabar.
   Además, en cuanto el servidor confirma (`onSuccess`), la caché de «Tu profesional» pasa a `null` si seguía siendo ESE vínculo:
   no espera a la relectura. Sin esto, una relectura que fallara (red inestable) dejaría la tarjeta del cliente enseñando a un
   profesional que ya no lo es y sin ningún aviso (la lista del profesional sí avisa de un refresco fallido, T3.4).
6. **Un solo envío a la vez.** `pendingLinkId` dice cuál se está terminando; el botón de esa fila queda ocupado y los de las demás,
   desactivados (un segundo `mutate` taparía el aviso del primero). La `FlashList` recibe `extraData={pendingLinkId}`: ese estado no
   está en los datos y, sin él, la lista no repinta las filas.
7. **Dónde está el botón.**
   - Cliente: dentro de «Tu profesional» (T3.3), un botón secundario «Dejar a mi profesional». Al terminar, «Hoy» se vuelve a leer y
     enseña «Aún no tienes profesional» con «Introducir mi código»: puede vincularse con otro (T3.3).
   - Profesional: un botón secundario «Desvincular» al final de cada fila de Clientes (`trailing` de `ListItem`), con una etiqueta de
     accesibilidad que lleva el nombre («Desvincular a Ana Pérez»): el lector de pantalla no puede distinguir ocho botones iguales.
     Al acabar la fila desaparece (la lista es la de vínculos activos, T3.4).
   - `clients` importa `links` por su índice; `links` no importa `clients` (sin ciclo).

## Alternativas descartadas

- **Esperar a la ficha del cliente (T4.6) para poner ahí la acción.** Hasta entonces el profesional no podría dar de baja a nadie y
  el criterio de T3.5 («UI de ambos lados») quedaría a medias. Cuando exista la ficha, la acción puede vivir también allí; el flujo
  (`useEndLinkFlow`) no cambia.
- **Deslizar la fila para desvincular.** Un gesto sin equivalente en TalkBack y sin confirmación visible para una acción destructiva
  que no se deshace.
- **Pedir un motivo o un texto de despedida.** Un dato nuevo sin finalidad (minimización, plan §7.2); `end_link` no lo guarda.
- **«Deshacer» tras desvincular.** Un vínculo terminado no se reabre (el índice parcial 1:1 y la RPC lo asumen): volver a trabajar
  juntos es una invitación nueva y un vínculo nuevo.
- **Repetir el flujo en cada pantalla** (una confirmación en la tarjeta del cliente y otra en la lista). Dos copias de la misma regla
  de reintento y de «solo un envío a la vez» acaban divergiendo; el flujo es uno, los textos cambian por lado.

## Consecuencias

- **La otra parte no recibe aviso.** La tabla de notificaciones llega en M8 y el plan (§4.2) no tiene un tipo «vínculo terminado»;
  hasta entonces lo ve al volver a abrir su pantalla («Hoy» sin profesional; la fila ya no está). Una lista abierta del profesional
  puede seguir enseñando a un cliente que ya se fue hasta el siguiente refresco: si lo pulsa, `end_link` es idempotente y no falla.
- **Los datos del cliente se quedan en su cuenta** (exportar o borrar son M9); el profesional deja de verlos. Los **borradores** del
  par también se quedan (migración 007): si vuelven a vincularse, el profesional los recupera. El texto de la confirmación habla solo
  de los planes **activos** porque son los que se archivan.
- **Vínculos `pending`.** `end_link` también los termina, pero ningún flujo actual los crea (el canje crea vínculos activos): no hay
  interfaz para ellos.
- **El nombre del cliente** se pinta tal cual lo escribió en el título de la confirmación: cadena libre en el móvil de otra persona
  (resuelto como en el ADR 0027: la migración 046 rechaza los caracteres que lo falsean).
- **No verificado en un Android real:** ni el aspecto de la fila con fuente grande (el botón a la derecha del nombre se aprieta con
  nombres largos), ni la lectura con TalkBack, ni el `Alert` nativo. Las pruebas son de Jest (`links.test.tsx`: confirmación,
  cancelar, éxito, botón ocupado, tarjeta ya sin profesional aunque la relectura tarde o falle, fallo pasajero con reintento, fallo
  definitivo, relectura tras un fallo; `clients.test.tsx`: lo mismo por fila (el botón sigue ocupado hasta que la lista se ha
  vuelto a leer), más el bloqueo de las demás filas y el cliente sin nombre; el repositorio: forma de la respuesta, `forbidden`,
  `network` y mensaje del servidor sin repetir) y pgTAP (ya existente, ver Decisión 1).
