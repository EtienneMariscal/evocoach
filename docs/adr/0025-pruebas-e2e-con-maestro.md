# 0025 · Pruebas E2E con Maestro: flujos en `e2e/`, selectores por `testID` y comprobación estática

- **Estado**: Aceptada
- **Fecha**: 2026-12-03
- **Actualización (T10.4, 2026-12-27)**: los flujos ya se ejecutan, cada noche y en un emulador (ADR 0098). Lo que este documento da por «sin ejecutar» o
  «lo más probable que haya que ajustar» es de antes; lo que hubo que ajustar está allí.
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
   (`es.evocoach.dev`). `npm run e2e` lanza el flujo de humo; cuando haya más flujos pasará a lanzarlos todos.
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
- **`npm run e2e` lanza todos los flujos de `e2e/`** (`maestro test e2e`: los de esa carpeta, sin entrar en `subflows/`).
  Con T2.13 lanzaba solo `smoke-login.yaml`; con el segundo flujo (T3.6) pasó a lanzar la carpeta, y la prueba estática exige
  que el script siga lanzando todos los flujos de entrada. La prueba estática revisa todos los flujos desde el primer día.
- **Coste de cambiar un texto o un `testID`**: ahora falla `npm test` si un flujo lo usa; hay que cambiar el flujo en el mismo
  PR. A cambio, no se descubre meses después en una ejecución en el móvil.
- **Reversible**: si Maestro no sirve (p. ej. el cliente de desarrollo lo bloquea), los flujos son YAML pequeños y los
  `testID` siguen valiendo para cualquier otra herramienta (Detox, Appium).

## Actualización (T3.6, 2026-12-03): el flujo de invitar y canjear

T3.6 añade `e2e/invite-redeem.yaml` (plan §9.3, flujo 2) y dos subflujos (`subflows/sign-in.yaml` y `subflows/sign-out.yaml`).
**Tampoco se ha ejecutado en un móvil** (sin Maestro ni dispositivo en la sesión): el criterio del plan, «Flujo E2E verde»,
queda abierto igual que el de T2.13. Lo que se decidió:

- **Parte de una base recién sembrada.** El rol se fija una sola vez, así que el flujo da de alta a `pro-a` y a `cli-a` (usuarios
  sin rol de la semilla) por la propia interfaz, y antes de cada ejecución hay que hacer `npx supabase db reset`. Se descartó
  poner roles y vínculos en `supabase/seed.sql`: el arnés pgTAP los crea por su cuenta y duplicaría filas, y el flujo dejaría de
  probar el alta. Se descartó también crear usuarios nuevos en cada ejecución: exige leer el código del correo (Mailpit) desde el
  flujo.
- **Recorre los dos lados**: profesional (alta, crear invitación, copiar el código con `copyTextFrom`) → cliente (alta con ese
  código, «Tu profesional») → profesional (ve al cliente en su lista). El canje ocurre al terminar el alta; el canje desde
  «Introducir mi código» (`redeem_invitation` suelto) y desvincular (un `Alert` nativo) se dejan fuera: los cubren Jest y
  pgTAP (`015_invitation_journey.test.sql`) y no se arriesga un selector del `Alert` sin poder ejecutarlo.
- **`testID` nuevos**: `invitation-code` (el código de la tarjeta), `onboarding-full-name` y `onboarding-invite-code` (campos del
  alta) y `tab-panel`, `tab-clients`, `tab-library`, `tab-today`, `tab-plan`, `tab-progress`, `tab-check-in` y `tab-settings`
  (botones de pestaña, con `tabBarButtonTestID`: el título de la pestaña y el de la cabecera son el mismo texto y un selector por
  texto sería ambiguo; Ajustes tiene el mismo id en las dos zonas porque solo hay una montada a la vez).
- **La prueba estática se amplía**: revisa también los subflujos (todos menos el lanzador del cliente de desarrollo), el selector
  de `copyTextFrom`, que cada variable `${…}` esté declarada en la cabecera, que a cada subflujo se le pasen las variables que usa
  (una errata en un `env:` no da error: Maestro escribiría el texto `${EMAIL}`) y las credenciales de todos los flujos contra la
  semilla. Un texto con `${…}` lo escribe el propio flujo (un nombre) y no se busca en i18n. El buscador de `testID` lee también
  los `.ts` del código (el valor de `consent-${purpose}` sale de `CONSENT_PURPOSES`) y reconoce `tabBarButtonTestID: '…'`.
