-- T9.4 · Migración 037: borrar la cuenta, con 14 días para arrepentirse (ADR 0084).
--
--   request_account_deletion()  cualquiera con sesión   crea la solicitud y marca la cuenta (`profiles.deleted_at`); devuelve cuándo se borra
--   cancel_account_deletion()   su dueño                la deja como estaba, mientras el borrado no haya empezado
--   claim_due_deletions()       service_role            reclama las que vencen (la Edge Function `delete-account`, que llama un job cada hora)
--   account_storage_objects()   service_role            los archivos de Storage de una cuenta que se está borrando
--
-- Durante la gracia la cuenta queda EN PAUSA, no a medio borrar: cancelar devuelve todo como estaba. Por eso pedirlo no termina el vínculo (sería
-- definitivo: un profesional que se equivocara perdería a todos sus clientes y sus planes) y lo que se corta es el ACCESO, en las funciones de las
-- que sale toda la lectura del profesional (`my_client_ids`, `is_pro_of`, `my_photo_client_ids`, `get_dashboard`):
--   * el profesional deja de ver al instante al cliente que lo pide: perfil, planes, registro, check-ins y fotos;
--   * y un profesional que lo pide deja de ver a sus clientes: ya no hay motivo para que lea sus datos de salud.
-- Los clientes de un profesional en gracia no notan nada (siguen con su plan): decírselo sería contar una decisión que aún puede deshacer. Sus
-- invitaciones pendientes sí dejan de valer mientras dure. Los avisos y los jobs ya miraban `deleted_at` (026, 028, 032, 033).
--
-- Borrar de verdad es borrar el usuario de Auth: todo cuelga de él en cascada. Dos cosas NO caen por su propio peso:
--   * Los archivos de Storage, que hay que quitar ANTES y por su API (013): por eso existe la Edge Function.
--   * Los planes que el cliente recibió de un profesional que se borra: son el historial del cliente (plan §4.7). Un trigger los suelta antes de la
--     cascada: quedan archivados y sin profesional. Los borradores y las plantillas, que ningún cliente vio, se van con él. Va en un trigger, y no en la
--     Edge Function, para que valga también al borrar un usuario desde el panel de Supabase. El registro y los check-ins ya no dependían del
--     profesional (008, 009); los check-ins sin responder se borran: nadie los leería.
--
-- Orden de bloqueos: perfil → solicitud. Pedir y cancelar bloquean el perfil; reclamar solo la solicitud, con `skip locked`. Una vez reclamada
-- (`started_at`) no se cancela: puede que sus archivos ya no estén.
--
-- No queda huella: la solicitud y los consentimientos caen con la cuenta. Si hay que guardar alguna prueba lo dirá el abogado (T0.14, §5.5).
--
-- No cubre: `review_checkin` y la asignación del cuestionario miran el vínculo, no la gracia. No enseñan ningún dato de salud y hace falta un id que el
-- profesional ya no puede leer.

-- 1. La solicitud: cuándo empezó el borrado ------------------------------------------------------------------------------------------
alter table public.deletion_requests
  add column started_at timestamptz,
  add constraint deletion_requests_started_not_cancelled check (started_at is null or cancelled_at is null);
comment on column public.deletion_requests.started_at is 'Cuándo la reclamó por última vez `delete-account`. Con ella puesta ya no se cancela.';

-- 2. Pedirlo y cancelarlo ---------------------------------------------------------------------------------------------------------------
create function private.request_account_deletion() returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_due timestamptz;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.hit_rate_limit('account_deletion', 10, interval '1 hour');
  perform 1 from public.profiles p where p.id = v_uid for no key update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Pedirlo otra vez no alarga el plazo ni crea otra.
  select r.execute_after into v_due
  from public.deletion_requests r
  where r.user_id = v_uid and r.cancelled_at is null and r.completed_at is null;
  if not found then
    insert into public.deletion_requests (user_id) values (v_uid) returning execute_after into v_due;
  end if;
  update public.profiles p set deleted_at = now() where p.id = v_uid and p.deleted_at is null;
  return v_due;
end;
$$;

create function private.cancel_account_deletion() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_request public.deletion_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.hit_rate_limit('account_deletion', 10, interval '1 hour');
  perform 1 from public.profiles p where p.id = v_uid for no key update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_request
  from public.deletion_requests r
  where r.user_id = v_uid and r.cancelled_at is null and r.completed_at is null
  for update;
  if found then
    if v_request.started_at is not null then
      raise exception 'deletion_started' using errcode = 'P0001';
    end if;
    update public.deletion_requests r set cancelled_at = now() where r.id = v_request.id;
  end if;
  -- Sin ninguna pendiente (ya se canceló desde otro móvil) también queda como estaba: repetirlo no es un error.
  update public.profiles p set deleted_at = null where p.id = v_uid and p.deleted_at is not null;
