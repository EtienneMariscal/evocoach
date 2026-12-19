# 0026 · Enlaces de invitación: ruta pública `invite/[code]`, código pendiente en memoria y App Links por configuración

- **Estado**: Aceptada
- **Fecha**: 2026-12-03
- **Tarea relacionada**: T3.2 (plan §13, M3). **Parcial a propósito**: la app queda lista, pero los App Links, la web de
  descarga y el _Install Referrer_ esperan a decisiones y pasos de fuera del código (ver «Qué falta y quién lo hace»).

## Contexto

Hasta T3.1 el profesional comparte solo el código (`7K3M-9Q2X`) y el cliente lo escribe en el alta (ADR 0016). T3.2 pide que un
enlace abra la app en el alta con el código ya puesto. Al empezar:

- El esquema `evocoach-<variante>://` ya está registrado en el manifiesto (`app.config.ts`), y Expo Router convierte una ruta
  de `src/app/` en destino de enlace sin más configuración.
- La navegación por zonas (ADR 0017) deja cerradas todas las rutas de zona hasta saber el acceso. Un enlace en frío llega
  con el acceso sin resolver (la sesión y el perfil se están leyendo) y, si va a una ruta de una zona, se pierde.
- El dominio no está decidido (T0.1, ADR 0001: marca pendiente de la consulta de T0.14). Un App Link de Android exige un
  dominio propio que sirva `/.well-known/assetlinks.json` con el `applicationId` y la huella SHA-256 de la firma, y la web de
  `web/` (ADR 0019) aún no se despliega en ningún dominio definitivo (va con `noindex`).
- El _Install Referrer_ (pasar el código por Google Play a quien instala la app desde el enlace) necesita un módulo nativo
  (`expo-application`, que no está en el cliente de desarrollo: pide reconstruirlo, y las compilaciones gastan cuota de EAS,
  ADR 0013) y una ficha publicada en Play (T0.2, T10.7), que tampoco existe.
- Un código de invitación es una credencial de un solo uso que une a quien la tenga con un profesional. El borrador del alta ya
  se decidió solo en memoria por eso (ADR 0016).

## Decisión

1. **Una ruta pública `src/app/invite/[code].tsx`** (`InviteLinkScreen`, en la feature de alta). `AppNavigator` la deja fuera de
   toda guarda, igual que `/`. Su trabajo es mínimo: lee el código, lo guarda y manda al ancla (`<Redirect href="/" />`), que
   lleva a la persona a donde le toque (acceso, alta o su zona). Sirven tanto `evocoach-<variante>://invite/<código>` como
   `https://<dominio>/invite/<código>`: el router solo mira la ruta.
2. **El código pendiente vive solo en memoria** (`usePendingInvitation`, Zustand), aparte del borrador del alta: el borrador se
   vacía al elegir el rol (`chooseRole`) y el enlace llega antes. Reglas:
   - se guarda normalizado (`parseInvitationLinkCode`: lo mismo que acepta el campo de la pantalla); un código que no vale se
     avisa con el texto de `invitation_invalid` y no se guarda;
   - cerrar sesión **no** lo borra (el enlace llega con la sesión cerrada, y se abre antes de entrar o de crear la cuenta);
   - se borra cuando el alta ya está hecha (`useDiscardDraftWhenFinished`: quien ya es profesional o cliente no crea otra
     cuenta con él) y cuando la comprobación del código sale bien (ya se usó). **Enmendado por el ADR 0027:** un cliente con el
     alta hecha lo conserva mientras no tenga profesional (lo canjea desde «Hoy»); solo un profesional, o un cliente que ya
     tiene profesional, lo descarta;
   - si la app se reinicia antes de usarlo, se pierde: la persona lo escribe a mano, como hoy.
3. **El alta lo recoge sin saltarse nada**: la elección del rol enseña un aviso («Has abierto una invitación…») y, al elegir
   «Soy cliente», el campo del código sale ya escrito. **No se comprueba solo**: la persona pulsa «Comprobar código» y
   confirma quién invita. Así abrir un enlace no gasta ninguno de los 10 intentos por hora (compartidos con el canje) y un
   enlace fabricado no puede agotarlos, y el rol sigue siendo una elección de la persona (es permanente).
4. **Los App Links se activan por configuración, no por código**: `app.config.ts` lee `INVITE_LINK_HOST` (variable de EAS por
   perfil, no secreta). Con ella añade un `intentFilter` `VIEW` con `autoVerify` para `https://<dominio>/invite/…` y deja el
   dominio en `extra.inviteLinkHost`; sin ella no hay filtro ni enlace en el mensaje. Un valor mal escrito rompe la compilación
   (no se ignora). El mensaje de compartir añade el enlace solo cuando el dominio está: el código va siempre, por si el enlace
   no se puede abrir. La expresión que valida el dominio vive en dos sitios (`app.config.ts`, porque el cargador de Expo evalúa
   el fichero con `require` de Node y no resuelve imports a `.ts`, y `src/core/config/invite-link-host.ts`); una prueba exige
   que opinen igual.
5. **El _Install Referrer_ y la página de descarga quedan fuera.** No se instala `expo-application` ni se toca `web/` hasta que
   haya dominio y ficha en Play: sin ellos no se pueden probar, y lo primero obliga a reconstruir el cliente.
