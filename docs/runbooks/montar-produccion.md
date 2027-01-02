# Montar producción

Crea el Supabase de producción y apunta a él la app de Play. Se hace una vez, antes de que alguien guarde un dato real. Por qué va en una organización aparte y en Irlanda: [ADR 0022](../adr/0022-region-supabase-irlanda.md).

Cada paso que toca Supabase, EAS o Play necesita permiso expreso. En las órdenes, `<ref>` es el identificador del proyecto **nuevo**: compruébalo siempre antes de pulsar Intro, porque a simple vista no se distingue del de staging.
Ninguna clave se pega en el chat ni en un commit.

## 0. Antes de pagar

Cuando esto esté listo, o le falte una semana:

- [ ] Textos legales definitivos en la app (T9.1). Hoy `CONSENT_VERSIONS` es `0.1`, provisional. Al subirlas a `1.0`, la app vuelve a preguntar a quien ya tenga cuenta (ADR 0114).
- [ ] Evaluación de impacto y registro de tratamientos (T9.10).
- [ ] Web con la política de privacidad y la solicitud de borrado (T9.8).
- [ ] Respuesta de Google sobre si la cuenta de Play tiene que ser de organización. Puede obligar a cambiar de cuenta.
- [ ] Decidido de dónde salen los alimentos. Producción empieza **sin ninguno**: o se importa el catálogo ([`data-sources.md`](../legal/data-sources.md), pendiente del abogado), o cada profesional crea los suyos.
- [ ] `main` en verde, y staging con todas sus migraciones y funciones.

## 1. Organización y proyecto

Lo haces tú, en <https://supabase.com/dashboard>. Aquí empieza el pago: unos 25 USD al mes, en dólares y con tarjeta, más el impuesto que toque.

1. **New organization**, plan **Pro**. No subas a Pro la de ahora: staging pasaría a pagar unos 10 USD al mes.
2. En la facturación de la organización, pon tu dirección y tu NIF, y deja activado el **Spend Cap**. Es un tope al consumo extra, pero no cubre el servidor de un segundo proyecto ni los añadidos.
3. Activa la verificación en dos pasos en tu cuenta y exígela en la organización.
4. **New project** dentro de esa organización:

   | Campo | Valor |
   | --- | --- |
   | Nombre | `evocoach-prod` |
   | Región | **West EU (Ireland), `eu-west-1`**. No se puede cambiar después |
   | Contraseña de la base | Generada, y al gestor de contraseñas |
   | Data API | Activada |
   | Exponer tablas nuevas automáticamente | **No** |
   | RLS automático en tablas nuevas | Sí, como en staging |
   | Tamaño | Micro, el que incluye el plan |

5. En **Database → Settings**, activa **SSL Enforcement**. Reinicia la base, así que hazlo ahora. No actives las restricciones de red: bloquearían el CLI en cuanto cambie la IP de tu casa.
6. Anota en [`docs/legal/README.md`](../legal/README.md) la organización nueva y la fecha: el contrato de datos se acepta por organización.

## 2. Base de datos

Con `main` al día:

```powershell
npx supabase db push --remote=<ref> --dry-run
```

Tienen que salir todas las migraciones, desde la primera. Si sale solo alguna, o ninguna, **para: es otro proyecto**.

```powershell
npx supabase db push --remote=<ref>
```

- **Nunca con `--include-seed`**: `seed.sql` crea cuentas de prueba con contraseña conocida.
- **Nunca `supabase config push`**: `config.jsonc` es la configuración local y pondría su dirección (`127.0.0.1`), códigos de 6 cifras y 2 correos por hora.

Comprueba que ha quedado igual que staging. Ejecuta esto en el editor SQL de los **dos** proyectos: todas las filas tienen que coincidir. Probado el 2027-01-01 con una base local recién creada: salió idéntica a staging.

```sql
select * from (
  select 'columnas' as que, count(*) as n, md5(string_agg(x, '|' order by x)) as huella
  from (select concat_ws(',', table_schema, table_name, column_name, data_type, is_nullable, column_default) as x
    from information_schema.columns where table_schema in ('public', 'private')) t
  union all select 'funciones', count(*), md5(string_agg(x, '|' order by x))
  from (select replace(pg_get_functiondef(oid), chr(13), '') as x
    from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and proname <> 'rls_auto_enable') t
  union all select 'políticas', count(*), md5(string_agg(x, '|' order by x))
  from (select replace(p::text, chr(13), '') as x from pg_policies p where schemaname in ('public', 'private', 'storage')) t
  union all select 'permisos de tablas', count(*), md5(string_agg(x, '|' order by x))
  from (select concat_ws(',', c.oid::regclass, a.grantee::regrole, a.privilege_type) as x
    from pg_class c, aclexplode(c.relacl) a where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and a.grantee <> 0) t
  union all select 'permisos de funciones', count(*), md5(string_agg(x, '|' order by x))
  from (select concat_ws(',', p.oid::regprocedure, a.grantee::regrole, a.privilege_type) as x
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname <> 'rls_auto_enable' and a.grantee <> p.proowner) t
  union all select 'triggers', count(*), md5(string_agg(x, '|' order by x))
  from (select pg_get_triggerdef(oid) as x from pg_trigger
    where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace in ('public'::regnamespace, 'private'::regnamespace))) t
  union all select 'tareas', count(*), md5(string_agg(x, '|' order by x))
  from (select concat_ws(',', jobname, schedule, command, active) as x from cron.job) t
  union all select 'buckets', count(*), md5(string_agg(x, '|' order by x))
  from (select concat_ws(',', id, public, file_size_limit, allowed_mime_types::text) as x from storage.buckets) t
) h order by que;
```

