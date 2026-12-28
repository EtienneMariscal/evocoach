# Restaurar una copia de seguridad

**Antes de nada: ¿hace falta?** Restaurar devuelve la base entera a un momento anterior. Se pierde lo registrado después y vuelven cosas que alguien había quitado (§5). Si solo faltan unas filas, se recuperan sin tocar lo demás
(§3).

Necesita permiso expreso: toca el proyecto alojado.

## 1. Qué copias hay

| | Staging (plan gratuito) | Producción (plan Pro, aún sin crear) |
| --- | --- | --- |
| Base de datos | **Ninguna automática**: solo las que se hagan a mano (§2) | Una al día, 7 días |
| Lo que se puede perder | Todo desde la última hecha a mano | Hasta un día. Con el extra _Point-in-Time Recovery_, unos 100 USD al mes, hasta 2 minutos |
| **Fotos** | **No hay copia** | **No hay copia** |

Las copias de Supabase guardan la base, no los archivos. Una foto borrada no se recupera, aunque su fila vuelva.

## 2. Hacer una copia a mano

Hazla en staging antes de una prueba que pueda romper algo, y en producción antes de una migración delicada. Necesita Docker en marcha.

```powershell
$copia = New-Item -ItemType Directory "$HOME\evocoach-copias\$(Get-Date -Format 'yyyy-MM-dd-HHmm')"
npx supabase db dump --remote=<ref> --data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes -f "$copia\datos.sql"
```

- **Son datos de salud y contraseñas cifradas de personas.** Fuera del repositorio, de OneDrive y de Drive; en un disco cifrado; y bórrala cuando no haga falta. También cuenta para el borrado de datos: una copia olvidada conserva
  a quien pidió irse.
- No lleva el esquema, que sale de las migraciones, ni los secretos de Vault, ni las tareas programadas, que las crean las migraciones.
- Las dos exclusiones son obligatorias: sin ellas la restauración falla por permisos.
- Guarda también la huella (§6), para comparar.

## 3. Recuperar unas filas

Lo más frecuente: un error borró o cambió algo de una persona, y el resto está bien. Se abre la copia aparte y se copian solo esas filas.

**Con una copia hecha a mano**, en tu ordenador (borra la base local, que solo tiene datos inventados):

```powershell
npx supabase start
npx supabase db reset --no-seed
$sql = [IO.File]::ReadAllText("$copia\datos.sql")
[IO.File]::WriteAllText("$copia\cargar.sql", [regex]::Replace($sql, '(?m)^COPY [^\n]+ FROM stdin;\r?\n\\\.\r?\n', ''))
docker cp "$copia\cargar.sql" supabase_db_evocoach:/tmp/datos.sql
docker exec supabase_db_evocoach psql -U postgres -q -1 -v ON_ERROR_STOP=1 -c "select cron.alter_job(jobid, active := false) from cron.job" -c "set session_replication_role = replica" -c "truncate public.exercises cascade" -c "delete from storage.buckets" -f /tmp/datos.sql
docker exec supabase_db_evocoach rm /tmp/datos.sql
```

- La base local tiene que estar en las mismas migraciones que la copia. Si la copia es anterior, sitúa el repositorio en el commit de entonces.
- `cargar.sql` es la copia sin las tablas vacías. Hace falta porque Auth de Supabase va por delante de la versión local: trae columnas que aquí no existen, y una tabla vacía basta para que falle. Si algún día falla una con
  datos (`column … does not exist`), actualiza el CLI (`supabase` en `package.json`).
- Vacía antes los ejercicios y los buckets porque ya los ponen las migraciones, y chocarían con los de la copia.
- Va en una sola transacción: si algo falla, no queda nada a medias.
- Los jobs se quedan parados, para que no cambien nada mientras miras.

Saca las filas que faltan y revísalas antes de escribirlas en el proyecto. Al terminar, **borra los datos de tu ordenador**: la carpeta de la copia y la base local (`npx supabase db reset`).

**Con una copia de Supabase** (plan Pro): **Database → Backups → Restore to a New Project**. Crea otro proyecto, que se paga aparte. Sus tareas programadas **arrancan solas** y llaman a las funciones del proyecto original, porque
copia también Vault. Lo primero, en el proyecto nuevo:

```sql
select cron.alter_job(jobid, active := false) from cron.job;
```

Copia las filas y borra el proyecto nuevo.

## 4. Volver atrás la base entera

Solo si está dañada de verdad. Apunta la hora exacta de la copia que vas a usar.

1. **Cierra la API** ([`incidente.md`](incidente.md) §2), para que nadie escriba algo que se va a perder. Los móviles guardan lo pendiente.
2. **Haz una copia del estado actual** (§2), aunque esté dañado. Es lo único que dice qué cambió después, y §5 lo necesita.
3. **Desactiva el borrado de cuentas**, para que no borre a quien ya se había arrepentido:

   ```powershell
   npx supabase secrets unset DELETE_ACCOUNT_SECRET --remote=<ref>
   (Invoke-WebRequest -Method Post "https://<ref>.supabase.co/functions/v1/delete-account" -SkipHttpErrorCheck).StatusCode
   ```

   Tiene que dar `500`. Con `401` sigue activa: espera y repite.

