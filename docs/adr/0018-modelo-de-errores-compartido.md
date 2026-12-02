# 0018 · Un catálogo único de errores, `AppError` y límites de error por zona

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: T2.9 (la comprobación del aviso y de la pantalla de error en un Android real con TalkBack queda
  pendiente, ver Consecuencias)

## Contexto

Al terminar T2.7 había dos traductores de errores independientes: `classifyAuthError` (acceso) con su propia lista de códigos y
`classifyRpcError` / `classifyResultError` / `OnboardingError` (alta) con otra. Cada feature nueva iba a añadir un tercero.
Además de repetirse, tenían huecos: nada distinguía un 5xx de un error desconocido, un fallo de RLS de una sesión caducada
(ambos son `42501`), ni qué se puede reintentar. El plan (§3.6) pide un `AppError` con `code`, `kind`, `userMessageKey`,
`retryable` y `cause`, reintentos solo para red y 5xx, un `ErrorBoundary` por grupo de rutas y avisos («toasts») para los
errores recuperables.

Restricciones del repositorio que condicionan el diseño: `domain/` solo puede importar `domain/` y las partes puras de `core`;
`core/` no puede importar `ui/` ni features; `src/ui` no puede importar `core` (salvo `core/utils`); y la regla 4 de
`CLAUDE.md` (sin datos de salud en logs ni mensajes de error). En una base de datos, el mensaje de una restricción repite la
fila entera, con el nombre de la persona.

## Decisión

1. **Un catálogo** (`src/core/errors/catalog.ts`): cada código de la app (`unknown`, `network`, `forbidden`, `invitation_expired`,
   `invalid_credentials`…) lleva su tipo (`kind ∈ network | auth | forbidden | not_found | conflict | validation |
   rate_limited | server | unknown`) y si es pasajero (`retryable`: solo `network` y `server`). El texto de cada uno es
   `errors:<código>`; una prueba exige que el catálogo y `errors.json` tengan exactamente los mismos códigos (el análisis
   estático de `i18n:check` no ve las claves compuestas). Un código nuevo se añade en esos dos sitios y en ninguno más.
   `auth` significa solo «la sesión falta o caducó» (hay que volver a entrar); unas credenciales malas son `validation`.
2. **`AppError`** (`extends Error`) para lo que se lanza (consultas de TanStack Query): `code`, `kind`, `retryable`,
   `userMessageKey` y `cause`. Para lo que se devuelve («bien o fallo» de una acción: `AuthResult`, `OnboardingOutcome`) el
   resultado lleva el `AppErrorCode`, que es serializable y comparable. Las dos formas usan el mismo catálogo.
3. **`mapSupabaseError(error): AppError`** traduce, por estructura y sin importar `supabase-js`, lo que lanza o devuelve Auth,
   PostgREST, Storage, Edge Functions o un `fetch` roto. Orden: un mensaje que ES un código del catálogo (las RPC lanzan
   `raise exception 'forbidden'`) → un código de Auth → el nombre de la clase → el código de PostgREST (`PGRST…`) o SQLSTATE →
   el estado HTTP → un fallo de `fetch`; lo demás es `unknown`. `42501` se resuelve por su mensaje: «row-level security» es
   `forbidden` (hay sesión y la política rechaza) y cualquier otro es `auth` (rol `anon`, sin sesión). `mapResultError` hace lo
   mismo con el `error` de un `{ok:false}` y `toAppError` acepta además un código suelto.
4. **Nunca se conserva ni se repite el mensaje del servidor.** `message` del `AppError` es el código; `cause` es un descriptor
   (`source`, `name`, `code`, `status`) con solo identificadores inocuos (`/^[A-Za-z0-9_]{1,40}$/`), nunca `message`,
   `details` ni `hint`. Esto es lo único que el logger y Sentry (T2.10) podrán recibir de un error. Una prueba lo comprueba con
   un error cuyo mensaje, `details` y `hint` llevan un nombre.
5. **`core/errors` es TypeScript puro** y no importa nada fuera de sí mismo (regla `core-errors-pure` de dependency-cruiser), por
   lo que `domain/` puede usarlo (se amplió `domain-no-infra` a `core/errors`). `AuthResult` y `OnboardingOutcome` siguen en
   `domain/`, con `AppErrorCode`; desaparecen `classifyAuthError`, `classifyRpcError`, `classifyResultError`, `OnboardingError`,
   `AuthErrorCode` y `OnboardingErrorCode`. Los repositorios convierten con `mapSupabaseError(...).code`; el del alta además
   reduce `validation` a `invalid_onboarding`, que tiene su propio texto.