Si una no coincide, no sigas. Y en producción, estas dos tienen que dar `0` y `62`:

```sql
select count(*) from auth.users;
select count(*) from public.exercises;
```

Los jobs ya están en marcha. Los que llaman a una función no hacen nada hasta el paso 3.

## 3. Funciones y secretos

Despliega las cinco. Cuáles piden sesión sale de `supabase/config.jsonc`: no añadas `--no-verify-jwt`.

```powershell
npx supabase functions deploy --remote=<ref>
```

Genera los tres secretos, distintos de los de staging. Esto los guarda en las funciones y deja en el portapapeles lo que va en Vault:

```powershell
$ref = '<ref>'
$sql = @("select vault.create_secret('https://$ref.supabase.co', 'project_url');")
foreach ($name in 'SEND_PUSH_SECRET', 'DELETE_ACCOUNT_SECRET', 'PURGE_ORPHANS_SECRET') {
  $value = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  npx supabase secrets set "$name=$value" --remote=$ref
  if ($LASTEXITCODE -ne 0) { throw "No se ha guardado $name. Repite el bloque entero." }
  $sql += "select vault.create_secret('$value', '$($name.ToLower())');"
}
$sql | Set-Clipboard
```

Pégalo en el editor SQL de producción y ejecútalo. Después **borra esa consulta del editor**, que guarda lo que escribes, y vacía el portapapeles con `Set-Clipboard $null`.

Si en Expo está activada la seguridad reforzada de avisos, las funciones necesitan además `EXPO_ACCESS_TOKEN`.

Comprueba que las tres aceptan su secreto. Esto las llama ahora; sin cuentas ni archivos, no tienen nada que hacer:

```sql
select f.name, net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/' || f.name,
  body := '{}'::jsonb,
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-' || f.name || '-secret', s.decrypted_secret),
  timeout_milliseconds := 10000
)
from (values ('send-push'), ('delete-account'), ('purge-orphans')) as f (name)
join vault.decrypted_secrets s on s.name = replace(f.name, '-', '_') || '_secret';
```

Unos segundos después tiene que haber tres `200`. Un `401` es que los dos secretos no coinciden; menos de tres filas, que falta alguno en Vault:

```sql
select status_code, content, created from net._http_response order by id desc limit 5;
```

## 4. Cuentas y correo

En el panel, a mano. Los nombres pueden variar un poco:

| Dónde | Ajuste | Valor |
| --- | --- | --- |
| Authentication → Sign In / Providers | Registro de usuarios | Activado |
| | Sesiones anónimas y los demás proveedores | Desactivados |
| → Email | Confirmar el correo | Activado |
| | Longitud mínima de la contraseña | 10, sin exigir tipos de caracteres |
| | Rechazar contraseñas filtradas | **Activado**. Solo existe en Pro, así que staging no lo tiene |
| | Pedir la contraseña actual para cambiarla | Activado |
| | Caducidad del código | 600 segundos: los correos dicen «10 minutos» |
| | Longitud del código | 8, como staging (la app acepta de 6 a 10) |
| Authentication → URL Configuration | Site URL | `https://www.evocoach.es` |
| Authentication → Emails → SMTP | Resend | Remitente `no-reply@evocoach.es`, con una **clave nueva** solo para producción |
| → Templates | _Confirm signup_ | Asunto y cuerpo de abajo |
| | _Reset password_ | Asunto y cuerpo de abajo |
| Authentication → Rate Limits | Correos por hora | 30 basta para la prueba. Súbelo si vas a dar de alta a mucha gente a la vez |
| Settings → JWT Keys | Clave en uso | ES256. Si es la antigua (HS256), cámbiala ahora ([`rotar-claves.md`](rotar-claves.md) §4) |
| Settings → API Keys | Claves antiguas `anon` y `service_role` | Desactivadas ([`rotar-claves.md`](rotar-claves.md) §3) |

