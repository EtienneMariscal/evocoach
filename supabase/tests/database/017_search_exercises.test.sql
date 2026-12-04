-- Migración 016 (T4.5): semilla de ejercicios y su búsqueda (`search_exercises`).
--
-- Actores y fixture común: support/harness.psql (T1.14). Lo propio de esta prueba se monta aquí como postgres y se deshace al final:
--   ejercicios propios: pro-a «Mi press landmine» (Hombros, Barra) y «Mi ejercicio archivado» (archivado);
--                       pro-b «Secreto de pro B»; pro-sin-vínculo «Remo sin vínculo» (Espalda)
begin;

\ir support/harness.psql

select plan(48);

select pg_temp.setup_actors();

-- La semilla ---------------------------------------------------------------------------------------------------------------------
select is((select count(*) from public.exercises where source = 'seed' and owner_id is null), 62::bigint, 'la semilla trae 62 ejercicios globales');
select is((select count(distinct source_ref) from public.exercises where source = 'seed'), 62::bigint, 'cada uno con su source_ref único');
select is(
  (select count(*) from public.exercises where source = 'seed' and (instructions is not null or video_url is not null)),
  0::bigint,
  'sin instrucciones ni vídeo inventados'
);
select is((select count(*) from public.exercises where source = 'seed' and locale <> 'es-ES'), 0::bigint, 'todos en es-ES');

-- Volver a insertar la semilla no duplica nada (la migración usa on conflict … do nothing)
select lives_ok(
  $$ insert into public.exercises (source, source_ref, name, locale)
     values ('seed', 'seed-001', 'Otro nombre', 'es-ES')
     on conflict (source, source_ref) where source_ref is not null do nothing $$,
  'repetir la carga de un ejercicio de la semilla no falla'
);
select is((select count(*) from public.exercises where source = 'seed'), 62::bigint, '… ni duplica filas');