- **Lo más probable que haya que ajustar al primer intento**: `copyTextFrom` sobre un `Text` `selectable`, tocar las tarjetas
  de rol por su texto, los `testID` de las pestañas como `resource-id` en Android, `back` para salir de la pantalla de
  invitaciones, `hideKeyboard` y los tiempos de espera tras el alta.

## Actualización (T5.12, 2026-12-08): el cliente registra y el profesional lo ve

T5.12 añade `e2e/client-records.yaml` (plan §13 M5): un profesional vincula a un cliente y le publica una dieta y una rutina; el
cliente marca su comida en «Hoy», hace un entreno (guarda la serie 1 y lo termina hasta ver el resumen) y registra su peso en
«Progreso»; el profesional abre la pestaña «Seguimiento» de su ficha (T5.10, ADR 0057) y ve ese peso y un entreno terminado.
**Tampoco se ha ejecutado en un móvil** (sin Maestro ni dispositivo en la sesión): «Flujo E2E verde» queda abierto como en los demás
flujos. Lo que se decidió:

- **Un par de usuarios propio, en la semilla.** La regla de T3.6 sigue (cada flujo da de alta a los suyos por la interfaz: el rol se
  fija una vez) y la semilla solo traía dos pares sin rol. `supabase/seed.sql` añade `pro-c` y `cli-c`, también sin rol, vínculo ni
  plan (el arnés pgTAP no los usa: sus actores siguen siendo los seis de siempre). Así los tres flujos de alta (`pro-a`/`cli-a`,
  `pro-b`/`cli-b`, `pro-c`/`cli-c`) corren uno tras otro en la misma base sembrada, y cada uno se puede lanzar solo. Se descartó
  alargar `plan-builder.yaml` con los pasos del cliente: ataría el registro a un flujo ya largo (un fallo antes impediría probar lo
  de después) y dejaría de poderse lanzar «solo el constructor». Se descartó también depender de lo que deja otro flujo: no hay orden
  garantizado y cada uno debe valer solo.
- **Se repiten los pasos de alta, invitación, alimento y planes** de `plan-builder.yaml` en vez de sacarlos a subflujos, por la misma
  razón de T3.6 (no está comprobado que `${maestro.copiedText}` sobreviva a una llamada a un subflujo) y porque tocar flujos que
  tampoco se han ejecutado para compartirlos añadiría riesgo sin poder probarlo.
- **Ids con uuid.** Los campos de una serie llevan el id del ejercicio (`set-weight-<id>-1`), que el flujo no conoce. Maestro toma
  `id:` como expresión regular, así que el flujo escribe `set-weight-.*-1`. Para que la prueba estática lo vea, `SetRow` declara sus
  `testID` como plantillas inline (antes los sacaba de una función `keyOf`, que el buscador no lee) con los mismos valores: ninguna
  prueba de Jest cambia. El buscador acepta una expresión regular de Maestro solo si casa con una plantilla de VARIOS huecos
  (comprueba la parte fija); con un solo hueco sigue exigiendo su valor entre comillas, y ahí el flujo usa un texto o un id fijo.
  Como una parte fija corta casa con muchos ids (con `set-${…}-${…}` una errata como `set-rep-.*-1` pasaría), la fila de cada serie
  pasa de `set-<id>-<n>` a `set-row-<id>-<n>`: así cada familia (`set-weight-`, `set-reps-`, `set-save-`…) lleva su propia parte
  fija y la errata se ve.
- **La prueba estática, más estricta**: al probar los ids con errata (70 mutaciones sobre el flujo) resultó que casi cualquier id
  con un guion pasaba, porque `TargetNotice` declara `` testID={`${testID}-${deviation.metric}`} `` y una parte fija de solo un
  guion casa con todo: ahora una plantilla sin letras ni cifras fijas no cuenta. Y de un texto con `${…}` ya no se salta la
  comprobación: sus trozos fijos («Total de la comida», «kcal») tienen que aparecer en algún texto de i18n (antes una errata como
  «Total de la comids» pasaba). Los flujos que ya había siguen pasando, así que no tenían erratas escondidas.
- **La prueba estática se amplía**: lee también `scrollUntilVisible` (su selector va en `element`), exige que el código de la
  invitación se copie antes de teclearlo en los tres flujos de alta, que el flujo siga el orden «el profesional publica los dos planes
  → el cliente marca la comida, guarda la serie, termina el entreno y guarda el peso → el profesional abre «Seguimiento» y lo mira»
  y que el peso que espera el profesional sea la misma variable (`${WEIGHT}`) que escribe el cliente.
