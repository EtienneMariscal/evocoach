-- T3.6: el recorrido completo de una invitación, de principio a fin, con las RPC tal como las llama la app.
--
-- Las pruebas 007 y 014 comprueban cada RPC por separado (formato del código, caducada, revocada, ajena, limitador, rol,
-- cruce de canjes, `end_link`, `my_professional`). Esta encadena las piezas con usuarios de verdad y mira lo que ve cada parte
-- en cada paso: el alta de un profesional, dos invitaciones, un cliente que ve quién invita y se da de alta con el código,
-- «Tu profesional» y la lista de clientes, un segundo cliente y otro con un vínculo pendiente que no pueden usarlo, el cliente
-- que deja a su profesional y vuelve con la segunda invitación (el vínculo viejo sigue terminado, el nuevo es otro) y, al
-- final, dos clientes del mismo profesional que no se ven entre sí.
--
-- Actores y fixture común: support/harness.psql (T1.14). Lo propio de esta prueba se monta aquí (como postgres):
--   7ccc…1 profesional que se da de alta en la prueba (Lucía Gómez) · 7ddd…1 cliente que se da de alta con un código (Marcos Ruiz)
--   7ddd…3 cliente sin vínculo · 7ddd…4 cliente con un vínculo solo pendiente con Lucía
-- Todo se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(47);

select pg_temp.setup_actors();

-- Para guardar lo que devuelven las RPC y usarlo después: los códigos de las invitaciones y los ids de los vínculos
create temp table codes (k text primary key, code text);
grant select, insert on table pg_temp.codes to public;
create function pg_temp.code_of(p_k text) returns text language sql stable as $f$ select code from pg_temp.codes where k = p_k $f$;
grant execute on function pg_temp.code_of(text) to public;
create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Lo que consulta la pantalla de clientes del profesional (T3.4): vínculos activos con el nombre del cliente, bajo RLS.
-- No es SECURITY DEFINER: lee con los permisos de quien llama.
create function pg_temp.client_list() returns text
language sql
stable
as $f$
  select coalesce(string_agg(coalesce(pr.full_name, '?'), ', ' order by pr.full_name), '')
  from public.client_links cl
  left join public.profiles pr on pr.id = cl.client_id
  where cl.status = 'active'
$f$;
grant execute on function pg_temp.client_list() to public;

