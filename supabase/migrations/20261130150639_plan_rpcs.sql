-- T1.12 · Migración 006: RPC de planes (assign_template, duplicate_plan, publish_plan).
--
-- La API no escribe el estado, la versión ni la fecha de publicación de un plan (migración 005): lo hacen estas RPC.
-- Cada una tiene dos capas, según la ADR 0012:
--   * `public.<nombre>`: la que llama la app. SECURITY INVOKER, una sola sentencia, EXECUTE solo para `authenticated`.
--   * `private.<nombre>`: la lógica, SECURITY DEFINER con `search_path` vacío, en un esquema que la API no expone. Comprueba
--     ella misma el rol, la propiedad y el vínculo (la RLS no se aplica dentro) y bloquea las filas que lee.
--
-- Errores estables (el mensaje es el código; el cliente los traduce con i18n): `forbidden` (42501: no es profesional, o el plan
-- no existe o no es suyo: no se distingue), `not_linked` (42501: el cliente no tiene vínculo activo con quien llama),
-- `invalid_plan_state` (P0001: una plantilla o un plan archivado no se publica), `plan_empty` (P0001: sin ítems ni ejercicios)
-- y `conflict` (23505: otra publicación del mismo cliente y tipo se cruzó, o el plan activo es de un profesional que sigue
-- vinculado). Las violaciones de CHECK de los datos (un nombre vacío, una fecha fuera de rango) salen tal cual, y su DETAIL lleva
-- la fila: la capa que las convierta en AppError debe descartar `details` y `hint`.
--
-- Copia fiel: días, comidas, ítems y ejercicios de rutina se copian con ids nuevos, así que editar el original no cambia la copia
-- ni al revés. La copia conserva los nombres y los macros del original aunque el catálogo haya cambiado (un plan es una
-- fotografía; los macros se recalculan cuando el profesional cambia el alimento o la cantidad de un ítem). Para eso el trigger de
-- macros de la 005 salta el recálculo al insertar mientras `app.copying_plan` vale 'on' (solo lo activa `copy_plan_tree`, y solo
-- tiene efecto si el insert trae la copia: la API no puede escribir esas columnas, así que no sirve para falsear macros).
-- Se valida igualmente que el alimento y el ejercicio sean del catálogo global o del dueño del plan. Un ítem sin alimento
-- (se borró del catálogo) conserva su copia; la ración solo se copia si sigue siendo una ración de ese alimento. Lo leído para
-- copiar puede cambiar entre una sentencia y otra si el mismo profesional edita a la vez el original: no se bloquean las hijas.
--
-- Orden de bloqueos: vínculo (`for share`) y después plan. `end_link` (T1.11) debe bloquear el vínculo `for update` antes de
-- archivar los planes del par, para que ni una publicación ni una asignación se cuelen mientras se termina el vínculo.
--
-- Fuera de esta migración, a propósito:
--   * Encolar la notificación `plan_published` al publicar: la tabla de notificaciones llega más tarde (T1.9 y T4.17).
--   * Archivar los planes activos del par al terminar un vínculo: es de `end_link` (T1.11). `publish_plan` ya archiva el plan
--     activo del cliente de otro profesional (el índice único de la 005 vale para todos sus profesionales) siempre que ese
--     profesional ya no esté vinculado: con el 1:1 siempre ocurre; si algún día pasa a N:M, el plan activo de un profesional que
--     sigue vinculado no se archiva y la publicación da `conflict`.
--   * Un tope de borradores o de llamadas por profesional (T10.5): cada llamada copia un árbol entero.

-- 1. Triggers de copia de la 005: no recalculan al copiar un plan -------------------------------------------------
-- Sustituyen a las de la migración 005: lo único que cambia es `v_copying` y su uso.
create or replace function private.snapshot_diet_item() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_food public.foods%rowtype;
  v_copying boolean := tg_op = 'INSERT' and coalesce(current_setting('app.copying_plan', true), '') = 'on';
