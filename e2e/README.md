# Pruebas E2E con Maestro

Flujos de [Maestro](https://docs.maestro.dev) que recorren la app instalada en un emulador o un móvil Android (ADR 0025 y 0098). **Corren cada noche en
GitHub** (ver «En el CI»); lanzarlos en un móvil es opcional. Son ocho y cubren todos los recorridos del plan (§9.3):

| Fichero                          | Qué hace                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `smoke-login.yaml`               | Arranque limpio → «Inicia sesión» → entra `cli-sin-rol` → llega al primer paso del alta.       |
| `sign-up.yaml`                   | Alguien sin cuenta se registra con su correo → escribe el código que recibe (lo lee del buzón local) → se da de alta como profesional → cierra la sesión y vuelve a entrar. **Necesita `npx supabase db reset` antes de cada ejecución.** |
| `invite-redeem.yaml`             | `pro-a` se da de alta y crea una invitación → `cli-a` se da de alta con su código y ve «Tu profesional» → `pro-a` lo ve en Clientes. **Necesita `npx supabase db reset` antes de cada ejecución.** |
| `plan-builder.yaml`              | `pro-b` se da de alta y vincula a `cli-b` (como arriba) → crea un alimento propio → crea una dieta (día, comida, alimento) y una rutina (día, ejercicio del catálogo) para ese cliente → publica las dos (diálogo de confirmación) y ve «Plan publicado». **Necesita `npx supabase db reset` antes de cada ejecución.** |
| `client-records.yaml`            | `pro-c` se da de alta, vincula a `cli-c` y le publica una dieta y una rutina (como arriba) → `cli-c` marca su comida en «Hoy», hace un entreno (guarda la serie 1 y lo termina) y registra su peso → `pro-c` abre la ficha, pestaña «Progreso», y ve ese peso y un entreno terminado. **Necesita `npx supabase db reset` antes de cada ejecución.** |
| `offline-sync.yaml`              | `pro-d` se da de alta y vincula a `cli-d` → `cli-d` pone el modo avión, guarda su peso y lo corrige (dos escrituras de la misma clave en la cola), mira «Pendiente de sincronizar», cierra la app a lo bruto y la abre otra vez sin borrar sus datos → quita el modo avión y ve «Sincronizado» sin tocar nada → `pro-d` abre «Progreso» y ve el peso corregido. **Necesita `npx supabase db reset` antes de cada ejecución y la app hablando con Supabase por la RED (ver «Flujo sin conexión»).** En un móvil lo lanza `npm run e2e:offline`. |
| `checkin-review.yaml`            | `cli-e` abre «Check-in», responde la escala con un 7 y lo envía → `pro-e` abre Clientes → «Check-ins por revisar», entra en el de `Dario Pons`, escribe un comentario y lo marca como revisado → `cli-e` lo ve en su historial como «Revisado, con comentario de tu profesional» y lee el comentario. **Necesita `npx supabase db reset` antes de cada ejecución.** No da de alta a nadie: su par llega ya con el alta hecha desde la semilla. |
| `leave-account.yaml`             | `pro-sin-vinculo` se da de alta → prepara la copia de sus datos → pide borrar la cuenta → la app solo le deja cancelarlo, también tras volver a entrar → lo cancela y recupera su zona. **Necesita `npx supabase db reset` antes de cada ejecución.** |
| `subflows/open-dev-client.yaml`  | Solo con un cliente de desarrollo: abre el paquete de Metro desde su lanzador.                 |
| `subflows/sign-in.yaml`          | Inicia sesión con `EMAIL` y `PASSWORD` (los pasa quien lo llama con `env:`).                    |
| `subflows/sign-out.yaml`         | Cierra la sesión desde la pestaña Ajustes (la de los dos roles).                               |
| `scripts/read-email-code.js`     | Lee en Mailpit el código del último correo. Lo ejecuta Maestro en el PC, no en el móvil.      |
| `a11y/`                          | No es de Maestro: la revisión de accesibilidad de todas las pantallas (más abajo).            |
| `ci/`, `app.env`                 | Lo que usa el CI para compilar la app de pruebas y lanzar un flujo.                            |

`npm test` comprueba, sin emulador, que los textos, los `testID` y las credenciales de los flujos siguen existiendo en el código,
en `src/core/i18n/locales/es` y en `supabase/seed.sql` (`__tests__/e2e-flows.test.ts`). Eso NO sustituye a ejecutarlos.

## En el CI

`.github/workflows/e2e.yml` compila una app de pruebas (sin EAS) y lanza cada flujo en su propio emulador, contra su propio Supabase recién sembrado. Corre
cada noche, en los PR que tocan los flujos o cómo se compila la app, y a mano:

```powershell
gh workflow run E2E --ref main
```

Para saber por qué ha fallado uno, descarga su artefacto (`e2e-<flujo>`, se guarda 7 días): lleva la última pantalla, la captura y el árbol de accesibilidad del
paso que falló (`maestro/`), y el registro del emulador.

La clave de `app.env` es la pública que el CLI de Supabase da a cualquier proyecto local. Si al subir la versión del CLI cambia, el CI lo dice.

## La revisión de accesibilidad (`a11y/`, T10.1)

Las entradas `a11y-<parte>-<tamaño>` del mismo workflow abren todas las rutas de la app con adb, las recorren enteras y leen el árbol que Android da a TalkBack
(ADR 0099). `normal` es como viene de fábrica y `large`, la letra al 200 % en una pantalla de 320 dp. Fallan con cualquier problema y dejan en su artefacto
`a11y.md` (la lista) y una captura de cada parte de cada pantalla, salvo las de fotos, que no se dejan capturar.

- `routes.ts`: qué se visita y con qué cuenta. Una ruta nueva se añade aquí (lo exige `__tests__/a11y-audit.test.ts`).
- `world.sql`: los datos de más que necesitan las pantallas, con nombres largos a propósito. Nada puede cambiar cada segundo en una pantalla que
  se revisa: Android espera a que se quede quieta para leerla.
- `inspect.ts`: qué se da por malo. `audit.ts`: el recorrido.

### Prueba con TalkBack, en un móvil

Lo que el emulador no dice es cómo suena. Una vez por hito, unos diez minutos: Ajustes → Accesibilidad → TalkBack (se apaga manteniendo pulsados los dos botones de
volumen). Se avanza deslizando a la derecha y se pulsa con dos toques.

1. **Iniciar sesión**: cada campo dice su nombre y, si ya tiene algo escrito, también eso. Un error se oye sin buscarlo.
2. **Hoy**: marcar una comida dice «casilla» y si está marcada, y lo dice otra vez al cambiarla.
3. **Entreno**: guardar una serie. Cada campo dice de qué serie y ejercicio es, y «Guardada» se oye sin buscarlo.
4. **Clientes** (profesional): cada cliente se lee de una vez, sin deletrear sus iniciales, y en su ficha «Desvincular» dice a quién.
5. **Un aviso de fallo** (en modo avión, tirar hacia abajo en Clientes): se oye solo y se llega a «Reintentar».
6. **Volver**: el botón de la cabecera y el del móvil llevan a la pantalla anterior, y el foco no se pierde.

## Instalar Maestro (Windows 11, una vez)

Maestro no es una dependencia del proyecto (no se instala con `npm`): es una herramienta de la máquina.

1. Java 17 o superior con `JAVA_HOME` apuntando a él (ya lo tienes: JDK 17 de T0.5).
2. Descarga `maestro.zip` de <https://github.com/mobile-dev-inc/maestro/releases/latest> y descomprímelo en una carpeta
   estable, por ejemplo `C:\maestro`.
3. Añade `C:\maestro\bin` al `PATH` (Configuración de Windows → Variables de entorno; mejor que `setx`, que recorta valores
   largos) y abre una terminal nueva.
4. Comprueba: `maestro --version`.

La documentación oficial describe la instalación en Windows sin WSL y desaconseja WSL salvo necesidad.

## Ejecutar los flujos en un móvil

Con el móvil por USB (depuración activada y desbloqueado; en HyperOS hace falta «Instalar vía USB» y, si los toques no llegan,
«Depuración USB (ajustes de seguridad)»):

1. Supabase local con la semilla (Docker Desktop en marcha): `npx supabase start`. Los usuarios de `supabase/seed.sql` solo
   existen aquí.
2. La app tiene que hablar con él: `.env.local` con `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` y la clave publicable
   de `npx supabase status` (ver `.env.example`), y `adb reverse tcp:54321 tcp:54321`.
3. La app instalada con el id de la variante `development` (`es.evocoach.dev`):
   - **Cliente de desarrollo** (el que ya instalas con `eas build --profile development`): arranca Metro con `npm start` y haz
     `adb reverse tcp:8081 tcp:8081`. El flujo abre el paquete solo (`subflows/open-dev-client.yaml`). OJO: el cliente instalado
     tiene que corresponder a las librerías nativas actuales (Sentry, `expo-network`); si es anterior, hay que reconstruirlo
     (consume cuota de EAS, ADR 0013).
   - **Build sin lanzador** (como la del CI, que es solo para emuladores x86_64): el flujo se salta el lanzador.
4. Con la base recién sembrada (`npx supabase db reset`: borra y vuelve a crear la base LOCAL; el rol de un usuario se fija una sola
   vez: `invite-redeem.yaml` da de alta a `pro-a` y a `cli-a`, `plan-builder.yaml` a `pro-b` y a `cli-b` y `client-records.yaml`
   a `pro-c` y a `cli-c` y `offline-sync.yaml` a `pro-d` y a `cli-d`, `leave-account.yaml` a `pro-sin-vinculo`, `sign-up.yaml` crea su cuenta y `checkin-review.yaml` gasta el check-in por responder de `cli-e`,
   así que una sola base sembrada vale para todos, pero ninguno se puede repetir sin reiniciarla), lanza:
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

En el CI corre como los demás: el emulador llega a su máquina por `10.0.2.2`, que el modo avión sí corta. Lo que sigue es para un móvil por USB.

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
- **Desplazamiento**: `tapOn` no desplaza solo. Antes de tocar algo que pueda quedar fuera de la pantalla va un `scrollUntilVisible` con
  `centerElement: true` (la prueba estática lo exige): sin centrarlo, Maestro da por visible un botón que solo asoma por el borde y el toque cae en la barra
  de Android.
- **Teclado**: `hideKeyboard` tras cada campo de un formulario largo, porque tapa los de abajo. Es el botón «atrás» de Android: sin teclado abierto, sale de la
  pantalla.
- **Buscadores**: escribe solo el principio de lo que buscas. Con el texto entero, el selector encuentra antes el propio campo que la fila de la lista.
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

## Lo que no recorren

Los flujos prueban el camino principal. Lo demás lo cubren Jest y pgTAP, que es donde sale barato:

- **Invitar y canjear**: canjear desde «Introducir mi código» y desvincular (`015_invitation_journey`).
- **Crear dieta y rutina**: «Guardar como plantilla» y «Asignar a un cliente» (`023_plan_builder_journey`).
- **Registros del cliente**: las medidas por tipo y «Ver más entrenos» (`client-tracking.test.tsx`), y quién puede leerlos (`081_rls_matrix_logs`).
- **Exportar y borrar la cuenta**: descargar la copia y el borrado de verdad, que llega a los 14 días (`npm run test:account`).
- **Avisos y fotos**: necesitan Firebase y la cámara.

Tampoco se han lanzado en un **móvil de verdad**: solo en el emulador (Android 13).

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

No recorre las otras formas de pregunta, el borrador al reabrir, el envío sin conexión ni la bandeja con varios check-ins: los cubren Jest
(`src/__tests__/client-checkin.test.tsx`, `checkin-review.test.tsx`, `client-checkin-history.test.tsx`) y la cola (`offline-sync.yaml`).
