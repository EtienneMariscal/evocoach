-- T10.5 · Migración 045: con una cuenta en pausa tampoco se escribe (ADR 0096).
--
-- Quien pide borrar su cuenta pasa 14 días en pausa (037, ADR 0084). `is_pro_of` y `my_client_ids` ya cortan entonces las lecturas y casi todas las
-- escrituras del profesional; quedaban tres sitios que miraban el vínculo, o ni eso, y no la pausa:
--   * `archive_plan` y `review_checkin`: un profesional en pausa, o el de un cliente en pausa, seguía archivando sus planes y contestando sus
--     check-ins con un id que ya tuviera. Ahora `not_linked`, como al publicar.
--   * `create_due_checkins`: con el PROFESIONAL en pausa se seguían creando check-ins, o sea, pidiendo datos de salud al cliente para alguien que no
--     puede leerlos y que se va. Si cancela, el siguiente sale el día que toque.
-- Las tres son las de siempre (021, 027 y 026) salvo esa condición.
--
-- `assign_checkin_template` se queda como está: solo cambia un ajuste del vínculo que, en pausa, no crea nada.

create or replace function private.archive_plan(p_plan_id uuid) returns public.plans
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
  if not (select private.is_pro_of(v_plan.client_id)) then
    raise exception 'not_linked' using errcode = '42501';
  end if;

  update public.plans p set status = 'archived' where p.id = v_plan.id returning * into v_plan;
  return v_plan;
end;
$$;

create or replace function private.review_checkin(p_checkin_id uuid, p_feedback text) returns public.checkins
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
  ) or not (select private.is_pro_of(v_checkin.client_id)) then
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

create or replace function private.create_due_checkins(
  p_now timestamptz default now(),
  out created integer,
  out failed integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Hora local del cliente a partir de la cual toca (ver la cabecera).
  c_from constant time := time '08:00';
  r record;
  v_checkin uuid;
begin
  created := 0;
  failed := 0;
  for r in
    select
      l.client_id,
      l.professional_id,
      l.checkin_template_id as template_id,
      (p_now at time zone cp.timezone)::date as due_on
    from public.client_links l
    join public.profiles cp on cp.id = l.client_id
    join public.profiles pp on pp.id = l.professional_id
    join public.checkin_templates t
      on t.id = l.checkin_template_id and t.professional_id = l.professional_id
    where l.status = 'active'
      and l.checkin_weekday is not null
      and t.archived_at is null
      and cp.deleted_at is null
      and pp.deleted_at is null
      and extract(isodow from (p_now at time zone cp.timezone)) = l.checkin_weekday
      and (p_now at time zone cp.timezone)::time >= c_from
      and exists (
        select 1 from public.checkin_questions q where q.template_id = t.id and q.archived_at is null
      )
      and not exists (
        select 1 from public.checkins c
        where c.client_id = l.client_id and c.due_on = (p_now at time zone cp.timezone)::date
      )
    order by l.client_id
  loop
    begin
      v_checkin := null;
      insert into public.checkins (client_id, professional_id, template_id, due_on)
      values (r.client_id, r.professional_id, r.template_id, r.due_on)
      on conflict (client_id, due_on) do nothing
      returning id into v_checkin;

      if v_checkin is not null then
        insert into public.notifications (user_id, kind, payload, dedupe_key, scheduled_for)
        values (
          r.client_id,
          'checkin_due',
          pg_catalog.jsonb_build_object('checkin_id', v_checkin),
          'checkin_due:' || v_checkin::text,
          p_now
        )
        on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
        created := created + 1;
      end if;
    exception
      when others then
        failed := failed + 1;
        raise warning 'create_due_checkins: a row failed (SQLSTATE %)', sqlstate;
    end;
  end loop;
end;
$$;
