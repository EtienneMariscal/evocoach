-- Migración 010: un `client_updated_at` NULL explícito ya no se disfraza de 2000-01-01 en el registro del cliente.
--
-- Fallo de la migración 008 (T1.7): los cuatro triggers BEFORE de las tablas del registro acotaban la hora con
-- `least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now())`. `greatest` ignora los NULL, así que
-- una hora NULL explícita (por ejemplo un upsert de PostgREST con `client_updated_at: null`) se convertía en 2000-01-01 en
-- vez de llegar al NOT NULL de la columna y fallar. Esa fila perdía después SIEMPRE el «último escritor gana» (T6.5). La
-- migración 009 (`prepare_checkin`) ya lo hace bien: solo acota si la hora no es NULL, de modo que el NULL llega al NOT NULL
-- y falla con 23502.
--
-- Se reemplazan (create or replace, sin tocar la 008 ya aplicada) las cuatro funciones de trigger; cambia solo el último
-- bloque de cada una. Los triggers que las llaman no se tocan, y el reemplazo conserva `SECURITY DEFINER` y
-- `search_path = ''`; se repite el `revoke` por seguridad (no concede ni quita nada: nadie salvo el dueño ejecuta estas
-- funciones). Sin tablas nuevas: no hay RLS ni GRANT que añadir. Pruebas: 010_fix_client_updated_at_null.test.sql.

-- 1. meal_completions -------------------------------------------------------------------------------------------
create or replace function private.prepare_meal_completion() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
      or new.client_id is distinct from old.client_id
      or new.plan_id is distinct from old.plan_id
      or new.meal_id is distinct from old.meal_id
      or new.local_date is distinct from old.local_date then
      raise exception 'meal completion key is immutable' using errcode = '42501';
    end if;
  else
    -- La comida es del plan y el plan es del cliente (una plantilla no tiene cliente). Todo lo demás da el mismo error.
    if not exists (
      select 1
      from public.diet_meals m
      join public.plans p on p.id = m.plan_id
      where m.id = new.meal_id and m.plan_id = new.plan_id and p.client_id = new.client_id
    ) then
      raise exception 'meal not available' using errcode = '42501';
    end if;
    perform private.check_log_date(new.local_date);
  end if;
  -- La hora se acota entre 2000-01-01 y ahora (un NULL se deja pasar: lo rechaza el NOT NULL, no se disfraza de 2000-01-01).
  if new.client_updated_at is not null then
    new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  return new;
end;
$$;
revoke all on function private.prepare_meal_completion() from public, anon, authenticated;

-- 2. workout_logs -----------------------------------------------------------------------------------------------
create or replace function private.prepare_workout_log() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
      or new.client_id is distinct from old.client_id
      or new.plan_id is distinct from old.plan_id
      or new.plan_day_id is distinct from old.plan_day_id
      or new.local_date is distinct from old.local_date then
      raise exception 'workout key is immutable' using errcode = '42501';
    end if;
  else
    -- El día es del plan y el plan es una rutina del cliente.
    if not exists (
      select 1
      from public.plan_days d
      join public.plans p on p.id = d.plan_id
      where d.id = new.plan_day_id and d.plan_id = new.plan_id and p.client_id = new.client_id and p.kind = 'routine'
    ) then
      raise exception 'plan day not available' using errcode = '42501';
    end if;
    perform private.check_log_date(new.local_date);
  end if;
  if new.started_at > now() + interval '1 day' or new.finished_at > now() + interval '1 day' then
    raise exception 'workout time is in the future' using errcode = '23514';
  end if;
  -- La hora se acota entre 2000-01-01 y ahora (un NULL se deja pasar: lo rechaza el NOT NULL, no se disfraza de 2000-01-01).
  if new.client_updated_at is not null then
    new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  return new;
end;
$$;
revoke all on function private.prepare_workout_log() from public, anon, authenticated;

-- 3. workout_set_logs -------------------------------------------------------------------------------------------
create or replace function private.prepare_workout_set_log() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan uuid;
  v_day uuid;
  v_name text;
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
      or new.workout_log_id is distinct from old.workout_log_id
      or new.client_id is distinct from old.client_id
      or new.plan_id is distinct from old.plan_id
      or new.routine_exercise_id is distinct from old.routine_exercise_id
      or new.exercise_name is distinct from old.exercise_name
      or new.set_index is distinct from old.set_index then
      raise exception 'set log key is immutable' using errcode = '42501';
    end if;
  else
    select wl.plan_id, wl.plan_day_id into v_plan, v_day
    from public.workout_logs wl
    where wl.id = new.workout_log_id and wl.client_id = new.client_id;
    if v_plan is null then
      raise exception 'workout not available' using errcode = '42501';
    end if;
    select re.exercise_name into v_name
    from public.routine_exercises re
    where re.id = new.routine_exercise_id and re.plan_id = v_plan and re.plan_day_id = v_day;
    if v_name is null then
      raise exception 'exercise not available' using errcode = '42501';
    end if;
    new.plan_id := v_plan;
    new.exercise_name := v_name;
  end if;
  -- La hora se acota entre 2000-01-01 y ahora (un NULL se deja pasar: lo rechaza el NOT NULL, no se disfraza de 2000-01-01).
  if new.client_updated_at is not null then
    new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  return new;
end;
$$;
revoke all on function private.prepare_workout_set_log() from public, anon, authenticated;

-- 4. body_measurements ------------------------------------------------------------------------------------------
create or replace function private.prepare_body_measurement() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
      or new.client_id is distinct from old.client_id
      or new.local_date is distinct from old.local_date
      or new.type is distinct from old.type then
      raise exception 'measurement key is immutable' using errcode = '42501';
    end if;
  else
    perform private.check_log_date(new.local_date);
  end if;
  -- La hora se acota entre 2000-01-01 y ahora (un NULL se deja pasar: lo rechaza el NOT NULL, no se disfraza de 2000-01-01).
  if new.client_updated_at is not null then
    new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  return new;
end;
$$;
revoke all on function private.prepare_body_measurement() from public, anon, authenticated;
