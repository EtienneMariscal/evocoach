-- Migración 004 (T1.5): catálogo de alimentos y ejercicios (foods, food_portions, exercises) con índices de búsqueda y RLS.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de
-- esta prueba (catálogo global, alimentos, raciones y ejercicios de pro-a, pro-b y pro-sin-vínculo) se monta aquí.
-- Todo se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(208);

-- Texto de EXPLAIN de una consulta (para comprobar que usa un índice)
create function pg_temp.plan_of(p_sql text) returns text
language plpgsql
as $f$
declare
  r record;
  v_plan text := '';
begin
  for r in execute 'explain ' || p_sql loop
    v_plan := v_plan || r."QUERY PLAN" || E'\n';
  end loop;
  return v_plan;
end;
$f$;

-- Montaje (como postgres) -------------------------------------------------------------------------------------
select pg_temp.setup_actors();
-- La semilla de ejercicios (migración 016) no es parte de lo que prueba este fichero: se cuentan solo sus propios ejercicios.
delete from public.exercises where source = 'seed';

insert into public.foods (id, owner_id, name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, source_ref)
values
  ('f0000000-0000-4000-8000-000000000001', null, 'Pechuga de pollo', null, 110, 23, 0, 1.5, null, 'bedca', 'B001'),
  ('f0000000-0000-4000-8000-000000000002', null, 'Plátano', 'Granel', 89, 1.1, 22.8, 0.3, 2.6, 'off', 'O001'),
  ('f0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Receta de pro-a', null, 150, 10, 15, 5, null, 'custom', null),
  ('f0000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'Receta de pro-b', null, 200, 12, 20, 8, null, 'custom', null),
  ('f0000000-0000-4000-8000-000000000031', '33333333-3333-4333-8333-333333333333', 'Receta sin vínculo', null, 120, 8, 10, 4, null, 'custom', null);

insert into public.food_portions (id, food_id, label, grams)
values
  ('90000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', '1 filete', 120),
  ('90000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000011', '1 ración', 200),
  ('90000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000021', '1 ración', 250);

insert into public.exercises (id, owner_id, name, muscle_group, equipment, instructions, video_url, source, source_ref)
values
  ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla', 'piernas', 'barra', 'Baja controlando el movimiento.', 'https://example.com/sentadilla', 'seed', 'S001'),
  ('e0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Press propio de pro-a', null, null, null, null, 'custom', null),
  ('e0000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'Press propio de pro-b', null, null, null, null, 'custom', null);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_table('public', 'foods', 'existe foods');
select has_table('public', 'food_portions', 'existe food_portions');
select has_table('public', 'exercises', 'existe exercises');

select ok((select relrowsecurity from pg_class where oid = 'public.foods'::regclass), 'RLS activado en foods');
select ok((select relrowsecurity from pg_class where oid = 'public.food_portions'::regclass), 'RLS activado en food_portions');
select ok((select relrowsecurity from pg_class where oid = 'public.exercises'::regclass), 'RLS activado en exercises');

select table_privs_are('public', 'foods', 'anon', array[]::text[], 'anon no tiene permisos en foods');
select table_privs_are('public', 'food_portions', 'anon', array[]::text[], 'anon no tiene permisos en food_portions');
select table_privs_are('public', 'exercises', 'anon', array[]::text[], 'anon no tiene permisos en exercises');
select table_privs_are('public', 'foods', 'authenticated', array['DELETE', 'SELECT'], 'foods: authenticated lee y borra (insertar y editar, solo por columnas)');
select table_privs_are('public', 'food_portions', 'authenticated', array['DELETE', 'SELECT'], 'food_portions: authenticated lee y borra (insertar y editar, solo por columnas)');
select table_privs_are('public', 'exercises', 'authenticated', array['DELETE', 'SELECT'], 'exercises: authenticated lee y borra (insertar y editar, solo por columnas)');
select table_privs_are('public', 'foods', 'service_role', array['INSERT', 'SELECT', 'UPDATE'], 'foods: service_role carga y actualiza el catálogo, no borra');
select table_privs_are('public', 'food_portions', 'service_role', array['DELETE', 'INSERT', 'SELECT', 'UPDATE'], 'food_portions: service_role carga, actualiza y borra (las raciones no se archivan)');
select table_privs_are('public', 'exercises', 'service_role', array['INSERT', 'SELECT', 'UPDATE'], 'exercises: service_role carga y actualiza, no borra');

-- Lista cerrada de permisos por columna: el profesional no elige id, origen ni referencia, ni cambia de dueño una fila.
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default",
           column_name::text collate "default", privilege_type::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public' and table_name in ('foods', 'food_portions', 'exercises')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3, 4
  $$,
  $$
    select g::text collate "default", t::text collate "default", c::text collate "default", p::text collate "default"
    from (
      select v.g, col.table_name::text as t, col.column_name::text as c, v.p
      from information_schema.columns col
      cross join (values
        ('authenticated', 'SELECT'), ('service_role', 'SELECT'), ('service_role', 'INSERT'), ('service_role', 'UPDATE')
      ) as v(g, p)
      where col.table_schema = 'public' and col.table_name in ('foods', 'food_portions', 'exercises')
      union all
      select 'authenticated', i.t, i.c, 'INSERT' from (values
        ('foods', 'owner_id'), ('foods', 'name'), ('foods', 'brand'), ('foods', 'kcal_100g'), ('foods', 'protein_100g'),
        ('foods', 'carbs_100g'), ('foods', 'fat_100g'), ('foods', 'fiber_100g'), ('foods', 'locale'),
        ('food_portions', 'food_id'), ('food_portions', 'label'), ('food_portions', 'grams'),
        ('exercises', 'owner_id'), ('exercises', 'name'), ('exercises', 'muscle_group'), ('exercises', 'equipment'),
        ('exercises', 'instructions'), ('exercises', 'video_url'), ('exercises', 'locale')
      ) as i(t, c)
      union all
      select 'authenticated', u.t, u.c, 'UPDATE' from (values
        ('foods', 'name'), ('foods', 'brand'), ('foods', 'kcal_100g'), ('foods', 'protein_100g'), ('foods', 'carbs_100g'),
        ('foods', 'fat_100g'), ('foods', 'fiber_100g'), ('foods', 'locale'), ('foods', 'archived_at'),
        ('food_portions', 'label'), ('food_portions', 'grams'),
        ('exercises', 'name'), ('exercises', 'muscle_group'), ('exercises', 'equipment'), ('exercises', 'instructions'),
        ('exercises', 'video_url'), ('exercises', 'locale'), ('exercises', 'archived_at')
      ) as u(t, c)
    ) as x
    order by 1, 2, 3, 4
  $$,
  'permisos por columna del catálogo: lista cerrada'
);

-- Conjunto cerrado de políticas: una política permisiva de más se detecta aquí
select policies_are('public', 'foods', array['foods_select_visible', 'foods_insert_own', 'foods_update_own', 'foods_delete_own'], 'políticas de foods');
select policies_are('public', 'food_portions', array['food_portions_select_visible', 'food_portions_insert_own', 'food_portions_update_own', 'food_portions_delete_own'], 'políticas de food_portions');
-- exercises_select_plan_client llega con la migración 005 (el cliente lee los ejercicios de sus planes; se prueba en 005_plans)
select policies_are('public', 'exercises', array['exercises_select_visible', 'exercises_insert_own', 'exercises_update_own', 'exercises_delete_own', 'exercises_select_plan_client'], 'políticas de exercises');

-- La función de búsqueda
select results_eq(
  $$
    select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in ('search_key', 'is_visible_text')
    order by 1
  $$,
  $$ values ('is_visible_text', false, true, true), ('search_key', false, true, true) $$,
  'EXECUTE de search_key e is_visible_text: authenticated y service_role (las ejecutan al escribir), anon no'
);
select results_eq(
  $$
    select prosecdef, provolatile::text collate "default", proisstrict, proparallel::text collate "default",
           array_to_string(proconfig, ',')::text collate "default"
    from pg_proc where oid = 'private.search_key(text)'::regprocedure
  $$,
  $$ values (true, 'i', true, 's', 'search_path=""') $$,
  'private.search_key: SECURITY DEFINER, IMMUTABLE, STRICT, PARALLEL SAFE y search_path vacío'
);
select results_eq(
  $$
    select prosecdef, provolatile::text collate "default", proisstrict, proparallel::text collate "default",
           array_to_string(proconfig, ',')::text collate "default"
    from pg_proc where oid = 'private.is_visible_text(text)'::regprocedure
  $$,
  $$ values (false, 'i', true, 's', 'search_path=""') $$,
  'private.is_visible_text: no es SECURITY DEFINER, es IMMUTABLE, STRICT, PARALLEL SAFE y con search_path vacío'
);
select is(private.search_key('PLÁTANO'), 'platano', 'search_key: minúsculas y sin acentos');
select is(private.search_key('Ñandú con Cañón'), 'nandu con canon', 'search_key: también la ñ y la diéresis');
select is(private.search_key(null), null::text, 'search_key: nulo da nulo');

select is(
  (select count(*) from (values ('a'), ('Ñandú'), ('  a  '), ('1'), ('!'), (E'​a​')) as v(t) where private.is_visible_text(t)),
  6::bigint,
  'is_visible_text: aceptan un texto con algún carácter visible, aunque lleve espacios o invisibles alrededor'
);
select is(
  (
    select count(*)
    from (values
      (''), ('   '), (E'\t\n'), (E'​'), (E'‌‍⁠﻿'), (E'‮'), (E'‏'), (E'⁦⁩'),
      (E' '), (E'　'), (E'­'), (E'ㅤ'), (E'⠀'), (E'͏'), (E'؜'), (E' ‮​  ')
    ) as v(t)
    where private.is_visible_text(t)
  ),
  0::bigint,
  'is_visible_text: rechaza vacío, espacios (NBSP e ideográfico incluidos) y caracteres invisibles o bidi'
);
select is(private.is_visible_text(null), null::boolean, 'is_visible_text: nulo da nulo (el CHECK lo deja pasar y NOT NULL lo cubre)');

-- Índices: lista cerrada, y los de búsqueda son GIN trigram sobre search_key
select results_eq(
  $$
    select indexname::text collate "default" from pg_indexes
    where schemaname = 'public' and tablename in ('foods', 'food_portions', 'exercises')
    order by 1
  $$,
  $$
    values
      ('exercises_name_search_idx'), ('exercises_owner_idx'), ('exercises_pkey'), ('exercises_source_ref_key'),
      ('food_portions_food_label_key'), ('food_portions_pkey'),
      ('foods_name_search_idx'), ('foods_owner_idx'), ('foods_pkey'), ('foods_source_ref_key')
  $$,
  'índices del catálogo: lista cerrada'
);
select is(
  (
    select count(*) from pg_indexes
    where indexname in ('foods_name_search_idx', 'exercises_name_search_idx')
      and indexdef ~ 'USING gin \(private\.search_key\(name\) (extensions\.)?gin_trgm_ops\)'
  ),
  2::bigint,
  'los índices de búsqueda son GIN trigram sobre search_key(name)'
);

-- La búsqueda por trigramas puede usar el índice (con pocas filas el planificador prefiere recorrer la tabla: se
-- desactiva). Es como postgres, sin RLS. Con RLS (authenticated) NO lo usa, porque los operadores de texto no son
-- leakproof: por eso la búsqueda de T4.2 será una RPC SECURITY DEFINER (ver la cabecera de la migración).
set local enable_seqscan = off;
select matches(
  pg_temp.plan_of($$ select id from public.foods where private.search_key(name) ilike '%platan%' $$),
  'foods_name_search_idx',
  'la búsqueda de alimentos (sin RLS, como la hará la RPC de T4.2) usa foods_name_search_idx'
);
select matches(
  pg_temp.plan_of($$ select id from public.exercises where private.search_key(name) ilike '%sentad%' $$),
  'exercises_name_search_idx',
  'la búsqueda de ejercicios (sin RLS, como la hará la RPC de T4.2) usa exercises_name_search_idx'
);
reset enable_seqscan;

-- foods: restricciones (como postgres) --------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', '', 1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_name_valid"', 'el nombre no puede estar vacío'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', '   ', 1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_name_valid"', 'el nombre no puede ser solo espacios'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', E'​⁠', 1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_name_valid"', 'el nombre no puede ser solo caracteres invisibles'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', E'‮ ', 1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_name_valid"', 'el nombre no puede ser solo marcas bidi ni espacios duros'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', E'​', 1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_brand_valid"', 'la marca no puede ser solo caracteres invisibles'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', repeat('a', 201), 1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_name_valid"', 'el nombre tiene como mucho 200 caracteres'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', ' ', 1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_brand_valid"', 'la marca, si existe, no puede estar en blanco'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', -1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_kcal_range"', 'las kcal no son negativas'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1000.01, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_kcal_range"', 'las kcal por 100 g no pasan de 1000'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 100.01, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_macros_range"', 'las proteínas por 100 g no pasan de 100'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 1, -0.01, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_macros_range"', 'los hidratos no son negativos'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 1, 1, 100.01) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_macros_range"', 'las grasas por 100 g no pasan de 100'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 40, 40, 40) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_macros_sum_plausible"', 'proteínas, hidratos y grasas no suman más de 100 g (+1 g de margen) por cada 100 g'
);
select lives_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Limite', 1, 60, 40, 1) $$,
  'una suma de 101 g es el límite que se admite'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 60, 40, 1.01) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_macros_sum_plausible"', 'una suma de 101,01 g ya no'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 1, 1, 1, 100.01) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_fiber_range"', 'la fibra por 100 g no pasa de 100'
);
select lives_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g) values ('11111111-1111-4111-8111-111111111111', 'Sin fibra', 0, 0, 0, 0, null) $$,
  'la fibra es opcional y 0 es un valor válido en todo'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref) values (null, 'Ok', 1, 1, 1, 1, 'xyz', 'X1') $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_source_valid"', 'la fuente es bedca, off o custom'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 1, 1, 1, 'bedca', 'B999') $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_owner_matches_source"', 'un alimento del catálogo no tiene dueño'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values (null, 'Ok', 1, 1, 1, 1) $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_owner_matches_source"', 'un alimento propio tiene dueño'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source) values (null, 'Ok', 1, 1, 1, 1, 'off') $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_source_ref_matches_source"', 'un alimento del catálogo lleva referencia de su fuente'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source_ref) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 1, 1, 1, 'X1') $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_source_ref_matches_source"', 'un alimento propio no lleva referencia de fuente'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref) values (null, 'Ok', 1, 1, 1, 1, 'off', '') $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_source_ref_length"', 'la referencia de fuente no está vacía'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, locale) values ('11111111-1111-4111-8111-111111111111', 'Ok', 1, 1, 1, 1, 'es_ES') $$,
  '23514', 'new row for relation "foods" violates check constraint "foods_locale_format"', 'el idioma tiene formato es-ES'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref) values (null, 'Otro', 1, 1, 1, 1, 'bedca', 'B001') $$,
  '23505', 'duplicate key value violates unique constraint "foods_source_ref_key"', 'la referencia es única dentro de su fuente'
);
select lives_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref) values (null, 'Otro', 1, 1, 1, 1, 'off', 'B001') $$,
  'la misma referencia en otra fuente no choca'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('44444444-4444-4444-8444-444444444444', 'Ok', 1, 1, 1, 1) $$,
  '23503', 'insert or update on table "foods" violates foreign key constraint "foods_owner_id_fkey"', 'solo un profesional puede ser dueño de un alimento'
);