6. **El destino pendiente genérico sigue siendo de T8.11.** El enlace de invitación no lo necesita (su destino es siempre el
   mismo paso del alta); las notificaciones, cuyo destino es una pantalla interna de una zona, sí.

## Qué falta y quién lo hace

Para activar los App Links de una variante (p. ej. `production`, con el dominio ya confirmado):

1. **Dominio** (T0.1): decidir cuál sirve los enlaces (`evocoach.es` u otro) y tener la web desplegada ahí. _Lo hace el usuario._
2. **Huella SHA-256 de la firma**: `npx eas-cli credentials -p android` → perfil → «SHA256 Fingerprint» (con Play App Signing,
   la de Play Console → Configuración → Firma de apps). _Es del usuario: tiene las credenciales de EAS y Play._
3. **`/.well-known/assetlinks.json`** en ese dominio, con `Content-Type: application/json` y por HTTPS:
   ```json
   [
     {
       "relation": ["delegate_permission/common.handle_all_urls"],
       "target": {
         "namespace": "android_app",
         "package_name": "<applicationId de la variante, p. ej. es.evocoach.staging>",
         "sha256_cert_fingerprints": ["<huella>"]
       }
     }
   ]
   ```
   Se publica desde `web/public/.well-known/` (ADR 0019). No se commitea con una huella inventada: una de más abriría la app a
   quien firme con ella. Cada variante con App Links lleva su `package_name` y su huella.
4. **La web responde en `/invite/<código>`** (sin la app instalada abre el navegador): un texto breve con el enlace a la ficha de
   Play. Hace falta una única página estática y una regla del alojamiento que sirva `/invite/*` con ella. _Tarea de la landing
   (TW.x), tras T0.1._
5. **`INVITE_LINK_HOST` en el perfil de EAS** de esa variante y **una compilación nueva**: el `intentFilter` es del manifiesto
   nativo, no se actualiza por OTA. _Gasta cuota de EAS: pide permiso (ADR 0013)._
6. **Comprobación en el móvil**: `adb shell pm get-app-links <applicationId>` debe decir `verified` para el dominio, y abrir
   el enlace desde un mensaje debe saltar directo a la app.
7. **_Install Referrer_** (más adelante, con la ficha en Play): la página del paso 4 envía a Play con
   `&referrer=invite%3D<código>`, y la app lee `getInstallReferrerAsync()` de `expo-application` en el primer arranque y guarda
   el código como pendiente. Tiene que ir con una reconstrucción del cliente.

Hasta entonces, el enlace funciona con el esquema de la app (`evocoach-development://invite/<código>`, que sirve para probarlo
con `adb shell am start -W -a android.intent.action.VIEW -d "evocoach-development://invite/7K3M9Q2X"`), y el profesional
sigue compartiendo el código.

## Alternativas descartadas

- **Guardar el código en el almacén cifrado (`expo-secure-store`) para sobrevivir a un reinicio.** Es una credencial; el
  borrador del alta ya se decidió sin disco, y perderla solo cuesta escribir 8 caracteres. Si más adelante el reinicio durante
  el alta resulta frecuente, se puede añadir con caducidad corta.
- **Comprobar el código nada más abrir el enlace** (para saltar directamente a la tarjeta de «¿Es tu profesional?»). Gasta un
  intento sin que la persona lo haya pedido, deja que un enlace malicioso agote los de la víctima y obliga a saber ya el rol.
- **Elegir «cliente» al abrir el enlace.** El rol es permanente: lo decide la persona, no el enlace.
- **Un destino pendiente genérico en el ancla ya (ADR 0017).** Más superficie para un solo caso, que además cabe en una ruta
  propia. Se construye en T8.11 con dos casos reales.
- **Importar el validador desde `src/` en `app.config.ts`.** No funciona con el cargador de Expo (probado: «Cannot find module»).

## Consecuencias

- **El enlace con el esquema ya funciona** con el cliente de desarrollo o con un build que traiga la ruta (es JS, sirve por
  Metro u OTA); los App Links, no, hasta los pasos de arriba.
- **El enlace no se escribe en registros ni en Sentry**: lleva una credencial. La ruta no registra nada, no hay integración de
  navegación de Sentry que anote la dirección (y sus migas pasan por la lista de permitidos, ADR 0021) y `AppError` no
  conserva parámetros. Quien añada una (T10.2, trazas) debe quitar `/invite/<código>` del nombre de las transacciones.
- **Un cliente que ya tiene cuenta y abre un enlace** acaba en su zona y el código se descarta. Vincularse a otro profesional
  desde dentro (canje fuera del alta) es T3.3/T3.5 (ADR 0027: si no tiene profesional, conserva el código y lo canjea desde «Hoy»).
- **El applicationId del `assetlinks.json` ya es el definitivo**: `es.evocoach` en producción (`es.evocoach.staging` en staging;
  ADR 0001, 2026-12-19). Falta la huella SHA-256: la de la firma de Play aparece tras la primera subida a Play Console.
- **No verificado en un Android real**: ni el esquema con `adb`, ni TalkBack con el aviso del rol, ni los App Links. Las pruebas
  son de Jest (`src/__tests__/invite-link.test.tsx`: enlace con y sin sesión, alta, alta completa, código inválido, sobrevivir
  a la entrada y al cierre de sesión), más la comprobación del cargador real de Expo (`npx expo config`) con y sin
  `INVITE_LINK_HOST`.
