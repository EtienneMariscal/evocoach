-- T4.17 · Migración 021: publicar un plan avisa al cliente (`plan_published` en cola) y RPC `archive_plan`.
--
-- 1. `private.publish_plan` (migración 006) hace lo mismo que antes y, además, ENCOLA la notificación `plan_published` para el
--    cliente en la misma transacción: si la publicación falla (`plan_empty`, `not_linked`...) no queda ningún aviso, y si el aviso
--    fallara tampoco se publicaría. Es la pieza que la 006 y la 012 dejaban pendiente («T4.17»).
--      * La fila: `user_id` = el cliente, `kind` = `plan_published`, `payload` = `{"plan_id": <uuid>}` (solo identificadores, sin
--        datos de salud: regla 4 de CLAUDE.md; el texto lo compone la app al abrirla), `status` = `queued` (el envío es de
--        `send-push`, T8.7) y `dedupe_key` = `plan_published:<plan>:<versión>`.
--      * La versión va en la clave a propósito: publicar un borrador deja la versión 1 y cada «publicar los cambios» de un plan
--        activo sube la versión y encola otro aviso (el cliente debe saber que su plan ha cambiado), pero un reintento de la misma
--        publicación (misma versión) no duplica el aviso: `on conflict do nothing`.
--      * Los avisos de un plan que el profesional archiva después no se cancelan: el cliente sigue viendo el plan archivado en su
--        historial (la RLS de `plans` lo permite), así que el aviso no apunta a nada que no pueda abrir.
--    El resto del cuerpo es el de la 006 sin cambios (mismos errores: `forbidden`, `not_linked`, `invalid_plan_state`,
--    `plan_empty`, `conflict`; mismo orden de bloqueos: vínculo y después plan). `create or replace` conserva el propietario y los
--    permisos (EXECUTE solo para `authenticated`).
--
-- 2. `archive_plan(plan)`: archiva el plan ACTIVO de un cliente. Hasta ahora solo se archivaba al publicar otro del mismo tipo (o al
--    terminar el vínculo, `end_link`): la API no puede escribir `status` (los GRANT de UPDATE de `plans` no lo incluyen), así que
--    archivar a mano necesita su RPC. Mismo patrón de dos capas que el resto (ADR 0012): `public.archive_plan` (SECURITY INVOKER,
--    una sola sentencia, EXECUTE solo para `authenticated`) y `private.archive_plan` (SECURITY DEFINER, `search_path` vacío), que
--    comprueba ella misma el rol y la propiedad. Errores: `forbidden` (42501: no es profesional, o el plan no existe o no es suyo:
--    no se distinguen) e `invalid_plan_state` (P0001: una plantilla, un borrador —un borrador nunca publicado no puede archivarse:
--    `plans_archived_was_published`— o un plan ya archivado). No pide vínculo activo: si el vínculo terminó, `end_link` ya archivó
--    el plan y la respuesta es `invalid_plan_state`. Bloquea solo el plan (`for no key update`, como `publish_plan`): no toma el
--    vínculo, así que no hay orden de bloqueos que respetar. El estado solo avanza (activo → archivado): lo exige el trigger de
--    `plans`, que esta migración no toca.

-- 1. publish_plan ---------------------------------------------------------------------------------------------------
create or replace function private.publish_plan(p_plan_id uuid) returns public.plans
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
  -- Primero el vínculo y después el plan (ver "Orden de bloqueos" en la migración 006). `no key update` basta: no cambia la clave
  -- del plan y así no bloquea las altas de días y comidas, que toman un bloqueo de clave sobre él.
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

  -- El aviso al cliente (solo identificadores). Fuera del bloque anterior: una violación de unicidad aquí no debe confundirse con
  -- el `conflict` de dos planes activos, y `on conflict do nothing` ya cubre el reintento de la misma versión.
  insert into public.notifications (user_id, kind, payload, dedupe_key)
  values (
    v_plan.client_id,
    'plan_published',
    pg_catalog.jsonb_build_object('plan_id', v_plan.id),
    'plan_published:' || v_plan.id::text || ':' || v_plan.version::text
  )
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

  return v_plan;
end;
$$;

-- 2. archive_plan ---------------------------------------------------------------------------------------------------
create function private.archive_plan(p_plan_id uuid) returns public.plans
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan public.plans%rowtype;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_plan
  from public.plans p
  where p.id = p_plan_id and p.professional_id = v_uid
  for no key update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_plan.client_id is null or v_plan.status <> 'active' then
    raise exception 'invalid_plan_state' using errcode = 'P0001';
  end if;

  update public.plans p set status = 'archived' where p.id = v_plan.id returning * into v_plan;
  return v_plan;
end;
$$;
revoke all on function private.archive_plan(uuid) from public, anon;
grant execute on function private.archive_plan(uuid) to authenticated;

create function public.archive_plan(p_plan_id uuid) returns public.plans
language sql
security invoker
set search_path = ''
as $$
  select * from private.archive_plan(p_plan_id);
$$;
revoke all on function public.archive_plan(uuid) from public, anon;
grant execute on function public.archive_plan(uuid) to authenticated;
comment on function public.archive_plan(uuid) is
  'Archiva el plan activo de un cliente (pasa al histórico y ya no se edita). Errores: forbidden, invalid_plan_state.';

comment on function public.publish_plan(uuid) is
  'Publica el plan de un cliente: archiva el activo anterior del mismo tipo, sube la versión si ya estaba activo y encola el aviso plan_published para el cliente. Errores: forbidden, not_linked, invalid_plan_state, plan_empty, conflict.';