-- food_portions: restricciones (como postgres) ------------------------------------------------------------------
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000001', ' ', 10) $$,
  '23514', 'new row for relation "food_portions" violates check constraint "food_portions_label_valid"', 'la etiqueta de la ración no está en blanco'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000001', E'ㅤ', 10) $$,
  '23514', 'new row for relation "food_portions" violates check constraint "food_portions_label_valid"', 'la etiqueta de la ración no puede ser solo caracteres invisibles'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000001', 'cero', 0) $$,
  '23514', 'new row for relation "food_portions" violates check constraint "food_portions_grams_range"', 'una ración pesa más de 0 g'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000001', 'enorme', 5000.01) $$,
  '23514', 'new row for relation "food_portions" violates check constraint "food_portions_grams_range"', 'una ración no pasa de 5000 g'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000001', '1 filete', 100) $$,
  '23505', 'duplicate key value violates unique constraint "food_portions_food_label_key"', 'un alimento no repite la etiqueta de una ración'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-0000000000ff', 'huérfana', 10) $$,
  '23503', 'insert or update on table "food_portions" violates foreign key constraint "food_portions_food_id_fkey"', 'una ración pertenece a un alimento que existe'
);

-- exercises: restricciones (como postgres) ----------------------------------------------------------------------
select throws_ok(
  $$ insert into public.exercises (owner_id, name) values ('11111111-1111-4111-8111-111111111111', '') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_name_valid"', 'el nombre del ejercicio no está vacío'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name) values ('11111111-1111-4111-8111-111111111111', repeat('a', 201)) $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_name_valid"', 'el nombre del ejercicio tiene como mucho 200 caracteres'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, muscle_group) values ('11111111-1111-4111-8111-111111111111', 'Ok', ' ') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_muscle_group_valid"', 'el grupo muscular, si existe, no está en blanco'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name) values ('11111111-1111-4111-8111-111111111111', E'​‮') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_name_valid"', 'el nombre del ejercicio no puede ser solo caracteres invisibles'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, muscle_group) values ('11111111-1111-4111-8111-111111111111', 'Ok', E' ') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_muscle_group_valid"', 'el grupo muscular no puede ser solo un espacio duro'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, equipment) values ('11111111-1111-4111-8111-111111111111', 'Ok', E'⠀') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_equipment_valid"', 'el material no puede ser solo un braille en blanco'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, equipment) values ('11111111-1111-4111-8111-111111111111', 'Ok', ' ') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_equipment_valid"', 'el material, si existe, no está en blanco'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, instructions) values ('11111111-1111-4111-8111-111111111111', 'Ok', '') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_instructions_length"', 'las instrucciones, si existen, no están vacías'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, instructions) values ('11111111-1111-4111-8111-111111111111', 'Ok', repeat('a', 4001)) $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_instructions_length"', 'las instrucciones tienen como mucho 4000 caracteres'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'http://example.com/v') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo solo admite https'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'javascript:alert(1)') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo no admite otros esquemas (javascript:)'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https://') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo necesita un dominio'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https://example.com/a b') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo no lleva espacios'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https://example.com/' || repeat('a', 500)) $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el enlace del vídeo tiene como mucho 500 caracteres'
);
select lives_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Con vídeo', 'https://www.youtube.com/watch?v=abc123&t=10s#x') $$,
  'un enlace https con ruta, consulta y fragmento es válido'
);
select lives_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Con puerto', 'https://example.com:8443/v?x=1#t') $$,
  'un enlace https con puerto es válido'
);
select lives_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Limite 500', 'https://example.com/' || repeat('a', 480)) $$,
  'un enlace de exactamente 500 caracteres es válido'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https://youtube.com@evil.example/x') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo no admite usuario@ en el dominio (camuflaje de dominio)'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https://evil.example\@youtube.com') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo no admite barra invertida tras el dominio'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https://localhost/v') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo necesita un dominio con punto (nada de localhost)'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https:///x') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo no admite un dominio vacío'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'HTTPS://example.com/v') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el esquema va en minúsculas'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'ftp://example.com/v') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo no admite ftp'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', E'https://example.com/a\x01b') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el vídeo no admite caracteres de control'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https://exámple.com/v') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'el dominio del vídeo es ASCII (sin homógrafos Unicode)'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, video_url) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'https://example.com/ñ') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_video_url_https"', 'la ruta del vídeo va codificada (ASCII imprimible)'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, source, source_ref) values (null, 'Ok', 'xyz', 'X1') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_source_valid"', 'la fuente del ejercicio es seed o custom'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, source, source_ref) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'seed', 'S999') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_owner_matches_source"', 'un ejercicio del catálogo no tiene dueño'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name) values (null, 'Ok') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_owner_matches_source"', 'un ejercicio propio tiene dueño'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, source) values (null, 'Ok', 'seed') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_source_ref_matches_source"', 'un ejercicio del catálogo lleva referencia'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, source_ref) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'X1') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_source_ref_matches_source"', 'un ejercicio propio no lleva referencia'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, locale) values ('11111111-1111-4111-8111-111111111111', 'Ok', 'ES') $$,
  '23514', 'new row for relation "exercises" violates check constraint "exercises_locale_format"', 'el idioma del ejercicio tiene formato es-ES'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, source, source_ref) values (null, 'Otro', 'seed', 'S001') $$,
  '23505', 'duplicate key value violates unique constraint "exercises_source_ref_key"', 'la referencia del ejercicio es única dentro de su fuente'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name) values ('44444444-4444-4444-8444-444444444444', 'Ok') $$,
  '23503', 'insert or update on table "exercises" violates foreign key constraint "exercises_owner_id_fkey"', 'solo un profesional puede ser dueño de un ejercicio'
);

