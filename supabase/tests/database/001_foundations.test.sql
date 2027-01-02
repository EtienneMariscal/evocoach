-- Migración 001 (T1.2): extensiones, permisos por defecto, esquema `private` y tipos enumerados.
begin;

select plan(19);

-- Extensiones -------------------------------------------------------------------------------------------------
select has_extension('extensions', 'pg_trgm', 'pg_trgm está instalada en extensions');
select has_extension('extensions', 'unaccent', 'unaccent está instalada en extensions');

-- Tipos enumerados: nombres y valores exactos (los valores solo pueden crecer) ----------------------------------
select results_eq(
  $$
    -- `name` usa la colación "C": se pasa a la de por defecto para poder compararlo con los literales.
    select t.typname::text collate "default", array_agg(e.enumlabel::text collate "default" order by e.enumsortorder)
    from pg_type t
    join pg_enum e on e.enumtypid = t.oid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
    group by t.typname
    order by t.typname
  $$,
  $$
    values
      ('access_action', array['view_client', 'view_photo', 'view_measurements', 'view_checkin', 'export_data']),
      ('checkin_status', array['pending', 'submitted', 'reviewed']),
      ('completion_status', array['done', 'skipped']),
      ('consent_purpose', array['terms', 'privacy_policy', 'health_data', 'progress_photos', 'analytics']),
      ('invitation_status', array['pending', 'redeemed', 'expired', 'revoked']),
      ('link_status', array['pending', 'active', 'ended']),
      ('meal_type', array['breakfast', 'mid_morning', 'lunch', 'snack', 'dinner', 'other']),
      ('measure_type', array['weight', 'waist', 'hip', 'chest', 'arm', 'thigh', 'body_fat_pct']),
      ('notification_kind', array['checkin_due', 'plan_published', 'client_inactive', 'invitation_redeemed', 'reminder']),
      ('notification_status', array['queued', 'sent', 'failed', 'cancelled']),
      ('photo_pose', array['front', 'side', 'back']),
      ('plan_kind', array['diet', 'routine']),
      ('plan_status', array['draft', 'active', 'archived']),
      ('question_type', array['scale', 'number', 'yes_no', 'single_choice', 'multi_choice', 'text']),
      ('report_reason', array['sexual', 'minor', 'harassment', 'danger', 'impersonation', 'privacy', 'other']),
      ('sex', array['female', 'male', 'other', 'unspecified']),
      ('specialty', array['nutrition', 'training']),
      ('user_role', array['professional', 'client']),
      ('workout_status', array['in_progress', 'completed', 'skipped'])
  $$,
  'los 18 enums de public tienen los valores del plan'
);

-- Esquema private: `authenticated` y, desde la 032 (T8.7), `service_role` solo pueden USARLO --------------------
select has_schema('private', 'existe el esquema private');
select schema_privs_are('private', 'authenticated', array['USAGE'], 'authenticated solo tiene USAGE en private');
select schema_privs_are('private', 'anon', array[]::text[], 'anon no tiene ningún permiso en private');
-- USAGE solo deja nombrar objetos: cada función concede su EXECUTE aparte. Qué ejecuta service_role lo fija 043_send_push.
select schema_privs_are('private', 'service_role', array['USAGE'], 'service_role solo tiene USAGE en private');

-- Permisos por defecto: un objeto nuevo creado por `postgres` no llega a los roles de la API -------------------
create table public.t_default_privs (id int);
create sequence public.s_default_privs;
create function public.f_default_privs() returns int language sql as 'select 1';
create function private.f_default_privs() returns int language sql as 'select 1';

select table_privs_are('public', 't_default_privs', 'anon', array[]::text[], 'tabla nueva: anon sin permisos');
select table_privs_are('public', 't_default_privs', 'authenticated', array[]::text[], 'tabla nueva: authenticated sin permisos');
select table_privs_are('public', 't_default_privs', 'service_role', array[]::text[], 'tabla nueva: service_role sin permisos');

select sequence_privs_are('public', 's_default_privs', 'anon', array[]::text[], 'secuencia nueva: anon sin permisos');
select sequence_privs_are('public', 's_default_privs', 'authenticated', array[]::text[], 'secuencia nueva: authenticated sin permisos');
select sequence_privs_are('public', 's_default_privs', 'service_role', array[]::text[], 'secuencia nueva: service_role sin permisos');

select function_privs_are('public', 'f_default_privs', array[]::name[], 'anon', array[]::text[], 'función nueva: anon sin EXECUTE');
select function_privs_are('public', 'f_default_privs', array[]::name[], 'authenticated', array[]::text[], 'función nueva: authenticated sin EXECUTE');

-- PUBLIC es el origen del EXECUTE implícito: debe haber un ACL explícito que no lo incluya.
select is(
  (
    select count(*)
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.f_default_privs()'::regprocedure and a.grantee = 0
  ),
  0::bigint,
  'función nueva en public: PUBLIC sin EXECUTE'
);
select is(
  (
    select count(*)
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'private.f_default_privs()'::regprocedure and a.grantee = 0
  ),
  0::bigint,
  'función nueva en private: PUBLIC sin EXECUTE'
);

-- Las extensiones se instalaron antes de quitar el EXECUTE a PUBLIC: siguen siendo utilizables ------------------
select function_privs_are('extensions', 'similarity', array['text', 'text']::name[], 'authenticated', array['EXECUTE'], 'authenticated puede usar similarity()');
select function_privs_are('extensions', 'unaccent', array['text']::name[], 'authenticated', array['EXECUTE'], 'authenticated puede usar unaccent()');

select * from finish();

rollback;
