-- T1.7 · Migración 008: registro del cliente (meal_completions, workout_logs, workout_set_logs, body_measurements,
-- progress_photos) y client_activity, con RLS y triggers.
--
-- Quién hace qué (los GRANT por columna lo hacen cumplir; RLS decide qué filas):
--   * Cliente: crea, edita y borra sus propios registros y los lee todos, aunque el vínculo o el plan terminen: son sus datos.
--     Los registros de comidas y entrenos solo se crean y se editan contra su plan ACTIVO (uno archivado es histórico); el peso,
--     las medidas y las fotos no dependen de ningún plan.
--   * Profesional: solo LEE comidas, entrenos, series y medidas de sus clientes con vínculo activo; no escribe nada. Fotos:
--     todavía ninguna política. Hace falta el consentimiento de fotos (`consents`, T1.10) y los objetos de Storage (T1.13).
--   * client_activity: la mantienen triggers SECURITY DEFINER; la lee el profesional de sus clientes y el cliente no la ve.
--   * `service_role` no recibe nada: ninguna tarea suya toca estas tablas todavía.
--
-- Offline (plan §3.5): el dispositivo genera el id (UUIDv7, la clave de idempotencia de la cola) y `client_updated_at`; el
-- servidor lo acota a `now()` (y por abajo a 2000-01-01, sin `-infinity`) para que un reloj adelantado no gane siempre ni
-- el profesional reciba una hora imposible de leer. Aquí no se resuelven conflictos: el «último
-- escritor gana» (`where excluded.client_updated_at > actual`) lo harán las RPC de sincronización (T6.5). Un upsert directo por
-- la API (`on conflict` por la clave natural) sobrescribe por orden de llegada. Para que PostgREST pueda hacerlo, los GRANT de
-- UPDATE incluyen las columnas de la clave; un trigger por tabla rechaza cualquier cambio real de ellas (el id, el cliente, el
-- plan y la clave natural no cambian nunca).
--
-- Referencias a la estructura del plan (`plan_id`, `meal_id`, `plan_day_id`, `routine_exercise_id`) SIN clave foránea, a
-- propósito: el historial del cliente sobrevive a que el profesional edite el plan activo (borre una comida o un día), lo
-- archive o se dé de baja (los planes se borran en cascada con él, ver T9.4), y con claves `on delete set null` el borrado en
-- cascada de un profesional con ítems en varias tablas falla (ver `diet_meal_items.portion_id` en la migración 005). Un trigger
-- BEFORE INSERT comprueba que la comida, el día o el ejercicio son del plan, que el plan es del cliente y del tipo correcto; los
-- tres casos (no existe, es ajeno, es de otro tipo) dan el mismo error. Después del borrado, la referencia queda sin resolver.
--
-- Fechas «de día» (`local_date`): el día del dispositivo; no se admite uno más de un día por delante del día UTC (UTC+14 es la
-- zona más adelantada). Sin esto, un `local_date` de 2099 rompería «último peso» y las alertas de inactividad del profesional.
--
-- Decisión pendiente (producto y RGPD, a validar con el abogado, plan §7.1): el profesional con un vínculo activo lee TODO el
-- historial del cliente, también el anterior a su vínculo y el registrado bajo planes de otro profesional (comidas, entrenos,
-- series, medidas, con sus notas). Acotarlo a lo posterior al inicio del vínculo sería `created_at >= client_links.started_at`.
-- T6.5 debe, además: resolver dos dispositivos que crean la misma clave natural con ids distintos (el upsert directo da «key
-- is immutable» y la cola no lo resuelve), capturar los errores sin propagar ni registrar el DETAIL (con SECURITY DEFINER lleva la
-- fila entera, notas incluidas) y reintentar un `40P01`: cada escritura de un cliente toca su fila de client_activity.
--
-- Pendiente: T6.5 (RPC de sincronización con LWW), T1.10 (consentimiento de fotos y su política de lectura del profesional),
-- T1.13 (políticas de Storage: el `storage_path` ya está atado al cliente y al id de la foto), T8.1 (`adherence_7d`, y recalcular
-- `last_activity_at` y `last_weight_on`, que solo crecen: borrar el último registro no los baja), T1.8 (`last_checkin_at`),
-- T9.4 (borrado de cuenta) y T10.5 (cuotas de filas por cliente y día).

