-- T4.15 · Migración 020: RPC `save_as_template` (guardar un plan como plantilla).
--
-- Copia un plan del profesional (de un cliente con vínculo activo, en cualquier estado, o una plantilla) como PLANTILLA nueva: sin
-- cliente, en borrador, sin fechas y sin plantilla de origen (`source_template_id` queda nulo: la copia no «viene de» nada). Lleva
-- los objetivos y toda la estructura (días, comidas, ítems, ejercicios) con ids nuevos, con la misma copia fiel que `assign_template`
-- y `duplicate_plan` (migración 006): editar el original no cambia la plantilla ni al revés. El nombre es el del original salvo
-- que se pase otro (la app manda siempre el que el profesional escribe).
--
-- Mismo patrón de dos capas que el resto de RPC de planes (ADR 0012): `public.save_as_template` (SECURITY INVOKER, una sola
-- sentencia, EXECUTE solo para `authenticated`) y `private.save_as_template` (SECURITY DEFINER, `search_path` vacío), que comprueba
-- ella misma el rol, la propiedad y el vínculo. Errores: `forbidden` (42501: no es profesional, o el plan no existe, no es suyo, o su
-- cliente ya no tiene vínculo activo con quien llama: no se distinguen). Las violaciones de CHECK de los datos (un nombre vacío) salen
-- tal cual; la capa que las convierta en AppError debe descartar `details` y `hint`.
--
-- Orden de bloqueos como `duplicate_plan`: vínculo (`for share`) y después plan.
--
-- Una plantilla solo la ve su dueño: lo garantiza la RLS de `plans` (migración 005), que esta migración no toca. Guardar como
-- plantilla un plan que ya es plantilla equivale a duplicarlo: es inofensivo y no merece un error propio.

create function private.save_as_template(p_plan_id uuid, p_name text) returns uuid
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
  -- Primero el vínculo y después el plan (ver "Orden de bloqueos" arriba).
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
    professional_id, client_id, kind, name, description, status,
    kcal_target, protein_target_g, carbs_target_g, fat_target_g
  )
  values (
    v_uid, null, v_source.kind, coalesce(p_name, v_source.name), v_source.description, 'draft',
    v_source.kcal_target, v_source.protein_target_g, v_source.carbs_target_g, v_source.fat_target_g
  )
  returning id into v_plan;

  perform private.copy_plan_tree(v_source.id, v_plan);
  return v_plan;
end;
$$;
revoke all on function private.save_as_template(uuid, text) from public, anon;
grant execute on function private.save_as_template(uuid, text) to authenticated;

create function public.save_as_template(p_plan_id uuid, p_name text default null) returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.save_as_template(p_plan_id, p_name);
$$;
revoke all on function public.save_as_template(uuid, text) from public, anon;
grant execute on function public.save_as_template(uuid, text) to authenticated;
comment on function public.save_as_template(uuid, text) is
  'Copia un plan propio (de un cliente con vínculo activo, o una plantilla) como plantilla nueva en borrador. Error: forbidden.';
