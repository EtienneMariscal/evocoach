-- Migración 051 (T9.1, ADR 0115): avisar a todas las cuentas, que cada una lo vea hasta que lo marque y saber quién lo ha visto.
--
-- Actores y fixture común: support/harness.psql (T1.14). Todo se deshace al final.
begin;

\ir support/harness.psql

select plan(35);

select pg_temp.setup_actors();
delete from private.announcements;
-- Los títulos que ve quien tiene la sesión, en el orden en que los da.
create function pg_temp.seen() returns text language sql as $f$ select coalesce(string_agg(title, ', ' order by n), '') from public.my_announcements() with ordinality as m (id, title, body, link, n) $f$;
grant execute on function pg_temp.seen() to public;
create temp table ids (name text primary key, id uuid);
grant select on ids to public;
create function pg_temp.ann(p_name text) returns uuid language sql as $f$ select id from ids where name = p_name $f$;
grant execute on function pg_temp.ann(text) to public;

-- 1. Permisos -------------------------------------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(r || ':' || p.pronamespace::regnamespace || '.' || p.proname, ', ' order by r, p.pronamespace::regnamespace::text, p.proname)
   from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) as r
   where p.proname in ('my_announcements', 'read_announcement', 'announce', 'announcement_recipients') and has_function_privilege(r, p.oid, 'execute')),
  'authenticated:private.my_announcements, authenticated:private.read_announcement, authenticated:public.my_announcements, authenticated:public.read_announcement',
  'la API solo puede ver los suyos y marcarlos: ni publicar ni sacar los correos'
);
select is(
  (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) as r cross join unnest(array['private.announcements', 'private.announcement_reads']) as t
   where has_table_privilege(r, t, 'select, insert, update, delete, truncate, references, trigger')),
  0::bigint, 'y nadie llega a las tablas'
);
select is(
  (select string_agg(p.proname || ':' || p.pronamespace::regnamespace || ':' || p.prosecdef, ', ' order by p.proname, p.pronamespace::regnamespace::text)
   from pg_proc p where p.proname in ('my_announcements', 'read_announcement', 'announce', 'announcement_recipients') and p.proconfig = array['search_path=""']),
  'announce:private:false, announcement_recipients:private:false, my_announcements:private:true, my_announcements:public:false, read_announcement:private:true, read_announcement:public:false',
  'solo son DEFINER las dos privadas que llama la app, y todas llevan el search_path vacío'
);

-- 2. Publicar --------------------------------------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into ids values ('todos', private.announce(E'  Cambian los términos \n', E'Desde el 1 de marzo.\n\nLéelos antes. ', 'terms')) $$, 'un aviso para todos, con su enlace y dos párrafos'
);
select results_eq(
  $$ select title, body, link, audience::text, ends_at - created_at from private.announcements $$,
  $$ values ('Cambian los términos', E'Desde el 1 de marzo.\n\nLéelos antes.', 'terms', null::text, interval '60 days') $$, 'sin los bordes, y por defecto durante 60 días'
);
select throws_ok($$ select private.announce(null, 'x') $$, '23502', null, 'hace falta un título');
select throws_ok($$ select private.announce('x', null) $$, '23502', null, 'y un texto');
select throws_ok($$ select private.announce(' ', 'x') $$, '23514', null, 'que no sea un hueco');
select throws_ok($$ select private.announce('x', U&'\200B') $$, '23514', null, 'ni algo que no se ve');
select throws_ok($$ select private.announce(repeat('a', 81), 'x') $$, '23514', null, 'un título de más de 80 caracteres no');
select throws_ok($$ select private.announce('x', repeat('a', 1001)) $$, '23514', null, 'ni un texto de más de 1000');
select throws_ok($$ select private.announce('x', 'y', 'https://evocoach.es') $$, '23514', null, 'el enlace es una página conocida, no una dirección');
select throws_ok($$ select private.announce('x', 'y', p_days => 0) $$, '22023', 'validation', 'dura al menos un día');
select throws_ok($$ select private.announce('x', 'y', p_days => 366) $$, '22023', 'validation', 'y como mucho un año');
select throws_ok($$ select private.announce('x', 'y', p_days => null) $$, '22023', 'validation', 'no para siempre');

-- 3. Quién lo ve -----------------------------------------------------------------------------------------------------------------------------------
-- Se escriben a propósito en otro orden que el de su fecha.
insert into ids values ('profesionales', private.announce('Solo profesionales', 'x', null, 'professional')), ('clientes', private.announce('Solo clientes', 'x', null, 'client')),
  ('pasado', private.announce('Ya no', 'x')), ('viejo', private.announce('El primero', repeat('ñ', 1000)));
