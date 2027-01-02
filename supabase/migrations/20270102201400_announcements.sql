-- T9.1 · Migración 051: avisar a todas las cuentas (ADR 0115).
--
-- Los términos prometen avisar 30 días antes de un cambio importante o de un cierre, y no había forma de hacerlo. El aviso se escribe a mano en el
-- editor SQL (docs/runbooks/avisar-a-todos.md), la app lo enseña al entrar hasta que cada uno pulsa «Entendido», y queda anotado cuándo. El correo se
-- manda aparte, con la lista que da `private.announcement_recipients()`.
--
-- Las tablas van en `private`: la API no las toca. Lee sus avisos pendientes y anota los suyos con dos funciones.

-- 1. Los avisos y quién los ha visto ------------------------------------------------------------------------------------------------------------------
create table private.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  -- La página de la web que se enlaza debajo, con el nombre que le da la app. Sin dirección libre: la app no abre lo que venga en los datos.
  link text,
  -- A quién: sin rol, a todo el mundo.
  audience public.user_role,
  created_at timestamptz not null default now(),
  ends_at timestamptz not null,
  constraint announcements_title_valid check (char_length(title) <= 80 and private.is_visible_text(title)),
  constraint announcements_body_valid check (char_length(body) <= 1000 and private.is_visible_text(body)),
  constraint announcements_link_valid check (link in ('terms', 'privacy', 'support'))
);
comment on table private.announcements is 'Avisos a todas las cuentas (ADR 0115). Se escriben a mano, con private.announce().';

create table private.announcement_reads (
  announcement_id uuid not null references private.announcements (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
create index announcement_reads_user_idx on private.announcement_reads (user_id);
comment on table private.announcement_reads is 'Quién ha pulsado «Entendido» en cada aviso, y cuándo. Se va con la cuenta.';

alter table private.announcements enable row level security;
alter table private.announcement_reads enable row level security;
revoke all on private.announcements, private.announcement_reads from public, anon, authenticated, service_role;

-- 2. Lo que ve la app ---------------------------------------------------------------------------------------------------------------------------------
create function private.my_announcements() returns table (id uuid, title text, body text, link text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.title, a.body, a.link
  from public.profiles p
  join private.announcements a on a.audience is null or a.audience = p.role
  where p.id = (select auth.uid())
    and a.ends_at > now()
    and not exists (select 1 from private.announcement_reads r where r.announcement_id = a.id and r.user_id = p.id)
  order by a.created_at, a.id;
$$;
revoke all on function private.my_announcements() from public, anon;
grant execute on function private.my_announcements() to authenticated;

create function public.my_announcements() returns table (id uuid, title text, body text, link text)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.my_announcements();
$$;
revoke all on function public.my_announcements() from public, anon;
grant execute on function public.my_announcements() to authenticated;
comment on function public.my_announcements() is 'Los avisos vigentes que la persona con sesión aún no ha marcado como leídos, el más antiguo primero.';

-- Solo anota uno que esa persona esté viendo. Repetirlo, o llegar tarde, no es un error: no hay nada que corregir.
create function private.read_announcement(p_id uuid) returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into private.announcement_reads (announcement_id, user_id)
  select m.id, (select auth.uid()) from private.my_announcements() m where m.id = p_id
  on conflict do nothing;
$$;
revoke all on function private.read_announcement(uuid) from public, anon;
grant execute on function private.read_announcement(uuid) to authenticated;

create function public.read_announcement(p_id uuid) returns void
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.read_announcement(p_id);
$$;
revoke all on function public.read_announcement(uuid) from public, anon;
grant execute on function public.read_announcement(uuid) to authenticated;
comment on function public.read_announcement(uuid) is 'Anota que la persona con sesión ha leído un aviso. Repetirlo no cambia la primera fecha.';

-- 3. Lo que se hace a mano ------------------------------------------------------------------------------------------------------------------------------
create function private.announce(p_title text, p_body text, p_link text default null, p_audience public.user_role default null, p_days integer default 60)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'validation' using errcode = '22023', hint = 'p_days va de 1 a 365';
  end if;
  insert into private.announcements (title, body, link, audience, ends_at)
  values (pg_catalog.btrim(p_title, E' \t\r\n'), pg_catalog.btrim(p_body, E' \t\r\n'), p_link, p_audience, now() + pg_catalog.make_interval(days => p_days))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.announce(text, text, text, public.user_role, integer) from public, anon, authenticated, service_role;
comment on function private.announce(text, text, text, public.user_role, integer) is
  'Publica un aviso para todas las cuentas, o para las de un rol, durante p_days días. Solo a mano, desde el editor SQL.';

-- Todas las cuentas a las que va, también las que no terminaron el alta si es para todos: tienen cuenta, y el correo es la única forma de llegar a ellas.
create function private.announcement_recipients(p_id uuid) returns table (email text, read_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select u.email::text, r.read_at
  from private.announcements a
  join public.profiles p on a.audience is null or a.audience = p.role
  join auth.users u on u.id = p.id
  left join private.announcement_reads r on r.announcement_id = a.id and r.user_id = p.id
  where a.id = p_id and u.email_confirmed_at is not null
  order by u.email;
$$;
revoke all on function private.announcement_recipients(uuid) from public, anon, authenticated, service_role;
comment on function private.announcement_recipients(uuid) is 'El correo de cada cuenta a la que va un aviso, y cuándo lo leyó en la app. Solo a mano, desde el editor SQL.';
