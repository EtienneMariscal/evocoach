-- T1.5 · Migración 004: catálogo de alimentos y ejercicios (foods, food_portions, exercises), con índices de
-- búsqueda y RLS.
--
-- Cada alimento y cada ejercicio es global (`owner_id` nulo: catálogo semilla que carga `service_role`, T4.4 y T4.5) o
-- de un profesional (`source = 'custom'`). Quién hace qué (los GRANT por columna lo hacen cumplir; RLS decide qué filas):
--   * Profesional: lee el catálogo global y lo suyo; crea, edita, archiva y borra lo suyo. No puede cambiar de dueño ni de
--     origen una fila, ni crear catálogo global.
--   * Cliente y usuario sin rol: no leen nada del catálogo. Los planes guardan copias (nombre y macros) de lo que usan
--     (plan §4.1 y §7.2, minimización), así que el cliente no necesita leer estas tablas. El plan §4.4 le daba lectura del
--     catálogo global y de los ejercicios de su plan: no entra aquí. Si el cliente ha de ver las instrucciones o el
--     vídeo de un ejercicio de su plan, esa política (`can_view_exercise`) llega con la migración 005 (T1.6), cuando
--     existan los planes.
--   * service_role: carga y actualiza el catálogo global (select, insert, update). No borra alimentos ni ejercicios: los
--     archiva con `archived_at`. Sí borra raciones, que no se archivan: así una recarga idempotente retira las que la
--     fuente ya no trae.
--
-- Un alimento archivado sigue visible: los planes que ya lo usan lo resuelven; la interfaz lo oculta de las búsquedas.
-- Cuando se borre a un profesional (T9.4), sus alimentos y ejercicios propios se borran en cascada; los planes
-- conservan sus copias (la clave foránea de los ítems será `on delete set null`).
--
-- Búsqueda tolerante a acentos: `private.search_key(texto)` = `unaccent(lower(texto))`. Un índice trigram sobre
-- `search_key(name)` sirve a `ilike '%…%'`; la consulta debe usar la misma expresión en ambos lados:
--   where private.search_key(name) ilike '%' || private.search_key($1) || '%'
-- La RPC de búsqueda (T4.2) lo hará así, para que la normalización no dependa del cliente.
--
-- OJO: bajo RLS el planificador NO usa ese índice (comprobado con EXPLAIN como `authenticated` y 20 000 filas: Seq Scan
-- con `ilike`, `like` y `%`). Los operadores de texto no son `leakproof`, así que Postgres no los adelanta a la política.
-- Sí lo usa con un rol que se salta la RLS. Por eso la búsqueda de T4.2 tiene que ser una RPC SECURITY DEFINER (en
-- `public`, EXECUTE solo para `authenticated`) que aplique a mano la visibilidad (`my_role() = 'professional'` y
-- `owner_id is null or owner_id = auth.uid()`), acote el `limit` y escape `%`, `_` y `` del texto buscado. Las
-- consultas directas por REST (listar lo propio, abrir un alimento por id) no necesitan el índice.

-- 1. Función de búsqueda --------------------------------------------------------------------------------------
-- `unaccent` es STABLE (depende del diccionario) y no se puede usar en un índice: esta envoltura, que fija el
-- diccionario por su nombre calificado, es IMMUTABLE. Es SECURITY DEFINER para no depender de los permisos de cada rol
-- sobre el esquema `extensions`, y solo transforma texto. Los roles que escriben en las tablas necesitan EXECUTE, porque
-- Postgres la ejecuta al mantener el índice.
create function private.search_key(p_text text) returns text
language sql
immutable
strict
parallel safe
security definer
set search_path = ''
as $$
  select extensions.unaccent('extensions.unaccent'::pg_catalog.regdictionary, pg_catalog.lower(p_text));
$$;
revoke all on function private.search_key(text) from public, anon;
grant execute on function private.search_key(text) to authenticated, service_role;

-- ¿Tiene el texto algún carácter visible? Rechaza el texto vacío, los espacios (también NBSP, el ideográfico y los de
-- ancho especial) y los caracteres invisibles, de formato o de dirección del texto (cero ancho, marcas bidi, guion
-- blando, relleno hangul, braille en blanco...): un nombre así acabaría en pantalla como un hueco o con el texto
-- invertido. Los CHECK de abajo la usan; los roles que escriben necesitan EXECUTE.
create function private.is_visible_text(p_text text) returns boolean
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select p_text operator(pg_catalog.~) '[^[:space:] ­͏؜ ᠎ -‏ -  -⁤⁦-⁩⠀　ㅤ﻿ﾠ]';
$$;
revoke all on function private.is_visible_text(text) from public, anon;
grant execute on function private.is_visible_text(text) to authenticated, service_role;

