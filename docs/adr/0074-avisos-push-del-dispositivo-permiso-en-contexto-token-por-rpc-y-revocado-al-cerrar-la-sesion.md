# 0074 · Avisos push del dispositivo: permiso en contexto, token registrado por RPC y revocado al cerrar la sesión

- **Estado**: Aceptada.
- **Fecha**: 2026-12-21
- **Tarea relacionada**: T8.5 («Registro de tokens push + canal Android + permiso en contexto», aceptación: «Token guardado; revocado al cerrar sesión»). Una migración (031),
  UNA dependencia npm nueva (`expo-notifications`, módulo nativo) y su plugin en `app.json`. No hay build nueva (el permiso del usuario cubría solo instalar el módulo) y el token
  NO se ha podido pedir en un móvil: hacen falta el proyecto de Firebase, `google-services.json` y una build con ellos (T8.6).

## Contexto

La tabla `push_tokens` (migración 012, T1.9) ya guarda los dispositivos de cada usuario bajo RLS: cada uno inserta, edita (`revoked_at`) y borra los suyos; `last_seen_at` lo
pone un trigger; `invalidated_at` solo lo escribe `send-push` (T8.7). Faltaba todo lo del dispositivo: pedir el permiso, crear el canal de Android, pedir el token a Expo,
guardarlo y quitarlo al cerrar la sesión. Y un problema que la propia 012 dejó anotado: el token de Expo es **del dispositivo, no de la persona**, y es único en la tabla (por su
cuerpo, sin el prefijo). Si la cuenta A cierra la sesión sin poder revocarlo (sin red, o el sistema mató la app) y en ese móvil entra la cuenta B, el `INSERT` de B choca con la
fila de A (23505) y B no puede tocarla por RLS: se quedaría sin avisos.

## Decisión

**1. `expo-notifications` (`~58.1.12`), sin `expo-device`.** Es el módulo de Expo para el permiso, el canal y el token; no hay alternativa propia con menos código. Su manifiesto
declara `POST_NOTIFICATIONS` (Android 13+) y `RECEIVE_BOOT_COMPLETED`: la app no declara nada más (comprobado en el paquete instalado). Plugin en `app.json`:
`["expo-notifications", { "defaultChannel": "default" }]`; el icono y el color de la notificación se dejan para cuando haya un recurso blanco de 96 × 96 (el diseño está pendiente),
y `expo-device` no hace falta (un emulador con Google Play recibe push; no se bloquea nada por «no es un dispositivo real»). Importarlo ejecuta efectos (`DevicePushTokenAutoRegistration`),
así que ninguna prueba lo carga: `jest-setup.ts` sustituye el adaptador por uno sin permiso, como ya hace con `dashboardRepository`.

**2. Un adaptador, `core/notifications/push-device.ts`, el único fichero que importa el módulo** (regla nueva de `npm run deps`: `notifications-native-only-here`, que falla con un
import en otro sitio; comprobado con uno de prueba). Da `getPushPermission()`, `requestPushPermission(nombreDelCanal)`, `getPushDevice(nombreDelCanal)` y `openNotificationSettings()`.
De la documentación de Expo y del código del módulo: en Android 13 o posterior el diálogo del permiso **no sale hasta que existe un canal**, y el token se pide **después** de
crearlo, así que `ensureChannel` va antes de las dos cosas; el token necesita el `projectId` de EAS (`extra.eas.projectId`, ya en `app.json`; sin él, error). El nombre del canal lo
traduce quien llama (regla 6: ningún texto literal en `core`). Cualquier fallo del módulo sale como `AppError('push_unavailable')` —código nuevo del catálogo, `transient`, con su texto en
`errors.json`— y solo conserva la CLASE del error (su mensaje puede llevar rutas o identificadores del dispositivo). El estado del permiso es `undetermined | granted | denied | blocked`
(`core/utils/push-permission.ts`, puro: concedido; sin preguntar; negado y se puede volver a preguntar —Android 13 deja dos veces—; negado sin posibilidad = solo desde los ajustes del móvil).
El canal es `default`, también el `defaultChannel` del plugin y lo que usará `send-push` (T8.7).