| Plantilla | Asunto | Cuerpo |
| --- | --- | --- |
| _Confirm signup_ | Tu código de verificación de evocoach | `supabase/templates/confirmation.html` |
| _Reset password_ | Tu código para cambiar la contraseña de evocoach | `supabase/templates/recovery.html` |

Las que trae Supabase mandan un enlace, y la app solo entiende el código.

## 5. La app

El entorno `production` de EAS apunta **a staging** desde el 2026-12-29. Cámbialo por la dirección de producción y su clave pública (`sb_publishable_…`, nunca `sb_secret_…`):

```powershell
npx eas-cli env:set --environment production --name EXPO_PUBLIC_SUPABASE_URL --value "https://<ref>.supabase.co" --visibility plaintext
```

```powershell
npx eas-cli env:set --environment production --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value "<la clave pública>" --visibility plaintext
```

Comprueba las dos listas: `production` con la dirección nueva y `preview` todavía con la de staging.

```powershell
npx eas-cli env:list production
```

```powershell
npx eas-cli env:list preview
```

Desde aquí, **no publiques ninguna actualización en el canal `production` hasta que todos tengan la versión nueva**: llevaría las variables nuevas a las apps que aún tienen una sesión de staging.

Después, la build. Gasta una de las 15 del mes y exige el árbol limpio:

```powershell
npx eas-cli build -p android --profile production
```

Súbela tú a la pista interna de Play. En cada móvil que tuviera la versión anterior, **desinstala la app antes de instalar esta**: conserva la sesión de staging, que en producción no existe.

## 6. Comprobar

Con dos cuentas tuyas y datos inventados. No sigas con un paso fallido.

| # | Qué hacer | Qué tiene que pasar |
| --- | --- | --- |
| 1 | Crear una cuenta de profesional y otra de cliente | Llega un código de 8 cifras, en español y desde `evocoach.es` |
| 2 | Crear una con la contraseña `password123` | La rechaza |
| 3 | Recuperar la contraseña de una de ellas | Llega el código y deja entrar |
| 4 | Invitar al cliente, vincularlo y publicarle un plan | El cliente lo ve y le llega el aviso |
| 5 | Cliente: marcar una comida y el peso en modo avión, y volver a conectar | El profesional lo ve |
| 6 | Cliente: subir una foto. Profesional: abrirla | Se ve, y sale en los accesos del cliente |
| 7 | Cliente: pedir la copia de sus datos | Se descarga y se abre |
| 8 | En staging: `select count(*) from auth.users;` antes y después | No ha cambiado: la app ya no va allí |

En la base:

```sql
select * from private.job_health();
```

Ninguno en `late` ni en `off`. `never` es normal en los que aún esperan su hora (los diarios, hasta el día siguiente), y `heartbeat` sale en `failing` hasta el paso 7.

Comprueba también el borrado de una de esas cuentas ([`delete-account.md`](delete-account.md) §2), y que **Database → Advisors** solo avisa de lo mismo que en staging.

## 7. Vigilancia y copias

1. Activa el aviso de jobs parados con el entorno `production` ([`metricas.md`](metricas.md) §5). Es también el que avisa de una denuncia ([`denuncias.md`](denuncias.md)): sin él no te enterarías de ninguna.
2. Al día siguiente, mira que en **Database → Backups** hay una copia.
3. Ensaya la restauración en un proyecto nuevo ([`restaurar-copia.md`](restaurar-copia.md) §3 y §7). Solo se puede con Pro, y cuesta céntimos si lo borras al acabar. En el proyecto restaurado, **para las tareas lo primero**: llaman a
   las funciones de producción.
4. Borra las cuentas de prueba.

Las copias **no incluyen las fotos**, y la papelera sigue sin decidir ([ADR 0102](../adr/0102-copia-de-seguridad-de-las-fotos.md)). Decídelo antes de que haya fotos de verdad.

## 8. Abrir la prueba cerrada

Solo ahora, con 12 personas apuntadas durante 14 días seguidos. Desde la primera, este proyecto guarda datos de salud reales:

- Cada migración pasa antes por staging, y antes de una delicada se hace una copia a mano ([`restaurar-copia.md`](restaurar-copia.md) §2).
- Las funciones y las migraciones van antes que la versión de la app que las necesita.
- No se abren datos de personas para probar nada. Para eso está staging.

## Si hay que dar marcha atrás

**Antes del paso 8** no se pierde nada: vuelve a poner en EAS los valores de `preview` y haz otra build. Si vas a tardar en retomarlo, borra el proyecto y pasa la organización a Free, para no seguir pagando.

**Después**, no vuelvas a staging: los datos de las personas están aquí. Se arregla en producción, con [`incidente.md`](incidente.md).