-- updated_at lo mantiene un trigger: se inserta una fila con fecha antigua (el INSERT no lo dispara) y se edita
insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, updated_at)
values ('f0000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', 'Antiguo', 1, 1, 1, 1, timestamptz '2020-01-01');
update public.foods set brand = 'Casera' where id = 'f0000000-0000-4000-8000-0000000000a1';
select ok(
  (select updated_at > timestamptz '2020-01-02' from public.foods where id = 'f0000000-0000-4000-8000-0000000000a1'),
  'foods: updated_at se actualiza al editar'
);
insert into public.exercises (id, owner_id, name, updated_at)
values ('e0000000-0000-4000-8000-0000000000a1', '11111111-1111-4111-8111-111111111111', 'Antiguo', timestamptz '2020-01-01');
update public.exercises set muscle_group = 'pecho' where id = 'e0000000-0000-4000-8000-0000000000a1';
select ok(
  (select updated_at > timestamptz '2020-01-02' from public.exercises where id = 'e0000000-0000-4000-8000-0000000000a1'),
  'exercises: updated_at se actualiza al editar'
);
delete from public.foods where id = 'f0000000-0000-4000-8000-0000000000a1';
delete from public.exercises where id = 'e0000000-0000-4000-8000-0000000000a1';
-- Se deshacen los cambios de las restricciones que sí se insertaron (para que los recuentos de abajo sean los del montaje)
delete from public.foods where name in ('Sin fibra', 'Otro', 'Limite');
delete from public.exercises where name in ('Con vídeo', 'Con puerto', 'Limite 500');

