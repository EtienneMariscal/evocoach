-- T1.11 · Migración 007: RPC de alta, invitaciones y fin de vínculo, y el limitador de intentos.
--
-- La API no escribe en `invitations` ni en `client_links` (migración 003) ni fija el rol del perfil (migración 002): lo hacen
-- estas RPC, como las de planes (migración 006), con dos capas según la ADR 0012:
--   * `public.<nombre>`: la que llama la app. SECURITY INVOKER, una sola sentencia, EXECUTE solo para `authenticated`.
--   * `private.<nombre>`: la lógica, SECURITY DEFINER con `search_path` vacío, en un esquema que la API no expone. Comprueba
--     ella misma el usuario, el rol y la propiedad (la RLS no se aplica dentro) y bloquea las filas que escribe.
--
--   create_invitation()                       profesional   crea una invitación (código de 8 caracteres al azar, caduca a los 7 días)
--   revoke_invitation(id)                     profesional   revoca una invitación suya pendiente
--   preview_invitation(code)                  cualquiera    nombre y especialidades del profesional de un código válido
--   redeem_invitation(code)                   cliente       canjea el código y crea el vínculo activo
--   complete_onboarding(role, name, …)        sin rol       fija el rol una sola vez; el cliente exige un código válido y lo canjea
--   end_link(id)                              cualquiera de las dos partes: termina el vínculo y archiva los planes activos del par
--
-- Dos formas de devolver un fallo, a propósito:
--   * Lanzar (el mensaje es el código estable; el cliente lo traduce con i18n): `forbidden` (42501: sin sesión, sin el rol
--     adecuado, o el recurso no existe o no es suyo: no se distingue), `already_onboarded`, `invalid_invitation_state`,
--     `too_many_invitations`, `rate_limited` y `conflict` (P0001 o 23505).
--   * Devolver un `jsonb` `{"ok": false, "error": "<código>"}` para todo lo que depende del código de una invitación
--     (`invitation_invalid`, `invitation_expired`, `already_linked`, `forbidden`). Una excepción revertiría la transacción
--     entera, también el contador del limitador, y adivinar códigos saldría gratis; devolviendo el resultado, el intento
--     fallido se confirma y cuenta. El éxito es `{"ok": true, …}`. En `preview_invitation`, `redeem_invitation` y la rama de
--     cliente de `complete_onboarding` el limitador va primero (solo él lanza) y después no se lanza nada, ni siquiera para
--     un rol equivocado ni para unos datos de perfil que no valen (`invalid_onboarding`).
--   Las envolturas públicas tienen que seguir siendo VOLATILE (con STABLE, un GET las ejecutaría en solo lectura y el contador
--   fallaría) y PostgREST tiene que confirmar la transacción de cada petición (db-tx-end = commit, sin `Prefer: tx=rollback`).
--
-- Limitador (`private.rate_limits` y `private.hit_rate_limit`): ventana fija por usuario y acción. Las tres RPC que miran
-- códigos admiten 10 intentos por hora (`invitation_code`: el 11.º da `rate_limited` hasta que acaba la hora) y 30 al día
-- (`invitation_code_day`), compartidos entre ellas; cuenta todos los intentos, aciertos incluidos. `create_invitation` admite 20
-- por hora y 50 invitaciones pendientes vigentes. Un atacante con muchas cuentas multiplica el límite por cuenta: lo frenan los
-- límites de Supabase Auth (correo y captcha, T0.3 y T2.6; con los inicios de sesión anónimos desactivados y la confirmación
-- de correo activa en el proyecto alojado) y el espacio de códigos (32^8); conviene alertar de los picos de `invitation_invalid`.
--
-- Orden de bloqueos: vínculo y después plan (como las RPC de planes, migración 006). `end_link` bloquea el vínculo `for update`
-- antes de archivar los planes activos del par, de modo que ni una publicación ni una asignación se cuelan mientras se termina.
--
-- Fuera de esta migración, a propósito:
--   * Notificar al profesional que se canjeó su invitación (`invitation_redeemed`): la tabla de notificaciones llega más tarde.
--   * Registrar los consentimientos del alta (`record_consent`, migración de cumplimiento, T1.10): `complete_onboarding` no
--     los pide ni los guarda; la pantalla de consentimientos del alta los registrará con su propia RPC.
--   * `underage` (plan §6.1): `complete_onboarding` no recibe la fecha de nacimiento (el plan §4.3 la deja en `client_profiles`,
--     opcional y con CHECK de 18 años al guardarla).
--   * Recortar y limpiar el texto de `business_name` y de las demás ediciones del perfil: `complete_onboarding` limpia el nombre
--     (sin caracteres de control ni de dirección del texto) porque lo ve quien tenga un código, pero el negocio se edita después
--     con la API (hardening, T10.5).

