# 0065 · Check-ins semanales: el job de pg_cron que los crea a la hora local del cliente

- **Estado**: Aceptada
- **Fecha**: 2026-12-16
- **Tarea relacionada**: T7.8 (plan §13, M7: «Job `pg_cron`: crear check-ins por zona horaria + `checkin_due` en cola»; aceptación: «Se crea a
  la hora local correcta»). Con migración 026 (instala `pg_cron`, una tabla de latido y dos funciones), sin dependencias npm nuevas y sin
  módulos nativos (no hace falta otra build).

## Contexto

T7.7 (ADR 0064) dejó en cada vínculo el cuestionario y el día de la semana del check-in. Nada los lee todavía: ningún cliente recibe un
check-in. Hace falta un proceso del servidor que, cada semana, cree el `checkins` de cada cliente (`pending`, con su `due_on`) y le avise. El
plan lo pide como un job de `pg_cron` y no como una Edge Function (§6.2: «solo se usa Edge Function cuando hay efecto externo»): crear filas y
encolar un aviso es SQL puro, sin red ni secretos. El envío del aviso es `send-push` (T8.7); el formulario del cliente, T7.9; la bandeja del
profesional, T7.10.

Es el primer job del proyecto: la migración 001 dejó `pg_cron` sin instalar «hasta que se use» y el plan (§4.3) reservó la tabla `job_runs`
«para el primer job».

## Decisiones

1. **`pg_cron` se instala aquí**, como pide la documentación de Supabase: `create extension if not exists pg_cron with schema pg_catalog` y
   `postgres` (el rol de las migraciones y de los jobs) con acceso al esquema `cron`. Los roles de la API no tienen `USAGE` sobre `cron` (se
   comprobó): no pueden programar, ver ni borrar jobs aunque las tablas de la extensión conserven sus permisos por defecto.
2. **Un solo job, `create-due-checkins`, cada 15 minutos** (`*/15 * * * *`), que ejecuta `private.run_checkin_job()`. Con el mismo nombre
   `cron.schedule` reemplaza, no duplica. Cada 15 minutos porque hay zonas con medias horas y cuartos (Calcuta, Katmandú) y porque una pasada
   fallida se recupera en la siguiente.
3. **Cuándo toca: el día y la hora locales del CLIENTE.** `checkin_weekday` (1 = lunes … 7 = domingo) se compara con el día de la semana del
   cliente según `profiles.timezone` (ya validada por un _trigger_ contra `pg_timezone_names`), y `due_on` es esa fecha local, la misma «fecha
   de día» del resto del proyecto. Un cliente en Auckland recibe el lunes a su hora aunque en UTC aún sea domingo; el cambio de hora de Madrid
   se resuelve con el desfase de ESE día (`at time zone` de Postgres), no con uno fijo.
4. **La hora es «desde las 08:00 locales», no «a las 08:00 en punto».** Se crea en la primera pasada que ya cumple la hora, y también más
   tarde el mismo día si una pasada anterior falló o no corrió (hasta las 23:59 locales). Es una constante de la función (`c_from`); hacerla
   configurable por profesional o cliente es de T8.9 (preferencias y horas silenciosas).
5. **No se recuperan días enteros perdidos.** Si el job estuviera parado todo un día, ese check-in no se crea al volver: no hay manera de saber
   desde cuándo estaba asignado (el vínculo no guarda esa fecha) y crear el del lunes pasado recién asignado un miércoles sería peor. El latido
   (decisión 8) es la señal para enterarse. Consecuencia, aceptada: asignar un cuestionario un lunes pasadas las 08:00 locales crea el
   check-in de ese mismo día en los 15 minutos siguientes.
6. **A quién y qué se crea.** Solo vínculos `active` con una plantilla vigente (no archivada) que tenga al menos una pregunta vigente (una
   plantilla vacía no envía un formulario vacío) y cuyo cliente no tenga la cuenta marcada como borrada (`profiles.deleted_at`). El check-in
   nace `pending`, con el profesional y la plantilla del vínculo, y el _trigger_ `prepare_checkin` de la 009 vuelve a comprobar que el vínculo
   y la plantilla siguen siendo válidos.