begin
  if new.food_id is null then
    if tg_op = 'UPDATE' and new.quantity_g is distinct from old.quantity_g then
      raise exception 'cannot change the quantity of an item without a food' using errcode = '23514';
    end if;
    if new.portion_id is not null and (tg_op = 'INSERT' or new.portion_id is distinct from old.portion_id) then
      raise exception 'cannot set a portion on an item without a food' using errcode = '23514';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE'
    and new.food_id = old.food_id
    and new.quantity_g = old.quantity_g
    and new.portion_id is not distinct from old.portion_id then
    return new;
  end if;

  select * into v_food from public.foods f where f.id = new.food_id;
  -- Del catálogo global o del profesional dueño del plan, lo vea o no quien escribe: así una RPC con privilegios (que lee sin
  -- RLS) tampoco puede copiar macros de un alimento privado de otro profesional.
  if not found
    or (v_food.owner_id is not null
      and v_food.owner_id is distinct from (select p.professional_id from public.plans p where p.id = new.plan_id)) then
    raise exception 'food not available' using errcode = '42501';
  end if;
  if new.portion_id is not null and not exists (
    select 1 from public.food_portions fp where fp.id = new.portion_id and fp.food_id = new.food_id
  ) then
    raise exception 'portion does not belong to the food' using errcode = '23514';
  end if;

  if not v_copying
    and (tg_op = 'INSERT' or new.food_id is distinct from old.food_id or new.quantity_g is distinct from old.quantity_g) then
    new.food_name := v_food.name;
    new.kcal := round(v_food.kcal_100g * new.quantity_g / 100, 2);
    new.protein_g := round(v_food.protein_100g * new.quantity_g / 100, 2);
    new.carbs_g := round(v_food.carbs_100g * new.quantity_g / 100, 2);
    new.fat_g := round(v_food.fat_100g * new.quantity_g / 100, 2);
    new.fiber_g := round(v_food.fiber_100g * new.quantity_g / 100, 2);
  end if;
  return new;
end;
$$;

create or replace function private.snapshot_routine_exercise() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_exercise public.exercises%rowtype;
  v_copying boolean := tg_op = 'INSERT' and coalesce(current_setting('app.copying_plan', true), '') = 'on';
begin
  if new.exercise_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.exercise_id = old.exercise_id then
    return new;
  end if;
  select * into v_exercise from public.exercises e where e.id = new.exercise_id;
  -- Del catálogo global o del profesional dueño del plan (ver snapshot_diet_item).
  if not found
    or (v_exercise.owner_id is not null
      and v_exercise.owner_id is distinct from (select p.professional_id from public.plans p where p.id = new.plan_id)) then
    raise exception 'exercise not available' using errcode = '42501';
  end if;
  if not v_copying then
    new.exercise_name := v_exercise.name;
  end if;
  return new;
end;
$$;

-- 2. Copia del árbol de un plan --------------------------------------------------------------------------------
-- Auxiliar de las dos RPC que copian; no se llama desde la API (nadie tiene EXECUTE, solo el dueño al ejecutar las RPC).
create function private.copy_plan_tree(p_source uuid, p_target uuid) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_day record;
  v_meal record;
  v_new_day uuid;
  v_new_meal uuid;
begin
  perform set_config('app.copying_plan', 'on', true);

  for v_day in
    select d.id, d.position, d.name, d.weekdays from public.plan_days d where d.plan_id = p_source order by d.position
  loop
    insert into public.plan_days (plan_id, position, name, weekdays)
    values (p_target, v_day.position, v_day.name, v_day.weekdays)
    returning id into v_new_day;

    for v_meal in
      select m.id, m.position, m.meal_type, m.label, m.time_hint, m.notes
      from public.diet_meals m where m.plan_day_id = v_day.id order by m.position, m.created_at
    loop
      insert into public.diet_meals (plan_day_id, position, meal_type, label, time_hint, notes)
      values (v_new_day, v_meal.position, v_meal.meal_type, v_meal.label, v_meal.time_hint, v_meal.notes)
      returning id into v_new_meal;

      insert into public.diet_meal_items (
        meal_id, position, food_id, quantity_g, portion_id, notes, food_name, kcal, protein_g, carbs_g, fat_g, fiber_g
      )
      select
        v_new_meal, i.position, i.food_id, i.quantity_g,
        case
          when i.food_id is not null
            and exists (select 1 from public.food_portions fp where fp.id = i.portion_id and fp.food_id = i.food_id)
          then i.portion_id
        end,
        i.notes, i.food_name, i.kcal, i.protein_g, i.carbs_g, i.fat_g, i.fiber_g
      from public.diet_meal_items i
      where i.meal_id = v_meal.id
      order by i.position, i.created_at;
    end loop;

    insert into public.routine_exercises (
      plan_day_id, position, exercise_id, exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe, notes
    )
    select
      v_new_day, r.position, r.exercise_id, r.exercise_name, r.sets, r.reps_min, r.reps_max, r.rest_seconds, r.target_rpe, r.notes
    from public.routine_exercises r
    where r.plan_day_id = v_day.id
    order by r.position, r.created_at;
  end loop;

  perform set_config('app.copying_plan', 'off', true);