end;
$$;

create function public.request_account_deletion() returns timestamptz
language sql volatile security invoker set search_path = ''
as $$ select private.request_account_deletion() $$;
create function public.cancel_account_deletion() returns void
language sql volatile security invoker set search_path = ''
as $$ select private.cancel_account_deletion() $$;

revoke all on function private.request_account_deletion() from public, anon;
revoke all on function private.cancel_account_deletion() from public, anon;
revoke all on function public.request_account_deletion() from public, anon;
revoke all on function public.cancel_account_deletion() from public, anon;
grant execute on function private.request_account_deletion() to authenticated;
grant execute on function private.cancel_account_deletion() to authenticated;
grant execute on function public.request_account_deletion() to authenticated;
grant execute on function public.cancel_account_deletion() to authenticated;
comment on function public.request_account_deletion() is
  'Pide borrar la propia cuenta: queda en pausa 14 días y devuelve cuándo se borra. Repetirlo devuelve la misma fecha. Errores: forbidden, rate_limited.';
comment on function public.cancel_account_deletion() is
  'Cancela el borrado de la propia cuenta y la deja como estaba. Errores: forbidden, rate_limited, deletion_started.';

-- 3. En pausa: el profesional no ve al cliente, ni ve nada quien está en pausa ---------------------------------------------------------------
create or replace function private.my_client_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.client_id
  from public.client_links l
  join public.profiles c on c.id = l.client_id and c.deleted_at is null
  join public.profiles me on me.id = l.professional_id and me.deleted_at is null
  where l.professional_id = (select auth.uid()) and l.status = 'active';
$$;

create or replace function private.is_pro_of(p_client uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.client_links l
    join public.profiles c on c.id = l.client_id and c.deleted_at is null
    join public.profiles me on me.id = l.professional_id and me.deleted_at is null
    where l.client_id = p_client
      and l.professional_id = (select auth.uid())
      and l.status = 'active'
  );
$$;

create or replace function private.my_photo_client_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.client_id
  from private.my_client_ids() as m (client_id)
  where coalesce((
    select c.granted
    from public.consents c
    where c.user_id = m.client_id and c.purpose = 'progress_photos'
    order by c.id desc
    limit 1
  ), false);
$$;

