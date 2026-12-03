# Pruebas E2E con Maestro

Flujos de [Maestro](https://docs.maestro.dev) que prueban la app instalada en un móvil o emulador Android (ADR 0025).
Hoy hay uno, el **flujo de humo del acceso**: la app arranca sin sesión, enseña el acceso y un usuario de la semilla entra.

| Fichero                          | Qué hace                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `smoke-login.yaml`               | Arranque limpio → «Inicia sesión» → entra `cli-sin-rol` → llega al primer paso del alta.       |
| `subflows/open-dev-client.yaml`  | Solo con un cliente de desarrollo: abre el paquete de Metro desde su lanzador.                 |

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

## Ejecutar el flujo de humo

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
4. Lanza: `npm run e2e`. Con varios dispositivos conectados: `maestro --device=<id> test e2e/smoke-login.yaml` (los ids, con
   `maestro list-devices` o `adb devices`).

Cada ejecución empieza con `clearState` (borra la sesión del móvil). Usuario y contraseña se pueden cambiar con
`maestro test -e E2E_EMAIL=… -e E2E_PASSWORD=… e2e/smoke-login.yaml`.

## Escribir flujos nuevos

- **Selecciona por `id`** (= `testID` de React Native) los campos y botones que lo necesiten, y por texto lo que el usuario
  lee. Un `testID` nuevo no es texto visible. La prueba estática reconoce el literal (`testID="x"`, `'x'`, `{'x'}`) y la plantilla
  (`` testID={`fila-${id}`} ``): con un solo hueco, su valor tiene que aparecer entre comillas en el código (`'terms'`), o ser un
  número si el hueco parece un índice (`${index}`, `${i}`: `fila-0`), así una errata no pasa; se busca en todo `src`, no solo
  en el fichero del `testID`, así que reduce las erratas pero no las descarta. Con varios huecos basta con la parte fija. No
  reconoce un id que salga de una constante o de un `{...props}`: la prueba lo dará por faltante. El buscador vive en
  `src/testing/test-id-source.ts`, con sus pruebas.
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