-- 1. Funciones auxiliares -------------------------------------------------------------------------------------
-- Planes ACTIVOS del usuario actual como cliente: aquellos contra los que puede registrar. SECURITY DEFINER para que las
-- políticas no dependan de las de plans; devuelve un conjunto para que Postgres lo evalúe una vez por consulta.
create function private.my_active_plan_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.plans p
  where p.client_id = (select auth.uid()) and p.status = 'active';
$$;
revoke all on function private.my_active_plan_ids() from public, anon;
grant execute on function private.my_active_plan_ids() to authenticated;

-- Rechaza un día «de día» que va más de un día por delante del día UTC. Solo la llaman los triggers de abajo.
create function private.check_log_date(p_date date) returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_date > (pg_catalog.now() at time zone 'utc')::date + 1 then
    raise exception 'log date is in the future' using errcode = '23514';
  end if;
end;
$$;
revoke all on function private.check_log_date(date) from public, anon, authenticated;

-- Anota la actividad de un cliente: la última vez (solo crece) y, si es un peso, el día del último peso. Solo la llaman los
-- triggers de abajo; ningún rol de la API escribe client_activity.
create function private.touch_client_activity(p_client uuid, p_at timestamptz, p_weight_on date default null) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.client_activity as a (client_id, last_activity_at, last_weight_on)
  values (p_client, p_at, p_weight_on)
  on conflict (client_id) do update
  set last_activity_at = greatest(a.last_activity_at, excluded.last_activity_at),
      last_weight_on = greatest(a.last_weight_on, excluded.last_weight_on);
end;
$$;
revoke all on function private.touch_client_activity(uuid, timestamptz, date) from public, anon, authenticated;

-- 2. client_activity --------------------------------------------------------------------------------------------
create table public.client_activity (
  client_id uuid primary key references public.profiles (id) on delete cascade,
  last_activity_at timestamptz,
  last_weight_on date,
  -- Los rellenan otras tareas: el check-in (T1.8) y el recálculo de adherencia (T8.1).
  last_checkin_at timestamptz,
  adherence_7d numeric(5, 2),
  adherence_computed_at timestamptz,
  constraint client_activity_adherence_range check (adherence_7d is null or adherence_7d between 0 and 100)
);
comment on table public.client_activity is 'Resumen de actividad de cada cliente para el panel del profesional. Lo mantienen triggers; la API solo lo lee.';

alter table public.client_activity enable row level security;

grant select on public.client_activity to authenticated;

create policy client_activity_select_linked on public.client_activity
  for select to authenticated
  using (client_id in (select private.my_client_ids()));

-- 3. meal_completions -------------------------------------------------------------------------------------------
create table public.meal_completions (
  -- UUIDv7 que genera el dispositivo (clave de idempotencia de la cola).
  id uuid primary key,
  client_id uuid not null,
  -- Fija el rol del cliente: la clave foránea compuesta exige un perfil con rol 'client' (como en la migración 003).
  client_role public.user_role not null default 'client' check (client_role = 'client'),
  -- Plan y comida del plan (dieta) del cliente: sin clave foránea, ver la cabecera.
  plan_id uuid not null,
  meal_id uuid not null,
  local_date date not null,
  status public.completion_status not null default 'done',
  client_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint meal_completions_client_fkey foreign key (client_id, client_role)
    references public.profiles (id, role) on delete cascade,
  -- La clave natural: una marca por comida y día.
  constraint meal_completions_natural_key unique (client_id, meal_id, local_date),
  constraint meal_completions_date_range check (local_date between date '2000-01-01' and date '2100-12-31')
);
comment on table public.meal_completions is 'Comidas del plan marcadas por el cliente (hecha u omitida) en un día.';

create index meal_completions_client_date_idx on public.meal_completions (client_id, local_date);

create function private.prepare_meal_completion() returns trigger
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
  new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  return new;
end;
$$;
revoke all on function private.prepare_meal_completion() from public, anon, authenticated;

create trigger meal_completions_prepare
before insert or update on public.meal_completions
for each row execute function private.prepare_meal_completion();

-- Cualquier registro cuenta como actividad (también «omitida»).
create function private.touch_activity_from_log() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.touch_client_activity(new.client_id, new.client_updated_at);
  return null;
end;
$$;
revoke all on function private.touch_activity_from_log() from public, anon, authenticated;

create trigger meal_completions_touch_activity
after insert or update on public.meal_completions
for each row execute function private.touch_activity_from_log();

alter table public.meal_completions enable row level security;

