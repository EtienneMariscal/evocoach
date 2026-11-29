-- T1.4 · Migración 003: invitaciones y vínculo profesional-cliente (1:1), con RLS.
--
-- Incluye las políticas de la migración 002 que dependían de este vínculo: el profesional lee el perfil de sus
-- clientes con vínculo activo y el cliente lee el perfil profesional de su profesional. Solo el vínculo
-- `active` da acceso: uno `pending` o `ended` no.
--
-- Todo se escribe por RPC (T1.11): la API solo lee. La RPC genera el código de la invitación (no lo elige el
-- cliente de la API), la canjea y crea o termina el vínculo, con limitación de intentos. Debe canjear primero la
-- invitación (`status = 'redeemed'`, `redeemed_by`) y crear después el vínculo: la clave foránea compuesta de
-- client_links lo exige.
--
-- Del plan quedan fuera `checkin_template_id` y `checkin_weekday` de client_links: dependen de la tabla de
-- plantillas de check-in y las añade la migración 007 (T1.8).
--
-- Pendiente para T9.4 (borrado de cuenta), que debe decidirlo antes de tocar estas tablas:
--   * `deleted_at` (periodo de gracia) no revoca el acceso: mientras dure, el profesional sigue leyendo al cliente.
--     Hay que terminar los vínculos al pedir el borrado o exigir `deleted_at is null` en las funciones de abajo.
--   * `client_links.professional_id` borra en cascada: si se borra al profesional, desaparecen sus vínculos. El plan
--     (§4.7) habla de "cerrar los vínculos" y de conservar los planes anonimizados.

-- 1. invitations ----------------------------------------------------------------------------------------------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  -- Solo un profesional crea invitaciones (clave foránea a professional_profiles).
  professional_id uuid not null references public.professional_profiles (user_id) on delete cascade,
  -- 8 caracteres en base 32 de Crockford (sin I, L, O ni U). La RPC create_invitation los genera al azar.
  code text not null,
  status public.invitation_status not null default 'pending',
  expires_at timestamptz not null default now() + interval '7 days',
  -- Si el cliente se borra, la invitación canjeada se conserva sin canjeador.
  redeemed_by uuid references public.profiles (id) on delete set null,
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invitations_code_key unique (code),
  -- Destino de la clave foránea compuesta de client_links: una invitación canjeada por este cliente y de este profesional.
  constraint invitations_id_party_key unique (id, professional_id, redeemed_by),
  constraint invitations_code_format check (code ~ '^[0-9A-HJKMNP-TV-Z]{8}$'),
  constraint invitations_expires_after_creation check (expires_at > created_at),
  constraint invitations_redeemed_consistent check (
    (status = 'redeemed') = (redeemed_at is not null) and (redeemed_by is null or status = 'redeemed')
  ),
  constraint invitations_not_self_redeemed check (redeemed_by is distinct from professional_id)
);
comment on table public.invitations is 'Invitaciones de un profesional a un cliente. Se crean y se canjean por RPC.';

create index invitations_professional_status_idx on public.invitations (professional_id, status);

alter table public.invitations enable row level security;

grant select on public.invitations to authenticated;

create policy invitations_select_own on public.invitations
  for select to authenticated
  using (professional_id = (select auth.uid()));

-- 2. client_links ---------------------------------------------------------------------------------------------
create table public.client_links (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professional_profiles (user_id) on delete cascade,
  client_id uuid not null,
  -- Fija el rol del cliente: la clave foránea compuesta exige un perfil con rol 'client' (como en la migración 002).
  client_role public.user_role not null default 'client' check (client_role = 'client'),
  status public.link_status not null,
  -- Una invitación da lugar a un solo vínculo, y tiene que ser de este profesional y estar canjeada por este
  -- cliente. Si la invitación se borra, el vínculo sigue (solo se anula `invitation_id`).
  invitation_id uuid unique,
  started_at timestamptz,
  ended_at timestamptz,
  -- Quién terminó el vínculo: una de las dos partes (nulo si no se sabe o si esa cuenta se borró).
  ended_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint client_links_client_fkey foreign key (client_id, client_role)
    references public.profiles (id, role) on delete cascade,
  constraint client_links_invitation_fkey foreign key (invitation_id, professional_id, client_id)
    references public.invitations (id, professional_id, redeemed_by) on delete set null (invitation_id),
  constraint client_links_status_dates check (
    (status = 'ended') = (ended_at is not null)
    and (status <> 'active' or started_at is not null)
    and (status <> 'pending' or started_at is null)
    and (ended_at is null or started_at is null or ended_at >= started_at)
  ),
  constraint client_links_ended_by_party check (
    ended_by is null or (status = 'ended' and ended_by in (professional_id, client_id))
  )
);
comment on table public.client_links is 'Vínculo entre un profesional y un cliente. Un cliente tiene como mucho uno abierto (no terminado).';

