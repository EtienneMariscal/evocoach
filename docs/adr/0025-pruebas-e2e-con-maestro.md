# 0025 · Pruebas E2E con Maestro: flujos en `e2e/`, selectores por `testID` y comprobación estática

- **Estado**: Aceptada
- **Fecha**: 2026-12-03
- **Tarea relacionada**: T2.13 (plan §9.1 y §9.3). **El flujo NO se ha ejecutado en un móvil**: la tarea queda abierta hasta
  que `maestro test e2e/smoke-login.yaml` salga en verde (ver Consecuencias).

## Contexto

El plan fija Maestro para los 6–8 flujos E2E de Android (§9.1) y pide, en T2.13, instalarlo y dejar un flujo de humo del
acceso. Al empezar, esto es lo que había y lo que no:

- Maestro **no está instalado** en la máquina (no es una dependencia de `npm`) y `adb` **no ve ningún dispositivo**: el móvil
  del usuario (POCO X4 Pro 5G, Android 13) solo se conecta cuando él lo hace y no hay emulador (T0.5 solo preparó JDK y `adb`).
- El único build instalable es el cliente de desarrollo (`expo-dev-client`), que abre su propio lanzador antes de la app. Expo
  recomienda para E2E un build específico (APK con perfil `e2e-test`), sin lanzador, pensado para emulador y Expo Workflows.
- La documentación de Maestro (leída hoy) dice: instalación nativa en Windows (zip + `PATH`, Java 17+), `testID` de React
  Native = `id` de Maestro, selectores de texto como expresiones regulares, `setAirplaneMode` solo en Android y `--device` para
  elegir dispositivo. NO dice si el texto casa con `accessibilityLabel` en Android.
- Hay tres sitios donde un flujo se desfasa en silencio sin que ningún otro test falle: un texto de i18n que cambia, un
  `testID` que se quita y la semilla de usuarios.

## Decisión

1. **Los flujos viven en `e2e/`** (no en `.maestro/`, que es el nombre de la guía de Expo): un fichero por flujo, y los pasos
   reutilizables o específicos de un tipo de build en `e2e/subflows/`. Todos usan el `appId` de la variante `development`
   (`app.evocoach.dev`). `npm run e2e` lanza el flujo de humo; cuando haya más flujos pasará a lanzarlos todos.
2. **Selectores por `id` (= `testID`) para campos y botones**, por texto para lo que lee la persona. Los `testID` del acceso
   son `login-email`, `login-password` y `login-submit`. Un `testID` es un identificador, no texto visible: va como literal o
   como plantilla (`consent-${purpose}`); la prueba estática no reconoce los que salen de una constante o de un spread.
3. **El flujo de humo** (`smoke-login.yaml`) arranca con `clearState`, espera «Inicia sesión», entra con `cli-sin-rol` (de
   `supabase/seed.sql`, sin rol) y comprueba que llega al primer paso del alta («¿Cómo vas a usar evocoach?»). Contra Supabase
   LOCAL con la semilla; nunca contra staging con datos reales. Usuario y contraseña van en el `env` del flujo (valen solo en
   local) y se pueden sobrescribir con `-e`.
4. **Cliente de desarrollo o build independiente con el mismo flujo**: si aparece el lanzador («Development servers»), un
   subflujo abre el paquete de Metro por el esquema de la variante; si no aparece, se salta. Así el flujo sirve hoy (cliente de
   desarrollo + Metro por USB) y mañana (build de pruebas) sin cambios. El perfil `e2e-test` de `eas.json` y su build NO se
   crean aquí: gastan cuota de EAS (ADR 0013) y no hay dónde ejecutarlos todavía (CI, T10.4).
