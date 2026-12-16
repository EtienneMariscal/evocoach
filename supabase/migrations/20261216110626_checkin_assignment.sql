-- T7.7 · Migración 025: asignar un cuestionario de check-in a un cliente, con su día de la semana (assign_checkin_template,
-- clear_checkin_assignment), y soltar la asignación cuando se archiva el cuestionario.
--
-- La plantilla y el día viven en el vínculo (`client_links.checkin_template_id` y `.checkin_weekday`, migración 009): son una
-- propiedad de la relación entre el profesional y ESE cliente. `client_links` es de solo lectura para la API (se escribe por RPC),
-- así que asignar es una RPC, como `assign_template` (006) para los planes. El job que crea cada semana el check-in (T7.8) lee estas
-- dos columnas; la plantilla y el día van SIEMPRE juntos (las dos con valor o las dos nulas): una sin la otra no se puede usar.
--
-- Patrón de las RPC anteriores (ADR 0012): `public.<nombre>` SECURITY INVOKER de una sentencia con EXECUTE solo para
-- `authenticated`, y `private.<nombre>` SECURITY DEFINER con `search_path` vacío que comprueba ella misma quién llama.
--
-- Errores estables (el mensaje es el código; el cliente los traduce con i18n):
--   `forbidden`  (42501) no es profesional, o la plantilla no existe o no es suya (no se distingue);
--   `not_linked` (42501) el cliente no tiene un vínculo ACTIVO con quien llama (no existe, es de otro o ya terminó);
--   `conflict`   (P0001) la plantilla está archivada: no se asigna lo que ya no se ofrece;
--   `validation` (22023) algún argumento es nulo o el día no está entre 1 (lunes) y 7 (domingo), como `checkin_weekday`.
--
-- Una plantilla archivada no puede seguir asignada: el trigger de abajo suelta la asignación de todos los vínculos en el mismo
-- instante en que se archiva (la API archiva con un `update` simple, y `client_links` no se puede tocar desde allí). Restaurarla
-- (la 009 lo permite) NO la vuelve a asignar: es una decisión del profesional por cada cliente.
--
-- Orden de bloqueos: plantilla y después vínculo, en las dos direcciones (la RPC bloquea la plantilla `for share` y el vínculo
-- `for update`; archivar bloquea la plantilla con el `update` y su trigger toca los vínculos). Así no hay interbloqueo.
--
-- Fuera de esta migración, a propósito:
--   * Crear los check-ins de cada semana (T7.8), el formulario del cliente (T7.9) y la revisión (T7.10).
--   * Terminar el vínculo (`end_link`, 007) no borra la asignación: el vínculo terminado ya no lo lee nadie con efecto.

-- 1. Asignar --------------------------------------------------------------------------------------------------------
create function private.assign_checkin_template(p_client_id uuid, p_template_id uuid, p_weekday smallint) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_archived timestamptz;
  v_link uuid;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_client_id is null or p_template_id is null or p_weekday is null or p_weekday not between 1 and 7 then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Primero la plantilla (vigente y suya)…
  select t.archived_at into v_archived
  from public.checkin_templates t
  where t.id = p_template_id and t.professional_id = v_uid
  for share;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_archived is not null then
    raise exception 'conflict' using errcode = 'P0001';
  end if;
  -- …y después el vínculo activo con ese cliente.
  select l.id into v_link
  from public.client_links l
  where l.professional_id = v_uid and l.client_id = p_client_id and l.status = 'active'
  for update;
  if not found then
    raise exception 'not_linked' using errcode = '42501';
  end if;

  update public.client_links l
  set checkin_template_id = p_template_id, checkin_weekday = p_weekday
  where l.id = v_link;
end;
$$;
revoke all on function private.assign_checkin_template(uuid, uuid, smallint) from public, anon;
grant execute on function private.assign_checkin_template(uuid, uuid, smallint) to authenticated;

create function public.assign_checkin_template(p_client_id uuid, p_template_id uuid, p_weekday smallint) returns void
language sql
security invoker
set search_path = ''
as $$
  select private.assign_checkin_template(p_client_id, p_template_id, p_weekday);
$$;
revoke all on function public.assign_checkin_template(uuid, uuid, smallint) from public, anon;
grant execute on function public.assign_checkin_template(uuid, uuid, smallint) to authenticated;
comment on function public.assign_checkin_template(uuid, uuid, smallint) is
  'Asigna un cuestionario de check-in propio y vigente a un cliente con vínculo activo, con el día de la semana (1 lunes … 7 domingo). Errores: forbidden, not_linked, conflict, validation.';

-- 2. Quitar la asignación --------------------------------------------------------------------------------------------
-- Es idempotente: quitar lo que no hay no falla. Sí falla (`not_linked`) si el cliente no es del profesional.
create function private.clear_checkin_assignment(p_client_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_link uuid;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_client_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;

  select l.id into v_link
  from public.client_links l
  where l.professional_id = v_uid and l.client_id = p_client_id and l.status = 'active'
  for update;
  if not found then
    raise exception 'not_linked' using errcode = '42501';
  end if;

  update public.client_links l
  set checkin_template_id = null, checkin_weekday = null
  where l.id = v_link;
end;
$$;
revoke all on function private.clear_checkin_assignment(uuid) from public, anon;
grant execute on function private.clear_checkin_assignment(uuid) to authenticated;

create function public.clear_checkin_assignment(p_client_id uuid) returns void
language sql
security invoker
set search_path = ''
as $$
  select private.clear_checkin_assignment(p_client_id);
$$;
revoke all on function public.clear_checkin_assignment(uuid) from public, anon;
grant execute on function public.clear_checkin_assignment(uuid) to authenticated;
comment on function public.clear_checkin_assignment(uuid) is
  'Quita el cuestionario y el día de check-in de un cliente con vínculo activo (no falla si no había). Errores: forbidden, not_linked, validation.';

-- 3. Archivar una plantilla suelta sus asignaciones ---------------------------------------------------------------------
-- DEFINER porque el profesional no puede escribir `client_links` (solo la API de las RPC). Solo cuando `archived_at` pasa de nulo a
-- un valor: cambiar el nombre o restaurar la plantilla no toca nada.
create function private.release_archived_checkin_template() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.client_links l
  set checkin_template_id = null, checkin_weekday = null
  where l.checkin_template_id = new.id;
  return null;
end;
$$;
revoke all on function private.release_archived_checkin_template() from public, anon, authenticated;

create trigger checkin_templates_release_assignments
after update of archived_at on public.checkin_templates
for each row
when (old.archived_at is null and new.archived_at is not null)
execute function private.release_archived_checkin_template();
