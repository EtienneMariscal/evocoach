-- Datos de SEMILLA SOLO PARA ENTORNO LOCAL (`supabase db reset`).
-- Nunca se ejecuta en staging ni en producción: allí no se usa `--include-seed`, y además este
-- fichero se niega a correr si encuentra usuarios que no sean de prueba.
--
-- Usuarios de prueba (todos con la contraseña local indicada abajo y el correo ya verificado):
--   pro-a, pro-b, pro-sin-vinculo, cli-a, cli-b, cli-sin-rol, pro-c, cli-c, pro-d, cli-d, pro-e, cli-e  @evocoach.test
-- `pro-c` y `cli-c` son del flujo E2E de registros del cliente (T5.12, `e2e/client-records.yaml`): los flujos de Maestro dan de alta
-- a sus usuarios por la interfaz (el rol se fija una vez), así que cada uno necesita los suyos sin rol y el arnés pgTAP no los usa.
-- `pro-d` y `cli-d` son del flujo E2E sin conexión (T6.12, `e2e/offline-sync.yaml`), con el mismo motivo.
-- `pro-e` y `cli-e` son del flujo E2E del check-in (T7.11, `e2e/checkin-review.yaml`) y, a diferencia de los demás, llegan con el alta HECHA, el
-- vínculo y un check-in por responder (último bloque de este fichero): el job de pg_cron solo crea el check-in a las 08:00 locales del cliente y
-- un flujo de Maestro no puede esperar a eso. Ninguna prueba pgTAP los usa.
-- En T1.3 las filas de `profiles` las crea el trigger `handle_new_user`; los roles, vínculos y
-- planes de prueba se añaden en T1.14 (harness pgTAP). Los UUID son fijos para poder referirlos.

do $$
begin
  -- coalesce: un usuario sin correo (teléfono, anónimo) daría NULL y se saltaría la guarda.
  if exists (select 1 from auth.users where coalesce(email, '') not like '%@evocoach.test') then
    raise exception 'seed.sql solo debe ejecutarse en una base local con usuarios de prueba';
  end if;
end
$$;

create temporary table _seed_users (id uuid primary key, email text not null) on commit drop;

insert into _seed_users (id, email)
values
  ('11111111-1111-4111-8111-111111111111', 'pro-a@evocoach.test'),
  ('22222222-2222-4222-8222-222222222222', 'pro-b@evocoach.test'),
  ('33333333-3333-4333-8333-333333333333', 'pro-sin-vinculo@evocoach.test'),
  ('44444444-4444-4444-8444-444444444444', 'cli-a@evocoach.test'),
  ('55555555-5555-4555-8555-555555555555', 'cli-b@evocoach.test'),
  ('66666666-6666-4666-8666-666666666666', 'cli-sin-rol@evocoach.test'),
  ('12121212-1212-4212-8212-121212121212', 'pro-c@evocoach.test'),
  ('21212121-2121-4121-8121-212121212121', 'cli-c@evocoach.test'),
  ('13131313-1313-4313-8313-131313131313', 'pro-d@evocoach.test'),
  ('31313131-3131-4131-8131-313131313131', 'cli-d@evocoach.test'),
  ('14141414-1414-4414-8414-141414141414', 'pro-e@evocoach.test'),
  ('41414141-4141-4141-8141-414141414141', 'cli-e@evocoach.test');

-- Los campos de token van a '' (no NULL): GoTrue falla al leer usuarios con esas columnas nulas.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('evocoach-local-2026', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}'::jsonb, '{}'::jsonb, now(), now(),
  '', '', '', ''
from _seed_users u
on conflict (id) do nothing;

insert into auth.identities (
  provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
)
select
  u.id::text, u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  'email', now(), now(), now()
from _seed_users u
on conflict (provider_id, provider) do nothing;

-- Mundo del flujo E2E del check-in (T7.11): `pro-e` (profesional) y `cli-e` (su cliente) con el alta hecha, el vínculo activo, un cuestionario de
-- dos preguntas (una escala obligatoria y un texto opcional) y un check-in por responder de hoy. Es lo que dejaría el alta (`complete_onboarding`)
-- más el job de T7.8, escrito a mano para que el flujo no dependa de la hora. Todo local: este fichero no se ejecuta en staging ni en producción.
update public.profiles
set role = 'professional', full_name = 'Irene Solano', onboarding_completed_at = now()
where id = '14141414-1414-4414-8414-141414141414';
update public.profiles
set role = 'client', full_name = 'Dario Pons', onboarding_completed_at = now()
where id = '41414141-4141-4141-8141-414141414141';

insert into public.professional_profiles (user_id, specialties)
values ('14141414-1414-4414-8414-141414141414', array['nutrition', 'training']::public.specialty[]);

-- Lo que se acepta en el alta. Sin el permiso de los datos de salud la base no admite el vínculo (migración 044), y sin los términos y la política la app
-- los pide antes de dejar seguir (ADR 0114).
insert into public.consents (user_id, purpose, granted, policy_version, source)
values
  ('14141414-1414-4414-8414-141414141414', 'terms', true, '0.1', 'onboarding'),
  ('14141414-1414-4414-8414-141414141414', 'privacy_policy', true, '0.1', 'onboarding'),
  ('41414141-4141-4141-8141-414141414141', 'terms', true, '0.1', 'onboarding'),
  ('41414141-4141-4141-8141-414141414141', 'privacy_policy', true, '0.1', 'onboarding'),
  ('41414141-4141-4141-8141-414141414141', 'health_data', true, '0.1', 'onboarding');

-- Primero se canjea la invitación y después se crea el vínculo (la clave foránea compuesta lo exige).
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', '14141414-1414-4414-8414-141414141414', 'EFGH2345', 'redeemed', '41414141-4141-4141-8141-414141414141', now());
insert into public.client_links (id, professional_id, client_id, status, invitation_id, started_at)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2', '14141414-1414-4414-8414-141414141414', '41414141-4141-4141-8141-414141414141', 'active', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', now());

insert into public.checkin_templates (id, professional_id, name)
values ('e1000000-0000-4000-8000-000000000001', '14141414-1414-4414-8414-141414141414', 'Semanal');
insert into public.checkin_questions (id, template_id, position, type, label, required, config)
values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 0, 'scale', 'Como te has sentido esta semana', true, '{}'),
  ('e2000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 1, 'text', 'Algo mas que quieras contarme', false, '{}');

-- Sin asignar al vínculo a propósito: así el job de pg_cron no crea otro check-in mientras corre el flujo.
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values (
  'e3000000-0000-4000-8000-000000000001', '41414141-4141-4141-8141-414141414141', '14141414-1414-4414-8414-141414141414',
  'e1000000-0000-4000-8000-000000000001', (now() at time zone 'Europe/Madrid')::date
);
