-- T1.9 · Migración 012: notificaciones y dispositivos (push_tokens, notification_preferences, reminders, notifications), con RLS.
--
-- Quién hace qué (los GRANT por columna lo hacen cumplir; RLS decide qué filas):
--   * Todo usuario autenticado (cliente o profesional) gestiona SUS dispositivos (`push_tokens`), SUS preferencias de aviso
--     (`notification_preferences`) y SUS recordatorios locales (`reminders`): crea, edita y borra lo suyo y lee lo suyo.
--   * `notifications`: el usuario lee las suyas y solo marca como leída (`read_at`, una vez). NO las crea ni las borra: las
--     encola `service_role` (la Edge Function `send-push` y los jobs) o una función SECURITY DEFINER, y las actualiza
--     `send-push` (T8.7, que recibirá entonces el permiso de UPDATE). La retención las borra a los 90 días (T9.9).
--   * `service_role` solo recibe lo que necesita ahora: leer e insertar notificaciones. Leer los dispositivos y las preferencias
--     para enviar, y revocar un token inválido, lo concede T8.7. `anon` no recibe nada.
--
-- Sin datos de salud en una notificación (regla 4 de CLAUDE.md; el aviso lo ve Expo Push, un subencargado en tránsito): el
-- `payload` solo lleva identificadores (UUID) de un conjunto cerrado de claves, y su texto lo compone el cliente al abrirla.
-- `error` guarda un código corto del proveedor, no un mensaje.
--
-- Los upserts de PostgREST ponen en el `DO UPDATE SET` todas las columnas que se mandan, también las de la clave: por eso los
-- GRANT de UPDATE las incluyen y un trigger por tabla rechaza que cambien de verdad (el dueño, el token, la clave).
--
-- Un token, un dueño: Expo trata `ExponentPushToken[x]` y `ExpoPushToken[x]` como el mismo dispositivo, así que la unicidad va
-- sobre lo de dentro de los corchetes (`push_tokens_token_body_key`) y no solo sobre el texto entero. `invalidated_at` lo pondrá
-- `send-push` cuando el proveedor dé el token por muerto (`DeviceNotRegistered`, también en un recibo tardío: la notificación se
-- queda `sent` y el aviso va aquí); el usuario no puede borrarlo (solo `revoked_at`, que sí reactiva), y `send-push` debe enviar solo
-- a los tokens con `revoked_at` e `invalidated_at` nulos. Los recordatorios se escriben online (no pasan por la outbox), por eso no
-- llevan `id` de cliente en el GRANT de INSERT.
--
-- El validador del payload comprueba la forma, no la pertenencia: quien encole (una RPC definer, un job) debe asegurarse de que los
-- identificadores son del inquilino. Un fallo de CHECK al escribir como `service_role` (que se salta RLS) trae la fila en el
-- DETAIL: las Edge Functions no deben registrar `details`.
--
-- Pendiente: T8.5 (registrar el token: normalizar igual que el índice; si el mismo dispositivo cambia de usuario, el token único
-- choca con la fila del anterior y un usuario no puede tocarla por RLS; hará falta una RPC definer que la reasigne), T8.7
-- (`send-push`: permisos de lectura de dispositivos y preferencias y de actualización por columnas —`status`, `sent_at`,
-- `expo_ticket_id`, `error`, y `invalidated_at` en los tokens—, y un tope de tokens por envío), T4.17 y las RPC de invitación
-- (encolar `plan_published` e `invitation_redeemed`), T9.9 (retención: DELETE para el job, un índice por `created_at`, y borrar las
-- notificaciones de un profesional cuyo `payload` apunta a un cliente que se da de baja, art. 17) y T10.5 (tope de dispositivos,
-- recordatorios y notificaciones por usuario). La exportación (T9.6) debe incluir las cuatro tablas. Decisión de producto abierta
-- (ADR 0010): el payload y el `kind` viajan por Expo (subencargado en EE. UU.); son seudónimos, no salud, pero relacionan al
-- profesional con un cliente; la opción mínima es enviar solo `{notification_id}` y que la app lea la fila por RLS.

