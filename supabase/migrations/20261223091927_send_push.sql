-- T8.7 · Migración 032: el envío de los avisos push (cola, entregas, recibos y el job que llama a la Edge Function `send-push`).
--
-- `notifications` ya es la cola (012): la encolan los jobs y las RPC, y el usuario solo la lee. Aquí se añade lo necesario para enviarla:
--   * reclamar un lote sin que dos ejecuciones envíen lo mismo (`for update skip locked` y un plazo de reclamo de 5 min), con reintentos
--     acotados (5) y caducidad (24 h: un aviso de «tienes un check-in» de anteayer confunde);
--   * una entrega por dispositivo (`private.push_deliveries`, con el ticket de Expo) para poder pedir el RECIBO 15 min después y, si el
--     proveedor da el token por muerto (`DeviceNotRegistered`, en el ticket o en el recibo), invalidar ESE token;
--   * un job de `pg_cron` que cada minuto llama a la función con `pg_net`, solo si hay algo que hacer. La URL del proyecto y el secreto
--     compartido viven en Vault (`project_url` y `send_push_secret`); SIN ellos el job no llama a nada (local, CI y un proyecto sin configurar).
--
-- Permisos: las cuatro funciones de la cola son solo para `service_role` (la Edge Function, con la clave secreta); ni `anon` ni
-- `authenticated` las ejecutan, y `public` solo tiene envolturas INVOKER (ADR 0012). El job lo ejecuta `postgres`. `private.push_deliveries`
-- no la lee ningún rol de la API.
--
-- Entrega «al menos una vez»: si la función envía y no llega a anotar el resultado, el plazo de reclamo vence y se vuelve a enviar.
--
-- `pg_net` concede EXECUTE sobre `net.http_get`/`http_post` a `anon` y `authenticated` y `postgres` no puede revocarlo (los concedió
-- supabase_admin, ver la 001): el esquema `net` NO está expuesto en la API, así que no se pueden llamar desde fuera.

create extension if not exists pg_net with schema extensions;

-- 1. La cola: reclamo y reintentos ------------------------------------------------------------------------------------------------
alter table public.notifications
  add column claimed_at timestamptz,
  add column attempts smallint not null default 0,
  add constraint notifications_attempts_nonnegative check (attempts >= 0),
  add constraint notifications_claimed_finite check (claimed_at is null or isfinite(claimed_at));

-- 2. Invalidar un token no es «verlo» ---------------------------------------------------------------------------------------------
-- La 012 refresca `last_seen_at` con cualquier edición salvo la revocación. Que el proveedor lo dé por muerto tampoco es un inicio de
-- sesión, y la comparación «¿se ha vuelto a registrar después de enviarle?» depende de que no lo sea. Reactivarlo (invalidated_at a
-- nulo, `register_push_token`) sí lo refresca.
create or replace function private.protect_push_token() returns trigger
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
  if tg_op = 'UPDATE' and (
    new.revoked_at is not null
    or (new.invalidated_at is not null and new.invalidated_at is distinct from old.invalidated_at)
  ) then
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