- **Lo que no recorre**: el profesional todavía no ve las comidas marcadas (llegan con el panel y la adherencia, T8.x), así que la
  comida solo se comprueba del lado del cliente; ni las medidas por tipo ni «Ver más entrenos» (los cubre Jest); y la RLS de lectura
  con vínculo activo la cubre pgTAP (`008_client_logs`, `026_weight`, `081_rls_matrix_logs`), no este flujo.
- **Lo más probable que haya que ajustar al primer intento**: que la casilla de la comida exponga `checked` y `enabled` a Maestro,
  `scrollUntilVisible` hacia arriba al volver a «Hoy», las expresiones regulares de los ids de la serie, `hideKeyboard` entre los
  campos de la serie, el diálogo de «Terminar el entreno» (un `Alert` nativo) y el desplazamiento hasta los botones del final de la
  sesión y del resumen.

## Actualización (T6.12): el flujo sin conexión

`e2e/offline-sync.yaml` es el quinto flujo y el primero que quita la red: el cliente registra su peso en modo avión y lo corrige, cierra
la app a lo bruto, la abre otra vez sin borrar sus datos, quita el modo avión y ve «Sincronizado» sin tocar nada; después el
profesional ve el peso corregido. Es la prueba en un móvil de lo que T6.2 (la cola persiste al matar la app), T6.6 (escribir por la
cola), T6.9 (la insignia) y T6.10 (sesión sin red) solo probaron con Jest y SQL en memoria.

- **El modo avión no corta `adb reverse`.** Con el túnel USB de los otros flujos las escrituras saldrían igualmente y nunca habría
  «en espera». Este flujo exige la app hablando con Supabase por la red Wi-Fi (`http://<IP del PC>:54321`, que `getEnv()` admite si es
  `192.168.x.x` o `10.x.x.x`); Metro sigue por `adb reverse tcp:8081`, que no lo corta el modo avión. Se descartó (a) quitar el túnel
  desde el flujo, porque Maestro no ejecuta órdenes del sistema; (b) un gancho de pruebas dentro de la app que simule «sin red»,
  porque metería código de pruebas en la ruta de producción (plan §9.3 lo dejaba como plan B); y (c) un guion de Node que alterne
  `adb reverse` entre tres ejecuciones de Maestro, porque parte el flujo y exige `adb` en el PATH.
- **Etiqueta `offline`.** `npm run e2e` pasó a `maestro test e2e --exclude-tags=offline` y hay un `npm run e2e:offline`
  (`--include-tags=offline`): quien lanza todo con la configuración de siempre no recibe un fallo confuso por un flujo que pide otra red.
  La prueba estática vigila que los dos scripts existan y que solo ese flujo lleve la etiqueta.
- **El móvil no se queda sin red.** `onFlowComplete: setAirplaneMode: disabled` se ejecuta también si el flujo falla (docs de Maestro,
  «hooks»), y el flujo empieza quitándolo por si una ejecución anterior lo dejó puesto. `setAirplaneMode` es solo de Android.
- **Un par propio de la semilla**, `pro-d` y `cli-d` (como los de los otros flujos: el rol se fija una vez).
- **Sin plan, solo el peso.** Es lo que la cola guarda sin plan y el profesional ya ve en «Seguimiento» (T5.10); el flujo prueba la cola, no el
  plan. Dos pesos del mismo día dejan dos filas de la misma clave esperando: reconectar las manda en orden y el profesional ve el segundo.
- **La prueba estática** (`__tests__/e2e-flows.test.ts`) vigila el orden del recorrido (modo avión antes de guardar, cierre brusco sin
  borrar datos —el único `launchApp` con `clearState` es el primero—, red antes de que el profesional lo mire), que nadie pulse
  «Sincronizar ahora» tras reconectar, que los dos pesos sean distintos y el profesional espere el segundo y no el primero, y que ningún
  otro flujo toque el modo avión. 13 mutantes del flujo y de los scripts, todos detectados.
- **No ejecutado.** Escrito con la documentación de Maestro y comprobado de forma estática, sin móvil: «Flujo E2E verde» sigue
  pendiente. Lo más probable que haya que ajustar está en `e2e/README.md` («Sin verificar todavía»): `setAirplaneMode` en HyperOS, cuánto
  tarda el Wi-Fi en volver, el aviso de red de `expo-network` al reconectar y reabrir el cliente de desarrollo sin red.
