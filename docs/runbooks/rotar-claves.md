# Cambiar una clave

Para cuando una clave se filtra o toca renovarla. Cambiar algo en el proyecto alojado, en Expo o en Google necesita permiso expreso.

**Si alguien la está usando ya, retírala primero** y arregla después lo que se rompa. Si no, sigue siempre este orden: crear la nueva → ponerla donde se usa → comprobar → borrar la vieja. Ninguna clave se pega en el chat,
en un commit ni en una captura. Si se ha filtrado, sigue además [`incidente.md`](incidente.md).

## 1. Qué claves hay

| Clave | Dónde vive | Qué puede hacer quien la tenga | Qué se rompe al cambiarla |
| --- | --- | --- | --- |
| Clave secreta de Supabase (`sb_secret_…`) | Supabase la da a las Edge Functions | **Todo**: leer y borrar cualquier dato | Las cinco funciones (§2) |
| Claves antiguas `anon` y `service_role` | Supabase | `service_role`, todo | Nada: la app y las funciones usan las nuevas (§3) |
| Clave de firma de sesiones (ES256) | Supabase | Hacerse pasar por cualquier cuenta | Nada, si se espera antes de revocar (§4) |
| Clave de firma de archivos | Supabase Storage | Abrir cualquier foto o copia de datos | Los enlaces ya dados, que duran 60 s (fotos) o 24 h (copias) (§4) |
| Contraseña de la base | Supabase | **Todo** | Nada: ni la app ni las funciones la usan (§5) |
| `SEND_PUSH_SECRET`, `DELETE_ACCOUNT_SECRET`, `PURGE_ORPHANS_SECRET` | Secretos de las funciones **y** Vault | Lanzar esa función antes de hora. No elige a quién afecta | Esa función, hasta que coincidan los dos sitios (§6) |
| Token personal de Supabase, sesión del CLI | Tu ordenador | **Todo**, y borrar el proyecto | El CLI, hasta volver a entrar (§7) |
| Cuenta de Expo y sus tokens | Expo | Publicar una versión falsa de la app a los móviles | `eas`, hasta volver a entrar (§7) |
| Clave de cuenta de servicio de Google (FCM V1) | Credenciales de Expo | Mandar avisos a los móviles | Los avisos, hasta subir la nueva (§8) |
| Clave de subida de Android | Credenciales de Expo | Firmar una app como nuestra | Las builds (§8) |
| Clave de Resend | Supabase → Auth → SMTP | Mandar correos desde `evocoach.es` | **Los códigos de alta y de recuperar la contraseña** (§9) |
| `SENTRY_AUTH_TOKEN` | Variables de EAS | Subir archivos a Sentry | El nombre de archivo y línea en los errores (§9) |

No son secretas, porque van dentro de la app: la clave `sb_publishable_…`, el DSN de Sentry y `google-services.json`. Verlas publicadas no es un incidente. Cambiar cualquiera de ellas exige actualizar la app.

## 2. Clave secreta de Supabase

Las funciones usan la que se llama `default` y, si no hay ninguna con ese nombre, la única que haya. **Con varias y ninguna `default` no eligen**: prueban con `service_role` (§3) y, si está desactivada, fallan.

> **Vale solo para funciones desplegadas desde un `main` que ya tenga este texto.** Las anteriores solo buscan `default`, y sin ella `photo-access` falla siempre. A 28 de diciembre de 2026, las de staging son anteriores: antes de
> cambiar la clave, despliega las cinco con `npx supabase functions deploy --remote=<ref>`. Cuando estén al día, borra este aviso.

1. En **Settings → API Keys**, crea otra clave secreta con otro nombre. Las funciones siguen con `default`, sin corte. Si la que hay ahora ya no se llama `default`, ponle ese nombre a la nueva: así pasan a usarla y nunca hay dos
   sin ninguna `default`.
2. Borra la antigua. Desde ese momento la filtrada no vale, y no se puede deshacer.
3. Comprueba una función que la use: abre una foto como profesional, o mira que el aviso siguiente sale. Si falla, vuelve a desplegar las cinco. Hazlo con las claves antiguas desactivadas (§3): activas, pueden tapar un fallo.

Si alguien la está usando ya, haz el paso 2 antes que el 1. Las funciones fallan hasta que creas la nueva, pero no se pierde nada: los avisos y los borrados esperan en la base, y el job los repite.

> Sin probar: la documentación de Supabase no dice cuánto tardan las funciones en ver la clave nueva ni si deja reutilizar el nombre de una borrada. Ensáyalo en staging antes de necesitarlo.

## 3. Claves antiguas (`anon` y `service_role`)