grant select, delete on public.meal_completions to authenticated;
grant insert (id, client_id, plan_id, meal_id, local_date, status, client_updated_at) on public.meal_completions to authenticated;
-- Con las columnas de la clave por el upsert de PostgREST; el trigger rechaza que cambien de verdad.
grant update (id, client_id, plan_id, meal_id, local_date, status, client_updated_at) on public.meal_completions to authenticated;

create policy meal_completions_select on public.meal_completions
  for select to authenticated
  using (client_id = (select auth.uid()) or client_id in (select private.my_client_ids()));

create policy meal_completions_insert_own on public.meal_completions
  for insert to authenticated
  with check (client_id = (select auth.uid()) and plan_id in (select private.my_active_plan_ids()));

create policy meal_completions_update_own on public.meal_completions
  for update to authenticated
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid()) and plan_id in (select private.my_active_plan_ids()));

create policy meal_completions_delete_own on public.meal_completions
  for delete to authenticated
  using (client_id = (select auth.uid()));

-- 4. workout_logs -----------------------------------------------------------------------------------------------
create table public.workout_logs (
  id uuid primary key,
  client_id uuid not null,
  client_role public.user_role not null default 'client' check (client_role = 'client'),
  -- Plan (rutina) y día del plan del cliente: sin clave foránea, ver la cabecera.
  plan_id uuid not null,
  plan_day_id uuid not null,
  local_date date not null,
  started_at timestamptz,
  finished_at timestamptz,
  status public.workout_status not null default 'in_progress',
  notes text,
  client_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint workout_logs_client_fkey foreign key (client_id, client_role)
    references public.profiles (id, role) on delete cascade,
  -- Destino de la clave foránea compuesta de las series: una serie es del mismo cliente que su entreno.
  constraint workout_logs_id_client_key unique (id, client_id),
  constraint workout_logs_date_range check (local_date between date '2000-01-01' and date '2100-12-31'),
  -- Sin `-infinity` ni años absurdos (el tope por arriba lo pone el trigger; el fin no puede ir antes del inicio).
  constraint workout_logs_started_at_range check (started_at is null or started_at >= timestamptz '2000-01-01 00:00+00'),
  constraint workout_logs_notes_length check (notes is null or char_length(notes) <= 500),
  -- En curso: empezado y sin terminar. Completado: empezado y terminado. Omitido: ni lo uno ni lo otro.
  constraint workout_logs_status_times check (
    (status = 'in_progress' and started_at is not null and finished_at is null)
    or (status = 'completed' and started_at is not null and finished_at is not null)
    or (status = 'skipped' and started_at is null and finished_at is null)
  ),
  constraint workout_logs_duration check (
    finished_at is null or (finished_at >= started_at and finished_at - started_at <= interval '24 hours')
  )
);
comment on table public.workout_logs is 'Entrenos del cliente: una sesión de un día de su rutina (en curso, completada u omitida).';

create index workout_logs_client_date_idx on public.workout_logs (client_id, local_date desc);

create function private.prepare_workout_log() returns trigger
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
  new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  return new;
end;
$$;
revoke all on function private.prepare_workout_log() from public, anon, authenticated;

create trigger workout_logs_prepare
before insert or update on public.workout_logs
for each row execute function private.prepare_workout_log();

create trigger workout_logs_touch_activity
after insert or update on public.workout_logs
for each row execute function private.touch_activity_from_log();

alter table public.workout_logs enable row level security;

grant select, delete on public.workout_logs to authenticated;
grant insert (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status, notes, client_updated_at)
  on public.workout_logs to authenticated;
grant update (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status, notes, client_updated_at)
  on public.workout_logs to authenticated;

create policy workout_logs_select on public.workout_logs
  for select to authenticated
  using (client_id = (select auth.uid()) or client_id in (select private.my_client_ids()));

create policy workout_logs_insert_own on public.workout_logs
  for insert to authenticated
  with check (client_id = (select auth.uid()) and plan_id in (select private.my_active_plan_ids()));

create policy workout_logs_update_own on public.workout_logs
  for update to authenticated
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid()) and plan_id in (select private.my_active_plan_ids()));

create policy workout_logs_delete_own on public.workout_logs
  for delete to authenticated
  using (client_id = (select auth.uid()));