-- 3. Entregas: un ticket de Expo por aviso y dispositivo ----------------------------------------------------------------------------
create table private.push_deliveries (
  ticket_id uuid primary key,
  notification_id uuid not null references public.notifications (id) on delete cascade,
  token_id uuid not null references public.push_tokens (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Nulo = aún sin recibo.
  checked_at timestamptz,
  -- Código corto del recibo (`DeviceNotRegistered`, `ReceiptExpired`…); nulo = entregado.
  error text,
  constraint push_deliveries_error_valid check (error is null or error ~ '^[A-Za-z][A-Za-z0-9_]{0,63}$')
);
comment on table private.push_deliveries is 'Tickets de Expo de cada aviso por dispositivo, a la espera de su recibo. Solo la escriben funciones SECURITY DEFINER.';
create index push_deliveries_pending_idx on private.push_deliveries (created_at) where checked_at is null;
create index push_deliveries_token_idx on private.push_deliveries (token_id);
create index push_deliveries_notification_idx on private.push_deliveries (notification_id);
alter table private.push_deliveries enable row level security;
revoke all on table private.push_deliveries from public, anon, authenticated, service_role;

grant usage on schema private to service_role;

-- 4. Reclamar lo que toca enviar --------------------------------------------------------------------------------------------------
-- Devuelve una fila por aviso y dispositivo (hasta 10 dispositivos por usuario, los vistos más recientemente). Un aviso cuyo usuario no
-- tiene ningún dispositivo activo se deja en la cola: si activa los avisos antes de 24 h, lo recibe.
create function private.claim_push_messages(p_limit integer default 50, p_now timestamptz default now())
returns table (notification_id uuid, kind public.notification_kind, locale text, token_id uuid, expo_token text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Lo que ya no tiene sentido enviar: de hace más de 24 h, o de una cuenta borrada.
  update public.notifications n
  set status = 'cancelled'
  where n.status = 'queued'
    and (n.claimed_at is null or n.claimed_at <= p_now - interval '5 minutes')
    and (
      n.scheduled_for < p_now - interval '24 hours'
      or exists (select 1 from public.profiles p where p.id = n.user_id and p.deleted_at is not null)
    );

  -- Lo que se ha intentado cinco veces sin poder anotar un resultado.
  update public.notifications n
  set status = 'failed', error = 'TooManyAttempts'
  where n.status = 'queued'
    and n.attempts >= 5
    and (n.claimed_at is null or n.claimed_at <= p_now - interval '5 minutes');

  return query
  with picked as (
    select n.id
    from public.notifications n
    where n.status = 'queued'
      and n.scheduled_for <= p_now
      and (n.claimed_at is null or n.claimed_at <= p_now - interval '5 minutes')
      and exists (
        select 1 from public.push_tokens t
        where t.user_id = n.user_id and t.revoked_at is null and t.invalidated_at is null
      )
    order by n.scheduled_for, n.id
    limit p_limit
    for update skip locked
  ),
  claimed as (
    update public.notifications n
    set claimed_at = p_now, attempts = n.attempts + 1
    from picked
    where n.id = picked.id
    returning n.id, n.user_id, n.kind
  ),
  devices as (
    select
      c.id as d_notification_id,
      c.kind as d_kind,
      p.locale as d_locale,
      t.id as d_token_id,
      t.expo_token as d_expo_token,
      row_number() over (partition by c.id order by t.last_seen_at desc, t.id) as d_rank
    from claimed c
    join public.profiles p on p.id = c.user_id
    join public.push_tokens t on t.user_id = c.user_id and t.revoked_at is null and t.invalidated_at is null
  )
  select d.d_notification_id, d.d_kind, d.d_locale, d.d_token_id, d.d_expo_token
  from devices d
  where d.d_rank <= 10
  order by d.d_notification_id, d.d_rank;
end;
$$;

-- 5. Anotar el resultado del envío --------------------------------------------------------------------------------------------------
-- `p_results`: lista de `{notification_id, token_id, ok, ticket_id, error}`, uno por mensaje. Un aviso está enviado si ALGÚN dispositivo lo
-- aceptó; si ninguno, queda fallido con su código, salvo `MessageRateExceeded`, que se reintenta (se suelta el reclamo).
create function private.record_push_results(p_results jsonb, p_now timestamptz default now())
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_results is null or pg_catalog.jsonb_typeof(p_results) <> 'array' or pg_catalog.jsonb_array_length(p_results) > 1000 then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Un token que Expo ya no conoce no se vuelve a usar, salvo que la app lo haya registrado DESPUÉS de que se reclamara el aviso.
  update public.push_tokens t
  set invalidated_at = p_now
  from pg_catalog.jsonb_to_recordset(p_results) as r(notification_id uuid, token_id uuid, error text),
    public.notifications n
  where r.error = 'DeviceNotRegistered'
    and n.id = r.notification_id
    and t.id = r.token_id
    and t.user_id = n.user_id
    and t.invalidated_at is null
    and (n.claimed_at is null or t.last_seen_at <= n.claimed_at);

  insert into private.push_deliveries (ticket_id, notification_id, token_id, created_at)
  select r.ticket_id, r.notification_id, r.token_id, p_now
  from pg_catalog.jsonb_to_recordset(p_results) as r(notification_id uuid, token_id uuid, ok boolean, ticket_id uuid)
  join public.notifications n on n.id = r.notification_id
  join public.push_tokens t on t.id = r.token_id and t.user_id = n.user_id
  where r.ok and r.ticket_id is not null
  on conflict (ticket_id) do nothing;

  update public.notifications n
  set status = 'sent', sent_at = p_now, expo_ticket_id = s.ticket_id
  from (
    select r.notification_id, (pg_catalog.array_agg(r.ticket_id order by r.ticket_id) filter (where r.ticket_id is not null))[1] as ticket_id
    from pg_catalog.jsonb_to_recordset(p_results) as r(notification_id uuid, ok boolean, ticket_id uuid)
    where r.ok
    group by r.notification_id
  ) s
  where n.id = s.notification_id and n.status = 'queued';

  -- El ritmo del proveedor: a la cola otra vez, sin esperar el plazo de reclamo (los intentos ya se cuentan).
  update public.notifications n
  set claimed_at = null
  where n.status = 'queued'
    and n.id in (
      select r.notification_id
      from pg_catalog.jsonb_to_recordset(p_results) as r(notification_id uuid, ok boolean, error text)
      group by r.notification_id
      having not pg_catalog.bool_or(coalesce(r.ok, false)) and pg_catalog.bool_or(coalesce(r.error = 'MessageRateExceeded', false))
    );

  update public.notifications n
  set status = 'failed', error = s.error
  from (
    select
      r.notification_id,
      pg_catalog.min(case when r.error ~ '^[A-Za-z][A-Za-z0-9_]{0,63}$' then r.error else 'Unknown' end) as error
    from pg_catalog.jsonb_to_recordset(p_results) as r(notification_id uuid, ok boolean, error text)
    group by r.notification_id
    having not pg_catalog.bool_or(coalesce(r.ok, false)) and not pg_catalog.bool_or(coalesce(r.error = 'MessageRateExceeded', false))
  ) s
  where n.id = s.notification_id and n.status = 'queued';
end;
$$;

-- 6. Recibos ----------------------------------------------------------------------------------------------------------------------
-- Los tickets de hace al menos 15 min sin recibo. Expo borra los recibos a las 24 h: pasado ese plazo se dan por caducados, y una entrega
-- de hace más de 7 días se borra. No hace falta reclamar: comprobar dos veces el mismo recibo no hace daño.
create function private.claim_push_receipts(p_limit integer default 1000, p_now timestamptz default now())
returns table (ticket_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'validation' using errcode = '22023';
  end if;

  update private.push_deliveries d
  set checked_at = p_now, error = 'ReceiptExpired'
  where d.checked_at is null and d.created_at < p_now - interval '24 hours';

  delete from private.push_deliveries d where d.created_at < p_now - interval '7 days';

  return query
  select d.ticket_id
  from private.push_deliveries d
  where d.checked_at is null and d.created_at <= p_now - interval '15 minutes'
  order by d.created_at, d.ticket_id
  limit p_limit;
end;
$$;

-- `p_receipts`: lista de `{ticket_id, error}` (error nulo = entregado). Los tickets sin recibo no se mandan y siguen pendientes.
create function private.record_push_receipts(p_receipts jsonb, p_now timestamptz default now())
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_receipts is null or pg_catalog.jsonb_typeof(p_receipts) <> 'array' or pg_catalog.jsonb_array_length(p_receipts) > 1000 then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Solo si el dispositivo no se ha vuelto a registrar desde que se le envió.
  update public.push_tokens t
  set invalidated_at = p_now
  from pg_catalog.jsonb_to_recordset(p_receipts) as r(ticket_id uuid, error text),
    private.push_deliveries d
  where r.error = 'DeviceNotRegistered'
    and d.ticket_id = r.ticket_id
    and d.checked_at is null
    and t.id = d.token_id
    and t.invalidated_at is null
    and t.last_seen_at <= d.created_at;

  update private.push_deliveries d
  set checked_at = p_now,
    error = case
      when r.error is null then null
      when r.error ~ '^[A-Za-z][A-Za-z0-9_]{0,63}$' then r.error
      else 'Unknown'
    end
  from pg_catalog.jsonb_to_recordset(p_receipts) as r(ticket_id uuid, error text)
  where d.ticket_id = r.ticket_id and d.checked_at is null;
end;
$$;

-- 7. Permisos y envolturas de la API (solo service_role) ----------------------------------------------------------------------------
create function public.claim_push_messages(p_limit integer default 50)
returns table (notification_id uuid, kind public.notification_kind, locale text, token_id uuid, expo_token text)
language sql volatile security invoker set search_path = ''
as $$ select * from private.claim_push_messages(p_limit) $$;

create function public.record_push_results(p_results jsonb)
returns void
language sql volatile security invoker set search_path = ''
as $$ select private.record_push_results(p_results) $$;

create function public.claim_push_receipts(p_limit integer default 1000)
returns table (ticket_id uuid)
language sql volatile security invoker set search_path = ''
as $$ select * from private.claim_push_receipts(p_limit) $$;

create function public.record_push_receipts(p_receipts jsonb)
returns void
language sql volatile security invoker set search_path = ''
as $$ select private.record_push_receipts(p_receipts) $$;

revoke all on function private.claim_push_messages(integer, timestamptz) from public, anon, authenticated;
revoke all on function private.record_push_results(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function private.claim_push_receipts(integer, timestamptz) from public, anon, authenticated;
revoke all on function private.record_push_receipts(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.claim_push_messages(integer) from public, anon, authenticated;
revoke all on function public.record_push_results(jsonb) from public, anon, authenticated;
revoke all on function public.claim_push_receipts(integer) from public, anon, authenticated;
revoke all on function public.record_push_receipts(jsonb) from public, anon, authenticated;
grant execute on function private.claim_push_messages(integer, timestamptz) to service_role;
grant execute on function private.record_push_results(jsonb, timestamptz) to service_role;
grant execute on function private.claim_push_receipts(integer, timestamptz) to service_role;
grant execute on function private.record_push_receipts(jsonb, timestamptz) to service_role;
grant execute on function public.claim_push_messages(integer) to service_role;
grant execute on function public.record_push_results(jsonb) to service_role;
grant execute on function public.claim_push_receipts(integer) to service_role;
grant execute on function public.record_push_receipts(jsonb) to service_role;

-- 8. El job -----------------------------------------------------------------------------------------------------------------------
-- Llama a la función solo si hay algo que hacer (así no se la despierta cada minuto para nada). Devuelve si la llamó.
create function private.invoke_send_push(p_now timestamptz default now())
returns boolean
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
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'send_push_secret';
  if v_url is null or v_secret is null then
    return false;
  end if;

  if not exists (
    select 1 from public.notifications n
    where n.status = 'queued'
      and (n.claimed_at is null or n.claimed_at <= p_now - interval '5 minutes')
      and (
        n.scheduled_for < p_now - interval '24 hours'
        or (n.scheduled_for <= p_now and exists (
          select 1 from public.push_tokens t
          where t.user_id = n.user_id and t.revoked_at is null and t.invalidated_at is null
        ))
      )
  ) and not exists (
    select 1 from private.push_deliveries d
    where d.checked_at is null and d.created_at <= p_now - interval '15 minutes'
  ) then
    return false;
  end if;

  perform net.http_post(
    url := v_url || '/functions/v1/send-push',
    body := '{}'::jsonb,
    headers := pg_catalog.jsonb_build_object('Content-Type', 'application/json', 'x-send-push-secret', v_secret),
    timeout_milliseconds := 10000
  );
  return true;
end;
$$;
revoke all on function private.invoke_send_push(timestamptz) from public, anon, authenticated, service_role;
comment on function private.invoke_send_push(timestamptz) is
  'Llama a la Edge Function send-push si hay avisos o recibos que procesar y Vault tiene project_url y send_push_secret. Solo la ejecuta el job.';

create function private.run_send_push_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_called boolean;
begin
  v_called := private.invoke_send_push();
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('send_push', now(), v_called::integer, 0, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
revoke all on function private.run_send_push_job() from public, anon, authenticated, service_role;
comment on function private.run_send_push_job() is
  'Una pasada del job de envío de avisos: llama a send-push si hace falta y pone al día su fila de private.job_runs. La programa pg_cron.';

select cron.schedule('send-push', '* * * * *', $job$select private.run_send_push_job()$job$);