update private.announcements set ends_at = now() where id = pg_temp.ann('pasado');
update private.announcements set created_at = now() - interval '1 day' where id = pg_temp.ann('viejo');
update private.announcements set created_at = now() + interval '1 minute' where audience is not null;
select pg_temp.act_as('cli_a');
select is(pg_temp.seen(), 'El primero, Cambian los términos, Solo clientes', 'un cliente ve los de todos y los de clientes que siguen en marcha, el más antiguo primero');
select results_eq(
  $$ select id, body, link from public.my_announcements() where title = 'Cambian los términos' $$,
  $$ values (pg_temp.ann('todos'), E'Desde el 1 de marzo.\n\nLéelos antes.', 'terms') $$, 'con su texto y su enlace'
);
select pg_temp.act_as('pro_a');
select is(pg_temp.seen(), 'El primero, Cambian los términos, Solo profesionales', 'y un profesional, los suyos');
select pg_temp.act_as('cli_sin_rol');
select is(pg_temp.seen(), 'El primero, Cambian los términos', 'sin terminar el alta, los de todos');
select pg_temp.act_as('99999999-9999-4999-8999-999999999999');
select is(pg_temp.seen(), '', 'con la sesión de una cuenta que ya no existe, ninguno');
select pg_temp.act_as('anon');
select throws_ok($$ select * from public.my_announcements() $$, '42501', 'permission denied for function my_announcements', 'sin sesión no se ve nada');
select throws_ok($$ select public.read_announcement(pg_temp.ann('todos')) $$, '42501', 'permission denied for function read_announcement', 'ni se marca');

-- 4. Marcarlo ---------------------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.read_announcement(pg_temp.ann('todos')) $$, 'cli-a lo marca como leído');
select is(pg_temp.seen(), 'El primero, Solo clientes', 'y deja de verlo');
select pg_temp.act_as('pro_a');
select is(pg_temp.seen(), 'El primero, Cambian los términos, Solo profesionales', 'los demás lo siguen viendo');
select pg_temp.act_reset();
update private.announcement_reads set read_at = '2027-01-01 10:00:00+00';
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.read_announcement(pg_temp.ann('todos')) $$, 'marcarlo otra vez no falla');
select lives_ok($$ select public.read_announcement(pg_temp.ann('profesionales')) $$, 'ni marcar uno que no es para él');
select lives_ok($$ select public.read_announcement(pg_temp.ann('pasado')) $$, 'ni uno que ya terminó');
select lives_ok($$ select public.read_announcement(null) $$, 'ni ninguno');
select pg_temp.act_as('99999999-9999-4999-8999-999999999999');
select lives_ok($$ select public.read_announcement(pg_temp.ann('todos')) $$, 'ni desde una cuenta que ya no existe');
select pg_temp.act_reset();
select results_eq(
  $$ select announcement_id, user_id, read_at from private.announcement_reads $$,
  $$ values (pg_temp.ann('todos'), pg_temp.actor('cli_a'), timestamptz '2027-01-01 10:00:00+00') $$, 'pero solo queda anotada la primera vez del que sí veía'
);

-- 5. A quién escribir ---------------------------------------------------------------------------------------------------------------------------------
update auth.users set email_confirmed_at = null where id = pg_temp.actor('cli_b');
select results_eq(
  $$ select email, read_at is not null from private.announcement_recipients(pg_temp.ann('todos')) where email in ('cli-a@evocoach.test', 'cli-b@evocoach.test', 'cli-sin-rol@evocoach.test', 'pro-a@evocoach.test') $$,
  $$ values ('cli-a@evocoach.test', true), ('cli-sin-rol@evocoach.test', false), ('pro-a@evocoach.test', false) $$, 'todas las cuentas con el correo confirmado, también sin el alta, y si lo han leído'
);
select is(
  (select count(*) from private.announcement_recipients(pg_temp.ann('todos'))), (select count(*) from auth.users where email_confirmed_at is not null), 'ni una menos'
);
select is(
  (select string_agg(distinct p.role::text, ', ') from private.announcement_recipients(pg_temp.ann('clientes')) r join auth.users u on u.email = r.email join public.profiles p on p.id = u.id), 'client',
  'si es para los clientes, solo los suyos'
);

-- 6. Lo que se va -------------------------------------------------------------------------------------------------------------------------------------
delete from private.announcements where id = pg_temp.ann('todos');
select is((select count(*) from private.announcement_reads), 0::bigint, 'al borrar un aviso se va quién lo leyó');

select * from finish();
rollback;
