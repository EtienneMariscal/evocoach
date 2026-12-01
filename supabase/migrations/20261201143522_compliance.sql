-- T1.10 · Migración 011: cumplimiento (consents, access_logs, deletion_requests, data_exports, app_config), la RPC
-- `record_consent` y la política que deja al profesional leer las fotos de un cliente que lo consiente. Con RLS.
--
-- Quién hace qué (los GRANT por columna lo hacen cumplir; RLS decide qué filas):
--   * Todo usuario autenticado lee SUS filas de consents, access_logs (las de los accesos a sus datos), deletion_requests y
--     data_exports. Nadie escribe en ellas por la API:
--       - consents: solo por la RPC `record_consent` (abajo). Es SOLO-AÑADIR: retirar un consentimiento es una fila nueva con
--         `granted = false`; el vigente es la última fila (la de mayor id) de cada finalidad (`current_consents`). Nada se edita
--         ni se borra.
--       - access_logs: los escribirán `log_client_access` (T9.7, RPC SECURITY DEFINER) y la Edge Function `photo-access` (T7.3,
--         `service_role`). Aquí no se concede ninguna escritura. El profesional que accede NO lee el registro.
--       - deletion_requests y data_exports: las RPC y Edge Functions de T9.4 y T9.6.
--   * app_config (indicadores y versión mínima de la app): lectura para `authenticated`; solo `postgres` o `service_role` (que
--     recibirá el permiso cuando haga falta) la escriben. No debe contener secretos.
--   * `anon` y `service_role` no reciben nada.
--
-- Consentimientos (plan §7.2): el consentimiento explícito y granular es la base del tratamiento de los datos de salud (art. 9.2.a).
-- `record_consent` es idempotente (repetir lo vigente no crea otra fila) y limita las llamadas (30 por hora). `terms` y
-- `privacy_policy` no se retiran (retirarlos es borrar la cuenta). Con el consentimiento de fotos retirado, el profesional deja de
-- leer las fotos al instante. Decisiones abiertas, anotadas en el plan: el cliente puede subir fotos aunque no haya dado el
-- consentimiento de fotos (lo exige la pantalla, no la base de datos), y el profesional lee el resto del registro (comidas,
-- entrenos, medidas, check-ins) sin mirar `health_data`: el plan §4.4 solo condiciona las fotos.
--
-- Decisión abierta (producto y RGPD, a validar con el abogado, plan §7.1): el consentimiento de fotos NO va ligado a un profesional ni
-- al vínculo. Si el cliente lo tiene concedido y cambia de profesional, el nuevo lee al instante los metadatos de todas sus fotos,
-- también las de la etapa anterior. Ligarlo al vínculo actual (`granted_at >= client_links.started_at`) obligaría a registrar de nuevo
-- el consentimiento al vincularse, y `record_consent` es idempotente: hay que decidir cómo se pide otra vez.
-- `access_logs` NO es un registro completo: solo recoge lo que pasa por `photo-access` y `log_client_access`; el profesional lee
-- comidas, entrenos, medidas y check-ins por la API sin pasar por ninguna función de registro. No hay que prometerlo en la pantalla ni
-- en la política de privacidad como «todos los accesos».
-- Consentimientos de versión, hash y origen: los declara el cliente y nadie los verifica (evidencia autodeclarada); cada versión
-- distinta crea una fila y el límite de 30 por hora no cuenta las llamadas que fallan (T10.5). `anon` no lee app_config: la versión
-- mínima de la app no se consulta antes de iniciar sesión.
-- Al borrar la cuenta se borran en cascada sus consentimientos y sus solicitudes de borrado: T9.4 decide si conserva una huella mínima
-- de la ejecución (p. ej. un hash del id y la fecha). Una URL firmada de Storage ya emitida (T1.13, T7.3) sobrevive a la retirada del
-- consentimiento hasta que caduque.
--
-- Pendiente: T9.7 (`log_client_access`) y T7.3 (`photo-access`) para access_logs, T9.4 (`request_account_deletion`,
-- `cancel_account_deletion`, `delete-account`) para deletion_requests, T9.6 (`export-my-data`) para data_exports, T9.9 (retención:
-- access_logs a los 12 meses, exportaciones a los 7 días), T10.5 (tope de filas), y `job_runs` (el latido de los jobs llega con el
-- primer job de pg_cron). Las filas de app_config las siembra quien las lea (T2.x, T10.x).

