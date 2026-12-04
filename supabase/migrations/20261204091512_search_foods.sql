-- T4.2 · Migración 015: búsqueda de alimentos.
--
-- La migración 004 deja dicho por qué la búsqueda no puede ser una consulta directa a `foods`: bajo RLS el planificador no usa el
-- índice trigram (los operadores de texto no son `leakproof`) y recorre la tabla entera. Esta RPC lo resuelve como allí se
-- anunció: una función SECURITY DEFINER que aplica a mano la misma visibilidad que la política `foods_select_visible` y deja
-- que el índice trabaje.
--
--   search_foods(p_query, p_limit)   profesional   alimentos del catálogo global y propios que coinciden con el texto
--
-- Dos capas, como las demás RPC (ADR 0012): `public.search_foods` (SECURITY INVOKER, una sola sentencia, EXECUTE solo para
-- `authenticated`) y `private.search_foods` (SECURITY DEFINER con `search_path` vacío, en un esquema que la API no expone).
--
-- Quién ve qué (igual que `foods_select_visible`): solo un profesional, y de él el catálogo global (`owner_id` nulo) y lo suyo;
-- jamás lo de otro profesional. Un cliente o un usuario sin rol recibe una lista vacía, no un error: no hay nada que decirle.
-- Los alimentos archivados no salen (la migración 004: «la interfaz los oculta de las búsquedas»).
--
-- Cómo busca:
--   * Sin tildes ni mayúsculas, con `private.search_key` en los dos lados (la misma expresión que el índice).
--   * Por palabras, en cualquier orden: «pechuga pollo» encuentra «Pollo, pechuga». Hasta 8 palabras; la más larga (la más
--     selectiva) guía el índice y las demás filtran lo que queda.
--   * `%`, `_` y `\` del texto buscado se escapan: «100%» busca ese texto, no «cualquier cosa».
--   * Un texto vacío (o solo espacios) devuelve los primeros alimentos visibles: es el modo «navegar» de la pantalla.
--   * Busca en el nombre. La marca no está en el índice: buscar por marca pediría otro índice (se verá si hace falta).
--
-- Orden: primero los que EMPIEZAN por la primera palabra escrita, luego los propios del profesional antes que los del catálogo, y
-- a igualdad por nombre (sin tildes). El tope es de 50 por defecto y de 100 como máximo: la pantalla enseña «hay más» si se llega
-- al tope y la persona afina el texto (la paginación por claves no compensa con un catálogo de miles de filas).
--
-- No cuenta como intento del limitador: no recibe códigos ni deja adivinar nada, y solo lee lo que la política ya deja leer.

create function private.search_foods(p_query text, p_limit integer)
returns table (
  id uuid,
  name text,
  brand text,
  kcal_100g numeric,
  protein_100g numeric,
  carbs_100g numeric,
  fat_100g numeric,
  fiber_100g numeric,
  source text,
  is_own boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_words text[];
  v_prefix text;
  v_first text;
  v_rest text[];
begin
  if private.my_role() is distinct from 'professional' then
    return;
  end if;

  -- Las palabras del texto, sin tildes ni mayúsculas y con `\`, `%` y `_` escapados (el escape por defecto de `like`).
  select coalesce(array_agg(replace(replace(replace(u.w, '\', '\\'), '%', '\%'), '_', '\_') order by u.n), '{}')
  into v_words
  from (
    select t.w, t.n
    from unnest(regexp_split_to_array(btrim(private.search_key(left(coalesce(p_query, ''), 100))), '\s+'))
      with ordinality as t(w, n)
    where t.w <> ''
    order by t.n
    limit 8
  ) u;

  v_prefix := v_words[1];
  select t.w into v_first from unnest(v_words) with ordinality as t(w, n) order by length(t.w) desc, t.n limit 1;
  v_rest := array_remove(v_words, v_first);

  return query
  select f.id, f.name, f.brand, f.kcal_100g, f.protein_100g, f.carbs_100g, f.fat_100g, f.fiber_100g, f.source,
    f.owner_id is not null
  from public.foods f
  where f.archived_at is null
    and (f.owner_id is null or f.owner_id = (select auth.uid()))
    and (v_first is null or private.search_key(f.name) like '%' || v_first || '%')
    and not exists (
      select 1 from unnest(v_rest) as r(w) where private.search_key(f.name) not like '%' || r.w || '%'
    )
  order by
    coalesce(private.search_key(f.name) like v_prefix || '%', false) desc,
    f.owner_id is not null desc,
    private.search_key(f.name),
    f.id
  limit v_limit;
end;
$$;
revoke all on function private.search_foods(text, integer) from public, anon;
grant execute on function private.search_foods(text, integer) to authenticated;

create function public.search_foods(p_query text default '', p_limit integer default 50)
returns table (
  id uuid,
  name text,
  brand text,
  kcal_100g numeric,
  protein_100g numeric,
  carbs_100g numeric,
  fat_100g numeric,
  fiber_100g numeric,
  source text,
  is_own boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.search_foods(p_query, p_limit);
$$;
revoke all on function public.search_foods(text, integer) from public, anon;
grant execute on function public.search_foods(text, integer) to authenticated;
comment on function public.search_foods(text, integer) is
  'Alimentos visibles del profesional (catálogo global y propios, sin archivados) que contienen todas las palabras del texto, sin tildes ni mayúsculas: id, name, brand, macros por 100 g, source, is_own. Empiezan antes los que arrancan por la primera palabra y los propios. Tope 50 (máximo 100).';