**3. El permiso se pide EN CONTEXTO, nunca al arrancar.** La tarjeta `NotificationsCard` está en los ajustes de las DOS zonas (`SettingsScreen`): sin permiso explica para qué sirve y
ofrece «Activar avisos»; si el sistema ya no deja preguntar, dice que se activan desde los ajustes del móvil y ofrece «Abrir ajustes del móvil»; con permiso, «Avisos activados»; si
el registro falló, el aviso y «Reintentar». Cada estado lleva su frase (nunca solo color) y el permiso se vuelve a leer al volver la app a primer plano (se pudo activar fuera). Aparte,
`useRegisterPushToken` (montado en `AppNavigator`, con la sesión) **solo registra si el permiso YA está concedido**: al entrar y cada vez que la app vuelve a primer plano; nunca lo pide.
Un fallo allí se registra (`logger`, sin el token) y no se enseña: la tarjeta es donde se ve y se reintenta.

**4. Registrar es una RPC, `register_push_token(p_expo_token, p_platform, p_device_label default null)` (migración 031).** Patrón de siempre (ADR 0012): `public` INVOKER de una
sentencia con `EXECUTE` solo para `authenticated` y la lógica DEFINER en `private` (con `search_path` vacío). Valida el token (la misma expresión que `push_tokens_expo_token_format`) y la
plataforma ANTES de tocar nada —un token mal formado con el mismo cuerpo que el de otra persona no le borra el dispositivo—; busca por el CUERPO del token (la expresión del índice único) con
`for update`; si ya es de quien llama, con el mismo texto y la misma plataforma, lo **reactiva** (`revoked_at` e `invalidated_at` a nulo; el trigger refresca `last_seen_at`) y devuelve la
misma fila; en cualquier otro caso (otra cuenta, el otro prefijo —`ExponentPushToken[x]` y `ExpoPushToken[x]` son el mismo para Expo—, otra plataforma) **borra esa fila y crea la de quien
llama**, porque el trigger de la 012 no deja cambiar el dueño, el token ni la plataforma de una fila. Errores: `forbidden` (42501) sin sesión, `validation` (22023) token o plataforma
inválidos; la etiqueta la valida la propia tabla (23514). La app no manda etiqueta del dispositivo (`device_label` queda nulo: dato de menos).

**5. Revocar al cerrar la sesión: `beforeSignOut`.** `useSignOutAction` admite `beforeSignOut`, que corre **antes** de `signOut` (después ya no hay sesión que autorice la escritura), es del
mejor esfuerzo (un fallo se registra y no impide cerrar) y se repite con el «Reintentar» del aviso. `useGuardedSignOut` (el cierre de los ajustes, con el aviso de registros sin enviar) lo pasa
en TODAS sus salidas con `revokeRegisteredPushToken`, que: no hace nada si no hay token ni registro en curso; si hay un registro en curso, **espera a que acabe** (si no, ese token se
registraría después de la revocación y se quedaría activo); revoca con un `UPDATE … set revoked_at` bajo RLS filtrado por `expo_token` (sin fila no es un error); y no espera más de **3 s** (si falla, conserva el token y el estado; solo con el servidor confirmando pasa a «revoked»)
(`REVOKE_TIMEOUT_MS`): cerrar la sesión no puede quedarse colgado por una red mala. Cancelar el aviso de registros sin enviar NO revoca nada (la sesión sigue abierta). El token vive solo en
memoria (`usePushRegistration`, por cuenta; las escrituras de otra cuenta se ignoran) y se vacía al irse la cuenta. `AccessAnchor` (la pantalla de fallo de acceso) no lo pasa: sin sesión
cargada no hay token registrado.

## Opciones descartadas

- **`upsert` directo sobre `push_tokens`.** No puede reasignar la fila de otra cuenta (RLS) y chocaría con el índice único por cuerpo con el otro prefijo: la RPC es lo que la 012 ya pedía.
- **Pedir el permiso al arrancar o al entrar.** Sin contexto la gente lo niega, y en Android 13 una segunda negativa lo bloquea para siempre. Se pide al pulsar «Activar avisos».
- **Una RPC para revocar.** El `GRANT update (revoked_at)` y la política `update_own` de la 012 ya lo permiten; una RPC más no añade nada.
- **Borrar la fila al cerrar la sesión.** También lo permitiría la 012, pero la semántica de la tabla es `revoked_at` (y `send-push` filtra por él): se conserva la fila y su `last_seen_at`.

## Seguridad y límites conocidos

- **Reasignar significa que quien conozca el token de un dispositivo ajeno puede quitárselo a su dueño registrándolo con su cuenta.** El token no se enseña a nadie (la RLS solo deja leer los
  propios y nada lo devuelve a un tercero) y un aviso solo lleva identificadores, nunca datos de salud (012): quien lo robara recibiría avisos ajenos sin poder leer nada con ellos. Se acepta.
  El tope de dispositivos por usuario y la limitación de ritmo llegan en T10.5.