Lo mejor es no tenerlas: son dos llaves más que se pueden filtrar, y las funciones solo recurren a ellas si no encuentran la nueva (§2). En **Settings → API Keys**, desactívalas. Es reversible. Después comprueba que la app entra, lee y abre una foto.

Si se filtró `service_role`, desactivarlas no basta: revoca también el secreto antiguo de firma en **Settings → JWT Keys**. Y no las vuelvas a activar, porque reviviría la filtrada.

## 4. Claves de firma

**Sesiones** (**Settings → JWT Keys**): crea una clave de reserva y pulsa _Rotate keys_. Nadie pierde la sesión.

- Renovación normal: espera al menos 1 hora y 15 minutos y revoca la anterior. Es lo que tardan en caducar las sesiones firmadas con ella.
- Clave filtrada: revócala en el acto. La app pide una sesión nueva sola.

**Archivos** (**Storage → URL Signing Keys**): es otra clave, y cambiar la de sesiones no la toca. Rota y revoca la anterior: todos los enlaces dados dejan de valer. Las copias de datos ya preparadas se vuelven a pedir en la app.

## 5. Contraseña de la base

**Database → Settings → Reset database password.** Guárdala en el gestor de contraseñas. No hay que cambiarla en ningún otro sitio.

## 6. Secretos entre la base y las funciones

Cada uno está en dos sitios y tienen que coincidir. Ejemplo con el de los avisos:

```powershell
$secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
npx supabase secrets set "SEND_PUSH_SECRET=$secret" --remote=<ref>
$secret | Set-Clipboard
```

En el editor SQL, pega el mismo valor:

```sql
select vault.update_secret((select id from vault.secrets where name = 'send_push_secret'), '<el secreto>');
```

Los otros dos son `DELETE_ACCOUNT_SECRET` con `delete_account_secret` y `PURGE_ORPHANS_SECRET` con `purge_orphans_secret`. Usa un valor distinto para cada uno. Hasta que coincidan, la función responde `401` y no hace nada; el
job lo repite en la pasada siguiente. Compruébalo:

```sql
select status_code, created from net._http_response order by id desc limit 5;
```

Al terminar, vacía el portapapeles: `Set-Clipboard $null`.

## 7. Tus cuentas

Un ordenador perdido o una contraseña filtrada valen por todo lo anterior. En cada una, cambia la contraseña, cierra las demás sesiones y comprueba que la verificación en dos pasos está activa.

1. **Correo**: el primero, porque con él se recuperan todas las demás.
2. **Supabase**: borra los tokens en <https://supabase.com/dashboard/account/tokens> y entra otra vez con `npx supabase login`.
3. **Expo**: borra los tokens en <https://expo.dev/settings/access-tokens> y entra otra vez con `npx eas-cli login`.
4. **GitHub**: revoca tokens, claves SSH y aplicaciones que no reconozcas. Revisa los últimos commits de `main`.
5. **Google** (Firebase y Play Console), **OVH** (dominio y correo), **Vercel**, **Resend** y **Sentry**.

## 8. Google y Android

- **Clave de los avisos (FCM V1)**: genera otra y súbela con los pasos de [`push-android.md`](push-android.md) §2. Cuando salga un aviso, borra la vieja en Google Cloud → IAM → Cuentas de servicio → Claves. No hace falta otra build.
- **Clave de subida de Android**: no se renueva por costumbre. Si se filtra o se pierde, se pide el cambio en Play Console y se sube la nueva a Expo con `npx eas-cli credentials -p android`. Vale solo con la firma
  de apps de Google Play activada. La app de staging, que no está en Play, no tiene ese recurso: habría que desinstalarla e instalar otra.

## 9. Resend y Sentry

- **Resend**: crea la clave nueva, pégala como contraseña en Supabase → **Authentication → SMTP** y pide un código de recuperación para una cuenta de prueba. Si llega, borra la vieja en Resend. Hazlo en ese orden: sin SMTP no
  puede entrar nadie nuevo.
- **`SENTRY_AUTH_TOKEN`**: crea otro token de organización, cámbialo en las variables de EAS (`preview` y `production`) y revoca el viejo.
- **DSN de Sentry**: solo si alguien nos llena el proyecto de errores falsos. La clave nueva se pone en EAS, para la siguiente versión de la app, y en Vault (`sentry_dsn`, [`metricas.md`](metricas.md) §5).

## 10. Cuándo renovarlas sin que pase nada

Una vez al año, las de firma de sesiones (§4), las tres de §6 y la de Resend. Las demás, solo si se filtran o si alguien deja de tener acceso.