-- anon ------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.foods $$, '42501', 'permission denied for table foods', 'anon no puede leer foods');
select throws_ok($$ select 1 from public.food_portions $$, '42501', 'permission denied for table food_portions', 'anon no puede leer food_portions');
select throws_ok($$ select 1 from public.exercises $$, '42501', 'permission denied for table exercises', 'anon no puede leer exercises');
select throws_ok($$ select private.search_key('x') $$, '42501', 'permission denied for schema private', 'anon no puede ejecutar search_key (ni entrar en el esquema private)');
select pg_temp.act_reset();

-- Usuarios sin rol de profesional: ni leen ni escriben el catálogo --------------------------------------------------
select pg_temp.act_as('cli_a');
select is((select count(*) from public.foods), 0::bigint, 'cli-a (cliente) no ve ningún alimento, ni siquiera el catálogo global');
select is((select count(*) from public.food_portions), 0::bigint, 'cli-a no ve ninguna ración');
select is((select count(*) from public.exercises), 0::bigint, 'cli-a no ve ningún ejercicio');
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('44444444-4444-4444-8444-444444444444', 'Ok', 1, 1, 1, 1) $$,
  '23503', null, 'cli-a no crea alimentos: no es profesional (clave foránea del dueño)'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name) values ('44444444-4444-4444-8444-444444444444', 'Ok') $$,
  '23503', null, 'cli-a no crea ejercicios'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000001', 'x', 10) $$,
  '42501', 'new row violates row-level security policy for table "food_portions"', 'cli-a no crea raciones'
);
select lives_ok($$ update public.foods set name = 'hack' $$, 'cli-a intenta editar alimentos: no falla, no toca nada');
select lives_ok($$ delete from public.foods $$, 'cli-a intenta borrar alimentos: no falla, no borra nada');
select lives_ok($$ delete from public.food_portions $$, 'cli-a intenta borrar raciones: no falla, no borra nada');
select lives_ok($$ update public.exercises set name = 'hack' $$, 'cli-a intenta editar ejercicios: no falla, no toca nada');
select lives_ok($$ delete from public.exercises $$, 'cli-a intenta borrar ejercicios: no falla, no borra nada');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.foods), 0::bigint, 'cli-sin-rol no ve ningún alimento');
select is((select count(*) from public.exercises), 0::bigint, 'cli-sin-rol no ve ningún ejercicio');
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('66666666-6666-4666-8666-666666666666', 'Ok', 1, 1, 1, 1) $$,
  '23503', null, 'cli-sin-rol no crea alimentos'
);
select pg_temp.act_reset();