- **Cerrar la sesión sin red deja el token activo** en el servidor (la revocación falla tras los 3 s); lo mismo si la sesión caduca o se cierra sin pasar por el botón de los ajustes
  (no hay quien autorice el `UPDATE`). Hasta que alguien registre ese móvil (otra cuenta, o la misma al volver a entrar), `send-push`
  (T8.7) enviaría los avisos de la cuenta anterior a un móvil que ya usa otra persona. Los avisos solo llevan identificadores, pero T8.7 debe tenerlo presente (p. ej. caducar por `last_seen_at`).
- **Si cerrar la sesión falla DESPUÉS de revocar con éxito**, el token queda revocado con la sesión abierta: la tarjeta lo enseña como «no se ha podido registrar» con «Reintentar». El anfitrión
  NO lo registra solo mientras el estado es «revoked» (así un cierre de sesión en marcha no deja el token activo si la app vuelve a primer plano antes de que `signOut` termine). Si la
  revocación FALLA (sin red, o más de 3 s), el almacén conserva el token y su estado «registered»: el dispositivo sigue registrado en el servidor y repetir el cierre vuelve a intentar revocarlo.
- **El registro tiene su propio tope de 30 s** (`REGISTER_TIMEOUT_MS`): una petición que no responde se rechaza como `network`, el registro queda en «failed» y «Reintentar» empieza otro en lugar de
  unirse al colgado. Sin red, cerrar la sesión sigue esperando los 3 s de la revocación antes de que `signOut` falle con su aviso: no se evita para no depender de un estado de red nuevo.
- **No hay token en un móvil hasta T8.6** (Firebase, `google-services.json`, build con ellos): `getExpoPushTokenAsync` rechaza y la tarjeta enseña el aviso con «Reintentar». Lo que SÍ se ha
  comprobado: el permiso y el canal contra el módulo simulado, la RPC contra el Supabase local por PostgREST con sesiones reales, y toda la lógica con Jest.
- **No se comprueba el permiso en el sistema real** (diálogo de Android 13, bloqueo tras dos negativas, ajustes del móvil): NO probado en móvil.

## Pruebas

- pgTAP `042_register_push_token`: 61 pruebas (permisos y tipos; alta; reactivar con la misma fila y limpiar `invalidated_at`; el otro prefijo y otra plataforma reemplazan la fila; otra cuenta la
  reclama y la anterior no conserva nada; reactivar uno no toca los demás; bordes del formato —9, 10, 100 y 101 caracteres, guion y guion bajo, algo delante o detrás—; validar antes de borrar;
  un fallo de la tabla no deja sin fila al dueño; con o sin rol; `anon` y un JWT sin `sub`). Mutación SQL: 41 mutantes sobre las dos funciones, 40 muertos y 1 equivalente
  (`delete-always`: sin fila previa `v_row.id` es nulo y el `DELETE` no toca nada).
- Contra PostgREST local con `supabase-js` y las semillas `pro-e`/`cli-e`: registrar, repetir (misma fila), revocar, reactivar, reclamar con otra cuenta, token mal formado y plataforma `web` (22023),
  `anon` (42501).
- Jest: 186 pruebas nuevas (175 en 10 ficheros nuevos —adaptador y permiso, dominio, repositorio, almacén, registro y revocación, anfitrión, ajustes y la tarjeta en las dos zonas— y 11 en las del cierre de sesión con su `beforeSignOut`). Mutación de TypeScript (161 mutantes: 158 muertos y 3 equivalentes —`revoke-no-race` cambia solo un tipo genérico, `header-role` quita un rol que el `Text` de variante `heading` ya pone y `settings-card-density` solo cambia el relleno visual—).
- `npm run check`: 299 suites y 6171 pruebas en verde, más lint, tipos, capas e i18n. NO se ha ejecutado nada en un móvil; la migración 031 se aplicó a staging el 2026-12-22.

## Lo que sigue

T8.6 (credenciales FCM v1 y build con push: necesita el proyecto de Firebase del usuario), T8.7 `send-push` (solo a tokens con `revoked_at` e `invalidated_at` nulos; recibos y
`DeviceNotRegistered`), T8.9 (preferencias y horas silenciosas), T8.11 (enlaces profundos desde la notificación) y T10.5 (tope de dispositivos).