insert into public.exercises (id, owner_id, name, muscle_group, equipment, source)
values
  ('e1000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'Mi press landmine', 'Hombros', 'Barra', 'custom'),
  ('e1000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'Secreto de pro B', 'Pecho', null, 'custom'),
  ('e1000000-0000-4000-8000-000000000031', '33333333-3333-4333-8333-333333333333', 'Remo sin vínculo', 'Espalda', null, 'custom');
insert into public.exercises (id, owner_id, name, source, archived_at)
values ('e1000000-0000-4000-8000-000000000012', '11111111-1111-4111-8111-111111111111', 'Mi ejercicio archivado', 'custom', now());
update public.exercises set archived_at = now() where source = 'seed' and source_ref = 'seed-008';

-- Estructura y permisos ----------------------------------------------------------------------------------------------------------
select has_function('public', 'search_exercises', array['text', 'integer'], 'existe public.search_exercises');
select has_function('private', 'search_exercises', array['text', 'integer'], 'existe private.search_exercises');
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname = 'search_exercises'
    order by 1, 2
  $$,
  $$ values ('private', 'search_exercises', false, true, false), ('public', 'search_exercises', false, true, false) $$,
  'EXECUTE de search_exercises: solo authenticated'
);
select results_eq(
  $$
    select n.nspname::text collate "default", p.prosecdef, array_to_string(p.proconfig, ',')::text collate "default",
           p.provolatile::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname = 'search_exercises'
    order by 1
  $$,
  $$ values ('private', true, 'search_path=""', 's'), ('public', false, 'search_path=""', 's') $$,
  'public es SECURITY INVOKER y private SECURITY DEFINER; las dos con search_path vacío y STABLE'
);

-- Un profesional busca -------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');

select results_eq(
  $$ select name, muscle_group, equipment, instructions, video_url, source, is_own from public.search_exercises('dominadas') $$,
  $$ values ('Dominadas'::text, 'Espalda'::text, 'Peso corporal'::text, null::text, null::text, 'seed'::text, false) $$,
  'pro-a: encuentra «Dominadas» con su grupo, material, origen y is_own = false'
);
select results_eq($$ select name from public.search_exercises('DOMINADAS') $$, $$ values ('Dominadas') $$, 'pro-a: mayúsculas da lo mismo');
select results_eq($$ select name from public.search_exercises('biceps') $$,
  $$ values ('Curl de bíceps con barra'), ('Curl de bíceps con mancuernas'), ('Curl en polea'), ('Curl martillo'), ('Curl predicador') $$,
  'pro-a: «biceps» (sin tilde) encuentra el grupo Bíceps y, por nombre, lo ordena: ninguno empieza por «biceps»');
select results_eq($$ select name from public.search_exercises('barra remo') $$, $$ values ('Remo con barra') $$,
  'pro-a: por palabras en cualquier orden («barra remo» no encuentra el remo en polea ni el de mancuerna)');
select is_empty($$ select * from public.search_exercises('remo zumo') $$, 'pro-a: tienen que estar TODAS las palabras');

-- Busca también por grupo muscular
select is((select count(*) from public.search_exercises('abdomen')), 6::bigint, 'pro-a: «abdomen» encuentra los 6 ejercicios del grupo');
select is((select count(*) from public.search_exercises('hombros')), 8::bigint, 'pro-a: «hombros» = 7 de la semilla y «Mi press landmine», el propio');
select results_eq($$ select name from public.search_exercises('hombros press') $$,
  $$ values ('Mi press landmine'), ('Press de hombros con mancuernas'), ('Press militar con barra') $$,
  'pro-a: nombre y grupo se combinan («hombros press»): ninguno empieza por «hombros», así que lo propio va antes; no salen los press de pecho');

-- Orden: primero los que empiezan por la primera palabra, luego lo propio, luego por nombre
select results_eq($$ select name, is_own from public.search_exercises('mi') $$,
  $$ values ('Mi press landmine', true), ('Crunch abdominal', false), ('Dominadas', false), ('Press militar con barra', false), ('Rueda abdominal', false) $$,
  'pro-a: «mi» → antes el propio que empieza así y después, por nombre, los que lo llevan dentro («abdominal», «Dominadas», «militar»)');

-- `%`, `_` y `\` no son comodines
select is_empty($$ select * from public.search_exercises('%') $$, 'pro-a: «%» busca ese carácter, no «todo»');
select is_empty($$ select * from public.search_exercises('_') $$, 'pro-a: «_» busca ese carácter, no «cualquiera»');
select is_empty($$ select * from public.search_exercises('\') $$, 'pro-a: una barra invertida sola no rompe la búsqueda');
select is_empty($$ select * from public.search_exercises('press\') $$, 'pro-a: una barra invertida al final tampoco');

-- Texto vacío: los visibles = 61 de la semilla (uno archivado) + el propio; sin el archivado ni lo de otros
select is((select count(*) from public.search_exercises('', 100)), 62::bigint, 'pro-a: texto vacío = 61 de la semilla + 1 propio (con tope 100)');
select is((select count(*) from public.search_exercises('   ', 100)), 62::bigint, 'pro-a: solo espacios = lo mismo');
select is((select count(*) from public.search_exercises(null, 100)), 62::bigint, 'pro-a: texto nulo = lo mismo');
select is((select count(*) from public.search_exercises()), 50::bigint, 'pro-a: sin argumentos, el tope por defecto (50)');
select is(
  (select count(*) from public.search_exercises('', 100) where name in ('Mi ejercicio archivado', 'Secreto de pro B', 'Remo sin vínculo')),
  0::bigint,
  'pro-a: no ve su ejercicio archivado ni los propios de otros profesionales'
);
select is(
  (select count(*) from public.search_exercises('', 100) where source = 'seed' and name = (select name from public.exercises where source_ref = 'seed-008')),
  0::bigint,
  'pro-a: un ejercicio del catálogo archivado tampoco sale'
);
select is_empty($$ select * from public.search_exercises('secreto') $$, 'pro-a: buscar lo de pro-b por su nombre no lo encuentra');

-- Topes
select is((select count(*) from public.search_exercises('', 3)), 3::bigint, 'pro-a: p_limit = 3 da 3 filas');
select is((select count(*) from public.search_exercises('', 0)), 1::bigint, 'pro-a: p_limit = 0 se sube a 1');
select is((select count(*) from public.search_exercises('', -5)), 1::bigint, 'pro-a: un p_limit negativo se sube a 1');
select is((select count(*) from public.search_exercises('', 1000)), 62::bigint, 'pro-a: p_limit = 1000 se baja a 100 (hay 62)');
select results_eq(
  $$ select name from public.search_exercises('sentadilla sentadilla sentadilla sentadilla sentadilla sentadilla sentadilla sentadilla xxxx') $$,
  $$ values ('Sentadilla búlgara'), ('Sentadilla con barra'), ('Sentadilla frontal'), ('Sentadilla goblet') $$,
  'pro-a: solo cuentan las 8 primeras palabras (la 9.ª se ignora)'
);

-- Los demás profesionales ------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select results_eq($$ select name from public.search_exercises('secreto') $$, $$ values ('Secreto de pro B') $$, 'pro-b: encuentra lo suyo');
select is_empty($$ select * from public.search_exercises('landmine') $$, 'pro-b: no ve el ejercicio propio de pro-a');
select results_eq($$ select name from public.search_exercises('dominadas') $$, $$ values ('Dominadas') $$, 'pro-b: ve el catálogo');
select pg_temp.act_as('pro_sin_vinculo');
select results_eq($$ select name, is_own from public.search_exercises('remo sin') $$, $$ values ('Remo sin vínculo', true) $$,
  'pro-sin-vínculo busca igual: lo propio y el catálogo');

-- Quien no es profesional no ve nada -----------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is_empty($$ select * from public.search_exercises('') $$, 'cli-a (cliente vinculado a pro-a): lista vacía');
select is_empty($$ select * from public.search_exercises('dominadas') $$, 'cli-a: no encuentra ni el catálogo');
select pg_temp.act_as('cli_sin_rol');
select is_empty($$ select * from public.search_exercises('') $$, 'cli-sin-rol (alta sin completar): lista vacía');
select pg_temp.act_reset();
set local role authenticated;
select is_empty($$ select * from public.search_exercises('') $$, 'authenticated sin usuario (auth.uid() nulo): lista vacía');
select pg_temp.act_as('anon');
select throws_ok($$ select * from public.search_exercises('') $$, '42501', null, 'anon no ejecuta search_exercises');
select throws_ok($$ select * from private.search_exercises('', 10) $$, '42501', null, 'anon no ejecuta private.search_exercises');

-- Archivar o crear cambia lo que se encuentra ---------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ insert into public.exercises (owner_id, name, muscle_group) values ('11111111-1111-4111-8111-111111111111', 'Zancada lateral', 'Piernas') $$,
  'pro-a crea un ejercicio propio'
);
select results_eq($$ select name, is_own from public.search_exercises('zancada lateral') $$, $$ values ('Zancada lateral', true) $$,
  'pro-a: el ejercicio recién creado se encuentra al instante');
select pg_temp.act_as('pro_b');
select is_empty($$ select * from public.search_exercises('zancada lateral') $$, 'pro-b: no encuentra el ejercicio nuevo de pro-a');

select * from finish();
rollback;
