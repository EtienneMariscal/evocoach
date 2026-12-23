# 0078 · Preferencias de aviso y horas silenciosas: las aplica el servidor al reclamar la cola

- **Estado**: Aceptada.
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T8.9 («Preferencias de notificaciones + horas silenciosas», aceptación: «Respeta preferencias»). Una migración (034), una tarjeta nueva en los ajustes, sin
  dependencias ni módulos nativos. **No está aplicada a staging ni probada en un móvil.**

## Contexto

`notification_preferences` existe desde la 012 (una fila por usuario y tipo, con `enabled` y `quiet_start`/`quiet_end` en hora local), pero nadie la escribía y `send-push` no la miraba
(ADR 0076, «Límites»). Con el aviso diario de inactividad (ADR 0077) hace falta poder apagarlo.

## Decisión

**1. Las preferencias se aplican al reclamar, en el servidor**, no al encolar ni en el móvil. `private.push_decision(usuario, tipo, ahora)` da `send`, `wait` o `cancel`:

- tipo desactivado → el aviso queda `cancelled` cuando llega su hora. Volver a activarlo no lo resucita;
- horas silenciosas → el aviso **espera** en la cola y sale al terminar, sin contar un intento ni ocupar sitio en el lote;
- sin fila → se envía, como hasta ahora.

La usan las dos funciones de la 032: el reclamo y el job, que así no despierta a `send-push` cada minuto de la noche. Se sustituyen enteras con `create or replace`, con los mismos permisos.

**2. La franja es `[inicio, fin)` en `profiles.timezone`** y puede cruzar la medianoche. La 012 garantiza que dura menos de 24 h, que es también lo que tarda en caducar un aviso: esperar a que
acabe el silencio nunca lo hace caducar.

**3. En la app, una casilla por tipo y UNA franja para todos.** La tabla admite una franja por tipo; ofrecer dos o tres solo añadiría formularios. La app la escribe igual en todas las filas
del rol, en un solo `upsert`: se guardan todas o ninguna. Solo se enseñan los tipos que alguien envía hoy: «Plan nuevo o actualizado» y «Check-in pendiente» al cliente, «Clientes inactivos» al
profesional.

**4. Las horas se escriben a mano** (`22:00`, `22.00`, `2200` o `7`): un selector nativo sería un módulo nuevo y otra build, y el teclado numérico de muchos móviles no tiene dos puntos.

**5. Son de la cuenta, no del móvil.** El permiso de este dispositivo sigue en su tarjeta (ADR 0074). Se guardan en línea, con el botón, y no pasan por la outbox.

## Opciones descartadas

- **No encolar si está desactivado**: cada job y cada RPC tendría que saberlo, y la preferencia de las 9:00 no es la de las 22:00.
- **Descartar los avisos en silencio**: un plan publicado a las 23:00 no avisaría nunca.
- **Un canal de Android por tipo**: lo controla el sistema en cada móvil, no la cuenta, y no tiene horas.

## Límites

- La zona es la del perfil, que se fija en el alta: quien viaja conserva el silencio de su casa.
- Al terminar la franja salen juntos todos los avisos que esperaban.
- Un aviso ya reclamado cuando se cambia la preferencia (segundos) sale igual.
- No afecta a los recordatorios locales del cliente (T8.10): los pone la propia persona a su hora.

## Pruebas

- pgTAP `045_push_preferences` (47): permisos; la franja, con y sin medianoche; tipo desactivado; silencio por zona horaria y el más largo posible; el lote; el job. `043_send_push` sigue pasando.
- Jest: dominio, horas, repositorio y la tarjeta en las dos zonas. Contra el PostgREST local, con dos cuentas de la semilla: guardar, sustituir, leer, y que otra cuenta ni ve ni cambia.
- Mutación: SQL, 27 mutantes; TypeScript, 50. Todos muertos.
