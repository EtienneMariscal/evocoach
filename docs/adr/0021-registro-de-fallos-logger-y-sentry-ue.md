# 0021 · Registro de fallos: un `logger` con lista de campos permitidos y Sentry en la UE

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: T2.10 (el criterio «un error de prueba aparece en Sentry sin datos personales» queda pendiente de
  comprobar con un proyecto de Sentry real y un cliente de desarrollo nuevo, ver Consecuencias)

## Contexto

La regla 4 de `CLAUDE.md` prohíbe datos de salud en logs, en eventos de analítica y en mensajes de error, y el plan pide un
`logger` con lista de campos permitidos, Sentry en la UE sin datos personales, sin repetición de sesión y con `sendDefaultPii:
false` (§3.6, §7.2, §12). Hasta T2.9 no había registro: los fallos se tragaban (`.catch(() => undefined)`) o llevaban un `TODO(T2.10)`.

Lo que condiciona el diseño:

- **El SDK de Sentry recoge mucho por defecto.** Manda SIEMPRE la URL y la query de la petición, migas de pan de consola, red,
  toques y navegación, y el nombre del dispositivo si se activa `sendDefaultPii`. En esta app una URL de PostgREST lleva
  filtros con identificadores y la ruta de restablecer contraseña lleva el correo (nota del ADR 0015).
- **El mensaje de un error cualquiera puede repetir lo que escribió la persona** (el ADR 0018 ya lo cerró para `AppError`:
  su `message` es el código y su `cause` solo guarda identificadores). Un `TypeError` de React o de una librería no pasa por ahí.
- **La región de datos de una organización de Sentry se fija al crearla** y no se puede cambiar (hay que crear otra organización).
- **El SDK es un módulo nativo**: cambia la huella nativa y exige un build nuevo del cliente de desarrollo (cuota de EAS, ADR 0013).

## Decisión

1. **`logger` (`src/core/logging`)**: `logger.debug|info(evento, campos?)` y `logger.warn|error(evento, error?, campos?)`. El
   evento es `dominio.accion` en minúsculas (`boot.fonts_failed`, `ui.error_boundary`); cualquier otra cosa se registra como
   `log.invalid_event`. Los campos son una **lista cerrada** (`LogFields`: `code`, `kind`, `source`, `name`, `reason`,
   `serverCode`, `status`, `attempt`, `count`, `durationMs`, `retryable`) con dos defensas: el tipo impide otra clave y, aunque un
   `as` lo esquive, `sanitizeFields` descarta en ejecución la clave desconocida y el valor sin la forma de un identificador (una
   frase, un correo, «72,5»). De un error, `describeError` saca solo lo que no es mensaje: código, tipo y `cause` de un
   `AppError`, o el nombre de la clase de cualquier otro.
2. **Destinos** (`LogSink`): consola (solo con `__DEV__`; es el único sitio con `console.*`, por una excepción de ESLint) y
   Sentry (solo si el build trae DSN). `debug` no sale del dispositivo; `info` y `warn` quedan como migas de pan; `error` crea el
   evento. Un destino que falla no rompe la app ni a los demás.
3. **Solo Sentry de la UE.** `EXPO_PUBLIC_SENTRY_DSN` es opcional y, si existe, tiene que ser de un host `…de.sentry.io`
   (`isEuSentryDsn`): el esquema de `getEnv()` lo rechaza nombrando la variable y sin repetir el valor, y `readSentryDsn()`
   (que `startMonitoring` usa, sin lanzar, para que un entorno de Supabase mal puesto no silencie a Sentry) devuelve `undefined`
   con uno que no vale. El plugin de Expo fija `url: https://de.sentry.io/`: sin ello subiría los sourcemaps a EE. UU.