-- 5. workout_set_logs -------------------------------------------------------------------------------------------
create table public.workout_set_logs (
  id uuid primary key,
  workout_log_id uuid not null,
  client_id uuid not null,
  -- Lo copia el trigger de abajo del entreno (no lo manda el cliente de la API): la RLS decide con él.
  plan_id uuid not null,
  -- Ejercicio del plan del entreno (sin clave foránea, ver la cabecera). Su nombre se copia, como en el plan.
  routine_exercise_id uuid not null,
  exercise_name text not null,
  set_index integer not null,
  reps integer not null,
  -- Nulo = sin carga (peso corporal).
  weight_kg numeric(6, 2),
  rpe numeric(3, 1),
  client_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- Una serie es del mismo cliente que su entreno; se borra con él.
  constraint workout_set_logs_log_fkey foreign key (workout_log_id, client_id)
    references public.workout_logs (id, client_id) on delete cascade,
  -- La clave natural: una serie por entreno, ejercicio y número de serie.
  constraint workout_set_logs_natural_key unique (workout_log_id, routine_exercise_id, set_index),
  constraint workout_set_logs_set_index_range check (set_index between 1 and 50),
  constraint workout_set_logs_reps_range check (reps between 0 and 500),
  constraint workout_set_logs_weight_range check (weight_kg is null or weight_kg between 0 and 1000),
  constraint workout_set_logs_rpe_range check (rpe is null or rpe between 1 and 10),
  constraint workout_set_logs_name_valid check (char_length(exercise_name) between 1 and 200 and private.is_visible_text(exercise_name))
);
comment on table public.workout_set_logs is 'Series de un entreno: repeticiones, carga y RPE reales por ejercicio del plan.';

create index workout_set_logs_client_idx on public.workout_set_logs (client_id);

-- Plan y nombre salen del entreno y del plan (la API no los manda); el ejercicio tiene que ser del día del entreno (los
-- ejercicios no cambian de día: `plan_day_id` no se puede editar). Un entreno ajeno o inexistente y un ejercicio ajeno,
-- inexistente o de otro día dan cada uno el mismo error.
create function private.prepare_workout_set_log() returns trigger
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
  new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  return new;
end;
$$;
revoke all on function private.prepare_workout_set_log() from public, anon, authenticated;

create trigger workout_set_logs_prepare
before insert or update on public.workout_set_logs
for each row execute function private.prepare_workout_set_log();

create trigger workout_set_logs_touch_activity
after insert or update on public.workout_set_logs
for each row execute function private.touch_activity_from_log();

alter table public.workout_set_logs enable row level security;

grant select, delete on public.workout_set_logs to authenticated;
grant insert (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, rpe, client_updated_at)
  on public.workout_set_logs to authenticated;
grant update (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, rpe, client_updated_at)
  on public.workout_set_logs to authenticated;

create policy workout_set_logs_select on public.workout_set_logs
  for select to authenticated
  using (client_id = (select auth.uid()) or client_id in (select private.my_client_ids()));

create policy workout_set_logs_insert_own on public.workout_set_logs
  for insert to authenticated
  with check (client_id = (select auth.uid()) and plan_id in (select private.my_active_plan_ids()));

create policy workout_set_logs_update_own on public.workout_set_logs
  for update to authenticated
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid()) and plan_id in (select private.my_active_plan_ids()));

create policy workout_set_logs_delete_own on public.workout_set_logs
  for delete to authenticated
  using (client_id = (select auth.uid()));

-- 6. body_measurements ------------------------------------------------------------------------------------------
create table public.body_measurements (
  id uuid primary key,
  client_id uuid not null,
  client_role public.user_role not null default 'client' check (client_role = 'client'),
  local_date date not null,
  type public.measure_type not null,
  -- kg, cm o % según el tipo (unidades SI, plan §4.1).
  value numeric(6, 2) not null,
  note text,
  client_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint body_measurements_client_fkey foreign key (client_id, client_role)
    references public.profiles (id, role) on delete cascade,
  -- La clave natural: un valor por tipo y día.
  constraint body_measurements_natural_key unique (client_id, local_date, type),
  constraint body_measurements_date_range check (local_date between date '2000-01-01' and date '2100-12-31'),
  constraint body_measurements_note_length check (note is null or char_length(note) <= 200),
  -- Rango por tipo; un tipo nuevo del enum se rechaza hasta que se añada aquí.
  constraint body_measurements_value_range check (
    case type
      when 'weight' then value between 20 and 500
      when 'waist' then value between 20 and 300
      when 'hip' then value between 20 and 300
      when 'chest' then value between 20 and 300
      when 'arm' then value between 5 and 100
      when 'thigh' then value between 10 and 150
      when 'body_fat_pct' then value between 1 and 75
      else false
    end
  )
);
comment on table public.body_measurements is 'Peso y medidas corporales del cliente (un valor por tipo y día).';