5. **Una prueba de Jest vigila lo que se puede comprobar sin móvil** (`__tests__/e2e-flows.test.ts`, que usa `yaml` como
   dependencia de desarrollo): cada texto de un flujo coincide, como expresión regular de texto completo (igual que Maestro),
   con algún texto de `src/core/i18n/locales/es`; cada `id` existe como `testID` en `src/`; los subflujos llamados existen; el
   `appId` es el de `development`; y usuario y contraseña son los de la semilla. Los textos de `subflows/` (interfaz del cliente
   de desarrollo, no nuestra) y lo que va tras `when:` se excluyen. Se comprobó con 8 mutaciones (texto sin tilde, `?` sin
   escapar, `testID` con errata, contraseña y correo distintos, `appId` sin `.dev`, subflujo inexistente, `testID` quitado del
   código): todas detectadas.
6. **Maestro es una herramienta de la máquina**, no del proyecto: `e2e/README.md` explica cómo instalarlo en Windows y cómo
   ejecutar. No se añade a `package.json` ni a `npm run check`.

## Alternativas descartadas

| Opción                                                                       | Por qué no                                                                                                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Carpeta `.maestro/` (la de las guías de Expo)                                | El plan, `CLAUDE.md` y el script `e2e` ya hablan de `e2e/`; Maestro acepta cualquier ruta.                                                  |
| Buscar los campos por su etiqueta («Correo electrónico»)                     | Pulsar la etiqueta no enfoca el campo y no está comprobado que el texto case con `accessibilityLabel` en Android; el `id` sí está documentado. |
| Crear ya el perfil `e2e-test` y lanzar el build en EAS                       | Gasta cuota (15 builds Android) sin poder ejecutar el flujo después; se hará cuando haya un sitio donde correrlo (CI o el móvil conectado).  |
| Flujo específico para el cliente de desarrollo y otro para el build          | Dos copias del mismo flujo se desfasan; el subflujo condicional cubre los dos casos.                                                        |
| Instalar Maestro desde el repositorio (descarga en un script o `postinstall`) | Descarga y ejecuta un binario de GitHub en cada máquina y en el CI sin que nadie lo decida; es una instalación manual y consciente.         |
| Probar la semilla contra staging                                             | Los usuarios `@evocoach.test` no existen allí y nunca se cargan en alojado (`--include-seed` prohibido).                                    |

## Consecuencias

- **Sin verificar**: ni la instalación de Maestro ni el flujo se han ejecutado (sin Maestro y sin dispositivo en esta sesión).
  El criterio del plan, «`maestro test e2e/smoke-login.yaml` verde», sigue pendiente. Lo más probable que haga falta ajustar al
  primer intento: el título «Development servers» con el que el flujo reconoce el lanzador (va tras `when:`, que la prueba
  estática no comprueba), el enlace con el que el lanzador del cliente carga Metro
  (`evocoach-development://expo-development-client/?url=…` está escrito de memoria, no de la documentación leída), el botón
  «Continue» del aviso del menú del cliente, `hideKeyboard` y los tiempos de espera. Además, el cliente de desarrollo instalado en el móvil es anterior a Sentry y a `expo-network`: hay que
  reconstruirlo (cuota de EAS, permiso del usuario) para que la app arranque con el paquete actual.
- **Sin ejecución automática**: el CI solo corre la prueba estática. Los flujos E2E en CI (EAS Workflows o Maestro Cloud) y el
  modo avión para el flujo offline (T6.12) siguen pendientes de T10.4 y T6.12; para este último, `setAirplaneMode` existe solo
  en Android y su comportamiento en el móvil real está sin probar.
- **`npm run e2e` lanza un solo flujo** (`e2e/smoke-login.yaml`): un flujo nuevo no se ejecuta con el script hasta que se
  añada. Cuando haya varios (T3.6, T4.18) el script pasará a lanzar todos los de `e2e/`, sin los subflujos. La prueba estática
  sí revisa todos los flujos de `e2e/` desde el primer día.
- **Coste de cambiar un texto o un `testID`**: ahora falla `npm test` si un flujo lo usa; hay que cambiar el flujo en el mismo
  PR. A cambio, no se descubre meses después en una ejecución en el móvil.
- **Reversible**: si Maestro no sirve (p. ej. el cliente de desarrollo lo bloquea), los flujos son YAML pequeños y los
  `testID` siguen valiendo para cualquier otra herramienta (Detox, Appium).
