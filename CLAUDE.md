# evocoach — Guía para agentes

@AGENTS.md

## Qué es

App móvil (Expo SDK 58, React Native 0.88, TypeScript estricto, Expo Router) + Supabase (UE) para
profesionales de nutrición/entrenamiento (rol PROFESIONAL) y sus clientes (rol CLIENTE).
Maneja DATOS DE SALUD (RGPD art. 9). Android primero; iOS en el hito M12. Offline con outbox propia.

Documentos de referencia (léelos antes de tareas grandes):

- Plan completo: `docs/plan/evocoach-plan-v1.md` (tareas T0.x–T12.x, modelo de datos, RLS, riesgos).
- Decisiones de arquitectura: `docs/adr/` (índice en `docs/adr/README.md`).
- Estado actual: M0 (fundaciones) en curso. Los comandos marcados "(pendiente)" aún no existen.

## Comandos (Windows / PowerShell)

- `npm run check` → format:check + lint + typecheck + deps + i18n:check + test (OBLIGATORIO antes de abrir un PR)
- `npm run lint` · `npm run lint:fix` · `npm run format` · `npm run typecheck` · `npm run deps` (capas) ·
  `npm run i18n:check` (claves de textos faltantes, huérfanas o sin traducir)
- `npm test` · `npm run test:watch` · `npm run test:coverage`
- `npm start` · `npm run android` (dev client; ver "Entorno" más abajo)
- `npx expo install <paquete>` (NUNCA `npm i` para paquetes de Expo/RN) · `npx expo install --check` · `npx expo-doctor`
- Supabase (CLI v3 fijado en `package.json`; requiere Docker Desktop en marcha):
  `npx supabase start | stop | status | db reset | test db | migration new <nombre>`.
  Config en `supabase/config.jsonc` (no hay `config.toml`; ver ADR 0012). Los comandos sobre el proyecto alojado
  necesitan `--remote` y confirmación: no los lances sin permiso expreso.
  `npm run db:types` regenera `src/core/supabase/database.types.ts` desde la base local (con `supabase start` en marcha):
  tras cada migración, y commitéalo; el job `db-check` del CI falla si no está al día.
- E2E con Maestro (ADR 0025 y 0098): los ocho recorridos del plan (`e2e/*.yaml`: acceso, crear cuenta, invitar y canjear, dieta y rutina, registros del
  cliente, sin conexión, check-in, y copia y borrado de la cuenta) corren cada noche en GitHub (`.github/workflows/e2e.yml`: compila una app de pruebas SIN EAS
  y lanza cada flujo en su emulador, con su base recién sembrada) y en los PR que tocan `e2e/` o cómo se compila la app. A mano: `gh workflow run E2E --ref
  main` (o la rama). Si falla uno, su artefacto `e2e-<flujo>` lleva la captura y el árbol de la pantalla. **Un cambio de pantalla puede romperlos sin que el
  CI del PR lo vea**: si tocas una por la que pasan, lánzalos a mano en tu rama. `npm test` (`__tests__/e2e-flows.test.ts`) solo comprueba que sus textos y
  `testID` siguen existiendo. Al escribir uno: `scrollUntilVisible` con `centerElement: true` antes de tocar lo que pueda quedar fuera de la pantalla y
  `hideKeyboard` tras cada campo (`e2e/README.md`). `E2E_BUILD=1` (permite `http`, sin actualizaciones) solo vale para esa app: `app.config.ts` lo
  rechaza en EAS y en las demás variantes. En un móvil, opcional: `npm run e2e` y, por Wi-Fi, `npm run e2e:offline`.
- Revisión de accesibilidad (ADR 0099): el mismo workflow recorre TODAS las rutas con la letra normal y al 200 % en 320 dp (`e2e/a11y/`, entradas `a11y-*`) y falla
  con un control sin nombre o de menos de 48 dp, un texto que no se oye, dos nombres iguales, o un texto cortado o partido. Una ruta nueva se añade a
  `e2e/a11y/routes.ts` (lo exige `__tests__/a11y-audit.test.ts`), con sus datos en `world.sql` si hacen falta. Tras tocar
  una primitiva, lánzalo en tu rama y MIRA las capturas de `a11y-*-large`: Jest no mide, y hay fallos que solo se ven.