end;
$$;
revoke all on function private.copy_plan_tree(uuid, uuid) from public, anon, authenticated;

-- 3. assign_template ------------------------------------------------------------------------------------------------
-- Copia una plantilla propia como borrador para un cliente con vínculo activo. Devuelve el id del plan nuevo.
create function private.assign_template(p_template_id uuid, p_client_id uuid, p_starts_on date) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_template public.plans%rowtype;
  v_plan uuid;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Primero el vínculo y después el plan (ver "Orden de bloqueos" arriba).
  if p_client_id is not null then
    perform 1 from public.client_links l
    where l.professional_id = v_uid and l.client_id = p_client_id and l.status = 'active'
    for share;
  end if;
  select * into v_template
  from public.plans p
  where p.id = p_template_id and p.professional_id = v_uid and p.client_id is null
  for share;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_client_id is null or not (select private.is_pro_of(p_client_id)) then
    raise exception 'not_linked' using errcode = '42501';
  end if;

  insert into public.plans (
    professional_id, client_id, kind, name, description, status, starts_on, source_template_id,
    kcal_target, protein_target_g, carbs_target_g, fat_target_g
  )
  values (
    v_uid, p_client_id, v_template.kind, v_template.name, v_template.description, 'draft', p_starts_on, v_template.id,
    v_template.kcal_target, v_template.protein_target_g, v_template.carbs_target_g, v_template.fat_target_g
  )
  returning id into v_plan;

  perform private.copy_plan_tree(v_template.id, v_plan);
  return v_plan;
end;
$$;
revoke all on function private.assign_template(uuid, uuid, date) from public, anon;
grant execute on function private.assign_template(uuid, uuid, date) to authenticated;

create function public.assign_template(p_template_id uuid, p_client_id uuid, p_starts_on date default null) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.assign_template(p_template_id, p_client_id, p_starts_on);
$$;
revoke all on function public.assign_template(uuid, uuid, date) from public, anon;
grant execute on function public.assign_template(uuid, uuid, date) to authenticated;
comment on function public.assign_template(uuid, uuid, date) is
  'Copia una plantilla propia como borrador para un cliente con vínculo activo. Errores: forbidden, not_linked.';