-- 1. consents ---------------------------------------------------------------------------------------------------
create table public.consents (
  -- Identidad creciente: la última fila de cada finalidad (la de mayor id) es la vigente. No se ordena por `granted_at`: es la
  -- hora de inicio de la transacción, y una retirada hecha desde una transacción larga quedaría por detrás de una concesión posterior.
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  purpose public.consent_purpose not null,
  -- Versión del texto aceptado: números separados por puntos (p. ej. «1.0» o «2.1.3»), de hasta 20 caracteres.
  policy_version text not null,
  granted boolean not null,
  granted_at timestamptz not null default now(),
  -- Desde dónde se registró: el alta, los ajustes, la web o la app en general.
  source text not null default 'app',
  -- SHA-256 en hexadecimal del texto mostrado.
  text_hash text,
  constraint consents_policy_version_valid check (char_length(policy_version) between 1 and 20 and policy_version ~ '^[0-9]+(\.[0-9]+){0,3}$'),
  constraint consents_source_valid check (source in ('app', 'onboarding', 'settings', 'web')),
  constraint consents_text_hash_valid check (text_hash is null or text_hash ~ '^[0-9a-f]{64}$'),
  -- Los términos y la política de privacidad se aceptan; retirarlos es borrar la cuenta.
  constraint consents_required_are_granted check (granted or purpose not in ('terms', 'privacy_policy'))
);
comment on table public.consents is 'Consentimientos de los usuarios. Solo-añadir: retirar es una fila nueva con granted = false. Se escriben por record_consent.';

create index consents_user_purpose_idx on public.consents (user_id, purpose, id desc);

-- Solo-añadir: ni quien escribe con privilegios edita una fila (borrar solo ocurre en cascada con el usuario).
create function private.protect_consent() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'consents are append-only' using errcode = '42501';
end;
$$;
revoke all on function private.protect_consent() from public, anon, authenticated;

create trigger consents_protect
before update on public.consents
for each row execute function private.protect_consent();

alter table public.consents enable row level security;

grant select on public.consents to authenticated;

create policy consents_select_own on public.consents
  for select to authenticated
  using (user_id = (select auth.uid()));

-- El consentimiento vigente de cada finalidad: la última fila (la de mayor id). `security_invoker`: respeta la RLS de consents (cada uno ve los suyos).
create view public.current_consents with (security_invoker = true) as
select distinct on (c.user_id, c.purpose) c.user_id, c.purpose, c.granted, c.policy_version, c.granted_at
from public.consents c
order by c.user_id, c.purpose, c.id desc;
comment on view public.current_consents is 'El consentimiento vigente (la última fila) de cada usuario y finalidad.';

grant select on public.current_consents to authenticated;

-- record_consent: dos capas como las RPC de la migración 007 (la pública, SECURITY INVOKER de una sola sentencia; la lógica, SECURITY
-- DEFINER con search_path vacío). Devuelve la fila vigente. Repetir lo vigente (mismo valor y misma versión) no crea otra.
create function private.record_consent(
  p_purpose public.consent_purpose,
  p_granted boolean,
  p_policy_version text,
  p_text_hash text,
  p_source text
) returns public.consents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_last public.consents%rowtype;
  v_row public.consents%rowtype;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.hit_rate_limit('record_consent', 30, interval '1 hour');
  -- Dos llamadas del mismo usuario y finalidad se serializan (hasta que la primera confirma): así el orden por id es el de
  -- confirmación y una retirada no se pierde detrás de una concesión simultánea.
  perform pg_advisory_xact_lock(hashtextextended('consent:' || v_uid::text || ':' || p_purpose::text, 0));
  select * into v_last
  from public.consents c
  where c.user_id = v_uid and c.purpose = p_purpose
  order by c.id desc
  limit 1;
  if found and v_last.granted = p_granted and v_last.policy_version = p_policy_version then
    return v_last;
  end if;
  insert into public.consents (user_id, purpose, granted, policy_version, source, text_hash)
  values (v_uid, p_purpose, p_granted, p_policy_version, coalesce(p_source, 'app'), p_text_hash)
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function private.record_consent(public.consent_purpose, boolean, text, text, text) from public, anon;
grant execute on function private.record_consent(public.consent_purpose, boolean, text, text, text) to authenticated;