-- 1. Limitador de intentos -------------------------------------------------------------------------------------
-- Tabla en `private` (la API no la expone): RLS activado sin políticas y sin permisos para ningún rol de la API; solo la
-- tocan las funciones SECURITY DEFINER.
create table private.rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (user_id, action, window_start),
  constraint rate_limits_hits_nonnegative check (hits >= 0)
);
comment on table private.rate_limits is 'Contadores del limitador de intentos por usuario, acción y ventana. Solo lo escriben las funciones SECURITY DEFINER.';
alter table private.rate_limits enable row level security;
revoke all on table private.rate_limits from public, anon, authenticated, service_role;

-- Cuenta un intento del usuario actual en la ventana vigente y lanza `rate_limited` si pasa del límite. Quien llama no debe
-- lanzar nada después (ver arriba). Borra de paso las ventanas de ese usuario y acción más viejas que la anterior.
create function private.hit_rate_limit(p_action text, p_limit integer, p_window interval) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_start timestamptz;
  v_hits integer;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_start := date_bin(p_window, now(), timestamptz '2000-01-01 00:00:00+00');
  delete from private.rate_limits r
  where r.user_id = v_uid and r.action = p_action and r.window_start < v_start - p_window;
  insert into private.rate_limits as r (user_id, action, window_start, hits)
  values (v_uid, p_action, v_start, 1)
  on conflict (user_id, action, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;
  if v_hits > p_limit then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.hit_rate_limit(text, integer, interval) from public, anon, authenticated;

-- Los límites de las tres RPC que miran códigos: 10 por hora y 30 al día, por usuario. Lanza `rate_limited` (y revierte los dos
-- contadores de esa llamada) si pasa de cualquiera de los dos.
create function private.hit_invitation_code_limits() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('invitation_code', 10, interval '1 hour');
  perform private.hit_rate_limit('invitation_code_day', 30, interval '1 day');
end;
$$;
revoke all on function private.hit_invitation_code_limits() from public, anon, authenticated;

-- 2. Códigos de invitación -------------------------------------------------------------------------------------
-- 8 caracteres en base 32 de Crockford (sin I, L, O ni U), 40 bits al azar de un UUID v4 (los 10 primeros dígitos
-- hexadecimales no llevan bits de versión ni de variante).
create function private.generate_invitation_code() returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_n bigint := ('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))::bit(40)::bigint;
  v_code text := '';
begin
  for i in 0..7 loop
    v_code := substr(v_alphabet, ((v_n >> (5 * i)) & 31)::integer + 1, 1) || v_code;
  end loop;
  return v_code;
end;
$$;
revoke all on function private.generate_invitation_code() from public, anon, authenticated;

-- Lo que escribe una persona: sin espacios ni guiones, en mayúsculas y con la lectura de Crockford (I y L son 1, O es 0).
create function private.normalize_invitation_code(p_code text) returns text
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select translate(upper(regexp_replace(p_code, '[\s-]', '', 'g')), 'ILO', '110');
$$;
revoke all on function private.normalize_invitation_code(text) from public, anon, authenticated;

-- Busca la invitación de un código sin escribir nada: devuelve su id y su profesional, o el motivo (`invitation_invalid` si no
-- existe, está revocada o ya se canjeó; `invitation_expired` si caducó).
create function private.find_invitation(p_code text) returns table (invitation_id uuid, professional_id uuid, error text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text := case when char_length(p_code) > 64 then null else private.normalize_invitation_code(p_code) end;
  v_inv public.invitations%rowtype;
begin
  if v_code is null or v_code !~ '^[0-9A-HJKMNP-TV-Z]{8}$' then
    return query select null::uuid, null::uuid, 'invitation_invalid'::text;
    return;
  end if;
  select * into v_inv from public.invitations i where i.code = v_code;
  if not found or v_inv.status in ('revoked', 'redeemed') then
    return query select null::uuid, null::uuid, 'invitation_invalid'::text;
  elsif v_inv.status = 'expired' or v_inv.expires_at <= now() then
    return query select null::uuid, null::uuid, 'invitation_expired'::text;
  else
    return query select v_inv.id, v_inv.professional_id, null::text;
  end if;
end;
$$;
revoke all on function private.find_invitation(text) from public, anon, authenticated;

-- 3. create_invitation ------------------------------------------------------------------------------------------
create function private.create_invitation() returns public.invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.invitations%rowtype;
  v_attempts integer := 0;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Aquí lanzar es seguro: no hay códigos que adivinar. 20 invitaciones por hora y 50 pendientes vigentes como mucho.
  perform private.hit_rate_limit('create_invitation', 20, interval '1 hour');
  if (
    select count(*) from public.invitations i
    where i.professional_id = v_uid and i.status = 'pending' and i.expires_at > now()
  ) >= 50 then
    raise exception 'too_many_invitations' using errcode = 'P0001';
  end if;
  loop
    begin
      insert into public.invitations (professional_id, code)
      values (v_uid, private.generate_invitation_code())
      returning * into v_row;
      return v_row;
    exception
      when unique_violation then
        v_attempts := v_attempts + 1;
        if v_attempts >= 5 then
          raise exception 'conflict' using errcode = '23505';
        end if;
    end;
  end loop;
end;
$$;
revoke all on function private.create_invitation() from public, anon;
grant execute on function private.create_invitation() to authenticated;

create function public.create_invitation() returns public.invitations
language sql
security invoker
set search_path = ''
as $$
  select * from private.create_invitation();
$$;
revoke all on function public.create_invitation() from public, anon;
grant execute on function public.create_invitation() to authenticated;
comment on function public.create_invitation() is
  'Crea una invitación del profesional (código al azar, caduca a los 7 días). Errores: forbidden, too_many_invitations (50 pendientes), rate_limited (20 por hora).';

-- 4. revoke_invitation ------------------------------------------------------------------------------------------
-- Una invitación suya pendiente pasa a revocada. Repetirlo no hace nada; una ya canjeada no se revoca.
create function private.revoke_invitation(p_id uuid) returns public.invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.invitations%rowtype;
begin
  if v_uid is null or (select private.my_role()) is distinct from 'professional' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_row from public.invitations i where i.id = p_id and i.professional_id = v_uid for update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_row.status = 'revoked' then
    return v_row;
  end if;
  if v_row.status <> 'pending' then
    raise exception 'invalid_invitation_state' using errcode = 'P0001';
  end if;
  update public.invitations i set status = 'revoked' where i.id = v_row.id returning * into v_row;
  return v_row;
end;
$$;
revoke all on function private.revoke_invitation(uuid) from public, anon;
grant execute on function private.revoke_invitation(uuid) to authenticated;

create function public.revoke_invitation(p_id uuid) returns public.invitations
language sql
security invoker
set search_path = ''
as $$
  select * from private.revoke_invitation(p_id);
$$;
revoke all on function public.revoke_invitation(uuid) from public, anon;
grant execute on function public.revoke_invitation(uuid) to authenticated;
comment on function public.revoke_invitation(uuid) is
  'Revoca una invitación pendiente del profesional (repetirlo no hace nada). Errores: forbidden, invalid_invitation_state.';

-- 5. preview_invitation -----------------------------------------------------------------------------------------
-- Quién invita, para que quien tiene el código lo confirme antes de canjearlo. Lo puede llamar cualquier usuario con sesión.
create function private.preview_invitation(p_code text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_found record;
begin
  perform private.hit_invitation_code_limits();
  select * into v_found from private.find_invitation(p_code);
  if v_found.error is not null then
    return jsonb_build_object('ok', false, 'error', v_found.error);
  end if;
  return (
    select jsonb_build_object(
      'ok', true,
      'professional', jsonb_build_object(
        'full_name', pr.full_name, 'business_name', pp.business_name, 'specialties', pp.specialties
      )
    )
    from public.professional_profiles pp
    join public.profiles pr on pr.id = pp.user_id
    where pp.user_id = v_found.professional_id
  );
end;
$$;
revoke all on function private.preview_invitation(text) from public, anon;
grant execute on function private.preview_invitation(text) to authenticated;

create function public.preview_invitation(p_code text) returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.preview_invitation(p_code);
$$;
revoke all on function public.preview_invitation(text) from public, anon;
grant execute on function public.preview_invitation(text) to authenticated;
comment on function public.preview_invitation(text) is
  'Nombre, negocio y especialidades del profesional de un código válido. Devuelve {ok, error?}; lanza rate_limited tras 10 intentos por hora.';

-- 6. redeem_invitation ------------------------------------------------------------------------------------------
-- Un cliente canjea el código: la invitación pasa a canjeada primero y después se crea el vínculo activo (la clave foránea
-- compuesta de client_links lo exige).
create function private.redeem_invitation(p_code text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_found record;
  v_inv public.invitations%rowtype;
  v_link uuid;
begin
  perform private.hit_invitation_code_limits();
  if (select private.my_role()) is distinct from 'client' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  select * into v_found from private.find_invitation(p_code);
  if v_found.error is not null then
    return jsonb_build_object('ok', false, 'error', v_found.error);
  end if;
  if exists (select 1 from public.client_links l where l.client_id = v_uid and l.status <> 'ended') then
    return jsonb_build_object('ok', false, 'error', 'already_linked');
  end if;
  select * into v_inv
  from public.invitations i
  where i.id = v_found.invitation_id and i.status = 'pending' and i.expires_at > now()
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invitation_invalid');
  end if;
  begin
    update public.invitations i set status = 'redeemed', redeemed_by = v_uid, redeemed_at = now() where i.id = v_inv.id;
    insert into public.client_links (professional_id, client_id, status, invitation_id, started_at)
    values (v_inv.professional_id, v_uid, 'active', v_inv.id, now())
    returning id into v_link;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'already_linked');
  end;
  return jsonb_build_object('ok', true, 'link_id', v_link, 'professional_id', v_inv.professional_id);
end;
$$;
revoke all on function private.redeem_invitation(text) from public, anon;
grant execute on function private.redeem_invitation(text) to authenticated;

create function public.redeem_invitation(p_code text) returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.redeem_invitation(p_code);
$$;
revoke all on function public.redeem_invitation(text) from public, anon;
grant execute on function public.redeem_invitation(text) to authenticated;
comment on function public.redeem_invitation(text) is
  'Un cliente canjea un código y queda vinculado. Devuelve {ok, error?, link_id?}; lanza rate_limited tras 10 intentos por hora.';

-- 7. complete_onboarding ----------------------------------------------------------------------------------------
-- Fija el rol de quien aún no lo tiene (una sola vez) y rellena su perfil. Profesional: crea su perfil profesional con las
-- especialidades (1 o 2). Cliente: exige un código de invitación válido, lo canjea y crea el vínculo activo; si el código
-- falla no se escribe nada y puede volver a intentarlo. Las violaciones de CHECK de los datos (nombre en blanco, zona
-- horaria o idioma inválidos, especialidades fuera de 1 o 2) salen tal cual en el profesional; en el cliente se devuelve
-- `invalid_onboarding` (ver arriba). Las especialidades repetidas se quitan.
create function private.complete_onboarding(
  p_role public.user_role,
  p_full_name text,
  p_specialties public.specialty[],
  p_invitation_code text,
  p_locale text,
  p_timezone text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_found record;
  v_inv public.invitations%rowtype;
  v_link uuid;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_profile.role is not null then
    raise exception 'already_onboarded' using errcode = 'P0001';
  end if;
  if p_role is null or p_full_name is null then
    raise exception 'invalid_onboarding' using errcode = '23514';
  end if;
  -- El nombre lo ve quien tenga un código de invitación: sin espacios sobrantes y sin caracteres de control ni de dirección.
  p_full_name := btrim(p_full_name);
  if p_full_name ~ '[[:cntrl:]\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]' then
    raise exception 'invalid_onboarding' using errcode = '23514';
  end if;
  if p_specialties is not null then
    p_specialties := coalesce(
      (select array_agg(distinct x order by x) from unnest(p_specialties) as x),
      array[]::public.specialty[]
    );
  end if;

  if p_role = 'professional' then
    update public.profiles p
    set role = 'professional', full_name = p_full_name, locale = coalesce(p_locale, p.locale),
        timezone = coalesce(p_timezone, p.timezone), onboarding_completed_at = now()
    where p.id = v_uid;
    insert into public.professional_profiles (user_id, specialties) values (v_uid, p_specialties);
    return jsonb_build_object('ok', true, 'role', 'professional');
  end if;

  -- Cliente: primero el limitador y el código; no se escribe nada hasta que el código vale.
  perform private.hit_invitation_code_limits();
  select * into v_found from private.find_invitation(p_invitation_code);
  if v_found.error is not null then
    return jsonb_build_object('ok', false, 'error', v_found.error);
  end if;
  select * into v_inv
  from public.invitations i
  where i.id = v_found.invitation_id and i.status = 'pending' and i.expires_at > now()
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invitation_invalid');
  end if;

  -- Si los datos del perfil no valen (nombre en blanco, zona horaria o idioma inválidos) se devuelve el resultado en vez de
  -- lanzar: lanzar revertiría también el contador del limitador y se podría comprobar un código sin gastar el intento.
  begin
    update public.profiles p
    set role = 'client', full_name = p_full_name, locale = coalesce(p_locale, p.locale),
        timezone = coalesce(p_timezone, p.timezone), onboarding_completed_at = now()
    where p.id = v_uid;
    update public.invitations i set status = 'redeemed', redeemed_by = v_uid, redeemed_at = now() where i.id = v_inv.id;
    insert into public.client_links (professional_id, client_id, status, invitation_id, started_at)
    values (v_inv.professional_id, v_uid, 'active', v_inv.id, now())
    returning id into v_link;
  exception
    when check_violation or not_null_violation then
      return jsonb_build_object('ok', false, 'error', 'invalid_onboarding');
  end;
  return jsonb_build_object('ok', true, 'role', 'client', 'link_id', v_link, 'professional_id', v_inv.professional_id);
end;
$$;
revoke all on function private.complete_onboarding(public.user_role, text, public.specialty[], text, text, text) from public, anon;
grant execute on function private.complete_onboarding(public.user_role, text, public.specialty[], text, text, text) to authenticated;

create function public.complete_onboarding(
  p_role public.user_role,
  p_full_name text,
  p_specialties public.specialty[] default null,
  p_invitation_code text default null,
  p_locale text default null,
  p_timezone text default null
) returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.complete_onboarding(p_role, p_full_name, p_specialties, p_invitation_code, p_locale, p_timezone);
$$;
revoke all on function public.complete_onboarding(public.user_role, text, public.specialty[], text, text, text) from public, anon;
grant execute on function public.complete_onboarding(public.user_role, text, public.specialty[], text, text, text) to authenticated;
comment on function public.complete_onboarding(public.user_role, text, public.specialty[], text, text, text) is
  'Fija el rol una sola vez. El cliente exige un código válido. Devuelve {ok, error?}; lanza already_onboarded y rate_limited.';

-- 8. end_link ----------------------------------------------------------------------------------------------------
-- Cualquiera de las dos partes termina el vínculo (pendiente o activo). Se archivan los planes activos del par, para que el
-- siguiente profesional del cliente pueda publicar los suyos, y el profesional pierde el acceso al instante (migración 003).
-- Los borradores del par se quedan: el cliente no los ve y el profesional los recupera si vuelven a vincularse. Terminar uno
-- ya terminado devuelve el vínculo sin cambios.
create function private.end_link(p_link_id uuid) returns public.client_links
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_link public.client_links%rowtype;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Primero el vínculo y después los planes (ver "Orden de bloqueos" arriba).
  select * into v_link
  from public.client_links l
  where l.id = p_link_id and v_uid in (l.professional_id, l.client_id)
  for update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_link.status = 'ended' then
    return v_link;
  end if;
  update public.client_links l
  set status = 'ended', ended_at = now(), ended_by = v_uid
  where l.id = v_link.id
  returning * into v_link;
  update public.plans p
  set status = 'archived'
  where p.professional_id = v_link.professional_id and p.client_id = v_link.client_id and p.status = 'active';
  return v_link;
end;
$$;
revoke all on function private.end_link(uuid) from public, anon;
grant execute on function private.end_link(uuid) to authenticated;

create function public.end_link(p_link_id uuid) returns public.client_links
language sql
security invoker
set search_path = ''
as $$
  select * from private.end_link(p_link_id);
$$;
revoke all on function public.end_link(uuid) from public, anon;
grant execute on function public.end_link(uuid) to authenticated;
comment on function public.end_link(uuid) is
  'Termina un vínculo (cualquiera de las dos partes) y archiva los planes activos del par. Error: forbidden.';
