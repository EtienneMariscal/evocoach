# Avisos push en Android: Firebase, EAS y cómo probarlos

Decisiones en el [ADR 0075](../adr/0075-push-en-android-google-services-fuera-del-repositorio-y-clave-fcm-solo-en-eas.md).

- Proyecto de Firebase: `evocoach-caad4`.
- Apps Android dadas de alta: `es.evocoach.dev`, `es.evocoach.staging` y `es.evocoach` (producción).
- Proyecto de EAS: `@tienn73/evocoach`.
- En las credenciales de EAS puede aparecer `app.evocoach.staging`: es el identificador ANTIGUO (antes del 19-12-2026). No subas nada ahí: usa `es.evocoach.staging`
  (_Add application identifier_ si no está).

Hay DOS ficheros distintos de Firebase. No los confundas:

| Fichero | Para qué | ¿Secreto? | Dónde va |
|---|---|---|---|
| `google-services.json` | La app pide el token del dispositivo | No (identificadores públicos), pero no se commitea | Variable de fichero en EAS |
| Clave de cuenta de servicio (`evocoach-caad4-firebase-adminsdk-….json`) | Expo ENVÍA el aviso (FCM V1) | **SÍ** | Credenciales de EAS, y en ningún otro sitio |

## 1. `google-services.json` (va dentro de la build)

Se descarga en Firebase → Configuración del proyecto → General → «Tus apps». El fichero trae todas las apps Android dadas de alta, así que descárgalo
DESPUÉS de añadirlas todas y usa ese único fichero.

```powershell
npx eas-cli env:set --name GOOGLE_SERVICES_JSON --type file --value "C:\ruta\google-services.json" --visibility sensitive --environment preview --environment development
```

En local es opcional: cópialo como `google-services.json` en la raíz del proyecto (git lo ignora).

Sin la variable, una build de Android en EAS falla al leer la configuración, a propósito.

## 2. Clave de cuenta de servicio (para enviar)

No hace falta para construir la app ni para registrar el token; sí para que llegue un aviso. No la pegues en un chat ni la metas en el repositorio.

**En Firebase** (descarga la clave):

1. Abre <https://console.firebase.google.com/project/evocoach-caad4/settings/serviceaccounts/adminsdk> (Configuración del proyecto → «Cuentas de servicio»).
2. Pulsa «Generar nueva clave privada» (_Generate new private key_) y confirma con «Generar clave». Se descarga un `.json`.

**En Expo** (súbela):

La página web de Expo pide antes un almacén de claves (`.jks` o `.p12`) si ese identificador aún no ha tenido ninguna build. No lo crees ni lo subas: desde la terminal no hace falta. Con `main` al día:

```powershell
npx eas-cli credentials -p android
```

1. Perfil `preview` → _Google Service Account_ → _Manage your Google Service Account Key for Push Notifications (FCM V1)_.
2. Si la clave ya está en la cuenta de Expo, _Select an existing Google Service Account Key_; si no, _Set up a Google Service Account Key_ y la ruta del `.json`.
3. Repite con el perfil `development` solo si vas a probar avisos en el cliente de desarrollo.

`es.evocoach.staging` la tiene asignada desde el 2026-12-23 y `es.evocoach`, desde el 2026-12-30.

Después borra el `.json` de Descargas o guárdalo en un gestor de contraseñas. Si alguna vez se filtra, revócala en Google Cloud → IAM → Cuentas de servicio y
sube otra.

## 3. Build

Consume cuota y exige el árbol de git limpio.

```powershell
npx eas-cli build -p android --profile preview
```

## 4. Probar que llega

1. Instala el APK, entra y ve a Ajustes → Avisos → «Activar avisos». Acepta el permiso. Debe decir «Avisos activados en este dispositivo».
2. Copia el token. En el editor SQL del proyecto de staging:

   ```sql
   select expo_token, platform, last_seen_at from public.push_tokens
   where revoked_at is null and invalidated_at is null order by last_seen_at desc limit 5;
   ```

3. En <https://expo.dev/notifications>, pega el token, escribe un título y un texto GENÉRICOS (nunca datos de salud) y envía.
4. Comprueba que llega con la app en segundo plano y en primer plano (SDK 58 enseña también los que llegan con la app abierta).
5. Cierra la sesión y repite la consulta: el token debe tener `revoked_at`.

## 5. El envío desde el servidor (`send-push`, ADR 0076)

Necesita permiso expreso: toca el proyecto alojado.

1. Aplica la migración 032 a staging (`npx supabase db push --remote=<ref>`, primero con `--dry-run`).
2. Despliega la función (`verify_jwt` sale de `supabase/config.jsonc`, desactivado a propósito):

   ```powershell
   npx supabase functions deploy send-push --remote=<ref>
   ```

3. Genera un secreto y dáselo a la función. No lo pegues en el chat ni lo commitees:

   ```powershell
   $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
   npx supabase secrets set "SEND_PUSH_SECRET=$secret" --remote=<ref>
   ```

4. En el editor SQL del proyecto, guarda en Vault la URL del proyecto y el MISMO secreto (sin ellos el job no llama a nada):

   ```sql
   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
   select vault.create_secret('<el secreto>', 'send_push_secret');
   ```

5. Comprueba que corre:

   ```sql
   select job, last_run_at, last_count from private.job_runs where job = 'send_push';
   select status_code, content, created from net._http_response order by created desc limit 5;
   select status, error, count(*) from public.notifications group by 1, 2;
   ```

Con la «seguridad reforzada» de push activada en Expo, añade el secreto `EXPO_ACCESS_TOKEN`.

## 6. Prueba manual completa (cierra M8)

