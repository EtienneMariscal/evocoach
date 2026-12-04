-- T4.11 · Migración 017: RPC de la estructura de un plan (reordenar y duplicar días y comidas).
--
-- Por qué RPC y no escrituras sueltas desde la app:
--   * Reordenar días: `plan_days` tiene `unique (plan_id, position)` DEFERRABLE INITIALLY DEFERRED, pero cada `update` suelto de
--     PostgREST es su propia transacción: intercambiar dos días choca a mitad. Dentro de una función todos los cambios son una
--     sola transacción y la restricción se comprueba al final. Las comidas no tienen restricción única, pero se reordenan igual
--     (una sola operación, sin estados intermedios a medias si falla la conexión).
--   * Duplicar: es una copia profunda (día → comidas → ítems) que tiene que ser atómica, y los ítems conservan el nombre y los
--     macros del original: columnas que la API no puede escribir (solo el trigger de la 006, con `app.copying_plan`).
--
-- Mismo patrón que las RPC de planes de la 006 (ADR 0012): `public.<nombre>` (SECURITY INVOKER, una sentencia, EXECUTE solo para
-- `authenticated`) y `private.<nombre>` (SECURITY DEFINER con `search_path` vacío, que comprueba ella misma el rol, la propiedad y
-- el vínculo porque la RLS no se aplica dentro, y bloquea las filas que toca).
--
-- Errores estables (el mensaje es el código; el cliente los traduce con i18n):
--   `forbidden`     (42501) no es profesional, o el plan, el día o la comida no existen o no son suyos (no se distingue);
--   `not_linked`    (42501) el cliente del plan ya no tiene vínculo activo con quien llama;
--   `plan_archived` (P0001) un plan archivado es histórico y no se toca;
--   `conflict`      (P0001) la lista de ids de una reordenación no es EXACTAMENTE la de lo que hay ahora (se añadió, borró o duplicó
--                   algo desde otro dispositivo, o la lista trae un id repetido o ajeno): no se reordena nada y la app vuelve a leer;
--   `not_found`     (P0002) lo que se iba a duplicar se borró mientras esperaba el bloqueo.
--
-- Reordenar recibe la lista COMPLETA de ids en el orden nuevo y deja las posiciones en 0…n-1 (sin huecos). Duplicar pone la copia
-- JUSTO DESPUÉS del original, desplazando una posición lo que venía detrás, con el mismo nombre, los mismos macros y ids nuevos.
--
-- Orden de bloqueos (el de la 006): vínculo (`for share`) y después plan (`for update`), y por último el día (`for update`) cuando se
-- tocan sus comidas. El bloqueo del plan también espera a quien está insertando días (su clave foránea toma `for key share`).
--
-- Fuera de esta migración, a propósito:
--   * Reordenar los alimentos dentro de una comida: no hace falta todavía (se añaden al final y se quitan).
--   * Reordenar y duplicar los ejercicios de una rutina (T4.13). Duplicar un día de rutina ya copia sus ejercicios, para que la
--     función sirva a las dos clases de plan.
--   * Subir la versión de un plan activo al editarlo: llega con la publicación (T4.17).