- Web (landing, `web/`, ADR 0019): `npm --prefix web ci` · `npm --prefix web run dev` (http://localhost:4321) ·
  `npm --prefix web run check` (formato + `astro check` + build, lo mismo que el CI `web-check`). No entra en `npm run check`.
- EAS: `npx eas-cli build -p android --profile development|preview`. Las variantes (`development`, `staging`,
  `production`) se definen en `app.config.ts` y se eligen con `APP_VARIANT`, que fija cada perfil de `eas.json`; sin
  ella se usa `development`. El applicationId es DEFINITIVO: `es.evocoach` (`.dev`, `.staging` en las otras variantes; ADR 0001),
  el de la app ya creada en Play Console. Es permanente: no lo cambies. Un build `production` necesita permiso expreso; las variables del
  entorno `production` de EAS apuntan a STAGING hasta que se monte producción (`docs/runbooks/montar-produccion.md`).
  `eas build` exige árbol limpio (`requireCommit`) y consume cuota de builds (15 Android + 15 iOS según el panel, ver
  ADR 0013): no lo lances sin permiso expreso.
  Proyecto EAS: `@tienn73/evocoach` (cuenta personal; `owner` y `extra.eas.projectId` están en `app.json`).
  Si vuelves a ejecutar `eas init`, revisa el diff de `app.json`: vuelca ahí valores generados por la config dinámica
  (`appVariant`, `router`) que no deben quedarse.
- Actualizaciones sin build (ADR 0088, guía `docs/runbooks/actualizaciones.md`): `npm run update:preview -- "Qué cambia"` (`--dry-run` solo comprueba). LLEGA A LOS MÓVILES DE LOS TESTERS: no la
  lances sin permiso expreso, y nunca `eas update` a mano (diría que es la variante de desarrollo). La `runtimeVersion` la calcula `app.config.ts` con los paquetes nativos del lockfile y `app.json`, y no puede depender
  del entorno: si el PC y EAS no coinciden, la build falla. Lo que se guarde en el dispositivo con una forma de datos lleva `readAppVersion()`, que cambia con cada actualización.
- Plugin propio `plugins/with-relaunch-intent.cjs` (ADR 0090): si Android cerró la app, un aviso o un enlace abre su pantalla. Quita la espera de `expo-updates` al arrancar y toca `MainActivity`; si la plantilla
  de Expo cambia, la build falla a propósito. El contenido de `plugins/` cuenta para la versión nativa. Para ver lo que genera: `npx expo prebuild -p android --no-install`, y después borra `android/` y deshaz `package.json`.

Nota: `expo install … -- --save-dev` deja a veces paquetes en `dependencies`; revisa `package.json` y muévelos a
`devDependencies` si son de desarrollo.

## Arquitectura (resumen; detalle en el plan §3 y en docs/adr)

- Por feature (`src/features/<x>/`): `domain` (TS puro) → `data` (repositorios) → `hooks` (TanStack Query) → `ui`.
  Las reglas de capas están en `.dependency-cruiser.cjs` y las aplica `npm run deps`.
  `src/app` solo contiene rutas finas que importan el `index.ts` de cada feature.
- Fuera de features: `src/core/` (infraestructura, sin negocio) y `src/ui/` (sistema de diseño con tokens).
- Estado de servidor: TanStack Query. Estado UI/sesión: Zustand mínimo. Formularios: react-hook-form + Zod.
  Zod en todos los bordes (formularios, repositorios, Edge Functions, outbox).
- Offline: el cliente solo escribe registros idempotentes (UUIDv7 + `client_updated_at`) a través de la outbox.
  Los planes los edita solo el profesional (online).
- Supabase: CRUD simple vía repositorios bajo RLS; RPC para operaciones atómicas; Edge Functions solo para
  secretos y servicios externos.
- Cliente de Supabase: `getSupabase()` de `@/core/supabase` (único y perezoso; solo lo piden los repositorios, nunca las
  pantallas). La sesión se guarda cifrada en `expo-secure-store`, partida en trozos (`secure-session-storage.ts`), y la
  renovación automática solo corre en primer plano (`registerAuthAutoRefresh`, se registra una vez en el arranque, T2.5).
- Sesión (`src/features/auth`): `SessionGate` (en `_layout.tsx`) inicia la sesión y mantiene la pantalla de carga hasta saber si
  la hay; `useSessionStatus()` (`loading` | `signed-out` | `signed-in` | `failed`) y `useSessionUser()` (`{ id, email }`) la
  leen. El estado inicial sale del almacenamiento cifrado SIN red, no de `getSession` (ADR 0014); el almacén no guarda tokens.
- Acceso (`src/features/auth`, ADR 0015): alta y recuperación de contraseña por CÓDIGO numérico enviado por correo, sin enlaces ni
  PKCE (plantillas en `supabase/templates/`). La longitud del código la fija el SERVIDOR (6 en local, 8 por defecto en Supabase
  alojado; ADR 0046): la app acepta 6 a 10 dígitos (`OTP_MIN_LENGTH`/`OTP_MAX_LENGTH`) y no promete una cifra en los textos. Las pantallas viven en `src/app/(auth)/`; la guarda de la raíz (`AppNavigator`) aparta
  de ellas a quien tiene sesión, salvo mientras elige la contraseña nueva (`useIsRecoveringPassword`). Los fallos de `supabase-js`
  se traducen con `mapSupabaseError` (ADR 0018) a códigos `errors:<código>`: nunca se enseña el mensaje del servidor. En local los códigos
  se leen en Mailpit (`http://127.0.0.1:54324`).
- Alta (`src/features/onboarding`, ADR 0016): rol → datos → [código del cliente] → consentimientos, con UN solo envío al final
  (`useCompleteOnboarding`: registra los consentimientos y, el último, `complete_onboarding`, que fija el rol una vez). El borrador
  vive solo en memoria (`useOnboardingDraft`; lo vacía `useDiscardDraftWhenFinished` al cerrar sesión o completar el alta). Las
  pantallas viven en `src/app/(onboarding)/`. Los textos legales y sus versiones (`CONSENT_VERSIONS`, una por finalidad) son PROVISIONALES hasta T9.1. No se pide permiso para medir el uso, porque la app no lo mide
  (ADR 0112): `analytics` sigue en el enum de la base solo por las versiones ya repartidas; no lo vuelvas a añadir a `CONSENT_PURPOSES` sin algo que lo use.
- Invitaciones (`src/features/invitations`, T3.1): el profesional crea (`create_invitation`), comparte y revoca (`revoke_invitation`, con
  `Alert` de confirmación) sus códigos en `/professional/invitations`, una pantalla de pila con cabecera nativa a la que se entra desde la
  pestaña Clientes. La lista sale de `invitations` bajo RLS; una `pending` con `expires_at` pasado sigue `pending` en la base, así que el
  estado que se enseña lo calcula `invitationState(invitation, now)` (dominio), no la columna. El código se enseña `7K3M-9Q2X` (el
  servidor y `normalizeInvitationCode` ignoran el guion) y se deletrea para el lector de pantalla. Compartir es `Share.share` con solo el
  código y la caducidad (sin datos del cliente) y, si la compilación tiene dominio de enlaces, el enlace; no hay portapapeles porque
  exigiría un módulo nativo. Los códigos `too_many_invitations` e `invalid_invitation_state` son del catálogo de errores.
- Clientes (`src/features/clients`, T3.4): la pestaña Clientes del profesional lista los vínculos ACTIVOS (`client_links` con el nombre del
  perfil, `profiles!client_links_client_fkey(full_name)`, bajo RLS: solo sus vínculos y los perfiles de clientes activos) en una `FlashList`
  v2 (JS puro; en Jest exige `@shopify/flash-list/jestSetup` y que `transformIgnorePatterns` la transforme, su `dist` es ESM) dentro de
  `Screen scroll={false} padded={false}` (un `ScrollView` alrededor la desvirtualizaría). El orden y la búsqueda son de dominio
  (`sortClients`, `filterClients`: sin tildes ni mayúsculas, todas las palabras en cualquier orden; sin nombre al final). Tope de
  `CLIENT_LIST_LIMIT = 500` filas, sin paginar (llega con el panel, T8.2). Los «estados» (al día, inactivo) esperan a la adherencia
  (T5.11, T8.1, T8.3): hasta entonces todos son clientes vinculados. Las pruebas que montan la zona del profesional mockean
  `clientsRepository` (la pestaña lo llama al abrirse).
- Enlaces de invitación (T3.2, ADR 0026): la ruta pública `src/app/invite/[code].tsx` (fuera de toda guarda de `AppNavigator`) guarda el
  código en `usePendingInvitation` (SOLO memoria: es una credencial; cerrar sesión no lo borra, completar el alta sí) y vuelve al ancla;
  la elección del rol enseña un aviso y el campo del código del cliente sale ya escrito, sin comprobarse solo (no gasta intentos y el rol
  lo elige la persona). Los App Links de Android se activan con la variable de EAS `INVITE_LINK_HOST` (`app.config.ts` añade el
  `intentFilter` con `autoVerify` y `extra.inviteLinkHost`; el mensaje de compartir añade el enlace solo con ella). Su validador está
  COPIADO en `app.config.ts` y en `src/core/config/invite-link-host.ts` (el cargador de Expo no importa `.ts`; una prueba los iguala).
  Faltan, y son de fuera del código, el dominio (T0.1), `assetlinks.json`, la página `/invite/*` de la web y el _Install Referrer_
  (ADR 0026, «Qué falta»). Hasta entonces se prueba con el esquema (`adb shell am start -W -a android.intent.action.VIEW -d
  "evocoach-development://invite/7K3M9Q2X"`).
- Profesional del cliente (`src/features/links`, T3.3, ADR 0027): el cliente NO lee `profiles` de su profesional, así que su nombre llega por la RPC
  `my_professional()` (`{link_id, started_at, professional}` del vínculo activo, o `null`; no cuenta en el limitador). «Hoy» enseña la
  tarjeta «Tu profesional» (`MyProfessionalCard`) o «Aún no tienes profesional» con el botón al canje. El canje fuera del alta
  (`/client/invitation-code`) reutiliza `InvitationCodeStep` de `onboarding` (comprueba el código y enseña quién invita) y llama a
  `redeem_invitation`; `links` importa de `onboarding`, nunca al revés. El repositorio lanza `AppError` con el código del resultado
  (`{ok:false}` llega en el cuerpo para que el intento cuente). Un cliente con el alta hecha CONSERVA el código de un enlace mientras no
  tenga profesional (solo un profesional, o un cliente ya vinculado, lo descarta). En pruebas con `renderApp` hay timers falsos: el
  `reset()` de una mutación se avisa en un `setTimeout(0)` y se avanza con `jest.advanceTimersByTimeAsync(0)`.
- Desvincular (`src/features/links`, T3.5, ADR 0028): las DOS partes terminan el vínculo con la RPC `end_link` (migración 007, ya cubierta por
  pgTAP: el profesional pierde el acceso al instante y los planes activos del par se archivan; no hace falta migración). Un solo flujo,
  `useEndLinkFlow(alsoRefresh?)` (exportado por el índice de `links`): confirmación nativa (`Alert`, botón `destructive`) con un texto
  distinto por lado, `endLink` en el repositorio (valida `status: 'ended'`; otra forma de respuesta es `unknown`) y, si falla, aviso con
  el texto de su código y «Reintentar» (repite sin volver a preguntar). Se vuelve a leer SIEMPRE, también si falla (`onSettled`, y la
  promesa se devuelve: el botón sigue ocupado hasta que lo leído está al día). Lo que el llamador necesita al día va en `alsoRefresh`
  y no en `mutate(…, { onSuccess })`, que no corre si la pantalla se desmonta antes. Al confirmar el servidor, la caché de «Tu
  profesional» pasa a `null` sin esperar a la relectura (si esta fallara, la tarjeta no avisa). Solo un envío a la vez: `pendingLinkId` desactiva
  el resto de botones. El cliente lo hace desde «Tu profesional» («Dejar a mi profesional»); el profesional, desde el
  final del «Resumen» de la ficha (ADR 0106). `clients` importa `links` por su índice (nunca al revés). Las pruebas que
  montan la zona del profesional mockean también `linksRepository`.
- Navegación (`src/features/navigation`, ADR 0017): `AppNavigator` (en `_layout.tsx`) abre UNA zona cada vez con `Stack.Protected`:
  `(auth)`, `(onboarding)`, `professional/` o `client/` (directorios distintos, nunca rutas compartidas entre roles); `resolveAccess`
  (dominio puro) decide cuál a partir de la sesión, la recuperación de contraseña y el estado del alta. `/` es el ANCLA
  (`AccessAnchor`): carga, fallo con reintento y redirección a la zona (con `GoTo`, un `useEffect` + `useRouter().replace`, NO con
  `<Redirect>`: con expo-router 58.1 el ancla se pinta antes de estar «enfocada» y `<Redirect>`, que navega al recibir el foco, no
  navegaba; ADR 0017, «Actualización (expo-router 58.1)»). Una dirección que no existe cae en `src/app/+not-found.tsx`
  (`NotFoundScreen`: texto propio y «Ir al inicio» al ancla, sin escribir la dirección, que puede llevar un código de invitación).
  Una pantalla nueva de un rol va dentro de su directorio y
  su pestaña vacía se sustituye cambiando la importación de su ruta; la guarda es de experiencia, la seguridad es la RLS. Las
  pruebas usan `renderApp(url)` (`src/testing/render-app.tsx`): el `src/app` real con el `_layout` raíz sustituido.
- Ajustes (`src/features/settings`, ADR 0024): una sola pantalla para las dos zonas (`density` `pro`/`client`): tema (3 opciones con
  `RadioOption`), idioma (solo informativo: la app está solo en español) y cuenta (correo + «Cerrar sesión»). El TEMA se guarda en el
  dispositivo, no en la cuenta (sobrevive al cierre de sesión): `core/storage/device-preferences` (`expo-secure-store`, claves cerradas
  con prefijo `evocoach.pref.`), leído una vez al arrancar por `_layout.tsx` (`useStoredThemePreference`; no monta el árbol hasta
  tenerlo, con un tope de 3 s tras el cual vale `system`) y escrito en cada cambio (`saveThemePreference`). Una preferencia nueva del dispositivo = una clave más de
  `DevicePreferenceKey`. Cerrar sesión: `useSignOutAction` (en `features/auth`, no en navigation). La caché de TanStack Query se
  vacía cuando la cuenta se va (`useClearQueriesOnAccountChange`, llamado por `AppNavigator` antes de `useAppAccess`): cubre cierre,
  caducidad y A → B, no solo el botón; la caché en disco (T6.7: la borra `usePersistedQueryCache` al irse la cuenta) y la base de la
  outbox (T6.2) van por su lado (T6.10: `useGuardedSignOut` la borra al cerrar sesión descartando, y el barrido de arranque quita lo huérfano).
  Quien guarde datos por cuenta fuera de la memoria debe vaciarlos también al irse la cuenta.
- Enlaces legales (`src/features/legal`, T9.8 y T9.1; NO probado en móvil): `LegalLink page="terms" | "privacy" | "support"` abre la web en el navegador. Está en entrar (ayuda), crear la cuenta (política), debajo de las casillas del alta que aceptan un texto (términos y política) y en los
  ajustes de las dos zonas (`LegalCard`). Las direcciones son fijas en `core/config/legal-pages.ts` y tienen que coincidir con las rutas de la web: **las páginas se publican antes que la versión de la app que las enlaza**.
- Volver a pedir lo aceptado (T9.1, ADR 0114; NO probado en móvil): si sube el PRIMER número de una versión de `CONSENT_VERSIONS`, quien aceptó una anterior solo ve la zona `renewal` (`/renewal`, `RenewConsentsScreen` de `privacy`) hasta contestar;
  el segundo número no pregunta a nadie. Las de `terms` y `privacy_policy` son las de `web/src/legal/` (`__tests__/legal-versions.test.ts`); si cambias el texto de un permiso en `onboarding.json` de forma que cambie lo que se acepta, sube la suya. Lo aceptado
  llega con el perfil (`OnboardingState.consents`, de `current_consents`); `undefined` es «no se sabe» y no pregunta. Sin red o si falla el envío se puede posponer hasta el siguiente arranque (`useRenewalStore`, solo memoria). Una cuenta creada a mano
  (semilla, E2E) necesita sus filas de `terms` y `privacy_policy` en `consents`, o la app se las pedirá.
- Denunciar (`src/features/reports`, T9.1, ADR 0113, migración 050; NO probado en móvil): cada uno denuncia a la otra persona de su vínculo, con motivo y texto, en `/client/report` (desde la tarjeta «Tu profesional») y
  `/professional/client/[id]/report` (desde la ficha o, con `?photoId`, desde la foto abierta: entonces basta el motivo). `report_content` saca a quién del vínculo: el profesional manda `p_client_id`; el cliente, nada. Las denuncias
  están en `private.content_reports` y ningún rol de la API las lee: se atienden a mano (`private.open_reports()`, `private.resolve_report()`, guía `docs/runbooks/denuncias.md`). Mientras quede una abierta, `run_heartbeat_job` da «mal»
  a Sentry. Lo que escriba una persona y vea la otra en una pantalla nueva tiene que poder denunciarse desde una de esas entradas.
- Errores (`src/core/errors`, ADR 0018): UN catálogo de códigos (`ERROR_CATALOG`: tipo `kind` + `retryable`) con su texto en
  `errors.json` (una prueba exige que coincidan). Los repositorios traducen con `mapSupabaseError(error)` (Auth, PostgREST,
  Storage, Edge Functions, `fetch`) y devuelven `.code` en su resultado (`AuthResult`, `OnboardingOutcome`) o lanzan el
  `AppError` (consultas); la UI enseña el texto de `errors:<código>`, NUNCA el mensaje del servidor, que `AppError` no conserva (su
  `cause` solo guarda clase, códigos y estado). Un código nuevo = una entrada en el catálogo + su texto. `core/errors` es TS puro
  (lo usa `domain/`). Reintentos de consultas: `shouldRetry`/`retryDelay` (solo red y 5xx, ya en el `QueryClient`). Cada zona
  de `src/app` exporta `ErrorBoundary` de `@/features/feedback`; los avisos de errores recuperables son `useToast().showError(error,
  { onRetry })` (un solo aviso, solo texto de un código; `ToastHost` está en la raíz).
- Registro (`src/core/logging`, ADR 0021): `logger.debug|info(evento, campos?)` y `logger.warn|error(evento, error?, campos?)` de
  `@/core/logging`, NUNCA `console.*`. El evento es `dominio.accion` en minúsculas; los campos son una lista cerrada (`LogFields`:
  `code`, `kind`, `source`, `name`, `reason`, `serverCode`, `status`, `attempt`, `count`, `durationMs`, `retryable`) y de cada uno solo
  pasa un valor con forma de identificador: un campo nuevo se añade en `fields.ts` y `redact.ts` con su motivo. Nada de lo que
  escribió la persona ni de salud en una llamada al `logger` (ni en el mensaje de un error que se lance a propósito). Sentry (solo UE,
  `EXPO_PUBLIC_SENTRY_DSN` opcional, `startMonitoring()` en el `_layout` raíz) lo recibe todo por `scrubEvent`/`scrubBreadcrumb` con
  lista de permitidos; solo `core/logging/sentry/` importa el SDK. Comprobación manual: ruta `/dev/monitoring` del cliente de desarrollo.
  Proyecto: `evocoach/evocoach-app` (región UE); DSN, `SENTRY_ORG` y `SENTRY_PROJECT` ya están en los entornos `preview` y
  `production` de EAS; falta el `SENTRY_AUTH_TOKEN` secreto, que pone la persona (ADR 0021, «Pendiente de la persona»).
  El ROL va como etiqueta `role` de Sentry (ADR 0024): `setLogContext({ role })` (puro, en `core/logging`) lo fija `AppNavigator`
  según la zona; nunca se asocia la persona (`setUser`) ni se añaden más claves de contexto sin pasar por el ADR.
- Consultas (`src/core/query`, ADR 0023): las claves de cada feature salen de `userQueryKeys('<feature>')` y son
  `[feature, cuenta, recurso, ...parámetros]` (nada de arrays a mano en las pantallas). El `QueryClient` es `offlineFirst` (primer
  intento siempre; el reintento espera a la red, que lee `startOnlineManager()` de `expo-network`, una vez en el `_layout` raíz) y
  sus escrituras `always` (fallan enseguida sin red, no se quedan colgadas). Una consulta sin datos con `isWaitingForNetwork(query)`
  se enseña como error `network` con «Reintentar», NUNCA como «cargando»: se reanuda sola al volver la red. Un fallo definitivo se
  registra solo (`logQueryError`: código y tipo; `network` solo en consola); de un refresco fallido con datos a la vista avisa la pantalla.
- Carga, vacío y error (T10.3, ADR 0095): una pantalla que lee algo usa SIEMPRE las piezas de `@/features/feedback`: `QueryStatus` mientras no hay
  datos (o `ReadStatus` si no es una consulta), `useRefreshErrorToast(query)` para el refresco que falla con datos (`oncePerStreak` si se repite sola)
  y `usePullToRefresh(query)` para el gesto de refrescar. ESLint prohíbe `ActivityIndicator` en `src/features` y `src/app`, y un
  `refetch()` a secas: con la lectura en pausa no hace nada; «Reintentar» es `useRetryRead()` de `@/core/query`. Una ruta nueva de `src/app` tiene que entrar en
  la tabla de `src/__tests__/screen-states.test.tsx` (o en su lista de las que no leen nada, con el motivo): si no, falla. Cola del dispositivo que no
  se puede abrir: `useQueueReading` da `failed` y `retry` (lo enseñan `SyncBadge` y «Pendiente de sincronizar»).
- Outbox (`src/core/offline`, T6.1, ADR 0002): `core/offline/domain` es la máquina de estados de las escrituras del cliente, TS puro (la
  regla `offline-domain-pure` de `npm run deps`: solo importa `core/errors`; el reloj y el azar entran por parámetro). Una fila es
  `pending` | `sending` | `failed` y, si llega, se BORRA (no hay «hecha»). `transition(fila, hecho, { now, random })` es pura y un hecho que
  no vale en ese estado da `invalid`. `classifyFailure(AppError)` decide: red/5xx/límite → reintento con `backoffDelayMs` (2 s·2^n, tope 5 min,
  con «jitter»); `23505`/409 sin código/`already_submitted` → éxito (se borra); sesión caducada (`auth`, o `42501` con un 401) → se reenvía ya
  SIN gastar intento y nunca pasa a `failed`; permisos, `23503`, dato inválido y `42501` → `failed` a la vista 30 días; desconocido → 3
  intentos y `failed`. El orden es POR `entityKey`: `selectNext` solo saca la primera fila de cada clave (una definitiva bloquea a las
  posteriores de su clave y no a las demás) y nunca con otra `sending` (single-flight). `lastError` guarda solo un código del catálogo.
  Los ayudantes de prueba (`entry`, `failureOf`, `NOW`) están en `src/testing/outbox-fixtures.ts`, no en `__tests__/` (Jest correría ese
  fichero como una prueba). `jest.config.js` exige ≥ 90 % de cobertura en `src/core/offline/` con `npm run test:coverage`.
  Persistencia (T6.2, ADR 0002 y 0009): una base SQLite CIFRADA (SQLCipher) por usuario, `evocoach-<userId>.db`, con la clave de 256 bits
  en `expo-secure-store` (`evocoach.dbkey.<userId>`). `openOutbox(userId)` de `@/core/offline/native` (el ÚNICO fichero de `core/offline` que
  importa `expo-sqlite`, `expo-secure-store` y `expo-crypto`: regla `offline-native-only-here`; NO sale del índice para que Jest no cargue
  módulos nativos) da `{ repository, recreated }` y abre una sola vez por usuario; `closeOutbox` cierra y conserva la base, `deleteOutbox`
  borra base y clave (cerrar sesión descartando lo pendiente: `discardLocalQueue`, T6.10). La apertura (`encrypted-database.ts`) FALLA CERRADO: sin
  `PRAGMA cipher_version` no se escribe nada; una clave que falta o no abre el fichero borra la base y la recrea (`recreated: true`: se perdió
  lo no sincronizado y la interfaz debe avisar); migrar con una base de versión más nueva lanza sin borrar. El esquema va por versiones en
  `PRAGMA user_version` (`DATABASE_MIGRATIONS`: un paso nuevo = un elemento más; la caché de T6.7 tiene el suyo aparte, ver su viñeta). `OutboxRepository`
  (`createOutboxRepository(db, userId)`) serializa TODAS sus operaciones y todo cambio de estado pasa por `apply(id, hecho, ctx)`, que lee,
  deja decidir a `transition` y escribe en UNA transacción; ningún otro camino cambia un estado. Nada de `withExclusiveTransactionAsync`:
  abre otra conexión sin la clave. Las pruebas usan SQL real con `node:sqlite` (`src/testing/node-sqlite.ts`) y el SQLCipher simulado de
  `src/testing/fake-expo-sqlite.ts`.
  Motor (T6.3, ADR 0002): `createSyncEngine({ repository, send, refreshSession })` (`sync-engine.ts`) es el ÚNICO que envía: debe haber UN
  motor por cuenta (al empezar cada tanda devuelve a la cola lo que quedó `sending`, y eso solo es seguro con un único procesador). `run()`
  es single-flight (una petición a mitad de tanda no se pierde: se mira otra vez al acabar), `wake()` es red recuperada o «Sincronizar
  ahora» (quita la espera global y adelanta las filas con `wakeAll`) y `resume()` es tras volver a iniciar sesión; `stop()` interrumpe el
  envío en curso (la fila vuelve a la cola SIN gastar intento) y espera. `send(fila, { signal })` lo escribe T6.6, reparte por `entity`/`op`
  y lanza si falla (el motor traduce con `mapSupabaseError`); `SEND_TIMEOUT_MS` (30 s) aborta la señal y cuenta como fallo de red.
  Reglas: un fallo de red o `rate_limited` (`isGlobalFailure`) CORTA la tanda y espera con una espera global creciente (2 s, 4 s… tope 5 min);
  un 5xx o un rechazo son de la fila y no frenan a las demás. Un 401 renueva la sesión (`refreshSession`: `renewed` | `expired` |
  `offline`) y reenvía ya; `expired`, o un segundo 401 tras renovar sin que nada saliera bien, PAUSA la cola (`phase: 'paused'`, las filas se
  conservan) hasta `resume()`; `offline` no pausa, espera. `getState()`/`subscribe()` dan la fase (`idle` | `syncing` | `held` |
  `paused`) para la insignia de T6.9.
  Disparadores (T6.4, ADR 0002): `startSyncTriggers(engine, sources)` (`sync-triggers.ts`) despierta al motor al arrancar (`wake`), cuando vuelve
  la red (`wake`, sin freno; perder la red no hace nada: el primer envío que falle lo detecta), al volver a primer plano (`wake`, como mucho cada
  10 s: sin el freno, saltar entre apps reenviaría cada vez una fila en espera), tras encolar (`afterEnqueue()` = `run`) y a mano
  (`syncNow()` = `wake`). No hay sincronización en segundo plano. Ningún aviso lanza ni deja una promesa suelta, y una fuente que no se puede
  escuchar se registra y las demás siguen. `startSyncSession({ userId, openOutbox, closeOutbox, send, refreshSession, sources })`
  (`sync-session.ts`) une outbox + motor + disparadores de UNA cuenta y garantiza UN motor por cuenta (arrancar la misma otra vez da la
  sesión que ya corre; si se está cerrando, espera al cierre y abre una nueva). `session.enqueue(entrada)` es el ÚNICO camino para escribir en
  la cola desde la app (guarda con el reloj de la sesión y manda enviar); `session.repository` es solo para leer y para la pantalla de
  pendientes (T6.9). `stop()` deja de escuchar, para el motor y cierra la outbox (conserva la base). Lo que monta la app es
  `startRuntimeSyncSession(userId, { send, refreshSession })` de `@/core/offline/runtime` (fuera del índice: carga `expo-network`, `AppState` y
  `native.ts`); la red sale de `expo-network` como en las consultas (solo `isConnected === false` es «sin red»). La monta `SyncHost` (T6.6a, ver
  abajo); el cierre de sesión con pendientes es `useGuardedSignOut` (T6.10, ver abajo).
  RPC de sincronización (T6.5, ADR 0002, migración 022): lo que llamará el `send` de T6.6. `upsert_meal_completion`, `upsert_workout_log`,
  `upsert_set_logs` (lote de 1 a 200), `upsert_measurement` y `submit_checkin` son idempotentes y de ÚLTIMO ESCRITOR GANA (`client_updated_at`
  más nuevo; con la misma hora o más antigua no cambian nada y devuelven la fila que ganó) y por CLAVE NATURAL: otro dispositivo con otro `id`
  para la misma comida y día, tipo y día o serie termina en UNA fila que conserva el primer id (el `id` solo es la clave de la cola). Mandan el
  estado COMPLETO de la fila (no un parche) y el plan sale de la comida o del día. `delete_meal_completion` y `delete_set_log` quitan por clave
  natural, son idempotentes y LWW, sin lápida (una marca anterior que otro dispositivo sincroniza después reaparece: fallo aceptado). Errores
  del catálogo y sin DETAIL (`private.rethrow_sync_error`): `forbidden`, `plan_archived`, `validation`, `conflict`, `already_submitted`,
  `not_linked`; en la cola `already_submitted` es ÉXITO, los demás son permanentes (`failed`) y un `40xxx` es `server` (reintentable). Cada
  RPC de escritura pide primero un bloqueo de transacción por cliente (`private.sync_actor`): sus llamadas no se bloquean entre sí.
  `get_client_snapshot(from, to)` (JSON, ventana de 63 días como mucho) trae en UNA llamada los planes activos, las marcas y entrenos de la
  ventana (más los 5 últimos terminados por día de la rutina), 30 días de medidas y el check-in pendiente (solo con vínculo activo): lo consume el prefetch de T6.8.
  Lotes y respuestas, 256 KB como mucho; sin cuota de llamadas por cliente (se acepta para la beta, ADR 0097).
  Sus contratos Zod están en `shared/contracts/sync.ts` (un esquema por RPC, con las claves de los argumentos sin `p_`, y
  `clientSnapshotSchema`; su prueba valida una instantánea real guardada en `__tests__/fixtures/`).
  Escribir por la cola (T6.6a comidas, T6.6b peso y medidas y T6.6c entrenos y series, ADR 0002): `SyncWrite` (`core/offline/sync-writes.ts`) es el ÚNICO registro de
  escrituras (`entity` + `op` + `payload` del contrato; `toNewEntry` y `parseSyncWrite` pasan por el mismo esquema; la clave de orden es la clave
  natural, `meal_completion:<comida>:<día>`). `createRpcSender(RpcClient)` (`rpc-sender.ts`) es el `send` del motor: un método por RPC con los
  argumentos generados y la `AbortSignal` del motor. Un repositorio escribe con `enqueueSyncWrite(userId, write)` (`sync-writer.ts`, sesión
  ACTIVA a nivel de módulo, como `getSupabase()`): sin sesión o con la de otra cuenta lanza `local_storage` (código del catálogo, reintentable);
  si la sesión aún se abre, ESPERA (hasta 5 s) y, si la apertura falló, la REINTENTA (el «abridor» que registra `SyncHost`).
  `SyncHost` (`features/sync`, en el `_layout` de `client/`) abre la sesión con `startAppSyncSession(userId)` y la retira al irse la cuenta.
  El hook que escribe por la cola NO invalida al guardar (releer traería el servidor sin la escritura y pisaría la casilla): `SyncHost` invalida
  las consultas de la cuenta (`queryKey[1] === userId`) cuando el motor sale de `syncing` y la cola no tiene `pending` ni `sending`. Comidas: el
  repositorio ya no escribe en la base (`markDone`/`unmark({clientId, mealId, localDate, clientUpdatedAt})` encolan; desmarcar es por clave
  natural, sin id) y actualizan al instante las marcas de periodo que incluyen el día (`mealMarksCovering`, vista semanal y adherencia). En Jest,
  `src/testing/jest-setup.ts` simula `@/core/offline/runtime`. Entrenos (T6.6c): entidades `workout` (`upsert` por `upsert_workout_log`, con el estado
  completo; `delete` = descartar, un `DELETE` directo de `workout_logs` en curso, NO una RPC) y `workout_set` (`upsert_set_logs` en un lote de una;
  `delete` por clave natural), las dos con UNA clave de orden por entreno (`workout:<id>`). Los hooks de entreno actualizan la caché al guardar
  (sin releer) y `useWorkoutSession`/`useOpenSession` devuelven lo de la caché mientras `hasPendingSyncWrites` (`readUnlessPending`). Límites (siguen tras T6.10): las lecturas no mezclan lo pendiente (el prefetch de T6.8 no siembra mientras haya algo sin enviar) y un rechazo
  permanente se avisa en la insignia y la pantalla de pendientes (T6.9).
- Caché de consultas persistida (`src/core/query/query-cache-persistence.ts` + `features/sync`, T6.7, ADR 0002): UN volcado JSON `{ key, data,
  updatedAt }` de las consultas con datos de la cuenta (`queryKey[1] === userId`), tope 2 MB, como mucho una escritura por segundo y al pasar a
  segundo plano, en un SEGUNDO fichero cifrado por usuario (`evocoach-cache.<id>.db`, `DatabaseKind` `cache`, `openQueryCacheStore`/
  `deleteQueryCacheStore` en `native.ts`; desechable: una clave perdida empieza otra sin avisar y la cola no se toca). `PersistedQueryCache`
  (montada en `_layout.tsx` entre `SessionGate` y `AppNavigator`, para los DOS roles) restaura ANTES de pintar si la app arranca con cuenta
  (tope 3 s) y marca lo restaurado como invalidado (se vuelve a pedir al abrirlo aunque `staleTime` sea infinito); al irse la cuenta borra el
  fichero y NO vuelca en memoria lo que se leía. El `gcTime` por defecto del cliente es `QUERY_CACHE_MAX_AGE_MS` (14 días). Reglas: lo que
  devuelve una consulta debe sobrevivir a `JSON.stringify` (nada de `Date`/`Map`), y **si cambias la forma de lo que devuelve un repositorio o
  de una clave de consulta sin subir la versión de la app, sube `QUERY_CACHE_VERSION`** (el buster descarta lo viejo). Nunca se registra su
  contenido (solo cuántas). Pruebas: `renderApp(url, { persistedCache: true })` con `openQueryCacheStore` simulado sobre `node:sqlite`
  (`today-offline.test.tsx`: «Hoy» sin red). NO probado en un móvil.
- Prefetch del snapshot (`features/sync`, T6.8, ADR 0002): `SyncHost` monta `useSnapshotPrefetch` (montaje, primer plano y red de vuelta; una
  petición a la vez; ≥ 60 s entre intentos, salvo tras un fallo por falta de red). `prefetchSnapshot` pide `get_client_snapshot` de hoy ± 7 días
  del dispositivo (`snapshotWindow`, `addDays` de `core/utils/local-date`) y: (1) relee SOLO el plan cuyo `id`/`version` cambió respecto a lo
  apuntado en la consulta `['sync', cuenta, 'snapshot']` (`SnapshotMeta`, persistida con T6.7) con `prefetchTodayPlan`/`prefetchActiveRoutine`
  (`today`/`workouts`: sus repositorios traen la ficha del catálogo que el snapshot no lleva; un plan que desaparece queda `null`; uno sin
  cambio de versión se lee igual si la caché no tiene su dato); (2) siembra las
  marcas de comidas de cada día de la ventana y la «última vez» de cada día de la rutina (`seedMealCompletions`, `seedRecentWorkouts`), SOLO
  si `mayHavePendingSyncWrites` (`core/offline`: ante la duda dice que sí) no ve nada sin enviar ANTES de pedir ni DESPUÉS de recibir, y sin pisar una consulta leída después de
  empezar la petición; (3) apunta lo leído si los dos planes se leyeron bien. No siembra entrenos en curso.
  Al final, con la cola vacía, lee el historial de «Progreso» (peso, medidas, entrenos) que la caché no tenga (`prefetchIfMissing`). En Jest
  `jest-setup.ts` sustituye `snapshotRepository` por uno que responde «sin red». NO probado en un móvil.
- UI de la sincronización (`features/sync`, T6.9, ADR 0002): `SyncBadge` va en la cabecera de TODAS las pestañas del cliente (la ruta
  `src/app/client/(tabs)/_layout.tsx` se la pasa a `ClientTabs` en `headerRight`: `navigation` no importa `sync`) y abre
  `/client/pending-sync` (`PendingSyncScreen`: estado, «Última sincronización», «Sincronizar ahora» y las filas de la cola). Un solo estado
  (`syncStatus(fase, cuentas)`, dominio: `synced | syncing | pending | waiting | paused | failed`, con signo y texto, nunca solo color); lo leen
  `useSyncStatus` (insignia) y `useQueueEntries` (pantalla) con el hook genérico `useQueueValue`, que sigue la sesión activa
  (`getActiveSyncSession(userId)` y `subscribeActiveSyncSession` de `core/offline`; `useSyncExternalStore`, no `useEffect` + `setState`) y se
  vuelve a leer con `OutboxRepository.subscribe` y `engine.subscribe` (nada de sondeo). Solo las filas `failed` se reintentan
  (`SyncSession.retry`) o descartan (`SyncSession.discard`, con `Alert` y luego `invalidateWhenDrained`, la misma comprobación que
  `reconcileWhenDrained`): las demás salen solas. La pantalla enseña tipo de registro y día (`describeEntry`), NUNCA el contenido de una fila.
  «Última sincronización» = `SnapshotMeta.fetchedAt` (`useLastSynced`, solo lee: `queryFn: skipToken`). Un fallo de una acción se avisa con el
  texto de su código (`local_storage`, `network`). Pruebas de la app real con sesión de sincronización real: `startTestSyncSession`
  (`src/testing/test-sync-session.ts`: outbox en SQL en memoria, envío y disparadores simulados) + `setActiveSyncSession`. Límites:
  la sesión caducada se reanuda sola al volver a iniciar sesión (T6.10, ver abajo). NO probado en un móvil.
- Sesión offline (T6.10, ADR 0002, sin migración ni módulos nativos): la cola NO se pierde al caducar la sesión (el motor se pausa, la base
  sigue en el dispositivo) y se REANUDA sola: `createRuntimeTriggerSources` añade `subscribeSessionRenewed` (`onAuthStateChange`, solo
  `SIGNED_IN`/`TOKEN_REFRESHED` con sesión; nunca se espera una llamada a Supabase dentro del callback, corre en el cerrojo de auth) y
  `startSyncTriggers({ userId })` llama a `engine.resume()` si es SU cuenta; «Sincronizar ahora» también es `resume()`. Cerrar sesión desde
  Ajustes es `useGuardedSignOut` (`features/sync`, no `features/auth`: evita el ciclo): `planSignOut` (dominio) cuenta todas las filas
  (por enviar + enviándose + rechazadas); sin ninguna cierra sin preguntar, con alguna pregunta (`Alert`: Cancelar · «Enviar y cerrar sesión»
  o, con la sesión caducada, «Cerrar sesión y conservar» · «Descartar y cerrar sesión»; tocar fuera es cancelar). La cola local se BORRA
  (`discardLocalQueue`, de `runtime`) solo DESPUÉS de cerrar la sesión (`useSignOutAction.run({ afterSignOut })`) y solo si no había nada o
  se descartó; «conservar» la deja cifrada y sale al volver a entrar con esa cuenta. Cerrar sesión sigue necesitando red. Las pantallas
  `AccessAnchor` y `RoleScreen` usan `useSignOutAction` sin guarda (no importan `sync`). Ficheros huérfanos: `native.ts` apunta cada fichero
  cifrado en un índice en SecureStore (`evocoach.dbindex`, máx. 40, `local-data.ts`) ANTES de abrirlo y `useSweepOrphanedLocalData` (en
  `PersistedQueryCache`) llama UNA vez al arrancar a `sweepOrphanedLocalData(() => cuentaActual)`: borra las cachés de cuentas sin sesión y las
  colas solo si están vacías; nunca toca lo abierto ni la cuenta actual (se pregunta antes de CADA fichero). `useSyncSession` reintenta la
  apertura al volver a primer plano, avisa de un fallo (`local_storage`, «Reintentar» avisa siempre) y de una base nueva por clave perdida
  (`local_data_reset`, sin reintento). Pruebas del cierre con una sesión real: `src/__tests__/sign-out-pending.test.tsx`. NO probado en un móvil.
- Pruebas de caos de la sincronización (T6.11, ADR 0002): `src/core/offline/__tests__/sync-chaos.test.ts` y su banco `src/testing/chaos-sync.ts`
  (`createChaosWorld(semilla)`, con `jest.useFakeTimers()`): la outbox, el motor y el emisor REALES contra un servidor de mentira que repite la
  migración 022 (LWW por clave natural, borrado con `<=` sin lápida) y al que se le estropea el tiempo (`WEATHER`: sin red, peticiones y
  respuestas perdidas, 5xx, 401, envíos colgados, `plan_archived` fijo para `POISONED_MEAL`/`POISONED_WORKOUT`). `world.restart()` MATA la app a
  lo bruto (`sending` queda en el disco) y la abre sobre la misma base. Una escritura nueva de un tipo de entidad = una variante en el generador
  de `createWriteGenerator` y su RPC en `createChaosServer`; si falla una semilla, se repite con su número. No esperes con `await` una tanda del
  motor que pueda colgarse (con temporizadores falsos no vuelve): usa `world.flush()` y `world.advance(ms)`.
- Macros de dieta (`src/features/plans/domain/nutrition.ts`, T4.1): `itemMacros(alimento, gramos)`, `sumMacros`, `mealTotals` y
  `dayTotals` hacen la MISMA cuenta que el trigger `snapshot_diet_item` (centésimas enteras, empate hacia arriba, cantidad redondeada
  a `numeric(7, 2)`); no sumes ni multipliques macros con decimales a mano. `itemMacros` da `null` con una cantidad que la base
  rechazaría (`isValidQuantityG`: 0,01–5000 g) y la fibra es opcional (`null` no es 0; el total avisa con `fiberIncomplete`).
- Biblioteca (`src/features/library`, ADR 0029): los alimentos del profesional se buscan SOLO con la RPC `search_foods` (DEFINER en
  `private`, sin tildes ni mayúsculas, por palabras, tope 50/100): una consulta directa a `foods` bajo RLS no usa el índice trigram.
  La pantalla (`FoodsScreen`, pestaña Biblioteca) usa `useFoodSearch` con retraso de 250 ms (`useDebouncedValue`, `core/hooks`) y
  `normalizeFoodQuery`; sin paginación (avisa «hay más» al llenar el tope). Los valores se pintan con `formatDecimal`
  (`core/utils/format-number`, solo para mostrar). `Food` usa los nombres de macros de `plans/domain/nutrition`.
  Alta y edición de alimento propio (T4.3, ADR 0030): sin migración, consultas directas bajo RLS; los números se leen con
  `parseDecimal` (`core/utils`: coma o punto, redondeo como `numeric(_, 2)`) y el esquema de `domain/food-form.ts` repite las
  restricciones de `foods` con códigos de error (suma de macros en centésimas, fibra vacía = `null`).
  Catálogo (T4.4, ADR 0031): `npm run catalog:import -- --input <volcado OFF.jsonl[.gz]> --out <carpeta>` genera SQL idempotente
  (`scripts/import-catalog/`); NO toca ninguna base ni descarga nada: se revisa y se ejecuta con permiso (staging: expreso). Solo
  Open Food Facts (ODbL; la pantalla cita la fuente). BEDCA no se importa sin autorización de AESAN (`docs/legal/data-sources.md`).
  Ejercicios (T4.5, ADR 0032): semilla propia de 62 (migración 016, sin licencia de terceros ni instrucciones ni vídeo) y RPC
  `search_exercises` (DEFINER como `search_foods`, busca en nombre + grupo, sin índice: recorre el catálogo). Alta y edición de uno
  PROPIO por consultas directas bajo RLS, sin `source`; el vídeo exige `https` (esquema de `domain/exercise-form.ts` = restricción
  de la base). Los del catálogo no se editan. La pestaña Biblioteca es `LibraryScreen` (selector Alimentos | Ejercicios).
- Ficha del cliente (`src/features/clients`, T4.6, ADR 0033): ruta `professional/client/[id]` con el id de la CUENTA del cliente
  (`client_id`, no el del vínculo); `clientsRepository.get` lee bajo RLS y da `null` si no hay vínculo activo. Cuatro pestañas
  (Resumen, Planes, Progreso, Check-ins; `domain/client-tabs.ts`) en un `SegmentedControl`, no como rutas: cada tarea sustituye su panel
  (`ClientPanel`). «Resumen» (ADR 0108) = `ClientStatusCard` (`dashboard`: la fila del cliente en el Panel, misma consulta y caché), `ClientWeekCards` (`week`), `ClientTrackingSummary`
  (`tracking`), `ClientLastCheckinCard` (`checkins`) y `CurrentPlansCard` (`plans`): `clients` los importa y ninguno importa `clients`. Cada una lee y falla sola, y sin datos no se pinta. Enseña datos de salud,
  así que abrir la ficha anota también `view_measurements` y `view_checkin`. Sin racha. `ClientPlanFooter` es el botón fijo (`<Screen footer>` + `ScreenFooter`): `clientPlanActions` decide qué ofrece. El estado de un plan se escribe con `usePlanStatus` (una plantilla es un borrador en la base, pero se enseña «Plantilla»). `ListItem` admite `action`: un control HERMANO del botón de la fila (nunca un botón dentro de otro botón).
- Planes (`src/features/plans`, T4.7, ADR 0034): `plansRepository.list(clientId | null)` (null = plantillas) y `create(owner, clientId |
  null, { kind, name })` bajo RLS, SIN migración: el plan nace siempre en borrador (la API no puede escribir `status`, `version` ni
  `published_at`; publicar/archivar serán RPC). `PlansPanel({ clientId })` sirve a la pestaña «Planes» de la ficha y a la sección
  «Plantillas» de la Biblioteca (tercer botón de `LibrarySection`). Alta en la ruta `professional/plan/new` (`clientId` opcional;
  sin él, plantilla). Claves `['plans', cuenta, 'list', clientId | 'templates']`; crear invalida toda la familia. Las filas aún no
  se pulsan (constructor: T4.8). Compartidos de paso: `StackHeader` (`@/ui/primitives`: cabecera de pantallas fuera de las
  pestañas, usa esto en vez de copiar `Stack.Screen`) y `execute` (`@/core/supabase/execute`: traduce errores de una consulta).
- Constructor de dieta (T4.8, ADR 0035): ruta `professional/plan/[id]` (las filas de `PlansPanel` la abren); `structureRepository.read`
  trae plan + días + comidas en UNA consulta embebida (ordena `sortDays`), `addDay`/`addMeal` añaden AL FINAL leyendo la mayor
  `position` justo antes. Sin migración. Claves `['plans', cuenta, 'detail', planId]`. Dietas y rutinas editables (rutina: T4.12;
  archivado: solo lectura). OJO: el tipo generado de `diet_meals` exige `plan_id` aunque lo ponga el trigger (hay un
  `@ts-expect-error` en el repositorio). Editar/borrar/reordenar días y comidas: T4.11 (ver la viñeta de T4.11 más abajo).
- Alimentos de una comida (T4.9, ADR 0036): `read` trae también `diet_meal_items`; `addItem` manda SOLO `meal_id, position, food_id,
  quantity_g` (el trigger `snapshot_diet_item` copia nombre y macros: la app no los escribe) y `updateItemQuantity`/`removeItem`
  cambian o quitan. Los totales (`mealTotals`/`dayTotals`) suman esa copia; la vista previa del campo de cantidad usa `itemMacros`
  (misma cuenta que el trigger). Cantidad: coma o punto, 0,01–5000 g (`item-form.ts`). CICLO a evitar: `library` importa de `plans`
  (pestaña «Plantillas»), así que `plans` NO importa de `library`: el selector (`FoodPicker`) lo une la ruta
  `professional/plan/[id]/add-food.tsx` (`AddFoodScreen picker={FoodPicker}`); lo mismo con el de ejercicios (T4.12, ver su viñeta).
  `FoodSearchList` (library) es la lista con buscador que comparten la Biblioteca y el selector.
- Objetivos de la dieta (T4.10, ADR 0037): son DIARIOS (`plans.kcal_target`, `protein_target_g`, `carbs_target_g`, `fat_target_g`, cada
  uno opcional) y valen para cada día. `read` los trae en `PlanStructure.targets` (`PlanSummary` no cambia) y
  `updateTargets` escribe las cuatro a la vez (`null` = sin objetivo; sin migración). `targetDeviations` (dominio, centésimas enteras)
  compara el total de un día con ±5 % del objetivo y `TargetNotice` lo enseña con flecha de texto + tono, nunca solo color. Es un AVISO:
  no bloquea nada. En los campos del formulario usa `targetToText`, NO `formatDecimal` («10.000» se releería como 10).
- Estructura de la dieta (T4.11, ADR 0038): migración 017 con RPC `reorder_plan_days`, `reorder_diet_meals`, `duplicate_plan_day` y
  `duplicate_diet_meal` (INVOKER en `public`, lógica DEFINER en `private`, errores `forbidden`/`not_linked`/`plan_archived`/`conflict`/
  `not_found`). Reordenar manda la lista COMPLETA de ids (otra lista = `conflict`: la pantalla vuelve a leer); duplicar copia justo
  después con los macros del original (`app.copying_plan`); `plan_days` tiene `unique (plan_id, position)` aplazada, por eso un
  intercambio solo funciona dentro de UNA transacción. Borrar y renombrar son escrituras simples bajo RLS (`deleteDay`, `updateMeal`…;
  sin filas = `not_found`); borrar pide `Alert.alert` con lo que se lleva. UI: botón «Opciones» por día y comida (`OptionsToggle`,
  `DayActions`/`MealActions` en `StructureActions.tsx`; `EditDayForm`/`EditMealForm` reutilizan `DayNameField`/`MealFields` con
  `testID` prefijado). `moveId` (dominio) mueve una posición; «Día N» cuenta por el lugar en la lista, no por `position`.
- Días de la semana (ADR 0089): se eligen en `EditDayForm` (dieta y rutina) y se guardan en `plan_days.weekdays` con `updateDay` (`null` si no hay ninguno: la base no admite lista vacía).
  `daySchedule` (dominio) dice cuándo toca un día y avisa si al cliente no le saldrá; repite la regla de `scheduledDayOn` (adherencia) y una prueba las compara. `WEEKDAYS` está en
  `core/utils/local-date`.
- Rutina (T4.12, ADR 0039): sin migración. `PlanDay` lleva `meals` Y `exercises` (un día solo tiene lo de su tipo; la otra lista sale
  vacía) y `read` pide los dos embebidos en UNA consulta. `addExercise` manda SOLO `plan_day_id, position, exercise_id, sets, reps_min,
  reps_max, rest_seconds, target_rpe, notes` (el trigger `snapshot_routine_exercise` copia el nombre; `@ts-expect-error` por el tipo
  generado, como en `addMeal`); `updateExercise` cambia series, repeticiones, descanso, RPE y nota (no el ejercicio: para otro se
  quita y se añade). Formulario en `routine-form.ts`: series/repeticiones/descanso ENTEROS (`3,5` es error), RPE con coma o punto,
  `reps_min ≤ reps_max` (`repsOrder`), máximo vacío = igual al mínimo, nota en caracteres. `DayHeader` (nombre + «Opciones») lo comparten
  dieta y rutina; borrar un día dice cuántas comidas O ejercicios se lleva. El selector es `ExercisePicker` (library, sobre
  `ExerciseSearchList`) y lo une la ruta `professional/plan/[id]/add-exercise.tsx` (`AddExerciseScreen picker={ExercisePicker}`).
- Orden y copia de ejercicios (T4.13, ADR 0040, migración 018): RPC `reorder_routine_exercises(day, ids)` (lista COMPLETA, `conflict` si ya
  no es la del día) y `duplicate_routine_exercise(id)` (copia justo después; el nombre lo vuelve a copiar el trigger del catálogo).
  Repositorio `reorderExercises`/`duplicateExercise`, hooks `useReorderExercises`/`useDuplicateExercise` y `ExerciseOrderActions` tras
  el botón «Opciones» de cada `ExerciseRow` (reutiliza `moveId`, `OptionsToggle` y los textos de `plans:builder.actions.*`).
- Concurrencia de las ediciones (T4.14, ADR 0041, migración 019): `plan_days`, `diet_meals`, `diet_meal_items` y `routine_exercises` llevan
  `updated_at` (el trigger `private.set_content_updated_at` solo la mueve si cambia el CONTENIDO, no `position`; el cliente no la escribe).
  Las cinco ediciones en su sitio (`updateItemQuantity`, `updateExercise`, `updateTargets`, `updateDay`, `updateMeal`) reciben la marca
  tal como se leyó (`updatedAt: string`, nunca `Date`: perdería microsegundos) y escriben con `.eq('id', …).eq('updated_at', marca)
  .select('id')`; sin filas tocadas, `whyNoRows` da `conflict` (la fila sigue ahí) o `not_found`. `isStaleEdit` (dominio) reconoce el
  `conflict` y la pantalla cierra el formulario, sin «Reintentar». La mutación no termina hasta releer el plan (así no se reedita con
  la marca vieja). Una edición nueva de una fila lleva SU marca (`day.updatedAt`, `meal.updatedAt`…; la del plan para los objetivos).
- Plantillas (T4.15, ADR 0042, migración 020): `save_as_template(plan, nombre)` copia un plan propio (de un cliente con vínculo activo, o una
  plantilla) como plantilla NUEVA (sin cliente, borrador, sin fechas ni origen, con objetivos) con `copy_plan_tree`. Repositorio
  `plansRepository.saveAsTemplate`, hook `useSaveAsTemplate` (invalida solo la lista de plantillas) y `SaveAsTemplate` (botón + nombre
  propuesto) en `PlanScreen` solo si el plan tiene cliente; al terminar abre la plantilla. La visibilidad solo-del-dueño es la RLS de
  `plans` de siempre. Asignar una plantilla a un cliente es T4.16 (siguiente punto).
- Asignar plantilla (T4.16, ADR 0043, sin migración: `assign_template` es de la 006): botón «Asignar a un cliente» en `PlanScreen` si el plan es una
  plantilla (si tiene cliente, «Guardar como plantilla») → `/professional/plan/<id>/assign` (`AssignTemplateScreen`: elegir cliente y fecha de inicio
  opcional `dd/mm/aaaa`, con «Hoy»; `parseStartDate`, rango 2000–2100 como `plans_dates_range`). El selector es `ClientPicker` de `features/clients`,
  que une la ruta (`plans` no importa de `clients`: ciclo) y entrega `{ clientId, name }`. Copia como BORRADOR del cliente y abre el plan nuevo con
  `router.replace`; invalida solo la lista de planes de ESE cliente (`useAssignTemplate`). Publicarlo es T4.17 (siguiente punto).
- Publicar y archivar (T4.17, ADR 0044, migración 021): `publish_plan` (de la 006) ahora ENCOLA `plan_published` para el cliente en la misma transacción
  (`payload` = `{plan_id}`, `dedupe_key` = `plan_published:<plan>:<versión>`: un aviso por versión publicada, el reintento de la misma no duplica) y
  `archive_plan(plan)` archiva el plan ACTIVO de un cliente (la API no escribe `status`; `forbidden` e `invalid_plan_state`, código nuevo del catálogo).
  `planLifecycle` (dominio) dice qué se puede hacer: borrador → «Publicar»; activo → «Publicar los cambios» y «Archivar»; plantillas y archivados, nada.
  `PublishPlan` en `PlanScreen` pide confirmación (`Alert`) y envía con `mutateAsync` (el aviso de fallo sale aunque se salga de la pantalla);
  `usePublishPlan`/`useArchivePlan` invalidan todo lo de planes de la cuenta. El envío de la notificación es T8.7 y la pantalla del cliente, T5.1.
- Fotos de progreso I (`src/features/photos` + `src/core/media`, T7.1, ADR 0058, sin migración; **módulos nativos nuevos** `expo-image-picker`,
  `expo-image-manipulator` y `expo-file-system`: pide un cliente de desarrollo nuevo): `core/media/photo-device.ts` es el ÚNICO fichero que los
  importa (cámara, selector del sistema, recodificado, borrado, ajustes). Lo de dentro lo decide el dominio (`photo-rules.ts`: lado mayor 1600 px,
  600 000 bytes, calidades 0,8→0,4) y `photoCapture.prepare` (datos) prueba las calidades sobre UNA imagen cargada y se queda con la primera que
  cabe. La salida es un JPEG derecho y SIN metadatos (leído del código nativo: Glide aplica la orientación y `Bitmap.compress` no escribe EXIF; el
  selector se usa con `quality: 1` porque con menos COPIA el EXIF). La cámara se pide al pulsarla (`denied` se puede repetir, `blocked` solo desde
  los ajustes: «Abrir ajustes») y la galería no pide permisos. Se borra siempre la original, los intentos que no caben, la foto sustituida o
  descartada y la que quede al salir de la pantalla (también si llega tarde); `deletePhotoFile` solo toca la caché de la app. La foto vive en
  `usePhotoCapture` (la pantalla), no en un almacén. `app.json`: plugin con `microphonePermission: false`; NO se bloquean los permisos de
  almacenamiento (`WRITE_EXTERNAL_STORAGE` hace falta en Android ≤ 9; una prueba lo fija). UI: sección «Fotos» de Progreso y ruta
  `/client/photos/new`. NO probado en móvil.
- Fotos de progreso II (T7.2, ADR 0059, sin migración ni dependencias nuevas): `uploadToStorage` (`core/supabase/storage-upload.ts`, NO en el índice
  de `core/supabase`: carga `expo-file-system`) sube el archivo con `File.upload` (binario, desde disco, con `onProgress` y `AbortSignal`) a la API
  REST de Storage con la sesión y la clave pública, sin `upsert`; un no 2xx NO lanza en `expo-file-system`, así que se traduce aquí (con un 400
  manda el `statusCode` del cuerpo; «ya existe» = `already_exists`, que cuenta como éxito). `UploadCancelledError` vive aparte
  (`upload-cancelled-error.ts`). `photosRepository.save` hace DOS pasos (archivo y fila de `progress_photos`) idempotentes con el MISMO `photoId`
  (UUIDv7 que fija `usePhotoUpload` por fichero y no cambia al reintentar; otra foto, otro id): archivo ya subido o fila con `23505` cuentan
  como hechos, y si la fila falla por algo que repetir no arregla se retira el archivo. Permiso de las fotos (`current_consents` +
  `record_consent`, `source: 'app'`, `CONSENT_VERSIONS` exportado por `onboarding`; texto PROVISIONAL hasta T9.1, retirada = T9.2): se pide al guardar
  la primera, y hasta saber si hay permiso no se enseña el formulario (postura —sin ninguna por defecto— y día). Salir de la pantalla cancela
  la subida; el fichero local se borra al guardar. `core/utils/day-field.ts` (validación del día) es compartido con peso y medidas. NO probado
  contra un Storage real ni en móvil. La galería y el borrado son T7.4; el visor del profesional, T7.5.
- Fotos de progreso III (T7.3, ADR 0060, migración 023, sin dependencias nuevas): el profesional NO tiene política sobre `storage.objects`; el archivo
  solo le llega por la Edge Function `photo-access` (`supabase/functions/photo-access/`, contrato en `shared/contracts/photo-access.ts`: POST
  `{ photoId }` → `{ url, expiresInSeconds: 60 }`, errores con códigos del catálogo). Quién ve qué se decide en SQL, no en la función:
  `public.request_photo_access(photo)` (envoltura INVOKER sobre `private.request_photo_access`, DEFINER) limita a 120 por 10 minutos y usuario, deja ver
  la foto propia o la de un cliente de `my_photo_client_ids()` (el MISMO ayudante que la política de `progress_photos`: vínculo activo y
  consentimiento vigente; lo cruza una prueba pgTAP en 18 combinaciones), registra `view_photo` en `access_logs` si quien pide no es el dueño y
  devuelve `storage_path`; denegado = `forbidden`, sin distinguir inexistente, ajena o sin consentimiento. NADIE recibe permisos nuevos sobre
  `access_logs` (ni `service_role`). La función solo firma esa ruta (60 s, clave secreta, `verify_jwt` activo en `config.jsonc`) tras comprobar
  que tiene la forma `{uuid}/{uuid}.jpg`; la ruta no la manda nadie. La LÓGICA (`handler.ts`, `errors.ts`) no usa Deno y la prueba Jest
  (`__tests__/`, en `npm test`); `index.ts` solo la conecta con `supabase-js` y queda fuera de `tsc` y ESLint (lo cubre `deno check` + `deno lint` en el job `edge-check` del CI). Verificada contra el Supabase LOCAL
  (29 pasos de extremo a extremo) y desplegada en staging (probada desde el móvil el 2026-12-18). El visor del profesional es T7.5.
- Fotos de progreso IV (T7.4, ADR 0061, sin migración ni dependencias nuevas): el cliente lee, firma y borra SUS fotos con su sesión bajo la RLS de siempre
  (008 y 013), SIN pasar por `photo-access` (solo la usa el profesional, T7.5). `photosRepository.list` (propias, `local_date desc, id desc`, tope
  `PHOTO_LIST_LIMIT = 200` sin paginar, filas validadas con Zod), `signedUrl` (600 s) y `remove` (PRIMERO el archivo, DESPUÉS la fila, las dos idempotentes; la
  ruta sale de los ids, no de lo leído). `usePhotoUrl` = una consulta por foto (`photoUrlKey`) con `staleTime` = lo que sirve la URL (540 s, `isUrlUsable`
  mirado a la hora de MONTAR) y `gcTime` = su vigencia; la imagen es `PhotoImage` (`expo-image`, `cachePolicy="memory"`: nada de disco). **`meta: { persist:
  false }`** deja una consulta fuera del volcado cifrado de la caché (`isPersistable`, `core/query/query-cache-persistence`): la llevan la lista de fotos y
  cada URL; una pantalla nueva con una credencial o un dato que no deba quedarse en el disco la usa. Galería en «Progreso → Fotos» (`FlashList` de dos columnas,
  filtro por postura, aviso al llegar al tope), foto abierta `client/photos/[id]` (borrar con `Alert` destructivo + «Reintentar» que no vuelve a preguntar,
  `useDeletePhotoFlow`; la foto sale de la lista al confirmar el servidor y esta se relee siempre) y comparador `client/photos/compare?photoId=` (misma postura,
  «Antes» a la izquierda y «Después» a la derecha, `orderForComparison`; pareja propuesta = la más antigua, `defaultCompanion`). Las miniaturas son el archivo
  entero (≤ 600 KB, sin transformaciones de Storage). NO probado contra un Storage real ni en móvil.
- Archivos sin fila (T9.5, ADR 0085, migración 038; función `purge-orphans` desplegada en staging, guía `docs/runbooks/purge-orphans.md`): un job diario borra de Storage los archivos sin fila en la
  tabla de su bucket (`progress_photos`, `data_exports`) subidos hace más de 24 horas. Un bucket nuevo se añade a mano a `private.orphan_storage_objects` (lo recuerda la prueba 050). Una
  función que llame un job usa `supabase/functions/_shared/platform.ts`.
- Exportar los datos (T9.6, ADR 0091, migración 040; función `export-my-data` desplegada en staging, guía `docs/runbooks/export-my-data.md`): `DataExportCard` (`features/privacy`) en Privacidad y en la
  cuenta en pausa. La función prepara UN `.zip` por llamada (primero los datos, luego las fotos de 25 MiB en 25 MiB) y `useDataExport` la llama hasta que `expiresAt` tiene fecha. Qué sale lo decide
  `private.export_my_data` con la sesión de la persona, filas enteras por nombre de tabla: **una tabla nueva de `public` se añade ahí** (la prueba 052 falla si no) y se le pone nombre en `TABLES`
  (`supabase/functions/export-my-data/files.ts`). Nada de un cliente sale en la de su profesional. La copia vale 24 h y sus archivos caducados los borra `purge-orphans`. Una función que llame una
  persona usa `supabase/functions/_shared/session.ts`.
- Retención (T9.9, ADR 0093, migraciones 042 y 043, solo servidor): el job diario `retention` llama a `private.purge_expired_data(p_now)`: accesos a los 12 meses, avisos a los 90 días (y los que llevan el
  `client_id` de alguien sin cuenta), filas de `data_exports` a los 7, check-ins `pending` a los 28, registro de Auth a los 90 (y el de quien ya no tiene cuenta) e historial de `pg_cron` a los 7. **Una tabla nueva que crezca sola se añade ahí, con su plazo.** Los
  datos de salud no caducan: se borran con la cuenta.
- Métricas y salud de los jobs (T10.6, ADR 0100, migración 048, solo servidor; guía `docs/runbooks/metricas.md`): `private.beta_goals()`, `private.weekly_metrics(semanas)` y `private.job_health()`, a mano en el
  editor SQL y solo con recuentos. Un nulo es «aún no se puede saber». **Un job nuevo escribe su latido en `private.job_runs` con el nombre del job y guiones bajos** (lo exige la 058). Una tabla nueva donde
  registre algo el cliente se añade a `records`, en `weekly_metrics`. Una prueba con fechas fija `p_now` en el PASADO: la base recorta a «ahora» las horas que manda el cliente.
- Aviso de jobs parados (T10.6, ADR 0101, migración 049; activo en staging, guía §5 de `docs/runbooks/metricas.md`): el job `heartbeat` manda cada hora a Sentry
  «bien» o «mal» según `job_health()`. Un job nuevo queda vigilado sin hacer nada. No ve si falla una Edge Function.
- Emergencias (T10.10): `docs/runbooks/rotar-claves.md`, `restaurar-copia.md` e `incidente.md`. Una clave o un secreto nuevo se añade a la tabla de `rotar-claves.md`. Una migración que inserte filas choca con la copia al
  restaurar: se vacía antes (§3 de `restaurar-copia.md`). Para cerrar la API de golpe, una función `db_pre_request` lanza `PT503` con el mensaje `server`, que la app toma por un fallo pasajero (lo fija `failure.test.ts`).
- Nada tras el borrado (T9.11, ADR 0094): `055_account_leaves_nothing` compara la base ENTERA antes y después de dos cuentas con datos en todas las tablas. **Una tabla nueva con datos de alguien se siembra en
  `supabase/tests/database/support/pair_data.psql`** (la usan 052 y 055; si falta, fallan). `npm run test:account` hace el recorrido con Auth, Storage y las funciones de verdad (exige `npx supabase start`;
  solo local; en el CI, el job `account-check`).
- Accesos (`src/features/access`, T9.7, ADR 0092, migración 041): **una pantalla nueva del profesional que enseñe datos de un cliente llama a `useLogClientAccess({ action, clientId })`** (`null`
  mientras no haya nada que ver). Lo hacen la ficha (y su resumen), «Progreso» y el check-in; las fotos las anota `photo-access` y el Panel no se anota. El servidor (`log_client_access`) exige vínculo activo y
  descarta lo repetido en la misma hora; un fallo nunca se enseña al profesional. El cliente lo lee en Privacidad → `/client/access-log` (`my_access_logs`, 100, con el nombre). NO es una prueba de
  todos los accesos: no prometerlo en ningún texto. Unas pocas filas en un recuadro: `RowList` (`@/ui/primitives`).
- Fotos de progreso V (T7.5, ADR 0062, sin migración, dependencias ni módulos nativos): el visor del profesional. Entrada: `ClientPhotosCard` (en `features/clients`, solo
  navega: no lee nada) en la pestaña «Progreso»; pantallas de pila `professional/client/[id]/photos` (la LISTA, de días y posturas, SIN imágenes: `useClientPhotos`
  = `photosRepository.list(clientId)` bajo RLS, así que sin permiso del cliente llega vacía y se dice sin distinguirla de «sin fotos») y
  `professional/client/[id]/photos/[photoId]` (la foto abierta). El archivo SOLO se pide al abrir una foto, a la Edge Function `photo-access` (`photoAccessRepository`,
  `functions.invoke` con SOLO el id, respuesta validada con `@contracts/photo-access`): **cada petición que llega es una fila en `access_logs`**, así que
  `usePhotoAccessUrl` pide una vez por apertura (`staleTime: 0`, solo usa una URL leída tras montar, `retry: false`, `refetchOnReconnect: false`; «Reintentar» = otro
  acceso) y el visor solo la monta si la foto está en la lista. Nada de miniaturas ni de pedir las URLs de la lista. `PhotoFrame` es el hueco compartido con
  `PhotoImage` (T7.4): `expo-image` con caché solo de memoria y, si la URL llega pero la imagen no se descarga (`onError`), aviso con «Reintentar» que pide otra URL.
  Sin comparador del profesional (no está en T7.5).
- Capturas de pantalla (T9.12, ADR 0087, módulo nativo `expo-screen-capture`): `usePreventScreenCapture(activo)` de `@/core/media/screen-capture`, único fichero que importa el paquete. Lo llaman
  `PhotoFrame` y la vista previa de una foto nueva con `useIsFocused()`: quien pinte una foto por otro camino tiene que llamarlo también. `READ_MEDIA_IMAGES` se quita en `app.json`
  (`blockedPermissions`); `DETECT_SCREEN_CAPTURE` NO se puede quitar (la app no arrancaría en Android 14). En Jest, `captureBlocks` (`@/testing/screen-capture`) dice si está bloqueada.
  NO probado en móvil.
- Cuestionarios de check-in I (T7.6, ADR 0063, migración 024, sin dependencias ni módulos nativos): el constructor del profesional (`src/features/checkins`). Las preguntas son SOLO-AÑADIR (009): editar una = RPC `replace_checkin_question` (archiva la vigente y crea otra en SU posición, en una transacción; `conflict` si ya la editaron o quitaron) y reordenar = RPC `reorder_checkin_questions` con la lista COMPLETA de vigentes (`conflict` si no lo es; ambas bloquean la plantilla con `for update`). Añadir (al final: mayor `position` + 1, archivadas incluidas) y quitar (`archived_at`, la fecha es la del dispositivo) son escrituras simples bajo RLS; archivar una plantilla apaga también `is_default`. NADA se borra y la app solo pide lo vigente (`archived_at is null`, también en el embebido `checkin_questions.archived_at`). `checkinsRepository` (`list` con recuento de vigentes, `read`, `create`, `rename`, `archive`, `addQuestion`, `replaceQuestion`, `archiveQuestion`, `reorderQuestions`), hooks con claves `['checkins', cuenta, 'list' | 'detail', id]` (toda escritura invalida la familia y no termina hasta releer, como ADR 0041) y pantallas: cuarta sección «Cuestionarios» de la Biblioteca (`CheckinTemplatesScreen`), `professional/checkin-template/new` (el alta; al crear abre el constructor con `router.replace`), `[id]` (constructor: nombre, preguntas con «Opciones» → Subir/Bajar/Quitar, archivar con `Alert`) y `[id]/question` (`questionId` opcional: sin él añade, con él SUSTITUYE; guarda la pregunta al abrir para que la relectura no cambie el formulario). El formulario (`question-form.ts`) repite los límites de `is_valid_question_config` con catorce códigos (`checkins:question.validation.<código>`): cada tipo guarda solo su configuración (escala y sí/no `{}`; número min/max/paso/unidad; opciones una por línea, 2–20, ≤80 caracteres, sin repetir EXACTAS; texto `max_length` 1–2000); longitudes en caracteres (`lengthOf`). `library` importa `checkins` por su índice; `checkins` no importa `library`/`plans`/`clients`. `routeParam` vive ahora en `core/utils`. T7.7 asigna el cuestionario a un cliente y el día; `is_default` y el tope de plantillas (T10.5) siguen sin usarse.
- Cuestionarios de check-in II (T7.7, ADR 0064, migración 025, sin dependencias ni módulos nativos): asignar un cuestionario y un día de la semana a cada cliente. La asignación vive en el VÍNCULO (`client_links.checkin_template_id` + `checkin_weekday`, 1 lunes … 7 domingo, de la 009) y las dos columnas van SIEMPRE juntas (las dos con valor o las dos nulas). `client_links` es de solo lectura para la API, así que se escribe por RPC: `assign_checkin_template(cliente, plantilla, día)` y `clear_checkin_assignment(cliente)` (idempotente); errores `forbidden` (no profesional, o plantilla ajena o inexistente), `not_linked` (sin vínculo ACTIVO con ese cliente), `conflict` (plantilla archivada) y `validation` (nulo o día fuera de 1–7), todos del catálogo de errores. Orden de bloqueos fijo: plantilla (`for share`) y después vínculo (`for update`). Un _trigger_ suelta las asignaciones al ARCHIVAR una plantilla (restaurarla no reasigna; renombrarla no suelta nada); `end_link` no las borra (el vínculo terminado ya no lo lee nadie con efecto). `checkinAssignmentRepository` (`read` por el vínculo activo con la plantilla embebida `checkin_templates!client_links_checkin_template_fkey(name)`, `null` si falta algo; `assign`; `clear`), clave `['checkins', cuenta, 'assignment', clienteId]` (dentro de la familia que invalida toda escritura de cuestionarios; `useTemplateMutation` se exporta) y `checkAssignment` (dominio: `incomplete` | `unchanged` | `ready{input}`; un cuestionario elegido que ya no está entre los vigentes cuenta como NO elegido). UI: `CheckinAssignmentCard` en la pestaña «Check-ins» de la ficha (cuestionario + «Cada lunes», Asignar/Cambiar/Quitar con `Alert`) y `professional/client/[id]/checkin` (`AssignCheckinScreen`: dos grupos de `RadioOption`, «Guardar» desactivado con su motivo, vacío con camino a crear uno). `clients` importa `checkins` por su índice. T7.8 creará los check-ins de cada semana leyendo estas columnas de vínculos activos.
- Job de check-ins (T7.8, ADR 0065, migración 026, sin dependencias ni módulos nativos): `pg_cron` se instala aquí (`with schema pg_catalog`; los roles de la API no tienen `USAGE` sobre `cron`) y el job `create-due-checkins` corre cada 15 minutos (`private.run_checkin_job()`, que llama a `private.create_due_checkins(p_now)` y deja su latido en `private.job_runs`). Para cada vínculo ACTIVO con plantilla vigente (con preguntas vigentes) y día asignado crea el `checkins` pendiente cuando el día de la semana y la hora LOCALES del cliente (`profiles.timezone`) son el día asignado y las 08:00 o más (`due_on` = fecha local) y encola `checkin_due` para el cliente (`payload {checkin_id}`, `dedupe_key = checkin_due:<id>`); idempotente por `(client_id, due_on)`, cada fila en su bloque con `exception` (check-in y aviso juntos; una fila rota no bloquea a las demás y solo se registra el SQLSTATE). No recupera días enteros perdidos. NO es una RPC: ningún rol de la API ejecuta las funciones; no hay cliente en TypeScript. `p_now` existe para probar zonas y cambios de hora; los fallos de una pasada entera quedan en `cron.job_run_details` (su purga, en T9.9). Los avisos esperan en cola a `send-push` (T8.7). Las pruebas de pgTAP llaman a la función con un instante fijo; las del reloj real calculan una zona en la que ahora son las 12.
- Formulario de check-in (T7.9, ADR 0066, sin migración ni dependencias ni módulos nativos): la pestaña `/client/check-in` (`CheckinScreen`) enseña el check-in pendiente MÁS RECIENTE del vínculo ACTIVO y `/client/checkin/[id]` (`CheckinFormScreen`) lo responde (si ya no es el pendiente, lo dice; la pantalla retiene el check-in con el que se abrió para no cambiar mientras se cierra). `clientCheckinRepository.pending(userId)` lee en tres consultas bajo RLS (vínculo activo → `checkins` `pending` de ESE profesional por `due_on` descendente → preguntas vigentes de su plantilla; la RLS deja leer también los de un vínculo terminado) y `prefetchSnapshot` siembra la misma caché desde `get_client_snapshot().checkin` (`seedPendingCheckin`, mismas guardas que comidas y entrenos: no con escrituras sin enviar ni pisando una lectura posterior). `usePendingCheckin` no relee mientras haya escrituras sin enviar y la caché ya tenga el dato (`readUnlessPending`, como los entrenos) y la pestaña se relee al recuperar el foco (`useRefreshPendingCheckinOnFocus`, sin reiniciar una lectura en curso). El dominio (`domain/answers.ts`) repite la validación del servidor (`prepare_checkin_answer`: escala entera 1–10, número `numeric(12, 4)` con mínimo y máximo incluidos, opciones conocidas, sin repetir y no vacías, texto de 1 al tope de caracteres y con algo visible —`isVisibleText` = `private.is_visible_text`—) con códigos (`required`, `scaleInvalid`…) que la UI traduce con `checkins:client.form.errors.<código>` (prefijo dinámico declarado en `scripts/check-i18n.cjs`). `checkinFormSchema(preguntas)` pasa los campos por `z.preprocess(fieldsFromDraft)` (Zod 4 rechaza las claves ausentes) y el resolver de react-hook-form es propio (`checkin-resolver.ts`). Solo se envían las respuestas contestadas, en el orden de las preguntas y normalizadas (`toAnswers`: número ya leído con `parseDecimal`, texto recortado, opción múltiple en el orden de las opciones). El BORRADOR vive en la caché de consultas (`['checkins', cuenta, 'draft']`, `{checkinId, fields}`, una por cuenta): el volcado cifrado de T6.7 lo guarda y cerrar sesión lo vacía; se borra al GUARDAR el envío, no si falla, y su contenido nunca se registra. El envío es la entidad `checkin`/`submit` de la cola (clave `checkin:<id>`, contrato `submitCheckinSchema`, RPC `submit_checkin` de la 022; `submitted_at` = hora del toque): `useSubmitCheckin` (`mutateAsync`, `networkMode: 'always'`) cancela la lectura en curso, guarda, pone el pendiente a `null` (solo si es el enviado) y borra el borrador; un fallo de guardado deja formulario y borrador como estaban (aviso con «Reintentar»). `already_submitted` = hecho; un rechazo definitivo (`validation`, `not_linked`…) queda `failed` en «Pendiente de sincronizar» («Check-in enviado») y bloquea reenviar ese check-in hasta descartarlo. El banco de caos conoce el envío (`checkinSubmit`). Un check-in sin responder no caduca: al responder el último aparece el anterior pendiente (decisión pendiente, T9.9). Historial y feedback del profesional: T7.10 (ver su viñeta); aviso y enlace, T8.7 y T8.11. Las pruebas que montan la zona del cliente mockean también `clientCheckinRepository` (la pestaña lo llama al abrirse).
- Revisión de check-ins (T7.10, ADR 0067, migración 027, sin dependencias ni módulos nativos): `review_checkin(p_checkin_id, p_feedback default null)` (INVOKER en `public`, lógica DEFINER en `private`) pasa un check-in `submitted` a `reviewed` con un comentario OPCIONAL (nulo, vacío o en blanco = revisado sin comentario; si hay, sin espacios en los extremos, 1–2000 caracteres y con algo visible). Errores `forbidden` (no es profesional, o el check-in no existe o no es suyo), `not_linked` (el vínculo ya no es activo), `conflict` (no está `submitted`: pendiente o ya revisado; revisar dos veces NO es idempotente, la segunda no pisa el comentario) y `validation`; bloquea check-in y después vínculo, como `submit_checkin`. Las lecturas son consultas bajo RLS en `checkinRecordsRepository` (sin RPC): `inbox()` (`submitted`, el que más lleva esperando primero, tope `INBOX_LIMIT` = 100, con el nombre por `profiles!checkins_client_fkey(full_name)`), `forClient(clientId)` (`submitted` y `reviewed`, el día más reciente primero, tope `RECORDS_LIMIT` = 60; sirve al profesional con el id de su cliente y al cliente con el suyo: la RLS decide), `read(id)` (el check-in con `checkin_answers` embebidas y, en una segunda consulta, la `position` de cada pregunta —también las archivadas— para ordenar las respuestas; `null` si no se ve o aún está pendiente) y `review(id, feedback)`. Cada respuesta lleva copia del texto y del tipo de su pregunta (`ReceivedAnswerValue`, unión discriminada por tipo; una forma que no es la de su tipo lanza `unknown`). Claves `['checkins', cuenta, 'inbox' | 'records', clientId | 'record', id]`, todas bajo `checkinsKey`: `useReviewCheckin` (= `useTemplateMutation`) no termina hasta releer todo y un `conflict` deja la pantalla enseñando lo que hay, sin «Reintentar». Profesional: botón «Check-ins por revisar» en Clientes → `/professional/checkins` (`CheckinInboxScreen`), pestaña «Check-ins» de la ficha (`ClientCheckinsPanel` = cuestionario asignado + lista) y `/professional/checkin/[id]` (`ReviewCheckinScreen`: respuestas con `AnswerList`, y el formulario `FeedbackForm` —react-hook-form + `feedbackFormSchema`, códigos `tooLong`/`invisible` con prefijo dinámico declarado en `scripts/check-i18n.cjs`— o, si ya está revisado, el comentario dado). Cliente: `CheckinHistory` bajo el check-in pendiente de la pestaña (estado en texto: enviado, revisado, revisado con comentario; se relee al recuperar el foco con `useRefreshMyCheckinsOnFocus`) y `/client/checkin/sent/[id]` (`SentCheckinScreen`, solo lectura: respuestas y comentario). Revisar exige conexión (el profesional escribe en línea, plan §3.5). Fuera, a propósito: aviso push al cliente (necesita el tipo `checkin_reviewed` en `notification_kind`: T8.7/T8.11), `access_logs` de la apertura por el profesional (`view_checkin`, T9.7) e indicador de «sin leer». Las pruebas que montan la pestaña de check-ins del cliente o la ficha del profesional mockean también `checkinRecordsRepository`.
- Pruebas de fotos y check-ins (T7.11, ADR 0068, solo pruebas y un bloque de semilla): dos recorridos pgTAP que ENCADENAN lo que ya cubrían las pruebas por pieza, `036_checkin_journey.test.sql` (plantilla → asignación → job → envío → bandeja → revisión → comentario → semana siguiente → pregunta nueva a mitad de ciclo → `end_link`) y `037_photo_journey.test.sql` (subir con y sin consentimiento, `request_photo_access` y `access_logs`, borrar, retirar el consentimiento y `end_link`); si un actor no ve la fila por RLS, comprueba con los ids guardados antes (`ids` + `cid()`), porque un `NULL` daría `validation` y no `forbidden`. Flujo Maestro `e2e/checkin-review.yaml` con un par PROPIO ya dado de alta en `supabase/seed.sql` (`pro-e`/`cli-e`: alta hecha, vínculo, cuestionario de una escala obligatoria y un texto opcional, y un check-in de hoy por responder, SIN asignar al vínculo para que el job de pg_cron no cree otro); `000_harness.test.sql` deja a ese par fuera de sus cuentas globales. El botón de cada valor de la escala lleva el `testID` en línea (`checkin-q-${question.id}-${valor}`) para que la prueba estática de los flujos lo reconozca. NO ejecutado en un móvil.
- Adherencia en SQL (T8.1, ADR 0069, migración 028): `private.plan_schedule`, `adherence_counts` y `adherence_percent` repiten `scheduledDayOn`/`isActiveOn`/`computeAdherence` del dominio de `adherence`, y el CONTRATO son los casos compartidos de `supabase/tests/database/support/adherence_cases.psql`: los lee Jest (`__tests__/adherence-sql-parity.test.ts`, contra el dominio) y pgTAP (`038_adherence_sql.test.sql`, contra el SQL); para cambiar la definición de adherencia se cambian las DOS cuentas y los casos. `client_activity.adherence_7d` es el porcentaje ENTERO del dominio (no los dos decimales de `numeric(5, 2)`) de los siete días completos que acaban AYER en la zona del cliente (el periodo de la vista semanal) y `null` si no hay nada planificado. `private.refresh_client_activity(cliente, ahora)` reescribe la fila entera desde las tablas de origen, así que `last_activity_at`, `last_weight_on` y `last_checkin_at` BAJAN al borrar (antes solo crecían); `touch_client_activity` deja `adherence_computed_at` en nulo en cada escritura del cliente y eso es «pendiente». El job `refresh-client-activity` (cada 15 min, minutos 7/22/37/52; latido `refresh_client_activity` en `private.job_runs`) recalcula a los clientes con vínculo activo y cuenta no borrada cuya fila falta, está pendiente o es de un día local anterior (cada cliente cambia de día en SU zona), hasta 500 por pasada y con cada cliente aislado de los demás. Un borrado no deja la fila pendiente (se corrige en el cálculo diario). Sin RPC pública propia: la lee `get_dashboard` (T8.2, abajo).
- Panel del profesional (T8.2, ADR 0070, migración 029): `public.get_dashboard(p_inactive_days default null)` devuelve UNA fila por cliente con vínculo ACTIVO de quien llama, ya ordenada por riesgo y con tope de 500, sin leer ningún registro del cliente: sale de `client_activity` (T8.1), `client_links`, `profiles` y los check-ins abiertos. `p_inactive_days` (1–30, el `days` del plan) es el umbral de inactividad; nulo = `professional_profiles.inactivity_threshold_days` (lo editará T8.4). Columnas: `client_id`, `full_name`, `link_started_at`, `last_activity_at`, `days_inactive` (días de calendario en la zona del CLIENTE; sin actividad, desde que empezó el vínculo), `adherence_7d` (entero, nulo = nada planificado), `adherence_computed_at`, `last_checkin_at`, `checkins_to_review`, `checkins_overdue` y `flags` (vocabulario cerrado, en este orden: `inactive`, `low_adherence` [< 50, suposición], `checkin_overdue`, `checkin_to_review`). Patrón de siempre: la pública es INVOKER y la lógica DEFINER en `private`, que lleva `p_now` solo para que las pruebas fijen la hora (la API no expone `private`). Errores `forbidden` y `validation`. Los tipos generados dicen que todo es no nulo: el repositorio (T8.3) parsea con Zod con los campos nulables. Ningún índice nuevo (medido: los de siempre bastan). Pruebas: `039_dashboard` (contenido, orden, zonas horarias, permisos) y `040_dashboard_load` (200 y 501 clientes con dos años de check-ins: p95 en la base 2–5 ms frente a los 300 ms de la tarea; las cuentas esperadas salen de fórmulas, no de la función). No anota `access_logs` (T9.7).
- Pantalla Panel (`src/features/dashboard`, T8.3, ADR 0071, sin migración): sustituye al marcador de `navigation` (la ruta `professional/(tabs)/index.tsx` importa `DashboardScreen`). `dashboardRepository.read()` llama a `get_dashboard` SIN argumentos (vale el umbral guardado) y valida con Zod con los campos nulables (los tipos generados dicen no nulo): una forma o un rango raros es `unknown`, y una bandera que la app no conoce se DESCARTA (no rompe). El ORDEN es el del servidor (inactivos arriba): la app no reordena, y los filtros (`all`, `inactive`, `low_adherence`, `checkins`) lo conservan y se deciden por la BANDERA, nunca por contadores ni por días. Los números de arriba (`summarize`: adherencia media de quien la tiene —un cliente sin dato no cuenta como 0 %—, inactivos y la SUMA de check-ins por revisar) salen de las filas recibidas; con `DASHBOARD_LIMIT = 500` filas la pantalla avisa de que puede haber más. Cada fila es una `Card` pulsable que abre `/professional/client/<id de la CUENTA>` con una sola frase de accesibilidad; las banderas llevan signo (oculto al lector) + texto + tono y la adherencia va sin color. Se relee al recuperar el foco (`useRefreshDashboardOnFocus`) y al tirar de la lista. Como el Panel es la primera pestaña, TODA prueba que monta la zona del profesional lo abre: `jest-setup.ts` sustituye `dashboardRepository` por uno que responde «sin clientes» (las pruebas del repositorio lo restauran con `jest.unmock` y las del panel ponen el suyo), y los flujos Maestro esperan `tab-panel`, no un texto del marcador. Una prueba que serializa el árbol entero (`JSON.stringify(screen.toJSON())`) ya no vale con el Panel montado debajo (contextos de React circulares): recorre los nodos.
- Umbral de inactividad (`src/features/dashboard`, T8.4, ADR 0072, sin migración): `professional_profiles.inactivity_threshold_days` (1–30, de fábrica 3, desde la migración 002) es lo que usa `get_dashboard` sin argumento, y el Panel lo llama así. Se edita en los ajustes del PROFESIONAL con `InactivityThresholdCard` (exportada por el índice de `dashboard`; `SettingsScreen` la recibe como `children` solo en `ProfessionalSettingsScreen`: el cliente no la tiene ni la lee). `dashboardRepository.readThreshold(userId)` y `saveThreshold(userId, días)` son consultas directas bajo RLS (`.maybeSingle()`; sin fila = `not_found`, forma rara o número fuera de 1–30 = `unknown`, el `CHECK` = `validation`) y devuelven lo que quedó en la base. `parseInactivityThreshold` (dominio) lee un ENTERO de 1 a 30 con espacios y ceros a la izquierda, y da `required`/`invalid`/`range` (un `3,5` no se redondea). Se guarda con un botón (no al teclear), desactivado si no vale o es el ya guardado; un envío a la vez con una marca `useRef` (`isPending` llega con el dibujo siguiente) y «Reintentar» manda lo escrito EN ESE MOMENTO. `useSaveInactivityThreshold` deja el valor devuelto en la caché y marca como desactualizado `dashboardKey(userId)` (las claves del panel y del umbral están en `hooks/dashboard-keys.ts`): el SERVIDOR aplica el umbral, la app no recalcula nada. `jest-setup.ts` sustituye también `readThreshold` (3) y `saveThreshold` (devuelve lo recibido). Un cliente vinculado ya NO puede leer esa fila (T8.4b: migración 030 y ADR 0073, ver la viñeta siguiente).
- Perfil profesional solo de su dueño (T8.4b, ADR 0073, migración 030, sin dependencias ni módulos nativos): `professional_profiles_select_linked` (migración 003) dejaba a un cliente vinculado leer la fila ENTERA de su profesional con la API (`inactivity_threshold_days`, `registration_number`, `bio`, `business_name`; una política no distingue columnas; comprobado contra PostgREST local antes y después). Ninguna pantalla ni RPC la usaba: lo que el cliente ve de su profesional (nombre, negocio y especialidades) llega por `my_professional()` (DEFINER, ADR 0027), y `get_dashboard`, `preview_invitation` y `complete_onboarding` también son DEFINER. La migración solo hace `drop policy`: queda `professional_profiles_select_own` (más la de `update_own`, sin cambios) y el profesional sigue leyendo y editando su fila (T8.4). Si una pantalla del cliente necesita algún día otro dato del profesional (la biografía, p. ej.), va en una RPC con columnas explícitas como `my_professional`; NUNCA se reabre una política `select` sobre esta tabla. `private.my_professional_ids()` se queda (solo la usaba esa política; con pruebas en 003). Pruebas: `041_professional_profiles_own_only` (29: un cliente vinculado, el de otro profesional, el sin alta y `anon` no leen ni escriben nada, ni por columnas ni por un `join` desde su vínculo; el profesional lee y cambia lo suyo y no lo de otro; `get_dashboard` y `my_professional()` siguen; 8 de ellas fallan si se vuelve a crear la política) y cambiadas con motivo `003_links`, `007_onboarding_rpcs` y la matriz `080_rls_matrix_core` (`professional_profiles · select`: `cli_a` y `cli_b` pasan a `ok:0`). Sin cambio en `database.types.ts`. NO aplicada a staging.
- Avisos push (`src/core/notifications` + `src/features/notifications`, T8.5, ADR 0074, migración 031; `expo-notifications` ~58.1 = MÓDULO NATIVO NUEVO: build nueva pendiente de permiso; sin token real hasta T8.6 —Firebase y `google-services.json`—; NO probado en móvil): `core/notifications/push-device.ts` es uno de los TRES ficheros que importan `expo-notifications` (con `reminder-device.ts`, T8.10, y `notification-tap.ts`, T8.11; regla `notifications-native-only-here` de `npm run deps`; `jest-setup.ts` lo sustituye por uno sin permiso y sin token, y su prueba lo restaura con `jest.unmock`). Da `getPushPermission`, `requestPushPermission(nombreDelCanal)`, `getPushDevice(nombreDelCanal)` y `openNotificationSettings`; el canal `default` se crea ANTES de pedir permiso o token (Android 13 no enseña el diálogo sin canal), el token usa `extra.eas.projectId` y todo fallo sale como `push_unavailable` conservando solo la clase del error. Permiso `undetermined | granted | denied | blocked` (`core/utils/push-permission.ts`, puro). El permiso se pide SOLO en `NotificationsCard` (ajustes de las dos zonas, «Activar avisos»; bloqueado manda a los ajustes del móvil), nunca al arrancar; `useRegisterPushToken` (en `AppNavigator`) registra solo con el permiso YA concedido, al entrar y al volver a primer plano, y un fallo se registra sin enseñarse. Registrar = RPC `register_push_token(p_expo_token, p_platform, p_device_label)` (031, INVOKER sobre DEFINER en `private`; valida el formato ANTES de tocar nada, reactiva la fila propia con el mismo token o BORRA la ajena / la del otro prefijo / la de otra plataforma y crea la suya: el móvil compartido; `forbidden` y `validation`); revocar = `update revoked_at` bajo RLS (`pushTokensRepository.revoke`, sin fila no es error). Cerrar sesión: `SignOutOptions.beforeSignOut` (antes de `signOut`, mejor esfuerzo, se repite al reintentar) que `useGuardedSignOut` rellena con `revokeRegisteredPushToken` (espera al registro en curso, tope de 3 s, nunca lanza, no hace nada sin token; si la revocación falla CONSERVA el token y el estado, y solo con el servidor confirmando pasa a «revoked», estado en el que el anfitrión no vuelve a registrar; el registro tiene su propio tope de 30 s); el token solo vive en memoria (`usePushRegistration`, por cuenta). Sin red al cerrar, el token sigue activo hasta que otra cuenta (o la misma) lo registre: T8.7 debe tenerlo en cuenta. No se manda etiqueta del dispositivo. Reasignar permite quitarle un token conocido a su dueño (los avisos solo llevan ids; tope de dispositivos en T10.5). Pruebas: pgTAP `042_register_push_token` (61).
- Push en Android (T8.6, ADR 0075, guía `docs/runbooks/push-android.md`): proyecto de Firebase `evocoach-caad4`. `google-services.json` NO se commitea: llega como variable de FICHERO `GOOGLE_SERVICES_JSON` de EAS (entornos `preview` y `development`) o como `google-services.json` en la raíz en local (ignorado por git); `app.config.ts` lo pone en `android.googleServicesFile` y una build de Android en EAS SIN él falla a propósito. La clave de cuenta de servicio FCM V1 es SECRETA: la sube el usuario a las credenciales de EAS; nunca al repositorio ni al chat. Antes de la primera build `production` hay que dar de alta `es.evocoach` en Firebase. NO verificado en móvil (falta build y clave).
- Envío de push (T8.7, ADR 0076, migración 032, función `send-push`; las dos en staging, sin probar contra Expo/FCM reales): la cola es `notifications` (`claimed_at`, `attempts`): `claim_push_messages` reclama con `for update skip locked` (plazo 5 min, 5 intentos, caduca a las 24 h, máx. 10 dispositivos por usuario; sin dispositivo activo el aviso ESPERA), `record_push_results` marca `sent`/`failed` y guarda una entrega por dispositivo en `private.push_deliveries`, `claim_push_receipts`/`record_push_receipts` procesan los recibos (15 min; caducan a las 24 h). `DeviceNotRegistered` pone `invalidated_at` salvo que el token se haya registrado después (invalidar ya NO refresca `last_seen_at`). Las cuatro son solo de `service_role` (INVOKER en `public` sobre DEFINER en `private`; `service_role` tiene ahora `USAGE` en `private`, lista exacta fijada en `043_send_push`). La función (`verify_jwt` desactivado, secreto `SEND_PUSH_SECRET` en `x-send-push-secret`) manda texto FIJO por tipo y solo `data: { notificationId, type }` (el tipo, para abrir Plan sin esperar a la red: `knownDestination`, ADR 0103); logs solo códigos y cuentas; `EXPO_PUSH_BASE_URL` solo para pruebas. El job `send-push` (cada minuto, `pg_net`) no hace nada sin `project_url` y `send_push_secret` en Vault. Despliegue: `docs/runbooks/push-android.md` §5; prueba manual, §6 (pendiente: espera a la build). El recorrido entero (encolar → preferencias → envío → recibos → panel) está en `046_notice_journey` (T8.12, ADR 0081).
- Preferencias de aviso (`src/features/notifications`, T8.9, ADR 0078, migración 034): `notification_preferences` (una fila por cuenta y tipo: `enabled` y horas silenciosas) la aplica el SERVIDOR al reclamar la cola: `private.push_decision(usuario, tipo, ahora)` da `send`, `wait` (horas silenciosas, en `profiles.timezone`: el aviso espera en la cola) o `cancel` (tipo desactivado), y la usan `claim_push_messages` e `invoke_send_push`; sin fila se envía. `NotificationPreferencesCard({ density, role })` está en los ajustes de las dos zonas (`SettingsScreen` recibe `role`): una casilla por tipo (`KINDS_BY_ROLE`: solo los que alguien encola HOY; al encolar uno nuevo añádelo ahí, en el `z.enum` del repositorio y con su texto) y UNA franja para todos, que se escribe igual en todas las filas con un solo `upsert`. Horas escritas a mano: `parseLocalTime` de `core/utils/local-time` (`22:00`, `22.00`, `2200`, `7`) y `localTimeFromDb` para las `time` de la base. `jest-setup.ts` sustituye `notificationPreferencesRepository` en toda la suite.
- Aviso de inactividad (T8.8, ADR 0077, migración 033, solo servidor): el job `inactivity-alerts` (cada 15 min) llama a `private.run_inactivity_job()` → `private.enqueue_inactivity_alerts(p_now)`, que encola un `client_inactive` para el profesional por cada cliente inactivo y DÍA (`dedupe_key` = `client_inactive:<cliente>:<fecha del profesional>`, `payload` = `{client_id}`), desde las 09:00 locales del profesional. La condición de «inactivo» está REPETIDA de `private.get_dashboard` (029): si cambias una, cambia la otra (`044_inactivity_alerts` las compara). Sin aviso para cuentas con `deleted_at`. Latido en `private.job_runs` (`inactivity_alerts`).
- Recordatorios del cliente (`src/features/reminders`, T8.10, ADR 0079, sin migración; en Xiaomi no suenan con la app cerrada sin «Inicio automático» y la pantalla lo dice, `mayBlockAutostart`, ADR 0103): avisos LOCALES que se repiten (diarios o semanales) y suenan sin conexión, con la
  tabla `reminders` de la 012 por consultas directas bajo RLS (en línea, sin outbox). `core/notifications/reminder-device.ts` es el otro fichero que puede importar
  `expo-notifications`: solo toca los avisos con el prefijo `reminder:` y usa el canal `reminders`. Los días que suenan (`soundingDays`) son los elegidos en que además toca algo
  en el plan, con las reglas de «Hoy»; el del check-in lo pone el profesional. `ReminderHost` (en `client/_layout.tsx`) los programa TODOS en cada arranque (el sistema los pierde
  tras «Forzar detención») y después solo si cambian; mientras falte un dato no toca nada. `AppNavigator` los quita fuera de la zona del cliente (`useClearRemindersWhen`).
  Los textos del aviso son genéricos (se ven con el móvil bloqueado). `jest-setup.ts` sustituye `reminder-device` y `remindersRepository` en toda la suite.
- Pulsar un aviso (`src/features/notifications`, T8.11, ADR 0080, sin migración; NO probado en móvil): `NotificationLinkHost({ zone })`, en el `_layout` de cada zona, abre la pantalla del
  aviso pulsado. La pulsación la guarda el módulo nativo hasta `clearNotificationTap()` (`core/notifications/notification-tap.ts`): por eso espera sola a que haya sesión y zona, sin
  almacén propio. El aviso del servidor solo trae su id: se lee la fila bajo RLS (`noticesRepository`) y `noticeDestination` da la pantalla; el recordatorio lleva `data: { reminder }`
  y no lee nada. Un tipo de aviso nuevo se añade en `domain/notification-link.ts`; nunca se navega a una ruta que venga en los datos. A una pestaña se vuelve con `router.dismissTo`
  (`navigate` apilaría otra copia de las pestañas); a una pantalla, `router.navigate`. `jest-setup.ts` sustituye `notification-tap` en toda la suite.
- Privacidad (`src/features/privacy`, T9.2, ADR 0082, migración 035; NO probado en móvil): `PrivacyScreen({ role })` en `/client/privacy` y `/professional/privacy`, desde la tarjeta
  `PrivacyCard` de los ajustes. El profesional no tiene permisos que cambiar (ADR 0112): ve lo que aceptó, con sus propios textos. Lee `current_consents` y escribe con `record_consent` (`source: 'settings'`). Un toque da o retira cada permiso; solo retirar `health_data` pregunta antes,
  porque TERMINA el vínculo en la misma transacción (`private.end_link`). Mientras esté retirado la base rechaza con `consent_missing` los vínculos nuevos, el peso, las medidas y las fotos
  (triggers): una tabla nueva de datos de salud que el cliente pueda escribir SIN plan ni vínculo lleva también `private.require_health_consent()`. Volver a darlo no recupera el vínculo. Las
  rutas `invitation-code`, `weight/new`, `measurements/new` y `photos/new` van dentro de `HealthConsentGate` (lo une la RUTA: `privacy` importa de `links` y `photos`). Los términos y la
  política no se retiran (borrar la cuenta, T9.4). `jest-setup.ts` sustituye `consentsRepository` para toda la suite (sin ninguna respuesta). Una acción que no se deshace y
  puede repetirse más tarde («Reintentar», una confirmación) comprueba con `getSessionUser()` que la cuenta sigue siendo la que la pidió; `AppNavigator` cierra además los avisos con
  «Reintentar» al irse la cuenta.
- Permiso de las fotos retirado (T9.3, ADR 0083, migración 036; NO probado en móvil): la base corta la lista y las URL en la siguiente lectura; `useClientPhotos` la repite cada 10 s
  mientras su pantalla está delante (`useIsFocused`) y al volver a primer plano, así que la foto abierta se cierra sola. Es leer metadatos: no deja accesos registrados. Sin permiso la base
  tampoco guarda fotos (`consent_missing`, trigger `progress_photos_photo_consent`).
- Borrar la cuenta (T9.4, ADR 0084, migración 037; función `delete-account` desplegada en staging, guía `docs/runbooks/delete-account.md`; NO probado en móvil): `request_account_deletion()` /
  `cancel_account_deletion()` ponen la cuenta EN PAUSA 14 días (`profiles.deleted_at`), sin terminar el vínculo. Lo que se corta es el acceso, en `my_client_ids`, `is_pro_of`,
  `my_photo_client_ids` y `get_dashboard`: una lectura nueva del profesional sobre sus clientes sale de ellas, NUNCA de `client_links` a pelo; y un `select` que embeba `profiles` del cliente
  lleva `!inner`. En la app es otra zona (`AppAccess` `leaving`, `src/app/(leaving)`; `OnboardingState.deletesAt`). El job `delete-account` llama cada hora a la función, que vacía Storage y borra el
  usuario de Auth: toda tabla nueva con datos de una persona cuelga de su perfil con `on delete cascade` (lo comprueba `049_account_deletion` por el nombre de la columna de cuenta: una columna con otro
  nombre se añade a `rows_of`). `plans.professional_id` puede ser nulo: historial de un cliente cuyo profesional se borró. Una función nueva que llame un job usa `supabase/functions/_shared/platform.ts`.
- Seguridad en la base (T10.5, ADR 0096, migraciones 044–046): vincularse y guardar peso, medidas o fotos exige que la ÚLTIMA respuesta de `health_data` sea que sí (`private.health_consent_given`;
  no haber contestado ya no vale). En pgTAP, `setup_actors()` se lo da a `cli_a` y `cli_b`, y un cliente nuevo necesita `pg_temp.give_health_consent(id)` antes de su vínculo. Un trigger que mire
  algo de una persona empieza por `private.is_someone_elses(new.client_id)` y deja la fila ajena a la RLS: corre ANTES que el `WITH CHECK` y su error contaría algo de esa persona. Una RPC del
  profesional comprueba `private.is_pro_of` y no solo el vínculo (la pausa por baja). `full_name` y `business_name` rechazan caracteres de control, invisibles y de dirección.
- Topes por cuenta (T10.5, ADR 0097, migración 047): contra el abuso, no de producto. Una tabla nueva en la que la API inserte sin una clave que ya limite cuántas filas caben lleva su trigger
  `after insert … referencing new table as inserted for each statement execute function private.enforce_row_limit(<tope>, '<columna del dueño>'[, …])`, con un índice que empiece por esa columna, y su
  fila en `057_account_limits`. El error es `limit_reached`, que no se reintenta. Los archivos de fotos tienen su tope en una política restrictiva de Storage (`progress_photos_objects_quota`) y cada
  cuenta conserva sus 10 `push_tokens` más recientes. En pgTAP, más de 30 fotos o 20 entrenos de un cliente se reparten por días.
- Entorno: `getEnv()` de `@/core/config` valida con Zod las variables (`EXPO_PUBLIC_SUPABASE_URL` y
  `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, más `EXPO_PUBLIC_SENTRY_DSN` opcional y solo de la región UE) y rechaza una clave secreta o
  una URL `http` fuera de desarrollo; sus errores nunca repiten el valor. En local: copia `.env.example` a `.env.local` (no se commitea) y, con el móvil por USB y Supabase local,
  `adb reverse tcp:54321 tcp:54321`. En EAS: variables por perfil (`staging`, `production`). Una variable nueva se añade al
  esquema y se lee con su nombre literal (`process.env.EXPO_PUBLIC_X`), porque Expo solo incrusta las referencias literales.
- «Hoy» del cliente (T5.1, ADR 0045, sin migración): `src/features/today` sustituye al marcador de `features/navigation` (la ruta `/client` importa
  `TodayScreen`, que conserva `MyProfessionalCard` encima). `todayRepository.activeDiet(userId)` lee en UNA consulta la dieta ACTIVA del propio cliente
  (`client_id`, `kind = diet` y `status = active` explícitos: la RLS también deja leer los archivados) con días, comidas y alimentos; los macros son
  la copia de la base y se suman con `mealTotals`/`dayTotals` y se pintan con `MacroLine`, que `features/plans` exporta. `todayView` (dominio) decide
  el día que toca con `local_date` del dispositivo: `starts_on` futura → «empieza el…»; si algún día tiene `weekdays` manda el día de la semana (si
  no coincide ninguno, descanso); si no, los días rotan desde el inicio (o desde la publicación). La pestaña vuelve a leer al recuperar el foco
  (`useRefreshTodayOnFocus`; el prefetch de T6.8 solo relee el plan al abrir, volver a primer plano o volver la red y cuando cambia su versión), y `useLocalToday` recalcula «hoy» al recuperar el foco y al volver la app a primer plano. Fechas de día: `src/core/utils/local-date.ts` (`toLocalDate`, `daysBetween`, `isoWeekday`, `localDateToDate`).
- Clientes en grupos (ADR 0106): `groupClients` separa a quien lleva alguna bandera del Panel («Requieren atención», en el orden del servidor) del resto, con
  las mismas filas y caché que el Panel (`useDashboardRows`); sin ellas, la lista sale sin grupos. `ClientStatusRow` es la fila de las dos pantallas.
  «Desvincular» ya no está en la lista, sino al final del «Resumen» de la ficha. `Avatar` (iniciales) es decorativo. Filtros: `useClientFilter` ofrece solo los que
  se pueden saber (Panel con `matchesFilter`; dieta y rutina con `useActivePlans`, de `plans`). `Chip` (`@/ui/primitives`) es una opción de un `radiogroup`.
- Resumen de «Hoy» (ADR 0105): `DaySummaryCard` compara lo MARCADO con lo que suma la dieta de hoy (`daySummary`), NO con el objetivo diario del plan. La
  semana (`WeekSummaryCard`) y el peso (`WeightSummaryCard`) los pasa la ruta en `summary`, porque `week` importa de `today`. Sin datos o con fallo no
  se pintan (el error lo dicen «Plan» y «Progreso»). Las tarjetas de `TodayScreen` llevan `key`: cambian de orden sin volver a montarse ni releer.
  Dibujo: `ProgressRing` y `ProgressBar` (`@/ui/primitives`), decorativos.
- Resto de «Hoy» (ADR 0107): `TodayGreeting` saca el nombre de `useOnboardingState().state.fullName` (sin otra consulta). `NextMealCard` enseña la primera comida
  con alimentos DESPUÉS de la última marcada (`nextMeal`) y solo informa. `PendingCheckinCard` (de `checkins`) la pasa la ruta en `checkin`. «Hoy» lee ya
  `clientCheckinRepository.pending`: Jest lo sustituye por «ninguno» en `jest-setup.ts`.
- Marcar comidas (T5.2, ADR 0048, sin migración): cada comida de «Hoy» lleva una casilla (`Checkbox`) que escribe en `meal_completions` (migración 008) con `mealCompletionsRepository` (`features/today`): `markDone` es un upsert POR `id` (`onConflict: 'id'`, NO por la clave natural: otra fila con otro id daría «key is immutable»; el id es el de la marca que ya había o un UUIDv7 nuevo de `core/utils/uuid.ts`, con bytes de `expo-crypto`) y `unmark` borra la fila por su id (idempotente). `useSetMealDone` es OPTIMISTA: cambia la casilla al tocar, deshace SOLO esa comida si falla (`withCompletion`/`withoutCompletion`, nunca la lista entera) con el aviso de su código y «Reintentar» (mismo id y misma hora), escribe de una en una (`scope`), relee solo al terminar la última y falla enseguida sin red (`networkMode: 'always'`). Las casillas están desactivadas mientras no se sabe qué hay marcado (clave `['today', cuenta, 'meal-completions', día]`: lo de ayer no cuenta hoy). Aún sin outbox: T6.6 decidirá cómo se encola «desmarcar». Un `42501` de trigger (`meal not available`) sale hoy como `auth`: pendiente en `core/errors`.
- Entreno del cliente (T5.3, ADR 0049, sin migración): `src/features/workouts` (separada de `today`, que solo pinta su `TodayWorkout` debajo de la dieta; `workouts` no importa de `today`). `routineRepository.activeRoutine(userId)` lee en UNA consulta la rutina ACTIVA del propio cliente (`kind = routine` y `status = active` explícitos) con días, ejercicios y, embebida, la ficha del catálogo `exercises(muscle_group, equipment, instructions, video_url)` (la RLS solo deja al cliente leer la de los ejercicios de sus planes publicados; `null` si se borró del catálogo, y entonces queda el nombre copiado). `workoutView` (dominio) decide qué enseña «Hoy»: `weekdays` manda; SIN `weekdays` (lo habitual: nada los fija aún) los días NO rotan como las comidas, son sesiones y se elige (`choose`); sin rutina no se enseña nada (`none`). Rutas `client/workout/[dayId]` (id del DÍA) y `client/workout/exercise/[id]` (id de `routine_exercises`), las dos sobre la misma consulta que «Hoy»; si lo pedido ya no está, aviso y «Volver a Hoy». Clave `['workouts', cuenta, 'active-routine']`, releída al recuperar el foco. El vídeo se abre con `Linking.openURL` solo si `safeVideoUrl` lo da por `https://`. Los textos de series/reps/descanso/RPE son los de `plans:builder.routine.*`. Las pruebas que montan «Hoy» mockean también `routineRepository` (`jest.mock('@/features/workouts/data/routine-repository', …)`). Registrar series es T5.4.
- Cifras con «−» y «+» (ADR 0111): `StepperInput` recibe lo que quedaría escrito (`lower`/`higher`, `null` = desactivado), que calcula `stepDecimal` (`core/utils`, en enteros, conserva los decimales: `72,9` → `73,0`). En el peso el primer
  toque parte del anterior (`weightBefore`); el campo NO se rellena solo. `ScaleInput` + `ScaleOption` = escala en casillas (`radio` con `checked`). La línea del peso es la media de 7 días (`trend`, `weekAverage`); solo con dos registros en una semana.
- Peso (`src/features/tracking`, T5.6, ADR 0050, sin migración): el peso es una fila de `body_measurements` (`type = weight`, 20–500 kg, un valor por
  día por `unique (client_id, local_date, type)`). `bodyMeasurementsRepository.weightHistory` lee los del cliente (más recientes primero, tope 400) y
  `saveWeight` ENCOLA un `SyncWrite` `measurement` (`type: 'weight'`; T6.6b, ADR 0002): la RPC `upsert_measurement` es por clave natural, así que ya
  no se busca antes la fila del día ni hay `conflict` entre dispositivos. `useSaveWeight().save` lanza el `AppError` (`local_storage` si no se pudo
  guardar; mutación `networkMode: 'always'`), actualiza el historial AL INSTANTE (optimista, solo si ya estaba leído; lo deshace si falla) y NO relee
  al guardar: lo hace `SyncHost` al vaciarse la cola, y `useRefreshWeightOnFocus` no relee mientras `hasPendingSyncWrites(userId)`. Dominio (`weight.ts`, `weight-form.ts`): el cambio se resta en centésimas enteras, el rango se mira con el
  valor ya redondeado y el día no puede ser posterior a hoy ni anterior a 2000; `buildWeightChart` pone el CALENDARIO en el eje horizontal
  (últimos 90). La gráfica usa `react-native-svg` (**módulo nativo nuevo: pide un cliente de desarrollo nuevo**); es una imagen para el lector
  de pantalla con una frase, y el rango y las fechas van también en texto. «Progreso» es `ProgressScreen` (`FlashList` con `WeightPanel`; las
  pestañas llegan con T5.8) y el formulario, la ruta `client/weight/new`. Sin colores por dirección ni objetivos de peso (R11). Pieza
  compartida: `core/utils/day-input.ts` (`dd/mm/aaaa` ↔ `YYYY-MM-DD`, ya usado por «Asignar plantilla»). Las pruebas que abren «Progreso»
  mockean `bodyMeasurementsRepository`; `createTestQueryClient` fija `gcTime: Infinity` también en mutaciones (si no, Jest no termina con un
  solo fichero).
- Adherencia (`src/features/adherence`, T5.11, ADR 0051, sin migración ni pantalla; solo `domain/`): `computeAdherence({ period, diet, routine, meals, workouts })` da `{ meals, workouts, planned, done, ratio, percent }` con `(comidas hechas + entrenos hechos) / (planificados)` sobre el plan VIGENTE (definición PROVISIONAL [S]: `skipped` cuenta como planificada y no hecha, UN entreno por día que toca si algún día de la rutina fija días de la semana; sin ellos (las sesiones no tienen día, ADR 0049) hay una CUOTA SEMANAL (ADR 0056, que sustituye lo que decía la 0051): `round(días de la rutina × días que cuentan / 7)` entrenos planificados (`weeklyQuotaPlanned`, nunca cae en un .5) y `min(DÍAS distintos entrenados, planificados)` hechos, contando solo desde la publicación y el inicio (`isActiveOn`; por eso `WorkoutPlan` lleva `publishedOn`), `done`/`completed` solo en el día y con la comida que tocaba, nada planificado = `null`, no 0 %; `percent` entero, la mitad hacia arriba). `scheduledDayOn(plan, fecha)` es la regla de «Hoy» (`todayView`) para cualquier fecha, salvo que un día anterior a la publicación NO está planificado (una prueba las compara, y otra con `workoutView` cuando hay días de la semana). `periodEndingOn(fin, n)`/`periodDates`/`addDays` son de calendario (`local_date`, sin zona horaria; máximo `MAX_PERIOD_DAYS` = 366). `adherenceLevel(percent)` → `none`/`high` (≥ 80)/`medium` (≥ 50)/`low`. Quien la use (T5.9, T8.x) lee los registros y se los pasa; T8.1 la reescribirá en SQL con estas pruebas como contrato.
- Sesión de entreno (`src/features/workouts`, T5.4, ADR 0052, sin migración): «Empezar entreno» / «Continuar entreno» (`StartWorkout`, en la pantalla de un día con ejercicios; mira «hoy» en CADA pintado por si se cruza la medianoche) y la ruta `client/workout/session/[logId]` (el id del ENTRENO). `workoutSessionsRepository`: `start` (encola `workout`/`upsert` `in_progress`, día y hora del dispositivo, SIN plan: lo saca `upsert_workout_log` del día; `useStartSession` repite EXACTAMENTE el intento fallido y lo olvida al salir bien), `openFor` (el entreno en curso de HOY de ese día de la rutina; hasta saberlo no se ofrece empezar), `read` (el entreno con sus series en una consulta embebida), `saveSet` (encola `workout_set`/`upsert` SIN `plan_id` ni `exercise_name`: los copia el trigger) y `removeSet` (encola el borrado por clave natural; idempotente). Cada serie se guarda por separado: «Guardada» (texto) = guardada en el dispositivo (T6.6c: por la cola, ADR 0002; la caché del entreno la refleja al instante y no se relee hasta que la cola se vacía); corregir = mismo id; borrar pide `Alert` y va por la clave natural; ya no hay `conflict` entre dispositivos. Formulario (`domain/set-form.ts`): repeticiones obligatorias y enteras 0–500, carga opcional 0–1000 kg (vacía = peso corporal), RPE opcional 1–10, coma o punto. Descanso (`domain/rest-timer.ts`, `useRestTimer`): guarda el INSTANTE final y calcula contra el reloj; empieza al guardar una serie NUEVA de un ejercicio con `rest_seconds` > 0 (`restToStart`: ni `null` ni 0 s; nunca se inventa uno) y la región viva solo cubre el texto de estado. Los botones de cada serie llevan el ejercicio en su nombre accesible. Sin red falla enseguida (T6.6). Terminar el entreno, su resumen y la «última vez» son T5.5 (viñeta siguiente). Las pruebas de integración que abren un día de la rutina mockean `workoutSessionsRepository` además de `routineRepository`; en las de sesión, `@/core/utils/uuid` también (con el reloj parado el generador real repite el id).
- Tabla de series (ADR 0109): `ExerciseSets` pinta `SetTableRow` o, con la letra a más del 115 % o menos de 360 dp (`useSetTableFits`), la ficha `SetRow`; las dos comparten `useSetEditor` y los `testID` (`set-save-…` es la casilla,
  `set-saved-…` solo existe si lo escrito es lo guardado). La casilla guarda, actualiza o pregunta si borrar. «Anterior» (`PreviousSet`) escribe los campos solo si se pulsa. `RestTimerBar` va fijo abajo. En Jest la letra está al 200 %: para la
  tabla, `Dimensions.set` con `fontScale: 1`. `Input` admite `cell` (campo sin etiqueta visible ni error, para una tabla) y `CellButton` es su botón.
- Un ejercicio cada vez (ADR 0110): `ActiveWorkout` pinta el entreno en curso; los ejercicios que no se ven siguen MONTADOS con `display: 'none'` (no se pierde lo escrito), así que en las pruebas hay que pulsar `session-next-exercise` para
  llegar a ellos. Se abre por `startExercise` (el primero con series por hacer). `SessionClock` cuenta contra `startedAt`. `SessionNav` va fijo abajo o, con letra grande, con el contenido. `Button` admite `trailingIcon` y `ProgressSteps` es la barra por tramos.
- Terminar el entreno (`src/features/workouts`, T5.5, ADR 0054, sin migración): `finish` ENCOLA el estado completo del entreno (`workout`/`upsert` `completed` con su día de la rutina, fecha, inicio y fin; T6.6c, ADR 0002: la RPC es por id y último escritor gana, así que repetirlo es inocuo, cada intento toma SU hora y ya no hay `not_found`). La hora es «ahora» acotada a `[inicio, inicio + 24 h]` (`finishTime`: la base rechaza más de 24 h, antes del inicio o más de un día en el futuro). `useFinishSession(session)` pone el entreno `completed` en la caché y deja «el entreno en curso» de ese día en `null`; ya NO relee (recientes, historial y días entrenados los relee `SyncHost` al vaciarse la cola). Terminar exige ≥ 1 serie (`canFinish`; si no, texto y «Descartar entreno»), pide `Alert` y espera a que no haya series guardándose (`useIsSavingSets`). `discard(session)` ENCOLA `workout`/`delete` (el cliente real lo envía como `DELETE` por id SOLO si sigue `in_progress`: cascada a las series, idempotente, funciona con la rutina archivada, y sale detrás de lo que el entreno tenga pendiente); deja «el entreno en curso» en `null` y no toca el propio entreno para no enseñar «no encontramos este entreno». `WorkoutSessionScreen` enseña el resumen (`WorkoutSummaryView`, de solo lectura; `summarizeWorkout`: volumen en centésimas enteras, `null` sin series con carga, solo series de ejercicios que el día aún tiene) cuando `status !== 'in_progress'`. «Última vez»: `recentCompleted` (5 últimos terminados del día de la rutina, con series, en UNA consulta) y `lastTimeFor` (el entreno más reciente en que se hizo ESE ejercicio); el día se enseña bajo el ejercicio y cada serie en su fila (ADR 0109), no rellena campos sola y falla en silencio. `formatLocalDay` vive en `core/utils/format-date` (tracking delega). Un entreno viejo sin terminar queda `in_progress`, no se ofrece ni cuenta. Las pruebas de integración mockean además `finish`, `discard` y `recentCompleted`.
- Progreso con entrenos (`src/features/workouts` + `tracking`, T5.8, ADR 0055, sin migración): el selector de `ProgressScreen` pasa a Peso | Medidas | Entrenos (botones con `flexWrap`; no hay pestañas con rol `tab`). `workoutSessionsRepository.history(clientId)` lee los últimos `WORKOUT_HISTORY_LIMIT = 100` entrenos TERMINADOS por `local_date` y `finished_at` desc con `workout_set_logs(id)` embebido SOLO como ids (de ahí `setCount`; sin agregados de PostgREST), con el cliente explícito: la ficha del profesional (T5.10) la reutiliza. `sortWorkoutHistory` ordena por instante (no por texto) y `mayHaveOlderWorkouts` activa el aviso del tope. `WorkoutHistoryPanel` (índice de `workouts`, montado por `tracking`; `workouts` no importa de `tracking`) es una `FlashList` con el patrón del peso (`RoutineStatus` con `loadingMessage`, aviso si falla un refresco, relectura al recuperar el foco; `useFinishSession` invalida `workoutHistoryKey`). Cada fila abre `/client/workout/session/<id>`; como `plan_day_id` NO tiene clave foránea (no se puede embeber el nombre del día) y el resumen se pinta con la rutina VIGENTE, el nombre sale de `useActiveRoutine` y un día que ya no está en ella sale como «Día que ya no está en tu rutina» y NO se abre (con la rutina aún sin leer, «Entreno» y sí se abre). `useDurationText` (extraído del resumen) escribe las duraciones. Las pruebas que abren esa sección mockean `routineRepository` y `workoutSessionsRepository` (con `history`); `renderApp('/client/progress')` abre en «Hoy»: se llega con `testRouter.navigate` y se vuelve de un entreno con `testRouter.back()`.
- Plan semanal (`src/features/week`, T5.9, ADR 0056, sin migración): la pestaña «Plan» (`client/(tabs)/plan`, que sustituye al marcador `ClientPlanScreen`) enseña la adherencia de los ÚLTIMOS 7 DÍAS HASTA AYER (hoy aún no ha llegado a su hora) y los siete días de la semana de calendario (lunes a domingo) con las comidas y el entreno de cada uno; solo lectura. `buildWeek` (dominio) NO tiene reglas propias: cada fila pide a `computeAdherence` un periodo de UN día y `scheduledDayOn`, y la tarjeta es `computeAdherence` sobre los siete días (una prueba las iguala). Con una rutina por cuota ningún día «toca» y una línea da los entrenos de la semana. Cuatro lecturas: dieta (`useTodayPlan`), rutina (`useActiveRoutine`), marcas del periodo (`mealCompletionsRepository.forPeriod` → `useMealMarks`, bajo la familia que invalida marcar una comida) y días entrenados (`workoutSessionsRepository.completedDays` → `useCompletedWorkoutDays`, que invalida `useFinishSession`); rango `[hoy − 7, hoy]`; se releen al recuperar el foco. El nivel va en palabras + signo (`✓ – ✕`, ocultos al lector) + tono `feedback`, no con los tokens `adherence.*` (son para gráficos). `queryFailureCode` vive ahora en `core/query` y `formatLocalWeekday` en `core/utils/format-date`. Las pruebas que montan la zona del cliente y abren «Plan» mockean `mealCompletionsRepository.forPeriod` y `workoutSessionsRepository.completedDays`; las que necesitan una pestaña neutra usan `/client/check-in`.
- Seguimiento en la ficha del cliente (T5.10, ADR 0057, sin migración ni pgTAP nuevo): la pestaña «Progreso» (`ClientTrackingPanel` en `clients`) enseña al profesional, de SOLO LECTURA, el peso (último valor, cambio y gráfica), las medidas por tipo (selector, última medida, cambio y gráfica) y los entrenos terminados (de diez en diez, con día, duración y series; sin el nombre del día de la rutina: `workout_logs.plan_day_id` no tiene clave foránea). Son las MISMAS consultas del cliente con el id del CLIENTE (`weightHistory(clientId)`, `measurementHistory(clientId, type)`, `history(clientId)`), bajo la RLS que ya solo deja leerlas con vínculo activo (`my_client_ids()`; la cubren 026, 008 y 081). Sus hooks (`useClientWeightHistory`, `useClientMeasurementHistory`, `useClientWorkoutHistory`) usan claves del PROFESIONAL y del cliente (`['tracking', pro, 'client', cliente, …]`, `['workouts', pro, 'client', cliente, 'history']`): nunca las del cliente, así no se pisan. `clients` importa las secciones por el `index.ts` de `tracking` y `workouts` (nunca al revés). Piezas compartidas de `features/feedback`: `QueryStatus` (cargando o fallo con «Reintentar») y `useRefreshErrorToast` (relectura fallida con datos ya leídos: avisa y deja lo leído; lee `data` siempre porque `useQuery` solo rastrea lo que se lee al pintar). `WeightChart` acepta `describe` y `testID` para otras unidades; `MeasurementTypeSelector` se extrajo de `MeasurementsPanel`. Las pruebas que montan la ficha del cliente mockean `bodyMeasurementsRepository` y `workoutSessionsRepository.history`.
- Medidas (`src/features/tracking`, T5.7, ADR 0053, sin migración): los otros seis tipos de `body_measurements` (`waist`, `hip`, `chest`, `arm`, `thigh`,
  `body_fat_pct`; un valor por TIPO y día, cada uno con SU rango: 20–300, 5–100, 10–150 cm y 1–75 %; `MEASUREMENT_RANGES` repite la base y una prueba los
  fija). `bodyMeasurementsRepository.measurementHistory(userId, type)` lee UN tipo (tope 400 por tipo: mezclados, uno frecuente agotaría el tope) y
  `saveMeasurement` hace lo del peso (encola un `SyncWrite` `measurement` con SU tipo; `readHistory` es la función común de lectura con el
  peso). Claves `['tracking', cuenta, 'measurements', tipo]`: guardar actualiza al instante solo ese tipo y no invalida (ver el peso). El formulario (`measurement-form.ts`) valida el rango del
  tipo sobre el valor redondeado y el error cita el nombre y los límites; el campo del día es `domain/day-field.ts` (compartido con el peso). La pestaña
  «Progreso» tiene un selector Peso | Medidas fijo (`ProgressScreen`); `MeasurementsPanel` es UNA `FlashList` en todos los estados con el selector de tipo
  arriba (no se vuelve a montar al cambiar de tipo) y `NewMeasurementScreen`, la ruta `client/measurements/new?type=` (un tipo que no existe abre con la
  cintura). Los nombres y unidades salen de `useMeasurementText` (una clave entera cada uno); la grasa cambia en «puntos». Brazo y muslo sin lado (el enum no
  lo tiene: sería migración); sin borrar ni gráfica (la de medidas llega con T5.10). Las pruebas que abren «Progreso» mockean `bodyMeasurementsRepository`
  con los cuatro métodos si llegan a «Medidas».
- Web (ADR 0019): landing estática con Astro en `web/`, aislada de la app: su propio `package.json` y lockfile (sin workspaces),
  fuera de `tsc`, ESLint, Jest, Prettier y Metro de la raíz, y sin importar `src/` ni `shared/` (reglas `web-isolated` y
  `app-ignores-web` de `npm run deps`). Sin indexar por defecto (`noindex` y `robots.txt` cerrado): `PUBLIC_ALLOW_INDEXING=true`
  solo en el despliegue del dominio definitivo. Su CI es `.github/workflows/web.yml` (job `web-check`, solo con cambios en `web/`;
  no es un check requerido de `main`). Su identidad (colores y tipos `--ec-*` de Claude Design) vive en `web/src/styles/tokens.css`,
  sus textos en `web/src/content/landing.ts` y `npm --prefix web run contrast` (parte de su `check`) vigila el contraste AA. El
  panel web de profesionales se decide tras M4 y M8. Mientras tanto, el
  código nuevo de módulos solo nativos (cámara/galería, notificaciones, SQLite, SecureStore) va en `core/` tras un adaptador
  con `.native.ts`/`.web.ts`; `domain/`, `hooks/` y `data/` no los importan directamente.

## Reglas innegociables

1. NUNCA `service_role`/secret key en la app ni en el bundle. Solo variables `EXPO_PUBLIC_*` públicas.
2. Toda tabla nueva: RLS activado en la MISMA migración + `GRANT` explícito solo a `authenticated` (nunca `anon`) +
   tests pgTAP positivos y negativos (cross-tenant). Funciones RPC: `revoke execute … from public` + `grant` a
   `authenticated`; las `SECURITY DEFINER` auxiliares van en el esquema `private`. Sin excepciones (ADR 0012).
   Desde la migración 001, `postgres` no concede nada por defecto a los roles de la API ni EXECUTE a PUBLIC:
   `service_role` también necesita `GRANT` explícito donde lea o escriba, y una extensión nueva instalada con
   `postgres` necesita `grant execute` explícito.
3. Migraciones: solo hacia delante; NO editar migraciones ya aplicadas; una responsabilidad por migración; regenerar tipos.
4. Datos de salud: no en logs, ni en payloads de push, ni en eventos de analítica, ni en mensajes de error.
   Usa el `logger` (con lista de campos permitidos).
5. Fotos: solo vía `photo-access` (profesional) o URL firmada propia (cliente). Nunca URLs públicas.
6. Todo texto visible usa i18n (`const { t } = useTranslation()` de `@/core/i18n` para el espacio `common`; para otro, se declara
   en el hook, `useTranslation(['auth'])`, y la clave lleva el espacio: `t('auth:bootFailed.title')`, que así sale tipada). Sin cadenas literales en JSX (lo comprueba ESLint). Los textos están en
   `src/core/i18n/locales/es/<espacio>.json` (un fichero por feature, registrado en `resources.ts`), las claves están tipadas
   y `npm run i18n:check` falla con una clave usada que no existe, una definida que nada usa o un idioma sin las mismas claves.
   Sin concatenar textos: interpolación (`{{nombre}}`) y plurales (`clave_one`/`clave_other` con `count`). Los códigos de
   error son `errors:<código>` (catálogo único en `@/core/errors`).
7. Todo estilo usa tokens de `src/ui/theme`. Sin colores, espaciados ni números mágicos literales.
8. Accesibilidad: label/role/state en interactivos, objetivo táctil ≥ 48 dp, soportar fuente grande.
9. Fechas "de día" = `local_date` (YYYY-MM-DD). Decimales con `parseDecimal` (coma es-ES).
10. Sin `any`, sin `@ts-ignore` (usa `@ts-expect-error` con motivo de ≥ 10 caracteres), sin `console.*`.
    Promesas siempre esperadas o marcadas con `void` (`no-floating-promises`).

## No tocar sin ADR o permiso explícito

`supabase/migrations/*` ya aplicadas · `src/core/supabase/database.types.ts` (generado) · credenciales de `eas.json` ·
`android/` e `ios/` (generados con CNG, en .gitignore) · `.env*` · edición manual del lockfile ·
políticas RLS existentes (cambiar solo con tests nuevos) · versiones de expo/react-native/react/react-dom
(se suben por SDK con `npx expo install --fix`) · `react-dom` está fijado a la versión de `react` porque
`expo-router` lo trae como peer: no lo quites ni lo actualices por separado.

## Cómo probar

- Unit/integración: `npm test` (ficheros `*.test.ts(x)` junto al código o en `__tests__/`; nunca dentro de `src/app/`,
  porque Expo Router lo trataría como ruta). BD: `supabase test db`. Edge Functions: la lógica de cada una en `supabase/functions/<f>/__tests__/` (Jest, `npm test`; su `index.ts` lo comprueba el job `edge-check` del CI con `deno check` + `deno lint`, Deno 2.1.4, ADR 0060; si tiene `index_test.ts` al lado, `deno test` lo arranca contra servidores falsos, ADR 0081: hoy solo `send-push`; sin Deno en la máquina de desarrollo, esa prueba corre en el CI). E2E: Maestro (`e2e/`, `e2e/README.md`).
- pgTAP: cada `NNN_x.test.sql` empieza con `begin;` + `\ir support/harness.psql` y usa `pg_temp.setup_actors()` y
  `pg_temp.act_as('pro_a' | 'pro_b' | 'pro_sin_vinculo' | 'cli_a' | 'cli_b' | 'cli_sin_rol' | 'anon')` en vez de montar
  usuarios a mano (detalles en la cabecera de `supabase/tests/database/support/harness.psql`). `supabase test db`
  ejecuta como prueba todo `.sql` bajo `supabase/tests/database/`: los ficheros de apoyo llevan extensión `.psql`.
- El job `db-check` del CI hace `supabase db reset` + `supabase test db` en cada PR, incluidas las guardas estructurales
  (`099_structural_guards.test.sql`: toda tabla de `public` con RLS y al menos una política, `anon` sin ningún permiso,
  vistas `security_invoker`, `SECURITY DEFINER` solo en `private` y con `search_path` vacío). Si una guarda falla, el objeto
  infractor sale en el mensaje: corrige la migración, no la guarda.
- Un `UPDATE`/`DELETE` con `WHERE` solo ve las filas que deja ver la política de `SELECT`: para probar la política de
  edición o de borrado por separado, usa sentencias sin condición (como hace la matriz de RLS de T1.15).
- Cada tarea trae criterios de aceptación y comando de verificación: ejecútalo y pega la salida en el PR.
  No marques nada como hecho sin ejecutarlo.
- Cambios de UI: probar en el Android real con fuente grande y TalkBack al menos una vez por hito.

## Estilo de código

TypeScript estricto (`noUncheckedIndexedAccess` activo) · funciones pequeñas · código y nombres en inglés,
textos de usuario en español vía i18n · ficheros `kebab-case.ts`, componentes `PascalCase.tsx`, hooks `useX`,
repositorios `xRepository` · sin lógica de negocio en componentes (va en `domain/`) · errores como `AppError` ·
dependencias nuevas solo con justificación en el PR. Prettier manda (100 columnas, comillas simples).

## Git y commits

Trunk-based. Rama `feat|fix|chore/T4.9-descripcion-corta`. 1 tarea = 1 PR (≤ ~400 líneas). Squash merge. CI verde obligatorio.
Conventional Commits en inglés imperativo (`feat(plans): add meal reordering`, `fix(sync): retry on 401 after refresh`,
`chore(db): add index`); lo comprueba `commitlint` en el hook `commit-msg`. No usar `--no-verify`.
Cada PR enlaza la tarea y lista los comandos de verificación ejecutados.

## Flujo del agente

1. Leer la tarea y los ADR relevantes.
2. Escribir primero los tests si es dominio o RLS.
3. Implementar lo mínimo.
4. `npm run check` (+ `supabase test db` si tocaste la BD).
5. Autorrevisión con `/code-review`; para migraciones/RLS pedir revisión del agente `security-auditor`.
6. Actualizar docs/ADR si cambió una decisión.

## Entorno (Windows 11)

- Node 24, npm 11. Docker Desktop + WSL2 disponibles (para Supabase local). JDK 17 y `adb` en el PATH: pendientes (T0.5).
- iOS no se compila en local: solo en EAS (Android primero; iOS en M12).
- Las compilaciones locales de Android con Nueva Arquitectura pueden fallar por rutas largas: `LongPathsEnabled` ya está activo.

## Sistema de diseño

La estética es la de Claude Design (proyecto «evocoach Sistema» v0.1; ADR 0020, que dice también qué se desvía y qué falta).
Usa SOLO tokens semánticos de `src/ui/theme` (ADR 0006); no inventes colores ni tipografías:

- Qué es qué (ADR 0020): `bg.canvas` pantalla · `bg.surface` tarjeta · `bg.raised` hoja o menú · `bg.subtle` relleno de campos, chips y fila
  pulsada. `border.default` es el borde de un control que hay que VER (campos, casillas; ≥ 3:1) y `border.subtle` la línea fina
  decorativa (tarjetas, separadores, pestañas, botones con texto): no los intercambies. `brand.primary` es el botón y el texto de marca
  y `brand.accent` solo gráficos e iconos (anillos, barras completadas, tendencia). La profundidad es `theme.elevation`
  (ADR 0104): sombra suave en claro y un filo claro en oscuro; 1 = tarjeta, 2 y 3 = lo que flota.
- Tipografía: Space Grotesk (`display`, `numberLarge`, `title`, `heading`) e Inter (`body`, `bodyStrong`, `secondary`, `label`, `button`,
  `caption`). Cada rol lleva su CARA (`fontFamily`) y nunca `fontWeight`: con una fuente propia Android sintetizaría negrita encima.
  `display` es un número enorme, no un encabezado. Las fuentes las carga `useAppFonts()` (en `_layout.tsx`) y la pantalla de carga no
  se quita hasta tenerlas; una cara nueva = una entrada en `fontFace` y su fichero en `FONT_SOURCES` (importado por su ruta, no por el índice del paquete).
- Densidad: `Screen` y `Card` aceptan `density="client"` (aireado, por defecto) o `"pro"` (denso); la zona del profesional usa `pro`.
- Estilos: declara `const useStyles = createStyles((theme) => ({ card: { padding: theme.space[4] } }))` y, en el componente,
  `const styles = useStyles()`; mezcla roles con `...theme.typography.body`. El tema (`useTheme()`) solo existe dentro de
  `<ThemeProvider>` (ya está en `src/app/_layout.tsx`).
- ESLint prohíbe colores literales y `padding`, `margin`, `gap`, radios, `fontSize` y similares con un número distinto de 0 fuera
  de `src/ui/theme`. Un color nuevo se declara en `themes.ts` (claro y oscuro, como `#RRGGBB` o `rgba(...)`) y en
  `CONTRAST_REQUIREMENTS` (`contrast.ts`; un fondo translúcido dice sobre qué superficie con `over`) o, con su motivo, en
  `CONTRAST_EXEMPT`: la prueba de contraste (WCAG 2.2 AA) falla si falta o no cumple.
- Base visual (ADR 0104): tarjetas y filas sueltas de radio `xl` (24) SIN borde (`Card`, `RowList`, `<ListItem card>` en una `FlashList`),
  botones en píldora con `icon` opcional e iconos con `<Icon name>` (los del diseño, en `icon-paths.ts`; SIEMPRE decorativos: el significado va en
  el texto). La barra de pestañas es `FloatingTabBar` (`features/navigation`), ocupa su sitio y no tapa el contenido; una pestaña nueva necesita su
  icono en `RoleTabs.tsx`. Pendiente del diseño: resto de «Hoy» y de la ficha del cliente, fondo de puntos, animaciones, háptica y hoja inferior.
- Primitivas de `@/ui/primitives`: `Box`, `Text`, `Button`, `Input`, `Card`, `Screen`, `ScreenFooter`, `ListItem`, `Column`, `SegmentedControl` (con `Segment`), `Checkbox` y `RadioOption` (una opción de
  un grupo de las que solo se elige una; el grupo es un `Box` con `accessibilityRole="radiogroup"`). Úsalas en vez de `View`/`Text`/`Pressable` sueltos: traen
  rol, nombre y estado de accesibilidad, objetivo táctil de 48 dp y fuente escalable. Un botón exige `label`; una tarjeta pulsable,
  `accessibilityLabel` (lo comprueba el tipo). Para verlas: ruta `/dev/gallery` (solo con `__DEV__`).
- Zona segura (ADR 0047): `Screen` deduce sus lados solo, sin cabecera de navegación pone `top` y sin barra de pestañas `bottom`; no pases `edges`
  salvo por una razón (el `SafeAreaView` nativo suma las barras del sistema aunque ya las cubra la cabecera o la barra de pestañas, y en un Android real
  dejaba 90 px de más arriba y una franja de 130 px abajo). Lee dos contextos internos de `expo-router/build/react-navigation` (`screen-edges.ts`); si un
  SDK nuevo los mueve, falla `src/__tests__/screen-safe-area.test.tsx`.
- El estado nunca va solo por color (adherencia, errores): icono y texto además. Objetivo táctil: `theme.size.touchTarget.min`.
- Letra grande (ADR 0099): dos cosas en la misma fila = `<Box row wrap>` con cada una en `<Column min="text" | "field">`, que salta de línea en vez de partir las
  palabras (nunca `<Box flex={1}>` junto a un botón); `ListItem` ya lo hace. El tope de cada rol es `theme.maxFontScale` y lo pone `Text`; en una barra de alto fijo,
  `theme.maxFixedScale.bar` (`<Button oneLine>`, `useBarTitleStyle`). Campos o botones que se repiten en una pantalla llevan `accessibilityLabel` que diga de cuál son,
  empezando por el texto visible. ESLint prohíbe `Pressable`, `Text`, `TextInput`… de `react-native` en `features` y `app`.
- Animaciones: usa `theme.duration` y respeta `useReduceMotion()`.
- Logotipo e iconos (ADR 0086): la única fuente es `assets/brand/evocoach-mark.svg`; `npm run icons` (antes, `npm --prefix web ci`) dibuja los PNG de
  `assets/images/`, que no se editan a mano. Solo cambian con una build nueva. `app.json` repite colores del tema: lo vigila `__tests__/brand-icons.test.ts`.