-- 4. duplicate_plan -------------------------------------------------------------------------------------------------
-- Duplica una plantilla o un plan de un cliente con vínculo activo (también uno archivado) como borrador del mismo dueño y
-- cliente, sin fechas. El nombre es el del original salvo que se pase otro (la app lo manda ya traducido: "Copia de …").
create function private.duplicate_plan(p_plan_id uuid, p_name text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_client uuid;
  v_source public.plans%rowtype;
  v_plan uuid;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select p.client_id into v_client from public.plans p where p.id = p_plan_id and p.professional_id = v_uid;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_client is not null then
    perform 1 from public.client_links l
    where l.professional_id = v_uid and l.client_id = v_client and l.status = 'active'
    for share;
  end if;
  select * into v_source
  from public.plans p
  where p.id = p_plan_id and p.professional_id = v_uid
  for share;
  if not found or (v_source.client_id is not null and not (select private.is_pro_of(v_source.client_id))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.plans (
    professional_id, client_id, kind, name, description, status, source_template_id,
    kcal_target, protein_target_g, carbs_target_g, fat_target_g
  )
  values (
    v_uid, v_source.client_id, v_source.kind, coalesce(p_name, v_source.name), v_source.description, 'draft',
    v_source.source_template_id,
    v_source.kcal_target, v_source.protein_target_g, v_source.carbs_target_g, v_source.fat_target_g
  )
  returning id into v_plan;

  perform private.copy_plan_tree(v_source.id, v_plan);
  return v_plan;
end;
$$;
revoke all on function private.duplicate_plan(uuid, text) from public, anon;
grant execute on function private.duplicate_plan(uuid, text) to authenticated;

create function public.duplicate_plan(p_plan_id uuid, p_name text default null) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.duplicate_plan(p_plan_id, p_name);
$$;
revoke all on function public.duplicate_plan(uuid, text) from public, anon;
grant execute on function public.duplicate_plan(uuid, text) to authenticated;
comment on function public.duplicate_plan(uuid, text) is
  'Duplica una plantilla o un plan de un cliente con vínculo activo como borrador. Error: forbidden.';

-- 5. publish_plan ---------------------------------------------------------------------------------------------------
-- Publica el plan de un cliente con vínculo activo. Un borrador pasa a activo (versión 1: la primera publicación) y archiva el
-- plan activo anterior del mismo cliente y tipo, sea de quien sea; un plan ya activo vuelve a publicarse con la versión
-- siguiente (el cliente se resincroniza por `version`) y su fecha de publicación no cambia. Devuelve el plan.
create function private.publish_plan(p_plan_id uuid) returns public.plans
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_client uuid;
  v_plan public.plans%rowtype;
  v_has_content boolean;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select p.client_id into v_client from public.plans p where p.id = p_plan_id and p.professional_id = v_uid;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Primero el vínculo y después el plan (ver "Orden de bloqueos" arriba). `no key update` basta: no cambia la clave del plan y
  -- así no bloquea las altas de días y comidas, que toman un bloqueo de clave sobre él.
  if v_client is not null then
    perform 1 from public.client_links l
    where l.professional_id = v_uid and l.client_id = v_client and l.status = 'active'
    for share;
  end if;
  select * into v_plan
  from public.plans p
  where p.id = p_plan_id and p.professional_id = v_uid
  for no key update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_plan.client_id is null or v_plan.status = 'archived' then
    raise exception 'invalid_plan_state' using errcode = 'P0001';
  end if;
  if not (select private.is_pro_of(v_plan.client_id)) then
    raise exception 'not_linked' using errcode = '42501';
  end if;

  if v_plan.kind = 'diet' then
    select exists (select 1 from public.diet_meal_items i where i.plan_id = v_plan.id) into v_has_content;
  else
    select exists (select 1 from public.routine_exercises r where r.plan_id = v_plan.id) into v_has_content;
  end if;
  if not v_has_content then
    raise exception 'plan_empty' using errcode = 'P0001';
  end if;

  begin
    -- El anterior se archiva antes de activar este: el índice único admite un solo activo por cliente y tipo. El de otro
    -- profesional solo se archiva si ese profesional ya no está vinculado (con el 1:1 siempre es así): si no, el índice
    -- único hace saltar `conflict` en vez de archivar en silencio el plan de quien sigue siendo su profesional.
    update public.plans p
    set status = 'archived'
    where p.client_id = v_plan.client_id and p.kind = v_plan.kind and p.status = 'active' and p.id <> v_plan.id
      and (
        p.professional_id = v_uid
        or not exists (
          select 1 from public.client_links l
          where l.client_id = p.client_id and l.professional_id = p.professional_id and l.status = 'active'
        )
      );

    if v_plan.status = 'draft' then
      update public.plans p set status = 'active', published_at = now() where p.id = v_plan.id returning * into v_plan;
    else
      update public.plans p set version = p.version + 1 where p.id = v_plan.id returning * into v_plan;
    end if;
  exception
    when unique_violation then
      raise exception 'conflict' using errcode = '23505';
  end;

  return v_plan;
end;
$$;
revoke all on function private.publish_plan(uuid) from public, anon;
grant execute on function private.publish_plan(uuid) to authenticated;

create function public.publish_plan(p_plan_id uuid) returns public.plans
language sql
security invoker
set search_path = ''
as $$
  select * from private.publish_plan(p_plan_id);
$$;
revoke all on function public.publish_plan(uuid) from public, anon;
grant execute on function public.publish_plan(uuid) to authenticated;
comment on function public.publish_plan(uuid) is
  'Publica el plan de un cliente: archiva el activo anterior del mismo tipo y sube la versión si ya estaba activo. Errores: forbidden, not_linked, invalid_plan_state, plan_empty, conflict.';
