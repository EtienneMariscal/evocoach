# 0023 · Consultas: claves por cuenta, red del dispositivo y qué se registra y qué se avisa

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: T2.11 (resuelve lo que dejaron abierto el ADR 0016, el 0018 y el 0021; el criterio «una consulta se
  pausa sin red y se reanuda» está probado con pruebas automáticas, pero NO en un Android real: falta el cliente de desarrollo
  nuevo, ver Consecuencias)

## Contexto

Hasta T2.10 el `QueryClient` solo traía la política de reintentos (ADR 0018) y había una única consulta (el estado del alta,
ADR 0016). Tres cosas estaban pendientes y se habían aplazado a T2.11:

- **Las claves** eran arrays escritos a mano (`['onboarding', 'state', userId]`), sin una regla común.
- **La red**: en React Native TanStack Query cree que siempre hay conexión, porque solo escucha los eventos `online`/`offline`
  del navegador, que no existen en la app. Una consulta sin red falla sin esperar a la red.
- **Qué consultas avisan y cuáles se registran** (ADR 0018: «se decidirá consulta a consulta»; ADR 0021: «se decide consulta a
  consulta en T2.11»).

## Decisión

1. **Claves por feature y por cuenta** (`userQueryKeys(feature)`, `@/core/query`). Toda clave de datos de una persona es
   `[feature, cuenta, recurso, ...parámetros]`. La feature va primero (invalidar todo lo suyo), la cuenta segunda (invalidar lo de
   una cuenta; dos cuentas nunca comparten consulta) y cada nivel es prefijo del siguiente. Cada feature crea su familia una vez y
   sus hooks la usan; no se escriben arrays a mano en las pantallas. La clave del alta pasa a `['onboarding', userId, 'state']`.
2. **`onlineManager` conectado a `expo-network`** (`startOnlineManager()`, una vez en el `_layout` raíz, antes del primer render).
   Se elige `expo-network` y no `@react-native-community/netinfo` (lo que decía el plan) porque es el módulo de Expo, TanStack Query
   documenta su uso con `onlineManager` y no hace falta config plugin (los permisos de red los añade solo).
   - Solo `isConnected === false` cuenta como «sin red»; `undefined` (el sistema no lo sabe) cuenta como con red.
   - **No se usa `isInternetReachable`**: en Android es `false` en una red que el sistema no ha validado (un portal cautivo, una
     VPN lenta) aunque nuestro servidor sí conteste, y pausaría toda la app. Que haya conexión no garantiza que el servidor
     responda: eso lo cubren los reintentos y los errores `network`.
   - Cada montaje lee otra vez el estado del sistema (TanStack suelta y vuelve a pedir el listener cuando se queda sin
     suscriptores y mientras tanto se pierden eventos); un evento que llega antes de esa lectura gana a la lectura.
3. **Consultas `offlineFirst`**: el primer intento se hace SIEMPRE, aunque el sistema diga que no hay red (puede equivocarse); si
   falla por la red, el reintento espera a que vuelva y sigue solo. Con `networkMode: 'online'` ni siquiera se intentaría. Esto
   es también lo que pedía el plan (§3.1) y lo que necesitará la caché persistida (T6.7).
4. **Una consulta sin datos que espera la red es un error de red, no «cargando»** (`isWaitingForNetwork`: `data` vacío y
   `fetchStatus: 'paused'`). Sin esto la pantalla vería `status: 'pending'` y se quedaría cargando sin fin con el móvil sin
   conexión, que es una regresión respecto a antes de conectar el `onlineManager` (entonces fallaba tras los reintentos y el
   ancla de acceso enseñaba su error con «Reintentar»). `useOnboardingState` ya lo aplica; toda consulta nueva que bloquee una
   pantalla hace lo mismo.
5. **Escrituras `networkMode: 'always'`**: una acción online del profesional (el constructor de planes) sin red falla enseguida con
   `network` y «Reintentar», en vez de quedar pausada con un indicador de carga sin fin. Las escrituras del cliente que no pueden
   perderse no pasan por aquí: van por la outbox (T6).