create function public.record_consent(
  p_purpose public.consent_purpose,
  p_granted boolean,
  p_policy_version text,
  p_text_hash text default null,
  p_source text default 'app'
) returns public.consents
language sql
security invoker
set search_path = ''
as $$
  select * from private.record_consent(p_purpose, p_granted, p_policy_version, p_text_hash, p_source);
$$;
revoke all on function public.record_consent(public.consent_purpose, boolean, text, text, text) from public, anon;
grant execute on function public.record_consent(public.consent_purpose, boolean, text, text, text) to authenticated;
comment on function public.record_consent(public.consent_purpose, boolean, text, text, text) is
  'Registra un consentimiento (o su retirada) del usuario y devuelve el vigente; repetir lo vigente no crea otra fila. Errores: forbidden, rate_limited (30 por hora).';

-- 2. Fotos: el profesional las lee con el consentimiento del cliente ---------------------------------------------------
-- Clientes con vínculo activo con el usuario actual (si es su profesional) cuyo consentimiento VIGENTE de fotos es «concedido»;
-- sin consentimiento, o retirado, no hay lectura. SECURITY DEFINER: el profesional no lee consents.
create function private.my_photo_client_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.client_id
  from public.client_links l
  where l.professional_id = (select auth.uid())
    and l.status = 'active'
    and coalesce((
      select c.granted
      from public.consents c
      where c.user_id = l.client_id and c.purpose = 'progress_photos'
      order by c.id desc
      limit 1
    ), false);
$$;
revoke all on function private.my_photo_client_ids() from public, anon;
grant execute on function private.my_photo_client_ids() to authenticated;

-- Una sola política de lectura (el cliente, y el profesional con consentimiento): dos permisivas darían un aviso del asesor.
alter policy progress_photos_select_own on public.progress_photos rename to progress_photos_select;
alter policy progress_photos_select on public.progress_photos
  using (client_id = (select auth.uid()) or client_id in (select private.my_photo_client_ids()));

-- 3. access_logs ------------------------------------------------------------------------------------------------
create table public.access_logs (
  id bigint generated always as identity primary key,
  -- Quién accedió. Si esa cuenta se borra, queda sin actor (el cliente ve «un profesional eliminado»).
  actor_id uuid references public.profiles (id) on delete set null,
  -- A los datos de quién. Si esa cuenta se borra, se borra el registro.
  subject_id uuid not null references public.profiles (id) on delete cascade,
  action public.access_action not null,
  resource_type text,
  resource_id uuid,
  at timestamptz not null default now(),
  -- Por dónde: la app, la Edge Function de fotos o la exportación.
  via text not null default 'app',
  constraint access_logs_resource_type_valid check (
    resource_type is null or (char_length(resource_type) between 1 and 40 and private.is_visible_text(resource_type))
  ),
  constraint access_logs_via_valid check (via in ('app', 'photo-access', 'export'))
);
comment on table public.access_logs is 'Registro de los accesos a los datos de un cliente (quién, a qué, cuándo). Solo-añadir; lo lee el cliente, no el profesional.';

create index access_logs_subject_at_idx on public.access_logs (subject_id, at desc);
-- Para la retención (T9.9) y para el on delete set null de actor_id.
create index access_logs_at_idx on public.access_logs (at);
create index access_logs_actor_idx on public.access_logs (actor_id) where actor_id is not null;

