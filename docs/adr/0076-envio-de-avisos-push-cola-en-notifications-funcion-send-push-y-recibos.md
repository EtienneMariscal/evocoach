# 0076 · Envío de los avisos push: cola en `notifications`, función `send-push` y recibos

- **Estado**: Aceptada.
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T8.7 («Edge Function `send-push` (cola, lotes, recibos, tokens inválidos)», aceptación: «`DeviceNotRegistered` revoca token; payload sin datos de salud»).
  Una migración (032), una Edge Function nueva y ninguna dependencia npm. **No está desplegada** ni aplicada a staging, y no se ha enviado ningún aviso real (falta la clave
  FCM y una build, T8.6).

## Contexto

`notifications` (012) es la cola y el historial: la encolan los jobs y las RPC y el usuario solo la lee. `push_tokens` guarda los dispositivos (012, 031). Faltaba quién saca
los avisos de la cola, los entrega a Expo, lee los recibos y deja de usar los tokens muertos. De la documentación de Expo: hasta 100 mensajes por envío y 1000 tickets por
consulta; el ticket solo dice que Expo lo recibió; los recibos se piden a los 15 min y duran 24 h; `DeviceNotRegistered` (en el ticket o en el recibo) significa dejar de usar
ese token.

## Decisión

**1. La cola se reclama, no se lee.** `notifications` gana `claimed_at` y `attempts`. `claim_push_messages` reclama con `for update skip locked` y un plazo de 5 min, de modo
que dos ejecuciones no envían lo mismo. Si la función envía y no llega a anotarlo, el plazo vence y se reenvía: **entrega al menos una vez**. A los 5 intentos el aviso queda
`failed` (`TooManyAttempts`) y a las 24 h de su hora, `cancelled` (también los de una cuenta borrada). Un aviso cuyo usuario no tiene ningún dispositivo activo se queda en la
cola: si activa los avisos antes de las 24 h, lo recibe. Como mucho 10 dispositivos por usuario, los registrados más recientemente.

**2. Una entrega por dispositivo** (`private.push_deliveries`: ticket, aviso, token). `notifications.expo_ticket_id` solo guarda uno, y para invalidar el token correcto de un
recibo hay que saber de qué dispositivo era. Un aviso está `sent` si algún dispositivo lo aceptó; si ninguno, `failed` con el código del proveedor, salvo
`MessageRateExceeded`, que vuelve a la cola. Los recibos se piden a partir de los 15 min; a las 24 h sin respuesta se dan por caducados y las entregas se borran a los 7 días.

**3. Token muerto = `invalidated_at`**, salvo que la app lo haya vuelto a registrar después de enviarle. Para que esa comparación sea posible, el trigger de `push_tokens` deja
de contar la invalidación como «visto» (antes refrescaba `last_seen_at`); reactivarlo sí lo refresca.

**4. Las cuatro funciones de la cola son solo de `service_role`**: envoltura INVOKER en `public` y lógica DEFINER en `private` (ADR 0012). Para que la envoltura llegue,
`service_role` recibe `USAGE` en `private`, que hasta ahora no tenía: **cambia una invariante de `001_foundations`**. `USAGE` solo deja nombrar objetos; `043_send_push` fija la
lista exacta de lo que `service_role` ejecuta allí (las cuatro y los validadores puros que ya tenía) y que no tiene ninguna tabla.

**5. La función `send-push`** (`supabase/functions/send-push/`): `verify_jwt` desactivado, porque la llama un job y no una persona, y a cambio exige el secreto
`SEND_PUSH_SECRET` en la cabecera `x-send-push-secret`. Envía en peticiones de hasta 100 mensajes sin partir los dispositivos de un mismo aviso y anota cada petición al
terminar. Una petición que falla entera (red, 429, 5xx) no se anota y se reintenta al vencer el reclamo. Excepción: Expo rechaza la petición ENTERA si lleva tokens de dos
proyectos (`PUSH_TOO_MANY_EXPERIENCE_IDS`), y cualquiera puede registrar un token ajeno; entonces se repite aviso por aviso y solo se pierde el afectado. En los registros solo van códigos y cuentas. La lógica es TypeScript sin
Deno, probada en Jest; `index.ts` solo conecta.

**6. Lo que viaja a Expo**: el token, un título y un texto FIJOS por tipo de aviso (sin nombres ni datos de salud; solo español), el canal `default` de la app, `ttl` de un día y
`data: { notificationId }`. La app leerá el aviso por su id bajo RLS (T8.11). El tipo y el payload de la fila no salen (ADR 0010). _Cambiado: desde el ADR 0103 viaja también el tipo._

**7. Disparo: `pg_cron` cada minuto → `pg_net`**, con `project_url` y `send_push_secret` en Vault. Sin esos dos secretos el job no llama a nada (local, CI, un proyecto sin
configurar), y con ellos solo llama si hay avisos que enviar o cancelar, o recibos que pedir. La 001 ya anotó que `pg_net` concede `EXECUTE` sobre `net.http_*` a `anon` y
`authenticated` sin que `postgres` pueda revocarlo: el esquema `net` no está expuesto en la API.

## Opciones descartadas

- **Permisos de tabla a `service_role` y funciones en `public`** (lo que sugería la cabecera de la 012): el reclamo con `skip locked` necesita una función, y las entregas habrían
  tenido que vivir en `public` con una política de adorno.
- **Un disparador por fila** que llame a la función al encolar: una petición por aviso, sin reintentos ni recibos.
- **Programar la llamada desde el panel de Supabase**: quedaría fuera de las migraciones.
- **Caducar tokens por `last_seen_at`** (límite anotado en el ADR 0074): dejaría sin avisos a quien más los necesita, el que no abre la app.

## Límites

- No respeta preferencias ni horas silenciosas (T8.9). `client_inactive` todavía no lo encola nadie (T8.8).
- Al menos una vez: un aviso puede llegar repetido si falla la anotación.
- Sin alertas: un error de configuración (`InvalidCredentials`, `MismatchSenderId`) solo queda en los registros de la función.
- No se ha probado contra Expo ni FCM reales, ni en un móvil, ni desplegada.

## Pruebas

- pgTAP `043_send_push` (80): permisos; reclamo (plazo, intentos, caducidad, dispositivos, orden y límite); resultados; recibos; el job con y sin secretos.
- Jest (86) para los textos, el cliente de Expo y el manejador.
- En local, con un Expo falso: el job de `pg_cron` llamó a la función con los secretos de Vault, el aviso quedó `sent`, el token «muerto» invalidado y el otro intacto, el recibo
  se procesó y sin trabajo no hubo más llamadas.
- Mutación: SQL, 66 mutantes, 64 muertos y 2 equivalentes (`retry-ok` y `fail-ok`: un aviso ya `sent` queda fuera del `status = 'queued'`); TypeScript, 65, todos muertos.