6. **Registro de fallos de consulta** (`QueryCache.onError` → `logQueryError`): se llama UNA vez por consulta que falla del todo
   (tras los reintentos) y registra solo código y tipo, nunca la clave ni el mensaje original. Nivel según el tipo:

   | Tipo | Nivel | Por qué |
   | --- | --- | --- |
   | `network` | `debug` (solo consola de desarrollo) | estar sin red es lo normal en un móvil; la pantalla ya lo enseña |
   | `auth`, `forbidden`, `not_found`, `conflict`, `validation`, `rate_limited` | `warn` (miga de pan) | pueden señalar una sesión rota, una RLS mal puesta o un contrato roto, pero no avisan por sí solos |
   | `server`, `unknown` | `error` (evento en Sentry) | algo falló que no debería |

7. **Quién avisa a la persona: la pantalla, nunca la caché.** No hay aviso global (ADR 0018 lo descartó). Regla para quien escriba
   una pantalla con consultas:
   - Carga inicial fallida (sin datos): estado de error EN LA PANTALLA con «Reintentar» (patrón de `useOnboardingState`).
   - Refresco fallido con datos ya en pantalla: un aviso (`useToast().showError`) con «Reintentar» solo si es
     `retryable`. *(Corregido en T10.3, ADR 0095: este punto excluía `network`, pero quien refresca sin red también tiene que saber
     que ve datos viejos. Lo hace `useRefreshErrorToast`.)*

## Alternativas descartadas

- **`@react-native-community/netinfo`.** Es lo que nombraba el plan y funciona igual, pero es una dependencia de terceros donde
  Expo ofrece un módulo propio; las dos exigen un build nuevo del cliente de desarrollo.
- **`isInternetReachable` para decidir «sin red».** Ver 2: pausaría la app entera en redes que sí llegan al servidor.
- **`networkMode: 'online'` (el valor por defecto de TanStack).** No hace ni el primer intento sin red: depende al cien por cien de
  que el estado del sistema sea correcto, y un falso «sin red» dejaría la app parada.
- **Un aviso global desde `QueryCache.onError`.** Ya descartado en el ADR 0018 (avisaría también de lo que la pantalla muestra en
  línea). Aquí solo se registra.
- **`focusManager` con `AppState` ahora.** Sin ninguna pantalla que lo use sería código muerto: `refetchOnWindowFocus` sigue en
  `false` y se activa, con su `focusManager`, en la primera pantalla que quiera refrescar al volver a primer plano (T5/T8).
- **Un `MutationCache.onError` equivalente.** Las acciones de escritura devuelven su resultado con el código (`AuthResult`,
  `OnboardingOutcome`) y quien las llama decide; no hay `useMutation` todavía. Se revisará con el constructor de planes (T4).

## Consecuencias

- Dependencia nueva: `expo-network ~58.0.6` (módulo nativo, incluido en Expo Go). Cambia la huella nativa: **hace falta un build
  nuevo del cliente de desarrollo** (cuota de EAS, ADR 0013; el mismo que ya pide el SDK de Sentry, T2.10). Con el cliente
  viejo, el código nuevo falla al arrancar con «Cannot find native module 'ExpoNetwork'»: no es un fallo de la app, es el aviso
  de que toca reconstruir. Si el módulo existe pero lanza al leer o suscribirse, la app sigue (en línea) y lo registra.
- Sin comprobar en un Android real: modo avión al arrancar y al volver a conectar (que el ancla de acceso enseñe el error de red y se
  recupere sola), el cambio Wi-Fi ↔ datos, y que `expo-network` devuelva `isConnected` coherente en el dispositivo. Las pruebas
  automáticas cubren el `onlineManager`, la pausa y la reanudación de una consulta, y el hook del alta, con `expo-network`
  simulado.
- Límite que sigue en pie (ADR 0017): un arranque en frío sin red y sin el estado del alta en memoria enseña el error de red del
  punto 4 hasta que vuelve la conexión. La caché persistida (T6.7, hecha: ADR 0002) lo resuelve; por ella el `gcTime` por defecto del
  cliente pasó de 5 minutos a `QUERY_CACHE_MAX_AGE_MS`.
- La clave del alta cambia de forma (`['onboarding', userId, 'state']`): solo vive en memoria, así que no hay migración.