-- 1. Funciones auxiliares -------------------------------------------------------------------------------------
-- ¿Es el payload de una notificación un objeto de identificadores? Solo claves de una lista cerrada, cada una con un UUID en
-- texto, y de menos de 1 KiB. Un CHECK la usa: el rol que escribe necesita EXECUTE.
create function private.is_valid_notification_payload(p_payload jsonb) returns boolean
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select pg_catalog.jsonb_typeof(p_payload) = 'object'
    and pg_catalog.octet_length(p_payload::text) <= 1024
    and not exists (
      select 1
      from pg_catalog.jsonb_each(p_payload) as e(k, v)
      where e.k not in ('client_id', 'plan_id', 'checkin_id', 'invitation_id', 'link_id')
        or pg_catalog.jsonb_typeof(e.v) <> 'string'
        or (e.v #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    );
$$;
revoke all on function private.is_valid_notification_payload(jsonb) from public, anon;
grant execute on function private.is_valid_notification_payload(jsonb) to authenticated, service_role;

-- 2. push_tokens ------------------------------------------------------------------------------------------------
create table public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  expo_token text not null,
  platform text not null,
  device_label text,
  -- La pone el servidor: cualquier edición la refresca (la app «toca» el token al iniciar sesión).
  last_seen_at timestamptz not null default now(),
  -- Cerrar sesión lo revoca; iniciar sesión otra vez lo reactiva (el usuario lo escribe).
  revoked_at timestamptz,
  -- El proveedor dio el token por muerto: lo escribe `send-push` (T8.7), el usuario no lo borra.
  invalidated_at timestamptz,
  created_at timestamptz not null default now(),
  constraint push_tokens_expo_token_key unique (expo_token),
  constraint push_tokens_expo_token_format check (expo_token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,100}\]$'),
  constraint push_tokens_platform_valid check (platform in ('android', 'ios')),
  constraint push_tokens_device_label_valid check (
    device_label is null or (char_length(device_label) between 1 and 80 and private.is_visible_text(device_label) and device_label !~ '[[:cntrl:]]')
  )
);
comment on table public.push_tokens is 'Dispositivos de un usuario para recibir notificaciones push (token de Expo). Se revocan, no se reutilizan entre usuarios sin RPC.';

create index push_tokens_user_idx on public.push_tokens (user_id);
-- Un token, un dueño, sea cual sea el prefijo (ver la cabecera).
create unique index push_tokens_token_body_key on public.push_tokens ((substring(expo_token from '\[(.*)\]$')));

