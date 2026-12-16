-- T7.6 · Migración 024: RPC de las preguntas de un cuestionario de check-in (editar una pregunta y reordenarlas).
--
-- Las preguntas son SOLO-AÑADIR (migración 009, trigger `protect_checkin_question`): el contenido de una no cambia nunca, porque las
-- respuestas ya dadas son de ESA pregunta. Editar es, por tanto, archivar la anterior y crear otra, y las dos cosas tienen que
-- pasar juntas: si se cortara entre una y otra, el cuestionario se quedaría sin la pregunta (archivada y sin sustituta) o con las
-- dos. Dos peticiones sueltas de PostgREST no lo garantizan; una RPC, sí. Lo mismo vale para reordenar (ADR 0038, ADR 0040): la
-- lista completa de ids en una sola sentencia, sin estados intermedios a medias.
--
-- Patrón de las RPC de planes (ADR 0012): `public.<nombre>` (SECURITY INVOKER, una sentencia, EXECUTE solo para `authenticated`) y
-- `private.<nombre>` (SECURITY DEFINER con `search_path` vacío, que comprueba ella misma el rol y la propiedad con
-- `private.lock_editable_checkin_template` y bloquea la plantilla que toca).
--
-- Errores estables (el mensaje es el código; el cliente los traduce con i18n), los mismos nombres que en la 017 y la 018:
--   `forbidden` (42501) no es profesional, o la plantilla o la pregunta no existen o no son suyas (no se distingue);
--   `conflict`  (P0001) el estado ya cambió desde que se leyó: la plantilla está archivada, la pregunta ya está archivada (otro
--               dispositivo la editó o la quitó) o la lista de ids de reordenar no es EXACTAMENTE la de las preguntas vigentes;
--               no se toca nada y la app vuelve a leer;
--   `not_found` (P0002) la pregunta desapareció mientras esperaba el bloqueo (solo pasa si se borra la plantilla).
-- Un contenido que la base rechaza (etiqueta vacía, configuración que no encaja con el tipo…) lo para el CHECK de la tabla, con el
-- error de siempre de la restricción: la app lo valida antes con el mismo criterio (`is_valid_question_config`).
--
-- Una pregunta nueva ocupa la posición de la que sustituye (el orden del cuestionario no se mueve). Reordenar numera las vigentes
-- de 0 a n-1 y no toca las archivadas: no se ven, y su posición no importa. Añadir una pregunta al final y archivarla no necesitan
-- RPC: son una escritura simple bajo RLS (la política `checkin_questions_insert_own` y `update (position, archived_at)` de la 009).
--
-- Fuera de esta migración, a propósito:
--   * Asignar la plantilla a un cliente y el día del check-in: T7.7 (`client_links` sigue siendo de solo lectura para la API).
--   * Tope de plantillas y de preguntas por plantilla: T10.5 (anotado en la 009).

-- 1. Bloqueo de la plantilla editable -----------------------------------------------------------------------------------
-- Comprueba que quien llama es un profesional con esa plantilla (suya y vigente) y la bloquea hasta el final de la transacción. Un
-- `insert` de una pregunta toma `for key share` sobre la plantilla (su clave foránea), que choca con este `for update`: nadie
-- añade una pregunta mientras se reordena o se sustituye una.
create function private.lock_editable_checkin_template(p_template_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_archived timestamptz;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select t.archived_at into v_archived
  from public.checkin_templates t
  where t.id = p_template_id and t.professional_id = v_uid
  for update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_archived is not null then
    raise exception 'conflict' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.lock_editable_checkin_template(uuid) from public, anon, authenticated;

-- 2. Reordenar -----------------------------------------------------------------------------------------------------
create function private.reorder_checkin_questions(p_template_id uuid, p_question_ids uuid[]) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.lock_editable_checkin_template(p_template_id);

  -- La lista tiene que ser exactamente las preguntas VIGENTES de la plantilla: cuenta igual, todas suyas y sin repetidos.
  if p_question_ids is null
    or cardinality(p_question_ids) <> (
      select count(*) from public.checkin_questions q where q.template_id = p_template_id and q.archived_at is null
    )
    or exists (select 1 from unnest(p_question_ids) as x(id) group by x.id having count(*) > 1)
    or exists (
      select 1 from unnest(p_question_ids) as x(id)
      where not exists (
        select 1 from public.checkin_questions q
        where q.id = x.id and q.template_id = p_template_id and q.archived_at is null
      )
    ) then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  update public.checkin_questions q
  set position = o.n - 1
  from unnest(p_question_ids) with ordinality as o(id, n)
  where q.id = o.id;
end;
$$;
revoke all on function private.reorder_checkin_questions(uuid, uuid[]) from public, anon;
grant execute on function private.reorder_checkin_questions(uuid, uuid[]) to authenticated;

create function public.reorder_checkin_questions(p_template_id uuid, p_question_ids uuid[]) returns void
language sql
security invoker
set search_path = ''
as $$
  select private.reorder_checkin_questions(p_template_id, p_question_ids);
$$;
revoke all on function public.reorder_checkin_questions(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_checkin_questions(uuid, uuid[]) to authenticated;
comment on function public.reorder_checkin_questions(uuid, uuid[]) is
  'Pone las preguntas vigentes de una plantilla de check-in en el orden de la lista (todas, sin repetir). Errores: forbidden, conflict.';

-- 3. Sustituir (editar) ---------------------------------------------------------------------------------------------
create function private.replace_checkin_question(
  p_question_id uuid,
  p_type public.question_type,
  p_label text,
  p_help text,
  p_required boolean,
  p_config jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_template uuid;
  v_position integer;
  v_archived timestamptz;
  v_new uuid;
begin
  select q.template_id into v_template from public.checkin_questions q where q.id = p_question_id;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.lock_editable_checkin_template(v_template);
  -- Se vuelve a leer ya con la plantilla bloqueada: otra sesión pudo editar o quitar la pregunta mientras se esperaba.
  select q.position, q.archived_at into v_position, v_archived
  from public.checkin_questions q
  where q.id = p_question_id
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_archived is not null then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  update public.checkin_questions q set archived_at = now() where q.id = p_question_id;

  insert into public.checkin_questions (template_id, position, type, label, help, required, config)
  values (v_template, v_position, p_type, p_label, p_help, p_required, p_config)
  returning id into v_new;

  return v_new;
end;
$$;
revoke all on function private.replace_checkin_question(uuid, public.question_type, text, text, boolean, jsonb) from public, anon;
grant execute on function private.replace_checkin_question(uuid, public.question_type, text, text, boolean, jsonb) to authenticated;

create function public.replace_checkin_question(
  p_question_id uuid,
  p_type public.question_type,
  p_label text,
  p_help text,
  p_required boolean,
  p_config jsonb
) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.replace_checkin_question(p_question_id, p_type, p_label, p_help, p_required, p_config);
$$;
revoke all on function public.replace_checkin_question(uuid, public.question_type, text, text, boolean, jsonb) from public, anon;
grant execute on function public.replace_checkin_question(uuid, public.question_type, text, text, boolean, jsonb) to authenticated;
comment on function public.replace_checkin_question(uuid, public.question_type, text, text, boolean, jsonb) is
  'Edita una pregunta de una plantilla de check-in: archiva la vigente y crea la nueva en su posición, y devuelve el id de la nueva. Errores: forbidden, conflict, not_found.';
