-- Guardas estructurales (T1.17): reglas que valen para CUALQUIER tabla, vista o función, presente o futura. Si alguien añade
-- una tabla sin RLS, una vista sin `security_invoker` o una función `SECURITY DEFINER` sin `search_path` vacío, esta prueba
-- falla y el job `db-check` rompe el CI. No sustituye a las pruebas de cada migración (permisos y políticas concretas): las
-- complementa con lo que no se puede olvidar.
--
-- Cada aserción devuelve la lista de infractores (vacía si todo va bien), de modo que un fallo dice qué objeto es.
-- Las funciones de extensiones (pgcrypto, pg_trgm…) quedan fuera: no son nuestras y su ACL la fija la extensión.
begin;

select plan(24);

-- 1. RLS ---------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity),
  '',
  'toda tabla de public tiene RLS activado'
);
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid)),
  '',
  'toda tabla de public tiene al menos una política'
);
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace = 'private'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity),
  '',
  'toda tabla de private tiene RLS activado'
);
select is(
  (select coalesce(string_agg(c.relname || '.' || p.polname, ', ' order by c.relname, p.polname), '')
   from pg_policy p join pg_class c on c.oid = p.polrelid
   where c.relnamespace in ('public'::regnamespace, 'storage'::regnamespace)
     and p.polroles <> array[(select oid from pg_roles where rolname = 'authenticated')]),
  '',
  'toda política de public y de storage vale solo para authenticated (ninguna para PUBLIC ni para anon)'
);
select is(
  (select coalesce(string_agg(c.relname || '.' || p.polname, ', ' order by c.relname, p.polname), '')
   from pg_policy p join pg_class c on c.oid = p.polrelid
   where c.relnamespace = 'public'::regnamespace
     and (pg_get_expr(p.polqual, p.polrelid) = 'true' or pg_get_expr(p.polwithcheck, p.polrelid) = 'true')
     and p.polname not in ('app_config_select')),
  '',
  'ninguna política de public es «true» (salvo la lista de permitidas: la configuración pública de la app)'
);

-- 2. anon no ve nada --------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and (case when c.relkind in ('r', 'p', 'v', 'm', 'f') then
         has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
         or has_any_column_privilege('anon', c.oid, 'select, insert, update, references') else false end)),
  '',
  'anon no tiene ningún permiso sobre tablas ni vistas de public ni de private'
);
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind = 'S'
     and (case when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'usage, select, update') else false end)),
  '',
  'anon no tiene ningún permiso sobre secuencias'
);
select is(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ', ' order by n.nspname, p.proname), '')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and has_function_privilege('anon', p.oid, 'execute')),
  '',
  'anon no puede ejecutar ninguna función de public ni de private (tampoco por PUBLIC)'
);
select is(
  (select coalesce(string_agg(n.nspname, ', ' order by n.nspname), '') from pg_namespace n
   where n.nspname in ('private') and has_schema_privilege('anon', n.oid, 'usage')),
  '',
  'anon no tiene USAGE en el esquema private'
);
select is(
  (select coalesce(string_agg(r.rolname || '@' || n.nspname, ', ' order by r.rolname, n.nspname), '')
   from pg_roles r cross join pg_namespace n
   where r.rolname in ('anon', 'authenticated', 'service_role') and n.nspname in ('public', 'private')
     and has_schema_privilege(r.oid, n.oid, 'create')),
  '',
  'ni anon, ni authenticated ni service_role pueden crear objetos en public ni en private'
);
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace = 'private'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and (case when c.relkind in ('r', 'p', 'v', 'm', 'f') then
         has_table_privilege('authenticated', c.oid, 'select, insert, update, delete, truncate, references, trigger')
         or has_any_column_privilege('authenticated', c.oid, 'select, insert, update, references') else false end)),
  '',
  'authenticated no tiene ningún permiso sobre las tablas de private (solo se llega por funciones)'
);
select is(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ', ' order by n.nspname, p.proname), '')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.prorettype = 'trigger'::regtype
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))),
  '',
  'las funciones de trigger de private no las ejecuta nadie de la API'
);
select is(
  (select coalesce(string_agg(r.rolname, ', ' order by r.rolname), '') from pg_roles r
   where r.rolname in ('anon', 'authenticated') and (r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb)),
  '',
  'anon y authenticated no son superusuario, ni se saltan RLS, ni crean roles o bases de datos'
);

-- 3. Vistas -------------------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
     and coalesce((select o.option_value from pg_options_to_table(c.reloptions) o where o.option_name = 'security_invoker'), 'false')
       not in ('true', 'on', '1', 'yes')),
  '',
  'toda vista de public es security_invoker (respeta la RLS de quien la consulta)'
);
select is(
  (select count(*) from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind = 'm'),
  0::bigint,
  'no hay vistas materializadas en public ni en private (no tienen RLS)'
);

-- 4. Funciones -----------------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ', ' order by n.nspname, p.proname), '')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosecdef
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and not ('search_path=""' = any (coalesce(p.proconfig, '{}'::text[])))),
  '',
  'toda función SECURITY DEFINER tiene search_path vacío'
);
select is(
  (select coalesce(string_agg(p.proname, ', ' order by p.proname), '') from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  '',
  'ninguna función SECURITY DEFINER vive en public (la API las expondría; van en private tras una envoltura)'
);

-- 5. Tiempo real --------------------------------------------------------------------------------------------------------------
select is(
  (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname in ('public', 'private')),
  0::bigint,
  'ninguna tabla de public ni de private se publica por Realtime (los datos de salud no salen por ahí)'
);

-- 6. Las propias guardas funcionan: un objeto infractor se detecta ----------------------------------------------------------------
create table public.zz_guard_probe (id int);
select isnt(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity),
  '',
  'la guarda de RLS detecta una tabla nueva sin RLS'
);
alter table public.zz_guard_probe enable row level security;
select isnt(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid)),
  '',
  'la guarda de políticas detecta una tabla con RLS y sin políticas'
);
grant select on public.zz_guard_probe to anon;
select isnt(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and (case when c.relkind in ('r', 'p', 'v', 'm', 'f') then
         has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
         or has_any_column_privilege('anon', c.oid, 'select, insert, update, references') else false end)),
  '',
  'la guarda de anon detecta un permiso concedido'
);
create view public.zz_guard_view as select id from public.zz_guard_probe;
select isnt(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
     and coalesce((select o.option_value from pg_options_to_table(c.reloptions) o where o.option_name = 'security_invoker'), 'false')
       not in ('true', 'on', '1', 'yes')),
  '',
  'la guarda de vistas detecta una vista sin security_invoker'
);
create function public.zz_guard_fn() returns int language sql security definer as $$ select 1 $$;
-- (la migración 001 ya quita el EXECUTE a PUBLIC de las funciones nuevas; se concede a mano para simular el descuido)
grant execute on function public.zz_guard_fn() to public;
select isnt(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ', ' order by n.nspname, p.proname), '')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosecdef
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and not ('search_path=""' = any (coalesce(p.proconfig, '{}'::text[])))),
  '',
  'la guarda de SECURITY DEFINER detecta una función sin search_path'
);
select isnt(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ', ' order by n.nspname, p.proname), '')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and has_function_privilege('anon', p.oid, 'execute')),
  '',
  'la guarda de funciones detecta una ejecutable por anon (PUBLIC por defecto)'
);

select * from finish();
rollback;
