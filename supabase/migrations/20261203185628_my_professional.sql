-- T3.3 · Migración 014: el profesional del cliente.
--
-- El cliente puede leer su vínculo (`client_links_select_own`) y el perfil profesional de su profesional
-- (`professional_profiles_select_linked`), pero NO su perfil (`profiles`): el nombre llega por RPC, como en
-- `preview_invitation`, para no abrirle el resto de la fila (zona horaria, idioma, avatar). Esta RPC lo da, y con él el id del
-- vínculo: el cliente lo necesita para terminarlo (`end_link`, T3.5) sin leer `client_links`.
--
--   my_professional()   cliente   su profesional con vínculo activo: {link_id, started_at, professional: {…}}, o null si no tiene
--
-- Dos capas, como las demás RPC (ADR 0012): `public.my_professional` (SECURITY INVOKER, una sola sentencia, EXECUTE solo para
-- `authenticated`) y `private.my_professional` (SECURITY DEFINER con `search_path` vacío, en un esquema que la API no expone).
-- Solo mira al usuario actual y solo vínculos activos: terminado el vínculo, el nombre deja de verse al instante, como el
-- resto del acceso (migración 003). Cualquier otro usuario (un profesional, alguien sin rol) recibe null: no tiene profesional.
-- No cuenta como intento del limitador: no recibe ningún código ni deja adivinar nada.

create function private.my_professional() returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'link_id', l.id,
    'started_at', l.started_at,
    'professional', jsonb_build_object(
      'full_name', pr.full_name, 'business_name', pp.business_name, 'specialties', pp.specialties
    )
  )
  from public.client_links l
  join public.professional_profiles pp on pp.user_id = l.professional_id
  join public.profiles pr on pr.id = l.professional_id
  where l.client_id = (select auth.uid()) and l.status = 'active';
$$;
revoke all on function private.my_professional() from public, anon;
grant execute on function private.my_professional() to authenticated;

create function public.my_professional() returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.my_professional();
$$;
revoke all on function public.my_professional() from public, anon;
grant execute on function public.my_professional() to authenticated;
comment on function public.my_professional() is
  'El profesional con vínculo activo del cliente actual: {link_id, started_at, professional: {full_name, business_name, specialties}}, o null si no tiene.';