-- pro-a: lectura ----------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is((select count(*) from public.foods), 3::bigint, 'pro-a ve el catálogo global (2) y su alimento (1)');
select is((select count(*) from public.foods where owner_id is null), 2::bigint, 'pro-a ve los dos alimentos globales');
select is((select count(*) from public.foods where owner_id = '11111111-1111-4111-8111-111111111111'), 1::bigint, 'pro-a ve su alimento');
select is_empty($$ select 1 from public.foods where owner_id in ('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333') $$, 'pro-a no ve los alimentos de otros profesionales');
select is((select count(*) from public.food_portions), 2::bigint, 'pro-a ve las raciones del alimento global y del suyo');
select is_empty($$ select 1 from public.food_portions where id = '90000000-0000-4000-8000-000000000003' $$, 'pro-a no ve las raciones de un alimento de pro-b');
select is((select count(*) from public.exercises), 2::bigint, 'pro-a ve el ejercicio global y el suyo');
select is_empty($$ select 1 from public.exercises where id = 'e0000000-0000-4000-8000-000000000021' $$, 'pro-a no ve los ejercicios de pro-b');
select is(
  (select count(*) from public.foods where private.search_key(name) ilike '%' || private.search_key('PLATANO') || '%'),
  1::bigint,
  'pro-a busca "PLATANO" y encuentra "Plátano" (sin acentos ni mayúsculas, por la RLS y con la función)'
);

