# 0015 · Acceso por código de correo, sin enlaces ni PKCE

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: T2.6 (el SMTP propio en la UE y la prueba en un Android real quedan pendientes, ver Consecuencias)

## Contexto

Una app nativa no tiene a dónde redirigir un enlace de correo: haría falta un dominio propio (T0.1, pendiente), App Links y
un flujo de «abrir con la app» (T3.2). Las plantillas de correo por defecto de Supabase envían un enlace. El plan (§1, D2)
fija correo + contraseña + código por correo. PKCE existe para proteger la vuelta de una redirección; sin redirecciones no
aporta nada.

## Decisión

1. **Verificar el correo y recuperar la contraseña se hacen con un código de 6 dígitos** que caduca a los 10 minutos
   (`auth.email.otp_length` y `otp_expiry`; la longitud la fija el servidor y la app acepta de 6 a 10, ver [ADR 0046](0046-longitud-del-codigo-de-correo-la-fija-el-servidor.md)). Las plantillas `supabase/templates/confirmation.html` y `recovery.html` llevan
   `{{ .Token }}` y ningún enlace. `flowType` se queda en el valor por defecto; no se usa PKCE ni `signInWithOtp`.
2. **Alta**: `signUp` + `verifyOtp({ type: 'signup' })`; la sesión se abre al verificar y `useSessionStore` se entera por
   `onAuthStateChange`. **Acceso**: `signInWithPassword`; si el correo no está verificado (`email_not_confirmed`) se pide otro
   código y se lleva a verificarlo.
3. **Recuperación en una sola pantalla** (código + contraseña nueva): `resetPasswordForEmail`, luego `verifyOtp({ type:
'recovery' })` y `updateUser({ password })`. Verificar el código abre una sesión de verdad (evento `PASSWORD_RECOVERY`), así
   que `AuthGate` (que saca de las pantallas de acceso a quien tiene sesión) hace una excepción: mientras
   `useRecoveryStore.pending` está activo, y solo en `/reset-password`, deja ver la pantalla. Si el código valió y la contraseña
   se rechaza, se reintenta solo con otra contraseña (el código no se puede usar dos veces).
4. **Errores**: las pantallas enseñan siempre el texto del código de error de la app (`errors:<código>`), nunca el mensaje del
   servidor (que puede repetir lo escrito). `mapSupabaseError` (antes `classifyAuthError`; ADR 0018) traduce lo que devuelve `supabase-js`; la prueba con las clases
   reales de error avisa si la librería cambia un nombre o un código.
5. **Enumeración de cuentas** (comprobado contra Supabase local, CLI 3.4.0):
   - alta con un correo ya registrado y verificado → `user_already_exists` (la pantalla dice «Ya hay una cuenta…»);
   - recuperación → responde igual exista o no el correo (la pantalla siempre pasa a pedir el código);
   - acceso → `invalid_credentials` tanto con un correo inexistente como con una contraseña mala.

   Se acepta que el alta revele si un correo existe: ocultarlo en la pantalla no lo evita, porque cualquiera puede llamar a la API
   directamente, y a quien se equivoca de pantalla le ahorra esperar un código que nunca llega. Se limita con los topes del
   servidor (`sign_in_sign_ups`: 30 cada 5 minutos por IP). Valorar un CAPTCHA (hCaptcha o Turnstile) antes de la beta pública.
6. **Reenvío**: el cliente espera 60 s entre códigos, igual que `auth.email.max_frequency`; el servidor responde
   `over_email_send_rate_limit` si se adelanta.
7. **Contraseña**: 10 caracteres como mínimo (ADR 0012) y 72 BYTES como máximo (límite de bcrypt; el servidor cuenta bytes de UTF-8, así que cada tilde o «ñ» vale 2, comprobado en local), sin reglas de composición y con
   botón de mostrar u ocultar. Al entrar solo se exige que no esté vacía: no se aplica la regla nueva a cuentas antiguas.

## Consecuencias

- **SMTP de `staging` (2026-12-19): Resend**, configurado por el usuario en el panel de Supabase, con remitente
  `no-reply@evocoach.es`. DNS en OVH: DKIM (`resend._domainkey`) y SPF del subdominio de envío (`send.evocoach.es`). **Falta
  DMARC** (`_dmarc.evocoach.es`, empezar con `p=none`). El alta llega y verifica en un Android real (correo del 2026-12-05
  con la plantilla de `confirmation.html` y un código de 8 dígitos, ADR 0046).
- **Resend no es «SMTP en la UE»**, como pedía esta decisión: aunque se elija la región de Irlanda, sus datos y registros
  (correo de destino, asunto, cuerpo con el código) se guardan en EE. UU., con su DPA y las cláusulas contractuales tipo.
  El dominio tiene además activado Forge, que según Resend envía solo desde EE. UU. Se acepta porque solo ve el correo y el
  código, nunca datos de salud, igual que Supabase (también de EE. UU., ADR 0004). Va en la lista de subencargados de la
  política de privacidad (T9.1) y lo revisa la gestoría (T0.14). Quien entra en Resend ve los códigos: verificación en dos pasos.
- **Pendiente en `staging`**: el ASUNTO de las plantillas sigue el de Supabase en inglés («Confirm your email address»): poner
  los de `config.jsonc`; probar la recuperación de contraseña en el móvil; comprobar que la caducidad del código es de 600 s,
  como dicen las plantillas, y que la contraseña mínima es de 10. Producción repetirá todo con su propia clave de Resend.
- Abandonar la pantalla de la contraseña nueva deja la sesión abierta, con la contraseña antigua: quien comprobó el código ya ha
  demostrado ser dueño del correo, así que no es una escalada.
- El correo viaja entre pantallas como parámetro de ruta (`/verify-code?email=…`), sin guardarse en ningún almacén. Al integrar
  Sentry (T2.10) hay que quitar los parámetros de ruta de los breadcrumbs y de los nombres de transacción: el correo es un dato
  personal que no debe salir en los informes de error.
- Los códigos de prueba en local se leen en Mailpit (`http://127.0.0.1:54324`).
- La navegación provisional (`AuthGate`, la pantalla de inicio) la sustituyó T2.8 ([ADR 0017](0017-navegacion-por-rol.md)): la
  excepción de la recuperación de contraseña es ahora `useIsRecoveringPassword()` en `resolveAccess`. El cierre de sesión
  definitivo es de T2.12.

## Alternativas descartadas

| Opción                                       | Por qué no                                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Enlace mágico por correo + PKCE              | Exige dominio, App Links y abrir la app desde el correo (T3.2); más piezas para el mismo resultado. |
| Acceso solo con código (`signInWithOtp`)     | El plan fija contraseña; un correo por cada acceso gasta el tope de envíos y depende del buzón.    |
| Ocultar en el alta si el correo ya existe    | No impide la enumeración por la API y deja a la persona esperando un código que no llega.          |
| Dos pantallas para recuperar (código, luego contraseña) | Obliga a una marca global que sobreviva a la navegación; con una sola pantalla basta la ruta.   |
