-- T1.2 · Migración 001: extensiones, permisos por defecto, esquema `private` y tipos enumerados.
--
-- No crea tablas, así que aquí no hay RLS. Las migraciones que creen tablas (T1.3 en adelante) llevan RLS y
-- GRANT explícitos en la misma migración (ADR 0012).

-- 1. Extensiones --------------------------------------------------------------------------------------------
-- Van antes de tocar los permisos por defecto (apartado 2): así sus funciones conservan los permisos con los
-- que las instala cada extensión. Una extensión que se instale más tarde con el rol `postgres` no tendrá
-- EXECUTE para PUBLIC y necesitará un GRANT explícito.
--
-- Búsqueda de alimentos y ejercicios tolerante a acentos (T1.5).
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;
--
-- pg_cron y pg_net (el plan las ponía aquí) se instalan cuando se usan, en T7.8 y T8.7. pg_net concede EXECUTE
-- sobre net.http_get y net.http_post a anon y authenticated, y `postgres` no puede revocarlo (los concedió
-- supabase_admin): no merece la pena tenerlo instalado sin usarlo. El esquema `net` no está expuesto en la API.

-- 2. Permisos por defecto -----------------------------------------------------------------------------------
-- Las migraciones se ejecutan como `postgres`. Su configuración por defecto reparte permisos a los roles de la
-- API sobre todo objeto nuevo de `public`: ni siquiera con auto_expose_new_tables=false se quitan TRUNCATE,
-- REFERENCES, TRIGGER y MAINTAIN, y TRUNCATE no pasa por RLS. Se retiran para que cada migración conceda de
-- forma explícita lo mínimo y solo a `authenticated` (y a `service_role` donde haga falta; nunca a `anon`).
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;

-- Postgres da EXECUTE a PUBLIC (y por tanto a `anon`) a toda función nueva. Se quita para las funciones que cree
-- `postgres` en cualquier esquema: cada función concede EXECUTE solo a `authenticated` (ADR 0012). Las que cree
-- otro rol (por ejemplo, supabase_admin desde el panel) no cambian.
alter default privileges for role postgres revoke execute on functions from public;

-- 3. Esquema `private` ----------------------------------------------------------------------------------------
-- Funciones auxiliares SECURITY DEFINER para las políticas RLS. La API solo expone `public`, así que nada de
-- este esquema es alcanzable por REST. `authenticated` necesita USAGE porque las políticas se evalúan con sus
-- privilegios; cada función concede además su propio EXECUTE.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- 4. Tipos enumerados -----------------------------------------------------------------------------------------
-- Solo se pueden añadir valores (ALTER TYPE ... ADD VALUE) o renombrarlos; quitar uno exige sustituir el tipo.
-- Los valores son identificadores estables: la interfaz los traduce con i18n.
create type public.user_role as enum ('professional', 'client');
create type public.specialty as enum ('nutrition', 'training');
create type public.sex as enum ('female', 'male', 'other', 'unspecified');

create type public.link_status as enum ('pending', 'active', 'ended');
create type public.invitation_status as enum ('pending', 'redeemed', 'expired', 'revoked');

create type public.plan_kind as enum ('diet', 'routine');
create type public.plan_status as enum ('draft', 'active', 'archived');
create type public.meal_type as enum ('breakfast', 'mid_morning', 'lunch', 'snack', 'dinner', 'other');

create type public.completion_status as enum ('done', 'skipped');
create type public.workout_status as enum ('in_progress', 'completed', 'skipped');
create type public.measure_type as enum ('weight', 'waist', 'hip', 'chest', 'arm', 'thigh', 'body_fat_pct');
create type public.photo_pose as enum ('front', 'side', 'back');

create type public.question_type as enum ('scale', 'number', 'yes_no', 'single_choice', 'multi_choice', 'text');
create type public.checkin_status as enum ('pending', 'submitted', 'reviewed');

create type public.notification_kind as enum ('checkin_due', 'plan_published', 'client_inactive', 'invitation_redeemed', 'reminder');
create type public.notification_status as enum ('queued', 'sent', 'failed', 'cancelled');

create type public.consent_purpose as enum ('terms', 'privacy_policy', 'health_data', 'progress_photos', 'analytics');
create type public.access_action as enum ('view_client', 'view_photo', 'view_measurements', 'view_checkin', 'export_data');