-- 1. Permiso y bloqueo del plan -----------------------------------------------------------------------------------
-- Auxiliar de las RPC de abajo; no se llama desde la API (nadie tiene EXECUTE: la llaman funciones del mismo dueño).
create function private.lock_editable_plan(p_plan_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_client uuid;
  v_status public.plan_status;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select p.client_id into v_client from public.plans p where p.id = p_plan_id and p.professional_id = v_uid;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Primero el vínculo y después el plan (ver "Orden de bloqueos" arriba).
  if v_client is not null then
    perform 1 from public.client_links l
    where l.professional_id = v_uid and l.client_id = v_client and l.status = 'active'
    for share;
  end if;
  select p.status into v_status from public.plans p where p.id = p_plan_id and p.professional_id = v_uid for update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_status = 'archived' then
    raise exception 'plan_archived' using errcode = 'P0001';
  end if;
  if v_client is not null and not (select private.is_pro_of(v_client)) then
    raise exception 'not_linked' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.lock_editable_plan(uuid) from public, anon, authenticated;

-- 2. Reordenar -----------------------------------------------------------------------------------------------------
create function private.reorder_plan_days(p_plan_id uuid, p_day_ids uuid[]) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.lock_editable_plan(p_plan_id);

  -- La lista tiene que ser exactamente los días del plan: cuenta igual, todos del plan y sin repetidos.
  if p_day_ids is null
    or cardinality(p_day_ids) <> (select count(*) from public.plan_days d where d.plan_id = p_plan_id)
    or exists (select 1 from unnest(p_day_ids) as x(id) group by x.id having count(*) > 1)
    or exists (
      select 1 from unnest(p_day_ids) as x(id)
      where not exists (select 1 from public.plan_days d where d.id = x.id and d.plan_id = p_plan_id)
    ) then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  update public.plan_days d
  set position = o.n - 1
  from unnest(p_day_ids) with ordinality as o(id, n)
  where d.id = o.id;
end;
$$;
revoke all on function private.reorder_plan_days(uuid, uuid[]) from public, anon;
grant execute on function private.reorder_plan_days(uuid, uuid[]) to authenticated;

create function public.reorder_plan_days(p_plan_id uuid, p_day_ids uuid[]) returns void
language sql
security invoker
set search_path = ''
as $$
  select private.reorder_plan_days(p_plan_id, p_day_ids);
$$;
revoke all on function public.reorder_plan_days(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_plan_days(uuid, uuid[]) to authenticated;
comment on function public.reorder_plan_days(uuid, uuid[]) is
  'Pone los días de un plan editable en el orden de la lista (todos, sin repetir). Errores: forbidden, not_linked, plan_archived, conflict.';

create function private.reorder_diet_meals(p_day_id uuid, p_meal_ids uuid[]) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan uuid;
begin
  select d.plan_id into v_plan from public.plan_days d where d.id = p_day_id;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.lock_editable_plan(v_plan);
  -- El día, para que nadie le añada una comida mientras se reordena (su clave foránea toma `for key share`).
  perform 1 from public.plan_days d where d.id = p_day_id for update;

  if p_meal_ids is null
    or cardinality(p_meal_ids) <> (select count(*) from public.diet_meals m where m.plan_day_id = p_day_id)
    or exists (select 1 from unnest(p_meal_ids) as x(id) group by x.id having count(*) > 1)
    or exists (
      select 1 from unnest(p_meal_ids) as x(id)
      where not exists (select 1 from public.diet_meals m where m.id = x.id and m.plan_day_id = p_day_id)
    ) then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  update public.diet_meals m
  set position = o.n - 1
  from unnest(p_meal_ids) with ordinality as o(id, n)
  where m.id = o.id;
end;
$$;
revoke all on function private.reorder_diet_meals(uuid, uuid[]) from public, anon;
grant execute on function private.reorder_diet_meals(uuid, uuid[]) to authenticated;

create function public.reorder_diet_meals(p_day_id uuid, p_meal_ids uuid[]) returns void
language sql
security invoker
set search_path = ''
as $$
  select private.reorder_diet_meals(p_day_id, p_meal_ids);
$$;
revoke all on function public.reorder_diet_meals(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_diet_meals(uuid, uuid[]) to authenticated;
comment on function public.reorder_diet_meals(uuid, uuid[]) is
  'Pone las comidas de un día de un plan editable en el orden de la lista (todas, sin repetir). Errores: forbidden, not_linked, plan_archived, conflict.';

-- 3. Duplicar -----------------------------------------------------------------------------------------------------
-- Copia una comida con sus ítems en un día, en la posición dada. Auxiliar de las dos RPC de abajo: quien la llama ya comprobó el
-- permiso, bloqueó el plan y puso `app.copying_plan` en 'on' (así el trigger de macros conserva los del original). Un ítem sin
-- alimento conserva su copia; la ración solo se copia si sigue siendo una ración de ese alimento (como `copy_plan_tree`).
create function private.copy_diet_meal(p_source uuid, p_day uuid, p_position integer) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_new uuid;
begin
  insert into public.diet_meals (plan_day_id, position, meal_type, label, time_hint, notes)
  select p_day, p_position, m.meal_type, m.label, m.time_hint, m.notes
  from public.diet_meals m
  where m.id = p_source
  returning id into v_new;

  insert into public.diet_meal_items (
    meal_id, position, food_id, quantity_g, portion_id, notes, food_name, kcal, protein_g, carbs_g, fat_g, fiber_g
  )
  select
    v_new, i.position, i.food_id, i.quantity_g,
    case
      when i.food_id is not null
        and exists (select 1 from public.food_portions fp where fp.id = i.portion_id and fp.food_id = i.food_id)
      then i.portion_id
    end,
    i.notes, i.food_name, i.kcal, i.protein_g, i.carbs_g, i.fat_g, i.fiber_g
  from public.diet_meal_items i
  where i.meal_id = p_source
  order by i.position, i.created_at;

  return v_new;
end;
$$;
revoke all on function private.copy_diet_meal(uuid, uuid, integer) from public, anon, authenticated;

create function private.duplicate_diet_meal(p_meal_id uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day uuid;
  v_plan uuid;
  v_position integer;
  v_new uuid;
begin
  select m.plan_day_id, m.plan_id into v_day, v_plan from public.diet_meals m where m.id = p_meal_id;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.lock_editable_plan(v_plan);
  perform 1 from public.plan_days d where d.id = v_day for update;
  -- La posición se lee ya con el día bloqueado: pudo cambiar (o borrarse la comida) mientras se esperaba.
  select m.position into v_position from public.diet_meals m where m.id = p_meal_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  update public.diet_meals m set position = m.position + 1 where m.plan_day_id = v_day and m.position > v_position;

  perform set_config('app.copying_plan', 'on', true);
  v_new := private.copy_diet_meal(p_meal_id, v_day, v_position + 1);
  perform set_config('app.copying_plan', 'off', true);
  return v_new;
end;
$$;
revoke all on function private.duplicate_diet_meal(uuid) from public, anon;
grant execute on function private.duplicate_diet_meal(uuid) to authenticated;

create function public.duplicate_diet_meal(p_meal_id uuid) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.duplicate_diet_meal(p_meal_id);
$$;
revoke all on function public.duplicate_diet_meal(uuid) from public, anon;
grant execute on function public.duplicate_diet_meal(uuid) to authenticated;
comment on function public.duplicate_diet_meal(uuid) is
  'Duplica una comida con sus alimentos justo después de la original y devuelve el id de la copia. Errores: forbidden, not_linked, plan_archived, not_found.';

create function private.duplicate_plan_day(p_day_id uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan uuid;
  v_day public.plan_days%rowtype;
  v_new uuid;
  v_meal record;
begin
  select d.plan_id into v_plan from public.plan_days d where d.id = p_day_id;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.lock_editable_plan(v_plan);
  select * into v_day from public.plan_days d where d.id = p_day_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  update public.plan_days d set position = d.position + 1 where d.plan_id = v_plan and d.position > v_day.position;
  insert into public.plan_days (plan_id, position, name, weekdays)
  values (v_plan, v_day.position + 1, v_day.name, v_day.weekdays)
  returning id into v_new;

  perform set_config('app.copying_plan', 'on', true);
  for v_meal in
    select m.id, m.position from public.diet_meals m where m.plan_day_id = p_day_id order by m.position, m.created_at
  loop
    perform private.copy_diet_meal(v_meal.id, v_new, v_meal.position);
  end loop;

  insert into public.routine_exercises (
    plan_day_id, position, exercise_id, exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe, notes
  )
  select
    v_new, r.position, r.exercise_id, r.exercise_name, r.sets, r.reps_min, r.reps_max, r.rest_seconds, r.target_rpe, r.notes
  from public.routine_exercises r
  where r.plan_day_id = p_day_id
  order by r.position, r.created_at;
  perform set_config('app.copying_plan', 'off', true);

  return v_new;
end;
$$;
revoke all on function private.duplicate_plan_day(uuid) from public, anon;
grant execute on function private.duplicate_plan_day(uuid) to authenticated;

create function public.duplicate_plan_day(p_day_id uuid) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.duplicate_plan_day(p_day_id);
$$;
revoke all on function public.duplicate_plan_day(uuid) from public, anon;
grant execute on function public.duplicate_plan_day(uuid) to authenticated;
comment on function public.duplicate_plan_day(uuid) is
  'Duplica un día con sus comidas, alimentos y ejercicios justo después del original y devuelve el id de la copia. Errores: forbidden, not_linked, plan_archived, not_found.';
