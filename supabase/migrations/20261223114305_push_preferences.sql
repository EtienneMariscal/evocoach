-- T8.9 · Migración 034: el envío de avisos respeta las preferencias y las horas silenciosas.
--
-- `notification_preferences` existe desde la 012 (una fila por usuario y tipo: `enabled` y `quiet_start`/`quiet_end` en hora local), pero
-- `claim_push_messages` (032) no la miraba. Desde aquí, al reclamar un aviso cuya hora ha llegado:
--   * tipo desactivado → el aviso se cancela (`status = 'cancelled'`): no se envía ni se guarda para después;
--   * dentro de las horas silenciosas → espera en la cola y sale al terminar. El silencio dura menos de 24 h (lo garantiza la 012), así que
--     un aviso nunca caduca SOLO por esperar a que acabe;
--   * sin fila de preferencias → se envía, como hasta ahora.
-- La hora es la de `profiles.timezone`, la misma que usan los jobs.
--
-- La decisión vive en UNA función (`private.push_decision`), que usan el reclamo y el job: si el job no la mirara, llamaría a `send-push`
-- cada minuto de la noche para nada.
--
-- Las dos funciones de la 032 se sustituyen ENTERAS con `create or replace` (misma firma, mismos permisos). Lo único que cambia en ellas está
-- marcado con «T8.9».

-- 1. ¿Está esta hora dentro del silencio? -------------------------------------------------------------------------------------
-- `[inicio, fin)`; puede cruzar la medianoche (22:00–07:00). Sin horas (nulas), no hay silencio.
create function private.in_quiet_hours(p_local time, p_start time, p_end time) returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_start is null or p_end is null then false
    when p_start < p_end then p_local >= p_start and p_local < p_end
    else p_local >= p_start or p_local < p_end
  end;
$$;
revoke all on function private.in_quiet_hours(time, time, time) from public, anon, authenticated, service_role;
comment on function private.in_quiet_hours(time, time, time) is
  'Si una hora local cae en las horas silenciosas [inicio, fin), que pueden cruzar la medianoche. Sin horas, false.';

-- 2. Qué hacer ahora con un aviso ------------------------------------------------------------------------------------------------
create function private.push_decision(p_user_id uuid, p_kind public.notification_kind, p_now timestamptz) returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (
      select case
        when not np.enabled then 'cancel'
        when private.in_quiet_hours((p_now at time zone p.timezone)::time, np.quiet_start, np.quiet_end) then 'wait'
        else 'send'
      end
      from public.notification_preferences np
      join public.profiles p on p.id = np.user_id
      where np.user_id = p_user_id and np.kind = p_kind
    ),
    'send'
  );
$$;
revoke all on function private.push_decision(uuid, public.notification_kind, timestamptz) from public, anon, authenticated, service_role;
comment on function private.push_decision(uuid, public.notification_kind, timestamptz) is
  'send, wait (horas silenciosas) o cancel (tipo desactivado) para un aviso de este usuario y tipo en este instante.';

-- 3. Reclamar lo que toca enviar (032, con las preferencias) ------------------------------------------------------------------------
create or replace function private.claim_push_messages(p_limit integer default 50, p_now timestamptz default now())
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

  -- Lo que ya no se va a enviar: de hace más de 24 h, de una cuenta borrada o de un tipo que el usuario ha desactivado (T8.9).
  update public.notifications n
  set status = 'cancelled'
  where n.status = 'queued'
    and (n.claimed_at is null or n.claimed_at <= p_now - interval '5 minutes')
    and (
      n.scheduled_for < p_now - interval '24 hours'
      or exists (select 1 from public.profiles p where p.id = n.user_id and p.deleted_at is not null)
      or (n.scheduled_for <= p_now and private.push_decision(n.user_id, n.kind, p_now) = 'cancel')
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
      -- T8.9: en horas silenciosas, espera (y no ocupa sitio en el lote).
      and private.push_decision(n.user_id, n.kind, p_now) = 'send'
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

-- 4. El job (032): no despierta a la función por avisos que esperan ---------------------------------------------------------------------
create or replace function private.invoke_send_push(p_now timestamptz default now())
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
        -- T8.9: lo que espera a que acaben las horas silenciosas no la despierta; un tipo desactivado sí, para cancelarlo.
        or (n.scheduled_for <= p_now and case private.push_decision(n.user_id, n.kind, p_now)
          when 'cancel' then true
          when 'wait' then false
          else exists (
            select 1 from public.push_tokens t
            where t.user_id = n.user_id and t.revoked_at is null and t.invalidated_at is null
          )
        end)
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
