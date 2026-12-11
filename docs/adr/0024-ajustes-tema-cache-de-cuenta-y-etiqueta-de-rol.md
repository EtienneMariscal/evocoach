# 0024 · Ajustes: tema guardado en el dispositivo, caché vaciada al irse la cuenta y etiqueta de rol en los registros

- **Estado**: Aceptada
- **Fecha**: 2026-12-03
- **Tarea relacionada**: T2.12 (cierra lo que dejaron abierto el ADR 0017, «ajustes provisionales», y el ADR 0021, «falta la
  etiqueta de rol»). Probado con pruebas automáticas; NO en un Android real (ver Consecuencias).

## Contexto

Las pestañas de ajustes de cada zona eran un marcador de posición con un botón de «Cerrar sesión» (ADR 0017). T2.12 pide los
ajustes de verdad (idioma, tema, cerrar sesión) con un criterio: **cerrar sesión limpia la caché**. Hay tres cosas que no estaban
decididas:

- **Dónde se guarda el tema.** `ThemeProvider` ya acepta una preferencia inicial y avisa de los cambios (ADR 0020), pero la
  persistencia la ponía «quien monte el proveedor» y todavía no había almacenamiento de preferencias del dispositivo.
- **Qué significa «limpiar la caché».** Hoy la caché es la de TanStack Query en memoria (la de disco llega en T6.7). Si la
  siguiente persona que use el móvil pudiera ver lo que leyó la anterior, sería una fuga de datos de salud.
- **El rol en los registros.** El plan (§12) pide la etiqueta `role` en Sentry; el ADR 0021 la dejó para cuando hubiera forma de
  leer el rol.

## Decisión

1. **Una pantalla de ajustes para las dos zonas** (`src/features/settings`, `SettingsScreen` con `density="pro" | "client"`). Tres
   bloques: **Apariencia** (tema: «Igual que el dispositivo», «Claro», «Oscuro»), **Idioma** y **Cuenta** (con qué correo se ha
   iniciado la sesión y «Cerrar sesión»). Las rutas `src/app/{professional,client}/(tabs)/settings.tsx` importan de
   `@/features/settings`; los textos están en `settings.json` y salen de `navigation.json`. Con `__DEV__` siguen los enlaces a la
   galería y a la comprobación de Sentry.
2. **El tema se guarda en el dispositivo, no en la cuenta.**
   - Almacén: `expo-secure-store` (ya es dependencia desde T2.4), detrás de un adaptador mínimo `core/storage/device-preferences`
     (`readDevicePreference` / `writeDevicePreference`, claves cerradas con prefijo `evocoach.pref.`). Una preferencia nueva del
     dispositivo = una clave más en `DevicePreferenceKey`.
   - Se lee UNA vez al arrancar (`useStoredThemePreference`) y `_layout.tsx` no monta el árbol hasta tenerla (un
     `getItemAsync`, milisegundos, con la pantalla de carga nativa todavía puesta): así no hay destello del tema equivocado.
     Se escribe en cada cambio (`ThemeProvider.onPreferenceChange` → `saveThemePreference`), sin botón de guardar.
   - Un valor que no es una de las tres opciones (almacén corrupto o de otra versión) se trata como «no hay nada» y vale
     `system`. Si el almacén falla al leer o al escribir, la app sigue con el valor por defecto o con el elegido solo durante
     esa sesión y lo registra con `logger.warn` (sin datos).
   - **Sobrevive al cierre de sesión a propósito**: el tema es una preferencia del móvil, no un dato de la persona, y las
     pantallas de acceso ya deben verse con él.
3. **El idioma es solo informativo.** Mientras la app esté únicamente en español, «Idioma» enseña «Español» sin poder cambiarlo.
   El selector (con `RadioOption`) llega con el segundo idioma (fase 2: catalán e inglés).
4. **Primitiva nueva `RadioOption`** (`@/ui/primitives`): una opción de un grupo de las que solo se elige una. Rol `radio` con
   `accessibilityState.checked`, fila entera como objetivo táctil (≥ 48 dp), la elegida se ve por el punto Y por el borde (nunca
   solo por color). El grupo es un contenedor con `accessibilityRole="radiogroup"` que NO es accesible por sí mismo (si lo fuera,
   TalkBack lo leería como un solo bloque). No añade colores: usa `border.default`, `brand.primary` y `border.focus`.
5. **Se vacía la caché de consultas cuando se va la cuenta** (`useClearQueriesOnAccountChange`, en `features/auth`, llamado por
   `AppNavigator`). Dispara cuando el id de la cuenta pasa de una cuenta a «ninguna» o a otra y hace `queryClient.clear()`
   (consultas y mutaciones).
   - Se engancha al CAMBIO DE SESIÓN, no al botón: así cubre también la sesión que caduca, el cierre desde otro dispositivo y el
     paso directo de una cuenta a otra, no solo el botón de ajustes.
   - No hace nada al entrar (de «sin sesión» a una cuenta: la caché ya se vació al salir), ni al renovarse el token (el id no
     cambia), ni al restaurar la sesión guardada al arrancar (`SessionGate` no monta el árbol hasta saberla).
   - Se llama ANTES de `useAppAccess` en `AppNavigator`: su efecto corre antes que el de las consultas de la cuenta nueva y no
     borra lo que esta empieza a pedir.
   - Las consultas de la pantalla de acceso (sin datos) se vuelven a crear solas tras vaciar: lo que no puede quedar es nada
     con datos de la cuenta anterior (comprobado en la prueba de `settings`).