-- 2. foods ----------------------------------------------------------------------------------------------------
create table public.foods (
  id uuid primary key default gen_random_uuid(),
  -- Nulo = catálogo global. Si el profesional se borra, se borran sus alimentos.
  owner_id uuid references public.professional_profiles (user_id) on delete cascade,
  name text not null,
  brand text,
  kcal_100g numeric(6, 2) not null,
  protein_100g numeric(5, 2) not null,
  carbs_100g numeric(5, 2) not null,
  fat_100g numeric(5, 2) not null,
  fiber_100g numeric(5, 2),
  -- Texto y no enum: añadir una fuente nueva no exige tocar un tipo.
  source text not null default 'custom',
  -- Identificador en la fuente. Los alimentos del catálogo lo llevan siempre (la carga es idempotente) y los propios nunca.
  source_ref text,
  locale text not null default 'es-ES',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint foods_name_valid check (char_length(name) between 1 and 200 and private.is_visible_text(name)),
  constraint foods_brand_valid check (brand is null or (char_length(brand) between 1 and 100 and private.is_visible_text(brand))),
  constraint foods_kcal_range check (kcal_100g between 0 and 1000),
  constraint foods_macros_range check (
    protein_100g between 0 and 100 and carbs_100g between 0 and 100 and fat_100g between 0 and 100
  ),
  -- Plausibilidad (caza erratas como 60 + 50 + 20): 100 g de alimento no pesan más; 1 g de margen por los redondeos.
  constraint foods_macros_sum_plausible check (protein_100g + carbs_100g + fat_100g <= 101),
  constraint foods_fiber_range check (fiber_100g is null or fiber_100g between 0 and 100),
  constraint foods_source_valid check (source in ('bedca', 'off', 'custom')),
  -- Un alimento propio tiene dueño y los del catálogo no.
  constraint foods_owner_matches_source check ((owner_id is null) = (source <> 'custom')),
  constraint foods_source_ref_matches_source check ((source = 'custom') = (source_ref is null)),
  constraint foods_source_ref_length check (source_ref is null or char_length(source_ref) between 1 and 100),
  constraint foods_locale_format check (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$')
);
comment on table public.foods is 'Alimentos con macros por 100 g: catálogo global (owner_id nulo) o propios de un profesional.';

create unique index foods_source_ref_key on public.foods (source, source_ref) where source_ref is not null;
create index foods_owner_idx on public.foods (owner_id) where owner_id is not null;
create index foods_name_search_idx on public.foods using gin (private.search_key(name) extensions.gin_trgm_ops);

create trigger foods_set_updated_at
before update on public.foods
for each row execute function private.set_updated_at();

alter table public.foods enable row level security;

grant select, delete on public.foods to authenticated;
grant insert (owner_id, name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, locale)
  on public.foods to authenticated;
grant update (name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, locale, archived_at)
  on public.foods to authenticated;
grant select, insert, update on public.foods to service_role;

create policy foods_select_visible on public.foods
  for select to authenticated
  using (owner_id = (select auth.uid()) or (owner_id is null and (select private.my_role()) = 'professional'));

create policy foods_insert_own on public.foods
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy foods_update_own on public.foods
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy foods_delete_own on public.foods
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- 3. food_portions --------------------------------------------------------------------------------------------
-- Raciones de un alimento ("1 cucharada = 15 g"). El acceso se deduce del alimento: la subconsulta a foods pasa por su
-- RLS, así que se ven las raciones de lo que se ve y se escriben las de lo propio.
create table public.food_portions (
  id uuid primary key default gen_random_uuid(),
  food_id uuid not null references public.foods (id) on delete cascade,
  label text not null,
  grams numeric(7, 2) not null,
  created_at timestamptz not null default now(),
  constraint food_portions_label_valid check (char_length(label) between 1 and 60 and private.is_visible_text(label)),
  constraint food_portions_grams_range check (grams > 0 and grams <= 5000),
  -- También sirve de índice por food_id.
  constraint food_portions_food_label_key unique (food_id, label)
);
comment on table public.food_portions is 'Raciones de un alimento (etiqueta y gramos). Los permisos se deducen del alimento.';

alter table public.food_portions enable row level security;

grant select, delete on public.food_portions to authenticated;
grant insert (food_id, label, grams) on public.food_portions to authenticated;
grant update (label, grams) on public.food_portions to authenticated;
grant select, insert, update, delete on public.food_portions to service_role;

create policy food_portions_select_visible on public.food_portions
  for select to authenticated
  using (exists (select 1 from public.foods f where f.id = food_portions.food_id));

create policy food_portions_insert_own on public.food_portions
  for insert to authenticated
  with check (exists (select 1 from public.foods f where f.id = food_portions.food_id and f.owner_id = (select auth.uid())));

create policy food_portions_update_own on public.food_portions
  for update to authenticated
  using (exists (select 1 from public.foods f where f.id = food_portions.food_id and f.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.foods f where f.id = food_portions.food_id and f.owner_id = (select auth.uid())));

create policy food_portions_delete_own on public.food_portions
  for delete to authenticated
  using (exists (select 1 from public.foods f where f.id = food_portions.food_id and f.owner_id = (select auth.uid())));

-- 4. exercises ------------------------------------------------------------------------------------------------
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  -- Nulo = catálogo global. Si el profesional se borra, se borran sus ejercicios.
  owner_id uuid references public.professional_profiles (user_id) on delete cascade,
  name text not null,
  muscle_group text,
  equipment text,
  instructions text,
  -- Enlace a un vídeo externo; solo https. La app no sube vídeo.
  video_url text,
  source text not null default 'custom',
  -- Como en foods: lo llevan los ejercicios del catálogo y no los propios. No estaba en el plan; hace idempotente la carga.
  source_ref text,
  locale text not null default 'es-ES',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exercises_name_valid check (char_length(name) between 1 and 200 and private.is_visible_text(name)),
  constraint exercises_muscle_group_valid check (muscle_group is null or (char_length(muscle_group) between 1 and 60 and private.is_visible_text(muscle_group))),
  constraint exercises_equipment_valid check (equipment is null or (char_length(equipment) between 1 and 60 and private.is_visible_text(equipment))),
  constraint exercises_instructions_length check (instructions is null or char_length(instructions) between 1 and 4000),
  -- Solo https, con un dominio ASCII (con al menos un punto, sin usuario@ ni barra invertida: nada de
  -- `https://youtube.com@otro.example`), puerto opcional y ruta de ASCII imprimible (lo demás va codificado con %).
  constraint exercises_video_url_https check (
    video_url is null or (
      char_length(video_url) <= 500
      and video_url ~ '^https://[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#][!-~]*)?$'
    )
  ),
  constraint exercises_source_valid check (source in ('seed', 'custom')),
  constraint exercises_owner_matches_source check ((owner_id is null) = (source <> 'custom')),
  constraint exercises_source_ref_matches_source check ((source = 'custom') = (source_ref is null)),
  constraint exercises_source_ref_length check (source_ref is null or char_length(source_ref) between 1 and 100),
  constraint exercises_locale_format check (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$')
);
comment on table public.exercises is 'Ejercicios: catálogo global (owner_id nulo) o propios de un profesional.';

create unique index exercises_source_ref_key on public.exercises (source, source_ref) where source_ref is not null;
create index exercises_owner_idx on public.exercises (owner_id) where owner_id is not null;
create index exercises_name_search_idx on public.exercises using gin (private.search_key(name) extensions.gin_trgm_ops);

create trigger exercises_set_updated_at
before update on public.exercises
for each row execute function private.set_updated_at();

alter table public.exercises enable row level security;

grant select, delete on public.exercises to authenticated;
grant insert (owner_id, name, muscle_group, equipment, instructions, video_url, locale)
  on public.exercises to authenticated;
grant update (name, muscle_group, equipment, instructions, video_url, locale, archived_at)
  on public.exercises to authenticated;
grant select, insert, update on public.exercises to service_role;

create policy exercises_select_visible on public.exercises
  for select to authenticated
  using (owner_id = (select auth.uid()) or (owner_id is null and (select private.my_role()) = 'professional'));

create policy exercises_insert_own on public.exercises
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy exercises_update_own on public.exercises
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy exercises_delete_own on public.exercises
  for delete to authenticated
  using (owner_id = (select auth.uid()));