4. **Configuración de privacidad de Sentry** (`initSentry`): `sendDefaultPii: false`; sin repetición de sesión, comentarios del
   usuario, capturas de pantalla, jerarquía de vistas, registros ni trazas de rendimiento; fuera las integraciones
   `HttpContext`, `Screenshot`, `ViewHierarchy`, `MobileReplay`, `Feedback`, `Spotlight` y `LogEnricher`; fuera las migas de pan
   nativas de red, sistema y componentes; no se llama a `setUser` ni se usa `Sentry.wrap` (instalaría las migas de toque).
   `release` y `dist` no se fijan: el SDK usa los del binario, que son los mismos con los que el build sube los sourcemaps.
5. **Limpieza con lista de permitidos** (`scrubEvent` en `beforeSend`, `scrubBreadcrumb` en `beforeBreadcrumb`): del evento se
   quitan `user`, `request` (URL y query), `extra`, `server_name` y `transaction` (el nombre de la ruta); de los contextos solo
   quedan `os`, `app`, `device` (sin su nombre), `runtime`, `culture`, `react_native_context`, `trace` y el `log` del propio
   `logger` (re-filtrado); de las etiquetas, las que tienen forma de identificador; de las migas, solo `app`, `app.lifecycle` y la
   red reducida a método, estado y ruta con todo segmento no-palabra cambiado por `:id`. **El mensaje de una excepción solo
   sale si es una sola «palabra» de identificador** (un código de `AppError`, un nombre de evento); cualquier otro es
   `[redacted]`. La traza se conserva: es lo que sirve para arreglarlo. Se pierde legibilidad a cambio de seguridad: «Cannot
   read property 'x' of undefined» sale como `[redacted]`, y la traza con sourcemaps dice dónde.
6. **Sourcemaps**: `metro.config.js` usa `getSentryExpoConfig` (Debug ID único por bundle y mapa) y `app.config.ts` añade el
   plugin `@sentry/react-native/expo` con la URL de la UE y `SENTRY_ORG`/`SENTRY_PROJECT` del entorno. La subida ocurre en el build
   nativo con `SENTRY_AUTH_TOKEN` (variable SECRETA de EAS, nunca en el repositorio) y se desactiva en `development`.
7. **Dónde vive**: `core/logging` es la única puerta. Solo `core/logging/sentry/` importa el SDK (regla `sentry-only-in-logging-adapter`
   de dependency-cruiser) y el resto del módulo no (`logging-core-pure`): así las features y las pruebas importan el `logger`
   sin cargar un módulo nativo. `startMonitoring()` (en `monitoring.ts`, aparte del `logger` por lo mismo) se llama una vez en el
   `_layout.tsx` raíz, antes del primer render.
8. **Primeros usos**: `ErrorBoundary` registra `ui.error_boundary` en un efecto; el arranque registra `boot.fonts_failed`,
   `boot.splash_hold_failed`, `boot.splash_release_failed` (avisos) y `boot.supabase_client_failed` (error). La ruta
   `/dev/monitoring` (solo con `__DEV__`) manda un `AppError`, un error con un texto que parece datos de una persona y un fallo
   de pantalla, para comprobar en Sentry que el texto sale como `[redacted]`.

## Alternativas descartadas

- **Lista de prohibidos** (quitar `email`, `weight`…): un campo nuevo del SDK o de un error ajeno se cuela sin que nadie lo vea.
  La lista de permitidos falla hacia «menos información», no hacia una fuga.
- **Redacción por expresiones regulares del mensaje** (quitar correos y cifras): un nombre, una nota o una frase no tienen
  forma reconocible. O es una palabra de identificador o se oculta.
- **`Sentry.wrap(RootLayout)` y la integración de navegación**: añaden migas de toque (con etiquetas) y nombres de ruta con
  parámetros. No hacen falta sin trazas.
- **Trazas de rendimiento ya (muestreo del 10 %, plan §12)**: el nombre de una transacción lleva la ruta y los tramos llevan URLs.
  Llegan en T10.2 con su propio `beforeSendTransaction`.
- **Asociar un identificador opaco de usuario (`setUser`)**: útil, pero es un dato personal pseudonimizado y exige base legal
  y política; se decide con el DPA de Sentry, no en esta tarea.