-- pro-a: escritura sobre lo suyo ------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g) values ('11111111-1111-4111-8111-111111111111', 'Nuevo de pro-a', 50, 1, 10, 0.5, 2) $$,
  'pro-a crea un alimento propio'
);
select is((select count(*) from public.foods where owner_id = '11111111-1111-4111-8111-111111111111'), 2::bigint, 'pro-a ve sus dos alimentos');
select is((select source from public.foods where name = 'Nuevo de pro-a'), 'custom', 'el alimento nuevo es custom (por defecto)');
select lives_ok(
  $$ update public.foods set name = 'Receta renombrada', kcal_100g = 155.5 where id = 'f0000000-0000-4000-8000-000000000011' $$,
  'pro-a edita su alimento'
);
select is((select name from public.foods where id = 'f0000000-0000-4000-8000-000000000011'), 'Receta renombrada', 'el cambio de nombre se guardó');
select lives_ok(
  $$ update public.foods set archived_at = now() where id = 'f0000000-0000-4000-8000-000000000011' $$,
  'pro-a archiva su alimento'
);
select is((select count(*) from public.foods where id = 'f0000000-0000-4000-8000-000000000011'), 1::bigint, 'un alimento archivado sigue visible');
select lives_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000011', '1 cucharada', 15) $$,
  'pro-a crea una ración en su alimento'
);
select lives_ok(
  $$ update public.food_portions set grams = 210 where id = '90000000-0000-4000-8000-000000000002' $$,
  'pro-a edita una ración de su alimento'
);
select is((select grams from public.food_portions where id = '90000000-0000-4000-8000-000000000002'), 210::numeric, 'la ración se actualizó');
select lives_ok(
  $$ insert into public.exercises (owner_id, name, muscle_group, video_url) values ('11111111-1111-4111-8111-111111111111', 'Remo propio', 'espalda', 'https://example.com/remo') $$,
  'pro-a crea un ejercicio propio'
);
select lives_ok(
  $$ update public.exercises set instructions = 'Espalda recta.' where id = 'e0000000-0000-4000-8000-000000000011' $$,
  'pro-a edita su ejercicio'
);
select is((select instructions from public.exercises where id = 'e0000000-0000-4000-8000-000000000011'), 'Espalda recta.', 'el cambio en el ejercicio se guardó');

-- pro-a: lo que no puede hacer --------------------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.foods (name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('Global falso', 1, 1, 1, 1) $$,
  '42501', 'new row violates row-level security policy for table "foods"', 'pro-a no crea alimentos sin dueño (catálogo global)'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('22222222-2222-4222-8222-222222222222', 'A nombre de pro-b', 1, 1, 1, 1) $$,
  '42501', 'new row violates row-level security policy for table "foods"', 'pro-a no crea alimentos a nombre de otro profesional'
);
select throws_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref) values ('11111111-1111-4111-8111-111111111111', 'Fingido', 1, 1, 1, 1, 'bedca', 'B777') $$,
  '42501', 'permission denied for table foods', 'pro-a no elige la fuente de un alimento'
);
select throws_ok(
  $$ insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('f0000000-0000-4000-8000-0000000000aa', '11111111-1111-4111-8111-111111111111', 'Con id', 1, 1, 1, 1) $$,
  '42501', 'permission denied for table foods', 'pro-a no elige el id de un alimento'
);
select throws_ok(
  $$ update public.foods set owner_id = '22222222-2222-4222-8222-222222222222' where id = 'f0000000-0000-4000-8000-000000000011' $$,
  '42501', 'permission denied for table foods', 'pro-a no regala sus alimentos (owner_id no se edita)'
);
select throws_ok(
  $$ update public.foods set source = 'bedca' where id = 'f0000000-0000-4000-8000-000000000011' $$,
  '42501', 'permission denied for table foods', 'pro-a no cambia la fuente de su alimento'
);
select lives_ok($$ update public.foods set name = 'Cambiado' where id = 'f0000000-0000-4000-8000-000000000021' $$, 'pro-a intenta editar el alimento de pro-b: no falla, no toca nada');
select lives_ok($$ update public.foods set name = 'Cambiado' where id = 'f0000000-0000-4000-8000-000000000001' $$, 'pro-a intenta editar un alimento global: no falla, no toca nada');
select lives_ok($$ update public.foods set archived_at = now() where id in ('f0000000-0000-4000-8000-000000000021', 'f0000000-0000-4000-8000-000000000001') $$, 'pro-a intenta archivar el alimento de pro-b y uno global: no falla, no toca nada');
select lives_ok($$ delete from public.foods where id in ('f0000000-0000-4000-8000-000000000021', 'f0000000-0000-4000-8000-000000000001') $$, 'pro-a intenta borrar el alimento de pro-b y uno global: no falla, no borra nada');
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000021', '1 ración', 10) $$,
  '42501', 'new row violates row-level security policy for table "food_portions"', 'una etiqueta repetida en el alimento de pro-b da error de permisos, no de duplicado (no revela qué existe)'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000021', '1 ración', 10) on conflict (food_id, label) do update set grams = 10 $$,
  '42501', 'new row violates row-level security policy for table "food_portions"', 'un ON CONFLICT DO UPDATE no se cuela en la ración de pro-b'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000001', 'en global', 10) $$,
  '42501', 'new row violates row-level security policy for table "food_portions"', 'pro-a no crea raciones en un alimento global'
);
select throws_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000021', 'en el de pro-b', 10) $$,
  '42501', 'new row violates row-level security policy for table "food_portions"', 'pro-a no crea raciones en el alimento de pro-b'
);
select throws_ok(
  $$ update public.food_portions set food_id = 'f0000000-0000-4000-8000-000000000021' where id = '90000000-0000-4000-8000-000000000002' $$,
  '42501', 'permission denied for table food_portions', 'pro-a no mueve una ración a otro alimento (food_id no se edita)'
);
select lives_ok($$ update public.food_portions set grams = 1 where id in ('90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000003') $$, 'pro-a intenta editar raciones ajenas: no falla, no toca nada');
select lives_ok($$ delete from public.food_portions where id in ('90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000003') $$, 'pro-a intenta borrar raciones ajenas: no falla, no borra nada');
select throws_ok(
  $$ insert into public.exercises (name) values ('Global falso') $$,
  '42501', 'new row violates row-level security policy for table "exercises"', 'pro-a no crea ejercicios sin dueño'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name) values ('22222222-2222-4222-8222-222222222222', 'A nombre de pro-b') $$,
  '42501', 'new row violates row-level security policy for table "exercises"', 'pro-a no crea ejercicios a nombre de otro profesional'
);
select throws_ok(
  $$ insert into public.exercises (owner_id, name, source, source_ref) values ('11111111-1111-4111-8111-111111111111', 'Fingido', 'seed', 'S777') $$,
  '42501', 'permission denied for table exercises', 'pro-a no elige la fuente de un ejercicio'
);
select throws_ok(
  $$ update public.exercises set owner_id = '22222222-2222-4222-8222-222222222222' where id = 'e0000000-0000-4000-8000-000000000011' $$,
  '42501', 'permission denied for table exercises', 'pro-a no regala sus ejercicios (owner_id no se edita)'
);
select lives_ok($$ update public.exercises set name = 'Cambiado' where id in ('e0000000-0000-4000-8000-000000000021', 'e0000000-0000-4000-8000-000000000001') $$, 'pro-a intenta editar ejercicios ajenos y uno global: no falla, no toca nada');
select lives_ok($$ update public.exercises set archived_at = now() where id in ('e0000000-0000-4000-8000-000000000021', 'e0000000-0000-4000-8000-000000000001') $$, 'pro-a intenta archivar ejercicios ajenos y uno global: no falla, no toca nada');
select lives_ok($$ delete from public.exercises where id in ('e0000000-0000-4000-8000-000000000021', 'e0000000-0000-4000-8000-000000000001') $$, 'pro-a intenta borrar ejercicios ajenos y uno global: no falla, no borra nada');

