-- T7.10 · Migración 027: revisar un check-in y dejar el comentario al cliente (review_checkin).
--
-- Cierra el ciclo de un check-in (migración 009): pending → submitted (`submit_checkin`, 022) → reviewed. Revisar es una RPC porque
-- `checkins` es de solo lectura para la API: el profesional al que va dirigido lo pasa a `reviewed` y, si quiere, deja un comentario
-- que el cliente lee en su historial (RLS de la 009: el cliente lee sus check-ins, también el comentario). La RPC no cambia nada más
-- de la fila (ni el envío ni las respuestas): los triggers de la 009 lo siguen garantizando.
--
-- Patrón de las RPC anteriores (ADR 0012): `public.review_checkin` SECURITY INVOKER de una sentencia con EXECUTE solo para
-- `authenticated`, y `private.review_checkin` SECURITY DEFINER con `search_path` vacío que comprueba ella misma quién llama.
--
-- El comentario es opcional: nulo, vacío o solo espacios (y saltos de línea) = revisado SIN comentario. Si hay, se guarda sin los
-- espacios de los extremos, de 1 a 2000 caracteres y con algo visible (lo mismo que exige el CHECK `checkins_feedback_valid`).
--
-- Errores estables (el mensaje es el código; el cliente los traduce con i18n):
--   `forbidden`  (42501) no es profesional, o el check-in no existe o no va dirigido a quien llama (no se distingue);
--   `not_linked` (42501) el cliente ya no tiene un vínculo ACTIVO con quien llama (tras `end_link` el profesional deja de leerlo);
--   `conflict`   (P0001) el check-in no está `submitted`: sigue pendiente (el cliente aún no lo envió) o ya se revisó. Revisar dos
--                veces NO es idempotente a propósito: la segunda no pisa el comentario de la primera;
--   `validation` (22023) algún argumento es nulo o el comentario es demasiado largo o no tiene nada visible.
--
-- Orden de bloqueos: check-in (`for update`) y después vínculo (`for share`), el mismo que `submit_checkin` (022): enviar y revisar
-- el mismo check-in no se bloquean entre sí en cruz.
--
-- Fuera de esta migración, a propósito:
--   * Avisar al cliente (push): hace falta un tipo de aviso nuevo (`checkin_reviewed`) en `notification_kind`, que se añade con el
--     envío de notificaciones (T8.7, T8.11). Hasta entonces el cliente lo ve al abrir su pestaña Check-in.
--   * Anotar en `access_logs` que el profesional abrió las respuestas (`view_checkin`): llega con el registro de accesos (T9.7).

create function private.review_checkin(p_checkin_id uuid, p_feedback text) returns public.checkins
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_checkin public.checkins;
  v_feedback text;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_checkin_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  -- Sin comentario (nulo o en blanco) o un comentario con algo visible de hasta 2000 caracteres.
  v_feedback := nullif(pg_catalog.btrim(p_feedback, E' \t\r\n'), '');
  if v_feedback is not null
    and (pg_catalog.char_length(v_feedback) > 2000 or not private.is_visible_text(v_feedback)) then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Se bloquea la fila: dos revisiones a la vez van una detrás de otra y la segunda ve `reviewed`.
  select c.* into v_checkin
  from public.checkins c
  where c.id = p_checkin_id and c.professional_id = v_uid
  for update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.client_links l
    where l.client_id = v_checkin.client_id and l.professional_id = v_uid and l.status = 'active'
    for share
  ) then
    raise exception 'not_linked' using errcode = '42501';
  end if;
  if v_checkin.status <> 'submitted' then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  update public.checkins c
  set status = 'reviewed', reviewed_at = now(), professional_feedback = v_feedback
  where c.id = v_checkin.id
  returning c.* into v_checkin;
  return v_checkin;
end;
$$;
revoke all on function private.review_checkin(uuid, text) from public, anon;
grant execute on function private.review_checkin(uuid, text) to authenticated;

create function public.review_checkin(p_checkin_id uuid, p_feedback text default null) returns public.checkins
language sql
security invoker
set search_path = ''
as $$
  select * from private.review_checkin(p_checkin_id, p_feedback);
$$;
revoke all on function public.review_checkin(uuid, text) from public, anon;
grant execute on function public.review_checkin(uuid, text) to authenticated;
comment on function public.review_checkin(uuid, text) is
  'Marca como revisado un check-in enviado de un cliente con vínculo activo, con un comentario opcional que el cliente lee. Errores: forbidden, not_linked, conflict, validation.';
