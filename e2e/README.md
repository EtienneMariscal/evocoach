# Pruebas E2E con Maestro

Flujos de [Maestro](https://docs.maestro.dev) que prueban la app instalada en un móvil o emulador Android (ADR 0025).
Hoy hay seis: el **flujo de humo del acceso** (la app arranca sin sesión, enseña el acceso y un usuario de la semilla entra), el
de **invitar y canjear** (un profesional invita, un cliente se da de alta con el código y el profesional lo ve en su lista), el de
**crear dieta y rutina** (un profesional vincula a un cliente, monta una dieta y una rutina para él y las publica) y el de
**registros del cliente** (con un plan publicado, el cliente marca su comida, hace un entreno y registra su peso, y el profesional
lo ve en la pestaña «Seguimiento» de su ficha) y el de **sin conexión** (el cliente registra su peso en modo avión, cierra la app,
recupera la red y el profesional lo ve; es el único que NO lanza `npm run e2e`, ver «Flujo sin conexión») y el del **check-in** (el cliente
responde el que tiene pendiente, el profesional lo revisa con un comentario y el cliente lo lee en su historial; ver «Flujo del check-in»).

| Fichero                          | Qué hace                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `smoke-login.yaml`               | Arranque limpio → «Inicia sesión» → entra `cli-sin-rol` → llega al primer paso del alta.       |
| `invite-redeem.yaml`             | `pro-a` se da de alta y crea una invitación → `cli-a` se da de alta con su código y ve «Tu profesional» → `pro-a` lo ve en Clientes. **Necesita `npx supabase db reset` antes de cada ejecución.** |
| `plan-builder.yaml`              | `pro-b` se da de alta y vincula a `cli-b` (como arriba) → crea un alimento propio → crea una dieta (día, comida, alimento) y una rutina (día, ejercicio del catálogo) para ese cliente → publica las dos (diálogo de confirmación) y ve «Plan publicado». **Necesita `npx supabase db reset` antes de cada ejecución.** |
| `client-records.yaml`            | `pro-c` se da de alta, vincula a `cli-c` y le publica una dieta y una rutina (como arriba) → `cli-c` marca su comida en «Hoy», hace un entreno (guarda la serie 1 y lo termina) y registra su peso → `pro-c` abre la ficha, pestaña «Seguimiento», y ve ese peso y un entreno terminado. **Necesita `npx supabase db reset` antes de cada ejecución.** |
| `offline-sync.yaml`              | `pro-d` se da de alta y vincula a `cli-d` → `cli-d` pone el modo avión, guarda su peso y lo corrige (dos escrituras de la misma clave en la cola), mira «Pendiente de sincronizar», cierra la app a lo bruto y la abre otra vez sin borrar sus datos → quita el modo avión y ve «Sincronizado» sin tocar nada → `pro-d` abre «Seguimiento» y ve el peso corregido. **Necesita `npx supabase db reset` antes de cada ejecución y la app hablando con Supabase por la RED (ver «Flujo sin conexión»).** Lanza `npm run e2e:offline`. |
| `checkin-review.yaml`            | `cli-e` abre «Check-in», responde la escala con un 7 y lo envía → `pro-e` abre Clientes → «Check-ins por revisar», entra en el de `Dario Pons`, escribe un comentario y lo marca como revisado → `cli-e` lo ve en su historial como «Revisado, con comentario de tu profesional» y lee el comentario. **Necesita `npx supabase db reset` antes de cada ejecución.** No da de alta a nadie: su par llega ya con el alta hecha desde la semilla. |
| `subflows/open-dev-client.yaml`  | Solo con un cliente de desarrollo: abre el paquete de Metro desde su lanzador.                 |
| `subflows/sign-in.yaml`          | Inicia sesión con `EMAIL` y `PASSWORD` (los pasa quien lo llama con `env:`).                    |
| `subflows/sign-out.yaml`         | Cierra la sesión desde la pestaña Ajustes (la de los dos roles).                               |

`npm test` comprueba, sin móvil, que los textos, los `testID` y las credenciales de los flujos siguen existiendo en el código,
en `src/core/i18n/locales/es` y en `supabase/seed.sql` (`__tests__/e2e-flows.test.ts`). Eso NO sustituye a ejecutarlos.

## Instalar Maestro (Windows 11, una vez)

Maestro no es una dependencia del proyecto (no se instala con `npm`): es una herramienta de la máquina.

1. Java 17 o superior con `JAVA_HOME` apuntando a él (ya lo tienes: JDK 17 de T0.5).
2. Descarga `maestro.zip` de <https://github.com/mobile-dev-inc/maestro/releases/latest> y descomprímelo en una carpeta
   estable, por ejemplo `C:\maestro`.
3. Añade `C:\maestro\bin` al `PATH` (Configuración de Windows → Variables de entorno; mejor que `setx`, que recorta valores
   largos) y abre una terminal nueva.
4. Comprueba: `maestro --version`.

La documentación oficial describe la instalación en Windows sin WSL y desaconseja WSL salvo necesidad.

## Ejecutar los flujos

Con el móvil por USB (depuración activada y desbloqueado; en HyperOS hace falta «Instalar vía USB» y, si los toques no llegan,
«Depuración USB (ajustes de seguridad)»):

1. Supabase local con la semilla (Docker Desktop en marcha): `npx supabase start`. Los usuarios de `supabase/seed.sql` solo
   existen aquí.
2. La app tiene que hablar con él: `.env.local` con `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` y la clave publicable
   de `npx supabase status` (ver `.env.example`), y `adb reverse tcp:54321 tcp:54321`.
3. La app instalada con el id de la variante `development` (`app.evocoach.dev`):
   - **Cliente de desarrollo** (el que ya instalas con `eas build --profile development`): arranca Metro con `npm start` y haz
     `adb reverse tcp:8081 tcp:8081`. El flujo abre el paquete solo (`subflows/open-dev-client.yaml`). OJO: el cliente instalado
     tiene que corresponder a las librerías nativas actuales (Sentry, `expo-network`); si es anterior, hay que reconstruirlo
     (consume cuota de EAS, ADR 0013).
   - **Build sin lanzador** (un build de pruebas independiente, todavía sin perfil en `eas.json`): el flujo se salta el lanzador.
4. Con la base recién sembrada (`npx supabase db reset`: borra y vuelve a crear la base LOCAL; el rol de un usuario se fija una sola
   vez: `invite-redeem.yaml` da de alta a `pro-a` y a `cli-a`, `plan-builder.yaml` a `pro-b` y a `cli-b` y `client-records.yaml`
   a `pro-c` y a `cli-c` y `offline-sync.yaml` a `pro-d` y a `cli-d`, y `checkin-review.yaml` gasta el check-in por responder de `cli-e`, así que una sola
   base sembrada vale para los cinco, pero ninguno se puede repetir sin reiniciarla), lanza:
   `npm run e2e` (todos los flujos de `e2e/`, sin los subflujos y sin el de sin conexión, que lleva la etiqueta `offline`) o uno solo:
   `maestro test e2e/invite-redeem.yaml`. Con varios
   dispositivos conectados: `maestro --device=<id> test e2e` (los ids, con `maestro list-devices` o `adb devices`).

Cada flujo empieza con `clearState` (borra la sesión del móvil). Usuario y contraseña se pueden cambiar con
`maestro test -e E2E_EMAIL=… -e E2E_PASSWORD=… e2e/smoke-login.yaml`; en `invite-redeem.yaml` son `PRO_EMAIL`, `CLIENT_EMAIL`,
`E2E_PASSWORD`, `PRO_NAME` y `CLIENT_NAME` (y en `plan-builder.yaml`, además, `FOOD_NAME`, `EXERCISE_NAME`, `DIET_NAME`,
`ROUTINE_NAME` y `MEAL_KCAL`: las kcal de 100 g del alimento, la cantidad que propone el formulario; `client-records.yaml` usa
las mismas y, además, `SET_WEIGHT` y `SET_REPS` —la serie del entreno— y `WEIGHT` —el peso que registra el cliente y que espera
ver el profesional—; `offline-sync.yaml` usa `PRO_EMAIL`, `CLIENT_EMAIL`, `E2E_PASSWORD`, `PRO_NAME`, `CLIENT_NAME` y `WEIGHT_FIRST` y
`WEIGHT_FINAL` —el peso que guarda sin red y el que lo corrige, que es el que ve el profesional—; `checkin-review.yaml` usa `PRO_EMAIL`,
`CLIENT_EMAIL`, `E2E_PASSWORD`, `CLIENT_NAME` —el de la semilla, que es el título de la fila de la bandeja— y `FEEDBACK`—el comentario del profesional—).

## Flujo sin conexión (`offline-sync.yaml`, T6.12)

Es el único que necesita la app hablando con Supabase **por la red** y no por `adb reverse`. Motivo: el modo avión apaga el Wi-Fi y los
datos del móvil, pero NO el túnel USB de `adb reverse tcp:54321`; con el túnel, las escrituras saldrían igualmente y el flujo no
vería nunca «en espera». Por eso lleva la etiqueta `offline`: `npm run e2e` la excluye y `npm run e2e:offline` lanza solo ese flujo.

1. El móvil y el PC, en la **misma red Wi-Fi** (no vale la red de datos del móvil).
2. La IP del PC en esa red, que tiene que ser `192.168.x.x` o `10.x.x.x` (es lo que admite `getEnv()` para `http://`; una `172.16.x.x`
   la rechaza): `(Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi').IPAddress` en PowerShell.
3. `.env.local` con `EXPO_PUBLIC_SUPABASE_URL=http://<esa IP>:54321` (y la misma clave publicable) y Metro reiniciado con
   `npm start -- --clear` (Expo incrusta las variables al empaquetar). Los demás flujos también valen con esa URL.
4. Windows Firewall tiene que dejar entrar el puerto 54321 (Docker Desktop lo publica en todas las interfaces; la primera vez Windows
   pregunta).
5. **Metro sigue por `adb reverse tcp:8081 tcp:8081`** (USB): el modo avión no lo corta, y hace falta para volver a abrir el cliente de
   desarrollo tras cerrarlo (el flujo lo hace sin red). `adb reverse tcp:54321` ya no hace falta.
6. `npx supabase db reset` y `npm run e2e:offline`.

Qué comprueba, con la aceptación de T6.12: sin conexión el registro se guarda y la insignia dice que espera (no que falló); la cola
sobrevive a cerrar la app a lo bruto (la base cifrada persiste: lo que T6.2 dejó sin comprobar en un móvil); al volver la conexión la
cola se vacía SOLA, sin pulsar «Sincronizar ahora» (el aviso de red despierta al motor); y el profesional ve el valor corregido, no el
primero. El flujo termina SIEMPRE con `setAirplaneMode: disabled` (`onFlowComplete`, también si falla) para no dejar el móvil sin red.

`setAirplaneMode` es solo de Android. Lo que NO recorre: las comidas, los entrenos y las medidas sin red (los cubren Jest y las pruebas
de caos de T6.11), la pausa por sesión caducada y cerrar sesión con pendientes (un `Alert` nativo; los cubre Jest).

## Escribir flujos nuevos

- **Selecciona por `id`** (= `testID` de React Native) los campos y botones que lo necesiten, y por texto lo que el usuario
  lee. Un `testID` nuevo no es texto visible. La prueba estática reconoce el literal (`testID="x"`, `'x'`, `{'x'}`) y la plantilla
  (`` testID={`fila-${id}`} ``): con un solo hueco, su valor tiene que aparecer entre comillas en el código (`'terms'`), o ser un
  número si el hueco parece un índice (`${index}`, `${i}`: `fila-0`), así una errata no pasa; se busca en todo `src`, no solo
  en el fichero del `testID` (y se leen los `.ts` y `.tsx` de la app, no los de `src/testing` ni las pruebas), así que reduce las
  erratas pero no las descarta. Con varios huecos basta con la parte fija, siempre que lleve alguna letra o cifra: una plantilla
  como `` `${a}-${b}` `` no cuenta (casaría con casi todos los ids). No
  reconoce un id que salga de una constante o de un `{...props}`: la prueba lo dará por faltante. El buscador vive en
  `src/testing/test-id-source.ts`, con sus pruebas.
- **Pestañas por `id`** (`tab-clients`, `tab-settings`…, de `tabBarButtonTestID` en `RoleTabs.tsx`): el título de la pestaña y el de la
  cabecera son el mismo texto y un selector por texto sería ambiguo. La prueba estática reconoce `tabBarButtonTestID: '…'` literal.
- **Ids con uuid**: si el `testID` lleva un id que el flujo no conoce (las series: `set-weight-<id del ejercicio>-1`), `id:` es
  una expresión regular de Maestro (`set-weight-.*-1`). La prueba estática la acepta si el código declara el `testID` como plantilla
  inline de VARIOS huecos (`` testID={`set-weight-${exercise.id}-${setIndex}`} ``, no a través de una función) y comprueba la parte
  fija; con un solo hueco exige su valor entre comillas, así que ahí no vale una expresión regular: pide un texto o un id fijo.
- **Desplazamiento**: `scrollUntilVisible` (su `element` también se comprueba) para lo que cae fuera de la pantalla; `tapOn` no
  desplaza solo.
- **Variables**: las que usa un flujo (`${NOMBRE}`) se declaran en su `env:` de cabecera con un valor por defecto, y a un subflujo se le
  pasan con `runFlow: { file, env: { … } }` todas las que usa; una errata no da error al leer el YAML (Maestro escribiría el texto
  `${EMAIL}`), así que la prueba estática lo comprueba. De un texto con `${…}` no se busca el texto entero (lo completa el propio
  flujo: un nombre, una cifra), pero sus trozos fijos (`Total de la comida`, `kcal`) tienen que aparecer en algún texto de la app;
  una variable sola no deja ninguno. `${maestro.copiedText}` es la variable de Maestro de `copyTextFrom`.
- Los selectores de texto son **expresiones regulares** y deben coincidir con el texto entero: `?`, `.`, `(`… se escapan
  (`'¿Cómo vas a usar evocoach\?'`). La prueba estática lo comprueba igual que Maestro.
- Los textos buscados en un flujo de `e2e/` tienen que existir en i18n; los del lanzador del cliente de desarrollo (que no son
  de evocoach) van solo en `subflows/`.
- Un flujo nuevo lleva el `appId` de `development`, y si necesita datos, los pone una semilla o un paso del propio flujo, nunca
  la base compartida de staging.

## Sin verificar todavía

El flujo de humo está escrito con la documentación de Maestro y comprobado de forma estática, pero **no se ha ejecutado en un
móvil** (T2.13 queda abierta hasta que se haga). Lo más probable que haya que ajustar al primer intento, con Maestro Studio
(`maestro studio`): el título «Development servers» con el que el flujo reconoce el lanzador (va tras `when:` y la prueba
estática no lo mira), el enlace que abre el paquete de Metro en el cliente de desarrollo, el botón «Continue» del aviso del
menú del cliente, `hideKeyboard` antes de pulsar «Entrar» y los tiempos de espera del arranque en frío.

`invite-redeem.yaml` (T3.6) está en el mismo punto: escrito con la documentación y comprobado de forma estática, **sin ejecutar** (sin
Maestro ni móvil en la sesión que lo escribió), así que «Flujo E2E verde» sigue pendiente. Lo más probable que haya que ajustar:
`copyTextFrom` sobre el código (un `Text` `selectable`), tocar las tarjetas «Soy profesional»/«Soy cliente» por su texto, que los
`testID` de pestaña lleguen como `resource-id` en Android, `back` para salir de la pantalla de invitaciones, `hideKeyboard` y los
tiempos de espera tras «Completar el alta». Lo que NO recorre: canjear desde «Introducir mi código» y desvincular (un `Alert`
nativo); los cubren Jest y `supabase/tests/database/015_invitation_journey.test.sql`.

`plan-builder.yaml` (T4.18) también está escrito con la documentación y comprobado de forma estática, **sin ejecutar**: «Flujo E2E
verde» sigue pendiente. Repite los pasos de alta e invitación de `invite-redeem.yaml` en vez de llamar a subflujos porque no está
comprobado que `${maestro.copiedText}` sobreviva a una llamada a un subflujo. Lo más probable que haya que ajustar: el diálogo de
confirmación de «Publicar» (es un `Alert` nativo y el botón del diálogo se llama igual que el de la pantalla: si Maestro toca el de
detrás, hará falta `index:`), que `back` desde el formulario de un plan nuevo caiga en la ficha del cliente, el teclado al escribir
en el buscador de ejercicios (`exercise-search`, `testID` añadido para este flujo, igual que `food-search`) y los tiempos de espera
tras crear cada plan. Los textos con `${…}` (el nombre del alimento, del ejercicio y de los planes, y las kcal de la comida) los
escribe o los calcula el propio flujo: la prueba estática no los busca en i18n. No recorre la pantalla del cliente tras publicar
(T5.1), «Guardar como plantilla» ni «Asignar a un cliente»; los cubren Jest y `supabase/tests/database/023_plan_builder_journey.test.sql`,
que encadena en SQL todo el recorrido (dieta, rutina, publicar, histórico, plantilla) y lo que ve cada actor.

`client-records.yaml` (T5.12) está igual: escrito con la documentación y comprobado de forma estática, **sin ejecutar** (sin Maestro ni
móvil en la sesión que lo escribió), así que «Flujo E2E verde» sigue pendiente. Repite el alta, la invitación, el alimento y los dos
planes de `plan-builder.yaml` (el cliente necesita un plan publicado) con su propio par de usuarios de la semilla (`pro-c` y `cli-c`).
Lo más probable que haya que ajustar: que la casilla de la comida exponga `checked`/`enabled` a Maestro (la prueba la marca con
`accessibilityState`; si no llega, sustituirlo por esperar a que aparezca la marca ✓ o por la pestaña «Plan»), `scrollUntilVisible`
con `direction: UP` al volver a «Hoy», las expresiones regulares de `id:` de las series, `hideKeyboard` entre campos de la fila de
la serie, el diálogo de «Terminar el entreno» (un `Alert` nativo cuyo botón, «Terminar», no se confunde con «Terminar entreno» porque
Maestro compara el texto entero) y el desplazamiento hasta `finish-workout-button`, `summary-back` y `client-workouts-count`. No
recorre lo que el profesional aún no ve, las comidas marcadas (llegan con el panel y la adherencia, T8.x), ni las medidas por tipo
ni «Ver más entrenos»: los cubren Jest (`src/__tests__/client-tracking.test.tsx`) y, para la RLS de lectura con vínculo activo,
`supabase/tests/database/026_weight.test.sql`, `008_client_logs.test.sql` y `081_rls_matrix_logs.test.sql`.

`offline-sync.yaml` (T6.12) también está escrito con la documentación (los comandos `setAirplaneMode`, `stopApp`, las etiquetas y
`onFlowComplete` se leyeron en docs.maestro.dev) y comprobado de forma estática, **sin ejecutar**: «Flujo E2E verde» sigue pendiente.
Lo más probable que haya que ajustar: que `setAirplaneMode` funcione en HyperOS (Maestro no dice nada de móviles reales ni de la
interfaz de Xiaomi: si no, hay que quitar la red a mano, o probar `adb shell cmd connectivity airplane-mode enable`, sin comprobar), y que
`setAirplaneMode` valga dentro de `onFlowComplete` (la página de «hooks» solo dice que admite los mismos comandos que un subflujo: si no, el
flujo se marcaría como fallido al final aunque todo lo anterior pasara; habría que moverlo a un subflujo), cuánto tarda el
Wi-Fi en volver (el flujo espera 120 s a «Sincronizado»), que el aviso de red de `expo-network` llegue al reconectar (si no, el motor
reintenta por su espera creciente, hasta 5 minutos, y el flujo falla por tiempo: sería un hallazgo de verdad), que el cliente de
desarrollo vuelva a abrir Metro sin red (el flujo reutiliza `open-dev-client.yaml`), que la sesión y el perfil se restauren sin red al
reabrir (ADR 0014 y T6.7: si no, saldría el fallo de `AccessAnchor` con «Reintentar») y los selectores por texto de la insignia
(`.*Sincronizado.*`, `.*(pendiente|en espera).*`: la insignia tiene el texto visible y otro para el lector de pantalla, y cualquiera
de los dos sirve). Un selector por `id` y texto a la vez solo vale si el `testID` está en el propio texto (por eso se espera
`weight-latest`, que es un contenedor, aparte de su valor).

## Flujo del check-in (`checkin-review.yaml`, T7.11)

Recorre el check-in de punta a punta con las tres pantallas reales: el cliente responde el que tiene pendiente, el profesional lo revisa
desde su bandeja y el cliente lee el comentario. **No da de alta a nadie ni espera al job de pg_cron**: el par `pro-e` / `cli-e` llega
de la semilla (`supabase/seed.sql`, último bloque) con el alta hecha, el vínculo, un cuestionario de dos preguntas (una escala
obligatoria y un texto opcional, que el flujo deja sin contestar) y un check-in de hoy por responder. El cuestionario NO está asignado al
vínculo a propósito: con la asignación, el job de pg_cron (cada 15 minutos) crearía otro check-in a las 08:00 locales mientras corre el
flujo. Ninguna prueba pgTAP usa a `pro-e` ni `cli-e`; `000_harness.test.sql` los deja fuera de sus cuentas globales.

El resto lo cubren las pruebas de más abajo: el alta, la invitación, el cuestionario y su asignación, el flujo de `invite-redeem.yaml`,
Jest y `supabase/tests/database/036_checkin_journey.test.sql`, que encadena en SQL todo el recorrido (plantilla → asignación → job →
lectura del cliente → envío → bandeja y revisión → comentario → semana siguiente → pregunta nueva a mitad de ciclo → fin del vínculo).

Como los otros flujos, está escrito con la documentación y comprobado de forma estática (`__tests__/e2e-flows.test.ts`), **sin ejecutar**
(sin Maestro ni móvil): «Flujo E2E verde» sigue pendiente. Lo más probable que haya que ajustar: que Maestro vea el `testID` de cada botón
de la escala por expresión regular (`checkin-q-.*-7`: el uuid de la pregunta va en medio), que la fila de la bandeja se toque por el nombre
del cliente (su `testID` lleva solo el id del check-in, que el flujo no conoce), el desplazamiento hasta `checkin-send` y
`checkin-review-send`, los dos `back` seguidos para salir de la pantalla de revisión y de la bandeja, y los textos del historial, que salen
del estado del check-in. No recorre las otras formas de pregunta, el borrador al reabrir, el envío sin conexión ni la bandeja con varios
check-ins: los cubren Jest (`src/__tests__/client-checkin.test.tsx`, `checkin-review.test.tsx`, `client-checkin-history.test.tsx`) y la cola
(`offline-sync.yaml`).