-- pro-a borra lo suyo
select lives_ok($$ delete from public.food_portions where id = '90000000-0000-4000-8000-000000000002' $$, 'pro-a borra una ración suya');
select lives_ok($$ delete from public.foods where name = 'Nuevo de pro-a' $$, 'pro-a borra un alimento suyo');
select lives_ok($$ delete from public.exercises where name = 'Remo propio' $$, 'pro-a borra un ejercicio suyo');

-- Lo que pro-a intentó tocar sigue igual (se mira como postgres)
select pg_temp.act_reset();
select is((select name from public.foods where id = 'f0000000-0000-4000-8000-000000000021'), 'Receta de pro-b', 'el alimento de pro-b sigue igual');
select is((select name from public.foods where id = 'f0000000-0000-4000-8000-000000000001'), 'Pechuga de pollo', 'el alimento global sigue igual');
select is((select count(*) from public.food_portions where id in ('90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000003') and grams in (120, 250)), 2::bigint, 'las raciones ajenas siguen igual');
select is((select count(*) from public.exercises where id in ('e0000000-0000-4000-8000-000000000021', 'e0000000-0000-4000-8000-000000000001') and name in ('Press propio de pro-b', 'Sentadilla')), 2::bigint, 'los ejercicios ajenos y el global siguen iguales');
select is((select count(*) from public.foods where archived_at is not null and id <> 'f0000000-0000-4000-8000-000000000011'), 0::bigint, 'nadie archivó alimentos ajenos ni globales');
select is((select count(*) from public.exercises where archived_at is not null), 0::bigint, 'nadie archivó ejercicios ajenos ni globales');
select is((select count(*) from public.foods where name in ('hack', 'Cambiado')), 0::bigint, 'ningún alimento cambió de nombre por una edición ajena');
select is((select count(*) from public.exercises where name in ('hack', 'Cambiado')), 0::bigint, 'ningún ejercicio cambió de nombre por una edición ajena');
select is((select count(*) from public.foods), 5::bigint, 'siguen los 5 alimentos del montaje (nadie borró los ajenos)');
select is((select count(*) from public.food_portions), 3::bigint, 'siguen las 3 raciones que no borró su dueño (las 2 ajenas y la nueva de pro-a)');
select is((select count(*) from public.exercises), 3::bigint, 'siguen los 3 ejercicios del montaje (nadie borró los ajenos)');