create index body_measurements_client_type_date_idx on public.body_measurements (client_id, type, local_date desc);

create function private.prepare_body_measurement() returns trigger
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
  new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  return new;
end;
$$;
revoke all on function private.prepare_body_measurement() from public, anon, authenticated;

create trigger body_measurements_prepare
before insert or update on public.body_measurements
for each row execute function private.prepare_body_measurement();

-- Además de la actividad, un peso fija el día del último peso.
create function private.touch_activity_from_measurement() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.touch_client_activity(
    new.client_id, new.client_updated_at, case when new.type = 'weight' then new.local_date end
  );
  return null;
end;
$$;
revoke all on function private.touch_activity_from_measurement() from public, anon, authenticated;

create trigger body_measurements_touch_activity
after insert or update on public.body_measurements
for each row execute function private.touch_activity_from_measurement();

alter table public.body_measurements enable row level security;

grant select, delete on public.body_measurements to authenticated;
grant insert (id, client_id, local_date, type, value, note, client_updated_at) on public.body_measurements to authenticated;
grant update (id, client_id, local_date, type, value, note, client_updated_at) on public.body_measurements to authenticated;

create policy body_measurements_select on public.body_measurements
  for select to authenticated
  using (client_id = (select auth.uid()) or client_id in (select private.my_client_ids()));

create policy body_measurements_insert_own on public.body_measurements
  for insert to authenticated
  with check (client_id = (select auth.uid()));

create policy body_measurements_update_own on public.body_measurements
  for update to authenticated
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid()));

create policy body_measurements_delete_own on public.body_measurements
  for delete to authenticated
  using (client_id = (select auth.uid()));

-- 7. progress_photos --------------------------------------------------------------------------------------------
-- Solo metadatos: el archivo vive en el bucket privado `progress-photos` (T1.13). Se crean y se borran, no se editan (una
-- foto repetida es una fila nueva). El profesional no lee ni los metadatos hasta que exista el consentimiento (T1.10).
create table public.progress_photos (
  id uuid primary key,
  client_id uuid not null,
  client_role public.user_role not null default 'client' check (client_role = 'client'),
  local_date date not null,
  pose public.photo_pose not null,
  storage_path text not null,
  width integer not null,
  height integer not null,
  size_bytes integer not null,
  created_at timestamptz not null default now(),
  constraint progress_photos_client_fkey foreign key (client_id, client_role)
    references public.profiles (id, role) on delete cascade,
  constraint progress_photos_storage_path_key unique (storage_path),
  -- La ruta del objeto es siempre `{client_id}/{photo_id}.jpg` (plan §4.5): una fila no puede apuntar al archivo de otro
  -- cliente, que luego se serviría por URL firmada.
  constraint progress_photos_storage_path_format check (storage_path = client_id::text || '/' || id::text || '.jpg'),
  constraint progress_photos_date_range check (local_date between date '2000-01-01' and date '2100-12-31'),
  constraint progress_photos_size_range check (
    width between 1 and 10000 and height between 1 and 10000 and size_bytes between 1 and 3145728
  )
);
comment on table public.progress_photos is 'Metadatos de las fotos de progreso del cliente. El archivo está en el bucket privado progress-photos.';

create index progress_photos_client_date_idx on public.progress_photos (client_id, local_date desc);

create function private.prepare_progress_photo() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_log_date(new.local_date);
  return new;
end;
$$;
revoke all on function private.prepare_progress_photo() from public, anon, authenticated;

create trigger progress_photos_prepare
before insert on public.progress_photos
for each row execute function private.prepare_progress_photo();

create function private.touch_activity_from_photo() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.touch_client_activity(new.client_id, new.created_at);
  return null;
end;
$$;
revoke all on function private.touch_activity_from_photo() from public, anon, authenticated;

create trigger progress_photos_touch_activity
after insert on public.progress_photos
for each row execute function private.touch_activity_from_photo();

alter table public.progress_photos enable row level security;

grant select, delete on public.progress_photos to authenticated;
grant insert (id, client_id, local_date, pose, storage_path, width, height, size_bytes) on public.progress_photos to authenticated;

create policy progress_photos_select_own on public.progress_photos
  for select to authenticated
  using (client_id = (select auth.uid()));

create policy progress_photos_insert_own on public.progress_photos
  for insert to authenticated
  with check (client_id = (select auth.uid()));

create policy progress_photos_delete_own on public.progress_photos
  for delete to authenticated
  using (client_id = (select auth.uid()));