4. **Restaura**: **Database → Backups**, elige la copia y confirma. El proyecto no responde mientras tanto.
5. **Cierra la API otra vez y para las tareas** (la consulta de §3). La copia es anterior al paso 1, así que las dos cosas vuelven en marcha.
6. **Rehaz lo que no debe volver** (§5). Es obligatorio, no un extra.
7. **Comprueba** (§6).
8. **Abre**: tareas, API y borrado de cuentas, en ese orden.

   ```sql
   select cron.alter_job(jobid, active := true) from cron.job;
   ```

   Para el borrado, pon otro `DELETE_ACCOUNT_SECRET` ([`rotar-claves.md`](rotar-claves.md) §6).

**Si se ha perdido el proyecto entero**: crea otro en la misma región, aplica las migraciones (`db push`) y carga la copia con las órdenes de §3 y la cadena de conexión del proyecto nuevo. Después falta todo lo que no es base de
datos: funciones, secretos, Vault, ajustes de Auth (SMTP, plantillas, contraseñas) y las variables de EAS. La dirección cambia, así que hay que actualizar la app. Al borrar un proyecto, Supabase borra también sus copias.

## 5. Lo que vuelve y no debe

Restaurar deshace también decisiones de las personas. Comprobado en el ensayo (§7):

| Qué vuelve | Qué hay que hacer |
| --- | --- |
| Un **permiso retirado** consta otra vez como dado, y el profesional vuelve a ver esos datos | Repetir la retirada |
| Un **vínculo terminado** vuelve a estar activo | Terminarlo otra vez |
| Una **cuenta que canceló su baja** vuelve a tenerla pedida, y el job la borraría | Repetir la cancelación **antes** de activar el borrado |
| Una **cuenta ya borrada** reaparece | Nada, si la copia tiene menos de 14 días: su petición también vuelve y el job la borra otra vez. Compruébalo |
| Un **dato o una foto borrados** reaparecen. De la foto, solo la fila: el archivo no | Borrar la fila |
| Una **contraseña cambiada** vuelve a ser la anterior | Avisar. Si la cambió porque se la robaron, forzar otra |

Abre la copia del paso 2 en tu ordenador (§3) y busca en ella lo posterior a la copia restaurada:

```sql
select user_id, purpose, granted, granted_at from public.consents where granted_at > '<hora de la copia>' order by granted_at;
select id, client_id, ended_at from public.client_links where ended_at > '<hora de la copia>';
select user_id, requested_at, cancelled_at from public.deletion_requests where greatest(requested_at, cancelled_at) > '<hora de la copia>';
```

Si esa copia no se pudo hacer, no hay forma de saberlo: hay que decírselo a las personas afectadas y pedirles que lo revisen.

Se pierde, y no se puede recuperar, lo que los clientes registraron después y ya se había enviado. Lo que siguiera pendiente en su móvil se envía solo. Los archivos subidos después quedan en Storage sin fila que los nombre:
`purge-orphans` no los ve, y hay que pedir a Supabase que los borre.

## 6. Comprobar

La huella dice cuántas filas tiene cada tabla y un resumen de su contenido. Hazla al copiar y al restaurar, con los jobs parados: tienen que ser iguales.

```sql
select format('%I.%I', schemaname, tablename) as tabla,
  (xpath('/row/n/text()', x))[1]::text::bigint as filas, (xpath('/row/h/text()', x))[1]::text as huella
from pg_tables, query_to_xml(format('select count(*) as n, md5(string_agg(t::text, ''|'' order by t::text)) as h from %I.%I t', schemaname, tablename), false, true, '') x
where schemaname in ('public', 'private') or format('%s.%s', schemaname, tablename) in ('auth.users', 'auth.identities', 'storage.buckets', 'storage.objects')
order by 1;
```

Después: `select * from private.job_health();`, entrar en la app con una cuenta de prueba de cada rol y abrir una foto.

## 7. Ensayos

Una copia que no se ha restaurado nunca no es una copia. Repítelo una vez al año y antes de abrir al público.

| Fecha | Qué | Resultado |
| --- | --- | --- |
| 2026-12-28 | En local: copia, base vaciada y restauración con las órdenes de §2 y §3 | 39 tablas y 208 filas idénticas. La copia tarda 6 s y la restauración, 33 s. En la base restaurada pasan las 4727 pruebas de permisos y se puede iniciar sesión. Se comprobaron las tres primeras filas de §5 |
| 2026-12-28 | Copia de staging, restaurada en local | 39 tablas y 178 filas idénticas. La copia tarda 24 s y la restauración, 42 s. Coinciden también permisos, políticas, funciones y tareas. Las dos cuentas entran y ven solo lo suyo. Al primer intento falló por una columna nueva de Auth: de ahí sale `cargar.sql` (§3) |
| — | Copia de Supabase, desde el panel (§4) | No se puede ensayar hasta tener el plan Pro |