- **Registrar cada fallo de consulta (`QueryCache.onError`)**: se decide consulta a consulta en T2.11 (ADR 0018).
- **Pasar a Sentry un error sustituto sin el mensaje**: pierde la traza original y el agrupado; `beforeSend` ya limpia el mensaje.

## Consecuencias

- **Cuenta y proyecto (2026-12-20)**: la organización `evocoach` está en la región de datos **UE** (`de.sentry.io`, no se
  puede cambiar después) y tiene un solo proyecto, `evocoach-app` (plataforma React Native, equipo `evocoach`). Las tres
  variantes van al mismo proyecto y se separan por `environment` (`development`, `staging`, `production`). En los entornos
  `preview` y `production` de EAS ya están `EXPO_PUBLIC_SENTRY_DSN`, `SENTRY_ORG=evocoach` y `SENTRY_PROJECT=evocoach-app`
  (texto plano: no son secretos). El DSN real tiene la forma prevista (`https://<clave>@o<id>.ingest.de.sentry.io/<proyecto>`) y
  lo acepta `isEuSentryDsn`.
- **Pendiente de la persona**: (1) crear un token de organización de Sentry (permiso `org:ci`) y guardarlo en EAS como
  `SENTRY_AUTH_TOKEN` con visibilidad `secret` en `preview` y `production` (nunca en el repositorio ni en el chat); (2) después,
  quitar `SENTRY_DISABLE_AUTO_UPLOAD=true` de `preview`, que se puso porque no había token. `production` no tiene esa variable:
  el primer build `production` necesita antes el token o esa variable (sin token es probable que la subida de sourcemaps haga
  fallar el build; no comprobado). (3) Firmar o aceptar el DPA de Sentry y reflejarlo en `docs/legal` (lista de subencargados, T9.1).
- **Prueba de punta a punta pendiente** (decidido el 2026-12-20: con la próxima build que haga falta, sin gastar cuota solo para
  esto): el cliente de desarrollo instalado no trae el módulo nativo de Sentry, así que hace falta uno NUEVO (`es.evocoach.dev`,
  consume cuota de EAS, ADR 0013). Con él y un `.env.local` con el DSN: abrir `/dev/monitoring`, enviar el error de prueba y
  comprobar en Sentry que los textos salen como `[redacted]`, que no hay usuario, URL con query ni nombre de dispositivo, y que la
  traza sale con nombres (sourcemaps). Una build `preview` nueva ya manda fallos reales a `staging`, pero no tiene ruta para
  provocar uno a propósito.
- **Sin comprobar en un Android real ni en Sentry**: todo lo anterior. En Jest se prueban la lista de campos, la limpieza
  (con un evento lleno de datos de ejemplo), el destino y la configuración del SDK con el SDK simulado, y que `expo prebuild` aplica
  el plugin con la URL de la UE y que `expo export` genera los mapas con Debug ID.
- **Fallos nativos** (un cierre inesperado del propio Android): los captura el SDK nativo y el `beforeSend` de JavaScript no los
  filtra. Sin `sendDefaultPii` solo llevan modelo y sistema; hay que comprobarlo con uno real.
- El formato del DSN de la UE (`o<id>.ingest.de.sentry.io`) es el que da Sentry para su región de Fráncfort: confirmado con el
  DSN real de `evocoach-app` (2026-12-20).
- Una palabra suelta que sea un dato (un nombre de pila como mensaje de error) pasaría `safeText`: quien escribe una llamada
  al `logger` solo pasa códigos fijos y descriptores del código, y la revisión del PR lo comprueba.
- Las etiquetas del plan §12 «rol, variante, build»: la variante va como `environment` y el build lo da el `release`; el rol
  falta (hay que leerlo del perfil, T2.12). Resuelto en el ADR 0024: `AppNavigator` anota el rol de la zona en el contexto del
  registro y Sentry lo recibe como etiqueta `role`.
- Quien active trazas (T10.2) tiene que añadir `beforeSendTransaction` con la misma lista de permitidos.