7. **Idempotente y atómico por fila.** `checkins` es único por `(client_id, due_on)`: dos pasadas (o dos jobs a la vez) no duplican. El aviso
   `checkin_due` se encola solo cuando el check-in se acaba de crear, con `dedupe_key = 'checkin_due:<id del check-in>'`, el `payload`
   `{checkin_id}` (solo el identificador, como exige el CHECK de `notifications`: el texto lo pone `send-push` en el idioma del cliente) y
   `scheduled_for` igual al instante evaluado. Check-in y aviso van en el mismo bloque con `exception`: si falla el aviso, el check-in de esa
   fila se deshace con él (no hay check-in sin aviso). Una fila rota no bloquea a las demás: se cuenta (`failed`) y solo se escribe el
   SQLSTATE en el aviso del servidor, nunca un dato del cliente; la siguiente pasada la reintenta.
8. **Latido en `private.job_runs`**: una fila por job con la hora de la última pasada completa, cuántas filas creó y cuántas falló, y cuántas
   pasadas lleva. Sin datos de nadie. Un job que no avanza se ve con
   `select job from private.job_runs where last_run_at < now() - interval '1 hour'`; los fallos de una pasada entera (la transacción se
   deshace) quedan en `cron.job_run_details`. La alerta sobre esto es T10.6.
9. **`p_now` como parámetro.** `private.create_due_checkins(p_now timestamptz default now())` evalúa el instante que se le dé, y así las
   pruebas recorren zonas horarias y cambios de hora sin esperar al reloj. `run_checkin_job()` siempre usa `now()`.
10. **No es una RPC.** Ningún rol de la API (`anon`, `authenticated`, `service_role`) ejecuta estas funciones; las ejecuta `postgres`, su dueño,
    que es quien las programa. Por eso no hay cliente de TypeScript, ni tipos nuevos, ni cambios de pantalla salvo el texto de ayuda del día
    («… desde las 08:00 de su hora»), que ahora dice lo que hace el servidor.

## Seguridad de la migración 026

Autorrevisión (no se ha lanzado el agente `security-auditor`; el CI repite las guardas estructurales).

- **Superficie nueva = ninguna para la API.** Las dos funciones son `SECURITY DEFINER` en `private` con `search_path` vacío y sin EXECUTE
  para ningún rol de la API (matriz probada); la tabla `job_runs` tiene RLS activado sin políticas y sin permisos, como `rate_limits`. El
  esquema `cron` no tiene `USAGE` para `anon`, `authenticated` ni `service_role`.
- **Quién ejecuta**: el job lo ejecuta `postgres` (el dueño del job y de las funciones); `SECURITY DEFINER` hace que escriba `checkins` y
  `notifications` aunque la API solo las lea. No hay usuario en la sesión del job: las comprobaciones de «quién envía/revisa» de
  `prepare_checkin` se saltan solo para una actualización con transición de estado, que el job no hace.
- **Sin datos de salud en ningún sitio**: el aviso lleva solo un UUID, el `raise warning` solo el SQLSTATE y `job_runs` solo contadores.
- **Sin filtración entre cuentas**: el job crea cada check-in con el profesional y la plantilla del PROPIO vínculo del cliente (la clave
  foránea compuesta de la 009 impide que una plantilla sea de otro profesional); la RLS de siempre decide quién lo ve (probado: el cliente y
  su profesional sí, otro profesional no).
- **Una nota**: `cron.job` conserva el permiso `SELECT` a `PUBLIC` que le da la extensión (con RLS por usuario); sin `USAGE` sobre el esquema
  no es alcanzable desde la API. No se toca la ACL de objetos de una extensión.

## Verificado

- `npm run check` en verde: 265 suites y 5398 pruebas, `i18n:check` con 1066 claves definidas y 901 usadas (sin
  faltantes ni huérfanas), capas sin violaciones (556 módulos).
- `npx supabase db reset` aplica la migración 026 y `npx supabase test db`: 38 ficheros y 3518 pruebas, todas en verde (incluidas las
  guardas estructurales).