Lo que ninguna prueba automática ve: que Android enseñe los avisos y entregue la pulsación. Se hace una vez, con todo lo anterior listo: la build (§3), la clave
de FCM (§2) y `send-push` desplegada con sus secretos (§5). Hacen falta un profesional y un cliente vinculados en staging (con datos inventados) y, mejor, dos móviles;
con uno solo, cambia de cuenta entre pasos: el aviso solo llega a la cuenta que tiene la sesión abierta en ese móvil.

Apunta el resultado en la última columna. El envío corre cada minuto: espera hasta dos antes de dar un paso por fallido.

**A. Llegan**

| # | Qué hacer | Qué tiene que pasar | Resultado |
|---|---|---|---|
| 1 | Cliente: Ajustes → Avisos → «Activar avisos» y aceptar el permiso | «Avisos activados en este dispositivo.» | |
| 2 | Cliente con la app en segundo plano; el profesional publica un plan | Llega «Tu plan se ha actualizado», sin nombres ni datos | |
| 3 | Lo mismo con la app del cliente abierta | También se ve | |
| 4 | Lo mismo con la app cerrada (deslizarla fuera de «recientes») y el móvil bloqueado | Llega. NO uses «Forzar detención»: Android deja de entregar avisos hasta que se abre la app | |
| 5 | Profesional: asigna al cliente un cuestionario para hoy, pasadas las 08:00 | En menos de 15 min llega «Tienes un check-in pendiente» | |
| 6 | Profesional con los avisos activados: baja el umbral de inactividad a 1 día, con un cliente que no registre nada desde ayer | Pasadas las 09:00, en menos de 15 min llega «Revisa tu panel», una sola vez ese día, y el Panel marca a ese cliente como inactivo | |

**B. Al pulsar, abren su pantalla**

| # | Qué hacer | Qué tiene que pasar | Resultado |
|---|---|---|---|
| 7 | Pulsar el del plan con la app cerrada | Abre la pestaña Plan | |
| 8 | Pulsar el del plan con la app abierta en otra pantalla | Va a la pestaña Plan, ya con el plan nuevo | |
| 9 | Pulsar el del check-in | Abre el formulario de ese check-in | |
| 10 | Pulsar el de inactividad (profesional) | Abre la ficha de ese cliente | |
| 11 | Con un aviso recibido y sin pulsar: cerrar sesión, pulsarlo y entrar con la misma cuenta | Al entrar, abre su pantalla | |
| 12 | Tras abrir la app con un aviso: salir a inicio, `adb shell am kill es.evocoach.staging` y volver desde «recientes» | Se abre normal, SIN repetir la pantalla del aviso. Si la repite, es el límite que anota el ADR 0080: hay que arreglarlo | |
| 12 bis | Con un aviso recibido y sin pulsar: salir a inicio, `adb shell am kill es.evocoach.staging` y pulsar el aviso | Abre la pantalla del aviso, no la inicial (ADR 0090). Repetirlo habiendo abierto antes la app con OTRO aviso: abre la del nuevo | |
| 12 ter | Lo mismo con un enlace: inicio, `am kill` y `adb shell am start -W -a android.intent.action.VIEW -d "evocoach-staging://invite/7K3M9Q2X"` | Se guarda el código de invitación, como con la app abierta | |

**C. No llegan cuando no toca**

| # | Qué hacer | Qué tiene que pasar | Resultado |
|---|---|---|---|
| 13 | Cliente: poner «Horas sin avisos» que incluyan ahora mismo y terminen en unos minutos; el profesional publica | No llega nada hasta que acaban esas horas; entonces sí | |
| 14 | Cliente: desmarcar «Plan nuevo o actualizado» y guardar; el profesional publica | No llega, tampoco después de volver a marcarlo | |
| 15 | Cliente: cerrar sesión; el profesional publica | No llega. El token ya no sale en la consulta de §4 | |
| 16 | Entrar en ese móvil con OTRA cuenta de cliente y activar los avisos | El aviso pendiente del anterior no aparece | |

**D. Recordatorios del cliente (no dependen del servidor)**

| # | Qué hacer | Qué tiene que pasar | Resultado |
|---|---|---|---|
| 17 | En un Xiaomi, encender antes «Inicio automático» en los ajustes de evocoach (ADR 0103). Añadir uno de «Peso» para dentro de 5 min, poner el modo avión y cerrar la app | Suena, con unos minutos de margen (de un día para otro, hasta una hora) | |
| 18 | Pulsarlo, aún sin conexión | Abre «Registrar peso» | |
| 19 | Reiniciar el móvil antes de otro recordatorio, sin abrir la app | Suena | |
| 20 | Cerrar sesión con un recordatorio pendiente | No suena | |

Al terminar, en el editor SQL del proyecto: lo enviado tiene que estar en `sent`, lo desactivado en `cancelled` y nada en `failed`.

```sql
select kind, status, error, count(*) from public.notifications group by 1, 2, 3 order by 1, 2;
select error, checked_at is not null as con_recibo, count(*) from private.push_deliveries group by 1, 2;
```

## Si algo falla

- La tarjeta dice «No se han podido activar los avisos en este dispositivo»: la build no lleva `google-services.json`, el móvil no tiene Google Play o no hay red.
- Un aviso se queda en `queued`: mira el job y la respuesta de la función con las consultas de §5, si la persona tiene un token activo y si está en sus horas sin avisos.
- `failed` con `InvalidCredentials` o `MismatchSenderId`: la clave del paso 2 no es la de ese proyecto de Firebase.
- Hay token pero el aviso no llega: falta la clave del paso 2 para ese `applicationId`, o el ahorro de batería del fabricante está bloqueando la app.