create function private.protect_push_token() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
      or new.user_id is distinct from old.user_id
      or new.expo_token is distinct from old.expo_token
      or new.platform is distinct from old.platform
      or new.created_at is distinct from old.created_at then
      raise exception 'push token owner, token and platform are immutable' using errcode = '42501';
    end if;
  end if;
  -- «Visto» es el último inicio de sesión: iniciar sesión (o cualquier edición) lo refresca; revocar el token, no.
  if tg_op = 'UPDATE' and new.revoked_at is not null then
    new.last_seen_at := old.last_seen_at;
  else
    new.last_seen_at := now();
  end if;
  if new.revoked_at is not null then
    new.revoked_at := least(greatest(new.revoked_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  if new.invalidated_at is not null then
    new.invalidated_at := least(greatest(new.invalidated_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  return new;
end;
$$;
revoke all on function private.protect_push_token() from public, anon, authenticated;

create trigger push_tokens_protect
before insert or update on public.push_tokens
for each row execute function private.protect_push_token();

alter table public.push_tokens enable row level security;

grant select, delete on public.push_tokens to authenticated;
grant insert (user_id, expo_token, platform, device_label) on public.push_tokens to authenticated;
-- Con las columnas de la clave por el upsert de PostgREST; el trigger rechaza que cambien de verdad.
grant update (user_id, expo_token, platform, device_label, revoked_at) on public.push_tokens to authenticated;

create policy push_tokens_select_own on public.push_tokens
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy push_tokens_insert_own on public.push_tokens
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy push_tokens_update_own on public.push_tokens
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy push_tokens_delete_own on public.push_tokens
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- 3. notification_preferences -----------------------------------------------------------------------------------
create table public.notification_preferences (
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind public.notification_kind not null,
  enabled boolean not null default true,
  -- Horas silenciosas locales del usuario: las dos o ninguna; pueden cruzar la medianoche (22:00–07:00).
  quiet_start time,
  quiet_end time,
  created_at timestamptz not null default now(),
  primary key (user_id, kind),
  constraint notification_preferences_quiet_pair check ((quiet_start is null) = (quiet_end is null)),
  constraint notification_preferences_quiet_distinct check (quiet_start is null or quiet_start <> quiet_end),
  -- `24:00` es un valor de `time` válido y haría un silencio de 24 horas.
  constraint notification_preferences_quiet_range check (quiet_start is null or (quiet_start < time '24:00' and quiet_end < time '24:00'))
);
comment on table public.notification_preferences is 'Preferencias de aviso de un usuario por tipo de notificación (activado y horas silenciosas).';

create function private.protect_notification_preference() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
    or new.kind is distinct from old.kind
    or new.created_at is distinct from old.created_at then
    raise exception 'notification preference key is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_notification_preference() from public, anon, authenticated;

create trigger notification_preferences_protect
before update on public.notification_preferences
for each row execute function private.protect_notification_preference();

alter table public.notification_preferences enable row level security;

grant select, delete on public.notification_preferences to authenticated;
grant insert (user_id, kind, enabled, quiet_start, quiet_end) on public.notification_preferences to authenticated;
grant update (user_id, kind, enabled, quiet_start, quiet_end) on public.notification_preferences to authenticated;

create policy notification_preferences_select_own on public.notification_preferences
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy notification_preferences_insert_own on public.notification_preferences
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy notification_preferences_update_own on public.notification_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy notification_preferences_delete_own on public.notification_preferences
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- 4. reminders --------------------------------------------------------------------------------------------------
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Qué recuerda: una comida, el entreno, el peso o el check-in. La app los programa como notificaciones locales.
  kind text not null,
  -- Hora local del usuario.
  local_time time not null,
  -- Días de la semana (1 = lunes … 7 = domingo); nulo = todos los días.
  weekdays smallint[],
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  constraint reminders_kind_valid check (kind in ('meal', 'workout', 'weight', 'checkin')),
  constraint reminders_local_time_valid check (local_time < time '24:00'),
  constraint reminders_weekdays_valid check (weekdays is null or private.is_valid_weekdays(weekdays))
);
comment on table public.reminders is 'Recordatorios locales de un usuario (comida, entreno, peso, check-in) con su hora y sus días.';

create index reminders_user_idx on public.reminders (user_id);

create function private.protect_reminder() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.created_at is distinct from old.created_at then
    raise exception 'reminder owner is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_reminder() from public, anon, authenticated;

create trigger reminders_protect
before update on public.reminders
for each row execute function private.protect_reminder();

alter table public.reminders enable row level security;

grant select, delete on public.reminders to authenticated;
grant insert (user_id, kind, local_time, weekdays, enabled) on public.reminders to authenticated;
grant update (kind, local_time, weekdays, enabled) on public.reminders to authenticated;

create policy reminders_select_own on public.reminders
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy reminders_insert_own on public.reminders
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy reminders_update_own on public.reminders
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy reminders_delete_own on public.reminders
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- 5. notifications ----------------------------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind public.notification_kind not null,
  -- Solo identificadores (ver la cabecera).
  payload jsonb not null default '{}'::jsonb,
  -- Evita encolar dos veces el mismo aviso (p. ej. «inactividad de este cliente hoy»); nulo = sin deduplicar.
  dedupe_key text,
  scheduled_for timestamptz not null default now(),
  status public.notification_status not null default 'queued',
  sent_at timestamptz,
  read_at timestamptz,
  expo_ticket_id text,
  -- Código corto del proveedor (p. ej. `DeviceNotRegistered`), nunca un mensaje con datos.
  error text,
  created_at timestamptz not null default now(),
  constraint notifications_payload_valid check (private.is_valid_notification_payload(payload)),
  -- Textos con forma cerrada, no libres: ninguno puede llevar un dato de salud ni el mensaje del proveedor (que trae el token).
  -- La clave: letras minúsculas, cifras y `_:.-` (p. ej. `client_inactive:<uuid>:2026-12-01`).
  constraint notifications_dedupe_key_valid check (dedupe_key is null or dedupe_key ~ '^[a-z0-9_:.-]{1,120}$'),
  -- El ticket de Expo es un UUID.
  constraint notifications_expo_ticket_valid check (
    expo_ticket_id is null or expo_ticket_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  -- El código de error del proveedor es un identificador (`DeviceNotRegistered`).
  constraint notifications_error_valid check (error is null or error ~ '^[A-Za-z][A-Za-z0-9_]{0,63}$'),
  -- Sin infinitos (el `-infinity`/`infinity` de un instante no es una fecha).
  constraint notifications_times_finite check (
    isfinite(scheduled_for) and (sent_at is null or isfinite(sent_at)) and (read_at is null or isfinite(read_at))
  ),
  -- Enviada: con su hora y, si hay ticket, solo entonces; fallida: con su código; el resto, sin nada de eso.
  constraint notifications_status_fields check (
    (status = 'queued' and sent_at is null and expo_ticket_id is null and error is null)
    or (status = 'sent' and sent_at is not null and error is null)
    or (status = 'failed' and sent_at is null and expo_ticket_id is null and error is not null)
    or (status = 'cancelled' and sent_at is null and expo_ticket_id is null and error is null)
  ),
  constraint notifications_read_after_creation check (read_at is null or read_at >= created_at)
);
comment on table public.notifications is 'Cola e historial de notificaciones de un usuario. La encola service_role o una función definer; el usuario solo las lee y las marca leídas.';

create unique index notifications_dedupe_key on public.notifications (user_id, dedupe_key) where dedupe_key is not null;
-- Lo que tiene que enviar el job.
create index notifications_queued_idx on public.notifications (scheduled_for) where status = 'queued';
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

-- Lo que no cambia: quién, de qué tipo, con qué datos y cuándo. El estado solo avanza desde `queued` (enviar, fallar o cancelar) y
-- una notificación leída no vuelve a no leída. Vale también para service_role y las funciones.
create function private.protect_notification() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.kind is distinct from old.kind
    or new.payload is distinct from old.payload
    or new.dedupe_key is distinct from old.dedupe_key
    or new.scheduled_for is distinct from old.scheduled_for
    or new.created_at is distinct from old.created_at then
    raise exception 'notification content is immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and old.status <> 'queued' then
    raise exception 'notification status is final' using errcode = '42501';
  end if;
  if old.status <> 'queued' and (
    new.sent_at is distinct from old.sent_at
    or new.expo_ticket_id is distinct from old.expo_ticket_id
    or new.error is distinct from old.error
  ) then
    raise exception 'notification delivery data is final' using errcode = '42501';
  end if;
  if old.read_at is not null and new.read_at is distinct from old.read_at then
    raise exception 'notification read time is immutable' using errcode = '42501';
  end if;
  -- Solo se acota al leerla por primera vez: una hora de lectura ya fijada no se reescribe con otra edición.
  if old.read_at is null and new.read_at is not null then
    new.read_at := least(new.read_at, now());
  end if;
  return new;
end;
$$;
revoke all on function private.protect_notification() from public, anon, authenticated;

create trigger notifications_protect
before update on public.notifications
for each row execute function private.protect_notification();

alter table public.notifications enable row level security;

grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
-- La Edge Function y los jobs encolan; leer es para comprobar duplicados. Actualizar el estado lo concede T8.7.
grant select, insert on public.notifications to service_role;

create policy notifications_select_own on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