- **pgTAP** (`034_checkin_job.test.sql`, 63 pruebas): existencia, `pg_cron` instalado, matriz de EXECUTE (anon, cliente y `service_role` no
  ejecutan nada; cuatro `throws_ok` con 42501), `job_runs` con RLS y sin permisos, y el job programado (nombre, `*/15 * * * *`, activo, de
  `postgres`). El tiempo: Madrid a las 07:59 y las 08:00 en invierno y en verano, los domingos de los dos cambios de hora (el desfase de ESE
  día), el último minuto del lunes y el primero del martes, una pasada tardía el mismo día, Auckland (lunes local con domingo en UTC, y el
  `due_on` local) y Calcuta (UTC+5:30 con la rejilla de 15 minutos). Quién no recibe nada, una condición cada vez con su caso de control:
  plantilla sin preguntas, solo con preguntas archivadas, plantilla archivada con la asignación aún puesta (el _trigger_ de la 025 apagado
  para probar la defensa), cuenta borrada, plantilla sin día, día sin plantilla, nada asignado y vínculo terminado. Idempotencia (una sola
  fila y un solo aviso tras varias pasadas), contenido del check-in y del aviso, quién lo ve por RLS, el aislamiento de una fila rota (con un
  disparador de prueba, en el check-in y en el aviso) y su recuperación en la pasada siguiente, y el latido por sus dos caminos (insertar y
  actualizar) y con el reloj real.
- **El job de verdad**: con el Supabase local en marcha, `pg_cron` ejecutó la pasada de las 14:00 (`cron.job_run_details`: `succeeded`) y dejó
  su fila en `private.job_runs` (`runs = 1`): cron → `run_checkin_job` → latido, con los permisos reales de `postgres`.
- **Mutación** (guion aparte que sustituye cada función en la base local y ejecuta 034): 28 mutantes (la hora, `>=` por `>`, `dow` por `isodow`,
  UTC en lugar de la zona del cliente en el día, la hora y el `due_on`, el estado del vínculo, plantilla archivada, cuenta borrada, preguntas
  vigentes, los contadores y su suma, la clave de deduplicación, el instante programado, el tipo, la clave y el destinatario del aviso, el
  profesional y la plantilla del check-in, y el latido: nombre, orden de las cuentas, pasada inicial y suma, y cada columna al actualizar); 28 muertos y la huella
  de las funciones igual antes y después. Sin matar a propósito, por ser equivalentes: la comprobación `checkin_weekday is not null` (con
  el día nulo la igualdad no es verdadera), el `not exists` previo (es una optimización: sin él, el `on conflict do nothing` da el mismo
  resultado), `on conflict do nothing` y `v_checkin is not null` (cada uno sin el otro sigue cubierto por el que queda), el orden y la
  condición `t.professional_id = l.professional_id` (la clave foránea compuesta ya lo garantiza).
- **Migración 026 en staging**: aplicada con `npx supabase db push --remote=vtbipsfdjitjyzszxhyx` (simulacro antes: solo la 026; nunca con la semilla). `list_migrations` la muestra (`20261216135146_checkin_job`) y en el catálogo del proyecto: `pg_cron` 1.6.4 instalado, el job `create-due-checkins` programado (`*/15 * * * *`, `select private.run_checkin_job()`, de `postgres`, activo), ni `anon` ni `authenticated` ni `service_role` con `USAGE` sobre `cron`, `private.job_runs` con RLS y sin permisos, y las dos funciones sin EXECUTE para ningún rol de la API. `get_advisors` de seguridad solo añade el aviso INFO de «RLS activado sin políticas» de `private.job_runs`, igual que el de `private.rate_limits` que ya había (intencionado). La primera pasada real del job en el proyecto alojado (14:15 UTC) terminó `succeeded` en `cron.job_run_details` y dejó su fila en `private.job_runs` (`0/0`, `runs = 1`: en staging nadie tiene un cuestionario asignado).

## No verificado

- **Nada en un móvil**: no hay pantalla nueva salvo un texto. El check-in que crea el job no se ve aún en la app (T7.9) ni se envía su aviso
  (T8.7).
- **Un check-in real contra staging**: el job alojado corrió bien pero con cero filas (nadie tiene nada asignado allí); crear uno de verdad con
  sesiones reales queda para una prueba manual con la app.
- **Los avisos se quedan en cola** hasta que exista `send-push` (T8.7). Cuando exista, deberá decidir qué hace con avisos antiguos (p. ej.
  descartar los de más de un día) para no mandar de golpe los acumulados.
- **Lo que NO hace esta tarea**: el formulario del cliente (T7.9), la bandeja y la revisión (T7.10), el envío (T8.7), las preferencias y horas
  silenciosas (T8.9) y la purga de `cron.job_run_details` (una fila cada 15 minutos; entra en la retención de T9.9).
- **Notas menores que se dejan**: un cliente que no responde acumula check-ins pendientes (uno por semana; qué enseña la pantalla es de T7.9);
  cambiar la asignación de un cliente cuando el job ya creó el check-in de esa semana no cambia ese check-in (el cuestionario ya va en él).
