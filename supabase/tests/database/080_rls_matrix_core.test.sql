-- Matriz de RLS (T1.15): tabla × operación × actor para identidad, vínculo, catálogo y planes.
--
-- Qué comprueba: lo que cada actor puede hacer en cada tabla, una celda por actor y operación. Los actores son los de
-- support/harness.psql, en este orden: pro_a (profesional con un cliente), pro_b (otro profesional con otro cliente),
-- pro_sin_vinculo, cli_a (cliente de pro-a), cli_b (cliente de pro-b), cli_sin_rol (sin alta) y anon. Lo que cada tabla hace con
-- detalle lo prueba además su propio fichero (002–006); esta matriz es la vista de conjunto y falla si un permiso o una política
-- se mueven.
--
-- Cada celda es el resultado de ejecutar UNA sentencia como ese actor, deshecha después (ver `outcome`):
--   ok:N        la sentencia funcionó; N = lo que devuelve un `select count(*)` o las filas que toca un insert/update/delete
--   err:denied  permission denied (sin permiso de tabla ni de columna: el GRANT)
--   err:rls     la política de RLS rechaza la fila nueva
--   err:XXXXX   otro error de Postgres (p. ej. 23505, una clave duplicada que prueba que la política dejó pasar la fila)
-- Un `update` o un `delete` que RLS no deja tocar no da error: da `ok:0`.
--
-- Los select, update y delete NO llevan condición, a propósito: con un WHERE (o leyendo columnas en el SET) Postgres aplica
-- además la política de SELECT y se vería lo mismo si la política de UPDATE o DELETE estuviera abierta; sin condición decide
-- solo la política de cada operación. Por eso el N es TODO lo que ese actor puede ver o tocar en el montaje, de los dos
-- inquilinos (A: pro-a y cli-a; B: pro-b y cli-b). Los insert escriben una fila a nombre de A: solo debe poder pro-a.
begin;

\ir support/harness.psql

select plan(53);

select pg_temp.setup_actors();
-- La semilla de ejercicios (migración 016) no es parte de lo que prueba este fichero: se cuentan solo sus propios ejercicios.
delete from public.exercises where source = 'seed';