-- Solo-añadir: una fila de registro no se edita (la retención las borra). La única excepción es el cambio que hace la clave
-- foránea `on delete set null` al borrarse la cuenta del actor: `actor_id` pasa a nulo y nada más (sin esa excepción, borrar a un
-- profesional con accesos registrados fallaría). Se reconoce porque lo lanza otro trigger (`pg_trigger_depth() > 1`): un UPDATE
-- directo, aunque sea de `postgres`, no puede anonimizar al actor.
create function private.protect_access_log() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_catalog.pg_trigger_depth() > 1
    and new.actor_id is null and old.actor_id is not null
    and new.id is not distinct from old.id
    and new.subject_id is not distinct from old.subject_id
    and new.action is not distinct from old.action
    and new.resource_type is not distinct from old.resource_type
    and new.resource_id is not distinct from old.resource_id
    and new.at is not distinct from old.at
    and new.via is not distinct from old.via then
    return new;
  end if;
  raise exception 'access logs are append-only' using errcode = '42501';
end;
$$;
revoke all on function private.protect_access_log() from public, anon, authenticated;

create trigger access_logs_protect
before update on public.access_logs
for each row execute function private.protect_access_log();

alter table public.access_logs enable row level security;

grant select on public.access_logs to authenticated;

create policy access_logs_select_subject on public.access_logs
  for select to authenticated
  using (subject_id = (select auth.uid()));

-- 4. deletion_requests ------------------------------------------------------------------------------------------
create table public.deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  requested_at timestamptz not null default now(),
  -- Periodo de gracia de 14 días, cancelable.
  execute_after timestamptz not null default now() + interval '14 days',
  cancelled_at timestamptz,
  completed_at timestamptz,
  constraint deletion_requests_dates check (
    execute_after > requested_at
    and (cancelled_at is null or cancelled_at >= requested_at)
    and (completed_at is null or completed_at >= requested_at)
  ),
  -- Una solicitud se cancela o se completa, no las dos cosas.
  constraint deletion_requests_one_outcome check (cancelled_at is null or completed_at is null)
);
comment on table public.deletion_requests is 'Solicitudes de borrado de cuenta con su periodo de gracia. Las crean y cancelan las RPC de T9.4.';

-- Como mucho una solicitud pendiente por usuario.
create unique index deletion_requests_one_pending on public.deletion_requests (user_id)
  where cancelled_at is null and completed_at is null;
-- Las que vencen (el job de borrado).
create index deletion_requests_due_idx on public.deletion_requests (execute_after)
  where cancelled_at is null and completed_at is null;

alter table public.deletion_requests enable row level security;

grant select on public.deletion_requests to authenticated;

create policy deletion_requests_select_own on public.deletion_requests
  for select to authenticated
  using (user_id = (select auth.uid()));

-- 5. data_exports -----------------------------------------------------------------------------------------------
create table public.data_exports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  requested_at timestamptz not null default now(),
  ready_at timestamptz,
  storage_path text,
  expires_at timestamptz,
  -- Pedida (sin archivo) o lista (con archivo, hora y caducidad).
  constraint data_exports_ready_consistent check (
    (ready_at is null and storage_path is null and expires_at is null)
    or (
      ready_at is not null and storage_path is not null and expires_at is not null
      and ready_at >= requested_at and expires_at > ready_at
    )
  ),
  -- La ruta del archivo en el bucket privado `exports` es `{user_id}/{id}.zip`: una fila no puede apuntar al archivo de otro.
  constraint data_exports_storage_path_format check (storage_path is null or storage_path = user_id::text || '/' || id::text || '.zip')
);
comment on table public.data_exports is 'Exportaciones de datos de un usuario (el archivo está en el bucket privado exports). Las crea la Edge Function de T9.6.';

create index data_exports_user_requested_idx on public.data_exports (user_id, requested_at desc);

alter table public.data_exports enable row level security;

grant select on public.data_exports to authenticated;

create policy data_exports_select_own on public.data_exports
  for select to authenticated
  using (user_id = (select auth.uid()));

-- 6. app_config -------------------------------------------------------------------------------------------------
create table public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  constraint app_config_key_valid check (key ~ '^[a-z][a-z0-9_.]{0,63}$')
);
comment on table public.app_config is 'Indicadores y configuración pública de la app (versión mínima, derechos). Lectura para usuarios; sin secretos.';

create trigger app_config_set_updated_at
before update on public.app_config
for each row execute function private.set_updated_at();

alter table public.app_config enable row level security;

grant select on public.app_config to authenticated;

create policy app_config_select on public.app_config
  for select to authenticated
  using (true);
