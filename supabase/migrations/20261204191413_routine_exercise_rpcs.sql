-- T4.13 · Migración 018: RPC de los ejercicios de una rutina (reordenar y duplicar).
--
-- Mismo diseño y mismas razones que la 017 para las comidas (ADR 0038, ADR 0040):
--   * Reordenar es UNA operación atómica con la lista completa de ids (sin estados intermedios a medias si se corta la conexión, y
--     sin que dos cambios sueltos de PostgREST se pisen). `routine_exercises` no tiene restricción única sobre la posición, pero se
--     deja siempre en 0…n-1, sin huecos.
--   * Duplicar desplaza una posición lo que viene detrás y pone la copia JUSTO DESPUÉS del original, en una sola transacción.
--
-- Patrón de las RPC de planes (ADR 0012): `public.<nombre>` (SECURITY INVOKER, una sentencia, EXECUTE solo para `authenticated`) y
-- `private.<nombre>` (SECURITY DEFINER con `search_path` vacío, que comprueba ella misma el rol, la propiedad y el vínculo con
-- `private.lock_editable_plan` de la 017 y bloquea las filas que toca: primero el plan y después el día).
--
-- Errores estables (el mensaje es el código; el cliente los traduce con i18n), los mismos que en la 017:
--   `forbidden`     (42501) no es profesional, o el plan, el día o el ejercicio no existen o no son suyos (no se distingue);
--   `not_linked`    (42501) el cliente del plan ya no tiene vínculo activo con quien llama;
--   `plan_archived` (P0001) un plan archivado es histórico y no se toca;
--   `conflict`      (P0001) la lista de ids no es EXACTAMENTE la de los ejercicios que hay ahora (se añadió, quitó o duplicó
--                   alguno desde otro dispositivo, o la lista trae un id repetido o ajeno): no se reordena nada y la app vuelve a leer;
--   `not_found`     (P0002) el ejercicio que se iba a duplicar se quitó mientras esperaba el bloqueo.
--
-- La copia tiene las mismas series, repeticiones, descanso, RPE y nota que el original. El nombre lo vuelve a copiar el trigger
-- `snapshot_routine_exercise` del catálogo (no se puede saltar desde aquí): si el ejercicio se renombró en la Biblioteca desde que
-- se añadió, la copia lleva el nombre de ahora; uno que ya no está en el catálogo (`exercise_id` nulo) conserva el suyo.
--
-- Fuera de esta migración, a propósito:
--   * Mover un ejercicio de un día a otro: no hace falta (se quita y se añade, o se duplica el día).
--   * Subir la versión de un plan activo al editarlo: llega con la publicación (T4.17).

-- 1. Reordenar -----------------------------------------------------------------------------------------------------
create function private.reorder_routine_exercises(p_day_id uuid, p_exercise_ids uuid[]) returns void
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
  -- El día, para que nadie le añada un ejercicio mientras se reordena (su clave foránea toma `for key share`).
  perform 1 from public.plan_days d where d.id = p_day_id for update;

  if p_exercise_ids is null
    or cardinality(p_exercise_ids) <> (select count(*) from public.routine_exercises r where r.plan_day_id = p_day_id)
    or exists (select 1 from unnest(p_exercise_ids) as x(id) group by x.id having count(*) > 1)
    or exists (
      select 1 from unnest(p_exercise_ids) as x(id)
      where not exists (select 1 from public.routine_exercises r where r.id = x.id and r.plan_day_id = p_day_id)
    ) then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  update public.routine_exercises r
  set position = o.n - 1
  from unnest(p_exercise_ids) with ordinality as o(id, n)
  where r.id = o.id;
end;
$$;
revoke all on function private.reorder_routine_exercises(uuid, uuid[]) from public, anon;
grant execute on function private.reorder_routine_exercises(uuid, uuid[]) to authenticated;

create function public.reorder_routine_exercises(p_day_id uuid, p_exercise_ids uuid[]) returns void
language sql
security invoker
set search_path = ''
as $$
  select private.reorder_routine_exercises(p_day_id, p_exercise_ids);
$$;
revoke all on function public.reorder_routine_exercises(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_routine_exercises(uuid, uuid[]) to authenticated;
comment on function public.reorder_routine_exercises(uuid, uuid[]) is
  'Pone los ejercicios de un día de un plan editable en el orden de la lista (todos, sin repetir). Errores: forbidden, not_linked, plan_archived, conflict.';

-- 2. Duplicar -----------------------------------------------------------------------------------------------------
create function private.duplicate_routine_exercise(p_exercise_id uuid) returns uuid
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
  select r.plan_day_id, r.plan_id into v_day, v_plan from public.routine_exercises r where r.id = p_exercise_id;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.lock_editable_plan(v_plan);
  perform 1 from public.plan_days d where d.id = v_day for update;
  -- La posición se lee ya con el día bloqueado: pudo cambiar (o quitarse el ejercicio) mientras se esperaba.
  select r.position into v_position from public.routine_exercises r where r.id = p_exercise_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  update public.routine_exercises r set position = r.position + 1 where r.plan_day_id = v_day and r.position > v_position;

  insert into public.routine_exercises (
    plan_day_id, position, exercise_id, exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe, notes
  )
  select
    r.plan_day_id, v_position + 1, r.exercise_id, r.exercise_name, r.sets, r.reps_min, r.reps_max, r.rest_seconds, r.target_rpe, r.notes
  from public.routine_exercises r
  where r.id = p_exercise_id
  returning id into v_new;

  return v_new;
end;
$$;
revoke all on function private.duplicate_routine_exercise(uuid) from public, anon;
grant execute on function private.duplicate_routine_exercise(uuid) to authenticated;

create function public.duplicate_routine_exercise(p_exercise_id uuid) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.duplicate_routine_exercise(p_exercise_id);
$$;
revoke all on function public.duplicate_routine_exercise(uuid) from public, anon;
grant execute on function public.duplicate_routine_exercise(uuid) to authenticated;
comment on function public.duplicate_routine_exercise(uuid) is
  'Duplica un ejercicio de una rutina justo después del original (mismos detalles) y devuelve el id de la copia. Errores: forbidden, not_linked, plan_archived, not_found.';