-- Montaje (como postgres) -------------------------------------------------------------------------------------
insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref)
values
  ('f0000000-0000-4000-8000-000000000001', null, 'Global', 100, 10, 10, 1, 'bedca', 'B001'),
  ('f0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'De pro-a', 100, 10, 10, 1, 'custom', null),
  ('f0000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'De pro-b', 100, 10, 10, 1, 'custom', null);
insert into public.food_portions (id, food_id, label, grams)
values
  ('90000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000011', '1 cucharada', 15),
  ('90000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000021', '1 plato', 200);
insert into public.exercises (id, owner_id, name, source, source_ref)
values
  ('e0000000-0000-4000-8000-000000000001', null, 'Global', 'seed', 'S001'),
  ('e0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'De pro-a', 'custom', null),
  ('e0000000-0000-4000-8000-000000000021', '22222222-2222-4222-8222-222222222222', 'De pro-b', 'custom', null);
-- Planes de A: plantilla, dieta activa, rutina activa, dieta en borrador y rutina en borrador (todos de cli-a salvo la plantilla); de B, una dieta activa
insert into public.plans (id, professional_id, client_id, kind, name, status, published_at, starts_on)
values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', null, 'diet', 'Plantilla de A', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000010', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa de A', 'active', now(), current_date),
  ('10000000-0000-4000-8000-000000000020', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina activa de A', 'active', now(), current_date),
  ('10000000-0000-4000-8000-000000000030', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta en borrador de A', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000050', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina en borrador de A', 'draft', null, null),
  ('10000000-0000-4000-8000-000000000110', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta activa de B', 'active', now(), current_date);
insert into public.plan_days (id, plan_id, position, name)
values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000010', 1, 'Día de la dieta activa'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000020', 1, 'Día de la rutina activa'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000030', 1, 'Día de la dieta en borrador'),
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000050', 1, 'Día de la rutina en borrador'),
  ('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000110', 1, 'Día de B'),
  ('20000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000001', 1, 'Día de la plantilla');
insert into public.diet_meals (id, plan_day_id, position, meal_type)
values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 1, 'breakfast'),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', 1, 'lunch'),
  ('30000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000011', 1, 'breakfast');
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g)
values
  ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 1, 'f0000000-0000-4000-8000-000000000011', 150),
  ('40000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003', 1, 'f0000000-0000-4000-8000-000000000001', 200),
  ('40000000-0000-4000-8000-000000000011', '30000000-0000-4000-8000-000000000011', 1, 'f0000000-0000-4000-8000-000000000021', 100);
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
values
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 1, 'e0000000-0000-4000-8000-000000000011', 3, 8, 10),
  ('50000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000005', 1, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10);

-- Utilidades ------------------------------------------------------------------------------------------------------
-- Resultado de una sentencia como un actor (ver la cabecera). La sentencia se deshace siempre (subtransacción con una excepción
-- propia), así que las celdas no se influyen entre sí.
create function pg_temp.outcome(p_actor text, p_sql text) returns text
language plpgsql
as $f$
declare
  v_n bigint;
  v_detail text;
begin
  perform pg_temp.act_as(p_actor);
  begin
    if p_sql ~* '^\s*select' then
      execute p_sql into v_n;
    else
      execute p_sql;
      get diagnostics v_n = row_count;
    end if;
    raise exception 'rollback' using errcode = 'P0100', detail = v_n::text;
  exception
    when sqlstate 'P0100' then
      get stacked diagnostics v_detail = pg_exception_detail;
      return 'ok:' || v_detail;
    when others then
      return 'err:' || case
        when sqlerrm like 'permission denied%' then 'denied'
        when sqlerrm like '%row-level security%' then 'rls'
        else sqlstate
      end;
  end;
end;
$f$;
-- Las siete celdas de una fila de la matriz, en el orden de los actores de la cabecera.
create function pg_temp.cells(p_sql text) returns text[]
language plpgsql
as $f$
declare
  v_cells text[] := '{}';
  v_actor text;
begin
  foreach v_actor in array array['pro_a', 'pro_b', 'pro_sin_vinculo', 'cli_a', 'cli_b', 'cli_sin_rol', 'anon'] loop
    v_cells := v_cells || pg_temp.outcome(v_actor, p_sql);
  end loop;
  perform pg_temp.act_reset();
  return v_cells;
end;
$f$;
grant execute on function pg_temp.outcome(text, text), pg_temp.cells(text) to public;

-- profiles: identidad: cada uno ve el suyo y el profesional ve el de sus clientes (el cliente no lee el perfil de su profesional: su nombre llegará por RPC); nadie inserta ni borra por la API
select is(pg_temp.cells($$ select count(*) from public.profiles $$),
  array['ok:2', 'ok:2', 'ok:1', 'ok:1', 'ok:1', 'ok:1', 'err:denied'],
  'profiles · select');
select is(pg_temp.cells($$ insert into public.profiles (id, role) values (gen_random_uuid(), 'client') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'profiles · insert');
select is(pg_temp.cells($$ update public.profiles set full_name = 'Probe' $$),
  array['ok:1', 'ok:1', 'ok:1', 'ok:1', 'ok:1', 'ok:1', 'err:denied'],
  'profiles · update');
select is(pg_temp.cells($$ delete from public.profiles $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'profiles · delete');

-- professional_profiles
select is(pg_temp.cells($$ select count(*) from public.professional_profiles $$),
  array['ok:1', 'ok:1', 'ok:1', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'professional_profiles · select');
select is(pg_temp.cells($$ insert into public.professional_profiles (user_id, specialties) values ('11111111-1111-4111-8111-111111111111', array['nutrition']::public.specialty[]) $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'professional_profiles · insert');
select is(pg_temp.cells($$ update public.professional_profiles set business_name = 'Probe' $$),
  array['ok:1', 'ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'professional_profiles · update');
select is(pg_temp.cells($$ delete from public.professional_profiles $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'professional_profiles · delete');

-- client_profiles
select is(pg_temp.cells($$ select count(*) from public.client_profiles $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'client_profiles · select');
select is(pg_temp.cells($$ insert into public.client_profiles (user_id, birth_date, sex, height_cm, goal_text) values ('44444444-4444-4444-8444-444444444444', date '1990-05-01', 'female', 165, 'Probe') $$),
  array['err:rls', 'err:rls', 'err:rls', 'err:23505', 'err:rls', 'err:rls', 'err:denied'],
  'client_profiles · insert');
select is(pg_temp.cells($$ update public.client_profiles set goal_text = 'Probe' $$),
  array['ok:0', 'ok:0', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'client_profiles · update');
select is(pg_temp.cells($$ delete from public.client_profiles $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'client_profiles · delete');

-- invitations: vínculo: la API solo lee invitaciones y vínculos (altas, canje y bajas van por RPC)
select is(pg_temp.cells($$ select count(*) from public.invitations $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'invitations · select');
select is(pg_temp.cells($$ insert into public.invitations (professional_id, code) values ('11111111-1111-4111-8111-111111111111', 'ZZZZ2222') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'invitations · insert');
select is(pg_temp.cells($$ update public.invitations set status = 'revoked' $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'invitations · update');
select is(pg_temp.cells($$ delete from public.invitations $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'invitations · delete');

-- client_links
select is(pg_temp.cells($$ select count(*) from public.client_links $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'client_links · select');
select is(pg_temp.cells($$ insert into public.client_links (professional_id, client_id, status) values ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555', 'pending') $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'client_links · insert');
select is(pg_temp.cells($$ update public.client_links set status = 'ended' $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'client_links · update');
select is(pg_temp.cells($$ delete from public.client_links $$),
  array['err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied', 'err:denied'],
  'client_links · delete');

-- foods: catálogo: el profesional ve el catálogo global y lo suyo y escribe solo lo suyo; el cliente no lee el catálogo
select is(pg_temp.cells($$ select count(*) from public.foods $$),
  array['ok:2', 'ok:2', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'foods · select');
select is(pg_temp.cells($$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ('11111111-1111-4111-8111-111111111111', 'Probe', 1, 1, 1, 1) $$),
  array['ok:1', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:denied'],
  'foods · insert');
select is(pg_temp.cells($$ update public.foods set name = 'Probe' $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'foods · update');
select is(pg_temp.cells($$ delete from public.foods $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'foods · delete');

-- food_portions
select is(pg_temp.cells($$ select count(*) from public.food_portions $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'food_portions · select');
select is(pg_temp.cells($$ insert into public.food_portions (food_id, label, grams) values ('f0000000-0000-4000-8000-000000000011', 'Probe', 10) $$),
  array['ok:1', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:denied'],
  'food_portions · insert');
select is(pg_temp.cells($$ update public.food_portions set label = 'Probe' $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'food_portions · update');
select is(pg_temp.cells($$ delete from public.food_portions $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'food_portions · delete');

-- exercises: ejercicios: igual, y el cliente lee solo los de sus planes publicados (cli-a lee el de pro-a porque está en su rutina)
select is(pg_temp.cells($$ select count(*) from public.exercises $$),
  array['ok:2', 'ok:2', 'ok:1', 'ok:1', 'ok:0', 'ok:0', 'err:denied'],
  'exercises · select');
select is(pg_temp.cells($$ insert into public.exercises (owner_id, name) values ('11111111-1111-4111-8111-111111111111', 'Probe') $$),
  array['ok:1', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:denied'],
  'exercises · insert');
select is(pg_temp.cells($$ update public.exercises set name = 'Probe' $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'exercises · update');
select is(pg_temp.cells($$ delete from public.exercises $$),
  array['ok:1', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'exercises · delete');

-- plans: planes: el profesional ve y edita todo lo suyo salvo lo archivado y borra plantillas y borradores; el cliente solo lee lo publicado
select is(pg_temp.cells($$ select count(*) from public.plans $$),
  array['ok:5', 'ok:1', 'ok:0', 'ok:2', 'ok:1', 'ok:0', 'err:denied'],
  'plans · select');
select is(pg_temp.cells($$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Probe') $$),
  array['ok:1', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:denied'],
  'plans · insert');
select is(pg_temp.cells($$ update public.plans set name = 'Probe' $$),
  array['ok:5', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'plans · update');
select is(pg_temp.cells($$ delete from public.plans $$),
  array['ok:3', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'plans · delete');

-- plan_days
select is(pg_temp.cells($$ select count(*) from public.plan_days $$),
  array['ok:5', 'ok:1', 'ok:0', 'ok:2', 'ok:1', 'ok:0', 'err:denied'],
  'plan_days · select');
select is(pg_temp.cells($$ insert into public.plan_days (plan_id, position, name) values ('10000000-0000-4000-8000-000000000030', 2, 'Probe') $$),
  array['ok:1', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:rls', 'err:denied'],
  'plan_days · insert');
select is(pg_temp.cells($$ update public.plan_days set name = 'Probe' $$),
  array['ok:5', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'plan_days · update');
select is(pg_temp.cells($$ delete from public.plan_days $$),
  array['ok:5', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'plan_days · delete');

-- diet_meals: comidas, ítems de comida y ejercicios de rutina: al insertar, el trigger que copia el plan rechaza con 42501 («… not available») antes de que actúe la política
select is(pg_temp.cells($$ select count(*) from public.diet_meals $$),
  array['ok:2', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'diet_meals · select');
select is(pg_temp.cells($$ insert into public.diet_meals (plan_day_id, position, meal_type) values ('20000000-0000-4000-8000-000000000003', 2, 'dinner') $$),
  array['ok:1', 'err:42501', 'err:42501', 'err:42501', 'err:42501', 'err:42501', 'err:denied'],
  'diet_meals · insert');
select is(pg_temp.cells($$ update public.diet_meals set label = 'Probe' $$),
  array['ok:2', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'diet_meals · update');
select is(pg_temp.cells($$ delete from public.diet_meals $$),
  array['ok:2', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'diet_meals · delete');

-- diet_meal_items
select is(pg_temp.cells($$ select count(*) from public.diet_meal_items $$),
  array['ok:2', 'ok:1', 'ok:0', 'ok:1', 'ok:1', 'ok:0', 'err:denied'],
  'diet_meal_items · select');
select is(pg_temp.cells($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values ('30000000-0000-4000-8000-000000000003', 2, 'f0000000-0000-4000-8000-000000000001', 50) $$),
  array['ok:1', 'err:42501', 'err:42501', 'err:42501', 'err:42501', 'err:42501', 'err:denied'],
  'diet_meal_items · insert');
select is(pg_temp.cells($$ update public.diet_meal_items set notes = 'Probe' $$),
  array['ok:2', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'diet_meal_items · update');
select is(pg_temp.cells($$ delete from public.diet_meal_items $$),
  array['ok:2', 'ok:1', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'diet_meal_items · delete');

-- routine_exercises
select is(pg_temp.cells($$ select count(*) from public.routine_exercises $$),
  array['ok:2', 'ok:0', 'ok:0', 'ok:1', 'ok:0', 'ok:0', 'err:denied'],
  'routine_exercises · select');
select is(pg_temp.cells($$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) values ('20000000-0000-4000-8000-000000000005', 2, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10) $$),
  array['ok:1', 'err:42501', 'err:42501', 'err:42501', 'err:42501', 'err:42501', 'err:denied'],
  'routine_exercises · insert');
select is(pg_temp.cells($$ update public.routine_exercises set notes = 'Probe' $$),
  array['ok:2', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'routine_exercises · update');
select is(pg_temp.cells($$ delete from public.routine_exercises $$),
  array['ok:2', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'ok:0', 'err:denied'],
  'routine_exercises · delete');

-- La matriz no se queda atrás: cada tabla de public tiene que estar en ella o en la lista de las que cubre la otra matriz
-- (081: registro del cliente, check-ins, notificaciones, cumplimiento y Storage).
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
   from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and c.relname <> all (array[
       'profiles', 'professional_profiles', 'client_profiles', 'invitations', 'client_links',
       'foods', 'food_portions', 'exercises',
       'plans', 'plan_days', 'diet_meals', 'diet_meal_items', 'routine_exercises'
     ])
     and c.relname <> all (array[
       -- las cubre 081
       'meal_completions', 'workout_logs', 'workout_set_logs', 'body_measurements', 'progress_photos', 'client_activity',
       'checkin_templates', 'checkin_questions', 'checkins', 'checkin_answers',
       'push_tokens', 'notification_preferences', 'reminders', 'notifications',
       'consents', 'access_logs', 'deletion_requests', 'data_exports', 'app_config'
     ])),
  '',
  'toda tabla de public está en una de las dos matrices (si falla, hay una tabla nueva sin matriz)'
);

select * from finish();
rollback;