6. **`useSignOutAction` pasa de `navigation` a `auth`.** Lo usan ahora dos features (ajustes y el ancla de acceso) y cerrar
   sesión es de la feature de acceso; `settings` y `navigation` lo toman de `@/features/auth`.
7. **Etiqueta `role` en Sentry**, sin asociar nunca a la persona.
   - `core/logging/context.ts` (TS puro): `setLogContext({ role })`, `getLogContext()` y `addLogContextListener()`. Solo avisa si
     algo cambia y un destino que falla no rompe nada. El rol es un conjunto cerrado (`professional` | `client`): una etiqueta
     técnica, no un dato personal.
   - `core/logging/sentry/context.ts` lo traduce a `Sentry.setTag('role', …)` (sin rol quita la etiqueta) y `monitoring.ts` lo
     registra tras `initSentry`, aplicando también el rol que ya estuviera fijado. `scrubTags` lo deja pasar (forma de
     identificador). No se llama a `setUser`.
   - Quien anota el rol es `AppNavigator` (`useReportRoleToLogs`), a partir de la zona (`roleForLogs`, dominio puro):
     `professional`/`client` → su rol; acceso y alta → sin rol; carga y fallo de lectura → no cambia nada (no parpadea).

## Alternativas descartadas

- **`@react-native-async-storage/async-storage` o MMKV para las preferencias.** Una dependencia nativa más (el plan ya descartó
  MMKV, §3.1) para guardar tres palabras. `expo-secure-store` ya está, es asíncrono y no pide build nuevo.
- **SQLite (`expo-sqlite`).** Llega con la outbox (T6.2) y es POR USUARIO (`evocoach-{userId}.db`); el tema es del dispositivo y
  tiene que leerse antes de saber quién es la persona.
- **Guardar el tema en el perfil de Supabase.** Sería por cuenta, exigiría red y no serviría en las pantallas de acceso.
- **Vaciar la caché solo en el manejador del botón.** No cubre la sesión caducada, el cierre remoto ni A → B.
- **`removeQueries` por prefijo de cuenta** (las claves ya llevan la cuenta, ADR 0023). Dejaría en memoria lo de otras cuentas
  hasta que el recolector lo borrase y exige acordarse de cada familia de claves nueva; `clear()` es más simple y más seguro.
- **`Sentry.setUser({ id })` para tener «quién» y «rol» juntos.** El id es un identificador de una persona con datos de salud: el
  ADR 0021 prohíbe asociar la sesión.
- **El rol leído dentro de `core/logging`.** `core` no puede depender de `features`; por eso el contexto es un dato que la app
  fija, no algo que el registro lea.

## Consecuencias

- Sin comprobar en un Android real: que el tema elegido sobreviva a matar la app y a reiniciar el móvil, que TalkBack lea las
  tres opciones como botones de opción con su estado y sin leer el grupo como un bloque, y que Ajustes aguante la fuente al
  máximo. Las pruebas automáticas cubren el repositorio, el hook, la pantalla en las dos zonas, la persistencia (con el almacén
  simulado), el vaciado de la caché y la etiqueta de rol.
- La etiqueta `role` no se ha visto en un Sentry real (sigue pendiente el DSN de la UE y un cliente de desarrollo nuevo, T2.10).
  `Sentry.setTag` forma parte del mismo SDK, así que no añade nada al build pendiente.
- El arranque espera a leer el tema antes de montar el árbol, con un tope de 3 s (`STORED_THEME_TIMEOUT_MS`): si
  `expo-secure-store` no contesta (un Keystore bloqueado), se arranca con `system` y una respuesta tardía se ignora; ante un error
  rechaza y también se usa `system`. La lectura de la sesión (ADR 0014) sigue sin ese tope.
- **Pendiente para quien añada más almacenamiento por cuenta**: la caché de consultas persistida (T6.7, hecha: se borra al irse la
  cuenta, ADR 0002) y la base local de la outbox (T6.2, T6.10: cierre de sesión con pendientes) tendrán que vaciarse o aislarse por su
  lado; este ADR solo cubre la memoria. El borrador del alta ya se vacía con `useDiscardDraftWhenFinished` (ADR 0016).
- `renderApp` (`src/testing/render-app.tsx`) guarda el tema como la app real, pero arranca siempre en `system`: no lee el almacén.
  Una prueba que pulse el tema debe simular `@/core/storage/device-preferences`.