6. **Reintentos** (`shouldRetry`, `retryDelay`, en el `QueryClient`): solo lo pasajero (`retryable`), máximo 2 reintentos, espera
   exponencial de 1 s con tope de 30 s y «jitter» (entre la mitad y el total). Nunca un 4xx, la RLS ni un error de negocio.
   `shouldRetry` también reconoce un error que no es `AppError` (un `fetch` roto lanzado por `throwOnError`). Las mutaciones no
   se reintentan: las que importan pasan por la outbox (T6.3).
7. **`ErrorBoundary` por zona, con la API estable de Expo Router.** Cada zona (`(auth)`, `(onboarding)`, `professional`, `client`)
   exporta `ErrorBoundary` desde su `_layout.tsx` (reexportado de la feature `feedback`): si una pantalla falla al pintarse, la
   zona entera se sustituye por `ErrorScreen` (texto del código, nunca el mensaje; «Reintentar» vuelve a montar la ruta). La
   raíz exporta `RootErrorBoundary`, que envuelve su propio `ThemeProvider` porque el de la raíz está dentro de lo que falló. No
   se usa `unstable_settings.screenErrorBoundary` (conservaría la barra de pestañas) por ser inestable; se revisará cuando no lo
   sea.
8. **Avisos («toasts»).** `useToast().showError(error, { onRetry })` y un único aviso a la vez (el nuevo sustituye al anterior).
   Solo lleva la CLAVE `errors:<código>`, nunca texto libre. Un aviso sin acción desaparece a los 8 s (largo a propósito, WCAG
   2.2.1), salvo con un lector de pantalla activo (`useScreenReaderEnabled`), que lo deja hasta que se cierra; uno con
   «Reintentar» —que solo se ofrece si el error es `retryable`— también se queda hasta que se cierra. `ToastHost`, en
   la raíz, mantiene siempre montada una región viva vacía y le añade el aviso, que es lo que hace que el lector de pantalla
   lo anuncie. Primer uso real: cerrar sesión (`useSignOutAction`, en `navigation`) avisa si falla.
9. **La pantalla de error y los avisos viven en la feature `feedback`, no en `core/errors`.** El plan (§3.2) los situaba en
   `core/errors`, pero necesitan las primitivas de `src/ui` y el i18n, que `core` no puede importar. `core/errors` queda con lo puro.

## Alternativas descartadas

- **Un `AppError` por feature (el estado de partida).** Cada feature repetiría su tabla de SQLSTATE y de códigos de Auth, y
  una diferencia entre ellas (la misma sesión caducada tratada como `auth` en una y `unknown` en otra) no la vería ninguna
  prueba.
- **Que los resultados lleven el `AppError` entero en vez del código.** Obliga a comparar objetos en las pruebas, a mantener la
  `cause` viva en el estado de los formularios y a decidir su serialización para la outbox. El código basta: el tipo y el
  reintento se deducen del catálogo (`errorKindOf`, `isRetryableCode`).
- **Mapear según el estado HTTP primero.** `supabase-js` no devuelve el estado de PostgREST en el error y, para Auth, el mismo
  400 es credenciales malas, correo sin verificar o contraseña débil: el código manda y el estado es el último recurso.
- **Un aviso global desde la caché de consultas** (`QueryCache.onError`). Convertiría en aviso cada fallo de cada consulta,
  incluidos los que la pantalla ya muestra en línea. Se decidirá consulta a consulta cuando haya consultas (T2.11).
- **`ErrorBoundary` propio como clase de React.** Expo Router ya envuelve cada ruta que exporta `ErrorBoundary` y da `retry`.

## Consecuencias

- Las features nuevas no escriben traductores de errores: llaman a `mapSupabaseError` en el repositorio, devuelven `AppErrorCode`
  o lanzan `AppError`, y la UI enseña el texto de `errors:<código>`. Un código nuevo exige su texto (prueba del catálogo).
- Cambios de comportamiento respecto a T2.6/T2.7: un código de Auth desconocido con estado 5xx es `server` (antes `unknown`); un
  `XX000` o un `PGRST0xx` es `server` (antes `unknown`); un `fetch` roto lanzado como excepción es `network` (antes `unknown`);
  una RLS que rechaza con sesión es `forbidden` (antes `auth`); un error sin código que no parece un `fetch` roto es `unknown`
  (antes, sin código era `network`: `postgrest-js` devuelve `''` cuando el `fetch` falla, y eso sigue siendo `network`). Ningún
  texto cambió.
- Sin comprobar en un Android real: la pantalla de error y el aviso con TalkBack y fuente grande (CLAUDE.md pide hacerlo una vez
  por hito) y el anuncio del aviso por la región viva.
- T2.10 (logger y Sentry) engancha el registro del fallo en `ErrorBoundary` (un efecto) y en el logger a partir de `cause`;
  T2.11 decide qué consultas avisan; las Edge Functions (T7.3) añadirán su lectura del `{error:{code}}` del cuerpo de la
  respuesta (hoy solo se usa el estado HTTP).
