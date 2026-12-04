-- Migración 015 (T4.2): búsqueda de alimentos (`search_foods`).
--
-- Actores y fixture común: support/harness.psql (T1.14). Lo propio de esta prueba (un catálogo global pequeño, un alimento
-- archivado, alimentos propios de pro-a, pro-b y pro-sin-vínculo, y 150 alimentos más para los topes) se monta aquí como postgres.
-- Todo se deshace al final de la transacción.
--   catálogo: Manzana golden, Pollo, pechuga, Piña, Plátano (marca Granel), Espinacas, «100% zumo de naranja», «Té_verde»,
--             Tortilla de patata y Manzana vieja (archivada)
--   pro-a: «Mi tortilla de claras», «Piña casera» y «Mi receta archivada» (archivada)
--   pro-b: «Secreto de pro B» y «Piña de pro B»; pro-sin-vínculo: «Tortilla sin vínculo»
begin;

\ir support/harness.psql

select plan(60);

select pg_temp.setup_actors();

insert into public.foods (id, owner_id, name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, source_ref, archived_at)
values
  ('f1000000-0000-4000-8000-000000000001', null, 'Manzana golden', null, 52, 0.3, 13.8, 0.2, 2.4, 'bedca', 'S01', null),
  ('f1000000-0000-4000-8000-000000000002', null, 'Pollo, pechuga', null, 110, 23, 0, 1.5, null, 'bedca', 'S02', null),
  ('f1000000-0000-4000-8000-000000000003', null, 'Piña', null, 50, 0.5, 13.1, 0.1, 1.4, 'bedca', 'S03', null),
  ('f1000000-0000-4000-8000-000000000004', null, 'Plátano', 'Granel', 89, 1.1, 22.8, 0.3, 2.6, 'off', 'O04', null),
  ('f1000000-0000-4000-8000-000000000005', null, 'Espinacas', null, 23, 2.9, 3.6, 0.4, 2.2, 'bedca', 'S05', null),
  ('f1000000-0000-4000-8000-000000000006', null, '100% zumo de naranja', null, 45, 0.7, 10.4, 0.2, 0.2, 'off', 'O06', null),
  ('f1000000-0000-4000-8000-000000000007', null, 'Té_verde', null, 1, 0, 0.2, 0, null, 'off', 'O07', null),
  ('f1000000-0000-4000-8000-000000000008', null, 'Manzana vieja', null, 52, 0.3, 13.8, 0.2, 2.4, 'bedca', 'S08', now()),
  ('f1000000-0000-4000-8000-000000000009', null, 'Tortilla de patata', null, 190, 7, 16, 11, 1.5, 'bedca', 'S09', null),
  ('f1000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Mi tortilla de claras', null, 80, 12, 1, 3, null, 'custom', null, null),
  ('f1000000-0000-4000-8000-000000000012', '11111111-1111-4111-8111-111111111111', 'Piña casera', null, 60, 0.5, 14, 0.1, null, 'custom', null, null),
  ('f1000000-0000-4000-8000-000000000013', '11111111-1111-4111-8111-111111111111', 'Mi receta archivada', null, 100, 5, 10, 5, null, 'custom', null, now()),
  ('f1000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'Secreto de pro B', null, 120, 8, 10, 4, null, 'custom', null, null),
  ('f1000000-0000-4000-8000-000000000022', '22222222-2222-4222-8222-222222222222', 'Piña de pro B', null, 55, 0.5, 13, 0.1, null, 'custom', null, null),
  ('f1000000-0000-4000-8000-000000000031', '33333333-3333-4333-8333-333333333333', 'Tortilla sin vínculo', null, 150, 9, 5, 9, null, 'custom', null, null);

-- Estructura y permisos -------------------------------------------------------------------------------------------------------
select has_function('public', 'search_foods', array['text', 'integer'], 'existe public.search_foods');
select has_function('private', 'search_foods', array['text', 'integer'], 'existe private.search_foods');

select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname = 'search_foods'
    order by 1, 2
  $$,
  $$
    values
      ('private', 'search_foods', false, true, false),
      ('public', 'search_foods', false, true, false)
  $$,
  'EXECUTE de search_foods: solo authenticated'
);
select results_eq(
  $$
    select n.nspname::text collate "default", p.prosecdef, array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname = 'search_foods'
    order by 1
  $$,
  $$
    values
      ('private', true, 'search_path=""'),
      ('public', false, 'search_path=""')
  $$,
  'public.search_foods es SECURITY INVOKER y private.search_foods, SECURITY DEFINER; ambas con search_path vacío'
);
select results_eq(
  $$
    select n.nspname::text collate "default", p.provolatile::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname = 'search_foods'
    order by 1
  $$,
  $$ values ('private', 's'), ('public', 's') $$,
  'search_foods es STABLE en las dos capas'
);

