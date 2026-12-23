# Avisos push en Android: Firebase, EAS y cómo probarlos

Decisiones en el [ADR 0075](../adr/0075-push-en-android-google-services-fuera-del-repositorio-y-clave-fcm-solo-en-eas.md).

- Proyecto de Firebase: `evocoach-caad4`.
- Apps Android dadas de alta: `es.evocoach.dev` y `es.evocoach.staging`. Falta `es.evocoach` (producción).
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

1. Abre <https://expo.dev> → proyecto `evocoach` → _Project settings_ → _Credentials_.
2. En _Android_, elige el identificador `es.evocoach.staging` (o _Add application identifier_ si no está).
3. _Service credentials_ → _FCM V1 service account key_ → _Add a service account key_ → _Upload new key_ → sube el `.json` → _Save_.
4. Repite con `es.evocoach.dev` eligiendo la clave ya subida (solo si vas a probar avisos en el cliente de desarrollo).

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
   npx supabase functions deploy send-push --project-ref <ref>
   ```

3. Genera un secreto y dáselo a la función. No lo pegues en el chat ni lo commitees:

   ```powershell
   $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
   npx supabase secrets set "SEND_PUSH_SECRET=$secret" --project-ref <ref>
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

## Si algo falla

- La tarjeta dice «No se han podido activar los avisos en este dispositivo»: la build no lleva `google-services.json`, el móvil no tiene Google Play o no hay red.
- Hay token pero el aviso no llega: falta la clave del paso 2 para ese `applicationId`, o el ahorro de batería del fabricante está bloqueando la app.