-- Igual que en la 007 salvo la última condición: una invitación de un profesional en pausa no vincula a nadie con una cuenta que se va.
create or replace function private.find_invitation(p_code text)
returns table (invitation_id uuid, professional_id uuid, error text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text := case when char_length(p_code) > 64 then null else private.normalize_invitation_code(p_code) end;
  v_inv public.invitations%rowtype;
begin
  if v_code is null or v_code !~ '^[0-9A-HJKMNP-TV-Z]{8}$' then
    return query select null::uuid, null::uuid, 'invitation_invalid'::text;
    return;
  end if;
  select * into v_inv from public.invitations i where i.code = v_code;
  if not found or v_inv.status in ('revoked', 'redeemed') then
    return query select null::uuid, null::uuid, 'invitation_invalid'::text;
  elsif v_inv.status = 'expired' or v_inv.expires_at <= now() then
    return query select null::uuid, null::uuid, 'invitation_expired'::text;
  elsif exists (select 1 from public.profiles p where p.id = v_inv.professional_id and p.deleted_at is not null) then
    return query select null::uuid, null::uuid, 'invitation_invalid'::text;
  else
    return query select v_inv.id, v_inv.professional_id, null::text;
  end if;
end;
$$;

-- Igual que en la 029 salvo la condición de `mine`: la lista sale de `my_client_ids`, como el resto.
create or replace function private.get_dashboard(p_inactive_days integer default null, p_now timestamptz default now())
returns table (
  client_id uuid,
  full_name text,
  link_started_at timestamptz,
  last_activity_at timestamptz,
  days_inactive integer,
  adherence_7d integer,
  adherence_computed_at timestamptz,
  last_checkin_at timestamptz,
  checkins_to_review integer,
  checkins_overdue integer,
  flags text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := coalesce(p_now, now());
  v_threshold integer;
  c_low_adherence constant integer := 50;
  c_limit constant integer := 500;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_inactive_days is not null and p_inactive_days not between 1 and 30 then
    raise exception 'validation' using errcode = '22023';
  end if;
  -- Sin argumento, el umbral del profesional (la fila la crea `complete_onboarding`; el 3 es el valor por defecto de la columna).
  v_threshold := coalesce(
    p_inactive_days,
    (select pp.inactivity_threshold_days from public.professional_profiles pp where pp.user_id = v_uid),
    3
  );

  return query
  with mine as (
    select
      l.client_id as cid,
      l.started_at as since,
      p.full_name as fname,
      p.timezone as tz,
      (v_now at time zone p.timezone)::date as today
    from public.client_links l
    join public.profiles p on p.id = l.client_id
    where l.professional_id = v_uid and l.status = 'active' and l.client_id in (select private.my_client_ids())
  ),
  open_checkins as (
    select
      m.cid,
      (count(*) filter (where c.status = 'submitted'))::integer as to_review,
      (count(*) filter (where c.status = 'pending' and c.due_on < m.today))::integer as overdue
    from mine m
    join public.checkins c
      on c.client_id = m.cid and c.professional_id = v_uid and c.status in ('submitted', 'pending')
    group by m.cid
  ),
  joined as (
    select
      m.cid,
      m.fname,
      m.since,
      a.last_activity_at as last_act,
      greatest(0, m.today - (coalesce(a.last_activity_at, m.since) at time zone m.tz)::date) as idle,
      round(a.adherence_7d)::integer as adh,
      a.adherence_computed_at as adh_at,
      a.last_checkin_at as last_ci,
      coalesce(o.to_review, 0) as to_review,
      coalesce(o.overdue, 0) as overdue
    from mine m
    left join public.client_activity a on a.client_id = m.cid
    left join open_checkins o on o.cid = m.cid
  ),
  flagged as (
    select
      j.*,
      j.idle >= v_threshold as f_inactive,
      coalesce(j.adh < c_low_adherence, false) as f_low,
      j.overdue > 0 as f_overdue,
      j.to_review > 0 as f_review
    from joined j
  )
  select
    f.cid,
    f.fname,
    f.since,
    f.last_act,
    f.idle,
    f.adh,
    f.adh_at,
    f.last_ci,
    f.to_review,
    f.overdue,
    array_remove(
      array[
        case when f.f_inactive then 'inactive' end,
        case when f.f_low then 'low_adherence' end,
        case when f.f_overdue then 'checkin_overdue' end,
        case when f.f_review then 'checkin_to_review' end
      ]::text[],
      null
    )
  from flagged f
  order by
    f.f_inactive desc,
    f.f_low desc,
    f.f_overdue desc,
    f.idle desc,
    f.adh asc nulls last,
    pg_catalog.lower(f.fname) asc nulls last,
    f.cid asc
  limit c_limit;
end;
$$;

-- 4. Los planes del cliente sobreviven a su profesional ---------------------------------------------------------------------------------
alter table public.plans alter column professional_id drop not null;
-- Sin profesional solo queda el historial de un cliente: nunca una plantilla, un borrador ni un plan vigente.
alter table public.plans add constraint plans_ownerless_is_history
  check (professional_id is not null or (client_id is not null and status = 'archived'));
comment on column public.plans.professional_id is 'Nulo = su profesional borró la cuenta: es historial del cliente (T9.4).';

-- Igual que en la 005 salvo la primera condición: el profesional puede quedar vacío, no cambiar por otro. La API no escribe esa columna.
create or replace function private.protect_plan() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.professional_id is distinct from old.professional_id and new.professional_id is not null)
    or new.client_id is distinct from old.client_id
    or new.kind is distinct from old.kind then
    raise exception 'plan owner, client and kind are immutable' using errcode = '42501';
  end if;
  if new.source_template_id is distinct from old.source_template_id and new.source_template_id is not null then
    raise exception 'plan source template is immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'draft' and new.status in ('active', 'archived'))
    or (old.status = 'active' and new.status = 'archived')
  ) then
    raise exception 'invalid plan status transition' using errcode = '42501';
  end if;
  if new.version < old.version then
    raise exception 'plan version cannot decrease' using errcode = '42501';
  end if;
  if old.published_at is not null and new.published_at is distinct from old.published_at then
    raise exception 'plan publication date is immutable' using errcode = '42501';
  end if;
  if old.status = 'archived' and (
    new.name is distinct from old.name
    or new.description is distinct from old.description
    or new.starts_on is distinct from old.starts_on
    or new.ends_on is distinct from old.ends_on
    or new.version is distinct from old.version
    or new.published_at is distinct from old.published_at
    or new.kcal_target is distinct from old.kcal_target
    or new.protein_target_g is distinct from old.protein_target_g
    or new.carbs_target_g is distinct from old.carbs_target_g
    or new.fat_target_g is distinct from old.fat_target_g
  ) then
    raise exception 'archived plan is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