-- Un profesional busca ---------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');

select results_eq($$ select name from public.search_foods('manzana') $$, $$ values ('Manzana golden') $$,
  'pro-a: «manzana» encuentra la manzana y no la archivada');
select results_eq(
  $$ select name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source, is_own from public.search_foods('platano') $$,
  $$ values ('Plátano'::text, 'Granel'::text, 89::numeric, 1.1::numeric, 22.8::numeric, 0.3::numeric, 2.6::numeric, 'off'::text, false) $$,
  'pro-a: sin tilde encuentra «Plátano», con su marca, sus macros por 100 g, su origen y is_own = false'
);
select results_eq($$ select name from public.search_foods('PLÁTANO') $$, $$ values ('Plátano') $$,
  'pro-a: con tilde y mayúsculas encuentra lo mismo');
select results_eq($$ select name from public.search_foods('pina') $$, $$ values ('Piña casera'), ('Piña'), ('Espinacas') $$,
  'pro-a: «pina» encuentra «Piña» (y «Espinacas», que lo lleva dentro); lo propio sale antes que el catálogo; no ve «Piña de pro B»');
select results_eq($$ select name from public.search_foods('PIÑA') $$, $$ values ('Piña casera'), ('Piña'), ('Espinacas') $$,
  'pro-a: «PIÑA» (mayúsculas y eñe) da lo mismo que «pina»: la eñe se trata como la n, como en un teclado sin eñe');
select is((select fiber_100g from public.search_foods('pechuga')), null::numeric, 'pro-a: la fibra sin dato llega como null, no como 0');

-- Por palabras, en cualquier orden
select results_eq($$ select name from public.search_foods('pechuga pollo') $$, $$ values ('Pollo, pechuga') $$,
  'pro-a: «pechuga pollo» encuentra «Pollo, pechuga»');
select results_eq($$ select name from public.search_foods('  pollo    pechuga ') $$, $$ values ('Pollo, pechuga') $$,
  'pro-a: los espacios de más no cuentan');
select is_empty($$ select * from public.search_foods('pollo zumo') $$, 'pro-a: tienen que estar TODAS las palabras');

-- Orden: primero los que empiezan por la primera palabra, luego lo propio, luego el nombre
select results_eq($$ select name, is_own from public.search_foods('pi') $$,
  $$ values ('Piña casera', true), ('Piña', false), ('Espinacas', false) $$,
  'pro-a: «pi»: antes los que empiezan así (lo propio primero) y después «Espinacas»');
select results_eq($$ select name from public.search_foods('tortilla') $$,
  $$ values ('Tortilla de patata'), ('Mi tortilla de claras') $$,
  'pro-a: empezar por la palabra pesa más que ser propio; no ve «Tortilla sin vínculo»');

