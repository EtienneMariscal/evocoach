-- T9.7 · Migración 041: anotar cuándo abre el profesional los datos de un cliente, y que el cliente lo vea (ADR 0092).
--
--   log_client_access()   el profesional   anota que ha abierto la ficha, el seguimiento o un check-in de un cliente suyo
--   my_access_logs()      el cliente       quién ha abierto sus datos, qué y cuándo
--
-- Las fotos ya se anotan solas (`request_photo_access`, 023).
--
-- Decisiones:
--   * Lo llama la app al abrir la pantalla. Postgres no puede anotar un `select`, así que esto NO es una prueba de todos los accesos: quien lea la API sin la app
--     no deja rastro. No se debe prometer lo contrario (plan §7.2, ADR 0092).
--   * Lo mismo, como mucho una vez por hora: volver a una pestaña no es otro acceso, y el cliente tiene que poder leer la lista. Las fotos, siempre.
--   * Solo lo que se puede abrir: un cliente con vínculo activo y, si es un check-in, uno suyo que quien llama puede leer. No se anota nada inventado.
--   * El nombre de quien accede lo da la función: el cliente no lee `profiles` de nadie. También el de un profesional que ya no lo es.

create function private.log_client_access(p_client_id uuid, p_action public.access_action, p_resource_id uuid) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not private.is_pro_of(p_client_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_action = 'view_checkin' then
    -- Los mismos que le deja leer la RLS (010).
    perform 1 from public.checkins c where c.id = p_resource_id and c.client_id = p_client_id and c.professional_id = v_uid;
    if not found then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  elsif p_action in ('view_client', 'view_measurements') and p_resource_id is null then
    null;
  else
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.access_logs (actor_id, subject_id, action, resource_type, resource_id)
  select v_uid, p_client_id, p_action, case when p_action = 'view_checkin' then 'checkin' end, p_resource_id
  where not exists (
    select 1
    from public.access_logs l
    where l.subject_id = p_client_id
      and l.actor_id = v_uid
      and l.action = p_action
      and l.resource_id is not distinct from p_resource_id
      and l.at > now() - interval '1 hour'
  );
end;
$$;

create function private.my_access_logs()
returns table (id bigint, at timestamptz, action public.access_action, actor_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.at, l.action, p.full_name
  from public.access_logs l
  left join public.profiles p on p.id = l.actor_id
  where l.subject_id = (select auth.uid())
  order by l.at desc, l.id desc
  limit 100;
$$;

create function public.log_client_access(p_client_id uuid, p_action public.access_action, p_resource_id uuid default null) returns void
language sql volatile security invoker set search_path = ''
as $$ select private.log_client_access(p_client_id, p_action, p_resource_id) $$;
create function public.my_access_logs()
returns table (id bigint, at timestamptz, action public.access_action, actor_name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_access_logs() $$;

revoke all on function private.log_client_access(uuid, public.access_action, uuid) from public, anon;
revoke all on function private.my_access_logs() from public, anon;
revoke all on function public.log_client_access(uuid, public.access_action, uuid) from public, anon;
revoke all on function public.my_access_logs() from public, anon;
grant execute on function private.log_client_access(uuid, public.access_action, uuid) to authenticated;
grant execute on function private.my_access_logs() to authenticated;
grant execute on function public.log_client_access(uuid, public.access_action, uuid) to authenticated;
grant execute on function public.my_access_logs() to authenticated;

comment on function public.log_client_access(uuid, public.access_action, uuid) is
  'Anota que el profesional ha abierto la ficha (view_client), el seguimiento (view_measurements) o un check-in (view_checkin, con su id) de un cliente suyo; lo mismo, como mucho una vez por hora. Errores: forbidden, validation.';
comment on function public.my_access_logs() is
  'Los 100 accesos más recientes a los datos de quien llama, con el nombre de quien accedió (nulo si su cuenta ya no existe).';