-- Segunda capa: aunque se concediera de más, las políticas WITH CHECK impiden mover filas de dueño o de alimento
-- (se concede dentro de la transacción y se retira después)
insert into public.food_portions (id, food_id, label, grams)
values ('90000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000011', '1 lata', 80);
grant update (owner_id) on public.foods, public.exercises to authenticated;
grant update (food_id) on public.food_portions to authenticated;
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ update public.foods set owner_id = '22222222-2222-4222-8222-222222222222' where id = 'f0000000-0000-4000-8000-000000000011' $$,
  '42501', 'new row violates row-level security policy for table "foods"', 'con update(owner_id) concedido, la política impide a pro-a regalar su alimento'
);
select throws_ok(
  $$ update public.exercises set owner_id = '22222222-2222-4222-8222-222222222222' where id = 'e0000000-0000-4000-8000-000000000011' $$,
  '42501', 'new row violates row-level security policy for table "exercises"', 'con update(owner_id) concedido, la política impide a pro-a regalar su ejercicio'
);
select throws_ok(
  $$ update public.food_portions set food_id = 'f0000000-0000-4000-8000-000000000021' where id = '90000000-0000-4000-8000-000000000004' $$,
  '42501', 'new row violates row-level security policy for table "food_portions"', 'con update(food_id) concedido, la política impide a pro-a mover una ración al alimento de otro'
);
-- Moverla a algo que pro-a sí ve (lo global) solo lo frena la política de UPDATE: la de SELECT ya lo permitiría
select throws_ok(
  $$ update public.foods set owner_id = null where id = 'f0000000-0000-4000-8000-000000000011' $$,
  '42501', 'new row violates row-level security policy for table "foods"', 'con update(owner_id) concedido, la política impide a pro-a convertir su alimento en global'
);
select throws_ok(
  $$ update public.exercises set owner_id = null where id = 'e0000000-0000-4000-8000-000000000011' $$,
  '42501', 'new row violates row-level security policy for table "exercises"', 'con update(owner_id) concedido, la política impide a pro-a convertir su ejercicio en global'
);
select throws_ok(
  $$ update public.food_portions set food_id = 'f0000000-0000-4000-8000-000000000001' where id = '90000000-0000-4000-8000-000000000004' $$,
  '42501', 'new row violates row-level security policy for table "food_portions"', 'con update(food_id) concedido, la política impide a pro-a mover una ración a un alimento global'
);
select pg_temp.act_reset();
revoke update (owner_id) on public.foods, public.exercises from authenticated;
revoke update (food_id) on public.food_portions from authenticated;

-- Otros profesionales -----------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select is((select count(*) from public.foods), 3::bigint, 'pro-b ve el catálogo global (2) y su alimento (1)');
select is_empty($$ select 1 from public.foods where owner_id = '11111111-1111-4111-8111-111111111111' $$, 'pro-b no ve los alimentos de pro-a');
select is((select count(*) from public.food_portions), 2::bigint, 'pro-b ve las raciones del alimento global y del suyo');
select is_empty($$ select 1 from public.food_portions where id = '90000000-0000-4000-8000-000000000004' $$, 'pro-b no ve las raciones de un alimento de pro-a');
select is((select count(*) from public.exercises), 2::bigint, 'pro-b ve el ejercicio global y el suyo');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.foods), 3::bigint, 'pro-sin-vínculo (profesional sin clientes) ve el catálogo global y lo suyo');
select lives_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('33333333-3333-4333-8333-333333333333', 'Otro propio', 1, 1, 1, 1) $$,
  'pro-sin-vínculo crea un alimento propio'
);
select pg_temp.act_reset();

-- service_role: carga el catálogo global ----------------------------------------------------------------------------
select pg_temp.act_as('service_role');
select is((select count(*) from public.foods), 6::bigint, 'service_role ve todos los alimentos');
select lives_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref) values (null, 'Arroz', 130, 2.7, 28, 0.3, 'bedca', 'B002') $$,
  'service_role carga un alimento global'
);
select lives_ok(
  $$ update public.foods set kcal_100g = 131 where source = 'bedca' and source_ref = 'B002' $$,
  'service_role actualiza un alimento global'
);
select lives_ok(
  $$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000001', '1 pechuga', 200) $$,
  'service_role carga la ración de un alimento global'
);
select lives_ok(
  $$ insert into public.exercises (owner_id, name, source, source_ref) values (null, 'Peso muerto', 'seed', 'S002') $$,
  'service_role carga un ejercicio global'
);
select lives_ok($$ delete from public.food_portions where label = '1 pechuga' $$, 'service_role borra una ración (las raciones no se archivan)');
select is((select count(*) from public.food_portions where label = '1 pechuga'), 0::bigint, 'la ración de service_role se borró');
select throws_ok($$ delete from public.foods where source_ref = 'B002' $$, '42501', 'permission denied for table foods', 'service_role no borra alimentos (los archiva)');
select throws_ok($$ delete from public.exercises where source_ref = 'S002' $$, '42501', 'permission denied for table exercises', 'service_role no borra ejercicios');
select pg_temp.act_reset();

-- El profesional ve la carga nueva
select pg_temp.act_as('pro_b');
select is((select count(*) from public.foods where owner_id is null), 3::bigint, 'pro-b ve el alimento global nuevo');
select pg_temp.act_reset();

-- Borrados en cascada (como postgres) -------------------------------------------------------------------------------
delete from public.foods where id = 'f0000000-0000-4000-8000-000000000001';
select is((select count(*) from public.food_portions where food_id = 'f0000000-0000-4000-8000-000000000001'), 0::bigint, 'borrar un alimento borra sus raciones');
delete from public.professional_profiles where user_id = '22222222-2222-4222-8222-222222222222';
select is((select count(*) from public.foods where owner_id = '22222222-2222-4222-8222-222222222222'), 0::bigint, 'borrar a un profesional borra sus alimentos');
select is((select count(*) from public.food_portions where id = '90000000-0000-4000-8000-000000000003'), 0::bigint, 'y las raciones de esos alimentos');
select is((select count(*) from public.exercises where owner_id = '22222222-2222-4222-8222-222222222222'), 0::bigint, 'y sus ejercicios');
select is((select count(*) from public.foods where owner_id is null), 2::bigint, 'el catálogo global restante no se toca');
select is((select count(*) from public.exercises where owner_id is null), 2::bigint, 'los ejercicios globales no se tocan');

select * from finish();
rollback;