create function private.release_client_history() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.plans p
  set professional_id = null, status = 'archived'
  where p.professional_id = old.user_id and p.client_id is not null and p.status in ('active', 'archived');
  delete from public.checkins c where c.professional_id = old.user_id and c.status = 'pending';
  return old;
end;
$$;
revoke all on function private.release_client_history() from public, anon, authenticated, service_role;

create trigger professional_profiles_release_history
before delete on public.professional_profiles
for each row execute function private.release_client_history();

-- 5. Lo que usa la Edge Function `delete-account` ------------------------------------------------------------------------------------------
-- Una que falla se vuelve a reclamar a los 15 minutos, detrás de las nuevas: una cuenta atascada no frena a las demás.
create function private.claim_due_deletions(p_limit integer default 10, p_now timestamptz default now())
returns table (user_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'validation' using errcode = '22023';
  end if;
  return query
  update public.deletion_requests r
  set started_at = p_now
  where r.id in (
    select d.id
    from public.deletion_requests d
    where d.cancelled_at is null
      and d.completed_at is null
      and d.execute_after <= p_now
      and (d.started_at is null or d.started_at <= p_now - interval '15 minutes')
    order by d.started_at nulls first, d.execute_after, d.id
    limit p_limit
    for update skip locked
  )
  returning r.user_id;
end;
$$;

-- Los archivos de la carpeta de la cuenta, en CUALQUIER bucket (un bucket nuevo no se olvida). Solo de una cuenta cuyo borrado ya empezó.
create function private.account_storage_objects(p_user_id uuid, p_limit integer default 500)
returns table (bucket_id text, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.deletion_requests r
    where r.user_id = p_user_id and r.started_at is not null and r.cancelled_at is null and r.completed_at is null
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id in (select b.id from storage.buckets b) and o.name like p_user_id::text || '/%'
  order by o.bucket_id, o.name
  limit p_limit;
end;
$$;

create function public.claim_due_deletions(p_limit integer default 10)
returns table (user_id uuid)
language sql volatile security invoker set search_path = ''
as $$ select * from private.claim_due_deletions(p_limit) $$;
create function public.account_storage_objects(p_user_id uuid, p_limit integer default 500)
returns table (bucket_id text, name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.account_storage_objects(p_user_id, p_limit) $$;

revoke all on function private.claim_due_deletions(integer, timestamptz) from public, anon, authenticated;
revoke all on function private.account_storage_objects(uuid, integer) from public, anon, authenticated;
revoke all on function public.claim_due_deletions(integer) from public, anon, authenticated;
revoke all on function public.account_storage_objects(uuid, integer) from public, anon, authenticated;
grant execute on function private.claim_due_deletions(integer, timestamptz) to service_role;
grant execute on function private.account_storage_objects(uuid, integer) to service_role;
grant execute on function public.claim_due_deletions(integer) to service_role;
grant execute on function public.account_storage_objects(uuid, integer) to service_role;

-- 6. El job ------------------------------------------------------------------------------------------------------------------------------------
-- Como `send-push` (032): llama a la función solo si hay algo que borrar y si Vault tiene `project_url` y `delete_account_secret`.
create function private.invoke_delete_account(p_now timestamptz default now()) returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'project_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'delete_account_secret';
  if v_url is null or v_secret is null then
    return false;
  end if;
  if not exists (
    select 1 from public.deletion_requests r
    where r.cancelled_at is null and r.completed_at is null and r.execute_after <= p_now
  ) then
    return false;
  end if;
  perform net.http_post(
    url := v_url || '/functions/v1/delete-account',
    body := '{}'::jsonb,
    headers := pg_catalog.jsonb_build_object('Content-Type', 'application/json', 'x-delete-account-secret', v_secret),
    timeout_milliseconds := 60000
  );
  return true;
end;
$$;
revoke all on function private.invoke_delete_account(timestamptz) from public, anon, authenticated, service_role;

-- `last_failed` cuenta las que llevan más de un día vencidas: es la señal de que el borrado no está funcionando (o no está desplegado).
create function private.run_delete_account_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_called boolean;
  v_late integer;
begin
  v_called := private.invoke_delete_account();
  select count(*) into v_late
  from public.deletion_requests r
  where r.cancelled_at is null and r.completed_at is null and r.execute_after < now() - interval '1 day';
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('delete_account', now(), v_called::integer, v_late, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
revoke all on function private.run_delete_account_job() from public, anon, authenticated, service_role;
comment on function private.run_delete_account_job() is
  'Una pasada del job de borrado de cuentas: llama a delete-account si hay alguna vencida y pone al día su fila de private.job_runs. La programa pg_cron.';

select cron.schedule('delete-account', '17 * * * *', $job$select private.run_delete_account_job()$job$);