-- `%`, `_` y `\` del texto no son comodines
select results_eq($$ select name from public.search_foods('%') $$, $$ values ('100% zumo de naranja') $$,
  'pro-a: «%» busca ese carácter, no «todo»');
select results_eq($$ select name from public.search_foods('_') $$, $$ values ('Té_verde') $$,
  'pro-a: «_» busca ese carácter, no «cualquiera»');
select is_empty($$ select * from public.search_foods('_erde') $$, 'pro-a: «_erde» no encuentra «verde» (el guion bajo no es un comodín)');
select is_empty($$ select * from public.search_foods('zumo%') $$, 'pro-a: «zumo%» no encuentra «zumo de naranja» (el % no es un comodín)');
select is_empty($$ select * from public.search_foods('\') $$, 'pro-a: una barra invertida sola no rompe la búsqueda');
select is_empty($$ select * from public.search_foods('naranja\') $$, 'pro-a: una barra invertida al final tampoco');

-- Texto vacío: los alimentos visibles (8 del catálogo y 2 propios; sin los archivados)
select is((select count(*) from public.search_foods('')), 10::bigint, 'pro-a: texto vacío = los 10 visibles');
select is((select count(*) from public.search_foods('   ')), 10::bigint, 'pro-a: solo espacios = los 10 visibles');
select is((select count(*) from public.search_foods(null)), 10::bigint, 'pro-a: texto nulo = los 10 visibles');
select is((select count(*) from public.search_foods()), 10::bigint, 'pro-a: sin argumentos = los 10 visibles (valores por defecto)');
select is(
  (select count(*) from public.search_foods('') where name in ('Manzana vieja', 'Mi receta archivada')),
  0::bigint,
  'pro-a: los archivados (del catálogo y propios) no salen'
);
select is(
  (select count(*) from public.search_foods('') where name in ('Secreto de pro B', 'Piña de pro B', 'Tortilla sin vínculo')),
  0::bigint,
  'pro-a: no ve los alimentos propios de otros profesionales'
);
select is_empty($$ select * from public.search_foods('secreto') $$, 'pro-a: buscar lo de pro-b por su nombre tampoco lo encuentra');
select is_empty($$ select * from public.search_foods('receta') $$, 'pro-a: ni su propio alimento archivado');

-- Topes de la búsqueda y del texto
select is((select count(*) from public.search_foods('', 3)), 3::bigint, 'pro-a: p_limit = 3 da 3 filas');
select is((select count(*) from public.search_foods('', 0)), 1::bigint, 'pro-a: p_limit = 0 se sube a 1');
select is((select count(*) from public.search_foods('', -5)), 1::bigint, 'pro-a: un p_limit negativo se sube a 1');
select is((select count(*) from public.search_foods('', null)), 10::bigint, 'pro-a: p_limit nulo = el tope por defecto');
select results_eq(
  $$ select name from public.search_foods('pollo pollo pollo pollo pollo pollo pollo pollo xxxx') $$,
  $$ values ('Pollo, pechuga') $$,
  'pro-a: solo cuentan las 8 primeras palabras (la 9.ª se ignora)'
);
select results_eq(
  $$ select name from public.search_foods('pollo' || repeat(' ', 120) || 'xxxx') $$,
  $$ values ('Pollo, pechuga') $$,
  'pro-a: solo cuentan los 100 primeros caracteres del texto'
);

-- Los demás profesionales ven lo suyo y el catálogo ---------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select results_eq($$ select name from public.search_foods('secreto') $$, $$ values ('Secreto de pro B') $$,
  'pro-b: encuentra lo suyo');
select results_eq($$ select name from public.search_foods('pina') $$, $$ values ('Piña de pro B'), ('Piña'), ('Espinacas') $$,
  'pro-b: «pina» encuentra su «Piña de pro B» y el catálogo, y no la «Piña casera» de pro-a');
select results_eq($$ select name from public.search_foods('tortilla') $$, $$ values ('Tortilla de patata') $$,
  'pro-b: no ve las tortillas de otros');
select pg_temp.act_as('pro_sin_vinculo');
select results_eq($$ select name from public.search_foods('tortilla') $$,
  $$ values ('Tortilla sin vínculo'), ('Tortilla de patata') $$,
  'pro-sin-vínculo (un profesional sin clientes) busca igual: lo propio primero');

-- Quien no es profesional no ve nada -------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is_empty($$ select * from public.search_foods('') $$, 'cli-a (cliente vinculado a pro-a): lista vacía');
select is_empty($$ select * from public.search_foods('manzana') $$, 'cli-a: no encuentra ni el catálogo');
select is_empty($$ select * from public.search_foods('tortilla') $$, 'cli-a: ni los alimentos de su profesional');
select pg_temp.act_as('cli_sin_rol');
select is_empty($$ select * from public.search_foods('') $$, 'cli-sin-rol (alta sin completar): lista vacía');
select pg_temp.act_reset();
set local role authenticated;
select is_empty($$ select * from public.search_foods('') $$, 'authenticated sin usuario (auth.uid() nulo): lista vacía');
select pg_temp.act_as('anon');
select throws_ok($$ select * from public.search_foods('') $$, '42501', null, 'anon no ejecuta search_foods');
select throws_ok($$ select * from private.search_foods('', 10) $$, '42501', null, 'anon no ejecuta private.search_foods');

-- Los topes con muchas filas (150 alimentos más del catálogo, montados como postgres) -----------------------------------------
select pg_temp.act_reset();
insert into public.foods (name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref)
select 'Zeta ' || lpad(n::text, 3, '0'), 1, 1, 1, 1, 'bedca', 'Z' || n from generate_series(1, 150) n;
insert into public.foods (name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref)
values ('Barra a\b', 1, 1, 1, 1, 'bedca', 'BARRA');
select pg_temp.act_as('pro_a');
select results_eq($$ select name from public.search_foods('a\b') $$, $$ values ('Barra a\b') $$,
  'pro-a: una barra invertida dentro del texto se busca tal cual');
select results_eq($$ select name from public.search_foods('\') $$, $$ values ('Barra a\b') $$,
  'pro-a: una barra invertida sola encuentra el nombre que la lleva');
select is((select count(*) from public.search_foods('zeta')), 50::bigint, 'pro-a: sin p_limit, 50 como mucho');
select is((select count(*) from public.search_foods('zeta', 100)), 100::bigint, 'pro-a: p_limit = 100, 100');
select is((select count(*) from public.search_foods('zeta', 1000)), 100::bigint, 'pro-a: p_limit = 1000 se baja a 100');
select is((select count(*) from public.search_foods('zeta', 7)), 7::bigint, 'pro-a: p_limit = 7, 7');
select results_eq($$ select name from public.search_foods('zeta', 3) $$,
  $$ values ('Zeta 001'), ('Zeta 002'), ('Zeta 003') $$,
  'pro-a: a igualdad, por nombre');
select results_eq($$ select name from public.search_foods('', 1) $$, $$ values ('Mi tortilla de claras') $$,
  'pro-a: sin texto, lo propio va antes que el catálogo y, entre lo propio, por nombre');

-- Cambiar el dueño o archivar un alimento cambia lo que se encuentra ------------------------------------------------------------
select pg_temp.act_reset();
update public.foods set archived_at = now() where id = 'f1000000-0000-4000-8000-000000000012';
select pg_temp.act_as('pro_a');
select results_eq($$ select name from public.search_foods('pina') $$, $$ values ('Piña'), ('Espinacas') $$,
  'pro-a: al archivar «Piña casera» deja de salir');
update public.foods set archived_at = null where id = 'f1000000-0000-4000-8000-000000000012';
select results_eq($$ select name from public.search_foods('pina') $$, $$ values ('Piña casera'), ('Piña'), ('Espinacas') $$,
  'pro-a: al desarchivarla vuelve');
select lives_ok(
  $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Pizza casera', 250, 10, 30, 10) $$,
  'pro-a crea un alimento propio'
);
select results_eq($$ select name, is_own from public.search_foods('pizza') $$, $$ values ('Pizza casera', true) $$,
  'pro-a: el alimento recién creado se encuentra al instante');
select pg_temp.act_as('pro_b');
select is_empty($$ select * from public.search_foods('pizza') $$, 'pro-b: no encuentra el alimento nuevo de pro-a');

select * from finish();
rollback;