-- Aquí vive el 1:1: un cliente solo puede tener un vínculo abierto. Para pasar a N:M se elimina este índice.
-- `<> 'ended'` (y no `in ('pending', 'active')`) para que un estado nuevo del enum quede dentro de la regla.
create unique index client_links_one_open_per_client on public.client_links (client_id)
  where status <> 'ended';

create index client_links_professional_status_idx on public.client_links (professional_id, status);
-- Las consultas del cliente por `client_id` (política de lectura, cascada de la clave foránea compuesta) no pueden
-- usar el índice parcial de arriba, que solo cubre los vínculos abiertos.
create index client_links_client_idx on public.client_links (client_id, client_role);

-- Las partes y el inicio no cambian, y `ended` es terminal: quien tenga permiso de escritura (la RPC, `service_role`,
-- un error futuro) no puede reabrir un vínculo terminado ni pasarlo a otro profesional o cliente. Solo se permiten
-- pending → active, pending → ended y active → ended. Los únicos cambios admitidos fuera de eso son los que hacen
-- las claves foráneas `on delete set null` (`invitation_id` o `ended_by` pasan a nulo).
create function private.protect_client_link() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.professional_id is distinct from old.professional_id
    or new.client_id is distinct from old.client_id
    or new.client_role is distinct from old.client_role then
    raise exception 'link parties are immutable' using errcode = '42501';
  end if;
  if new.invitation_id is distinct from old.invitation_id and new.invitation_id is not null then
    raise exception 'link invitation is immutable' using errcode = '42501';
  end if;
  if old.started_at is not null and new.started_at is distinct from old.started_at then
    raise exception 'link start is immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'pending' and new.status in ('active', 'ended'))
    or (old.status = 'active' and new.status = 'ended')
  ) then
    raise exception 'invalid link status transition' using errcode = '42501';
  end if;
  if old.status = 'ended' and (
    new.ended_at is distinct from old.ended_at
    or (new.ended_by is distinct from old.ended_by and new.ended_by is not null)
  ) then
    raise exception 'ended link is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_client_link() from public, anon, authenticated;

create trigger client_links_protect
before update on public.client_links
for each row execute function private.protect_client_link();

alter table public.client_links enable row level security;

grant select on public.client_links to authenticated;

create policy client_links_select_own on public.client_links
  for select to authenticated
  using (professional_id = (select auth.uid()) or client_id = (select auth.uid()));

-- 3. Funciones auxiliares para las políticas ------------------------------------------------------------------
-- SECURITY DEFINER para que las políticas de otras tablas no dependan de las de client_links; viven en `private`
-- y solo las ejecuta `authenticated`. Todas miran solo vínculos activos y al usuario actual. Las dos `my_*_ids`
-- devuelven un conjunto: usadas como `col in (select private.my_client_ids())` el planificador lo evalúa una vez
-- por consulta y no una vez por fila, y pasar a N:M solo cambia estas funciones.

-- Clientes con vínculo activo del usuario actual (si es su profesional).
create function private.my_client_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.client_id
  from public.client_links l
  where l.professional_id = (select auth.uid()) and l.status = 'active';
$$;
revoke all on function private.my_client_ids() from public, anon;
grant execute on function private.my_client_ids() to authenticated;

-- Profesionales con vínculo activo del usuario actual (si es su cliente).
create function private.my_professional_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.professional_id
  from public.client_links l
  where l.client_id = (select auth.uid()) and l.status = 'active';
$$;
revoke all on function private.my_professional_ids() from public, anon;
grant execute on function private.my_professional_ids() to authenticated;

-- ¿Es el usuario actual el profesional del cliente `p_client` (vínculo activo)? Para RPC y comprobaciones de una
-- sola fila; las políticas usan my_client_ids().
create function private.is_pro_of(p_client uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.client_links l
    where l.client_id = p_client
      and l.professional_id = (select auth.uid())
      and l.status = 'active'
  );
$$;
revoke all on function private.is_pro_of(uuid) from public, anon;
grant execute on function private.is_pro_of(uuid) to authenticated;

-- 4. Políticas de lectura entre vinculados (tablas de la migración 002) ----------------------------------------
create policy profiles_select_linked_client on public.profiles
  for select to authenticated
  using (id in (select private.my_client_ids()));

create policy client_profiles_select_linked on public.client_profiles
  for select to authenticated
  using (user_id in (select private.my_client_ids()));

create policy professional_profiles_select_linked on public.professional_profiles
  for select to authenticated
  using (user_id in (select private.my_professional_ids()));