select pg_temp.new_user('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select pg_temp.new_user('7ddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select pg_temp.new_user('7ddddddd-dddd-4ddd-8ddd-ddddddddddd3');
select pg_temp.new_user('7ddddddd-dddd-4ddd-8ddd-ddddddddddd4');

-- 1. El profesional se da de alta y crea dos invitaciones --------------------------------------------------------------------
select pg_temp.act_as('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select is(
  public.complete_onboarding('professional', 'Lucía Gómez', array['nutrition']::public.specialty[]),
  '{"ok": true, "role": "professional"}'::jsonb,
  'un usuario nuevo se da de alta como profesional'
);
select is(pg_temp.client_list(), '', 'y todavía no tiene clientes');
select lives_ok($$ insert into pg_temp.codes select 'inv1', (public.create_invitation()).code $$, 'Lucía crea una invitación');
select lives_ok($$ insert into pg_temp.codes select 'inv2', (public.create_invitation()).code $$, 'y otra');
select results_eq(
  $$
    select status::text collate "default", code ~ '^[0-9A-HJKMNP-TV-Z]{8}$', expires_at = created_at + interval '7 days', redeemed_by is null
    from public.invitations where code = pg_temp.code_of('inv1')
  $$,
  $$ values ('pending'::text, true, true, true) $$,
  'la invitación nace pendiente, con un código de 8 caracteres, 7 días de vida y sin canjear'
);
select isnt(pg_temp.code_of('inv1'), pg_temp.code_of('inv2'), 'las dos invitaciones tienen códigos distintos');
select is((select count(*) from public.invitations), 2::bigint, 'Lucía ve sus dos invitaciones');

-- Los vínculos de los otros clientes se montan ya que existe el profesional (como postgres)
select pg_temp.act_reset();
update public.profiles set role = 'client', full_name = 'Cliente sin vínculo' where id = '7ddddddd-dddd-4ddd-8ddd-ddddddddddd3';
update public.profiles set role = 'client', full_name = 'Cliente pendiente' where id = '7ddddddd-dddd-4ddd-8ddd-ddddddddddd4';
select pg_temp.give_health_consent('7ddddddd-dddd-4ddd-8ddd-ddddddddddd3', '7ddddddd-dddd-4ddd-8ddd-ddddddddddd4');
insert into public.client_links (professional_id, client_id, status)
values ('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1', '7ddddddd-dddd-4ddd-8ddd-ddddddddddd4', 'pending');

-- 2. El cliente ve quién invita y se da de alta con el código ----------------------------------------------------------------
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select is((select granted from public.record_consent('health_data', true, '0.1', null, 'onboarding')), true, 'Marcos da el permiso de los datos de salud');
select is(
  public.preview_invitation(pg_temp.code_of('inv1')),
  '{"ok": true, "professional": {"full_name": "Lucía Gómez", "business_name": null, "specialties": ["nutrition"]}}'::jsonb,
  'quien aún no tiene rol ve quién invita antes de darse de alta (y nada más que su nombre, su negocio y sus especialidades)'
);
select is((select count(*) from public.invitations), 0::bigint, 'el código no le da acceso a la tabla de invitaciones');
select results_eq(
  $$
    select r ->> 'ok', r ->> 'role', r ->> 'professional_id'
    from (select public.complete_onboarding('client', 'Marcos Ruiz', null, pg_temp.code_of('inv1')) as r) s
  $$,
  $$ values ('true'::text, 'client'::text, '7ccccccc-cccc-4ccc-8ccc-ccccccccccc1'::text) $$,
  'se da de alta como cliente con ese código y queda vinculado con Lucía'
);
select pg_temp.act_reset();
insert into pg_temp.ids select 'link1', id from public.client_links where client_id = '7ddddddd-dddd-4ddd-8ddd-ddddddddddd1';
select results_eq(
  $$
    select professional_id, status::text collate "default", ended_at is null,
           invitation_id = (select id from public.invitations where code = pg_temp.code_of('inv1'))
    from public.client_links where id = pg_temp.id_of('link1')
  $$,
  $$ values ('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1'::uuid, 'active'::text, true, true) $$,
  'el vínculo es activo y nace de la primera invitación'
);
select results_eq(
  $$ select status::text collate "default", redeemed_by from public.invitations where code = pg_temp.code_of('inv1') $$,
  $$ values ('redeemed'::text, '7ddddddd-dddd-4ddd-8ddd-ddddddddddd1'::uuid) $$,
  'la primera invitación queda canjeada por Marcos'
);
select is((select status::text from public.invitations where code = pg_temp.code_of('inv2')), 'pending', 'y la segunda sigue pendiente');
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select is((select public.my_professional() -> 'professional' ->> 'full_name'), 'Lucía Gómez', 'Marcos ve a su profesional en «Tu profesional»');
select pg_temp.act_as('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select is(pg_temp.client_list(), 'Marcos Ruiz', 'y la lista de clientes de Lucía lo muestra, con su nombre');
select is((select status::text from public.invitations where code = pg_temp.code_of('inv1')), 'redeemed', 'Lucía ve que su primera invitación se canjeó');

-- 3. Lo que no puede hacer nadie más con esos códigos ------------------------------------------------------------------------
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd3');
select is(
  public.redeem_invitation(pg_temp.code_of('inv1')),
  '{"ok": false, "error": "invitation_invalid"}'::jsonb,
  'otro cliente sin vínculo no puede usar el código ya canjeado'
);
select is((select public.my_professional()), null::jsonb, 'y sigue sin profesional');
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select is(
  public.redeem_invitation(pg_temp.code_of('inv2')),
  '{"ok": false, "error": "already_linked"}'::jsonb,
  'Marcos, con un vínculo activo, no canjea la segunda invitación: already_linked'
);
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd4');
select is(
  public.redeem_invitation(pg_temp.code_of('inv2')),
  '{"ok": false, "error": "already_linked"}'::jsonb,
  'tampoco quien tiene un vínculo solo pendiente: already_linked'
);
select is((select public.my_professional()), null::jsonb, 'que todavía no tiene profesional (su vínculo no está activo)');
select pg_temp.act_reset();
select is((select status::text from public.invitations where code = pg_temp.code_of('inv2')), 'pending', 'la segunda invitación sigue pendiente después de esos intentos');
select is((select count(*) from public.client_links where client_id in ('7ddddddd-dddd-4ddd-8ddd-ddddddddddd3', '7ddddddd-dddd-4ddd-8ddd-ddddddddddd4') and status = 'active'), 0::bigint, 'y ninguno de los dos acabó con un vínculo activo');

-- 4. El cliente deja a su profesional -----------------------------------------------------------------------------------------
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select results_eq(
  $$ select status::text collate "default", ended_by from public.end_link(pg_temp.id_of('link1')) $$,
  $$ values ('ended'::text, '7ddddddd-dddd-4ddd-8ddd-ddddddddddd1'::uuid) $$,
  'Marcos deja a su profesional'
);
select is((select public.my_professional()), null::jsonb, 'y deja de tener profesional');
select pg_temp.act_as('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select is(pg_temp.client_list(), '', 'Lucía deja de verlo en su lista');
select is((select count(*) from public.profiles where id = '7ddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 0::bigint, 'y de leer su perfil');
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select is(
  public.redeem_invitation(pg_temp.code_of('inv1')),
  '{"ok": false, "error": "invitation_invalid"}'::jsonb,
  'el código con el que se vinculó sigue gastado: no sirve para volver'
);
select pg_temp.act_as('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select throws_ok(
  $$ select public.revoke_invitation((select id from public.invitations where code = pg_temp.code_of('inv1'))) $$,
  'P0001', 'invalid_invitation_state',
  'Lucía no puede revocar una invitación ya gastada'
);
select results_eq(
  $$ select status::text collate "default", redeemed_by from public.invitations where code = pg_temp.code_of('inv1') $$,
  $$ values ('redeemed'::text, '7ddddddd-dddd-4ddd-8ddd-ddddddddddd1'::uuid) $$,
  'y sigue constando quién la canjeó'
);

-- 5. Marcos vuelve con la segunda invitación («Introducir mi código») ---------------------------------------------------------
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select lives_ok(
  $$ insert into pg_temp.ids select 'link2', (public.redeem_invitation(pg_temp.code_of('inv2')) ->> 'link_id')::uuid $$,
  'Marcos canjea la segunda invitación con el vínculo anterior ya terminado'
);
select is((select public.my_professional() ->> 'link_id')::uuid, pg_temp.id_of('link2'), 'y su profesional vuelve a ser Lucía, con el vínculo nuevo');
select isnt(pg_temp.id_of('link2'), pg_temp.id_of('link1'), 'que no es el anterior');
select pg_temp.act_as('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select is(pg_temp.client_list(), 'Marcos Ruiz', 'Lucía lo vuelve a ver en su lista');
select pg_temp.act_reset();
select results_eq(
  $$
    select status::text collate "default", ended_at is not null,
           invitation_id = (select id from public.invitations where code = pg_temp.code_of('inv1'))
    from public.client_links where id = pg_temp.id_of('link1')
  $$,
  $$ values ('ended'::text, true, true) $$,
  'el vínculo viejo sigue terminado y nace de la primera invitación (el historial no se reescribe)'
);
select results_eq(
  $$
    select status::text collate "default", ended_at is null,
           invitation_id = (select id from public.invitations where code = pg_temp.code_of('inv2'))
    from public.client_links where id = pg_temp.id_of('link2')
  $$,
  $$ values ('active'::text, true, true) $$,
  'el nuevo es activo y nace de la segunda'
);
select is((select count(*) from public.client_links where client_id = '7ddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 2::bigint, 'Marcos tiene dos vínculos con Lucía (uno terminado y uno activo)');
select is((select count(*) from public.client_links where client_id = '7ddddddd-dddd-4ddd-8ddd-ddddddddddd1' and status <> 'ended'), 1::bigint, 'y solo uno abierto');

-- 6. Un segundo cliente de la misma profesional ------------------------------------------------------------------------------
select pg_temp.act_as('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select lives_ok($$ insert into pg_temp.codes select 'inv3', (public.create_invitation()).code $$, 'Lucía crea una tercera invitación');
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd3');
select results_eq(
  $$ select r ->> 'ok', r ->> 'professional_id' from (select public.redeem_invitation(pg_temp.code_of('inv3')) as r) s $$,
  $$ values ('true'::text, '7ccccccc-cccc-4ccc-8ccc-ccccccccccc1'::text) $$,
  'el otro cliente la canjea ("Introducir mi código")'
);
select pg_temp.act_as('7ccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select is(pg_temp.client_list(), 'Cliente sin vínculo, Marcos Ruiz', 'la lista de Lucía lleva a los dos');
select is((select count(*) from public.invitations where status = 'pending'), 0::bigint, 'y no le queda ninguna invitación pendiente');
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd3');
select is((select count(*) from public.profiles where id = '7ddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 0::bigint, 'un cliente de Lucía no lee el perfil del otro');
select is((select count(*) from public.client_links), 1::bigint, 'ni ve el vínculo del otro: solo el suyo');
select is((select count(*) from public.invitations), 0::bigint, 'ni ninguna invitación, ni siquiera la que acaba de canjear');
select pg_temp.act_as('7ddddddd-dddd-4ddd-8ddd-ddddddddddd1');
select is((select count(*) from public.profiles where id = '7ddddddd-dddd-4ddd-8ddd-ddddddddddd3'), 0::bigint, 'y al revés');

select * from finish();
rollback;
